package Goo.VulkanProof

import Goo
import System
import System.Numerics
import System.Threading

internal class VulkanProductionProofCell : Cell {
  override func Build() Blob -> Container {
    Width: 64,
    Height: 64,
  }
}

internal func OpenVulkanProductionProofWindow() Window {
  let window = Window{
    Title: "Goo Vulkan production proof",
    Size: LayoutSize(64, 64),
    VSync: false,
    Root: VulkanProductionProofCell{},
  }
  window.Open()
  WindowReadbackTestFixture.ForceRender(window, 0.0)
  WindowReadbackTestFixture.DrainWindowQueue(window, 2000)
  return window
}

internal func CloseVulkanProductionProofWindow(window Window) {
  if window.IsOpen {
    window.RequestClose()
    let deadline = Environment.TickCount64 + 5000L
    while window.IsOpen && Environment.TickCount64 < deadline {
      WindowReadbackTestFixture.ForceRender(window, 0.0)
    }
    if window.IsOpen {
      throw InvalidOperationException("Vulkan proof window did not close")
    }
  }
}

internal func AwaitVulkanProductionSubmission(
  window Window,
  acceptedSerial uint64) uint64{
    let deadline = Environment.TickCount64 + 5000L
    var completed = VulkanProductionReadbackFixture.CompletedSubmissionSerial(window)
    while completed < acceptedSerial && Environment.TickCount64 < deadline {
      VulkanProductionReadbackFixture.PollQueueCompletion(window)
      Thread.Yield()
      completed = VulkanProductionReadbackFixture.CompletedSubmissionSerial(window)
    }
    if completed < acceptedSerial {
      throw InvalidOperationException("Vulkan production submission did not complete: accepted="
        +acceptedSerial.ToString() + " completed=" + completed.ToString())
    }
    return completed
  }

internal func AwaitVulkanProductionReadback(
  capture VulkanProductionReadbackCapture) VulkanReadbackResult{
    let deadline = Environment.TickCount64 + 15000L
    var status = capture.Poll()
    while status == VkConstants.VK_NOT_READY && Environment.TickCount64 < deadline {
      Thread.Yield()
      status = capture.Poll()
    }
    if status != VkConstants.VK_SUCCESS {
      throw InvalidOperationException("Vulkan production readback did not complete: " + status.ToString())
    }
    guard let result = capture.Take() else {
      throw InvalidOperationException("Vulkan production readback result is unavailable")
    }
    return result
  }

internal func RequestVulkanProductionReadback(
  capture VulkanProductionReadbackCapture,
  frame SceneFrame,
  clearColor VkClearColorValue, scaleX float32 = 1.0F, scaleY float32 = 1.0F) VulkanReadbackResult{
    let submit = capture.Request(frame, clearColor, scaleX, scaleY)
    if submit != VkConstants.VK_SUCCESS {
      throw InvalidOperationException("Vulkan production readback submission failed: " + submit.ToString())
    }
    if capture.LastRequestAllocatedBytes != 0uL {
      throw InvalidOperationException("Vulkan production readback request path allocated managed bytes: "
        +capture.LastRequestAllocatedBytes.ToString())
    }
    return AwaitVulkanProductionReadback(capture)
  }

internal func WarmVulkanProductionReadback(
  capture VulkanProductionReadbackCapture,
  frame SceneFrame,
  clearColor VkClearColorValue, scaleX float32 = 1.0F, scaleY float32 = 1.0F) {
    let submit = capture.Request(frame, clearColor, scaleX, scaleY)
    if submit != VkConstants.VK_SUCCESS {
      throw InvalidOperationException("Vulkan production readback warmup submission failed: "
        +submit.ToString())
    }
    AwaitVulkanProductionReadback(capture)
  }

internal func VulkanProofTextChannel(value int32) float32 -> float32(value) / 255.0F

