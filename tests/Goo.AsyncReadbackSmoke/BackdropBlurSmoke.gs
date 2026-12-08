package GooAsyncReadbackSmoke

import Goo
import System
import System.IO
import System.Numerics

class BackdropBlurCell : Cell {
  protected override func Build() Blob -> Container() {.Width: Length.Percent(100),.Height: Length.Percent(100),.Position: PositionType.Relative,.BackgroundColor: Color.Transparent,
    Container{
      Position: PositionType.Absolute,
      Left: 0,
      Top: 0,
      Width: 84,
      Height: 128,
      BackgroundColor: Color.White,
    },
    Container{
      Position: PositionType.Absolute,
      Left: 84,
      Top: 0,
      Width: 108,
      Height: 128,
      BackgroundColor: Color.Black,
    },
    Container{
      Position: PositionType.Absolute,
      Left: 0,
      Top: 128,
      Width: 192,
      Height: 64,
      BackgroundColor: Color.Rgba(255, 24, 8, 128),
    },
    Container{
      Position: PositionType.Absolute,
      Left: 80,
      Top: 8,
      Width: 64,
      Height: 48,
      BorderRadius: 16,
      BackdropBlur: 6,
    },
    Container{
      Position: PositionType.Absolute,
      Left: 80,
      Top: 72,
      Width: 64,
      Height: 40,
      Opacity: 0.5,
      BackdropBlur: 6,
    },
    Container{
      Position: PositionType.Absolute,
      Left: 32,
      Top: 136,
      Width: 64,
      Height: 40,
      BackdropBlur: 8,
    },
  }
}

