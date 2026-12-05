package Goo

import System

internal struct SubtreeVisibleSlot {
  internal var SlotIndex int32
  internal var MountGeneration uint64
  internal var DrawOffset int32
}

internal struct SubtreeSliceChunk {
  internal var OwnerId uint64
  internal var Bounds ConservativeBounds
  internal var DrawOffset int32
  internal var DrawCount int32
  internal var ContentKey uint64
  internal var TopologyKey uint64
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
  internal var PathStart int32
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
  internal var DrawRefs []DrawRef = Array.Empty[DrawRef]()
  internal var DrawRefCount int32
  internal var Transforms []TransformRecord = Array.Empty[TransformRecord]()
  internal var TransformCount int32
  internal var RectClips []RectClipRecord = Array.Empty[RectClipRecord]()
  internal var RectClipCount int32
  internal var Solids []SolidBoxRecord = Array.Empty[SolidBoxRecord]()
  internal var SolidCount int32
  internal var Roundeds []RoundedBoxRecord = Array.Empty[RoundedBoxRecord]()
  internal var RoundedCount int32
  internal var Borders []PerEdgeBorderRecord = Array.Empty[PerEdgeBorderRecord]()
  internal var BorderCount int32
  internal var Shadows []ShadowRecord = Array.Empty[ShadowRecord]()
  internal var ShadowCount int32
  internal var Underlines []UnderlineRecord = Array.Empty[UnderlineRecord]()
  internal var UnderlineCount int32
  internal var Images []CachedImageRefRecord = Array.Empty[CachedImageRefRecord]()
  internal var ImageCount int32
  internal var Texts []CachedTextSegmentRefRecord = Array.Empty[CachedTextSegmentRefRecord]()
  internal var TextCount int32
  internal var Paths []AnalyticPathBandRecord = Array.Empty[AnalyticPathBandRecord]()
  internal var PathCount int32
  internal var VisibleSlots []SubtreeVisibleSlot = Array.Empty[SubtreeVisibleSlot]()
  internal var VisibleSlotCount int32
  internal var VisibleDelta int32
  internal var EmittedDelta int32
  internal var SkippedDelta int32
  internal var ClipDelta int32
  internal var ScrollDelta int32
  internal var TextDrawCount int32
}

internal sealed class VulkanSubtreeSliceCache {
  private const ParentTransformSentinel int32 = -2
  private const ParentRectClipSentinel int32 = -2
  private const MaxSliceChunks int32 = 512

  private var slices []VulkanSubtreeSlice? = []VulkanSubtreeSlice?{}
  private var currentArenaGeneration uint64
  private var hitCount int32

  internal prop HitCount int32 { get -> hitCount }

  internal func BeginCompile(resetAll bool, arenaGeneration uint64) {
    hitCount = 0
    currentArenaGeneration = arenaGeneration
  }

  internal func SyncArenaGeneration(arenaGeneration uint64) {
    currentArenaGeneration = arenaGeneration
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
      PathStart: frame.AnalyticPathBandCount,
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
    slice.Valid = false
    if slice.TextCount > 0 {
      Array.Clear(slice.Texts, 0, slice.TextCount)
      slice.TextCount = 0
    }
    if slice.PathCount > 0 {
      Array.Clear(slice.Paths, 0, slice.PathCount)
      slice.PathCount = 0
    }
  }

  private func EnsureCapacity[T any](ref buffer []T, required int32) {
    if required <= buffer.Length { return }
    buffer = [Math.Max(required, Math.Max(8, buffer.Length * 2))]T
  }

