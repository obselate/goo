package Goo

import System

internal unsafe sealed class VulkanPathFrameData : IDisposable {
    private const MinimumBytes VkDeviceSize = 16uL
    private const InitialBytes VkDeviceSize = 4096uL

    private let maxStorageBufferRange VkDeviceSize
    private let slotCount int32
    private let buffer VulkanResidentGpuBuffer
    private var words[]uint32 = [256]uint32
    private var historyWords[]uint32 = Array.Empty[uint32]()
    private var historyWordCount int32
    private var historyGeneration uint64
    private var retainedIds[]uint64 = Array.Empty[uint64]()
    private var retainedRevisions[]uint64 = Array.Empty[uint64]()
    private var retainedCount int32
    private var retainedGeneration uint64
    private var activeSlot int32 = -1
    private var disposed bool

    internal init(
        nativeDevice VkDevice,
        nativeDispatch VkDeviceDispatch,
        nativeAllocator VulkanMemoryAllocator,
        nativeMaxStorageBufferRange VkDeviceSize,
        nativeSlotCount int32,
        nativeObjectAccounting VulkanObjectAccounting?,
        ownerId uint64 = 0uL
    ) {
        if nativeMaxStorageBufferRange < MinimumBytes {
            throw ArgumentOutOfRangeException("nativeMaxStorageBufferRange")
        }
        maxStorageBufferRange = nativeMaxStorageBufferRange
        slotCount = nativeSlotCount
        buffer = VulkanResidentGpuBuffer(
            nativeDevice,
            nativeDispatch,
            nativeAllocator,
            nativeMaxStorageBufferRange,
            nativeSlotCount,
            nativeObjectAccounting,
            InitialBytes,
            ownerId
        )
    }

    internal func Buffer(slotIndex int32) VkBuffer {
        EnsureOpen()
        ValidateSlotIndex(slotIndex)
        return buffer.Buffer
    }

    internal func BufferGeneration(slotIndex int32) uint64 {
        EnsureOpen()
        ValidateSlotIndex(slotIndex)
        return buffer.Generation
    }

    internal func WordCapacity(slotIndex int32) uint64 {
        EnsureOpen()
        ValidateSlotIndex(slotIndex)
        return uint64(buffer.Capacity / 4uL)
    }

    internal func Collect(completedSubmissionSerial uint64) {
        if !disposed {
            buffer.Collect(completedSubmissionSerial)
        }
    }

    internal func InvalidateRetention() {
        EnsureOpen()
        retainedCount = 0
        retainedGeneration = 0uL
        historyGeneration = 0uL
    }

    internal func Prepare(frame SceneFrame, slotIndex int32, completedSubmissionSerial uint64) {
        EnsureOpen()
        if frame == nil { throw ArgumentNullException("frame") }
        ValidateSlotIndex(slotIndex)
        let wordCount = uint64(frame.PathWordCount)
        let byteCount = wordCount * 4uL
        let requiredBytes = if byteCount > MinimumBytes { byteCount } else { MinimumBytes }
        if requiredBytes > maxStorageBufferRange {
            throw InvalidOperationException("Vulkan path frame exceeds maxStorageBufferRange")
        }
        let grew = buffer.BeginPrepare(
            slotIndex,
            requiredBytes,
            completedSubmissionSerial,
            VkDeviceSize(historyWordCount) * 4uL
        )
        var retained = !grew
            && retainedGeneration == buffer.Generation
            && retainedGeneration != 0uL
            && retainedCount == frame.PathCount
        if retained {
            for index in 0 ... frame.PathCount {
                guard let encoding = frame.PathEncodings[index] else {
                    throw InvalidOperationException("Vulkan path encoding is missing")
                }
                if retainedIds[index] != encoding.EncodingId
                    || retainedRevisions[index] != encoding.GeometryRevision {
                    retained = false
                    break
                }
            }
        }
        if !retained {
            let assembleWords = if frame.PathWordCount > 0u { int32(frame.PathWordCount) } else { 4 }
            words = GrowArray(words, words.Length, assembleWords, 256)
            if frame.PathWordCount > 0u {
                var cursor int32 = 0
                for index in 0 ... frame.PathCount {
                    guard let encoding = frame.PathEncodings[index] else {
                        throw InvalidOperationException("Vulkan path encoding is missing")
                    }
                    let count = encoding.WordCount
                    if cursor != int32(frame.PathOffsets[index]) {
                        throw InvalidOperationException("Vulkan path frame word offset mismatch")
                    }
                    Array.Copy(encoding.Words, 0, words, cursor, count)
                    cursor += count
                }
            } else {
                words[0] = 0u
                words[1] = 0u
                words[2] = 0u
                words[3] = 0u
            }
            fixed srcPtr *uint32 = words {
                let _ = buffer.StageChangedBlocks(
                    slotIndex,
                    srcPtr,
                    assembleWords,
                    ref historyWords,
                    ref historyWordCount,
                    ref historyGeneration
                )
            }
            if frame.PathCount > retainedIds.Length {
                let capacity = Math.Max(frame.PathCount, Math.Max(16, retainedIds.Length * 2))
                retainedIds = [capacity]uint64
                retainedRevisions = [capacity]uint64
            }
            for index in 0 ... frame.PathCount {
                guard let encoding = frame.PathEncodings[index] else {
                    throw InvalidOperationException("Vulkan path encoding is missing")
                }
                retainedIds[index] = encoding.EncodingId
                retainedRevisions[index] = encoding.GeometryRevision
            }
            retainedCount = frame.PathCount
            retainedGeneration = buffer.Generation
        }
        if buffer.FlushBeforeSubmit(slotIndex, out _) != VkConstants.VK_SUCCESS {
            throw InvalidOperationException("vkFlushMappedMemoryRanges failed for Vulkan path frame")
        }
        activeSlot = slotIndex
    }