func RunBackdropBlurSmoke() {
  let capturedError = StringWriter()
  let originalError = Console.Error
  var window Window? = nil
  try {
    let opened = Window{
      Title: "Goo backdrop blur gate",
      Size: LayoutSize(192, 192),
      VSync: false,
      Root: BackdropBlurCell{},
      Background: Color.Transparent,
    }
    window = opened
    Console.SetError(capturedError)
    opened.Open()
    WindowReadbackTestFixture.ForceRender(opened, 0.0, 10.0)
    WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667, 10.0)
    let metrics = WindowReadbackTestFixture.Metrics(opened)
    let frame = PrimitiveReadback(opened, metrics)
    let pixel = (x float64, y float64) -> PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, x, y)
    let light = pixel(83.0, 32.0)
    let dark = pixel(84.0, 32.0)
    Require(int32(light[0]) < 235 && int32(dark[0]) > 40 && light[0] > dark[0]
        && light[3] == uint8(255) && dark[3] == uint8(255),
      "Backdrop blur did not blur the edge: " + PrimitivePixelText(light) + " " + PrimitivePixelText(dark))
    var previous = 255
    for x in 70 ... 110 {
      let value = int32(pixel(float64(x), 32.0)[0])
      Require(value <= previous, "Backdrop blur is not monotonic at x=" + x.ToString())
      previous = value
    }
    Require(PrimitiveNear(pixel(120.0, 32.0), uint8(0), uint8(0), uint8(0), 2),
      "Backdrop blur changed a far pixel: " + PrimitivePixelText(pixel(120.0, 32.0)))
    Require(PrimitiveNear(pixel(82.0, 10.0), uint8(255), uint8(255), uint8(255), 0)
        && PrimitiveNear(pixel(85.0, 10.0), uint8(0), uint8(0), uint8(0), 0)
        && PrimitiveNear(pixel(86.0, 10.0), uint8(0), uint8(0), uint8(0), 4),
      "Backdrop blur ignored BorderRadius: " + PrimitivePixelText(pixel(82.0, 10.0))
      + " " + PrimitivePixelText(pixel(85.0, 10.0)) + " " + PrimitivePixelText(pixel(86.0, 10.0)))
    Require(PrimitiveNear(pixel(83.0, 60.0), uint8(255), uint8(255), uint8(255), 0)
        && PrimitiveNear(pixel(84.0, 60.0), uint8(0), uint8(0), uint8(0), 0),
      "Backdrop blur painted outside its box: " + PrimitivePixelText(pixel(83.0, 60.0))
      +" " + PrimitivePixelText(pixel(84.0, 60.0)))
    let faded = pixel(84.0, 92.0)
    Require(faded[0] > uint8(0) && faded[0] < dark[0],
      "Backdrop blur ignored Opacity: " + PrimitivePixelText(faded) + " " + PrimitivePixelText(dark))
    let inside = pixel(64.0, 156.0)
    let outside = pixel(140.0, 156.0)
    Require(outside[3] > uint8(100) && outside[3] < uint8(160)
        && inside[0] == outside[0] && inside[1] == outside[1]
        && inside[2] == outside[2] && inside[3] == outside[3],
      "Backdrop blur changed a uniform translucent backdrop: " + PrimitivePixelText(inside)
      +" " + PrimitivePixelText(outside))
    if !opened.IsSoftwareForTest() {
      guard let target = WindowReadbackTestFixture.CaptureTarget(opened) else {
        throw InvalidOperationException("Backdrop blur target is unavailable")
      }
      target.ResetRenderResourcesForTest(int64(metrics.FramebufferWidth) * int64(metrics.FramebufferHeight) * 1L)
      WindowReadbackTestFixture.SetForceFullRedraw(opened, true)
      WindowReadbackTestFixture.ForceRender(opened, 0.0)
      WindowReadbackTestFixture.DrainWindowQueue(opened, 10000)
      let reduced = PrimitiveReadback(opened, metrics)
      let reducedInside = PrimitiveLogicalPixel(reduced.Pixels, reduced.Width, metrics, 64.0, 156.0)
      Require(target.LayerResolutionShiftForTest() > 0 && opened.IsOpen,
        "Backdrop blur pressure did not render at reduced resolution")
      Require(reducedInside[0] > reducedInside[1] && reducedInside[0] > reducedInside[2]
          && Math.Abs(int32(reducedInside[3]) - int32(inside[3])) <= 2,
        "Reduced backdrop blur did not preserve the translucent red backdrop: " + PrimitivePixelText(reducedInside))
    }
    opened.RequestClose()
    WindowReadbackTestFixture.ForceRender(opened, 0.0)
    Require(!opened.IsOpen, "Backdrop blur gate window did not close")
    Require(WindowReadbackTestFixture.ResidentResourceBytes(opened) == 0uL,
      "Backdrop blur gate resources remain resident after close")
    Console.SetError(originalError)
    ReadbackValidateCommonDiagnostics(capturedError.ToString())
    Console.WriteLine("backdrop-blur-smoke: edge=" + PrimitivePixelText(light) + " " + PrimitivePixelText(dark)
      +" faded=" + PrimitivePixelText(faded) + " translucent=" + PrimitivePixelText(inside))
  } finally {
    Console.SetError(originalError)
    if let active = window {
      if active.IsOpen {
        active.RequestClose()
        WindowReadbackTestFixture.ForceRender(active, 0.0)
      }
    }
  }
  if !RendererSelection.Software {
    RunLiquidGlassAlphaSmoke()
  }
}

class LiquidGlassAlphaCell : Cell {
  private let effect ShaderEffect

  init(value ShaderEffect) {
    effect = value
  }

  protected override func Build() Blob -> Container() {.Width: Length.Percent(100),.Height: Length.Percent(100),.Position: PositionType.Relative,.BackgroundColor: Color.Transparent,
    Container{
      Position: PositionType.Absolute,
      Left: 0,
      Top: 0,
      Width: 43,
      Height: 64,
      BackgroundColor: Color.Rgb(255, 24, 8),
    },
    Container{
      Position: PositionType.Absolute,
      Left: 0,
      Top: 64,
      Width: 192,
      Height: 64,
      BackgroundColor: Color.Rgb(255, 24, 8),
    },
    Container{
      Position: PositionType.Absolute,
      Left: 32,
      Top: 16,
      Width: 128,
      Height: 96,
      BackgroundColor: Color.Transparent,
      ShaderEffect: effect,
    },
  }
}

