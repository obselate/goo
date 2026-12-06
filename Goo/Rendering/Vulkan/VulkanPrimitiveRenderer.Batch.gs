package Goo

import System

internal unsafe partial class VulkanPrimitiveRenderer {
    private const PrimitiveVertexCount uint32 = 4u

    private var pendingPrimitivePipeline VkPipeline
    private var pendingPrimitiveFirstRecord uint32
    private var pendingPrimitiveRecordCount uint32
    private var pendingPrimitiveUsesBatchedLayout bool
    private var pendingBatchHasSampled bool
    private var pendingDiagStroke bool
    private var pendingTextPipeline VkPipeline
    private var pendingTextAtlasId ResourceId
    private var pendingTextFirstInstance uint32
    private var pendingTextInstanceCount uint32
    private var pendingTextScrollPixelX float32
    private var pendingTextScrollPixelY float32
    private var pendingTextScissorChainId uint32
    private var recordDrawCallCount uint64

    private var currentDitherOffsetX float32
    private var currentDitherOffsetY float32
    private var batchedPassConstantsValid bool
    private var pushedPassOriginX float32
    private var pushedPassOriginY float32
    private var pushedPassExtentW uint32
    private var pushedPassExtentH uint32
    private var pushedPassDitherX float32
    private var pushedPassDitherY float32

    private func ResetPrimitiveBatching() {
        pendingPrimitivePipeline = VkPipeline.Null
        pendingPrimitiveFirstRecord = 0u
        pendingPrimitiveRecordCount = 0u
        pendingPrimitiveUsesBatchedLayout = false
        pendingBatchHasSampled = false
        pendingDiagStroke = false
        pendingTextInstanceCount = 0u
        pendingTextScissorChainId = 0u
        recordDrawCallCount = 0uL
        currentDitherOffsetX = 0.0F
        currentDitherOffsetY = 0.0F
        batchedPassConstantsValid = false
    }

    private func CanAppendPrimitiveDraw(pipeline VkPipeline) bool ->
        pendingPrimitiveRecordCount > 0u
        && pendingPrimitiveUsesBatchedLayout
        && pendingPrimitivePipeline == pipeline
        && uint64(pendingPrimitiveFirstRecord) + uint64(pendingPrimitiveRecordCount) == uint64(primitiveRecordOrdinal)

    private func PipelineUsesSampledSet(pipeline VkPipeline) bool ->
        pipeline == primitivePipelines.BatchedUiFastPipeline
        || pipeline == primitivePipelines.BatchedUiPipeline

    private func PipelineUsesStrokeSet(pipeline VkPipeline) bool ->
        pipeline == primitivePipelines.BatchedUiPipeline
        || pipeline == primitivePipelines.PathStrokePipeline

    private func BindBatchPipeline(commandBuffer VkCommandBuffer, pipeline VkPipeline, usesBatchedLayout bool) {
        if activePipeline == pipeline { return }
        let bindPipeline = dispatch.vkCmdBindPipeline
        bindPipeline(commandBuffer, VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS, pipeline)
        recordPipelineChangeCount++
        activePipeline = pipeline
        if usesBatchedLayout {
            if !PipelineUsesSampledSet(pipeline) { ClearSampledDescriptor() }
            if !PipelineUsesStrokeSet(pipeline) { strokeDescriptorBound = false }
        }
    }

    private func EnsurePrimitiveBatchDescriptors(
        commandBuffer VkCommandBuffer,
        layout VkPipelineLayout,
        clipSetIndex uint32
    ) {
        EnsureDescriptorLayout(layout)
        EnsurePrimitiveDescriptor(commandBuffer, layout)
        if clipSetIndex != uint32.MaxValue {
            EnsureClipDescriptorAt(commandBuffer, layout, clipSetIndex)
        }
    }

    private func SelectBatchedUiPipeline() VkPipeline {
        if primitivePrepass { return VkPipeline.Null }
        let hasPathBand = !forceZeroScissor
            && currentDrawClipChainId > 0
            && scissorTable.ChainHasPathBand(uint32(currentDrawClipChainId))
        return hasPathBand ? primitivePipelines.BatchedUiPipeline : primitivePipelines.BatchedUiFastPipeline
    }

