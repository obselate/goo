package Goo

import System
import System.Collections.Generic
import System.Numerics
import System.Runtime.InteropServices

@StructLayout(LayoutKind.Explicit, Size = 128)
internal struct VulkanShaderEffectPushConstants {
  @FieldOffset(0) var Parameter0 Vector4
  @FieldOffset(16) var Parameter1 Vector4
  @FieldOffset(32) var Parameter2 Vector4
  @FieldOffset(48) var Parameter3 Vector4
  @FieldOffset(64) var Parameter4 Vector4
  @FieldOffset(80) var Parameter5 Vector4
  @FieldOffset(96) var Parameter6 Vector4
  @FieldOffset(112) var Parameter7 Vector4
}

internal unsafe struct PrimitiveTransform {
  var A float32
  var B float32
  var C float32
  var D float32
  var TX float32
  var TY float32
}

internal struct PrimitiveClip {
  var Left int32
  var Top int32
  var Right int32
  var Bottom int32
}

internal struct PackedPrimitiveColor {
  var Rgb uint32
  var Alpha uint32
}

internal data struct VulkanPrimitiveRecordResult {
  var drawCallCount uint64
  var pipelineChangeCount uint64
  var descriptorChangeCount uint64
}

internal struct DescriptorBindCache {
  var Bound bool
  var Layout VkPipelineLayout
  var Slot int32
  internal func Matches(layout VkPipelineLayout, slot int32) bool -> Bound && Layout == layout && Slot == slot
  internal func Set(layout VkPipelineLayout, slot int32) {
    Bound = true
    Layout = layout
    Slot = slot
  }
  internal func Reset() {
    Bound = false
    Layout = VkPipelineLayout.Null
    Slot = -1
  }
}

internal unsafe struct ResolvedTransformEntry {
  var World PrimitiveTransform
  var Content PrimitiveTransform
  var Scroll ScrollTranslation
  var ScrollKey uint64
  var Stamp uint64
}

internal struct HoistedLayerSlot {
  var Recorded bool
  var Target VulkanOffscreenLayerTarget?
  var Record LayerRecord
  var ContentKey uint64
}

internal struct OccluderEntry {
  var Rect PrimitiveClip
  var DrawIdx int32
  var Seg int32
}

internal struct RectClipCacheEntry {
  var Pixels PrimitiveClip
  var Depth int32
  var Stamp int32
}

internal struct DrawRangeEntry {
  var OrderStart uint32
  var DirectStart int32
}

internal unsafe struct RendererTargetView {
  var OriginX float32
  var OriginY float32
  var DitherX float32
  var DitherY float32
  var Extent VkExtent2D
  var PhysExtent VkExtent2D
  var ForceZeroScissor bool
}

internal struct VulkanLayerRenderState {
  var Record LayerRecord
  var Target VulkanOffscreenLayerTarget?
  var BackdropTarget VulkanOffscreenLayerTarget?
  var ParentTarget VulkanOffscreenLayerTarget?
  var ParentView RendererTargetView
  var ParentClipDepth int32
  var ClipSnapOffset int32
  var TimestampHandle int32
}

internal data struct VulkanSlotFreeRange(FirstSlot int32, Count int32)
internal data struct RetainedChunkKey(OwnerId uint64, SubOrdinal int32)

private func popLast[T](list List[T]) T {
  let i = list.Count - 1
  let v = list[i]
  list.RemoveAt(i)
  return v
}

internal sealed class VulkanSlotRangeAllocator {
  private let freeRanges List[VulkanSlotFreeRange] = List[VulkanSlotFreeRange](16)
  internal var HighWater int32
  internal var CommittedHighWater int32

  internal func Allocate(count int32, maxSlots uint64) int32 {
    vkRng(count > 0, "count")
    for i in 0 ... freeRanges.Count {
      let r = freeRanges[i]
      if r.Count < count { continue }
      if r.Count == count { freeRanges.RemoveAt(i) }
      else { freeRanges[i] = VulkanSlotFreeRange(r.FirstSlot + count, r.Count - count) }
      return r.FirstSlot
    }
    vkRng(uint64(count) <= maxSlots - uint64(HighWater), "slot range capacity")
    let slot = HighWater
    HighWater += count
    return slot
  }

  private func MergeNext(i int32) {
    if i < 0 || i + 1 >= freeRanges.Count { return }
    let (a, b) = (freeRanges[i], freeRanges[i + 1])
    if a.FirstSlot + a.Count != b.FirstSlot { return }
    freeRanges[i] = VulkanSlotFreeRange(a.FirstSlot, a.Count + b.Count)
    freeRanges.RemoveAt(i + 1)
  }

