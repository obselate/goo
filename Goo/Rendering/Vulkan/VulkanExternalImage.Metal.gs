package Goo

import Goo.Embedding
import System

internal unsafe sealed partial class VulkanExternalImage {
    shared {
        private const CvPixelFormatBgra uint32 = 0x42475241u
        private const CvPixelFormatRgba uint32 = 0x52474241u
        private const MtlTextureType2D uint64 = 2uL
        private const MtlStorageModeMemoryless uint64 = 3uL
        private const MtlTextureUsageShaderRead uint64 = 1uL
        private const MtlPixelFormatRgba8Unorm uint64 = 70uL
        private const MtlPixelFormatBgra8Unorm uint64 = 80uL

        internal func ImportMetal(runtime VulkanSharedLease, value nint, surface bool) GpuSurfaceImportResult {
            if !OperatingSystem.IsMacOS() || !runtime.Runtime.Dispatch.MetalObjects {
                return GpuSurfaceImportResult(GpuSurfaceStatus.Unsupported, detail: "VK_EXT_metal_objects is unavailable")
            }
            let retained = MetalObjectHandle(value, surface)
            var kept = false
            try {
                let width = if surface { MetalObjectHandle.SurfaceWidth(value) } else { MetalObjectHandle.Integer(value, "width") }
                let height = if surface { MetalObjectHandle.SurfaceHeight(value) } else { MetalObjectHandle.Integer(value, "height") }
                if width == 0uL || height == 0uL || width > uint64(Int32.MaxValue) || height > uint64(Int32.MaxValue) {
                    return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat)
                }
                var format int32
                if surface {
                    if MetalObjectHandle.SurfacePlaneCount(value) > 1uL || MetalObjectHandle.SurfaceElementBytes(value) != 4uL {
                        return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat)
                    }
                    format = switch MetalObjectHandle.SurfaceFormat(value) {
                        case CvPixelFormatBgra: VkConstants.VK_FORMAT_B8G8R8A8_UNORM
                        case CvPixelFormatRgba: VkConstants.VK_FORMAT_R8G8B8A8_UNORM
                        default: 0
                    }
                } else {
                    if !MetalObjectHandle.SameDevice(value, runtime.Runtime.Dispatch.MetalDevice) {
                        return GpuSurfaceImportResult(GpuSurfaceStatus.WrongDevice)
                    }
                    let usage = MetalObjectHandle.Integer(value, "usage")
                    if MetalObjectHandle.Integer(value, "textureType") != MtlTextureType2D
                        || MetalObjectHandle.Integer(value, "depth") != 1uL
                        || MetalObjectHandle.Integer(value, "mipmapLevelCount") != 1uL
                        || MetalObjectHandle.Integer(value, "arrayLength") != 1uL
                        || MetalObjectHandle.Integer(value, "sampleCount") != 1uL
                        || MetalObjectHandle.Integer(value, "storageMode") == MtlStorageModeMemoryless
                        || (usage != 0uL && (usage & MtlTextureUsageShaderRead) == 0uL) {
                        return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat)
                    }
                    format = switch MetalObjectHandle.Integer(value, "pixelFormat") {
                        case MtlPixelFormatRgba8Unorm: VkConstants.VK_FORMAT_R8G8B8A8_UNORM
                        case MtlPixelFormatBgra8Unorm: VkConstants.VK_FORMAT_B8G8R8A8_UNORM
                        default: 0
                    }
                }
                if format == 0 || QueryMaxExtent(runtime, format, VkConstants.VK_IMAGE_TILING_OPTIMAL,
                    uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT), 0u, nil, nil, out var maxExtent) != VkConstants.VK_SUCCESS
                    || width > uint64(maxExtent.width) || height > uint64(maxExtent.height) {
                    return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat)
                }
                kept = true
                return RunImport(runtime, int32(width), int32(height), format, retained,
                    (img VulkanExternalImage) -> { img.CreateMetal(value, surface) })
            } finally { if !kept { retained.Dispose() } }
        }
    }

    private func CreateMetal(value nint, surface bool) {
        var textureInfo = VkImportMetalTextureInfoEXT{
            sType: VkExternalConstants.ImportMetalTextureInfo, plane: VkExternalConstants.ImageAspectPlane0, mtlTexture: value,
        }
        var surfaceInfo = VkImportMetalIOSurfaceInfoEXT{ sType: VkExternalConstants.ImportMetalIoSurfaceInfo, ioSurface: value }
        CreateImage2D(if surface { *void(&surfaceInfo) } else { *void(&textureInfo) }, Format,
            VkConstants.VK_IMAGE_TILING_OPTIMAL, uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT), 0u, "Metal image import failed")
        if surface { BindSurfaceMemory() }
        CreateView()
    }

    private func BindSurfaceMemory() {
        var request = VkImageMemoryRequirementsInfo2{
            sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_REQUIREMENTS_INFO_2, image: Image,
        }
        var requirements = VkMemoryRequirements2{ sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_REQUIREMENTS_2 }
        let dispatch = Runtime.Runtime.Dispatch
        dispatch.vkGetImageMemoryRequirements2(Runtime.Runtime.Device, &request, &requirements)
        let typeBits = requirements.memoryRequirements.memoryTypeBits
        var memoryType = 0u
        while memoryType < 32u && (typeBits & (1u << int32(memoryType))) == 0u { memoryType++ }
        if memoryType == 32u { throw InvalidOperationException("IOSurface memory type is unavailable") }
        var dedicated = VkMemoryDedicatedAllocateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_DEDICATED_ALLOCATE_INFO, image: Image,
        }
        AllocateAndBind(*void(&dedicated), requirements.memoryRequirements.size, memoryType, 0uL,
            "IOSurface memory binding allocation failed", "IOSurface memory binding failed")
    }
}