    private func QueuePathDraw(commandBuffer VkCommandBuffer, isStroke bool, count uint32) {
        if count == 0u { return }
        let pathPipe = primitivePipelines.PathPipeline
        let strokePipe = primitivePipelines.PathStrokePipeline
        let contiguous = pendingPrimitiveRecordCount > 0u
            && pendingPrimitiveUsesBatchedLayout
            && uint64(pendingPrimitiveFirstRecord) + uint64(pendingPrimitiveRecordCount) == uint64(primitiveRecordOrdinal)
        if contiguous && (pendingPrimitivePipeline == pathPipe || pendingPrimitivePipeline == strokePipe) {
            if isStroke && pendingPrimitivePipeline == pathPipe {
                pendingPrimitivePipeline = strokePipe
            }
            if count > uint32.MaxValue - pendingPrimitiveRecordCount {
                throw OverflowException("Vulkan primitive batch record count overflow")
            }
            pendingPrimitiveRecordCount += count
            primitiveRecordOrdinal += count
            return
        }
        QueuePrimitiveDraw(commandBuffer, isStroke ? strokePipe : pathPipe,
            primitivePipelines.PipelineLayout, 1u, count)
    }

    private func QueuePrimitiveDraw(
        commandBuffer VkCommandBuffer,
        pipeline VkPipeline,
        layout VkPipelineLayout,
        clipSetIndex uint32,
        count uint32 = 1u
    ) {
        if count == 0u { return }
        if CanAppendPrimitiveDraw(pipeline) {
            if count > uint32.MaxValue - pendingPrimitiveRecordCount {
                throw OverflowException("Vulkan primitive batch record count overflow")
            }
            pendingPrimitiveRecordCount += count
        } else {
            FlushPendingPrimitiveDraw(commandBuffer)
            EnsurePrimitiveBatchDescriptors(commandBuffer, layout, clipSetIndex)
            pendingPrimitivePipeline = pipeline
            pendingPrimitiveFirstRecord = primitiveRecordOrdinal
            pendingPrimitiveRecordCount = count
            pendingPrimitiveUsesBatchedLayout = layout == primitivePipelines.PipelineLayout
            pendingBatchHasSampled = false
        }
        primitiveRecordOrdinal += count
    }

    private func QueueDirectPrimitiveDraw(
        commandBuffer VkCommandBuffer,
        pipeline VkPipeline,
        layout VkPipelineLayout,
        clipSetIndex uint32
    ) {
        let slot = NextDirectDrawSlot()
        let contiguous = pendingPrimitiveRecordCount > 0u
            && !pendingPrimitiveUsesBatchedLayout
            && pendingPrimitivePipeline == pipeline
            && uint64(pendingPrimitiveFirstRecord) + uint64(pendingPrimitiveRecordCount) == uint64(slot)
        if contiguous {
            if pendingPrimitiveRecordCount == uint32.MaxValue {
                throw OverflowException("Vulkan primitive batch record count overflow")
            }
            pendingPrimitiveRecordCount++
            return
        }
        FlushPendingPrimitiveDraw(commandBuffer)
        EnsurePrimitiveBatchDescriptors(commandBuffer, layout, clipSetIndex)
        pendingPrimitivePipeline = pipeline
        pendingPrimitiveFirstRecord = slot
        pendingPrimitiveRecordCount = 1u
        pendingPrimitiveUsesBatchedLayout = false
        pendingBatchHasSampled = false
    }

