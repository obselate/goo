package Goo

import System
import System.Collections.Generic

internal data struct VulkanTextFrameStats {
  var SlotIndex int32
  var SegmentCount int32
  var RunCount int32
  var RecordCount int32
  var ByteCount VkDeviceSize
  var Capacity VkDeviceSize
  var BufferGeneration uint64
  var TopologyKey uint64
  var WrittenBytes VkDeviceSize
  var SkippedBytes VkDeviceSize
  var DirtySegmentCount int32
  var UploadRangeCount int32
  var FullUpload bool
  var MappedWrites uint64
  var Flushes uint64
  var RetainedReuse uint64
  var LastUseSerial uint64
  var Prepared bool
  var TotalSegmentCount uint64
  var TotalRunCount uint64
  var TotalRecordCount uint64
  var TotalWrittenBytes VkDeviceSize
  var TotalSkippedBytes VkDeviceSize
  var TotalDirtySegmentCount uint64
  var TotalUploadRangeCount uint64
  var TotalFullUploads uint64
  var TotalMappedWrites uint64
  var TotalFlushes uint64
  var TotalRetainedReuse uint64
  var TotalCapacity VkDeviceSize
  var TotalBufferGeneration uint64
  var TotalLastUseSerial uint64
  var TotalPrepared uint64
}

internal class VulkanTextResidentRangeMatcher {
  shared {
    internal func MatchesCandidate(
      historyIds []uint64,
      historyVersions []uint64,
      historyFirstInstances []int32,
      historyRecordCounts []int32,
      historyClipChains []int32,
      historySegmentCount int32,
      candidateId uint64,
      candidateVersion uint64,
      candFirst int32,
      candidateRecordCount int32,
      candidateClipChain int32,
      ref historyIndex int32) bool {
        while historyIndex < historySegmentCount && historyFirstInstances[historyIndex] < candFirst {
          historyIndex = historyIndex + 1
        }
        if historyIndex >= historySegmentCount {
          return false
        }
        return historyFirstInstances[historyIndex] == candFirst
          && historyIds[historyIndex] == candidateId
          && historyVersions[historyIndex] == candidateVersion
          && historyRecordCounts[historyIndex] == candidateRecordCount
          && historyClipChains[historyIndex] == candidateClipChain
      }
  }
}

private struct TextSegmentKey : IEquatable[TextSegmentKey] {
  internal let SegmentId uint64
  internal let Occurrence int32

  internal init(segmentId uint64, occurrence int32) {
    SegmentId = segmentId
    Occurrence = occurrence
  }

  public func Equals(other TextSegmentKey) bool ->
    SegmentId == other.SegmentId && Occurrence == other.Occurrence

  public override func Equals(obj object?) bool ->
    if let other = obj as TextSegmentKey? { Equals(other) } else { false }

  public override func GetHashCode() int32 -> HashCode.Combine(SegmentId, Occurrence)
}

private struct TextFreeRange {
  internal var FirstInstance int32
  internal var Count int32
}

private sealed class ResidentTextEntry {
  internal var FirstInstance int32
  internal var RecordCount int32
  internal var CommittedVersion uint64
  internal var CommittedClipChain int32
  internal var StagedVersion uint64
  internal var StagedClipChain int32
  internal var StagedInFrame bool
  internal var FrameStamp uint64
}

internal unsafe sealed class VulkanTextFrameData : IDisposable {
  private const RecordBytes VkDeviceSize = 128uL
  private const InitialBufferBytes VkDeviceSize = 4096uL
  private const TopologyHashOffset uint64 = 14695981039346656037uL
  private const TopologyHashPrime uint64 = 1099511628211uL

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let objectAccounting VulkanObjectAccounting?
  private let descriptorSetLayout VkDescriptorSetLayout
  private let maxStorageBufferRange VkDeviceSize
  private let slotCount int32
  private let buffer VulkanResidentGpuBuffer
  private var descriptors VulkanFrameDescriptorOwner
  private var boundGenerations []uint64 = [2]uint64
  private var committedGeneration uint64

