package GooSoftwareRendererFixtures

import Goo
import System
import System.Collections.Generic
import System.IO

/// Raster image fixture with natural and scaled sizes, fit modes, rounded clips, opacity and background images.
class ImagesScene : Cell {
  private let png ImageSource = loadImage("local-rgba.png")
  private let jpeg ImageSource = loadImage("local-rgb.jpg")
  private let gauge ImageSource = loadImage("drawing-a-gauge.png")

  protected override func Build() Blob -> SpecimenPanels(6, Specimens)

  private func Specimens(dark bool) List[Blob] {
    let specimens = List[Blob]()
    specimens.Add(Image{ Source: png })
    specimens.Add(Image{ Source: jpeg })
    specimens.Add(Image{ Source: png, PixelsPerUnit: 0.047 })
    specimens.Add(Image{ Source: jpeg, PixelsPerUnit: 0.071 })
    specimens.Add(Image{ Source: gauge, PixelsPerUnit: 5.3 })
    specimens.Add(Image{ Source: gauge, PixelsPerUnit: 7.9 })
    for source in []ImageSource{ gauge, jpeg } {
      for fit in Enum.GetValues[ContentFit]() {
        specimens.Add(Image{ Source: source, Fit: fit, Width: Length.Percent(92), Height: Length.Percent(40), BackgroundColor: Theme.Muted })
        specimens.Add(Image{ Source: source, Fit: fit, Width: Length.Percent(40), Height: Length.Percent(84), BackgroundColor: Theme.Muted })
      }
    }
    specimens.Add(Image{ Source: gauge, Fit: ContentFit.Cover, Width: Length.Percent(84), Height: Length.Percent(70), BorderRadius: Theme.CardRadius })
    specimens.Add(Container{ Width: Length.Percent(84), Height: Length.Percent(50), Overflow: Overflow.Hidden, BorderRadius: Theme.PillRadius,
      Image{ Source: gauge, Fit: ContentFit.Cover, Width: Length.Percent(100), Height: Length.Percent(100) } })
    specimens.Add(Image{ Source: gauge, Fit: ContentFit.Contain, Width: Length.Percent(84), Height: Length.Percent(70), Opacity: 0.5 })
    specimens.Add(Image{ Source: png, Fit: ContentFit.Fill, Width: Length.Percent(70), Height: Length.Percent(50), Opacity: 0.5 })
    for fit in Enum.GetValues[ContentFit]() {
      specimens.Add(Container{ Width: Length.Percent(84), Height: Length.Percent(70), BorderWidth: 1, BorderColor: Theme.Ink(dark),
        BackgroundImageSource: gauge, BackgroundImageFit: fit })
    }
    return specimens
  }
}

/// Decodes a fixture image copied next to the executable.
internal func loadImage(name string) ImageSource -> ImageSource.FromBytes(File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, name)))
