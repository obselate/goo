package Goo

import System

internal func reqIdx(i int32, n int32, name string) -> vkRng(i >= 0 && i < n, name)

private func vkFin(v float32, name string) -> vkArg(Single.IsFinite(v), name)
private func vkFin4(a float32, b float32, c float32, d float32, name string) ->
  vkArg(Single.IsFinite(a) && Single.IsFinite(b) && Single.IsFinite(c) && Single.IsFinite(d), name)

private func vkNonNeg(v float32, name string) {
  vkFin(v, name)
  vkRng(v >= 0.0F, name)
}

private func vkNonNeg4(a float32, b float32, c float32, d float32) {
  vkFin4(a, b, c, d, "radius")
  vkRng(a >= 0.0F && b >= 0.0F && c >= 0.0F && d >= 0.0F, "radius")
}

private func vkOpacity(v float32) {
  vkFin(v, "opacity")
  vkRng(v >= 0.0F && v <= 1.0F, "opacity")
}

private func vkBounds(v ConservativeBounds) {
  vkFin4(v.X, v.Y, v.Width, v.Height, "bounds")
  vkFin(v.Right, "bounds")
  vkFin(v.Bottom, "bounds")
  vkRng(v.Width >= 0.0F && v.Height >= 0.0F, "bounds size")
}

private func orientMat(ori int32) PrimitiveTransform -> switch ori {
  case 2: PrimitiveTransform{ A: -1.0F, D: 1.0F, TX: 1.0F }
  case 3: PrimitiveTransform{ A: -1.0F, D: -1.0F, TX: 1.0F, TY: 1.0F }
  case 4: PrimitiveTransform{ A: 1.0F, D: -1.0F, TY: 1.0F }
  case 5: PrimitiveTransform{ B: 1.0F, C: 1.0F }
  case 6: PrimitiveTransform{ B: 1.0F, C: -1.0F, TX: 1.0F }
  case 7: PrimitiveTransform{ B: -1.0F, C: -1.0F, TX: 1.0F, TY: 1.0F }
  case 8: PrimitiveTransform{ B: -1.0F, C: 1.0F, TY: 1.0F }
  default: PrimitiveTransform{ A: 1.0F, D: 1.0F }
}

private func samePass(a BatchedPrimitivePassConstants, b BatchedPrimitivePassConstants) bool ->
  a.targetTransform_x == b.targetTransform_x && a.targetTransform_y == b.targetTransform_y
    && a.targetTransform_z == b.targetTransform_z && a.targetTransform_w == b.targetTransform_w
    && a.ditherOffset_x == b.ditherOffset_x && a.ditherOffset_y == b.ditherOffset_y
    && a.ditherOffset_z == b.ditherOffset_z

internal unsafe partial class VulkanPrimitiveRenderer {
  private const PrimVertCount uint32 = 4u
  private const RoundedInteriorMinPixels float32 = 4096.0F
  private const RoundedInteriorMinExtent float32 = 16.0F

  private func ProcessDraw(cmd VkCommandBuffer, r DrawRef, frame SceneFrame) {
    drawClipChain = r.ClipChainId
    let (k, i) = (r.Kind, r.Index)
    if !prepass {
      let n = drawRanges[activeDrawIdx + 1].OrderStart - drawRanges[activeDrawIdx].OrderStart
      if n == 5u && (k == SceneDrawKind.RoundedBox || k == SceneDrawKind.LinearGradient) {
        let opaqueP = if k == SceneDrawKind.RoundedBox {
          CanUseOpaqueRoundedInterior(frame, frame.RoundedBoxes[i]) ? Pipe(VulkanBuiltInPipeline.BatchedUiOpaque) : VkPipeline.Null
        } else {
          CanUseOpaqueGradientInterior(frame, frame.LinearGradients[i]) ? Pipe(VulkanBuiltInPipeline.BatchedUiOpaqueGrad) : VkPipeline.Null
        }
        if opaqueP != VkPipeline.Null {
          let db = DrawWorldBounds(frame, r)
          let flatP = SelectFlatPipeFor(frame, db)
          if HasPendingDraws() {
            if let b = db { FlushOverlappingPending(cmd, b) }
            else { FlushPendingDraws(cmd) }
          }
          QueuePrimDraw(cmd, opaqueP, PrimLayout(), 1u, 1u)
          if !inOccludedBand && db != nil {
            if pendingFlatCount >= pendingFlats.Length { FlushPendingDraws(cmd) }
            DeferFlatDraw(flatP, primOrdinal, 4u, db)
            primOrdinal += 4u
          } else {
            QueuePrimDraw(cmd, flatP, PrimLayout(), 1u, 4u)
          }
          return
        }
      }
      let dbEarly = (k == SceneDrawKind.SolidBox || k == SceneDrawKind.RoundedBox || k == SceneDrawKind.Underline
        || k == SceneDrawKind.LinearGradient || k == SceneDrawKind.Shadow || k == SceneDrawKind.PerEdgeBorder)
        ? DrawWorldBounds(frame, r) : nil
      let p = switch k {
        case SceneDrawKind.SolidBox:
          SelectSolidBoxPipe(frame, frame.SolidBoxes[i], dbEarly)
        case SceneDrawKind.RoundedBox, SceneDrawKind.Underline:
          SelectFlatPipeFor(frame, dbEarly)
        case SceneDrawKind.LinearGradient:
          SelectLinearGradientPipe(frame, frame.LinearGradients[i], dbEarly)
        case SceneDrawKind.RadialGradient:
          SelectBatchedPipe()
        case SceneDrawKind.Shadow:
          SelectShadowPipe(frame, frame.Shadows[i], dbEarly)
        case SceneDrawKind.PerEdgeBorder: frame.PerEdgeBorders[i].Style == uint32(int32(BorderStyle.Solid))
          ? SelectFlatPipeFor(frame, dbEarly) : Pipe(VulkanBuiltInPipeline.BatchedUi)
        default: VkPipeline.Null
      }
      if p != VkPipeline.Null {
        if n > 0u && HasPendingDraws() {
          let db = dbEarly ?? DrawWorldBounds(frame, r)
          if pendingFlatCount > 0 && !inOccludedBand && IsFlatPipe(p) {
            if let b = db {
              if PendingPathsOverlap(b) || PendingTextsOverlap(b) { FlushPendingDraws(cmd) }
              else if pendingFlatCount < pendingFlats.Length {
                DeferFlatDraw(p, primOrdinal, n, b)
                primOrdinal += n
                return
              } else { FlushPendingDraws(cmd) }
            } else { FlushPendingDraws(cmd) }
          } else if let b = db {
            FlushOverlappingPending(cmd, b)
          } else { FlushPendingDraws(cmd) }
        }
        QueuePrimDraw(cmd, p, PrimLayout(), 1u, n)
        return
      }
      if k == SceneDrawKind.AnalyticPathBand {
        if n > 0u {
          let v = frame.AnalyticPathBands[i]
          let stroke = v.Stroke.Width > 0.0F
          if let pb = TransformedBounds(frame, v.Bounds, v.TransformIndex) {
            let fast = !stroke && v.FillRule == 0u && BoundsInsideClipInterior(frame, pb)
            if pendingTextCount > 0 && PendingTextsOverlap(pb) { FlushPendingDraws(cmd) }
            if !inOccludedBand && !IsPathPipe(batch.Pipe) && pendingPathCount < pendingPaths.Length {
              let idx = pendingPathCount
              pendingPaths[idx] = PendingPathDraw{ FirstRec: primOrdinal, Count: n, Stroke: stroke, Fast: fast }
              pendingPathBounds[idx] = pb
              pendingPathUnion = idx == 0 ? pb : unionClip(pendingPathUnion, pb)
              pendingPathCount = idx + 1
              primOrdinal += n
              return
            }
            if PendingFlatsOverlap(pb) || PendingPathsOverlap(pb) { FlushOverlappingPending(cmd, pb) }
            QueuePathDraw(cmd, stroke, fast, n)
          } else {
            if HasPendingDraws() { FlushPendingDraws(cmd) }
            QueuePathDraw(cmd, stroke, false, n)
          }
        }
        return
      }
      if k == SceneDrawKind.CachedImage {
        if n > 0u {
          if HasPendingDraws() {
            if let db = DrawWorldBounds(frame, r) { FlushOverlappingPending(cmd, db) }
            else { FlushPendingDraws(cmd) }
          }
          let v = frame.CachedImages[i]
          QueueSampledImage(cmd, v.ImageId, v.SamplerId,
            v.Sampling == 0u ? VulkanImageSamplerMode.Nearest : VulkanImageSamplerMode.Linear)
        }
        return
      }
      if k == SceneDrawKind.RectClipBegin { PushClip(i) }
      else if k == SceneDrawKind.RectClipEnd { PopClip() }
      if k == SceneDrawKind.RectClipBegin || k == SceneDrawKind.RectClipEnd || k == SceneDrawKind.Transform { return }
    }
    switch k {
      case SceneDrawKind.SolidBox {
        reqIdx(i, frame.SolidBoxCount, "solid")
        let v = frame.SolidBoxes[i]
        EmitSolid(v.Bounds, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F,
          v.Color, v.Opacity, v.TransformIndex, frame, v.SnapToPixels)
      }
      case SceneDrawKind.RoundedBox {
        reqIdx(i, frame.RoundedBoxCount, "rounded")
        let v = frame.RoundedBoxes[i]
        EmitSolid(v.Bounds, v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight,
          v.RadiusBottomLeft, v.OpaqueBorderWidth, v.OpaqueBorderHeight,
          v.Color, v.Opacity, v.TransformIndex, frame)
      }
      case SceneDrawKind.PerEdgeBorder {
        reqIdx(i, frame.PerEdgeBorderCount, "border")
        EmitBorder(frame.PerEdgeBorders[i], frame)
      }
      case SceneDrawKind.LinearGradient {
        reqIdx(i, frame.LinearGradientCount, "linear")
        let v = frame.LinearGradients[i]
        vkBounds(v.Bounds)
        vkFin4(v.StartX, v.StartY, v.EndX, v.EndY, "linear gradient")
        let (w, h) = (MathF.Max(v.Bounds.Width, 0.0001F), MathF.Max(v.Bounds.Height, 0.0001F))
        EmitGradient(v.Bounds, v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight,
          v.RadiusBottomLeft, (v.StartX - v.Bounds.X) / w, (v.StartY - v.Bounds.Y) / h,
          (v.EndX - v.Bounds.X) / w, (v.EndY - v.Bounds.Y) / h, v.StopStart, v.StopCount,
          v.Opacity, v.TransformIndex, VulkanShaderAbi.GooUiKindLinearGradient, frame)
      }
      case SceneDrawKind.RadialGradient {
        reqIdx(i, frame.RadialGradientCount, "radial")
        let v = frame.RadialGradients[i]
        vkBounds(v.Bounds)
        vkFin4(v.CenterX, v.CenterY, v.RadiusX, v.RadiusY, "radial gradient")
        vkRng(v.RadiusX >= 0.0F && v.RadiusY >= 0.0F, "radius")
        let (w, h) = (MathF.Max(v.Bounds.Width, 0.0001F), MathF.Max(v.Bounds.Height, 0.0001F))
        EmitGradient(v.Bounds, v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight,
          v.RadiusBottomLeft, (v.CenterX - v.Bounds.X) / w, (v.CenterY - v.Bounds.Y) / h,
          MathF.Max(v.RadiusX / w, 0.0001F), MathF.Max(v.RadiusY / h, 0.0001F), v.StopStart,
          v.StopCount, v.Opacity, v.TransformIndex, VulkanShaderAbi.GooUiKindRadialGradient, frame)
      }
      case SceneDrawKind.RectClipBegin, SceneDrawKind.RectClipEnd {
        reqIdx(i, frame.RectClipCount, "clip")
        ValidateRectClip(frame, frame.RectClips[i])
        if k == SceneDrawKind.RectClipBegin { PushClip(i) } else { PopClip() }
      }
      case SceneDrawKind.Underline {
        reqIdx(i, frame.UnderlineCount, "underline")
        let v = frame.Underlines[i]
        vkNonNeg(v.Thickness, "radius")
        EmitSolid(v.Bounds, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, v.Color, 1.0F, v.TransformIndex, frame)
      }
      case SceneDrawKind.LayerBegin, SceneDrawKind.LayerEnd {
        reqIdx(i, frame.LayerCount, "layer")
        let l = frame.Layer(i)
        if k == SceneDrawKind.LayerBegin { BeginLayer(cmd, l, frame, i) } else { EndLayer(cmd, l, frame, i) }
      }
      case SceneDrawKind.GeneratorEffect {
        reqIdx(i, frame.LayerCount, "generator")
        EmitShaderEffectLayer(cmd, frame.Layer(i), nil, nil, frame, i, true)
      }
      case SceneDrawKind.Transform {
        reqIdx(i, frame.TransformCount, "transform")
        let _ = ResolveTransform(frame, i)
      }
      case SceneDrawKind.CachedImage {
        reqIdx(i, frame.CachedImageCount, "image")
        EmitImage(frame.CachedImages[i], frame)
      }
      case SceneDrawKind.CachedTextSegment {
        reqIdx(i, frame.CachedTextSegmentCount, "text")
        EmitTextSegment(cmd, frame.CachedTextSegments[i], r.ClipChainId, frame)
      }
      case SceneDrawKind.AnalyticPathBand {
        reqIdx(i, frame.AnalyticPathBandCount, "path")
        EmitPathPrepass(frame.AnalyticPathBands[i], frame, i)
      }
      case SceneDrawKind.Shadow {
        reqIdx(i, frame.ShadowCount, "shadow")
        EmitShadow(frame.Shadows[i], frame)
      }
      case SceneDrawKind.BackdropBlur {
        reqIdx(i, frame.BackdropBlurCount, "blur")
        EmitBackdropBlurDraw(cmd, frame.BackdropBlurs[i], frame)
      }
      default { throw NotSupportedException("Unknown draw kind") }
    }
  }