internal func AppendVulkanProofGlyph(
  frame SceneFrame,
  segmentId uint64,
  atlasId ResourceId,
  atlasGeneration uint64,
  transform TransformRecord,
  minX float32,
  minY float32,
  maxX float32,
  maxY float32,
  atlasTexelOffset uint32,
  atlasTexelCount uint32,
  color uint32,
  renderMode uint32,
  effectMode uint32,
  effectRadius float32, runOriginX float32 = 0.0F, runOriginY float32 = 0.0F) {
    let firstX = transform.A * minX + transform.C * minY + transform.TX
    let secondX = transform.A * maxX + transform.C * maxY + transform.TX
    let firstY = transform.B * minX + transform.D * minY + transform.TY
    let secondY = transform.B * maxX + transform.D * maxY + transform.TY
    let bounds = ConservativeBounds{
      X: MathF.Min(firstX, secondX),
      Y: MathF.Min(firstY, secondY),
      Width: MathF.Abs(secondX - firstX),
      Height: MathF.Abs(secondY - firstY),
    }
    let alpha = float32(color & 255u) / 255.0F
    let red = VulkanProofTextChannel(int32((color >> 24) & 255u))
    let green = VulkanProofTextChannel(int32((color >> 16) & 255u))
    let blue = VulkanProofTextChannel(int32((color >> 8) & 255u))
    let pipelineKind = renderMode == 3u ? 1u : 0u
    let segment = VulkanRetainedTextSegment(1)
    segment.Id = segmentId
    segment.Version = 1uL
    segment.Bounds = bounds
    segment.GlyphCount = 1
    segment.ClipChainId = 0
    segment.EffectMode = effectMode
    segment.Records[0] = HbGpuTextInstanceRecord{
      transform_m00: transform.A,
      transform_m01: transform.B,
      transform_m10: transform.C,
      transform_m11: transform.D,
      transform_m22: 1.0F,
      transform_m30: transform.TX,
      transform_m31: transform.TY,
      transform_m33: 1.0F,
      glyphBounds_x: minX,
      glyphBounds_y: minY,
      glyphBounds_z: maxX,
      glyphBounds_w: maxY,
      glyphInput_x: atlasTexelOffset,
      glyphInput_y: effectMode,
      glyphInput_z: 0u,
      glyphInput_w: uint32(BitConverter.SingleToInt32Bits(if effectMode == 2u {
        effectRadius
      } else { 0.0F })),
      foreground_x: pipelineKind == 0u ? red * alpha : red,
      foreground_y: pipelineKind == 0u ? green * alpha : green,
      foreground_z: pipelineKind == 0u ? blue * alpha : blue,
      foreground_w: alpha,
      runOrigin_x: runOriginX,
      runOrigin_y: runOriginY,
    }
    segment.RecordCount = 1
    segment.Runs[0] = VulkanTextSegmentRun{
      FirstInstance: 0,
      InstanceCount: 1,
      AtlasId: atlasId,
      PipelineKind: pipelineKind,
      ByteRangeEnd: uint64(atlasTexelOffset + atlasTexelCount) * 8uL,
    }
    segment.RunCount = 1
    segment.AtlasGeneration = atlasGeneration
    frame.AddCachedTextSegment(CachedTextSegmentRefRecord{
      Bounds: bounds,
      SegmentId: segment.Id,
      SegmentVersion: segment.Version,
      GlyphCount: 1,
      TransformIndex: -1,
      Segment: segment,
      FirstInstance: -1,
    })
  }

internal data struct VulkanTextGlyphEncoding {
  var Bytes []uint8
  var Extents VulkanTextGlyphExtents
  var Scale int32
}

internal data struct VulkanTextPaintEncoding {
  var Bytes []uint8
  var Extents VulkanTextGlyphExtents
  var Scale int32
  var Palette uint32
}

internal func VulkanProofShapeFirstGlyph(font Goo.VulkanTextFont, text string,
  options VulkanTextShapingOptions) VulkanTextGlyph {
  var workspace = VulkanTextShapingWorkspace(Math.Max(text.Length, 4))
  var result = font.ShapeInto(text, options, workspace)
  if result.Status == VulkanTextProviderAbi.CapacityExceeded {
    workspace = VulkanTextShapingWorkspace(result.Required)
    result = font.ShapeInto(text, options, workspace)
  }
  if result.Status != VulkanTextProviderAbi.Success || result.Count != 1 {
    throw InvalidOperationException("Vulkan text readback shaping did not produce one glyph")
  }
  return workspace.GlyphBuffer[0]
}

internal func VulkanProofEncodeGlyph(font Goo.VulkanTextFont, glyphId uint32) VulkanTextGlyphEncoding {
  var workspace = VulkanTextProviderWorkspace(Array.Empty[uint8]())
  var result = font.EncodeGlyphInto(glyphId, workspace, 0)
  if result.Status == VulkanTextProviderAbi.CapacityExceeded {
    workspace = VulkanTextProviderWorkspace([result.Required]uint8)
    result = font.EncodeGlyphInto(glyphId, workspace, 0)
  }
  if result.Status != VulkanTextProviderAbi.Success {
    throw InvalidOperationException("HarfBuzz glyph encode failed: " + result.Status.ToString())
  }
  let bytes = [workspace.ByteCount]uint8
  Array.Copy(workspace.ByteBuffer, bytes, bytes.Length)
  return VulkanTextGlyphEncoding{ Bytes: bytes, Extents: workspace.GlyphExtents, Scale: workspace.GlyphScale }
}

internal func VulkanProofEncodePaintGlyph(font Goo.VulkanTextFont, glyphId uint32,
  paletteIndex uint32) VulkanTextPaintEncoding {
  var workspace = VulkanTextProviderWorkspace(Array.Empty[uint8]())
  var result = font.EncodePaintGlyphInto(glyphId, paletteIndex, workspace)
  if result.Status == VulkanTextProviderAbi.CapacityExceeded {
    workspace = VulkanTextProviderWorkspace([result.Required]uint8)
    result = font.EncodePaintGlyphInto(glyphId, paletteIndex, workspace)
  }
  if result.Status != VulkanTextProviderAbi.Success {
    throw InvalidOperationException("HarfBuzz paint encode failed: " + result.Status.ToString())
  }
  let bytes = [workspace.ByteCount]uint8
  Array.Copy(workspace.ByteBuffer, bytes, bytes.Length)
  return VulkanTextPaintEncoding{ Bytes: bytes, Extents: workspace.GlyphExtents, Scale: workspace.GlyphScale, Palette: paletteIndex }
}
