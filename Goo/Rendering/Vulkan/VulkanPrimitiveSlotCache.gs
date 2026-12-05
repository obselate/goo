package Goo

import System
import System.Collections.Generic

internal struct VulkanSlotFreeRange {
  internal var FirstSlot int32
  internal var Count int32
}

internal sealed class VulkanSlotRangeAllocator {
  private let freeRanges List[VulkanSlotFreeRange] = List[VulkanSlotFreeRange](16)
  internal var HighWater int32
  internal var CommittedHighWater int32

  internal func Allocate(count int32, maxSlots uint64) int32 {
    if count <= 0 { throw ArgumentOutOfRangeException("count") }
    for i in 0 ... freeRanges.Count {
      let freeRange = freeRanges[i]
      if freeRange.Count >= count {
        let assigned = freeRange.FirstSlot
        if freeRange.Count == count {
          freeRanges.RemoveAt(i)
        } else {
          freeRanges[i] = VulkanSlotFreeRange{ FirstSlot: freeRange.FirstSlot + count, Count: freeRange.Count - count }
        }
        return assigned
      }
    }
    if uint64(count) > maxSlots - uint64(HighWater) {
      throw ArgumentOutOfRangeException("slot range capacity")
    }
    let assigned = HighWater
    HighWater += count
    return assigned
  }

  internal func Free(first int32, count int32) {
    if count <= 0 { return }
    var insertAt = 0
    while insertAt < freeRanges.Count && freeRanges[insertAt].FirstSlot < first {
      insertAt++
    }
    freeRanges.Insert(insertAt, VulkanSlotFreeRange{ FirstSlot: first, Count: count })
    if insertAt + 1 < freeRanges.Count {
      let current = freeRanges[insertAt]
      let next = freeRanges[insertAt + 1]
      if current.FirstSlot + current.Count == next.FirstSlot {
        freeRanges[insertAt] = VulkanSlotFreeRange{ FirstSlot: current.FirstSlot, Count: current.Count + next.Count }
        freeRanges.RemoveAt(insertAt + 1)
      }
    }
    if insertAt > 0 {
      let prev = freeRanges[insertAt - 1]
      let current = freeRanges[insertAt]
      if prev.FirstSlot + prev.Count == current.FirstSlot {
        freeRanges[insertAt - 1] = VulkanSlotFreeRange{ FirstSlot: prev.FirstSlot, Count: prev.Count + current.Count }
        freeRanges.RemoveAt(insertAt)
      }
    }
    while freeRanges.Count > 0 {
      let last = freeRanges[freeRanges.Count - 1]
      if last.FirstSlot + last.Count != HighWater { break }
      HighWater = last.FirstSlot
      freeRanges.RemoveAt(freeRanges.Count - 1)
    }
  }

  internal func Reset(initialHighWater int32 = 0) {
    freeRanges.Clear()
    HighWater = initialHighWater
    CommittedHighWater = 0
  }
}

internal struct RetainedChunkKey : IEquatable[RetainedChunkKey] {
  internal let OwnerId uint64
  internal let SubOrdinal int32

  internal init(ownerId uint64, subOrdinal int32) {
    OwnerId = ownerId
    SubOrdinal = subOrdinal
  }

  public func Equals(other RetainedChunkKey) bool ->
    OwnerId == other.OwnerId && SubOrdinal == other.SubOrdinal

  public override func Equals(obj object?) bool ->
    if let other = obj as RetainedChunkKey? { Equals(other) } else { false }

  public override func GetHashCode() int32 -> HashCode.Combine(OwnerId, SubOrdinal)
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
  private let stagedEntries List[TransformSlotEntry] = List[TransformSlotEntry](16)
  private let pooledEntries List[TransformSlotEntry] = List[TransformSlotEntry](16)
  internal var HighWater uint32 = 1u
  internal var CommittedHighWater uint32 = 0u
  internal var IdentityCommitted bool

