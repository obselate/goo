package GooAsyncReadbackSmoke

import Goo
import System
import System.Diagnostics
import System.IO
import System.Numerics

class ShaderEffectCell : Cell {
  private var effect Shader

  shared {
    let Target ElementHandle = ElementHandle{}
  }

  internal var ClickCount int32

  init(value Shader) {
    effect = value
  }

  internal func ReplaceEffect(value Shader) {
    effect = value
    Rebuild()
  }

  protected override func Build() Blob -> Container() {.Width: Length.Percent(100),.Height: Length.Percent(100),.Position: PositionType.Relative,.BackgroundColor: Color.Rgb(12, 20, 32),
    Container{
        Position: PositionType.Absolute,
        Left: 16,
        Top: 24,
        Width: 16,
        Height: 80,
        BackgroundColor: Color.Rgb(238, 188, 34),
      },
      Container{
        Position: PositionType.Absolute,
        Left: 32,
        Top: 24,
        Width: 128,
        Height: 80,
        BackgroundColor: Color.Rgb(28, 118, 224),
      },
      Button{
        Handle: ShaderEffectCell.Target,
        Position: PositionType.Absolute,
        Left: 32,
        Top: 24,
        Width: 128,
        Height: 80,
        BorderRadius: 22,
        BackgroundColor: Color.Rgb(232, 72, 48),
        Shader: effect,
        OnClick: func() { ClickCount++ },
      },
      Container{
        Position: PositionType.Absolute,
        Left: 160,
        Top: 24,
        Width: 16,
        Height: 80,
        BackgroundColor: Color.Rgb(238, 188, 34),
      },
      Container{
        Position: PositionType.Absolute,
        Left: 160,
        Top: 24,
        Width: 16,
        Height: 80,
        BackgroundColor: Color.Rgb(232, 72, 48),
        Shader: effect,
        BlendMode: BlendMode.Multiply,
      },
      Text{
        Content: "DPI",
        Position: PositionType.Absolute,
        Left: 80,
        Top: 2,
        FontFamily: "monospace",
        FontSize: 16,
        Color: Color.Rgb(4, 252, 4),
    },
  }
}

func ShaderEffectDelta(after uint64, before uint64) uint64 -> after >= before ? after - before : uint64.MaxValue

func ShaderEffectWaitForGraphics(window Window) {
  let timeline = WindowReadbackTestFixture.GraphicsTimeline(window)
  Require(timeline.Available && timeline.CompletedResult == VkConstants.VK_SUCCESS
      && timeline.LastEnqueuedSerial > 0uL,
    "ShaderEffect graphics timeline is unavailable")
  Require(WindowReadbackTestFixture.WaitGraphicsSubmission(
    window, timeline.LastEnqueuedSerial, VkConstants.VK_WHOLE_SIZE) == VkConstants.VK_SUCCESS,
    "ShaderEffect graphics submission did not complete")
}

func ShaderEffectGreenTextMinX(frame WindowReadbackResult) int32 {
  var minimum = Int32.MaxValue
  var y uint32
  let maximumY = frame.Height < 40u ? frame.Height : 40u
  while y < maximumY {
    var x uint32
    while x < frame.Width {
      let index = int32((y * frame.Width + x) * 4u)
      let red = int32(frame.Pixels[index])
      let green = int32(frame.Pixels[index + 1])
      let blue = int32(frame.Pixels[index + 2])
      if green > 160 && green > red + 80 && green > blue + 80
        && int32(x) < minimum{
          minimum = int32(x)
        }
      x++
    }
    y++
  }
  return minimum
}

class ShaderBlendResultCell : Cell {
  internal let Effect Shader

  init(effect Shader) { Effect = effect }

  protected override func Build() Blob ->
  Container{Width: 64, Height: 64, BackgroundColor: Color.White, Shader: Effect}
}

class RoundedBackdropCaptureCell : Cell {
  private let effect Shader

  init(effect Shader) { this.effect = effect }