func RunLiquidGlassAlphaSmoke() {
  let shaderPath = Path.Combine(AppContext.BaseDirectory, "liquid_glass.frag.goo-effect")
  Require(File.Exists(shaderPath), "Liquid glass effect asset is missing")
  let effect = ShaderEffect(ShaderEffectProgram.Load(shaderPath), true, 24.0)
  effect.SetParameter(2, Vector4(0.0F, 0.0F, 0.0F, -1.0F))
  effect.SetParameter(3, Vector4(0.0F, 0.0F, 0.0F, 0.78F))
  effect.SetParameter(4, Vector4(0.0F, 0.0F, 0.0F, 1.0F))
  let capturedError = StringWriter()
  let originalError = Console.Error
  var window Window? = nil
  try {
    let opened = Window{
      Title: "Goo liquid glass alpha gate",
      Size: LayoutSize(192, 128),
      VSync: false,
      Root: LiquidGlassAlphaCell(effect),
      Background: Color.Transparent,
    }
    window = opened
    Console.SetError(capturedError)
    opened.Open()
    WindowReadbackTestFixture.ForceRender(opened, 0.0, timeoutSeconds: 10.0)
    WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667)
    let metrics = WindowReadbackTestFixture.Metrics(opened)
    let frame = PrimitiveReadback(opened, metrics)
    let edge = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 32.0, 40.0)
    Require(int32(edge[0]) >= 97 && int32(edge[0]) <= 114
        && int32(edge[1]) <= 22 && int32(edge[2]) <= 12 && edge[3] == uint8(255),
      "Liquid glass alpha edge color is invalid: " + PrimitivePixelText(edge))
    let discontinuity = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 34.0, 40.0)
    Require(int32(discontinuity[0]) >= 51 && int32(discontinuity[0]) <= 61
        && int32(discontinuity[1]) <= 16 && int32(discontinuity[2]) <= 12
        && discontinuity[3] == uint8(255),
      "Liquid glass alpha discontinuity is invalid: "
      + PrimitivePixelText(discontinuity))
    let transparent = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 44.0, 40.0)
    Require(int32(transparent[0]) <= 1 && int32(transparent[1]) <= 1
        && int32(transparent[2]) <= 1 && int32(transparent[3]) >= 195
        && int32(transparent[3]) <= 203,
      "Liquid glass transparent backdrop output is invalid: "
      + PrimitivePixelText(transparent))
    for x in 32 ... 64 {
      let opaque = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics,
        float64(x), 88.0)
      Require(int32(opaque[0]) >= 233 && int32(opaque[0]) <= 240
          && int32(opaque[1]) >= 20 && int32(opaque[1]) <= 26
          && int32(opaque[2]) >= 4 && int32(opaque[2]) <= 10
          && opaque[3] == uint8(255),
        "Liquid glass opaque backdrop changed at x=" + x.ToString()
        + ": " + PrimitivePixelText(opaque))
    }
    opened.RequestClose()
    WindowReadbackTestFixture.ForceRender(opened, 0.0)
    Require(!opened.IsOpen, "Liquid glass alpha gate window did not close")
    Require(WindowReadbackTestFixture.ResidentResourceBytes(opened) == 0uL,
      "Liquid glass alpha gate resources remain resident after close")
    Console.SetError(originalError)
    ReadbackValidateCommonDiagnostics(capturedError.ToString())
    Console.WriteLine("liquid-glass-alpha-smoke: edge=" + PrimitivePixelText(edge)
      + " discontinuity=" + PrimitivePixelText(discontinuity)
      + " transparent=" + PrimitivePixelText(transparent)
      + " opaque=236/22/7/255 validation=0 cleanup=1")
  } finally {
    Console.SetError(originalError)
    if let active = window {
      if active.IsOpen {
        active.RequestClose()
        WindowReadbackTestFixture.ForceRender(active, 0.0)
      }
    }
  }
}