    private func QueueSampledImageDraw(
        commandBuffer VkCommandBuffer,
        imageId ResourceId,
        samplerId ResourceId,
        samplerMode VulkanImageSamplerMode
    ) {
        let layout = primitivePipelines.PipelineLayout
        let pipeline = SelectBatchedUiPipeline()
        let alreadyBound = sampledDescriptorBound
            && sampledTarget == nil
            && SameResourceId(sampledImageId, imageId)
            && SameResourceId(sampledSamplerId, samplerId)
            && sampledSamplerMode == samplerMode
            && sampledGeneration == resourceGeneration
        let compatible = CanAppendPrimitiveDraw(pipeline) && (!pendingBatchHasSampled || alreadyBound)
        if !compatible {
            FlushPendingPrimitiveDraw(commandBuffer)
            EnsurePrimitiveBatchDescriptors(commandBuffer, layout, 1u)
            pendingPrimitivePipeline = pipeline
            pendingPrimitiveFirstRecord = primitiveRecordOrdinal
            pendingPrimitiveRecordCount = 0u
            pendingPrimitiveUsesBatchedLayout = true
            pendingBatchHasSampled = false
        } else {
            EnsureDescriptorLayout(layout)
        }
        if !alreadyBound {
            BindBatchPipeline(commandBuffer, pipeline, true)
            imageResources!!.BindDescriptor(
                commandBuffer, layout, imageId, samplerId, samplerMode, resourceGeneration
            )
            recordDescriptorChangeCount++
            sampledDescriptorBound = true
            sampledTarget = nil
            sampledImageId = imageId
            sampledSamplerId = samplerId
            sampledSamplerMode = samplerMode
            sampledGeneration = resourceGeneration
        }
        pendingBatchHasSampled = true
        if pendingPrimitiveRecordCount == uint32.MaxValue {
            throw OverflowException("Vulkan primitive batch record count overflow")
        }
        pendingPrimitiveRecordCount++
        primitiveRecordOrdinal++
    }

    private func QueueSampledTargetDraw(
        commandBuffer VkCommandBuffer,
        target VulkanOffscreenLayerTarget
    ) {
        let layout = primitivePipelines.PipelineLayout
        let pipeline = SelectBatchedUiPipeline()
        let alreadyBound = sampledDescriptorBound && Object.ReferenceEquals(sampledTarget, target)
        let compatible = CanAppendPrimitiveDraw(pipeline) && (!pendingBatchHasSampled || alreadyBound)
        if !compatible {
            FlushPendingPrimitiveDraw(commandBuffer)
            EnsurePrimitiveBatchDescriptors(commandBuffer, layout, 1u)
            pendingPrimitivePipeline = pipeline
            pendingPrimitiveFirstRecord = primitiveRecordOrdinal
            pendingPrimitiveRecordCount = 0u
            pendingPrimitiveUsesBatchedLayout = true
            pendingBatchHasSampled = false
        } else {
            EnsureDescriptorLayout(layout)
        }
        if !alreadyBound {
            BindBatchPipeline(commandBuffer, pipeline, true)
            var descriptorSet = target.DescriptorSet
            let bindDescriptors = dispatch.vkCmdBindDescriptorSets
            bindDescriptors(
                commandBuffer, VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS,
                layout, 0u, 1u, &descriptorSet, 0u, nil
            )
            recordDescriptorChangeCount++
            sampledDescriptorBound = true
            sampledTarget = target
            sampledImageId = ResourceId{}
            sampledSamplerId = ResourceId{}
            sampledSamplerMode = VulkanImageSamplerMode.Nearest
            sampledGeneration = 0uL
        }
        pendingBatchHasSampled = true
        if pendingPrimitiveRecordCount == uint32.MaxValue {
            throw OverflowException("Vulkan primitive batch record count overflow")
        }
        pendingPrimitiveRecordCount++
        primitiveRecordOrdinal++
    }

    private func FlushPendingPrimitiveDraw(commandBuffer VkCommandBuffer) {
        FlushPendingPrimitiveBatch(commandBuffer)
        FlushPendingTextDraw(commandBuffer)
    }

