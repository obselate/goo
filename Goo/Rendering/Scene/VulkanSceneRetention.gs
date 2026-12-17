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
  private let labels []string = []string{
    "opacity", "blend-mode", "shader-effect", "backdrop-blur", "rounded-corner", "rounded-backdrop",
  }

  internal func Format(reasons VulkanLayerPromotionReasons) string {
    let bits = int32(reasons)
    if bits == 0 { return "" }
    let sb = StringBuilder(32)
    for i in 0 ... labels.Length {
      if (bits & (1 << i)) == 0 { continue }
      if sb.Length > 0 { sb.Append(',') }
      sb.Append(labels[i])
    }
    return sb.ToString()
  }
}

internal data struct NodePaintPendingDamage(
  OldBounds ConservativeBounds, NewBounds ConservativeBounds, FirstDraw int32)

internal struct NodeDamageState {
  internal var Active bool
  internal var Bounds ConservativeBounds
  internal var Signature uint64
  internal var FirstDraw int32
}

internal data struct ArenaSlice(Start int32 = 0, Count int32 = 0)

internal data struct ArenaCaptureOrigin(
  SlotIndex int32 = 0, StartDraw int32 = 0, StartTransform int32 = 0,
  StartRectClip int32 = 0, StartClipMask int32 = 0, StartClipChain int32 = 0)

internal data struct SceneSubNodeSlices(
  PreDraws ArenaSlice = default(ArenaSlice), PostDraws ArenaSlice = default(ArenaSlice),
  Transforms ArenaSlice = default(ArenaSlice), ClipMasks ArenaSlice = default(ArenaSlice),
  ClipChains ArenaSlice = default(ArenaSlice))

private data struct SceneSubArenaDraw(Kind SceneDrawKind, Index int32, ClipChain int32, Tr int32)

internal struct SceneSubNodeEntry {
  shared {
    internal const FAlloc uint8 = uint8(1)
    internal const FSelf uint8 = uint8(2)
    internal const FSlice uint8 = uint8(4)
    internal const FVis uint8 = uint8(8)
    internal const FText uint8 = uint8(16)
    internal const FAxis uint8 = uint8(32)
    internal const FRoundOv uint8 = uint8(64)
  }

  internal var Flags uint8
  internal var LayerReasonsBits uint8
  internal var SceneId int32
  internal var SceneToken uint64
  internal var OwnerId uint64
  internal var MountGeneration uint64
  internal var LastSeenStamp uint64
  internal var VisitDamage NodeDamageState
  internal var CompositeDamage NodeDamageState
  internal var VisitPreTransformSig uint64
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
  internal var Slices SceneSubNodeSlices

  internal func Has(bit uint8) bool -> (Flags & bit) != uint8(0)
}

internal struct SceneSubSliceCounters {
  internal var Visible int32
  internal var Emitted int32
  internal var Skipped int32
  internal var Clips int32
  internal var Scrolls int32
}

internal data struct SubtreeSliceCaptureStart(
  ChunkStart int32, DrawStart int32, TransformStart int32, RectClipStart int32,
  GuardSum int32, ActiveVisibleStart int32, Counters SceneSubSliceCounters)

private data struct SceneSubVisibleSlot(
  SlotIndex int32, MountGeneration uint64, DrawOffset int32,
  CaptureBounds ConservativeBounds, PreTransformSig uint64)

private data struct SceneSubSliceChunk(
  OwnerId uint64, Bounds ConservativeBounds, DrawOffset int32,
  DrawCount int32, ContentKey uint64, TransformIndex int32)

private sealed class SceneSubSubtreeSlice {
  internal var Valid bool
  internal var MountGeneration uint64
  internal var PaintVersion uint64
  internal var KeyHash uint64
  internal var Chunks SceneSubBuf[SceneSubSliceChunk]
  internal var Draws ArenaSlice
  internal var TransformCount int32
  internal var VisibleSlots SceneSubBuf[SceneSubVisibleSlot]
  internal var Deltas SceneSubSliceCounters
  internal var TextDrawCount int32
  internal var CapTX float32
  internal var CapTY float32
  internal var LastTX float32
  internal var LastTY float32
  internal var LastTrKey uint64
  internal var PrevWorldB ConservativeBounds
  internal var PrevFirstDraw int32
}

private sealed class SceneSubRecordArena {
  private const ParentSentinel int32 = -2
  private var dr SceneSubBuf[SceneSubArenaDraw]
  private var sol SceneSubBuf[SolidBoxRecord]
  private var rnd SceneSubBuf[RoundedBoxRecord]
  private var brd SceneSubBuf[PerEdgeBorderRecord]
  private var stp SceneSubBuf[GradientStopRecord]
  private var lin SceneSubBuf[LinearGradientRecord]
  private var rad SceneSubBuf[RadialGradientRecord]
  private var img SceneSubBuf[CachedImageRefRecord]
  private var txt SceneSubBuf[CachedTextSegmentRefRecord]
  private var pth SceneSubBuf[AnalyticPathBandRecord]
  private var trs SceneSubBuf[TransformRecord]
  private var rcs SceneSubBuf[RectClipRecord]
  private var cms SceneSubBuf[ClipMaskRecord]
  private var ccs SceneSubBuf[ClipChainRecord]
  private var shd SceneSubBuf[ShadowRecord]
  private var und SceneSubBuf[UnderlineRecord]

  internal init(capacity int32 = 8) {
    let cap = Math.Max(8, capacity)
    dr.Init(cap)
    sol.Init(cap)
    rnd.Init(cap)
    trs.Init(cap)
  }

  internal prop AllocatedBytes int64 {
    get -> dr.AllocatedBytes() + sol.AllocatedBytes() + rnd.AllocatedBytes() + brd.AllocatedBytes()
      + stp.AllocatedBytes() + lin.AllocatedBytes() + rad.AllocatedBytes() + img.AllocatedBytes()
      + txt.AllocatedBytes() + pth.AllocatedBytes() + trs.AllocatedBytes() + rcs.AllocatedBytes()
      + cms.AllocatedBytes() + ccs.AllocatedBytes() + shd.AllocatedBytes() + und.AllocatedBytes()
  }

  internal func NeedsCompaction(liveDraws int64) bool ->
    AllocatedBytes > 524288L && int64(dr.Count) > Math.Max(64L, liveDraws * 2L)

