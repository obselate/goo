package Goo

import System

internal unsafe partial class VulkanPrimitiveRenderer {
  private const OcclusionNone int32 = -1
  private const OcclusionCovered int32 = -2
  private const InitialOccluderCapacity int32 = 8
  private const OccluderMinimumPixels int64 = 65536L
  private const OccludedBandMinimumPixels int64 = 65536L
  private const OccluderEdgeMarginPixels float32 = 2.0F
  private const ShadowExteriorMarginPixels float32 = 3.0F
  private const OccludedBoundsPaddingPixels float32 = 2.0F

  private var occlusionPlan []int32 = [1]int32
  private var occlusionDrawSegments []int32 = [1]int32
  private var occlusionDrawRectClips []int32 = [1]int32
  private var occlusionRectClipStack []int32 = [1]int32
  private var rectClipPixelStamps []int32 = [1]int32
  private var rectClipPixels []PrimitiveClip = [1]PrimitiveClip
  private var rectClipDepths []int32 = [1]int32
  private var rectClipPixelStamp int32
  private var occluderRects []PrimitiveClip = [InitialOccluderCapacity]PrimitiveClip
  private var occluderDraws []int32 = [InitialOccluderCapacity]int32
  private var occluderSegments []int32 = [InitialOccluderCapacity]int32
  private var occluderCount int32
  private var maxOccluderDraw int32 = -1
  private var plannedOcclusionDrawCount int32
  private var skippedOcclusionDrawCount int32
  private let occlusionBands []PrimitiveClip = [4]PrimitiveClip

  internal prop LastOccluderCountForTest int32 { get -> occluderCount }
  internal prop LastSkippedOcclusionDrawCountForTest int32 { get -> skippedOcclusionDrawCount }

  /// Plans root-target draws that leave no visible pixels or can be clipped around a later opaque box.
  /// A draw is only planned against occluders recorded before the next read of the root target.
  private func PlanOcclusion(frame SceneFrame, damage PrimitiveClip) {
    occlusionDrawSegments = GrowArray(occlusionDrawSegments, 0, frame.DrawRefCount, 64)
    occlusionDrawRectClips = GrowArray(occlusionDrawRectClips, 0, frame.DrawRefCount, 64)
    rectClipPixels = GrowArray(rectClipPixels, 0, frame.RectClipCount, 16)
    rectClipDepths = GrowArray(rectClipDepths, 0, frame.RectClipCount, 16)
    rectClipPixelStamps = GrowArray(rectClipPixelStamps, 0, frame.RectClipCount, 16)
    rectClipPixelStamp = if rectClipPixelStamp == Int32.MaxValue {
      1
    } else {
      rectClipPixelStamp + 1
    }
    if rectClipPixelStamp == 1 {
      Array.Clear(rectClipPixelStamps)
    }
    skippedOcclusionDrawCount = 0
    CollectOccluders(frame, damage)
    PlanOccludedDraws(frame, damage)
  }

