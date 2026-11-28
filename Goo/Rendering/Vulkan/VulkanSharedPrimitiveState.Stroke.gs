package Goo

import System

internal unsafe sealed partial class VulkanSharedPrimitiveState {
    private var strokeFragmentModule VkShaderModule
    private var strokeDescriptorLayout VkDescriptorSetLayout
    private var strokePipelineLayout VkPipelineLayout
    private var strokeRgbaPipeline VkPipeline
    private var strokeBgraPipeline VkPipeline

    internal prop StrokeDescriptorSetLayout VkDescriptorSetLayout {
        get {
            EnsureOpen()
            return strokeDescriptorLayout
        }
    }

    internal prop StrokePipelineLayout VkPipelineLayout {
        get {
            EnsurePathStrokes()
            return strokePipelineLayout
        }
    }

    internal func StrokePipelineFor(format VkFormat) VkPipeline {
        if format == VkConstants.VK_FORMAT_R8G8B8A8_UNORM {
            return ResolveStrokePipeline(ref strokeRgbaPipeline, format)
        }
        if format == VkConstants.VK_FORMAT_B8G8R8A8_UNORM {
            return ResolveStrokePipeline(ref strokeBgraPipeline, format)
        }
        throw ArgumentOutOfRangeException("format")
    }

    private func ResolveStrokePipeline(ref pipeline VkPipeline, format VkFormat) VkPipeline {
        lock (strokePipelineGate) {
            EnsurePathStrokes()
            if pipeline == VkPipeline.Null {
                pipeline = VulkanPipelineFactory.CreateGraphics(
                    device,
                    dispatch,
                    pipelineCache,
                    objectAccounting,
                    pathVertexModule,
                    strokeFragmentModule,
                    strokePipelineLayout,
                    format,
                    VkConstants.VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST,
                    true,
                    uint32(
                        VkConstants.VK_COLOR_COMPONENT_R_BIT
                        | VkConstants.VK_COLOR_COMPONENT_G_BIT | VkConstants.VK_COLOR_COMPONENT_B_BIT
                        | VkConstants.VK_COLOR_COMPONENT_A_BIT
                    ),
                    nil
                )
                profileTraceId = nil
            }
            return pipeline
        }
    }

    private func EnsurePathStrokes() {
        lock (strokePipelineGate) {
            EnsureOpen()
            if strokePipelineLayout != VkPipelineLayout.Null {
                return
            }
            try {
                if strokeFragmentModule == VkShaderModule.Null {
                    strokeFragmentModule = CreateShaderModule(
                        LoadShaderCode("path_stroke.frag.spv"),
                        "path_stroke.frag.spv"
                    )
                }
                let graphicsLayouts *VkDescriptorSetLayout = stackalloc[3]VkDescriptorSetLayout
                graphicsLayouts[0] = pathDescriptorSetLayout
                graphicsLayouts[1] = clipDescriptorSetLayout
                graphicsLayouts[2] = strokeDescriptorLayout
                var drawRange = VkPushConstantRange{
                    stageFlags: uint32(VkConstants.VK_SHADER_STAGE_VERTEX_BIT)
                    | uint32(VkConstants.VK_SHADER_STAGE_FRAGMENT_BIT),
                    size: 80u,
                }
                strokePipelineLayout = VulkanPipelineFactory.CreateLayout(
                    device,
                    dispatch,
                    objectAccounting,
                    graphicsLayouts,
                    3u,
                    &drawRange,
                    1u
                )
                profileTraceId = nil
            } catch (error Exception) {
                DestroyLazyStrokeResources()
                rethrow
            }
        }
    }

    private func DestroyLazyStrokeResources() {
        VulkanNativeHandleDestroyer.DestroyPipeline(
            device,
            dispatch.vkDestroyPipeline,
            objectAccounting,
            ref strokeRgbaPipeline
        )
        VulkanNativeHandleDestroyer.DestroyPipeline(
            device,
            dispatch.vkDestroyPipeline,
            objectAccounting,
            ref strokeBgraPipeline
        )
        VulkanNativeHandleDestroyer.DestroyPipelineLayout(
            device,
            dispatch.vkDestroyPipelineLayout,
            objectAccounting,
            ref strokePipelineLayout
        )
        VulkanNativeHandleDestroyer.DestroyShaderModule(
            device,
            dispatch.vkDestroyShaderModule,
            objectAccounting,
            ref strokeFragmentModule
        )
    }

    private func DisposePathStrokes() {
        DestroyLazyStrokeResources()
        VulkanNativeHandleDestroyer.DestroyDescriptorSetLayout(
            device,
            dispatch.vkDestroyDescriptorSetLayout,
            objectAccounting,
            ref strokeDescriptorLayout
        )
    }
}
