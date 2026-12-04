package Goo

import System
import System.Diagnostics
import System.Globalization
import System.Runtime.CompilerServices

internal class VectorRetainCell : Cell {
    internal let Asset VectorAsset
    internal let Count int32
    internal let Markers bool
    internal var Zoom float64 = 1.0

    internal init(asset VectorAsset, count int32, markers bool) {
        Asset = asset
        Count = count
        Markers = markers
    }

    override func Build() Blob {
        let content = Container{
            Width: 800, Height: 600, Position: PositionType.Absolute,
            TransformOriginX: 0, TransformOriginY: 0,
            Transform: PanelTransform{ScaleX: Markers ? 1.0 : Zoom, ScaleY: Markers ? 1.0 : Zoom},
        }
        for index in 0 ... Count {
            content.Children.Add(Container{
                Key: index.ToString(CultureInfo.InvariantCulture),
                Width: 12, Height: 12, Position: PositionType.Absolute,
                TransformOriginX: 0, TransformOriginY: 0,
                Transform: PanelTransform{
                    TranslateX: float64(index % 40) * 18.0 * (Markers ? Zoom : 1.0),
                    TranslateY: float64(index / 40) * 18.0 * (Markers ? Zoom : 1.0),
                },
                Vector{Source: Asset, Width: Percent(100), Height: Percent(100)},
            })
        }
        return Container{Width: Percent(100), Height: Percent(100), content}
    }
}

internal class VectorRetainSmoke {
    shared {
        internal func Run() {
            VerifyEncodingRetention()
            let asset = Svg.Parse("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'>"
                + "<path d='M1 10 L6 1 L11 10 Z' fill='#40c080' stroke='#ffffff' stroke-width='1'/></svg>")
            for count in []int32{1, 1000} {
                Measure(asset, count, false)
                Measure(asset, count, true)
            }
        }

        internal func VerifyNonScalingStrokeHitBounds() {
            let node = Node{
                Kind: NodeKind.Shape, Rect: Rect{X: 10.0F, Y: 10.0F, W: 100.0F, H: 100.0F}, HitTestSelf: true,
                ShapePath: PathBuilder(0.0, 0.0, 100.0, 100.0).MoveTo(20.0, 0.0).LineTo(80.0, 0.0).Build(),
                ShapeFit: ShapeFit.None, ShapeVectorEffect: VectorEffect.NonScalingStroke,
                ShapeStrokeWidth: 6, ShapeStrokeColor: Color.White, MiterLimit: 4.0, StrokeEnd: 1.0,
            }
            let builds = PathBandEncoder.BuildCount
            if !Object.ReferenceEquals(hitTopmost(node, 60.0F, 7.5F), node) {
                throw InvalidOperationException("Non-scaling stroke outside layout was not hit")
            }
            if !Object.ReferenceEquals(DiagnosticHitIndex(node).Hit(60.0F, 7.5F), node) {
                throw InvalidOperationException("Indexed non-scaling stroke outside layout was not hit")
            }
            if hitTopmost(node, 60.0F, 5.5F) != nil {
                throw InvalidOperationException("Non-scaling stroke hit exceeded its width")
            }
            if PathBandEncoder.BuildCount != builds {
                throw InvalidOperationException("Stroke hit testing encoded GPU geometry")
            }
        }

        private func VerifyEncodingRetention() {
            let paths = [3000]VectorPath
            for index in 0 ... paths.Length {
                paths[index] = PathBuilder(0.0, 0.0, 4000.0, 12.0)
                    .MoveTo(float64(index), 1.0).LineTo(float64(index), 10.0).Build()
                let _ = PathBandEncoder.EnsureEncoded(paths[index])
            }
            let first = PathBandEncoder.EnsureEncoded(paths[0])!!
            let warmBuilds = PathBandEncoder.BuildCount
            for path in paths {
                let _ = PathBandEncoder.EnsureEncoded(path)
            }
            if PathBandEncoder.BuildCount != warmBuilds {
                throw InvalidOperationException("Retained VectorPath band encoding rebuilt on warm read")
            }
            if !Object.ReferenceEquals(PathBandEncoder.EnsureEncoded(paths[0]), first) {
                throw InvalidOperationException("Retained VectorPath band encoding instance changed")
            }
        }

        internal func Measure(asset VectorAsset, count int32, markers bool) {
            let root = VectorRetainCell(asset, count, markers)
            let window = Window{
                Title: "Goo retained vector zoom", Size: LayoutSize(800, 600),
                VSync: false, Background: Color.Black, Root: root,
            }
            try {
                window.Open()
                for frame in 0 ... 10 { WindowReadbackTestFixture.ForceRender(window, 0.0) }
                let builds = PathBandEncoder.BuildCount
                let samples = [300]float64
                for frame in 0 ... samples.Length {
                    root.Zoom = 0.75 + float64(frame % 100) / 200.0
                    let start = Stopwatch.GetTimestamp()
                    root.Rebuild()
                    WindowReadbackTestFixture.ForceRender(window, 0.0)
                    samples[frame] = Milliseconds(Stopwatch.GetTimestamp() - start)
                    if PathBandEncoder.BuildCount != builds {
                        throw InvalidOperationException("Transform-only vector frame rebuilt encoded geometry")
                    }
                }
                Array.Sort(samples)
                let metrics = WindowReadbackTestFixture.Metrics(window)
                Console.WriteLine("VECTOR_RETAIN instances=" + count.ToString(CultureInfo.InvariantCulture)
                    + " markers=" + markers.ToString() + " frames=300 encode_builds=0"
                    + " p50_ms=" + Number(samples[150]) + " p95_ms=" + Number(samples[284])
                    + " framebuffer=" + metrics.FramebufferWidth.ToString() + "x" + metrics.FramebufferHeight.ToString()
                    + " scale=" + Number(metrics.DisplayScaleX) + "x" + Number(metrics.DisplayScaleY))
            } finally { window.Close() }
        }

        private func Milliseconds(ticks int64) float64 -> float64(ticks) * 1000.0 / float64(Stopwatch.Frequency)

        private func Number(value float64) string -> value.ToString("F3", CultureInfo.InvariantCulture)
    }
}
