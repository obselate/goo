package GooCases

import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import System.Linq
import System.Numerics
import System.Text
import System.Threading.Tasks

// Every value reads back until it is removed.
private func Kept[T Element](box T, remove Action[T], read Func[T, []object?]) string {
    let set = Join(read(box))
    remove(box)
    return Join(set, read(box).All(value -> value is nil or false))
}

// The other ways to write a value: each constructor, setter, conversion and list.
shared class Ways {
    private let Red Color = Color.Rgb(255, 0, 0)
    private let Blue Color = Color.Rgb(0, 0, 255)

    private func Look(c Color) string -> "${c.R},${c.G},${c.B},${c.A}"

    private func Look(gradient Gradient) string -> switch gradient {
        case g is LinearGradient: "${g.Angle}:" + string.Join(";", g.Stops.Select(s -> "${N(s.Offset)}=${s.Color.R}"))
        case g is RadialGradient: "${g.CenterX}:${g.CenterY}:${g.Radius}:" + string.Join(";", g.Stops.Select(s -> "${N(s.Offset)}=${s.Color.R}"))
        default: ""
    }

    // Whether the picture is between the first and the last one half a second after the property changes.
    private func Moves(name TransitionProperty, build Func[bool, Element]) string {
        let after = (frames int32) -> {
            var changed = false
            let page = Page(() -> {
                let element = build(changed)
                element.TransitionDuration = TimeSpan.FromSeconds(1)
                element.TransitionEasing = Easing.Linear
                element.TransitionProperties = []TransitionProperty{ name }
                return Container{ BackgroundColor: Color.White, AlignItems: AlignItems.Start, element }
            })
            let host = Show(page, 80, 80)
            if frames > 0 {
                changed = true
                page.Redraw()
                Frames(host, frames)
            }
            return host.Capture().Pixels
        }
        let first = after(0)
        let half = after(30)
        let last = after(70)
        return first.SequenceEqual(last) ? "same" : half.SequenceEqual(first) ? "late" : half.SequenceEqual(last) ? "at-once" : "moves"
    }

    // The names of the properties grouped by what they do.
    private func Groups(properties ...(TransitionProperty, Func[bool, Element])) string -> string.Join(" ", properties.GroupBy(p -> Moves(p.Item1, p.Item2)).Select(group -> "${group.Key}: ${string.Join(",", group.Select(p -> p.Item1))}"))

    // The compiler fails when a lambda takes these values apart.
    private func Sum(color Color) int32 {
        let (r, g, b, a) = color
        return r + g + b + a
    }

    private func Sum(rect ElementRect) float64 {
        let (x, y, width, height) = rect
        return x + y + width + height
    }

    private func Parts(edges Edges) string {
        let (top, right, bottom, left) = edges
        return Join(top, right, bottom, left)
    }

    private func Parts(text TextRange) string {
        let (start, length) = text
        return Join(start, length)
    }

    private func Parts(size LayoutSize) string {
        let (width, height) = size
        return Join(width, height)
    }

    private func SamePairs(edges Edges[Color]) string {
        let (top, right, bottom, left) = edges
        return Join(top == bottom, right == left)
    }

    private func Square(set Action[Container]) Container {
        let box = Container{ Width: 40, Height: 40, BackgroundColor: Red, Container{ Width: 10, Height: 10, BackgroundColor: Blue }, Container{ Width: 10, Height: 10, BackgroundColor: Blue } }
        set(box)
        return box
    }

    private func Letters(set Action[Text]) Text {
        let text = Text("abc"){ FontFamily = "Test", FontSize = 20, Color = Red }
        set(text)
        return text
    }

    private func Drawn(set Action[Shape]) Shape {
        let shape = Shape(VectorPath.Rect()){ Width = 60, Height = 60, Stroke = Stroke(Blue, 5) }
        set(shape)
        return shape
    }

    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("sizes-and-spaces-change-over-time", () -> Groups(
            (TransitionProperty.Width, (on bool) -> Square(b -> b.Width = on ? 60 : 30)), (TransitionProperty.Height, (on bool) -> Square(b -> b.Height = on ? 60 : 30)),
            (TransitionProperty.MinWidth, (on bool) -> Square(b -> b.MinWidth = on ? 70 : 50)), (TransitionProperty.MinHeight, (on bool) -> Square(b -> b.MinHeight = on ? 70 : 50)),
            (TransitionProperty.MaxWidth, (on bool) -> Square(b -> b.MaxWidth = on ? 10 : 30)), (TransitionProperty.MaxHeight, (on bool) -> Square(b -> b.MaxHeight = on ? 10 : 30)),
            (TransitionProperty.AspectRatio, (on bool) -> Square(b -> {
                b.Height = nil
                b.AspectRatio = on ? 1 : 2
            })),
            (TransitionProperty.Padding, (on bool) -> Square(b -> b.Padding = on ? 10 : 0)), (TransitionProperty.PaddingLeft, (on bool) -> Square(b -> b.Padding = Edges{ Left: on ? 10 : 0 })), (TransitionProperty.PaddingTop, (on bool) -> Square(b -> b.Padding = Edges{ Top: on ? 10 : 0 })),
            (TransitionProperty.PaddingRight, (on bool) -> Square(b -> {
                b.AlignItems = AlignItems.End
                b.Padding = Edges{ Right: on ? 10 : 0 }
            })), (TransitionProperty.PaddingBottom, (on bool) -> Square(b -> {
                b.JustifyContent = JustifyContent.End
                b.Padding = Edges{ Bottom: on ? 10 : 0 }
            })),
            (TransitionProperty.Margin, (on bool) -> Square(b -> b.Margin = on ? 10 : 0)), (TransitionProperty.MarginLeft, (on bool) -> Square(b -> b.Margin = Edges{ Left: on ? 10 : 0 })), (TransitionProperty.MarginTop, (on bool) -> Square(b -> b.Margin = Edges{ Top: on ? 10 : 0 })),
            (TransitionProperty.MarginRight, (on bool) -> Square(b -> {
                b.AlignSelf = AlignSelf.End
                b.Margin = Edges{ Right: on ? 10 : 0 }
            })), (TransitionProperty.MarginBottom, (on bool) -> Square(b -> {
                b.Position = PositionType.Absolute
                b.Bottom = 0
                b.Margin = Edges{ Bottom: on ? 10 : 0 }
            })),
            (TransitionProperty.Gap, (on bool) -> Square(b -> b.Gap = on ? 20 : 0)), (TransitionProperty.RowGap, (on bool) -> Square(b -> b.RowGap = on ? 20 : 0)), (TransitionProperty.ColumnGap, (on bool) -> Square(b -> {
                b.FlexDirection = FlexDirection.Row
                b.ColumnGap = on ? 20 : 0
            })),
            (TransitionProperty.FlexBasis, (on bool) -> Square(b -> {
                b.FlexShrink = 0
                b.FlexBasis = on ? 60 : 30
            })),
            (TransitionProperty.Left, (on bool) -> Square(b -> {
                b.Position = PositionType.Absolute
                b.Left = on ? 20 : 0
            })), (TransitionProperty.Top, (on bool) -> Square(b -> {
                b.Position = PositionType.Absolute
                b.Top = on ? 20 : 0
            })),
            (TransitionProperty.Right, (on bool) -> Square(b -> {
                b.Position = PositionType.Absolute
                b.Right = on ? 20 : 0
            })), (TransitionProperty.Bottom, (on bool) -> Square(b -> {
                b.Position = PositionType.Absolute
                b.Bottom = on ? 20 : 0
            })))),
        ("paint-changes-over-time", () -> Groups(
            (TransitionProperty.BackgroundColor, (on bool) -> Square(b -> b.BackgroundColor = on ? Blue : Red)), (TransitionProperty.BackgroundGradient, (on bool) -> Square(b -> b.BackgroundGradient = LinearGradient(on ? Blue : Red, Red))),
            (TransitionProperty.BorderRadius, (on bool) -> Square(b -> b.BorderRadius = on ? 20 : 0)), (TransitionProperty.BorderTopLeftRadius, (on bool) -> Square(b -> {
                b.Padding = 20
                b.BorderTopLeftRadius = on ? 20 : 0
            })), (TransitionProperty.BorderTopRightRadius, (on bool) -> Square(b -> b.BorderTopRightRadius = on ? 20 : 0)),
            (TransitionProperty.BorderBottomLeftRadius, (on bool) -> Square(b -> b.BorderBottomLeftRadius = on ? 20 : 0)), (TransitionProperty.BorderBottomRightRadius, (on bool) -> Square(b -> b.BorderBottomRightRadius = on ? 20 : 0)),
            (TransitionProperty.BorderWidth, (on bool) -> Square(b -> {
                b.BorderColor = Blue
                b.BorderWidth = on ? 10 : 0
            })), (TransitionProperty.BorderLeftWidth, (on bool) -> Square(b -> {
                b.BorderColor = Blue
                b.BorderWidth = Edges{ Left: on ? 10 : 0 }
            })), (TransitionProperty.BorderTopWidth, (on bool) -> Square(b -> {
                b.BorderColor = Blue
                b.BorderWidth = Edges{ Top: on ? 10 : 0 }
            })),
            (TransitionProperty.BorderRightWidth, (on bool) -> Square(b -> {
                b.BorderColor = Blue
                b.BorderWidth = Edges{ Right: on ? 10 : 0 }
            })), (TransitionProperty.BorderBottomWidth, (on bool) -> Square(b -> {
                b.BorderColor = Blue
                b.BorderWidth = Edges{ Bottom: on ? 10 : 0 }
            })),
            (TransitionProperty.BorderColor, (on bool) -> Square(b -> {
                b.BorderWidth = 5
                b.BorderColor = on ? Blue : Red
            })), (TransitionProperty.BorderLeftColor, (on bool) -> Square(b -> {
                b.BorderWidth = 5
                b.BorderColor = Edges[Color]{ Left: on ? Blue : Red }
            })), (TransitionProperty.BorderTopColor, (on bool) -> Square(b -> {
                b.BorderWidth = 5
                b.BorderColor = Edges[Color]{ Top: on ? Blue : Red }
            })),
            (TransitionProperty.BorderRightColor, (on bool) -> Square(b -> {
                b.BorderWidth = 5
                b.BorderColor = Edges[Color]{ Right: on ? Blue : Red }
            })), (TransitionProperty.BorderBottomColor, (on bool) -> Square(b -> {
                b.BorderWidth = 5
                b.BorderColor = Edges[Color]{ Bottom: on ? Blue : Red }
            })),
            (TransitionProperty.Opacity, (on bool) -> Square(b -> b.Opacity = on ? 0 : 1)), (TransitionProperty.BoxShadow, (on bool) -> Square(b -> b.BoxShadows = []BoxShadow{ BoxShadow(on ? 20 : 0, 0, 2, Blue) })), (TransitionProperty.Transform, (on bool) -> Square(b -> b.Transform = Transform.Rotation(on ? 90 : 0))),
            (TransitionProperty.OutlineWidth, (on bool) -> Square(b -> {
                b.OutlineColor = Blue
                b.OutlineWidth = on ? 10 : 0
            })), (TransitionProperty.OutlineColor, (on bool) -> Square(b -> {
                b.OutlineWidth = 5
                b.OutlineColor = on ? Blue : Red
            })), (TransitionProperty.OutlineOffset, (on bool) -> Square(b -> {
                b.OutlineWidth = 5
                b.OutlineColor = Blue
                b.OutlineOffset = on ? 10 : 0
            })))),
        ("text-changes-over-time", () -> Groups(
            (TransitionProperty.Color, (on bool) -> Letters(t -> t.Color = on ? Blue : Red)), (TransitionProperty.FontSize, (on bool) -> Letters(t -> t.FontSize = on ? 40 : 20)), (TransitionProperty.LetterSpacing, (on bool) -> Letters(t -> t.LetterSpacing = on ? 10 : 0)), (TransitionProperty.LineHeight, (on bool) -> Letters(t -> t.LineHeight = on ? 3 : 1)),
            (TransitionProperty.TextStrokeWidth, (on bool) -> Letters(t -> {
                t.TextStrokeColor = Blue
                t.TextStrokeWidth = on ? 4 : 0
            })), (TransitionProperty.TextStrokeColor, (on bool) -> Letters(t -> {
                t.TextStrokeWidth = 4
                t.TextStrokeColor = on ? Blue : Red
            })), (TransitionProperty.TextShadow, (on bool) -> Letters(t -> t.TextShadows = []TextShadow{ TextShadow(on ? 20 : 0, 0, 0, Blue) })))),
        ("strokes-of-shapes-change-over-time", () -> Groups(
            (TransitionProperty.StrokeStart, (on bool) -> Drawn(s -> s.StrokeStart = on ? 1 : 0)), (TransitionProperty.StrokeEnd, (on bool) -> Drawn(s -> s.StrokeEnd = on ? 0 : 1)), (TransitionProperty.ShapeCornerRadius, (on bool) -> Drawn(s -> {
                s.Fill = Red
                s.CornerRadius = on ? 20 : 0
            })),
            (TransitionProperty.DashOffset, (on bool) -> Drawn(s -> s.Stroke = Stroke(Blue, 5, dashes: []float64{ 8, 8 }, dashOffset: on ? 8 : 0))), (TransitionProperty.DashIntervals, (on bool) -> Drawn(s -> s.Stroke = Stroke(Blue, 5, dashes: on ? []float64{ 20, 20 } : []float64{ 8, 8 }))),
            (TransitionProperty.BorderColor, (on bool) -> Drawn(s -> s.Stroke = Stroke(on ? Blue : Red, 5))), (TransitionProperty.BorderWidth, (on bool) -> Drawn(s -> s.Stroke = Stroke(Blue, on ? 15 : 5))))),
        ("shape-has-no-background-or-border", () -> Join(Error(() -> Shape{ BackgroundColor: Red }), Error(() -> Shape{ BackgroundGradient: LinearGradient(Red, Blue) }), Error(() -> Shape{ BackgroundImageSource: Fill(Red) }), Error(() -> Shape{ BorderWidth: 1 }), Error(() -> Shape{ BorderColor: Red }), Error(() -> Shape{ BorderStyle: BorderStyle.Dashed }), Error(() -> Shape{ BorderRadius: 5 }))),
        ("color-conversions", () -> {
            let system System.Drawing.Color = Color.Rgba(1, 2, 3, 4)
            let back Color = system
            let changed = back with { R = 9, G = 8, B = 7, A = 6 }
            return Join(system.A, Look(back), Sum(back), Look(changed), Look(Color(1, 2, 3)), Look(Color(1, 2, 3, 4)), Look(cast[Color](Vector4(1, 0, 0.5F, 1))), cast[Vector4](Red).X, Look(Color.Hex(0x102030u, 0.5)), Look(Color.Hex(0x102030)), Look(Color.FromRgba32(0x01020304u)), Look(Color.FromArgb32(0x01020304u)), Look(Color.FromRgba32(0x01020304)), Look(Color.FromArgb32(0x01020304)))
        }),
        ("text-in-parts", () -> {
            let text = "x #102030 12px"
            return Join(Look(Color.Parse(text.AsSpan(2, 7))), Color.TryParse(text.AsSpan(0, 1), out _), Length.Parse(text.AsSpan(10)), Length.TryParse(text.AsSpan(0, 3), out _))
        }),
        ("edges-from-lengths", () -> {
            let all = (e Edges) -> "${e.Top}/${e.Right}/${e.Bottom}/${e.Left}"
            let one = Length.Px(1)
            let two = Length.Percent(2)
            let three = Length.Em(3)
            let four = Length.Px(4)
            let number Edges = 2.5
            let whole Edges = 3
            let length Edges = two
            let set = Edges{ Top: one, Right: two, Bottom: three, Left: four }
            return Join(all(Edges(two)), all(Edges(one, two)), all(Edges(one, two, three)), all(Edges(one, two, three, four)), all(Edges.Horizontal(two)), all(Edges.Vertical(two)), all(Edges.Horizontal(5)), all(number), all(whole), all(length), all(set), Parts(set))
        }),
        ("edges-of-colors-from-parts", () -> {
            let all = (e Edges[Color]) -> string.Join("/", []Color{ e.Top, e.Right, e.Bottom, e.Left }.Select(c -> c.R > 0 ? "red" : c.B > 0 ? "blue" : "none"))
            let set = Edges[Color]{ Top: Red, Right: Blue, Bottom: Red, Left: Blue }
            return Join(all(Edges[Color](Red, Blue)), all(Edges[Color](Red, Blue, Red)), all(Edges[Color](Red, Red, Blue, Blue)), all(Edges[Color].Horizontal(Red)), all(Edges[Color].Vertical(Blue)), all(set), SamePairs(set))
        }),
        ("gradients-from-lists", () -> {
            let stops = []GradientStop{ GradientStop(0, Red), GradientStop(0.25, Blue), GradientStop{ Offset: 1, Color: Red } }
            let colors = []Color{ Red, Blue, Red }
            return Join(Look(LinearGradient(Red, Blue)), Look(LinearGradient(colors)), Look(LinearGradient(45, colors)), Look(LinearGradient(stops)), Look(LinearGradient(45, stops)), Look(LinearGradient(45, stops.Take(2))),
                Look(RadialGradient(colors)), Look(RadialGradient(stops)), Look(RadialGradient(0.1, 0.2, 0.3, colors)), Look(RadialGradient(0.1, 0.2, 0.3, stops)), Look(RadialGradient(0.1, 0.2, 0.3, stops.Take(2))), Paint(LinearGradient(Red, Blue)) == Paint(Red))
        }),
        ("buttons-from-parts", () -> {
            var clicks = ""
            let children = []Blob{ Text("a"), Text("b") }
            let host = Show(() -> Column(Button(() -> clicks += "1"){ Height = 20 }, Button(() -> clicks += "2", Text("a")){ Height = 20 }, Button(() -> {
                clicks += "3"
                return Task.CompletedTask
            }){ Height = 20 }, Button(() -> {
                clicks += "4"
                return Task.CompletedTask
            }, Text("a"), Text("b")){ Height = 20 }, Button(Text("c")){ Height = 20, OnClick = () -> clicks += "5" }))
            for var y = 10; y < 100; y += 20 { Click(host, 50, y) }
            return Join(clicks, Button(() -> { }, children).Children.Count, Button(children).Children.Count, Button(default(Action)).Children.Count, Button(() -> Task.CompletedTask, children).Children.Count)
        }),
        ("button-is-a-box", () -> {
            let boxes = []ElementHandle{ ElementHandle{}, ElementHandle{}, ElementHandle{}, ElementHandle{} }
            let places = Boxes(() -> Column(
                Button(Container{ Handle: boxes[0], Width: 10, Height: 10 }, Container{ Handle: boxes[1], Width: 10, Height: 10 }){ Width = 100, Height = 20, ColumnGap = 7, JustifyContent = JustifyContent.Start, AlignItems = AlignItems.Start },
                Button(Container{ Handle: boxes[2], Height: 10 }, Container{ Handle: boxes[3], Height: 10 }){ Width = 100, Height = 20, Layout = Grid(GridTrack.Fixed(30), GridTrack.Fixed(40)) }), boxes)
            let bar = Scrollbar{}
            return Join(places, Kept(Button{ Gap: 1, RowGap: 2, ColumnGap: 3, MaximizesWindow: true, Scrollbar: bar, ScrollbarX: bar, ScrollbarY: bar, Layout: Overlay.Default },
                b -> {
                    b.Gap = b.RowGap = b.ColumnGap = nil
                    b.MaximizesWindow = false
                    b.Scrollbar = b.ScrollbarX = b.ScrollbarY = nil
                    b.Layout = nil
                },
                b -> []object?{ b.Gap, b.RowGap, b.ColumnGap, b.MaximizesWindow ? true : nil, b.Scrollbar == bar ? true : nil, b.ScrollbarX == bar ? true : nil, b.ScrollbarY == bar ? true : nil, b.Layout is Overlay ? true : nil }))
        }),
        ("column-and-row-are-boxes", () -> {
            let bar = Scrollbar{}
            let area = FocusScopeOptions(true)
            return Join(Kept(Column{ Gap: 1, RowGap: 2, ColumnGap: 3, DragsWindow: true, HitTestSelf: true, FocusScope: area, FlexWrap: FlexWrap.Wrap, JustifyContent: JustifyContent.End, AlignItems: AlignItems.End, AlignContent: AlignContent.End, Scrollbar: bar, ScrollbarX: bar, ScrollbarY: bar, Layout: Dock.Default },
                c -> {
                    c.Gap = c.RowGap = c.ColumnGap = nil
                    c.DragsWindow = c.HitTestSelf = false
                    c.FocusScope = nil
                    c.FlexWrap = nil
                    c.JustifyContent = nil
                    c.AlignItems = nil
                    c.AlignContent = nil
                    c.Scrollbar = c.ScrollbarX = c.ScrollbarY = nil
                    c.Layout = nil
                },
                c -> []object?{ c.Gap, c.RowGap, c.ColumnGap, c.DragsWindow, c.HitTestSelf, c.FocusScope == area, c.FlexWrap, c.JustifyContent, c.AlignItems, c.AlignContent, c.Scrollbar == bar, c.ScrollbarX == bar, c.ScrollbarY == bar, c.Layout is Dock }),
                Kept(Row{ Gap: 1, RowGap: 2, ColumnGap: 3, DragsWindow: true, HitTestSelf: true, FocusScope: area, FlexWrap: FlexWrap.Wrap, JustifyContent: JustifyContent.End, AlignItems: AlignItems.End, AlignContent: AlignContent.End, Scrollbar: bar, ScrollbarX: bar, ScrollbarY: bar, Layout: Dock.Default },
                    r -> {
                        r.Gap = r.RowGap = r.ColumnGap = nil
                        r.DragsWindow = r.HitTestSelf = false
                        r.FocusScope = nil
                        r.FlexWrap = nil
                        r.JustifyContent = nil
                        r.AlignItems = nil
                        r.AlignContent = nil
                        r.Scrollbar = r.ScrollbarX = r.ScrollbarY = nil
                        r.Layout = nil
                    },
                    r -> []object?{ r.Gap, r.RowGap, r.ColumnGap, r.DragsWindow, r.HitTestSelf, r.FocusScope == area, r.FlexWrap, r.JustifyContent, r.AlignItems, r.AlignContent, r.Scrollbar == bar, r.ScrollbarX == bar, r.ScrollbarY == bar, r.Layout is Dock }))
        }),
        ("container-and-portal-are-boxes", () -> {
            let bar = Scrollbar{}
            let area = FocusScopeOptions(true)
            let anchor = ElementHandle{}
            return Join(Kept(Container{ DragsWindow: true, HitTestSelf: true, FocusScope: area, Scrollbar: bar, ScrollbarX: bar, ScrollbarY: bar, Layout: Dock.Default },
                c -> {
                    c.DragsWindow = c.HitTestSelf = false
                    c.FocusScope = nil
                    c.Scrollbar = c.ScrollbarX = c.ScrollbarY = nil
                    c.Layout = nil
                },
                c -> []object?{ c.DragsWindow, c.HitTestSelf, c.FocusScope == area, c.Scrollbar == bar, c.ScrollbarX == bar, c.ScrollbarY == bar, c.Layout is Dock }),
                Kept(Portal{ Gap: 1, RowGap: 2, ColumnGap: 3, HitTestSelf: true, FlexDirection: FlexDirection.Row, FlexWrap: FlexWrap.Wrap, JustifyContent: JustifyContent.End, AlignItems: AlignItems.End, AlignContent: AlignContent.End, Scrollbar: bar, ScrollbarX: bar, ScrollbarY: bar, Layout: Dock.Default, Scrim: Red, Anchor: anchor, AnchorRect: ElementRect(1, 2, 3, 4), CollisionBounds: ElementRect(1, 2, 3, 4), HideWhenAnchorClipped: true, FocusScope: area },
                    p -> {
                        p.Gap = p.RowGap = p.ColumnGap = nil
                        p.HitTestSelf = p.HideWhenAnchorClipped = false
                        p.FlexDirection = nil
                        p.FlexWrap = nil
                        p.JustifyContent = nil
                        p.AlignItems = nil
                        p.AlignContent = nil
                        p.Scrollbar = p.ScrollbarX = p.ScrollbarY = nil
                        p.Layout = nil
                        p.Scrim = nil
                        p.Anchor = nil
                        p.AnchorRect = p.CollisionBounds = nil
                        p.FocusScope = nil
                    },
                    p -> []object?{ p.Gap, p.RowGap, p.ColumnGap, p.HitTestSelf, p.HideWhenAnchorClipped, p.FlexDirection, p.FlexWrap, p.JustifyContent, p.AlignItems, p.AlignContent, p.Scrollbar == bar, p.ScrollbarX == bar, p.ScrollbarY == bar, p.Layout is Dock, p.Scrim == Red, p.Anchor == anchor, p.AnchorRect?.Width, p.CollisionBounds?.Height, p.FocusScope == area }))
        }),
        ("children-from-a-list", () -> {
            let list = []Blob{ Text("a"), Text("b") }
            let names = (children IList[Blob]) -> string.Concat(children.Select(child -> cast[Text](child).Content))
            let column = Column{ Children: list }
            column.Children = []Blob{ Text("c") }
            return Join(names(column.Children), names(Row{ Children: list }.Children), names(Container{ Children: list }.Children), names(Button{ Children: list }.Children), names(Portal{ Children: list }.Children), names(Column(){ Text("d"), Text("e") }.Children))
        }),
        ("children-from-an-array-of-texts", () -> {
            let texts = cast[[]Blob]([]Text{ Text("a"), Text("b") })
            return Join(Column(texts).Children.Count, Row(texts).Children.Count, Container(texts).Children.Count, Button(texts).Children.Count, Portal(texts).Children.Count)
        }),
        ("text-from-spans", () -> {
            var clicked = ""
            let plain TextSpan = "a"
            let span = TextSpan{ Text: "b", Style: Style{ FontWeight: 700 }, OnClick: () -> clicked += "b" }
            let later = TextSpan("c", nil, () -> {
                clicked += "c"
                return Task.CompletedTask
            })
            span.OnClick!!()
            later.OnClickAsync!!()
            let set = Text{ Content: "abc", Selectable: true, StyleRanges: []TextStyleRange{ TextStyleRange(1, 1, Style{ Color: Red }) } }
            return Join(Text(plain, span, later).Content, Text(List[TextSpan]{ plain, span }).Content, Text(plain, span).StyleRanges.Count, clicked, set.Content, set.Selectable, set.StyleRanges[0].Range.Start, TextSpan(nil).Text.Length, Text{ Content: "x" }.Content)
        }),
        ("text-models-by-setter", () -> {
            let part = TextRange{ Start: 1, Length: 2 }
            let position = TextPosition{ Offset: 3, Affinity: TextAffinity.Upstream }
            let selection = TextSelection{ Anchor: position, Active: 5 }
            let change = TextChange{ Range: part, InsertedText: "x" }
            let command = TextCommand{ Kind: TextCommandKind.Insert, Text: "y", ExtendSelection: true, Position: position }
            let composition = TextComposition{ Range: part, Text: "z", SelectionStart: 1, SelectionLength: 0 }
            let style = TextStyleRange{ Key: "k", Range: part, Style: Style{ Width: 1 } }
            let shadow = TextShadow{ OffsetX: 1, OffsetY: 2, Blur: 3, Color: Red }
            return Join(Parts(part), selection.Anchor.Offset, selection.Anchor.Affinity, selection.Active.Offset, selection.Active.Affinity, change.InsertedText, change.Range.End, command.Kind, command.Text, command.ExtendSelection, command.Position?.Offset, composition.Text, composition.SelectionStart, composition.SelectionLength,
                style.Key, style.Range.Length, style.Style.Width, TextStyleRange("q", 1, 2, Style{}).Key, TextStyleRange(part, Style{}, "r").Key, shadow.OffsetX, shadow.OffsetY, shadow.Blur, shadow.Color == Red, TextCommand.PastePlainText().Kind)
        }),
        ("values-by-setter", () -> {
            let rect = ElementRect{ X: 1, Y: 2, Width: 3, Height: 4 }
            let point = Point{ X: 8, Y: 9 }
            let shadow = BoxShadow{ OffsetX: 1, OffsetY: 2, Blur: 3, Spread: 4, Color: Red, Inset: true }
            let transform = Transform{ TranslateX: 1, TranslateY: Length.Percent(2), Rotate: 3, Scale: 4, ScaleX: 5, ScaleY: 6, SkewX: 7, SkewY: 8 }
            let transition = LayoutTransition{ Duration: TimeSpan.FromSeconds(1), Easing: Easing.EaseIn }
            let axis = FontVariation{ Tag: "wght", Value: 5 }
            return Join(Sum(rect), Parts(LayoutSize(5, 6) with { Width = 7 }), point.X, point.Y, shadow.OffsetX, shadow.OffsetY, shadow.Blur, shadow.Spread, shadow.Color == Red, shadow.Inset, transform.TranslateX, transform.TranslateY, transform.Rotate, transform.Scale, transform.ScaleX, transform.ScaleY, transform.SkewX, transform.SkewY, transition.Duration.TotalSeconds, transition.Easing, axis.Tag, axis.Value)
        }),
        ("grid-by-setter", () -> {
            let grid = Grid{ Columns: []GridTrack{ GridTrack.Fixed(10), GridTrack.Fr(2, 3, 4) }, Rows: []GridTrack{ GridTrack.MinContent() }, AutoColumns: GridTrack.MaxContent(), AutoRows: GridTrack.Auto(), Flow: GridFlow.Column, Dense: true, HorizontalAlign: LayoutAlign.Center, VerticalAlign: LayoutAlign.End }
            let place = GridPlacement{ Column: 1, Row: 2, ColumnSpan: 3, RowSpan: 4, HorizontalAlign: LayoutAlign.Start, VerticalAlign: LayoutAlign.End }
            let child = Grid.Placement.Set(Container{}, place)
            let read = Grid.Placement.Get(child)
            return Join(grid.Columns.Count, grid.Columns[1].Unit, grid.Columns[1].Value, grid.Columns[1].Minimum, grid.Columns[1].Maximum, grid.Rows[0].Unit, grid.AutoColumns.Unit, grid.AutoRows.Unit, grid.Columns[0].Unit, grid.Flow, grid.Dense, grid.HorizontalAlign, grid.VerticalAlign, read.Column, read.Row, read.ColumnSpan, read.RowSpan, read.HorizontalAlign, read.VerticalAlign,
                Grid.Placement.Clear(child), Grid.Placement.Has(child), GridPlacement(5).Column, string.Join(",", GridTrack.Repeat(2, GridTrack.Fixed(1), GridTrack.Fixed(2)).Select(t -> t.Value)), Grid(List[GridTrack]{ GridTrack.Fixed(1) }, []GridTrack{ GridTrack.Fixed(2) }).Rows[0].Value)
        }),
        ("overlay-and-dock-by-setter", () -> {
            let overlay = Overlay{ HorizontalAlign: LayoutAlign.End, VerticalAlign: LayoutAlign.Center }
            let placed = Overlay.Placement.Get(Overlay.Placement.Set(Container{}, OverlayPlacement{ HorizontalAlign: LayoutAlign.Start, VerticalAlign: LayoutAlign.End, IgnoreSize: true }))
            let dock = Dock{ LastChildFill: true }
            return Join(overlay.HorizontalAlign, overlay.VerticalAlign, placed.HorizontalAlign, placed.VerticalAlign, placed.IgnoreSize, dock.LastChildFill, Dock.Edge.Get(Dock.End(Container{})), Dock.Edge.Get(Dock.Place(Container{}, DockEdge.Bottom)), Dock.Edge.Get(Container{}))
        }),
        ("focus-by-setter", () -> {
            let a = ElementHandle{}
            let b = ElementHandle{}
            let navigation = FocusNavigation{ Directional: true, Up: a, Down: b, Left: a, Right: b }
            let options = FocusScopeOptions{ Modal: true, RestoreFocus: false, InitialFocus: b }
            let host = Show(() -> Column(Button{ Handle: a }, Button{ Handle: b, FocusNavigation: navigation }))
            let area = b.FocusScope(options)
            {
                using let _ = area
                host.RenderFrame()
                if !area.IsActive { return "not active" }
            }
            return Join(navigation.Directional, navigation.Up == a, navigation.Down == b, navigation.Left == a, navigation.Right == b, options.Modal, options.RestoreFocus, options.InitialFocus == b, area.IsActive)
        }),
        ("menus-and-messages-by-setter", () -> {
            let menu = MenuItem{ Id: "a", Text: "b", Enabled: false, Checked: true, Shortcut: MenuShortcut{ Key: "K", Modifiers: KeyModifiers.Ctrl }, Items: []MenuItem{ MenuItem.CreateSeparator(), MenuItem{ Separator: true } } }
            let button = MessageBoxButton{ Id: 1, Text: "Yes", Default: true, Cancel: true }
            return Join(menu.Id, menu.Text, menu.Enabled, menu.Checked, menu.Shortcut?.Key, menu.Shortcut?.Modifiers.HasCtrl, menu.Items.Count, menu.Items[1].Separator, button.Id, button.Text, button.Default, button.Cancel, MenuShortcut("Q", KeyModifiers.Alt).Modifiers.HasAlt, MenuItem.Submenu("s", "t", menu).Items[0].Id)
        }),
        ("drawing-from-lists", () -> Colors(() -> Shape((p, _) -> {
            p.FillRects([]ElementRect{ ElementRect(0, 0, 10, 10), ElementRect(20, 0, 10, 10) }, Red)
            p.FillCircles([]Point{ Point(5, 30), Point(25, 30) }, 5, Blue)
            p.Stroke = Stroke(Red, 4)
            p.Polyline(List[Point]{ Point(0, 50), Point(40, 50), Point(40, 90) })
            p.Stroke = Stroke(Blue, 4)
            p.LineSmooth(List[Point]{ Point(60, 10), Point(60, 50), Point(60, 90) })
            p.Stroke = nil
            p.Fill = Blue
            p.MoveTo(Point(70, 70))
            p.LineTo(Point(100, 70))
            p.LineTo(Point(70, 100))
            p.ClosePath()
        }){ Width = 100, Height = 100 }, 5, 5, 15, 5, 25, 5, 5, 30, 15, 30, 20, 50, 40, 80, 60, 30, 75, 75, 98, 98)),
        ("painter-values", () -> {
            var log = ""
            Show(() -> Shape((p, _) -> {
                p.Fill = Red
                p.Stroke = Stroke(Blue, 3)
                p.Opacity = 0.5
                p.FillRule = FillRule.EvenOdd
                log = Join(p.Fill == Paint(Red), p.Stroke?.Width, p.Stroke?.Paint == Paint(Blue), p.Opacity, p.FillRule, N(p.MeasureText("text", Style{ FontFamily: "Test", FontSize: 20 }).Height))
                let turned = p.Transform(Transform.Rotation(5))
                turned.Dispose()
                p.Text("t", ElementRect(0, 0, 50, 50))
            }){ Width = 50, Height = 50 }).Capture()
            return log
        }),
        ("shader-data-from-bytes", () -> {
            let shader = Shader("Internal.backdrop_blur", typeof(Container).Assembly)
            return Join(shader.SetData(0, []uint8{ 1, 2, 3, 4 }), shader.GetData(0)?.ByteLength, shader.SetData(0, default(ShaderData)), shader.GetData(0) == nil, Error(() -> Shader.FromFile("missing.shader")))
        }),
        ("changing-picture-values", () -> {
            let picture = DynamicImageSource(Fill(Red, 3, 2), true)
            let before = Join(picture.Width, picture.Height, picture.HasImage, picture.IsDisposed)
            picture.Dispose()
            return Join(before, picture.IsDisposed, picture.Publish(1, 1, [4]uint8))
        }),
        ("editor-by-setter", () -> {
            let document = TextDocument("abc")
            let editor = TextEditorController(document)
            var sent = 0
            var view = TextEditor{ Controller: editor, OnSubmit: () -> sent++, InputOptions: TextInputOptions{ Purpose: InputPurpose.Search, EnterAction: EnterAction.Go, AutofillHints: []string{ "name" } } }
            let values = Join(view.Controller == editor, view.InputOptions?.Purpose, view.InputOptions?.EnterAction, view.InputOptions?.AutofillHints[0])
            let host = Show(() -> {
                view = TextEditor{ Controller: editor, OnSubmit: () -> sent++, AutoFocus: true, Width: 100, Height: 50 }
                return view
            })
            host.RenderFrame()
            editor.Execute(TextCommand(TextCommandKind.Submit))
            var log = ""
            for command in []TextCommand{ TextCommand(TextCommandKind.BeginComposition), TextCommand(TextCommandKind.UpdateComposition, "xy"), TextCommand(TextCommandKind.CommitComposition, "z"), TextCommand(TextCommandKind.BeginComposition), TextCommand(TextCommandKind.UpdateComposition, "q"), TextCommand(TextCommandKind.CancelComposition) } { log += "${editor.Execute(command)}:${document.GetText()}:${editor.Composition?.Text} " }
            return Join(values, sent, "$log${editor.ScrollTargetX}")
        }),
        ("drag-with-transfer-data", () -> {
            let transfer = TransferData([]TransferRepresentation{ TransferRepresentation("text/plain", Encoding.UTF8.GetBytes("hi")) }, []Uri{})
            let data = DragData("x", DragEffect.Copy){ Transfer = transfer }
            let query Func[DragEvent, DragEffect] = _ -> DragEffect.Copy
            let changed Action[DragEvent] = _ -> { }
            let target = DropTarget(query, changed, true){ AcceptFiles = true, Formats = []string{ "text/plain", "image/png" } }
            let create Func[DragStartEvent, DragData?] = _ -> data
            let end Action[DragEndEvent] = _ -> { }
            let source = DragSource(create, end)
            return Join(data.Transfer == transfer, data.OfferedFormats.Count, target.Query == query, target.Changed == changed, target.StopAncestorRouting, target.AcceptFiles, target.Formats.Count, source.Create == create, source.End == end)
        }),
        ("navigation-values", () -> {
            let can Func[bool] = () -> true
            let act Action = () -> { }
            let move Action[BackGestureProgress] = _ -> { }
            let handler = NavigationHandler(can, act, can, act){ OnBackProgress = move, OnBackCancelled = act }
            return Join(handler.CanGoBack == can, handler.OnBack == act, handler.CanGoForward == can, handler.OnForward == act, handler.OnBackProgress == move, handler.OnBackCancelled == act)
        }),
        ("composition-callbacks-by-setter", () -> {
            let input Action[string] = _ -> { }
            let composition Action[TextCompositionEvent] = _ -> { }
            let cancel Action = () -> { }
            let candidates Action[TextCandidateEvent] = _ -> { }
            let ime = TextIme{ OnInput: input, OnComposition: composition, OnCompositionCancel: cancel, OnCandidates: candidates }
            let box = Container{ Ime: ime }
            return Join(ime.OnInput == input, ime.OnComposition == composition, ime.OnCompositionCancel == cancel, ime.OnCandidates == candidates, box.Ime == ime)
        }),
        ("system-colors-and-contrast", () -> {
            let host = Show(() -> Container{})
            host.UpdatePreferences(PlatformPreferences{ Theme: SystemTheme.Light, HighContrast: true, EventSoundsEnabled: false, AccentColor: Red, AccentLight1: Blue, AccentLight2: Blue, AccentLight3: Blue, AccentDark1: Red, AccentDark2: Red, AccentDark3: Red })
            host.RenderFrame()
            let now = host.Preferences
            return Join(now.Theme, now.HighContrast, now.EventSoundsEnabled, now.AccentColor == Red, now.AccentLight1 == now.AccentLight3, now.AccentLight2 == Blue, now.AccentDark1 == now.AccentDark3, now.AccentDark2 == Red)
        }),
        ("click-a-node", () -> {
            var log = ""
            let host = Show(() -> Row(Button(() -> log += "a"){ AccessibilityName = "a", Width = 50, Height = 50 }, Button(() -> log += "b"){ AccessibilityName = "b", Width = 50, Height = 50 }))
            let node = host.Find(AccessibilityRole.Button, "b")!!
            host.Click(node)
            let hit = AccessibilityHost.HitTest(host.Window!!, 25, 25)!!
            host.RenderFrame()
            return Join(log, AccessibilityHost.PerformAction(host.Window!!, hit, AccessibilityActionRequest(AccessibilityAction.Activate)), log, node.Id.Value > 0, AccessibilityId(5).Value)
        }),
        ("text-area-of-an-own-editor", () -> {
            let box = ElementHandle{}
            let host = Show(() -> Container{ Handle: box, Focusable: true, AutoFocus: true, Width: 100, Height: 50, Ime: TextIme(_ -> { }) })
            host.RenderFrame()
            return Join(box.SetTextInputArea(ElementRect(10, 5, 2, 20)), ElementHandle{}.SetTextInputArea(ElementRect(1, 1, 1, 1)), Error(() -> box.SetTextInputArea(ElementRect(float64.NaN, 0, 1, 1))))
        }),
        ("speeds-can-be-added", () -> {
            let sum = MotionVelocity.Components(1, 2) + MotionVelocity.Components(3, 4)
            return Join(sum.Count, sum[0], sum[1], MotionVelocity.Uniform(1).Add(MotionVelocity.Uniform(2)).Value)
        }),
        ("keys-of-a-theme-and-a-layout", () -> {
            let plain = ThemeKey[int32]{}
            let given = ThemeKey[int32](4)
            let named = ThemeKey[int32]("size", 5)
            let theme = Theme{ BasedOn: Theme{}.With(given, 7) }
            let key = LayoutKey[string]{}
            let child = key.Set(Container{}, "x")
            return Join(Error(() -> { let _ = plain.Default }), given.Default, named.Name, named.Default, theme.Get(given), theme.Get(plain, 9), theme.Has(plain), theme.BasedOn != nil, Error(() -> { let _ = key.Default }), key.Get(child), key.Has(child))
        }),
        ("errors-carry-their-cause", () -> {
            let cause = Exception("a")
            return Join(SvgParseException("b", cause).InnerException == cause, SvgParseException("b").Message, GraphicsUnavailableException("c", cause).InnerException == cause, GraphicsUnavailableException("c").Message)
        })
    }
}