  internal func Free(first int32, count int32) {
    if count <= 0 { return }
    var at = 0
    while at < freeRanges.Count && freeRanges[at].FirstSlot < first { at++ }
    freeRanges.Insert(at, VulkanSlotFreeRange(first, count))
    MergeNext(at)
    MergeNext(at - 1)
    while freeRanges.Count > 0 {
      let last = freeRanges[freeRanges.Count - 1]
      if last.FirstSlot + last.Count != HighWater { break }
      HighWater = last.FirstSlot
      freeRanges.RemoveAt(freeRanges.Count - 1)
    }
  }

  internal func Reset(initHw int32 = 0) {
    freeRanges.Clear()
    HighWater = initHw
    CommittedHighWater = 0
  }
}

internal sealed class RetainedChunkEntry {
  internal var FirstSlot int32
  internal var RecordCount int32
  internal var CommittedDigest uint64
  internal var StagedDigest uint64
  internal var Staged bool
  internal var FastEligible bool
  internal var FrameStamp uint64
  internal var PerDrawOrderCounts ([]int32)?
  internal var HasAuxiliary bool
  internal var OrderLocalOffsets ([]int32)?
}

internal sealed class TransformSlotEntry {
  internal var Slot uint32
  internal var CommittedScrollX float32
  internal var CommittedScrollY float32
  internal var Committed bool
  internal var StagedScrollX float32
  internal var StagedScrollY float32
  internal var Staged bool
  internal var FrameStamp uint64
}

internal sealed class VulkanTransformSlotTable {
  private let entries Dictionary[uint64, TransformSlotEntry] = Dictionary[uint64, TransformSlotEntry](16)
  private let freeSlots List[uint32] = List[uint32](16)
  private let staleKeys List[uint64] = List[uint64](16)
  private let staged List[TransformSlotEntry] = List[TransformSlotEntry](16)
  private let pool List[TransformSlotEntry] = List[TransformSlotEntry](16)
  internal var HighWater uint32 = 1u
  internal var CommittedHighWater uint32
  internal var IdentityCommitted bool

  internal func Resolve(
    key uint64, sx float32, sy float32, stamp uint64, out needsUpload bool) uint32 {
    if key == 0uL {
      needsUpload = false
      return 0u
    }
    if !entries.TryGetValue(key, out var e) {
      let slot = freeSlots.Count > 0 ? popLast(freeSlots) : HighWater
      if slot == HighWater { HighWater++ }
      e = pool.Count > 0 ? popLast(pool) : TransformSlotEntry{}
      e.Slot = slot
      e.Committed = false
      e.Staged = false
      entries[key] = e
    }
    e.FrameStamp = stamp
    if e.Staged && e.StagedScrollX == sx && e.StagedScrollY == sy {
      needsUpload = false
      return e.Slot
    }
    needsUpload = !e.Committed || e.CommittedScrollX != sx || e.CommittedScrollY != sy
    if needsUpload {
      e.StagedScrollX = sx
      e.StagedScrollY = sy
      if !e.Staged {
        e.Staged = true
        staged.Add(e)
      }
    }
    return e.Slot
  }

  internal func ReclaimUnused(stamp uint64) {
    staleKeys.Clear()
    for p in entries { if p.Value.FrameStamp != stamp { staleKeys.Add(p.Key) } }
    for k in staleKeys {
      let e = entries[k]
      entries.Remove(k)
      freeSlots.Add(e.Slot)
      if pool.Count < 64 { pool.Add(e) }
    }
    staleKeys.Clear()
  }

  internal func Commit() {
    for e in staged {
      if !e.Staged { continue }
      e.CommittedScrollX = e.StagedScrollX
      e.CommittedScrollY = e.StagedScrollY
      e.Committed = true
      e.Staged = false
    }
    staged.Clear()
    IdentityCommitted = true
    CommittedHighWater = HighWater
  }

  internal func Abort() {
    for e in staged { e.Staged = false }
    staged.Clear()
  }

  internal func Reset() {
    entries.Clear()
    freeSlots.Clear()
    staleKeys.Clear()
    staged.Clear()
    pool.Clear()
    HighWater = 1u
    CommittedHighWater = 0u
    IdentityCommitted = false
  }
}

internal unsafe struct StagedSlotRecord {
  internal var SlotIndex int32
  internal var Record VulkanPrimitiveGpuRecord
}

