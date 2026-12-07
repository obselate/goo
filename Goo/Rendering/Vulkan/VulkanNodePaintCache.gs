package Goo

import System
import System.Collections.Generic
import System.Runtime.CompilerServices
import System.Text

@Flags
internal enum VulkanLayerPromotionReasons {
  None = 0;
  Opacity = 1;
  BlendMode = 2;
  ShaderEffect = 4;
  BackdropBlur = 8;
  RoundedCorner = 16;
  RoundedBackdrop = 32;
}

internal shared class VulkanLayerPromotionFormatting {
  internal func Format(reasons VulkanLayerPromotionReasons) string {
    if reasons == VulkanLayerPromotionReasons.None { return "" }
    let sb = StringBuilder(32)
    appendReason(sb, reasons, VulkanLayerPromotionReasons.Opacity, "opacity")
    appendReason(sb, reasons, VulkanLayerPromotionReasons.BlendMode, "blend-mode")
    appendReason(sb, reasons, VulkanLayerPromotionReasons.ShaderEffect, "shader-effect")
    appendReason(sb, reasons, VulkanLayerPromotionReasons.BackdropBlur, "backdrop-blur")
    appendReason(sb, reasons, VulkanLayerPromotionReasons.RoundedCorner, "rounded-corner")
    appendReason(sb, reasons, VulkanLayerPromotionReasons.RoundedBackdrop, "rounded-backdrop")
    return sb.ToString()
  }

  private func appendReason(sb StringBuilder, reasons VulkanLayerPromotionReasons,
    flag VulkanLayerPromotionReasons, label string) {
    if (int32(reasons) & int32(flag)) == 0 { return }
    if sb.Length > 0 { sb.Append(',') }
    sb.Append(label)
  }
}

internal struct VulkanFallbackNodeSlot {
  internal var NodeRef WeakReference[Node]
  internal var SlotIndex int32
}

internal struct NodePaintPendingDamage {
  internal var OldBounds ConservativeBounds
  internal var HasOld bool
  internal var NewBounds ConservativeBounds
  internal var HasNew bool
  internal var FirstDraw int32
}

internal struct NodeDamageState {
  internal var Active bool
  internal var Bounds ConservativeBounds
  internal var Signature uint64
  internal var FirstDraw int32
}

internal struct NodePaintCacheEntry {
  internal var Allocated bool
  internal var LayerReasonsBits uint8
  internal var OwnerId uint64
  internal var MountGeneration uint64
  internal var LastSeenStamp uint64
  internal var VisitDamage NodeDamageState
  internal var CompositeDamage NodeDamageState
  internal var VisitPreTransformSig uint64

  internal var SelfValid bool
  internal var HasSlice bool
  internal var HasVisualDraws bool
  internal var IsTextNode bool
  internal var PaintVersion uint64
  internal var NodeKind NodeKind
  internal var Bounds ConservativeBounds
  internal var LocalExpandedBounds ConservativeBounds
  internal var OpacityBits uint32
  internal var ContextKey uint64
  internal var LocalContentSignature uint64
  internal var ChunkContentKey uint64
  internal var PostChunkContentKey uint64
  internal var EmittedRectClips int32
  internal var EmittedPathClips int32

  internal var RectClipOffset int32
  internal var ChildTransformOffset int32
  internal var ActivePathClipOffset int32
  internal var OverflowPathClipOffset int32
  internal var ChildClipBounds ConservativeBounds
  internal var ChildAxisAligned bool
  internal var ChildExactCullSafe bool
  internal var SetsRoundedOverflow bool

  internal var PreDraws ArenaSlice
  internal var PostDraws ArenaSlice
  internal var Transforms ArenaSlice
  internal var ClipMasks ArenaSlice
  internal var ClipChains ArenaSlice
}

internal struct NodePaintCaptureOrigin {
  internal var SlotIndex int32
  internal var StartDraw int32
  internal var Arena ArenaCaptureOrigin
}

internal struct NodeSelfCapture {
  internal var PreOrigin NodePaintCaptureOrigin
  internal var PreEndDraw int32
  internal var PreEndTransform int32
  internal var PreEndClipMask int32
  internal var PreEndClipChain int32
  internal var PostStartDraw int32
  internal var PostEndDraw int32
  internal var Node Node
  internal var Bounds ConservativeBounds
  internal var ExpandedBounds ConservativeBounds
  internal var OpacityBits uint32
  internal var ContextKey uint64
  internal var IsTextNode bool
  internal var ChildTransform int32
  internal var RectClipIndex int32
  internal var ActiveChainId int32
  internal var OverflowChainId int32
  internal var ChildClipBounds ConservativeBounds
  internal var ChildAxisAligned bool
  internal var ChildExactCullSafe bool
  internal var SetsRoundedOverflow bool
  internal var EmittedRectClips int32
  internal var EmittedPathClips int32
  internal var HasVisualDraws bool
  internal var LocalContentSignature uint64
  internal var ChunkContentKey uint64
  internal var PostContentKey uint64
}