  internal func Clear() {
    if txt.Count > 0 { Array.Clear(txt.Items, 0, txt.Count) }
    if pth.Count > 0 { Array.Clear(pth.Items, 0, pth.Count) }
    if cms.Count > 0 { Array.Clear(cms.Items, 0, cms.Count) }
    dr.Count = 0
    sol.Count = 0
    rnd.Count = 0
    brd.Count = 0
    stp.Count = 0
    lin.Count = 0
    rad.Count = 0
    img.Count = 0
    txt.Count = 0
    pth.Count = 0
    trs.Count = 0
    rcs.Count = 0
    cms.Count = 0
    ccs.Count = 0
    shd.Count = 0
    und.Count = 0
  }

  private func CopyRange[T any](ref b SceneSubBuf[T], src []T, s int32, c int32) ArenaSlice {
    if c <= 0 { return ArenaSlice{} }
    let d = b.Reserve(c)
    Array.Copy(src, s, b.Items, d, c)
    return ArenaSlice(d, c)
  }

  internal func CanOverwriteDraws(
    f SceneFrame, start int32, count int32, slice ArenaSlice, includeT bool = false) bool {
    var k = 0
    for i in start ... start + count {
      let v = f.DrawRefs[i]
      if v.Kind == SceneDrawKind.Transform && !includeT { continue }
      if k >= slice.Count { return false }
      let d = dr.Items[slice.Start + k]
      if d.Kind != v.Kind { return false }
      if v.Kind == SceneDrawKind.LinearGradient && f.LinearGradients[v.Index].StopCount != lin.Items[d.Index].StopCount {
        return false
      }
      if v.Kind == SceneDrawKind.RadialGradient && f.RadialGradients[v.Index].StopCount != rad.Items[d.Index].StopCount {
        return false
      }
      k++
    }
    return k == slice.Count
  }

  internal func OverwriteDraws(f SceneFrame, start int32, count int32, o ArenaCaptureOrigin,
    ctx SceneSubCtx, slice ArenaSlice, includeT bool = false) {
    var k = 0
    for i in start ... start + count {
      let v = f.DrawRefs[i]
      if v.Kind == SceneDrawKind.Transform && !includeT { continue }
      let di = dr.Items[slice.Start + k].Index
      let si = v.Index
      var r = -1
      switch v.Kind {
        case SceneDrawKind.Transform {
          var trRec = f.Transforms[si]
          trRec.ParentIndex = Encode(trRec.ParentIndex, o.StartTransform, ctx.Tr)
          trs.Items[di] = trRec
        }
        case SceneDrawKind.SolidBox {
          r = f.SolidBoxes[si].TransformIndex
          sol.Items[di] = f.SolidBoxes[si]
        }
        case SceneDrawKind.RoundedBox {
          r = f.RoundedBoxes[si].TransformIndex
          rnd.Items[di] = f.RoundedBoxes[si]
        }
        case SceneDrawKind.PerEdgeBorder {
          r = f.PerEdgeBorders[si].TransformIndex
          brd.Items[di] = f.PerEdgeBorders[si]
        }
        case SceneDrawKind.CachedImage {
          r = f.CachedImages[si].TransformIndex
          img.Items[di] = f.CachedImages[si]
        }
        case SceneDrawKind.CachedTextSegment {
          r = f.CachedTextSegments[si].TransformIndex
          txt.Items[di] = f.CachedTextSegments[si]
        }
        case SceneDrawKind.AnalyticPathBand {
          r = f.AnalyticPathBands[si].TransformIndex
          pth.Items[di] = f.AnalyticPathBands[si]
        }
        case SceneDrawKind.Shadow {
          r = f.Shadows[si].TransformIndex
          shd.Items[di] = f.Shadows[si]
        }
        case SceneDrawKind.Underline {
          r = f.Underlines[si].TransformIndex
          und.Items[di] = f.Underlines[si]
        }
        case SceneDrawKind.LinearGradient {
          var g = f.LinearGradients[si]
          r = g.TransformIndex
          let stopDst = lin.Items[di].StopStart
          if g.StopCount > 0 { Array.Copy(f.GradientStops, g.StopStart, stp.Items, stopDst, g.StopCount) }
          g.StopStart = stopDst
          lin.Items[di] = g
        }
        case SceneDrawKind.RadialGradient {
          var g = f.RadialGradients[si]
          r = g.TransformIndex
          let stopDst = rad.Items[di].StopStart
          if g.StopCount > 0 { Array.Copy(f.GradientStops, g.StopStart, stp.Items, stopDst, g.StopCount) }
          g.StopStart = stopDst
          rad.Items[di] = g
        }
        case SceneDrawKind.RectClipBegin, SceneDrawKind.RectClipEnd {
          var rc = f.RectClips[si]
          r = rc.TransformIndex
          rc.ParentIndex = Encode(rc.ParentIndex, o.StartRectClip, ctx.RectClip)
          rcs.Items[di] = rc
        }
        case _ { }
      }
      let chain = includeT ? v.ClipChainId : Encode(v.ClipChainId, o.StartClipChain, ctx.Chain, true)
      dr.Items[slice.Start + k] = SceneSubArenaDraw(v.Kind, di, chain, Encode(r, o.StartTransform, ctx.Tr))
      k++
    }
  }

