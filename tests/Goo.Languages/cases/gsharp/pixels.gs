package GooCases

import Goo
import System
import System.Linq

// Colors of single points in drawings that need more than a plain box.
shared class Pixels {
    private let Red Color = Color.Rgb(255, 0, 0)
    private let Blue Color = Color.Rgb(0, 0, 255)

    private func Boxed(change Action[Container], points ...int32) string -> Colors(() -> {
        let box = Container{ Position: PositionType.Absolute, Left: 20, Top: 20, Width: 60, Height: 60 }
        change(box)
        return box
    }, points)

    private func Drawn(draw Action[Painter], points ...int32) string -> Colors(() -> Shape((painter, _) -> draw(painter)){ Width = 100, Height = 100 }, points)

    private func Line(p Painter, x1 float64, y1 float64, x2 float64, y2 float64, stroke Stroke) {
        p.Stroke = stroke
        p.Line(x1, y1, x2, y2)
        p.Stroke = nil
    }

    // The number of dark points on a line of the picture.
    private func Dark(build Func[Blob], fromX int32, toX int32, y int32) int32 {
        let picture = Show(() -> Container{ BackgroundColor: Color.White, AlignItems: AlignItems.Start, build() }, 200, 200).Capture()
        return Enumerable.Range(fromX, toX - fromX).Count(x -> Convert.ToInt32(Pixel(picture, x, y)[..2], 16) < 128)
    }

    // The buttons that a click at each point reaches.
    private func Hits(build Func[Action, Blob], points ...int32) string {
        var hits = 0
        let host = Show(() -> Container{ Width: 400, Height: 300, AlignItems: AlignItems.Start, build(() -> hits++) })
        return string.Join(" ", points.Chunk(2).Select(p -> {
            let before = hits
            Click(host, p[0], p[1])
            return hits > before ? "hit" : "miss"
        }))
    }

    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("dashed-line", () -> Drawn(p -> {
            Line(p, 10, 20, 90, 20, Stroke(Red, 10, dashes: []float64{ 20, 10 }))
            Line(p, 10, 50, 90, 50, Stroke(Red, 10, StrokeCap.Round, dashes: []float64{ 10, 20 }))
            Line(p, 10, 80, 90, 80, Stroke(Red, 10, StrokeCap.Square, dashes: []float64{ 10, 20 }, dashOffset: 10))
        },
            20, 20, 35, 20, 50, 20, 15, 50, 23, 50, 30, 50, 6, 50, 15, 80, 30, 80, 50, 80, 65, 80)),
        ("dashed-line-with-odd-and-empty-parts", () -> Join(Drawn(p -> {
            Line(p, 0, 20, 100, 20, Stroke(Red, 10, dashes: []float64{ 10 }))
            Line(p, 0, 50, 100, 50, Stroke(Red, 10, dashes: []float64{ 10, 20, 30 }))
            Line(p, 0, 80, 100, 80, Stroke(Red, 10, StrokeCap.Round, dashes: []float64{ 0, 20 }))
        }, 5, 20, 15, 20, 25, 20, 5, 50, 20, 50, 45, 50, 65, 50, 80, 50, 1, 80, 10, 80, 20, 80), Error(() -> Stroke(Red, 1, dashes: []float64{ -1 })), Error(() -> Stroke(Red, 1, dashes: []float64{ float64.NaN })))),
        ("dashed-curve", () -> {
            let count = (dashes ...float64) -> Dark(() -> Shape((p, _) -> {
                p.Stroke = Stroke(Color.Black, 10, dashes: dashes)
                p.Circle(100, 100, 80)
            }){ Width = 200, Height = 200 }, 0, 200, 22)
            return Join(count(1000) > count(5, 5), count(5, 5) > 0)
        }),
        ("corners-of-a-line", () -> {
            let corner = (join StrokeJoin, limit float64 = 4) -> Drawn(p -> {
                p.Stroke = Stroke(Red, 16, StrokeCap.Butt, join, limit)
                p.Path(VectorPath.Parse("M20 80L50 20L80 80"))
            }, 50, 8, 50, 13, 50, 20)
            return Join(corner(StrokeJoin.Miter), corner(StrokeJoin.Miter, 1), corner(StrokeJoin.Round), corner(StrokeJoin.Bevel))
        }),
        ("line-with-a-fixed-width", () -> Drawn(p -> {
            using let _ = p.Transform(Transform.Scaling(4, 4))
            Line(p, 2, 5, 20, 5, Stroke(Red, 4, vectorEffect: VectorEffect.NonScalingStroke))
            Line(p, 2, 15, 20, 15, Stroke(Red, 4))
        }, 40, 20, 40, 25, 40, 60, 40, 66)),
        ("closed-and-open-curves", () -> Drawn(p -> {
            p.Fill = Red
            p.Stroke = Stroke(Blue, 6)
            p.Path(VectorPath.Parse("M20 20C20 60 80 60 80 20Z M20 80Q50 40 80 80"))
        }, 50, 40, 50, 20, 50, 60, 50, 75, 50, 90)),
        ("click-on-a-drawing", () -> Hits(click -> Shape((p, _) -> {
            p.Fill = Red
            p.Circle(50, 50, 40)
        }){ Width = 100, Height = 100, OnClick = click }, 50, 50, 2, 2, 98, 50, 85, 50)),
        ("click-on-a-moved-and-cut-drawing", () -> Hits(click -> Shape((p, _) -> {
            p.Fill = Red
            {
                using let _ = p.Transform(Transform.Translation(50, 0))
                p.Rect(0, 0, 20, 20)
            }
            {
                using let _ = p.Clip(ElementRect(0, 50, 20, 20))
                p.Rect(0, 40, 100, 60)
            }
            Line(p, 50, 90, 90, 90, Stroke(Red, 8))
            p.Ellipse(Point(80, 60), 15, 10)
        }){ Width = 100, Height = 100, OnClick = click }, 60, 10, 10, 10, 10, 60, 10, 45, 50, 60, 70, 92, 70, 80, 80, 60, 66, 51)),
        ("click-on-a-ready-made-shape", () -> Hits(click -> Container{ AlignItems: AlignItems.Start, Container{ Width: 40, Height: 40 }, Container{ Height: 10 }, Shape(VectorPath.Parse("M0 0L100 0L0 100Z")){ Width = 60, Height = 60, Fill = Red, OnClick = click, Stroke = Stroke(Blue, 4) } }, 10, 60, 55, 105, 32, 82)),
        ("click-in-a-cut-out", () -> Hits(click -> Container{ Width: 100, Height: 100, OnClick: click, ClipPath: VectorPath.Parse("M50 0L100 100L0 100Z"), BackgroundColor: Red }, 50, 60, 5, 5, 95, 5, 95, 98)),
        ("click-in-round-corners", () -> Hits(click -> Container{ Width: 100, Height: 100, BorderRadius: 50, Overflow: Overflow.Hidden, Container{ Width: 100, Height: 100, OnClick: click, BackgroundColor: Red } }, 50, 50, 3, 3, 97, 97, 50, 2)),
        ("click-under-many-boxes", () -> {
            var hits = ""
            let host = Show(() -> Container(){ ...Enumerable.Range(0, 60).Select(i -> Container{ Position: PositionType.Absolute, Left: i * 5, Top: i * 3, Width: 40, Height: 40, Transform: Transform.Rotation(i * 6), OnClick: () -> hits += "$i " }) })
            Click(host, 20, 20)
            Click(host, 200, 130)
            Click(host, 390, 10)
            Click(host, 315, 197)
            return hits
        }),
        ("dotted-border-with-round-corners", () -> {
            let count = (style BorderStyle, radius float64) -> Dark(() -> Container{ Width: 150, Height: 100, BorderWidth: 8, BorderColor: Color.Black, BorderStyle: style, BorderRadius: radius }, 0, 150, 4)
            return Join(count(BorderStyle.Solid, 0), count(BorderStyle.Dotted, 0) is > 50 and < 110, count(BorderStyle.Dashed, 0) is > 70 and < 130, count(BorderStyle.Solid, 40) is > 95 and < 115, count(BorderStyle.Dotted, 40) is > 20 and < 70, count(BorderStyle.Dashed, 40) is > 30 and < 80)
        }),
        ("different-corners", () -> Boxed(box -> {
            box.BackgroundColor = Red
            box.BorderTopLeftRadius = 30
            box.BorderBottomRightRadius = 30
            box.BorderWidth = 4
            box.BorderColor = Blue
        }, 22, 22, 78, 22, 22, 78, 78, 78, 50, 50, 50, 21, 30, 30)),
        ("shadow-with-different-corners", () -> Join(Boxed(box -> {
            box.BackgroundColor = Color.White
            box.BorderTopLeftRadius = 30
            box.BoxShadows = []BoxShadow{ BoxShadow(0, 0, 0, Red, 10) }
        }, 12, 12, 88, 12, 50, 12, 50, 50, 5, 50), Boxed(box -> {
            box.BorderRadius = 30
            box.BoxShadows = []BoxShadow{ BoxShadow(0, 0, 0, Red, 10, true) }
        }, 25, 50, 50, 50, 21, 21))),
        ("shadow-of-a-drawing", () -> Colors(() -> Shape(VectorPath.Parse("M0 0L100 0L0 100Z")){ Margin = 30, Width = 40, Height = 40, Fill = Red, BoxShadows = []BoxShadow{ BoxShadow(20, 20, 0, Blue) } }, 35, 35, 65, 65, 55, 55, 85, 85)),
        ("shadow-of-a-turned-box", () -> Boxed(box -> {
            box.BackgroundColor = Red
            box.Transform = Transform.Rotation(45)
            box.BoxShadows = []BoxShadow{ BoxShadow(20, 0, 0, Blue) }
        }, 50, 50, 50, 10, 60, 94, 22, 22)),
        ("outline-with-a-gap", () -> Join(Boxed(box -> {
            box.BackgroundColor = Red
            box.OutlineWidth = 4
            box.OutlineOffset = 6
            box.OutlineColor = Blue
            box.BorderRadius = 10
        }, 50, 12, 50, 17, 50, 22, 11, 11), Boxed(box -> {
            box.BackgroundColor = Red
            box.OutlineWidth = 4
            box.OutlineOffset = -10
            box.OutlineColor = Blue
        }, 50, 21, 50, 28, 50, 40))),
        ("group-that-is-half-seen", () -> Colors(() -> Container{ Width: 100, Height: 100, Opacity: 0.5, BorderRadius: 20, Overflow: Overflow.Hidden, Container{ Width: 60, Height: 60, BackgroundColor: Red }, Container{ Position: PositionType.Absolute, Left: 30, Top: 30, Width: 60, Height: 60, BackgroundColor: Blue } }, 20, 20, 45, 45, 80, 80, 95, 95, 1, 1)),
        ("group-in-a-group", () -> Colors(() -> Container{ Width: 100, Opacity: 0.5, Container{ FlexDirection: FlexDirection.Row, Opacity: 0.5, Container{ Width: 50, Height: 50, BackgroundColor: Red }, Container{ Width: 50, Height: 50, MarginStart: -25, BackgroundColor: Blue } }, Container{ Height: 50, BackgroundColor: Red } }, 10, 10, 40, 10, 10, 60)),
        ("scrolled-picture", () -> {
            let area = ElementHandle{}
            let host = Show(() -> Container{ Handle: area, Width: 100, Height: 100, Overflow: Overflow.Scroll, Scrollbar: Scrollbar.Hidden, ...Enumerable.Range(0, 20).Select(i -> Container{ Height: 50, FlexShrink: 0, BackgroundColor: i % 2 == 0 ? Red : Blue }) }, 100, 100)
            var log = Pixel(host.Capture(), 50, 25)
            for y in []int32{ 50, 75, 110, 0 } {
                area.JumpTo(nil, y)
                host.RenderFrame()
                let picture = host.Capture()
                log += " " + Pixel(picture, 50, 5) + Pixel(picture, 50, 95)
            }
            return log
        }),
        ("scrollbars-on-both-sides", () -> {
            let host = Show(() -> Container{ Width: 100, Height: 100, Overflow: Overflow.Scroll, Scrollbar: Scrollbar(Scrollbar.Always){ Thickness = 10, ThumbColor = Red, TrackColor = Blue }, Container{ Width: 500, Height: 500, FlexShrink: 0, BackgroundColor: Color.White } }, 100, 100)
            let picture = host.Capture()
            return Join(Pixel(picture, 95, 10), Pixel(picture, 95, 80), Pixel(picture, 10, 95), Pixel(picture, 80, 95), Pixel(picture, 50, 50))
        }),
        ("picture-made-small-and-large", () -> {
            let halves = [64 * 64 * 4]uint8
            for var i = 0; i < halves.Length; i += 4 {
                let red = i / 4 % 64 < 32
                halves[i] = red ? 255 : 0
                halves[i + 2] = red ? 0 : 255
                halves[i + 3] = 255
            }
            using let source = ImageSource(64, 64, halves)
            return Colors(() -> Row{ AlignItems: AlignItems.Start, Image(source){ Width = 8, Height = 8 }, Image(source){ Width = 200, Height = 200, Fit = ContentFit.Fill }, Image(source){ Width = 50, Height = 50, Transform = Transform.Rotation(180) } }, 1, 4, 6, 4, 30, 100, 180, 100, 215, 25, 250, 25)
        }),
        ("picture-with-round-corners", () -> Colors(() -> Image(Fill(Red)){ Width = 100, Height = 100, BorderRadius = 50, Fit = ContentFit.Fill }, 50, 50, 3, 3, 97, 97)),
        ("many-parts-that-overlap", () -> {
            let host = Show(() -> Container{ BackgroundColor: Color.White, ...Enumerable.Range(0, 100).Select(i -> Container{ Position: PositionType.Absolute, Left: i, Top: i, Width: 100, Height: 100, BackgroundColor: Color.Rgb(i * 2, 0, 255 - i * 2), Opacity: i % 3 == 0 ? 0.5 : 1 }) })
            let picture = host.Capture()
            return Join(Pixel(picture, 5, 5), Pixel(picture, 150, 150), Pixel(picture, 198, 198), Pixel(picture, 100, 50))
        }),
        ("picture-after-small-changes", () -> {
            let step = State[int32](0)
            let host = Show(() -> Container{ BackgroundColor: Color.White, Container{ Position: PositionType.Absolute, Left: 10 + step.Value * 20, Top: 10, Width: 10, Height: 10, BackgroundColor: Red } }, 100, 100)
            var log = ""
            for i in 0 ... 4 {
                step.Value = i
                host.RenderFrame()
                let picture = host.Capture()
                log += string.Concat(Enumerable.Range(0, 4).Select(at -> Pixel(picture, 15 + at * 20, 15) == "ff0000" ? "x" : "-")) + " "
            }
            return log
        }),
        ("text-shadow-and-outline", () -> {
            let count = (change Action[Text], color string) -> {
                let picture = Show(() -> {
                    let text = Text("M"){ FontFamily = "Test", FontSize = 80, FontWeight = 900, Color = Color.Black }
                    change(text)
                    return Container{ BackgroundColor: Color.White, AlignItems: AlignItems.Start, text }
                }, 150, 120).Capture()
                var found = 0
                for i in 0 ... 150 * 120 { if Pixel(picture, i % 150, i / 150) == color { found++ } }
                return found
            }
            return Join(count(t -> t.TextShadows = []TextShadow{ TextShadow(20, 0, 0, Red) }, "ff0000") > 200, count(t -> {
                t.TextStrokeWidth = 4
                t.TextStrokeColor = Blue
            }, "0000ff") > 200, count(t -> t.Color = Color.Transparent, "ffffff"))
        }),
        ("shader-options", () -> {
            let shader = Shader("Internal.backdrop_blur", typeof(Container).Assembly){ BackdropBlur = 4, BackdropOutset = 2, Playing = true }
            let on = Join(shader.SamplesBackdrop, shader.BackdropBlur, shader.BackdropOutset, shader.Playing)
            shader.Elapsed = TimeSpan.FromSeconds(3)
            shader.Playing = false
            let locked = Error(() -> shader.SamplesBackdrop = false)
            shader.BackdropBlur, shader.BackdropOutset = 0, 0
            shader.SamplesBackdrop = false
            return Join(on, locked, shader.Elapsed >= TimeSpan.FromSeconds(3), shader.Playing, shader.SamplesBackdrop, shader.BackdropBlur, Error(() -> shader.BackdropBlur = -1), Error(() -> shader.BackdropOutset = float64.NaN), Error(() -> shader.Elapsed = TimeSpan.FromSeconds(-1)), Error(() -> Shader("none", typeof(Container).Assembly)), Error(() -> Shader.FromBytes([]uint8{})))
        })
    }
}