internal sealed class VulkanNodePaintCache {
  private const MinimumCapacity int32 = 8
  private const RetiredDamageInitialCapacity int32 = 16
  private const CompactionSlackThresholdBytes int64 = 524288L
  private const CompactionMinimumDrawSlack int64 = 64L
  private const FnvHashPrime uint64 = 1099511628211uL

  private var fallbackSlots List[VulkanFallbackNodeSlot]?
  private var editorDamageStates Dictionary[int32, SoftwareEditorDamageState]?
  private var entries []NodePaintCacheEntry
  private var entryCount int32
  private var freeSlots []int32
  private var freeCount int32

  private var activeVisibleSlots []int32
  private var activeVisibleCount int32
  private var priorVisibleSlots []int32
  private var priorVisibleCount int32
  private var pendingDamages []NodePaintPendingDamage
  private var pendingDamageCount int32
  private var retiredDamages []NodePaintPendingDamage
  private var retiredDamageCount int32

  private var arena VulkanSceneRecordArena
  private var peakBytes int64
  private var nextOwnerId uint64 = 2uL
  private var currentStamp uint64
  private var arenaGeneration uint64 = 1uL
  private var hitCount int32
  private var compileCount int32

  internal init(capacity int32) {
    let cap = Math.Max(MinimumCapacity, capacity)
    entries = [cap]NodePaintCacheEntry
    freeSlots = [cap]int32
    activeVisibleSlots = [cap]int32
    priorVisibleSlots = [cap]int32
    pendingDamages = [cap]NodePaintPendingDamage
    retiredDamages = [RetiredDamageInitialCapacity]NodePaintPendingDamage
    arena = VulkanSceneRecordArena(cap)
    UpdatePeakBytes()
  }

  internal prop HitCount int32 { get -> hitCount }
  internal prop CompileCount int32 { get -> compileCount }
  internal prop RetainedNodeCount int32 { get -> entryCount - freeCount }
  internal prop PeakBytes int64 { get -> peakBytes }
  internal prop RetainedBytes int64 { get -> ComputeBytes() }
  internal prop PendingDamageCount int32 { get -> pendingDamageCount }
  internal prop ActiveVisibleCount int32 { get -> activeVisibleCount }
  internal prop ArenaGeneration uint64 { get -> arenaGeneration }

  internal func AddHits(count int32) {
    hitCount += count
  }

  internal func CopyActiveVisibleRange(
    start int32,
    baseDraw int32,
    ref buffer []SubtreeVisibleSlot) int32 {
      let count = activeVisibleCount - start
      if count <= 0 { return 0 }
      if count > buffer.Length {
        buffer = GrowArray(buffer, buffer.Length, count, MinimumCapacity)
      }
      for i in 0 ... count {
        let slot = activeVisibleSlots[start + i]
        let entry = entries[slot]
        buffer[i] = SubtreeVisibleSlot{
          SlotIndex: slot,
          MountGeneration: entry.MountGeneration,
          DrawOffset: entry.VisitDamage.FirstDraw - baseDraw,
          CaptureBounds: entry.VisitDamage.Bounds,
          PreTransformSig: entry.VisitPreTransformSig,
        }
      }
      return count
    }

  internal func CanTouchSliceSlots(slots []SubtreeVisibleSlot, count int32) bool {
    for i in 0 ... count {
      let item = slots[i]
      if item.SlotIndex < 0 || item.SlotIndex >= entryCount { return false }
      let entry = entries[item.SlotIndex]
      if !entry.Allocated || !entry.VisitDamage.Active || entry.MountGeneration != item.MountGeneration {
        return false
      }
    }
    return true
  }

  internal func TouchSliceSlots(
    slots []SubtreeVisibleSlot,
    count int32,
    baseDraw int32,
    translated bool,
    dx float32,
    dy float32,
    worldTransformKey uint64,
    parentClipChainId int32,
    parentClipChainDigest uint64,
    oldSliceBounds ConservativeBounds,
    newSliceBounds ConservativeBounds,
    prevSliceFirstDraw int32) {
      if translated && (!oldSliceBounds.IsEmpty || !newSliceBounds.IsEmpty) {
        PushPendingDamage(NodePaintPendingDamage{
          OldBounds: oldSliceBounds,
          HasOld: !oldSliceBounds.IsEmpty,
          NewBounds: newSliceBounds,
          HasNew: !newSliceBounds.IsEmpty,
          FirstDraw: Math.Min(prevSliceFirstDraw, baseDraw),
        })
      }
      for i in 0 ... count {
        let item = slots[i]
        let slot = item.SlotIndex
        entries[slot].LastSeenStamp = currentStamp
        entries[slot].VisitDamage.FirstDraw = baseDraw + item.DrawOffset
        if translated {
          entries[slot].VisitDamage.Bounds = ConservativeBounds{
            X: item.CaptureBounds.X + dx,
            Y: item.CaptureBounds.Y + dy,
            Width: item.CaptureBounds.Width,
            Height: item.CaptureBounds.Height,
          }
          var sig = (item.PreTransformSig ^ worldTransformKey) * FnvHashPrime
          if parentClipChainId > 0 { sig = (sig ^ parentClipChainDigest) * FnvHashPrime }
          entries[slot].VisitDamage.Signature = sig
        }
        AppendActiveVisible(slot)
      }
    }

