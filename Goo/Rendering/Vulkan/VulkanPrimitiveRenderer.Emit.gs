package Goo

import System
import System.IO
import System.Runtime.InteropServices

internal unsafe partial class VulkanPrimitiveRenderer {
  private func ValidateChunk(frame SceneFrame, value SceneChunk) {
    if value.FirstDraw < 0 || value.DrawCount < 0
      || value.FirstDraw > frame.DrawRefCount
      || value.DrawCount > frame.DrawRefCount - value.FirstDraw {
        throw ArgumentOutOfRangeException("scene chunk draw range")
      }
    if value.FirstResource < 0 || value.ResourceCount < 0
      || value.FirstResource > frame.ResourceRefCount
      || value.ResourceCount > frame.ResourceRefCount - value.FirstResource {
        throw ArgumentOutOfRangeException("scene chunk resource range")
      }
    ValidateBounds(value.Bounds)
  }

  private func ValidateRectClip(frame SceneFrame, value RectClipRecord) {
    ValidateBounds(value.Bounds)
    ValidateTransformIndex(frame, value.TransformIndex)
    if value.ParentIndex < -1 || value.ParentIndex >= frame.RectClipCount {
      throw ArgumentOutOfRangeException("clip parent index")
    }
    let transform = LocalizeTransform(ResolveTransform(frame, value.TransformIndex))
    if !value.Bounds.IsEmpty {
      ValidateFinite(transform.A * value.Bounds.X + transform.C * value.Bounds.Y + transform.TX, "clip x0")
      ValidateFinite(transform.B * value.Bounds.X + transform.D * value.Bounds.Y + transform.TY, "clip y0")
      ValidateFinite(transform.A * value.Bounds.Right + transform.C * value.Bounds.Bottom + transform.TX, "clip x1")
      ValidateFinite(transform.B * value.Bounds.Right + transform.D * value.Bounds.Bottom + transform.TY, "clip y1")
    }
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

  private func ValidateRadii(r0 float32, r1 float32, r2 float32, r3 float32) {
    ValidateRadius(r0)
    ValidateRadius(r1)
    ValidateRadius(r2)
    ValidateRadius(r3)
  }

  private func SetRadii(ref push VulkanPrimitiveGpuRecord, r0 float32, r1 float32, r2 float32, r3 float32) {
    push.radii_x = r0
    push.radii_y = r1
    push.radii_z = r2
    push.radii_w = r3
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
      ValidateRadii(radiusTopLeft, radiusTopRight, radiusBottomRight, radiusBottomLeft)
      ValidateRadius(opaqueBorderWidth)
      ValidateRadius(opaqueBorderHeight)
      ValidateOpacity(opacity)
      ValidateTransformIndex(frame, transformIndex)
      let contentTransform = ResolveContentTransform(frame, transformIndex)
      let scroll = ResolveScrollOffset(frame, transformIndex)
      var transformSlot = ResolveTransformSlotForIndex(frame, transformIndex)
      var transform = contentTransform
      var solidBounds = bounds
      if snapToPixels && transform.B == 0.0F && transform.C == 0.0F {
        let fractionalScroll = scroll.X != MathF.Truncate(scroll.X) || scroll.Y != MathF.Truncate(scroll.Y)
        if fractionalScroll {
          let worldTransform = ResolveTransform(frame, transformIndex)
          let x0 = MathF.Round(worldTransform.A * bounds.X + worldTransform.TX)
          let x1 = MathF.Round(worldTransform.A * bounds.Right + worldTransform.TX)
          let y0 = MathF.Round(worldTransform.D * bounds.Y + worldTransform.TY)
          let y1 = MathF.Round(worldTransform.D * bounds.Bottom + worldTransform.TY)
          solidBounds = ConservativeBounds{
            X: MathF.Min(x0, x1), Y: MathF.Min(y0, y1),
            Width: MathF.Abs(x1 - x0), Height: MathF.Abs(y1 - y0),
          }
          transform = PrimitiveTransform{ A: 1.0F, D: 1.0F }
          transformSlot = 0u
          chunkEmitFastEligible = false
        } else {
          let x0 = MathF.Round(contentTransform.A * bounds.X + contentTransform.TX)
          let x1 = MathF.Round(contentTransform.A * bounds.Right + contentTransform.TX)
          let y0 = MathF.Round(contentTransform.D * bounds.Y + contentTransform.TY)
          let y1 = MathF.Round(contentTransform.D * bounds.Bottom + contentTransform.TY)
          solidBounds = ConservativeBounds{
            X: MathF.Min(x0, x1), Y: MathF.Min(y0, y1),
            Width: MathF.Abs(x1 - x0), Height: MathF.Abs(y1 - y0),
          }
          transform = PrimitiveTransform{ A: 1.0F, D: 1.0F }
        }
      }
      if solidBounds.IsEmpty { return }
      EmitSolidResolved(commandBuffer, extent, solidBounds, radiusTopLeft, radiusTopRight,
        radiusBottomRight, radiusBottomLeft, opaqueBorderWidth, opaqueBorderHeight,
        color, opacity, transform, transformSlot)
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
    contentTransform PrimitiveTransform, transformSlot uint32) {
      let _ = extent
      var push = VulkanPrimitiveGpuRecord{}
      FillContentTransform(ref push, bounds, contentTransform, transformSlot)
      let expand = radiusTopLeft > 0.0F || radiusTopRight > 0.0F
        || radiusBottomRight > 0.0F || radiusBottomLeft > 0.0F
        || contentTransform.B != 0.0F || contentTransform.C != 0.0F
      push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindSolid, expand)
      SetRadii(ref push, radiusTopLeft, radiusTopRight, radiusBottomRight, radiusBottomLeft)
      push.params_x = SnapBorderWidth(opaqueBorderWidth)
      push.params_y = SnapBorderWidth(opaqueBorderHeight)
      let packed = PackColor(color, opacity)
      push.packedColors_x = packed.Rgb
      push.packedColors_w = packed.Alpha
      BindAndDraw(commandBuffer, SelectBatchedUiPipeline(), ref push)
    }

  private func SnapBorderWidth(value float32) float32 ->
    value > 0.0F ? MathF.Max(MathF.Round(value, MidpointRounding.AwayFromZero), 1.0F) : 0.0F