  private func CheckTransIdx(f SceneFrame, i int32) -> vkRng(i >= -1 && i < f.TransformCount, "transform")

  private func ValidateChunk(frame SceneFrame, c SceneChunk) {
    vkRng(c.FirstDraw >= 0 && c.DrawCount >= 0 && c.FirstDraw <= frame.DrawRefCount
      && c.DrawCount <= frame.DrawRefCount - c.FirstDraw && c.FirstResource >= 0
      && c.ResourceCount >= 0 && c.FirstResource <= frame.ResourceRefCount
      && c.ResourceCount <= frame.ResourceRefCount - c.FirstResource, "scene chunk range")
    vkBounds(c.Bounds)
  }

  private func ValidateRectClip(frame SceneFrame, v RectClipRecord) {
    vkBounds(v.Bounds)
    CheckTransIdx(frame, v.TransformIndex)
    vkRng(v.ParentIndex >= -1 && v.ParentIndex < frame.RectClipCount, "clip parent")
    let t = Localize(ResolveTransform(frame, v.TransformIndex))
    if !v.Bounds.IsEmpty {
      vkFin4(t.A * v.Bounds.X + t.C * v.Bounds.Y + t.TX,
        t.B * v.Bounds.X + t.D * v.Bounds.Y + t.TY,
        t.A * v.Bounds.Right + t.C * v.Bounds.Bottom + t.TX,
        t.B * v.Bounds.Right + t.D * v.Bounds.Bottom + t.TY, "clip bounds")
    }
  }

  private func ValidateGradientStops(frame SceneFrame, start int32, count int32) {
    vkRng(count >= 2 && start >= 0 && start <= frame.GradientStopCount - count, "gradient stop")
    var prev = 0.0F
    for i in 0 ... count {
      let o = frame.GradientStops[start + i].Offset
      vkFin(o, "gradient stop")
      vkRng(o >= prev && o <= 1.0F, "gradient stop")
      prev = o
    }
  }

  private func ValidateTransformRecord(v TransformRecord, n int32) {
    vkFin4(v.A, v.B, v.C, v.D, "transform")
    vkFin4(v.TX, v.TY, v.ScrollPixelX, v.ScrollPixelY, "transform")
    vkRng((v.Kind == SceneTransformKind.Affine || v.Kind == SceneTransformKind.ScrollPlacement
      || v.Kind == SceneTransformKind.VerticalScrollPlacement)
      && v.ParentIndex >= -1 && v.ParentIndex < n, "transform")
  }

  private func EmitSolid(
    bounds ConservativeBounds, r0 float32, r1 float32, r2 float32, r3 float32, bw float32, bh float32,
    col uint32, op float32, tIdx int32, frame SceneFrame, snap bool = false) {
    vkBounds(bounds)
    vkNonNeg4(r0, r1, r2, r3)
    vkNonNeg(bw, "radius")
    vkNonNeg(bh, "radius")
    vkOpacity(op)
    CheckTransIdx(frame, tIdx)
    var t = ResolveContentTransform(frame, tIdx)
    let scroll = ResolveScroll(frame, tIdx)
    var slot = ResolveTransformSlot(frame, tIdx)
    var b = bounds
    if snap && t.B == 0.0F && t.C == 0.0F {
      let frac = scroll.X != MathF.Truncate(scroll.X) || scroll.Y != MathF.Truncate(scroll.Y)
      let st = frac ? ResolveTransform(frame, tIdx) : t
      let (x0, x1) = (MathF.Round(st.A * b.X + st.TX), MathF.Round(st.A * b.Right + st.TX))
      let (y0, y1) = (MathF.Round(st.D * b.Y + st.TY), MathF.Round(st.D * b.Bottom + st.TY))
      b = ConservativeBounds{ X: MathF.Min(x0, x1), Y: MathF.Min(y0, y1), Width: MathF.Abs(x1 - x0), Height: MathF.Abs(y1 - y0) }
      t = PrimitiveTransform{ A: 1.0F, D: 1.0F }
      if frac {
        slot = 0u
        chunkEmitFast = false
      }
    }
    if b.IsEmpty { return }
    var push = SceneGpuPacking.PackSolid(b, r0, r1, r2, r3, bw, bh, col, op, t, slot)
    if TryComputeRoundedInteriorInset(b, r0, r1, r2, r3, bw, bh, col, op, t, out var insX, out var insY) {
      let (u0, u1) = (insX / b.Width, 1.0F - insX / b.Width)
      let (v0, v1) = (insY / b.Height, 1.0F - insY / b.Height)
      let pu = MathF.Max(1.0F, 1.0F / MathF.Max(t.A, 0.25F)) / b.Width
      let pv = MathF.Max(1.0F, 1.0F / MathF.Max(t.D, 0.25F)) / b.Height
      WriteSolidBand(ref push, u0, v0, u1, v1)
      WriteSolidBand(ref push, -pu, -pv, 1.0F + pu, v0)
      WriteSolidBand(ref push, -pu, v1, 1.0F + pu, 1.0F + pv)
      WriteSolidBand(ref push, -pu, v0, u0, v1)
      WriteSolidBand(ref push, u1, v0, 1.0F + pu, v1)
      return
    }
    WritePrepassRecord(ref push)
  }

  private func TryComputeRoundedInteriorInset(
    b ConservativeBounds, r0 float32, r1 float32, r2 float32, r3 float32, bw float32, bh float32,
    col uint32, op float32, t PrimitiveTransform, out insX float32, out insY float32) bool {
    insX = 0.0F
    insY = 0.0F
    let rMax = maxRadius4(r0, r1, r2, r3)
    if rMax <= 0.0F || (col & 255u) != 255u || op < 1.0F || b.IsEmpty
      || t.B != 0.0F || t.C != 0.0F || t.A <= 0.0F || t.D <= 0.0F { return false }
    let (padX, padY) = (2.0F / t.A, 2.0F / t.D)
    var ix = rMax * 0.29289322F + padX
    var iy = rMax * 0.29289322F + padY
    let (obw, obh) = (SceneGpuPacking.SnapBorderWidth(bw), SceneGpuPacking.SnapBorderWidth(bh))
    if obw > 0.0F && obh > 0.0F {
      let innerR = MathF.Max(rMax - MathF.Max(obw, obh), 0.0F)
      ix = MathF.Max(ix, obw + innerR * 0.29289322F + padX)
      iy = MathF.Max(iy, obh + innerR * 0.29289322F + padY)
    }
    let (iw, ih) = (b.Width - ix * 2.0F, b.Height - iy * 2.0F)
    let (pw, ph) = (iw * t.A, ih * t.D)
    if pw < RoundedInteriorMinExtent || ph < RoundedInteriorMinExtent
      || pw * ph < RoundedInteriorMinPixels { return false }
    insX = ix
    insY = iy
    return true
  }

  private func WriteSolidBand(ref push VulkanPrimitiveGpuRecord, x float32, y float32, z float32, w float32) {
    push.stopPositions_x = x
    push.stopPositions_y = y
    push.stopPositions_z = z
    push.stopPositions_w = w
    WritePrepassRecord(ref push)
  }

  private func CanUseOpaqueInteriorRect(
    frame SceneFrame, b ConservativeBounds, r0 float32, r1 float32, r2 float32, r3 float32,
    bw float32, bh float32, col uint32, op float32, tIdx int32) bool {
    if view.PhysExtent.width != view.Extent.width || view.PhysExtent.height != view.Extent.height {
      return false
    }
    if view.ForceZeroScissor || ActiveScissorChainId() == 0u { return true }
    if layerDepth != 0 { return false }
    let t = ResolveTransform(frame, tIdx)
    if !TryComputeRoundedInteriorInset(b, r0, r1, r2, r3, bw, bh, col, op, t, out var insX, out var insY) {
      return false
    }
    let clipInt = ShaderClipInterior(frame, rectClipStack[clipDepth - 1], drawClipChain)
    if isEmptyClip(clipInt) { return false }
    let ix0 = t.A * (b.X + insX) + t.TX
    let iy0 = t.D * (b.Y + insY) + t.TY
    let ix1 = t.A * (b.Right - insX) + t.TX
    let iy1 = t.D * (b.Bottom - insY) + t.TY
    return ix0 >= float32(clipInt.Left) && iy0 >= float32(clipInt.Top)
      && ix1 <= float32(clipInt.Right) && iy1 <= float32(clipInt.Bottom)
  }

  private func CanUseOpaqueRoundedInterior(frame SceneFrame, v RoundedBoxRecord) bool ->
    CanUseOpaqueInteriorRect(frame, v.Bounds, v.RadiusTopLeft, v.RadiusTopRight,
      v.RadiusBottomRight, v.RadiusBottomLeft, v.OpaqueBorderWidth, v.OpaqueBorderHeight,
      v.Color, v.Opacity, v.TransformIndex)

  private func IsOpaqueTwoStopLinear(frame SceneFrame, v LinearGradientRecord) bool ->
    v.StopCount == 2 && v.Opacity >= 1.0F && v.StopStart >= 0 && v.StopStart + 2 <= frame.GradientStopCount
      && (frame.GradientStops[v.StopStart].Color & 255u) == 255u
      && (frame.GradientStops[v.StopStart + 1].Color & 255u) == 255u

  private func CanUseOpaqueGradientInterior(frame SceneFrame, v LinearGradientRecord) bool ->
    IsOpaqueTwoStopLinear(frame, v) && CanUseOpaqueInteriorRect(frame, v.Bounds,
      v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight, v.RadiusBottomLeft,
      0.0F, 0.0F, 0xFFFFFFFFu, v.Opacity, v.TransformIndex)

  private func EmitSolidRect(
    x float32, y float32, w float32, h float32, col uint32, t PrimitiveTransform, slot uint32) {
    var push = SceneGpuPacking.PackSolid(ConservativeBounds{ X: x, Y: y, Width: w, Height: h },
      0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, col, 1.0F, t, slot)
    WritePrepassRecord(ref push)
  }