  internal func CaptureNodeSlices(
    f SceneFrame, o ArenaCaptureOrigin, pe ArenaCaptureOrigin, ctx SceneSubCtx,
    postStart int32, postEnd int32, hasSlice bool, existing SceneSubNodeSlices) SceneSubNodeSlices {
    let tCount = pe.StartTransform - o.StartTransform
    let mCount = pe.StartClipMask - o.StartClipMask
    let cCount = pe.StartClipChain - o.StartClipChain
    let preCount = pe.StartDraw - o.StartDraw
    let postCount = postEnd - postStart
    if hasSlice && tCount == existing.Transforms.Count && mCount == existing.ClipMasks.Count
      && cCount == existing.ClipChains.Count
      && CanOverwriteDraws(f, o.StartDraw, preCount, existing.PreDraws)
      && CanOverwriteDraws(f, postStart, postCount, existing.PostDraws) {
      for i in 0 ... tCount {
        var v = f.Transforms[o.StartTransform + i]
        v.ParentIndex = Encode(v.ParentIndex, o.StartTransform, ctx.Tr)
        trs.Items[existing.Transforms.Start + i] = v
      }
      for i in 0 ... mCount {
        var v = f.ClipMasks[o.StartClipMask + i]
        v.TransformIndex = Encode(v.TransformIndex, o.StartTransform, ctx.Tr)
        cms.Items[existing.ClipMasks.Start + i] = v
      }
      for i in 0 ... cCount {
        var v = f.ClipChains[o.StartClipChain + i]
        v.ParentIndex = Encode(v.ParentIndex, o.StartClipChain, ctx.Chain, true)
        if v.MaskIndex >= 0 { v.MaskIndex -= o.StartClipMask }
        ccs.Items[existing.ClipChains.Start + i] = v
      }
      OverwriteDraws(f, o.StartDraw, preCount, o, ctx, existing.PreDraws)
      OverwriteDraws(f, postStart, postCount, o, ctx, existing.PostDraws)
      return existing
    }
    if hasSlice { ReleaseNodeSlices(existing) }
    let trS = CopyRange(ref trs, f.Transforms, o.StartTransform, tCount)
    for i in trS.Start ... trS.Start + trS.Count {
      trs.Items[i].ParentIndex = Encode(trs.Items[i].ParentIndex, o.StartTransform, ctx.Tr)
    }
    let cmS = CopyRange(ref cms, f.ClipMasks, o.StartClipMask, mCount)
    for i in cmS.Start ... cmS.Start + cmS.Count {
      cms.Items[i].TransformIndex = Encode(cms.Items[i].TransformIndex, o.StartTransform, ctx.Tr)
    }
    let ccS = CopyRange(ref ccs, f.ClipChains, o.StartClipChain, cCount)
    for i in ccS.Start ... ccS.Start + ccS.Count {
      ccs.Items[i].ParentIndex = Encode(ccs.Items[i].ParentIndex, o.StartClipChain, ctx.Chain, true)
      if ccs.Items[i].MaskIndex >= 0 { ccs.Items[i].MaskIndex -= o.StartClipMask }
    }
    return SceneSubNodeSlices(
      CaptureDraws(f, o.StartDraw, preCount, o, ctx, false),
      CaptureDraws(f, postStart, postCount, o, ctx, false), trS, cmS, ccS)
  }

  internal func CaptureDraws(
    f SceneFrame, start int32, count int32, o ArenaCaptureOrigin,
    ctx SceneSubCtx, includeT bool) ArenaSlice {
    if count <= 0 { return ArenaSlice{} }
    let s = dr.Count
    for i in start ... start + count {
      let v = f.DrawRefs[i]
      if v.Kind == SceneDrawKind.Transform && !includeT { continue }
      let idx = StoreCaptured(f, v.Kind, v.Index, o, ctx, out var tr)
      if idx < 0 { continue }
      let chain = includeT ? v.ClipChainId : Encode(v.ClipChainId, o.StartClipChain, ctx.Chain, true)
      let _ = dr.Push(SceneSubArenaDraw(v.Kind, idx, chain, tr), 8)
    }
    return ArenaSlice(s, dr.Count - s)
  }

  internal func ReleaseNodeSlices(s SceneSubNodeSlices) {
    ReleaseDraws(s.PreDraws)
    ReleaseDraws(s.PostDraws)
    if s.ClipMasks.Count > 0 { Array.Clear(cms.Items, s.ClipMasks.Start, s.ClipMasks.Count) }
  }

  internal func ReleaseDraws(slice ArenaSlice) {
    for i in slice.Start ... slice.Start + slice.Count {
      let d = dr.Items[i]
      if d.Kind == SceneDrawKind.CachedTextSegment { txt.Items[d.Index] = CachedTextSegmentRefRecord{} }
      else if d.Kind == SceneDrawKind.AnalyticPathBand { pth.Items[d.Index] = AnalyticPathBandRecord{} }
    }
  }

  private func ValidPath(enc PathBandEncoding?, rev uint64) bool ->
    enc != nil && enc.WordCount > 0 && enc.GeometryRevision == rev

  internal func ValidateClipMasks(slice ArenaSlice) bool {
    for i in slice.Start ... slice.Start + slice.Count {
      let m = cms.Items[i]
      if !m.IsAnalytic && !ValidPath(m.Encoding, m.GeometryRevision) { return false }
    }
    return true
  }

  internal func ValidateDraws(
    slice ArenaSlice, baseCC int32, parentCC int32, rebaseCC bool,
    textScene VulkanTextScene?, imageScene ImageScene?) bool {
    for i in slice.Start ... slice.Start + slice.Count {
      let d = dr.Items[i]
      if d.Kind == SceneDrawKind.CachedImage {
        let c = img.Items[d.Index]
        if imageScene == nil || (!imageScene.TryRetain(c) && textScene?.LookupBitmap(c.ImageId) == nil) {
          return false
        }
        textScene?.TouchColorAtlasImage(c.ImageId)
      } else if d.Kind == SceneDrawKind.AnalyticPathBand {
        if !ValidPath(pth.Items[d.Index].Encoding, pth.Items[d.Index].GeometryRevision) { return false }
      } else if d.Kind == SceneDrawKind.CachedTextSegment {
        guard let scene = textScene, let seg = txt.Items[d.Index].Segment else { return false }
        if seg.ClipChainId != (rebaseCC ? Rebase(d.ClipChain, baseCC, parentCC, 0) : parentCC)
          || !VulkanRetainedTextValidation.ValidReferenceStorage(txt.Items[d.Index], seg) { return false }
        for r in 0 ... seg.RunCount {
          let run = seg.Runs[r]
          if run.ByteRangeEnd == 0uL
            || !scene.TryValidateActiveAtlasRange(run.AtlasId, run.ByteRangeEnd, run.AtlasSlotHint) {
            return false
          }
        }
      }
    }
    return true
  }

  internal func ReplayPrelude(
    f SceneFrame, s SceneSubNodeSlices, baseT int32, baseM int32, baseC int32, ctx SceneSubCtx) {
    for i in s.Transforms.Start ... s.Transforms.Start + s.Transforms.Count {
      var t = trs.Items[i]
      t.ParentIndex = Rebase(t.ParentIndex, baseT, ctx.Tr)
      f.AddTransform(t)
    }
    for i in s.ClipMasks.Start ... s.ClipMasks.Start + s.ClipMasks.Count {
      var m = cms.Items[i]
      if !m.IsAnalytic { if let enc = m.Encoding { m.AtlasWordOffset = f.GetOrAddPath(enc) } }
      m.TransformIndex = Rebase(m.TransformIndex, baseT, ctx.Tr)
      f.AddClipMask(m)
    }
    for i in s.ClipChains.Start ... s.ClipChains.Start + s.ClipChains.Count {
      var c = ccs.Items[i]
      c.ParentIndex = Rebase(c.ParentIndex, baseC, ctx.Chain, 0)
      if c.MaskIndex >= 0 { c.MaskIndex += baseM }
      f.AddClipChain(c)
    }
  }

