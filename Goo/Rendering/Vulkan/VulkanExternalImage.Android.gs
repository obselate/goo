package Goo

import Goo.Embedding
import System

internal unsafe sealed partial class VulkanExternalImage {
    shared {
        private const AhbFormatRgbx8888 uint32 = 2u
        private const AhbFormatBlob uint32 = 0x21u
        private const AhbUsageGpuSampled uint64 = 1uL << 8
        private const AhbUsageProtected uint64 = 1uL << 14
        private const AhbUsageCubeMap uint64 = 1uL << 25

        internal func ImportAndroid(runtime VulkanSharedLease, buffer nint) GpuSurfaceImportResult {
            if !OperatingSystem.IsAndroid()
                || (runtime.Runtime.Dispatch.ExternalMemoryKinds & VkExternalConstants.AndroidHardwareBuffer) == 0u
                || !runtime.Runtime.Dispatch.ForeignQueueFamily {
                return GpuSurfaceImportResult(GpuSurfaceStatus.Unsupported, detail: "VK_ANDROID_external_memory_android_hardware_buffer is unavailable")
            }
            let queryAhb = runtime.Runtime.Dispatch.vkGetAndroidHardwareBufferPropertiesANDROID
            if queryAhb == nil {
                return GpuSurfaceImportResult(GpuSurfaceStatus.Unsupported, detail: "VK_ANDROID_external_memory_android_hardware_buffer is unavailable")
            }
            AndroidHardwareBufferHandle.Describe(buffer, out var desc)
            if desc.width == 0u || desc.height == 0u
                || desc.width > uint32(Int32.MaxValue) || desc.height > uint32(Int32.MaxValue)
                || desc.layers != 1u
                || desc.format == AhbFormatBlob
                || (desc.usage & AhbUsageGpuSampled) == 0uL
                || (desc.usage & (AhbUsageProtected | AhbUsageCubeMap)) != 0uL {
                return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat)
            }
            var formatProps = VkAndroidHardwareBufferFormatPropertiesANDROID{
                sType: VkExternalConstants.AndroidHardwareBufferFormatProperties }
            var ahbProps = VkAndroidHardwareBufferPropertiesANDROID{
                sType: VkExternalConstants.AndroidHardwareBufferProperties, pNext: *void(&formatProps) }
            let propResult = queryAhb(runtime.Runtime.Device, buffer, &ahbProps)
            if propResult == VkConstants.VK_ERROR_DEVICE_LOST { return GpuSurfaceImportResult(GpuSurfaceStatus.DeviceLost) }
            if propResult != VkConstants.VK_SUCCESS { return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat) }
            if formatProps.format != VkConstants.VK_FORMAT_R8G8B8A8_UNORM
                && formatProps.format != VkConstants.VK_FORMAT_B8G8R8A8_UNORM {
                return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat)
            }
            let requiredFeatures = uint32(VkConstants.VK_FORMAT_FEATURE_SAMPLED_IMAGE_BIT)
                | uint32(VkConstants.VK_FORMAT_FEATURE_SAMPLED_IMAGE_FILTER_LINEAR_BIT)
            if (formatProps.formatFeatures & requiredFeatures) != requiredFeatures
                || ahbProps.memoryTypeBits == 0u || ahbProps.allocationSize == 0uL {
                return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat)
            }
            let isRgbx = desc.format == AhbFormatRgbx8888
            if isRgbx && !runtime.Runtime.Dispatch.ImageViewFormatSwizzle {
                return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat)
            }
            var externalInfo = VkPhysicalDeviceExternalImageFormatInfo{
                sType: VkExternalConstants.ExternalImageFormatInfo,
                handleType: VkExternalConstants.AndroidHardwareBuffer }
            var request = VkPhysicalDeviceImageFormatInfo2{
                sType: VkExternalConstants.PhysicalDeviceImageFormatInfo2, pNext: *void(&externalInfo),
                format: formatProps.format, imageType: VkConstants.VK_IMAGE_TYPE_2D,
                tiling: VkConstants.VK_IMAGE_TILING_OPTIMAL, usage: uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT) }
            var externalProperties = VkExternalImageFormatProperties{ sType: VkExternalConstants.ExternalImageFormatProperties }
            var properties = VkImageFormatProperties2{
                sType: VkExternalConstants.ImageFormatProperties2, pNext: *void(&externalProperties) }
            let queryFormat = runtime.Runtime.InstanceDispatch.vkGetPhysicalDeviceImageFormatProperties2
            if queryFormat(runtime.Runtime.PhysicalDevice, &request, &properties) != VkConstants.VK_SUCCESS
                || (externalProperties.externalMemoryProperties.externalMemoryFeatures & VkExternalConstants.ExternalMemoryFeatureImportable) == 0u
                || desc.width > properties.maxExtent.width || desc.height > properties.maxExtent.height {
                return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat)
            }
            let retained = AndroidHardwareBufferHandle(buffer)
            var image VulkanExternalImage?
            var succeeded bool = false
            try {
                let imported = VulkanExternalImage(runtime, int32(desc.width), int32(desc.height), formatProps.format)
                image = imported
                imported.IsAndroidHardwareBuffer = true
                imported.forceOpaqueAlpha = isRgbx
                imported.storage = retained
                imported.CreateAndroid(buffer, ahbProps)
                succeeded = true
                return GpuSurfaceImportResult(GpuSurfaceStatus.Success, GpuSurfaceTexture(imported))
            } catch (error System.Runtime.InteropServices.ExternalException) {
                return GpuSurfaceImportResult(if error.ErrorCode == int32(VkConstants.VK_ERROR_DEVICE_LOST) {
                    GpuSurfaceStatus.DeviceLost
                } else { GpuSurfaceStatus.Failed }, detail: error.Message)
            } catch (error InvalidOperationException) {
                return GpuSurfaceImportResult(GpuSurfaceStatus.Failed, detail: error.Message)
            } finally {
                if !succeeded {
                    if let imported = image { imported.Dispose() } else { retained.Dispose() }
                }
            }
        }
    }

    private func CreateAndroid(buffer nint, ahbProps VkAndroidHardwareBufferPropertiesANDROID) {
        let dispatch = Runtime.Runtime.Dispatch
        let device = Runtime.Runtime.Device
        var externalInfo = VkExternalMemoryImageCreateInfo{
            sType: VkExternalConstants.ExternalMemoryImageCreateInfo,
            handleTypes: VkExternalConstants.AndroidHardwareBuffer }
        var imageInfo = VkImageCreateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO, pNext: *void(&externalInfo),
            imageType: VkConstants.VK_IMAGE_TYPE_2D, format: Format,
            extent: VkExtent3D{ width: uint32(Width), height: uint32(Height), depth: 1u },
            mipLevels: 1u, arrayLayers: 1u, samples: VkConstants.VK_SAMPLE_COUNT_1_BIT,
            tiling: VkConstants.VK_IMAGE_TILING_OPTIMAL, usage: uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT),
            sharingMode: VkConstants.VK_SHARING_MODE_EXCLUSIVE, initialLayout: VkConstants.VK_IMAGE_LAYOUT_UNDEFINED }
        let createImage = dispatch.vkCreateImage
        var createdImage VkImage
        let imageResult = createImage(device, &imageInfo, nil, &createdImage)
        Image = createdImage
        Check(imageResult, "Android hardware buffer image creation failed")
        let memoryTypeIndex = Runtime.Runtime.MemoryAllocator.SelectMemoryType(
            ahbProps.memoryTypeBits,
            VulkanMemoryPolicy(0u, uint32(VkConstants.VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT))
        ).memoryTypeIndex
        var dedicatedInfo = VkMemoryDedicatedAllocateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_DEDICATED_ALLOCATE_INFO, image: Image }
        var importInfo = VkImportAndroidHardwareBufferInfoANDROID{
            sType: VkExternalConstants.ImportAndroidHardwareBufferInfo, pNext: *void(&dedicatedInfo), buffer: buffer }
        var allocationInfo = VkMemoryAllocateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO, pNext: *void(&importInfo),
            allocationSize: ahbProps.allocationSize, memoryTypeIndex: memoryTypeIndex }
        let allocate = dispatch.vkAllocateMemory
        var importedMemory VkDeviceMemory
        let memoryResult = allocate(device, &allocationInfo, nil, &importedMemory)
        memory = importedMemory
        Check(memoryResult, "Android hardware buffer memory import failed")
        var bindInfo = VkBindImageMemoryInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_BIND_IMAGE_MEMORY_INFO, image: Image, memory: memory }
        let bind = dispatch.vkBindImageMemory2
        Check(bind(device, 1u, &bindInfo), "Android hardware buffer memory binding failed")
        CreateView()
    }
}
