package Goo

import System
import System.Collections.Generic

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

internal struct NodePaintCacheEntry {
  internal var Allocated bool
  internal var OwnerId uint64
  internal var MountGeneration uint64
  internal var LastSeenStamp uint64
  internal var WasVisible bool
  internal var PrevVisibleBounds ConservativeBounds
  internal var PrevContentSignature uint64
  internal var PrevFirstDraw int32

  internal var SelfValid bool
  internal var HasSlice bool
  internal var HasVisualDraws bool
  internal var HasPrevComposite bool
  internal var PrevCompositeSig uint64
  internal var PrevCompositeBounds ConservativeBounds
  internal var PrevCompositeFirstDraw int32
  internal var IsTextNode bool
  internal var PaintVersion uint64
  internal var NodeKind NodeKind
  internal var Bounds ConservativeBounds
  internal var LocalExpandedBounds ConservativeBounds
  internal var OpacityBits uint32
  internal var ContextKey uint64
  internal var LocalContentSignature uint64
  internal var ChunkContentKey uint64
  internal var ChunkTopologyKey uint64
  internal var PostChunkContentKey uint64
  internal var PostChunkTopologyKey uint64
  internal var HasChunk bool
  internal var HasPostChunk bool
  internal var EmittedRectClips int32
  internal var EmittedPathClips int32

  internal var RectClipOffset int32
  internal var ChildTransformOffset int32
  internal var ActivePathClipOffset int32
  internal var OverflowPathClipOffset int32
  internal var ChildClipBounds ConservativeBounds
  internal var ChildAxisAligned bool
  internal var ChildExactCullSafe bool

  internal var PreDrawStart int32
  internal var PreDrawCount int32
  internal var PostDrawStart int32
  internal var PostDrawCount int32
  internal var TransformStart int32
  internal var TransformCount int32
  internal var ClipMaskStart int32
  internal var ClipMaskCount int32
  internal var ClipChainStart int32
  internal var ClipChainCount int32
}

internal struct NodePaintCaptureOrigin {
  internal var SlotIndex int32
  internal var StartDraw int32
  internal var StartTransform int32
  internal var StartRectClip int32
  internal var StartClipMask int32
  internal var StartClipChain int32
  internal var ParentTransformIndex int32
  internal var ParentRectClipIndex int32
  internal var ParentPathClipChainId int32
}

internal sealed class VulkanNodePaintCache {
  private const ParentTransformSentinel int32 = -2
  private const ParentRectClipSentinel int32 = -2
  private const ParentClipChainSentinel int32 = -2

  private var fallbackSlots List[VulkanFallbackNodeSlot]?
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

  private var drawRefs []DrawRef
  private var drawRefCount int32
  private var solids []SolidBoxRecord
  private var solidCount int32
  private var roundeds []RoundedBoxRecord
  private var roundedCount int32
  private var borders []PerEdgeBorderRecord
  private var borderCount int32
  private var stops []GradientStopRecord
  private var stopCount int32
  private var linears []LinearGradientRecord
  private var linearCount int32
  private var radials []RadialGradientRecord
  private var radialCount int32
  private var images []CachedImageRefRecord
  private var imageCount int32
  private var texts []CachedTextSegmentRefRecord
  private var textCount int32
  private var paths []AnalyticPathBandRecord
  private var pathCount int32
  private var transforms []TransformRecord
  private var transformCount int32
  private var rectClips []RectClipRecord
  private var rectClipCount int32
  private var clipMasks []ClipMaskRecord
  private var clipMaskCount int32
  private var clipChains []ClipChainRecord
  private var clipChainCount int32
  private var shadows []ShadowRecord
  private var shadowCount int32
  private var underlines []UnderlineRecord
  private var underlineCount int32
  private var backdropBlurs []BackdropBlurRecord
  private var backdropBlurCount int32

  private var peakBytes int64
  private var nextOwnerId uint64 = 2uL
  private var currentStamp uint64
  private var arenaGeneration uint64 = 1uL
  private var hitCount int32
  private var compileCount int32

  internal init(capacity int32) {
    let cap = Math.Max(8, capacity)
    entries = [cap]NodePaintCacheEntry
    freeSlots = [cap]int32
    activeVisibleSlots = [cap]int32
    priorVisibleSlots = [cap]int32
    pendingDamages = [cap]NodePaintPendingDamage
    retiredDamages = [16]NodePaintPendingDamage
    drawRefs = [cap]DrawRef
    solids = [cap]SolidBoxRecord
    roundeds = [cap]RoundedBoxRecord
    borders = [cap]PerEdgeBorderRecord
    stops = [cap]GradientStopRecord
    linears = [cap]LinearGradientRecord
    radials = [cap]RadialGradientRecord
    images = [cap]CachedImageRefRecord
    texts = [cap]CachedTextSegmentRefRecord
    paths = [cap]AnalyticPathBandRecord
    transforms = [cap]TransformRecord
    rectClips = [cap]RectClipRecord
    clipMasks = [cap]ClipMaskRecord
    clipChains = [cap]ClipChainRecord
    shadows = [cap]ShadowRecord
    underlines = [cap]UnderlineRecord
    backdropBlurs = [cap]BackdropBlurRecord
    UpdatePeakBytes()
  }

