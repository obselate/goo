package GooAsyncReadbackSmoke

import Goo
import System
import System.IO

class SvgCorpusCell : Cell {
    private let asset SvgSource

    init(asset SvgSource) {
        this.asset = asset
    }

    protected override func Build() Blob -> Container{
        Width: Length.Percent(100), Height: Length.Percent(100),
        Svg{Source: asset, Width: Length.Percent(100), Height: Length.Percent(100)},
    }
}

class TransformedSvgCell : Cell {
    private let shifted SvgSource = SvgSource.Parse(
        "<svg width='48' height='48'><g transform='translate(0 -300)'>"
        + "<rect x='4' y='304' width='40' height='40' fill='#00c000'/></g></svg>")
    private let gradient SvgSource = SvgSource.Parse(
        "<svg width='48' height='48'><defs><linearGradient id='fill'>"
        + "<stop stop-color='#ff0000'/><stop offset='1' stop-color='#0000ff'/>"
        + "</linearGradient></defs><g transform='translate(0 -300)'>"
        + "<rect x='4' y='304' width='40' height='40' fill='url(#fill)'/></g></svg>")
    private let opacity Anim[float64]
    private let translation Anim[Point]

    init() {
        opacity = Animate(0.75)
        translation = Animate(Point{Y: 2.0})
    }

    protected override func Mounted() {
        opacity.To(1.0, Motion.Tween(TimeSpan.FromMilliseconds(300.0), Easing.EaseOut))
        translation.To(Point{}, Motion.Tween(TimeSpan.FromMilliseconds(300.0), Easing.EaseOut))
    }

    private func Icon() Blob -> Svg{Source: shifted, FlexShrink: 0}

    protected override func Build() Blob -> Row{
        Gap: 8,
        Column{Gap: 40, Icon(), Icon(), Icon(), Icon(), Icon(), Icon()},
        Column{Gap: 40, Animated: AnimatedStyle{ Opacity: opacity }, Icon(), Icon(), Icon(), Icon(), Icon(), Icon()},
        Column{Gap: 40, Animated: AnimatedStyle{ Translate: translation }, Icon(), Icon(), Icon(), Icon(), Icon(), Icon()},
        Svg{Source: gradient, Width: 48, Height: 48},
    }
}

func VerifyTransformedSvg() {
    let window = Window{
        Title: "Transformed SVG", Size: LayoutSize(216, 496),
        VSync: false, Background: Color.White, Root: TransformedSvgCell(),
    }
    try {
        window.Open()
        for sample in 0 ... 3 {
            WindowReadbackTestFixture.ForceRender(window, 0.05,
                timeoutSeconds: sample == 0 ? 10.0 : 2.0)
            let metrics = WindowReadbackTestFixture.Metrics(window)
            let frame = PrimitiveReadback(window, metrics)
            for column in 0 ... 3 {
                for row in 0 ... 6 {
                    let pixel = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics,
                        float64(24 + column * 56), float64(24 + row * 88))
                    if int32(pixel[1]) <= int32(pixel[0]) + 40 || int32(pixel[1]) <= int32(pixel[2]) + 40 {
                        throw InvalidOperationException("Transformed SVG at column $column row $row expected green dominance >40, measured "
                            + PrimitivePixelText(pixel))
                    }
                }
            }
            for y in 5 ... 43 {
                let left = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 173.0, float64(y))
                let right = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 210.0, float64(y))
                Require(left[0] > 220 && left[1] < 20 && right[2] > 220 && right[1] < 20,
                    "Transformed SVG gradient clipped at row " + y.ToString())
            }
        }
    } finally {
        if window.IsOpen {
            window.RequestClose()
            WindowReadbackTestFixture.ForceRender(window, 0.0)
        }
    }
}

class Area4b2VectorSmokeCell : Cell {
    private let lucide SvgSource = SvgSource.Parse("<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='4'><path d='M4 12 L20 12'/></svg>")
    private let layered SvgSource = SvgSource.Parse("<svg viewBox='0 0 32 32'><rect x='2' y='2' width='28' height='28' fill='currentColor' stroke='currentColor' stroke-width='6' opacity='0.5'/></svg>")
    private let symbolAsset SvgSource = SvgSource.Parse("<svg viewBox='0 0 24 24'><defs><symbol id='sq' viewBox='0 0 10 10'><rect width='10' height='10' fill='currentColor'/></symbol></defs><use href='#sq' x='2' y='2' width='20' height='20'/></svg>")
    private let gradCurrent SvgSource = SvgSource.Parse("<svg viewBox='0 0 24 24'><defs><linearGradient id='cg'><stop offset='0' stop-color='currentColor'/><stop offset='1' stop-color='currentColor'/></linearGradient></defs><rect width='24' height='24' fill='url(#cg)'/></svg>")

    protected override func Build() Blob -> Container{
        Width: 128, Height: 32, BackgroundColor: Color.White,
        Row{
            Width: 128, Height: 32,
            Svg{ Source: lucide, Width: 32, Height: 32, Color: Color.Rgb(0, 180, 0) },
            Svg{ Source: layered, Width: 32, Height: 32, Color: Color.Rgb(0, 0, 240) },
            Svg{ Source: symbolAsset, Width: 32, Height: 32, Color: Color.Rgb(220, 40, 40) },
            Svg{ Source: gradCurrent, Width: 32, Height: 32, Color: Color.Rgb(20, 160, 220) },
        },
    }
}

