package Goo

import System
import System.Diagnostics
import System.Runtime.InteropServices

internal unsafe class VulkanPipelineFactory {
  shared {
    internal func CreateShaderModule(
      device VkDevice,
      dispatch VkDeviceDispatch,
      objectAccounting VulkanObjectAccounting?,
      code []uint8,
      artifactName string) VkShaderModule{
        if code.Length == 0 || (code.Length & 3) != 0 {
          throw ArgumentException("SPIR-V code must be non-empty and word-aligned", "code")
        }
        var module VkShaderModule = VkShaderModule.Null
        var accounted bool = false
        fixed pinned *uint8 = code {
          var info = VkShaderModuleCreateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO,
            codeSize: nuint(code.Length),
            pCode: *uint32(pinned),
          }
          try {
            let createShaderModule = dispatch.vkCreateShaderModule
            let recorder = FrameRecorder.Current
            let start = if recorder != nil { Stopwatch.GetTimestamp() } else { 0L }
            let result = createShaderModule(device, &info, nil, &module)
            if let trace = recorder {
              let id = trace.NativeResource(FrameResourceKind.Shader, uint64(device), module.Raw)
              trace.ResourceDuration(FrameResourceKind.Shader, id, "shader.create", start,
                bytes: uint64(code.Length), device: uint64(device), result: int32(result))
              if result == VkConstants.VK_SUCCESS && module != VkShaderModule.Null {
                trace.Resource(FrameResourceKind.Shader, id, VulkanDiagnosticEventIds.ResourceCreate,
                  "shader.module", name: artifactName, bytes: uint64(code.Length), device: uint64(device))
              }
            }
            if result != VkConstants.VK_SUCCESS || module == VkShaderModule.Null {
              throw InvalidOperationException(
                "vkCreateShaderModule failed for " + artifactName + ": " + result.ToString())
            }
            if let accounting = objectAccounting {
              accounting.Allocate()
              accounted = true
            }
            return module
          } catch (error Exception) {
            if module != VkShaderModule.Null {
              try {
                VulkanNativeHandleDestroyer.DestroyShaderModule(device, dispatch.vkDestroyShaderModule, nil, ref module)
              } catch (cleanup Exception) { }
            }
            if accounted {
              if let accounting = objectAccounting {
                try { accounting.Release() } catch (cleanup Exception) { }
              }
            }
            rethrow
          }
        }
      }

    internal func CreateLayout(
      device VkDevice,
      dispatch VkDeviceDispatch,
      objectAccounting VulkanObjectAccounting?,
      setLayouts ReadOnlySpan[VkDescriptorSetLayout],
      pushStageFlags VkShaderStageFlags = 0u,
      pushConstantBytes uint32 = 0u) VkPipelineLayout {
        fixed layouts *VkDescriptorSetLayout = setLayouts {
          if pushConstantBytes > 0u {
            var pushRange = VkPushConstantRange{
              stageFlags: pushStageFlags,
              offset: 0u,
              size: pushConstantBytes,
            }
            return CreateLayout(device, dispatch, objectAccounting, layouts, uint32(setLayouts.Length), &pushRange, 1u)
          }
          return CreateLayout(device, dispatch, objectAccounting, layouts, uint32(setLayouts.Length), nil, 0u)
        }
      }

