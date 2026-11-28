package Goo

import System
import System.Runtime.InteropServices

private unsafe sealed class VulkanPathFrameSlot : IDisposable {
    internal let Table VulkanGpuTableSlot
    internal var BoundBufferGeneration uint64
    internal var RetainedIds[]uint64
    internal var RetainedRevisions[]uint64
    internal var RetainedCount int32
    internal var RetainedGeneration uint64

    internal init(
        nativeDevice VkDevice,
        nativeDispatch VkDeviceDispatch,
        nativeAllocator VulkanMemoryAllocator,
        nativeObjectAccounting VulkanObjectAccounting?
    ) {
        Table = VulkanGpuTableSlot(nativeDevice, nativeDispatch, nativeAllocator, nativeObjectAccounting, false)
        RetainedIds = Array.Empty[uint64]()
        RetainedRevisions = Array.Empty[uint64]()
    }

    internal func DestroyBuffers() {
        Table.DestroyBuffers()
        BoundBufferGeneration = 0uL
        InvalidateRetention()
    }

    internal func InvalidateRetention() {
        RetainedCount = 0
        RetainedGeneration = 0uL
    }

    public func Dispose() {
        Table.Dispose()
    }
}

internal unsafe sealed class VulkanPathFrameData : IDisposable {
    private const MinimumBytes VkDeviceSize = 16uL
    private const InitialBytes VkDeviceSize = 4096uL

    private let device VkDevice
    private let dispatch VkDeviceDispatch
    private let descriptorSetLayout VkDescriptorSetLayout
    private let maxStorageBufferRange VkDeviceSize
    private let slotCount int32
    private let objectAccounting VulkanObjectAccounting?
    private let slots[]VulkanPathFrameSlot
    private var descriptors VulkanFrameDescriptorOwner
    private var activeSlot int32 = -1
    private var disposed bool

    internal init(
        nativeDevice VkDevice,
        nativeDispatch VkDeviceDispatch,
        nativeAllocator VulkanMemoryAllocator,
        nativeDescriptorSetLayout VkDescriptorSetLayout,
        nativeMaxStorageBufferRange VkDeviceSize,
        nativeSlotCount int32,
        nativeObjectAccounting VulkanObjectAccounting?
    ) {
        if nativeDevice == VkDevice.Null {
            throw ArgumentException("Vulkan device is null", "nativeDevice")
        }
        if nativeAllocator == nil {
            throw ArgumentNullException("nativeAllocator")
        }
        if nativeDescriptorSetLayout == VkDescriptorSetLayout.Null {
            throw ArgumentException("Vulkan path descriptor set layout is null", "nativeDescriptorSetLayout")
        }
        if nativeMaxStorageBufferRange < MinimumBytes {
            throw ArgumentOutOfRangeException("nativeMaxStorageBufferRange")
        }
        if nativeSlotCount < 1 || nativeSlotCount > 2 {
            throw ArgumentOutOfRangeException("nativeSlotCount")
        }
        device = nativeDevice
        dispatch = nativeDispatch
        descriptorSetLayout = nativeDescriptorSetLayout
        maxStorageBufferRange = nativeMaxStorageBufferRange
        slotCount = nativeSlotCount
        objectAccounting = nativeObjectAccounting
        slots = [nativeSlotCount]VulkanPathFrameSlot
        for i in 0 ... nativeSlotCount {
            slots[i] = VulkanPathFrameSlot(nativeDevice, nativeDispatch, nativeAllocator, nativeObjectAccounting)
        }
        descriptors = VulkanFrameDescriptorOwner{
            Device: nativeDevice,
            Dispatch: nativeDispatch,
            ObjectAccounting: nativeObjectAccounting,
            Sets: [nativeSlotCount]VkDescriptorSet,
        }
    }

    internal func Buffer(slotIndex int32) VkBuffer {
        EnsureOpen()
        if slotIndex < 0 || slotIndex >= slotCount {
            throw ArgumentOutOfRangeException("slotIndex")
        }
        return slots[slotIndex].Table.DeviceBuffer
    }

    internal func WordCapacity(slotIndex int32) uint64 {
        EnsureOpen()
        if slotIndex < 0 || slotIndex >= slotCount {
            throw ArgumentOutOfRangeException("slotIndex")
        }
        return uint64(slots[slotIndex].Table.Capacity / 4uL)
    }

    internal func Collect(completedSubmissionSerial uint64) {
        if disposed {
            return
        }
        for slot in slots {
            slot.Table.Lifecycle.Collect(completedSubmissionSerial)
        }
    }

