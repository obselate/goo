package GooAsyncReadbackSmoke

import Goo
import System
import System.Globalization
import System.IO

class PixelEdgeCell : Cell {
  private func Bevel() Blob -> Container{
    BorderWidth: 1, Padding: 1,
    BorderColor: Edges[Color](Color.Black, Color.Rgb(255, 0, 0), Color.Rgb(255, 0, 0), Color.Black),
    BoxShadows: []BoxShadow{
      BoxShadow{Inset: true, OffsetX: 1, OffsetY: 1, Color: Color.Black},
      BoxShadow{Inset: true, OffsetX: -1, OffsetY: -1, Color: Color.Rgb(255, 0, 0)},
    },
    Text{Content: "Abc", FontSize: 13, Color: Color.Black, TextWrap: TextWrap.NoWrap},
  }

  protected override func Build() Blob -> Container() {
    .Width: Length.Percent(100), .Height: Length.Percent(100), .BackgroundColor: Color.White,
    Container{
      Position: PositionType.Absolute, Left: 10, Top: 10, Width: 80, Height: 40,
      BackgroundColor: Color.White,
      BoxShadows: []BoxShadow{
        BoxShadow{Inset: true, OffsetX: 1, OffsetY: 1, Color: Color.Black},
        BoxShadow{Inset: true, OffsetX: -1, OffsetY: -1, Color: Color.Black},
      },
    },
    Container{
      Position: PositionType.Absolute, Left: 100, Top: 10, Width: 95, Height: 40,
      FlexDirection: FlexDirection.Row,
      Container{Width: Length.Percent(24), BorderWidth: 1, BorderColor: Color.Black},
      Container{FlexGrow: 1, BorderWidth: 1, BorderColor: Color.Black},
    },
    Container{
      Position: PositionType.Absolute, Left: 100, Top: 60, FlexDirection: FlexDirection.Row,
      Container{BorderWidth: 1, BorderColor: Color.Black, Container{Width: 22.8, Height: 20}},
      Container{BorderWidth: 1, BorderColor: Color.Black, Container{Width: 30.4, Height: 20}},
    },
    Container{
      Position: PositionType.Absolute, Left: 10, Top: 60, FlexDirection: FlexDirection.Row, Gap: 3.3,
      Bevel(), Bevel(),
    },
    Container{
      Position: PositionType.Absolute, Left: 100, Top: 95, Width: 90, Height: 20, Layout: PixelEdgeArrangement(),
      Container{Width: 30, Height: 20, BorderWidth: 1, BorderColor: Color.Black},
    },
    Container{
      Position: PositionType.Absolute, Left: 10, Top: 95, Width: 32, Height: 20,
      BackgroundGradient: LinearGradient(2.0e38, Color.Black, Color.White),
    },
    Container{
      Position: PositionType.Absolute, Left: 42, Top: 95, Width: 32, Height: 20,
      BackgroundGradient: LinearGradient(2.0e38 % 360.0, Color.Black, Color.White),
    },
  }
}

class PixelEdgeArrangement : LayoutAlgorithm {
  public func Measure(context LayoutContext, available LayoutSize) LayoutSize -> available

  public func Arrange(context LayoutContext, finalSize LayoutSize) {
    context.ArrangeChild(0, ElementRect{X: 22.8, Y: 0, Width: 30, Height: 20})
  }
}

class BorderSnapCell : Cell {
  protected override func Build() Blob -> Container() {
    .Width: Length.Percent(100), .Height: Length.Percent(100), .BackgroundColor: Color.White,
    Container{
      Position: PositionType.Absolute, Left: 10, Top: 10, Width: 30, Height: 20,
      BorderWidth: 1, Padding: 1, BorderColor: Color.Black,
      BoxShadows: []BoxShadow{
        BoxShadow{Inset: true, OffsetX: 1, OffsetY: 1, Color: Color.Black},
        BoxShadow{Inset: true, OffsetX: -1, OffsetY: -1, Color: Color.Black},
      },
    },
    Container{
      Position: PositionType.Absolute, Left: 50, Top: 10, Width: 30, Height: 20,
      BorderWidth: 1, BorderColor: Color.Rgb(255, 0, 0), Overflow: Overflow.Hidden,
      Container{Width: Length.Percent(100), Height: Length.Percent(100), BackgroundColor: Color.Black},
    },
    Container{
      Position: PositionType.Absolute, Left: 90, Top: 10, Width: 30, Height: 20,
      OutlineWidth: 1, OutlineColor: Color.Black,
    },
    Container{
      Position: PositionType.Absolute, Left: 130, Top: 10, Width: 30, Height: 20,
      OutlineWidth: 1, OutlineOffset: 1, OutlineColor: Color.Black,
    },
  }
}