  private let residentEntries Dictionary[TextSegmentKey, ResidentTextEntry] = Dictionary[TextSegmentKey, ResidentTextEntry](16)
  private let frameOccurrences Dictionary[uint64, int32] = Dictionary[uint64, int32](16)
  private let freeRanges List[TextFreeRange] = List[TextFreeRange](16)
  private let staleKeys List[TextSegmentKey] = List[TextSegmentKey](16)
  private let stagedEntries List[ResidentTextEntry] = List[ResidentTextEntry](16)
  private let pooledEntries List[ResidentTextEntry] = List[ResidentTextEntry](16)
  private var drawSegmentKeys []TextSegmentKey = [64]TextSegmentKey
  private var drawClipChains []int32 = [64]int32
  private var frameStamp uint64
  private var highWaterRecords int32
  private var committedHighWaterRecords int32

  private var preparedSlot int32 = -1
  private var preparedBytes VkDeviceSize
  private var preparedRecords int32
  private var lastStats VulkanTextFrameStats
  private var totalSegmentCount uint64
  private var totalRunCount uint64
  private var totalRecordCount uint64
  private var totalWrittenBytes VkDeviceSize
  private var totalSkippedBytes VkDeviceSize
  private var totalDirtySegmentCount uint64
  private var totalUploadRangeCount uint64
  private var totalFullUploads uint64
  private var totalMappedWrites uint64
  private var totalFlushes uint64
  private var totalRetainedReuse uint64
  private var totalCapacity VkDeviceSize
  private var totalBufferGeneration uint64
  private var totalLastUseSerial uint64
  private var totalPrepared uint64
  private var disposed bool

  internal prop PreparedSlot int32 { get -> preparedSlot }
  internal prop PreparedBytes VkDeviceSize { get -> preparedBytes }
  internal prop PreparedRecordCount int32 { get -> preparedRecords }
  internal prop LastStats VulkanTextFrameStats { get -> lastStats }
  internal prop Totals VulkanTextFrameStats {
    get {
      return VulkanTextFrameStats{
        TotalSegmentCount: totalSegmentCount,
        TotalRunCount: totalRunCount,
        TotalRecordCount: totalRecordCount,
        TotalWrittenBytes: totalWrittenBytes,
        TotalSkippedBytes: totalSkippedBytes,
        TotalDirtySegmentCount: totalDirtySegmentCount,
        TotalUploadRangeCount: totalUploadRangeCount,
        TotalFullUploads: totalFullUploads,
        TotalMappedWrites: totalMappedWrites,
        TotalFlushes: totalFlushes,
        TotalRetainedReuse: totalRetainedReuse,
        TotalCapacity: totalCapacity,
        TotalBufferGeneration: totalBufferGeneration,
        TotalLastUseSerial: totalLastUseSerial,
        TotalPrepared: totalPrepared,
      }
    }
  }

  internal init(nativeDevice VkDevice, nativeDispatch VkDeviceDispatch,
    nativeAllocator VulkanMemoryAllocator, nativeDescriptorSetLayout VkDescriptorSetLayout,
    nativeMaxStorageBufferRange VkDeviceSize, nativeSlotCount int32,
    nativeObjectAccounting VulkanObjectAccounting?, ownerId uint64 = 0uL) {
      if nativeDevice == VkDevice.Null {
        throw ArgumentException("Vulkan device is null", "nativeDevice")
      }
      if nativeAllocator == nil {
        throw ArgumentNullException("nativeAllocator")
      }
      if nativeDescriptorSetLayout == VkDescriptorSetLayout.Null {
        throw ArgumentException("Vulkan text descriptor set layout is null", "nativeDescriptorSetLayout")
      }
      if nativeMaxStorageBufferRange < RecordBytes {
        throw ArgumentOutOfRangeException("nativeMaxStorageBufferRange")
      }
      if nativeSlotCount < 1 || nativeSlotCount > 2 {
        throw ArgumentOutOfRangeException("nativeSlotCount")
      }
      device = nativeDevice
      dispatch = nativeDispatch
      allocator = nativeAllocator
      descriptorSetLayout = nativeDescriptorSetLayout
      maxStorageBufferRange = nativeMaxStorageBufferRange
      slotCount = nativeSlotCount
      objectAccounting = nativeObjectAccounting
      buffer = VulkanResidentGpuBuffer(
        device, dispatch, allocator, maxStorageBufferRange, slotCount, objectAccounting, InitialBufferBytes, ownerId
      )
      descriptors = VulkanFrameDescriptorOwner{
        Device: device,
        Dispatch: dispatch,
        ObjectAccounting: objectAccounting,
        Sets: [slotCount]VkDescriptorSet,
      }
      try {
        CreateDescriptorResources()
      } catch (_ Exception) {
        descriptors.Destroy()
        buffer.Dispose()
        rethrow
      }
    }