  internal func ReplayDraws(
    f SceneFrame, drawStart int32, drawCount int32,
    baseT int32, baseRC int32, baseCC int32, ctx SceneSubCtx, inlineT bool) {
    var prevChain = f.ActiveClipChainId
    for i in drawStart ... drawStart + drawCount {
      let d = dr.Items[i]
      if !inlineT {
        let chain = Rebase(d.ClipChain, baseCC, ctx.Chain, 0)
        if chain != prevChain {
          f.SetActiveClipChain(chain)
          prevChain = chain
        }
      }
      let di = d.Index
      let tr = Rebase(d.Tr, baseT, ctx.Tr)
      switch d.Kind {
        case SceneDrawKind.Transform {
          trs.Items[di].ParentIndex = tr
          f.SetActiveTransform(f.AddTransform(trs.Items[di]))
        }
        case SceneDrawKind.SolidBox {
          sol.Items[di].TransformIndex = tr
          f.AddSolidBox(sol.Items[di])
        }
        case SceneDrawKind.RoundedBox {
          rnd.Items[di].TransformIndex = tr
          f.AddRoundedBox(rnd.Items[di])
        }
        case SceneDrawKind.PerEdgeBorder {
          brd.Items[di].TransformIndex = tr
          f.AddPerEdgeBorder(brd.Items[di])
        }
        case SceneDrawKind.Shadow {
          shd.Items[di].TransformIndex = tr
          f.AddShadow(shd.Items[di])
        }
        case SceneDrawKind.LinearGradient {
          var v = lin.Items[di]
          v.TransformIndex = tr
          v.StopStart = ReplayStops(f, v.StopStart, v.StopCount)
          f.AddLinearGradient(v)
        }
        case SceneDrawKind.RadialGradient {
          var v = rad.Items[di]
          v.TransformIndex = tr
          v.StopStart = ReplayStops(f, v.StopStart, v.StopCount)
          f.AddRadialGradient(v)
        }
        case SceneDrawKind.CachedImage {
          img.Items[di].TransformIndex = tr
          f.AddCachedImage(img.Items[di])
        }
        case SceneDrawKind.CachedTextSegment {
          if inlineT { f.SetActiveTransform(tr) }
          f.AddCachedTextSegment(txt.Items[di])
        }
        case SceneDrawKind.AnalyticPathBand {
          if let enc = pth.Items[di].Encoding { pth.Items[di].AtlasWordOffset = f.GetOrAddPath(enc) }
          pth.Items[di].TransformIndex = tr
          f.AddAnalyticPathBand(pth.Items[di])
        }
        case SceneDrawKind.RectClipBegin, SceneDrawKind.RectClipEnd {
          var v = rcs.Items[di]
          v.TransformIndex = tr
          v.ParentIndex = Rebase(v.ParentIndex, baseRC, ctx.RectClip)
          let _ = d.Kind == SceneDrawKind.RectClipBegin ? f.AddRectClipBegin(v) : f.AddRectClipEnd(v)
        }
        case SceneDrawKind.Underline {
          und.Items[di].TransformIndex = tr
          f.AddUnderline(und.Items[di])
        }
        case _ { }
      }
    }
    if !inlineT && prevChain != ctx.Chain { f.SetActiveClipChain(ctx.Chain) }
  }

  private func ReplayStops(f SceneFrame, start int32, count int32) int32 {
    let dst = f.GradientStopCount
    for s in start ... start + count { f.AddGradientStop(stp.Items[s]) }
    return dst
  }

  private func PushTr[T any](ref b SceneSubBuf[T], v T, t int32, out tr int32) int32 {
    tr = t
    return b.Push(v, 8)
  }

  private func StoreCaptured(
    f SceneFrame, kind SceneDrawKind, si int32, o ArenaCaptureOrigin,
    ctx SceneSubCtx, out tr int32) int32 {
    var r = -1
    let idx = switch kind {
      case SceneDrawKind.Transform: PushTr(ref trs, f.Transforms[si], f.Transforms[si].ParentIndex, out r)
      case SceneDrawKind.SolidBox: PushTr(ref sol, f.SolidBoxes[si], f.SolidBoxes[si].TransformIndex, out r)
      case SceneDrawKind.RoundedBox:
        PushTr(ref rnd, f.RoundedBoxes[si], f.RoundedBoxes[si].TransformIndex, out r)
      case SceneDrawKind.PerEdgeBorder:
        PushTr(ref brd, f.PerEdgeBorders[si], f.PerEdgeBorders[si].TransformIndex, out r)
      case SceneDrawKind.CachedImage:
        PushTr(ref img, f.CachedImages[si], f.CachedImages[si].TransformIndex, out r)
      case SceneDrawKind.CachedTextSegment:
        PushTr(ref txt, f.CachedTextSegments[si], f.CachedTextSegments[si].TransformIndex, out r)
      case SceneDrawKind.AnalyticPathBand:
        PushTr(ref pth, f.AnalyticPathBands[si], f.AnalyticPathBands[si].TransformIndex, out r)
      case SceneDrawKind.Shadow: PushTr(ref shd, f.Shadows[si], f.Shadows[si].TransformIndex, out r)
      case SceneDrawKind.Underline: PushTr(ref und, f.Underlines[si], f.Underlines[si].TransformIndex, out r)
      case SceneDrawKind.LinearGradient: {
        var v = f.LinearGradients[si]
        v.StopStart = CopyRange(ref stp, f.GradientStops, v.StopStart, v.StopCount).Start
        PushTr(ref lin, v, v.TransformIndex, out r)
      }
      case SceneDrawKind.RadialGradient: {
        var v = f.RadialGradients[si]
        v.StopStart = CopyRange(ref stp, f.GradientStops, v.StopStart, v.StopCount).Start
        PushTr(ref rad, v, v.TransformIndex, out r)
      }
      case SceneDrawKind.RectClipBegin, SceneDrawKind.RectClipEnd: {
        var v = f.RectClips[si]
        v.ParentIndex = Encode(v.ParentIndex, o.StartRectClip, ctx.RectClip)
        PushTr(ref rcs, v, v.TransformIndex, out r)
      }
      case _: -1
    }
    tr = Encode(r, o.StartTransform, ctx.Tr)
    return idx
  }

  shared {
    internal func Rebase(v int32, b int32, p int32, neg int32 = -1) int32 ->
      v == ParentSentinel ? p : v < 0 ? neg : b + v
    internal func Encode(v int32, s int32, p int32, zeroNeg bool = false) int32 ->
      v == p ? ParentSentinel : (zeroNeg ? v <= 0 : v < 0) ? -1 : v - s
  }
}