  internal func TryReplay(
    slot int32,
    key SubtreeSliceKey,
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
      if !slice.Valid { return false }
      if slice.ArenaGeneration != currentArenaGeneration || !slice.Key.Equals(key) {
        return false
      }
      if !ValidateResources(slice, parentPathClipChainId, textScene, imageScene) {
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
      let drawRefs = slice.DrawRefs
      for cIdx in 0 ... slice.ChunkCount {
        let chunk = chunks[cIdx]
        let frameChunkIdx = frame.BeginChunk(chunk.OwnerId, frameVersion, chunk.Bounds, false)
        frame.SetActiveTransform(parentTransformIndex)
        let drawEnd = chunk.DrawOffset + chunk.DrawCount
        for dIdx in chunk.DrawOffset ... drawEnd {
          let draw = drawRefs[dIdx]
          switch draw.Kind {
            case SceneDrawKind.Transform {
              var val = slice.Transforms[draw.Index]
              val.ParentIndex = RebaseTransform(val.ParentIndex, baseTransform, parentTransformIndex)
              let added = frame.AddTransform(val)
              frame.SetActiveTransform(added)
            }
            case SceneDrawKind.SolidBox {
              var val = slice.Solids[draw.Index]
              val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
              frame.AddSolidBox(val)
            }
            case SceneDrawKind.RoundedBox {
              var val = slice.Roundeds[draw.Index]
              val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
              frame.AddRoundedBox(val)
            }
            case SceneDrawKind.PerEdgeBorder {
              var val = slice.Borders[draw.Index]
              val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
              frame.AddPerEdgeBorder(val)
            }
            case SceneDrawKind.Shadow {
              var val = slice.Shadows[draw.Index]
              val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
              frame.AddShadow(val)
            }
            case SceneDrawKind.Underline {
              var val = slice.Underlines[draw.Index]
              val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
              frame.AddUnderline(val)
            }
            case SceneDrawKind.CachedImage {
              var val = slice.Images[draw.Index]
              val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
              frame.AddCachedImage(val)
            }
            case SceneDrawKind.CachedTextSegment {
              var val = slice.Texts[draw.Index]
              let rebasedTr = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
              frame.SetActiveTransform(rebasedTr)
              val.TransformIndex = rebasedTr
              frame.AddCachedTextSegment(val)
            }
            case SceneDrawKind.AnalyticPathBand {
              var val = slice.Paths[draw.Index]
              if let encoding = val.Encoding {
                val.AtlasWordOffset = frame.GetOrAddPath(encoding)
              }
              val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
              frame.AddAnalyticPathBand(val)
            }
            case SceneDrawKind.RectClipBegin {
              var val = slice.RectClips[draw.Index]
              val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
              val.ParentIndex = RebaseRectClip(val.ParentIndex, baseRectClip, parentRectClipIndex)
              frame.AddRectClipBegin(val)
            }
            case SceneDrawKind.RectClipEnd {
              var val = slice.RectClips[draw.Index]
              val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransformIndex)
              val.ParentIndex = RebaseRectClip(val.ParentIndex, baseRectClip, parentRectClipIndex)
              frame.AddRectClipEnd(val)
            }
            case _ { }
          }
        }
        frame.SetActiveTransform(RebaseTransform(chunk.TransformIndex, baseTransform, parentTransformIndex))
        frame.EndChunk(false)
        frame.SetChunkRetainedMeta(frameChunkIdx, true, chunk.ContentKey, chunk.TopologyKey)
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
      paintCache.TouchSliceSlots(slice.VisibleSlots, slice.VisibleSlotCount, baseDraw)
      hitCount++
      return true
    }

  internal func Capture(
    slot int32,
    key SubtreeSliceKey,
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
        || chunkCount < 4 || chunkCount > MaxSliceChunks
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
      var rcCount int32 = 0
      var sCount int32 = 0
      var rCount int32 = 0
      var bCount int32 = 0
      var shCount int32 = 0
      var uCount int32 = 0
      var imgCount int32 = 0
      var txtCount int32 = 0
      var pathCount int32 = 0
      for i in 0 ... drawCount {
        switch frame.DrawRefs[start.DrawStart + i].Kind {
          case SceneDrawKind.Transform { tCount++ }
          case SceneDrawKind.SolidBox { sCount++ }
          case SceneDrawKind.RoundedBox { rCount++ }
          case SceneDrawKind.PerEdgeBorder { bCount++ }
          case SceneDrawKind.Shadow { shCount++ }
          case SceneDrawKind.Underline { uCount++ }
          case SceneDrawKind.CachedImage { imgCount++ }
          case SceneDrawKind.CachedTextSegment { txtCount++ }
          case SceneDrawKind.AnalyticPathBand { pathCount++ }
          case SceneDrawKind.RectClipBegin, SceneDrawKind.RectClipEnd { rcCount++ }
          case _ {
            InvalidateSlot(slot)
            return
          }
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

      let prevTextCount = slice.TextCount
      let prevPathCount = slice.PathCount
      EnsureCapacity(ref slice.Chunks, chunkCount)
      EnsureCapacity(ref slice.DrawRefs, drawCount)
      EnsureCapacity(ref slice.Transforms, tCount)
      EnsureCapacity(ref slice.RectClips, rcCount)
      EnsureCapacity(ref slice.Solids, sCount)
      EnsureCapacity(ref slice.Roundeds, rCount)
      EnsureCapacity(ref slice.Borders, bCount)
      EnsureCapacity(ref slice.Shadows, shCount)
      EnsureCapacity(ref slice.Underlines, uCount)
      EnsureCapacity(ref slice.Images, imgCount)
      EnsureCapacity(ref slice.Texts, txtCount)
      EnsureCapacity(ref slice.Paths, pathCount)

      let chunks = slice.Chunks
      for i in 0 ... chunkCount {
        let fc = frame.Chunks[start.ChunkStart + i]
        chunks[i] = SubtreeSliceChunk{
          OwnerId: fc.OwnerId,
          Bounds: fc.Bounds,
          DrawOffset: fc.FirstDraw - start.DrawStart,
          DrawCount: fc.DrawCount,
          ContentKey: fc.ContentKey,
          TopologyKey: fc.TopologyKey,
          TransformIndex: EncodeTransform(fc.TransformIndex, start.TransformStart, start.ParentTransformIndex),
        }
      }

      let drawRefs = slice.DrawRefs
      let transforms = slice.Transforms
      let rectClips = slice.RectClips
      let solids = slice.Solids
      let roundeds = slice.Roundeds
      let borders = slice.Borders
      let shadows = slice.Shadows
      let underlines = slice.Underlines
      let images = slice.Images
      let texts = slice.Texts
      let paths = slice.Paths

      var ti int32 = 0
      var rci int32 = 0
      var si int32 = 0
      var ri int32 = 0
      var bi int32 = 0
      var shi int32 = 0
      var ui int32 = 0
      var imgi int32 = 0
      var txti int32 = 0
      var pathi int32 = 0
      for i in 0 ... drawCount {
        var d = frame.DrawRefs[start.DrawStart + i]
        switch d.Kind {
          case SceneDrawKind.Transform {
            var val = frame.Transforms[d.Index]
            val.ParentIndex = EncodeTransform(val.ParentIndex, start.TransformStart, start.ParentTransformIndex)
            transforms[ti] = val
            d.Index = ti
            ti++
          }
          case SceneDrawKind.SolidBox {
            var val = frame.SolidBoxes[d.Index]
            val.TransformIndex = EncodeTransform(val.TransformIndex, start.TransformStart, start.ParentTransformIndex)
            solids[si] = val
            d.Index = si
            si++
          }
          case SceneDrawKind.RoundedBox {
            var val = frame.RoundedBoxes[d.Index]
            val.TransformIndex = EncodeTransform(val.TransformIndex, start.TransformStart, start.ParentTransformIndex)
            roundeds[ri] = val
            d.Index = ri
            ri++
          }
          case SceneDrawKind.PerEdgeBorder {
            var val = frame.PerEdgeBorders[d.Index]
            val.TransformIndex = EncodeTransform(val.TransformIndex, start.TransformStart, start.ParentTransformIndex)
            borders[bi] = val
            d.Index = bi
            bi++
          }
          case SceneDrawKind.Shadow {
            var val = frame.Shadows[d.Index]
            val.TransformIndex = EncodeTransform(val.TransformIndex, start.TransformStart, start.ParentTransformIndex)
            shadows[shi] = val
            d.Index = shi
            shi++
          }
          case SceneDrawKind.Underline {
            var val = frame.Underlines[d.Index]
            val.TransformIndex = EncodeTransform(val.TransformIndex, start.TransformStart, start.ParentTransformIndex)
            underlines[ui] = val
            d.Index = ui
            ui++
          }
          case SceneDrawKind.CachedImage {
            var val = frame.CachedImages[d.Index]
            val.TransformIndex = EncodeTransform(val.TransformIndex, start.TransformStart, start.ParentTransformIndex)
            images[imgi] = val
            d.Index = imgi
            imgi++
          }
          case SceneDrawKind.CachedTextSegment {
            var val = frame.CachedTextSegments[d.Index]
            val.TransformIndex = EncodeTransform(val.TransformIndex, start.TransformStart, start.ParentTransformIndex)
            texts[txti] = val
            d.Index = txti
            txti++
          }
          case SceneDrawKind.AnalyticPathBand {
            var val = frame.AnalyticPathBands[d.Index]
            val.TransformIndex = EncodeTransform(val.TransformIndex, start.TransformStart, start.ParentTransformIndex)
            paths[pathi] = val
            d.Index = pathi
            pathi++
          }
          case SceneDrawKind.RectClipBegin, SceneDrawKind.RectClipEnd {
            var val = frame.RectClips[d.Index]
            val.TransformIndex = EncodeTransform(val.TransformIndex, start.TransformStart, start.ParentTransformIndex)
            val.ParentIndex = EncodeRectClip(val.ParentIndex, start.RectClipStart, start.ParentRectClipIndex)
            rectClips[rci] = val
            d.Index = rci
            rci++
          }
          case _ { }
        }
        drawRefs[i] = d
      }
      if txtCount < prevTextCount && prevTextCount <= texts.Length {
        Array.Clear(texts, txtCount, prevTextCount - txtCount)
      }
      if pathCount < prevPathCount && prevPathCount <= paths.Length {
        Array.Clear(paths, pathCount, prevPathCount - pathCount)
      }

      slice.Valid = true
      slice.ArenaGeneration = currentArenaGeneration
      slice.Key = key
      slice.ChunkCount = chunkCount
      slice.DrawRefCount = drawCount
      slice.TransformCount = tCount
      slice.RectClipCount = rcCount
      slice.SolidCount = sCount
      slice.RoundedCount = rCount
      slice.BorderCount = bCount
      slice.ShadowCount = shCount
      slice.UnderlineCount = uCount
      slice.ImageCount = imgCount
      slice.TextCount = txtCount
      slice.PathCount = pathCount
      slice.VisibleSlotCount = paintCache.CopyActiveVisibleRange(
        start.ActiveVisibleStart, start.DrawStart, ref slice.VisibleSlots)
      slice.VisibleDelta = visibleDelta
      slice.EmittedDelta = emittedDelta
      slice.SkippedDelta = skippedDelta
      slice.ClipDelta = clipDelta
      slice.ScrollDelta = scrollDelta
      slice.TextDrawCount = txtCount
    }

  private func ValidateResources(
    slice VulkanSubtreeSlice,
    parentPathClipChainId int32,
    textScene VulkanTextScene?,
    imageScene VulkanImageScene?) bool {
      for i in 0 ... slice.ImageCount {
        guard let scene = imageScene else { return false }
        let cached = slice.Images[i]
        if !scene.TryRetain(cached) { return false }
        textScene?.TouchColorAtlasImage(cached.ImageId)
      }
      for i in 0 ... slice.TextCount {
        guard let scene = textScene else { return false }
        let segRef = slice.Texts[i]
        guard let segment = segRef.Segment else { return false }
        if segment.ClipChainId != parentPathClipChainId { return false }
        if !VulkanRetainedTextValidation.ValidReferenceStorage(segRef, segment) { return false }
        for runIndex in 0 ... segment.RunCount {
          let run = segment.Runs[runIndex]
          if run.ByteRangeEnd == 0uL
            || !scene.TryValidateActiveAtlasRange(run.AtlasId, run.ByteRangeEnd, run.AtlasSlotHint) {
            return false
          }
        }
      }
      for i in 0 ... slice.PathCount {
        let val = slice.Paths[i]
        guard let encoding = val.Encoding else { return false }
        if encoding.WordCount <= 0 || encoding.GeometryRevision != val.GeometryRevision { return false }
      }
      return true
    }

  private func EncodeTransform(value int32, startTransform int32, parentTransform int32) int32 ->
    if value == parentTransform { ParentTransformSentinel } else if value < 0 { -1 } else { value - startTransform }

  private func EncodeRectClip(value int32, startRectClip int32, parentRectClip int32) int32 ->
    if value == parentRectClip { ParentRectClipSentinel } else if value < 0 { -1 } else { value - startRectClip }

  private func RebaseTransform(value int32, baseTransform int32, parentTransform int32) int32 ->
    if value == ParentTransformSentinel { parentTransform } else if value < 0 { -1 } else { baseTransform + value }

  private func RebaseRectClip(value int32, baseClip int32, parentClip int32) int32 ->
    if value == ParentRectClipSentinel { parentClip } else if value < 0 { -1 } else { baseClip + value }
}