  internal prop HitCount int32{ get -> hitCount }
  internal prop CompileCount int32{ get -> compileCount }
  internal prop RetainedNodeCount int32{ get -> entryCount - freeCount }
  internal prop PeakBytes int64{ get -> peakBytes }
  internal prop RetainedBytes int64{ get -> ComputeBytes() }
  internal prop PendingDamageCount int32{ get -> pendingDamageCount }
  internal prop ActiveVisibleCount int32{ get -> activeVisibleCount }
  internal prop ArenaGeneration uint64{ get -> arenaGeneration }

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
        buffer = GrowArray[SubtreeVisibleSlot](buffer, count)
      }
      for i in 0 ... count {
        let slot = activeVisibleSlots[start + i]
        buffer[i] = SubtreeVisibleSlot{
          SlotIndex: slot,
          MountGeneration: entries[slot].MountGeneration,
          DrawOffset: entries[slot].PrevFirstDraw - baseDraw,
        }
      }
      return count
    }

  internal func CanTouchSliceSlots(slots []SubtreeVisibleSlot, count int32) bool {
    for i in 0 ... count {
      let item = slots[i]
      if item.SlotIndex < 0 || item.SlotIndex >= entryCount { return false }
      let entry = entries[item.SlotIndex]
      if !entry.Allocated || !entry.WasVisible || entry.MountGeneration != item.MountGeneration {
        return false
      }
    }
    return true
  }

  internal func TouchSliceSlots(slots []SubtreeVisibleSlot, count int32, baseDraw int32) {
    for i in 0 ... count {
      let item = slots[i]
      let slot = item.SlotIndex
      entries[slot].LastSeenStamp = currentStamp
      entries[slot].PrevFirstDraw = baseDraw + item.DrawOffset
      if activeVisibleCount >= activeVisibleSlots.Length {
        activeVisibleSlots = GrowArray[int32](activeVisibleSlots, activeVisibleCount + 1)
      }
      activeVisibleSlots[activeVisibleCount] = slot
      activeVisibleCount++
    }
  }

  internal func EntryOwnerId(slotIndex int32) uint64 -> entries[slotIndex].OwnerId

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

  internal func ResolveSlot(node Node, maxOwnerId uint64) int32 {
    if Object.ReferenceEquals(node.VulkanCacheOwner, this) {
      let cached = node.VulkanCacheSlotIndex
      if cached >= 0 && cached < entryCount && entries[cached].Allocated {
        if entries[cached].MountGeneration == node.MountGeneration {
          return cached
        }
        ResetSlotForRebind(cached, node.MountGeneration, maxOwnerId)
        return cached
      }
    }
    var foundFallbackIndex = -1
    if tryGetFallbackSlot(node, out var listIndex, out var idx) {
      foundFallbackIndex = listIndex
      if idx >= 0 && idx < entryCount && entries[idx].Allocated {
        if let other = node.VulkanCacheOwner as VulkanNodePaintCache? {
          if !Object.ReferenceEquals(other, this) {
            other.ensureFallbackSlot(node, node.VulkanCacheSlotIndex)
          }
        }
        node.VulkanCacheOwner = this
        node.VulkanCacheSlotIndex = idx
        if entries[idx].MountGeneration == node.MountGeneration {
          return idx
        }
        ResetSlotForRebind(idx, node.MountGeneration, maxOwnerId)
        return idx
      }
    }
    let slot = AllocateSlot(node.MountGeneration, maxOwnerId)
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
    if slot < 0 || slot >= entryCount || !entries[slot].Allocated {
      return slot
    }
    let prior = entries[slot]
    if prior.WasVisible && !prior.PrevVisibleBounds.IsEmpty {
      if retiredDamageCount >= retiredDamages.Length {
        retiredDamages = GrowArray[NodePaintPendingDamage](retiredDamages, retiredDamageCount + 1)
      }
      retiredDamages[retiredDamageCount] = NodePaintPendingDamage{
        OldBounds: prior.PrevVisibleBounds,
        HasOld: true,
        FirstDraw: prior.PrevFirstDraw,
      }
      retiredDamageCount++
    }
    entries[slot] = NodePaintCacheEntry{}
    if freeCount >= freeSlots.Length {
      freeSlots = GrowArray[int32](freeSlots, freeCount + 1)
    }
    freeSlots[freeCount] = slot
    freeCount++
    return slot
  }

  internal func InvalidateAll() {
    arenaGeneration++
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
    if resetAll {
      InvalidateAll()
    }
    return currentStamp
  }

  internal func EndCompile() {
    for index in 0 ... priorVisibleCount {
      let slot = priorVisibleSlots[index]
      if slot < 0 || slot >= entryCount || !entries[slot].Allocated { continue }
      if entries[slot].LastSeenStamp != currentStamp {
        if entries[slot].WasVisible && !entries[slot].PrevVisibleBounds.IsEmpty {
          PushPendingDamage(NodePaintPendingDamage{
            OldBounds: entries[slot].PrevVisibleBounds,
            HasOld: true,
            FirstDraw: entries[slot].PrevFirstDraw,
          })
        }
        entries[slot].WasVisible = false
        entries[slot].PrevVisibleBounds = ConservativeBounds{}
        entries[slot].PrevContentSignature = 0uL
        entries[slot].HasPrevComposite = false
        entries[slot].PrevCompositeSig = 0uL
        entries[slot].PrevCompositeBounds = ConservativeBounds{}
        entries[slot].PrevCompositeFirstDraw = 0
      }
    }
    if ShouldCompact() {
      CompactArena()
    }
    UpdatePeakBytes()
  }

  internal func PendingDamageAt(index int32) NodePaintPendingDamage -> pendingDamages[index]

  internal func RecordVisitDamage(
    slotIndex int32,
    visible bool,
    visibleBounds ConservativeBounds,
    contentSignature uint64,
    firstDraw int32) {
      entries[slotIndex].LastSeenStamp = currentStamp
      if visible && !visibleBounds.IsEmpty {
        if activeVisibleCount >= activeVisibleSlots.Length {
          activeVisibleSlots = GrowArray[int32](activeVisibleSlots, activeVisibleCount + 1)
        }
        activeVisibleSlots[activeVisibleCount] = slotIndex
        activeVisibleCount++
        if !entries[slotIndex].WasVisible {
          PushPendingDamage(NodePaintPendingDamage{
            NewBounds: visibleBounds,
            HasNew: true,
            FirstDraw: firstDraw,
          })
          entries[slotIndex].WasVisible = true
          entries[slotIndex].PrevVisibleBounds = visibleBounds
          entries[slotIndex].PrevContentSignature = contentSignature
          entries[slotIndex].PrevFirstDraw = firstDraw
        } else if entries[slotIndex].PrevContentSignature != contentSignature
          || entries[slotIndex].PrevVisibleBounds.X != visibleBounds.X
          || entries[slotIndex].PrevVisibleBounds.Y != visibleBounds.Y
          || entries[slotIndex].PrevVisibleBounds.Width != visibleBounds.Width
          || entries[slotIndex].PrevVisibleBounds.Height != visibleBounds.Height {
            let prevBounds = entries[slotIndex].PrevVisibleBounds
            PushPendingDamage(NodePaintPendingDamage{
              OldBounds: prevBounds,
              HasOld: !prevBounds.IsEmpty,
              NewBounds: visibleBounds,
              HasNew: true,
              FirstDraw: Math.Min(entries[slotIndex].PrevFirstDraw, firstDraw),
            })
            entries[slotIndex].PrevVisibleBounds = visibleBounds
            entries[slotIndex].PrevContentSignature = contentSignature
            entries[slotIndex].PrevFirstDraw = firstDraw
          } else {
            entries[slotIndex].PrevFirstDraw = firstDraw
          }
      } else if entries[slotIndex].WasVisible {
        let prevBounds = entries[slotIndex].PrevVisibleBounds
        if !prevBounds.IsEmpty {
          PushPendingDamage(NodePaintPendingDamage{
            OldBounds: prevBounds,
            HasOld: true,
            FirstDraw: entries[slotIndex].PrevFirstDraw,
          })
        }
        entries[slotIndex].WasVisible = false
        entries[slotIndex].PrevVisibleBounds = ConservativeBounds{}
        entries[slotIndex].PrevContentSignature = 0uL
      }
    }

  internal func RecordCompositeDamage(
    slotIndex int32,
    compositeSig uint64,
    compositeBounds ConservativeBounds,
    firstDraw int32) {
      if compositeSig == 0uL {
        if entries[slotIndex].HasPrevComposite && entries[slotIndex].PrevCompositeSig == 0uL {
          return
        }
        if !entries[slotIndex].HasPrevComposite {
          entries[slotIndex].HasPrevComposite = true
          return
        }
      }
      var entry = entries[slotIndex]
      if compositeSig != 0uL && (!entry.WasVisible || entry.LastSeenStamp != currentStamp) {
        if activeVisibleCount >= activeVisibleSlots.Length {
          activeVisibleSlots = GrowArray[int32](activeVisibleSlots, activeVisibleCount + 1)
        }
        activeVisibleSlots[activeVisibleCount] = slotIndex
        activeVisibleCount++
      }
      if entry.HasPrevComposite && entry.PrevCompositeSig != compositeSig {
        let hasOld = !entry.PrevCompositeBounds.IsEmpty
        let hasNew = compositeSig != 0uL && !compositeBounds.IsEmpty
        if hasOld || hasNew {
          let minDraw = entry.PrevCompositeSig != 0uL
            ? Math.Min(entry.PrevCompositeFirstDraw, firstDraw) : firstDraw
          PushPendingDamage(NodePaintPendingDamage{
            OldBounds: entry.PrevCompositeBounds,
            HasOld: hasOld,
            NewBounds: hasNew ? compositeBounds : ConservativeBounds{},
            HasNew: hasNew,
            FirstDraw: minDraw,
          })
        }
      }
      entry.HasPrevComposite = true
      entry.PrevCompositeSig = compositeSig
      entry.PrevCompositeBounds = compositeSig != 0uL ? compositeBounds : ConservativeBounds{}
      entry.PrevCompositeFirstDraw = firstDraw
      entries[slotIndex] = entry
    }

  internal func MarkHit() {
    hitCount++
  }

  internal func MarkCompile() {
    compileCount++
  }

  internal func IsFastCacheCandidate(
    slotIndex int32,
    node Node,
    bounds ConservativeBounds,
    opacityBits uint32,
    out localExpandedBounds ConservativeBounds) bool {
      if !entries[slotIndex].SelfValid
        || entries[slotIndex].PaintVersion != node.ScenePaintVersion
        || entries[slotIndex].NodeKind != node.Kind
        || entries[slotIndex].Bounds.X != bounds.X || entries[slotIndex].Bounds.Y != bounds.Y
        || entries[slotIndex].Bounds.Width != bounds.Width || entries[slotIndex].Bounds.Height != bounds.Height
        || entries[slotIndex].OpacityBits != opacityBits {
          localExpandedBounds = ConservativeBounds{}
          return false
        }
      localExpandedBounds = entries[slotIndex].LocalExpandedBounds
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
    imageScene VulkanImageScene?,
    out isTextInvalidation bool) bool {
      isTextInvalidation = false
      if !entries[slotIndex].SelfValid || entries[slotIndex].MountGeneration != node.MountGeneration {
        return false
      }
      let isText = entries[slotIndex].IsTextNode
      if isText {
        if textScene == nil || textScene.ScaleChanged {
          isTextInvalidation = true
          return false
        }
      }
      if entries[slotIndex].PaintVersion != node.ScenePaintVersion
        || entries[slotIndex].NodeKind != node.Kind
        || entries[slotIndex].Bounds.X != bounds.X || entries[slotIndex].Bounds.Y != bounds.Y
        || entries[slotIndex].Bounds.Width != bounds.Width || entries[slotIndex].Bounds.Height != bounds.Height
        || entries[slotIndex].OpacityBits != opacityBits
        || entries[slotIndex].ContextKey != contextKey {
          isTextInvalidation = isText
          return false
        }
      let clipMaskCount = entries[slotIndex].ClipMaskCount
      if clipMaskCount > 0 {
        let clipMaskStart = entries[slotIndex].ClipMaskStart
        for index in 0 ... clipMaskCount {
          let mask = clipMasks[clipMaskStart + index]
          if !mask.AnalyticBox {
            guard let encoding = mask.Encoding else { return false }
            if encoding.WordCount == 0 || encoding.GeometryRevision != mask.GeometryRevision {
              return false
            }
          }
        }
      }
      if entries[slotIndex].PreDrawCount > 0 {
        if !ValidateDrawResources(entries[slotIndex].PreDrawStart, entries[slotIndex].PreDrawCount,
          baseClipChain, parentPathClipChainId, textScene, imageScene, out isTextInvalidation) {
          return false
        }
      }
      if entries[slotIndex].PostDrawCount > 0 {
        return ValidateDrawResources(entries[slotIndex].PostDrawStart, entries[slotIndex].PostDrawCount,
          baseClipChain, parentPathClipChainId, textScene, imageScene, out isTextInvalidation)
      }
      return true
    }

  private func ValidateDrawResources(
    drawStart int32,
    drawCount int32,
    baseClipChain int32,
    parentPathClipChainId int32,
    textScene VulkanTextScene?,
    imageScene VulkanImageScene?,
    out isTextInvalidation bool) bool {
      isTextInvalidation = false
      for i in 0 ... drawCount {
        let draw = drawRefs[drawStart + i]
        if draw.Kind == SceneDrawKind.CachedImage {
          guard let scene = imageScene else { return false }
          let cached = images[draw.Index]
          if !scene.TryRetain(cached) { return false }
          textScene?.TouchColorAtlasImage(cached.ImageId)
        } else if draw.Kind == SceneDrawKind.AnalyticPathBand {
          let value = paths[draw.Index]
          guard let encoding = value.Encoding else { return false }
          if encoding.WordCount == 0 || encoding.GeometryRevision != value.GeometryRevision {
            return false
          }
        } else if draw.Kind == SceneDrawKind.CachedTextSegment {
          guard let scene = textScene else {
            isTextInvalidation = true
            return false
          }
          let segRef = texts[draw.Index]
          guard let segment = segRef.Segment else {
            isTextInvalidation = true
            return false
          }
          let rebasedChain = RebaseClipChain(draw.ClipChainId, baseClipChain, parentPathClipChainId)
          if segment.ClipChainId != rebasedChain {
            return false
          }
          if !VulkanRetainedTextValidation.ValidReferenceStorage(segRef, segment) {
            isTextInvalidation = true
            return false
          }
          for runIndex in 0 ... segment.RunCount {
            let run = segment.Runs[runIndex]
            if run.ByteRangeEnd == 0uL
              || !scene.TryValidateActiveAtlasRange(run.AtlasId, run.ByteRangeEnd, run.AtlasSlotHint) {
                isTextInvalidation = true
                return false
              }
          }
        }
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
      let baseTransform = frame.TransformCount
      let baseRectClip = frame.RectClipCount
      let baseClipMask = frame.ClipMaskCount
      let baseClipChain = frame.ClipChainCount
      baseTransformOut = baseTransform
      baseRectClipOut = baseRectClip
      baseClipChainOut = baseClipChain
      preChunkOut = -1

      let childTransformOffset = entries[slotIndex].ChildTransformOffset
      let resolvedTransform = childTransformOffset >= 0
        ? baseTransform + childTransformOffset : parentTransformIndex

      if entries[slotIndex].HasChunk {
        let chunkIdx = frame.BeginChunk(entries[slotIndex].OwnerId, frameVersion,
          entries[slotIndex].LocalExpandedBounds, false)
        preChunkOut = chunkIdx
        frame.SetActiveTransform(parentTransformIndex)
        frame.SetActiveClipChain(parentPathClipChainId)
        let tCount = entries[slotIndex].TransformCount
        if tCount > 0 {
          let tStart = entries[slotIndex].TransformStart
          for i in 0 ... tCount {
            var tr = transforms[tStart + i]
            tr.ParentIndex = RebaseTransform(tr.ParentIndex, baseTransform, parentTransformIndex)
            frame.AddTransform(tr)
          }
        }
        let mCount = entries[slotIndex].ClipMaskCount
        if mCount > 0 {
          let mStart = entries[slotIndex].ClipMaskStart
          for i in 0 ... mCount {
            var mask = clipMasks[mStart + i]
            if !mask.AnalyticBox {
              if let encoding = mask.Encoding {
                mask.AtlasWordOffset = frame.GetOrAddPath(encoding)
              }
            }
            mask.TransformIndex = RebaseTransform(mask.TransformIndex, baseTransform, parentTransformIndex)
            frame.AddClipMask(mask)
          }
        }
        let cCount = entries[slotIndex].ClipChainCount
        if cCount > 0 {
          let cStart = entries[slotIndex].ClipChainStart
          for i in 0 ... cCount {
            var chain = clipChains[cStart + i]
            chain.ParentIndex = RebaseClipChain(chain.ParentIndex, baseClipChain, parentPathClipChainId)
            if chain.MaskIndex >= 0 {
              chain.MaskIndex = baseClipMask + chain.MaskIndex
            }
            frame.AddClipChain(chain)
          }
        }
        frame.SetActiveTransform(resolvedTransform)
        if entries[slotIndex].PreDrawCount > 0 {
          ReplayDraws(frame, entries[slotIndex].PreDrawStart, entries[slotIndex].PreDrawCount,
            baseTransform, baseRectClip, baseClipChain,
            parentTransformIndex, parentRectClipIndex, parentPathClipChainId)
        }
        frame.EndChunk(false)
        frame.SetChunkRetainedMeta(chunkIdx, true, entries[slotIndex].ChunkContentKey,
          entries[slotIndex].ChunkTopologyKey)
      }

      childTransformIndex = resolvedTransform
      let rectClipOffset = entries[slotIndex].RectClipOffset
      childRectClipIndex = rectClipOffset >= 0
        ? baseRectClip + rectClipOffset : parentRectClipIndex
      let activeClipOffset = entries[slotIndex].ActivePathClipOffset
      activePathClipChainId = activeClipOffset >= 0
        ? baseClipChain + activeClipOffset : parentPathClipChainId
      let overflowClipOffset = entries[slotIndex].OverflowPathClipOffset
      overflowPathClipChainId = overflowClipOffset >= 0
        ? baseClipChain + overflowClipOffset : activePathClipChainId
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
      if !entries[slotIndex].HasPostChunk { return }

      let chunkIdx = frame.BeginChunk(entries[slotIndex].OwnerId, frameVersion,
        entries[slotIndex].LocalExpandedBounds, false)
      frame.SetActiveTransform(resolvedTransformIndex)
      frame.SetActiveClipChain(parentPathClipChainId)
      ReplayDraws(frame, entries[slotIndex].PostDrawStart, entries[slotIndex].PostDrawCount,
        baseTransform, baseRectClip, baseClipChain,
        parentTransformIndex, parentRectClipIndex, parentPathClipChainId)
      frame.EndChunk(false)
      frame.SetChunkRetainedMeta(chunkIdx, true, entries[slotIndex].PostChunkContentKey,
        entries[slotIndex].PostChunkTopologyKey)
    }

  private func ReplayDraws(
    frame SceneFrame,
    drawStart int32,
    drawCount int32,
    baseTransform int32,
    baseRectClip int32,
    baseClipChain int32,
    parentTransformIndex int32,
    parentRectClipIndex int32,
    parentPathClipChainId int32) {
      var prevChain = frame.ActiveClipChainId
      for i in 0 ... drawCount {
        let draw = drawRefs[drawStart + i]
        let rebasedChain = RebaseClipChain(draw.ClipChainId, baseClipChain, parentPathClipChainId)
        if rebasedChain != prevChain {
          frame.SetActiveClipChain(rebasedChain)
          prevChain = rebasedChain
        }
        switch draw.Kind {
          case SceneDrawKind.SolidBox {
            var val = solids[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
            frame.AddSolidBox(val)
          }
          case SceneDrawKind.RoundedBox {
            var val = roundeds[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
            frame.AddRoundedBox(val)
          }
          case SceneDrawKind.PerEdgeBorder {
            var val = borders[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
            frame.AddPerEdgeBorder(val)
          }
          case SceneDrawKind.LinearGradient {
            var val = linears[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
            let savedStopStart = val.StopStart
            val.StopStart = frame.GradientStopCount
            for s in 0 ... val.StopCount {
              frame.AddGradientStop(stops[savedStopStart + s])
            }
            frame.AddLinearGradient(val)
          }
          case SceneDrawKind.RadialGradient {
            var val = radials[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
            let savedStopStart = val.StopStart
            val.StopStart = frame.GradientStopCount
            for s in 0 ... val.StopCount {
              frame.AddGradientStop(stops[savedStopStart + s])
            }
            frame.AddRadialGradient(val)
          }
          case SceneDrawKind.CachedImage {
            var val = images[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
            frame.AddCachedImage(val)
          }
          case SceneDrawKind.CachedTextSegment {
            var val = texts[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
            frame.AddCachedTextSegment(val)
          }
          case SceneDrawKind.AnalyticPathBand {
            var val = paths[draw.Index]
            if let encoding = val.Encoding {
              val.AtlasWordOffset = frame.GetOrAddPath(encoding)
            }
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
            frame.AddAnalyticPathBand(val)
          }
          case SceneDrawKind.RectClipBegin {
            var val = rectClips[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
            val.ParentIndex = RebaseRectClip(val.ParentIndex, baseRectClip, parentRectClipIndex)
            frame.AddRectClipBegin(val)
          }
          case SceneDrawKind.RectClipEnd {
            var val = rectClips[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
            val.ParentIndex = RebaseRectClip(val.ParentIndex, baseRectClip, parentRectClipIndex)
            frame.AddRectClipEnd(val)
          }
          case SceneDrawKind.Shadow {
            var val = shadows[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
            frame.AddShadow(val)
          }
          case SceneDrawKind.Underline {
            var val = underlines[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
            frame.AddUnderline(val)
          }
          case SceneDrawKind.BackdropBlur {
            var val = backdropBlurs[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
            frame.AddBackdropBlur(val)
          }
          case _ { }
        }
      }
      if prevChain != parentPathClipChainId {
        frame.SetActiveClipChain(parentPathClipChainId)
      }
    }

  internal func CaptureSelfStart(slotIndex int32, frame SceneFrame,
    parentTransform int32, parentClip int32, parentChain int32) NodePaintCaptureOrigin ->
    NodePaintCaptureOrigin{
      SlotIndex: slotIndex,
      StartDraw: frame.DrawRefCount,
      StartTransform: frame.TransformCount,
      StartRectClip: frame.RectClipCount,
      StartClipMask: frame.ClipMaskCount,
      StartClipChain: frame.ClipChainCount,
      ParentTransformIndex: parentTransform,
      ParentRectClipIndex: parentClip,
      ParentPathClipChainId: parentChain,
    }

  internal func CaptureSelfCommit(
    preOrigin NodePaintCaptureOrigin,
    preEndDraw int32,
    preEndTransform int32,
    preEndClipMask int32,
    preEndClipChain int32,
    postStartDraw int32,
    postEndDraw int32,
    frame SceneFrame,
    node Node,
    bounds ConservativeBounds,
    expandedBounds ConservativeBounds,
    opacityBits uint32,
    contextKey uint64,
    isTextNode bool,
    childTransform int32,
    rectClipIndex int32,
    activeChainId int32,
    overflowChainId int32,
    childClipBounds ConservativeBounds,
    childAxisAligned bool,
    childExactCullSafe bool,
    emittedRectClips int32,
    emittedPathClips int32,
    hasVisualDraws bool,
    localContentSignature uint64,
    chunkContentKey uint64,
    chunkTopologyKey uint64,
    postContentKey uint64,
    postTopologyKey uint64) {
      let slot = preOrigin.SlotIndex
      var entry = entries[slot]
      let tCount = preEndTransform - preOrigin.StartTransform
      let mCount = preEndClipMask - preOrigin.StartClipMask
      let cCount = preEndClipChain - preOrigin.StartClipChain
      let preTotal = preEndDraw - preOrigin.StartDraw
      let postTotal = postEndDraw - postStartDraw

      if TryOverwriteSelfSlice(entry, preOrigin, preTotal, tCount, mCount, cCount, postStartDraw, postTotal, frame) {
        entry.HasChunk = true
        entry.HasPostChunk = entry.PostDrawCount > 0
      } else {
        entry.TransformStart = AppendTransforms(frame, preOrigin.StartTransform, tCount, preOrigin.ParentTransformIndex)
        entry.TransformCount = tCount
        entry.ClipMaskStart = AppendClipMasks(frame, preOrigin.StartClipMask, mCount, preOrigin.StartTransform,
          preOrigin.ParentTransformIndex)
        entry.ClipMaskCount = mCount
        entry.ClipChainStart = AppendClipChains(frame, preOrigin.StartClipChain, cCount, preOrigin.StartClipMask,
          preOrigin.StartClipChain, preOrigin.ParentPathClipChainId)
        entry.ClipChainCount = cCount

        let preStart = drawRefCount
        CaptureDrawsRange(frame, preOrigin.StartDraw, preTotal, preOrigin)
        entry.PreDrawStart = preStart
        entry.PreDrawCount = drawRefCount - preStart

        let postStart = drawRefCount
        CaptureDrawsRange(frame, postStartDraw, postTotal, preOrigin)
        entry.PostDrawStart = postStart
        entry.PostDrawCount = drawRefCount - postStart

        entry.HasChunk = true
        entry.HasPostChunk = entry.PostDrawCount > 0
        entry.HasSlice = true
      }

      entry.EmittedRectClips = emittedRectClips
      entry.EmittedPathClips = emittedPathClips
      entry.ChildTransformOffset = childTransform >= preOrigin.StartTransform
        ? childTransform - preOrigin.StartTransform : -1
      entry.RectClipOffset = rectClipIndex >= preOrigin.StartRectClip
        ? rectClipIndex - preOrigin.StartRectClip : -1
      entry.ActivePathClipOffset = activeChainId >= preOrigin.StartClipChain
        ? activeChainId - preOrigin.StartClipChain : -1
      entry.OverflowPathClipOffset = overflowChainId >= preOrigin.StartClipChain
        ? overflowChainId - preOrigin.StartClipChain : -1
      entry.ChildClipBounds = childClipBounds
      entry.ChildAxisAligned = childAxisAligned
      entry.ChildExactCullSafe = childExactCullSafe
      entry.SelfValid = true
      entry.HasVisualDraws = hasVisualDraws
      entry.IsTextNode = isTextNode
      entry.PaintVersion = node.ScenePaintVersion
      entry.NodeKind = node.Kind
      entry.Bounds = bounds
      entry.LocalExpandedBounds = expandedBounds
      entry.OpacityBits = opacityBits
      entry.ContextKey = contextKey
      entry.LocalContentSignature = localContentSignature
      entry.ChunkContentKey = chunkContentKey
      entry.ChunkTopologyKey = chunkTopologyKey
      entry.PostChunkContentKey = postContentKey
      entry.PostChunkTopologyKey = postTopologyKey
      entries[slot] = entry
    }

  private func TryOverwriteSelfSlice(
    entry NodePaintCacheEntry,
    origin NodePaintCaptureOrigin,
    preTotal int32,
    tCount int32,
    mCount int32,
    cCount int32,
    postStart int32,
    postTotal int32,
    frame SceneFrame) bool {
      if !entry.HasSlice || tCount != entry.TransformCount
        || mCount != entry.ClipMaskCount || cCount != entry.ClipChainCount {
          return false
        }
      if !CanOverwriteDrawsRange(frame, origin.StartDraw, preTotal, entry.PreDrawStart, entry.PreDrawCount)
        || !CanOverwriteDrawsRange(frame, postStart, postTotal, entry.PostDrawStart, entry.PostDrawCount) {
          return false
        }
      for i in 0 ... tCount {
        var val = frame.Transforms[origin.StartTransform + i]
        val.ParentIndex = EncodeTransform(val.ParentIndex, origin.StartTransform, origin.ParentTransformIndex)
        transforms[entry.TransformStart + i] = val
      }
      for i in 0 ... mCount {
        var val = frame.ClipMasks[origin.StartClipMask + i]
        val.TransformIndex = EncodeTransform(val.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        clipMasks[entry.ClipMaskStart + i] = val
      }
      for i in 0 ... cCount {
        var val = frame.ClipChains[origin.StartClipChain + i]
        val.ParentIndex = EncodeClipChain(val.ParentIndex, origin.StartClipChain, origin.ParentPathClipChainId)
        if val.MaskIndex >= 0 { val.MaskIndex -= origin.StartClipMask }
        clipChains[entry.ClipChainStart + i] = val
      }
      OverwriteDrawsRange(frame, origin.StartDraw, preTotal, origin, entry.PreDrawStart)
      OverwriteDrawsRange(frame, postStart, postTotal, origin, entry.PostDrawStart)
      return true
    }

  private func CanOverwriteDrawsRange(
    frame SceneFrame,
    start int32,
    count int32,
    cachedStart int32,
    cachedCount int32) bool {
      var matched int32 = 0
      if count > 0 {
        for i in 0 ... count {
          let val = frame.DrawRefs[start + i]
          if val.Kind == SceneDrawKind.Transform { continue }
          if val.Kind == SceneDrawKind.LayerBegin || val.Kind == SceneDrawKind.LayerEnd
            || val.Kind == SceneDrawKind.GeneratorEffect {
              return false
            }
          if matched >= cachedCount { return false }
          let existing = drawRefs[cachedStart + matched]
          if val.Kind != existing.Kind { return false }
          if val.Kind == SceneDrawKind.LinearGradient
            && frame.LinearGradients[val.Index].StopCount != linears[existing.Index].StopCount {
              return false
            }
          if val.Kind == SceneDrawKind.RadialGradient
            && frame.RadialGradients[val.Index].StopCount != radials[existing.Index].StopCount {
              return false
            }
          matched++
        }
      }
      return matched == cachedCount
    }

  private func OverwriteDrawsRange(
    frame SceneFrame,
    start int32,
    count int32,
    origin NodePaintCaptureOrigin,
    dstStart int32) {
      if count <= 0 { return }
      var dstOffset int32 = 0
      for i in 0 ... count {
        var val = frame.DrawRefs[start + i]
        if val.Kind == SceneDrawKind.Transform { continue }
        let slotPos = dstStart + dstOffset
        let recIndex = drawRefs[slotPos].Index
        val.ClipChainId = EncodeClipChain(val.ClipChainId, origin.StartClipChain, origin.ParentPathClipChainId)
        WriteCapturedDrawRecord(frame, val.Kind, val.Index, recIndex, origin)
        val.Index = recIndex
        drawRefs[slotPos] = val
        dstOffset++
      }
    }

  private func WriteCapturedDrawRecord(
    frame SceneFrame,
    kind SceneDrawKind,
    srcIndex int32,
    dstIndex int32,
    origin NodePaintCaptureOrigin) {
      switch kind {
        case SceneDrawKind.SolidBox {
          var r = frame.SolidBoxes[srcIndex]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          solids[dstIndex] = r
        }
        case SceneDrawKind.RoundedBox {
          var r = frame.RoundedBoxes[srcIndex]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          roundeds[dstIndex] = r
        }
        case SceneDrawKind.PerEdgeBorder {
          var r = frame.PerEdgeBorders[srcIndex]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          borders[dstIndex] = r
        }
        case SceneDrawKind.LinearGradient {
          var r = frame.LinearGradients[srcIndex]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          let dstStop = linears[dstIndex].StopStart
          if r.StopCount > 0 { Array.Copy(frame.GradientStops, r.StopStart, stops, dstStop, r.StopCount) }
          r.StopStart = dstStop
          linears[dstIndex] = r
        }
        case SceneDrawKind.RadialGradient {
          var r = frame.RadialGradients[srcIndex]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          let dstStop = radials[dstIndex].StopStart
          if r.StopCount > 0 { Array.Copy(frame.GradientStops, r.StopStart, stops, dstStop, r.StopCount) }
          r.StopStart = dstStop
          radials[dstIndex] = r
        }
        case SceneDrawKind.CachedImage {
          var r = frame.CachedImages[srcIndex]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          images[dstIndex] = r
        }
        case SceneDrawKind.CachedTextSegment {
          var r = frame.CachedTextSegments[srcIndex]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          texts[dstIndex] = r
        }
        case SceneDrawKind.AnalyticPathBand {
          var r = frame.AnalyticPathBands[srcIndex]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          paths[dstIndex] = r
        }
        case SceneDrawKind.RectClipBegin {
          var r = frame.RectClips[srcIndex]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          r.ParentIndex = EncodeRectClip(r.ParentIndex, origin.StartRectClip, origin.ParentRectClipIndex)
          rectClips[dstIndex] = r
        }
        case SceneDrawKind.RectClipEnd {
          var r = frame.RectClips[srcIndex]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          r.ParentIndex = EncodeRectClip(r.ParentIndex, origin.StartRectClip, origin.ParentRectClipIndex)
          rectClips[dstIndex] = r
        }
        case SceneDrawKind.Shadow {
          var r = frame.Shadows[srcIndex]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          shadows[dstIndex] = r
        }
        case SceneDrawKind.Underline {
          var r = frame.Underlines[srcIndex]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          underlines[dstIndex] = r
        }
        case SceneDrawKind.BackdropBlur {
          var r = frame.BackdropBlurs[srcIndex]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          backdropBlurs[dstIndex] = r
        }
        case _ { }
      }
    }

  private func CaptureDrawsRange(frame SceneFrame, start int32, count int32, origin NodePaintCaptureOrigin) {
    if count <= 0 { return }
    for i in 0 ... count {
      var val = frame.DrawRefs[start + i]
      if val.Kind == SceneDrawKind.Transform { continue }
      val.ClipChainId = EncodeClipChain(val.ClipChainId, origin.StartClipChain, origin.ParentPathClipChainId)
      switch val.Kind {
        case SceneDrawKind.SolidBox {
          var r = frame.SolidBoxes[val.Index]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          if solidCount >= solids.Length { solids = GrowArray[SolidBoxRecord](solids, solidCount + 1) }
          val.Index = solidCount
          solids[solidCount] = r
          solidCount++
        }
        case SceneDrawKind.RoundedBox {
          var r = frame.RoundedBoxes[val.Index]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          if roundedCount >= roundeds.Length { roundeds = GrowArray[RoundedBoxRecord](roundeds, roundedCount + 1) }
          val.Index = roundedCount
          roundeds[roundedCount] = r
          roundedCount++
        }
        case SceneDrawKind.PerEdgeBorder {
          var r = frame.PerEdgeBorders[val.Index]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          if borderCount >= borders.Length { borders = GrowArray[PerEdgeBorderRecord](borders, borderCount + 1) }
          val.Index = borderCount
          borders[borderCount] = r
          borderCount++
        }
        case SceneDrawKind.LinearGradient {
          var r = frame.LinearGradients[val.Index]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          r.StopStart = CaptureGradientStops(frame, r.StopStart, r.StopCount)
          if linearCount >= linears.Length { linears = GrowArray[LinearGradientRecord](linears, linearCount + 1) }
          val.Index = linearCount
          linears[linearCount] = r
          linearCount++
        }
        case SceneDrawKind.RadialGradient {
          var r = frame.RadialGradients[val.Index]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          r.StopStart = CaptureGradientStops(frame, r.StopStart, r.StopCount)
          if radialCount >= radials.Length { radials = GrowArray[RadialGradientRecord](radials, radialCount + 1) }
          val.Index = radialCount
          radials[radialCount] = r
          radialCount++
        }
        case SceneDrawKind.CachedImage {
          var r = frame.CachedImages[val.Index]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          if imageCount >= images.Length { images = GrowArray[CachedImageRefRecord](images, imageCount + 1) }
          val.Index = imageCount
          images[imageCount] = r
          imageCount++
        }
        case SceneDrawKind.CachedTextSegment {
          var r = frame.CachedTextSegments[val.Index]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          if textCount >= texts.Length { texts = GrowArray[CachedTextSegmentRefRecord](texts, textCount + 1) }
          val.Index = textCount
          texts[textCount] = r
          textCount++
        }
        case SceneDrawKind.AnalyticPathBand {
          var r = frame.AnalyticPathBands[val.Index]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          if pathCount >= paths.Length { paths = GrowArray[AnalyticPathBandRecord](paths, pathCount + 1) }
          val.Index = pathCount
          paths[pathCount] = r
          pathCount++
        }
        case SceneDrawKind.RectClipBegin {
          var r = frame.RectClips[val.Index]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          r.ParentIndex = EncodeRectClip(r.ParentIndex, origin.StartRectClip, origin.ParentRectClipIndex)
          if rectClipCount >= rectClips.Length { rectClips = GrowArray[RectClipRecord](rectClips, rectClipCount + 1) }
          val.Index = rectClipCount
          rectClips[rectClipCount] = r
          rectClipCount++
        }
        case SceneDrawKind.RectClipEnd {
          var r = frame.RectClips[val.Index]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          r.ParentIndex = EncodeRectClip(r.ParentIndex, origin.StartRectClip, origin.ParentRectClipIndex)
          if rectClipCount >= rectClips.Length { rectClips = GrowArray[RectClipRecord](rectClips, rectClipCount + 1) }
          val.Index = rectClipCount
          rectClips[rectClipCount] = r
          rectClipCount++
        }
        case SceneDrawKind.Shadow {
          var r = frame.Shadows[val.Index]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          if shadowCount >= shadows.Length { shadows = GrowArray[ShadowRecord](shadows, shadowCount + 1) }
          val.Index = shadowCount
          shadows[shadowCount] = r
          shadowCount++
        }
        case SceneDrawKind.Underline {
          var r = frame.Underlines[val.Index]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          if underlineCount >= underlines.Length { underlines = GrowArray[UnderlineRecord](underlines, underlineCount + 1) }
          val.Index = underlineCount
          underlines[underlineCount] = r
          underlineCount++
        }
        case SceneDrawKind.BackdropBlur {
          var r = frame.BackdropBlurs[val.Index]
          r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
          if backdropBlurCount >= backdropBlurs.Length { backdropBlurs = GrowArray[BackdropBlurRecord](backdropBlurs, backdropBlurCount + 1) }
          val.Index = backdropBlurCount
          backdropBlurs[backdropBlurCount] = r
          backdropBlurCount++
        }
        case _ { continue }
      }
      if drawRefCount >= drawRefs.Length {
        drawRefs = GrowArray[DrawRef](drawRefs, drawRefCount + 1)
      }
      drawRefs[drawRefCount] = val
      drawRefCount++
    }
  }

  private func CaptureGradientStops(frame SceneFrame, start int32, count int32) int32 {
    if count <= 0 { return 0 }
    if stopCount + count > stops.Length {
      stops = GrowArray[GradientStopRecord](stops, stopCount + count)
    }
    let dst = stopCount
    Array.Copy(frame.GradientStops, start, stops, dst, count)
    stopCount += count
    return dst
  }

  private func RebaseTransform(value int32, baseTransform int32, parentTransform int32) int32 ->
    if value == ParentTransformSentinel { parentTransform } else if value < 0 { -1 } else { baseTransform + value }

  private func RebaseRectClip(value int32, baseClip int32, parentClip int32) int32 ->
    if value == ParentRectClipSentinel { parentClip } else if value < 0 { -1 } else { baseClip + value }

  private func RebaseClipChain(value int32, baseChain int32, parentChain int32) int32 ->
    if value == ParentClipChainSentinel { parentChain } else if value < 0 { 0 } else { baseChain + value }

  private func EncodeTransform(value int32, startTransform int32, parentTransform int32) int32 ->
    if value == parentTransform { ParentTransformSentinel } else if value < 0 { -1 } else { value - startTransform }

  private func EncodeRectClip(value int32, startRectClip int32, parentRectClip int32) int32 ->
    if value == parentRectClip { ParentRectClipSentinel } else if value < 0 { -1 } else { value - startRectClip }

  private func EncodeClipChain(value int32, startClipChain int32, parentClipChain int32) int32 ->
    if value == parentClipChain { ParentClipChainSentinel } else if value <= 0 { -1 } else { value - startClipChain }

  private func PushPendingDamage(value NodePaintPendingDamage) {
    if pendingDamageCount >= pendingDamages.Length {
      pendingDamages = GrowArray[NodePaintPendingDamage](pendingDamages, pendingDamageCount + 1)
    }
    pendingDamages[pendingDamageCount] = value
    pendingDamageCount++
  }

  private func AllocateSlot(mountGen uint64, maxOwnerId uint64) int32 {
    if nextOwnerId >= maxOwnerId {
      throw OverflowException("Vulkan scene owner id overflow")
    }
    let ownerId = nextOwnerId
    nextOwnerId++
    var slot int32
    if freeCount > 0 {
      freeCount--
      slot = freeSlots[freeCount]
    } else {
      if entryCount >= entries.Length {
        entries = GrowArray[NodePaintCacheEntry](entries, entryCount + 1)
      }
      slot = entryCount
      entryCount++
    }
    entries[slot] = NodePaintCacheEntry{
      Allocated: true,
      OwnerId: ownerId,
      MountGeneration: mountGen,
    }
    return slot
  }

  private func ResetSlotForRebind(slot int32, mountGen uint64, maxOwnerId uint64) {
    if nextOwnerId >= maxOwnerId {
      throw OverflowException("Vulkan scene owner id overflow")
    }
    let prior = entries[slot]
    if prior.WasVisible && !prior.PrevVisibleBounds.IsEmpty {
      PushPendingDamage(NodePaintPendingDamage{
        OldBounds: prior.PrevVisibleBounds,
        HasOld: true,
        FirstDraw: prior.PrevFirstDraw,
      })
    }
    entries[slot] = NodePaintCacheEntry{
      Allocated: true,
      OwnerId: nextOwnerId,
      MountGeneration: mountGen,
    }
    nextOwnerId++
  }

  private func AppendTransforms(frame SceneFrame, start int32, count int32, parent int32) int32 {
    if count <= 0 { return 0 }
    if transformCount + count > transforms.Length {
      transforms = GrowArray[TransformRecord](transforms, transformCount + count)
    }
    let dst = transformCount
    for i in 0 ... count {
      var val = frame.Transforms[start + i]
      val.ParentIndex = EncodeTransform(val.ParentIndex, start, parent)
      transforms[dst + i] = val
    }
    transformCount += count
    return dst
  }

  private func AppendClipMasks(frame SceneFrame, start int32, count int32,
    startTransform int32, parentTransform int32) int32 {
    if count <= 0 { return 0 }
    if clipMaskCount + count > clipMasks.Length {
      clipMasks = GrowArray[ClipMaskRecord](clipMasks, clipMaskCount + count)
    }
    let dst = clipMaskCount
    for i in 0 ... count {
      var val = frame.ClipMasks[start + i]
      val.TransformIndex = EncodeTransform(val.TransformIndex, startTransform, parentTransform)
      clipMasks[dst + i] = val
    }
    clipMaskCount += count
    return dst
  }

  private func AppendClipChains(frame SceneFrame, start int32, count int32,
    startMask int32, startChain int32, parentChain int32) int32 {
    if count <= 0 { return 0 }
    if clipChainCount + count > clipChains.Length {
      clipChains = GrowArray[ClipChainRecord](clipChains, clipChainCount + count)
    }
    let dst = clipChainCount
    for i in 0 ... count {
      var val = frame.ClipChains[start + i]
      val.ParentIndex = EncodeClipChain(val.ParentIndex, startChain, parentChain)
      if val.MaskIndex >= 0 { val.MaskIndex -= startMask }
      clipChains[dst + i] = val
    }
    clipChainCount += count
    return dst
  }

  private func ShouldCompact() bool {
    let arenaBytes = ComputeArenaBytes()
    if arenaBytes <= 262144L { return false }
    var liveDraws int64 = 0L
    for index in 0 ... entryCount {
      if entries[index].Allocated && entries[index].SelfValid {
        liveDraws += int64(entries[index].PreDrawCount + entries[index].PostDrawCount)
      }
    }
    return int64(drawRefCount) > Math.Max(64L, liveDraws * 2L)
  }

  private func CompactArena() {
    arenaGeneration++
    Array.Clear(texts, 0, textCount)
    Array.Clear(paths, 0, pathCount)
    Array.Clear(clipMasks, 0, clipMaskCount)
    drawRefCount = 0
    solidCount = 0
    roundedCount = 0
    borderCount = 0
    stopCount = 0
    linearCount = 0
    radialCount = 0
    imageCount = 0
    textCount = 0
    pathCount = 0
    transformCount = 0
    rectClipCount = 0
    clipMaskCount = 0
    clipChainCount = 0
    shadowCount = 0
    underlineCount = 0
    backdropBlurCount = 0
    for index in 0 ... entryCount {
      if entries[index].Allocated {
        entries[index].SelfValid = false
        entries[index].HasSlice = false
      }
    }
  }

  private func ComputeArenaBytes() int64 ->
    int64(drawRefs.Length) * 16L
    + int64(solids.Length) * 40L
    + int64(roundeds.Length) * 48L
    + int64(borders.Length) * 64L
    + int64(linears.Length) * 48L
    + int64(radials.Length) * 48L
    + int64(images.Length) * 64L
    + int64(texts.Length) * 48L
    + int64(paths.Length) * 64L
    + int64(transforms.Length) * 48L
    + int64(rectClips.Length) * 24L
    + int64(clipMasks.Length) * 96L
    + int64(clipChains.Length) * 32L
    + int64(shadows.Length) * 56L
    + int64(underlines.Length) * 32L
    + int64(backdropBlurs.Length) * 80L

  private func ComputeBytes() int64 ->
    ComputeArenaBytes() + int64(entries.Length) * 256L

  private func UpdatePeakBytes() {
    let bytes = ComputeBytes()
    if bytes > peakBytes { peakBytes = bytes }
  }

  private func GrowArray[T any](source []T, required int32) []T {
    let capacity = Math.Max(required, Math.Max(8, source.Length * 2))
    let replacement = [capacity]T
    Array.Copy(source, replacement, source.Length)
    return replacement
  }
}