  internal func EntryOwnerId(slotIndex int32) uint64 -> entries[slotIndex].OwnerId

  internal func SetLayerReasons(slotIndex int32, reasons VulkanLayerPromotionReasons) {
    if slotIndex >= 0 && slotIndex < entryCount {
      entries[slotIndex].LayerReasonsBits = uint8(int32(reasons))
    }
  }

  internal func GetLayerReasons(node Node, currentStamp uint64) VulkanLayerPromotionReasons {
    let slot = PeekSlot(node)
    if slot < 0 || entries[slot].LastSeenStamp != currentStamp {
      return VulkanLayerPromotionReasons.None
    }
    return VulkanLayerPromotionReasons(int32(entries[slot].LayerReasonsBits))
  }

  internal func CountLayerReasons(
    currentStamp uint64,
    out total int32,
    out opacity int32,
    out blend int32,
    out effect int32,
    out blur int32,
    out roundedCorner int32,
    out roundedBackdrop int32) {
      total = 0
      opacity = 0
      blend = 0
      effect = 0
      blur = 0
      roundedCorner = 0
      roundedBackdrop = 0
      for i in 0 ... entryCount {
        let entry = entries[i]
        if !entry.Allocated || entry.LastSeenStamp != currentStamp { continue }
        let reasons = int32(entry.LayerReasonsBits)
        if reasons == 0 { continue }
        total++
        if (reasons & int32(VulkanLayerPromotionReasons.Opacity)) != 0 { opacity++ }
        if (reasons & int32(VulkanLayerPromotionReasons.BlendMode)) != 0 { blend++ }
        if (reasons & int32(VulkanLayerPromotionReasons.ShaderEffect)) != 0 { effect++ }
        if (reasons & int32(VulkanLayerPromotionReasons.BackdropBlur)) != 0 { blur++ }
        if (reasons & int32(VulkanLayerPromotionReasons.RoundedCorner)) != 0 { roundedCorner++ }
        if (reasons & int32(VulkanLayerPromotionReasons.RoundedBackdrop)) != 0 { roundedBackdrop++ }
      }
    }

  private func tryGetFallbackSlot(node Node, out listIndex int32, out slot int32) bool {
    listIndex = -1
    slot = -1
    guard let list = fallbackSlots else { return false }
    var i = list.Count - 1
    while i >= 0 {
      if list[i].NodeRef.TryGetTarget(out var target) {
        if Object.ReferenceEquals(target, node) {
          listIndex = i
          slot = list[i].SlotIndex
          return true
        }
      } else {
        let last = list.Count - 1
        if i != last { list[i] = list[last] }
        list.RemoveAt(last)
      }
      i--
    }
    return false
  }

  internal func PeekSlot(node Node) int32 {
    if Object.ReferenceEquals(node.VulkanCacheOwner, this) {
      let cached = node.VulkanCacheSlotIndex
      if cached >= 0 && cached < entryCount && entries[cached].Allocated { return cached }
    }
    if tryGetFallbackSlot(node, out _, out var idx) {
      if idx >= 0 && idx < entryCount && entries[idx].Allocated { return idx }
    }
    return -1
  }

  private func ensureFallbackSlot(node Node, slot int32) {
    if slot < 0 { return }
    let list = fallbackSlots ?? List[VulkanFallbackNodeSlot](2)
    fallbackSlots = list
    if tryGetFallbackSlot(node, out var listIndex, out _) {
      var updated = list[listIndex]
      updated.SlotIndex = slot
      list[listIndex] = updated
    } else {
      list.Add(VulkanFallbackNodeSlot{ NodeRef: WeakReference[Node](node), SlotIndex: slot })
    }
  }

  internal func GetOrCreateEditorDamageState(slot int32) SoftwareEditorDamageState {
    let states = editorDamageStates ?? Dictionary[int32, SoftwareEditorDamageState]()
    editorDamageStates = states
    if states.TryGetValue(slot, out var existing) { return existing }
    let created = SoftwareEditorDamageState()
    states[slot] = created
    return created
  }