  private func CollectOccluders(frame SceneFrame, damage PrimitiveClip) {
    occluderCount = 0
    maxOccluderDraw = -1
    var depth int32 = 0
    var segment int32 = 0
    var rectClipDepth int32 = 0
    var chunkIndex int32 = 0
    var layerComposesOpaque = false
    var layerOpaque = PrimitiveClip{}
    let fullResolutionLayers = (layerPool?.LayerResolutionShift ?? 0) == 0
    let minArea = float32(OccluderMinimumPixels)
    for drawIndex in 0 ... frame.DrawRefCount {
      let reference = frame.DrawRefs[drawIndex]
      let kind = reference.Kind
      chunkIndex = ChunkOfDraw(frame, drawIndex, chunkIndex)
      occlusionDrawSegments[drawIndex] = if depth == 0 {
        segment
      } else {
        OcclusionNone
      }
      occlusionDrawRectClips[drawIndex] = if rectClipDepth > 0 {
        occlusionRectClipStack[rectClipDepth - 1]
      } else {
        -1
      }
      switch kind {
        case SceneDrawKind.LayerBegin {
          let layer = frame.Layer(reference.Index)
          if depth == 0 && LayerReadsTarget(layer, frame) {
            segment++
            occlusionDrawSegments[drawIndex] = OcclusionNone
          }
          if depth == 0 {
            layerComposesOpaque = layer.Opacity >= 1.0F && fullResolutionLayers
            layerOpaque = PrimitiveClip{}
          }
          layerComposesOpaque = layerComposesOpaque && !LayerReadsTarget(layer, frame)
            && (layer.EffectIndex < 0 || depth > 0 && CompositesOver(frame, layer.EffectIndex))
          depth++
        }
        case SceneDrawKind.LayerEnd {
          depth--
          occlusionDrawSegments[drawIndex] = OcclusionNone
          if depth == 0 && layerComposesOpaque && !IsEmptyClip(layerOpaque) {
            let composite = Intersect(
              Intersect(layerOpaque, InsetLayerBounds(frame.Layer(reference.Index).Bounds)),
              ShaderClipInterior(frame, occlusionDrawRectClips[drawIndex], reference.ClipChainId)
            )
            InsertOccluder(Intersect(composite, damage), drawIndex, segment)
          }
        }
        case SceneDrawKind.BackdropBlur, SceneDrawKind.GeneratorEffect {
          if depth == 0 {
            segment++
            occlusionDrawSegments[drawIndex] = OcclusionNone
          }
          layerComposesOpaque = layerComposesOpaque && kind == SceneDrawKind.GeneratorEffect
            && !LayerReadsTarget(frame.Layer(reference.Index), frame)
            && CompositesOver(frame, frame.Layer(reference.Index).EffectIndex)
        }
        case SceneDrawKind.RectClipBegin {
          if rectClipDepth >= occlusionRectClipStack.Length {
            occlusionRectClipStack = GrowArray(occlusionRectClipStack, rectClipDepth, rectClipDepth + 1, 16)
          }
          occlusionRectClipStack[rectClipDepth] = reference.Index
          rectClipDepth++
        }
        case SceneDrawKind.RectClipEnd {
          rectClipDepth--
        }
        case SceneDrawKind.SolidBox, SceneDrawKind.RoundedBox {
          if chunkIndex < frame.ChunkCount {
            let chunkBounds = frame.Chunks[chunkIndex].Bounds
            if chunkBounds.Width * chunkBounds.Height >= minArea {
              if depth == 0 && ChunkTouches(chunkBounds, damage) {
                let interior = Intersect(
                  OccluderInterior(frame, reference),
                  ShaderClipInterior(frame, occlusionDrawRectClips[drawIndex], reference.ClipChainId)
                )
                InsertOccluder(Intersect(interior, damage), drawIndex, segment)
              } else if depth == 1 && layerComposesOpaque {
                let interior = Intersect(
                  OccluderInterior(frame, reference),
                  ShaderClipInterior(frame, occlusionDrawRectClips[drawIndex], reference.ClipChainId)
                )
                if ClipArea(interior) > ClipArea(layerOpaque) {
                  layerOpaque = interior
                }
              }
            }
          }
        }
        default { }
      }
    }
  }

  private func LayerReadsTarget(record LayerRecord, frame SceneFrame) bool {
    let readsBackdrop = uint32(LayerRecordFlags.SamplesBackdrop) | uint32(LayerRecordFlags.BorrowsParentBackdrop)
      | uint32(LayerRecordFlags.PreservesBackdrop) | uint32(LayerRecordFlags.ExpandedBackdropCapture)
    return record.BlendMode != 0u
      || (record.Flags & readsBackdrop) != 0u
      || BackdropBlurRadius(record, frame) > 0.0F
  }

