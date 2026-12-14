package Goo

import System
import System.Runtime.CompilerServices

internal struct ArenaSlice {
  internal var Start int32
  internal var Count int32
}

internal struct ArenaCaptureOrigin {
  internal var StartTransform int32
  internal var StartRectClip int32
  internal var StartClipMask int32
  internal var StartClipChain int32
  internal var ParentTransformIndex int32
  internal var ParentRectClipIndex int32
  internal var ParentPathClipChainId int32
}

private struct ArenaList[T any] {
  internal var Items []T
  internal var Count int32

  internal func Initialize(capacity int32) {
    Items = capacity > 0 ? [capacity]T : Array.Empty[T]()
    Count = 0
  }

  internal func Append(value T) int32 {
    if Count >= Items.Length {
      Items = GrowArray(Items, Count, Count + 1, 8)
    }
    let index = Count
    Items[index] = value
    Count = index + 1
    return index
  }

  internal func Reserve(additional int32) int32 {
    let required = Count + additional
    if required > Items.Length {
      Items = GrowArray(Items, Count, required, 8)
    }
    let start = Count
    Count = required
    return start
  }

  internal func AllocatedBytes() int64 -> int64(Items.Length) * int64(Unsafe.SizeOf[T]())
}

internal sealed class VulkanSceneRecordArena {
  internal const ParentTransformSentinel int32 = -2
  internal const ParentRectClipSentinel int32 = -2
  internal const ParentClipChainSentinel int32 = -2

  private var drawRefs ArenaList[DrawRef]
  private var solids ArenaList[SolidBoxRecord]
  private var roundeds ArenaList[RoundedBoxRecord]
  private var borders ArenaList[PerEdgeBorderRecord]
  private var stops ArenaList[GradientStopRecord]
  private var linears ArenaList[LinearGradientRecord]
  private var radials ArenaList[RadialGradientRecord]
  private var images ArenaList[CachedImageRefRecord]
  private var texts ArenaList[CachedTextSegmentRefRecord]
  private var paths ArenaList[AnalyticPathBandRecord]
  private var transforms ArenaList[TransformRecord]
  private var rectClips ArenaList[RectClipRecord]
  private var clipMasks ArenaList[ClipMaskRecord]
  private var clipChains ArenaList[ClipChainRecord]
  private var shadows ArenaList[ShadowRecord]
  private var underlines ArenaList[UnderlineRecord]
  private var backdropBlurs ArenaList[BackdropBlurRecord]

  internal init(capacity int32 = 8) {
    let cap = Math.Max(8, capacity)
    drawRefs.Initialize(cap)
    solids.Initialize(cap)
    roundeds.Initialize(cap)
    borders.Initialize(0)
    stops.Initialize(0)
    linears.Initialize(0)
    radials.Initialize(0)
    images.Initialize(0)
    texts.Initialize(0)
    paths.Initialize(0)
    transforms.Initialize(cap)
    rectClips.Initialize(0)
    clipMasks.Initialize(0)
    clipChains.Initialize(0)
    shadows.Initialize(0)
    underlines.Initialize(0)
    backdropBlurs.Initialize(0)
  }

  internal prop DrawRefCount int32 { get -> drawRefs.Count }

  internal prop AllocatedBytes int64 {
    get -> drawRefs.AllocatedBytes()
      + solids.AllocatedBytes()
      + roundeds.AllocatedBytes()
      + borders.AllocatedBytes()
      + stops.AllocatedBytes()
      + linears.AllocatedBytes()
      + radials.AllocatedBytes()
      + images.AllocatedBytes()
      + texts.AllocatedBytes()
      + paths.AllocatedBytes()
      + transforms.AllocatedBytes()
      + rectClips.AllocatedBytes()
      + clipMasks.AllocatedBytes()
      + clipChains.AllocatedBytes()
      + shadows.AllocatedBytes()
      + underlines.AllocatedBytes()
      + backdropBlurs.AllocatedBytes()
  }