  private func EmitShadow(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value ShadowRecord,
    frame SceneFrame) {
      ValidateBounds(value.Bounds)
      ValidateRadii(value.RadiusTopLeft, value.RadiusTopRight, value.RadiusBottomRight, value.RadiusBottomLeft)
      ValidateFinite(value.OffsetX, "shadow offset x")
      ValidateFinite(value.OffsetY, "shadow offset y")
      ValidateFinite(value.Spread, "shadow spread")
      ValidateFinite(value.Blur, "shadow blur")
      if value.Blur < 0.0F { throw ArgumentOutOfRangeException("shadow blur") }
      if value.MaskId.IsValid && value.MaskIndex < 0 {
        throw NotSupportedException("Vulkan primitive renderer does not support external shadow masks")
      }
      ValidateTransformIndex(frame, value.TransformIndex)
      let contentTransform = ResolveContentTransform(frame, value.TransformIndex)
      let transformSlot = ResolveTransformSlotForIndex(frame, value.TransformIndex)
      if value.Bounds.IsEmpty { return }
      let sourceWidth = value.Bounds.Width + value.Spread + value.Spread
      let sourceHeight = value.Bounds.Height + value.Spread + value.Spread
      if !value.Inset && (sourceWidth <= 0.0F || sourceHeight <= 0.0F) { return }
      let spread = value.Spread
      let blurExtent = value.Blur > 0.0F ? value.Blur * 2.0F + 2.0F : 0.0F
      let offsetExtent = MathF.Max(MathF.Abs(value.OffsetX), MathF.Abs(value.OffsetY))
      let expansion = value.Inset ? MathF.Max(blurExtent, offsetExtent) : blurExtent + MathF.Max(spread, 0.0F)
      let shadowBounds = ConservativeBounds{
        X: value.Bounds.X + value.OffsetX - expansion,
        Y: value.Bounds.Y + value.OffsetY - expansion,
        Width: value.Bounds.Width + expansion + expansion,
        Height: value.Bounds.Height + expansion + expansion,
      }
      if shadowBounds.IsEmpty { return }
      var push = VulkanPrimitiveGpuRecord{}
      FillContentTransform(ref push, shadowBounds, contentTransform, transformSlot)
      push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindShadow, false)
      SetRadii(ref push, value.RadiusTopLeft, value.RadiusTopRight, value.RadiusBottomRight, value.RadiusBottomLeft)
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
        if value.MaskIndex >= frame.ClipMaskCount { throw ArgumentOutOfRangeException("shadow mask index") }
        let scaleX = float32(physicalExtent.width) / float32(extent.width)
        let scaleY = float32(physicalExtent.height) / float32(extent.height)
        let shadowScale = MathF.Sqrt(scaleX * scaleY)
        push.params_x *= shadowScale
        push.params_y *= shadowScale
        push.params_z *= scaleX
        push.params_w *= scaleY
        let mask = frame.ClipMasks[value.MaskIndex]
        if mask.Stroke.Width > 0.0F && !mask.IsAnalytic {
          let (inflateX, inflateY) = StrokeSampleInflation(
            ResolveTransform(frame, mask.TransformIndex), mask.ScaleX, mask.ScaleY, mask.Stroke, true)
          push.stopPositions_z = inflateX
          push.stopPositions_w = inflateY
        }
        push.packedColorsExtra_y = (scissorTable.MaskRecordIndex(value.MaskIndex) << 1) | 1u
      }
      BindAndDraw(commandBuffer, primitivePipelines.BatchedUiPipeline, ref push)
    }

  private func DrawBorderBand(
    commandBuffer VkCommandBuffer,
    pipeline VkPipeline,
    ref push VulkanPrimitiveGpuRecord,
    x float32, y float32, z float32, w float32) {
      push.params_x = x
      push.params_y = y
      push.params_z = z
      push.params_w = w
      BindAndDraw(commandBuffer, pipeline, ref push)
    }

  private func EmitBorder(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value PerEdgeBorderRecord,
    frame SceneFrame) {
      let bounds = value.Bounds
      ValidateBounds(bounds)
      ValidateRadii(value.TopWidth, value.RightWidth, value.BottomWidth, value.LeftWidth)
      ValidateRadii(value.RadiusTopLeft, value.RadiusTopRight, value.RadiusBottomRight, value.RadiusBottomLeft)
      ValidateTransformIndex(frame, value.TransformIndex)
      let contentTransform = ResolveContentTransform(frame, value.TransformIndex)
      let transformSlot = ResolveTransformSlotForIndex(frame, value.TransformIndex)
      if bounds.IsEmpty { return }
      let topWidth = Math.Clamp(SnapBorderWidth(value.TopWidth), 0.0F, bounds.Height)
      let bottomWidth = Math.Clamp(SnapBorderWidth(value.BottomWidth), 0.0F, MathF.Max(bounds.Height - topWidth, 0.0F))
      let rightWidth = Math.Clamp(SnapBorderWidth(value.RightWidth), 0.0F, bounds.Width)
      let leftWidth = Math.Clamp(SnapBorderWidth(value.LeftWidth), 0.0F, MathF.Max(bounds.Width - rightWidth, 0.0F))
      if value.Style != uint32(int32(BorderStyle.Solid))
        && value.Style != uint32(int32(BorderStyle.Dashed))
        && value.Style != uint32(int32(BorderStyle.Dotted)) {
          throw NotSupportedException("Vulkan primitive renderer received an unknown border style")
        }
      let rounded = value.RadiusTopLeft > 0.0F || value.RadiusTopRight > 0.0F
        || value.RadiusBottomRight > 0.0F || value.RadiusBottomLeft > 0.0F
      let rotated = contentTransform.B != 0.0F || contentTransform.C != 0.0F
      if value.Style != uint32(int32(BorderStyle.Solid)) || rounded {
        var push = VulkanPrimitiveGpuRecord{}
        FillContentTransform(ref push, bounds, contentTransform, transformSlot)
        push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindBorder, rounded || rotated)
        SetRadii(ref push, topWidth, rightWidth, bottomWidth, leftWidth)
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
            let extraX = MathF.Max(2.0F, 2.0F / MathF.Max(MathF.Abs(contentTransform.A), 0.25F))
            let extraY = MathF.Max(2.0F, 2.0F / MathF.Max(MathF.Abs(contentTransform.D), 0.25F))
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
              DrawBorderBand(commandBuffer, pipeline, ref push, -padU, -padV, 1.0F + padU, vTop)
              DrawBorderBand(commandBuffer, pipeline, ref push, -padU, vBottom, 1.0F + padU, 1.0F + padV)
              DrawBorderBand(commandBuffer, pipeline, ref push, -padU, vTop, uLeft, vBottom)
              DrawBorderBand(commandBuffer, pipeline, ref push, uRight, vTop, 1.0F + padU, vBottom)
              return
            }
          }
          DrawBorderBand(commandBuffer, pipeline, ref push, 0.0F, 0.0F, 0.0F, 0.0F)
          return
        }
        DrawBorderBand(commandBuffer, primitivePipelines.BatchedUiPipeline, ref push,
          0.0F, bounds.Width, bounds.Width + bounds.Height, bounds.Width + bounds.Height + bounds.Width)
        return
      }
      let interiorHeight = MathF.Max(bounds.Height - topWidth - bottomWidth, 0.0F)
      if topWidth > 0.0F {
        EmitSolidResolved(commandBuffer, extent,
          ConservativeBounds{ X: bounds.X, Y: bounds.Y, Width: bounds.Width, Height: topWidth },
          0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, value.TopColor, 1.0F, contentTransform, transformSlot)
      }
      if rightWidth > 0.0F && interiorHeight > 0.0F {
        EmitSolidResolved(commandBuffer, extent,
          ConservativeBounds{ X: bounds.X + bounds.Width - rightWidth, Y: bounds.Y + topWidth, Width: rightWidth, Height: interiorHeight },
          0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, value.RightColor, 1.0F, contentTransform, transformSlot)
      }
      if bottomWidth > 0.0F {
        EmitSolidResolved(commandBuffer, extent,
          ConservativeBounds{ X: bounds.X, Y: bounds.Y + bounds.Height - bottomWidth, Width: bounds.Width, Height: bottomWidth },
          0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, value.BottomColor, 1.0F, contentTransform, transformSlot)
      }
      if leftWidth > 0.0F && interiorHeight > 0.0F {
        EmitSolidResolved(commandBuffer, extent,
          ConservativeBounds{ X: bounds.X, Y: bounds.Y + topWidth, Width: leftWidth, Height: interiorHeight },
          0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, value.LeftColor, 1.0F, contentTransform, transformSlot)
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
      let width = MathF.Max(value.Bounds.Width, 0.0001F)
      let height = MathF.Max(value.Bounds.Height, 0.0001F)
      EmitGradient(commandBuffer, extent, value.Bounds,
        value.RadiusTopLeft, value.RadiusTopRight, value.RadiusBottomRight, value.RadiusBottomLeft,
        (value.StartX - value.Bounds.X) / width, (value.StartY - value.Bounds.Y) / height,
        (value.EndX - value.Bounds.X) / width, (value.EndY - value.Bounds.Y) / height,
        value.StopStart, value.StopCount, value.Opacity, value.TransformIndex,
        VulkanShaderAbi.GooUiKindLinearGradient, frame)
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
      let width = MathF.Max(value.Bounds.Width, 0.0001F)
      let height = MathF.Max(value.Bounds.Height, 0.0001F)
      EmitGradient(commandBuffer, extent, value.Bounds,
        value.RadiusTopLeft, value.RadiusTopRight, value.RadiusBottomRight, value.RadiusBottomLeft,
        (value.CenterX - value.Bounds.X) / width, (value.CenterY - value.Bounds.Y) / height,
        MathF.Max(value.RadiusX / width, 0.0001F), MathF.Max(value.RadiusY / height, 0.0001F),
        value.StopStart, value.StopCount, value.Opacity, value.TransformIndex,
        VulkanShaderAbi.GooUiKindRadialGradient, frame)
    }

  private func EmitGradient(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    bounds ConservativeBounds,
    rTL float32, rTR float32, rBR float32, rBL float32,
    p0 float32, p1 float32, p2 float32, p3 float32,
    stopStart int32, stopCount int32, opacity float32,
    transformIndex int32, kind uint32, frame SceneFrame) {
      ValidateRadii(rTL, rTR, rBR, rBL)
      ValidateOpacity(opacity)
      ValidateTransformIndex(frame, transformIndex)
      ValidateGradientStops(frame, stopStart, stopCount)
      let _ = extent
      let contentTransform = ResolveContentTransform(frame, transformIndex)
      let transformSlot = ResolveTransformSlotForIndex(frame, transformIndex)
      if bounds.IsEmpty { return }
      var push = VulkanPrimitiveGpuRecord{}
      FillContentTransform(ref push, bounds, contentTransform, transformSlot)
      let expand = rTL > 0.0F || rTR > 0.0F || rBR > 0.0F || rBL > 0.0F
        || contentTransform.B != 0.0F || contentTransform.C != 0.0F
      push.transform1_w = PackBatchedUiHeader(kind, expand)
      SetRadii(ref push, rTL, rTR, rBR, rBL)
      push.params_x = p0
      push.params_y = p1
      push.params_z = p2
      push.params_w = p3
      FillGradientStops(ref push, frame, stopStart, stopCount, opacity)
      push.packedColorsExtra_w = 0u
      if primitivePrepass {
        if stopCount > 4 {
          WritePrepassRecord(ref push, StagingKindMultiStopGradient)
          WriteGradientStopRecords(frame, stopStart, stopCount, opacity)
        } else {
          WritePrepassRecord(ref push, StagingKindOrdered)
        }
        return
      }
      QueuePrimitiveDraw(commandBuffer, SelectBatchedUiPipeline(), primitivePipelines.PipelineLayout, 1u, true)
    }

  private func EmitImage(commandBuffer VkCommandBuffer, extent VkExtent2D, value CachedImageRefRecord, frame SceneFrame) {
    let _ = extent
    if imageResources == nil { throw NotSupportedException("Vulkan primitive renderer has no image resources") }
    ValidateBounds(value.Bounds)
    ValidateOpacity(value.Opacity)
    ValidateTransformIndex(frame, value.TransformIndex)
    if !value.ImageId.IsValid || value.ImageId.Kind != SceneResourceKind.Image {
      throw ArgumentException("cached image id is not an image")
    }
    if !value.SamplerId.IsValid || value.SamplerId.Kind != SceneResourceKind.Sampler {
      throw ArgumentException("cached image sampler id is not a sampler")
    }
    if value.Sampling != 0u && value.Sampling != 1u { throw ArgumentOutOfRangeException("sampling") }
    let samplerMode = value.Sampling == 0u ? VulkanImageSamplerMode.Nearest : VulkanImageSamplerMode.Linear
    ValidateFinite(value.SourceX, "cached image source x")
    ValidateFinite(value.SourceY, "cached image source y")
    ValidateFinite(value.SourceWidth, "cached image source width")
    ValidateFinite(value.SourceHeight, "cached image source height")
    if value.SourceX < 0.0F || value.SourceY < 0.0F
      || value.SourceWidth <= 0.0F || value.SourceHeight <= 0.0F
      || value.SourceX + value.SourceWidth > 1.0F || value.SourceY + value.SourceHeight > 1.0F {
        throw ArgumentOutOfRangeException("cached image source rectangle")
      }
    let lookup = imageResources!!.Lookup(value.ImageId, value.SamplerId, samplerMode, resourceGeneration)
    if !lookup.Found || !lookup.Renderable { throw InvalidOperationException("Vulkan cached image is not renderable") }
    if value.Bounds.IsEmpty { return }
    let contentTransform = ResolveContentTransform(frame, value.TransformIndex)
    let transformSlot = ResolveTransformSlotForIndex(frame, value.TransformIndex)
    var push = VulkanPrimitiveGpuRecord{
      radii_x: value.Opacity, radii_y: 1.0F,
      params_x: value.SourceX, params_y: value.SourceY, params_z: value.SourceWidth, params_w: value.SourceHeight,
      stopPositions_x: 1.0F, stopPositions_y: 1.0F,
    }
    FillContentTransform(ref push, value.Bounds, contentTransform, transformSlot)
    if let external = lookup.External {
      push.radii_y = external.Description.AlphaMode == GpuSurfaceAlphaMode.Premultiplied ? 1.0F : 0.0F
      ApplyExternalFrame(ref push, external, value, contentTransform, transformSlot)
    }
    push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindSampledImage, false)
    if primitivePrepass {
      WritePrepassRecord(ref push)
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
      if value.Bounds.IsEmpty { return }
      if value.EffectIndex >= 0 {
        EmitShaderEffectLayer(commandBuffer, extent, value, target, backdrop, frame, layerIndex)
        return
      }
      if value.BlendMode != 0u || (value.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u {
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

  private func FillLayerUvParams(ref push VulkanPrimitiveGpuRecord, value LayerRecord, extent VkExtent2D) {
    FillTransform(ref push, value.Bounds, PrimitiveTransform{ A: 1.0F, D: 1.0F }, extent)
    push.radii_x = value.Opacity
    let targetWidth = float32(value.ExtentWidth)
    let targetHeight = float32(value.ExtentHeight)
    push.params_x = (value.Bounds.X - value.OriginX) / targetWidth
    push.params_y = (value.Bounds.Y - value.OriginY) / targetHeight
    push.params_z = value.Bounds.Width / targetWidth
    push.params_w = value.Bounds.Height / targetHeight
  }

  private func PackTargetUvClamp(
    source VulkanOffscreenLayerTarget,
    out scaleX float32, out scaleY float32, out halfU uint32, out halfV uint32) {
      scaleX = float32(source.ContentExtent.width) / float32(source.Extent.width)
      scaleY = float32(source.ContentExtent.height) / float32(source.Extent.height)
      halfU = uint32(BitConverter.SingleToInt32Bits(0.5F / float32(source.Extent.width)))
      halfV = uint32(BitConverter.SingleToInt32Bits(0.5F / float32(source.Extent.height)))
    }

  private func EmitSampledLayer(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value LayerRecord,
    target VulkanOffscreenLayerTarget?) {
      let _ = extent
      var push = VulkanPrimitiveGpuRecord{}
      FillContentTransform(ref push, value.Bounds, PrimitiveTransform{ A: 1.0F, D: 1.0F }, 0u)
      push.radii_x = value.Opacity
      let targetWidth = float32(value.ExtentWidth)
      let targetHeight = float32(value.ExtentHeight)
      push.params_x = (value.Bounds.X - value.OriginX) / targetWidth
      push.params_y = (value.Bounds.Y - value.OriginY) / targetHeight
      push.params_z = value.Bounds.Width / targetWidth
      push.params_w = value.Bounds.Height / targetHeight
      push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindSampledImage, false)
      push.radii_y = 1.0F
      if let source = target {
        PackTargetUvClamp(source, out push.stopPositions_x, out push.stopPositions_y,
          out push.packedColors_x, out push.packedColors_y)
      }
      if primitivePrepass {
        WritePrepassRecord(ref push)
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
      let scroll = ResolveScrollOffset(frame, value.TransformIndex)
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
      if !forceZeroScissor && ActiveScissorChainId() != 0u {
        EmitClippedShaderEffect(commandBuffer, extent, value, target, backdrop, effect, reference, layerIndex, generator, program.Program)
        return
      }
      let effectPipeline = primitivePipelines.ResolveShaderEffectPipeline(program, completedLayerSerial + 1uL)
      if !primitivePrepass && !usedEffectPrograms.Contains(program.Program) {
        usedEffectPrograms.Add(program.Program)
      }
      var primitive = VulkanPrimitiveGpuRecord{}
      FillTransform(ref primitive, value.Bounds, PrimitiveTransform{ A: 1.0F, D: 1.0F }, extent, true)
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
      primitive.packedColorsExtra_w = primitiveFrameData.EffectDataWordOffset + effect.DataWordOffset
      primitive.stopPositions_x = effect.ElapsedSeconds
      let effectLayout = primitivePipelines.ShaderEffectPipelineLayout
      if !primitivePrepass {
        FlushPendingPrimitiveDraw(commandBuffer)
        EnsureDescriptorLayout(effectLayout)
        var descriptorSets = stackalloc[2]VkDescriptorSet
        if generator {
          descriptorSets[0] = fallbackImageDescriptorSet
          descriptorSets[1] = fallbackImageDescriptorSet
        } else {
          descriptorSets[0] = target!!.DescriptorSet
          descriptorSets[1] = if let backdropTarget = backdrop { backdropTarget.DescriptorSet } else { target!!.DescriptorSet }
        }
        let bindDescriptors = dispatch.vkCmdBindDescriptorSets
        bindDescriptors(commandBuffer, VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS,
          effectLayout, 0u, 2u, &descriptorSets[0], 0u, nil)
        recordDescriptorChangeCount++
        var parameters = VulkanShaderEffectPushConstants{
          Parameter0: effect.Parameter0, Parameter1: effect.Parameter1,
          Parameter2: effect.Parameter2, Parameter3: effect.Parameter3,
          Parameter4: effect.Parameter4, Parameter5: effect.Parameter5,
          Parameter6: effect.Parameter6, Parameter7: effect.Parameter7,
        }
        let pushConstants = dispatch.vkCmdPushConstants
        pushConstants(commandBuffer, effectLayout,
          uint32(VkConstants.VK_SHADER_STAGE_FRAGMENT_BIT), 0u, 128u, *void(&parameters))
        ClearStageDescriptors()
        primitiveFrameData.BindEffectData(commandBuffer, effectLayout, 2u)
        recordDescriptorChangeCount++
      }
      BindPrimitiveAndDraw(commandBuffer, effectPipeline, effectLayout, ref primitive, uint32.MaxValue)
    }

  private func CompositeClippedEffect(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value LayerRecord,
    replacesBackdrop bool,
    scratchTarget VulkanOffscreenLayerTarget?,
    scratchBackdrop VulkanOffscreenLayerTarget?) {
      var composite = value
      composite.Opacity = value.Opacity <= 0.0F ? 0.0F : 1.0F
      composite.BlendMode = 0u
      if replacesBackdrop {
        composite.Flags |= uint32(LayerRecordFlags.PreservesBackdrop)
        EmitBlendLayer(commandBuffer, extent, composite, scratchTarget, scratchBackdrop)
      } else {
        EmitSampledLayer(commandBuffer, extent, composite, scratchTarget)
      }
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
        let scratchBackdrop = program.ReplacesBackdrop ? pool.PreparedEffectScratch(layerIndex, true) : nil
        CompositeClippedEffect(commandBuffer, extent, value, program.ReplacesBackdrop, scratchTarget, scratchBackdrop)
        return
      }
      FlushPendingPrimitiveDraw(commandBuffer)
      let endRendering = dispatch.vkCmdEndRendering
      endRendering(commandBuffer)
      PauseActivePassTimestamp()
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
      let effectHandle = BeginLayerTimestamp(
        VulkanDiagnosticTimestampStage.Effects,
        VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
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
      EndLayerTimestamp(effectHandle, VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
      scratchTarget.TransitionToShaderRead(commandBuffer)
      currentOriginX = savedOriginX
      currentOriginY = savedOriginY
      activeExtent = savedActiveExtent
      physicalExtent = savedPhysicalExtent
      forceZeroScissor = savedForceZero
      ResumeActiveTargetRendering(commandBuffer)
      CompositeClippedEffect(commandBuffer, activeExtent, value, program.ReplacesBackdrop, scratchTarget, scratchBackdrop)
      FlushPendingPrimitiveDraw(commandBuffer)
      if sampledTarget != nil { ClearSampledDescriptor() }
      pool.ReleaseForReuse(scratchTarget)
      if let captured = scratchBackdrop { pool.ReleaseForReuse(captured) }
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
      FillLayerUvParams(ref push, value, extent)
      if let source = target {
        PackTargetUvClamp(source, out push.stopPositions_x, out push.stopPositions_y,
          out push.packedColors_x, out push.packedColors_y)
      }
      if let source = backdrop {
        PackTargetUvClamp(source, out push.stopPositions_z, out push.stopPositions_w,
          out push.packedColors_z, out push.packedColors_w)
      }
      push.packedColorsExtra_w = value.BlendMode
      let preservesBackdrop = (value.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u
      push.packedColorsExtra_z = preservesBackdrop ? 1u : 0u
      let blendLayout = primitivePipelines.BlendPipelineLayout
      if !primitivePrepass {
        FlushPendingPrimitiveDraw(commandBuffer)
        EnsureDescriptorLayout(blendLayout)
        var descriptorSets = stackalloc[2]VkDescriptorSet
        descriptorSets[0] = target!!.DescriptorSet
        descriptorSets[1] = backdrop!!.DescriptorSet
        let bindDescriptors = dispatch.vkCmdBindDescriptorSets
        bindDescriptors(commandBuffer, VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS,
          blendLayout, 0u, 2u, &descriptorSets[0], 0u, nil)
        recordDescriptorChangeCount++
        ClearStageDescriptors()
      }
      let pipeline = preservesBackdrop ? primitivePipelines.BlendReplacePipeline : primitivePipelines.BlendPipeline
      BindPrimitiveAndDraw(commandBuffer, pipeline, blendLayout, ref push, 3u)
    }

  private func EmitTextSegment(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value CachedTextSegmentRefRecord,
    drawClipChainId int32,
    frame SceneFrame) {
      let rectOnlyScissor = ActiveScissorChainId(false)
      if primitivePrepass { return }
      guard let atlases = textAtlases else {
        throw NotSupportedException("Vulkan primitive renderer has no text atlas pipeline")
      }
      let segment = ValidateTextSegment(value, drawClipChainId, frame)
      if value.Bounds.IsEmpty { return }
      let scroll = ResolveScrollOffset(frame, value.TransformIndex)
      FlushPendingPrimitiveBatch(commandBuffer)
      let textHasPathBand = (drawClipChainId > 0 && scissorTable.ChainHasPathBand(uint32(drawClipChainId)))
        || scissorTable.ChainHasPathBand(rectOnlyScissor)
      let canUseFastText = segment.EffectMode == 0u && !textHasPathBand
      let textLayout = primitivePipelines.TextPipelineLayout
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
          EnsureDescriptorLayout(textLayout)
          EnsureClipDescriptorAt(commandBuffer, textLayout, 1u)
          EnsureTextInstanceDescriptor(commandBuffer, textLayout)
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
          pushConstants(commandBuffer, textLayout,
            uint32(VkConstants.VK_SHADER_STAGE_VERTEX_BIT), 0u, TextPushConstantSize, *void(&framePush))
          let atlas = atlases.Resolve(run.AtlasId)
          if !textDescriptorBound || !SameResourceId(textAtlasId, run.AtlasId) {
            atlas.BindDescriptor(commandBuffer, textLayout)
            recordDescriptorChangeCount++
            textDescriptorBound = true
            textAtlasId = run.AtlasId
          }
          if activePipeline != selectedPipeline {
            let bindPipeline = dispatch.vkCmdBindPipeline
            bindPipeline(commandBuffer, VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS, selectedPipeline)
            recordPipelineChangeCount++
            activePipeline = selectedPipeline
          }
          BeginTextDraw(selectedPipeline, run.AtlasId, firstInstance,
            instanceCount, scroll.PixelX, scroll.PixelY, rectOnlyScissor)
        }
        runIndex++
      }
    }

  private func ValidateTextSegment(
    value CachedTextSegmentRefRecord,
    drawClipChainId int32,
    frame SceneFrame) VulkanRetainedTextSegment {
      guard let atlases = textAtlases else {
        throw NotSupportedException("Vulkan primitive renderer has no text atlas pipeline")
      }
      if primitivePipelines.TextPipelineLayout == VkPipelineLayout.Null {
        throw NotSupportedException("Vulkan primitive renderer has no text atlas pipeline")
      }
      ValidateBounds(value.Bounds)
      if drawClipChainId < 0 || drawClipChainId >= frame.ClipChainCount
        || value.TransformIndex < -1 || value.TransformIndex >= frame.TransformCount {
          throw ArgumentException("cached text segment clip chain is invalid")
        }
      if value.SegmentId == 0uL || value.SegmentVersion == 0uL
        || value.GlyphCount <= 0 || value.FirstInstance < 0
        || uint64(value.FirstInstance) > uint64(uint32.MaxValue) {
          throw ArgumentException("cached text segment reference is invalid")
        }
      guard let segment = value.Segment else { throw ArgumentNullException("segment") }
      if !VulkanRetainedTextValidation.ValidReferenceStorage(value, segment)
        || segment.ClipChainId < 0 || segment.AtlasGeneration != resourceGeneration {
          throw ArgumentException("cached text segment is invalid")
        }
      ValidateBounds(segment.Bounds)
      if !VulkanRetainedTextValidation.SameBounds(value.Bounds, segment.Bounds) {
        throw ArgumentException("cached text segment bounds do not match")
      }
      if uint64(value.FirstInstance) + uint64(segment.RecordCount) > uint64(uint32.MaxValue) + 1uL {
        throw ArgumentOutOfRangeException("cached text global instance range")
      }
      if segment.RendererValidationCacheEligible && segment.RendererValidationValid
        && segment.RendererValidationVersion == segment.Version
        && segment.RendererValidationAtlasGeneration == resourceGeneration {
          return segment
        }
      var expectedFirst int32 = 0
      for runIndex in 0 ... segment.RunCount {
        let run = segment.Runs[runIndex]
        if run.FirstInstance < 0 || run.FirstInstance != expectedFirst
          || run.InstanceCount <= 0 || run.InstanceCount > segment.RecordCount - expectedFirst
          || run.PipelineKind > 1u || !run.AtlasId.IsValid || run.AtlasId.Kind != SceneResourceKind.Atlas {
            throw ArgumentException("cached text segment run is invalid")
          }
        let atlas = atlases.Resolve(run.AtlasId)
        let atlasByteSize = uint64(atlas.TexelCount) * 8uL
        if run.ByteRangeEnd == 0uL || (run.ByteRangeEnd & 7uL) != 0uL || run.ByteRangeEnd > atlasByteSize {
          throw ArgumentOutOfRangeException("cached text atlas range")
        }
        let sample = segment.Records[run.FirstInstance]
        if sample.glyphInput_z != uint32(segment.ClipChainId) || sample.glyphInput_y > 3u {
          throw ArgumentException("cached text segment instance mirror is invalid")
        }
        expectedFirst = run.FirstInstance + run.InstanceCount
      }
      if expectedFirst != segment.RecordCount {
        throw ArgumentException("cached text segment runs do not partition records")
      }
      segment.RendererValidationVersion = segment.Version
      segment.RendererValidationAtlasGeneration = resourceGeneration
      segment.RendererValidationValid = true
      return segment
    }

  private func EnsureTextInstanceDescriptor(commandBuffer VkCommandBuffer, layout VkPipelineLayout) {
    if textInstanceDescriptorBound && textInstanceDescriptorLayout == layout
      && textInstanceDescriptorSlot == primitiveFrameSlot {
        return
      }
    textFrameData.Bind(commandBuffer, layout, 2u)
    textInstanceDescriptorBound = true
    textInstanceDescriptorLayout = layout
    textInstanceDescriptorSlot = primitiveFrameSlot
    recordDescriptorChangeCount++
  }

  private func LocalizeTransform(transform PrimitiveTransform) PrimitiveTransform -> PrimitiveTransform {
    A: transform.A, B: transform.B, C: transform.C, D: transform.D,
    TX: transform.TX - currentOriginX, TY: transform.TY - currentOriginY,
  }

  private func FillContentTransform(
    ref push VulkanPrimitiveGpuRecord,
    bounds ConservativeBounds,
    contentTransform PrimitiveTransform,
    transformSlot uint32) {
      let originX = contentTransform.A * bounds.X + contentTransform.C * bounds.Y + contentTransform.TX
      let originY = contentTransform.B * bounds.X + contentTransform.D * bounds.Y + contentTransform.TY
      push.rect_x = BitConverter.UInt32BitsToSingle(transformSlot)
      push.rect_y = 0.0F
      push.rect_z = bounds.Width
      push.rect_w = bounds.Height
      push.transform0_x = contentTransform.A
      push.transform0_y = contentTransform.C
      push.transform0_z = originX
      push.transform0_w = 0.0F
      push.transform1_x = contentTransform.B
      push.transform1_y = contentTransform.D
      push.transform1_z = originY
      push.transform1_w = 0.0F
    }

  private func FillTransform(
    ref push VulkanPrimitiveGpuRecord,
    bounds ConservativeBounds,
    transform PrimitiveTransform,
    extent VkExtent2D,
    preserveRectOrigin bool = false) {
      let localized = LocalizeTransform(transform)
      let width = float32(extent.width)
      let height = float32(extent.height)
      push.rect_z = bounds.Width
      push.rect_w = bounds.Height
      push.transform0_x = 2.0F * localized.A / width
      push.transform0_y = 2.0F * localized.C / width
      push.transform0_w = 0.0F
      push.transform1_x = 2.0F * localized.B / height
      push.transform1_y = 2.0F * localized.D / height
      push.transform1_w = 0.0F
      if preserveRectOrigin {
        push.rect_x = bounds.X
        push.rect_y = bounds.Y
        push.transform0_z = 2.0F * localized.TX / width - 1.0F
        push.transform1_z = 2.0F * localized.TY / height - 1.0F
      } else {
        let originX = localized.A * bounds.X + localized.C * bounds.Y + localized.TX
        let originY = localized.B * bounds.X + localized.D * bounds.Y + localized.TY
        push.rect_x = 0.0F
        push.rect_y = 0.0F
        push.transform0_z = 2.0F * originX / width - 1.0F
        push.transform1_z = 2.0F * originY / height - 1.0F
      }
    }

  private func ActiveScissorChainId(useDrawClipChain bool = true) uint32 {
    if forceZeroScissor { return 0u }
    return scissorTable.ResolveChainId(
      activeRectClipStack[clipDepth - 1],
      useDrawClipChain ? currentDrawClipChainId : 0,
      currentOriginX, currentOriginY, activeExtent, physicalExtent)
  }

  private func PackBatchedUiHeader(kind uint32, expandQuad bool) float32 {
    let bits = (expandQuad ? 1u : 0u) | ((kind & 7u) << 1)
    return BitConverter.UInt32BitsToSingle(bits)
  }

  private func GradientRecordCount(count int32) uint64 ->
    if count <= 4 { 1uL } else { 1uL + (uint64(count) + 3uL) / 4uL }

  // Long gradients store packed stop groups directly after the primary record in the same chunk.
  private func WriteGradientStopRecords(frame SceneFrame, start int32, count int32, opacity float32) {
    if !primitivePrepass || count <= 4 { return }
    var offset int32 = 0
    while offset < count {
      let groupCount = Math.Min(4, count - offset)
      var group = VulkanPrimitiveGpuRecord{}
      FillGradientStops(ref group, frame, start + offset, groupCount, opacity)
      StagePrepassRecord(ref group, StagingKindAuxStop)
      offset += groupCount
    }
  }

  private func FillGradientStops(
    ref push VulkanPrimitiveGpuRecord,
    frame SceneFrame, start int32, count int32, opacity float32) {
      let first = frame.GradientStops[start]
      let second = frame.GradientStops[start + Math.Min(1, count - 1)]
      let third = count >= 3 ? frame.GradientStops[start + 2] : second
      let fourth = count >= 4 ? frame.GradientStops[start + 3] : second
      push.stopPositions_x = first.Offset
      push.stopPositions_y = second.Offset
      push.stopPositions_z = third.Offset
      push.stopPositions_w = fourth.Offset
      let packedFirst = PackColor(first.Color, opacity)
      let packedSecond = PackColor(second.Color, opacity)
      let packedThird = PackColor(third.Color, opacity)
      let packedFourth = PackColor(fourth.Color, opacity)
      push.packedColors_x = packedFirst.Rgb
      push.packedColors_y = packedSecond.Rgb
      push.packedColors_z = packedThird.Rgb
      push.packedColors_w = PackAlphaTriplet(packedFirst.Alpha, packedSecond.Alpha, packedThird.Alpha)
      push.packedColorsExtra_x = packedFourth.Rgb
      push.packedColorsExtra_y = packedFourth.Alpha
      push.packedColorsExtra_z = uint32(count)
      push.packedColorsExtra_w = 0u
    }

  private func BindAndDraw(commandBuffer VkCommandBuffer, pipeline VkPipeline, ref push VulkanPrimitiveGpuRecord) ->
    BindPrimitiveAndDraw(commandBuffer, pipeline, primitivePipelines.PipelineLayout, ref push, 1u)

  private func BindPrimitiveAndDraw(
    commandBuffer VkCommandBuffer,
    pipeline VkPipeline,
    layout VkPipelineLayout,
    ref push VulkanPrimitiveGpuRecord,
    clipSetIndex uint32) {
      let isBatched = layout == primitivePipelines.PipelineLayout
      if primitivePrepass {
        WritePrepassRecord(ref push, isBatched ? StagingKindOrdered : StagingKindDirect)
        return
      }
      if isBatched {
        QueuePrimitiveDraw(commandBuffer, pipeline, layout, clipSetIndex, true)
      } else {
        QueueDirectPrimitiveDraw(commandBuffer, pipeline, layout, clipSetIndex)
      }
    }

  private func EnsureFallbackSampledDescriptor(commandBuffer VkCommandBuffer, layout VkPipelineLayout) {
    var descriptorSet = fallbackImageDescriptorSet
    let bindDescriptors = dispatch.vkCmdBindDescriptorSets
    bindDescriptors(commandBuffer, VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS,
      layout, 0u, 1u, &descriptorSet, 0u, nil)
    ClearSampledDescriptor()
    sampledDescriptorBound = true
    recordDescriptorChangeCount++
  }

  private func EnsureBatchedStrokeDescriptor(commandBuffer VkCommandBuffer, layout VkPipelineLayout) {
    if strokeDescriptorBound { return }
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
      bindDescriptors(commandBuffer, VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS,
        layout, 3u, 1u, &descriptorSet, 0u, nil)
    }
    strokeDescriptorBound = true
    recordDescriptorChangeCount++
  }

  private func EnsurePrimitiveDescriptor(commandBuffer VkCommandBuffer, layout VkPipelineLayout) {
    if primitiveDescriptorBound && primitiveDescriptorLayout == layout
      && primitiveDescriptorSlot == primitiveFrameSlot {
        return
      }
    let setIndex = layout == primitivePipelines.ShaderEffectPipelineLayout ? 3u : 2u
    if layout == primitivePipelines.PipelineLayout {
      primitiveFrameData.BindBatched(commandBuffer, layout, setIndex)
    } else {
      primitiveFrameData.BindRecordBuffer(commandBuffer, layout, setIndex)
    }
    primitiveDescriptorBound = true
    primitiveDescriptorLayout = layout
    primitiveDescriptorSlot = primitiveFrameSlot
    recordDescriptorChangeCount++
  }

  private func ClearStageDescriptors() {
    ClearSampledDescriptor()
    textDescriptorBound = false
    textAtlasId = ResourceId{}
  }

  private func EnsureDescriptorLayout(layout VkPipelineLayout) {
    if boundDescriptorLayout == layout { return }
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
    batchedPassConstantsValid = false
    ClearStageDescriptors()
  }

  private func SameResourceId(left ResourceId, right ResourceId) bool ->
    left.Kind == right.Kind && left.LogicalId == right.LogicalId && left.Version == right.Version

  private func PushClip(clipIndex int32) {
    if clipDepth >= clipStack.Length {
      throw InvalidOperationException("Vulkan primitive clip stack capacity exceeded")
    }
    clipStack[clipDepth] = clipStack[clipDepth - 1]
    activeRectClipStack[clipDepth] = clipIndex
    clipDepth++
  }

  private func PopClip() {
    if clipDepth <= 1 {
      throw InvalidOperationException("Vulkan primitive clip stack underflow")
    }
    clipDepth--
  }

  private func Intersect(first PrimitiveClip, second PrimitiveClip) PrimitiveClip {
    let left = Math.Max(first.Left, second.Left)
    let top = Math.Max(first.Top, second.Top)
    return PrimitiveClip{
      Left: left, Top: top,
      Right: Math.Max(left, Math.Min(first.Right, second.Right)),
      Bottom: Math.Max(top, Math.Min(first.Bottom, second.Bottom)),
    }
  }

  private func SetScissor(commandBuffer VkCommandBuffer, value PrimitiveClip) {
    FlushPendingPrimitiveDraw(commandBuffer)
    let scaleX = float32(physicalExtent.width) / float32(activeExtent.width)
    let scaleY = float32(physicalExtent.height) / float32(activeExtent.height)
    let offsetX = int32(MathF.Floor(float32(value.Left) * scaleX))
    let offsetY = int32(MathF.Floor(float32(value.Top) * scaleY))
    let width = Math.Max(0, int32(MathF.Ceiling(float32(value.Right) * scaleX)) - offsetX)
    let height = Math.Max(0, int32(MathF.Ceiling(float32(value.Bottom) * scaleY)) - offsetY)
    var scissor = VkRect2D{
      offset: VkOffset2D{ x: offsetX, y: offsetY },
      extent: VkExtent2D{ width: uint32(width), height: uint32(height) },
    }
    let setScissor = dispatch.vkCmdSetScissor
    setScissor(commandBuffer, 0u, 1u, &scissor)
  }

  private func StrokeSampleInflation(
    transform PrimitiveTransform,
    scaleX float32, scaleY float32,
    stroke PathStrokeStyle, includeStroke bool) (float32, float32) {
      let matrix00 = transform.A * scaleX
      let matrix01 = transform.C * scaleY
      let matrix10 = transform.B * scaleX
      let matrix11 = transform.D * scaleY
      let determinant = matrix00 * matrix11 - matrix01 * matrix10
      if MathF.Abs(determinant) <= 0.0000001F { return (0.0F, 0.0F) }
      let inverseDeterminant = 1.0F / MathF.Abs(determinant)
      var inflationX = (MathF.Abs(matrix11) + MathF.Abs(matrix01)) * inverseDeterminant
      var inflationY = (MathF.Abs(matrix10) + MathF.Abs(matrix00)) * inverseDeterminant
      if includeStroke {
        let padding = StrokePixelPadding(stroke)
        inflationX *= padding
        inflationY *= padding
      }
      return (inflationX, inflationY)
    }

  private func ResolveTransformEntry(frame SceneFrame, index int32) {
    if index < 0 || index >= frame.TransformCount {
      throw ArgumentOutOfRangeException("transform index")
    }
    if resolvedTransformStamps[index] == transformCacheStamp { return }
    var content = PrimitiveTransform{ A: 1.0F, D: 1.0F }
    var scroll = ScrollTranslation{}
    var scrollOwnerKey uint64 = 0uL
    var current = index
    var steps int32 = 0
    while current >= 0 {
      if current >= frame.TransformCount || steps >= frame.TransformCount {
        throw InvalidOperationException("Vulkan primitive transform chain is invalid")
      }
      let value = frame.Transforms[current]
      ValidateTransformRecord(value, frame.TransformCount)
      if value.IsScrollPlacement {
        scroll.X += value.TX
        scroll.Y += value.TY
        scroll.PixelX += value.ScrollPixelX
        scroll.PixelY += value.ScrollPixelY
        let linkKey = value.ScrollOwnerId != 0uL
          ? value.ScrollOwnerId
          : (uint64(current + 1) | 0x8000000000000000uL)
        scrollOwnerKey = scrollOwnerKey == 0uL
          ? linkKey
          : ((scrollOwnerKey ^ linkKey) * 1099511628211uL)
        if scrollOwnerKey == 0uL { scrollOwnerKey = 1uL }
      } else {
        content = Compose(value, content)
      }
      current = value.ParentIndex
      steps++
    }
    var world = content
    world.TX -= scroll.X
    world.TY -= scroll.Y
    ValidateFinite(world.A, "resolved transform a")
    ValidateFinite(world.B, "resolved transform b")
    ValidateFinite(world.C, "resolved transform c")
    ValidateFinite(world.D, "resolved transform d")
    ValidateFinite(world.TX, "resolved transform tx")
    ValidateFinite(world.TY, "resolved transform ty")
    resolvedContentTransforms[index] = content
    resolvedTransforms[index] = world
    resolvedScrollOffsets[index] = scroll
    resolvedScrollOwnerKeys[index] = scrollOwnerKey
    resolvedTransformStamps[index] = transformCacheStamp
  }

  private func ResolveTransform(frame SceneFrame, index int32) PrimitiveTransform {
    if index == -1 { return PrimitiveTransform{ A: 1.0F, D: 1.0F } }
    ResolveTransformEntry(frame, index)
    return resolvedTransforms[index]
  }

  private func ResolveContentTransform(frame SceneFrame, index int32) PrimitiveTransform {
    if index == -1 { return PrimitiveTransform{ A: 1.0F, D: 1.0F } }
    ResolveTransformEntry(frame, index)
    return resolvedContentTransforms[index]
  }

  private func ResolveTransformSlotForIndex(frame SceneFrame, index int32) uint32 {
    if index == -1 { return 0u }
    ResolveTransformEntry(frame, index)
    let scrollKey = resolvedScrollOwnerKeys[index]
    if scrollKey == 0uL { return 0u }
    let scroll = resolvedScrollOffsets[index]
    return primitiveFrameData.ResolveTransformSlot(scrollKey, scroll.X, scroll.Y)
  }

  private func ResolveScrollOffset(frame SceneFrame, index int32) ScrollTranslation {
    if index == -1 { return ScrollTranslation{} }
    ResolveTransformEntry(frame, index)
    return resolvedScrollOffsets[index]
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
    let red = (rgba >> 24) & 255
    let green = (rgba >> 16) & 255
    let blue = (rgba >> 8) & 255
    let effectiveAlpha = Math.Clamp(float32(rgba & 255) / 255.0F * opacity, 0.0F, 1.0F)
    let packedRed = Quantize(float32(red) / 255.0F * effectiveAlpha, 2047u)
    let packedGreen = Quantize(float32(green) / 255.0F * effectiveAlpha, 2047u)
    let packedBlue = Quantize(float32(blue) / 255.0F * effectiveAlpha, 1023u)
    let packedAlpha = Quantize(effectiveAlpha, 1023u)
    let packedRgb = uint32(int32(packedRed) | (int32(packedGreen) << 11) | (int32(packedBlue) << 22))
    return PackedPrimitiveColor{ Rgb: packedRgb, Alpha: packedAlpha }
  }

  private func PackAlphaTriplet(first uint32, second uint32, third uint32) uint32 ->
    uint32((int32(first) & 1023) | ((int32(second) & 1023) << 10) | ((int32(third) & 1023) << 20))

  private func Quantize(value float32, maximum uint32) uint32 ->
    uint32(int32(Math.Clamp(value, 0.0F, 1.0F) * float32(maximum) + 0.5F))
}