  internal func Prepare(frame SceneFrame, slotIndex int32,
    completedSubmissionSerial uint64, clipChainOverrides ([]int32)? = nil) VulkanTextFrameStats {
      EnsureOpen()
      if frame == nil { throw ArgumentNullException("frame") }
      if slotIndex < 0 || slotIndex >= slotCount { throw ArgumentOutOfRangeException("slotIndex") }
      if preparedSlot >= 0 { throw InvalidOperationException("Vulkan text frame data already has prepared work") }
      Collect(completedSubmissionSerial)
      let slotLifecycle = buffer.SlotLifecycle(slotIndex)
      if slotLifecycle.Prepared || slotLifecycle.Recorded {
        throw InvalidOperationException("Vulkan text frame slot already has prepared work")
      }
      if slotLifecycle.LastUseSerial > completedSubmissionSerial {
        throw InvalidOperationException("Vulkan text frame slot is still in flight")
      }
      if frame.DrawRefCount < 0 || frame.DrawRefCount > frame.DrawRefs.Length
        || frame.CachedTextSegmentCount < 0
        || frame.CachedTextSegmentCount > frame.CachedTextSegments.Length {
          throw ArgumentOutOfRangeException("text frame size")
        }
      var maxRecords = maxStorageBufferRange / RecordBytes
      if maxRecords > uint64(Int32.MaxValue) { maxRecords = uint64(Int32.MaxValue) }

      frameStamp++
      let stamp = frameStamp
      frameOccurrences.Clear()
      stagedEntries.Clear()
      if frame.CachedTextSegmentCount > drawSegmentKeys.Length {
        drawSegmentKeys = GrowArray(drawSegmentKeys, 0, frame.CachedTextSegmentCount, 64)
        drawClipChains = GrowArray(drawClipChains, 0, frame.CachedTextSegmentCount, 64)
      }

      var segmentCount int32 = 0
      var runCount int32 = 0
      var recordCount int32 = 0
      var topologyKey = TopologyHashOffset

      for drawIndex in 0 ... frame.DrawRefCount {
        let drawRef = frame.DrawRefs[drawIndex]
        topologyKey = MixTopology(topologyKey, uint64(int32(drawRef.Kind)))
        topologyKey = MixTopology(topologyKey, uint64(drawRef.Index))
        topologyKey = MixTopology(topologyKey, uint64(drawRef.Flags))
        let effectiveClipChain = if drawRef.Kind == SceneDrawKind.CachedTextSegment {
          if drawRef.Index < 0 || drawRef.Index >= frame.CachedTextSegmentCount {
            throw ArgumentOutOfRangeException("cached text segment index")
          }
          if let overrides = clipChainOverrides { overrides[drawRef.Index] } else { drawRef.ClipChainId }
        } else { drawRef.ClipChainId }
        topologyKey = MixTopology(topologyKey, uint64(effectiveClipChain))
        if drawRef.Kind == SceneDrawKind.CachedTextSegment {
          let reference = frame.CachedTextSegments[drawRef.Index]
          let segment = ValidateSegment(drawRef, reference, frame)
          let occ = if frameOccurrences.TryGetValue(segment.Id, out var prevOcc) { prevOcc } else { 0 }
          frameOccurrences[segment.Id] = occ + 1
          let key = TextSegmentKey(segment.Id, occ)
          drawSegmentKeys[segmentCount] = key
          drawClipChains[segmentCount] = effectiveClipChain
          if residentEntries.TryGetValue(key, out var existing) && existing.RecordCount == segment.RecordCount {
            existing.FrameStamp = stamp
          }
          segmentCount = AddInt32(segmentCount, 1, "text segment count")
          topologyKey = MixTopology(topologyKey, segment.Id)
          topologyKey = MixTopology(topologyKey, uint64(segment.RecordCount))
          topologyKey = MixTopology(topologyKey, uint64(segment.RunCount))
          for segmentRun in 0 ... segment.RunCount {
            let run = segment.Runs[segmentRun]
            topologyKey = MixTopology(topologyKey, uint64(run.FirstInstance))
            topologyKey = MixTopology(topologyKey, uint64(run.InstanceCount))
            topologyKey = MixResource(topologyKey, run.AtlasId)
            topologyKey = MixTopology(topologyKey, uint64(run.PipelineKind))
            runCount = AddInt32(runCount, 1, "text run count")
          }
          if uint64(segment.RecordCount) > maxRecords - uint64(recordCount) {
            throw ArgumentOutOfRangeException("text record storage range")
          }
          recordCount = AddInt32(recordCount, segment.RecordCount, "text record count")
        }
      }

      ReclaimUnusedEntries(stamp)

      var segOrdinal int32 = 0
      for drawIndex in 0 ... frame.DrawRefCount {
        let drawRef = frame.DrawRefs[drawIndex]
        if drawRef.Kind != SceneDrawKind.CachedTextSegment { continue }
        let segment = frame.CachedTextSegments[drawRef.Index].Segment!!
        let key = drawSegmentKeys[segOrdinal]
        if !residentEntries.TryGetValue(key, out var entry) {
          let allocatedFirst = AllocateRange(segment.RecordCount, maxRecords)
          entry = if pooledEntries.Count > 0 {
            let last = pooledEntries.Count - 1
            let reused = pooledEntries[last]
            pooledEntries.RemoveAt(last)
            reused.FirstInstance = allocatedFirst
            reused.RecordCount = segment.RecordCount
            reused.CommittedVersion = 0uL
            reused.CommittedClipChain = 0
            reused.StagedVersion = 0uL
            reused.StagedClipChain = 0
            reused.StagedInFrame = false
            reused.FrameStamp = stamp
            reused
          } else {
            ResidentTextEntry{
              FirstInstance: allocatedFirst,
              RecordCount: segment.RecordCount,
              FrameStamp: stamp,
            }
          }
          residentEntries[key] = entry
        }
        segOrdinal++
      }

      let requiredRecords = Math.Max(highWaterRecords, 1)
      let requiredBytes = VkDeviceSize(requiredRecords) * RecordBytes
      if requiredBytes > maxStorageBufferRange {
        throw ArgumentOutOfRangeException("text record storage range")
      }
      let preserveBytes = VkDeviceSize(committedHighWaterRecords) * RecordBytes
      let _ = buffer.BeginPrepare(slotIndex, requiredBytes, completedSubmissionSerial, preserveBytes)
      let canReuseResident = committedGeneration != 0uL

      var dirtySegmentCount int32 = 0
      var dirtyRecordCount int32 = 0
      segOrdinal = 0
      for drawIndex in 0 ... frame.DrawRefCount {
        let drawRef = frame.DrawRefs[drawIndex]
        if drawRef.Kind != SceneDrawKind.CachedTextSegment { continue }
        var reference = frame.CachedTextSegments[drawRef.Index]
        let segment = reference.Segment!!
        let key = drawSegmentKeys[segOrdinal]
        let effectiveClipChain = drawClipChains[segOrdinal]
        let entry = residentEntries[key]
        reference.FirstInstance = entry.FirstInstance
        frame.CachedTextSegments[drawRef.Index] = reference
        let dirty = !canReuseResident
          || entry.CommittedVersion != segment.Version
          || entry.CommittedClipChain != effectiveClipChain
        if dirty {
          dirtySegmentCount = AddInt32(dirtySegmentCount, 1, "dirty text segment count")
          dirtyRecordCount = AddInt32(dirtyRecordCount, segment.RecordCount, "dirty text record count")
          StageSegmentRecords(slotIndex, segment, entry.FirstInstance, segment.RecordCount, effectiveClipChain)
          entry.StagedVersion = segment.Version
          entry.StagedClipChain = effectiveClipChain
          entry.StagedInFrame = true
          stagedEntries.Add(entry)
        }
        segOrdinal++
      }

      let logicalBytes = VkDeviceSize(recordCount) * RecordBytes
      let writtenBytes = VkDeviceSize(dirtyRecordCount) * RecordBytes
      let skippedBytes = logicalBytes - writtenBytes
      let retainedReuse = uint64(recordCount - dirtyRecordCount)
      let uploadRangeCount = buffer.SlotCopyCount(slotIndex)
      let fullUpload = dirtyRecordCount == recordCount && (recordCount > 0 || !canReuseResident)
      let mappedWrites = if dirtyRecordCount > 0 { 1uL } else { 0uL }

      if buffer.FlushBeforeSubmit(slotIndex, out _) != VkConstants.VK_SUCCESS {
        throw InvalidOperationException("vkFlushMappedMemoryRanges failed for Vulkan text frame data")
      }
      let flushes = if uploadRangeCount > 0 { 1uL } else { 0uL }
      UpdateDescriptorIfNeeded(slotIndex)

      preparedSlot = slotIndex
      preparedBytes = logicalBytes
      preparedRecords = recordCount
      totalSegmentCount = SaturatingAdd(totalSegmentCount, uint64(segmentCount))
      totalRunCount = SaturatingAdd(totalRunCount, uint64(runCount))
      totalRecordCount = SaturatingAdd(totalRecordCount, uint64(recordCount))
      totalWrittenBytes = SaturatingAdd(totalWrittenBytes, writtenBytes)
      totalSkippedBytes = SaturatingAdd(totalSkippedBytes, skippedBytes)
      totalDirtySegmentCount = SaturatingAdd(totalDirtySegmentCount, uint64(dirtySegmentCount))
      totalUploadRangeCount = SaturatingAdd(totalUploadRangeCount, uint64(uploadRangeCount))
      if fullUpload { totalFullUploads = SaturatingAdd(totalFullUploads, 1uL) }
      totalMappedWrites = SaturatingAdd(totalMappedWrites, mappedWrites)
      totalFlushes = SaturatingAdd(totalFlushes, flushes)
      totalRetainedReuse = SaturatingAdd(totalRetainedReuse, retainedReuse)
      totalCapacity = SaturatingAdd(totalCapacity, buffer.Capacity)
      totalBufferGeneration = SaturatingAdd(totalBufferGeneration, buffer.Generation)
      totalPrepared = SaturatingAdd(totalPrepared, 1uL)
      let stats = VulkanTextFrameStats{
        SlotIndex: slotIndex,
        SegmentCount: segmentCount,
        RunCount: runCount,
        RecordCount: recordCount,
        ByteCount: logicalBytes,
        Capacity: buffer.Capacity,
        BufferGeneration: buffer.Generation,
        TopologyKey: topologyKey,
        WrittenBytes: writtenBytes,
        SkippedBytes: skippedBytes,
        DirtySegmentCount: dirtySegmentCount,
        UploadRangeCount: uploadRangeCount,
        FullUpload: fullUpload,
        MappedWrites: mappedWrites,
        Flushes: flushes,
        RetainedReuse: retainedReuse,
        LastUseSerial: buffer.SlotLifecycle(slotIndex).LastUseSerial,
        Prepared: true,
        TotalSegmentCount: totalSegmentCount,
        TotalRunCount: totalRunCount,
        TotalRecordCount: totalRecordCount,
        TotalWrittenBytes: totalWrittenBytes,
        TotalSkippedBytes: totalSkippedBytes,
        TotalDirtySegmentCount: totalDirtySegmentCount,
        TotalUploadRangeCount: totalUploadRangeCount,
        TotalFullUploads: totalFullUploads,
        TotalMappedWrites: totalMappedWrites,
        TotalFlushes: totalFlushes,
        TotalRetainedReuse: totalRetainedReuse,
        TotalCapacity: totalCapacity,
        TotalBufferGeneration: totalBufferGeneration,
        TotalLastUseSerial: totalLastUseSerial,
        TotalPrepared: totalPrepared,
      }
      lastStats = stats
      return stats
    }