    internal func InvalidateRetention() {
        EnsureOpen()
        for slot in slots {
            slot.InvalidateRetention()
        }
    }

    internal func Prepare(frame SceneFrame, slotIndex int32, completedSubmissionSerial uint64) {
        EnsureOpen()
        if frame == nil {
            throw ArgumentNullException("frame")
        }
        if slotIndex < 0 || slotIndex >= slotCount {
            throw ArgumentOutOfRangeException("slotIndex")
        }
        Collect(completedSubmissionSerial)
        let slot = slots[slotIndex]
        if slot.Table.Lifecycle.LastUseSerial > completedSubmissionSerial {
            throw InvalidOperationException("Vulkan path frame slot is still in flight")
        }
        if slot.Table.Lifecycle.Prepared || slot.Table.Lifecycle.Recorded {
            throw InvalidOperationException("Vulkan path frame slot already has prepared work")
        }
        let wordCount = uint64(frame.PathWordCount)
        let byteCount = wordCount * 4uL
        let requiredBytes = if byteCount > MinimumBytes {
            byteCount
        } else {
            MinimumBytes
        }
        if requiredBytes > maxStorageBufferRange {
            throw InvalidOperationException("Vulkan path frame exceeds maxStorageBufferRange")
        }
        let reallocated = slot.Table.EnsureCapacity(
            requiredBytes,
            InitialBytes,
            completedSubmissionSerial,
            uint32(VkConstants.VK_BUFFER_USAGE_STORAGE_BUFFER_BIT)
        )
        var retained = !reallocated
        && slot.RetainedGeneration == slot.Table.Generation
        && slot.RetainedGeneration != 0uL
        && slot.RetainedCount == frame.PathCount
        if retained {
            for index in 0 ... frame.PathCount {
                guard let encoding = frame.PathEncodings[index] else {
                    throw InvalidOperationException("Vulkan path encoding is missing")
                }
                if slot.RetainedIds[index] != encoding.EncodingId
                || slot.RetainedRevisions[index] != encoding.GeometryRevision {
                    retained = false
                    break
                }
            }
        }
        if !retained {
            let mapped = *uint32(nint(slot.Table.MappedPointer))
            if wordCount > 0uL {
                var cursor int64 = 0L
                for index in 0 ... frame.PathCount {
                    guard let encoding = frame.PathEncodings[index] else {
                        throw InvalidOperationException("Vulkan path encoding is missing")
                    }
                    let words = encoding.WordCount
                    let expectedOffset = int64(frame.PathOffsets[index])
                    if cursor != expectedOffset {
                        throw InvalidOperationException("Vulkan path frame word offset mismatch")
                    }
                    let copyBytes = int64(words) * 4L
                    fixed source *uint32 = encoding.Words {
                        Buffer.MemoryCopy(source, mapped + cursor, int64(slot.Table.Capacity) - cursor * 4L, copyBytes)
                    }
                    cursor += int64(words)
                }
                let flushResult = slot.Table.Flush(byteCount, out _)
                if flushResult != VkConstants.VK_SUCCESS {
                    throw InvalidOperationException("vkFlushMappedMemoryRanges failed for Vulkan path frame")
                }
            } else if slot.BoundBufferGeneration != slot.Table.Generation {
                for i in 0 ... 4 {
                    mapped[i] = 0u
                }
                let flushResult = slot.Table.Flush(MinimumBytes, out _)
                if flushResult != VkConstants.VK_SUCCESS {
                    throw InvalidOperationException("vkFlushMappedMemoryRanges failed for Vulkan path frame")
                }
            }
            if frame.PathCount > slot.RetainedIds.Length {
                let capacity = Math.Max(frame.PathCount, Math.Max(16, slot.RetainedIds.Length * 2))
                slot.RetainedIds = [capacity]uint64
                slot.RetainedRevisions = [capacity]uint64
            }
            for index in 0 ... frame.PathCount {
                guard let encoding = frame.PathEncodings[index] else {
                    throw InvalidOperationException("Vulkan path encoding is missing")
                }
                slot.RetainedIds[index] = encoding.EncodingId
                slot.RetainedRevisions[index] = encoding.GeometryRevision
            }
            slot.RetainedCount = frame.PathCount
            slot.RetainedGeneration = slot.Table.Generation
        }
        if descriptors.Pool == VkDescriptorPool.Null {
            CreateDescriptorResources()
        }
        if slot.BoundBufferGeneration != slot.Table.Generation {
            VulkanDescriptorFactory.WriteStorageBuffer(
                device,
                dispatch,
                descriptors.Sets[slotIndex],
                0u,
                slot.Table.DeviceBuffer,
                0uL,
                VkDeviceSize(VkConstants.VK_WHOLE_SIZE)
            )
            slot.BoundBufferGeneration = slot.Table.Generation
        }
        slot.Table.Lifecycle.Begin()
        slot.Table.Lifecycle.FlushPrepared = true
        slot.Table.PreparedByteCount = byteCount
        slot.Table.PreparedElementCount = frame.PathCount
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
        let slot = slots[activeSlot]
        if !slot.Table.Lifecycle.Prepared {
            throw InvalidOperationException("Vulkan path frame slot is not prepared")
        }
        if slot.Table.Lifecycle.Recorded {
            if slot.Table.Lifecycle.RecordedCommandBuffer != commandBuffer {
                throw InvalidOperationException("Vulkan path frame belongs to another command buffer")
            }
            return
        }
        slot.Table.Lifecycle.Record(commandBuffer)
    }