internal sealed class VulkanNodePaintCache {
  private const MinCap int32 = 8
  private const FAlloc uint8 = SceneSubNodeEntry.FAlloc
  private const FSelf uint8 = SceneSubNodeEntry.FSelf
  private const FSlice uint8 = SceneSubNodeEntry.FSlice
  private const FText uint8 = SceneSubNodeEntry.FText
  private var slots []int32
  private var edDmg Dictionary[int32, SoftwareEditorDamageState]?
  private var ent SceneSubBuf[SceneSubNodeEntry]
  private var free SceneSubBuf[int32]
  private var actV SceneSubBuf[int32]
  private var priV SceneSubBuf[int32]
  internal var PendingDmg SceneSubBuf[NodePaintPendingDamage]
  private var subs []SceneSubSubtreeSlice? = []SceneSubSubtreeSlice?{}
  private var arena SceneSubRecordArena
  private var nextOwnerId uint64 = 2uL
  private var stamp uint64
  internal var PeakBytes int64
  internal var HitCount int32
  internal var SubtreeHitCount int32
  internal var CompileCount int32

  internal init(capacity int32) {
    let cap = Math.Max(MinCap, capacity)
    slots = [cap]int32
    Array.Fill(slots, -1)
    ent.Init(cap)
    free.Init(cap)
    actV.Init(cap)
    priV.Init(cap)
    PendingDmg.Init(cap)
    arena = SceneSubRecordArena(cap)
    PeakBytes = RetainedBytes
  }

  internal prop Entries []SceneSubNodeEntry { get -> ent.Items }
  internal prop RetainedNodeCount int32 { get -> ent.Count - free.Count }
  internal prop RetainedBytes int64 {
    get -> arena.AllocatedBytes + ent.AllocatedBytes() + int64(slots.Length) * 4L
      + free.AllocatedBytes() + actV.AllocatedBytes() + priV.AllocatedBytes() + PendingDmg.AllocatedBytes()
  }

  internal func GetLayerReasons(node Node, curStamp uint64) VulkanLayerPromotionReasons {
    let slot = PeekSlot(node)
    return slot >= 0 && ent.Items[slot].LastSeenStamp == curStamp
      ? VulkanLayerPromotionReasons(int32(ent.Items[slot].LayerReasonsBits))
      : VulkanLayerPromotionReasons.None
  }

  internal func FormatLayerProfile(curStamp uint64) string {
    var total = 0
    let c = [6]int32
    for i in 0 ... ent.Count {
      let e = ent.Items[i]
      let r = int32(e.LayerReasonsBits)
      if !e.Has(FAlloc) || e.LastSeenStamp != curStamp || r == 0 { continue }
      total++
      for b in 0 ... 6 { if (r & (1 << b)) != 0 { c[b]++ } }
    }
    return "[goo.profile.layers] total=$total opacity=${c[0]} blend=${c[1]} effect=${c[2]} "
      + "backdrop_blur=${c[3]} rounded_corner=${c[4]} rounded_backdrop=${c[5]}"
  }

  internal func PeekSlot(node Node) int32 {
    let id = node.PeekSceneIdentity(out var token)
    if id <= 0 || id >= slots.Length { return -1 }
    let slot = slots[id]
    return slot >= 0 && slot < ent.Count && ent.Items[slot].Has(FAlloc)
      && ent.Items[slot].SceneToken == token ? slot : -1
  }

  internal func GetOrCreateEditorDamageState(slot int32) SoftwareEditorDamageState {
    let m = edDmg ??= Dictionary[int32, SoftwareEditorDamageState]()
    if m.TryGetValue(slot, out var ex) { return ex }
    let v = SoftwareEditorDamageState()
    m[slot] = v
    return v
  }

  private func RetireDmg(d NodeDamageState) {
    if d.Active && !d.Bounds.IsEmpty { AddDamage(d.Bounds, ConservativeBounds{}, d.FirstDraw) }
  }

  private func ClearSlot(slot int32, p SceneSubNodeEntry) {
    if p.Has(FSlice) { arena.ReleaseNodeSlices(p.Slices) }
    RetireDmg(p.VisitDamage)
    edDmg?.Remove(slot)
    InvalidateSubtreeSlot(slot, true)
  }

  internal func ResolveSlot(node Node, maxOwnerId uint64) int32 {
    let id = node.EnsureSceneIdentity(out var token)
    if id >= slots.Length {
      let prev = slots.Length
      let next = [Math.Max(id + 1, Math.Max(MinCap, prev * 2))]int32
      Array.Copy(slots, next, prev)
      Array.Fill(next, -1, prev, next.Length - prev)
      slots = next
    }
    var slot = slots[id]
    if slot >= 0 && slot < ent.Count && ent.Items[slot].Has(FAlloc) {
      let prior = ent.Items[slot]
      if prior.SceneToken == token && prior.MountGeneration == node.MountGeneration { return slot }
      ClearSlot(slot, prior)
    } else {
      slot = free.Count > 0 ? free.Items[--free.Count] : ent.Push(SceneSubNodeEntry{}, MinCap)
      slots[id] = slot
    }
    if nextOwnerId >= maxOwnerId { throw OverflowException("Vulkan scene owner id overflow") }
    ent.Items[slot] = SceneSubNodeEntry{
      Flags: FAlloc, SceneId: id, SceneToken: token,
      OwnerId: nextOwnerId++, MountGeneration: node.MountGeneration,
    }
    return slot
  }

  private func ReclaimRetired() {
    for slot in 0 ... ent.Count {
      let p = ent.Items[slot]
      if !p.Has(FAlloc) || NodeSceneIds.IsCurrent(p.SceneId, p.SceneToken) { continue }
      ClearSlot(slot, p)
      if p.SceneId > 0 && p.SceneId < slots.Length && slots[p.SceneId] == slot { slots[p.SceneId] = -1 }
      ent.Items[slot] = SceneSubNodeEntry{}
      let _ = free.Push(slot, MinCap)
    }
  }

  private func ResetArena() {
    for i in 0 ... ent.Count {
      if !ent.Items[i].Has(FAlloc) { continue }
      ent.Items[i].Flags = FAlloc
      ent.Items[i].Slices = SceneSubNodeSlices{}
    }
    for i in 0 ... subs.Length {
      guard let s = subs[i] else { continue }
      s.Valid = false
      s.Draws = ArenaSlice{}
    }
    if arena.AllocatedBytes <= 2097152L { arena.Clear() }
    else { arena = SceneSubRecordArena(MinCap) }
  }