func VerifyArea4b2VectorRendering() {
    let window = Window{
        Title: "Area 4B-2 Vector Smoke", Size: LayoutSize(128, 32),
        VSync: false, Background: Color.White, Root: Area4b2VectorSmokeCell(),
    }
    try {
        window.Open()
        WindowReadbackTestFixture.ForceRender(window, 0.0, timeoutSeconds: 10.0)
        let metrics = WindowReadbackTestFixture.Metrics(window)
        let frame = PrimitiveReadback(window, metrics)
        let strokePx = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 16.0, 16.0)
        Require(strokePx[1] > 140 && strokePx[0] < 40 && strokePx[2] < 40, "Lucide currentColor stroke did not render green")
        let overlapPx = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 36.0, 16.0)
        let interiorPx = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 48.0, 16.0)
        Require(Math.Abs(int32(overlapPx[0]) - int32(interiorPx[0])) <= 4
            && Math.Abs(int32(overlapPx[1]) - int32(interiorPx[1])) <= 4
            && Math.Abs(int32(overlapPx[2]) - int32(interiorPx[2])) <= 4,
            "CurrentColor fill+stroke with opacity < 1 double-blended at stroke edge")
        let symPx = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 80.0, 16.0)
        Require(symPx[0] > 180 && symPx[1] < 60 && symPx[2] < 60, "Symbol/use currentColor did not render red")
        let gradPx = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, 112.0, 16.0)
        Require(gradPx[2] > 180 && gradPx[1] > 120 && gradPx[0] < 40, "Gradient stop currentColor did not render cyan")
    } finally {
        if window.IsOpen {
            window.RequestClose()
            WindowReadbackTestFixture.ForceRender(window, 0.0)
        }
    }
}

func RunSvgCorpusSmoke() {
    let packagedBaseline = Path.Combine(AppContext.BaseDirectory, "Assets", "SvgCorpus")
    let baseline = Directory.Exists(packagedBaseline)
        ? packagedBaseline
        : Path.GetFullPath("tests/Goo.AsyncReadbackSmoke/Assets/SvgCorpus")
    Require(Directory.Exists(baseline), "SVG corpus baseline directory is missing: " + baseline)
    VerifyTransformedSvg()
    VerifyArea4b2VectorRendering()

    for name in []string{"s13-representative.svg", "s13-animated.svg", "s13-morph.svg"} {
        let asset = SvgSource.Load(Path.Combine(AppContext.BaseDirectory, "SvgCorpus", name))
        let originalPathHash = name == "s13-morph.svg" ? asset.Asset.PathForNode(1).GetHashCode() : 0
        let window = Window{
            Title: "Goo SVG corpus", Size: LayoutSize(256, 256),
            VSync: false, Background: Color.White, Root: SvgCorpusCell(asset),
        }
        try {
            window.Open()
            WindowReadbackTestFixture.ForceRender(window, 0.0, timeoutSeconds: 10.0)
            for sample in 0 ... 4 {
                WindowReadbackTestFixture.ForceRender(window, if sample == 0 { 0.0 } else { 0.25 })
                let metrics = WindowReadbackTestFixture.Metrics(window)
                let frame = PrimitiveReadback(window, metrics)
                let file = name + "." + sample.ToString() + ".png"
                let pixels = frame.Pixels
                using let expected = RasterImageDecoder.DecodeIconPng(File.ReadAllBytes(Path.Combine(baseline, file)))
                var mismatch = uint32(expected.Width) != frame.Width || uint32(expected.Height) != frame.Height
                let exact = !window.IsSoftwareForTest() && window.RenderingDevice.Kind == RenderingDeviceKind.Cpu
                var coverageDifferences = 0
                if !mismatch {
                    for index in 0 ... pixels.Length / 4 {
                        var difference = 0
                        for channel in 0 ... 4 {
                            let offset = index * 4 + channel
                            difference = Math.Max(difference, Math.Abs(int32(expected.Pixels[offset]) - int32(pixels[offset])))
                        }
                        if difference > (if exact { 1 } else { 16 }) {
                            mismatch = true
                            break
                        }
                        if difference > 2 { coverageDifferences++ }
                    }
                    if coverageDifferences > 2 { mismatch = true }
                }
                if mismatch {
                    let output = Path.GetFullPath("artifacts/reports/svg-corpus")
                    Directory.CreateDirectory(output)
                    using let image = ImageSource.Transfer(int32(frame.Width), int32(frame.Height), pixels, () -> {})
                    File.WriteAllBytes(Path.Combine(output, file), image.EncodePng())
                    throw InvalidOperationException("SVG corpus mismatch for " + file + " (saved to " + output + ")")
                }
            }
            if name == "s13-morph.svg" {
                Require(asset.Asset.PathForNode(1).GetHashCode() == originalPathHash,
                    "SVG playback changed the reusable asset path")
            }
        } finally {
            if window.IsOpen {
                window.RequestClose()
                WindowReadbackTestFixture.ForceRender(window, 0.0)
            }
        }
    }
    Console.WriteLine("svg-corpus-smoke: assets=3 samples=12 morph-stable=1")
}