    internal func Record(commandBuffer VkCommandBuffer) {
        EnsureOpen()
        if commandBuffer == VkCommandBuffer.Null {
            throw ArgumentException("Command buffer is null", "commandBuffer")
        }
        if activeSlot < 0 {
            throw InvalidOperationException("Vulkan path frame is not prepared")
        }
        let lifecycle = buffer.SlotLifecycle(activeSlot)
        if !lifecycle.Prepared {
            throw InvalidOperationException("Vulkan path frame slot is not prepared")
        }
        if lifecycle.Recorded {
            if lifecycle.RecordedCommandBuffer != commandBuffer {
                throw InvalidOperationException("Vulkan path frame belongs to another command buffer")
            }
            return
        }
        let _ = buffer.RecordUpload(commandBuffer, activeSlot, VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT)
    }

    internal func ValidateSubmission(slotIndex int32, submissionSerial uint64) {
        EnsureOpen()
        ValidateSlotIndex(slotIndex)
        if activeSlot != slotIndex {
            throw InvalidOperationException("Vulkan path frame slot has no prepared work")
        }
        buffer.ValidateSubmission(slotIndex, submissionSerial)
    }

    internal func MarkSubmitted(slotIndex int32, submissionSerial uint64) {
        ValidateSubmission(slotIndex, submissionSerial)
        buffer.MarkSubmitted(slotIndex, submissionSerial)
        activeSlot = -1
    }

    internal func ReconcileSubmitted(slotIndex int32, submissionSerial uint64) {
        EnsureOpen()
        ValidateSlotIndex(slotIndex)
        if submissionSerial == 0uL {
            throw ArgumentOutOfRangeException("submissionSerial")
        }
        if activeSlot == slotIndex && buffer.SlotLifecycle(slotIndex).Prepared {
            buffer.ReconcileSubmitted(slotIndex, submissionSerial)
            activeSlot = -1
        }
    }

    internal func Abort(slotIndex int32) {
        if disposed { return }
        if slotIndex >= 0 && slotIndex < slotCount && buffer.SlotLifecycle(slotIndex).Prepared {
            if buffer.SlotUsedBytes(slotIndex) > 0uL {
                historyGeneration = 0uL
                retainedGeneration = 0uL
            }
            buffer.Abort(slotIndex)
        }
        if activeSlot == slotIndex {
            activeSlot = -1
        }
    }

    internal func DisposeAfterDeviceLoss() {
        if disposed { return }
        buffer.ResetAfterDeviceLoss()
        retainedCount = 0
        retainedGeneration = 0uL
        historyWordCount = 0
        historyGeneration = 0uL
        activeSlot = -1
        Dispose()
    }

    public func Dispose() {
        if disposed { return }
        if activeSlot >= 0 {
            Abort(activeSlot)
        }
        disposed = true
        buffer.Dispose()
    }

    private func ValidateSlotIndex(slotIndex int32) {
        if slotIndex < 0 || slotIndex >= slotCount {
            throw ArgumentOutOfRangeException("slotIndex")
        }
    }

    private func EnsureOpen() {
        if disposed {
            throw ObjectDisposedException("VulkanPathFrameData")
        }
    }

    deinit {
        try {
            Dispose()
        } catch (_ Exception) { }
    }
}
