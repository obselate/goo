package GooAsyncReadbackSmoke

import Goo
import System
import System.IO
import System.Numerics

class FragmentCorrectnessCell : Cell {
  private let crtEffect ShaderEffect?
  internal var PixelOffset float64
  internal var IconSize float64 = 24
  internal var BuildCount int32
  private let square VectorPath = PathBuilder(0.0, 0.0, 16.0, 16.0)
    .MoveTo(0.0, 0.0).LineTo(16.0, 0.0).LineTo(16.0, 16.0).LineTo(0.0, 16.0).Close().Build()
  private let outline VectorPath = Svg.Parse("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M12.5 3.5L21.5 12.5L12.5 21.5L3.5 12.5Z'/></svg>").PathForNode(1)

  init(effect ShaderEffect?) {
    crtEffect = effect
  }

  override func Build() Blob {
    BuildCount++
    return Container() {.Width: Percent(100),.Height: Percent(100),.Position: PositionType.Relative,.BackgroundColor: Color.Transparent,
    Shape{
      Position: PositionType.Absolute, Left: 16, Top: 16, Width: IconSize, Height: IconSize,
      Path: outline, Fill: VectorPaint(Color.White),
    },
    Container{
      Position: PositionType.Absolute,
      Left: 60.0 + PixelOffset,
      Top: 40.0 + PixelOffset,
      Width: 80,
      Height: 40,
      BorderRadius: 4,
      BorderWidth: Edges{Bottom: 2},
      BorderColor: Color.Rgb(255, 0, 0),
      BackgroundColor: Color.Rgb(0, 0, 255),
    },
    Container{
      Position: PositionType.Absolute, Left: 16.25, Top: 72.25, Width: 24, Height: 16,
      BorderRadius: 4, BorderWidth: 1, BorderColor: Color.White,
    },
    Container() {.Position: PositionType.Absolute,.Left: 160,.Top: 16,.Width: 640,.Height: 96,.BackgroundColor: Color.Transparent,.ShaderEffect: crtEffect,
      Container{
            Position: PositionType.Absolute,
            Left: 0,
            Top: 0,
            Width: 320,
            Height: 96,
            BackgroundColor: Color.Rgb(8, 32, 248),
      },
    },
    Container{
      Position: PositionType.Absolute, Left: 640, Top: 16, Width: 160, Height: 96,
      BorderRadius: 12, BackgroundColor: Color.White,
    },
    Container{
      Position: PositionType.Absolute, Left: 512, Top: 16, Width: 112, Height: 96,
      BorderRadius: 12, BackgroundColor: Color.White, Opacity: 0.5,
    },
    Container{
      Position: PositionType.Absolute, Left: 16, Top: 100, Width: 112, Height: 24,
      Color: Color.Rgb(0, 0, 255), HoverStyle: Style{Color: Color.Rgb(255, 0, 0)},
      Shape{
        Position: PositionType.Absolute, Left: 0, Width: 20, Height: 20,
        Path: square, UseCurrentColor: true,
      },
      Shape{
        Position: PositionType.Absolute, Left: 28, Width: 20, Height: 20,
        Path: square, UseCurrentColor: false, Fill: VectorPaint(Color.White),
      },
      Shape{
        Position: PositionType.Absolute, Left: 56, Width: 20, Height: 20,
        Path: square, UseCurrentColor: true,
        Fill: VectorPaint(LinearGradient(Color.Rgb(0, 255, 0), Color.Rgb(0, 255, 0))),
      },
      Shape{
        Position: PositionType.Absolute, Left: 84, Width: 20, Height: 20,
        Path: square, UseCurrentColor: true, Stroke: VectorStroke(2, Color.Rgb(0, 255, 0)),
      },
    },
    }
  }
}

