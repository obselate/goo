package GooAsyncReadbackSmoke

import Goo
import System
import System.Collections.Generic
import System.IO

class HiddenSubtreeGateCell : Cell {
  internal var ShowChild bool = true
  internal var UseDisplayNone bool = false
  internal var ChildTick int32 = 0
  internal var OffscreenTick int32 = 0
  internal let ScrollHandle ElementHandle = ElementHandle{}
  internal var ShowPortal bool = false
  internal var PortalTick int32 = 0

  protected override func Build() Blob {
    let hidden = !ShowChild
    let useNone = UseDisplayNone
    let cTick = ChildTick
    let oTick = OffscreenTick
    let pTick = PortalTick
    let childColor = Color.Rgb(uint8((cTick * 37) % 256), uint8(200), uint8(40))
    let offscreenColor = Color.Rgb(uint8(40), uint8(60), uint8(20 + ((oTick * 43) % 220)))
    let portalColor = Color.Rgb(uint8(220), uint8((pTick * 29) % 256), uint8(60))

    return Container{
      Width: Length.Percent(100),
      Height: Length.Percent(100),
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
        Visibility: if ShowPortal { Visibility.Visible } else { Visibility.Hidden },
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
  protected override func Build() Blob {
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
      Width: Length.Percent(100),
      Height: Length.Percent(100),
      Position: PositionType.Relative,
      Container{
        Position: PositionType.Absolute,
        Left: 0,
        Top: 0,
        Width: 94,
        Height: Length.Percent(100),
        BackgroundColor: Color.White,
      },
      Container{
        Position: PositionType.Absolute,
        Left: 94,
        Top: 0,
        Width: 162,
        Height: Length.Percent(100),
        BackgroundColor: Color.Black,
      },
      Container{
        Width: Length.Percent(100),
        Height: Length.Percent(100),
        Position: PositionType.Relative,
        Children: cards,
      },
    }
  }
}

class WrapperAndOverlapBackdropCell : Cell {
  protected override func Build() Blob -> Container{
    Width: Length.Percent(100),
    Height: Length.Percent(100),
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

class PaintCacheHostCell : Cell {
  internal var SceneKey string = ""
  internal var Scene Cell?

  internal func SetScene(key string, scene Cell) {
    SceneKey = key
    Scene = scene
    Rebuild()
  }

  protected override func Build() Blob -> Container{
    Width: Length.Percent(100), Height: Length.Percent(100),
    Scene != nil ? Cell.Mount[Cell](() -> Scene!!, SceneKey) : Container{},
  }
}

func RunPaintCacheAndBackdropSmoke() {
  let capturedError = StringWriter()
  let originalError = Console.Error
  let host = PaintCacheHostCell{}
  let cell = HiddenSubtreeGateCell{}
  host.SetScene("hidden", cell)
  let opened = Window{
    Title: "Goo paint cache and backdrop gate",
    Size: LayoutSize(256, 240),
    VSync: false,
    Root: host,
    Background: Color.Black,
  }
  try {
    Console.SetError(capturedError)
    opened.Open()
    WindowReadbackTestFixture.StabilizeNativeMetrics(opened)
    WindowReadbackTestFixture.ForceRender(opened, 0.0, 10.0, true)

    cell.ShowChild = false
    cell.RequestRebuild()
    WindowReadbackTestFixture.ForceRender(opened, 0.016, 10.0, true)
    WindowReadbackTestFixture.Pump(opened, 0.016)
    WindowReadbackTestFixture.DrainWindowQueue(opened, 10000, true)

    let target = WindowReadbackTestFixture.CaptureTarget(opened)!!
    var baselinePresents = opened.PresentationAcceptedIndexForTest
    for step in 1 ... 4 {
      cell.ChildTick = step
      cell.OffscreenTick = step
      cell.PortalTick = step
      cell.RequestRebuild()
      WindowReadbackTestFixture.Pump(opened, 0.016)
    }
    Require(opened.PresentationAcceptedIndexForTest == baselinePresents,
      "Hidden/offscreen mutations triggered unexpected presents (Visibility.Hidden)")
    Require(target.LastFrameDamageResult == DamageResult.Unchanged,
      "Expected LastFrameDamageResult.Unchanged for hidden/offscreen ticks")

    cell.UseDisplayNone = true
    cell.RequestRebuild()
    WindowReadbackTestFixture.Pump(opened, 0.016)
    WindowReadbackTestFixture.DrainWindowQueue(opened, 10000, true)
    WindowReadbackTestFixture.Pump(opened, 0.016)
    WindowReadbackTestFixture.DrainWindowQueue(opened, 10000, true)
    baselinePresents = opened.PresentationAcceptedIndexForTest
    for step in 4 ... 7 {
      cell.ChildTick = step
      cell.OffscreenTick = step
      cell.RequestRebuild()
      WindowReadbackTestFixture.Pump(opened, 0.016)
    }
    Require(opened.PresentationAcceptedIndexForTest == baselinePresents,
      "Display.None/offscreen mutations triggered unexpected presents")
    Require(target.LastFrameDamageResult == DamageResult.Unchanged,
      "Expected LastFrameDamageResult.Unchanged for Display.None/offscreen ticks")

    cell.ShowChild = true
    cell.RequestRebuild()
    WindowReadbackTestFixture.ForceRender(opened, 0.016, 10.0)
    Require(opened.PresentationAcceptedIndexForTest > baselinePresents,
      "Unhiding mutated subtree did not present")
    let metrics = WindowReadbackTestFixture.Metrics(opened)
    let frame = PrimitiveReadback(opened, metrics)
    let unhiddenPixel = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 48.0, 48.0)
    Require(PrimitiveNear(unhiddenPixel, uint8((6 * 37) % 256), uint8(200), uint8(40), 2),
      "Unhidden subtree did not render latest mutated paint: " + PrimitivePixelText(unhiddenPixel))

    let beforeScrollPresents = opened.PresentationAcceptedIndexForTest
    Require(cell.ScrollHandle.JumpTo(0.0, 220.0), "ScrollHandle.JumpTo failed")
    WindowReadbackTestFixture.ForceRender(opened, 0.016, 10.0)
    Require(opened.PresentationAcceptedIndexForTest > beforeScrollPresents,
      "Scrolling mutated offscreen child into view did not present")
    let scrolledFrame = PrimitiveReadback(opened, metrics)
    let scrolledPixel = PrimitiveLogicalPixel(scrolledFrame.Pixels, scrolledFrame.Width, metrics, 48.0, 120.0)
    Require(PrimitiveNear(scrolledPixel, uint8(40), uint8(60), uint8(20 + ((6 * 43) % 220)), 2),
      "Scrolled offscreen child did not render latest mutated paint: " + PrimitivePixelText(scrolledPixel))

    let beforePortalPresents = opened.PresentationAcceptedIndexForTest
    cell.ShowPortal = true
    cell.RequestRebuild()
    WindowReadbackTestFixture.ForceRender(opened, 0.016, 10.0)
    Require(opened.PresentationAcceptedIndexForTest > beforePortalPresents,
      "Revealing portal did not present")
    let portalFrame = PrimitiveReadback(opened, metrics)
    let portalPixel = PrimitiveLogicalPixel(portalFrame.Pixels, portalFrame.Width, metrics, 132.0, 32.0)
    Require(PrimitiveNear(portalPixel, uint8(220), uint8((3 * 29) % 256), uint8(60), 2),
      "Portal did not render latest mutated paint: " + PrimitivePixelText(portalPixel))

    host.SetScene("shared-compute", SharedComputeBackdropCell{})
    let passBefore = WindowReadbackTestFixture.DiagnosticCounters(opened)[VulkanCounterId.LayerPoolPassCount]
    WindowReadbackTestFixture.ForceRender(opened, 0.0, 10.0)
    let passDelta = WindowReadbackTestFixture.DiagnosticCounters(opened)[VulkanCounterId.LayerPoolPassCount] - passBefore
    Require(passDelta <= 2uL,
      "Expected 12 sibling glass cards to share <= 2 backdrop passes, got " + passDelta.ToString())
    let sharedFrame = PrimitiveReadback(opened, metrics)
    let edgeCardLeft = PrimitiveLogicalPixel(sharedFrame.Pixels, sharedFrame.Width, metrics, 90.0, 34.0)
    let edgeCardRight = PrimitiveLogicalPixel(sharedFrame.Pixels, sharedFrame.Width, metrics, 98.0, 34.0)
    Require(edgeCardLeft[0] < uint8(245) && edgeCardRight[0] > uint8(48),
      "Middle glass card over white/black seam did not blur: "
      + PrimitivePixelText(edgeCardLeft) + " " + PrimitivePixelText(edgeCardRight))

    host.SetScene("wrapper-overlap", WrapperAndOverlapBackdropCell{})
    WindowReadbackTestFixture.ForceRender(opened, 0.0, 10.0)
    let overlapFrame = PrimitiveReadback(opened, metrics)
    let leftSeam = PrimitiveLogicalPixel(overlapFrame.Pixels, overlapFrame.Width, metrics, 62.0, 40.0)
    let rightSeam = PrimitiveLogicalPixel(overlapFrame.Pixels, overlapFrame.Width, metrics, 65.0, 40.0)
    Require(leftSeam[0] > uint8(10) && rightSeam[0] < uint8(245) && rightSeam[0] > leftSeam[0],
      "Wrapper glass card did not blur across underlying black/white seam: "
      + PrimitivePixelText(leftSeam) + " " + PrimitivePixelText(rightSeam))
    let overlapCenter = PrimitiveLogicalPixel(overlapFrame.Pixels, overlapFrame.Width, metrics, 88.0, 168.0)
    Require(overlapCenter[1] > uint8(180) && overlapCenter[0] < uint8(40),
      "Stacked overlapping glass card did not re-grab updated green card beneath: "
      + PrimitivePixelText(overlapCenter))

    opened.RequestClose()
    WindowReadbackTestFixture.ForceRender(opened, 0.0)
    Require(!opened.IsOpen && WindowReadbackTestFixture.ResidentResourceBytes(opened) == 0uL,
      "Paint cache and backdrop window leaked resources on close")
  } finally {
    Console.SetError(originalError)
    if opened.IsOpen {
      opened.RequestClose()
      WindowReadbackTestFixture.ForceRender(opened, 0.0)
    }
  }
  ReadbackValidateCommonDiagnostics(capturedError.ToString())
  Console.WriteLine("paint-cache-and-backdrop-smoke: passed")
}