  private func EmitShadow(v ShadowRecord, frame SceneFrame) {
    vkBounds(v.Bounds)
    vkNonNeg4(v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight, v.RadiusBottomLeft)
    vkFin4(v.OffsetX, v.OffsetY, v.Spread, v.Blur, "shadow")
    vkRng(v.Blur >= 0.0F, "shadow blur")
    CheckTransIdx(frame, v.TransformIndex)
    let t = ResolveContentTransform(frame, v.TransformIndex)
    if !SceneGpuPacking.TryPackShadowBase(v, t, ResolveTransformSlot(frame, v.TransformIndex), out var push) { return }
    if v.MaskIndex >= 0 {
      vkCheck(prepClipFrame != nil, "Masked shadow needs clip frame")
      reqIdx(v.MaskIndex, frame.ClipMaskCount, "shadow mask")
      let (sx, sy) = PhysScale()
      let ss = MathF.Sqrt(sx * sy)
      push.params_x *= ss
      push.params_y *= ss
      push.params_z *= sx
      push.params_w *= sy
      let m = frame.ClipMasks[v.MaskIndex]
      if m.Stroke.Width > 0.0F && !m.IsAnalytic {
        let (ix, iy) = SceneGpuPacking.StrokeSampleInflation(
          ResolveTransform(frame, m.TransformIndex), m.ScaleX, m.ScaleY, m.Stroke, true,
          scaleX, scaleY)
        push.stopPositions_z = ix
        push.stopPositions_w = iy
      }
      push.packedColorsExtra_y = (scissorTable.MaskRecordIndex(v.MaskIndex) << 1) | 1u
      WritePrepassRecord(ref push)
      return
    }
    if !v.Inset && t.B == 0.0F && t.C == 0.0F && t.A > 0.0F && t.D > 0.0F {
      let fullBlur = v.Blur > 0.0F ? v.Blur * 2.0F + 2.0F : 0.0F
      let fullExp = fullBlur + MathF.Max(v.Spread, 0.0F)
      let sbX = v.Bounds.X + v.OffsetX - fullExp
      let sbY = v.Bounds.Y + v.OffsetY - fullExp
      let sbW = v.Bounds.Width + fullExp * 2.0F
      let sbH = v.Bounds.Height + fullExp * 2.0F
      let tightBlur = v.Blur > 0.0F ? v.Blur * 1.5F + 2.0F : 2.0F / MathF.Max(MathF.Min(t.A, t.D), 0.25F)
      let tightExp = tightBlur + MathF.Max(v.Spread, 0.0F)
      let ax0 = MathF.Max(sbX, v.Bounds.X + v.OffsetX - tightExp)
      let ay0 = MathF.Max(sbY, v.Bounds.Y + v.OffsetY - tightExp)
      let ax1 = MathF.Min(sbX + sbW, v.Bounds.Right + v.OffsetX + tightExp)
      let ay1 = MathF.Min(sbY + sbH, v.Bounds.Bottom + v.OffsetY + tightExp)
      let rMax = maxRadius4(v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight, v.RadiusBottomLeft)
      let insX = rMax * 0.29289322F + 3.0F / t.A
      let insY = rMax * 0.29289322F + 3.0F / t.D
      let hx0 = Math.Clamp(v.Bounds.X + insX, ax0, ax1)
      let hy0 = Math.Clamp(v.Bounds.Y + insY, ay0, ay1)
      let hx1 = Math.Clamp(v.Bounds.Right - insX, hx0, ax1)
      let hy1 = Math.Clamp(v.Bounds.Bottom - insY, hy0, ay1)
      if sbW > 0.0F && sbH > 0.0F
        && (hx1 - hx0) * t.A * (hy1 - hy0) * t.D >= float32(ShadowHollowMinPixels) {
        let (uL, uR) = ((ax0 - sbX) / sbW, (ax1 - sbX) / sbW)
        let (vT, vB) = ((ay0 - sbY) / sbH, (ay1 - sbY) / sbH)
        let (uH0, uH1) = ((hx0 - sbX) / sbW, (hx1 - sbX) / sbW)
        let (vH0, vH1) = ((hy0 - sbY) / sbH, (hy1 - sbY) / sbH)
        if vH0 > vT { WriteSolidBand(ref push, uL, vT, uR, vH0) }
        if vB > vH1 { WriteSolidBand(ref push, uL, vH1, uR, vB) }
        if uH0 > uL && vH1 > vH0 { WriteSolidBand(ref push, uL, vH0, uH0, vH1) }
        if uR > uH1 && vH1 > vH0 { WriteSolidBand(ref push, uH1, vH0, uR, vH1) }
        return
      }
      if sbW > 0.0F && sbH > 0.0F && ax1 > ax0 && ay1 > ay0 && v.Blur > 0.0F {
        WriteSolidBand(ref push, (ax0 - sbX) / sbW, (ay0 - sbY) / sbH, (ax1 - sbX) / sbW, (ay1 - sbY) / sbH)
        return
      }
    }
    WritePrepassRecord(ref push)
  }

  private func WriteBand(ref push VulkanPrimitiveGpuRecord, x float32, y float32, z float32, w float32) {
    push.params_x = x
    push.params_y = y
    push.params_z = z
    push.params_w = w
    WritePrepassRecord(ref push)
  }

  private func EmitBorder(v PerEdgeBorderRecord, frame SceneFrame) {
    let b = v.Bounds
    vkBounds(b)
    vkNonNeg4(v.TopWidth, v.RightWidth, v.BottomWidth, v.LeftWidth)
    vkNonNeg4(v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight, v.RadiusBottomLeft)
    CheckTransIdx(frame, v.TransformIndex)
    let t = ResolveContentTransform(frame, v.TransformIndex)
    let slot = ResolveTransformSlot(frame, v.TransformIndex)
    if b.IsEmpty { return }
    let tw = Math.Clamp(SceneGpuPacking.SnapBorderWidth(v.TopWidth), 0.0F, b.Height)
    let bw = Math.Clamp(SceneGpuPacking.SnapBorderWidth(v.BottomWidth), 0.0F, MathF.Max(b.Height - tw, 0.0F))
    let rw = Math.Clamp(SceneGpuPacking.SnapBorderWidth(v.RightWidth), 0.0F, b.Width)
    let lw = Math.Clamp(SceneGpuPacking.SnapBorderWidth(v.LeftWidth), 0.0F, MathF.Max(b.Width - rw, 0.0F))
    let solid = uint32(int32(BorderStyle.Solid))
    if v.Style != solid && v.Style != uint32(int32(BorderStyle.Dashed))
      && v.Style != uint32(int32(BorderStyle.Dotted)) {
      throw NotSupportedException("Unknown border style")
    }
    let rounded = maxRadius4(
      v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight, v.RadiusBottomLeft) > 0.0F
    let rot = t.B != 0.0F || t.C != 0.0F
    if v.Style != solid || rounded {
      var push = SceneGpuPacking.PackBorder(v, tw, rw, bw, lw, t, slot, rounded, rot)
      if v.Style != solid {
        WriteBand(ref push, 0.0F, b.Width, b.Width + b.Height, b.Width * 2.0F + b.Height)
        return
      }
      if !rot {
        let sx = MathF.Max(MathF.Abs(t.A), 0.25F)
        let sy = MathF.Max(MathF.Abs(t.D), 0.25F)
        let ex = MathF.Max(1.0F, 1.5F / sx)
        let ey = MathF.Max(1.0F, 1.5F / sy)
        let pu = MathF.Max(1.0F, 1.0F / sx) / b.Width
        let pv = MathF.Max(1.0F, 1.0F / sy) / b.Height
        let (cTLx, cTLy) = (MathF.Max(v.RadiusTopLeft, lw) + ex, MathF.Max(v.RadiusTopLeft, tw) + ey)
        let (cTRx, cTRy) = (MathF.Max(v.RadiusTopRight, rw) + ex, MathF.Max(v.RadiusTopRight, tw) + ey)
        let (cBLx, cBLy) = (MathF.Max(v.RadiusBottomLeft, lw) + ex, MathF.Max(v.RadiusBottomLeft, bw) + ey)
        let (cBRx, cBRy) = (MathF.Max(v.RadiusBottomRight, rw) + ex, MathF.Max(v.RadiusBottomRight, bw) + ey)
        if cTLx + cTRx < b.Width - 2.0F && cBLx + cBRx < b.Width - 2.0F
          && cTLy + cBLy < b.Height - 2.0F && cTRy + cBRy < b.Height - 2.0F
          && tw + bw + 2.0F * ey < b.Height - 2.0F && lw + rw + 2.0F * ex < b.Width - 2.0F {
          let (uTL, vTL) = (cTLx / b.Width, cTLy / b.Height)
          let (uTR, vTR) = (1.0F - cTRx / b.Width, cTRy / b.Height)
          let (uBL, vBL) = (cBLx / b.Width, 1.0F - cBLy / b.Height)
          let (uBR, vBR) = (1.0F - cBRx / b.Width, 1.0F - cBRy / b.Height)
          if tw > 0.0F || lw > 0.0F { WriteBand(ref push, -pu, -pv, uTL, vTL) }
          if tw > 0.0F || rw > 0.0F { WriteBand(ref push, uTR, -pv, 1.0F + pu, vTR) }
          if bw > 0.0F || lw > 0.0F { WriteBand(ref push, -pu, vBL, uBL, 1.0F + pv) }
          if bw > 0.0F || rw > 0.0F { WriteBand(ref push, uBR, vBR, 1.0F + pu, 1.0F + pv) }
          if tw > 0.0F { WriteBand(ref push, uTL, -pv, uTR, (tw + ey) / b.Height) }
          if bw > 0.0F { WriteBand(ref push, uBL, 1.0F - (bw + ey) / b.Height, uBR, 1.0F + pv) }
          if lw > 0.0F { WriteBand(ref push, -pu, vTL, (lw + ex) / b.Width, vBL) }
          if rw > 0.0F { WriteBand(ref push, 1.0F - (rw + ex) / b.Width, vTR, 1.0F + pu, vBR) }
          return
        }
        let tb = MathF.Max(MathF.Max(v.RadiusTopLeft, v.RadiusTopRight), tw) + ey
        let bb = MathF.Max(MathF.Max(v.RadiusBottomLeft, v.RadiusBottomRight), bw) + ey
        let lb = MathF.Max(MathF.Max(v.RadiusTopLeft, v.RadiusBottomLeft), lw) + ex
        let rb = MathF.Max(MathF.Max(v.RadiusTopRight, v.RadiusBottomRight), rw) + ex
        if tb + bb < b.Height - 16.0F && lb + rb < b.Width - 16.0F {
          let (vt, vb) = (tb / b.Height, 1.0F - bb / b.Height)
          WriteBand(ref push, -pu, -pv, 1.0F + pu, vt)
          WriteBand(ref push, -pu, vb, 1.0F + pu, 1.0F + pv)
          WriteBand(ref push, -pu, vt, lb / b.Width, vb)
          WriteBand(ref push, 1.0F - rb / b.Width, vt, 1.0F + pu, vb)
          return
        }
      }
      WriteBand(ref push, 0.0F, 0.0F, 0.0F, 0.0F)
      return
    }
    let ih = MathF.Max(b.Height - tw - bw, 0.0F)
    if tw > 0.0F { EmitSolidRect(b.X, b.Y, b.Width, tw, v.TopColor, t, slot) }
    if rw > 0.0F && ih > 0.0F { EmitSolidRect(b.X + b.Width - rw, b.Y + tw, rw, ih, v.RightColor, t, slot) }
    if bw > 0.0F { EmitSolidRect(b.X, b.Y + b.Height - bw, b.Width, bw, v.BottomColor, t, slot) }
    if lw > 0.0F && ih > 0.0F { EmitSolidRect(b.X, b.Y + tw, lw, ih, v.LeftColor, t, slot) }
  }

  private func EmitGradient(
    b ConservativeBounds, r0 float32, r1 float32, r2 float32, r3 float32,
    p0 float32, p1 float32, p2 float32, p3 float32, start int32, count int32,
    op float32, tIdx int32, kind uint32, frame SceneFrame) {
    vkNonNeg4(r0, r1, r2, r3)
    vkOpacity(op)
    CheckTransIdx(frame, tIdx)
    ValidateGradientStops(frame, start, count)
    let t = ResolveContentTransform(frame, tIdx)
    let slot = ResolveTransformSlot(frame, tIdx)
    if b.IsEmpty { return }
    var push = SceneGpuPacking.PackGradient(
      b, r0, r1, r2, r3, p0, p1, p2, p3, frame, start, count, op, t, slot, kind)
    if kind == VulkanShaderAbi.GooUiKindLinearGradient && count == 2 && op >= 1.0F
      && (frame.GradientStops[start].Color & 255u) == 255u
      && (frame.GradientStops[start + 1].Color & 255u) == 255u
      && TryComputeRoundedInteriorInset(b, r0, r1, r2, r3, 0.0F, 0.0F, 0xFFFFFFFFu, op, t, out var insX, out var insY) {
      let (u0, u1) = (insX / b.Width, 1.0F - insX / b.Width)
      let (v0, v1) = (insY / b.Height, 1.0F - insY / b.Height)
      let pu = MathF.Max(1.0F, 1.0F / MathF.Max(t.A, 0.25F)) / b.Width
      let pv = MathF.Max(1.0F, 1.0F / MathF.Max(t.D, 0.25F)) / b.Height
      push.packedColorsExtra_w = 1u
      WriteGradBand(ref push, u0, v0, u1, v1)
      WriteGradBand(ref push, -pu, -pv, 1.0F + pu, v0)
      WriteGradBand(ref push, -pu, v1, 1.0F + pu, 1.0F + pv)
      WriteGradBand(ref push, -pu, v0, u0, v1)
      WriteGradBand(ref push, u1, v0, 1.0F + pu, v1)
      return
    }
    if count <= 4 {
      WritePrepassRecord(ref push)
      return
    }
    WritePrepassRecord(ref push, StageMultiStop)
    var off = 0
    while off < count {
      let n = Math.Min(4, count - off)
      var grp = VulkanPrimitiveGpuRecord{}
      SceneGpuPacking.FillGradientStops(ref grp, frame, start + off, n, op)
      StagePrepassRecord(ref grp, StageAuxStop)
      off += n
    }
  }