  protected override func Build() Blob -> Container{
    Width: 64, Height: 64,
    Container{Width: 64, Height: 16, BackgroundColor: Color.Rgba(0, 255, 0, 128)},
    Container{Width: 64, Height: 48, BackgroundColor: Color.Rgba(255, 0, 0, 128)},
    Container{
      Position: PositionType.Absolute, Left: 16, Top: 24, Width: 32, Height: 32,
      BorderRadius: 12, Overflow: Overflow.Hidden,
      Container{Width: 25, Height: 24, Shader: effect},
    },
  }
}

func RenderShaderOffscreen(session OffscreenRenderSession, root Cell, background Color, label string) WindowCapture {
  let pending = session.RenderAsync(root,
    OffscreenRenderOptions{ Size: LayoutSize(64, 64), PixelWidth: 64, PixelHeight: 64, Background: background, MaxBytes: 134217728L },
    System.Threading.CancellationToken.None)
  let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10L
  while !pending.IsCompleted && Stopwatch.GetTimestamp() < deadline {
    session.Service()
    System.Threading.Thread.Sleep(1)
  }
  Require(pending.IsCompleted, label + " timed out")
  let result = pending.GetAwaiter().GetResult()
  Require(result.Status == OffscreenRenderStatus.Success && result.Capture != nil, label + ": " + result.Error)
  return result.Capture!!
}

func ReadEmbeddedShaderBytes(canonicalName string) []uint8 {
  let resourceName = "Goo.Shaders." + canonicalName
  using let stream = System.Reflection.Assembly.GetExecutingAssembly().GetManifestResourceStream(resourceName)
    ?? throw FileNotFoundException("Embedded shader resource is missing", resourceName)
  using let memory = MemoryStream()
  stream.CopyTo(memory)
  return memory.ToArray()
}

func VerifyShaderEffectOffscreenContracts() {
  let created = OffscreenRenderSession.Create()
  Require(created.Status == OffscreenRenderStatus.Success, "shader effect session: " + created.Error)
  using let session = created.Session!!

  let blendBytes = ReadEmbeddedShaderBytes("Shaders/blend_result")
  let tempFile = Path.Combine(Path.GetTempPath(), "goo-shader-fromfile-${Guid.NewGuid():N}.gsp")
  try {
    File.WriteAllBytes(tempFile, blendBytes)
    let fromFile = Shader.FromFile(tempFile)
    let fileCapture = RenderShaderOffscreen(session, ShaderBlendResultCell(fromFile), Color.Rgb(0, 0, 255), "from-file render")
    let filePixel = 32 * int32(fileCapture.RowBytes) + 32 * 4
    Require(Math.Abs(int32(fileCapture.Pixels[filePixel]) - 128) <= 1, "Shader.FromFile did not render expected pixel")
  } finally {
    if File.Exists(tempFile) { File.Delete(tempFile) }
  }
  for replacing in []bool{false, true} {
    let effect = Shader.FromBytes(blendBytes, replacing)
    let capture = RenderShaderOffscreen(session, ShaderBlendResultCell(effect), Color.Rgb(0, 0, 255), "blend result render")
    let pixel = 32 * int32(capture.RowBytes) + 32 * 4
    Require(Math.Abs(int32(capture.Pixels[pixel]) - 128) <= 1
        && capture.Pixels[pixel + 1] == uint8(0)
        && Math.Abs(int32(capture.Pixels[pixel + 2]) - (if replacing { 0 } else { 127 })) <= 1
        && Math.Abs(int32(capture.Pixels[pixel + 3]) - (if replacing { 128 } else { 255 })) <= 1,
      "shader blend result did not match its backdrop replacement flag")
  }

  let offsetBytes = ReadEmbeddedShaderBytes("Shaders/offset_backdrop")
  let effect = Shader.FromBytes(offsetBytes, true){ .BackdropOutset: 22.0 }
  effect.SetParameter(0, Vector4(0.0F, -22.0F, 0.0F, 0.0F))
  let capture = RenderShaderOffscreen(session, RoundedBackdropCaptureCell(effect), Color.Transparent, "rounded backdrop render")
  let stride = int32(capture.RowBytes)
  let lens = BitConverter.ToUInt32(capture.Pixels, 30 * stride + 24 * 4)
  let interior = BitConverter.ToUInt32(capture.Pixels, 50 * stride + 36 * 4)
  let corner = BitConverter.ToUInt32(capture.Pixels, 24 * stride + 16 * 4)
  Require(interior == 0x80000080u, "rounded backdrop changed the wrapper outside the lens")
  Require(corner == 0x80000080u, "rounded backdrop changed the clipped corner")
  Require(lens == 0x80008000u, "rounded backdrop lost the translucent sample outside the clip")
}