  internal func BeginCompile(resetAll bool) uint64 {
    stamp = SceneSubNextVersion(stamp)
    HitCount = 0
    SubtreeHitCount = 0
    CompileCount = 0
    PendingDmg.Count = 0
    let prior = priV
    priV = actV
    actV = prior
    actV.Count = 0
    ReclaimRetired()
    if resetAll {
      edDmg?.Clear()
      ResetArena()
    }
    return stamp
  }

  internal func EndCompile() {
    for i in 0 ... priV.Count {
      let slot = priV.Items[i]
      if slot < 0 || slot >= ent.Count || !ent.Items[slot].Has(FAlloc)
        || ent.Items[slot].LastSeenStamp == stamp { continue }
      RetireDmg(ent.Items[slot].VisitDamage)
      ent.Items[slot].VisitDamage = NodeDamageState{}
      ent.Items[slot].CompositeDamage = NodeDamageState{}
    }
    ReclaimRetired()
    var live = 0L
    for i in 0 ... ent.Count {
      let e = ent.Items[i]
      if e.Has(FAlloc) && e.Has(FSelf) { live += int64(e.Slices.PreDraws.Count + e.Slices.PostDraws.Count) }
    }
    for i in 0 ... subs.Length {
      if let s = subs[i] && s.Valid { live += int64(s.Draws.Count) }
    }
    if arena.NeedsCompaction(live) { ResetArena() }
    PeakBytes = Math.Max(PeakBytes, RetainedBytes)
  }

  internal func RecordVisitDamage(
    slot int32, visible bool, visibleB ConservativeBounds,
    contentSig uint64, preTrSig uint64, firstDraw int32,
    hasPrecise bool = false, precise ConservativeBounds = default(ConservativeBounds)) {
    ent.Items[slot].LastSeenStamp = stamp
    ent.Items[slot].VisitPreTransformSig = preTrSig
    var s = ent.Items[slot].VisitDamage
    if visible && !visibleB.IsEmpty {
      let _ = actV.Push(slot, MinCap)
      if !s.Active || s.Signature != contentSig || !SceneSubSameBounds(s.Bounds, visibleB) {
        let oldD = s.Active ? (hasPrecise ? precise : s.Bounds) : ConservativeBounds{}
        let newD = s.Active ? (hasPrecise ? precise : visibleB) : visibleB
        if !oldD.IsEmpty || !newD.IsEmpty {
          AddDamage(oldD, newD, s.Active ? Math.Min(s.FirstDraw, firstDraw) : firstDraw)
        }
        s = NodeDamageState{ Active: true, Bounds: visibleB, Signature: contentSig, FirstDraw: firstDraw }
      } else { s.FirstDraw = firstDraw }
    } else if s.Active {
      RetireDmg(s)
      s = NodeDamageState{}
    }
    ent.Items[slot].VisitDamage = s
  }

  internal func RecordCompositeDamage(
    slot int32, compSig uint64, compB ConservativeBounds, firstDraw int32) {
    let s = ent.Items[slot].CompositeDamage
    if compSig == 0uL {
      if !s.Active || s.Signature == 0uL {
        ent.Items[slot].CompositeDamage.Active = true
        return
      }
    } else if !ent.Items[slot].VisitDamage.Active || ent.Items[slot].LastSeenStamp != stamp {
      let _ = actV.Push(slot, MinCap)
    }
    let nextB = compSig != 0uL ? compB : ConservativeBounds{}
    if s.Active && s.Signature != compSig && (!s.Bounds.IsEmpty || !nextB.IsEmpty) {
      AddDamage(s.Bounds, nextB, s.Signature != 0uL ? Math.Min(s.FirstDraw, firstDraw) : firstDraw)
    }
    ent.Items[slot].CompositeDamage = NodeDamageState{
      Active: true, Bounds: nextB, Signature: compSig, FirstDraw: firstDraw,
    }
  }

  internal func IsSelfCacheMatch(
    slot int32, node Node, bounds ConservativeBounds, opacityBits uint32,
    contextKey uint64, parentChain int32, baseCC int32,
    textScene VulkanTextScene?, imageScene ImageScene?) bool {
    let e = ent.Items[slot]
    return e.Has(FSelf) && e.MountGeneration == node.MountGeneration
      && (!e.Has(FText) || (textScene != nil && !textScene.ScaleChanged))
      && e.PaintVersion == node.ScenePaintVersion && e.NodeKind == node.Kind
      && SceneSubSameBounds(e.Bounds, bounds) && e.OpacityBits == opacityBits && e.ContextKey == contextKey
      && arena.ValidateClipMasks(e.Slices.ClipMasks)
      && (e.Slices.PreDraws.Count <= 0
        || arena.ValidateDraws(e.Slices.PreDraws, baseCC, parentChain, true, textScene, imageScene))
      && (e.Slices.PostDraws.Count <= 0
        || arena.ValidateDraws(e.Slices.PostDraws, baseCC, parentChain, true, textScene, imageScene))
  }

  internal func InvalidateSelf(slot int32, out wasText bool) {
    let f = int32(ent.Items[slot].Flags)
    wasText = (f & int32(FSelf)) != 0 && (f & int32(FText)) != 0
    ent.Items[slot].Flags = uint8(f & (255 - int32(FSelf)))
  }

  internal func ReplayPre(
    slot int32, frame SceneFrame, frameVersion uint64,
    baseT int32, baseRC int32, baseM int32, baseCC int32, ctx SceneSubCtx) (int32, int32, int32, int32) {
    let e = ent.Items[slot]
    let childT = e.ChildTransformOffset >= 0 ? baseT + e.ChildTransformOffset : ctx.Tr
    let preChunk = frame.BeginChunk(e.OwnerId, frameVersion, e.LocalExpandedBounds, false)
    frame.SetActiveTransform(ctx.Tr)
    frame.SetActiveClipChain(ctx.Chain)
    arena.ReplayPrelude(frame, e.Slices, baseT, baseM, baseCC, ctx)
    frame.SetActiveTransform(childT)
    arena.ReplayDraws(frame, e.Slices.PreDraws.Start, e.Slices.PreDraws.Count,
      baseT, baseRC, baseCC, ctx, false)
    frame.EndChunk(false)
    frame.SetChunkRetainedMeta(preChunk, true, e.ChunkContentKey)
    let activeCC = e.ActivePathClipOffset >= 0 ? baseCC + e.ActivePathClipOffset : ctx.Chain
    return (childT, e.RectClipOffset >= 0 ? baseRC + e.RectClipOffset : ctx.RectClip,
      e.OverflowPathClipOffset >= 0 ? baseCC + e.OverflowPathClipOffset : activeCC, preChunk)
  }

