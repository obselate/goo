package Goo.WasmSmoke

import Goo
import Goo.Wasm
import System
import System.Numerics
import System.Reflection

class SmokeApp : Cell {
  private var count int32
  private var note string = ""
  private let scrollHandle ElementHandle = ElementHandle()
  private let sampleImage ImageSourceProvider
  private let generatorEffect ShaderEffect
  private let glassEffect ShaderEffect
  private let starPath VectorPath = VectorPath.Parse(
    "M 34 4 L 42 24 L 64 26 L 47 40 L 52 62 L 34 50 L 16 62 L 21 40 L 4 26 L 26 24 Z", 68.0, 68.0)
  private let wavePath VectorPath = VectorPath.Parse("M 6 52 Q 20 8 34 34 T 62 18", 68.0, 68.0)

  public init(image ImageSourceProvider, generator ShaderEffect, glass ShaderEffect) {
    sampleImage = image
    generatorEffect = generator
    glassEffect = glass
  }

  protected override func Build() Blob -> Column{
    Width: Length.Percent(100),
    Height: Length.Percent(100),
    Padding: 20,
    Gap: 12,
    BackgroundColor: Color.Rgb(24, 31, 43),
    Row{
      Width: Length.Percent(100),
      Height: 36,
      Gap: 16,
      Text{
        Width: 136,
        Content: "Count: $count",
        FontSize: 22,
        FontWeight: 600,
        TextDecoration: TextDecoration.Underline,
        Color: Color.Rgb(236, 237, 237),
      },
      TextEntry{
        Value: note,
        Placeholder: "Type here...",
        Width: 260,
        Height: 34,
        Padding: 6,
        FontSize: 15,
        Color: Color.White,
        BackgroundColor: Color.Rgb(40, 52, 74),
        BorderRadius: 8,
        BorderWidth: 1,
        BorderColor: Color.Rgb(120, 145, 190),
        Cursor: Cursor.Text,
        OnChange: (value string) -> { note = value },
      },
      Text{
        Content: if note == "" { "Wheel + IME ready" } else { "Typed: $note" },
        FontSize: 13,
        Color: Color.Rgb(148, 163, 184),
      },
    },
    Row{
      Width: Length.Percent(100),
      Height: 48,
      Gap: 14,
      Button{
        Width: 196,
        Height: 48,
        Cursor: Cursor.Pointer,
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
        Width: 136,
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
      Height: 168,
      Gap: 16,
      Column{
        Width: 260,
        Height: 158,
        Padding: 12,
        Gap: 10,
        BorderRadius: 14,
        BackgroundColor: Color.Rgb(36, 46, 66),
        BoxShadows: []BoxShadow{
          BoxShadow(0.0, 10.0, 16.0, Color.Rgba(0, 0, 0, 220), 2.0, false),
          BoxShadow(0.0, 2.0, 8.0, Color.Rgba(96, 165, 250, 180), 0.0, true),
        },
        Row{
          Width: Length.Percent(100),
          Height: 62,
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
          Height: 62,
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
        Width: 324,
        Height: 158,
        Padding: 12,
        Gap: 8,
        Overflow: Overflow.Scroll,
        Scrollbar: Scrollbar.Always,
        BorderRadius: 16,
        BorderWidth: 2,
        BorderColor: Color.Rgb(96, 120, 165),
        BackgroundColor: Color.Rgb(32, 42, 58),
        Row{
          Width: Length.Percent(100), Height: 38, Padding: 8, BorderRadius: 8,
          BackgroundColor: Color.Rgb(220, 38, 38),
          Text{ Content: "Row 0 clipped scroll", FontSize: 14, Color: Color.White },
        },
        Row{
          Width: Length.Percent(100), Height: 38, Padding: 8, BorderRadius: 8,
          BackgroundColor: Color.Rgb(217, 119, 6),
          Text{ Content: "Row 1 clipped scroll", FontSize: 14, Color: Color.White },
        },
        Row{
          Width: Length.Percent(100), Height: 38, Padding: 8, BorderRadius: 8,
          BackgroundColor: Color.Rgb(22, 163, 74),
          Text{ Content: "Row 2 clipped scroll", FontSize: 14, Color: Color.White },
        },
        Row{
          Width: Length.Percent(100), Height: 38, Padding: 8, BorderRadius: 8,
          BackgroundColor: Color.Rgb(37, 99, 235),
          Text{ Content: "Row 3 clipped scroll", FontSize: 14, Color: Color.White },
        },
        Row{
          Width: Length.Percent(100), Height: 38, Padding: 8, BorderRadius: 8,
          BackgroundColor: Color.Rgb(147, 51, 234),
          Text{ Content: "Row 4 clipped scroll", FontSize: 14, Color: Color.White },
        },
        Row{
          Width: Length.Percent(100), Height: 38, Padding: 8, BorderRadius: 8,
          BackgroundColor: Color.Rgb(219, 39, 119),
          Text{ Content: "Row 5 clipped scroll", FontSize: 14, Color: Color.White },
        },
        Row{
          Width: Length.Percent(100), Height: 38, Padding: 8, BorderRadius: 8,
          BackgroundColor: Color.Rgb(13, 148, 136),
          Text{ Content: "Row 6 clipped scroll", FontSize: 14, Color: Color.White },
        },
        Row{
          Width: Length.Percent(100), Height: 38, Padding: 8, BorderRadius: 8,
          BackgroundColor: Color.Rgb(234, 88, 12),
          Text{ Content: "Row 7 clipped scroll", FontSize: 14, Color: Color.White },
        },
      },
    },
    Row{
      Width: Length.Percent(100),
      Height: 144,
      Gap: 14,
      Column{
        Width: 172,
        Height: 144,
        Padding: 12,
        Gap: 8,
        BorderRadius: 12,
        BackgroundColor: Color.Rgb(34, 44, 62),
        Text{ Content: "Paths + Stroke", FontSize: 13, Color: Color.Rgb(203, 213, 225) },
        Row{
          Width: Length.Percent(100),
          Height: 88,
          Gap: 10,
          Shape{
            Width: 68,
            Height: 68,
            Path: starPath,
            Fill: Paint(Color.Rgb(250, 204, 21)),
            Stroke: Stroke(Paint(Color.Rgb(234, 88, 12)), 2.5, StrokeCap.Round, StrokeJoin.Round),
          },
          Shape{
            Width: 68,
            Height: 68,
            Path: wavePath,
            Stroke: Stroke(Paint(Color.Rgb(56, 189, 248)), 4.0, StrokeCap.Round, StrokeJoin.Round,
              dashes: []float64{10.0, 6.0}),
          },
        },
      },
      Column{
        Width: 200,
        Height: 144,
        Padding: 12,
        Gap: 8,
        BorderRadius: 12,
        BackgroundColor: Color.Rgb(34, 44, 62),
        Text{ Content: "Image + COLRv1", FontSize: 13, Color: Color.Rgb(203, 213, 225) },
        Row{
          Width: Length.Percent(100),
          Height: 62,
          Gap: 14,
          Image{
            Source: sampleImage,
            Fit: ContentFit.Contain,
            Width: 56,
            Height: 56,
          },
          Text{
            Content: "A",
            FontFamily: "colr-proof",
            FontSize: 48,
            Color: Color.White,
          },
        },
        Text{
          Content: "Outlined FX",
          FontSize: 16,
          FontWeight: 700,
          Color: Color.White,
          TextStrokeWidth: 1.5,
          TextStrokeColor: Color.Rgb(56, 189, 248),
          TextShadow: TextShadow(0.0, 2.0, 5.0, Color.Rgba(0, 0, 0, 220)),
        },
      },
      Column{
        Width: 200,
        Height: 144,
        Padding: 12,
        Gap: 8,
        BorderRadius: 12,
        BackgroundColor: Color.Rgb(34, 44, 62),
        Text{ Content: "Opacity + Blend", FontSize: 13, Color: Color.Rgb(203, 213, 225) },
        Row{
          Width: Length.Percent(100),
          Height: 88,
          Gap: 12,
          Row{
            Width: 74,
            Height: 74,
            Padding: 15,
            Opacity: 0.55,
            BorderRadius: 10,
            BackgroundColor: Color.Rgb(239, 68, 68),
            Row{
              Width: 44,
              Height: 44,
              BorderRadius: 22,
              BackgroundColor: Color.Rgb(59, 130, 246),
            },
          },
          Row{
            Width: 84,
            Height: 74,
            Padding: 10,
            BorderRadius: 10,
            BackgroundColor: Color.Rgb(250, 204, 21),
            Row{
              Width: 54,
              Height: 54,
              BorderRadius: 27,
              BackgroundColor: Color.Rgb(59, 130, 246),
              BlendMode: BlendMode.Difference,
            },
          },
        },
      },
    },
    Row{
      Width: Length.Percent(100),
      Height: 52,
      Gap: 14,
      Container{
        Width: 292,
        Height: 52,
        BorderRadius: 10,
        ShaderEffect: generatorEffect,
      },
      Container{
        Width: 294,
        Height: 52,
        Position: PositionType.Relative,
        BorderRadius: 10,
        BackgroundColor: Color.Rgb(235, 45, 45),
        Container{
          Position: PositionType.Absolute,
          Left: 20,
          Top: 6,
          Width: 254,
          Height: 40,
          BorderRadius: 12,
          BackgroundColor: Color.Rgb(20, 30, 60),
          ShaderEffect: glassEffect,
        },
      },
    },
  }
}

func LoadResourceBytes(name string) []uint8 {
  using let stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name)
    ?? throw InvalidOperationException("Missing embedded resource: $name")
  let bytes = GC.AllocateUninitializedArray[uint8](Convert.ToInt32(stream.Length))
  stream.ReadExactly(bytes, 0, bytes.Length)
  return bytes
}

func Main() {
  FontSource.FromMemory("sans-serif", LoadResourceBytes("Goo.WasmSmoke.Font.ttf")).Register()
  FontSource.FromMemory("colr-proof", LoadResourceBytes("Goo.WasmSmoke.ColrFont.ttf")).Register()
  using let pngStream = Assembly.GetExecutingAssembly().GetManifestResourceStream("Goo.WasmSmoke.Sample.png")
    ?? throw InvalidOperationException("Missing embedded smoke PNG")
  let sampleImage = ImageSource.Decode(pngStream)
  let genProgram = ShaderEffectProgram.Load(Assembly.GetExecutingAssembly(), "Shaders/smoke_generator")
  let genEffect = ShaderEffect(genProgram)
  genEffect.SetParameter(0, Vector4(0.2F, 0.95F, 0.4F, 1.0F))
  genEffect.SetData(0, ShaderEffectData([]uint8{0x40, 0xF0, 0x20, 0xFF}))
  let glassProgram = ShaderEffectProgram.Load(Assembly.GetExecutingAssembly(), "Shaders/smoke_glass")
  let glassEffect = ShaderEffect(glassProgram, samplesBackdrop: true, backdropOutset: 8.0, backdropBlur: 3.0)
  glassEffect.SetParameter(0, Vector4(0.1F, 0.85F, 0.95F, 1.0F))
  if OperatingSystem.IsBrowser() { BrowserWindowHost.Configure() }
  Application.Run(Window{ Title: "Goo Wasm Smoke", Size: LayoutSize(640, 540), Root: SmokeApp(sampleImage, genEffect, glassEffect) })
}