func PixelEdgeDevice(value float32, scale float64) int32 -> int32(Math.Round(float64(value) * scale))

func PixelEdgePartialColumns(frame WindowReadbackResult, y int32, first int32, last int32) int32 {
  var partial = 0
  for x in first ... last {
    let index = PrimitivePixelIndex(frame.Width, x, y)
    for channel in 0 ... 3 {
      let value = frame.Pixels[index + channel]
      if value != uint8(0) && value != uint8(255) {
        partial++
        break
      }
    }
  }
  return partial
}

func RunPixelEdgeSmoke() {
  let capturedError = StringWriter()
  let originalError = Console.Error
  Console.SetError(capturedError)
  var failures = 0
  let scales = []float32{1.0F, 1.25F, 1.5F, 2.0F}
  try {
    for scale in scales {
      let opened = Window{
        Title: "Goo pixel edge gate",
        Size: LayoutSize(float64(int32(200.0F * scale)) / float64(scale), float64(int32(120.0F * scale)) / float64(scale)),
        UiScale: scale, VSync: false, Decorated: false, Background: Color.White, Root: PixelEdgeCell(),
      }
      try {
        opened.Open()
        WindowReadbackTestFixture.ForceRender(opened, 0.0, 10.0)
        WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667, 10.0)
        let metrics = WindowReadbackTestFixture.Metrics(opened)
        let frame = PrimitiveReadback(opened, metrics)
        let device = metrics.DisplayScaleX * float64(scale)
        let root = opened.Tree!!
        for y in 97 ... 113 {
          for x in 12 ... 40 {
            let large = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, float64(x) * float64(scale), float64(y) * float64(scale))
            let reduced = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, float64(x + 32) * float64(scale), float64(y) * float64(scale))
            for channel in 0 ... 4 {
              Require(Math.Abs(int32(large[channel]) - int32(reduced[channel])) <= 1,
                "A large finite gradient angle differs from its reduced angle")
            }
          }
        }
        let shadow = root.Children[0].Rect
        let shadowRow = PixelEdgeDevice(shadow.Y + shadow.H / 2.0F, device)
        let shadowLeft = PixelEdgeDevice(shadow.X, device)
        let shadowRight = PixelEdgeDevice(shadow.X + shadow.W, device) - 1
        let dock = root.Children[1].Rect
        let dockRow = PixelEdgeDevice(dock.Y + dock.H / 2.0F, device)
        let dockLeft = PixelEdgeDevice(dock.X, device)
        let dockRight = PixelEdgeDevice(dock.X + dock.W, device) - 1
        let content = root.Children[2].Rect
        let contentRow = PixelEdgeDevice(content.Y + content.H / 2.0F, device)
        let contentRight = PixelEdgeDevice(content.X + content.W, device) + 2
        let bevel = root.Children[3].Rect
        let bevelRow = PixelEdgeDevice(bevel.Y, device) + PixelEdgeDevice(2.5F, device)
        let bevelLeft = PixelEdgeDevice(bevel.X, device)
        let bevelRight = PixelEdgeDevice(bevel.X + bevel.W, device) + 2
        let arranged = root.Children[4].Rect
        let arrangedRow = PixelEdgeDevice(arranged.Y + arranged.H / 2.0F, device)
        let arrangedLeft = PixelEdgeDevice(arranged.X, device)
        let arrangedRight = PixelEdgeDevice(arranged.X + arranged.W, device)
        let leftEdge = frame.Pixels[PrimitivePixelIndex(frame.Width, shadowLeft, shadowRow)]
        let rightEdge = frame.Pixels[PrimitivePixelIndex(frame.Width, shadowRight, shadowRow)]
        let outside = frame.Pixels[PrimitivePixelIndex(frame.Width, shadowLeft - 1, shadowRow)]
        let dockPartial = PixelEdgePartialColumns(frame, dockRow, dockLeft, dockRight + 1)
        let contentPartial = PixelEdgePartialColumns(frame, contentRow, dockLeft, contentRight)
        let bevelPartial = PixelEdgePartialColumns(frame, bevelRow, bevelLeft, bevelRight)
        let arrangedPartial = PixelEdgePartialColumns(frame, arrangedRow, arrangedLeft, arrangedRight)
        if leftEdge != uint8(0) || rightEdge != uint8(0) || outside != uint8(255)
          || dockPartial != 0 || contentPartial != 0 || arrangedPartial != 0
          || (bevelPartial != 0 && device == Math.Floor(device)) {
            failures++
          }
      } finally {
        if opened.IsOpen {
          opened.RequestClose()
          WindowReadbackTestFixture.ForceRender(opened, 0.0)
        }
      }

      let snapWindow = Window{
        Title: "Goo border snap gate",
        Size: LayoutSize(float64(int32(180.0F * scale)) / float64(scale), float64(int32(40.0F * scale)) / float64(scale)),
        UiScale: scale, VSync: false, Decorated: false, Background: Color.White, Root: BorderSnapCell(),
      }
      try {
        snapWindow.Open()
        WindowReadbackTestFixture.ForceRender(snapWindow, 0.0, 10.0)
        WindowReadbackTestFixture.ForceRender(snapWindow, 0.0166666666666667, 10.0)
        let metrics = WindowReadbackTestFixture.Metrics(snapWindow)
        let frame = PrimitiveReadback(snapWindow, metrics)
        let device = metrics.DisplayScaleX * float64(scale)
        let root = snapWindow.Tree!!
        let bevel = root.Children[0]
        let clip = root.Children[1]
        let outline = root.Children[2]
        let offsetOutline = root.Children[3]
        let row = PixelEdgeDevice(bevel.Rect.Y + bevel.Rect.H / 2.0F, device)
        let bevelLeft = PixelEdgeDevice(bevel.Rect.X, device)
        let bevelRight = PixelEdgeDevice(bevel.Rect.X + bevel.Rect.W, device) - 1
        let clipLeft = PixelEdgeDevice(clip.Rect.X, device)
        let clipRight = PixelEdgeDevice(clip.Rect.X + clip.Rect.W, device) - 1
        let outlineLeft = PixelEdgeDevice(outline.Rect.X, device)
        let outlineRight = PixelEdgeDevice(outline.Rect.X + outline.Rect.W, device) - 1
        let offsetLeft = PixelEdgeDevice(offsetOutline.Rect.X, device)
        let offsetRight = PixelEdgeDevice(offsetOutline.Rect.X + offsetOutline.Rect.W, device) - 1
        let border = Math.Max(1, int32(Math.Round(device, MidpointRounding.AwayFromZero)))
        let bevelInsetLeft = frame.Pixels[PrimitivePixelIndex(frame.Width, bevelLeft + border, row)]
        let bevelInsetRight = frame.Pixels[PrimitivePixelIndex(frame.Width, bevelRight - border, row)]
        let clipBorderLeft = frame.Pixels[PrimitivePixelIndex(frame.Width, clipLeft + border - 1, row)]
        let clipBorderRight = frame.Pixels[PrimitivePixelIndex(frame.Width, clipRight - border + 1, row)]
        let clipInsetLeft = frame.Pixels[PrimitivePixelIndex(frame.Width, clipLeft + border, row)]
        let clipInsetRight = frame.Pixels[PrimitivePixelIndex(frame.Width, clipRight - border, row)]
        let outlinePartial = PixelEdgePartialColumns(frame, row, outlineLeft - 3, outlineRight + 3)
        let offsetPartial = PixelEdgePartialColumns(frame, row, offsetLeft - 4, offsetRight + 4)
        Require(bevelInsetLeft == uint8(0) && bevelInsetRight == uint8(0),
          "Inset shadow line does not start at the snapped border edge at display scale " + device.ToString(CultureInfo.InvariantCulture))
        Require(clipBorderLeft == uint8(255) && clipBorderRight == uint8(255) && clipInsetLeft == uint8(0) && clipInsetRight == uint8(0),
          "Overflow clip does not start at the snapped border edge at display scale " + device.ToString(CultureInfo.InvariantCulture))
        Require(outlinePartial == 0 && offsetPartial == 0,
          "Outline rendered partial columns at display scale " + device.ToString(CultureInfo.InvariantCulture))
      } finally {
        if snapWindow.IsOpen {
          snapWindow.RequestClose()
          WindowReadbackTestFixture.ForceRender(snapWindow, 0.0)
        }
      }
    }
  } finally {
    Console.SetError(originalError)
  }
  ReadbackValidateCommonDiagnostics(capturedError.ToString())
  Require(failures == 0, "Pixel edge gate found partial coverage at integer device edges in "
    + failures.ToString() + " scale(s)")
  Console.WriteLine("pixel-edge-border-snap: scales=4 validation=0")
}
