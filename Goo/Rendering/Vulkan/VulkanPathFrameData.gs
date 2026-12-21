package Goo

import System

internal unsafe sealed class VulkanPathFrameData : VulkanResidentFrameBase {
  private var words []uint32 = [256]uint32
  private var retainedIds []uint64 = Array.Empty[uint64]()
  private var retainedRevs []uint64 = Array.Empty[uint64]()
  private var retainedCount int32
  private var retainedGen uint64

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch,
    nativeAllocator VulkanMemoryAllocator, nativeMaxStorageBufferRange VkDeviceSize,
    nativeSlotCount int32, nativeObjectAccounting VulkanObjectAccounting?, ownerId uint64 = 0uL)
    : base(nativeDevice, nativeDispatch, nativeAllocator, nativeMaxStorageBufferRange,
      nativeSlotCount, nativeObjectAccounting, 4096uL, ownerId, "VulkanPathFrameData", "path frame") { }

  private func Checked[T](slot int32, val T) T {
    CheckSlot(slot)
    return val
  }

  internal func Buffer(slotIndex int32) VkBuffer -> Checked(slotIndex, buffer.BufferForSlot(slotIndex))
  internal func BufferGeneration(slotIndex int32) uint64 -> Checked(slotIndex, buffer.GenerationForSlot(slotIndex))
  internal func WordCapacity(slotIndex int32) uint64 -> Checked(slotIndex, uint64(buffer.Capacity / 4uL))

  internal func InvalidateRetention() {
    EnsureOpen()
    retainedCount = 0
    retainedGen = 0uL
    history.Invalidate()
  }

  internal func Prepare(frame SceneFrame, slotIndex int32, completedSubmissionSerial uint64) {
    CheckSlot(slotIndex)
    ArgumentNullException.ThrowIfNull(frame, "frame")
    let requiredBytes = Math.Max(uint64(frame.PathWordCount) * 4uL, 16uL)
    vkCheck(requiredBytes <= maxRange, "Path frame exceeds maxStorageBufferRange")
    let grew = buffer.BeginPrepare(
      slotIndex, requiredBytes, completedSubmissionSerial, VkDeviceSize(history.WordCount) * 4uL)
    var retained = !grew && retainedGen == buffer.Generation && retainedGen != 0uL
      && retainedCount == frame.PathCount
    for i in 0 ... (retained ? frame.PathCount : 0) {
      let enc = frame.PathEncodings[i]!!
      if retainedIds[i] != enc.EncodingId || retainedRevs[i] != enc.GeometryRevision {
        retained = false
        break
      }
    }
    if !retained {
      let assembleWords = frame.PathWordCount > 0u ? int32(frame.PathWordCount) : 4
      words = GrowArray(words, words.Length, assembleWords, 256)
      if frame.PathWordCount > 0u {
        var cursor = 0
        for i in 0 ... frame.PathCount {
          let enc = frame.PathEncodings[i]!!
          vkCheck(cursor == int32(frame.PathOffsets[i]), "Path frame word offset mismatch")
          Array.Copy(enc.Words, 0, words, cursor, enc.WordCount)
          cursor += enc.WordCount
        }
      } else { Array.Clear(words, 0, 4) }
      let _ = history.Stage(buffer, slotIndex, words, assembleWords)
      if frame.PathCount > retainedIds.Length {
        let cap = Math.Max(frame.PathCount, Math.Max(16, retainedIds.Length * 2))
        retainedIds = [cap]uint64
        retainedRevs = [cap]uint64
      }
      for i in 0 ... frame.PathCount {
        let enc = frame.PathEncodings[i]!!
        retainedIds[i] = enc.EncodingId
        retainedRevs[i] = enc.GeometryRevision
      }
      retainedCount = frame.PathCount
      retainedGen = buffer.Generation
    }
    buffer.FlushOrThrow(slotIndex, "path frame")
    activeSlot = slotIndex
  }

  internal func Record(commandBuffer VkCommandBuffer) ->
    RecordCore(commandBuffer, VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT)

  protected override func OnInvalidateHistory() {
    history.Invalidate()
    retainedGen = 0uL
  }

  protected override func OnDeviceLoss() {
    retainedCount = 0
    retainedGen = 0uL
  }
}