  internal func RecordUpload(commandBuffer VkCommandBuffer) {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null { throw ArgumentException("Command buffer is null", "commandBuffer") }
    if preparedSlot < 0 { throw InvalidOperationException("Vulkan text frame data is not prepared") }
    let lifecycle = buffer.SlotLifecycle(preparedSlot)
    if !lifecycle.Prepared { throw InvalidOperationException("Vulkan text frame slot is not prepared") }
    if lifecycle.Recorded {
      if lifecycle.RecordedCommandBuffer != commandBuffer {
        throw InvalidOperationException("Vulkan text frame upload belongs to another command buffer")
      }
      return
    }
    let _ = buffer.RecordUpload(commandBuffer, preparedSlot, VkConstants.VK_PIPELINE_STAGE_2_VERTEX_SHADER_BIT)
  }

  internal func FlushBeforeSubmit() VkResult {
    EnsureOpen()
    if preparedSlot < 0 { return VkConstants.VK_SUCCESS }
    let lifecycle = buffer.SlotLifecycle(preparedSlot)
    if !lifecycle.Prepared || !lifecycle.Recorded || !lifecycle.FlushPrepared {
      throw InvalidOperationException("Vulkan text frame upload is not ready for submit")
    }
    return VkConstants.VK_SUCCESS
  }

