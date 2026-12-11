package Goo.WasmSmoke

import Goo
import Goo.Wasm
import System
import System.Reflection

class SmokeApp : Cell {
  private var count int32
  private let scrollHandle ElementHandle = ElementHandle()

  protected override func Build() Blob -> Column{
    Width: Length.Percent(100),
    Height: Length.Percent(100),
    Padding: 24,
    Gap: 14,
    BackgroundColor: Color.Rgb(24, 31, 43),
    Row{
      Width: Length.Percent(100),
      Height: 36,
      Gap: 16,
      Text{
        Content: "Count: $count",
        FontSize: 22,
        FontWeight: 600,
        TextDecoration: TextDecoration.Underline,
        Color: Color.Rgb(236, 237, 237),
      },
      Row{
        Width: 160,
        Height: 1,
        BackgroundColor: Color.Rgb(120, 140, 180),
      },
    },
    Row{
      Width: Length.Percent(100),
      Height: 48,
      Gap: 16,
      Button{
        Width: 200,
        Height: 48,
        BackgroundColor: if count % 2 == 0 { Color.Rgb(54, 100, 224) } else { Color.Rgb(45, 185, 125) },
        BorderRadius: 10,
        BorderWidth: 2,
        BorderColor: Color.Rgb(210, 225, 255),
        OnClick: () -> {
          count += 1
          let _ = scrollHandle.ScrollTo(y: float64(count * 36))
        },
        Text{
          Content: "Add & scroll",
          FontSize: 16,
          Color: Color.White,
        },
      },
      Row{
        Width: 240,
        Height: 48,
        BorderRadius: 10,
        BackgroundGradient: LinearGradient(
          90.0,
          Color.Rgb(239, 68, 68),
          Color.Rgb(249, 115, 22),
          Color.Rgb(234, 179, 8),
          Color.Rgb(34, 197, 94),
          Color.Rgb(6, 182, 212),
          Color.Rgb(139, 92, 246)
        ),
      },
      Row{
        Width: 112,
        Height: 48,
        BorderRadius: 10,
        BackgroundGradient: RadialGradient(
          0.5, 0.5, 0.65,
          Color.Rgb(250, 204, 21),
          Color.Rgb(236, 72, 153),
          Color.Rgb(59, 130, 246)
        ),
      },
    },
    Row{
      Width: Length.Percent(100),
      Height: 196,
      Gap: 16,
      Column{
        Width: 260,
        Height: 182,
        Padding: 14,
        Gap: 12,
        BorderRadius: 14,
        BackgroundColor: Color.Rgb(36, 46, 66),
        BoxShadows: []BoxShadow{
          BoxShadow(0.0, 10.0, 16.0, Color.Rgba(0, 0, 0, 220), 2.0, false),
          BoxShadow(0.0, 2.0, 8.0, Color.Rgba(96, 165, 250, 180), 0.0, true),
        },
        Row{
          Width: Length.Percent(100),
          Height: 68,
          Padding: 10,
          BorderRadius: 10,
          BorderWidth: 2,
          BorderStyle: BorderStyle.Dashed,
          BorderColor: Color.Rgb(125, 211, 252),
          Text{
            Content: "Dashed + shadow",
            FontSize: 15,
            Color: Color.Rgb(226, 232, 240),
          },
        },
        Row{
          Width: Length.Percent(100),
          Height: 68,
          Padding: 10,
          BorderWidth: 3,
          BorderStyle: BorderStyle.Dotted,
          BorderColor: Color.Rgb(251, 191, 36),
          Text{
            Content: "Dotted border",
            FontSize: 15,
            Color: Color.Rgb(226, 232, 240),
          },
        },
      },
      Column{
        Handle: scrollHandle,
        Width: 316,
        Height: 182,
        Padding: 12,
        Gap: 8,
        Overflow: Overflow.Scroll,
        Scrollbar: Scrollbar.Hidden,
        BorderRadius: 12,
        BorderWidth: 2,
        BorderColor: Color.Rgb(96, 120, 165),
        BackgroundColor: Color.Rgb(32, 42, 58),
        Row{
          Width: Length.Percent(100), Height: 40, Padding: 8, BorderRadius: 8,
          BackgroundColor: Color.Rgb(220, 38, 38),
          Text{ Content: "Row 0 clipped scroll", FontSize: 14, Color: Color.White },
        },
        Row{
          Width: Length.Percent(100), Height: 40, Padding: 8, BorderRadius: 8,
          BackgroundColor: Color.Rgb(217, 119, 6),
          Text{ Content: "Row 1 clipped scroll", FontSize: 14, Color: Color.White },
        },
        Row{
          Width: Length.Percent(100), Height: 40, Padding: 8, BorderRadius: 8,
          BackgroundColor: Color.Rgb(22, 163, 74),
          Text{ Content: "Row 2 clipped scroll", FontSize: 14, Color: Color.White },
        },
        Row{
          Width: Length.Percent(100), Height: 40, Padding: 8, BorderRadius: 8,
          BackgroundColor: Color.Rgb(37, 99, 235),
          Text{ Content: "Row 3 clipped scroll", FontSize: 14, Color: Color.White },
        },
        Row{
          Width: Length.Percent(100), Height: 40, Padding: 8, BorderRadius: 8,
          BackgroundColor: Color.Rgb(147, 51, 234),
          Text{ Content: "Row 4 clipped scroll", FontSize: 14, Color: Color.White },
        },
        Row{
          Width: Length.Percent(100), Height: 40, Padding: 8, BorderRadius: 8,
          BackgroundColor: Color.Rgb(219, 39, 119),
          Text{ Content: "Row 5 clipped scroll", FontSize: 14, Color: Color.White },
        },
        Row{
          Width: Length.Percent(100), Height: 40, Padding: 8, BorderRadius: 8,
          BackgroundColor: Color.Rgb(13, 148, 136),
          Text{ Content: "Row 6 clipped scroll", FontSize: 14, Color: Color.White },
        },
        Row{
          Width: Length.Percent(100), Height: 40, Padding: 8, BorderRadius: 8,
          BackgroundColor: Color.Rgb(234, 88, 12),
          Text{ Content: "Row 7 clipped scroll", FontSize: 14, Color: Color.White },
        },
      },
    },
  }
}

func Main() {
  using let stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("Goo.WasmSmoke.Font.ttf")
    ?? throw InvalidOperationException("Missing embedded smoke font")
  let bytes = GC.AllocateUninitializedArray[uint8](Convert.ToInt32(stream.Length))
  stream.ReadExactly(bytes, 0, bytes.Length)
  FontSource.FromMemory("sans-serif", bytes).Register()
  if OperatingSystem.IsBrowser() { BrowserWindowHost.Configure() }
  Application.Run(Window{ Title: "Goo Wasm Smoke", Size: LayoutSize(640, 420), Root: SmokeApp{} })
}
