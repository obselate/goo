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
  var TotalWrittenBytes VkDeviceSize
  var TotalSkippedBytes VkDeviceSize
  var TotalDirtySegmentCount uint64
  var TotalUploadRangeCount uint64
  var TotalFullUploads uint64
  var TotalMappedWrites uint64
  var TotalFlushes uint64
  var TotalRetainedReuse uint64
}

private data struct TextSegmentKey(SegmentId uint64, Occurrence int32) { }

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

internal unsafe sealed class VulkanTextFrameData : VulkanResidentFrameBase {
  private const RecordBytes VkDeviceSize = 128uL
  private const TopologyHashOffset uint64 = 14695981039346656037uL

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let accounting VulkanObjectAccounting?
  private let ownerId uint64
  private let orderBufs []VkBuffer
  private let orderAllocs []VulkanMemoryAllocation?
  private let orderCaps []VkDeviceSize
  private let orderGens []uint64
  private let boundOrderGens []uint64
  private var orderNextGen uint64
  private var orderCursor int32
  private var committedGen uint64
  private let rangeAlloc VulkanSlotRangeAllocator = VulkanSlotRangeAllocator()
  private let residentEntries Dictionary[TextSegmentKey, ResidentTextEntry] =
    Dictionary[TextSegmentKey, ResidentTextEntry](16)
  private let frameOccurrences Dictionary[uint64, int32] = Dictionary[uint64, int32](16)
  private let staleKeys List[TextSegmentKey] = List[TextSegmentKey](16)
  private let stagedEntries List[ResidentTextEntry] = List[ResidentTextEntry](16)
  private let pooledEntries List[ResidentTextEntry] = List[ResidentTextEntry](16)
  private var drawKeys []TextSegmentKey = [64]TextSegmentKey
  private var drawIndices []int32 = [64]int32
  private var drawClips []int32 = [64]int32
  private var frameStamp uint64
  private var lastStats VulkanTextFrameStats
  private var totals VulkanTextFrameStats