func VerifyShaderEffectCaptureCoordinates() {
  let window = Window{
    Title: "Goo shader effect coordinates", Size: LayoutSize(64, 64), VSync: false,
    Root: EmptySmokeCell{},
  }
  var capture VulkanProductionReadbackCapture? = nil
  try {
    window.Open()
    WindowReadbackTestFixture.ForceRender(window, 0.0)
    WindowReadbackTestFixture.DrainWindowQueue(window, 2000)
    let opened = VulkanProductionReadbackFixture.Open(window, 64u, 64u)
    capture = opened
    let effect = Shader("Shaders/control_effect.frag.slang"){ .SamplesBackdrop: true }
    effect.SetParameter(0, Vector4(1.0F, 1.0F, 1.0F, 0.0F))
    let full = ConservativeBounds{Width: 64.0F, Height: 64.0F}
    var reference []uint8 = Array.Empty[uint8]()
    for variant in 0 ... 4 {
      let bounds = if variant == 0 {
        full
      } else if variant == 3 {
        ConservativeBounds{X: 8.0F, Y: 16.0F, Width: 40.0F, Height: 32.0F}
      } else {
        ConservativeBounds{X: 16.0F, Y: 8.0F, Width: 32.0F, Height: 40.0F}
      }
      let originX = if variant == 2 { 8.0F } else if variant == 3 { 4.0F } else { 0.0F }
      let originY = if variant == 2 { 4.0F } else if variant == 3 { 8.0F } else { 0.0F }
      let frame = SceneFrame(16)
      frame.BeginChunk(0x4C415945525556uL, uint64(variant + 1), full, true)
      var snapshot ShaderEffectSnapshot
      effect.CopySnapshot(out snapshot)
      let layer = LayerRecord{
        Bounds: bounds,
        ReferenceIndex: frame.AddLayerCoverage(VulkanSceneLayerCoverage{Bounds: full, PaintBounds: full}),
        OriginX: originX,
        OriginY: originY,
        ExtentWidth: uint32(64.0F - originX * 2.0F),
        ExtentHeight: uint32(64.0F - originY * 2.0F),
        Opacity: 1.0F,
        OffscreenTargetId: ResourceId{ Kind: SceneResourceKind.OffscreenTarget, LogicalId: 0x4C415945525556uL, Version: 1uL },
        EffectProgramId: snapshot.ProgramId,
        EffectVersion: snapshot.Version,
        EffectIndex: frame.AddShaderEffect(snapshot),
        Flags: uint32(LayerRecordFlags.SamplesBackdrop),
        TransformIndex: -1,
      }
      frame.AddLayerBegin(layer)
      frame.AddGradientStop(GradientStopRecord{Offset: 0.0F, Color: 0xFF0000FFu})
      frame.AddGradientStop(GradientStopRecord{Offset: 1.0F, Color: 0x00FF80FFu})
      frame.AddLinearGradient(LinearGradientRecord{
        Bounds: full, StartX: 0.0F, StartY: 0.0F, EndX: 64.0F, EndY: 64.0F,
        StopStart: 0, StopCount: 2, Opacity: 1.0F, TransformIndex: -1,
      })
      frame.AddLayerEnd(layer)
      frame.EndChunk()
      Require(opened.Request(frame, VkClearColorValue{}, 1.0F, 1.0F) == VkConstants.VK_SUCCESS,
        "Shader effect capture warmup failed")
      let deadline = Environment.TickCount64 + 15000L
      while opened.Poll() == VkConstants.VK_NOT_READY && Environment.TickCount64 < deadline {
        System.Threading.Thread.Yield()
      }
      let _ = opened.Take()
      Require(opened.Request(frame, VkClearColorValue{}, 1.0F, 1.0F) == VkConstants.VK_SUCCESS,
        "Shader effect capture submit failed")
      let deadline2 = Environment.TickCount64 + 15000L
      while opened.Poll() == VkConstants.VK_NOT_READY && Environment.TickCount64 < deadline2 {
        System.Threading.Thread.Yield()
      }
      let pixels = opened.Take()!!.Pixels
      if variant == 0 {
        reference = pixels
        Require(reference[(32 * 64 + 32) * 4 + 3] == uint8(255) && reference[(32 * 64 + 32) * 4] > uint8(80),
          "Shader effect coordinate reference was not drawn")
        continue
      }
      for y in 0 ... 64 {
        for x in 0 ... 64 {
          let inside = float32(x) >= bounds.X && float32(x) < bounds.Right
            && float32(y) >= bounds.Y && float32(y) < bounds.Bottom
          for channel in 0 ... 4 {
            let index = (y * 64 + x) * 4 + channel
            let expected = inside ? reference[index] : uint8(0)
            Require(pixels[index] == expected,
              "Shader effect capture changed coordinates at variant=${variant} x=${x} y=${y}")
          }
        }
      }
    }
  } finally {
    capture?.Dispose()
    if window.IsOpen {
      window.RequestClose()
      WindowReadbackTestFixture.ForceRender(window, 0.0)
    }
  }
}