    internal func Bind(commandBuffer VkCommandBuffer, layout VkPipelineLayout, setIndex uint32) {
        EnsureOpen()
        if commandBuffer == VkCommandBuffer.Null || layout == VkPipelineLayout.Null {
            throw ArgumentException("Vulkan path descriptor binding arguments are invalid")
        }
        if activeSlot < 0 || !slots[activeSlot].Table.Lifecycle.Prepared {
            throw InvalidOperationException("Vulkan path frame is not prepared")
        }
        descriptors.Bind(activeSlot, commandBuffer, layout, setIndex)
    }

    internal func ValidateSubmission(slotIndex int32, submissionSerial uint64) {
        EnsureOpen()
        if slotIndex < 0 || slotIndex >= slotCount || submissionSerial == 0uL {
            throw ArgumentOutOfRangeException("submissionSerial")
        }
        let slot = slots[slotIndex]
        if activeSlot != slotIndex || !slot.Table.Lifecycle.Prepared || !slot.Table.Lifecycle.FlushPrepared {
            throw InvalidOperationException("Vulkan path frame slot has no prepared work")
        }
    }

    internal func MarkSubmitted(slotIndex int32, submissionSerial uint64) {
        ValidateSubmission(slotIndex, submissionSerial)
        slots[slotIndex].Table.Lifecycle.AcceptSubmission(submissionSerial)
        activeSlot = -1
    }

    internal func ReconcileSubmitted(slotIndex int32, submissionSerial uint64) {
        EnsureOpen()
        if slotIndex < 0 || slotIndex >= slotCount || submissionSerial == 0uL {
            throw ArgumentOutOfRangeException("submissionSerial")
        }
        let slot = slots[slotIndex]
        if activeSlot == slotIndex && slot.Table.Lifecycle.Prepared {
            slot.Table.Lifecycle.AcceptSubmission(submissionSerial)
            activeSlot = -1
        }
    }

    internal func Abort(slotIndex int32) {
        if disposed {
            return
        }
        if slotIndex >= 0 && slotIndex < slotCount {
            slots[slotIndex].Table.Lifecycle.Abort()
        }
        if activeSlot == slotIndex {
            activeSlot = -1
        }
    }

    internal func DisposeAfterDeviceLoss() {
        if disposed {
            return
        }
        for slot in slots {
            slot.Table.Lifecycle.Reset()
            slot.DestroyBuffers()
        }
        activeSlot = -1
        Dispose()
    }

    public func Dispose() {
        if disposed {
            return
        }
        if activeSlot >= 0 {
            Abort(activeSlot)
        }
        disposed = true
        descriptors.Destroy()
        for slot in slots {
            slot.Table.Lifecycle.Reset()
            slot.Dispose()
        }
    }

    private func CreateDescriptorResources() {
        var poolSize = VkDescriptorPoolSize{
            _type: VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,
            descriptorCount: uint32(slotCount),
        }
        let layouts *VkDescriptorSetLayout = stackalloc[2]VkDescriptorSetLayout
        for index in 0 ... slotCount {
            layouts[index] = descriptorSetLayout
        }
        fixed descriptorPointer *VkDescriptorSet = descriptors.Sets {
            descriptors.Adopt(
                VulkanDescriptorFactory.CreatePoolAndAllocate(
                    device,
                    dispatch,
                    objectAccounting,
                    &poolSize,
                    1u,
                    layouts,
                    uint32(slotCount),
                    descriptorPointer
                )
            )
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
        } catch (cleanup Exception) { }
    }
}