func RunFragmentCorrectnessSmoke() {
  let software = RendererSelection.Software
  let crtEffect ShaderEffect? = if software { nil } else {
    let shaderPath = Path.Combine(AppContext.BaseDirectory, "crt.frag.goo-effect")
    Require(File.Exists(shaderPath), "CRT effect asset is missing")
    let effect = ShaderEffect(ShaderEffectProgram.Load(shaderPath), false)
    effect.SetParameter(2, Vector4(1.0F, 0.0F, 1.0F, 0.0F))
    effect
  }
  let capturedError = StringWriter()
  let originalError = Console.Error
  var window Window? = nil
  try {
    let cell = FragmentCorrectnessCell(crtEffect)
    let opened = Window{
      Title: "Goo fragment correctness gate",
      // Width 1024 keeps clip scale 1/512 and offset -31/32 exact, preserving the join row at y = 12.5.
      Size: LayoutSize(1024, 128),
      VSync: false,
      Root: cell,
      Background: Color.Transparent,
    }
    window = opened
    Console.SetError(capturedError)
    opened.Open()
    WindowReadbackTestFixture.ForceRender(opened, 0.0, 10.0)
    WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667, 10.0)
    let metrics = WindowReadbackTestFixture.Metrics(opened)
    let scale = float64(metrics.FramebufferWidth) / float64(metrics.NativeWidth)
    cell.PixelOffset = 0.5 / scale
    cell.IconSize = 24.0 / scale
    cell.Rebuild()
    WindowReadbackTestFixture.ForceRender(opened, 0.0, 10.0)
    ReadbackRequestReadbackUntilAccepted(opened,
      uint32(metrics.FramebufferWidth), uint32(metrics.FramebufferHeight))
    ReadbackAwaitReadbackReady(opened, 10000)
    let frame = ReadbackTakeReadback(opened)
    PrimitiveValidateResult(frame, metrics)
    for y in int32(Math.Ceiling(22.0 * scale)) ... int32(Math.Floor(106.0 * scale)) {
      for x in int32(Math.Ceiling(646.0 * scale)) ... int32(Math.Floor(794.0 * scale)) {
        let index = (y * int32(frame.Width) + x) * 4
        Require(frame.Pixels[index] == uint8(255) && frame.Pixels[index + 1] == uint8(255)
            && frame.Pixels[index + 2] == uint8(255) && frame.Pixels[index + 3] == uint8(255),
          "Large rounded solid has a gap or a nonopaque interior")
      }
    }
    let translucent = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 560.0, 64.0)
    Require(translucent[0] >= uint8(127) && translucent[0] <= uint8(128)
        && translucent[3] >= uint8(127) && translucent[3] <= uint8(128),
      "A translucent rounded solid used opaque coverage: " + PrimitivePixelText(translucent))
    let borderTop = int32(Math.Round(72.25 * scale, MidpointRounding.AwayFromZero))
    let borderWidth = int32(Math.Round(scale, MidpointRounding.AwayFromZero))
    let borderX = int32(Math.Round(28.0 * scale, MidpointRounding.AwayFromZero))
    for y in -1 ... borderWidth + 1 {
      let index = ((borderTop + y) * int32(frame.Width) + borderX) * 4
      Require(frame.Pixels[index] == (y >= 0 && y < borderWidth ? uint8(255) : uint8(0)),
        "Rounded border is not aligned to physical pixels at row " + y.ToString()
          + ": " + frame.Pixels[index].ToString())
    }
    let join = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics,
      16.0 + 3.5 / scale, 16.0 + 12.5 / scale)
    Require(join[3] >= uint8(48) && join[3] <= uint8(80),
      "Path contour join has incorrect coverage: " + PrimitivePixelText(join))
    // A rounded box with only a bottom border must not paint the border color along its other sides.
    var sideRed = 0
    for step in -2 ... 3 {
      let offset = float64(step) / scale
      for sample in []Point{
        Point{X: 100.0, Y: 40.0 + cell.PixelOffset + offset},
        Point{X: 60.0 + cell.PixelOffset + offset, Y: 60.0},
        Point{X: 140.0 + cell.PixelOffset + offset, Y: 60.0},
      } {
        let pixel = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, sample.X, sample.Y)
        sideRed = Math.Max(sideRed, int32(pixel[0]))
      }
    }
    Require(sideRed <= 4, "Rounded border painted its color on sides without a border: red=" + sideRed.ToString())
    let underline = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 100.0, 40.0 + cell.PixelOffset + 39.0)
    Require(underline[0] >= uint8(200), "Rounded bottom border is missing: " + PrimitivePixelText(underline))
    var crtSamples = ""
    if !software {
      let crtOpaque = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 476.0, 64.0)
      Require(crtOpaque[2] >= uint8(240) && crtOpaque[3] == uint8(255),
        "CRT opaque source output is invalid: " + PrimitivePixelText(crtOpaque))
      let crtMask = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 400.0, 64.0)
      Require(crtMask[1] >= uint8(37) && crtMask[1] <= uint8(41),
        "CRT RGB mask selected the wrong integer phase: " + PrimitivePixelText(crtMask))
      var crtCoverageFound = false
      for x in 480 ... 482 {
        let sample = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, float64(x), 64.0)
        if sample[2] >= uint8(100) && sample[3] >= uint8(64) { crtCoverageFound = true }
      }
      Require(crtCoverageFound, "CRT dispersed color has no matching sampled alpha coverage")
      let crtTransparent = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 488.0, 64.0)
      Require(crtTransparent[0] <= uint8(2) && crtTransparent[1] <= uint8(2)
          && crtTransparent[2] <= uint8(2) && crtTransparent[3] <= uint8(2),
        "CRT transparent margin is invalid: " + PrimitivePixelText(crtTransparent))
      for x in 474 ... 490 {
        let sample = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, float64(x), 64.0)
        if crtSamples.Length > 0 { crtSamples += "," }
        crtSamples += x.ToString() + "=" + PrimitivePixelText(sample)
      }
      Console.WriteLine("fragment-correctness-smoke: crt=" + crtSamples)
    }
    let buildCount = cell.BuildCount
    let pathBuildCount = PathBandEncoder.BuildCount
    let paintSamples = []Point{Point{X: 82.0, Y: 110.0}, Point{X: 110.0, Y: 101.0}}
    for phase in 0 ... 3 {
      WindowReadbackTestFixture.InputQueuePointerMove(opened, phase == 1 ? 26.0 : 140.0, 110.0)
      WindowReadbackTestFixture.ForceRender(opened, 0.0, 10.0)
      ReadbackRequestReadbackUntilAccepted(opened,
        uint32(metrics.FramebufferWidth), uint32(metrics.FramebufferHeight))
      ReadbackAwaitReadbackReady(opened, 10000)
      let painted = ReadbackTakeReadback(opened)
      for x in []float64{26.0, 110.0} {
        let pixel = PrimitiveLogicalPixel(painted.Pixels, painted.Width, metrics, x, 110.0)
        Require(pixel[phase == 1 ? 0 : 2] >= uint8(250)
            && pixel[phase == 1 ? 2 : 0] <= uint8(4) && pixel[1] <= uint8(4),
          "Inherited shape fill did not follow normal/hover/reset Color: " + PrimitivePixelText(pixel))
      }
      let fixedFill = PrimitiveLogicalPixel(painted.Pixels, painted.Width, metrics, 54.0, 110.0)
      Require(fixedFill[0] >= uint8(250) && fixedFill[1] >= uint8(250) && fixedFill[2] >= uint8(250),
        "Default-false shape changed its explicit fill: " + PrimitivePixelText(fixedFill))
      for point in paintSamples {
        let pixel = PrimitiveLogicalPixel(painted.Pixels, painted.Width, metrics, point.X, point.Y)
        Require(pixel[1] >= uint8(250) && pixel[0] <= uint8(4) && pixel[2] <= uint8(4),
          "Inherited shape fill changed an explicit gradient or stroke: " + PrimitivePixelText(pixel))
      }
      Require(cell.BuildCount == buildCount, "Inherited shape hover rebuilt its Cell")
      Require(PathBandEncoder.BuildCount == pathBuildCount, "Inherited shape hover encoded geometry")
    }
    opened.RequestClose()
    WindowReadbackTestFixture.ForceRender(opened, 0.0)
    Require(!opened.IsOpen, "Fragment correctness gate window did not close")
    if !software {
      Require(WindowReadbackTestFixture.ResidentResourceBytes(opened) == 0uL,
        "Fragment correctness gate resources remain resident after close")
      Console.SetError(originalError)
      ReadbackValidateCommonDiagnostics(capturedError.ToString())
      Console.WriteLine(
        "fragment-correctness-cleanup: crt=" + crtSamples + " validation=0 cleanup=1")
    } else {
      Console.SetError(originalError)
      Console.WriteLine("fragment-correctness-cleanup: primitives=1 paint=1 close=1")
    }
  } finally {
    Console.SetError(originalError)
    if let active = window {
      if active.IsOpen {
        active.RequestClose()
        WindowReadbackTestFixture.ForceRender(active, 0.0)
      }
    }
  }
  if !software { RunRoundedOverflowCoverageSmoke() }
}
