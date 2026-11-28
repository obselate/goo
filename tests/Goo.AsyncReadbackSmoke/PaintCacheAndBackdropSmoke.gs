package GooAsyncReadbackSmoke

import Goo
import System
import System.Collections.Generic
import System.IO

class HiddenSubtreeGateCell : Cell {
  internal let ShowChild State[bool] = State[bool](true)
  internal let UseDisplayNone State[bool] = State[bool](false)
  internal let ChildTick State[int32] = State[int32](0)
  internal let OffscreenTick State[int32] = State[int32](0)
  internal let ScrollHandle ElementHandle = ElementHandle{}
  internal let ShowPortal State[bool] = State[bool](false)
  internal let PortalTick State[int32] = State[int32](0)

  override func Build() Blob {
    let hidden = !ShowChild.Value
    let useNone = UseDisplayNone.Value
    let cTick = ChildTick.Value
    let oTick = OffscreenTick.Value
    let pTick = PortalTick.Value
    let childColor = Color.Rgb(uint8((cTick * 37) % 256), uint8(200), uint8(40))
    let offscreenColor = Color.Rgb(uint8(40), uint8(60), uint8(20 + ((oTick * 43) % 220)))
    let portalColor = Color.Rgb(uint8(220), uint8((pTick * 29) % 256), uint8(60))

    return Container{
      Width: Percent(100),
      Height: Percent(100),
      Position: PositionType.Relative,
      BackgroundColor: Color.Black,
      Container{
        Position: PositionType.Absolute,
        Left: 16,
        Top: 16,
        Width: 64,
        Height: 64,
        Visibility: if hidden && !useNone { Visibility.Hidden } else { Visibility.Visible },
        Display: if hidden && useNone { Display.None } else { Display.Flex },
        BackgroundColor: childColor,
        Text{
          Content: "T" + cTick.ToString(),
          FontSize: 14,
          Color: Color.White,
        },
      },
      Container{
        Handle: ScrollHandle,
        Position: PositionType.Absolute,
        Left: 16,
        Top: 96,
        Width: 80,
        Height: 80,
        FlexDirection: FlexDirection.Column,
        OverflowX: Overflow.Hidden,
        OverflowY: Overflow.Scroll,
        Container{ Width: 80, Height: 220, FlexShrink: 0, BackgroundColor: Color.Rgb(10, 10, 10) },
        Container{ Width: 80, Height: 80, FlexShrink: 0, BackgroundColor: offscreenColor },
      },
      Portal{
        Position: PositionType.Absolute,
        Left: 112,
        Top: 16,
        Width: 48,
        Height: 48,
        Visibility: if ShowPortal.Value { Visibility.Visible } else { Visibility.Hidden },
        Container{
          Width: 48,
          Height: 48,
          BackgroundColor: portalColor,
        },
      },
    }
  }
}

class SharedComputeBackdropCell : Cell {
  override func Build() Blob {
    let cards = List[Blob](12)
    var row int32 = 0
    while row < 3 {
      var col int32 = 0
      while col < 4 {
        let cardIndex = row * 4 + col
        cards.Add(Container{
          Position: PositionType.Absolute,
          Left: 8 + col * 60,
          Top: 8 + row * 60,
          Width: 52,
          Height: 52,
          BorderRadius: 12,
          BackdropBlur: 8,
          BackgroundColor: Color.Rgba(255, 255, 255, 24),
          Text{
            Content: "C" + cardIndex.ToString(),
            FontSize: 10,
            Color: Color.Black,
          },
        })
        col++
      }
      row++
    }

    return Container{
      Width: Percent(100),
      Height: Percent(100),
      Position: PositionType.Relative,
      Container{
        Position: PositionType.Absolute,
        Left: 0,
        Top: 0,
        Width: 94,
        Height: Percent(100),
        BackgroundColor: Color.White,
      },
      Container{
        Position: PositionType.Absolute,
        Left: 94,
        Top: 0,
        Width: 162,
        Height: Percent(100),
        BackgroundColor: Color.Black,
      },
      Container{
        Width: Percent(100),
        Height: Percent(100),
        Position: PositionType.Relative,
        Children: cards,
      },
    }
  }
}