  internal func CaptureTransforms(frame SceneFrame, start int32, count int32, parentTransform int32) ArenaSlice {
    if count <= 0 { return ArenaSlice{} }
    let dst = transforms.Reserve(count)
    for i in 0 ... count {
      var val = frame.Transforms[start + i]
      val.ParentIndex = EncodeTransform(val.ParentIndex, start, parentTransform)
      transforms.Items[dst + i] = val
    }
    return ArenaSlice{ Start: dst, Count: count }
  }

  internal func CaptureClipMasks(frame SceneFrame, start int32, count int32,
    startTransform int32, parentTransform int32) ArenaSlice {
    if count <= 0 { return ArenaSlice{} }
    let dst = clipMasks.Reserve(count)
    for i in 0 ... count {
      var val = frame.ClipMasks[start + i]
      val.TransformIndex = EncodeTransform(val.TransformIndex, startTransform, parentTransform)
      clipMasks.Items[dst + i] = val
    }
    return ArenaSlice{ Start: dst, Count: count }
  }

  internal func CaptureClipChains(frame SceneFrame, start int32, count int32,
    startMask int32, startChain int32, parentChain int32) ArenaSlice {
    if count <= 0 { return ArenaSlice{} }
    let dst = clipChains.Reserve(count)
    for i in 0 ... count {
      var val = frame.ClipChains[start + i]
      val.ParentIndex = EncodeClipChain(val.ParentIndex, startChain, parentChain)
      if val.MaskIndex >= 0 { val.MaskIndex -= startMask }
      clipChains.Items[dst + i] = val
    }
    return ArenaSlice{ Start: dst, Count: count }
  }

  internal func CaptureDraws(frame SceneFrame, start int32, count int32,
    origin ArenaCaptureOrigin, includeTransformDraws bool) ArenaSlice {
    if count <= 0 { return ArenaSlice{} }
    let sliceStart = drawRefs.Count
    for i in 0 ... count {
      var val = frame.DrawRefs[start + i]
      if val.Kind == SceneDrawKind.Transform && !includeTransformDraws { continue }
      if !includeTransformDraws {
        val.ClipChainId = EncodeClipChain(val.ClipChainId, origin.StartClipChain, origin.ParentPathClipChainId)
      }
      val.Index = AppendCapturedRecord(frame, val.Kind, val.Index, origin)
      if val.Index < 0 { continue }
      let _ = drawRefs.Append(val)
    }
    return ArenaSlice{ Start: sliceStart, Count: drawRefs.Count - sliceStart }
  }