  internal func Resolve(scrollOwnerKey uint64, scrollX float32, scrollY float32,
    stamp uint64, out needsUpload bool) uint32 {
      if scrollOwnerKey == 0uL {
        needsUpload = false
        return 0u
      }
      if !entries.TryGetValue(scrollOwnerKey, out var entry) {
        let slot = if freeSlots.Count > 0 {
          let last = freeSlots.Count - 1
          let reused = freeSlots[last]
          freeSlots.RemoveAt(last)
          reused
        } else {
          let next = HighWater
          HighWater++
          next
        }
        entry = if pooledEntries.Count > 0 {
          let last = pooledEntries.Count - 1
          let reused = pooledEntries[last]
          pooledEntries.RemoveAt(last)
          reused.Slot = slot
          reused.Committed = false
          reused.Staged = false
          reused
        } else {
          TransformSlotEntry{ Slot: slot }
        }
        entries[scrollOwnerKey] = entry
      }
      entry.FrameStamp = stamp
      if entry.Staged && entry.StagedScrollX == scrollX && entry.StagedScrollY == scrollY {
        needsUpload = false
        return entry.Slot
      }
      if !entry.Committed || entry.CommittedScrollX != scrollX || entry.CommittedScrollY != scrollY {
        entry.StagedScrollX = scrollX
        entry.StagedScrollY = scrollY
        if !entry.Staged {
          entry.Staged = true
          stagedEntries.Add(entry)
        }
        needsUpload = true
      } else {
        needsUpload = false
      }
      return entry.Slot
    }

  internal func ReclaimUnused(stamp uint64) {
    staleKeys.Clear()
    for pair in entries {
      if pair.Value.FrameStamp != stamp {
        staleKeys.Add(pair.Key)
      }
    }
    for key in staleKeys {
      let entry = entries[key]
      entries.Remove(key)
      freeSlots.Add(entry.Slot)
      if pooledEntries.Count < 64 { pooledEntries.Add(entry) }
    }
    staleKeys.Clear()
  }

  internal func Commit() {
    for entry in stagedEntries {
      if entry.Staged {
        entry.CommittedScrollX = entry.StagedScrollX
        entry.CommittedScrollY = entry.StagedScrollY
        entry.Committed = true
        entry.Staged = false
      }
    }
    stagedEntries.Clear()
    IdentityCommitted = true
    CommittedHighWater = HighWater
  }

  internal func Abort() {
    for entry in stagedEntries {
      entry.Staged = false
    }
    stagedEntries.Clear()
  }