  /// Returns the target pixels an opaque solid or rounded box draw overwrites with opaque color.
  private func OccluderInterior(frame SceneFrame, reference DrawRef) PrimitiveClip -> if reference.Kind
    == SceneDrawKind.SolidBox {
    let value = frame.SolidBoxes[reference.Index]
    OpaqueInterior(frame, value.Bounds, value.Color, value.Opacity, value.TransformIndex, 0.0F)
  } else {
    let value = frame.RoundedBoxes[reference.Index]
    let radius = MathF.Max(
      MathF.Max(value.RadiusTopLeft, value.RadiusTopRight),
      MathF.Max(value.RadiusBottomRight, value.RadiusBottomLeft)
    )
    OpaqueInterior(frame, value.Bounds, value.Color, value.Opacity, value.TransformIndex, radius)
  }

  /// Reports whether an effect composites with source-over blending, which never lowers destination alpha.
  private func CompositesOver(frame SceneFrame, effectIndex int32) bool -> effectIndex >= 0
    && frame.ShaderEffects[effectIndex].Program?.Program.ReplacesBackdrop == false

  /// Returns the layer composite rectangle inset past the bilinear filter footprint of its edges.
  private func InsetLayerBounds(bounds ConservativeBounds) PrimitiveClip -> PrimitiveClip{
    Left: int32(MathF.Ceiling(bounds.X + 1.0F)),
    Top: int32(MathF.Ceiling(bounds.Y + 1.0F)),
    Right: int32(MathF.Floor(bounds.Right - 1.0F)),
    Bottom: int32(MathF.Floor(bounds.Bottom - 1.0F)),
  }

  private func InsertOccluder(interior PrimitiveClip, drawIndex int32, segment int32) {
    if ClipArea(interior) < OccluderMinimumPixels {
      return
    }
    if occluderCount >= occluderRects.Length {
      let required = occluderCount + 1
      occluderRects = GrowArray(occluderRects, occluderCount, required, InitialOccluderCapacity)
      occluderDraws = GrowArray(occluderDraws, occluderCount, required, InitialOccluderCapacity)
      occluderSegments = GrowArray(occluderSegments, occluderCount, required, InitialOccluderCapacity)
    }
    occluderRects[occluderCount] = interior
    occluderDraws[occluderCount] = drawIndex
    occluderSegments[occluderCount] = segment
    occluderCount++
    if drawIndex > maxOccluderDraw {
      maxOccluderDraw = drawIndex
    }
  }

  /// Returns the pixel rectangle the box fills with opaque color, inset past antialiased edges and corners.
  private func OpaqueInterior(
    frame SceneFrame,
    bounds ConservativeBounds,
    color uint32,
    opacity float32,
    transformIndex int32,
    radius float32
  ) PrimitiveClip -> if (color & 255u) != 255u || opacity < 1.0F {
    PrimitiveClip{}
  } else {
    BoxInterior(frame, bounds, transformIndex, radius, OccluderEdgeMarginPixels)
  }

  /// Returns the target rectangle at least margin pixels inside a rounded box, or empty when rotated.
  private func BoxInterior(
    frame SceneFrame,
    bounds ConservativeBounds,
    transformIndex int32,
    radius float32,
    margin float32
  ) PrimitiveClip {
    if bounds.IsEmpty {
      return PrimitiveClip{}
    }
    let transform = LocalizeTransform(ResolveTransform(frame, transformIndex))
    if transform.B != 0.0F || transform.C != 0.0F || transform.A <= 0.0F || transform.D <= 0.0F {
      return PrimitiveClip{}
    }
    let pixelRadius = radius * MathF.Max(transform.A, transform.D)
    let inset = if pixelRadius > margin {
      pixelRadius - (pixelRadius - margin) * 0.70710677F + 1.0F
    } else {
      margin
    }
    return PrimitiveClip{
      Left: int32(MathF.Ceiling(transform.A * bounds.X + transform.TX + inset)),
      Top: int32(MathF.Ceiling(transform.D * bounds.Y + transform.TY + inset)),
      Right: int32(MathF.Floor(transform.A * bounds.Right + transform.TX - inset)),
      Bottom: int32(MathF.Floor(transform.D * bounds.Bottom + transform.TY - inset)),
    }
  }