class PipelineIdentityCell : Cell {
  private let first Shader
  private let second Shader

  shared {
    let First ElementHandle = ElementHandle{}
    let Second ElementHandle = ElementHandle{}
  }

  init(firstEffect Shader, secondEffect Shader) {
    first = firstEffect
    second = secondEffect
  }

  protected override func Build() Blob -> Container() {.Width: Length.Percent(100),.Height: Length.Percent(100),.Position: PositionType.Relative,.BackgroundColor: Color.Rgb(12, 20, 32),
    Container{
      Handle: PipelineIdentityCell.First, Position: PositionType.Absolute,
      Left: 16, Top: 24, Width: 72, Height: 72, BackgroundColor: Color.White, Shader: first,
    },
    Container{
      Handle: PipelineIdentityCell.Second, Position: PositionType.Absolute,
      Left: 104, Top: 24, Width: 72, Height: 72, BackgroundColor: Color.White, Shader: second,
    },
  }
}

func VerifyPipelineIdentityDedup() {
  let bundle = ReadEmbeddedShaderBytes("Shaders/control_effect")
  let clone = [bundle.Length]uint8
  Array.Copy(bundle, clone, bundle.Length)
  let first = Shader.FromBytes(bundle){ .SamplesBackdrop: true }
  let second = Shader.FromBytes(clone){ .SamplesBackdrop: true }
  using let firstData = ShaderData(BitConverter.GetBytes(1.0F))
  using let secondData = ShaderData(BitConverter.GetBytes(1.0F))
  first.SetData(0, firstData)
  second.SetData(0, secondData)
  first.SetParameter(0, Vector4(1.0F, 0.15F, 0.15F, 0.0F))
  second.SetParameter(0, Vector4(0.15F, 1.0F, 0.15F, 0.0F))
  let window = Window{
    Title: "Goo pipeline identity dedup", Size: LayoutSize(192, 120), VSync: false,
    Root: PipelineIdentityCell(first, second), Background: Color.Transparent,
  }
  try {
    window.Open()
    WindowReadbackTestFixture.ForceRender(window, 0.0)
    WindowReadbackTestFixture.ForceRender(window, 0.0166666666666667)
    let firstPipe = WindowReadbackTestFixture.ResolveShaderEffectPipeline(window, first)
    let secondPipe = WindowReadbackTestFixture.ResolveShaderEffectPipeline(window, second)
    Require(firstPipe != 0uL && firstPipe == secondPipe,
      "Identical shader bundles did not share one deduplicated native pipeline")
    let metrics = WindowReadbackTestFixture.Metrics(window)
    let firstBounds = PipelineIdentityCell.First.BorderBox
    let secondBounds = PipelineIdentityCell.Second.BorderBox
    let initial = PrimitiveReadback(window, metrics)
    let firstPixel = PrimitiveLogicalPixel(initial.Pixels, initial.Width, metrics,
      firstBounds.X + firstBounds.Width * 0.5, firstBounds.Y + firstBounds.Height * 0.5)
    let secondPixel = PrimitiveLogicalPixel(initial.Pixels, initial.Width, metrics,
      secondBounds.X + secondBounds.Width * 0.5, secondBounds.Y + secondBounds.Height * 0.5)
    Require(int32(firstPixel[0]) > int32(firstPixel[1]) + 120
        && int32(secondPixel[1]) > int32(secondPixel[0]) + 120,
      "Independent shader effect parameters did not produce distinct output")
    first.SetParameter(0, Vector4(0.15F, 0.15F, 1.0F, 0.0F))
    firstData.Publish(BitConverter.GetBytes(0.5F))
    WindowReadbackTestFixture.ForceRender(window, 0.0166666666666667)
    let mutated = PrimitiveReadback(window, metrics)
    let mutatedFirst = PrimitiveLogicalPixel(mutated.Pixels, mutated.Width, metrics,
      firstBounds.X + firstBounds.Width * 0.5, firstBounds.Y + firstBounds.Height * 0.5)
    let mutatedSecond = PrimitiveLogicalPixel(mutated.Pixels, mutated.Width, metrics,
      secondBounds.X + secondBounds.Width * 0.5, secondBounds.Y + secondBounds.Height * 0.5)
    Require(int32(mutatedFirst[2]) > int32(mutatedFirst[0]) + 40
        && Math.Abs(int32(secondPixel[1]) - int32(mutatedSecond[1])) <= 3,
      "Mutating one shared-pipeline effect changed the other effect")
    window.RequestClose()
    WindowReadbackTestFixture.ForceRender(window, 0.0)
    Require(!window.IsOpen && WindowReadbackTestFixture.ResidentResourceBytes(window) == 0uL,
      "Pipeline identity window retained resources after close")
  } finally {
    if window.IsOpen {
      window.RequestClose()
      WindowReadbackTestFixture.ForceRender(window, 0.0)
    }
  }
  first.SetParameter(0, Vector4(1.0F, 0.15F, 0.15F, 0.0F))
  let reopened = Window{
    Title: "Goo pipeline identity recreation", Size: LayoutSize(192, 120), VSync: false,
    Root: PipelineIdentityCell(first, second), Background: Color.Transparent,
  }
  try {
    reopened.Open()
    WindowReadbackTestFixture.ForceRender(reopened, 0.0)
    WindowReadbackTestFixture.ForceRender(reopened, 0.0166666666666667)
    let recreatedPipe = WindowReadbackTestFixture.ResolveShaderEffectPipeline(reopened, first)
    Require(recreatedPipe != 0uL && recreatedPipe == WindowReadbackTestFixture.ResolveShaderEffectPipeline(reopened, second),
      "Runtime recreation did not preserve deduplicated shader pipeline")
    let metrics = WindowReadbackTestFixture.Metrics(reopened)
    let frame = PrimitiveReadback(reopened, metrics)
    let firstBounds = PipelineIdentityCell.First.BorderBox
    let firstPixel = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics,
      firstBounds.X + firstBounds.Width * 0.5, firstBounds.Y + firstBounds.Height * 0.5)
    Require(int32(firstPixel[0]) > int32(firstPixel[1]) + 40,
      "Deduplicated shader pipeline output did not survive runtime recreation")
    reopened.RequestClose()
    WindowReadbackTestFixture.ForceRender(reopened, 0.0)
    Require(!reopened.IsOpen && WindowReadbackTestFixture.ResidentResourceBytes(reopened) == 0uL,
      "Recreated pipeline identity window retained resources after close")
  } finally {
    if reopened.IsOpen {
      reopened.RequestClose()
      WindowReadbackTestFixture.ForceRender(reopened, 0.0)
    }
  }
}