  internal func ReplayPost(
    slot int32, frame SceneFrame, frameVersion uint64, childT int32,
    baseT int32, baseRC int32, baseCC int32, ctx SceneSubCtx) {
    let e = ent.Items[slot]
    if e.Slices.PostDraws.Count <= 0 { return }
    let chunkIdx = frame.BeginChunk(e.OwnerId, frameVersion, e.LocalExpandedBounds, false)
    frame.SetActiveTransform(childT)
    frame.SetActiveClipChain(ctx.Chain)
    arena.ReplayDraws(frame, e.Slices.PostDraws.Start, e.Slices.PostDraws.Count,
      baseT, baseRC, baseCC, ctx, false)
    frame.EndChunk(false)
    frame.SetChunkRetainedMeta(chunkIdx, true, e.PostChunkContentKey)
  }

  internal func SaveSelfCache(
    frame SceneFrame, o ArenaCaptureOrigin, pe ArenaCaptureOrigin, ctx SceneSubCtx,
    n Node, b ConservativeBounds, chunkB ConservativeBounds, opBits uint32, ctxKey uint64,
    localSig uint64, preKey uint64, postKey uint64, postStart int32, postEnd int32,
    ownRC int32, ownPC int32, tr int32, clipIdx int32, activeChain int32,
    ovChain int32, childClip ConservativeBounds, flags uint8) {
    let slot = o.SlotIndex
    let e = ent.Items[slot]
    ent.Items[slot] = SceneSubNodeEntry{
      Flags: uint8(int32(FAlloc) | int32(FSelf) | int32(FSlice) | int32(flags)),
      LayerReasonsBits: e.LayerReasonsBits, SceneId: e.SceneId, SceneToken: e.SceneToken,
      OwnerId: e.OwnerId, MountGeneration: e.MountGeneration, LastSeenStamp: e.LastSeenStamp,
      VisitDamage: e.VisitDamage, CompositeDamage: e.CompositeDamage,
      VisitPreTransformSig: e.VisitPreTransformSig, PaintVersion: n.ScenePaintVersion,
      NodeKind: n.Kind, Bounds: b, LocalExpandedBounds: chunkB, OpacityBits: opBits,
      ContextKey: ctxKey, LocalContentSignature: localSig, ChunkContentKey: preKey,
      PostChunkContentKey: postKey, EmittedRectClips: ownRC, EmittedPathClips: ownPC,
      ChildTransformOffset: tr >= o.StartTransform ? tr - o.StartTransform : -1,
      RectClipOffset: clipIdx >= o.StartRectClip ? clipIdx - o.StartRectClip : -1,
      ActivePathClipOffset: activeChain >= o.StartClipChain ? activeChain - o.StartClipChain : -1,
      OverflowPathClipOffset: ovChain >= o.StartClipChain ? ovChain - o.StartClipChain : -1,
      ChildClipBounds: childClip,
      Slices: arena.CaptureNodeSlices(frame, o, pe, ctx, postStart, postEnd, e.Has(FSlice), e.Slices),
    }
  }

  internal func InvalidateSubtreeSlot(slot int32, forget bool = false) {
    if slot < 0 || slot >= subs.Length { return }
    guard let s = subs[slot] else { return }
    if s.Valid { arena.ReleaseDraws(s.Draws) }
    s.Valid = false
    s.Draws = ArenaSlice{}
    if forget { subs[slot] = nil }
  }

  private func GuardTotal(f SceneFrame, unsup int32, nonCache int32) int32 ->
    f.LayerCount + f.ClipMaskCount + f.ClipChainCount + f.BackdropBlurCount
      + f.LinearGradientCount + f.RadialGradientCount + unsup + nonCache

  internal func BeginSubtreeCapture(
    frame SceneFrame, counters SceneSubSliceCounters,
    unsupported int32, nonCacheable int32) SubtreeSliceCaptureStart ->
    SubtreeSliceCaptureStart(frame.ChunkCount, frame.DrawRefCount, frame.TransformCount,
      frame.RectClipCount, GuardTotal(frame, unsupported, nonCacheable), actV.Count, counters)