  internal func Bind(commandBuffer VkCommandBuffer, pipelineLayout VkPipelineLayout) ->
    Bind(commandBuffer, pipelineLayout, 2u)

  internal func Bind(commandBuffer VkCommandBuffer, pipelineLayout VkPipelineLayout, setIndex uint32) {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null || pipelineLayout == VkPipelineLayout.Null {
      throw ArgumentException("Vulkan text descriptor binding arguments are invalid")
    }
    if preparedSlot < 0 || !buffer.SlotLifecycle(preparedSlot).Prepared {
      throw InvalidOperationException("Vulkan text frame data is not prepared")
    }
    descriptors.Bind(preparedSlot, commandBuffer, pipelineLayout, setIndex)
  }

  internal func ValidateSubmission(slotIndex int32, submissionSerial uint64) {
    EnsureOpen()
    if slotIndex < 0 || slotIndex >= slotCount || submissionSerial == 0uL {
      throw ArgumentOutOfRangeException("submissionSerial")
    }
    if preparedSlot != slotIndex {
      throw InvalidOperationException("Vulkan text frame slot has no submitted work")
    }
    buffer.ValidateSubmission(slotIndex, submissionSerial)
  }

  internal func MarkSubmitted(slotIndex int32, submissionSerial uint64) {
    ValidateSubmission(slotIndex, submissionSerial)
    CommitPreparedEntries()
    buffer.MarkSubmitted(slotIndex, submissionSerial)
    FinishSubmitBookkeeping(submissionSerial)
  }