class WrapperAndOverlapBackdropCell : Cell {
  override func Build() Blob -> Container{
    Width: Percent(100),
    Height: Percent(100),
    Position: PositionType.Relative,
    BackgroundColor: Color.White,
    Container{
      Position: PositionType.Absolute,
      Left: 0,
      Top: 0,
      Width: 128,
      Height: 96,
      BorderRadius: 16,
      OverflowX: Overflow.Hidden,
      OverflowY: Overflow.Hidden,
      Container{
        Position: PositionType.Absolute,
        Left: 0,
        Top: 0,
        Width: 64,
        Height: 96,
        BackgroundColor: Color.Black,
      },
      Container{
        Position: PositionType.Absolute,
        Left: 40,
        Top: 16,
        Width: 48,
        Height: 48,
        BorderRadius: 10,
        BackdropBlur: 6,
      },
    },
    Container{
      Position: PositionType.Absolute,
      Left: 16,
      Top: 112,
      Width: 160,
      Height: 112,
      BackdropBlur: 6,
      BackgroundColor: Color.Rgb(0, 220, 40),
    },
    Container{
      Position: PositionType.Absolute,
      Left: 48,
      Top: 136,
      Width: 80,
      Height: 64,
      BackdropBlur: 8,
    },
  }
}

func RunPaintCacheAndBackdropSmoke() {
  Require(Environment.GetEnvironmentVariable("GOO_VK_DIAGNOSTICS") == "1",
    "GOO_VK_DIAGNOSTICS=1 is required")
  RunHiddenSubtreeZeroPresentGate()
  RunSharedComputeBackdropGate()
  RunWrapperAndOverlapBackdropGate()
  Console.WriteLine("paint-cache-and-backdrop-smoke: passed")
}

