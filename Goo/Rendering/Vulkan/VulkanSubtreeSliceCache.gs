package Goo

import System

internal struct SubtreeVisibleSlot {
  internal var SlotIndex int32
  internal var MountGeneration uint64
  internal var DrawOffset int32
  internal var CaptureBounds ConservativeBounds
  internal var PreTransformSig uint64
}

internal struct SubtreeSliceChunk {
  internal var OwnerId uint64
  internal var Bounds ConservativeBounds
  internal var DrawOffset int32
  internal var DrawCount int32
  internal var ContentKey uint64
  internal var TransformIndex int32
}

internal struct SubtreeSliceKey {
  internal var MountGeneration uint64
  internal var PaintVersion uint64
  internal var OpacityBits uint32
  internal var Flags uint32
  internal var SiblingOrdinal int32
  internal var ParentPathClipChainId int32
  internal var WorldTransformKey uint64
  internal var NoScrollTransformKey uint64
  internal var ParentClipChainDigest uint64
  internal var RoundedOverflowVersion uint64
  internal var EffectiveClip ConservativeBounds
  internal var SubtreeBounds Rect

  internal func Equals(other SubtreeSliceKey) bool ->
    MountGeneration == other.MountGeneration
      && PaintVersion == other.PaintVersion
      && OpacityBits == other.OpacityBits
      && Flags == other.Flags
      && SiblingOrdinal == other.SiblingOrdinal
      && ParentPathClipChainId == other.ParentPathClipChainId
      && WorldTransformKey == other.WorldTransformKey
      && NoScrollTransformKey == other.NoScrollTransformKey
      && ParentClipChainDigest == other.ParentClipChainDigest
      && RoundedOverflowVersion == other.RoundedOverflowVersion
      && BitConverter.SingleToInt32Bits(EffectiveClip.X) == BitConverter.SingleToInt32Bits(other.EffectiveClip.X)
      && BitConverter.SingleToInt32Bits(EffectiveClip.Y) == BitConverter.SingleToInt32Bits(other.EffectiveClip.Y)
      && BitConverter.SingleToInt32Bits(EffectiveClip.Width) == BitConverter.SingleToInt32Bits(other.EffectiveClip.Width)
      && BitConverter.SingleToInt32Bits(EffectiveClip.Height) == BitConverter.SingleToInt32Bits(other.EffectiveClip.Height)
      && BitConverter.SingleToInt32Bits(SubtreeBounds.X) == BitConverter.SingleToInt32Bits(other.SubtreeBounds.X)
      && BitConverter.SingleToInt32Bits(SubtreeBounds.Y) == BitConverter.SingleToInt32Bits(other.SubtreeBounds.Y)
      && BitConverter.SingleToInt32Bits(SubtreeBounds.W) == BitConverter.SingleToInt32Bits(other.SubtreeBounds.W)
      && BitConverter.SingleToInt32Bits(SubtreeBounds.H) == BitConverter.SingleToInt32Bits(other.SubtreeBounds.H)
}

internal struct SubtreeSliceCaptureStart {
  internal var ChunkStart int32
  internal var DrawStart int32
  internal var TransformStart int32
  internal var RectClipStart int32
  internal var ClipMaskStart int32
  internal var ClipChainStart int32
  internal var LayerStart int32
  internal var BackdropBlurStart int32
  internal var LinearStart int32
  internal var RadialStart int32
  internal var ActiveVisibleStart int32
  internal var VisibleNodesStart int32
  internal var EmittedNodesStart int32
  internal var SkippedNodesStart int32
  internal var ClipCountStart int32
  internal var ScrollNodesStart int32
  internal var UnsupportedStart int32
  internal var NonCacheableStart int32
  internal var ParentTransformIndex int32
  internal var ParentRectClipIndex int32
}

internal sealed class VulkanSubtreeSlice {
  internal var Valid bool
  internal var ArenaGeneration uint64
  internal var Key SubtreeSliceKey
  internal var Chunks []SubtreeSliceChunk = Array.Empty[SubtreeSliceChunk]()
  internal var ChunkCount int32
  internal var Draws ArenaSlice
  internal var TransformCount int32
  internal var VisibleSlots []SubtreeVisibleSlot = Array.Empty[SubtreeVisibleSlot]()
  internal var VisibleSlotCount int32
  internal var VisibleDelta int32
  internal var EmittedDelta int32
  internal var SkippedDelta int32
  internal var ClipDelta int32
  internal var ScrollDelta int32
  internal var TextDrawCount int32
  internal var CaptureWorldTX float32
  internal var CaptureWorldTY float32
  internal var LastWorldTX float32
  internal var LastWorldTY float32
  internal var LastWorldTransformKey uint64
  internal var PrevWorldBounds ConservativeBounds
  internal var PrevFirstDraw int32
}