  private func EmitImage(v CachedImageRefRecord, frame SceneFrame) {
    guard let im = imgs else { throw NotSupportedException("No image resources") }
    vkBounds(v.Bounds)
    vkOpacity(v.Opacity)
    CheckTransIdx(frame, v.TransformIndex)
    vkArg(v.ImageId.IsValid && v.ImageId.Kind == SceneResourceKind.Image
      && v.SamplerId.IsValid && v.SamplerId.Kind == SceneResourceKind.Sampler,
      "cached image resource id is invalid")
    vkRng(v.Sampling <= 1u, "sampling")
    let mode = v.Sampling == 0u ? VulkanImageSamplerMode.Nearest : VulkanImageSamplerMode.Linear
    vkFin4(v.SourceX, v.SourceY, v.SourceWidth, v.SourceHeight, "image source")
    vkRng(v.SourceX >= 0.0F && v.SourceY >= 0.0F && v.SourceWidth > 0.0F
      && v.SourceHeight > 0.0F && v.SourceX + v.SourceWidth <= 1.0F
      && v.SourceY + v.SourceHeight <= 1.0F, "cached image source rectangle")
    let look = im.Lookup(v.ImageId, v.SamplerId, mode, resGen)
    vkCheck(look.Found && look.Renderable, "Vulkan cached image is not renderable")
    if v.Bounds.IsEmpty { return }
    let t = ResolveContentTransform(frame, v.TransformIndex)
    let slot = ResolveTransformSlot(frame, v.TransformIndex)
    var push = VulkanPrimitiveGpuRecord{
      radii_x: v.Opacity, radii_y: 1.0F,
      params_x: v.SourceX, params_y: v.SourceY, params_z: v.SourceWidth, params_w: v.SourceHeight,
      stopPositions_x: 1.0F, stopPositions_y: 1.0F,
    }
    SceneGpuPacking.FillContentTransform(ref push, v.Bounds, t, slot)
    if let ext = look.External {
      push.radii_y = ext.Description.AlphaMode == GpuSurfaceAlphaMode.Premultiplied ? 1.0F : 0.0F
      ApplyExternalFrame(ref push, ext, v, t, slot)
    }
    push.transform1_w = SceneGpuPacking.PackBatchedUiHeader(VulkanShaderAbi.GooUiKindSampledImage, false)
    WritePrepassRecord(ref push)
  }

  private func ApplyExternalFrame(
    ref push VulkanPrimitiveGpuRecord, ext GpuSurfaceFrameLease, v CachedImageRefRecord,
    t PrimitiveTransform, slot uint32) {
    let crop = ext.Description
    let ori = crop.Orientation
    var (x, y) = ori >= 5 ? (v.SourceY, v.SourceX) : (v.SourceX, v.SourceY)
    let (w, h) = ori >= 5 ? (v.SourceHeight, v.SourceWidth) : (v.SourceWidth, v.SourceHeight)
    if ori == 2 || ori == 3 || ori == 7 || ori == 8 { x = 1.0F - x - w }
    if ori == 3 || ori == 4 || ori == 6 || ori == 7 { y = 1.0F - y - h }
    push.params_x = (float32(crop.X) + x * float32(crop.Width)) / float32(ext.Texture.Width)
    push.params_y = (float32(crop.Y) + y * float32(crop.Height)) / float32(ext.Texture.Height)
    push.params_z = w * float32(crop.Width) / float32(ext.Texture.Width)
    push.params_w = h * float32(crop.Height) / float32(ext.Texture.Height)
    let o = orientMat(ori)
    let b = v.Bounds
    let (ox, oy) = (b.X + b.Width * o.TX, b.Y + b.Height * o.TY)
    let (ax, ay, bx, by) = (b.Width * o.A, b.Height * o.B, b.Width * o.C, b.Height * o.D)
    push.rect_x = BitConverter.UInt32BitsToSingle(slot)
    push.rect_y = 0.0F
    push.rect_z = 1.0F
    push.rect_w = 1.0F
    push.transform0_x = t.A * ax + t.C * ay
    push.transform0_y = t.A * bx + t.C * by
    push.transform0_z = t.A * ox + t.C * oy + t.TX
    push.transform1_x = t.B * ax + t.D * ay
    push.transform1_y = t.B * bx + t.D * by
    push.transform1_z = t.B * ox + t.D * oy + t.TY
  }

  private func EmitPathPrepass(v AnalyticPathBandRecord, frame SceneFrame, idx int32) {
    vkBounds(v.Bounds)
    CheckTransIdx(frame, v.TransformIndex)
    guard let enc = v.Encoding else { throw ArgumentException("analytic path encoding is missing") }
    if v.FillRule > 1u { throw NotSupportedException("Unsupported path fill rule") }
    vkFin4(v.ScaleX, v.ScaleY, v.TranslateX, v.TranslateY, "path transform")
    vkRng(v.ScaleX != 0.0F && v.ScaleY != 0.0F, "path scale")
    vkOpacity(v.Opacity)
    let (cap, off, cnt) = (pathData.WordCapacity(slotIdx), uint64(v.AtlasWordOffset), uint64(v.AtlasWordCount))
    vkRng(cnt != 0uL && off < cap && cnt <= cap - off, "analytic path atlas range")
    if v.Bounds.IsEmpty {
      let _ = ActiveScissorChainId()
      return
    }
    let stroke = v.Stroke.Width > 0.0F
    if stroke { PrepareStroke(idx, false, frame) }
    var rec = SceneGpuPacking.PackPathBand(v, enc, ResolveContentTransform(frame, v.TransformIndex),
      ResolveTransformSlot(frame, v.TransformIndex), stroke,
      stroke ? strokeData!!.StyleOffset(idx, false) : 0u, scaleX, scaleY)
    WritePrepassRecord(ref rec)
  }

  private func PrepareStroke(idx int32, mask bool, frame SceneFrame) {
    if strokeData == nil {
      let created = VulkanPathStrokeFrameData(dev, vk, alloc, primState, slotCount, maxStor, acc, ownerId)
      created.Begin(frame.AnalyticPathBandCount, frame.ClipMaskCount)
      strokeData = created
    }
    let data = strokeData!!
    if mask {
      let v = frame.ClipMasks[idx]
      data.Add(idx, true, v.Encoding!!, v.AtlasWordOffset, v.CurveCount, v.ScaleX, v.ScaleY,
        v.Stroke, ResolveTransform(frame, v.TransformIndex), scaleX, scaleY)
    } else {
      let v = frame.AnalyticPathBands[idx]
      data.Add(idx, false, v.Encoding!!, v.AtlasWordOffset, v.CurveCount, v.ScaleX, v.ScaleY,
        v.Stroke, ResolveTransform(frame, v.TransformIndex), scaleX, scaleY)
    }
  }