  internal func ResolveSlot(node Node, maxOwnerId uint64, cacheAtNode bool = true) int32 {
    if Object.ReferenceEquals(node.VulkanCacheOwner, this) {
      let cached = node.VulkanCacheSlotIndex
      if cached >= 0 && cached < entryCount && entries[cached].Allocated {
        if entries[cached].MountGeneration == node.MountGeneration { return cached }
        ResetSlotForRebind(cached, node.MountGeneration, maxOwnerId)
        return cached
      }
    }
    var foundFallbackIndex = -1
    if tryGetFallbackSlot(node, out var listIndex, out var idx) {
      foundFallbackIndex = listIndex
      if idx >= 0 && idx < entryCount && entries[idx].Allocated {
        if cacheAtNode {
          if let other = node.VulkanCacheOwner as VulkanNodePaintCache? {
            if !Object.ReferenceEquals(other, this) {
              other.ensureFallbackSlot(node, node.VulkanCacheSlotIndex)
            }
          }
          node.VulkanCacheOwner = this
          node.VulkanCacheSlotIndex = idx
        }
        if entries[idx].MountGeneration == node.MountGeneration { return idx }
        ResetSlotForRebind(idx, node.MountGeneration, maxOwnerId)
        return idx
      }
    }
    let slot = AllocateSlot(node.MountGeneration, maxOwnerId)
    if cacheAtNode {
      if let other = node.VulkanCacheOwner as VulkanNodePaintCache? {
        if !Object.ReferenceEquals(other, this) {
          other.ensureFallbackSlot(node, node.VulkanCacheSlotIndex)
          ensureFallbackSlot(node, slot)
        }
      } else if foundFallbackIndex >= 0 {
        let list = fallbackSlots!!
        var updated = list[foundFallbackIndex]
        updated.SlotIndex = slot
        list[foundFallbackIndex] = updated
      }
      node.VulkanCacheOwner = this
      node.VulkanCacheSlotIndex = slot
      node.HasVulkanSceneState = true
    } else {
      ensureFallbackSlot(node, slot)
    }
    return slot
  }

  internal func ForgetNode(node Node) int32 {
    var slot = -1
    if Object.ReferenceEquals(node.VulkanCacheOwner, this) {
      slot = node.VulkanCacheSlotIndex
      node.VulkanCacheOwner = nil
      node.VulkanCacheSlotIndex = -1
    }
    if tryGetFallbackSlot(node, out var listIndex, out var fallbackSlot) {
      if slot < 0 { slot = fallbackSlot }
      let list = fallbackSlots!!
      let last = list.Count - 1
      if listIndex != last { list[listIndex] = list[last] }
      list.RemoveAt(last)
    }
    if slot < 0 || slot >= entryCount || !entries[slot].Allocated { return slot }
    let prior = entries[slot]
    ReleaseEntrySlices(prior)
    if prior.VisitDamage.Active && !prior.VisitDamage.Bounds.IsEmpty {
      if retiredDamageCount >= retiredDamages.Length {
        retiredDamages = GrowArray(retiredDamages, retiredDamageCount, retiredDamageCount + 1, MinimumCapacity)
      }
      retiredDamages[retiredDamageCount] = NodePaintPendingDamage{
        OldBounds: prior.VisitDamage.Bounds,
        HasOld: true,
        FirstDraw: prior.VisitDamage.FirstDraw,
      }
      retiredDamageCount++
    }
    entries[slot] = NodePaintCacheEntry{}
    editorDamageStates?.Remove(slot)
    if freeCount >= freeSlots.Length {
      freeSlots = GrowArray(freeSlots, freeCount, freeCount + 1, MinimumCapacity)
    }
    freeSlots[freeCount] = slot
    freeCount++
    return slot
  }

  internal func InvalidateAll() {
    arenaGeneration++
    editorDamageStates?.Clear()
    for index in 0 ... entryCount {
      if entries[index].Allocated {
        entries[index].SelfValid = false
      }
    }
  }

  internal func BeginCompile(resetAll bool) uint64 {
    currentStamp = currentStamp == uint64.MaxValue ? 1uL : currentStamp + 1uL
    hitCount = 0
    compileCount = 0
    pendingDamageCount = 0
    let prior = priorVisibleSlots
    priorVisibleSlots = activeVisibleSlots
    activeVisibleSlots = prior
    priorVisibleCount = activeVisibleCount
    activeVisibleCount = 0
    for index in 0 ... retiredDamageCount {
      PushPendingDamage(retiredDamages[index])
    }
    retiredDamageCount = 0
    if resetAll { InvalidateAll() }
    return currentStamp
  }

  internal func EndCompile() {
    for index in 0 ... priorVisibleCount {
      let slot = priorVisibleSlots[index]
      if slot < 0 || slot >= entryCount || !entries[slot].Allocated { continue }
      if entries[slot].LastSeenStamp != currentStamp {
        if entries[slot].VisitDamage.Active && !entries[slot].VisitDamage.Bounds.IsEmpty {
          PushPendingDamage(NodePaintPendingDamage{
            OldBounds: entries[slot].VisitDamage.Bounds,
            HasOld: true,
            FirstDraw: entries[slot].VisitDamage.FirstDraw,
          })
        }
        entries[slot].VisitDamage = NodeDamageState{}
        entries[slot].CompositeDamage = NodeDamageState{}
      }
    }
    CompactArenaIfNeeded()
    UpdatePeakBytes()
  }