  /// Returns the region of the current target a draw leaves unchanged or a later draw overwrites.
  /// Scaled layer targets are excluded because scissor rounding can make adjacent bands share a row.
  private func HiddenRegion(reference DrawRef, frame SceneFrame, drawIndex int32) PrimitiveClip? {
    if physicalExtent.width != activeExtent.width || physicalExtent.height != activeExtent.height {
      return nil
    }
    let planned = layerDepth == 0 && drawIndex < plannedOcclusionDrawCount && occlusionPlan[drawIndex] >= 0
    var hidden = if planned {
      occluderRects[occlusionPlan[drawIndex]]
    } else {
      PrimitiveClip{}
    }
    if reference.Kind == SceneDrawKind.Shadow {
      let value = frame.Shadows[reference.Index]
      if !value.Inset && value.MaskIndex < 0 {
        let radius = MathF.Max(
          MathF.Max(value.RadiusTopLeft, value.RadiusTopRight),
          MathF.Max(value.RadiusBottomRight, value.RadiusBottomLeft)
        )
        let interior = BoxInterior(
          frame,
          value.Bounds,
          value.TransformIndex,
          radius,
          ShadowExteriorMarginPixels
        )
        if ClipArea(interior) >= OccludedBandMinimumPixels && ClipArea(interior) > ClipArea(hidden) {
          hidden = interior
        }
      }
    }
    return if IsEmptyClip(hidden) {
      nil
    } else {
      hidden
    }
  }

  /// Returns the root-target pixels whose centers lie inside the inner bounds of every rect and analytic
  /// path clip of a draw where clip coverage is 1, or empty when non-analytic or deeper than shader limits.
  private func ShaderClipInterior(frame SceneFrame, rectClip int32, pathClipChainId int32) PrimitiveClip {
    var interior = PrimitiveClip{ Right: int32(activeExtent.width), Bottom: int32(activeExtent.height) }
    var chain = pathClipChainId
    var steps int32 = 0
    while chain > 0 && steps <= frame.ClipChainCount && !IsEmptyClip(interior) {
      let record = frame.ClipChains[chain]
      if (record.Flags & uint32(SceneClipChainFlags.Zero)) != 0u || record.MaskIndex < 0
        || !frame.ClipMasks[record.MaskIndex].IsAnalytic {
        return PrimitiveClip{}
      }
      let mask = frame.ClipMasks[record.MaskIndex]
      if mask.LinearMask {
        interior = Intersect(interior, ShaderLinearMaskInterior(frame, mask))
      } else {
        let radius = MathF.Max(
          MathF.Max(mask.RadiusTopLeft, mask.RadiusTopRight),
          MathF.Max(mask.RadiusBottomRight, mask.RadiusBottomLeft)
        )
        interior = Intersect(interior, ShaderBoxInterior(frame, mask.Bounds, mask.TransformIndex, radius))
      }
      chain = record.ParentIndex
      steps++
    }
    var cursor = rectClip
    var depth int32 = 0
    while cursor >= 0 && depth <= frame.RectClipCount && !IsEmptyClip(interior) {
      let value = frame.RectClips[cursor]
      interior = Intersect(interior, ShaderBoxInterior(frame, value.Bounds, value.TransformIndex, 0.0F))
      cursor = value.ParentIndex
      depth++
    }
    return if steps + depth > VulkanShaderAbi.GooScissorMaxDepth {
      PrimitiveClip{}
    } else {
      interior
    }
  }

