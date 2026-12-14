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
      var record = SceneGpuPacking.PackPathBand(value, encoding, contentTransform, transformSlot,
        stroke, stroke ? pathStrokeFrameData!!.StyleOffset(index, false) : 0u,
        textFrameScaleX, textFrameScaleY)
      WritePrepassRecord(ref record)
    }
}