func RunHiddenSubtreeZeroPresentGate() {
  let capturedError = StringWriter()
  let originalError = Console.Error
  var window Window? = nil
  try {
    let cell = HiddenSubtreeGateCell{}
    let opened = Window{
      Title: "Goo pre-acquire zero-present gate",
      Size: LayoutSize(192, 192),
      VSync: false,
      Root: cell,
      Background: Color.Black,
    }
    window = opened
    Console.SetError(capturedError)
    opened.Open()
    WindowReadbackTestFixture.StabilizeNativeMetrics(opened)
    WindowReadbackTestFixture.ForceRender(opened, 0.0, 10.0, true)

    // Hide subtree via Visibility.Hidden and settle any compositor expose events
    cell.ShowChild.Value = false
    WindowReadbackTestFixture.ForceRender(opened, 0.016, 10.0, true)
    WindowReadbackTestFixture.Pump(opened, 0.016)
    WindowReadbackTestFixture.DrainWindowQueue(opened, 10000)

    let target = WindowReadbackTestFixture.CaptureTarget(opened)!!
    var baselinePresents = opened.PresentationAcceptedIndexForTest
    var step int32 = 1
    while step <= 12 {
      cell.ChildTick.Value = step
      cell.OffscreenTick.Value = step
      cell.PortalTick.Value = step
      WindowReadbackTestFixture.Pump(opened, 0.016)
      step++
    }
    Require(opened.PresentationAcceptedIndexForTest == baselinePresents,
      "Hidden/offscreen mutations triggered unexpected presents (Visibility.Hidden): "
      + baselinePresents.ToString() + " -> " + opened.PresentationAcceptedIndexForTest.ToString())
    Require(target.LastFrameDamageResult == DamageResult.Unchanged,
      "Expected LastFrameDamageResult.Unchanged for hidden/offscreen ticks")

    // Switch to Display.None while still hidden and keep ticking
    cell.UseDisplayNone.Value = true
    WindowReadbackTestFixture.Pump(opened, 0.016)
    WindowReadbackTestFixture.DrainWindowQueue(opened, 10000)
    WindowReadbackTestFixture.Pump(opened, 0.016)
    WindowReadbackTestFixture.DrainWindowQueue(opened, 10000)
    baselinePresents = opened.PresentationAcceptedIndexForTest
    step = 13
    while step <= 20 {
      cell.ChildTick.Value = step
      cell.OffscreenTick.Value = step
      WindowReadbackTestFixture.Pump(opened, 0.016)
      step++
    }
    Require(opened.PresentationAcceptedIndexForTest == baselinePresents,
      "Display.None/offscreen mutations triggered unexpected presents: "
      + baselinePresents.ToString() + " -> " + opened.PresentationAcceptedIndexForTest.ToString())

    // Reveal child and verify mutated paint rendered immediately
    cell.ShowChild.Value = true
    WindowReadbackTestFixture.ForceRender(opened, 0.016, 10.0)
    Require(opened.PresentationAcceptedIndexForTest > baselinePresents,
      "Unhiding mutated subtree did not present")
    let metrics = WindowReadbackTestFixture.Metrics(opened)
    let frame = PrimitiveReadback(opened, metrics)
    let unhiddenPixel = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 48.0, 48.0)
    let expectedR = uint8((20 * 37) % 256)
    Require(PrimitiveNear(unhiddenPixel, expectedR, uint8(200), uint8(40), 2),
      "Unhidden subtree did not render latest mutated paint: " + PrimitivePixelText(unhiddenPixel))

    // Scroll offscreen child into view and verify mutated blue channel rendered
    let beforeScrollPresents = opened.PresentationAcceptedIndexForTest
    Require(cell.ScrollHandle.JumpTo(0.0, 220.0), "ScrollHandle.JumpTo failed")
    WindowReadbackTestFixture.ForceRender(opened, 0.016, 10.0)
    Require(opened.PresentationAcceptedIndexForTest > beforeScrollPresents,
      "Scrolling mutated offscreen child into view did not present")
    let scrolledFrame = PrimitiveReadback(opened, metrics)
    let scrolledPixel = PrimitiveLogicalPixel(scrolledFrame.Pixels, scrolledFrame.Width, metrics, 48.0, 120.0)
    let expectedB = uint8(20 + ((20 * 43) % 220))
    Require(PrimitiveNear(scrolledPixel, uint8(40), uint8(60), expectedB, 2),
      "Scrolled offscreen child did not render latest mutated paint: " + PrimitivePixelText(scrolledPixel))

    // Reveal portal and verify portal renders
    let beforePortalPresents = opened.PresentationAcceptedIndexForTest
    cell.ShowPortal.Value = true
    WindowReadbackTestFixture.ForceRender(opened, 0.016, 10.0)
    Require(opened.PresentationAcceptedIndexForTest > beforePortalPresents,
      "Revealing portal did not present")
    let portalFrame = PrimitiveReadback(opened, metrics)
    let portalPixel = PrimitiveLogicalPixel(portalFrame.Pixels, portalFrame.Width, metrics, 132.0, 32.0)
    let expectedG = uint8((12 * 29) % 256)
    Require(PrimitiveNear(portalPixel, uint8(220), expectedG, uint8(60), 2),
      "Portal did not render latest mutated paint: " + PrimitivePixelText(portalPixel))

    opened.RequestClose()
    WindowReadbackTestFixture.ForceRender(opened, 0.0)
    Require(!opened.IsOpen, "Pre-acquire gate window did not close")
    Console.SetError(originalError)
    ReadbackValidateCommonDiagnostics(capturedError.ToString())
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

func RunSharedComputeBackdropGate() {
  let capturedError = StringWriter()
  let originalError = Console.Error
  var window Window? = nil
  try {
    let opened = Window{
      Title: "Goo shared compute backdrop gate",
      Size: LayoutSize(256, 200),
      VSync: false,
      Root: SharedComputeBackdropCell{},
      Background: Color.Black,
    }
    window = opened
    Console.SetError(capturedError)
    opened.Open()
    let target = WindowReadbackTestFixture.CaptureTarget(opened)!!
    let passBefore = WindowReadbackTestFixture.DiagnosticCounters(opened)[VulkanCounterId.LayerPoolPassCount]
    WindowReadbackTestFixture.ForceRender(opened, 0.0, 10.0)
    let passAfter = WindowReadbackTestFixture.DiagnosticCounters(opened)[VulkanCounterId.LayerPoolPassCount]
    let passDelta = passAfter - passBefore
    Require(passDelta <= 2uL,
      "Expected 12 sibling glass cards to share <= 2 backdrop passes, got " + passDelta.ToString())
    Require(target.SceneCompilerForTest.Frame.LayerCount == 0,
      "Expected 0 LayerBegin offscreen layers for sibling glass cards")

    let metrics = WindowReadbackTestFixture.Metrics(opened)
    let frame = PrimitiveReadback(opened, metrics)
    let edgeCardLeft = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 90.0, 34.0)
    let edgeCardRight = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 98.0, 34.0)
    Require(edgeCardLeft[0] < uint8(245) && edgeCardRight[0] > uint8(48),
      "Middle glass card over white/black seam did not blur: "
      + PrimitivePixelText(edgeCardLeft) + " " + PrimitivePixelText(edgeCardRight))

    opened.RequestClose()
    WindowReadbackTestFixture.ForceRender(opened, 0.0)
    Require(!opened.IsOpen, "Shared compute backdrop gate window did not close")
    Require(WindowReadbackTestFixture.ResidentResourceBytes(opened) == 0uL,
      "Shared compute backdrop resources remain resident after close")
    Console.SetError(originalError)
    ReadbackValidateCommonDiagnostics(capturedError.ToString())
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

func RunWrapperAndOverlapBackdropGate() {
  let capturedError = StringWriter()
  let originalError = Console.Error
  var window Window? = nil
  try {
    let opened = Window{
      Title: "Goo wrapper and overlap backdrop gate",
      Size: LayoutSize(200, 240),
      VSync: false,
      Root: WrapperAndOverlapBackdropCell{},
      Background: Color.White,
    }
    window = opened
    Console.SetError(capturedError)
    opened.Open()
    WindowReadbackTestFixture.ForceRender(opened, 0.0, 10.0)
    let target = WindowReadbackTestFixture.CaptureTarget(opened)!!
    Require(target.SceneCompilerForTest.Frame.LayerCount == 0,
      "Expected backgroundless rounded overflow wrapper to emit 0 offscreen layers, got "
      + target.SceneCompilerForTest.Frame.LayerCount.ToString())

    let metrics = WindowReadbackTestFixture.Metrics(opened)
    let frame = PrimitiveReadback(opened, metrics)
    let leftSeam = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 62.0, 40.0)
    let rightSeam = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 65.0, 40.0)
    Require(leftSeam[0] > uint8(10) && rightSeam[0] < uint8(245) && rightSeam[0] > leftSeam[0],
      "Wrapper glass card did not blur across underlying black/white seam: "
      + PrimitivePixelText(leftSeam) + " " + PrimitivePixelText(rightSeam))

    // Stacked Card B overlaps Card A's opaque green box -> Card B must blur Card A's green tint
    let overlapCenter = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 88.0, 168.0)
    Require(overlapCenter[1] > uint8(180) && overlapCenter[0] < uint8(40),
      "Stacked overlapping glass card did not re-grab updated green card beneath: "
      + PrimitivePixelText(overlapCenter))

    opened.RequestClose()
    WindowReadbackTestFixture.ForceRender(opened, 0.0)
    Require(!opened.IsOpen, "Wrapper/overlap gate window did not close")
    Require(WindowReadbackTestFixture.ResidentResourceBytes(opened) == 0uL,
      "Wrapper/overlap backdrop resources remain resident after close")
    Console.SetError(originalError)
    ReadbackValidateCommonDiagnostics(capturedError.ToString())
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
