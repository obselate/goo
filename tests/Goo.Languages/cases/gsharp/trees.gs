package GooCases

import Goo
import System
import System.Collections.Generic
import System.Linq

shared class Trees {
    private let Red Color = Color.Rgb(255, 0, 0)
    private let Blue Color = Color.Rgb(0, 0, 255)

    private func Handles(count int32) []ElementHandle -> Enumerable.Range(0, count).Select(_ -> ElementHandle{}).ToArray()

    // Shows the rows of each step in one window and lists the place of every row.
    private func Steps(steps ...string) string {
        var step = 0
        let boxes = "abcdef".ToDictionary(c -> c, _ -> ElementHandle{})
        let starts = List[string]{}
        let page = Page(() -> Column(){ ...steps[step].Select(c -> Cell.Mount(() -> Named(c, boxes[c], starts), "$c")) })
        let host = Show(page)
        var log = ""
        while step < steps.Length {
            log += string.Concat(boxes.Where(b -> b.Value.IsMounted).OrderBy(b -> b.Value.BorderBox.Y).Select(b -> b.Key)) + " "
            step++
            if step == steps.Length { break }
            page.Redraw()
            host.RenderFrame()
        }
        return log + string.Concat(starts)
    }

    class Named(name char, box ElementHandle, starts List[string]) : Cell {
        protected override func Mounted() { starts.Add("$name") }
        protected override func Build() Blob -> Container{ Handle: box, Height: 10 }
    }

    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("children-can-be-edited", () -> {
            let a Blob = Text("a")
            let b Blob = Text("b")
            let c Blob = Text("c")
            let d Blob = Text("d")
            let children = Column(a, b).Children
            children.Insert(1, c)
            children.Add(d)
            let order = string.Concat(children.Select(child -> cast[Text](child).Content))
            let removed = Join(children.Remove(a), children.Remove(a), children.IndexOf(d), children.Contains(b))
            children.RemoveAt(0)
            children[0] = a
            let copy = [3]Blob
            children.CopyTo(copy, 1)
            let errors = Join(Error(() -> children.Insert(9, a)), Error(() -> children.RemoveAt(-1)), Error(() -> children[5] = a), Error(() -> children.Add(default(Blob))))
            let kept = string.Concat(copy.Select(child -> (child as Text?)?.Content ?? "-"))
            children.Clear()
            return Join(order, removed, kept, children.Count, children.IsReadOnly, errors)
        }),
        ("children-without-a-list", () -> Join(Container(default([]Blob)).Children.Count, Button(default([]Blob)).Children.Count, Row(default([]Blob)).Children.Count, Text(default([]TextSpan)).Content)),
        ("rows-that-move", () -> Steps("abcd", "dcba", "bdac", "ab", "fab", "faeb", "")),
        ("rows-that-move-to-the-end", () -> Steps("abcdef", "bcdefa", "fabcde", "abcdef")),
        ("rows-replaced-in-the-middle", () -> Steps("abc", "adc", "aec", "a", "abc")),
        ("fixed-list-gap", () -> {
            let list = ElementHandle{}
            let third = ElementHandle{}
            let sideways = ElementHandle{}
            let second = ElementHandle{}
            let host = Show(() -> Column(
                Virtual(100, 20, i -> Container{ Handle: i == 3 ? third : nil }){ Handle = list, Height = 100, RowGap = 5 },
                Virtual(100, _ -> 20, i -> Container{ Handle: i == 2 ? second : nil }, LayoutAxis.Horizontal){ Handle = sideways, Height = 50, ColumnGap = 7 }))
            let places = Join(N(third.BorderBox.Y), N(list.ScrollRange.Y), N(second.BorderBox.X), N(sideways.ScrollRange.X))
            list.JumpTo(nil, 1000)
            host.RenderFrame()
            return Join(places, third.IsMounted, list.ScrollToItem("50", ScrollAlignment.Start, false), N(list.ScrollOffset.Y))
        }),
        ("fixed-list-that-shrinks", () -> {
            let count = State[int32](100)
            let list = ElementHandle{}
            let host = Show(() -> Virtual(count.Value, i -> 10 + i % 3, i -> Text("$i")){ Handle = list, Height = 100 })
            list.JumpTo(nil, 900)
            host.RenderFrame()
            let before = N(list.ScrollOffset.Y)
            count.Value = 5
            Frames(host, 2)
            let few = N(list.ScrollOffset.Y)
            count.Value = 0
            Frames(host, 2)
            return Join(before, few, N(list.ScrollRange.Y), host.Find(AccessibilityRole.Text) == nil)
        }),
        ("list-inside-a-scope", () -> {
            let name = Context[string]("none")
            let value = State[string]("a")
            let host = Show(() -> name.Scope(value.Value, () -> Virtual(1, 20, i -> Cell.Mount(() -> Scope(name))){ Flex = 1 }))
            let before = Shown(host)
            value.Value = "b"
            Frames(host, 2)
            return Join(before, Shown(host))
        }),
        ("same-blob-in-a-new-scope", () -> {
            let name = Context[string]("none")
            let value = State[string]("a")
            let still = Column(Container(Cell.Mount(() -> Scope(name))))
            let host = Show(() -> name.Scope(value.Value, () -> still))
            let before = Shown(host)
            value.Value = "b"
            Frames(host, 2)
            return Join(before, Shown(host))
        }),
        ("sized-in-a-new-scope", () -> {
            let name = Context[string]("none")
            let value = State[string]("a")
            var builds = 0
            let host = Show(() -> name.Scope(value.Value, () -> Sized((size LayoutSize) -> {
                builds++
                return Cell.Mount(() -> Scope(name))
            }){ Flex = 1 }))
            let before = Shown(host)
            value.Value = "b"
            Frames(host, 2)
            host.Resize(300, 200, 300, 200)
            Frames(host, 2)
            return Join(before, Shown(host), builds > 1, Error(() -> Sized.Create(default(Func[LayoutSize, string]), _ -> Container{})), Error(() -> Sized.Create(_ -> 1, default(Func[int32, Blob]))))
        }),
        ("gpu-surface-values", () -> {
            let surface = GpuSurface{ Fit: ContentFit.Cover, PixelsPerUnit: 2, Sampling: GpuSurfaceSampling.Nearest, Fallback: Text("no picture") }
            return Join(surface.Fit, surface.PixelsPerUnit, surface.Sampling, surface.Session == nil, Shown(Show(() -> surface)), Error(() -> GpuSurface{ PixelsPerUnit: 0 }), Error(() -> GpuSurface{ PixelsPerUnit: float64.NaN }),
                Error(() -> GpuSurface{ Fit: ContentFit(99) }), Error(() -> GpuSurface{ Sampling: GpuSurfaceSampling(99) }), Error(() -> GpuSurface(nil, ContentFit(99))))
        }),
        ("enum-out-of-range", () -> Join(Error(() -> Svg{ Fit: ContentFit(99) }), Error(() -> Image{ Fit: ContentFit(99) }), Error(() -> Shape{ Fit: ContentFit(99) }), Error(() -> Container{ Direction: Direction(99) }))),
        ("dock-on-each-side", () -> {
            let boxes = Handles(6)
            return Boxes(() -> Container{
                Width: 200, Height: 100, Padding: 5, Layout: Dock(true),
                Dock.Top(Container{ Handle: boxes[0], Height: 10 }),
                Dock.Bottom(Container{ Handle: boxes[1], Height: 20 }),
                Dock.Left(Container{ Handle: boxes[2], Width: 30 }),
                Dock.Right(Container{ Handle: boxes[3], Width: 40 }),
                Dock.Top(Container{ Handle: boxes[4], Height: 99, Display: Display.None }),
                Container{ Handle: boxes[5] },
            }, boxes)
        }),
        ("dock-with-its-own-size", () -> {
            let boxes = Handles(3)
            return Boxes(() -> Container{ AlignItems: AlignItems.Start, Container{ Handle: boxes[2], Layout: Dock(false), Dock.Left(Container{ Handle: boxes[0], Width: 30, Height: 20 }), Dock.Top(Container{ Handle: boxes[1], Width: 50, Height: 15 }) } }, boxes)
        }),
        ("baseline-of-fields", () -> {
            let boxes = Handles(3)
            Show(() -> Row{ AlignItems: AlignItems.Baseline, Text("Ag"){ Handle = boxes[0], FontFamily = "Test", FontSize = 40 }, TextEntry{ Handle: boxes[1], DefaultValue: "Ag", FontFamily: "Test", FontSize: 20, Width: 50 }, TextEditor(TextEditorController("Ag")){ Handle = boxes[2], FontFamily = "Test", FontSize = 20, Width = 50, Height = 60 } })
            return Join(boxes[1].BorderBox.Y > boxes[0].BorderBox.Y, N(boxes[1].BorderBox.Y - boxes[2].BorderBox.Y))
        }),
        ("wrap-with-a-placed-child", () -> {
            let boxes = Handles(4)
            return Boxes(() -> Row{ Width: 100, Height: 60, FlexWrap: FlexWrap.Wrap, AlignContent: AlignContent.Start, Container{ Handle: boxes[0], Width: 40, Height: 10 }, Container{ Handle: boxes[1], Position: PositionType.Absolute, Right: 0, Bottom: 0, Width: 5, Height: 5 }, Container{ Handle: boxes[2], Width: 40, Height: 20 }, Container{ Handle: boxes[3], Width: 40, Height: 10 } }, boxes)
        }),
        ("scroll-area-of-placed-children", () -> {
            let box = ElementHandle{}
            Show(() -> Container{ Handle: box, Width: 100, Height: 100, Overflow: Overflow.Scroll, Container{ Position: PositionType.Absolute, Left: 300, Top: 200, Width: 50, Height: 50 }, Container{ Position: PositionType.Absolute, Left: -50, Top: 10, Width: 10, Height: 10 } })
            return Join(N(box.ScrollRange.X), N(box.ScrollRange.Y))
        }),
        ("scroll-area-with-end-padding", () -> {
            let box = ElementHandle{}
            Show(() -> Container{ Handle: box, Width: 100, Height: 100, Padding: 20, Overflow: Overflow.Scroll, Container{ Width: 300, Height: 300, FlexShrink: 0 } })
            return Join(N(box.ScrollRange.X), N(box.ScrollRange.Y))
        }),
        ("scroll-area-with-end-margin", () -> {
            let box = ElementHandle{}
            Show(() -> Container{ Handle: box, Width: 100, Height: 100, Overflow: Overflow.Scroll, Container{ Width: 300, Height: 300, FlexShrink: 0, Margin: 10 } })
            return Join(N(box.ScrollRange.X), N(box.ScrollRange.Y))
        }),
        ("scroll-into-view-of-two-areas", () -> {
            let outer = ElementHandle{}
            let inner = ElementHandle{}
            let row = ElementHandle{}
            let host = Show(() -> Container{ Handle: outer, Height: 100, Overflow: Overflow.Scroll, Container{ Height: 200, FlexShrink: 0 }, Container{ Handle: inner, Height: 80, FlexShrink: 0, Overflow: Overflow.Scroll, Container{ Height: 150, FlexShrink: 0 }, Container{ Handle: row, Height: 20, FlexShrink: 0 }, Container{ Height: 150, FlexShrink: 0 } }, Container{ Height: 300, FlexShrink: 0 } })
            let asked = row.ScrollIntoView()
            Frames(host, 60)
            return Join(asked, N(outer.ScrollOffset.Y), N(inner.ScrollOffset.Y), row.ScrollIntoView())
        }),
        ("grid-too-narrow", () -> {
            let boxes = Handles(3)
            return Boxes(() -> Container{ Width: 120, Layout: Grid([]GridTrack{ GridTrack.Auto(), GridTrack.Auto(), GridTrack.Fr() }), ...boxes.Select((box, i) -> Container{ Handle: box, Container{ Width: 40 + i * 30, Height: 5 } }) }, boxes)
        }),
        ("grid-child-over-open-tracks", () -> {
            let boxes = Handles(3)
            return Boxes(() -> Container{ AlignItems: AlignItems.Start, Container{ Layout: Grid([]GridTrack{ GridTrack.Auto(), GridTrack.Fr() }), Grid.Place(Container{ Handle: boxes[0], Width: 100, Height: 5 }, columnSpan: 2), Container{ Handle: boxes[1], Width: 10, Height: 5 }, Container{ Handle: boxes[2], Height: 5 } } }, boxes)
        }),
        ("placement-that-is-removed", () -> {
            let placed = State[bool](true)
            let box = ElementHandle{}
            let make = func () Blob {
                let child = Container{ Handle: box, Width: 10, Height: 10 }
                return placed.Value ? Grid.Place(child, column: 1, row: 1) : child
            }
            let host = Show(() -> Container{ Width: 100, Layout: Grid([]GridTrack{ GridTrack.Fixed(50), GridTrack.Fixed(50) }){ AutoRows = GridTrack.Fixed(20) }, make() })
            let before = Box(box)
            placed.Value = false
            Frames(host, 2)
            return Join(before, Box(box))
        }),
        ("overlay-right-to-left", () -> {
            let boxes = Handles(2)
            return Boxes(() -> Container{ Width: 100, Height: 50, Direction: Direction.RightToLeft, Layout: Overlay.Default, Overlay.Place(Container{ Handle: boxes[0], Width: 20, Height: 10 }, LayoutAlign.Start), Overlay.Place(Container{ Handle: boxes[1], Width: 20, Height: 10 }, LayoutAlign.End) }, boxes)
        }),
        ("overlay-while-it-grows", () -> {
            let wide = State[bool](false)
            let left = ElementHandle{}
            let right = ElementHandle{}
            let side = (box ElementHandle, direction Direction) -> Container{ Width: wide.Value ? 200 : 100, Height: 50, Direction: direction, Layout: Overlay.Default, LayoutTransition: LayoutTransition(TimeSpan.FromMilliseconds(500), Easing.Linear), Overlay.Place(Container{ Handle: box, Width: 20, Height: 10 }, LayoutAlign.End, LayoutAlign.End) }
            let host = Show(() -> Column(side(left, Direction.LeftToRight), side(right, Direction.RightToLeft)))
            wide.Value = true
            Frames(host, 15)
            let half = Join(left.BorderBox.X is > 90 and < 170, N(right.BorderBox.X))
            Frames(host, 60)
            return Join(half, Box(left), Box(right))
        }),
        ("modal-menu", () -> {
            let log = List[string]{}
            let below = ElementHandle{}
            let first = ElementHandle{}
            let second = ElementHandle{}
            let isOpen = State[bool](true)
            let host = Show(() -> Container(Button{ Handle: below, Width: 50, Height: 50, OnClick: () -> log.Add("below") },
                isOpen.Value ? Blob(Portal{ Placement: PortalPlacement.Bottom, FocusScope: FocusScopeOptions(true), OnDismiss: reason -> log.Add("$reason"), Button{ Handle: first, Width: 20, Height: 20 }, Button{ Handle: second, Width: 20, Height: 20 } }) : Container{}))
            Frames(host, 2)
            var start = Join(first.IsFocused, below.Focus())
            Press(host, Key.Tab)
            Press(host, Key.Tab)
            Press(host, Key.Tab)
            start = Join(start, second.IsFocused)
            Click(host, 10, 10)
            Press(host, Key.Escape)
            isOpen.Value = false
            Frames(host, 2)
            return Join(start, string.Join(",", log), first.IsMounted)
        }),
        ("focus-comes-back-after-a-menu", () -> {
            let field = ElementHandle{}
            let inside = ElementHandle{}
            let isOpen = State[bool](false)
            let host = Show(() -> Column(TextEntry{ Handle: field }, Button{}, isOpen.Value ? Blob(Portal{ FocusScope: FocusScopeOptions(true, true, inside), Button{ Handle: inside } }) : Container{}))
            field.Focus()
            host.RenderFrame()
            isOpen.Value = true
            Frames(host, 2)
            let moved = inside.IsFocused
            isOpen.Value = false
            Frames(host, 2)
            return Join(moved, field.IsFocused)
        }),
        ("three-buttons-in-order", () -> {
            let boxes = Handles(3)
            let host = Show(() -> Column(){ ...boxes.Select(box -> Button{ Handle: box, Height: 20 }) })
            let at = () -> Array.FindIndex(boxes, box -> box.IsFocused)
            Press(host, Key.Tab)
            var log = "${at()}"
            Press(host, Key.Tab, KeyModifiers.Shift)
            log += "${at()}"
            Press(host, Key.Tab, KeyModifiers.Shift)
            log += "${at()}"
            host.Window!!.Input.MoveFocus(false)
            host.RenderFrame()
            return "$log${at()}"
        }),
        ("animated-value-after-a-rebuild", () -> {
            let text = State[int32](0)
            var fade = default(Anim[float64])
            let box = ElementHandle{}
            let page = Page(() -> Container{ BackgroundColor: Color.White, Container{ Width: 50, Height: 50, BackgroundColor: Red, Animated: AnimatedStyle{ Opacity: fade } }, Text("${text.Value}") })
            fade = page.Move(1.0)
            let host = Show(page, 100, 100)
            fade.To(0, Motion.Tween(TimeSpan.FromMilliseconds(100), Easing.Linear))
            Frames(host, 3)
            text.Value = 1
            Frames(host, 20)
            return Join(N(fade.Value), Pixel(host.Capture(), 25, 25))
        }),
        ("style-that-is-shared", () -> {
            let common = Style{ BackgroundColor: Red, HoverStyle: Style{ BackgroundColor: Blue } }
            let based = Style{ BasedOn: common, Width: 20 }
            let a = ElementHandle{}
            let b = ElementHandle{}
            let host = Show(() -> Row(Container{ Handle: a, Style: common, Width: 50, Height: 50 }, Container{ Handle: b, Style: based, Height: 50 }))
            Move(host, 10, 10)
            let picture = host.Capture()
            return Join(Pixel(picture, 10, 10), Pixel(picture, 60, 10), Box(b), common.With(Style{ Width: 9 }).Width)
        }),
        ("edges-as-a-key", () -> {
            let a = Edges[Color](Red){ Top = Blue }
            let b = Edges[Color](Red){ Top = Blue }
            return Join(a == b, a.GetHashCode() == b.GetHashCode(), a.Equals(Edges[Color](Red)), Edges[Color]{ Left: Red }.GetHashCode() == Edges[Color]{ Right: Red }.GetHashCode())
        })
    }

    class Scope(name Context[string]) : Cell {
        protected override func Build() Blob -> Text(name.Read())
    }
}