  internal func ReconcileSubmitted(slotIndex int32, submissionSerial uint64) {
    EnsureOpen()
    if slotIndex < 0 || slotIndex >= slotCount || submissionSerial == 0uL {
      throw ArgumentOutOfRangeException("submissionSerial")
    }
    if preparedSlot == slotIndex && buffer.SlotLifecycle(slotIndex).Prepared {
      CommitPreparedEntries()
      buffer.ReconcileSubmitted(slotIndex, submissionSerial)
      FinishSubmitBookkeeping(submissionSerial)
      return
    }
    if preparedSlot >= 0 {
      throw InvalidOperationException("Vulkan text frame data belongs to another slot")
    }
    if buffer.SlotLifecycle(slotIndex).LastUseSerial != submissionSerial {
      throw InvalidOperationException("Vulkan text frame submission state is not recoverable")
    }
  }

  internal func Collect(completedSubmissionSerial uint64) {
    EnsureOpen()
    buffer.Collect(completedSubmissionSerial)
    if lastStats.SlotIndex >= 0 && lastStats.SlotIndex < slotCount
      && buffer.SlotLifecycle(lastStats.SlotIndex).LastUseSerial == 0uL {
      lastStats.LastUseSerial = 0uL
    }
  }

  internal func Abort(slotIndex int32) {
    EnsureOpen()
    if slotIndex < 0 || slotIndex >= slotCount { throw ArgumentOutOfRangeException("slotIndex") }
    if preparedSlot != slotIndex { return }
    for entry in stagedEntries {
      entry.StagedInFrame = false
    }
    stagedEntries.Clear()
    buffer.Abort(slotIndex)
    preparedSlot = -1
    preparedBytes = 0uL
    preparedRecords = 0
    lastStats.Prepared = false
  }

  internal func DisposeAfterDeviceLoss() {
    if disposed { return }
    disposed = true
    preparedSlot = -1
    preparedBytes = 0uL
    preparedRecords = 0
    residentEntries.Clear()
    freeRanges.Clear()
    stagedEntries.Clear()
    pooledEntries.Clear()
    highWaterRecords = 0
    committedHighWaterRecords = 0
    Array.Clear(boundGenerations)
    committedGeneration = 0uL
    buffer.ResetAfterDeviceLoss()
    lastStats.Prepared = false
    lastStats.Capacity = 0uL
    lastStats.BufferGeneration = 0uL
    lastStats.LastUseSerial = 0uL
    descriptors.Destroy()
  }