  internal func PendingDamageAt(index int32) NodePaintPendingDamage -> pendingDamages[index]

  internal func RecordVisitDamage(
    slotIndex int32,
    visible bool,
    visibleBounds ConservativeBounds,
    contentSignature uint64,
    preTransformSig uint64,
    firstDraw int32,
    precise ConservativeBounds? = nil) {
      entries[slotIndex].LastSeenStamp = currentStamp
      entries[slotIndex].VisitPreTransformSig = preTransformSig
      var state = entries[slotIndex].VisitDamage
      if visible && !visibleBounds.IsEmpty {
        AppendActiveVisible(slotIndex)
        if !state.Active {
          PushPendingDamage(NodePaintPendingDamage{
            NewBounds: visibleBounds, HasNew: true, FirstDraw: firstDraw,
          })
          state = NodeDamageState{
            Active: true, Bounds: visibleBounds, Signature: contentSignature, FirstDraw: firstDraw,
          }
        } else if state.Signature != contentSignature || !SameBounds(state.Bounds, visibleBounds) {
          let oldDamage = precise ?? state.Bounds
          let newDamage = precise ?? visibleBounds
          if !oldDamage.IsEmpty || !newDamage.IsEmpty {
            PushPendingDamage(NodePaintPendingDamage{
              OldBounds: oldDamage,
              HasOld: !oldDamage.IsEmpty,
              NewBounds: newDamage,
              HasNew: !newDamage.IsEmpty,
              FirstDraw: Math.Min(state.FirstDraw, firstDraw),
            })
          }
          state.Bounds = visibleBounds
          state.Signature = contentSignature
          state.FirstDraw = firstDraw
        } else {
          state.FirstDraw = firstDraw
        }
      } else if state.Active {
        if !state.Bounds.IsEmpty {
          PushPendingDamage(NodePaintPendingDamage{
            OldBounds: state.Bounds, HasOld: true, FirstDraw: state.FirstDraw,
          })
        }
        state = NodeDamageState{}
      }
      entries[slotIndex].VisitDamage = state
    }

  internal func RecordCompositeDamage(
    slotIndex int32,
    compositeSig uint64,
    compositeBounds ConservativeBounds,
    firstDraw int32) {
      var state = entries[slotIndex].CompositeDamage
      if compositeSig == 0uL {
        if state.Active && state.Signature == 0uL { return }
        if !state.Active {
          entries[slotIndex].CompositeDamage.Active = true
          return
        }
      }
      if compositeSig != 0uL && (!entries[slotIndex].VisitDamage.Active || entries[slotIndex].LastSeenStamp != currentStamp) {
        AppendActiveVisible(slotIndex)
      }
      if state.Active && state.Signature != compositeSig {
        let hasOld = !state.Bounds.IsEmpty
        let hasNew = compositeSig != 0uL && !compositeBounds.IsEmpty
        if hasOld || hasNew {
          let minDraw = state.Signature != 0uL ? Math.Min(state.FirstDraw, firstDraw) : firstDraw
          PushPendingDamage(NodePaintPendingDamage{
            OldBounds: state.Bounds,
            HasOld: hasOld,
            NewBounds: hasNew ? compositeBounds : ConservativeBounds{},
            HasNew: hasNew,
            FirstDraw: minDraw,
          })
        }
      }
      entries[slotIndex].CompositeDamage = NodeDamageState{
        Active: true,
        Bounds: compositeSig != 0uL ? compositeBounds : ConservativeBounds{},
        Signature: compositeSig,
        FirstDraw: firstDraw,
      }
    }

  internal func MarkHit() { hitCount++ }
  internal func MarkCompile() { compileCount++ }

  internal func IsFastCacheCandidate(
    slotIndex int32,
    node Node,
    bounds ConservativeBounds,
    opacityBits uint32,
    out localExpandedBounds ConservativeBounds) bool {
      let entry = entries[slotIndex]
      if !entry.SelfValid || entry.PaintVersion != node.ScenePaintVersion
        || entry.NodeKind != node.Kind || !SameBounds(entry.Bounds, bounds)
        || entry.OpacityBits != opacityBits {
          localExpandedBounds = ConservativeBounds{}
          return false
        }
      localExpandedBounds = entry.LocalExpandedBounds
      return true
    }