  /// Mirrors the inner bounds the scissor table writes for a rounded clip, shrunk by one extra pixel.
  private func ShaderBoxInterior(
    frame SceneFrame,
    bounds ConservativeBounds,
    transformIndex int32,
    radius float32
  ) PrimitiveClip {
    let transform = ResolveTransform(frame, transformIndex)
    if bounds.IsEmpty || transform.B != 0.0F || transform.C != 0.0F || transform.A == 0.0F || transform.D == 0.0F {
      return PrimitiveClip{}
    }
    let x0 = transform.A * bounds.X + transform.TX
    let x1 = transform.A * bounds.Right + transform.TX
    let y0 = transform.D * bounds.Y + transform.TY
    let y1 = transform.D * bounds.Bottom + transform.TY
    let insetX = MathF.Max(radius, 0.0F) * MathF.Abs(transform.A) + 1.5F
    let insetY = MathF.Max(radius, 0.0F) * MathF.Abs(transform.D) + 1.5F
    let limit = float32(Int32.MaxValue / 2)
    return PrimitiveClip{
      Left: int32(Math.Clamp(MathF.Ceiling(MathF.Min(x0, x1) + insetX - 0.5F) + 1.0F, -limit, limit)),
      Top: int32(Math.Clamp(MathF.Ceiling(MathF.Min(y0, y1) + insetY - 0.5F) + 1.0F, -limit, limit)),
      Right: int32(Math.Clamp(MathF.Floor(MathF.Max(x0, x1) - insetX - 0.5F), -limit, limit)),
      Bottom: int32(Math.Clamp(MathF.Floor(MathF.Max(y0, y1) - insetY - 0.5F), -limit, limit)),
    }
  }

  /// Mirrors the fully opaque interior of a LinearMask record, inset past every faded edge band.
  private func ShaderLinearMaskInterior(frame SceneFrame, mask ClipMaskRecord) PrimitiveClip {
    let transform = ResolveTransform(frame, mask.TransformIndex)
    if mask.Bounds.IsEmpty || transform.B != 0.0F || transform.C != 0.0F
      || transform.A <= 0.0F || transform.D <= 0.0F {
      return PrimitiveClip{}
    }
    let sMinX = transform.A * mask.Bounds.X + transform.TX
    let sMaxX = transform.A * mask.Bounds.Right + transform.TX
    let sMinY = transform.D * mask.Bounds.Y + transform.TY
    let sMaxY = transform.D * mask.Bounds.Bottom + transform.TY
    let limit = float32(Int32.MaxValue / 2)
    let left = mask.RadiusBottomLeft > 0.0F
      ? int32(Math.Clamp(MathF.Ceiling(sMinX + mask.RadiusBottomLeft * transform.A + 1.5F) + 1.0F, -limit, limit))
      : 0
    let top = mask.RadiusTopLeft > 0.0F
      ? int32(Math.Clamp(MathF.Ceiling(sMinY + mask.RadiusTopLeft * transform.D + 1.5F) + 1.0F, -limit, limit))
      : 0
    let right = mask.RadiusTopRight > 0.0F
      ? int32(Math.Clamp(MathF.Floor(sMaxX - mask.RadiusTopRight * transform.A - 1.5F), -limit, limit))
      : int32(activeExtent.width)
    let bottom = mask.RadiusBottomRight > 0.0F
      ? int32(Math.Clamp(MathF.Floor(sMaxY - mask.RadiusBottomRight * transform.D - 1.5F), -limit, limit))
      : int32(activeExtent.height)
    return PrimitiveClip{ Left: left, Top: top, Right: right, Bottom: bottom }
  }