  public func Dispose() {
    if disposed { return }
    if preparedSlot >= 0 { throw InvalidOperationException("Vulkan text frame data has prepared work") }
    for i in 0 ... slotCount {
      let lifecycle = buffer.SlotLifecycle(i)
      if lifecycle.Submitted || lifecycle.LastUseSerial != 0uL {
        throw InvalidOperationException("Vulkan text frame data is still in flight")
      }
    }
    disposed = true
    buffer.Dispose()
    descriptors.Destroy()
  }

  deinit {
    try { Dispose() } catch (_ Exception) { }
  }

  private func CommitPreparedEntries() {
    for entry in stagedEntries {
      if entry.StagedInFrame {
        entry.CommittedVersion = entry.StagedVersion
        entry.CommittedClipChain = entry.StagedClipChain
        entry.StagedInFrame = false
      }
    }
    stagedEntries.Clear()
    committedHighWaterRecords = highWaterRecords
    committedGeneration = buffer.Generation
  }

  private func FinishSubmitBookkeeping(submissionSerial uint64) {
    preparedSlot = -1
    preparedBytes = 0uL
    preparedRecords = 0
    totalLastUseSerial = SaturatingAdd(totalLastUseSerial, submissionSerial)
    lastStats.Prepared = false
    lastStats.LastUseSerial = submissionSerial
    lastStats.TotalLastUseSerial = totalLastUseSerial
  }

  private func ReclaimUnusedEntries(stamp uint64) {
    staleKeys.Clear()
    for pair in residentEntries {
      if pair.Value.FrameStamp != stamp {
        staleKeys.Add(pair.Key)
      }
    }
    for key in staleKeys {
      let entry = residentEntries[key]
      residentEntries.Remove(key)
      FreeRange(entry.FirstInstance, entry.RecordCount)
      if pooledEntries.Count < 64 { pooledEntries.Add(entry) }
    }
    staleKeys.Clear()
  }

  private func AllocateRange(count int32, maxRecords uint64) int32 {
    for i in 0 ... freeRanges.Count {
      let freeRange = freeRanges[i]
      if freeRange.Count >= count {
        let assigned = freeRange.FirstInstance
        if freeRange.Count == count {
          freeRanges.RemoveAt(i)
        } else {
          freeRanges[i] = TextFreeRange{ FirstInstance: freeRange.FirstInstance + count, Count: freeRange.Count - count }
        }
        return assigned
      }
    }
    if uint64(count) > maxRecords - uint64(highWaterRecords) {
      throw ArgumentOutOfRangeException("text record storage range")
    }
    let assigned = highWaterRecords
    highWaterRecords += count
    return assigned
  }

  private func FreeRange(first int32, count int32) {
    if count <= 0 { return }
    var insertAt = 0
    while insertAt < freeRanges.Count && freeRanges[insertAt].FirstInstance < first {
      insertAt++
    }
    freeRanges.Insert(insertAt, TextFreeRange{ FirstInstance: first, Count: count })
    if insertAt + 1 < freeRanges.Count {
      let current = freeRanges[insertAt]
      let next = freeRanges[insertAt + 1]
      if current.FirstInstance + current.Count == next.FirstInstance {
        freeRanges[insertAt] = TextFreeRange{ FirstInstance: current.FirstInstance, Count: current.Count + next.Count }
        freeRanges.RemoveAt(insertAt + 1)
      }
    }
    if insertAt > 0 {
      let prev = freeRanges[insertAt - 1]
      let current = freeRanges[insertAt]
      if prev.FirstInstance + prev.Count == current.FirstInstance {
        freeRanges[insertAt - 1] = TextFreeRange{ FirstInstance: prev.FirstInstance, Count: prev.Count + current.Count }
        freeRanges.RemoveAt(insertAt)
      }
    }
    while freeRanges.Count > 0 {
      let last = freeRanges[freeRanges.Count - 1]
      if last.FirstInstance + last.Count != highWaterRecords { break }
      highWaterRecords = last.FirstInstance
      freeRanges.RemoveAt(freeRanges.Count - 1)
    }
  }

  private func StageSegmentRecords(slotIndex int32, segment VulkanRetainedTextSegment,
    destinationFirst int32, recordCount int32, clipChainId int32) {
      if destinationFirst < 0 || recordCount <= 0 || destinationFirst > Int32.MaxValue - recordCount {
        throw ArgumentOutOfRangeException("text record copy range")
      }
      let dstOffset = VkDeviceSize(destinationFirst) * RecordBytes
      let copyBytes = VkDeviceSize(recordCount) * RecordBytes
      let stagedPtr = buffer.Stage(slotIndex, dstOffset, copyBytes)
      fixed records *HbGpuTextInstanceRecord = segment.Records {
        System.Buffer.MemoryCopy(records, stagedPtr, int64(copyBytes), int64(copyBytes))
      }
      if clipChainId != segment.ClipChainId {
        let destination = *HbGpuTextInstanceRecord(stagedPtr)
        for index in 0 ... recordCount {
          destination[index].glyphInput_z = uint32(clipChainId)
        }
      }
    }