internal sealed class VulkanSubtreeSliceCache {
  private const MinimumSliceChunks int32 = 4
  private const MaxSliceChunks int32 = 512
  private const CompactionSlackThresholdBytes int64 = 524288L
  private const CompactionMinimumDrawSlack int64 = 64L

  private var slices []VulkanSubtreeSlice? = []VulkanSubtreeSlice?{}
  private var arena VulkanSceneRecordArena = VulkanSceneRecordArena(16)
  private var currentArenaGeneration uint64
  private var hitCount int32

  internal prop HitCount int32 { get -> hitCount }

  internal func BeginCompile(resetAll bool, arenaGeneration uint64) {
    hitCount = 0
    currentArenaGeneration = arenaGeneration
    if resetAll {
      for i in 0 ... slices.Length {
        if let slice = slices[i] { Invalidate(slice) }
      }
      arena = VulkanSceneRecordArena(16)
    } else {
      CompactArenaIfNeeded()
    }
  }

  internal func ForgetSlot(slot int32) {
    if slot >= 0 && slot < slices.Length {
      if let slice = slices[slot] {
        Invalidate(slice)
        slices[slot] = nil
      }
    }
  }

  internal func InvalidateSlot(slot int32) {
    if slot >= 0 && slot < slices.Length {
      if let slice = slices[slot] { Invalidate(slice) }
    }
  }

  internal func InvalidateNode(node Node, paintCache VulkanNodePaintCache) {
    InvalidateSlot(paintCache.PeekSlot(node))
  }

  internal func BeginCapture(
    frame SceneFrame,
    paintCache VulkanNodePaintCache,
    visibleNodeCount int32,
    emittedNodeCount int32,
    skippedNodeCount int32,
    clipCount int32,
    scrollNodeCount int32,
    unsupportedTotal int32,
    nonCacheableCount int32,
    parentTransformIndex int32,
    parentRectClipIndex int32) SubtreeSliceCaptureStart -> SubtreeSliceCaptureStart{
      ChunkStart: frame.ChunkCount,
      DrawStart: frame.DrawRefCount,
      TransformStart: frame.TransformCount,
      RectClipStart: frame.RectClipCount,
      ClipMaskStart: frame.ClipMaskCount,
      ClipChainStart: frame.ClipChainCount,
      LayerStart: frame.LayerCount,
      BackdropBlurStart: frame.BackdropBlurCount,
      LinearStart: frame.LinearGradientCount,
      RadialStart: frame.RadialGradientCount,
      ActiveVisibleStart: paintCache.ActiveVisibleCount,
      VisibleNodesStart: visibleNodeCount,
      EmittedNodesStart: emittedNodeCount,
      SkippedNodesStart: skippedNodeCount,
      ClipCountStart: clipCount,
      ScrollNodesStart: scrollNodeCount,
      UnsupportedStart: unsupportedTotal,
      NonCacheableStart: nonCacheableCount,
      ParentTransformIndex: parentTransformIndex,
      ParentRectClipIndex: parentRectClipIndex,
    }

  private func Invalidate(slice VulkanSubtreeSlice) {
    if slice.Valid { arena.ReleaseDraws(slice.Draws) }
    slice.Valid = false
    slice.Draws = ArenaSlice{}
  }

  private func EnsureCapacity[T any](ref buffer []T, required int32) {
    if required <= buffer.Length { return }
    buffer = [Math.Max(required, Math.Max(8, buffer.Length * 2))]T
  }