  private func PlanOccludedDraws(frame SceneFrame, damage PrimitiveClip) {
    plannedOcclusionDrawCount = maxOccluderDraw > 0 ? maxOccluderDraw : 0
    if plannedOcclusionDrawCount == 0 {
      return
    }
    occlusionPlan = GrowArray(occlusionPlan, 0, plannedOcclusionDrawCount, 64)
    var chunkIndex int32 = 0
    for drawIndex in 0 ... plannedOcclusionDrawCount {
      let segment = occlusionDrawSegments[drawIndex]
      occlusionPlan[drawIndex] = OcclusionNone
      chunkIndex = ChunkOfDraw(frame, drawIndex, chunkIndex)
      if segment < 0 || chunkIndex >= frame.ChunkCount || !ChunkTouches(frame.Chunks[chunkIndex].Bounds, damage) {
        continue
      }
      let reference = frame.DrawRefs[drawIndex]
      guard let drawBounds = OccludableBounds(frame, reference, frame.Chunks[chunkIndex].Bounds) else {
        continue
      }
      let bounds = Intersect(
        Intersect(drawBounds, damage),
        DrawClipPixels(frame, occlusionDrawRectClips[drawIndex], reference.ClipChainId)
      )
      occlusionPlan[drawIndex] = if IsEmptyClip(bounds) {
        OcclusionCovered
      } else {
        PlanOccludedDraw(reference.Kind, drawIndex, segment, bounds)
      }
    }
  }

  private func ChunkOfDraw(frame SceneFrame, drawIndex int32, chunkIndex int32) int32 {
    var index = chunkIndex
    while index < frame.ChunkCount && drawIndex >= frame.Chunks[index].FirstDraw + frame.Chunks[index].DrawCount {
      index++
    }
    return index
  }

  /// Matches the damage test that decides whether partial redraws record a chunk.
  private func ChunkTouches(bounds ConservativeBounds, clip PrimitiveClip) bool -> !bounds.IsEmpty
    && bounds.Right > float32(clip.Left) && bounds.X < float32(clip.Right)
    && bounds.Bottom > float32(clip.Top) && bounds.Y < float32(clip.Bottom)

  /// Returns a pixel rectangle containing everything the shader clip chain of a draw lets through.
  private func DrawClipPixels(frame SceneFrame, rectClip int32, pathClipChainId int32) PrimitiveClip {
    let clip = RectClipPixels(frame, rectClip)
    if rectClip < 0 {
      return clip
    }
    var pathDepth int32 = 0
    var chain = pathClipChainId
    while chain > 0 && pathDepth <= frame.ClipChainCount {
      pathDepth++
      chain = frame.ClipChains[chain].ParentIndex
    }
    return if rectClipDepths[rectClip] + pathDepth <= VulkanShaderAbi.GooScissorMaxDepth {
      clip
    } else {
      PrimitiveClip{ Right: int32(activeExtent.width), Bottom: int32(activeExtent.height) }
    }
  }

  /// Returns a pixel rectangle containing the intersection of a rectangle clip and its ancestors.
  private func RectClipPixels(frame SceneFrame, rectClip int32) PrimitiveClip {
    let unclipped = PrimitiveClip{ Right: int32(activeExtent.width), Bottom: int32(activeExtent.height) }
    if rectClip < 0 {
      return unclipped
    }
    if rectClipPixelStamps[rectClip] != rectClipPixelStamp {
      var clip = unclipped
      var depth int32 = 0
      var cursor = rectClip
      while cursor >= 0 && depth <= frame.RectClipCount {
        let value = frame.RectClips[cursor]
        clip = Intersect(
          clip,
          TransformedPixelBounds(frame, value.Bounds, value.TransformIndex) ?? PrimitiveClip{}
        )
        cursor = value.ParentIndex
        depth++
      }
      rectClipPixels[rectClip] = clip
      rectClipDepths[rectClip] = depth
      rectClipPixelStamps[rectClip] = rectClipPixelStamp
    }
    return rectClipPixels[rectClip]
  }