  private func EmitLayer(
    cmd VkCommandBuffer, v LayerRecord, target VulkanOffscreenLayerTarget?,
    backdrop VulkanOffscreenLayerTarget?, frame SceneFrame, idx int32) {
    vkBounds(v.Bounds)
    vkOpacity(v.Opacity)
    vkFin(v.OriginX, "layer origin")
    vkFin(v.OriginY, "layer origin")
    vkCheck(prepass || (target != nil && target.DescriptorSet != VkDescriptorSet.Null),
      "Layer target descriptor unavailable")
    if v.Bounds.IsEmpty { return }
    if v.EffectIndex >= 0 {
      EmitShaderEffectLayer(cmd, v, target, backdrop, frame, idx)
      return
    }
    if v.BlendMode != 0u || (v.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u {
      vkCheck(prepass || backdrop != nil, "Blend backdrop unavailable")
      EmitBlendLayer(cmd, v, backdrop != nil ? target : nil, backdrop)
      return
    }
    EmitSampledLayer(cmd, v, target)
  }

  private func FillLayerUv(ref push VulkanPrimitiveGpuRecord, v LayerRecord) {
    push.radii_x = v.Opacity
    let (w, h) = (float32(v.ExtentWidth), float32(v.ExtentHeight))
    push.params_x = (v.Bounds.X - v.OriginX) / w
    push.params_y = (v.Bounds.Y - v.OriginY) / h
    push.params_z = v.Bounds.Width / w
    push.params_w = v.Bounds.Height / h
  }

  private func PackTargetUv(
    src VulkanOffscreenLayerTarget, out sx float32, out sy float32, out hu uint32, out hv uint32) {
    sx = float32(src.ContentExtent.width) / float32(src.Extent.width)
    sy = float32(src.ContentExtent.height) / float32(src.Extent.height)
    hu = uint32(BitConverter.SingleToInt32Bits(0.5F / float32(src.Extent.width)))
    hv = uint32(BitConverter.SingleToInt32Bits(0.5F / float32(src.Extent.height)))
  }

  private func EmitSampledLayer(
    cmd VkCommandBuffer, v LayerRecord, target VulkanOffscreenLayerTarget?) {
    if !prepass {
      QueueSampledTarget(cmd, target!!)
      return
    }
    var push = VulkanPrimitiveGpuRecord{ radii_y: 1.0F }
    SceneGpuPacking.FillContentTransform(ref push, v.Bounds, PrimitiveTransform{ A: 1.0F, D: 1.0F }, 0u)
    FillLayerUv(ref push, v)
    push.transform1_w = SceneGpuPacking.PackBatchedUiHeader(VulkanShaderAbi.GooUiKindSampledImage, false)
    if let s = target {
      PackTargetUv(s, out push.stopPositions_x, out push.stopPositions_y,
        out push.packedColors_x, out push.packedColors_y)
    }
    WritePrepassRecord(ref push)
  }

  private func EmitShaderEffectLayer(
    cmd VkCommandBuffer, v LayerRecord, target VulkanOffscreenLayerTarget?,
    backdrop VulkanOffscreenLayerTarget?, frame SceneFrame, idx int32, gen bool = false) {
    reqIdx(v.EffectIndex, frame.ShaderEffectCount, "shader effect")
    let eff = frame.ShaderEffects[v.EffectIndex]
    vkCheck(eff.ProgramId == v.EffectProgramId && eff.Version == v.EffectVersion,
      "Shader effect snapshot mismatch")
    var refB = frame.LayerCoverage[v.ReferenceIndex].Bounds
    let sc = ResolveScroll(frame, v.TransformIndex)
    refB.X -= sc.X
    refB.Y -= sc.Y
    EmitShaderEffect(cmd, v, target, backdrop, eff, refB, idx, gen)
  }

  private func EmitShaderEffect(
    cmd VkCommandBuffer, v LayerRecord, target VulkanOffscreenLayerTarget?,
    backdrop VulkanOffscreenLayerTarget?, eff ShaderEffectRecord, refB ConservativeBounds,
    idx int32 = -1, gen bool = false) {
    guard let prog = eff.Program else { throw InvalidOperationException("Effect program missing") }
    vkCheck(gen == prog.SourceIndependent, "Effect source mismatch")
    if v.BlendMode != 0u { throw NotSupportedException("ShaderEffect cannot use BlendMode") }
    vkCheck(gen || prepass || (target != nil && target.DescriptorSet != VkDescriptorSet.Null),
      "Shader effect source unavailable")
    vkCheck(!eff.SamplesBackdrop || prepass
      || (backdrop != nil && backdrop.DescriptorSet != VkDescriptorSet.Null),
      "Shader effect backdrop unavailable")
    if !view.ForceZeroScissor && ActiveScissorChainId() != 0u {
      EmitClippedShaderEffect(cmd, v, target, backdrop, eff, refB, idx, gen, prog.Program)
      return
    }
    let pipe = primitivePipelines.ResolveShaderEffectPipeline(prog, doneSerial + 1uL)
    if prepass {
      var prim = VulkanPrimitiveGpuRecord{}
      FillTransform(ref prim, v.Bounds, PrimitiveTransform{ A: 1.0F, D: 1.0F }, true)
      let (w, h) = (float32(v.ExtentWidth), float32(v.ExtentHeight))
      prim.radii_x = v.Opacity
      prim.params_x = (refB.X - v.OriginX) / w
      prim.params_y = (refB.Y - v.OriginY) / h
      prim.params_z = refB.Width / w
      prim.params_w = refB.Height / h
      prim.stopPositions_x = eff.ElapsedSeconds
      prim.stopPositions_y = (v.Bounds.X - refB.X) / refB.Width
      prim.stopPositions_z = (v.Bounds.Y - refB.Y) / refB.Height
      prim.stopPositions_w = v.Bounds.Width / refB.Width
      prim.radii_y = v.Bounds.Height / refB.Height
      prim.packedColorsExtra_w = primData.EffectDataWordOffset + eff.DataWordOffset
      WritePrepassRecord(ref prim, StageDirect)
      return
    }
    if !usedEffects.Contains(prog.Program) { usedEffects.Add(prog.Program) }
    let layout = Layout(VulkanPipelineLayoutId.ShaderEffect)
    FlushPendingDraws(cmd)
    EnsureDescriptorLayout(layout)
    BindDescPair(cmd, layout, gen ? fb.ImgSet : target!!.DescriptorSet,
      gen ? fb.ImgSet : (backdrop?.DescriptorSet ?? target!!.DescriptorSet))
    var p = VulkanShaderEffectPushConstants{
      Parameter0: eff.Parameter0, Parameter1: eff.Parameter1, Parameter2: eff.Parameter2,
      Parameter3: eff.Parameter3, Parameter4: eff.Parameter4, Parameter5: eff.Parameter5,
      Parameter6: eff.Parameter6, Parameter7: eff.Parameter7,
    }
    vk.vkCmdPushConstants(cmd, layout, uint32(VkConstants.VK_SHADER_STAGE_FRAGMENT_BIT), 0u, 128u, *void(&p))
    ClearStageDescriptors()
    primData.BindEffectData(cmd, layout, 2u)
    batch.DescChanges++
    QueueDirectDraw(cmd, pipe, layout, uint32.MaxValue)
  }

  private func CompositeClippedEffect(
    cmd VkCommandBuffer, v LayerRecord, rep bool,
    target VulkanOffscreenLayerTarget?, back VulkanOffscreenLayerTarget?) {
    var comp = v
    comp.Opacity = v.Opacity <= 0.0F ? 0.0F : 1.0F
    comp.BlendMode = 0u
    if rep {
      comp.Flags |= uint32(LayerRecordFlags.PreservesBackdrop)
      EmitBlendLayer(cmd, comp, target, back)
    } else { EmitSampledLayer(cmd, comp, target) }
  }

  private func EmitClippedShaderEffect(
    cmd VkCommandBuffer, v LayerRecord, target VulkanOffscreenLayerTarget?,
    backdrop VulkanOffscreenLayerTarget?, eff ShaderEffectRecord, refB ConservativeBounds,
    idx int32, gen bool, prog ShaderProgram) {
    guard let pool = layerPool else { throw NotSupportedException("Layer pool unavailable") }
    let saved = view
    let nextExt = VkExtent2D{ width: v.ExtentWidth, height: v.ExtentHeight }
    if prepass {
      view = RendererTargetView{
        OriginX: v.OriginX, OriginY: v.OriginY, Extent: nextExt,
        PhysExtent: pool.LayerExtent(idx), ForceZeroScissor: true,
      }
      EmitShaderEffect(cmd, v, target, backdrop, eff, refB, idx, gen)
      view = saved
      CompositeClippedEffect(cmd, v, prog.ReplacesBackdrop, pool.PreparedEffectScratch(idx),
        prog.ReplacesBackdrop ? pool.PreparedEffectScratch(idx, true) : nil)
      return
    }
    SuspendActivePass(cmd)
    let scratch = pool.AcquireEffectScratch(idx)
    var sBack VulkanOffscreenLayerTarget?
    if prog.ReplacesBackdrop {
      let cap = pool.AcquireEffectScratch(idx, true)
      CopyBackdrop(cmd, v, cap)
      cap.TransitionToShaderRead(cmd)
      sBack = cap
    }
    scratch.TransitionToColorAttachment(cmd)
    let ts = BeginTs(VulkanDiagnosticTimestampStage.Effects,
      VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
    BeginRender(cmd, VkRect2D{ extent: scratch.ContentExtent }, scratch.ImageView, false)
    view = RendererTargetView{
      OriginX: v.OriginX, OriginY: v.OriginY, Extent: nextExt,
      PhysExtent: scratch.ContentExtent, ForceZeroScissor: true,
    }
    SetLayerViewport(cmd)
    SetScissor(cmd, FullClip())
    EmitShaderEffect(cmd, v, target, backdrop, eff, refB, idx, gen)
    FlushPendingDraws(cmd)
    vk.vkCmdEndRendering(cmd)
    ClearSampled()
    EndTs(ts, VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
    scratch.TransitionToShaderRead(cmd)
    view = saved
    ResumeActiveTarget(cmd)
    CompositeClippedEffect(cmd, v, prog.ReplacesBackdrop, scratch, sBack)
    FlushPendingDraws(cmd)
    if sampled.Target != nil { ClearSampled() }
    pool.ReleaseForReuse(scratch)
    if let b = sBack { pool.ReleaseForReuse(b) }
  }

  private func EmitBlendLayer(
    cmd VkCommandBuffer, v LayerRecord, target VulkanOffscreenLayerTarget?,
    backdrop VulkanOffscreenLayerTarget?) {
    vkCheck(prepass || (target != nil && backdrop != nil
      && target.DescriptorSet != VkDescriptorSet.Null
      && backdrop.DescriptorSet != VkDescriptorSet.Null), "Blend layer descriptor unavailable")
    if v.BlendMode > uint32(int32(BlendMode.Luminosity)) {
      throw NotSupportedException("Blend mode unavailable")
    }
    let pres = (v.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u
    if prepass {
      var push = VulkanPrimitiveGpuRecord{
        packedColorsExtra_z: pres ? 1u : 0u, packedColorsExtra_w: v.BlendMode,
      }
      FillTransform(ref push, v.Bounds, PrimitiveTransform{ A: 1.0F, D: 1.0F })
      FillLayerUv(ref push, v)
      if let s = target {
        PackTargetUv(s, out push.stopPositions_x, out push.stopPositions_y,
          out push.packedColors_x, out push.packedColors_y)
      }
      if let s = backdrop {
        PackTargetUv(s, out push.stopPositions_z, out push.stopPositions_w,
          out push.packedColors_z, out push.packedColors_w)
      }
      WritePrepassRecord(ref push, StageDirect)
      return
    }
    let layout = Layout(VulkanPipelineLayoutId.Blend)
    FlushPendingDraws(cmd)
    EnsureDescriptorLayout(layout)
    BindDescPair(cmd, layout, target!!.DescriptorSet, backdrop!!.DescriptorSet)
    ClearStageDescriptors()
    QueueDirectDraw(cmd, Pipe(pres ? VulkanBuiltInPipeline.BlendReplace : VulkanBuiltInPipeline.Blend), layout, 3u)
  }

  private func HasPendingDraws() bool ->
    pendingFlatCount > 0 || pendingPathCount > 0 || pendingTextCount > 0

  private func ClearPendingTexts() {
    for i in 0 ... pendingTextCount { pendingTexts[i].Segment = nil }
    pendingTextCount = 0
    pendingTextAnyOverlap = false
  }

  private func ClearPendingPaths() { pendingPathCount = 0 }
  private func ClearPendingFlats() {
    pendingFlatCount = 0
    pendingFlatAnyOverlap = false
  }

  private func PendingFlatsOverlap(b PrimitiveClip) bool {
    if pendingFlatCount == 0 || !clipsOverlap(pendingFlatUnion, b) { return false }
    for i in 0 ... pendingFlatCount {
      if clipsOverlap(pendingFlatBounds[i], b) { return true }
    }
    return false
  }

  private func DeferFlatDraw(p VkPipeline, first uint32, n uint32, bounds PrimitiveClip) {
    if pendingFlatCount > 0 {
      let last = pendingFlatCount - 1
      let prev = pendingFlats[last]
      if prev.Pipe == p && uint64(prev.FirstRec) + uint64(prev.Count) == uint64(first) {
        if !pendingFlatAnyOverlap && last > 0 && clipsOverlap(pendingFlatUnion, bounds) {
          for k in 0 ... last {
            if clipsOverlap(pendingFlatBounds[k], bounds) {
              pendingFlatAnyOverlap = true
              break
            }
          }
        }
        pendingFlats[last].Count += n
        pendingFlatBounds[last] = unionClip(pendingFlatBounds[last], bounds)
        pendingFlatUnion = unionClip(pendingFlatUnion, bounds)
        return
      }
      if !pendingFlatAnyOverlap && PendingFlatsOverlap(bounds) { pendingFlatAnyOverlap = true }
    }
    let idx = pendingFlatCount
    pendingFlats[idx] = PendingFlatDraw{ Pipe: p, FirstRec: first, Count: n }
    pendingFlatBounds[idx] = bounds
    pendingFlatUnion = idx == 0 ? bounds : unionClip(pendingFlatUnion, bounds)
    pendingFlatCount = idx + 1
  }

  private func DrainPendingFlats(cmd VkCommandBuffer) {
    let count = pendingFlatCount
    let anyOverlap = pendingFlatAnyOverlap
    pendingFlatCount = 0
    pendingFlatAnyOverlap = false
    let layout = PrimLayout()
    if !anyOverlap && count > 1 {
      let firstPipe = pendingFlats[0].Pipe
      var mixed = false
      for i in 1 ... count {
        if pendingFlats[i].Pipe != firstPipe {
          mixed = true
          break
        }
      }
      if mixed {
        let fastPipe = primitivePipelines.PeekPipeline(VulkanBuiltInPipeline.BatchedUiFlatUnclipped)
        for i in 0 ... count {
          let item = pendingFlats[i]
          if item.Pipe == fastPipe { QueuePrimRange(cmd, item.Pipe, layout, 1u, item.FirstRec, item.Count) }
        }
        for i in 0 ... count {
          let item = pendingFlats[i]
          if item.Pipe != fastPipe { QueuePrimRange(cmd, item.Pipe, layout, 1u, item.FirstRec, item.Count) }
        }
        FlushPrimBatch(cmd)
        return
      }
    }
    for i in 0 ... count {
      let item = pendingFlats[i]
      QueuePrimRange(cmd, item.Pipe, layout, 1u, item.FirstRec, item.Count)
    }
    FlushPrimBatch(cmd)
  }

  private func PendingTextsOverlap(b PrimitiveClip) bool {
    if pendingTextCount == 0 || !clipsOverlap(pendingTextUnion, b) { return false }
    for i in 0 ... pendingTextCount {
      if clipsOverlap(pendingTextBounds[i], b) { return true }
    }
    return false
  }

  private func PendingPathsOverlap(b PrimitiveClip) bool {
    if pendingPathCount == 0 || !clipsOverlap(pendingPathUnion, b) { return false }
    for i in 0 ... pendingPathCount {
      if clipsOverlap(pendingPathBounds[i], b) { return true }
    }
    return false
  }

  private func IsPathPipe(p VkPipeline) bool {
    if p.IsNull { return false }
    let fastP = primitivePipelines.PeekPipeline(VulkanBuiltInPipeline.PathFast)
    let pathP = primitivePipelines.PeekPipeline(VulkanBuiltInPipeline.Path)
    let strokeP = primitivePipelines.PeekPipeline(VulkanBuiltInPipeline.PathStroke)
    return (!fastP.IsNull && p == fastP) || (!pathP.IsNull && p == pathP) || (!strokeP.IsNull && p == strokeP)
  }

  private func DrawWorldBounds(frame SceneFrame, r DrawRef) PrimitiveClip? {
    let i = r.Index
    return switch r.Kind {
      case SceneDrawKind.SolidBox:
        TransformedBounds(frame, frame.SolidBoxes[i].Bounds, frame.SolidBoxes[i].TransformIndex)
      case SceneDrawKind.RoundedBox:
        TransformedBounds(frame, frame.RoundedBoxes[i].Bounds, frame.RoundedBoxes[i].TransformIndex)
      case SceneDrawKind.Underline:
        TransformedBounds(frame, frame.Underlines[i].Bounds, frame.Underlines[i].TransformIndex)
      case SceneDrawKind.PerEdgeBorder:
        TransformedBounds(frame, frame.PerEdgeBorders[i].Bounds, frame.PerEdgeBorders[i].TransformIndex)
      case SceneDrawKind.LinearGradient:
        TransformedBounds(frame, frame.LinearGradients[i].Bounds, frame.LinearGradients[i].TransformIndex)
      case SceneDrawKind.RadialGradient:
        TransformedBounds(frame, frame.RadialGradients[i].Bounds, frame.RadialGradients[i].TransformIndex)
      case SceneDrawKind.CachedImage:
        TransformedBounds(frame, frame.CachedImages[i].Bounds, frame.CachedImages[i].TransformIndex)
      case SceneDrawKind.AnalyticPathBand:
        TransformedBounds(frame, frame.AnalyticPathBands[i].Bounds, frame.AnalyticPathBands[i].TransformIndex)
      case SceneDrawKind.Shadow: {
        let v = frame.Shadows[i]
        let be = v.Blur > 0.0F ? v.Blur * 1.5F + 1.0F : 0.0F
        let ex = v.Inset ? MathF.Max(be, MathF.Max(MathF.Abs(v.OffsetX), MathF.Abs(v.OffsetY)))
          : be + MathF.Max(v.Spread, 0.0F)
        let sb = ConservativeBounds{
          X: v.Bounds.X + v.OffsetX - ex, Y: v.Bounds.Y + v.OffsetY - ex,
          Width: v.Bounds.Width + ex + ex, Height: v.Bounds.Height + ex + ex,
        }
        TransformedBounds(frame, sb, v.TransformIndex)
      }
      default: nil
    }
  }

  private func EmitTextSegment(
    cmd VkCommandBuffer, v CachedTextSegmentRefRecord, clipChain int32, frame SceneFrame) {
    let rectScissor = ActiveScissorChainId(false)
    if prepass { return }
    guard let _ = textAtlases else { throw NotSupportedException("No text atlas pipeline") }
    let seg = ValidateTextSegment(v, clipChain, frame)
    if v.Bounds.IsEmpty { return }
    let scroll = ResolveScroll(frame, v.TransformIndex)
    let tb = paddedBounds(
      v.Bounds.X * scaleX - scroll.PixelX, v.Bounds.Y * scaleY - scroll.PixelY,
      v.Bounds.Right * scaleX - scroll.PixelX, v.Bounds.Bottom * scaleY - scroll.PixelY)
    let unclipped = TextUnclipped(frame, tb, clipChain, rectScissor)
    if !inOccludedBand && seg.EffectMode == 0u && batch.TextCount == 0u {
      if pendingPathCount > 0 && PendingPathsOverlap(tb) { FlushPendingDraws(cmd) }
      if pendingTextCount >= pendingTexts.Length { FlushPendingDraws(cmd) }
      if pendingTextCount > 0 && !pendingTextAnyOverlap && PendingTextsOverlap(tb) {
        pendingTextAnyOverlap = true
      }
      let idx = pendingTextCount
      pendingTexts[idx] = PendingTextDraw{
        Record: v, Segment: seg, ClipChain: clipChain,
        RectScissor: rectScissor, ScrollX: scroll.PixelX, ScrollY: scroll.PixelY,
        Unclipped: unclipped,
      }
      pendingTextBounds[idx] = tb
      pendingTextUnion = idx == 0 ? tb : unionClip(pendingTextUnion, tb)
      pendingTextCount = idx + 1
      return
    }
    if HasPendingDraws() { FlushPendingDraws(cmd) } else { FlushPrimBatch(cmd) }
    EmitTextSegmentNow(cmd, v, seg, clipChain, rectScissor, scroll.PixelX, scroll.PixelY, unclipped)
  }

  private func DrainPendingPaths(cmd VkCommandBuffer) {
    let count = pendingPathCount
    pendingPathCount = 0
    for i in 0 ... count {
      let item = pendingPaths[i]
      QueuePathRange(cmd, item.FirstRec, item.Count, item.Stroke, item.Fast)
    }
    FlushPrimBatch(cmd)
  }

  private func DrainPendingTexts(cmd VkCommandBuffer) {
    let count = pendingTextCount
    let anyOverlap = pendingTextAnyOverlap
    pendingTextCount = 0
    pendingTextAnyOverlap = false
    if !anyOverlap && count > 1 {
      let firstU = pendingTexts[0].Unclipped
      var mixed = false
      for i in 1 ... count {
        if pendingTexts[i].Unclipped != firstU {
          mixed = true
          break
        }
      }
      if mixed {
        for i in 0 ... count {
          if pendingTexts[i].Unclipped {
            let item = pendingTexts[i]
            pendingTexts[i].Segment = nil
            EmitTextSegmentNow(cmd, item.Record, item.Segment!!, item.ClipChain,
              item.RectScissor, item.ScrollX, item.ScrollY, true)
          }
        }
        for i in 0 ... count {
          if let seg = pendingTexts[i].Segment {
            let item = pendingTexts[i]
            pendingTexts[i].Segment = nil
            EmitTextSegmentNow(cmd, item.Record, seg, item.ClipChain,
              item.RectScissor, item.ScrollX, item.ScrollY, false)
          }
        }
        return
      }
    }
    for i in 0 ... count {
      let item = pendingTexts[i]
      pendingTexts[i].Segment = nil
      EmitTextSegmentNow(cmd, item.Record, item.Segment!!, item.ClipChain,
        item.RectScissor, item.ScrollX, item.ScrollY, item.Unclipped)
    }
  }

  private func EmitTextSegmentNow(
    cmd VkCommandBuffer, v CachedTextSegmentRefRecord, seg VulkanRetainedTextSegment,
    clipChain int32, rectScissor uint32, scrollX float32, scrollY float32, unclipped bool) {
    guard let atlases = textAtlases else { throw NotSupportedException("No text atlas pipeline") }
    let hasPath = (clipChain > 0 && scissorTable.ChainHasPathBand(uint32(clipChain)))
      || scissorTable.ChainHasPathBand(rectScissor)
    let canFast = seg.EffectMode == 0u && !hasPath
    let layout = Layout(VulkanPipelineLayoutId.Text)
    for i in 0 ... seg.RunCount {
      let run = seg.Runs[i]
      let p = run.PipelineKind == 0u
        ? Pipe(canFast && seg.Records[run.FirstInstance].glyphInput_y == 0u
          ? (unclipped ? VulkanBuiltInPipeline.TextUnclipped : VulkanBuiltInPipeline.TextFast)
          : VulkanBuiltInPipeline.Text)
        : Pipe(VulkanBuiltInPipeline.TextPaint)
      if p == VkPipeline.Null { throw NotSupportedException("Text pipeline unavailable") }
      let gFirst = uint64(v.FirstInstance) + uint64(run.FirstInstance)
      vkRng(gFirst <= uint64(uint32.MaxValue), "text instance")
      let cnt = uint32(run.InstanceCount)
      let first = textData.AppendOrderRange(uint32(gFirst), cnt)
      if batch.TextCount > 0u && batch.TextPipe == p && SameResourceId(batch.TextAtlas, run.AtlasId)
        && batch.TextScrollX == scrollX && batch.TextScrollY == scrollY
        && (unclipped || batch.TextScissor == rectScissor)
        && uint64(batch.TextFirst) + uint64(batch.TextCount) == uint64(first) {
        if cnt > uint32.MaxValue - batch.TextCount {
          throw OverflowException("Text batch instance overflow")
        }
        batch.TextCount += cnt
        continue
      }
      FlushTextBatch(cmd)
      EnsureDescriptorLayout(layout)
      EnsureClipDesc(cmd, layout, 1u)
      if !textDesc.Matches(layout, slotIdx) {
        textData.Bind(cmd, layout, 2u)
        textDesc.Set(layout, slotIdx)
        batch.DescChanges++
      }
      if !batch.TextPushValid || batch.TextScrollX != scrollX
        || batch.TextScrollY != scrollY || batch.TextScissor != rectScissor {
        let (sx, sy) = PhysScale()
        var push = HbGpuTextFrameConstants{
          viewport_x: float32(view.PhysExtent.width), viewport_y: float32(view.PhysExtent.height),
          viewport_z: scaleX * sx, viewport_w: scaleY * sy,
          origin_x: view.OriginX * sx, origin_y: view.OriginY * sy,
          origin_z: -scrollX * sx, origin_w: -scrollY * sy,
          scissor_x: rectScissor, scissor_y: ActivePreTransform(),
        }
        vk.vkCmdPushConstants(
          cmd, layout, uint32(VkConstants.VK_SHADER_STAGE_VERTEX_BIT), 0u, TextPushBytes, *void(&push))
        batch.TextPushValid = true
      }
      if !textBound || !SameResourceId(textAtlasId, run.AtlasId) {
        atlases.Resolve(run.AtlasId).BindDescriptor(cmd, layout)
        batch.DescChanges++
        textBound = true
        textAtlasId = run.AtlasId
      }
      BindBatchPipe(cmd, p, false)
      batch.TextPipe = p
      batch.TextAtlas = run.AtlasId
      batch.TextFirst = first
      batch.TextCount = cnt
      batch.TextScrollX = scrollX
      batch.TextScrollY = scrollY
      batch.TextScissor = rectScissor
    }
  }

  private func ValidateTextSegment(
    v CachedTextSegmentRefRecord, clipChain int32, frame SceneFrame) VulkanRetainedTextSegment {
    guard let atlases = textAtlases else { throw NotSupportedException("No text atlas pipeline") }
    if Layout(VulkanPipelineLayoutId.Text) == VkPipelineLayout.Null { throw NotSupportedException("No text atlas pipeline") }
    vkBounds(v.Bounds)
    vkArg(clipChain >= 0 && clipChain < frame.ClipChainCount
      && v.TransformIndex >= -1 && v.TransformIndex < frame.TransformCount
      && v.SegmentId != 0uL && v.SegmentVersion != 0uL && v.GlyphCount > 0
      && v.FirstInstance >= 0 && uint64(v.FirstInstance) <= uint64(uint32.MaxValue),
      "cached text segment reference is invalid")
    guard let seg = v.Segment else { throw ArgumentNullException("segment") }
    vkArg(VulkanRetainedTextValidation.ValidReferenceStorage(v, seg)
      && seg.ClipChainId >= 0 && seg.AtlasGeneration == resGen, "cached text segment is invalid")
    vkBounds(seg.Bounds)
    vkArg(VulkanRetainedTextValidation.SameBounds(v.Bounds, seg.Bounds),
      "cached text segment bounds mismatch")
    vkRng(uint64(v.FirstInstance) + uint64(seg.RecordCount) <= uint64(uint32.MaxValue) + 1uL,
      "cached text global instance range")
    if seg.RendererValidationCacheEligible && seg.RendererValidationValid
      && seg.RendererValidationVersion == seg.Version
      && seg.RendererValidationAtlasGeneration == resGen { return seg }
    var exp = 0
    for i in 0 ... seg.RunCount {
      let run = seg.Runs[i]
      vkArg(run.FirstInstance >= 0 && run.FirstInstance == exp && run.InstanceCount > 0
        && run.InstanceCount <= seg.RecordCount - exp && run.PipelineKind <= 1u
        && run.AtlasId.IsValid && run.AtlasId.Kind == SceneResourceKind.Atlas,
        "cached text segment run is invalid")
      let atlasBytes = uint64(atlases.Resolve(run.AtlasId).TexelCount) * 8uL
      vkRng(run.ByteRangeEnd != 0uL && (run.ByteRangeEnd & 7uL) == 0uL
        && run.ByteRangeEnd <= atlasBytes, "cached text atlas range")
      let s = seg.Records[run.FirstInstance]
      vkArg(s.glyphInput_z == uint32(seg.ClipChainId) && s.glyphInput_y <= 3u,
        "cached text segment mirror is invalid")
      exp = run.FirstInstance + run.InstanceCount
    }
    vkArg(exp == seg.RecordCount, "cached text runs do not partition")
    seg.RendererValidationVersion = seg.Version
    seg.RendererValidationAtlasGeneration = resGen
    seg.RendererValidationValid = true
    return seg
  }

  private func Localize(t PrimitiveTransform) PrimitiveTransform -> PrimitiveTransform{
    A: t.A, B: t.B, C: t.C, D: t.D, TX: t.TX - view.OriginX, TY: t.TY - view.OriginY,
  }

  private func FillTransform(
    ref push VulkanPrimitiveGpuRecord, b ConservativeBounds, t PrimitiveTransform, keepOrigin bool = false) {
    let l = Localize(t)
    let (w, h) = (float32(view.Extent.width), float32(view.Extent.height))
    push.rect_z = b.Width
    push.rect_w = b.Height
    let t0x = 2.0F * l.A / w
    let t0y = 2.0F * l.C / w
    let t1x = 2.0F * l.B / h
    let t1y = 2.0F * l.D / h
    let (t0z, t1z) = if keepOrigin {
      push.rect_x = b.X
      push.rect_y = b.Y
      (2.0F * l.TX / w - 1.0F, 2.0F * l.TY / h - 1.0F)
    } else {
      push.rect_x = 0.0F
      push.rect_y = 0.0F
      (2.0F * (l.A * b.X + l.C * b.Y + l.TX) / w - 1.0F,
        2.0F * (l.B * b.X + l.D * b.Y + l.TY) / h - 1.0F)
    }
    push.transform0_w = 0.0F
    push.transform1_w = 0.0F
    switch ActivePreTransform() {
      case 1u {
        push.transform0_x = t1x
        push.transform0_y = t1y
        push.transform0_z = t1z
        push.transform1_x = -t0x
        push.transform1_y = -t0y
        push.transform1_z = -t0z
      }
      case 2u {
        push.transform0_x = -t0x
        push.transform0_y = -t0y
        push.transform0_z = -t0z
        push.transform1_x = -t1x
        push.transform1_y = -t1y
        push.transform1_z = -t1z
      }
      case 3u {
        push.transform0_x = -t1x
        push.transform0_y = -t1y
        push.transform0_z = -t1z
        push.transform1_x = t0x
        push.transform1_y = t0y
        push.transform1_z = t0z
      }
      default {
        push.transform0_x = t0x
        push.transform0_y = t0y
        push.transform0_z = t0z
        push.transform1_x = t1x
        push.transform1_y = t1y
        push.transform1_z = t1z
      }
    }
  }

  private func PhysScale() (float32, float32) ->
    (float32(view.PhysExtent.width) / float32(view.Extent.width),
      float32(view.PhysExtent.height) / float32(view.Extent.height))

  private func ActiveScissorChainId(useDraw bool = true) uint32 ->
    view.ForceZeroScissor ? 0u : scissorTable.ResolveChainId(rectClipStack[clipDepth - 1],
      useDraw ? drawClipChain : 0, view.OriginX, view.OriginY, view.Extent, view.PhysExtent, ActivePreTransform())

  private func BindDesc(cmd VkCommandBuffer, layout VkPipelineLayout, idx uint32, s VkDescriptorSet) {
    var set = s
    vk.vkCmdBindDescriptorSets(cmd, VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS, layout, idx, 1u, &set, 0u, nil)
    batch.DescChanges++
  }

  private func BindDescPair(
    cmd VkCommandBuffer, layout VkPipelineLayout, a VkDescriptorSet, b VkDescriptorSet) {
    let sets *VkDescriptorSet = stackalloc[2]VkDescriptorSet
    sets[0] = a
    sets[1] = b
    vk.vkCmdBindDescriptorSets(cmd, VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS, layout, 0u, 2u, sets, 0u, nil)
    batch.DescChanges++
  }

  private func EnsureClipDesc(cmd VkCommandBuffer, layout VkPipelineLayout, idx uint32) {
    if clipDesc.Matches(layout, slotIdx) { return }
    scissorTable.Bind(cmd, layout, idx)
    clipDesc.Set(layout, slotIdx)
    batch.DescChanges++
  }

  private func EnsurePrimDesc(cmd VkCommandBuffer, layout VkPipelineLayout) {
    if primDesc.Matches(layout, slotIdx) { return }
    let idx = layout == Layout(VulkanPipelineLayoutId.ShaderEffect) ? 3u : 2u
    if layout == PrimLayout() { primData.BindBatched(cmd, layout, idx) }
    else { primData.BindRecordBuffer(cmd, layout, idx) }
    primDesc.Set(layout, slotIdx)
    batch.DescChanges++
  }

  private func ClearSampled() { sampled = RendererSampledState{} }

  private func ClearStageDescriptors() {
    ClearSampled()
    textBound = false
    textAtlasId = ResourceId{}
  }

  private func EnsureDescriptorLayout(layout VkPipelineLayout) {
    if boundLayout == layout { return }
    boundLayout = layout
    boundPyramid = nil
    strokeBound = false
    clipDesc.Reset()
    primDesc.Reset()
    textDesc.Reset()
    batch.PassValid = false
    batch.TextPushValid = false
    ClearStageDescriptors()
  }

  private func SameResourceId(a ResourceId, b ResourceId) bool ->
    a.Kind == b.Kind && a.LogicalId == b.LogicalId && a.Version == b.Version

  private func PushClip(idx int32) {
    vkCheck(clipDepth < clipStack.Length, "Clip stack overflow")
    clipStack[clipDepth] = clipStack[clipDepth - 1]
    rectClipStack[clipDepth] = idx
    clipDepth++
  }

  private func PopClip() {
    vkCheck(clipDepth > 1, "Clip stack underflow")
    clipDepth--
  }

  private func Intersect(a PrimitiveClip, b PrimitiveClip) PrimitiveClip {
    let (l, t) = (Math.Max(a.Left, b.Left), Math.Max(a.Top, b.Top))
    return PrimitiveClip{
      Left: l, Top: t,
      Right: Math.Max(l, Math.Min(a.Right, b.Right)),
      Bottom: Math.Max(t, Math.Min(a.Bottom, b.Bottom)),
    }
  }

  private func SetScissor(cmd VkCommandBuffer, v PrimitiveClip, drainDeferred bool = true) {
    if drainDeferred { FlushPendingDraws(cmd) }
    else {
      FlushPrimBatch(cmd)
      FlushTextBatch(cmd)
    }
    let (sx, sy) = PhysScale()
    let (ox, oy) = (int32(MathF.Floor(float32(v.Left) * sx)), int32(MathF.Floor(float32(v.Top) * sy)))
    var sc = VulkanPreTransform.TransformRect(VkRect2D{
      offset: VkOffset2D{ x: ox, y: oy },
      extent: VkExtent2D{
        width: uint32(Math.Max(0, int32(MathF.Ceiling(float32(v.Right) * sx)) - ox)),
        height: uint32(Math.Max(0, int32(MathF.Ceiling(float32(v.Bottom) * sy)) - oy)),
      },
    }, view.PhysExtent, ActivePreTransform())
    vk.vkCmdSetScissor(cmd, 0u, 1u, &sc)
  }

  private func ResolveTransformEntry(frame SceneFrame, idx int32) ResolvedTransformEntry {
    if idx == -1 {
      let id = PrimitiveTransform{ A: 1.0F, D: 1.0F }
      return ResolvedTransformEntry{ World: id, Content: id }
    }
    reqIdx(idx, frame.TransformCount, "transform index")
    if resTrans[idx].Stamp == transStamp { return resTrans[idx] }
    var content = PrimitiveTransform{ A: 1.0F, D: 1.0F }
    var (sx, sy, px, py) = (0.0F, 0.0F, 0.0F, 0.0F)
    var (key, cur, steps) = (0uL, idx, 0)
    while cur >= 0 {
      vkCheck(cur < frame.TransformCount && steps < frame.TransformCount, "Invalid transform chain")
      let v = frame.Transforms[cur]
      ValidateTransformRecord(v, frame.TransformCount)
      if v.IsScrollPlacement {
        sx += v.TX
        sy += v.TY
        px += v.ScrollPixelX
        py += v.ScrollPixelY
        let lk = v.ScrollOwnerId != 0uL ? v.ScrollOwnerId : (uint64(cur + 1) | 0x8000000000000000uL)
        key = key == 0uL ? lk : ((key ^ lk) * 1099511628211uL)
        if key == 0uL { key = 1uL }
      } else {
        content = PrimitiveTransform{
          A: v.A * content.A + v.C * content.B, B: v.B * content.A + v.D * content.B,
          C: v.A * content.C + v.C * content.D, D: v.B * content.C + v.D * content.D,
          TX: v.A * content.TX + v.C * content.TY + v.TX,
          TY: v.B * content.TX + v.D * content.TY + v.TY,
        }
      }
      cur = v.ParentIndex
      steps++
    }
    var world = content
    world.TX -= sx
    world.TY -= sy
    vkFin4(world.A, world.B, world.C, world.D, "resolved transform")
    vkFin(world.TX, "resolved transform")
    vkFin(world.TY, "resolved transform")
    let e = ResolvedTransformEntry{
      World: world, Content: content, Scroll: ScrollTranslation(sx, sy, px, py),
      ScrollKey: key, Stamp: transStamp,
    }
    resTrans[idx] = e
    return e
  }

  private func ResolveTransform(frame SceneFrame, idx int32) PrimitiveTransform ->
    ResolveTransformEntry(frame, idx).World
  private func ResolveContentTransform(frame SceneFrame, idx int32) PrimitiveTransform ->
    ResolveTransformEntry(frame, idx).Content
  private func ResolveScroll(frame SceneFrame, idx int32) ScrollTranslation ->
    ResolveTransformEntry(frame, idx).Scroll

  private func ResolveTransformSlot(frame SceneFrame, idx int32) uint32 {
    if idx == -1 { return 0u }
    let e = ResolveTransformEntry(frame, idx)
    return e.ScrollKey == 0uL ? 0u : primData.ResolveTransformSlot(e.ScrollKey, e.Scroll.X, e.Scroll.Y)
  }

  private func IsContiguous(batched bool, next uint32) bool ->
    batch.RecCount > 0u && batch.Batched == batched
      && uint64(batch.FirstRec) + uint64(batch.RecCount) == uint64(next)

  private func PipeUsesSampled(p VkPipeline) bool ->
    !p.IsNull && (p == primitivePipelines.PeekPipeline(VulkanBuiltInPipeline.BatchedUiFast)
      || p == primitivePipelines.PeekPipeline(VulkanBuiltInPipeline.BatchedUi))

  private func PipeUsesStroke(p VkPipeline) bool ->
    !p.IsNull && (p == primitivePipelines.PeekPipeline(VulkanBuiltInPipeline.BatchedUi)
      || p == primitivePipelines.PeekPipeline(VulkanBuiltInPipeline.PathStroke))

  private func BindBatchPipe(cmd VkCommandBuffer, p VkPipeline, batched bool) {
    if activePipe == p { return }
    vk.vkCmdBindPipeline(cmd, VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS, p)
    batch.PipeChanges++
    activePipe = p
    if batched {
      if !PipeUsesSampled(p) { ClearSampled() }
      if !PipeUsesStroke(p) { strokeBound = false }
    }
  }

  private func SelectSolidBoxPipe(frame SceneFrame, v SolidBoxRecord, db PrimitiveClip?) VkPipeline {
    if prepass { return VkPipeline.Null }
    if (v.Color & 255u) == 255u && v.Opacity >= 1.0F
      && (view.ForceZeroScissor || ActiveScissorChainId() == 0u)
      && view.PhysExtent.width == view.Extent.width && view.PhysExtent.height == view.Extent.height {
      let t = ResolveTransform(frame, v.TransformIndex)
      if t.B == 0.0F && t.C == 0.0F && t.A > 0.0F && t.D > 0.0F {
        if v.SnapToPixels {
          return Pipe(VulkanBuiltInPipeline.BatchedUiOpaque)
        }
        let x0 = t.A * v.Bounds.X + t.TX
        let y0 = t.D * v.Bounds.Y + t.TY
        let x1 = t.A * v.Bounds.Right + t.TX
        let y1 = t.D * v.Bounds.Bottom + t.TY
        if x0 == MathF.Truncate(x0) && y0 == MathF.Truncate(y0)
          && x1 == MathF.Truncate(x1) && y1 == MathF.Truncate(y1) {
          return Pipe(VulkanBuiltInPipeline.BatchedUiOpaque)
        }
      }
    }
    return SelectFlatPipeFor(frame, db)
  }

  private func WriteGradBand(ref push VulkanPrimitiveGpuRecord, x float32, y float32, z float32, w float32) {
    push.stopPositions_z = x
    push.stopPositions_w = y
    push.packedColorsExtra_x = BitConverter.SingleToUInt32Bits(z)
    push.packedColorsExtra_y = BitConverter.SingleToUInt32Bits(w)
    WritePrepassRecord(ref push)
  }

  private func SelectLinearGradientPipe(frame SceneFrame, v LinearGradientRecord, db PrimitiveClip?) VkPipeline {
    if prepass { return VkPipeline.Null }
    if v.StopCount != 2 { return SelectBatchedPipe() }
    if maxRadius4(v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight, v.RadiusBottomLeft) == 0.0F
      && IsOpaqueTwoStopLinear(frame, v)
      && (view.ForceZeroScissor || ActiveScissorChainId() == 0u)
      && view.PhysExtent.width == view.Extent.width && view.PhysExtent.height == view.Extent.height {
      let t = ResolveTransform(frame, v.TransformIndex)
      if t.B == 0.0F && t.C == 0.0F && t.A > 0.0F && t.D > 0.0F {
        let x0 = t.A * v.Bounds.X + t.TX
        let y0 = t.D * v.Bounds.Y + t.TY
        let x1 = t.A * v.Bounds.Right + t.TX
        let y1 = t.D * v.Bounds.Bottom + t.TY
        if x0 == MathF.Truncate(x0) && y0 == MathF.Truncate(y0)
          && x1 == MathF.Truncate(x1) && y1 == MathF.Truncate(y1) {
          return Pipe(VulkanBuiltInPipeline.BatchedUiOpaqueGrad)
        }
      }
    }
    return SelectFlatPipeFor(frame, db)
  }

  private func BoundsInsideClipInterior(frame SceneFrame, db PrimitiveClip?) bool {
    if view.ForceZeroScissor || ActiveScissorChainId() == 0u { return true }
    if layerDepth != 0 || view.PhysExtent.width != view.Extent.width
      || view.PhysExtent.height != view.Extent.height { return false }
    guard let b = db else { return false }
    let clipInt = ShaderClipInterior(frame, rectClipStack[clipDepth - 1], drawClipChain)
    return !isEmptyClip(clipInt)
      && b.Left >= clipInt.Left && b.Top >= clipInt.Top
      && b.Right <= clipInt.Right && b.Bottom <= clipInt.Bottom
  }

  private func TextUnclipped(frame SceneFrame, tb PrimitiveClip, clipChain int32, rectScissor uint32) bool {
    if view.ForceZeroScissor || (clipChain == 0 && rectScissor == 0u) { return true }
    if layerDepth != 0 || view.PhysExtent.width != view.Extent.width
      || view.PhysExtent.height != view.Extent.height { return false }
    let clipInt = ShaderClipInterior(frame, rectClipStack[clipDepth - 1], clipChain)
    return !isEmptyClip(clipInt)
      && tb.Left >= clipInt.Left && tb.Top >= clipInt.Top
      && tb.Right <= clipInt.Right && tb.Bottom <= clipInt.Bottom
  }

  private func IsFlatPipe(p VkPipeline) bool {
    if p.IsNull { return false }
    let u = primitivePipelines.PeekPipeline(VulkanBuiltInPipeline.BatchedUiFlatUnclipped)
    let f = primitivePipelines.PeekPipeline(VulkanBuiltInPipeline.BatchedUiFlat)
    return (!u.IsNull && p == u) || (!f.IsNull && p == f)
  }

  private func SelectFlatPipeFor(frame SceneFrame, db PrimitiveClip?) VkPipeline {
    if prepass { return VkPipeline.Null }
    let hasPath = !view.ForceZeroScissor && drawClipChain > 0
      && scissorTable.ChainHasPathBand(uint32(drawClipChain))
    if hasPath { return Pipe(VulkanBuiltInPipeline.BatchedUi) }
    return Pipe(BoundsInsideClipInterior(frame, db)
      ? VulkanBuiltInPipeline.BatchedUiFlatUnclipped : VulkanBuiltInPipeline.BatchedUiFlat)
  }

  private func SelectShadowPipe(frame SceneFrame, v ShadowRecord, db PrimitiveClip?) VkPipeline {
    if prepass { return VkPipeline.Null }
    if v.MaskIndex >= 0 { return Pipe(VulkanBuiltInPipeline.BatchedUi) }
    let hasPath = !view.ForceZeroScissor && drawClipChain > 0
      && scissorTable.ChainHasPathBand(uint32(drawClipChain))
    if hasPath { return Pipe(VulkanBuiltInPipeline.BatchedUi) }
    return Pipe(!v.Inset && BoundsInsideClipInterior(frame, db)
      ? VulkanBuiltInPipeline.BatchedUiShadow : VulkanBuiltInPipeline.BatchedUiFast)
  }

  private func SelectBatchedPipe() VkPipeline {
    if prepass { return VkPipeline.Null }
    let hasPath = !view.ForceZeroScissor && drawClipChain > 0
      && scissorTable.ChainHasPathBand(uint32(drawClipChain))
    return Pipe(hasPath ? VulkanBuiltInPipeline.BatchedUi : VulkanBuiltInPipeline.BatchedUiFast)
  }

  private func AddPending(n uint32) {
    if n > uint32.MaxValue - batch.RecCount { throw OverflowException("Primitive batch overflow") }
    batch.RecCount += n
  }

  private func StartBatch(
    cmd VkCommandBuffer, p VkPipeline, layout VkPipelineLayout, clipSet uint32,
    first uint32, n uint32, batched bool) {
    FlushPrimBatch(cmd)
    FlushTextBatch(cmd)
    EnsureDescriptorLayout(layout)
    EnsurePrimDesc(cmd, layout)
    if clipSet != uint32.MaxValue { EnsureClipDesc(cmd, layout, clipSet) }
    batch.Pipe = p
    batch.FirstRec = first
    batch.RecCount = n
    batch.Batched = batched
    batch.HasSampled = false
  }

  private func QueuePathRange(cmd VkCommandBuffer, first uint32, n uint32, stroke bool, fast bool) {
    if n == 0u { return }
    let target = Pipe(stroke ? VulkanBuiltInPipeline.PathStroke
      : (fast ? VulkanBuiltInPipeline.PathFast : VulkanBuiltInPipeline.Path))
    let fastP = primitivePipelines.PeekPipeline(VulkanBuiltInPipeline.PathFast)
    let pathP = primitivePipelines.PeekPipeline(VulkanBuiltInPipeline.Path)
    let strokeP = primitivePipelines.PeekPipeline(VulkanBuiltInPipeline.PathStroke)
    let drawFirst = primData.AppendDrawOrder(first, n)
    if IsContiguous(true, drawFirst) && (batch.Pipe == target
      || (!fast && !pathP.IsNull && batch.Pipe == pathP)
      || (!fast && !strokeP.IsNull && batch.Pipe == strokeP)) {
      if stroke && !pathP.IsNull && batch.Pipe == pathP { batch.Pipe = target }
      AddPending(n)
      return
    }
    StartBatch(cmd, target, PrimLayout(), 1u, drawFirst, n, true)
  }

  private func QueuePathDraw(cmd VkCommandBuffer, stroke bool, fast bool, n uint32) {
    if n == 0u { return }
    QueuePathRange(cmd, primOrdinal, n, stroke, fast)
    primOrdinal += n
  }

  private func QueuePrimRange(
    cmd VkCommandBuffer, p VkPipeline, layout VkPipelineLayout, clipSet uint32, first uint32, n uint32) {
    if n == 0u { return }
    let batched = layout == PrimLayout()
    let drawFirst = batched ? primData.AppendDrawOrder(first, n) : first
    if IsContiguous(batched, drawFirst) && batch.Pipe == p { AddPending(n) }
    else { StartBatch(cmd, p, layout, clipSet, drawFirst, n, batched) }
  }

  private func QueuePrimDraw(
    cmd VkCommandBuffer, p VkPipeline, layout VkPipelineLayout, clipSet uint32, n uint32 = 1u) {
    if n == 0u { return }
    QueuePrimRange(cmd, p, layout, clipSet, primOrdinal, n)
    primOrdinal += n
  }

  private func QueueDirectDraw(
    cmd VkCommandBuffer, p VkPipeline, layout VkPipelineLayout, clipSet uint32) {
    let slot = NextDirectSlot()
    if IsContiguous(false, slot) && batch.Pipe == p {
      AddPending(1u)
      return
    }
    StartBatch(cmd, p, layout, clipSet, slot, 1u, false)
  }

  private func BeginSampledSlot(cmd VkCommandBuffer, bound bool, out layout VkPipelineLayout, out p VkPipeline) {
    layout = PrimLayout()
    p = SelectBatchedPipe()
    let drawFirst = primData.AppendDrawOrder(primOrdinal, 1u)
    if IsContiguous(true, drawFirst) && batch.Pipe == p && (!batch.HasSampled || bound) {
      EnsureDescriptorLayout(layout)
    } else { StartBatch(cmd, p, layout, 1u, drawFirst, 0u, true) }
  }

  private func QueueSampledImage(
    cmd VkCommandBuffer, imgId ResourceId, sampId ResourceId, mode VulkanImageSamplerMode) {
    let bound = sampled.Bound && sampled.Target == nil && SameResourceId(sampled.ImageId, imgId)
      && SameResourceId(sampled.SamplerId, sampId) && sampled.Mode == mode && sampled.Gen == resGen
    BeginSampledSlot(cmd, bound, out var layout, out var p)
    if !bound || !sampled.Bound {
      BindBatchPipe(cmd, p, true)
      imgs!!.BindDescriptor(cmd, layout, imgId, sampId, mode, resGen)
      batch.DescChanges++
      sampled = RendererSampledState{
        Bound: true, ImageId: imgId, SamplerId: sampId, Mode: mode, Gen: resGen,
      }
    }
    batch.HasSampled = true
    AddPending(1u)
    primOrdinal++
  }

  private func QueueSampledTarget(cmd VkCommandBuffer, target VulkanOffscreenLayerTarget) {
    let bound = sampled.Bound && Object.ReferenceEquals(sampled.Target, target)
    BeginSampledSlot(cmd, bound, out var layout, out var p)
    if !bound || !sampled.Bound {
      BindBatchPipe(cmd, p, true)
      BindDesc(cmd, layout, 0u, target.DescriptorSet)
      sampled = RendererSampledState{ Bound: true, Target: target }
    }
    batch.HasSampled = true
    AddPending(1u)
    primOrdinal++
  }

  private func FlushOverlappingPending(cmd VkCommandBuffer, b PrimitiveClip) {
    if PendingTextsOverlap(b) {
      FlushPendingDraws(cmd)
    } else if PendingPathsOverlap(b) {
      FlushPrimBatch(cmd)
      if pendingFlatCount > 0 { DrainPendingFlats(cmd) }
      DrainPendingPaths(cmd)
    } else if PendingFlatsOverlap(b) {
      FlushPrimBatch(cmd)
      DrainPendingFlats(cmd)
    }
  }

  private func FlushPendingDraws(cmd VkCommandBuffer) {
    FlushPrimBatch(cmd)
    if pendingFlatCount > 0 { DrainPendingFlats(cmd) }
    if pendingPathCount > 0 { DrainPendingPaths(cmd) }
    if pendingTextCount > 0 { DrainPendingTexts(cmd) }
    FlushTextBatch(cmd)
  }

  private func FlushPrimBatch(cmd VkCommandBuffer) {
    if batch.RecCount == 0u { return }
    let v0 = uint64(batch.FirstRec) * uint64(PrimVertCount)
    if v0 > uint64(uint32.MaxValue) { throw OverflowException("Primitive batch vertex overflow") }
    BindBatchPipe(cmd, batch.Pipe, batch.Batched)
    if batch.Batched {
      let layout = PrimLayout()
      if PipeUsesSampled(batch.Pipe) && !sampled.Bound {
        BindDesc(cmd, layout, 0u, fb.ImgSet)
        sampled = RendererSampledState{ Bound: true }
      }
      if PipeUsesStroke(batch.Pipe) && !strokeBound {
        if let sd = strokeData && sd.HasStrokes {
          sd.Bind(cmd, layout, 3u)
          batch.DescChanges++
        } else { BindDesc(cmd, layout, 3u, fb.StrokeSet) }
        strokeBound = true
      }
      var pass = BatchedPrimitivePassConstants{
        targetTransform_x: view.OriginX, targetTransform_y: view.OriginY,
        targetTransform_z: 2.0F / float32(view.Extent.width),
        targetTransform_w: 2.0F / float32(view.Extent.height),
        ditherOffset_x: view.DitherX, ditherOffset_y: view.DitherY,
        ditherOffset_z: float32(ActivePreTransform()),
      }
      if !batch.PassValid || !samePass(batch.Pass, pass) {
        vk.vkCmdPushConstants(
          cmd, layout, uint32(VkConstants.VK_SHADER_STAGE_VERTEX_BIT), 0u, 32u, *void(&pass))
        batch.PassValid = true
        batch.Pass = pass
      }
    }
    vk.vkCmdDraw(cmd, PrimVertCount, batch.RecCount, uint32(v0), 0u)
    batch.DrawCalls++
    batch.RecCount = 0u
    batch.Batched = false
    batch.HasSampled = false
  }

  private func FlushTextBatch(cmd VkCommandBuffer) {
    if batch.TextCount == 0u { return }
    vk.vkCmdDraw(cmd, 6u, batch.TextCount, 0u, batch.TextFirst)
    batch.DrawCalls++
    batch.TextCount = 0u
  }
}
