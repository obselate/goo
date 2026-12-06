package Goo

import System

internal unsafe partial class VulkanPrimitiveRenderer {
  private const PathMinPixelsPerUnit float32 = 0.0000152587890625F

  private func EmitPathPrepass(
    extent VkExtent2D,
    value AnalyticPathBandRecord,
    frame SceneFrame,
    index int32) {
      ValidateBounds(value.Bounds)
      ValidateTransformIndex(frame, value.TransformIndex)
      guard let encoding = value.Encoding else {
        throw ArgumentException("analytic path encoding is missing")
      }
      if value.FillRule != 0u && value.FillRule != 1u {
        throw NotSupportedException("Vulkan path renderer supports only NonZero and EvenOdd fill rules")
      }
      ValidateFinite(value.ScaleX, "path scale x")
      ValidateFinite(value.ScaleY, "path scale y")
      ValidateFinite(value.TranslateX, "path translate x")
      ValidateFinite(value.TranslateY, "path translate y")
      if value.ScaleX == 0.0F || value.ScaleY == 0.0F {
        throw ArgumentOutOfRangeException("path scale")
      }
      ValidateOpacity(value.Opacity)
      let atlasCapacity = pathFrameData.WordCapacity(primitiveFrameSlot)
      let atlasOffset = uint64(value.AtlasWordOffset)
      let atlasCount = uint64(value.AtlasWordCount)
      if atlasCount == 0uL || atlasOffset >= atlasCapacity || atlasCount > atlasCapacity - atlasOffset {
        throw ArgumentOutOfRangeException("analytic path atlas range")
      }
      if value.Bounds.IsEmpty {
        let _ = ActiveScissorChainId()
        return
      }
      let stroke = value.Stroke.Width > 0.0F
      if stroke {
        PrepareStroke(index, false, frame)
      }
      let contentTransform = ResolveContentTransform(frame, value.TransformIndex)
      let transformSlot = ResolveTransformSlotForIndex(frame, value.TransformIndex)
      let _ = extent
      let m00 = contentTransform.A * value.ScaleX
      let m01 = contentTransform.C * value.ScaleY
      let m10 = contentTransform.B * value.ScaleX
      let m11 = contentTransform.D * value.ScaleY
      let (inflationX, inflationY) = StrokeSampleInflation(contentTransform, value.ScaleX, value.ScaleY, value.Stroke, stroke)
      let rgba = int32(value.FillColor)
      let red = (rgba >> 24) & 255
      let green = (rgba >> 16) & 255
      let blue = (rgba >> 8) & 255
      let alpha = float32(rgba & 255) / 255.0F
      let effectiveAlpha = Math.Clamp(alpha * value.Opacity, 0.0F, 1.0F)
      var record = VulkanPrimitiveGpuRecord{
        rect_x: encoding.MinimumX,
        rect_y: encoding.MinimumY,
        rect_z: encoding.MaximumX,
        rect_w: encoding.MaximumY,
        transform0_x: m00,
        transform0_y: m01,
        transform0_z: contentTransform.A * value.TranslateX + contentTransform.C * value.TranslateY + contentTransform.TX,
        transform1_x: m10,
        transform1_y: m11,
        transform1_z: contentTransform.B * value.TranslateX + contentTransform.D * value.TranslateY + contentTransform.TY,
        radii_x: MathF.Max(MathF.Sqrt(m00 * m00 + m10 * m10), PathMinPixelsPerUnit),
        radii_y: MathF.Max(MathF.Sqrt(m01 * m01 + m11 * m11), PathMinPixelsPerUnit),
        radii_z: inflationX,
        radii_w: inflationY,
        params_x: float32(red) / 255.0F * effectiveAlpha,
        params_y: float32(green) / 255.0F * effectiveAlpha,
        params_z: float32(blue) / 255.0F * effectiveAlpha,
        params_w: effectiveAlpha,
        packedColors_x: value.AtlasWordOffset,
        packedColors_y: value.FillRule == 1u ? 1u : 0u,
        packedColors_z: stroke ? pathStrokeFrameData!!.StyleOffset(index, false) : 0u,
        packedColors_w: transformSlot,
      }
      if value.FillColor == 0xFFFDFCFFu {
        if stroke {
          pathStrokeFrameData!!.DiagStyleOffset = record.packedColors_z
        }
        Console.WriteLine("diag-cpu-prepass: rect=" + record.rect_x.ToString() + "," + record.rect_y.ToString() + "," + record.rect_z.ToString() + "," + record.rect_w.ToString() + " tr0=" + record.transform0_x.ToString() + "," + record.transform0_z.ToString() + " tr1=" + record.transform1_y.ToString() + "," + record.transform1_z.ToString() + " radii=" + record.radii_z.ToString() + "," + record.radii_w.ToString() + " packed=" + record.packedColors_x.ToString() + "," + record.packedColors_y.ToString() + "," + record.packedColors_z.ToString() + "," + record.packedColors_w.ToString() + " hBands=" + encoding.HorizontalBandCount.ToString() + " vBands=" + encoding.VerticalBandCount.ToString() + " curves=" + encoding.CurveCount.ToString())
      }
      WritePrepassRecord(ref record)
    }
}
