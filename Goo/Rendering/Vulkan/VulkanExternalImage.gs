package Goo

import Goo.Embedding
import System
import System.Runtime.InteropServices

internal unsafe sealed partial class VulkanExternalImage : IDisposable {
    internal let Runtime VulkanSharedLease
    internal let Width int32
    internal let Height int32
    internal let Format int32
    internal var Image VkImage
    internal var View VkImageView
    internal var OpaqueView VkImageView
    private var memory VkDeviceMemory
    private var storage SafeHandle?
    private var forceOpaqueAlpha bool
    internal var IsAndroidHardwareBuffer bool
    internal var Busy bool
    internal var Closed bool

    private init(runtime VulkanSharedLease, width int32, height int32, format int32) {
        Runtime = runtime
        Width = width
        Height = height
        Format = format
    }

    shared {
        internal func StatusFromResult(result VkResult) GpuSurfaceStatus ->
            if result == VkConstants.VK_SUCCESS { GpuSurfaceStatus.Success }
            else if result == VkConstants.VK_ERROR_DEVICE_LOST { GpuSurfaceStatus.DeviceLost }
            else { GpuSurfaceStatus.Failed }

        internal func RunImport(runtime VulkanSharedLease, width int32, height int32, format int32,
            storage SafeHandle?, setup Action[VulkanExternalImage]) GpuSurfaceImportResult {
            var image VulkanExternalImage?
            var succeeded = false
            try {
                let imported = VulkanExternalImage(runtime, width, height, format)
                image = imported
                imported.storage = storage
                setup(imported)
                succeeded = true
                return GpuSurfaceImportResult(GpuSurfaceStatus.Success, GpuSurfaceTexture(imported))
            } catch (error ExternalException) {
                let status = if error.ErrorCode == int32(VkConstants.VK_ERROR_DEVICE_LOST) {
                    GpuSurfaceStatus.DeviceLost
                } else { GpuSurfaceStatus.Failed }
                return GpuSurfaceImportResult(status, detail: error.Message)
            } catch (error InvalidOperationException) {
                return GpuSurfaceImportResult(GpuSurfaceStatus.Failed, detail: error.Message)
            } finally {
                if !succeeded {
                    if let imported = image { imported.Dispose() } else { storage?.Dispose() }
                }
            }
        }

        internal func Import(runtime VulkanSharedLease, description GpuVulkanTextureDescription) GpuSurfaceImportResult {
            let handleType = HandleType(runtime, description.HandleKind)
            if handleType == 0u {
                return GpuSurfaceImportResult(GpuSurfaceStatus.Unsupported, detail: "External memory handle type is unavailable")
            }
            let viewFormat = SampledFormat(description.Format)
            if viewFormat == 0 { return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat) }
            let opaque = handleType == VkExternalConstants.OpaqueFd || handleType == VkExternalConstants.OpaqueWin32
            let dma = handleType == VkExternalConstants.DmaBuf
            let imageFormat = if dma { viewFormat } else { description.Format }
            let expectedFlags = if imageFormat != viewFormat { VkExternalConstants.ImageCreateMutableFormat } else { 0u }
            let expectedTiling = if dma { VkExternalConstants.DrmFormatModifierTiling } else { VkConstants.VK_IMAGE_TILING_OPTIMAL }
            let effectiveTiling = if dma && description.Tiling == 0 {
                VkExternalConstants.DrmFormatModifierTiling
            } else { description.Tiling }
            if effectiveTiling != expectedTiling || unchecked(uint32(description.ImageCreateFlags)) != expectedFlags {
                return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat, detail: if expectedFlags != 0u {
                    "sRGB images need optimal tiling and only VK_IMAGE_CREATE_MUTABLE_FORMAT_BIT"
                } else { "Image tiling or create flags are unsupported" })
            }
            if dma && !SupportsModifier(runtime, viewFormat, description) {
                return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat, detail: "DRM modifier cannot sample this image")
            }
            let rawUsage = unchecked(uint32(description.ImageUsage))
            let effectiveUsage = if !opaque && rawUsage == 0u { uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT) } else { rawUsage }
            if (effectiveUsage & uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT)) == 0u {
                throw ArgumentException("External image usage must include sampled usage", "description")
            }
            if !DriverImports(runtime, handleType, imageFormat, viewFormat, effectiveTiling, effectiveUsage,
                unchecked(uint64(description.DrmModifier)), out var maxExtent, out var dedicatedOnly) {
                return GpuSurfaceImportResult(GpuSurfaceStatus.Unsupported, detail: "Driver cannot import this external image")
            }
            if uint32(description.Width) > maxExtent.width || uint32(description.Height) > maxExtent.height {
                return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat)
            }
            return RunImport(runtime, description.Width, description.Height, viewFormat, nil,
                (img VulkanExternalImage) -> {
                    img.Create(description, handleType, imageFormat, effectiveTiling, effectiveUsage, dedicatedOnly)
                })
        }

        internal func QueryFormat(runtime VulkanSharedLease, kind GpuTextureHandleKind, format int32) GpuSurfaceFormatSupport {
            let accepted = System.Collections.Generic.List[int64]()
            let handleType = HandleType(runtime, kind)
            let viewFormat = SampledFormat(format)
            let usage = uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT)
            var status = GpuSurfaceStatus.Success
            if handleType == 0u { status = GpuSurfaceStatus.Unsupported }
            else if viewFormat == 0 { status = GpuSurfaceStatus.UnsupportedFormat }
            else if handleType != VkExternalConstants.DmaBuf {
                if !DriverImports(runtime, handleType, format, viewFormat, VkConstants.VK_IMAGE_TILING_OPTIMAL,
                    usage, 0uL, out _, out _) { status = GpuSurfaceStatus.Unsupported }
            } else {
                for modifier in ReadModifiers(runtime, viewFormat) {
                    if Sampleable(modifier) && DriverImports(runtime, handleType, viewFormat, viewFormat,
                        VkExternalConstants.DrmFormatModifierTiling, usage, modifier.drmFormatModifier,
                        out _, out _) { accepted.Add(unchecked(int64(modifier.drmFormatModifier))) }
                }
                if accepted.Count == 0 { status = GpuSurfaceStatus.UnsupportedFormat }
            }
            return GpuSurfaceFormatSupport(status, accepted.ToArray())
        }

        private func HandleType(runtime VulkanSharedLease, kind GpuTextureHandleKind) uint32 ->
            runtime.Runtime.Dispatch.ExternalMemoryKinds & (switch kind {
                case GpuTextureHandleKind.OpaqueFd: VkExternalConstants.OpaqueFd
                case GpuTextureHandleKind.DmaBuf: VkExternalConstants.DmaBuf
                case GpuTextureHandleKind.OpaqueWin32: VkExternalConstants.OpaqueWin32
                case GpuTextureHandleKind.D3D11TextureNt: VkExternalConstants.D3D11Texture
                case GpuTextureHandleKind.D3D12Resource: VkExternalConstants.D3D12Resource
                default: 0u
            })

        private func SampledFormat(format int32) int32 -> switch format {
            case VkConstants.VK_FORMAT_R8G8B8A8_UNORM: VkConstants.VK_FORMAT_R8G8B8A8_UNORM
            case VkConstants.VK_FORMAT_R8G8B8A8_SRGB: VkConstants.VK_FORMAT_R8G8B8A8_UNORM
            case VkConstants.VK_FORMAT_B8G8R8A8_UNORM: VkConstants.VK_FORMAT_B8G8R8A8_UNORM
            case VkConstants.VK_FORMAT_B8G8R8A8_SRGB: VkConstants.VK_FORMAT_B8G8R8A8_UNORM
            default: 0
        }

        internal func QueryMaxExtent(runtime VulkanSharedLease, format int32, tiling int32, usage uint32,
            flags uint32, infoNext *void, propsNext *void, out maxExtent VkExtent3D) VkResult {
            var queryInfo = VkPhysicalDeviceImageFormatInfo2{
                sType: VkExternalConstants.PhysicalDeviceImageFormatInfo2, pNext: infoNext, format: format,
                imageType: VkConstants.VK_IMAGE_TYPE_2D, tiling: tiling, usage: usage, flags: flags,
            }
            var properties = VkImageFormatProperties2{ sType: VkExternalConstants.ImageFormatProperties2, pNext: propsNext }
            let inst = runtime.Runtime.InstanceDispatch
            let result = inst.vkGetPhysicalDeviceImageFormatProperties2(runtime.Runtime.PhysicalDevice, &queryInfo, &properties)
            maxExtent = properties.maxExtent
            return result
        }

        internal func DriverImports(runtime VulkanSharedLease, handleType uint32, imageFormat int32, viewFormat int32,
            tiling int32, usage uint32, modifier uint64, out maxExtent VkExtent3D, out dedicatedOnly bool) bool {
            let viewFormats * VkFormat = stackalloc[2]VkFormat{imageFormat, viewFormat}
            var formatList = VkImageFormatListCreateInfo{
                sType: VkExternalConstants.ImageFormatListCreateInfo, viewFormatCount: 2u, pViewFormats: viewFormats,
            }
            var externalInfo = VkPhysicalDeviceExternalImageFormatInfo{
                sType: VkExternalConstants.ExternalImageFormatInfo, handleType: handleType,
            }
            var modifierInfo = VkPhysicalDeviceImageDrmFormatModifierInfoEXT{
                sType: VkExternalConstants.PhysicalDeviceImageDrmFormatModifierInfo,
                drmFormatModifier: modifier, sharingMode: VkConstants.VK_SHARING_MODE_EXCLUSIVE,
            }
            if handleType == VkExternalConstants.DmaBuf { externalInfo.pNext = *void(&modifierInfo) }
            else if imageFormat != viewFormat { externalInfo.pNext = *void(&formatList) }
            var externalProperties = VkExternalImageFormatProperties{ sType: VkExternalConstants.ExternalImageFormatProperties }
            let flags = if imageFormat != viewFormat { VkExternalConstants.ImageCreateMutableFormat } else { 0u }
            let result = QueryMaxExtent(runtime, imageFormat, tiling, usage, flags,
                *void(&externalInfo), *void(&externalProperties), out maxExtent)
            let features = externalProperties.externalMemoryProperties.externalMemoryFeatures
            dedicatedOnly = (features & VkExternalConstants.ExternalMemoryFeatureDedicatedOnly) != 0u
            return result == VkConstants.VK_SUCCESS && (features & VkExternalConstants.ExternalMemoryFeatureImportable) != 0u
        }

        private func ReadModifiers(runtime VulkanSharedLease, format int32) []VkDrmFormatModifierPropertiesEXT {
            var list = VkDrmFormatModifierPropertiesListEXT{ sType: VkExternalConstants.DrmFormatModifierPropertiesList }
            var properties = VkFormatProperties2{ sType: VkExternalConstants.FormatProperties2, pNext: *void(&list) }
            let inst = runtime.Runtime.InstanceDispatch
            inst.vkGetPhysicalDeviceFormatProperties2(runtime.Runtime.PhysicalDevice, format, &properties)
            let modifiers = [int32(list.drmFormatModifierCount)]VkDrmFormatModifierPropertiesEXT
            if modifiers.Length == 0 { return modifiers }
            let size = System.Runtime.CompilerServices.Unsafe.SizeOf[VkDrmFormatModifierPropertiesEXT]()
            let storage = Marshal.AllocHGlobal(nint(modifiers.Length) * nint(size))
            try {
                list.pDrmFormatModifierProperties = *VkDrmFormatModifierPropertiesEXT(storage)
                inst.vkGetPhysicalDeviceFormatProperties2(runtime.Runtime.PhysicalDevice, format, &properties)
                for index in 0 ... Math.Min(modifiers.Length, int32(list.drmFormatModifierCount)) {
                    modifiers[index] = list.pDrmFormatModifierProperties[index]
                }
                return modifiers
            } finally { Marshal.FreeHGlobal(storage) }
        }

        private func Sampleable(modifier VkDrmFormatModifierPropertiesEXT) bool {
            let required = uint32(VkConstants.VK_FORMAT_FEATURE_SAMPLED_IMAGE_BIT)
                | uint32(VkConstants.VK_FORMAT_FEATURE_SAMPLED_IMAGE_FILTER_LINEAR_BIT)
            return (modifier.drmFormatModifierTilingFeatures & required) == required
        }

        private func SupportsModifier(runtime VulkanSharedLease, format int32, description GpuVulkanTextureDescription) bool {
            if description.Planes.Length < 1 || description.Planes.Length > 4 {
                throw ArgumentException("DMA-BUF requires one to four explicit memory planes", "description")
            }
            let expected = unchecked(uint64(description.DrmModifier))
            for modifier in ReadModifiers(runtime, format) {
                if modifier.drmFormatModifier != expected { continue }
                if modifier.drmFormatModifierPlaneCount != uint32(description.Planes.Length) {
                    throw ArgumentException("DMA-BUF memory plane count does not match the modifier", "description")
                }
                return Sampleable(modifier)
            }
            return false
        }
    }

    private func Check(result VkResult, operation string) {
        if result != VkConstants.VK_SUCCESS { throw ExternalException(operation, int32(result)) }
    }

    private func CreateImage2D(pNext *void, format int32, tiling int32, usage uint32, flags uint32, op string) {
        var info = VkImageCreateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO, pNext: pNext, flags: flags,
            imageType: VkConstants.VK_IMAGE_TYPE_2D, format: format,
            extent: VkExtent3D{ width: uint32(Width), height: uint32(Height), depth: 1u },
            mipLevels: 1u, arrayLayers: 1u, samples: VkConstants.VK_SAMPLE_COUNT_1_BIT, tiling: tiling,
            usage: usage, sharingMode: VkConstants.VK_SHARING_MODE_EXCLUSIVE, initialLayout: VkConstants.VK_IMAGE_LAYOUT_UNDEFINED,
        }
        let dispatch = Runtime.Runtime.Dispatch
        var created VkImage
        let result = dispatch.vkCreateImage(Runtime.Runtime.Device, &info, nil, &created)
        Image = created
        Check(result, op)
    }

    private func AllocateAndBind(pNext *void, size uint64, memType uint32, offset uint64,
        allocOp string, bindOp string, invalidateOnPosix SafeHandle? = nil) {
        var info = VkMemoryAllocateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO, pNext: pNext,
            allocationSize: size, memoryTypeIndex: memType,
        }
        let dispatch = Runtime.Runtime.Dispatch
        var imported VkDeviceMemory
        let result = dispatch.vkAllocateMemory(Runtime.Runtime.Device, &info, nil, &imported)
        memory = imported
        Check(result, allocOp)
        if !OperatingSystem.IsWindows() { invalidateOnPosix?.SetHandleAsInvalid() }
        var bindInfo = VkBindImageMemoryInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_BIND_IMAGE_MEMORY_INFO,
            image: Image, memory: memory, memoryOffset: offset,
        }
        Check(dispatch.vkBindImageMemory2(Runtime.Runtime.Device, 1u, &bindInfo), bindOp)
    }

    private func Create(description GpuVulkanTextureDescription, handleType uint32, imageFormat int32,
        effectiveTiling int32, effectiveUsage uint32, dedicatedOnly bool) {
        let dispatch = Runtime.Runtime.Dispatch
        let device = Runtime.Runtime.Device
        let opaque = handleType == VkExternalConstants.OpaqueFd || handleType == VkExternalConstants.OpaqueWin32
        let viewFormats * VkFormat = stackalloc[2]VkFormat{imageFormat, Format}
        var formatList = VkImageFormatListCreateInfo{
            sType: VkExternalConstants.ImageFormatListCreateInfo, viewFormatCount: 2u, pViewFormats: viewFormats,
        }
        var externalInfo = VkExternalMemoryImageCreateInfo{
            sType: VkExternalConstants.ExternalMemoryImageCreateInfo, handleTypes: handleType,
            pNext: if imageFormat != Format { *void(&formatList) } else { nil },
        }
        let planes *VkSubresourceLayout = stackalloc[4]VkSubresourceLayout
        var modifierInfo = VkImageDrmFormatModifierExplicitCreateInfoEXT{
            sType: VkExternalConstants.ImageDrmFormatModifierExplicitCreateInfo, pNext: *void(&externalInfo),
            drmFormatModifier: unchecked(uint64(description.DrmModifier)),
            drmFormatModifierPlaneCount: uint32(description.Planes.Length), pPlaneLayouts: planes,
        }
        if handleType == VkExternalConstants.DmaBuf {
            for index in 0 ... description.Planes.Length {
                let plane = description.Planes.Span[index]
                planes[index] = VkSubresourceLayout{ offset: uint64(plane.Offset), rowPitch: uint64(plane.RowPitch) }
            }
        }
        CreateImage2D(if handleType == VkExternalConstants.DmaBuf { *void(&modifierInfo) } else { *void(&externalInfo) },
            imageFormat, effectiveTiling, effectiveUsage,
            if imageFormat != Format { VkExternalConstants.ImageCreateMutableFormat } else { 0u },
            "External image creation failed")
        var dedicated = VkMemoryDedicatedRequirements{ sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_DEDICATED_REQUIREMENTS }
        var requirements = VkMemoryRequirements2{
            sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_REQUIREMENTS_2, pNext: *void(&dedicated),
        }
        var reqInfo = VkImageMemoryRequirementsInfo2{
            sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_REQUIREMENTS_INFO_2, image: Image,
        }
        dispatch.vkGetImageMemoryRequirements2(device, &reqInfo, &requirements)
        let needed = requirements.memoryRequirements
        let memoryOffset = uint64(description.MemoryOffset)
        let allocationSize = uint64(description.AllocationSize)
        let memoryTypeIndex = uint32(description.MemoryTypeIndex)
        if memoryOffset % needed.alignment != 0uL {
            throw InvalidOperationException("External allocation metadata does not match the image")
        }
        guard let duplicate = ExternalNativeHandle.Duplicate(description.Memory, OperatingSystem.IsWindows()) else {
            throw InvalidOperationException("External memory handle duplication failed")
        }
        using let handle = duplicate
        var handleMemoryTypeBits = 0xFFFFFFFFu
        if handleType == VkExternalConstants.DmaBuf {
            var props = VkMemoryFdPropertiesKHR{ sType: VkExternalConstants.MemoryFdProperties }
            Check(dispatch.vkGetMemoryFdPropertiesKHR(device, handleType, int32(handle.DangerousGetHandle()), &props),
                "DMA-BUF memory properties failed")
            handleMemoryTypeBits = props.memoryTypeBits
            if allocationSize == 0uL {
                let fdBytes = ExternalNativeHandle.ByteSize(handle)
                if fdBytes > 0L && uint64(fdBytes) < memoryOffset + needed.size {
                    throw InvalidOperationException("DMA-BUF allocation is smaller than image memory requirements")
                }
            }
        }
        if OperatingSystem.IsWindows() && handleType != VkExternalConstants.OpaqueWin32 {
            var props = VkMemoryWin32HandlePropertiesKHR{ sType: VkExternalConstants.MemoryWin32HandleProperties }
            Check(dispatch.vkGetMemoryWin32HandlePropertiesKHR(device, handleType, handle.DangerousGetHandle(), &props),
                "External Win32 handle properties failed")
            handleMemoryTypeBits = props.memoryTypeBits
        }
        let available = needed.memoryTypeBits & handleMemoryTypeBits
        if available == 0u { throw InvalidOperationException("External allocation metadata does not match the image") }
        let autoResolve = !opaque && allocationSize == 0uL
        let useDedicated = description.DedicatedAllocation || dedicatedOnly || dedicated.requiresDedicatedAllocation != 0u
            || (autoResolve && memoryOffset == 0uL)
        if useDedicated && memoryOffset != 0uL {
            throw InvalidOperationException("Dedicated imports require a zero memory offset")
        }
        let resolvedSize = if allocationSize != 0uL {
            if memoryOffset > allocationSize || needed.size > allocationSize - memoryOffset {
                throw InvalidOperationException("External allocation metadata does not match the image")
            }
            allocationSize
        } else {
            if needed.size > uint64.MaxValue - memoryOffset {
                throw InvalidOperationException("External allocation metadata does not match the image")
            }
            memoryOffset + needed.size
        }
        let resolvedMemoryType = if !autoResolve || memoryTypeIndex != 0u {
            if memoryTypeIndex >= 32u || (available & (1u << int32(memoryTypeIndex))) == 0u {
                throw InvalidOperationException("External allocation memory type does not match the handle")
            }
            memoryTypeIndex
        } else {
            Runtime.Runtime.MemoryAllocator.SelectMemoryType(
                available, VulkanMemoryPolicy(0u, uint32(VkConstants.VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT))).memoryTypeIndex
        }
        var dedicatedInfo = VkMemoryDedicatedAllocateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_DEDICATED_ALLOCATE_INFO, image: Image,
        }
        let dedNext = if useDedicated { *void(&dedicatedInfo) } else { nil }
        var fdInfo = VkImportMemoryFdInfoKHR{
            sType: VkExternalConstants.ImportMemoryFdInfo, pNext: dedNext,
            handleType: handleType, fd: int32(handle.DangerousGetHandle()),
        }
        var winInfo = VkImportMemoryWin32HandleInfoKHR{
            sType: VkExternalConstants.ImportMemoryWin32HandleInfo, pNext: dedNext,
            handleType: handleType, handle: handle.DangerousGetHandle(),
        }
        let allocNext = if OperatingSystem.IsWindows() { *void(&winInfo) } else { *void(&fdInfo) }
        AllocateAndBind(allocNext, resolvedSize, resolvedMemoryType, memoryOffset,
            "External memory import failed", "External memory binding failed", handle)
        CreateView()
    }

    private func CreateImageView(opaqueAlpha bool, out created VkImageView) VkResult {
        var info = VkImageViewCreateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO, image: Image,
            viewType: VkConstants.VK_IMAGE_VIEW_TYPE_2D, format: Format,
            components: if opaqueAlpha { VkComponentMapping{ a: VkConstants.VK_COMPONENT_SWIZZLE_ONE } }
                else { VkComponentMapping{} },
            subresourceRange: VulkanTransitions.ColorSubresourceRange(),
        }
        let dispatch = Runtime.Runtime.Dispatch
        var view VkImageView
        let result = dispatch.vkCreateImageView(Runtime.Runtime.Device, &info, nil, &view)
        created = view
        return result
    }

    private func CreateView() {
        let result = CreateImageView(forceOpaqueAlpha && Runtime.Runtime.Dispatch.ImageViewFormatSwizzle, out var view)
        View = view
        Check(result, "External image view creation failed")
    }

    internal func EnsureAlphaView(alpha GpuSurfaceAlphaMode) GpuSurfaceStatus {
        if alpha != GpuSurfaceAlphaMode.Opaque || OpaqueView != VkImageView.Null { return GpuSurfaceStatus.Success }
        if !Runtime.Runtime.Dispatch.ImageViewFormatSwizzle { return GpuSurfaceStatus.UnsupportedFormat }
        let result = CreateImageView(true, out var view)
        OpaqueView = view
        return StatusFromResult(result)
    }

    public func Dispose() {
        let dispatch = Runtime.Runtime.Dispatch
        let device = Runtime.Runtime.Device
        VulkanImageFactory.DestroyImageView(device, dispatch, ref OpaqueView, nil, false)
        VulkanImageFactory.DestroyImageView(device, dispatch, ref View, nil, false)
        VulkanImageFactory.DestroyImage(device, dispatch, ref Image, nil, false)
        if memory != VkDeviceMemory.Null {
            dispatch.vkFreeMemory(device, memory, nil)
            memory = VkDeviceMemory.Null
        }
        storage?.Dispose()
        storage = nil
    }
}