    private func FlushPendingPrimitiveBatch(commandBuffer VkCommandBuffer) {
        if pendingPrimitiveRecordCount == 0u { return }
        let firstVertex = uint64(pendingPrimitiveFirstRecord) * uint64(PrimitiveVertexCount)
        if firstVertex > uint64(uint32.MaxValue) {
            throw OverflowException("Vulkan primitive batch vertex range overflow")
        }
        BindBatchPipeline(commandBuffer, pendingPrimitivePipeline, pendingPrimitiveUsesBatchedLayout)
        if pendingPrimitiveUsesBatchedLayout {
            if PipelineUsesSampledSet(pendingPrimitivePipeline) && !sampledDescriptorBound {
                EnsureFallbackSampledDescriptor(commandBuffer, primitivePipelines.PipelineLayout)
            }
            if PipelineUsesStrokeSet(pendingPrimitivePipeline) && !strokeDescriptorBound {
                EnsureBatchedStrokeDescriptor(commandBuffer, primitivePipelines.PipelineLayout)
            }
            if !batchedPassConstantsValid
                || pushedPassOriginX != currentOriginX
                || pushedPassOriginY != currentOriginY
                || pushedPassExtentW != activeExtent.width
                || pushedPassExtentH != activeExtent.height
                || pushedPassDitherX != currentDitherOffsetX
                || pushedPassDitherY != currentDitherOffsetY {
                var pass = BatchedPrimitivePassConstants{
                    targetTransform_x: currentOriginX,
                    targetTransform_y: currentOriginY,
                    targetTransform_z: 2.0F / float32(activeExtent.width),
                    targetTransform_w: 2.0F / float32(activeExtent.height),
                    ditherOffset_x: currentDitherOffsetX,
                    ditherOffset_y: currentDitherOffsetY,
                }
                dispatch.vkCmdPushConstants(
                    commandBuffer,
                    primitivePipelines.PipelineLayout,
                    uint32(VkConstants.VK_SHADER_STAGE_VERTEX_BIT),
                    0u,
                    32u,
                    *void(&pass)
                )
                batchedPassConstantsValid = true
                pushedPassOriginX = currentOriginX
                pushedPassOriginY = currentOriginY
                pushedPassExtentW = activeExtent.width
                pushedPassExtentH = activeExtent.height
                pushedPassDitherX = currentDitherOffsetX
                pushedPassDitherY = currentDitherOffsetY
            }
        }
        if pendingDiagStroke {
            Console.WriteLine("diag-cpu-draw: isStrokePipe=" + (pendingPrimitivePipeline == primitivePipelines.PathStrokePipeline).ToString() + " firstVertex=" + firstVertex.ToString() + " count=" + pendingPrimitiveRecordCount.ToString() + " strokeBound=" + strokeDescriptorBound.ToString() + " hasStrokes=" + (pathStrokeFrameData?.HasStrokes == true).ToString() + " extent=" + activeExtent.width.ToString() + "x" + activeExtent.height.ToString())
            pendingDiagStroke = false
        }
        let draw = dispatch.vkCmdDraw
        draw(commandBuffer, PrimitiveVertexCount, pendingPrimitiveRecordCount, uint32(firstVertex), 0u)
        recordDrawCallCount++
        pendingPrimitiveRecordCount = 0u
        pendingPrimitiveUsesBatchedLayout = false
        pendingBatchHasSampled = false
    }

    private func CanAppendTextDraw(
        pipeline VkPipeline,
        atlasId ResourceId,
        firstInstance uint32,
        scrollPixelX float32,
        scrollPixelY float32,
        scissorChainId uint32
    ) bool ->
        pendingTextInstanceCount > 0u
        && pendingTextPipeline == pipeline
        && SameResourceId(pendingTextAtlasId, atlasId)
        && pendingTextScrollPixelX == scrollPixelX
        && pendingTextScrollPixelY == scrollPixelY
        && pendingTextScissorChainId == scissorChainId
        && uint64(pendingTextFirstInstance) + uint64(pendingTextInstanceCount) == uint64(firstInstance)

    private func BeginTextDraw(
        pipeline VkPipeline,
        atlasId ResourceId,
        firstInstance uint32,
        instanceCount uint32,
        scrollPixelX float32,
        scrollPixelY float32,
        scissorChainId uint32
    ) {
        pendingTextPipeline = pipeline
        pendingTextAtlasId = atlasId
        pendingTextFirstInstance = firstInstance
        pendingTextInstanceCount = instanceCount
        pendingTextScrollPixelX = scrollPixelX
        pendingTextScrollPixelY = scrollPixelY
        pendingTextScissorChainId = scissorChainId
    }

    private func AppendTextDraw(instanceCount uint32) {
        if instanceCount > uint32.MaxValue - pendingTextInstanceCount {
            throw OverflowException("Vulkan text batch instance count overflow")
        }
        pendingTextInstanceCount = pendingTextInstanceCount + instanceCount
    }

    private func FlushPendingTextDraw(commandBuffer VkCommandBuffer) {
        if pendingTextInstanceCount == 0u { return }
        let draw = dispatch.vkCmdDraw
        draw(commandBuffer, 6u, pendingTextInstanceCount, 0u, pendingTextFirstInstance)
        recordDrawCallCount++
        pendingTextInstanceCount = 0u
    }

    private func RecordImmediateDraw() {
        recordDrawCallCount++
    }
}