  internal func IsSelfCacheMatch(
    slotIndex int32,
    node Node,
    bounds ConservativeBounds,
    opacityBits uint32,
    contextKey uint64,
    parentPathClipChainId int32,
    baseClipChain int32,
    textScene VulkanTextScene?,
    imageScene ImageScene?,
    out isTextInvalidation bool) bool {
      isTextInvalidation = false
      let entry = entries[slotIndex]
      if !entry.SelfValid || entry.MountGeneration != node.MountGeneration { return false }
      if entry.IsTextNode && (textScene == nil || textScene.ScaleChanged) {
        isTextInvalidation = true
        return false
      }
      if entry.PaintVersion != node.ScenePaintVersion || entry.NodeKind != node.Kind
        || !SameBounds(entry.Bounds, bounds) || entry.OpacityBits != opacityBits
        || entry.ContextKey != contextKey {
          isTextInvalidation = entry.IsTextNode
          return false
        }
      if !arena.ValidateClipMasks(entry.ClipMasks) { return false }
      if entry.PreDraws.Count > 0 && !arena.ValidateDraws(entry.PreDraws, baseClipChain,
        parentPathClipChainId, true, textScene, imageScene, out isTextInvalidation) {
        return false
      }
      if entry.PostDraws.Count > 0 {
        return arena.ValidateDraws(entry.PostDraws, baseClipChain, parentPathClipChainId,
          true, textScene, imageScene, out isTextInvalidation)
      }
      return true
    }

  internal func InvalidateSelf(slotIndex int32, out wasText bool) {
    wasText = entries[slotIndex].SelfValid && entries[slotIndex].IsTextNode
    entries[slotIndex].SelfValid = false
  }

  internal func EntryAt(slotIndex int32) NodePaintCacheEntry -> entries[slotIndex]

  internal func ReplayPre(
    slotIndex int32,
    frame SceneFrame,
    frameVersion uint64,
    parentTransformIndex int32,
    parentRectClipIndex int32,
    parentPathClipChainId int32,
    out childTransformIndex int32,
    out childRectClipIndex int32,
    out activePathClipChainId int32,
    out overflowPathClipChainId int32,
    out baseTransformOut int32,
    out baseRectClipOut int32,
    out baseClipChainOut int32,
    out preChunkOut int32) {
      let entry = entries[slotIndex]
      let baseTransform = frame.TransformCount
      let baseRectClip = frame.RectClipCount
      let baseClipMask = frame.ClipMaskCount
      let baseClipChain = frame.ClipChainCount
      baseTransformOut = baseTransform
      baseRectClipOut = baseRectClip
      baseClipChainOut = baseClipChain

      let resolvedTransform = entry.ChildTransformOffset >= 0
        ? baseTransform + entry.ChildTransformOffset : parentTransformIndex
      let chunkIdx = frame.BeginChunk(entry.OwnerId, frameVersion, entry.LocalExpandedBounds, false)
      preChunkOut = chunkIdx
      frame.SetActiveTransform(parentTransformIndex)
      frame.SetActiveClipChain(parentPathClipChainId)
      arena.ReplayTransforms(frame, entry.Transforms, baseTransform, parentTransformIndex)
      arena.ReplayClipMasks(frame, entry.ClipMasks, baseTransform, parentTransformIndex)
      arena.ReplayClipChains(frame, entry.ClipChains, baseClipMask, baseClipChain, parentPathClipChainId)
      frame.SetActiveTransform(resolvedTransform)
      if entry.PreDraws.Count > 0 {
        arena.ReplayDraws(frame, entry.PreDraws.Start, entry.PreDraws.Count,
          baseTransform, baseRectClip, baseClipChain,
          parentTransformIndex, parentRectClipIndex, parentPathClipChainId, false)
      }
      frame.EndChunk(false)
      frame.SetChunkRetainedMeta(chunkIdx, true, entry.ChunkContentKey)

      childTransformIndex = resolvedTransform
      childRectClipIndex = entry.RectClipOffset >= 0
        ? baseRectClip + entry.RectClipOffset : parentRectClipIndex
      activePathClipChainId = entry.ActivePathClipOffset >= 0
        ? baseClipChain + entry.ActivePathClipOffset : parentPathClipChainId
      overflowPathClipChainId = entry.OverflowPathClipOffset >= 0
        ? baseClipChain + entry.OverflowPathClipOffset : activePathClipChainId
    }

  internal func ReplayPost(
    slotIndex int32,
    frame SceneFrame,
    frameVersion uint64,
    resolvedTransformIndex int32,
    baseTransform int32,
    baseRectClip int32,
    baseClipChain int32,
    parentTransformIndex int32,
    parentRectClipIndex int32,
    parentPathClipChainId int32) {
      let entry = entries[slotIndex]
      if entry.PostDraws.Count <= 0 { return }
      let chunkIdx = frame.BeginChunk(entry.OwnerId, frameVersion, entry.LocalExpandedBounds, false)
      frame.SetActiveTransform(resolvedTransformIndex)
      frame.SetActiveClipChain(parentPathClipChainId)
      arena.ReplayDraws(frame, entry.PostDraws.Start, entry.PostDraws.Count,
        baseTransform, baseRectClip, baseClipChain,
        parentTransformIndex, parentRectClipIndex, parentPathClipChainId, false)
      frame.EndChunk(false)
      frame.SetChunkRetainedMeta(chunkIdx, true, entry.PostChunkContentKey)
    }

