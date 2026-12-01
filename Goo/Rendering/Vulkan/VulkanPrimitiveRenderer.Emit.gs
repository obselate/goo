package Goo

import System
import System.IO
import System.Runtime.InteropServices

internal unsafe partial class VulkanPrimitiveRenderer {
  private func ValidateChunk(frame SceneFrame, value SceneChunk) {
    if value.FirstDraw < 0 || value.DrawCount < 0
      || value.FirstDraw > frame.DrawRefCount
      || value.DrawCount > frame.DrawRefCount - value.FirstDraw{
        throw ArgumentOutOfRangeException("scene chunk draw range")
      }
    if value.FirstResource < 0 || value.ResourceCount < 0
      || value.FirstResource > frame.ResourceRefCount
      || value.ResourceCount > frame.ResourceRefCount - value.FirstResource{
        throw ArgumentOutOfRangeException("scene chunk resource range")
      }
    ValidateBounds(value.Bounds)
  }

  private func ValidateRectClip(frame SceneFrame, value RectClipRecord, extent VkExtent2D) {
    ResolveRectClip(frame, value, extent)
  }

  private func ResolveRectClip(frame SceneFrame, value RectClipRecord, extent VkExtent2D) PrimitiveClip {
    ValidateBounds(value.Bounds)
    ValidateTransformIndex(frame, value.TransformIndex)
    if value.ParentIndex < -1 || value.ParentIndex >= frame.RectClipCount {
      throw ArgumentOutOfRangeException("clip parent index")
    }
    let transform = ResolveTransform(frame, value.TransformIndex)
    return ResolveClip(value.Bounds, transform, extent)
  }

  private func ValidateGradientStops(frame SceneFrame, start int32, count int32) {
    if count < 2 || start < 0 || start > frame.GradientStopCount - count {
      throw ArgumentOutOfRangeException("gradient stop range")
    }
    var previous float32 = 0.0F
    for index in 0 ... count {
      let offset = frame.GradientStops[start + index].Offset
      ValidateFinite(offset, "gradient stop offset")
      if offset < previous || offset > 1.0F {
        throw ArgumentOutOfRangeException("gradient stop range")
      }
      previous = offset
    }
  }

  private func ValidateTransformRecord(value TransformRecord, count int32) {
    ValidateFinite(value.A, "transform a")
    ValidateFinite(value.B, "transform b")
    ValidateFinite(value.C, "transform c")
    ValidateFinite(value.D, "transform d")
    ValidateFinite(value.TX, "transform tx")
    ValidateFinite(value.TY, "transform ty")
    ValidateFinite(value.ScrollPixelX, "scroll transform pixel x")
    ValidateFinite(value.ScrollPixelY, "scroll transform pixel y")
    if value.Kind != SceneTransformKind.Affine && value.Kind != SceneTransformKind.ScrollPlacement
      && value.Kind != SceneTransformKind.VerticalScrollPlacement {
      throw ArgumentOutOfRangeException("transform kind")
    }
    if value.ParentIndex < -1 || value.ParentIndex >= count {
      throw ArgumentOutOfRangeException("transform parent index")
    }
  }

  private func ValidateTransformIndex(frame SceneFrame, index int32) {
    if index < -1 || index >= frame.TransformCount {
      throw ArgumentOutOfRangeException("transform index")
    }
  }

  private func ValidateBounds(value ConservativeBounds) {
    ValidateFinite(value.X, "bounds x")
    ValidateFinite(value.Y, "bounds y")
    ValidateFinite(value.Width, "bounds width")
    ValidateFinite(value.Height, "bounds height")
    ValidateFinite(value.Right, "bounds right")
    ValidateFinite(value.Bottom, "bounds bottom")
    if value.Width < 0.0F || value.Height < 0.0F {
      throw ArgumentOutOfRangeException("bounds size")
    }
  }

  private func ValidateOpacity(value float32) {
    ValidateFinite(value, "opacity")
    if value < 0.0F || value > 1.0F {
      throw ArgumentOutOfRangeException("opacity")
    }
  }

  private func ValidateRadius(value float32) {
    ValidateFinite(value, "radius")
    if value < 0.0F {
      throw ArgumentOutOfRangeException("radius")
    }
  }

  private func ValidateFinite(value float32, name string) {
    if Single.IsNaN(value) || Single.IsInfinity(value) {
      throw ArgumentException("Vulkan primitive renderer requires finite values", name)
    }
  }

  private func RequireRecordIndex(index int32, count int32, name string) {
    if index < 0 || index >= count {
      throw ArgumentOutOfRangeException(name)
    }
  }

  private func EmitSolid(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    bounds ConservativeBounds,
    radiusTopLeft float32,
    radiusTopRight float32,
    radiusBottomRight float32,
    radiusBottomLeft float32,
    opaqueBorderWidth float32,
    opaqueBorderHeight float32,
    color uint32,
    opacity float32,
    transformIndex int32,
    frame SceneFrame, snapToPixels bool = false) {
      ValidateBounds(bounds)
      ValidateRadius(radiusTopLeft)
      ValidateRadius(radiusTopRight)
      ValidateRadius(radiusBottomRight)
      ValidateRadius(radiusBottomLeft)
      ValidateRadius(opaqueBorderWidth)
      ValidateRadius(opaqueBorderHeight)
      ValidateOpacity(opacity)
      ValidateTransformIndex(frame, transformIndex)
      var transform = ResolveTransform(frame, transformIndex)
      var solidBounds = bounds
      if snapToPixels && transform.B == 0.0F && transform.C == 0.0F {
        let x0 = MathF.Round(transform.A * bounds.X + transform.TX)
        let x1 = MathF.Round(transform.A * bounds.Right + transform.TX)
        let y0 = MathF.Round(transform.D * bounds.Y + transform.TY)
        let y1 = MathF.Round(transform.D * bounds.Bottom + transform.TY)
        solidBounds = ConservativeBounds{
          X: MathF.Min(x0, x1), Y: MathF.Min(y0, y1),
          Width: MathF.Abs(x1 - x0), Height: MathF.Abs(y1 - y0),
        }
        transform = PrimitiveTransform{ A: 1.0F, D: 1.0F }
      }
      if solidBounds.IsEmpty {
        return
      }
      let scroll = frame.ScrollOffset(transformIndex)
      EmitSolidResolved(commandBuffer, extent, solidBounds, radiusTopLeft, radiusTopRight,
        radiusBottomRight, radiusBottomLeft, opaqueBorderWidth, opaqueBorderHeight,
        color, opacity, transform, currentDitherOffsetX + scroll.X, currentDitherOffsetY + scroll.Y)
    }