  private func ValidateSegment(drawRef DrawRef,
    reference CachedTextSegmentRefRecord, frame SceneFrame) VulkanRetainedTextSegment {
      if drawRef.ClipChainId < 0 || drawRef.ClipChainId >= frame.ClipChainCount
        || reference.SegmentId == 0uL || reference.SegmentVersion == 0uL
        || reference.GlyphCount <= 0 || reference.TransformIndex < -1
        || reference.TransformIndex >= frame.TransformCount {
          throw ArgumentException("cached text segment reference is invalid")
        }
      guard let segment = reference.Segment else { throw ArgumentNullException("segment") }
      if segment.Id == 0uL || segment.Version == 0uL
        || reference.SegmentId != segment.Id
        || reference.SegmentVersion != segment.Version
        || reference.GlyphCount != segment.GlyphCount
        || segment.ClipChainId < 0
        || segment.RecordCount != segment.GlyphCount
        || segment.RecordCount <= 0
        || segment.RecordCount > segment.Records.Length
        || segment.RunCount <= 0 || segment.RunCount > segment.Runs.Length {
          throw ArgumentException("cached text segment is invalid")
        }
      var expectedFirst int32 = 0
      for runIndex in 0 ... segment.RunCount {
        let run = segment.Runs[runIndex]
        if run.FirstInstance < 0 || run.InstanceCount <= 0
          || run.FirstInstance != expectedFirst
          || run.FirstInstance > segment.RecordCount
          || run.InstanceCount > segment.RecordCount - run.FirstInstance
          || run.PipelineKind > 1u
          || !run.AtlasId.IsValid || run.AtlasId.Kind != SceneResourceKind.Atlas {
            throw ArgumentException("cached text segment run is invalid")
          }
        expectedFirst = AddInt32(expectedFirst, run.InstanceCount, "text run record count")
      }
      if expectedFirst != segment.RecordCount {
        throw ArgumentException("cached text segment runs do not partition records")
      }
      return segment
    }

  private func CreateDescriptorResources() {
    var poolSize = VkDescriptorPoolSize{
      _type: VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,
      descriptorCount: uint32(slotCount),
    }
    let layouts *VkDescriptorSetLayout = stackalloc[2]VkDescriptorSetLayout
    for slot in 0 ... slotCount {
      layouts[slot] = descriptorSetLayout
    }
    fixed setPointer *VkDescriptorSet = descriptors.Sets {
      descriptors.Adopt(VulkanDescriptorFactory.CreatePoolAndAllocate(
        device, dispatch, objectAccounting, &poolSize, 1u, layouts, uint32(slotCount), setPointer
      ))
    }
  }

  private func UpdateDescriptorIfNeeded(slotIndex int32) {
    if boundGenerations[slotIndex] == buffer.Generation { return }
    VulkanDescriptorFactory.WriteStorageBuffer(
      device, dispatch, descriptors.Sets[slotIndex], 0u, buffer.Buffer, 0uL, VkDeviceSize(VkConstants.VK_WHOLE_SIZE)
    )
    boundGenerations[slotIndex] = buffer.Generation
  }

  private func EnsureOpen() {
    if disposed { throw ObjectDisposedException("VulkanTextFrameData") }
  }

  private func AddInt32(current int32, value int32, name string) int32 {
    if value < 0 || current > Int32.MaxValue - value {
      throw OverflowException(name + " overflow")
    }
    return current + value
  }

  private func MixTopology(hash uint64, value uint64) uint64 -> (hash ^ value) * TopologyHashPrime

  private func MixResource(hash uint64, value ResourceId) uint64 {
    var result = MixTopology(hash, uint64(int32(value.Kind)))
    result = MixTopology(result, value.LogicalId)
    return MixTopology(result, value.Version)
  }

  private func SaturatingAdd(current uint64, value uint64) uint64 ->
    if value > uint64.MaxValue - current { uint64.MaxValue } else { current + value }
}