  internal func CaptureSelfStart(slotIndex int32, frame SceneFrame,
    parentTransform int32, parentClip int32, parentChain int32) NodePaintCaptureOrigin ->
    NodePaintCaptureOrigin{
      SlotIndex: slotIndex,
      StartDraw: frame.DrawRefCount,
      Arena: ArenaCaptureOrigin{
        StartTransform: frame.TransformCount,
        StartRectClip: frame.RectClipCount,
        StartClipMask: frame.ClipMaskCount,
        StartClipChain: frame.ClipChainCount,
        ParentTransformIndex: parentTransform,
        ParentRectClipIndex: parentClip,
        ParentPathClipChainId: parentChain,
      },
    }

  internal func CaptureSelfCommit(capture NodeSelfCapture, frame SceneFrame) {
    let preOrigin = capture.PreOrigin
    let origin = preOrigin.Arena
    let slot = preOrigin.SlotIndex
    var entry = entries[slot]
    let tCount = capture.PreEndTransform - origin.StartTransform
    let mCount = capture.PreEndClipMask - origin.StartClipMask
    let cCount = capture.PreEndClipChain - origin.StartClipChain
    let preTotal = capture.PreEndDraw - preOrigin.StartDraw
    let postTotal = capture.PostEndDraw - capture.PostStartDraw

    if !entry.HasSlice || !arena.TryOverwriteNodeSlices(frame, origin, preOrigin.StartDraw, preTotal,
      tCount, mCount, cCount, capture.PostStartDraw, postTotal,
      entry.Transforms, entry.ClipMasks, entry.ClipChains, entry.PreDraws, entry.PostDraws) {
      if entry.HasSlice { ReleaseEntrySlices(entry) }
      entry.Transforms = arena.CaptureTransforms(frame, origin.StartTransform, tCount, origin.ParentTransformIndex)
      entry.ClipMasks = arena.CaptureClipMasks(frame, origin.StartClipMask, mCount,
        origin.StartTransform, origin.ParentTransformIndex)
      entry.ClipChains = arena.CaptureClipChains(frame, origin.StartClipChain, cCount,
        origin.StartClipMask, origin.StartClipChain, origin.ParentPathClipChainId)
      entry.PreDraws = arena.CaptureDraws(frame, preOrigin.StartDraw, preTotal, origin, false)
      entry.PostDraws = arena.CaptureDraws(frame, capture.PostStartDraw, postTotal, origin, false)
      entry.HasSlice = true
    }

    entry.EmittedRectClips = capture.EmittedRectClips
    entry.EmittedPathClips = capture.EmittedPathClips
    entry.ChildTransformOffset = capture.ChildTransform >= origin.StartTransform
      ? capture.ChildTransform - origin.StartTransform : -1
    entry.RectClipOffset = capture.RectClipIndex >= origin.StartRectClip
      ? capture.RectClipIndex - origin.StartRectClip : -1
    entry.ActivePathClipOffset = capture.ActiveChainId >= origin.StartClipChain
      ? capture.ActiveChainId - origin.StartClipChain : -1
    entry.OverflowPathClipOffset = capture.OverflowChainId >= origin.StartClipChain
      ? capture.OverflowChainId - origin.StartClipChain : -1
    entry.ChildClipBounds = capture.ChildClipBounds
    entry.ChildAxisAligned = capture.ChildAxisAligned
    entry.ChildExactCullSafe = capture.ChildExactCullSafe
    entry.SetsRoundedOverflow = capture.SetsRoundedOverflow
    entry.SelfValid = true
    entry.HasVisualDraws = capture.HasVisualDraws
    entry.IsTextNode = capture.IsTextNode
    entry.PaintVersion = capture.Node.ScenePaintVersion
    entry.NodeKind = capture.Node.Kind
    entry.Bounds = capture.Bounds
    entry.LocalExpandedBounds = capture.ExpandedBounds
    entry.OpacityBits = capture.OpacityBits
    entry.ContextKey = capture.ContextKey
    entry.LocalContentSignature = capture.LocalContentSignature
    entry.ChunkContentKey = capture.ChunkContentKey
    entry.PostChunkContentKey = capture.PostContentKey
    entries[slot] = entry
  }

  private func ReleaseEntrySlices(entry NodePaintCacheEntry) {
    if !entry.HasSlice { return }
    arena.ReleaseDraws(entry.PreDraws)
    arena.ReleaseDraws(entry.PostDraws)
    arena.ReleaseClipMasks(entry.ClipMasks)
  }

