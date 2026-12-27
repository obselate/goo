package GooCases

import Goo
import System
import System.Collections.Generic
import System.Linq
import System.Threading

shared class Painting {
    private let Red Color = Color.Rgb(255, 0, 0)
    private let Green Color = Color.Rgb(0, 255, 0)
    private let Blue Color = Color.Rgb(0, 0, 255)

    // The colors at points of a drawing of 100 by 100 units.
    private func Drawn(draw Action[Painter], points ...int32) string -> Colors(() -> Shape((painter, _) -> draw(painter)){ Width = 100, Height = 100 }, points)

    private func Drawn(change Action[Shape], points ...int32) string -> Colors(() -> {
        let shape = Shape{ Width: 100, Height: 100 }
        change(shape)
        return shape
    }, points)

    // The colors at points of a box of 60 units at 20, 20.
    private func Boxed(change Action[Container], points ...int32) string -> Colors(() -> {
        let box = Container{ Position: PositionType.Absolute, Left: 20, Top: 20, Width: 60, Height: 60 }
        change(box)
        return box
    }, points)

    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("shape-fill-and-stroke", () -> Drawn((shape Shape) -> {
            shape.Path = VectorPath.Rect(10, 10)
            shape.Fill = Red
            shape.Stroke = Stroke(Blue, 10)
            shape.Fit = ContentFit.Fill
        }, 50, 50, 5, 50, 50, 95, 15, 50)),
        ("shape-without-paint", () -> Drawn((shape Shape) -> shape.Path = VectorPath.Circle(), 50, 50)),
        ("shape-fit", () -> string.Join(" | ", []ContentFit{ ContentFit.Fill, ContentFit.Contain, ContentFit.Cover }.Select(fit -> Drawn((shape Shape) -> {
            shape.Path = VectorPath.Rect(40, 20)
            shape.Fill = Red
            shape.Fit = fit
        }, 50, 50, 50, 5, 5, 50)))),
        ("shape-corners", () -> Drawn((shape Shape) -> {
            shape.Path = VectorPath.Rect()
            shape.Fill = Red
            shape.Fit = ContentFit.Fill
            shape.CornerRadius = 40
        }, 3, 3, 50, 50)),
        ("shape-fill-rule", () -> {
            let hole = (rule FillRule) -> Drawn((shape Shape) -> {
                shape.Path = VectorPath.Parse("M0 0 H100 V100 H0 Z M30 30 H70 V70 H30 Z")
                shape.Fill = Red
                shape.FillRule = rule
            }, 50, 50, 10, 10)
            return Join(hole(FillRule.EvenOdd), hole(FillRule.NonZero))
        }),
        ("shape-part-of-the-stroke", () -> Drawn((shape Shape) -> {
            shape.Path = VectorPath.Parse("M0 50 H100", 100, 100)
            shape.Stroke = Stroke(Red, 10)
            shape.StrokeStart = 0.25
            shape.StrokeEnd = 0.75
        }, 10, 50, 50, 50, 90, 50)),
        ("shape-stroke-under-a-transform", () -> {
            let line = (effect VectorEffect) -> Drawn((shape Shape) -> {
                shape.Path = VectorPath.Parse("M20 50 H80", 100, 100)
                shape.Stroke = Stroke(Red, 10, vectorEffect: effect)
                shape.Transform = Transform.Scaling(2)
            }, 50, 50, 50, 42, 50, 58)
            return Join(line(VectorEffect.None), line(VectorEffect.NonScalingStroke))
        }),
        ("ready-made-shapes", () -> string.Join(" ", []Func[Shape]{
            Shape.Circle, () -> Shape.Rect(), Shape.Capsule, () -> Shape.Ring(), () -> Shape.Pie(0, 90), () -> Shape.Polygon(6), () -> Shape.Star(5), Shape.Triangle, () -> Shape.Arrow(), () -> Shape.FromPath("M0 0 H10 V10 H0 Z"), () -> Shape.FromPath("M0 0 H10 V10 H0 Z", 20, 20)
        }.Select(make -> Colors(() -> {
            let shape = make()
            shape.Width = 100
            shape.Height = 100
            shape.Fill = Red
            return shape
        }, 50, 50, 5, 5, 72, 58).Replace("ff0000", "x").Replace("ffffff", ".").Replace(" ", "")))),
        ("ready-made-lines", () -> string.Join(" ", []Func[Shape]{ () -> Shape.Line(Point(0, 0), Point(10, 10)), () -> Shape.Line(Point(0, 5), Point(10, 5)), () -> Shape.Arc(0, 180) }.Select(make -> Colors(() -> {
            let shape = make()
            shape.Width = 100
            shape.Height = 100
            shape.Stroke = Stroke(Red, 10)
            return shape
        }, 50, 47, 20, 20, 50, 95).Replace("ff0000", "x").Replace("ffffff", ".").Replace(" ", "")))),
        ("draw-members", () -> Colors(() -> Shape((painter, size) -> painter.Rect(0, 0, size.Width / 2, size.Height)){ Width = 100, Height = 100, Fill = Red }, 25, 50, 75, 50)),
        ("draw-in-the-padding", () -> Colors(() -> Shape((painter, size) -> {
            painter.Fill = Red
            painter.Rect(0, 0, size.Width, size.Height)
        }){ Width = 100, Height = 100, Padding = 20 }, 10, 10, 25, 25, 90, 50)),
        ("draw-shapes", () -> string.Join(" ", []Action[Painter]{
            p -> p.Rect(10, 10, 80, 80), p -> p.Rect(ElementRect(10, 10, 80, 80), 40), p -> p.Circle(50, 50, 40), p -> p.Circle(Point(50, 50), 40), p -> p.Ellipse(Point(50, 50), 45, 10), p -> p.Capsule(0, 40, 100, 20),
            p -> p.Ring(Point(50, 50), 45, 20), p -> p.Pie(Point(50, 50), 45, 0, 90), p -> p.Polygon(Point(50, 50), 45, 4), p -> p.Star(Point(50, 50), 45, 10, 4), p -> p.Triangle(Point(0, 0), Point(100, 0), Point(0, 100)),
            p -> p.Path(VectorPath.Rect(50, 50)), p -> p.Path(VectorPath.Rect(), ElementRect(40, 40, 60, 60)), p -> p.FillRects([]ElementRect{ ElementRect(0, 0, 20, 20), ElementRect(80, 80, 20, 20) }, Red), p -> p.FillCircles([]Point{ Point(50, 50) }, 10, Red)
        }.Select(draw -> Drawn((p Painter) -> {
            p.Fill = Red
            draw(p)
        }, 50, 50, 15, 15, 50, 85, 85, 85).Replace("ff0000", "x").Replace("ffffff", ".").Replace(" ", "")))),
        ("draw-lines", () -> string.Join(" ", []Action[Painter]{
            p -> p.Line(0, 50, 100, 50), p -> p.Line(Point(0, 0), Point(100, 100)), p -> p.Polyline([]Point{ Point(0, 50), Point(100, 50), Point(100, 85) }), p -> p.Polyline([]Point{ Point(0, 0), Point(100, 0), Point(100, 100) }, closed: true), p -> p.LineSmooth([]Point{ Point(0, 50), Point(50, 50), Point(100, 50) }),
            p -> p.Bezier(Point(0, 50), Point(30, 50), Point(60, 50), Point(100, 50)), p -> p.Quadratic(Point(0, 50), Point(50, 50), Point(100, 50)), p -> p.Arc(Point(50, 50), 35, 0, 180), p -> p.Arrow(Point(0, 50), Point(100, 50)),
            p -> {
                p.MoveTo(0, 50)
                p.LineTo(100, 50)
                p.LineTo(100, 85)
                p.LineTo(0, 85)
                p.ClosePath()
            }, p -> {
                p.MoveTo(Point(0, 50))
                p.CubicTo(30, 50, 60, 50, 100, 50)
            }, p -> {
                p.MoveTo(0, 50)
                p.QuadraticTo(50, 50, 100, 50)
            }, p -> {
                p.MoveTo(15, 50)
                p.ArcTo(35, 35, 0, false, false, 85, 50)
            }
        }.Select(draw -> Drawn((p Painter) -> {
            p.Stroke = Stroke(Red, 10)
            draw(p)
        }, 50, 50, 15, 15, 50, 85, 85, 85).Replace("ff0000", "x").Replace("ffffff", ".").Replace(" ", "")))),
        ("draw-marks", () -> string.Join(" ", []Action[Painter]{ p -> p.Cross(ElementRect(0, 0, 100, 100)), p -> p.Tick(ElementRect(0, 0, 100, 100)) }.Select(draw -> Drawn((p Painter) -> {
            p.Stroke = Stroke(Red, 10)
            draw(p)
        }, 50, 50, 25, 25, 75, 25, 42, 74).Replace("ff0000", "x").Replace("ffffff", ".").Replace(" ", "")))),
        ("draw-without-paint", () -> Drawn((p Painter) -> p.Rect(0, 0, 100, 100), 50, 50)),
        ("draw-clip", () -> Drawn((p Painter) -> {
            p.Fill = Red
            {
                using let _ = p.Clip(ElementRect(0, 0, 50, 50))
                p.Rect(0, 0, 100, 100)
            }
            p.Fill = Blue
            {
                using let _ = p.Clip(VectorPath.Rect(50, 50))
                p.Rect(0, 0, 20, 20)
            }
            p.Rect(90, 90, 10, 10)
        }, 10, 10, 40, 40, 60, 60, 95, 95)),
        ("draw-transform", () -> Drawn((p Painter) -> {
            p.Fill = Red
            {
                using let _ = p.Transform(Transform.Translation(50, 0))
                p.Rect(0, 0, 20, 20)
            }
            {
                using let _ = p.Transform(Transform.Scaling(2), Point(50, 50))
                p.Rect(40, 40, 20, 20)
            }
            {
                using let _ = p.Transform(Transform.Rotation(90), Point(50, 50))
                p.Rect(0, 0, 10, 10)
            }
            p.Rect(0, 90, 10, 10)
        }, 60, 10, 32, 32, 95, 5, 5, 95, 5, 5)),
        ("draw-opacity", () -> Drawn((p Painter) -> {
            p.Fill = Color.Black
            p.Opacity = 0.5
            p.Rect(0, 0, 100, 100)
        }, 50, 50) is "808080" or "7f7f7f" ? "half" : "wrong"),
        ("draw-text-and-pictures", () -> {
            var size = default(LayoutSize)
            let colors = Drawn((p Painter) -> {
                size = p.MeasureText("wide", Style{ FontFamily: "Test", FontSize: 20 })
                p.Image(Fill(Red), ElementRect(50, 50, 50, 50))
                p.Text("█", Point(0, 0), Style{ FontFamily: "Test", FontSize: 20 })
            }, 75, 75, 25, 75)
            return Join(size.Width > 30, size.Height > 15, colors)
        }),
        ("draw-bad-numbers", () -> {
            var errors = ""
            let color = Drawn((p Painter) -> {
                p.Fill = Red
                errors = Join(Error(() -> p.Circle(50, 50, -50)), Error(() -> p.Rect(0, 0, 0, 5)), Error(() -> p.Rect(50, 50, -50, -50)), Error(() -> p.Rect(0, 0, float64.NaN, 1)), Error(() -> p.Rect(0, 0, 9, 9, -1)))
            }, 25, 25)
            return Join(errors, color)
        }),
        ("draw-only-when-needed", () -> {
            var draws = 0
            let draw Action[Painter, LayoutSize] = (_, _) -> draws++
            let color = State[Color](Red)
            let host = Show(() -> Container(Shape(draw){ Width = 10, Height = 10 }, Cell.Scope(() -> Container{ Width: 10, Height: 10, BackgroundColor: color.Value })))
            host.Capture()
            let first = draws
            color.Value = Blue
            host.RenderFrame()
            host.Capture()
            return Join(first, draws)
        }),
        ("border-sides", () -> Boxed(box -> {
            box.BorderWidth = 10
            box.BorderColor = Edges[Color](Red, Green, Blue, Color.Black)
        }, 50, 25, 75, 50, 50, 75, 25, 50, 50, 50)),
        ("border-start-and-end", () -> Boxed(box -> {
            box.BorderStartWidth = 10
            box.BorderStartColor = Red
            box.BorderEndWidth = 10
            box.BorderEndColor = Blue
            box.Direction = Direction.RightToLeft
        }, 25, 50, 75, 50, 50, 25)),
        ("border-dashes", () -> Boxed(box -> {
            box.BorderWidth = 10
            box.BorderColor = Red
            box.BorderStyle = BorderStyle.Dashed
        }, 50, 50).Length == 6 && Boxed(box -> {
            box.BorderWidth = 10
            box.BorderColor = Red
            box.BorderStyle = BorderStyle.Dashed
        }, Enumerable.Range(20, 60).SelectMany(x -> []int32{ x, 25 }).ToArray()).Contains("ffffff") ? "gaps" : "solid"),
        ("border-hides-the-content-below", () -> Boxed(box -> {
            box.BackgroundColor = Red
            box.BorderWidth = 10
            box.BorderColor = Blue
            box.BorderRadius = 30
        }, 22, 22, 25, 50, 50, 50)),
        ("outline", () -> Boxed(box -> {
            box.OutlineWidth = 4
            box.OutlineColor = Red
            box.OutlineOffset = 5
        }, 13, 50, 18, 50, 25, 50)),
        ("shadow", () -> Boxed(box -> {
            box.BackgroundColor = Red
            box.BoxShadow = BoxShadow(10, 0, 0, Blue, 2)
        }, 50, 50, 85, 50, 95, 50, 85, 19)),
        ("shadow-inside", () -> Boxed(box -> {
            box.BackgroundColor = Red
            box.BoxShadow = BoxShadow(10, 0, 0, Blue, inset: true)
        }, 25, 50, 50, 50, 15, 50)),
        ("shadows-in-order", () -> Boxed(box -> box.BoxShadows = []BoxShadow{ BoxShadow(60, 0, 0, Red), BoxShadow(70, 0, 0, Blue) }, 85, 50, 145, 50)),
        ("gradient-direction", () -> string.Join(" ", []int32{ 0, 90, 180, 270 }.Select(angle -> Boxed(box -> box.BackgroundGradient = LinearGradient(angle, GradientStop(0.5, Red), GradientStop(0.5, Blue)), 22, 50, 50, 22)))),
        ("gradient-stops", () -> Boxed(box -> box.BackgroundGradient = LinearGradient(180, GradientStop(0.5, Red), GradientStop(0.5, Blue)), 50, 45, 50, 55)),
        ("gradient-with-a-large-angle", () -> Boxed(box -> box.BackgroundGradient = LinearGradient(2e38, Red, Red), 50, 50)),
        ("gradient-from-the-center", () -> Boxed(box -> box.BackgroundGradient = RadialGradient(0.5, 0.5, 0.5, GradientStop(0.5, Red), GradientStop(0.5, Blue)), 50, 50, 50, 25, 21, 21)),
        ("opacity-of-a-group", () -> {
            let both = Boxed(box -> {
                box.Opacity = 0.5
                box.BackgroundColor = Color.Black
                box.Children = []Blob{ Container{ Width: 30, Height: 30, BackgroundColor: Color.Black } }
            }, 25, 25, 70, 70).Split(' ')
            return Join(both[0] == both[1], both[0] != "000000")
        }),
        ("blend-modes", () -> string.Join(" ", Enum.GetValues[BlendMode]().Select(mode -> "$mode:${Colors(() -> Container{ Width: 50, Height: 50, Container{ Position: PositionType.Absolute, Inset: 0, BackgroundColor: Color.Rgb(200, 100, 50) }, Container{ Position: PositionType.Absolute, Inset: 0, BackgroundColor: Color.Rgb(50, 100, 200), BlendMode: mode } }, 25, 25)}"))),
        ("clip-path", () -> Boxed(box -> {
            box.BackgroundColor = Red
            box.ClipPath = VectorPath.Parse("M0 0 H10 V10 Z", 10, 10)
            box.ClipPathFit = ContentFit.Fill
        }, 70, 30, 30, 70)),
        ("clip-of-rounded-corners", () -> Boxed(box -> {
            box.BorderRadius = 30
            box.Overflow = Overflow.Hidden
            box.Children = []Blob{ Container{ Width: 60, Height: 60, BackgroundColor: Red } }
        }, 22, 22, 50, 50)),
        ("clip-of-a-rotated-box", () -> Boxed(box -> {
            box.Overflow = Overflow.Hidden
            box.Transform = Transform.Rotation(45)
            box.Children = []Blob{ Container{ Width: 200, Height: 200, FlexShrink: 0, BackgroundColor: Red } }
        }, 50, 50, 22, 22, 50, 12)),
        ("transform-order", () -> Boxed(box -> {
            box.BackgroundColor = Red
            box.Transform = Transform(100, 0, 90, 1, 2, 1)
        }, 150, 50, 150, 2, 50, 50, 190, 50)),
        ("transform-origin", () -> Boxed(box -> {
            box.BackgroundColor = Red
            box.Transform = Transform.Scaling(0.5)
            box.TransformOriginX = 0
            box.TransformOriginY = 0
        }, 25, 25, 55, 55)),
        ("fade-at-the-edges", () -> {
            let colors = Boxed(box -> {
                box.Overflow = Overflow.Hidden
                box.OverflowFade = Edges.Vertical(20)
                box.Children = []Blob{ Container{ Width: 60, Height: 200, FlexShrink: 0, BackgroundColor: Color.Black } }
            }, 50, 50, 50, 78).Split(' ')
            return Join(colors[0], colors[1] != "000000")
        }),
        ("backdrop-blur", () -> {
            let edge = Colors(() -> Container{ Width: 100, Height: 100, Container{ Position: PositionType.Absolute, Width: 50, Height: 100, BackgroundColor: Color.Black }, Container{ Position: PositionType.Absolute, Width: 100, Height: 100, BackdropBlur: 10 } }, 47, 50, 53, 50).Split(' ')
            return Join(edge[0] != "000000", edge[1] != "ffffff")
        }),
        ("pixel-edges-are-sharp", () -> {
            let host = Show(Page(() -> Container{ Width: 100, Height: 100, BackgroundColor: Color.White, Container{ Position: PositionType.Absolute, Left: 10.3, Top: 10.3, Width: 20, Height: 20, BorderWidth: 1, BorderColor: Color.Black } }), 100, 100, 1.5)
            let picture = host.Capture()
            let colors = HashSet[string]{}
            for y in 0 ... 60 { colors.Add(Pixel(picture, 30, y)) }
            return string.Join(" ", colors.Order())
        }),
        ("capture-formats", () -> {
            let picture = Show(Page(() -> Container{ Flex: 1, BackgroundColor: Red }), 20, 10, 2).Capture()
            let copy = ImageSource.FromBytes(picture.EncodePng())
            return Join(picture.Width, picture.Height, picture.RowBytes, picture.Pixels.Length, copy.Width, copy.Height, picture.ToImageSource().Width, picture.IsDegraded)
        }),
        ("offscreen-render", () -> {
            using let session = OffscreenRenderSession.Create()!!
            let render = (options OffscreenRenderOptions, build Func[Blob]) -> {
                let task = session.RenderAsync(Page(build), options)
                SpinWait.SpinUntil(() -> {
                    session.Service()
                    return task.IsCompleted
                }, 5000)
                return task.Result!!
            }
            let small = render(OffscreenRenderOptions(LayoutSize(20, 10), 2), () -> Container{ Width: 10, Height: 10, BackgroundColor: Red })
            let filled = render(OffscreenRenderOptions.FromPixels(30, 30, background: Blue), () -> Container{})
            return Join(small.Width, small.Height, Pixel(small, 5, 5), small.Pixels[^1], filled.Width, Pixel(filled, 15, 15), session.RenderingDevice.Kind)
        }),
        ("offscreen-error", () -> {
            using let session = OffscreenRenderSession.Create()!!
            let task = session.RenderAsync(Page(() -> throw FormatException{}), OffscreenRenderOptions(LayoutSize(20, 10)))
            SpinWait.SpinUntil(() -> {
                session.Service()
                return task.IsCompleted
            }, 5000)
            return task.Exception?.InnerException?.GetType().Name ?? "None"
        })
    }
}