  private func PlanOccludedDraw(kind SceneDrawKind, drawIndex int32, segment int32, bounds PrimitiveClip) int32 {
    var best = OcclusionNone
    var bestArea int64 = 0L
    for index in 0 ... occluderCount {
      if occluderDraws[index] <= drawIndex || occluderSegments[index] != segment {
        continue
      }
      let overlap = Intersect(bounds, occluderRects[index])
      if overlap.Left == bounds.Left && overlap.Top == bounds.Top
        && overlap.Right == bounds.Right && overlap.Bottom == bounds.Bottom {
        return OcclusionCovered
      }
      let area = ClipArea(overlap)
      if area > bestArea {
        best = index
        bestArea = area
      }
    }
    let banded = kind == SceneDrawKind.SolidBox || kind == SceneDrawKind.RoundedBox || kind == SceneDrawKind.Shadow
    return if banded && bestArea >= OccludedBandMinimumPixels && bestArea * 2L >= ClipArea(bounds) {
      best
    } else {
      OcclusionNone
    }
  }

  /// Returns conservative pixel bounds for draw kinds that paint only inside them, or nil otherwise.
  private func OccludableBounds(frame SceneFrame, reference DrawRef, chunkBounds ConservativeBounds) PrimitiveClip? {
    switch reference.Kind {
      case SceneDrawKind.SolidBox {
        let value = frame.SolidBoxes[reference.Index]
        return TransformedPixelBounds(frame, value.Bounds, value.TransformIndex)
      }
      case SceneDrawKind.RoundedBox {
        let value = frame.RoundedBoxes[reference.Index]
        return TransformedPixelBounds(frame, value.Bounds, value.TransformIndex)
      }
      case SceneDrawKind.PerEdgeBorder {
        let value = frame.PerEdgeBorders[reference.Index]
        return TransformedPixelBounds(frame, value.Bounds, value.TransformIndex)
      }
      case SceneDrawKind.LinearGradient {
        let value = frame.LinearGradients[reference.Index]
        return TransformedPixelBounds(frame, value.Bounds, value.TransformIndex)
      }
      case SceneDrawKind.RadialGradient {
        let value = frame.RadialGradients[reference.Index]
        return TransformedPixelBounds(frame, value.Bounds, value.TransformIndex)
      }
      case SceneDrawKind.Shadow {
        let value = frame.Shadows[reference.Index]
        let blurExtent = value.Blur > 0.0F ? value.Blur * 2.0F + 2.0F : 0.0F
        let expansion = value.Inset
          ? MathF.Max(blurExtent, MathF.Max(MathF.Abs(value.OffsetX), MathF.Abs(value.OffsetY)))
          : blurExtent + MathF.Max(value.Spread, 0.0F)
        return TransformedPixelBounds(
          frame,
          ConservativeBounds{
            X: value.Bounds.X + value.OffsetX - expansion,
            Y: value.Bounds.Y + value.OffsetY - expansion,
            Width: value.Bounds.Width + expansion + expansion,
            Height: value.Bounds.Height + expansion + expansion,
          },
          value.TransformIndex
        )
      }
      case SceneDrawKind.CachedTextSegment,
        SceneDrawKind.AnalyticPathBand,
        SceneDrawKind.CachedImage,
        SceneDrawKind.Underline {
        return if chunkBounds.IsEmpty {
          nil
        } else {
          PaddedPixelBounds(chunkBounds.X, chunkBounds.Y, chunkBounds.Right, chunkBounds.Bottom)
        }
      }
      default {
        return nil
      }
    }
  }