  internal func TryOverwriteNodeSlices(
    frame SceneFrame,
    origin ArenaCaptureOrigin,
    preStart int32,
    preTotal int32,
    tCount int32,
    mCount int32,
    cCount int32,
    postStart int32,
    postTotal int32,
    transformSlice ArenaSlice,
    clipMaskSlice ArenaSlice,
    clipChainSlice ArenaSlice,
    preDraws ArenaSlice,
    postDraws ArenaSlice) bool {
      if tCount != transformSlice.Count || mCount != clipMaskSlice.Count || cCount != clipChainSlice.Count {
        return false
      }
      if !CanOverwriteDraws(frame, preStart, preTotal, preDraws)
        || !CanOverwriteDraws(frame, postStart, postTotal, postDraws) {
          return false
        }
      for i in 0 ... tCount {
        var val = frame.Transforms[origin.StartTransform + i]
        val.ParentIndex = EncodeTransform(val.ParentIndex, origin.StartTransform, origin.ParentTransformIndex)
        transforms.Items[transformSlice.Start + i] = val
      }
      for i in 0 ... mCount {
        var val = frame.ClipMasks[origin.StartClipMask + i]
        val.TransformIndex = EncodeTransform(val.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        clipMasks.Items[clipMaskSlice.Start + i] = val
      }
      for i in 0 ... cCount {
        var val = frame.ClipChains[origin.StartClipChain + i]
        val.ParentIndex = EncodeClipChain(val.ParentIndex, origin.StartClipChain, origin.ParentPathClipChainId)
        if val.MaskIndex >= 0 { val.MaskIndex -= origin.StartClipMask }
        clipChains.Items[clipChainSlice.Start + i] = val
      }
      OverwriteDraws(frame, preStart, preTotal, origin, preDraws)
      OverwriteDraws(frame, postStart, postTotal, origin, postDraws)
      return true
    }

  internal func ReleaseDraws(slice ArenaSlice) {
    for i in 0 ... slice.Count {
      let draw = drawRefs.Items[slice.Start + i]
      if draw.Kind == SceneDrawKind.CachedTextSegment {
        texts.Items[draw.Index] = CachedTextSegmentRefRecord{}
      } else if draw.Kind == SceneDrawKind.AnalyticPathBand {
        paths.Items[draw.Index] = AnalyticPathBandRecord{}
      }
    }
  }

  internal func ReleaseClipMasks(slice ArenaSlice) {
    if slice.Count > 0 {
      Array.Clear(clipMasks.Items, slice.Start, slice.Count)
    }
  }

  internal func ValidateClipMasks(slice ArenaSlice) bool {
    for i in 0 ... slice.Count {
      let mask = clipMasks.Items[slice.Start + i]
      if !mask.IsAnalytic {
        guard let encoding = mask.Encoding else { return false }
        if encoding.WordCount == 0 || encoding.GeometryRevision != mask.GeometryRevision { return false }
      }
    }
    return true
  }

  internal func ValidateDraws(
    slice ArenaSlice,
    baseClipChain int32,
    parentPathClipChainId int32,
    rebaseClipChain bool,
    textScene VulkanTextScene?,
    imageScene ImageScene?,
    out isTextInvalidation bool) bool {
      isTextInvalidation = false
      for i in 0 ... slice.Count {
        let draw = drawRefs.Items[slice.Start + i]
        if draw.Kind == SceneDrawKind.CachedImage {
          guard let scene = imageScene else { return false }
          let cached = images.Items[draw.Index]
          if !scene.TryRetain(cached) && textScene?.LookupBitmap(cached.ImageId) == nil { return false }
          textScene?.TouchColorAtlasImage(cached.ImageId)
        } else if draw.Kind == SceneDrawKind.AnalyticPathBand {
          let value = paths.Items[draw.Index]
          guard let encoding = value.Encoding else { return false }
          if encoding.WordCount <= 0 || encoding.GeometryRevision != value.GeometryRevision { return false }
        } else if draw.Kind == SceneDrawKind.CachedTextSegment {
          guard let scene = textScene else {
            isTextInvalidation = true
            return false
          }
          let segRef = texts.Items[draw.Index]
          guard let segment = segRef.Segment else {
            isTextInvalidation = true
            return false
          }
          let expectedChain = rebaseClipChain
            ? RebaseClipChain(draw.ClipChainId, baseClipChain, parentPathClipChainId)
            : parentPathClipChainId
          if segment.ClipChainId != expectedChain { return false }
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

  internal func ReplayTransforms(frame SceneFrame, slice ArenaSlice,
    baseTransform int32, parentTransform int32) {
    for i in 0 ... slice.Count {
      var tr = transforms.Items[slice.Start + i]
      tr.ParentIndex = RebaseTransform(tr.ParentIndex, baseTransform, parentTransform)
      let _ = frame.AddTransform(tr)
    }
  }

  internal func ReplayClipMasks(frame SceneFrame, slice ArenaSlice,
    baseTransform int32, parentTransform int32) {
    for i in 0 ... slice.Count {
      var mask = clipMasks.Items[slice.Start + i]
      if !mask.IsAnalytic {
        if let encoding = mask.Encoding {
          mask.AtlasWordOffset = frame.GetOrAddPath(encoding)
        }
      }
      mask.TransformIndex = RebaseTransform(mask.TransformIndex, baseTransform, parentTransform)
      let _ = frame.AddClipMask(mask)
    }
  }

  internal func ReplayClipChains(frame SceneFrame, slice ArenaSlice,
    baseClipMask int32, baseClipChain int32, parentPathClipChainId int32) {
    for i in 0 ... slice.Count {
      var chain = clipChains.Items[slice.Start + i]
      chain.ParentIndex = RebaseClipChain(chain.ParentIndex, baseClipChain, parentPathClipChainId)
      if chain.MaskIndex >= 0 { chain.MaskIndex = baseClipMask + chain.MaskIndex }
      let _ = frame.AddClipChain(chain)
    }
  }

  internal func ReplayDraws(
    frame SceneFrame,
    drawStart int32,
    drawCount int32,
    baseTransform int32,
    baseRectClip int32,
    baseClipChain int32,
    parentTransform int32,
    parentRectClip int32,
    parentClipChain int32,
    inlineTransformMode bool) {
      var prevChain = frame.ActiveClipChainId
      for i in 0 ... drawCount {
        let draw = drawRefs.Items[drawStart + i]
        if !inlineTransformMode {
          let rebasedChain = RebaseClipChain(draw.ClipChainId, baseClipChain, parentClipChain)
          if rebasedChain != prevChain {
            frame.SetActiveClipChain(rebasedChain)
            prevChain = rebasedChain
          }
        }
        switch draw.Kind {
          case SceneDrawKind.Transform {
            var val = transforms.Items[draw.Index]
            val.ParentIndex = RebaseTransform(val.ParentIndex, baseTransform, parentTransform)
            let added = frame.AddTransform(val)
            frame.SetActiveTransform(added)
          }
          case SceneDrawKind.SolidBox {
            var val = solids.Items[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransform)
            let _ = frame.AddSolidBox(val)
          }
          case SceneDrawKind.RoundedBox {
            var val = roundeds.Items[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransform)
            let _ = frame.AddRoundedBox(val)
          }
          case SceneDrawKind.PerEdgeBorder {
            var val = borders.Items[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransform)
            let _ = frame.AddPerEdgeBorder(val)
          }
          case SceneDrawKind.LinearGradient {
            var val = linears.Items[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransform)
            val.StopStart = ReplayGradientStops(frame, val.StopStart, val.StopCount)
            let _ = frame.AddLinearGradient(val)
          }
          case SceneDrawKind.RadialGradient {
            var val = radials.Items[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransform)
            val.StopStart = ReplayGradientStops(frame, val.StopStart, val.StopCount)
            let _ = frame.AddRadialGradient(val)
          }
          case SceneDrawKind.CachedImage {
            var val = images.Items[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransform)
            let _ = frame.AddCachedImage(val)
          }
          case SceneDrawKind.CachedTextSegment {
            var val = texts.Items[draw.Index]
            let rebasedTr = RebaseTransform(val.TransformIndex, baseTransform, parentTransform)
            if inlineTransformMode { frame.SetActiveTransform(rebasedTr) }
            val.TransformIndex = rebasedTr
            let _ = frame.AddCachedTextSegment(val)
          }
          case SceneDrawKind.AnalyticPathBand {
            var val = paths.Items[draw.Index]
            if let encoding = val.Encoding { val.AtlasWordOffset = frame.GetOrAddPath(encoding) }
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransform)
            let _ = frame.AddAnalyticPathBand(val)
          }
          case SceneDrawKind.RectClipBegin {
            var val = rectClips.Items[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransform)
            val.ParentIndex = RebaseRectClip(val.ParentIndex, baseRectClip, parentRectClip)
            let _ = frame.AddRectClipBegin(val)
          }
          case SceneDrawKind.RectClipEnd {
            var val = rectClips.Items[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransform)
            val.ParentIndex = RebaseRectClip(val.ParentIndex, baseRectClip, parentRectClip)
            let _ = frame.AddRectClipEnd(val)
          }
          case SceneDrawKind.Shadow {
            var val = shadows.Items[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransform)
            let _ = frame.AddShadow(val)
          }
          case SceneDrawKind.Underline {
            var val = underlines.Items[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransform)
            let _ = frame.AddUnderline(val)
          }
          case SceneDrawKind.BackdropBlur {
            var val = backdropBlurs.Items[draw.Index]
            val.TransformIndex = RebaseTransform(val.TransformIndex, baseTransform, parentTransform)
            let _ = frame.AddBackdropBlur(val)
          }
          case _ { }
        }
      }
      if !inlineTransformMode && prevChain != parentClipChain {
        frame.SetActiveClipChain(parentClipChain)
      }
    }

  internal func CopyTransformsTo(dst VulkanSceneRecordArena, slice ArenaSlice) ArenaSlice {
    if slice.Count <= 0 { return ArenaSlice{} }
    let dstStart = dst.transforms.Reserve(slice.Count)
    Array.Copy(transforms.Items, slice.Start, dst.transforms.Items, dstStart, slice.Count)
    return ArenaSlice{ Start: dstStart, Count: slice.Count }
  }

  internal func CopyClipMasksTo(dst VulkanSceneRecordArena, slice ArenaSlice) ArenaSlice {
    if slice.Count <= 0 { return ArenaSlice{} }
    let dstStart = dst.clipMasks.Reserve(slice.Count)
    Array.Copy(clipMasks.Items, slice.Start, dst.clipMasks.Items, dstStart, slice.Count)
    return ArenaSlice{ Start: dstStart, Count: slice.Count }
  }

  internal func CopyClipChainsTo(dst VulkanSceneRecordArena, slice ArenaSlice) ArenaSlice {
    if slice.Count <= 0 { return ArenaSlice{} }
    let dstStart = dst.clipChains.Reserve(slice.Count)
    Array.Copy(clipChains.Items, slice.Start, dst.clipChains.Items, dstStart, slice.Count)
    return ArenaSlice{ Start: dstStart, Count: slice.Count }
  }

  internal func CopyDrawsTo(dst VulkanSceneRecordArena, slice ArenaSlice) ArenaSlice {
    if slice.Count <= 0 { return ArenaSlice{} }
    let dstStart = dst.drawRefs.Reserve(slice.Count)
    for i in 0 ... slice.Count {
      var draw = drawRefs.Items[slice.Start + i]
      switch draw.Kind {
        case SceneDrawKind.Transform { draw.Index = dst.transforms.Append(transforms.Items[draw.Index]) }
        case SceneDrawKind.SolidBox { draw.Index = dst.solids.Append(solids.Items[draw.Index]) }
        case SceneDrawKind.RoundedBox { draw.Index = dst.roundeds.Append(roundeds.Items[draw.Index]) }
        case SceneDrawKind.PerEdgeBorder { draw.Index = dst.borders.Append(borders.Items[draw.Index]) }
        case SceneDrawKind.LinearGradient {
          var val = linears.Items[draw.Index]
          val.StopStart = CopyStopsTo(dst, val.StopStart, val.StopCount)
          draw.Index = dst.linears.Append(val)
        }
        case SceneDrawKind.RadialGradient {
          var val = radials.Items[draw.Index]
          val.StopStart = CopyStopsTo(dst, val.StopStart, val.StopCount)
          draw.Index = dst.radials.Append(val)
        }
        case SceneDrawKind.CachedImage { draw.Index = dst.images.Append(images.Items[draw.Index]) }
        case SceneDrawKind.CachedTextSegment { draw.Index = dst.texts.Append(texts.Items[draw.Index]) }
        case SceneDrawKind.AnalyticPathBand { draw.Index = dst.paths.Append(paths.Items[draw.Index]) }
        case SceneDrawKind.RectClipBegin, SceneDrawKind.RectClipEnd {
          draw.Index = dst.rectClips.Append(rectClips.Items[draw.Index])
        }
        case SceneDrawKind.Shadow { draw.Index = dst.shadows.Append(shadows.Items[draw.Index]) }
        case SceneDrawKind.Underline { draw.Index = dst.underlines.Append(underlines.Items[draw.Index]) }
        case SceneDrawKind.BackdropBlur { draw.Index = dst.backdropBlurs.Append(backdropBlurs.Items[draw.Index]) }
        case _ { }
      }
      dst.drawRefs.Items[dstStart + i] = draw
    }
    return ArenaSlice{ Start: dstStart, Count: slice.Count }
  }

  private func CopyStopsTo(dst VulkanSceneRecordArena, start int32, count int32) int32 {
    if count <= 0 { return 0 }
    let dstStart = dst.stops.Reserve(count)
    Array.Copy(stops.Items, start, dst.stops.Items, dstStart, count)
    return dstStart
  }

  private func ReplayGradientStops(frame SceneFrame, start int32, count int32) int32 {
    let dstStart = frame.GradientStopCount
    for s in 0 ... count {
      let _ = frame.AddGradientStop(stops.Items[start + s])
    }
    return dstStart
  }

  private func CaptureGradientStops(frame SceneFrame, start int32, count int32) int32 {
    if count <= 0 { return 0 }
    let dst = stops.Reserve(count)
    Array.Copy(frame.GradientStops, start, stops.Items, dst, count)
    return dst
  }

  private func CanOverwriteDraws(frame SceneFrame, start int32, count int32, slice ArenaSlice) bool {
    var matched int32 = 0
    for i in 0 ... count {
      let val = frame.DrawRefs[start + i]
      if val.Kind == SceneDrawKind.Transform { continue }
      if val.Kind == SceneDrawKind.LayerBegin || val.Kind == SceneDrawKind.LayerEnd
        || val.Kind == SceneDrawKind.GeneratorEffect {
          return false
        }
      if matched >= slice.Count { return false }
      let existing = drawRefs.Items[slice.Start + matched]
      if val.Kind != existing.Kind { return false }
      if val.Kind == SceneDrawKind.LinearGradient
        && frame.LinearGradients[val.Index].StopCount != linears.Items[existing.Index].StopCount {
          return false
        }
      if val.Kind == SceneDrawKind.RadialGradient
        && frame.RadialGradients[val.Index].StopCount != radials.Items[existing.Index].StopCount {
          return false
        }
      matched++
    }
    return matched == slice.Count
  }

  private func OverwriteDraws(frame SceneFrame, start int32, count int32,
    origin ArenaCaptureOrigin, slice ArenaSlice) {
    var dstOffset int32 = 0
    for i in 0 ... count {
      var val = frame.DrawRefs[start + i]
      if val.Kind == SceneDrawKind.Transform { continue }
      let slotPos = slice.Start + dstOffset
      let recIndex = drawRefs.Items[slotPos].Index
      val.ClipChainId = EncodeClipChain(val.ClipChainId, origin.StartClipChain, origin.ParentPathClipChainId)
      WriteCapturedRecord(frame, val.Kind, val.Index, recIndex, origin)
      val.Index = recIndex
      drawRefs.Items[slotPos] = val
      dstOffset++
    }
  }

  private func AppendCapturedRecord(frame SceneFrame, kind SceneDrawKind, srcIndex int32,
    origin ArenaCaptureOrigin) int32 {
    switch kind {
      case SceneDrawKind.Transform {
        var r = frame.Transforms[srcIndex]
        r.ParentIndex = EncodeTransform(r.ParentIndex, origin.StartTransform, origin.ParentTransformIndex)
        return transforms.Append(r)
      }
      case SceneDrawKind.SolidBox {
        var r = frame.SolidBoxes[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        return solids.Append(r)
      }
      case SceneDrawKind.RoundedBox {
        var r = frame.RoundedBoxes[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        return roundeds.Append(r)
      }
      case SceneDrawKind.PerEdgeBorder {
        var r = frame.PerEdgeBorders[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        return borders.Append(r)
      }
      case SceneDrawKind.LinearGradient {
        var r = frame.LinearGradients[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        r.StopStart = CaptureGradientStops(frame, r.StopStart, r.StopCount)
        return linears.Append(r)
      }
      case SceneDrawKind.RadialGradient {
        var r = frame.RadialGradients[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        r.StopStart = CaptureGradientStops(frame, r.StopStart, r.StopCount)
        return radials.Append(r)
      }
      case SceneDrawKind.CachedImage {
        var r = frame.CachedImages[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        return images.Append(r)
      }
      case SceneDrawKind.CachedTextSegment {
        var r = frame.CachedTextSegments[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        return texts.Append(r)
      }
      case SceneDrawKind.AnalyticPathBand {
        var r = frame.AnalyticPathBands[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        return paths.Append(r)
      }
      case SceneDrawKind.RectClipBegin, SceneDrawKind.RectClipEnd {
        var r = frame.RectClips[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        r.ParentIndex = EncodeRectClip(r.ParentIndex, origin.StartRectClip, origin.ParentRectClipIndex)
        return rectClips.Append(r)
      }
      case SceneDrawKind.Shadow {
        var r = frame.Shadows[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        return shadows.Append(r)
      }
      case SceneDrawKind.Underline {
        var r = frame.Underlines[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        return underlines.Append(r)
      }
      case SceneDrawKind.BackdropBlur {
        var r = frame.BackdropBlurs[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        return backdropBlurs.Append(r)
      }
      case _ { return -1 }
    }
  }

  private func WriteCapturedRecord(frame SceneFrame, kind SceneDrawKind, srcIndex int32, dstIndex int32,
    origin ArenaCaptureOrigin) {
    switch kind {
      case SceneDrawKind.SolidBox {
        var r = frame.SolidBoxes[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        solids.Items[dstIndex] = r
      }
      case SceneDrawKind.RoundedBox {
        var r = frame.RoundedBoxes[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        roundeds.Items[dstIndex] = r
      }
      case SceneDrawKind.PerEdgeBorder {
        var r = frame.PerEdgeBorders[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        borders.Items[dstIndex] = r
      }
      case SceneDrawKind.LinearGradient {
        var r = frame.LinearGradients[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        let dstStop = linears.Items[dstIndex].StopStart
        if r.StopCount > 0 { Array.Copy(frame.GradientStops, r.StopStart, stops.Items, dstStop, r.StopCount) }
        r.StopStart = dstStop
        linears.Items[dstIndex] = r
      }
      case SceneDrawKind.RadialGradient {
        var r = frame.RadialGradients[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        let dstStop = radials.Items[dstIndex].StopStart
        if r.StopCount > 0 { Array.Copy(frame.GradientStops, r.StopStart, stops.Items, dstStop, r.StopCount) }
        r.StopStart = dstStop
        radials.Items[dstIndex] = r
      }
      case SceneDrawKind.CachedImage {
        var r = frame.CachedImages[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        images.Items[dstIndex] = r
      }
      case SceneDrawKind.CachedTextSegment {
        var r = frame.CachedTextSegments[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        texts.Items[dstIndex] = r
      }
      case SceneDrawKind.AnalyticPathBand {
        var r = frame.AnalyticPathBands[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        paths.Items[dstIndex] = r
      }
      case SceneDrawKind.RectClipBegin, SceneDrawKind.RectClipEnd {
        var r = frame.RectClips[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        r.ParentIndex = EncodeRectClip(r.ParentIndex, origin.StartRectClip, origin.ParentRectClipIndex)
        rectClips.Items[dstIndex] = r
      }
      case SceneDrawKind.Shadow {
        var r = frame.Shadows[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        shadows.Items[dstIndex] = r
      }
      case SceneDrawKind.Underline {
        var r = frame.Underlines[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        underlines.Items[dstIndex] = r
      }
      case SceneDrawKind.BackdropBlur {
        var r = frame.BackdropBlurs[srcIndex]
        r.TransformIndex = EncodeTransform(r.TransformIndex, origin.StartTransform, origin.ParentTransformIndex)
        backdropBlurs.Items[dstIndex] = r
      }
      case _ { }
    }
  }

  shared {
    internal func RebaseTransform(value int32, baseTransform int32, parentTransform int32) int32 ->
      if value == ParentTransformSentinel { parentTransform } else if value < 0 { -1 } else { baseTransform + value }

    internal func RebaseRectClip(value int32, baseClip int32, parentClip int32) int32 ->
      if value == ParentRectClipSentinel { parentClip } else if value < 0 { -1 } else { baseClip + value }

    internal func RebaseClipChain(value int32, baseChain int32, parentChain int32) int32 ->
      if value == ParentClipChainSentinel { parentChain } else if value < 0 { 0 } else { baseChain + value }

    internal func EncodeTransform(value int32, startTransform int32, parentTransform int32) int32 ->
      if value == parentTransform { ParentTransformSentinel } else if value < 0 { -1 } else { value - startTransform }

    internal func EncodeRectClip(value int32, startRectClip int32, parentRectClip int32) int32 ->
      if value == parentRectClip { ParentRectClipSentinel } else if value < 0 { -1 } else { value - startRectClip }

    internal func EncodeClipChain(value int32, startClipChain int32, parentClipChain int32) int32 ->
      if value == parentClipChain { ParentClipChainSentinel } else if value <= 0 { -1 } else { value - startClipChain }
  }
}
