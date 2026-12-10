package Goo.WasmSmoke

import Goo
import Goo.Wasm
import System
import System.Reflection

class SmokeApp : Cell {
  private var count int32

  protected override func Build() Blob -> Column{
    Width: Length.Percent(100),
    Height: Length.Percent(100),
    Padding: 32,
    Gap: 16,
    BackgroundColor: Color.Rgb(24, 31, 43),
    Text{
      Content: "Count: $count",
      FontSize: 28,
      FontWeight: 600,
      Color: Color.Rgb(236, 237, 237),
    },
    Button{
      Width: 200,
      Height: 48,
      BackgroundColor: if count % 2 == 0 { Color.Rgb(54, 100, 224) } else { Color.Rgb(45, 185, 125) },
      BorderRadius: 10,
      BorderWidth: 2,
      BorderColor: Color.Rgb(210, 225, 255),
      OnClick: () -> {
        count += 1
      },
      Text{
        Content: "Add one",
        FontSize: 16,
        Color: Color.White,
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