  private func TransformedPixelBounds(
    frame SceneFrame,
    bounds ConservativeBounds,
    transformIndex int32
  ) PrimitiveClip? {
    if bounds.IsEmpty {
      return nil
    }
    // Antialiased quads extend one local unit past their bounds.
    let transform = ResolveTransform(frame, transformIndex)
    let left = bounds.X - 1.0F
    let top = bounds.Y - 1.0F
    let right = bounds.Right + 1.0F
    let bottom = bounds.Bottom + 1.0F
    let x0 = transform.A * left + transform.C * top + transform.TX
    let y0 = transform.B * left + transform.D * top + transform.TY
    let x1 = transform.A * right + transform.C * top + transform.TX
    let y1 = transform.B * right + transform.D * top + transform.TY
    let x2 = transform.A * left + transform.C * bottom + transform.TX
    let y2 = transform.B * left + transform.D * bottom + transform.TY
    let x3 = transform.A * right + transform.C * bottom + transform.TX
    let y3 = transform.B * right + transform.D * bottom + transform.TY
    return PaddedPixelBounds(
      MathF.Min(MathF.Min(x0, x1), MathF.Min(x2, x3)),
      MathF.Min(MathF.Min(y0, y1), MathF.Min(y2, y3)),
      MathF.Max(MathF.Max(x0, x1), MathF.Max(x2, x3)),
      MathF.Max(MathF.Max(y0, y1), MathF.Max(y2, y3))
    )
  }

  private func PaddedPixelBounds(left float32, top float32, right float32, bottom float32) PrimitiveClip {
    let limit = float32(Int32.MaxValue / 2)
    return PrimitiveClip{
      Left: int32(Math.Clamp(MathF.Floor(left - OccludedBoundsPaddingPixels), -limit, limit)),
      Top: int32(Math.Clamp(MathF.Floor(top - OccludedBoundsPaddingPixels), -limit, limit)),
      Right: int32(Math.Clamp(MathF.Ceiling(right + OccludedBoundsPaddingPixels), -limit, limit)),
      Bottom: int32(Math.Clamp(MathF.Ceiling(bottom + OccludedBoundsPaddingPixels), -limit, limit)),
    }
  }

  /// Records a draw once per scissor band around a hidden region through Area 6B batching.
  private func ProcessDrawAround(
    commandBuffer VkCommandBuffer,
    reference DrawRef,
    frame SceneFrame,
    hidden PrimitiveClip
  ) {
    let startOrdinal = drawOrderStart[activeDrawIndex]
    let endOrdinal = drawOrderStart[activeDrawIndex + 1]
    if endOrdinal <= startOrdinal {
      return
    }
    let clip = clipStack[clipDepth - 1]
    let middleTop = Math.Max(hidden.Top, clip.Top)
    let middleBottom = Math.Min(hidden.Bottom, clip.Bottom)
    var bandCount int32 = 0
    bandCount = AddBand(bandCount, clip.Left, clip.Top, clip.Right, Math.Min(hidden.Top, clip.Bottom))
    bandCount = AddBand(bandCount, clip.Left, Math.Max(hidden.Bottom, clip.Top), clip.Right, clip.Bottom)
    bandCount = AddBand(bandCount, clip.Left, middleTop, Math.Min(hidden.Left, clip.Right), middleBottom)
    bandCount = AddBand(bandCount, Math.Max(hidden.Right, clip.Left), middleTop, clip.Right, middleBottom)
    if bandCount == 0 {
      return
    }
    for index in 0 ... bandCount {
      SetScissor(commandBuffer, occlusionBands[index])
      primitiveRecordOrdinal = startOrdinal
      currentDirectCursor = drawDirectStart[activeDrawIndex]
      ProcessDraw(commandBuffer, reference, frame)
    }
    SetScissor(commandBuffer, clip)
  }

  private func AddBand(count int32, left int32, top int32, right int32, bottom int32) int32 {
    if right <= left || bottom <= top {
      return count
    }
    occlusionBands[count] = PrimitiveClip{ Left: left, Top: top, Right: right, Bottom: bottom }
    return count + 1
  }

  private func IsEmptyClip(value PrimitiveClip) bool -> value.Right <= value.Left || value.Bottom <= value.Top

  private func ClipArea(value PrimitiveClip) int64 -> if IsEmptyClip(value) {
    0L
  } else {
    int64(value.Right - value.Left) * int64(value.Bottom - value.Top)
  }
}