internal unsafe sealed class VulkanPrimitiveChunkCache {
  private let alloc VulkanSlotRangeAllocator = VulkanSlotRangeAllocator()
  private let entries Dictionary[RetainedChunkKey, RetainedChunkEntry] =
    Dictionary[RetainedChunkKey, RetainedChunkEntry](16)
  private let staleKeys List[RetainedChunkKey] = List[RetainedChunkKey](16)
  private let staged List[RetainedChunkEntry] = List[RetainedChunkEntry](16)
  private let pool List[RetainedChunkEntry] = List[RetainedChunkEntry](16)
  private var stagedSlots []StagedSlotRecord = [64]StagedSlotRecord
  private var stagedSlotCount int32
  private var mirror []VulkanPrimitiveGpuRecord = [64]VulkanPrimitiveGpuRecord
  private var committed []bool = [64]bool

  internal prop HighWater int32 { get -> alloc.HighWater }
  internal prop CommittedHighWater int32 { get -> alloc.CommittedHighWater }

  internal func TryGet(key RetainedChunkKey, out entry RetainedChunkEntry?) bool ->
    entries.TryGetValue(key, out entry)

  internal func AcquireChunk(
    key RetainedChunkKey, count int32, maxSlots uint64, stamp uint64) RetainedChunkEntry {
    if entries.TryGetValue(key, out var cur) {
      if cur.RecordCount != count {
        FreeRange(cur.FirstSlot, cur.RecordCount)
        cur.FirstSlot = alloc.Allocate(count, maxSlots)
        cur.RecordCount = count
        cur.CommittedDigest = 0uL
      }
      cur.FrameStamp = stamp
      return cur
    }
    let first = alloc.Allocate(count, maxSlots)
    let e = pool.Count > 0 ? popLast(pool) : RetainedChunkEntry{}
    e.FirstSlot = first
    e.RecordCount = count
    e.CommittedDigest = 0uL
    e.StagedDigest = 0uL
    e.Staged = false
    e.FastEligible = false
    e.FrameStamp = stamp
    e.HasAuxiliary = false
    entries[key] = e
    return e
  }

  internal func RemoveChunk(key RetainedChunkKey) {
    if !entries.TryGetValue(key, out var cur) { return }
    entries.Remove(key)
    FreeRange(cur.FirstSlot, cur.RecordCount)
    if pool.Count < 64 { pool.Add(cur) }
  }

  internal func MarkChunkStaged(e RetainedChunkEntry, digest uint64, fast bool) {
    e.StagedDigest = digest
    e.FastEligible = fast
    if !e.Staged {
      e.Staged = true
      staged.Add(e)
    }
  }

  internal func MatchesCommittedSlot(slot int32, ref cand VulkanPrimitiveGpuRecord) bool {
    if slot < 0 || slot >= committed.Length || !committed[slot] { return false }
    fixed p *VulkanPrimitiveGpuRecord = mirror {
      let a = *uint64(p + slot)
      let b = *uint64(&cand)
      for i in 0 ... 16 { if a[i] != b[i] { return false } }
    }
    return true
  }

  internal func RecordStagedSlot(slot int32, ref rec VulkanPrimitiveGpuRecord) {
    vkGrow(ref stagedSlots, stagedSlots.Length, stagedSlotCount + 1, 64)
    stagedSlots[stagedSlotCount] = StagedSlotRecord{ SlotIndex: slot, Record: rec }
    stagedSlotCount++
  }

  internal func ReclaimUnused(stamp uint64) {
    staleKeys.Clear()
    for p in entries { if p.Value.FrameStamp != stamp { staleKeys.Add(p.Key) } }
    for k in staleKeys { RemoveChunk(k) }
    staleKeys.Clear()
  }

  internal func Commit() {
    if alloc.HighWater > mirror.Length {
      let next = Math.Max(alloc.HighWater, Math.Max(64, mirror.Length * 2))
      vkGrow(ref mirror, mirror.Length, next, 64)
      vkGrow(ref committed, committed.Length, next, 64)
    }
    for i in 0 ... stagedSlotCount {
      let s = stagedSlots[i]
      if s.SlotIndex >= 0 && s.SlotIndex < mirror.Length {
        mirror[s.SlotIndex] = s.Record
        committed[s.SlotIndex] = true
      }
    }
    stagedSlotCount = 0
    for c in staged {
      if !c.Staged { continue }
      c.CommittedDigest = c.StagedDigest
      c.Staged = false
    }
    staged.Clear()
    alloc.CommittedHighWater = alloc.HighWater
  }

  internal func Abort() {
    stagedSlotCount = 0
    for c in staged { c.Staged = false }
    staged.Clear()
  }

  internal func Reset() {
    entries.Clear()
    staleKeys.Clear()
    staged.Clear()
    pool.Clear()
    stagedSlotCount = 0
    Array.Clear(committed, 0, committed.Length)
    alloc.Reset(0)
  }

  private func FreeRange(first int32, count int32) {
    let end = Math.Min(first + count, committed.Length)
    for i in first ... end { committed[i] = false }
    alloc.Free(first, count)
  }
}
