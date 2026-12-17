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
            let dispatch = runtime.Runtime.Dispatch
            if !OperatingSystem.IsAndroid()
                || (dispatch.ExternalMemoryKinds & VkExternalConstants.AndroidHardwareBuffer) == 0u
                || !dispatch.ForeignQueueFamily || dispatch.vkGetAndroidHardwareBufferPropertiesANDROID == nil {
                return GpuSurfaceImportResult(GpuSurfaceStatus.Unsupported,
                    detail: "VK_ANDROID_external_memory_android_hardware_buffer is unavailable")
            }
            AndroidHardwareBufferHandle.Describe(buffer, out var desc)
            if desc.width == 0u || desc.height == 0u
                || desc.width > uint32(Int32.MaxValue) || desc.height > uint32(Int32.MaxValue)
                || desc.layers != 1u || desc.format == AhbFormatBlob
                || (desc.usage & AhbUsageGpuSampled) == 0uL
                || (desc.usage & (AhbUsageProtected | AhbUsageCubeMap)) != 0uL {
                return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat)
            }
            var formatProps = VkAndroidHardwareBufferFormatPropertiesANDROID{
                sType: VkExternalConstants.AndroidHardwareBufferFormatProperties,
            }
            var ahbProps = VkAndroidHardwareBufferPropertiesANDROID{
                sType: VkExternalConstants.AndroidHardwareBufferProperties, pNext: *void(&formatProps),
            }
            let propResult = dispatch.vkGetAndroidHardwareBufferPropertiesANDROID(runtime.Runtime.Device, buffer, &ahbProps)
            if propResult == VkConstants.VK_ERROR_DEVICE_LOST { return GpuSurfaceImportResult(GpuSurfaceStatus.DeviceLost) }
            let requiredFeatures = uint32(VkConstants.VK_FORMAT_FEATURE_SAMPLED_IMAGE_BIT)
                | uint32(VkConstants.VK_FORMAT_FEATURE_SAMPLED_IMAGE_FILTER_LINEAR_BIT)
            let isRgbx = desc.format == AhbFormatRgbx8888
            if propResult != VkConstants.VK_SUCCESS
                || (formatProps.format != VkConstants.VK_FORMAT_R8G8B8A8_UNORM
                    && formatProps.format != VkConstants.VK_FORMAT_B8G8R8A8_UNORM)
                || (formatProps.formatFeatures & requiredFeatures) != requiredFeatures
                || ahbProps.memoryTypeBits == 0u || ahbProps.allocationSize == 0uL
                || (isRgbx && !dispatch.ImageViewFormatSwizzle)
                || !DriverImports(runtime, VkExternalConstants.AndroidHardwareBuffer, formatProps.format, formatProps.format,
                    VkConstants.VK_IMAGE_TILING_OPTIMAL, uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT), 0uL, out var maxExtent, out _)
                || desc.width > maxExtent.width || desc.height > maxExtent.height {
                return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat)
            }
            return RunImport(runtime, int32(desc.width), int32(desc.height), formatProps.format,
                AndroidHardwareBufferHandle(buffer), (img VulkanExternalImage) -> {
                    img.IsAndroidHardwareBuffer = true
                    img.forceOpaqueAlpha = isRgbx
                    img.CreateAndroid(buffer, ahbProps)
                })
        }
    }

    private func CreateAndroid(buffer nint, ahbProps VkAndroidHardwareBufferPropertiesANDROID) {
        var externalInfo = VkExternalMemoryImageCreateInfo{
            sType: VkExternalConstants.ExternalMemoryImageCreateInfo, handleTypes: VkExternalConstants.AndroidHardwareBuffer,
        }
        CreateImage2D(*void(&externalInfo), Format, VkConstants.VK_IMAGE_TILING_OPTIMAL,
            uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT), 0u, "Android hardware buffer image creation failed")
        let memPolicy = VulkanMemoryPolicy(0u, uint32(VkConstants.VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT))
        let memoryTypeIndex = Runtime.Runtime.MemoryAllocator.SelectMemoryType(
            ahbProps.memoryTypeBits, memPolicy).memoryTypeIndex
        var dedicatedInfo = VkMemoryDedicatedAllocateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_DEDICATED_ALLOCATE_INFO, image: Image,
        }
        var importInfo = VkImportAndroidHardwareBufferInfoANDROID{
            sType: VkExternalConstants.ImportAndroidHardwareBufferInfo, pNext: *void(&dedicatedInfo), buffer: buffer,
        }
        AllocateAndBind(*void(&importInfo), ahbProps.allocationSize, memoryTypeIndex, 0uL,
            "Android hardware buffer memory import failed", "Android hardware buffer memory binding failed")
        CreateView()
    }
}