  internal func TryReplay(
    slot int32,
    key SubtreeSliceKey,
    worldSub ConservativeBounds,
    worldTX float32,
    worldTY float32,
    worldTransformKey uint64,
    parentClipChainDigest uint64,
    frame SceneFrame,
    frameVersion uint64,
    parentTransformIndex int32,
    parentRectClipIndex int32,
    parentPathClipChainId int32,
    paintCache VulkanNodePaintCache,
    textScene VulkanTextScene?,
    imageScene VulkanImageScene?,
    ref visibleNodeCount int32,
    ref emittedNodeCount int32,
    ref skippedNodeCount int32,
    ref clipCount int32,
    ref scrollNodeCount int32,
    ref retainedTextHitCount uint64,
    lastVisibleNodeCount int32) bool {
      if slot < 0 || slot >= slices.Length { return false }
      guard let slice = slices[slot] else { return false }
      if !slice.Valid || slice.ArenaGeneration != currentArenaGeneration || !slice.Key.Equals(key) {
        return false
      }
      if !arena.ValidateDraws(slice.Draws, 0, parentPathClipChainId, false, textScene, imageScene, out _) {
        Invalidate(slice)
        return false
      }
      if !paintCache.CanTouchSliceSlots(slice.VisibleSlots, slice.VisibleSlotCount) {
        return false
      }

      if slice.TransformCount > 0 {
        frame.SetTransformNodeLimit(Math.Max(lastVisibleNodeCount, visibleNodeCount + slice.VisibleDelta))
      }
      let baseDraw = frame.DrawRefCount
      let baseTransform = frame.TransformCount
      let baseRectClip = frame.RectClipCount
      frame.SetActiveClipChain(parentPathClipChainId)

      let chunks = slice.Chunks
      for cIdx in 0 ... slice.ChunkCount {
        let chunk = chunks[cIdx]
        let frameChunkIdx = frame.BeginChunk(chunk.OwnerId, frameVersion, chunk.Bounds, false)
        frame.SetActiveTransform(parentTransformIndex)
        if chunk.DrawCount > 0 {
          arena.ReplayDraws(frame, slice.Draws.Start + chunk.DrawOffset, chunk.DrawCount,
            baseTransform, baseRectClip, 0,
            parentTransformIndex, parentRectClipIndex, parentPathClipChainId, true)
        }
        frame.SetActiveTransform(VulkanSceneRecordArena.RebaseTransform(
          chunk.TransformIndex, baseTransform, parentTransformIndex))
        frame.EndChunk(false)
        frame.SetChunkRetainedMeta(frameChunkIdx, true, chunk.ContentKey)
      }

      frame.SetActiveTransform(parentTransformIndex)
      frame.SetActiveClipChain(parentPathClipChainId)
      visibleNodeCount += slice.VisibleDelta
      emittedNodeCount += slice.EmittedDelta
      skippedNodeCount += slice.SkippedDelta
      clipCount += slice.ClipDelta
      scrollNodeCount += slice.ScrollDelta
      if slice.TextDrawCount > 0 {
        let added = uint64(slice.TextDrawCount)
        retainedTextHitCount = retainedTextHitCount > uint64.MaxValue - added
          ? uint64.MaxValue : retainedTextHitCount + added
      }
      paintCache.AddHits(slice.EmittedDelta)
      let translated = worldTX != slice.LastWorldTX || worldTY != slice.LastWorldTY
        || worldTransformKey != slice.LastWorldTransformKey
      paintCache.TouchSliceSlots(
        slice.VisibleSlots, slice.VisibleSlotCount, baseDraw,
        translated, worldTX - slice.CaptureWorldTX, worldTY - slice.CaptureWorldTY,
        worldTransformKey, parentPathClipChainId, parentClipChainDigest,
        slice.PrevWorldBounds, worldSub, slice.PrevFirstDraw)
      slice.LastWorldTX = worldTX
      slice.LastWorldTY = worldTY
      slice.LastWorldTransformKey = worldTransformKey
      slice.PrevWorldBounds = worldSub
      slice.PrevFirstDraw = baseDraw
      hitCount++
      return true
    }