  internal func TryReplaySubtree(
    slot int32, n Node, keyHash uint64, worldSub ConservativeBounds, ctx SceneSubCtx,
    frame SceneFrame, frameVersion uint64, textScene VulkanTextScene?, imageScene ImageScene?,
    ref counters SceneSubSliceCounters, ref textHits uint64, lastVisible int32) bool {
    if slot < 0 || slot >= subs.Length { return false }
    guard let s = subs[slot] else { return false }
    if !s.Valid || s.MountGeneration != n.MountGeneration || s.PaintVersion != n.ScenePaintVersion
      || s.KeyHash != keyHash { return false }
    if !arena.ValidateDraws(s.Draws, 0, ctx.Chain, false, textScene, imageScene) {
      InvalidateSubtreeSlot(slot)
      return false
    }
    for i in 0 ... s.VisibleSlots.Count {
      let it = s.VisibleSlots.Items[i]
      if it.SlotIndex < 0 || it.SlotIndex >= ent.Count { return false }
      let e = ent.Items[it.SlotIndex]
      if !e.Has(FAlloc) || !e.VisitDamage.Active || e.MountGeneration != it.MountGeneration { return false }
    }
    if s.TransformCount > 0 {
      frame.BoundTransforms(Math.Max(lastVisible, counters.Visible + s.Deltas.Visible))
    }
    let baseDraw = frame.DrawRefCount
    let baseT = frame.TransformCount
    let baseRC = frame.RectClipCount
    frame.SetActiveClipChain(ctx.Chain)
    for i in 0 ... s.Chunks.Count {
      let c = s.Chunks.Items[i]
      let fIdx = frame.BeginChunk(c.OwnerId, frameVersion, c.Bounds, false)
      frame.SetActiveTransform(ctx.Tr)
      if c.DrawCount > 0 {
        arena.ReplayDraws(frame, s.Draws.Start + c.DrawOffset, c.DrawCount, baseT, baseRC, 0, ctx, true)
      }
      frame.SetActiveTransform(SceneSubRecordArena.Rebase(c.TransformIndex, baseT, ctx.Tr))
      frame.EndChunk(false)
      frame.SetChunkRetainedMeta(fIdx, true, c.ContentKey)
    }
    frame.SetActiveTransform(ctx.Tr)
    frame.SetActiveClipChain(ctx.Chain)
    counters.Visible += s.Deltas.Visible
    counters.Emitted += s.Deltas.Emitted
    counters.Skipped += s.Deltas.Skipped
    counters.Clips += s.Deltas.Clips
    counters.Scrolls += s.Deltas.Scrolls
    if s.TextDrawCount > 0 {
      let added = uint64(s.TextDrawCount)
      textHits = textHits > uint64.MaxValue - added ? uint64.MaxValue : textHits + added
    }
    HitCount += s.Deltas.Emitted
    let tx = ctx.WTr.TX
    let ty = ctx.WTr.TY
    let moved = tx != s.LastTX || ty != s.LastTY || ctx.WTrKey != s.LastTrKey
    if moved && (!s.PrevWorldB.IsEmpty || !worldSub.IsEmpty) {
      AddDamage(s.PrevWorldB, worldSub, Math.Min(s.PrevFirstDraw, baseDraw))
    }
    for i in 0 ... s.VisibleSlots.Count {
      let it = s.VisibleSlots.Items[i]
      let k = it.SlotIndex
      ent.Items[k].LastSeenStamp = stamp
      var vd = ent.Items[k].VisitDamage
      vd.FirstDraw = baseDraw + it.DrawOffset
      if moved {
        vd.Bounds = SceneSubRect(it.CaptureBounds.X + tx - s.CapTX, it.CaptureBounds.Y + ty - s.CapTY,
          it.CaptureBounds.Width, it.CaptureBounds.Height)
        let sig = SceneSubHashMix(it.PreTransformSig, ctx.WTrKey)
        vd.Signature = ctx.Chain > 0 ? SceneSubHashMix(sig, ctx.ChainDig) : sig
      }
      ent.Items[k].VisitDamage = vd
      let _ = actV.Push(k, MinCap)
    }
    s.LastTX = tx
    s.LastTY = ty
    s.LastTrKey = ctx.WTrKey
    s.PrevWorldB = worldSub
    s.PrevFirstDraw = baseDraw
    SubtreeHitCount++
    return true
  }

  internal func CaptureSubtree(
    slot int32, n Node, keyHash uint64, worldSub ConservativeBounds, ctx SceneSubCtx,
    start SubtreeSliceCaptureStart, frame SceneFrame, now SceneSubSliceCounters,
    unsupportedAfter int32, nonCacheableAfter int32, resourceDeferred bool) {
    let chunkCount = frame.ChunkCount - start.ChunkStart
    if slot < 0 || resourceDeferred || chunkCount < 4 || chunkCount > 512
      || GuardTotal(frame, unsupportedAfter, nonCacheableAfter) != start.GuardSum
      || frame.ActiveChunk >= 0 {
      InvalidateSubtreeSlot(slot)
      return
    }
    let drawCount = frame.DrawRefCount - start.DrawStart
    var tCount = 0
    var txtCount = 0
    for i in start.DrawStart ... start.DrawStart + drawCount {
      let k = frame.DrawRefs[i].Kind
      if k == SceneDrawKind.Transform { tCount++ }
      else if k == SceneDrawKind.CachedTextSegment { txtCount++ }
      else if k >= SceneDrawKind.LayerBegin
        || k == SceneDrawKind.LinearGradient || k == SceneDrawKind.RadialGradient {
        InvalidateSubtreeSlot(slot)
        return
      }
    }
    if slot >= subs.Length { subs = GrowArray(subs, subs.Length, slot + 1, 16) }
    let s = subs[slot] ?? SceneSubSubtreeSlice()
    subs[slot] = s
    let capOrigin = ArenaCaptureOrigin(StartTransform: start.TransformStart, StartRectClip: start.RectClipStart)
    if s.Valid && arena.CanOverwriteDraws(frame, start.DrawStart, drawCount, s.Draws, true) {
      arena.OverwriteDraws(frame, start.DrawStart, drawCount, capOrigin, ctx, s.Draws, true)
    } else {
      if s.Valid { arena.ReleaseDraws(s.Draws) }
      s.Draws = arena.CaptureDraws(frame, start.DrawStart, drawCount, capOrigin, ctx, true)
    }
    s.Chunks.Count = 0
    let _ = s.Chunks.Reserve(chunkCount)
    for i in 0 ... chunkCount {
      let fc = frame.Chunks[start.ChunkStart + i]
      s.Chunks.Items[i] = SceneSubSliceChunk(fc.OwnerId, fc.Bounds, fc.FirstDraw - start.DrawStart,
        fc.DrawCount, fc.ContentKey,
        SceneSubRecordArena.Encode(fc.TransformIndex, start.TransformStart, ctx.Tr))
    }
    s.Valid = true
    s.MountGeneration = n.MountGeneration
    s.PaintVersion = n.ScenePaintVersion
    s.KeyHash = keyHash
    s.TransformCount = tCount
    let visCount = Math.Max(0, actV.Count - start.ActiveVisibleStart)
    s.VisibleSlots.Count = 0
    let _ = s.VisibleSlots.Reserve(visCount)
    for i in 0 ... visCount {
      let k = actV.Items[start.ActiveVisibleStart + i]
      let e = ent.Items[k]
      s.VisibleSlots.Items[i] = SceneSubVisibleSlot(k, e.MountGeneration,
        e.VisitDamage.FirstDraw - start.DrawStart, e.VisitDamage.Bounds, e.VisitPreTransformSig)
    }
    s.Deltas = SceneSubSliceCounters{
      Visible: now.Visible - start.Counters.Visible, Emitted: now.Emitted - start.Counters.Emitted,
      Skipped: now.Skipped - start.Counters.Skipped, Clips: now.Clips - start.Counters.Clips,
      Scrolls: now.Scrolls - start.Counters.Scrolls,
    }
    s.TextDrawCount = txtCount
    s.CapTX = ctx.WTr.TX
    s.CapTY = ctx.WTr.TY
    s.LastTX = s.CapTX
    s.LastTY = s.CapTY
    s.LastTrKey = ctx.WTrKey
    s.PrevWorldB = worldSub
    s.PrevFirstDraw = start.DrawStart
  }

  private func AddDamage(oldB ConservativeBounds, newB ConservativeBounds, firstDraw int32) {
    let _ = PendingDmg.Push(NodePaintPendingDamage(oldB, newB, firstDraw), MinCap)
  }
}
