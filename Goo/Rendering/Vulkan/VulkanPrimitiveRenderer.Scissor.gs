package Goo

import System

internal unsafe partial class VulkanPrimitiveRenderer {
    internal prop ClipMaskFrameStats VulkanScissorTableStats {
        get -> scissorTable.LastStats
    }

    internal prop ClipMaskFrameTotals VulkanScissorTableTotals {
        get -> scissorTable.Totals
    }

    internal func PrepareClipMasks(
        frame SceneFrame,
        extent VkExtent2D,
        slotIndex int32,
        completedSubmissionSerial uint64
    ) VulkanScissorTableStats {
        if disposed {
            throw ObjectDisposedException("VulkanPrimitiveRenderer")
        }
        if frame == nil {
            throw ArgumentNullException("frame")
        }
        if extent.width == 0u || extent.height == 0u {
            throw ArgumentOutOfRangeException("extent")
        }
        if slotIndex < 0 || slotIndex >= primitiveFrameSlotCount {
            throw ArgumentOutOfRangeException("slotIndex")
        }
        if let pool = layerPool {
            pool.PrepareLayerBudget(frame, completedSubmissionSerial)
        }
        preparedClipFrame = frame
        preparedClipSlot = slotIndex
        pathFrameData.Prepare(frame, slotIndex, completedSubmissionSerial)
        scissorTable.BeginBuild(
            frame,
            pathFrameData.Buffer(slotIndex),
            pathFrameData.BufferGeneration(slotIndex),
            pathFrameData.WordCapacity(slotIndex),
            slotIndex,
            completedSubmissionSerial
        )
        return scissorTable.LastStats
    }

    internal func CompleteClipFrameRecording() {
        if disposed || rootCommandBuffer == VkCommandBuffer.Null {
            return
        }
        pathFrameData.Record(rootCommandBuffer)
        scissorTable.Record(rootCommandBuffer)
    }

    internal func ValidateClipFrameSubmission(slotIndex int32, submissionSerial uint64) {
        if disposed {
            throw ObjectDisposedException("VulkanPrimitiveRenderer")
        }
        pathFrameData.ValidateSubmission(slotIndex, submissionSerial)
        scissorTable.ValidateSubmission(slotIndex, submissionSerial)
    }

    internal func MarkSubmitted(slotIndex int32, submissionSerial uint64) {
        MarkClipFrameSubmitted(slotIndex, submissionSerial)
    }

    internal func MarkClipFrameSubmitted(slotIndex int32, submissionSerial uint64) {
        if disposed {
            throw ObjectDisposedException("VulkanPrimitiveRenderer")
        }
        pathFrameData.MarkSubmitted(slotIndex, submissionSerial)
        scissorTable.MarkSubmitted(slotIndex, submissionSerial)
        preparedClipFrame = nil
        preparedClipSlot = -1
    }

    internal func ReconcileClipFrameSubmitted(slotIndex int32, submissionSerial uint64) {
        if disposed {
            throw ObjectDisposedException("VulkanPrimitiveRenderer")
        }
        pathFrameData.ReconcileSubmitted(slotIndex, submissionSerial)
        scissorTable.ReconcileSubmitted(slotIndex, submissionSerial)
        preparedClipFrame = nil
        preparedClipSlot = -1
    }

    internal func Abort(slotIndex int32) {
        if disposed {
            return
        }
        pathFrameData.Abort(slotIndex)
        scissorTable.Abort(slotIndex)
        preparedClipFrame = nil
        preparedClipSlot = -1
        AbortPrimitiveFrame()
    }

    internal func Collect(completedSubmissionSerial uint64) {
        if disposed {
            return
        }
        pathFrameData.Collect(completedSubmissionSerial)
        scissorTable.Collect(completedSubmissionSerial)
        CollectPrimitiveFrame(completedSubmissionSerial)
    }

    internal func InvalidateClipFrameRetention() {
        if disposed {
            return
        }
        pathFrameData.InvalidateRetention()
        scissorTable.InvalidateRetention()
    }

    public func CollectFrameResource(completedSerial uint64) {
        Collect(completedSerial)
    }

    public func DisposeAfterDeviceLoss() {
        if disposed {
            return
        }
        disposed = true
        pathFrameData.DisposeAfterDeviceLoss()
        scissorTable.DisposeAfterDeviceLoss()
        DisposeFallbackDescriptors()
        primitiveFrameData.DisposeAfterDeviceLoss()
        textFrameData.DisposeAfterDeviceLoss()
        pathStrokeFrameData?.DisposeAfterDeviceLoss()
    }

    private func EnsureClipDescriptor(commandBuffer VkCommandBuffer, layout VkPipelineLayout) {
        EnsureClipDescriptorAt(commandBuffer, layout, 1u)
    }

    private func EnsureClipDescriptorAt(commandBuffer VkCommandBuffer, layout VkPipelineLayout, setIndex uint32) {
        if clipDescriptorBound && clipDescriptorLayout == layout && clipDescriptorSlot == primitiveFrameSlot {
            return
        }
        scissorTable.Bind(commandBuffer, layout, setIndex)
        clipDescriptorBound = true
        clipDescriptorLayout = layout
        clipDescriptorSlot = primitiveFrameSlot
        recordDescriptorChangeCount++
    }
}