func RunShaderEffectSmoke() {
  VerifyShaderEffectOffscreenContracts()
  VerifyShaderEffectCaptureCoordinates()
  let effect = Shader("Shaders/control_effect.frag.slang"){ .BackdropOutset: 20.0 }
  let replacementEffect = Shader("Shaders/control_effect.frag.slang"){ .BackdropOutset: 20.0 }
  var transferReleaseCount int32
  let data = ShaderData.Transfer(BitConverter.GetBytes(1.0F),
    func() { transferReleaseCount++ })
  Require(effect.SetData(0, data), "Shader effect rejected its retained data source")
  Require(!effect.SetData(0, data), "Shader effect reported an unchanged data source as changed")
  Require(effect.SetParameter(0, Vector4(1.0F, 0.25F, 0.25F, 0.0F)),
    "Shader effect rejected its initial parameter")
  Require(!effect.SetParameter(0, Vector4(1.0F, 0.25F, 0.25F, 0.0F)),
    "Shader effect reported an unchanged parameter as changed")
  Require(replacementEffect.SetData(0, data),
    "Replacement shader effect rejected its retained data source")
  Require(replacementEffect.SetParameter(0, Vector4(0.25F, 1.0F, 0.25F, 1.0F)),
    "Replacement shader effect rejected its initial parameter")
  let cell = ShaderEffectCell(effect)
  let capturedError = StringWriter()
  let originalError = Console.Error
  var window Window? = nil
  var deviceRecoveries uint64
  var displayScaleX float64
  try {
    let opened = Window{
      Title: "Goo Shader effect gate",
      Size: LayoutSize(192, 128),
      VSync: false,
      Root: cell,
    }
    window = opened
    Console.SetError(capturedError)
    opened.Open()
    WindowReadbackTestFixture.ForceRender(opened, 0.0, waitForPresentation: true)
    WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667)
    let metrics = WindowReadbackTestFixture.Metrics(opened)
    Require(metrics.NativeWidth == 192 && metrics.NativeHeight == 128,
      "Shader effect window metrics are incorrect")
    Require(ShaderEffectCell.Target.IsMounted,
      "Shader effect button did not mount")
    let initialBounds = ShaderEffectCell.Target.BorderBox
    let targetX = initialBounds.X + initialBounds.Width * 0.5
    let targetY = initialBounds.Y + initialBounds.Height * 0.5
    let first = PrimitiveReadback(opened, metrics)
    let firstCenter = PrimitiveLogicalPixel(first.Pixels, first.Width, metrics, targetX, targetY)
    Require(int32(firstCenter[0]) > int32(firstCenter[1]) + 80
        && int32(firstCenter[0]) > int32(firstCenter[2]) + 80,
      "Shader effect did not tint the control source: " + PrimitivePixelText(firstCenter))
    let clippedCorner = PrimitiveLogicalPixel(first.Pixels, first.Width, metrics,
      initialBounds.X + 1.0, initialBounds.Y + 1.0)
    Require(int32(clippedCorner[2]) > int32(clippedCorner[0]) + 100
        && int32(clippedCorner[2]) > int32(clippedCorner[1]) + 60,
      "Shader effect escaped the rounded control source: "
      + PrimitivePixelText(clippedCorner))

    cell.ReplaceEffect(replacementEffect)
    WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667)
    let replacement = PrimitiveReadback(opened, metrics)
    let replacementCenter = PrimitiveLogicalPixel(replacement.Pixels,
      replacement.Width, metrics, targetX, targetY)
    Require(int32(replacementCenter[2]) > int32(replacementCenter[0]) + 100
        && int32(replacementCenter[2]) > int32(replacementCenter[1]) + 60,
      "Shader effect-only replacement did not reach the renderer: "
      + PrimitivePixelText(replacementCenter))
    cell.ReplaceEffect(effect)
    WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667)
    let restored = PrimitiveReadback(opened, metrics)
    let restoredCenter = PrimitiveLogicalPixel(restored.Pixels,
      restored.Width, metrics, targetX, targetY)
    Require(int32(restoredCenter[0]) > int32(restoredCenter[1]) + 80
        && int32(restoredCenter[0]) > int32(restoredCenter[2]) + 80,
      "Shader effect-only restoration did not reach the renderer: "
      + PrimitivePixelText(restoredCenter))

    WindowReadbackTestFixture.InputQueuePointerMove(opened, targetX, targetY)
    WindowReadbackTestFixture.InputQueuePointerPress(opened, targetX, targetY)
    WindowReadbackTestFixture.InputQueuePointerRelease(opened, targetX, targetY)
    WindowReadbackTestFixture.ForceRender(opened, 0.0)
    Require(cell.ClickCount == 1,
      "Shader effect changed the button hit target")

    data.PublishTransferred(BitConverter.GetBytes(0.5F),
      func() { transferReleaseCount++ })
    Require(transferReleaseCount == 1,
      "ShaderEffect did not release the replaced transferred data")
    WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667)
    let dataFrame = PrimitiveReadback(opened, metrics)
    let dataCenter = PrimitiveLogicalPixel(dataFrame.Pixels, dataFrame.Width,
      metrics, targetX, targetY)
    Require(int32(firstCenter[0]) > int32(dataCenter[0]) + 40,
      "ShaderEffect retained data mutation did not change output: "
      + PrimitivePixelText(dataCenter))
    let copiedData = BitConverter.GetBytes(1.0F)
    data.Publish(copiedData)
    var copiedDataIndex int32
    while copiedDataIndex < copiedData.Length {
      copiedData[copiedDataIndex] = uint8(0)
      copiedDataIndex++
    }
    Require(transferReleaseCount == 2,
      "ShaderEffect did not release the second transferred publication")
    effect.SetParameter(0, Vector4(0.25F, 1.0F, 0.25F, 1.0F))
    WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667)
    ShaderEffectWaitForGraphics(opened)
    let second = PrimitiveReadback(opened, metrics)
    let secondCenter = PrimitiveLogicalPixel(second.Pixels, second.Width, metrics, targetX, targetY)
    Require(int32(secondCenter[2]) > int32(secondCenter[0]) + 100
        && int32(secondCenter[2]) > int32(secondCenter[1]) + 60,
      "Shader effect did not sample the retained backdrop: "
      + PrimitivePixelText(secondCenter))
    let combinedCenter = PrimitiveLogicalPixel(second.Pixels, second.Width, metrics, 168.0, 64.0)
    Require(int32(combinedCenter[1]) > 80
        && int32(combinedCenter[0]) > int32(combinedCenter[2]) + 60,
      "ShaderEffect combined shader effect did not sample the original parent backdrop: "
      + PrimitivePixelText(combinedCenter))
    Require(Math.Abs(int32(firstCenter[0]) - int32(secondCenter[0])) > 60,
      "ShaderEffect shader parameter mutation did not change the rendered control")
    effect.SetParameter(1, Vector4(-16.0F, 0.0F, 0.0F, 0.0F))
    WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667)
    let outset = PrimitiveReadback(opened, metrics)
    let outsetSample = PrimitiveLogicalPixel(outset.Pixels, outset.Width, metrics,
      initialBounds.X + 8.0, targetY)
    Require(int32(outsetSample[0]) > int32(outsetSample[2]) + 100
        && int32(outsetSample[1]) > int32(outsetSample[2]) + 70,
      "Shader effect backdrop outset did not expose neighboring pixels: "
      + PrimitivePixelText(outsetSample))
    effect.SetParameter(1, Vector4.Zero)
    let finalBounds = ShaderEffectCell.Target.BorderBox
    Require(finalBounds.X == initialBounds.X && finalBounds.Y == initialBounds.Y
        && finalBounds.Width == initialBounds.Width
        && finalBounds.Height == initialBounds.Height,
      "Shader effect changed control layout")

    opened.Size = LayoutSize(176, 120)
    var resizeAttempt int32
    var resizedMetrics = WindowReadbackTestFixture.Metrics(opened)
    while (resizedMetrics.NativeWidth != 176 || resizedMetrics.NativeHeight != 120)
      && resizeAttempt < 1000 {
        WindowReadbackTestFixture.PumpNativeEvents()
        WindowReadbackTestFixture.Pump(opened, 0.0)
        resizedMetrics = WindowReadbackTestFixture.Metrics(opened)
        resizeAttempt++
      }
    Require(resizedMetrics.NativeWidth == 176 && resizedMetrics.NativeHeight == 120,
      "Shader effect window did not resize")
    displayScaleX = resizedMetrics.DisplayScaleX
    Require(displayScaleX > 0.0 && resizedMetrics.DisplayScaleY > 0.0,
      "Shader effect display scale is invalid")
    WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667)
    let resized = PrimitiveReadback(opened, resizedMetrics)
    let resizedCenter = PrimitiveLogicalPixel(resized.Pixels, resized.Width,
      resizedMetrics, targetX, targetY)
    Require(int32(resizedCenter[2]) > int32(resizedCenter[0]) + 100
        && int32(resizedCenter[2]) > int32(resizedCenter[1]) + 60,
      "Shader effect output did not survive resize and display scaling: "
      + PrimitivePixelText(resizedCenter))
    Require(WindowReadbackTestFixture.Resize(opened, 176, 120, 264, 180),
      "Shader effect synthetic 1.5x resize failed")
    let scaledMetrics = WindowReadbackTestFixture.Metrics(opened)
    Require(Math.Abs(scaledMetrics.DisplayScaleX - 1.5) < 0.001
        && Math.Abs(scaledMetrics.DisplayScaleY - 1.5) < 0.001,
      "Shader effect synthetic display scale is incorrect")
    WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667)
    let scaled = PrimitiveReadback(opened, scaledMetrics)
    let scaledTextMinX = ShaderEffectGreenTextMinX(scaled)
    Require(scaledTextMinX >= 110 && scaledTextMinX < 150,
      "Shader effect readback did not scale retained text: x="
      + scaledTextMinX.ToString())
    resizedMetrics = scaledMetrics

    let recoveryBefore = WindowReadbackTestFixture.DiagnosticCounters(opened)[VulkanCounterId.DeviceRecoveryCount]
    VulkanSharedRuntime.FailNextGraphicsSubmissionForTest()
    effect.SetParameter(0, Vector4(1.0F, 0.25F, 0.25F, 0.0F))
    WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667, waitForPresentation: true)
    deviceRecoveries = ShaderEffectDelta(
      WindowReadbackTestFixture.DiagnosticCounters(opened)[VulkanCounterId.DeviceRecoveryCount],
      recoveryBefore)
    Require(deviceRecoveries == 1uL,
      "Shader effect pipeline did not survive device recovery")
    let recovered = PrimitiveReadback(opened, resizedMetrics)
    let recoveredCenter = PrimitiveLogicalPixel(recovered.Pixels, recovered.Width,
      resizedMetrics, targetX, targetY)
    Require(int32(recoveredCenter[0]) > int32(recoveredCenter[1]) + 80
        && int32(recoveredCenter[0]) > int32(recoveredCenter[2]) + 80,
      "Shader effect output was not restored after device recovery: "
      + PrimitivePixelText(recoveredCenter))
    opened.RequestClose()
    WindowReadbackTestFixture.ForceRender(opened, 0.0)
    Require(!opened.IsOpen, "Shader effect gate window did not close")
    Require(WindowReadbackTestFixture.ResidentResourceBytes(opened) == 0uL,
      "Shader effect resources remain resident after close")
  } finally {
    let _ = VulkanSharedRuntime.TakeTestGraphicsSubmissionFailure()
    Console.SetError(originalError)
    if let active = window {
      if active.IsOpen {
        active.RequestClose()
        WindowReadbackTestFixture.ForceRender(active, 0.0)
      }
    }
    data.Dispose()
  }
  let diagnostics = capturedError.ToString()
  ReadbackValidateCommonDiagnostics(diagnostics, 1uL)
  Require(!diagnostics.Contains("\"event\":325")
      && !diagnostics.Contains("\"event\":326"),
    "Shader effect gate emitted unsupported-scene diagnostics")
  VerifyPipelineIdentityDedup()
  Console.WriteLine("shader-effect-smoke: control=button backdrop=1 blend=multiply coords=verified dedup=verified recovery="
    + deviceRecoveries.ToString() + " dpi=" + displayScaleX.ToString("0.###") + " close=1")
}