  internal func Reset() {
    entries.Clear()
    freeSlots.Clear()
    staleKeys.Clear()
    stagedEntries.Clear()
    pooledEntries.Clear()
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
  private let allocator VulkanSlotRangeAllocator = VulkanSlotRangeAllocator()
  private let entries Dictionary[RetainedChunkKey, RetainedChunkEntry] = Dictionary[RetainedChunkKey, RetainedChunkEntry](16)
  private let staleKeys List[RetainedChunkKey] = List[RetainedChunkKey](16)
  private let stagedChunks List[RetainedChunkEntry] = List[RetainedChunkEntry](16)
  private let pooledEntries List[RetainedChunkEntry] = List[RetainedChunkEntry](16)
  private var stagedSlots []StagedSlotRecord = [64]StagedSlotRecord
  private var stagedSlotCount int32
  private var residentMirror []VulkanPrimitiveGpuRecord = [64]VulkanPrimitiveGpuRecord
  private var slotCommitted []bool = [64]bool

  internal prop HighWater int32 { get -> allocator.HighWater }
  internal prop CommittedHighWater int32 { get -> allocator.CommittedHighWater }

  internal func TryGet(key RetainedChunkKey, out entry RetainedChunkEntry?) bool {
    if entries.TryGetValue(key, out var found) {
      entry = found
      return true
    }
    entry = nil
    return false
  }

  internal func AcquireChunk(key RetainedChunkKey, recordCount int32, maxSlots uint64, stamp uint64) RetainedChunkEntry {
    if entries.TryGetValue(key, out var existing) {
      if existing.RecordCount != recordCount {
        FreeSlotRange(existing.FirstSlot, existing.RecordCount)
        existing.FirstSlot = allocator.Allocate(recordCount, maxSlots)
        existing.RecordCount = recordCount
        existing.CommittedDigest = 0uL
      }
      existing.FrameStamp = stamp
      return existing
    }
    let assigned = allocator.Allocate(recordCount, maxSlots)
    let created = if pooledEntries.Count > 0 {
      let last = pooledEntries.Count - 1
      let reused = pooledEntries[last]
      pooledEntries.RemoveAt(last)
      reused.FirstSlot = assigned
      reused.RecordCount = recordCount
      reused.CommittedDigest = 0uL
      reused.StagedDigest = 0uL
      reused.Staged = false
      reused.FastEligible = false
      reused.FrameStamp = stamp
      reused.HasAuxiliary = false
      reused
    } else {
      RetainedChunkEntry{
        FirstSlot: assigned,
        RecordCount: recordCount,
        FrameStamp: stamp,
      }
    }
    entries[key] = created
    return created
  }

  internal func RemoveChunk(key RetainedChunkKey) {
    if entries.TryGetValue(key, out var existing) {
      entries.Remove(key)
      FreeSlotRange(existing.FirstSlot, existing.RecordCount)
      if pooledEntries.Count < 64 { pooledEntries.Add(existing) }
    }
  }

  internal func MarkChunkStaged(entry RetainedChunkEntry, digest uint64, fastEligible bool) {
    entry.StagedDigest = digest
    entry.FastEligible = fastEligible
    if !entry.Staged {
      entry.Staged = true
      stagedChunks.Add(entry)
    }
  }

  internal func MatchesCommittedSlot(slotIndex int32, ref candidate VulkanPrimitiveGpuRecord) bool {
    if slotIndex < 0 || slotIndex >= slotCommitted.Length || !slotCommitted[slotIndex] {
      return false
    }
    fixed aPtr *VulkanPrimitiveGpuRecord = residentMirror {
      let left = *uint64(aPtr + slotIndex)
      let right = *uint64(&candidate)
      for i in 0 ... 16 {
        if left[i] != right[i] { return false }
      }
    }
    return true
  }

  internal func RecordStagedSlot(slotIndex int32, ref record VulkanPrimitiveGpuRecord) {
    if stagedSlotCount >= stagedSlots.Length {
      stagedSlots = GrowArray(stagedSlots, stagedSlots.Length, stagedSlotCount + 1, 64)
    }
    stagedSlots[stagedSlotCount] = StagedSlotRecord{ SlotIndex: slotIndex, Record: record }
    stagedSlotCount++
  }

  internal func ReclaimUnused(stamp uint64) {
    staleKeys.Clear()
    for pair in entries {
      if pair.Value.FrameStamp != stamp {
        staleKeys.Add(pair.Key)
      }
    }
    for key in staleKeys {
      let entry = entries[key]
      entries.Remove(key)
      FreeSlotRange(entry.FirstSlot, entry.RecordCount)
      if pooledEntries.Count < 64 { pooledEntries.Add(entry) }
    }
    staleKeys.Clear()
  }

  internal func Commit() {
    if allocator.HighWater > residentMirror.Length {
      let next = Math.Max(allocator.HighWater, Math.Max(64, residentMirror.Length * 2))
      let nextMirror = [next]VulkanPrimitiveGpuRecord
      let nextCommitted = [next]bool
      Array.Copy(residentMirror, nextMirror, residentMirror.Length)
      Array.Copy(slotCommitted, nextCommitted, slotCommitted.Length)
      residentMirror = nextMirror
      slotCommitted = nextCommitted
    }
    for i in 0 ... stagedSlotCount {
      let item = stagedSlots[i]
      if item.SlotIndex >= 0 && item.SlotIndex < residentMirror.Length {
        residentMirror[item.SlotIndex] = item.Record
        slotCommitted[item.SlotIndex] = true
      }
    }
    stagedSlotCount = 0
    for chunk in stagedChunks {
      if chunk.Staged {
        chunk.CommittedDigest = chunk.StagedDigest
        chunk.Staged = false
      }
    }
    stagedChunks.Clear()
    allocator.CommittedHighWater = allocator.HighWater
  }

  internal func Abort() {
    stagedSlotCount = 0
    for chunk in stagedChunks {
      chunk.Staged = false
    }
    stagedChunks.Clear()
  }

  internal func Reset() {
    entries.Clear()
    staleKeys.Clear()
    stagedChunks.Clear()
    pooledEntries.Clear()
    stagedSlotCount = 0
    Array.Clear(slotCommitted, 0, slotCommitted.Length)
    allocator.Reset(0)
  }

  private func FreeSlotRange(first int32, count int32) {
    if count <= 0 { return }
    let end = Math.Min(first + count, slotCommitted.Length)
    for i in first ... end {
      slotCommitted[i] = false
    }
    allocator.Free(first, count)
  }
}