  internal prop PreparedSlot int32 { get -> activeSlot }
  internal prop PreparedBytes VkDeviceSize { get; private set }
  internal prop PreparedRecordCount int32 { get; private set }
  internal prop LastStats VulkanTextFrameStats { get -> lastStats }
  internal prop Totals VulkanTextFrameStats { get -> totals }

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, nativeAllocator VulkanMemoryAllocator,
    nativeDescriptorSetLayout VkDescriptorSetLayout, nativeMaxStorageBufferRange VkDeviceSize,
    nativeSlotCount int32, nativeObjectAccounting VulkanObjectAccounting?, ownerId uint64 = 0uL)
    : base(nativeDevice, nativeDispatch, nativeAllocator, nativeMaxStorageBufferRange,
      nativeSlotCount, nativeObjectAccounting, 4096uL, ownerId,
      "VulkanTextFrameData", "text frame", RecordBytes, nativeSlotCount) {
    vkArg(nativeDescriptorSetLayout != VkDescriptorSetLayout.Null, "Text descriptor set layout is null")
    device = nativeDevice
    dispatch = nativeDispatch
    allocator = nativeAllocator
    accounting = nativeObjectAccounting
    this.ownerId = ownerId
    orderBufs = [nativeSlotCount]VkBuffer
    orderAllocs = [nativeSlotCount]VulkanMemoryAllocation?
    orderCaps = [nativeSlotCount]VkDeviceSize
    orderGens = [nativeSlotCount]uint64
    boundOrderGens = [nativeSlotCount]uint64
    try { descriptors.InitStoragePool(nativeDescriptorSetLayout, 2) } catch (_ Exception) {
      Dispose()
      rethrow
    }
  }

  internal func Prepare(
    frame SceneFrame, slotIndex int32, completedSubmissionSerial uint64,
    clipChainOverrides ([]int32)? = nil) VulkanTextFrameStats {
    CheckSlot(slotIndex)
    ArgumentNullException.ThrowIfNull(frame, "frame")
    vkCheck(activeSlot < 0, "Text frame data already prepared")
    Collect(completedSubmissionSerial)
    buffer.EnsureSlotIdle(slotIndex, completedSubmissionSerial, "text frame")
    let maxRecords = Math.Min(maxRange / RecordBytes, uint64(Int32.MaxValue))
    let stamp = ++frameStamp
    frameOccurrences.Clear()
    stagedEntries.Clear()
    if frame.CachedTextSegmentCount > drawKeys.Length {
      drawKeys = GrowArray(drawKeys, 0, frame.CachedTextSegmentCount, 64)
      drawIndices = GrowArray(drawIndices, 0, frame.CachedTextSegmentCount, 64)
      drawClips = GrowArray(drawClips, 0, frame.CachedTextSegmentCount, 64)
    }
    var segCount = 0
    var runCount = 0
    var recCount = 0
    var topo = TopologyHashOffset
    for drawIndex in 0 ... frame.DrawRefCount {
      let r = frame.DrawRefs[drawIndex]
      topo = SceneSubHashMix(SceneSubHashMix(SceneSubHashMix(
        topo, uint64(int32(r.Kind))), uint64(r.Index)), uint64(r.Flags))
      let isText = r.Kind == SceneDrawKind.CachedTextSegment
      let clip = isText && clipChainOverrides != nil ? clipChainOverrides[r.Index] : r.ClipChainId
      topo = SceneSubHashMix(topo, uint64(clip))
      if !isText { continue }
      let seg = ValidateSegment(r, frame.CachedTextSegments[r.Index], frame)
      let occ = frameOccurrences.TryGetValue(seg.Id, out var prev) ? prev : 0
      frameOccurrences[seg.Id] = occ + 1
      let key = TextSegmentKey(seg.Id, occ)
      drawKeys[segCount] = key
      drawIndices[segCount] = r.Index
      drawClips[segCount++] = clip
      if residentEntries.TryGetValue(key, out var existing) && existing.RecordCount == seg.RecordCount {
        existing.FrameStamp = stamp
      }
      topo = SceneSubHashMix(SceneSubHashMix(SceneSubHashMix(
        topo, seg.Id), uint64(seg.RecordCount)), uint64(seg.RunCount))
      for ri in 0 ... seg.RunCount {
        let run = seg.Runs[ri]
        topo = SceneSubHashMix(SceneSubHashMix(topo, uint64(run.FirstInstance)), uint64(run.InstanceCount))
        topo = SceneSubHashMix(SceneSubHashMix(SceneSubHashMix(
          topo, uint64(int32(run.AtlasId.Kind))), run.AtlasId.LogicalId), run.AtlasId.Version)
        topo = SceneSubHashMix(topo, uint64(run.PipelineKind))
        if runCount == Int32.MaxValue { throw OverflowException("text run count overflow") }
        runCount++
      }
      vkRange(uint64(seg.RecordCount) <= maxRecords - uint64(recCount), "text record storage range")
      recCount += seg.RecordCount
    }
    ReclaimUnused(stamp)
    for i in 0 ... segCount {
      let key = drawKeys[i]
      if residentEntries.ContainsKey(key) { continue }
      let seg = frame.CachedTextSegments[drawIndices[i]].Segment!!
      let first = rangeAlloc.Allocate(seg.RecordCount, maxRecords)
      let entry = if pooledEntries.Count > 0 {
        let last = pooledEntries.Count - 1
        let e = pooledEntries[last]
        pooledEntries.RemoveAt(last)
        e
      } else { ResidentTextEntry() }
      entry.FirstInstance = first
      entry.RecordCount = seg.RecordCount
      entry.CommittedVersion = 0uL
      entry.CommittedClipChain = 0
      entry.StagedInFrame = false
      entry.FrameStamp = stamp
      residentEntries[key] = entry
    }
    let reqBytes = VkDeviceSize(Math.Max(rangeAlloc.HighWater, 1)) * RecordBytes
    vkRange(reqBytes <= maxRange, "text record storage range")
    let _ = buffer.BeginPrepare(
      slotIndex, reqBytes, completedSubmissionSerial, VkDeviceSize(rangeAlloc.CommittedHighWater) * RecordBytes)
    let canReuse = committedGen != 0uL
    var dirtySegs = 0
    var dirtyRecs = 0
    for i in 0 ... segCount {
      let segIdx = drawIndices[i]
      var reference = frame.CachedTextSegments[segIdx]
      let seg = reference.Segment!!
      let clip = drawClips[i]
      let entry = residentEntries[drawKeys[i]]
      reference.FirstInstance = entry.FirstInstance
      frame.CachedTextSegments[segIdx] = reference
      if !canReuse || entry.CommittedVersion != seg.Version || entry.CommittedClipChain != clip {
        dirtySegs++
        dirtyRecs += seg.RecordCount
        StageSegment(slotIndex, seg, entry.FirstInstance, seg.RecordCount, clip)
        entry.StagedVersion = seg.Version
        entry.StagedClipChain = clip
        entry.StagedInFrame = true
        stagedEntries.Add(entry)
      }
    }
    let logical = VkDeviceSize(recCount) * RecordBytes
    let written = VkDeviceSize(dirtyRecs) * RecordBytes
    let skipped = logical - written
    let reuse = uint64(recCount - dirtyRecs)
    let ranges = buffer.SlotCopyCount(slotIndex)
    let full = dirtyRecs == recCount && (recCount > 0 || !canReuse)
    let mapped = dirtyRecs > 0 ? 1uL : 0uL
    let flushes = ranges > 0 ? 1uL : 0uL
    let reqOrderBytes = Math.Max(4096uL,
      VkDeviceSize(Math.Max(recCount, 1)) * uint64(VulkanSceneDamageJournal.MaxDamageRects) * 4uL)
    vkRange(reqOrderBytes <= maxRange, "text order storage range")
    EnsureOrderBuffer(slotIndex, reqOrderBytes)
    orderCursor = 0
    buffer.FlushOrThrow(slotIndex, "text frame data")
    SyncSingleDescriptor(slotIndex)
    if boundOrderGens[slotIndex] != orderGens[slotIndex] {
      descriptors.WriteStorage(slotIndex, 1u, orderBufs[slotIndex])
      boundOrderGens[slotIndex] = orderGens[slotIndex]
    }
    activeSlot = slotIndex
    PreparedBytes = logical
    PreparedRecordCount = recCount
    totals.TotalWrittenBytes = vkSatAdd(totals.TotalWrittenBytes, written)
    totals.TotalSkippedBytes = vkSatAdd(totals.TotalSkippedBytes, skipped)
    totals.TotalDirtySegmentCount = vkSatAdd(totals.TotalDirtySegmentCount, uint64(dirtySegs))
    totals.TotalUploadRangeCount = vkSatAdd(totals.TotalUploadRangeCount, uint64(ranges))
    if full { totals.TotalFullUploads = vkSatAdd(totals.TotalFullUploads, 1uL) }
    totals.TotalMappedWrites = vkSatAdd(totals.TotalMappedWrites, mapped)
    totals.TotalFlushes = vkSatAdd(totals.TotalFlushes, flushes)
    totals.TotalRetainedReuse = vkSatAdd(totals.TotalRetainedReuse, reuse)
    lastStats = VulkanTextFrameStats{
      SlotIndex: slotIndex, SegmentCount: segCount, RunCount: runCount, RecordCount: recCount,
      ByteCount: logical, Capacity: buffer.Capacity, BufferGeneration: buffer.Generation,
      TopologyKey: topo, WrittenBytes: written, SkippedBytes: skipped, DirtySegmentCount: dirtySegs,
      UploadRangeCount: ranges, FullUpload: full, MappedWrites: mapped, Flushes: flushes,
      RetainedReuse: reuse, LastUseSerial: buffer.SlotLifecycle(slotIndex).LastUseSerial, Prepared: true,
      TotalWrittenBytes: totals.TotalWrittenBytes, TotalSkippedBytes: totals.TotalSkippedBytes,
      TotalDirtySegmentCount: totals.TotalDirtySegmentCount, TotalUploadRangeCount: totals.TotalUploadRangeCount,
      TotalFullUploads: totals.TotalFullUploads, TotalMappedWrites: totals.TotalMappedWrites,
      TotalFlushes: totals.TotalFlushes, TotalRetainedReuse: totals.TotalRetainedReuse,
    }
    return lastStats
  }

  internal func RecordUpload(commandBuffer VkCommandBuffer) ->
    RecordCore(commandBuffer, VkConstants.VK_PIPELINE_STAGE_2_VERTEX_SHADER_BIT)

  internal func AppendOrderRange(firstInstance uint32, count uint32) uint32 {
    EnsureOpen()
    vkCheck(activeSlot >= 0, "Text frame data is not prepared")
    let slot = activeSlot
    let capWords = orderCaps[slot] / 4uL
    let start = uint32(orderCursor)
    vkCheck(uint64(start) + uint64(count) <= capWords, "Text order buffer capacity exceeded")
    let dst = *uint32(orderAllocs[slot]!!.mapped)
    let cnt = int32(count)
    let baseIdx = int32(start)
    for k in 0 ... cnt { dst[baseIdx + k] = firstInstance + uint32(k) }
    orderCursor = baseIdx + cnt
    return start
  }

  internal func FlushBeforeSubmit() VkResult {
    EnsureOpen()
    if activeSlot >= 0 {
      let lc = buffer.SlotLifecycle(activeSlot)
      vkCheck(lc.Prepared && lc.Recorded && lc.FlushPrepared, "Text upload not ready for submit")
      if orderCursor > 0 && orderAllocs[activeSlot] != nil {
        let r = allocator.FlushBeforeSubmit(orderAllocs[activeSlot]!!, 0uL, VkDeviceSize(orderCursor) * 4uL, out _)
        if r != VkConstants.VK_SUCCESS { return r }
      }
    }
    return VkConstants.VK_SUCCESS
  }

  internal func Bind(commandBuffer VkCommandBuffer, pipelineLayout VkPipelineLayout) ->
    BindCore(commandBuffer, pipelineLayout, 2u)
  internal func Bind(commandBuffer VkCommandBuffer, pipelineLayout VkPipelineLayout, setIndex uint32) ->
    BindCore(commandBuffer, pipelineLayout, setIndex)

  internal override func ReconcileSubmitted(slotIndex int32, submissionSerial uint64) {
    CheckSubmitArgs(slotIndex, submissionSerial)
    if activeSlot == slotIndex && buffer.SlotLifecycle(slotIndex).Prepared {
      buffer.ReconcileSubmitted(slotIndex, submissionSerial)
      OnAfterSubmit(submissionSerial)
      return
    }
    vkCheck(activeSlot < 0 && buffer.SlotLifecycle(slotIndex).LastUseSerial == submissionSerial,
      "Text frame submission state not recoverable")
  }

  internal override func Collect(completedSubmissionSerial uint64) {
    EnsureOpen()
    buffer.Collect(completedSubmissionSerial)
    if lastStats.SlotIndex >= 0 && lastStats.SlotIndex < slotCount
      && buffer.SlotLifecycle(lastStats.SlotIndex).LastUseSerial == 0uL { lastStats.LastUseSerial = 0uL }
  }

  internal override func Abort(slotIndex int32) {
    CheckSlot(slotIndex)
    if activeSlot != slotIndex { return }
    for entry in stagedEntries { entry.StagedInFrame = false }
    stagedEntries.Clear()
    buffer.Abort(slotIndex)
    OnClearActive()
    lastStats.Prepared = false
  }

  protected override func OnAfterSubmit(serial uint64) {
    for entry in stagedEntries {
      if entry.StagedInFrame {
        entry.CommittedVersion = entry.StagedVersion
        entry.CommittedClipChain = entry.StagedClipChain
        entry.StagedInFrame = false
      }
    }
    stagedEntries.Clear()
    rangeAlloc.CommittedHighWater = rangeAlloc.HighWater
    committedGen = buffer.Generation
    OnClearActive()
    lastStats.Prepared = false
    lastStats.LastUseSerial = serial
  }

  protected override func OnClearActive() {
    activeSlot = -1
    orderCursor = 0
    PreparedBytes = 0uL
    PreparedRecordCount = 0
  }

  protected override func OnDeviceLoss() {
    DestroyOrderBuffers()
    residentEntries.Clear()
    rangeAlloc.Reset()
    stagedEntries.Clear()
    pooledEntries.Clear()
    committedGen = 0uL
    lastStats = VulkanTextFrameStats{}
  }

  protected override func OnDisposeResources() {
    DestroyOrderBuffers()
  }

  private func EnsureOrderBuffer(slot int32, reqBytes VkDeviceSize) {
    if orderBufs[slot] != VkBuffer.Null && orderCaps[slot] >= reqBytes { return }
    var next = orderCaps[slot] == 0uL ? 4096uL : orderCaps[slot]
    while next < reqBytes {
      next = next > maxRange / 2uL ? maxRange : next * 2uL
    }
    next = Math.Min(next, maxRange)
    if orderBufs[slot] != VkBuffer.Null {
      var oldBuf = orderBufs[slot]
      var oldAlloc = orderAllocs[slot]
      orderBufs[slot] = VkBuffer.Null
      orderAllocs[slot] = nil
      orderCaps[slot] = 0uL
      VulkanBufferFactory.Destroy(device, dispatch, allocator, accounting, ref oldBuf, ref oldAlloc, accounting != nil)
    }
    let c = VulkanBufferFactory.CreateMapped(
      device, dispatch, allocator, accounting, next, uint32(VkConstants.VK_BUFFER_USAGE_STORAGE_BUFFER_BIT),
      VulkanMemoryPolicy.DeviceLocalHostVisiblePreferred, VulkanMemoryOwnerKind.Buffer, ownerId)
    orderBufs[slot] = c.Buffer
    orderAllocs[slot] = c.Allocation
    orderCaps[slot] = next
    orderNextGen++
    orderGens[slot] = orderNextGen
  }

  private func DestroyOrderBuffers() {
    for i in 0 ... orderBufs.Length {
      if orderBufs[i] != VkBuffer.Null || orderAllocs[i] != nil {
        var b = orderBufs[i]
        var a = orderAllocs[i]
        orderBufs[i] = VkBuffer.Null
        orderAllocs[i] = nil
        VulkanBufferFactory.Destroy(device, dispatch, allocator, accounting, ref b, ref a, accounting != nil)
      }
      orderCaps[i] = 0uL
      orderGens[i] = 0uL
      boundOrderGens[i] = 0uL
    }
    orderCursor = 0
  }

  public override func Dispose() {
    if disposed { return }
    vkCheck(activeSlot < 0, "Text frame data has prepared work")
    buffer.EnsureIdleForDispose("text frame data")
    base.Dispose()
  }

  private func ReclaimUnused(stamp uint64) {
    staleKeys.Clear()
    for pair in residentEntries { if pair.Value.FrameStamp != stamp { staleKeys.Add(pair.Key) } }
    for key in staleKeys {
      let entry = residentEntries[key]
      residentEntries.Remove(key)
      rangeAlloc.Free(entry.FirstInstance, entry.RecordCount)
      if pooledEntries.Count < 64 { pooledEntries.Add(entry) }
    }
    staleKeys.Clear()
  }

  private func StageSegment(
    slot int32, seg VulkanRetainedTextSegment, dstFirst int32, count int32, clip int32) {
    let bytes = VkDeviceSize(count) * RecordBytes
    let staged = buffer.Stage(slot, VkDeviceSize(dstFirst) * RecordBytes, bytes)
    fixed recs *HbGpuTextInstanceRecord = seg.Records {
      Buffer.MemoryCopy(recs, staged, int64(bytes), int64(bytes))
    }
    if clip != seg.ClipChainId {
      let dst = *HbGpuTextInstanceRecord(staged)
      for i in 0 ... count { dst[i].glyphInput_z = uint32(clip) }
    }
  }

  private func ValidateSegment(
    drawRef DrawRef, r CachedTextSegmentRefRecord, frame SceneFrame) VulkanRetainedTextSegment {
    vkArg(drawRef.ClipChainId >= 0 && drawRef.ClipChainId < frame.ClipChainCount
      && r.SegmentId != 0uL && r.SegmentVersion != 0uL && r.GlyphCount > 0
      && r.TransformIndex >= -1 && r.TransformIndex < frame.TransformCount, "invalid text segment ref")
    guard let seg = r.Segment else { throw ArgumentNullException("segment") }
    vkArg(r.SegmentId == seg.Id && r.SegmentVersion == seg.Version && r.GlyphCount == seg.GlyphCount
      && seg.ClipChainId >= 0 && seg.RecordCount == seg.GlyphCount && seg.RecordCount <= seg.Records.Length
      && seg.RunCount > 0 && seg.RunCount <= seg.Runs.Length, "invalid text segment")
    var expected = 0
    for i in 0 ... seg.RunCount {
      let run = seg.Runs[i]
      vkArg(run.FirstInstance == expected && run.InstanceCount > 0 && run.PipelineKind <= 1u
        && run.AtlasId.IsValid && run.AtlasId.Kind == SceneResourceKind.Atlas, "invalid text segment run")
      expected += run.InstanceCount
    }
    vkArg(expected == seg.RecordCount, "text segment run partition mismatch")
    return seg
  }
}