  private func AppendActiveVisible(slot int32) {
    if activeVisibleCount >= activeVisibleSlots.Length {
      activeVisibleSlots = GrowArray(activeVisibleSlots, activeVisibleCount, activeVisibleCount + 1, MinimumCapacity)
    }
    activeVisibleSlots[activeVisibleCount] = slot
    activeVisibleCount++
  }

  private func PushPendingDamage(value NodePaintPendingDamage) {
    if pendingDamageCount >= pendingDamages.Length {
      pendingDamages = GrowArray(pendingDamages, pendingDamageCount, pendingDamageCount + 1, MinimumCapacity)
    }
    pendingDamages[pendingDamageCount] = value
    pendingDamageCount++
  }

  private func AllocateSlot(mountGen uint64, maxOwnerId uint64) int32 {
    if nextOwnerId >= maxOwnerId { throw OverflowException("Vulkan scene owner id overflow") }
    let ownerId = nextOwnerId
    nextOwnerId++
    var slot int32
    if freeCount > 0 {
      freeCount--
      slot = freeSlots[freeCount]
    } else {
      if entryCount >= entries.Length {
        entries = GrowArray(entries, entryCount, entryCount + 1, MinimumCapacity)
      }
      slot = entryCount
      entryCount++
    }
    entries[slot] = NodePaintCacheEntry{ Allocated: true, OwnerId: ownerId, MountGeneration: mountGen }
    return slot
  }

  private func ResetSlotForRebind(slot int32, mountGen uint64, maxOwnerId uint64) {
    if nextOwnerId >= maxOwnerId { throw OverflowException("Vulkan scene owner id overflow") }
    let prior = entries[slot]
    ReleaseEntrySlices(prior)
    if prior.VisitDamage.Active && !prior.VisitDamage.Bounds.IsEmpty {
      PushPendingDamage(NodePaintPendingDamage{
        OldBounds: prior.VisitDamage.Bounds,
        HasOld: true,
        FirstDraw: prior.VisitDamage.FirstDraw,
      })
    }
    entries[slot] = NodePaintCacheEntry{ Allocated: true, OwnerId: nextOwnerId, MountGeneration: mountGen }
    editorDamageStates?.Remove(slot)
    nextOwnerId++
  }

  private func CompactArenaIfNeeded() {
    if arena.AllocatedBytes <= CompactionSlackThresholdBytes { return }
    var liveDraws int64 = 0L
    for index in 0 ... entryCount {
      if entries[index].Allocated && entries[index].SelfValid {
        liveDraws += int64(entries[index].PreDraws.Count + entries[index].PostDraws.Count)
      }
    }
    if int64(arena.DrawRefCount) <= Math.Max(CompactionMinimumDrawSlack, liveDraws * 2L) { return }
    let nextCap = int32(Math.Min(int64(Int32.MaxValue), Math.Max(int64(MinimumCapacity), liveDraws)))
    let nextArena = VulkanSceneRecordArena(nextCap)
    for index in 0 ... entryCount {
      if !entries[index].Allocated || !entries[index].HasSlice { continue }
      if entries[index].SelfValid {
        var entry = entries[index]
        entry.Transforms = arena.CopyTransformsTo(nextArena, entry.Transforms)
        entry.ClipMasks = arena.CopyClipMasksTo(nextArena, entry.ClipMasks)
        entry.ClipChains = arena.CopyClipChainsTo(nextArena, entry.ClipChains)
        entry.PreDraws = arena.CopyDrawsTo(nextArena, entry.PreDraws)
        entry.PostDraws = arena.CopyDrawsTo(nextArena, entry.PostDraws)
        entries[index] = entry
      } else {
        entries[index].HasSlice = false
        entries[index].Transforms = ArenaSlice{}
        entries[index].ClipMasks = ArenaSlice{}
        entries[index].ClipChains = ArenaSlice{}
        entries[index].PreDraws = ArenaSlice{}
        entries[index].PostDraws = ArenaSlice{}
      }
    }
    arena = nextArena
  }

  private func SameBounds(left ConservativeBounds, right ConservativeBounds) bool ->
    left.X == right.X && left.Y == right.Y && left.Width == right.Width && left.Height == right.Height

  private func ComputeBytes() int64 ->
    arena.AllocatedBytes
      + int64(entries.Length) * int64(Unsafe.SizeOf[NodePaintCacheEntry]())
      + int64(freeSlots.Length + activeVisibleSlots.Length + priorVisibleSlots.Length) * int64(Unsafe.SizeOf[int32]())
      + int64(pendingDamages.Length + retiredDamages.Length) * int64(Unsafe.SizeOf[NodePaintPendingDamage]())

  private func UpdatePeakBytes() {
    let bytes = ComputeBytes()
    if bytes > peakBytes { peakBytes = bytes }
  }
}