    internal func CreateLayout(
      device VkDevice,
      dispatch VkDeviceDispatch,
      objectAccounting VulkanObjectAccounting?,
      setLayouts * VkDescriptorSetLayout,
      setLayoutCount uint32,
      pushConstantRanges * VkPushConstantRange,
      pushConstantRangeCount uint32) VkPipelineLayout{
        if setLayoutCount > 0u && setLayouts == nil { throw ArgumentNullException("setLayouts") }
        if pushConstantRangeCount > 0u && pushConstantRanges == nil { throw ArgumentNullException("pushConstantRanges") }
        var layout VkPipelineLayout = VkPipelineLayout.Null
        var accounted bool = false
        var info = VkPipelineLayoutCreateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO,
          setLayoutCount: setLayoutCount,
          pSetLayouts: setLayouts,
          pushConstantRangeCount: pushConstantRangeCount,
          pPushConstantRanges: pushConstantRanges,
        }
        try {
          let createPipelineLayout = dispatch.vkCreatePipelineLayout
          let result = createPipelineLayout(device, &info, nil, &layout)
          if result != VkConstants.VK_SUCCESS || layout == VkPipelineLayout.Null {
            throw InvalidOperationException("vkCreatePipelineLayout failed: " + result.ToString())
          }
          if let accounting = objectAccounting {
            accounting.Allocate()
            accounted = true
          }
          return layout
        } catch (error Exception) {
          if layout != VkPipelineLayout.Null {
            let destroyPipelineLayout = dispatch.vkDestroyPipelineLayout
            try { destroyPipelineLayout(device, layout, nil) } catch (cleanup Exception) { }
          }
          if accounted {
            if let accounting = objectAccounting {
              try { accounting.Release() } catch (cleanup Exception) { }
            }
          }
          rethrow
        }
      }

    internal func CreateCompute(
      device VkDevice,
      dispatch VkDeviceDispatch,
      pipelineCache VulkanPipelineCache,
      objectAccounting VulkanObjectAccounting?,
      computeModule VkShaderModule,
      layout VkPipelineLayout) VkPipeline {
        let entryPoint *int8 = stackalloc[5]int8
        WriteMainEntryPoint(entryPoint)
        var info = VkComputePipelineCreateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO,
          stage: VkPipelineShaderStageCreateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO,
            stage: VkConstants.VK_SHADER_STAGE_COMPUTE_BIT,
            module: computeModule,
            pName: entryPoint,
          },
          layout: layout,
          basePipelineIndex: -1,
        }
        var pipeline VkPipeline = VkPipeline.Null
        var accounted bool = false
        try {
          let result = pipelineCache.CreateComputePipeline(&info, &pipeline)
          if result != VkConstants.VK_SUCCESS || pipeline == VkPipeline.Null {
            throw InvalidOperationException("vkCreateComputePipelines failed: " + result.ToString())
          }
          if let accounting = objectAccounting {
            accounting.Allocate()
            accounted = true
          }
          return pipeline
        } catch (error Exception) {
          if pipeline != VkPipeline.Null {
            try {
              VulkanNativeHandleDestroyer.DestroyPipeline(device, dispatch.vkDestroyPipeline, nil, ref pipeline)
            } catch (cleanup Exception) { }
          }
          if accounted {
            if let accounting = objectAccounting {
              try { accounting.Release() } catch (cleanup Exception) { }
            }
          }
          rethrow
        }
      }

    internal func CreateGraphics(
      device VkDevice,
      dispatch VkDeviceDispatch,
      pipelineCache VulkanPipelineCache,
      objectAccounting VulkanObjectAccounting?,
      vertexModule VkShaderModule,
      fragmentModule VkShaderModule,
      layout VkPipelineLayout,
      targetFormat VkFormat,
      topology VkPrimitiveTopology,
      blendingEnabled bool,
      colorWriteMask uint32,
      vertexSpecialization *VkSpecializationInfo
    ) VkPipeline{
        let entryPoint *int8 = stackalloc[5]int8
        WriteMainEntryPoint(entryPoint)
        let stages *VkPipelineShaderStageCreateInfo = stackalloc[2]VkPipelineShaderStageCreateInfo
        stages[0] = VkPipelineShaderStageCreateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO,
          stage: VkConstants.VK_SHADER_STAGE_VERTEX_BIT,
          module: vertexModule,
          pName: entryPoint,
          pSpecializationInfo: vertexSpecialization,
        }
        stages[1] = VkPipelineShaderStageCreateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO,
          stage: VkConstants.VK_SHADER_STAGE_FRAGMENT_BIT,
          module: fragmentModule,
          pName: entryPoint,
        }
        var vertexInput = VkPipelineVertexInputStateCreateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_VERTEX_INPUT_STATE_CREATE_INFO,
        }
        var inputAssembly = VkPipelineInputAssemblyStateCreateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_INPUT_ASSEMBLY_STATE_CREATE_INFO,
          topology: topology,
          primitiveRestartEnable: if topology == VkConstants.VK_PRIMITIVE_TOPOLOGY_TRIANGLE_STRIP {
            VkConstants.VK_TRUE
          } else {
            VkConstants.VK_FALSE
          },
        }
        var viewportState = VkPipelineViewportStateCreateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_VIEWPORT_STATE_CREATE_INFO,
          viewportCount: 1u,
          scissorCount: 1u,
        }
        var rasterization = VkPipelineRasterizationStateCreateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_RASTERIZATION_STATE_CREATE_INFO,
          polygonMode: VkConstants.VK_POLYGON_MODE_FILL,
          cullMode: uint32(VkConstants.VK_CULL_MODE_NONE),
          frontFace: VkConstants.VK_FRONT_FACE_COUNTER_CLOCKWISE,
          lineWidth: 1.0F,
        }
        var multisample = VkPipelineMultisampleStateCreateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_MULTISAMPLE_STATE_CREATE_INFO,
          rasterizationSamples: VkConstants.VK_SAMPLE_COUNT_1_BIT,
        }
        var colorBlendAttachment = VkPipelineColorBlendAttachmentState{
          blendEnable: if blendingEnabled { VkConstants.VK_TRUE } else { VkConstants.VK_FALSE },
          srcColorBlendFactor: VkConstants.VK_BLEND_FACTOR_ONE,
          dstColorBlendFactor: VkConstants.VK_BLEND_FACTOR_ONE_MINUS_SRC_ALPHA,
          colorBlendOp: VkConstants.VK_BLEND_OP_ADD,
          srcAlphaBlendFactor: VkConstants.VK_BLEND_FACTOR_ONE,
          dstAlphaBlendFactor: VkConstants.VK_BLEND_FACTOR_ONE_MINUS_SRC_ALPHA,
          alphaBlendOp: VkConstants.VK_BLEND_OP_ADD,
          colorWriteMask: colorWriteMask,
        }
        var colorBlend = VkPipelineColorBlendStateCreateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_COLOR_BLEND_STATE_CREATE_INFO,
          logicOpEnable: VkConstants.VK_FALSE,
          logicOp: VkConstants.VK_LOGIC_OP_COPY,
          attachmentCount: 1u,
          pAttachments: &colorBlendAttachment,
        }
        let dynamicStates *VkDynamicState = stackalloc[2]VkDynamicState
        dynamicStates[0] = VkConstants.VK_DYNAMIC_STATE_VIEWPORT
        dynamicStates[1] = VkConstants.VK_DYNAMIC_STATE_SCISSOR
        var dynamicState = VkPipelineDynamicStateCreateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_DYNAMIC_STATE_CREATE_INFO,
          dynamicStateCount: 2u,
          pDynamicStates: dynamicStates,
        }
        var pipelineColorFormat = targetFormat
        var pipelineRendering = VkPipelineRenderingCreateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_RENDERING_CREATE_INFO,
          colorAttachmentCount: 1u,
          pColorAttachmentFormats: &pipelineColorFormat,
        }
        var info = VkGraphicsPipelineCreateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_GRAPHICS_PIPELINE_CREATE_INFO,
          pNext: *void(&pipelineRendering),
          stageCount: 2u,
          pStages: stages,
          pVertexInputState: &vertexInput,
          pInputAssemblyState: &inputAssembly,
          pViewportState: &viewportState,
          pRasterizationState: &rasterization,
          pMultisampleState: &multisample,
          pColorBlendState: &colorBlend,
          pDynamicState: &dynamicState,
          layout: layout,
          renderPass: VkRenderPass.Null,
        }
        var pipeline VkPipeline = VkPipeline.Null
        var accounted bool = false
        try {
          let result = pipelineCache.CreateGraphicsPipelines(1u, &info, &pipeline)
          if result != VkConstants.VK_SUCCESS || pipeline == VkPipeline.Null {
            throw InvalidOperationException("vkCreateGraphicsPipelines failed: " + result.ToString())
          }
          if let accounting = objectAccounting {
            accounting.Allocate()
            accounted = true
          }
          return pipeline
        } catch (error Exception) {
          if pipeline != VkPipeline.Null {
            try {
              VulkanNativeHandleDestroyer.DestroyPipeline(device, dispatch.vkDestroyPipeline, nil, ref pipeline)
            } catch (cleanup Exception) { }
          }
          if accounted {
            if let accounting = objectAccounting {
              try { accounting.Release() } catch (cleanup Exception) { }
            }
          }
          rethrow
        }
      }

    private func WriteMainEntryPoint(destination *int8) {
      destination[0] = int8('m')
      destination[1] = int8('a')
      destination[2] = int8('i')
      destination[3] = int8('n')
      destination[4] = 0
    }
  }
}