  private func EmitSolidResolved(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    bounds ConservativeBounds,
    radiusTopLeft float32,
    radiusTopRight float32,
    radiusBottomRight float32,
    radiusBottomLeft float32,
    opaqueBorderWidth float32,
    opaqueBorderHeight float32,
    color uint32,
    opacity float32,
    transform PrimitiveTransform, phaseX float32, phaseY float32) {
      var push = VulkanPrimitiveGpuRecord{}
      FillTransform(&push, bounds, transform, extent)
      let expand = radiusTopLeft > 0.0F || radiusTopRight > 0.0F
        || radiusBottomRight > 0.0F || radiusBottomLeft > 0.0F
        || transform.B != 0.0F || transform.C != 0.0F
      push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindSolid, expand)
      push.radii_x = radiusTopLeft
      push.radii_y = radiusTopRight
      push.radii_z = radiusBottomRight
      push.radii_w = radiusBottomLeft
      push.params_x = SnapBorderWidth(opaqueBorderWidth)
      push.params_y = SnapBorderWidth(opaqueBorderHeight)
      push.stopPositions_x = phaseX
      push.stopPositions_y = phaseY
      let packed = PackColor(color, opacity)
      push.packedColors_x = packed.Rgb
      push.packedColors_w = packed.Alpha
      BindAndDraw(commandBuffer, SelectBatchedUiPipeline(), *void(&push))
    }

  private func SnapBorderWidth(value float32) float32 ->
    value > 0.0F ? MathF.Max(MathF.Round(value, MidpointRounding.AwayFromZero), 1.0F) : 0.0F

  private func EmitShadow(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value ShadowRecord,
    frame SceneFrame) {
      ValidateBounds(value.Bounds)
      ValidateRadius(value.RadiusTopLeft)
      ValidateRadius(value.RadiusTopRight)
      ValidateRadius(value.RadiusBottomRight)
      ValidateRadius(value.RadiusBottomLeft)
      ValidateFinite(value.OffsetX, "shadow offset x")
      ValidateFinite(value.OffsetY, "shadow offset y")
      ValidateFinite(value.Spread, "shadow spread")
      ValidateFinite(value.Blur, "shadow blur")
      if value.Blur < 0.0F {
        throw ArgumentOutOfRangeException("shadow blur")
      }
      if value.MaskId.IsValid && value.MaskIndex < 0 {
        throw NotSupportedException("Vulkan primitive renderer does not support external shadow masks")
      }
      ValidateTransformIndex(frame, value.TransformIndex)
      let transform = ResolveTransform(frame, value.TransformIndex)
      if value.Bounds.IsEmpty {
        return
      }
      let sourceWidth = value.Bounds.Width + value.Spread + value.Spread
      let sourceHeight = value.Bounds.Height + value.Spread + value.Spread
      if !value.Inset && (sourceWidth <= 0.0F || sourceHeight <= 0.0F) {
        return
      }
      let spread = value.Spread
      let blurExtent = value.Blur > 0.0F ? value.Blur * 2.0F + 2.0F : 0.0F
      let offsetExtent = MathF.Max(MathF.Abs(value.OffsetX), MathF.Abs(value.OffsetY))
      let expansion = value.Inset
      ? MathF.Max(blurExtent, offsetExtent) : blurExtent + MathF.Max(spread, 0.0F)
      let shadowBounds = ConservativeBounds{
        X: value.Bounds.X + value.OffsetX - expansion,
        Y: value.Bounds.Y + value.OffsetY - expansion,
        Width: value.Bounds.Width + expansion + expansion,
        Height: value.Bounds.Height + expansion + expansion,
      }
      if shadowBounds.IsEmpty {
        return
      }
      var push = VulkanPrimitiveGpuRecord{}
      FillTransform(&push, shadowBounds, transform, extent)
      push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindShadow, false)
      push.radii_x = value.RadiusTopLeft
      push.radii_y = value.RadiusTopRight
      push.radii_z = value.RadiusBottomRight
      push.radii_w = value.RadiusBottomLeft
      push.params_x = spread
      push.params_y = value.Blur
      push.params_z = value.OffsetX
      push.params_w = value.OffsetY
      let packed = PackColor(value.Color, 1.0F)
      push.packedColors_x = packed.Rgb
      push.packedColors_w = packed.Alpha
      push.packedColorsExtra_x = value.Inset ? 1u : 0u
      if value.MaskIndex >= 0 {
        guard let _ = preparedClipFrame else {
          throw InvalidOperationException("Vulkan masked shadow requires a prepared clip frame")
        }
        if value.MaskIndex >= frame.ClipMaskCount {
          throw ArgumentOutOfRangeException("shadow mask index")
        }
        let scaleX = float32(physicalExtent.width) / float32(extent.width)
        let scaleY = float32(physicalExtent.height) / float32(extent.height)
        let shadowScale = MathF.Sqrt(scaleX * scaleY)
        push.params_x *= shadowScale
        push.params_y *= shadowScale
        push.params_z *= scaleX
        push.params_w *= scaleY
        let mask = frame.ClipMasks[value.MaskIndex]
        if mask.Stroke.Width > 0.0F && !mask.AnalyticBox {
          let maskTransform = ResolveTransform(frame, mask.TransformIndex)
          let matrix00 = maskTransform.A * mask.ScaleX
          let matrix01 = maskTransform.C * mask.ScaleY
          let matrix10 = maskTransform.B * mask.ScaleX
          let matrix11 = maskTransform.D * mask.ScaleY
          let determinant = matrix00 * matrix11 - matrix01 * matrix10
          if MathF.Abs(determinant) > 0.0000001F {
            let inverseDeterminant = 1.0F / MathF.Abs(determinant)
            let padding = StrokePixelPadding(mask.Stroke)
            push.stopPositions_z = (MathF.Abs(matrix11) + MathF.Abs(matrix01)) * inverseDeterminant * padding
            push.stopPositions_w = (MathF.Abs(matrix10) + MathF.Abs(matrix00)) * inverseDeterminant * padding
          }
        }
        let recordIndex = scissorTable.MaskRecordIndex(value.MaskIndex)
        push.packedColorsExtra_y = (recordIndex << 1) | 1u
      } else {
        let scroll = frame.ScrollOffset(value.TransformIndex)
        push.stopPositions_x = currentDitherOffsetX + scroll.X
        push.stopPositions_y = currentDitherOffsetY + scroll.Y
      }
      BindAndDraw(commandBuffer, primitivePipelines.BatchedUiPipeline, *void(&push))
    }

  private func EmitBorder(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value PerEdgeBorderRecord,
    frame SceneFrame) {
      let bounds = value.Bounds
      ValidateBounds(bounds)
      ValidateRadius(value.TopWidth)
      ValidateRadius(value.RightWidth)
      ValidateRadius(value.BottomWidth)
      ValidateRadius(value.LeftWidth)
      ValidateRadius(value.RadiusTopLeft)
      ValidateRadius(value.RadiusTopRight)
      ValidateRadius(value.RadiusBottomRight)
      ValidateRadius(value.RadiusBottomLeft)
      ValidateTransformIndex(frame, value.TransformIndex)
      let transform = ResolveTransform(frame, value.TransformIndex)
      if bounds.IsEmpty {
        return
      }
      let topWidth = ClampLength(SnapBorderWidth(value.TopWidth), bounds.Height)
      let bottomWidth = ClampLength(SnapBorderWidth(value.BottomWidth), MathF.Max(bounds.Height - topWidth, 0.0F))
      let rightWidth = ClampLength(SnapBorderWidth(value.RightWidth), bounds.Width)
      let leftWidth = ClampLength(SnapBorderWidth(value.LeftWidth), MathF.Max(bounds.Width - rightWidth, 0.0F))
      if value.Style != uint32(int32(BorderStyle.Solid))
        && value.Style != uint32(int32(BorderStyle.Dashed))
        && value.Style != uint32(int32(BorderStyle.Dotted)) {
          throw NotSupportedException("Vulkan primitive renderer received an unknown border style")
        }
      let rounded = value.RadiusTopLeft > 0.0F || value.RadiusTopRight > 0.0F
        || value.RadiusBottomRight > 0.0F || value.RadiusBottomLeft > 0.0F
      let rotated = transform.B != 0.0F || transform.C != 0.0F
      if value.Style != uint32(int32(BorderStyle.Solid)) || rounded {
        var push = VulkanPrimitiveGpuRecord{}
        FillTransform(&push, bounds, transform, extent)
        push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindBorder, rounded || rotated)
        push.radii_x = topWidth
        push.radii_y = rightWidth
        push.radii_z = bottomWidth
        push.radii_w = leftWidth
        push.stopPositions_x = value.RadiusTopLeft
        push.stopPositions_y = value.RadiusTopRight
        push.stopPositions_z = value.RadiusBottomRight
        push.stopPositions_w = value.RadiusBottomLeft
        let top = PackColor(value.TopColor, 1.0F)
        let right = PackColor(value.RightColor, 1.0F)
        let bottom = PackColor(value.BottomColor, 1.0F)
        let left = PackColor(value.LeftColor, 1.0F)
        push.packedColors_x = top.Rgb
        push.packedColors_y = right.Rgb
        push.packedColors_z = bottom.Rgb
        push.packedColors_w = PackAlphaTriplet(top.Alpha, right.Alpha, bottom.Alpha)
        push.packedColorsExtra_x = left.Rgb
        push.packedColorsExtra_y = left.Alpha
        push.packedColorsExtra_z = value.ClipOwnsOuterCoverage ? 1u : 0u
        push.packedColorsExtra_w = value.Style
        if value.Style == uint32(int32(BorderStyle.Solid)) {
          let pipeline = SelectBatchedUiPipeline()
          if !rotated {
            let scaleX = MathF.Max(MathF.Abs(transform.A), 0.25F)
            let scaleY = MathF.Max(MathF.Abs(transform.D), 0.25F)
            let extraX = MathF.Max(2.0F, 2.0F / scaleX)
            let extraY = MathF.Max(2.0F, 2.0F / scaleY)
            let topBand = MathF.Max(MathF.Max(value.RadiusTopLeft, value.RadiusTopRight), topWidth) + extraY
            let bottomBand = MathF.Max(MathF.Max(value.RadiusBottomLeft, value.RadiusBottomRight), bottomWidth) + extraY
            let leftBand = MathF.Max(MathF.Max(value.RadiusTopLeft, value.RadiusBottomLeft), leftWidth) + extraX
            let rightBand = MathF.Max(MathF.Max(value.RadiusTopRight, value.RadiusBottomRight), rightWidth) + extraX
            if topBand + bottomBand < bounds.Height - 16.0F && leftBand + rightBand < bounds.Width - 16.0F {
              let padU = 1.0F / bounds.Width
              let padV = 1.0F / bounds.Height
              let vTop = topBand / bounds.Height
              let vBottom = 1.0F - bottomBand / bounds.Height
              let uLeft = leftBand / bounds.Width
              let uRight = 1.0F - rightBand / bounds.Width
              push.params_x = -padU
              push.params_y = -padV
              push.params_z = 1.0F + padU
              push.params_w = vTop
              BindAndDraw(commandBuffer, pipeline, *void(&push))
              push.params_x = -padU
              push.params_y = vBottom
              push.params_z = 1.0F + padU
              push.params_w = 1.0F + padV
              BindAndDraw(commandBuffer, pipeline, *void(&push))
              push.params_x = -padU
              push.params_y = vTop
              push.params_z = uLeft
              push.params_w = vBottom
              BindAndDraw(commandBuffer, pipeline, *void(&push))
              push.params_x = uRight
              push.params_y = vTop
              push.params_z = 1.0F + padU
              push.params_w = vBottom
              BindAndDraw(commandBuffer, pipeline, *void(&push))
              return
            }
          }
          push.params_x = 0.0F
          push.params_y = 0.0F
          push.params_z = 0.0F
          push.params_w = 0.0F
          BindAndDraw(commandBuffer, pipeline, *void(&push))
          return
        }
        push.params_x = 0.0F
        push.params_y = bounds.Width
        push.params_z = bounds.Width + bounds.Height
        push.params_w = bounds.Width + bounds.Height + bounds.Width
        BindAndDraw(commandBuffer, primitivePipelines.BatchedUiPipeline, *void(&push))
        return
      }
      let scroll = frame.ScrollOffset(value.TransformIndex)
      let phaseX = currentDitherOffsetX + scroll.X
      let phaseY = currentDitherOffsetY + scroll.Y
      let interiorHeight = MathF.Max(bounds.Height - topWidth - bottomWidth, 0.0F)
      if topWidth > 0.0F {
        EmitSolidResolved(commandBuffer, extent, ConservativeBounds{
          X: bounds.X,
          Y: bounds.Y,
          Width: bounds.Width,
          Height: topWidth,
        }, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, value.TopColor, 1.0F, transform, phaseX, phaseY)
      }
      if rightWidth > 0.0F && interiorHeight > 0.0F {
        EmitSolidResolved(commandBuffer, extent, ConservativeBounds{
          X: bounds.X + bounds.Width - rightWidth,
          Y: bounds.Y + topWidth,
          Width: rightWidth,
          Height: interiorHeight,
        }, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, value.RightColor, 1.0F, transform, phaseX, phaseY)
      }
      if bottomWidth > 0.0F {
        EmitSolidResolved(commandBuffer, extent, ConservativeBounds{
          X: bounds.X,
          Y: bounds.Y + bounds.Height - bottomWidth,
          Width: bounds.Width,
          Height: bottomWidth,
        }, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, value.BottomColor, 1.0F, transform, phaseX, phaseY)
      }
      if leftWidth > 0.0F && interiorHeight > 0.0F {
        EmitSolidResolved(commandBuffer, extent, ConservativeBounds{
          X: bounds.X,
          Y: bounds.Y + topWidth,
          Width: leftWidth,
          Height: interiorHeight,
        }, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, value.LeftColor, 1.0F, transform, phaseX, phaseY)
      }
    }

  private func EmitLinear(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value LinearGradientRecord,
    frame SceneFrame) {
      ValidateBounds(value.Bounds)
      ValidateFinite(value.StartX, "linear gradient start x")
      ValidateFinite(value.StartY, "linear gradient start y")
      ValidateFinite(value.EndX, "linear gradient end x")
      ValidateFinite(value.EndY, "linear gradient end y")
      ValidateRadius(value.RadiusTopLeft)
      ValidateRadius(value.RadiusTopRight)
      ValidateRadius(value.RadiusBottomRight)
      ValidateRadius(value.RadiusBottomLeft)
      ValidateOpacity(value.Opacity)
      ValidateTransformIndex(frame, value.TransformIndex)
      ValidateGradientStops(frame, value.StopStart, value.StopCount)
      let transform = ResolveTransform(frame, value.TransformIndex)
      if value.Bounds.IsEmpty {
        return
      }
      var push = VulkanPrimitiveGpuRecord{}
      FillTransform(&push, value.Bounds, transform, extent)
      let expand = value.RadiusTopLeft > 0.0F || value.RadiusTopRight > 0.0F
        || value.RadiusBottomRight > 0.0F || value.RadiusBottomLeft > 0.0F
        || transform.B != 0.0F || transform.C != 0.0F
      let scroll = frame.ScrollOffset(value.TransformIndex)
      let ditherX = currentDitherOffsetX + scroll.X
      let ditherY = currentDitherOffsetY + scroll.Y
      push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindLinearGradient, expand, ditherX)
      push.radii_x = value.RadiusTopLeft
      push.radii_y = value.RadiusTopRight
      push.radii_z = value.RadiusBottomRight
      push.radii_w = value.RadiusBottomLeft
      let width = MathF.Max(value.Bounds.Width, 0.0001F)
      let height = MathF.Max(value.Bounds.Height, 0.0001F)
      push.params_x = (value.StartX - value.Bounds.X) / width
      push.params_y = (value.StartY - value.Bounds.Y) / height
      push.params_z = (value.EndX - value.Bounds.X) / width
      push.params_w = (value.EndY - value.Bounds.Y) / height
      FillGradientStops(&push, frame, value.StopStart, value.StopCount, value.Opacity)
      push.packedColorsExtra_y = PackGradientExtraY(push.packedColorsExtra_y, ditherY)
      push.packedColorsExtra_w = 0u
      let ownerRecordIndex = primitiveRecordCount
      BindAndDraw(commandBuffer, SelectBatchedUiPipeline(), *void(&push))
      if primitivePrepass && value.StopCount > 4 {
        pendingGradientStops.Add(PendingGradientStops(ownerRecordIndex, value.StopStart, value.StopCount, value.Opacity))
      }
    }

  private func EmitRadial(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value RadialGradientRecord,
    frame SceneFrame) {
      ValidateBounds(value.Bounds)
      ValidateFinite(value.CenterX, "radial gradient center x")
      ValidateFinite(value.CenterY, "radial gradient center y")
      ValidateRadius(value.RadiusX)
      ValidateRadius(value.RadiusY)
      ValidateRadius(value.RadiusTopLeft)
      ValidateRadius(value.RadiusTopRight)
      ValidateRadius(value.RadiusBottomRight)
      ValidateRadius(value.RadiusBottomLeft)
      ValidateOpacity(value.Opacity)
      ValidateTransformIndex(frame, value.TransformIndex)
      ValidateGradientStops(frame, value.StopStart, value.StopCount)
      let transform = ResolveTransform(frame, value.TransformIndex)
      if value.Bounds.IsEmpty {
        return
      }
      var push = VulkanPrimitiveGpuRecord{}
      FillTransform(&push, value.Bounds, transform, extent)
      let expand = value.RadiusTopLeft > 0.0F || value.RadiusTopRight > 0.0F
        || value.RadiusBottomRight > 0.0F || value.RadiusBottomLeft > 0.0F
        || transform.B != 0.0F || transform.C != 0.0F
      let scroll = frame.ScrollOffset(value.TransformIndex)
      let ditherX = currentDitherOffsetX + scroll.X
      let ditherY = currentDitherOffsetY + scroll.Y
      push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindRadialGradient, expand, ditherX)
      push.radii_x = value.RadiusTopLeft
      push.radii_y = value.RadiusTopRight
      push.radii_z = value.RadiusBottomRight
      push.radii_w = value.RadiusBottomLeft
      let width = MathF.Max(value.Bounds.Width, 0.0001F)
      let height = MathF.Max(value.Bounds.Height, 0.0001F)
      push.params_x = (value.CenterX - value.Bounds.X) / width
      push.params_y = (value.CenterY - value.Bounds.Y) / height
      push.params_z = MathF.Max(value.RadiusX / width, 0.0001F)
      push.params_w = MathF.Max(value.RadiusY / height, 0.0001F)
      FillGradientStops(&push, frame, value.StopStart, value.StopCount, value.Opacity)
      push.packedColorsExtra_y = PackGradientExtraY(push.packedColorsExtra_y, ditherY)
      push.packedColorsExtra_w = 0u
      let ownerRecordIndex = primitiveRecordCount
      BindAndDraw(commandBuffer, SelectBatchedUiPipeline(), *void(&push))
      if primitivePrepass && value.StopCount > 4 {
        pendingGradientStops.Add(PendingGradientStops(ownerRecordIndex, value.StopStart, value.StopCount, value.Opacity))
      }
    }

  private func EmitImage(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value CachedImageRefRecord,
    frame SceneFrame) {
      if imageResources == nil {
        throw NotSupportedException("Vulkan primitive renderer has no image resources")
      }
      ValidateBounds(value.Bounds)
      ValidateOpacity(value.Opacity)
      ValidateTransformIndex(frame, value.TransformIndex)
      if !value.ImageId.IsValid || value.ImageId.Kind != SceneResourceKind.Image {
        throw ArgumentException("cached image id is not an image")
      }
      if !value.SamplerId.IsValid || value.SamplerId.Kind != SceneResourceKind.Sampler {
        throw ArgumentException("cached image sampler id is not a sampler")
      }
      if value.Sampling != 0u && value.Sampling != 1u {
        throw ArgumentOutOfRangeException("sampling")
      }
      let samplerMode = if value.Sampling == 0u {
        VulkanImageSamplerMode.Nearest
      } else {
        VulkanImageSamplerMode.Linear
      }
      ValidateFinite(value.SourceX, "cached image source x")
      ValidateFinite(value.SourceY, "cached image source y")
      ValidateFinite(value.SourceWidth, "cached image source width")
      ValidateFinite(value.SourceHeight, "cached image source height")
      if value.SourceX < 0.0F || value.SourceY < 0.0F
        || value.SourceWidth <= 0.0F || value.SourceHeight <= 0.0F
        || value.SourceX + value.SourceWidth > 1.0F
        || value.SourceY + value.SourceHeight > 1.0F {
          throw ArgumentOutOfRangeException("cached image source rectangle")
        }
      let lookup = imageResources!!.Lookup(value.ImageId, value.SamplerId, samplerMode,
        resourceGeneration)
      if !lookup.Found || !lookup.Renderable {
        throw InvalidOperationException("Vulkan cached image is not renderable")
      }
      if value.Bounds.IsEmpty {
        return
      }
      let transform = ResolveTransform(frame, value.TransformIndex)
      var push = VulkanPrimitiveGpuRecord{}
      FillTransform(&push, value.Bounds, transform, extent)
      push.radii_x = value.Opacity
      push.params_x = value.SourceX
      push.params_y = value.SourceY
      push.params_z = value.SourceWidth
      push.params_w = value.SourceHeight
      push.stopPositions_x = 1.0F
      push.stopPositions_y = 1.0F
      if let external = lookup.External {
        push.radii_y = if external.Description.AlphaMode == ExternalImageAlphaMode.Premultiplied { 1.0F } else { 0.0F }
        ApplyExternalFrame(&push, external, value, transform, extent)
      } else {
        push.radii_y = 1.0F
      }
      push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindSampledImage, false)
      if primitivePrepass {
        WritePrepassRecord(*void(&push))
        return
      }
      QueueSampledImageDraw(commandBuffer, value.ImageId, value.SamplerId, samplerMode)
    }

  private func EmitLayer(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value LayerRecord,
    target VulkanOffscreenLayerTarget?,
    backdrop VulkanOffscreenLayerTarget?,
    frame SceneFrame,
    layerIndex int32) {
      ValidateBounds(value.Bounds)
      ValidateOpacity(value.Opacity)
      ValidateFinite(value.OriginX, "layer origin x")
      ValidateFinite(value.OriginY, "layer origin y")
      if !primitivePrepass && (target == nil || target.DescriptorSet == VkDescriptorSet.Null) {
        throw InvalidOperationException("Vulkan layer target descriptor is unavailable")
      }
      if value.Bounds.IsEmpty {
        return
      }
      if value.EffectIndex >= 0 {
        EmitShaderEffectLayer(commandBuffer, extent, value, target, backdrop, frame, layerIndex)
        return
      }
      if value.BlendMode != 0u
        || (value.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u {
        guard let backdropTarget = backdrop else {
          if !primitivePrepass {
            throw InvalidOperationException("Vulkan blend layer backdrop is unavailable")
          }
          EmitBlendLayer(commandBuffer, extent, value, nil, nil)
          return
        }
        EmitBlendLayer(commandBuffer, extent, value, target, backdropTarget)
        return
      }
      EmitSampledLayer(commandBuffer, extent, value, target)
    }

  private func EmitSampledLayer(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value LayerRecord,
    target VulkanOffscreenLayerTarget?) {
      var push = VulkanPrimitiveGpuRecord{}
      FillTransform(&push, value.Bounds, PrimitiveTransform{ A: 1.0F, D: 1.0F }, extent)
      push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindSampledImage, false)
      push.radii_x = value.Opacity
      push.radii_y = 1.0F
      let targetWidth = float32(value.ExtentWidth)
      let targetHeight = float32(value.ExtentHeight)
      push.params_x = (value.Bounds.X - value.OriginX) / targetWidth
      push.params_y = (value.Bounds.Y - value.OriginY) / targetHeight
      push.params_z = value.Bounds.Width / targetWidth
      push.params_w = value.Bounds.Height / targetHeight
      if let source = target {
        push.stopPositions_x = float32(source.ContentExtent.width) / float32(source.Extent.width)
        push.stopPositions_y = float32(source.ContentExtent.height) / float32(source.Extent.height)
        push.packedColors_x = uint32(BitConverter.SingleToInt32Bits(0.5F / float32(source.Extent.width)))
        push.packedColors_y = uint32(BitConverter.SingleToInt32Bits(0.5F / float32(source.Extent.height)))
      }
      if primitivePrepass {
        WritePrepassRecord(*void(&push))
        return
      }
      QueueSampledTargetDraw(commandBuffer, target!!)
    }

  private func EmitShaderEffectLayer(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value LayerRecord,
    target VulkanOffscreenLayerTarget?,
    backdrop VulkanOffscreenLayerTarget?,
    frame SceneFrame,
    layerIndex int32,
    generator bool = false) {
      RequireRecordIndex(value.EffectIndex, frame.ShaderEffectCount, "shader effect index")
      let effect = frame.ShaderEffects[value.EffectIndex]
      if effect.ProgramId != value.EffectProgramId || effect.Version != value.EffectVersion {
        throw InvalidOperationException("Vulkan shader effect snapshot does not match its layer")
      }
      var reference = frame.LayerCoverage[value.ReferenceIndex].Bounds
      let scroll = frame.ScrollOffset(value.TransformIndex)
      reference.X -= scroll.X
      reference.Y -= scroll.Y
      EmitShaderEffect(commandBuffer, extent, value, target, backdrop, effect, reference, layerIndex, generator)
    }

  private func EmitShaderEffect(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value LayerRecord,
    target VulkanOffscreenLayerTarget?,
    backdrop VulkanOffscreenLayerTarget?,
    effect ShaderEffectRecord,
    reference ConservativeBounds,
    layerIndex int32 = -1,
    generator bool = false) {
      guard let program = effect.Program else {
        throw InvalidOperationException("Vulkan shader effect program is unavailable")
      }
      if generator != program.SourceIndependent {
        throw InvalidOperationException("Vulkan shader effect source mode does not match")
      }
      if value.BlendMode != 0u {
        throw NotSupportedException("ShaderEffect cannot be combined with a non-normal BlendMode")
      }
      if !generator && !primitivePrepass && (target == nil || target.DescriptorSet == VkDescriptorSet.Null) {
        throw InvalidOperationException("Vulkan shader effect source is unavailable")
      }
      if effect.SamplesBackdrop && !primitivePrepass
        && (backdrop == nil || backdrop.DescriptorSet == VkDescriptorSet.Null) {
          throw InvalidOperationException("Vulkan shader effect backdrop is unavailable")
        }
      let needsClipComposite = !forceZeroScissor && ActiveScissorChainId() != 0u
      if needsClipComposite {
        EmitClippedShaderEffect(commandBuffer, extent, value, target, backdrop, effect, reference, layerIndex, generator, program.Program)
        return
      }
      let effectPipeline = primitivePipelines.ResolveShaderEffectPipeline(program, completedLayerSerial + 1uL)
      if !primitivePrepass && !usedEffectPrograms.Contains(program.Program) {
        usedEffectPrograms.Add(program.Program)
      }
      var primitive = VulkanPrimitiveGpuRecord{}
      FillTransform(&primitive, value.Bounds,
        PrimitiveTransform{ A: 1.0F, D: 1.0F }, extent, true)
      primitive.radii_x = value.Opacity
      let targetWidth = float32(value.ExtentWidth)
      let targetHeight = float32(value.ExtentHeight)
      primitive.params_x = (reference.X - value.OriginX) / targetWidth
      primitive.params_y = (reference.Y - value.OriginY) / targetHeight
      primitive.params_z = reference.Width / targetWidth
      primitive.params_w = reference.Height / targetHeight
      primitive.stopPositions_y = (value.Bounds.X - reference.X) / reference.Width
      primitive.stopPositions_z = (value.Bounds.Y - reference.Y) / reference.Height
      primitive.stopPositions_w = value.Bounds.Width / reference.Width
      primitive.radii_y = value.Bounds.Height / reference.Height
      primitive.packedColorsExtra_w = primitiveFrameData.EffectDataWordOffset
      +effect.DataWordOffset
      primitive.stopPositions_x = effect.ElapsedSeconds
      if !primitivePrepass {
        FlushPendingPrimitiveDraw(commandBuffer)
        EnsureDescriptorLayout(shaderEffectPipelineLayout)
        var descriptorSets = stackalloc[2]VkDescriptorSet
        if generator {
          descriptorSets[0] = fallbackImageDescriptorSet
          descriptorSets[1] = fallbackImageDescriptorSet
        } else {
          descriptorSets[0] = target!!.DescriptorSet
          descriptorSets[1] = if let backdropTarget = backdrop {
            backdropTarget.DescriptorSet
          } else { target!!.DescriptorSet }
        }
        let bindDescriptors = dispatch.vkCmdBindDescriptorSets
        bindDescriptors(commandBuffer, VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS,
          shaderEffectPipelineLayout, 0u, 2u, &descriptorSets[0], 0u, nil)
        recordDescriptorChangeCount++
        var parameters = VulkanShaderEffectPushConstants{
          Parameter0: effect.Parameter0,
          Parameter1: effect.Parameter1,
          Parameter2: effect.Parameter2,
          Parameter3: effect.Parameter3,
          Parameter4: effect.Parameter4,
          Parameter5: effect.Parameter5,
          Parameter6: effect.Parameter6,
          Parameter7: effect.Parameter7,
        }
        let pushConstants = dispatch.vkCmdPushConstants
        pushConstants(commandBuffer, shaderEffectPipelineLayout,
          uint32(VkConstants.VK_SHADER_STAGE_FRAGMENT_BIT),
          0u, 128u, *void(&parameters))
        sampledDescriptorBound = false
        sampledTarget = nil
        sampledImageId = ResourceId{}
        sampledSamplerId = ResourceId{}
        sampledSamplerMode = VulkanImageSamplerMode.Nearest
        sampledGeneration = 0uL
        pathDescriptorBound = false
        textDescriptorBound = false
        textAtlasId = ResourceId{}
      }
      if !primitivePrepass {
        primitiveFrameData.BindEffectData(commandBuffer, shaderEffectPipelineLayout, 2u)
        recordDescriptorChangeCount++
      }
      BindPrimitiveAndDraw(commandBuffer, effectPipeline, shaderEffectPipelineLayout,
        *void(&primitive), uint32.MaxValue)
    }

  private func EmitClippedShaderEffect(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value LayerRecord,
    target VulkanOffscreenLayerTarget?,
    backdrop VulkanOffscreenLayerTarget?,
    effect ShaderEffectRecord,
    reference ConservativeBounds,
    layerIndex int32,
    generator bool,
    program ShaderEffectProgram) {
      guard let pool = layerPool else {
        throw NotSupportedException("Vulkan layer pool is unavailable")
      }
      let savedOriginX = currentOriginX
      let savedOriginY = currentOriginY
      let savedActiveExtent = activeExtent
      let savedPhysicalExtent = physicalExtent
      let savedForceZero = forceZeroScissor
      if primitivePrepass {
        currentOriginX = value.OriginX
        currentOriginY = value.OriginY
        activeExtent = VkExtent2D{ width: value.ExtentWidth, height: value.ExtentHeight }
        physicalExtent = pool.LayerExtent(layerIndex)
        forceZeroScissor = true
        EmitShaderEffect(commandBuffer, activeExtent, value, target, backdrop, effect, reference, layerIndex, generator)
        currentOriginX = savedOriginX
        currentOriginY = savedOriginY
        activeExtent = savedActiveExtent
        physicalExtent = savedPhysicalExtent
        forceZeroScissor = savedForceZero
        let scratchTarget = pool.PreparedEffectScratch(layerIndex)
        var composite = value
        composite.Opacity = value.Opacity <= 0.0F ? 0.0F : 1.0F
        composite.BlendMode = 0u
        if program.ReplacesBackdrop {
          composite.Flags |= uint32(LayerRecordFlags.PreservesBackdrop)
          let scratchBackdrop = pool.PreparedEffectScratch(layerIndex, true)
          EmitBlendLayer(commandBuffer, extent, composite, scratchTarget, scratchBackdrop)
        } else {
          EmitSampledLayer(commandBuffer, extent, composite, scratchTarget)
        }
        return
      }
      FlushPendingPrimitiveDraw(commandBuffer)
      let endRendering = dispatch.vkCmdEndRendering
      endRendering(commandBuffer)
      ClearSampledDescriptor()
      let scratchTarget = pool.AcquireEffectScratch(layerIndex)
      var scratchBackdrop VulkanOffscreenLayerTarget? = nil
      if program.ReplacesBackdrop {
        let captured = pool.AcquireEffectScratch(layerIndex, true)
        CopyBackdrop(commandBuffer, value, captured)
        captured.TransitionToShaderRead(commandBuffer)
        scratchBackdrop = captured
      }
      scratchTarget.TransitionToColorAttachment(commandBuffer)
      BeginLayerRendering(commandBuffer, scratchTarget.ContentExtent, scratchTarget.ImageView, false)
      currentOriginX = value.OriginX
      currentOriginY = value.OriginY
      activeExtent = VkExtent2D{ width: value.ExtentWidth, height: value.ExtentHeight }
      physicalExtent = scratchTarget.ContentExtent
      forceZeroScissor = true
      SetLayerViewport(commandBuffer)
      SetScissor(commandBuffer, PrimitiveClip{
        Left: 0, Top: 0, Right: int32(value.ExtentWidth), Bottom: int32(value.ExtentHeight),
      })
      EmitShaderEffect(commandBuffer, activeExtent, value, target, backdrop, effect, reference, layerIndex, generator)
      FlushPendingPrimitiveDraw(commandBuffer)
      endRendering(commandBuffer)
      ClearSampledDescriptor()
      scratchTarget.TransitionToShaderRead(commandBuffer)
      currentOriginX = savedOriginX
      currentOriginY = savedOriginY
      activeExtent = savedActiveExtent
      physicalExtent = savedPhysicalExtent
      forceZeroScissor = savedForceZero
      let parentImageView = if let parent = currentTarget {
        parent.ImageView
      } else {
        rootImageView
      }
      if currentTarget == nil {
        let clip = clipStack[0]
        BeginRendering(commandBuffer, VkRect2D{
          offset: VkOffset2D{ x: clip.Left, y: clip.Top },
          extent: VkExtent2D{ width: uint32(clip.Right - clip.Left), height: uint32(clip.Bottom - clip.Top) },
        }, parentImageView, true)
      } else {
        BeginLayerRendering(commandBuffer, physicalExtent, parentImageView, true)
      }
      SetLayerViewport(commandBuffer)
      SetScissor(commandBuffer, clipStack[clipDepth - 1])
      var composite = value
      composite.Opacity = value.Opacity <= 0.0F ? 0.0F : 1.0F
      composite.BlendMode = 0u
      if program.ReplacesBackdrop {
        composite.Flags |= uint32(LayerRecordFlags.PreservesBackdrop)
        EmitBlendLayer(commandBuffer, activeExtent, composite, scratchTarget, scratchBackdrop)
      } else {
        EmitSampledLayer(commandBuffer, activeExtent, composite, scratchTarget)
      }
      FlushPendingPrimitiveDraw(commandBuffer)
      if sampledTarget != nil {
        ClearSampledDescriptor()
      }
      pool.ReleaseForReuse(scratchTarget)
      if let captured = scratchBackdrop {
        pool.ReleaseForReuse(captured)
      }
    }

  private func EmitBlendLayer(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value LayerRecord,
    target VulkanOffscreenLayerTarget?,
    backdrop VulkanOffscreenLayerTarget?) {
      if !primitivePrepass && (target == nil || backdrop == nil
          || target.DescriptorSet == VkDescriptorSet.Null || backdrop.DescriptorSet == VkDescriptorSet.Null) {
            throw InvalidOperationException("Vulkan blend layer descriptor is unavailable")
          }
      if value.BlendMode > uint32(int32(BlendMode.Luminosity)) {
        throw NotSupportedException("Vulkan blend mode is unavailable")
      }
      var push = VulkanPrimitiveGpuRecord{}
      FillTransform(&push, value.Bounds, PrimitiveTransform{ A: 1.0F, D: 1.0F }, extent)
      push.radii_x = value.Opacity
      let targetWidth = float32(value.ExtentWidth)
      let targetHeight = float32(value.ExtentHeight)
      push.params_x = (value.Bounds.X - value.OriginX) / targetWidth
      push.params_y = (value.Bounds.Y - value.OriginY) / targetHeight
      push.params_z = value.Bounds.Width / targetWidth
      push.params_w = value.Bounds.Height / targetHeight
      if let source = target {
        push.stopPositions_x = float32(source.ContentExtent.width) / float32(source.Extent.width)
        push.stopPositions_y = float32(source.ContentExtent.height) / float32(source.Extent.height)
        push.packedColors_x = uint32(BitConverter.SingleToInt32Bits(0.5F / float32(source.Extent.width)))
        push.packedColors_y = uint32(BitConverter.SingleToInt32Bits(0.5F / float32(source.Extent.height)))
      }
      if let source = backdrop {
        push.stopPositions_z = float32(source.ContentExtent.width) / float32(source.Extent.width)
        push.stopPositions_w = float32(source.ContentExtent.height) / float32(source.Extent.height)
        push.packedColors_z = uint32(BitConverter.SingleToInt32Bits(0.5F / float32(source.Extent.width)))
        push.packedColors_w = uint32(BitConverter.SingleToInt32Bits(0.5F / float32(source.Extent.height)))
      }
      push.packedColorsExtra_w = value.BlendMode
      let preservesBackdrop = (value.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u
      push.packedColorsExtra_z = preservesBackdrop ? 1u : 0u
      if !primitivePrepass {
        FlushPendingPrimitiveDraw(commandBuffer)
        EnsureDescriptorLayout(blendPipelineLayout)
        var descriptorSets = stackalloc[2]VkDescriptorSet
        descriptorSets[0] = target!!.DescriptorSet
        descriptorSets[1] = backdrop!!.DescriptorSet
        let bindDescriptors = dispatch.vkCmdBindDescriptorSets
        bindDescriptors(commandBuffer, VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS,
          blendPipelineLayout, 0u, 2u, &descriptorSets[0], 0u, nil)
        recordDescriptorChangeCount++
        sampledDescriptorBound = false
        sampledTarget = nil
        sampledImageId = ResourceId{}
        sampledSamplerId = ResourceId{}
        sampledSamplerMode = VulkanImageSamplerMode.Nearest
        sampledGeneration = 0uL
        pathDescriptorBound = false
        textDescriptorBound = false
        textAtlasId = ResourceId{}
      }
      let pipeline = preservesBackdrop
        ? primitivePipelines.BlendReplacePipeline : primitivePipelines.BlendPipeline
      BindPrimitiveAndDraw(commandBuffer, pipeline,
        blendPipelineLayout, *void(&push), 3u)
    }

  private func EmitTextSegment(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value CachedTextSegmentRefRecord,
    drawClipChainId int32,
    frame SceneFrame) {
      let rectOnlyScissor = ActiveRectOnlyScissorChainId()
      if primitivePrepass {
        return
      }
      guard let atlases = textAtlases else {
        throw NotSupportedException("Vulkan primitive renderer has no text atlas pipeline")
      }
      let segment = ValidateTextSegment(value, drawClipChainId, frame)
      if value.Bounds.IsEmpty {
        return
      }
      let scroll = frame.ScrollOffset(value.TransformIndex)
      FlushPendingPrimitiveBatch(commandBuffer)
      let textHasPathBand = (drawClipChainId > 0 && scissorTable.ChainHasPathBand(uint32(drawClipChainId)))
        || scissorTable.ChainHasPathBand(rectOnlyScissor)
      let canUseFastText = segment.EffectMode == 0u && !textHasPathBand
      var runIndex int32 = 0
      while runIndex < segment.RunCount {
        let run = segment.Runs[runIndex]
        let useFastText = canUseFastText && segment.Records[run.FirstInstance].glyphInput_y == 0u
        let selectedPipeline = if run.PipelineKind == 0u {
          useFastText ? primitivePipelines.TextFastPipeline : primitivePipelines.TextPipeline
        } else {
          primitivePipelines.TextPaintPipeline
        }
        if selectedPipeline == VkPipeline.Null {
          throw NotSupportedException("Vulkan primitive renderer has no selected text pipeline")
        }
        let globalFirst = uint64(value.FirstInstance) + uint64(run.FirstInstance)
        if globalFirst > uint64(uint32.MaxValue) {
          throw ArgumentOutOfRangeException("cached text global first instance")
        }
        let firstInstance = uint32(globalFirst)
        let instanceCount = uint32(run.InstanceCount)
        if CanAppendTextDraw(selectedPipeline, run.AtlasId, firstInstance,
          scroll.PixelX, scroll.PixelY, rectOnlyScissor) {
          AppendTextDraw(instanceCount)
        } else {
          FlushPendingTextDraw(commandBuffer)
          EnsureDescriptorLayout(textPipelineLayout)
          EnsureClipDescriptorAt(commandBuffer, textPipelineLayout, 1u)
          EnsureTextInstanceDescriptor(commandBuffer, textPipelineLayout)
          var framePush = HbGpuTextFrameConstants{}
          let scaleX = float32(physicalExtent.width) / float32(extent.width)
          let scaleY = float32(physicalExtent.height) / float32(extent.height)
          framePush.viewport_x = float32(physicalExtent.width)
          framePush.viewport_y = float32(physicalExtent.height)
          framePush.viewport_z = textFrameScaleX * scaleX
          framePush.viewport_w = textFrameScaleY * scaleY
          framePush.origin_x = currentOriginX * scaleX
          framePush.origin_y = currentOriginY * scaleY
          framePush.origin_z = -scroll.PixelX * scaleX
          framePush.origin_w = -scroll.PixelY * scaleY
          framePush.scissor_x = rectOnlyScissor
          let pushConstants = dispatch.vkCmdPushConstants
          pushConstants(commandBuffer, textPipelineLayout,
            uint32(VkConstants.VK_SHADER_STAGE_VERTEX_BIT),
            0u, TextPushConstantSize, *void(&framePush))
          let atlas = atlases.Resolve(run.AtlasId)
          if !textDescriptorBound || !SameResourceId(textAtlasId, run.AtlasId) {
            atlas.BindDescriptor(commandBuffer, textPipelineLayout)
            recordDescriptorChangeCount++
            textDescriptorBound = true
            textAtlasId = run.AtlasId
          }
          if activePipeline != selectedPipeline {
            let bindPipeline = dispatch.vkCmdBindPipeline
            bindPipeline(commandBuffer, VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS,
              selectedPipeline)
            recordPipelineChangeCount++
            activePipeline = selectedPipeline
          }
          BeginTextDraw(selectedPipeline, run.AtlasId, firstInstance,
            instanceCount, scroll.PixelX, scroll.PixelY, rectOnlyScissor)
        }
        runIndex = runIndex + 1
      }
    }

  private func ValidateTextSegment(
    value CachedTextSegmentRefRecord,
    drawClipChainId int32,
    frame SceneFrame) VulkanRetainedTextSegment{
      guard let atlases = textAtlases else {
        throw NotSupportedException("Vulkan primitive renderer has no text atlas pipeline")
      }
      if textPipelineLayout == VkPipelineLayout.Null {
        throw NotSupportedException("Vulkan primitive renderer has no text atlas pipeline")
      }
      ValidateBounds(value.Bounds)
      if drawClipChainId < 0 || drawClipChainId >= frame.ClipChainCount
        || value.TransformIndex < -1 || value.TransformIndex >= frame.TransformCount{
          throw ArgumentException("cached text segment clip chain is invalid")
        }
      if value.SegmentId == 0uL || value.SegmentVersion == 0uL
        || value.GlyphCount <= 0 || value.FirstInstance < 0
        || uint64(value.FirstInstance) > uint64(uint32.MaxValue) {
          throw ArgumentException("cached text segment reference is invalid")
        }
      guard let segment = value.Segment else {
        throw ArgumentNullException("segment")
      }
      if !VulkanRetainedTextValidation.ValidReferenceStorage(value, segment)
        || segment.ClipChainId < 0
        || segment.AtlasGeneration != resourceGeneration{
          throw ArgumentException("cached text segment is invalid")
        }
      ValidateBounds(segment.Bounds)
      if !VulkanRetainedTextValidation.SameBounds(value.Bounds, segment.Bounds) {
        throw ArgumentException("cached text segment bounds do not match")
      }
      if uint64(value.FirstInstance) + uint64(segment.RecordCount)
      > uint64(uint32.MaxValue) + 1uL {
        throw ArgumentOutOfRangeException("cached text global instance range")
      }
      if segment.RendererValidationCacheEligible
        && segment.RendererValidationValid
        && segment.RendererValidationVersion == segment.Version
        && segment.RendererValidationAtlasGeneration == resourceGeneration{
          return segment
        }
      var expectedFirst int32 = 0
      var runIndex int32 = 0
      while runIndex < segment.RunCount {
        let run = segment.Runs[runIndex]
        if run.FirstInstance < 0 || run.FirstInstance != expectedFirst
          || run.InstanceCount <= 0
          || run.InstanceCount > segment.RecordCount - expectedFirst
          || run.PipelineKind > 1u
          || !run.AtlasId.IsValid || run.AtlasId.Kind != SceneResourceKind.Atlas {
            throw ArgumentException("cached text segment run is invalid")
          }
        let atlas = atlases.Resolve(run.AtlasId)
        let atlasByteSize = uint64(atlas.TexelCount) * 8uL
        if run.ByteRangeEnd == 0uL || (run.ByteRangeEnd & 7uL) != 0uL
          || run.ByteRangeEnd > atlasByteSize {
            throw ArgumentOutOfRangeException("cached text atlas range")
          }
        let sample = segment.Records[run.FirstInstance]
        if sample.glyphInput_z != uint32(segment.ClipChainId)
          || sample.glyphInput_y > 3u {
            throw ArgumentException("cached text segment instance mirror is invalid")
          }
        expectedFirst = run.FirstInstance + run.InstanceCount
        runIndex = runIndex + 1
      }
      if expectedFirst != segment.RecordCount {
        throw ArgumentException("cached text segment runs do not partition records")
      }
      segment.RendererValidationVersion = segment.Version
      segment.RendererValidationAtlasGeneration = resourceGeneration
      segment.RendererValidationValid = true
      return segment
    }

  private func EnsureTextInstanceDescriptor(
    commandBuffer VkCommandBuffer,
    layout VkPipelineLayout) {
      if textInstanceDescriptorBound && textInstanceDescriptorLayout == layout
        && textInstanceDescriptorSlot == primitiveFrameSlot{
          return
        }
      textFrameData.Bind(commandBuffer, layout, 2u)
      textInstanceDescriptorBound = true
      textInstanceDescriptorLayout = layout
      textInstanceDescriptorSlot = primitiveFrameSlot
      recordDescriptorChangeCount++
    }

  private func LocalizeTransform(transform PrimitiveTransform) PrimitiveTransform -> PrimitiveTransform {
    A: transform.A,
    B: transform.B,
    C: transform.C,
    D: transform.D,
    TX: transform.TX - currentOriginX,
    TY: transform.TY - currentOriginY,
  }

  private func FillTransform(
    push * VulkanPrimitiveGpuRecord,
    bounds ConservativeBounds,
    transform PrimitiveTransform,
    extent VkExtent2D,
    preserveRectOrigin bool = false) {
      let localized = LocalizeTransform(transform)
      let width = float32(extent.width)
      let height = float32(extent.height)
      push -> rect_z = bounds.Width
      push -> rect_w = bounds.Height
      push -> transform0_x = 2.0F * localized.A / width
      push -> transform0_y = 2.0F * localized.C / width
      push -> transform0_w = 0.0F
      push -> transform1_x = 2.0F * localized.B / height
      push -> transform1_y = 2.0F * localized.D / height
      push -> transform1_w = 0.0F
      if preserveRectOrigin {
        push -> rect_x = bounds.X
        push -> rect_y = bounds.Y
        push -> transform0_z = 2.0F * localized.TX / width - 1.0F
        push -> transform1_z = 2.0F * localized.TY / height - 1.0F
      } else {
        let originX = localized.A * bounds.X + localized.C * bounds.Y + localized.TX
        let originY = localized.B * bounds.X + localized.D * bounds.Y + localized.TY
        push -> rect_x = 0.0F
        push -> rect_y = 0.0F
        push -> transform0_z = 2.0F * originX / width - 1.0F
        push -> transform1_z = 2.0F * originY / height - 1.0F
      }
    }

  private func ActiveScissorChainId() uint32 {
    if forceZeroScissor {
      return 0u
    }
    return scissorTable.ResolveChainId(
      activeRectClipStack[clipDepth - 1],
      currentDrawClipChainId,
      currentOriginX,
      currentOriginY,
      activeExtent,
      physicalExtent
    )
  }

  private func ActiveRectOnlyScissorChainId() uint32 {
    if forceZeroScissor {
      return 0u
    }
    return scissorTable.ResolveChainId(
      activeRectClipStack[clipDepth - 1],
      0,
      currentOriginX,
      currentOriginY,
      activeExtent,
      physicalExtent
    )
  }

  private func PackBatchedUiHeader(kind uint32, expandQuad bool, ditherX float32 = 0.0F) float32 {
    let quantizedX = Math.Clamp(int32(MathF.Round(ditherX * 16.0F)), -134217728, 134217727)
    let bits = (expandQuad ? 1u : 0u) | ((kind & 7u) << 1) | (uint32(quantizedX) << 4)
    return BitConverter.UInt32BitsToSingle(bits)
  }

  private func PackGradientExtraY(fourthAlpha uint32, ditherY float32) uint32 {
    let quantizedY = Math.Clamp(int32(MathF.Round(ditherY * 16.0F)), -2097152, 2097151)
    return (fourthAlpha & 0x3ffu) | (uint32(quantizedY) << 10)
  }

  private func FlushPendingGradientStops(frame SceneFrame) {
    if !primitivePrepass || pendingGradientStops.Count == 0 {
      return
    }
    for item in pendingGradientStops {
      let auxStart = primitiveRecordCount
      primitiveFrameData.PatchRecordWord(item.OwnerRecordIndex, 31, uint32(auxStart))
      WriteGradientStopRecords(frame, item.StopStart, item.StopCount, item.Opacity)
    }
    pendingGradientStops.Clear()
  }

  private func GradientRecordCount(count int32) uint64 -> if count <= 4 { 1uL } else { 1uL + (uint64(count) + 3uL) / 4uL }

  // Long gradients store packed stop groups after all primary draw records in the same SSBO.
  private func WriteGradientStopRecords(frame SceneFrame, start int32, count int32, opacity float32) {
    if !primitivePrepass || count <= 4 { return }
    var offset int32 = 0
    while offset < count {
      let groupCount = Math.Min(4, count - offset)
      var group = VulkanPrimitiveGpuRecord{}
      FillGradientStops(&group, frame, start + offset, groupCount, opacity)
      primitiveFrameData.WriteRecord(primitiveRecordCount, *void(&group))
      primitiveRecordCount++
      offset += groupCount
    }
  }

  private func FillGradientStops(
    push * VulkanPrimitiveGpuRecord,
    frame SceneFrame,
    start int32,
    count int32,
    opacity float32) {
      let first = frame.GradientStops[start]
      let second = frame.GradientStops[start + Math.Min(1, count - 1)]
      var third = second
      var fourth = second
      if count >= 3 {
        third = frame.GradientStops[start + 2]
      }
      if count >= 4 {
        fourth = frame.GradientStops[start + 3]
      }
      push -> stopPositions_x = first.Offset
      push -> stopPositions_y = second.Offset
      push -> stopPositions_z = third.Offset
      push -> stopPositions_w = fourth.Offset
      let packedFirst = PackColor(first.Color, opacity)
      let packedSecond = PackColor(second.Color, opacity)
      let packedThird = PackColor(third.Color, opacity)
      let packedFourth = PackColor(fourth.Color, opacity)
      push -> packedColors_x = packedFirst.Rgb
      push -> packedColors_y = packedSecond.Rgb
      push -> packedColors_z = packedThird.Rgb
      push -> packedColors_w = PackAlphaTriplet(packedFirst.Alpha, packedSecond.Alpha, packedThird.Alpha)
      push -> packedColorsExtra_x = packedFourth.Rgb
      push -> packedColorsExtra_y = packedFourth.Alpha
      push -> packedColorsExtra_z = uint32(count)
      push -> packedColorsExtra_w = 0u
    }

  private func WritePrepassRecord(pushData * void) {
    let primitiveWords = *uint32(nint(pushData))
    primitiveWords[PrimitiveClipDrawOrdinalWord] = ActiveScissorChainId()
    primitiveFrameData.WriteRecord(primitiveRecordCount, pushData)
    primitiveRecordCount = primitiveRecordCount + 1
  }

  private func BindAndDraw(commandBuffer VkCommandBuffer, pipeline VkPipeline, pushData * void) {
    BindPrimitiveAndDraw(commandBuffer, pipeline, pipelineLayout, pushData, 1u)
  }

  private func BindPrimitiveAndDraw(
    commandBuffer VkCommandBuffer,
    pipeline VkPipeline,
    layout VkPipelineLayout,
    pushData * void,
    clipSetIndex uint32
  ) {
      if pushData == nil {
        throw ArgumentNullException("pushData")
      }
      if primitivePrepass {
        WritePrepassRecord(pushData)
        return
      }
      QueuePrimitiveDraw(commandBuffer, pipeline, layout, clipSetIndex, layout == pipelineLayout)
    }

  private func EnsureFallbackSampledDescriptor(commandBuffer VkCommandBuffer, layout VkPipelineLayout) {
    var descriptorSet = fallbackImageDescriptorSet
    let bindDescriptors = dispatch.vkCmdBindDescriptorSets
    bindDescriptors(
      commandBuffer,
      VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS,
      layout,
      0u,
      1u,
      &descriptorSet,
      0u,
      nil
    )
    sampledDescriptorBound = true
    sampledTarget = nil
    sampledImageId = ResourceId{}
    sampledSamplerId = ResourceId{}
    sampledSamplerMode = VulkanImageSamplerMode.Nearest
    sampledGeneration = 0uL
    recordDescriptorChangeCount++
  }

  private func EnsureBatchedStrokeDescriptor(commandBuffer VkCommandBuffer, layout VkPipelineLayout) {
    if strokeDescriptorBound {
      return
    }
    var boundStroke = false
    if let strokeData = pathStrokeFrameData {
      if strokeData.HasStrokes {
        strokeData.Bind(commandBuffer, layout, 3u)
        boundStroke = true
      }
    }
    if !boundStroke {
      var descriptorSet = fallbackStrokeDescriptorSet
      let bindDescriptors = dispatch.vkCmdBindDescriptorSets
      bindDescriptors(
        commandBuffer,
        VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS,
        layout,
        3u,
        1u,
        &descriptorSet,
        0u,
        nil
      )
    }
    strokeDescriptorBound = true
    recordDescriptorChangeCount++
  }

  private func EnsurePrimitiveDescriptor(commandBuffer VkCommandBuffer, layout VkPipelineLayout) {
    if primitiveDescriptorBound && primitiveDescriptorLayout == layout
      && primitiveDescriptorSlot == primitiveFrameSlot{
        return
      }
    let setIndex = layout == shaderEffectPipelineLayout ? 3u : 2u
    primitiveFrameData.Bind(commandBuffer, layout, setIndex)
    primitiveDescriptorBound = true
    primitiveDescriptorLayout = layout
    primitiveDescriptorSlot = primitiveFrameSlot
    recordDescriptorChangeCount++
  }

  private func EnsureDescriptorLayout(layout VkPipelineLayout) {
    if boundDescriptorLayout == layout {
      return
    }
    boundDescriptorLayout = layout
    boundBackdropPyramid = nil
    strokeDescriptorBound = false
    clipDescriptorBound = false
    clipDescriptorLayout = VkPipelineLayout.Null
    clipDescriptorSlot = -1
    primitiveDescriptorBound = false
    primitiveDescriptorLayout = VkPipelineLayout.Null
    primitiveDescriptorSlot = -1
    textInstanceDescriptorBound = false
    textInstanceDescriptorLayout = VkPipelineLayout.Null
    textInstanceDescriptorSlot = -1
    sampledDescriptorBound = false
    sampledTarget = nil
    sampledImageId = ResourceId{}
    sampledSamplerId = ResourceId{}
    sampledSamplerMode = VulkanImageSamplerMode.Nearest
    sampledGeneration = 0uL
    textDescriptorBound = false
    textAtlasId = ResourceId{}
  }

  private func SameResourceId(left ResourceId, right ResourceId) bool -> left.Kind == right.Kind
    && left.LogicalId == right.LogicalId
    && left.Version == right.Version

  private func PushClip(clipIndex int32) {
    if clipDepth >= clipStack.Length {
      throw InvalidOperationException("Vulkan primitive clip stack capacity exceeded")
    }
    clipStack[clipDepth] = clipStack[clipDepth - 1]
    activeRectClipStack[clipDepth] = clipIndex
    clipDepth = clipDepth + 1
  }

  private func PopClip() {
    if clipDepth <= 1 {
      throw InvalidOperationException("Vulkan primitive clip stack underflow")
    }
    clipDepth = clipDepth - 1
  }

  private func ResolveClip(
    bounds ConservativeBounds,
    transform PrimitiveTransform,
    extent VkExtent2D) PrimitiveClip{
      if bounds.IsEmpty {
        return PrimitiveClip{ Left: 0, Top: 0, Right: 0, Bottom: 0 }
      }
      let localized = LocalizeTransform(transform)
      let x0 = localized.A * bounds.X + localized.C * bounds.Y + localized.TX
      let y0 = localized.B * bounds.X + localized.D * bounds.Y + localized.TY
      let x1 = localized.A * bounds.Right + localized.C * bounds.Bottom + localized.TX
      let y1 = localized.B * bounds.Right + localized.D * bounds.Bottom + localized.TY
      ValidateFinite(x0, "clip x0")
      ValidateFinite(y0, "clip y0")
      ValidateFinite(x1, "clip x1")
      ValidateFinite(y1, "clip y1")
      var leftValue = MathF.Floor(MathF.Min(x0, x1))
      var topValue = MathF.Floor(MathF.Min(y0, y1))
      var rightValue = MathF.Ceiling(MathF.Max(x0, x1))
      var bottomValue = MathF.Ceiling(MathF.Max(y0, y1))
      let width = float32(extent.width)
      let height = float32(extent.height)
      if leftValue < 0.0F { leftValue = 0.0F }
      if topValue < 0.0F { topValue = 0.0F }
      if rightValue < 0.0F { rightValue = 0.0F }
      if bottomValue < 0.0F { bottomValue = 0.0F }
      if leftValue > width { leftValue = width }
      if topValue > height { topValue = height }
      if rightValue > width { rightValue = width }
      if bottomValue > height { bottomValue = height }
      if rightValue < leftValue { rightValue = leftValue }
      if bottomValue < topValue { bottomValue = topValue }
      return PrimitiveClip{
        Left: int32(leftValue),
        Top: int32(topValue),
        Right: int32(rightValue),
        Bottom: int32(bottomValue),
      }
    }

  private func Intersect(first PrimitiveClip, second PrimitiveClip) PrimitiveClip {
    var result = PrimitiveClip{}
    result.Left = first.Left > second.Left ? first.Left : second.Left
    result.Top = first.Top > second.Top ? first.Top : second.Top
    result.Right = first.Right < second.Right ? first.Right : second.Right
    result.Bottom = first.Bottom < second.Bottom ? first.Bottom : second.Bottom
    if result.Right < result.Left { result.Right = result.Left }
    if result.Bottom < result.Top { result.Bottom = result.Top }
    return result
  }

  private func SetScissor(commandBuffer VkCommandBuffer, value PrimitiveClip) {
    FlushPendingPrimitiveDraw(commandBuffer)
    var scissor = VkRect2D{}
    scissor.offset = VkOffset2D{}
    let scaleX = float32(physicalExtent.width) / float32(activeExtent.width)
    let scaleY = float32(physicalExtent.height) / float32(activeExtent.height)
    scissor.offset.x = int32(MathF.Floor(float32(value.Left) * scaleX))
    scissor.offset.y = int32(MathF.Floor(float32(value.Top) * scaleY))
    var width = int32(MathF.Ceiling(float32(value.Right) * scaleX)) - scissor.offset.x
    var height = int32(MathF.Ceiling(float32(value.Bottom) * scaleY)) - scissor.offset.y
    if width < 0 { width = 0 }
    if height < 0 { height = 0 }
    scissor.extent.width = uint32(width)
    scissor.extent.height = uint32(height)
    let setScissor = dispatch.vkCmdSetScissor
    setScissor(commandBuffer, 0u, 1u, &scissor)
  }

  private func ResolveTransform(frame SceneFrame, index int32) PrimitiveTransform {
    if index < -1 || index >= frame.TransformCount {
      throw ArgumentOutOfRangeException("transform index")
    }
    var result = PrimitiveTransform{ A: 1.0F, B: 0.0F, C: 0.0F, D: 1.0F, TX: 0.0F, TY: 0.0F }
    var current = index
    var steps int32 = 0
    var scrollX float32
    var scrollY float32
    while current >= 0 {
      if current >= frame.TransformCount || steps >= frame.TransformCount {
        throw InvalidOperationException("Vulkan primitive transform chain is invalid")
      }
      let value = frame.Transforms[current]
      ValidateTransformRecord(value, frame.TransformCount)
      if value.IsScrollPlacement {
        scrollX += value.TX
        scrollY += value.TY
      } else {
        result = Compose(value, result)
      }
      current = value.ParentIndex
      steps = steps + 1
    }
    result.TX -= scrollX
    result.TY -= scrollY
    ValidateFinite(result.A, "resolved transform a")
    ValidateFinite(result.B, "resolved transform b")
    ValidateFinite(result.C, "resolved transform c")
    ValidateFinite(result.D, "resolved transform d")
    ValidateFinite(result.TX, "resolved transform tx")
    ValidateFinite(result.TY, "resolved transform ty")
    return result
  }

  private func Compose(outer TransformRecord, inner PrimitiveTransform) PrimitiveTransform -> PrimitiveTransform {
    A: outer.A * inner.A + outer.C * inner.B,
    B: outer.B * inner.A + outer.D * inner.B,
    C: outer.A * inner.C + outer.C * inner.D,
    D: outer.B * inner.C + outer.D * inner.D,
    TX: outer.A * inner.TX + outer.C * inner.TY + outer.TX,
    TY: outer.B * inner.TX + outer.D * inner.TY + outer.TY,
  }

  private func PackColor(value uint32, opacity float32) PackedPrimitiveColor {
    let rgba = int32(value)
    let red = (rgba >> int32(24)) & int32(255)
    let green = (rgba >> int32(16)) & int32(255)
    let blue = (rgba >> int32(8)) & int32(255)
    let alpha = float32(rgba & int32(255)) / 255.0F
    let effectiveAlpha = Clamp01(alpha * opacity)
    let packedRed = Quantize(float32(red) / 255.0F * effectiveAlpha, 2047u)
    let packedGreen = Quantize(float32(green) / 255.0F * effectiveAlpha, 2047u)
    let packedBlue = Quantize(float32(blue) / 255.0F * effectiveAlpha, 1023u)
    let packedAlpha = Quantize(effectiveAlpha, 1023u)
    let packedRgb = uint32(int32(packedRed)
      | (int32(packedGreen) << int32(11))
      | (int32(packedBlue) << int32(22)))
    return PackedPrimitiveColor{ Rgb: packedRgb, Alpha: packedAlpha }
  }

  private func PackAlphaTriplet(first uint32, second uint32, third uint32) uint32 -> uint32((int32(first) & int32(1023))
    | ((int32(second) & int32(1023)) << int32(10))
    | ((int32(third) & int32(1023)) << int32(20)))

  private func Quantize(value float32, maximum uint32) uint32 {
    let bounded = Clamp01(value)
    return uint32(int32(bounded * float32(maximum) + 0.5F))
  }

  private func Clamp01(value float32) float32 {
    if value <= 0.0F { return 0.0F }
    return if value >= 1.0F { 1.0F } else { value }
  }

  private func ClampLength(value float32, limit float32) float32 {
    if value <= 0.0F { return 0.0F }
    return if value >= limit { limit } else { value }
  }

}