  internal func Capture(
    slot int32,
    key SubtreeSliceKey,
    worldSub ConservativeBounds,
    worldTX float32,
    worldTY float32,
    worldTransformKey uint64,
    start SubtreeSliceCaptureStart,
    frame SceneFrame,
    paintCache VulkanNodePaintCache,
    visibleDelta int32,
    emittedDelta int32,
    skippedDelta int32,
    clipDelta int32,
    scrollDelta int32,
    unsupportedAfter int32,
    nonCacheableAfter int32,
    resourceDeferred bool) {
      let chunkCount = frame.ChunkCount - start.ChunkStart
      if slot < 0 || resourceDeferred
        || chunkCount < MinimumSliceChunks || chunkCount > MaxSliceChunks
        || unsupportedAfter != start.UnsupportedStart
        || nonCacheableAfter != start.NonCacheableStart
        || frame.LayerCount != start.LayerStart
        || frame.ClipMaskCount != start.ClipMaskStart
        || frame.ClipChainCount != start.ClipChainStart
        || frame.BackdropBlurCount != start.BackdropBlurStart
        || frame.LinearGradientCount != start.LinearStart
        || frame.RadialGradientCount != start.RadialStart
        || frame.ActiveChunk >= 0 {
        InvalidateSlot(slot)
        return
      }

      let drawCount = frame.DrawRefCount - start.DrawStart
      var tCount int32 = 0
      var txtCount int32 = 0
      for i in 0 ... drawCount {
        let kind = frame.DrawRefs[start.DrawStart + i].Kind
        if kind == SceneDrawKind.Transform { tCount++ }
        else if kind == SceneDrawKind.CachedTextSegment { txtCount++ }
        else if kind != SceneDrawKind.SolidBox && kind != SceneDrawKind.RoundedBox
          && kind != SceneDrawKind.PerEdgeBorder && kind != SceneDrawKind.Shadow
          && kind != SceneDrawKind.Underline && kind != SceneDrawKind.CachedImage
          && kind != SceneDrawKind.AnalyticPathBand && kind != SceneDrawKind.RectClipBegin
          && kind != SceneDrawKind.RectClipEnd {
            InvalidateSlot(slot)
            return
          }
      }

      if slot >= slices.Length {
        slices = GrowArray(slices, slices.Length, slot + 1, 16)
      }
      let slice = if let existing = slices[slot] { existing } else {
        let created = VulkanSubtreeSlice()
        slices[slot] = created
        created
      }
      if slice.Valid { arena.ReleaseDraws(slice.Draws) }

      EnsureCapacity(ref slice.Chunks, chunkCount)
      let chunks = slice.Chunks
      for i in 0 ... chunkCount {
        let fc = frame.Chunks[start.ChunkStart + i]
        chunks[i] = SubtreeSliceChunk{
          OwnerId: fc.OwnerId,
          Bounds: fc.Bounds,
          DrawOffset: fc.FirstDraw - start.DrawStart,
          DrawCount: fc.DrawCount,
          ContentKey: fc.ContentKey,
          TransformIndex: VulkanSceneRecordArena.EncodeTransform(
            fc.TransformIndex, start.TransformStart, start.ParentTransformIndex),
        }
      }

      let origin = ArenaCaptureOrigin{
        StartTransform: start.TransformStart,
        StartRectClip: start.RectClipStart,
        StartClipMask: start.ClipMaskStart,
        StartClipChain: start.ClipChainStart,
        ParentTransformIndex: start.ParentTransformIndex,
        ParentRectClipIndex: start.ParentRectClipIndex,
        ParentPathClipChainId: 0,
      }
      slice.Draws = arena.CaptureDraws(frame, start.DrawStart, drawCount, origin, true)
      slice.Valid = true
      slice.ArenaGeneration = currentArenaGeneration
      slice.Key = key
      slice.ChunkCount = chunkCount
      slice.TransformCount = tCount
      slice.VisibleSlotCount = paintCache.CopyActiveVisibleRange(
        start.ActiveVisibleStart, start.DrawStart, ref slice.VisibleSlots)
      slice.VisibleDelta = visibleDelta
      slice.EmittedDelta = emittedDelta
      slice.SkippedDelta = skippedDelta
      slice.ClipDelta = clipDelta
      slice.ScrollDelta = scrollDelta
      slice.TextDrawCount = txtCount
      slice.CaptureWorldTX = worldTX
      slice.CaptureWorldTY = worldTY
      slice.LastWorldTX = worldTX
      slice.LastWorldTY = worldTY
      slice.LastWorldTransformKey = worldTransformKey
      slice.PrevWorldBounds = worldSub
      slice.PrevFirstDraw = start.DrawStart
    }

  private func CompactArenaIfNeeded() {
    if arena.AllocatedBytes <= CompactionSlackThresholdBytes { return }
    var liveDraws int64 = 0L
    for i in 0 ... slices.Length {
      if let slice = slices[i] {
        if slice.Valid { liveDraws += int64(slice.Draws.Count) }
      }
    }
    if int64(arena.DrawRefCount) <= Math.Max(CompactionMinimumDrawSlack, liveDraws * 2L) { return }
    let nextCap = int32(Math.Min(int64(Int32.MaxValue), Math.Max(16L, liveDraws)))
    let nextArena = VulkanSceneRecordArena(nextCap)
    for i in 0 ... slices.Length {
      if let slice = slices[i] {
        if slice.Valid {
          slice.Draws = arena.CopyDrawsTo(nextArena, slice.Draws)
        }
      }
    }
    arena = nextArena
  }
}
