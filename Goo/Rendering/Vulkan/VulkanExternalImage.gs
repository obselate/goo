package Goo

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
        internal func Import(runtime VulkanSharedLease, description VulkanExternalImageDescription) ExternalImageResult {
            if description.KeyedMutex { return ExternalImageResult(ExternalImageStatus.UnsupportedSynchronization) }
            let handleType = switch description.HandleKind {
                case ExternalImageHandleKind.OpaqueFd: VkExternalConstants.OpaqueFd
                case ExternalImageHandleKind.DmaBuf: VkExternalConstants.DmaBuf
                case ExternalImageHandleKind.OpaqueWin32: VkExternalConstants.OpaqueWin32
                case ExternalImageHandleKind.D3D11TextureNt: VkExternalConstants.D3D11Texture
                case ExternalImageHandleKind.D3D12Resource: VkExternalConstants.D3D12Resource
                default: 0u
            }
            if handleType == 0u || (runtime.Runtime.Dispatch.ExternalMemoryKinds & handleType) == 0u {
                return ExternalImageResult(ExternalImageStatus.Unsupported, detail: "External memory handle type is unavailable")
            }
            if description.Format != VkConstants.VK_FORMAT_R8G8B8A8_UNORM
                && description.Format != VkConstants.VK_FORMAT_B8G8R8A8_UNORM {
                return ExternalImageResult(ExternalImageStatus.UnsupportedFormat)
            }
            let opaque = handleType == VkExternalConstants.OpaqueFd || handleType == VkExternalConstants.OpaqueWin32
            let dma = handleType == VkExternalConstants.DmaBuf
            let expectedTiling = if dma { VkExternalConstants.DrmFormatModifierTiling } else { VkConstants.VK_IMAGE_TILING_OPTIMAL }
            let effectiveTiling = if dma && description.Tiling == 0 { VkExternalConstants.DrmFormatModifierTiling } else { description.Tiling }
            if effectiveTiling != expectedTiling || description.ImageCreateFlags != 0u {
                return ExternalImageResult(ExternalImageStatus.UnsupportedFormat, detail: "Image tiling or create flags are unsupported")
            }
            if dma && !SupportsModifier(runtime, description) {
                return ExternalImageResult(ExternalImageStatus.UnsupportedFormat, detail: "DRM modifier cannot sample this image")
            }
            let effectiveUsage = if !opaque && description.ImageUsage == 0u {
                uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT)
            } else { description.ImageUsage }
            if (effectiveUsage & uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT)) == 0u {
                throw ArgumentException("External image usage must include sampled usage", "description")
            }
            let query = runtime.Runtime.InstanceDispatch.vkGetPhysicalDeviceImageFormatProperties2
            var externalInfo = VkPhysicalDeviceExternalImageFormatInfo{ sType: VkExternalConstants.ExternalImageFormatInfo, handleType: handleType }
            var modifierInfo = VkPhysicalDeviceImageDrmFormatModifierInfoEXT{
                sType: VkExternalConstants.PhysicalDeviceImageDrmFormatModifierInfo, drmFormatModifier: description.DrmModifier,
                sharingMode: VkConstants.VK_SHARING_MODE_EXCLUSIVE }
            if dma { externalInfo.pNext = *void(&modifierInfo) }
            var queryInfo = VkPhysicalDeviceImageFormatInfo2{
                sType: VkExternalConstants.PhysicalDeviceImageFormatInfo2, pNext: *void(&externalInfo), format: description.Format,
                imageType: VkConstants.VK_IMAGE_TYPE_2D, tiling: effectiveTiling,
                usage: effectiveUsage, flags: description.ImageCreateFlags,
            }
            var externalProperties = VkExternalImageFormatProperties{ sType: VkExternalConstants.ExternalImageFormatProperties }
            var properties = VkImageFormatProperties2{ sType: VkExternalConstants.ImageFormatProperties2, pNext: *void(&externalProperties) }
            let result = query(runtime.Runtime.PhysicalDevice, &queryInfo, &properties)
            if result != VkConstants.VK_SUCCESS || (externalProperties.externalMemoryProperties.externalMemoryFeatures & 4u) == 0u {
                return ExternalImageResult(ExternalImageStatus.Unsupported, detail: "Driver cannot import this external image")
            }
            if uint32(description.Width) > properties.maxExtent.width || uint32(description.Height) > properties.maxExtent.height {
                return ExternalImageResult(ExternalImageStatus.UnsupportedFormat)
            }
            let imported = VulkanExternalImage(runtime, description.Width, description.Height, description.Format)
            var succeeded bool = false
            try {
                imported.Create(description, handleType, effectiveTiling, effectiveUsage,
                    (externalProperties.externalMemoryProperties.externalMemoryFeatures & 1u) != 0u)
                let result = ExternalImageResult(ExternalImageStatus.Success, ExternalImage(imported))
                succeeded = true
                return result
            } catch (error System.Runtime.InteropServices.ExternalException) {
                return ExternalImageResult(if error.ErrorCode == int32(VkConstants.VK_ERROR_DEVICE_LOST) {
                    ExternalImageStatus.DeviceLost
                } else { ExternalImageStatus.Failed }, detail: error.Message)
            } catch (error InvalidOperationException) {
                return ExternalImageResult(ExternalImageStatus.Failed, detail: error.Message)
            } finally {
                if !succeeded { imported.Dispose() }
            }
        }

        private func SupportsModifier(runtime VulkanSharedLease, description VulkanExternalImageDescription) bool {
            if description.Planes.Length < 1 || description.Planes.Length > 4 {
                throw ArgumentException("DMA-BUF requires one to four explicit memory planes", "description")
            }
            var list = VkDrmFormatModifierPropertiesListEXT{ sType: VkExternalConstants.DrmFormatModifierPropertiesList }
            var properties = VkFormatProperties2{ sType: VkExternalConstants.FormatProperties2, pNext: *void(&list) }
            let query = runtime.Runtime.InstanceDispatch.vkGetPhysicalDeviceFormatProperties2
            query(runtime.Runtime.PhysicalDevice, description.Format, &properties)
            if list.drmFormatModifierCount == 0u { return false }
            let size = System.Runtime.CompilerServices.Unsafe.SizeOf[VkDrmFormatModifierPropertiesEXT]()
            let storage = Marshal.AllocHGlobal(nint(list.drmFormatModifierCount) * nint(size))
            try {
                list.pDrmFormatModifierProperties = *VkDrmFormatModifierPropertiesEXT(storage)
                query(runtime.Runtime.PhysicalDevice, description.Format, &properties)
                for index in 0 ... int32(list.drmFormatModifierCount) {
                    let modifier = list.pDrmFormatModifierProperties[index]
                    if modifier.drmFormatModifier != description.DrmModifier { continue }
                    if modifier.drmFormatModifierPlaneCount != uint32(description.Planes.Length) {
                        throw ArgumentException("DMA-BUF memory plane count does not match the modifier", "description")
                    }
                    let required = uint32(VkConstants.VK_FORMAT_FEATURE_SAMPLED_IMAGE_BIT)
                        | uint32(VkConstants.VK_FORMAT_FEATURE_SAMPLED_IMAGE_FILTER_LINEAR_BIT)
                    return (modifier.drmFormatModifierTilingFeatures & required) == required
                }
                return false
            } finally {
                Marshal.FreeHGlobal(storage)
            }
        }
    }

    private func Check(result VkResult, operation string) {
        if result != VkConstants.VK_SUCCESS { throw System.Runtime.InteropServices.ExternalException(operation, int32(result)) }
    }

    private func Create(description VulkanExternalImageDescription, handleType uint32,
        effectiveTiling int32, effectiveUsage uint32, dedicatedOnly bool) {
        let dispatch = Runtime.Runtime.Dispatch
        let device = Runtime.Runtime.Device
        let opaque = handleType == VkExternalConstants.OpaqueFd || handleType == VkExternalConstants.OpaqueWin32
        var externalInfo = VkExternalMemoryImageCreateInfo{ sType: VkExternalConstants.ExternalMemoryImageCreateInfo, handleTypes: handleType }
        let planes *VkSubresourceLayout = stackalloc[4]VkSubresourceLayout
        var modifierInfo = VkImageDrmFormatModifierExplicitCreateInfoEXT{
            sType: VkExternalConstants.ImageDrmFormatModifierExplicitCreateInfo, pNext: *void(&externalInfo), drmFormatModifier: description.DrmModifier,
            drmFormatModifierPlaneCount: uint32(description.Planes.Length), pPlaneLayouts: planes }
        if handleType == VkExternalConstants.DmaBuf {
            for index in 0 ... description.Planes.Length {
                let plane = description.Planes.Span[index]
                planes[index] = VkSubresourceLayout{ offset: plane.Offset, rowPitch: plane.RowPitch }
            }
        }
        var imageInfo = VkImageCreateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO, pNext: *void(&externalInfo),
            imageType: VkConstants.VK_IMAGE_TYPE_2D, format: Format,
            extent: VkExtent3D{ width: uint32(Width), height: uint32(Height), depth: 1u },
            mipLevels: 1u, arrayLayers: 1u, samples: VkConstants.VK_SAMPLE_COUNT_1_BIT,
            tiling: effectiveTiling, usage: effectiveUsage,
            sharingMode: VkConstants.VK_SHARING_MODE_EXCLUSIVE, initialLayout: VkConstants.VK_IMAGE_LAYOUT_UNDEFINED,
        }
        if handleType == VkExternalConstants.DmaBuf { imageInfo.pNext = *void(&modifierInfo) }
        let createImage = dispatch.vkCreateImage
        var createdImage VkImage
        let imageResult = createImage(device, &imageInfo, nil, &createdImage)
        Image = createdImage
        Check(imageResult, "External image creation failed")
        var dedicated = VkMemoryDedicatedRequirements{ sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_DEDICATED_REQUIREMENTS }
        var requirements = VkMemoryRequirements2{ sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_REQUIREMENTS_2, pNext: *void(&dedicated) }
        var requirementsInfo = VkImageMemoryRequirementsInfo2{ sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_REQUIREMENTS_INFO_2, image: Image }
        let getRequirements = dispatch.vkGetImageMemoryRequirements2
        getRequirements(device, &requirementsInfo, &requirements)
        let needed = requirements.memoryRequirements
        if description.MemoryOffset % needed.alignment != 0uL {
            throw InvalidOperationException("External allocation metadata does not match the image")
        }
        guard let duplicate = ExternalNativeHandle.Duplicate(description.Memory, OperatingSystem.IsWindows()) else {
            throw InvalidOperationException("External memory handle duplication failed")
        }
        using let handle = duplicate
        var handleMemoryTypeBits uint32 = 0xFFFFFFFFu
        if handleType == VkExternalConstants.DmaBuf {
            var properties = VkMemoryFdPropertiesKHR{ sType: VkExternalConstants.MemoryFdProperties }
            let getProperties = dispatch.vkGetMemoryFdPropertiesKHR
            Check(getProperties(device, handleType, int32(handle.DangerousGetHandle()), &properties),
                "DMA-BUF memory properties failed")
            handleMemoryTypeBits = properties.memoryTypeBits
            if description.AllocationSize == 0uL {
                let fdBytes = ExternalNativeHandle.ByteSize(handle)
                if fdBytes > 0L && uint64(fdBytes) < description.MemoryOffset + needed.size {
                    throw InvalidOperationException("DMA-BUF allocation is smaller than image memory requirements")
                }
            }
        }
        if OperatingSystem.IsWindows() && handleType != VkExternalConstants.OpaqueWin32 {
            var properties = VkMemoryWin32HandlePropertiesKHR{ sType: VkExternalConstants.MemoryWin32HandleProperties }
            let getProperties = dispatch.vkGetMemoryWin32HandlePropertiesKHR
            Check(getProperties(device, handleType, handle.DangerousGetHandle(), &properties), "External Win32 handle properties failed")
            handleMemoryTypeBits = properties.memoryTypeBits
        }
        let available = needed.memoryTypeBits & handleMemoryTypeBits
        if available == 0u {
            throw InvalidOperationException("External allocation metadata does not match the image")
        }
        let autoResolve = !opaque && description.AllocationSize == 0uL
        let useDedicated = description.DedicatedAllocation || dedicatedOnly || dedicated.requiresDedicatedAllocation != 0u
            || (autoResolve && description.MemoryOffset == 0uL)
        if useDedicated && description.MemoryOffset != 0uL { throw InvalidOperationException("Dedicated imports require a zero memory offset") }
        var resolvedSize uint64
        if description.AllocationSize != 0uL {
            if description.MemoryOffset > description.AllocationSize || needed.size > description.AllocationSize - description.MemoryOffset {
                throw InvalidOperationException("External allocation metadata does not match the image")
            }
            resolvedSize = description.AllocationSize
        } else {
            if needed.size > uint64.MaxValue - description.MemoryOffset {
                throw InvalidOperationException("External allocation metadata does not match the image")
            }
            resolvedSize = description.MemoryOffset + needed.size
        }
        var resolvedMemoryType uint32
        if !autoResolve || description.MemoryTypeIndex != 0u {
            if description.MemoryTypeIndex >= 32u || (available & (1u << int32(description.MemoryTypeIndex))) == 0u {
                throw InvalidOperationException("External allocation memory type does not match the handle")
            }
            resolvedMemoryType = description.MemoryTypeIndex
        } else {
            resolvedMemoryType = Runtime.Runtime.MemoryAllocator.SelectMemoryType(
                available,
                VulkanMemoryPolicy(0u, uint32(VkConstants.VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT))
            ).memoryTypeIndex
        }
        var dedicatedInfo = VkMemoryDedicatedAllocateInfo{ sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_DEDICATED_ALLOCATE_INFO, image: Image }
        var fdInfo = VkImportMemoryFdInfoKHR{ sType: VkExternalConstants.ImportMemoryFdInfo, handleType: handleType, fd: int32(handle.DangerousGetHandle()) }
        var winInfo = VkImportMemoryWin32HandleInfoKHR{ sType: VkExternalConstants.ImportMemoryWin32HandleInfo, handleType: handleType, handle: handle.DangerousGetHandle() }
        if useDedicated {
            fdInfo.pNext = *void(&dedicatedInfo)
            winInfo.pNext = *void(&dedicatedInfo)
        }
        var allocationInfo = VkMemoryAllocateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO,
            pNext: if OperatingSystem.IsWindows() { *void(&winInfo) } else { *void(&fdInfo) },
            allocationSize: resolvedSize, memoryTypeIndex: resolvedMemoryType,
        }
        let allocate = dispatch.vkAllocateMemory
        var importedMemory VkDeviceMemory
        let memoryResult = allocate(device, &allocationInfo, nil, &importedMemory)
        memory = importedMemory
        Check(memoryResult, "External memory import failed")
        if !OperatingSystem.IsWindows() { handle.SetHandleAsInvalid() }
        var bindInfo = VkBindImageMemoryInfo{ sType: VkConstants.VK_STRUCTURE_TYPE_BIND_IMAGE_MEMORY_INFO,
            image: Image, memory: memory, memoryOffset: description.MemoryOffset }
        let bind = dispatch.vkBindImageMemory2
        Check(bind(device, 1u, &bindInfo), "External memory binding failed")
        CreateView()
    }

    private func CreateView() {
        var info = VkImageViewCreateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO, image: Image,
            viewType: VkConstants.VK_IMAGE_VIEW_TYPE_2D, format: Format,
            components: if forceOpaqueAlpha && Runtime.Runtime.Dispatch.ImageViewFormatSwizzle {
                VkComponentMapping{ a: VkConstants.VK_COMPONENT_SWIZZLE_ONE }
            } else { VkComponentMapping{} },
            subresourceRange: VulkanTransitions.ColorSubresourceRange() }
        let create = Runtime.Runtime.Dispatch.vkCreateImageView
        var createdView VkImageView
        let result = create(Runtime.Runtime.Device, &info, nil, &createdView)
        View = createdView
        Check(result, "External image view creation failed")
    }

    internal func EnsureAlphaView(alpha ExternalImageAlphaMode) ExternalImageStatus {
        if alpha != ExternalImageAlphaMode.Opaque || OpaqueView != VkImageView.Null { return ExternalImageStatus.Success }
        if !Runtime.Runtime.Dispatch.ImageViewFormatSwizzle { return ExternalImageStatus.UnsupportedFormat }
        var info = VkImageViewCreateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO, image: Image,
            viewType: VkConstants.VK_IMAGE_VIEW_TYPE_2D, format: Format,
            components: VkComponentMapping{ a: VkConstants.VK_COMPONENT_SWIZZLE_ONE },
            subresourceRange: VulkanTransitions.ColorSubresourceRange(),
        }
        let create = Runtime.Runtime.Dispatch.vkCreateImageView
        var createdView VkImageView
        let result = create(Runtime.Runtime.Device, &info, nil, &createdView)
        OpaqueView = createdView
        return if result == VkConstants.VK_SUCCESS { ExternalImageStatus.Success }
            else if result == VkConstants.VK_ERROR_DEVICE_LOST { ExternalImageStatus.DeviceLost }
            else { ExternalImageStatus.Failed }
    }

    public func Dispose() {
        let dispatch = Runtime.Runtime.Dispatch
        let device = Runtime.Runtime.Device
        if OpaqueView != VkImageView.Null {
            let destroy = dispatch.vkDestroyImageView
            destroy(device, OpaqueView, nil)
            OpaqueView = VkImageView.Null
        }
        if View != VkImageView.Null {
            let destroy = dispatch.vkDestroyImageView
            destroy(device, View, nil)
            View = VkImageView.Null
        }
        if Image != VkImage.Null {
            let destroy = dispatch.vkDestroyImage
            destroy(device, Image, nil)
            Image = VkImage.Null
        }
        if memory != VkDeviceMemory.Null {
            let free = dispatch.vkFreeMemory
            free(device, memory, nil)
            memory = VkDeviceMemory.Null
        }
        storage?.Dispose()
        storage = nil
    }
}
