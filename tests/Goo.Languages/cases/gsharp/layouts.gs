package GooCases

import Goo
import System
import System.Collections.Generic
import System.Linq

shared class Layouts {
    private func Handles(count int32) []ElementHandle -> Enumerable.Range(0, count).Select(_ -> ElementHandle{}).ToArray()

    private func Block(handle ElementHandle, width float64, height float64) Container -> Container{ Handle: handle, Width: width, Height: height, FlexShrink: 0 }

    // Three boxes of 20, 30 and 40 units in a row of 200 units.
    private func Three(change Action[Row]) string {
        let boxes = Handles(3)
        return Boxes(() -> {
            let row = Row{ Width: 200, Height: 60, Block(boxes[0], 20, 10), Block(boxes[1], 30, 20), Block(boxes[2], 40, 30) }
            change(row)
            return row
        }, boxes)
    }

    // The size of a box with a width that is not in layout units, in a parent of 200 units.
    private func Width(width Length) string {
        let box = ElementHandle{}
        Show(() -> Container(Container{ Width: 200, FontSize: 20, Children: []Blob{ Container{ Handle: box, Width: width, FlexDirection: FlexDirection.Row, FlexWrap: FlexWrap.Wrap, AlignSelf: AlignSelf.Start, Container{ Width: 50, Height: 10 }, Container{ Width: 30, Height: 10 } } } }))
        return N(box.BorderBox.Width)
    }

    private func Laid(layout LayoutAlgorithm, count int32, place Func[Blob, int32, Blob]? = nil, width float64 = 200, height float64 = 100, sized bool = false) string {
        let boxes = Handles(count)
        return Boxes(() -> Container{ Width: width, Height: height, Layout: layout, ...boxes.Select((box, i) -> {
            let child = sized ? Container{ Handle: box, MinWidth: 10, MinHeight: 10 } : Block(box, 20, 10)
            return place == nil ? child : place(child, i)
        }) }, boxes)
    }

    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("row-and-column", () -> {
            let boxes = Handles(4)
            return Boxes(() -> Column(Row(Block(boxes[0], 20, 10), Block(boxes[1], 20, 10)), Block(boxes[2], 20, 10), Block(boxes[3], 20, 10)), boxes)
        }),
        ("container-is-a-column", () -> {
            let boxes = Handles(2)
            return Boxes(() -> Container(Block(boxes[0], 20, 10), Block(boxes[1], 20, 10)), boxes)
        }),
        ("justify-start", () -> Three(row -> row.JustifyContent = JustifyContent.Start)),
        ("justify-center", () -> Three(row -> row.JustifyContent = JustifyContent.Center)),
        ("justify-end", () -> Three(row -> row.JustifyContent = JustifyContent.End)),
        ("justify-between", () -> Three(row -> row.JustifyContent = JustifyContent.SpaceBetween)),
        ("justify-around", () -> Three(row -> row.JustifyContent = JustifyContent.SpaceAround)),
        ("justify-evenly", () -> Three(row -> row.JustifyContent = JustifyContent.SpaceEvenly)),
        ("align-start", () -> Three(row -> row.AlignItems = AlignItems.Start)),
        ("align-center", () -> Three(row -> row.AlignItems = AlignItems.Center)),
        ("align-end", () -> Three(row -> row.AlignItems = AlignItems.End)),
        ("align-stretch", () -> {
            let box = ElementHandle{}
            return Boxes(() -> Row{ Height: 50, Container{ Handle: box, Width: 10 } }, box)
        }),
        ("align-self", () -> {
            let boxes = Handles(4)
            return Boxes(() -> Row{
                Height: 50, AlignItems: AlignItems.End,
                Container{ Handle: boxes[0], Width: 10, Height: 10, AlignSelf: AlignSelf.Start },
                Container{ Handle: boxes[1], Width: 10, Height: 10, AlignSelf: AlignSelf.Center },
                Container{ Handle: boxes[2], Width: 10, Height: 10, AlignSelf: AlignSelf.End },
                Container{ Handle: boxes[3], Width: 10, AlignSelf: AlignSelf.Stretch },
            }, boxes)
        }),
        ("align-baseline", () -> {
            let boxes = Handles(2)
            Show(() -> Row{ AlignItems: AlignItems.Baseline, Text("a"){ Handle = boxes[0], FontFamily = "Test", FontSize = 10 }, Text("a"){ Handle = boxes[1], FontFamily = "Test", FontSize = 40 } })
            return Join(boxes[0].BorderBox.Y > 5, N(boxes[1].BorderBox.Y))
        }),
        ("grow", () -> {
            let boxes = Handles(3)
            return Boxes(() -> Row{ Width: 200, Height: 10, Container{ Handle: boxes[0], FlexGrow: 1 }, Container{ Handle: boxes[1], FlexGrow: 3 }, Container{ Handle: boxes[2], Width: 40 } }, boxes)
        }),
        ("shrink", () -> {
            let boxes = Handles(3)
            return Boxes(() -> Row{ Width: 250, Height: 10, Container{ Handle: boxes[0], Width: 200 }, Container{ Handle: boxes[1], Width: 200, FlexShrink: 3 }, Container{ Handle: boxes[2], Width: 50, FlexShrink: 0 } }, boxes)
        }),
        ("basis", () -> {
            let boxes = Handles(2)
            return Boxes(() -> Row{ Width: 200, Height: 10, Container{ Handle: boxes[0], FlexBasis: 50, Width: 10 }, Container{ Handle: boxes[1], FlexBasis: Length.Percent(25) } }, boxes)
        }),
        ("flex", () -> {
            let boxes = Handles(2)
            return Boxes(() -> Row{ Width: 300, Height: 10, Container{ Handle: boxes[0], Flex: 1, Width: 100 }, Container{ Handle: boxes[1], Flex: 2 } }, boxes)
        }),
        ("limits-while-flexing", () -> {
            let boxes = Handles(3)
            return Boxes(() -> Row{ Width: 300, Height: 10, Container{ Handle: boxes[0], Flex: 1, MaxWidth: 30 }, Container{ Handle: boxes[1], Flex: 1, MinWidth: 150 }, Container{ Handle: boxes[2], Flex: 1 } }, boxes)
        }),
        ("content-does-not-shrink", () -> {
            let box = ElementHandle{}
            return Boxes(() -> Row{ Width: 50, Height: 10, Container{ Handle: box, Flex: 1, Container{ Width: 80, FlexShrink: 0 } } }, box)
        }),
        ("wrap", () -> {
            let boxes = Handles(3)
            return Boxes(() -> Row{ Width: 200, FlexWrap: FlexWrap.Wrap, RowGap: 5, ColumnGap: 10, ...boxes.Select(box -> Block(box, 80, 10)) }, boxes)
        }),
        ("wrap-reverse", () -> {
            let boxes = Handles(3)
            return Boxes(() -> Row{ Width: 200, Height: 20, FlexWrap: FlexWrap.WrapReverse, ...boxes.Select(box -> Block(box, 80, 10)) }, boxes)
        }),
        ("align-the-lines", () -> string.Join(" ", []AlignContent{ AlignContent.Start, AlignContent.Center, AlignContent.End, AlignContent.SpaceBetween, AlignContent.SpaceAround, AlignContent.Stretch }.Select(align -> {
            let boxes = Handles(2)
            Show(() -> Row{ Width: 100, Height: 100, FlexWrap: FlexWrap.Wrap, AlignContent: align, ...boxes.Select(box -> Block(box, 80, 10)) })
            return "${N(boxes[0].BorderBox.Y)},${N(boxes[1].BorderBox.Y)}"
        }))),
        ("reverse-directions", () -> {
            let boxes = Handles(4)
            return Boxes(() -> Column(
                Container{ FlexDirection: FlexDirection.RowReverse, Width: 100, Height: 10, Block(boxes[0], 20, 10), Block(boxes[1], 30, 10) },
                Container{ FlexDirection: FlexDirection.ColumnReverse, Width: 100, Height: 50, Block(boxes[2], 20, 10), Block(boxes[3], 30, 10) }), boxes)
        }),
        ("gap-before-row-and-column-gap", () -> Three(row -> {
            row.Gap = 5
            row.ColumnGap = 9
            row.AlignItems = AlignItems.Start
        })),
        ("gap-in-percent", () -> Three(row -> {
            row.Gap = Length.Percent(10)
            row.AlignItems = AlignItems.Start
        })),
        ("right-to-left", () -> Three(row -> {
            row.Direction = Direction.RightToLeft
            row.AlignItems = AlignItems.Start
        })),
        ("start-and-end-spacing", () -> {
            let boxes = Handles(2)
            let make = (box ElementHandle, direction Direction) -> Container{ Width: 100, PaddingStart: 10, PaddingEnd: 20, Direction: direction, Container{ Handle: box, Height: 10, MarginStart: 5, MarginEnd: 7 } }
            return Boxes(() -> Column(make(boxes[0], Direction.LeftToRight), make(boxes[1], Direction.RightToLeft)), boxes)
        }),
        ("padding-border-and-content", () -> {
            let box = ElementHandle{}
            Show(() -> Container{ Handle: box, Width: 100, Height: 50, Padding: Edges(1, 2, 3, 4), BorderWidth: Edges(5, 6, 7, 8), AlignSelf: AlignSelf.Start })
            let content = box.ContentBox
            return Join(Box(box), "${N(content.X)},${N(content.Y)},${N(content.Width)},${N(content.Height)}")
        }),
        ("margin", () -> {
            let box = ElementHandle{}
            return Boxes(() -> Container{ Width: 100, Container{ Handle: box, Margin: Edges(1, 2, 3, 4), Height: 10 }, Container{ Height: 1 } }, box)
        }),
        ("negative-margin", () -> {
            let boxes = Handles(2)
            return Boxes(() -> Column{ Width: 100, Container{ Handle: boxes[0], Height: 20 }, Container{ Handle: boxes[1], Height: 20, Margin: Edges(-5, 0, 0, -3) } }, boxes)
        }),
        ("percent-of-the-parent", () -> {
            let box = ElementHandle{}
            return Boxes(() -> Container{ Width: 200, Height: 100, Container{ Handle: box, Width: Length.Percent(50), Height: Length.Percent(25), Padding: Length.Percent(10) } }, box)
        }),
        ("percent-of-an-open-parent", () -> {
            let box = ElementHandle{}
            return Boxes(() -> Container{ Width: 100, Height: 80, Container{ FlexShrink: 0, Container{ Handle: box, Height: Length.Percent(50), MinHeight: 7 } } }, box)
        }),
        ("units-of-the-window", () -> Join(Width(Length.Vw(10)), Width(Length.Vh(10)), Width(Length.Vmin(10)), Width(Length.Vmax(10)))),
        ("units-of-the-font", () -> Join(Width(Length.Em(2)), Width(Length.Rem(2)))),
        ("widths-from-the-content", () -> Join(Width(Length.MinContent), Width(Length.MaxContent), Width(Length.FitContent(60)), Width(Length.FitContent(500)), Width(Length.Auto))),
        ("least-beats-most", () -> {
            let box = ElementHandle{}
            return Boxes(() -> Container{ Handle: box, Width: 50, MinWidth: 80, MaxWidth: 60, Height: 100, MaxHeight: 40, AlignSelf: AlignSelf.Start }, box)
        }),
        ("ratio", () -> {
            let boxes = Handles(3)
            return Boxes(() -> Column{ AlignItems: AlignItems.Start, Container{ Handle: boxes[0], Width: 100, AspectRatio: 2 }, Container{ Handle: boxes[1], Height: 30, AspectRatio: 2 }, Container{ Handle: boxes[2], Width: 100, AspectRatio: 2, MaxHeight: 20 } }, boxes)
        }),
        ("absolute-edges", () -> {
            let boxes = Handles(4)
            let at = (i int32, change Action[Container]) -> {
                let box = Container{ Handle: boxes[i], Position: PositionType.Absolute }
                change(box)
                return box
            }
            return Boxes(() -> Container{
                Width: 200, Height: 100, Padding: 3,
                at(0, b -> {
                    b.Left = 10
                    b.Top = 5
                    b.Width = 20
                    b.Height = 10
                }),
                at(1, b -> {
                    b.Right = 10
                    b.Bottom = 5
                    b.Width = 20
                    b.Height = 10
                }),
                at(2, b -> b.Inset = 8),
                at(3, b -> {
                    b.Inset = Length.Percent(10)
                    b.Right = 0
                }),
            }, boxes)
        }),
        ("absolute-without-edges", () -> {
            let box = ElementHandle{}
            return Boxes(() -> Container{ Width: 50, Height: 50, Padding: 3, JustifyContent: JustifyContent.Center, Container{ Height: 10 }, Container{ Handle: box, Position: PositionType.Absolute, Width: 5, Height: 5 } }, box)
        }),
        ("absolute-skips-static-parents", () -> {
            let boxes = Handles(2)
            let make = (box ElementHandle, position PositionType) -> Container{ Position: PositionType.Relative, Height: 40, Container{ Width: 50, Height: 20, Margin: 10, Position: position, Container{ Handle: box, Position: PositionType.Absolute, Left: 0, Top: 0, Width: 5, Height: 5 } } }
            return Boxes(() -> Column(make(boxes[0], PositionType.Relative), make(boxes[1], PositionType.Static)), boxes)
        }),
        ("relative-offset", () -> {
            let boxes = Handles(2)
            return Boxes(() -> Column(Container{ Handle: boxes[0], Position: PositionType.Relative, Left: 5, Top: 6, Width: 10, Height: 10 }, Block(boxes[1], 10, 10)), boxes)
        }),
        ("display-none", () -> {
            let boxes = Handles(3)
            Show(() -> Row{ Gap: 5, Block(boxes[0], 10, 10), Container{ Handle: boxes[1], Width: 10, Height: 10, Display: Display.None }, Block(boxes[2], 10, 10) })
            return Join(Box(boxes[2]), boxes[1].IsMounted, Box(boxes[1]))
        }),
        ("visibility-hidden", () -> {
            let boxes = Handles(2)
            return Boxes(() -> Row(Container{ Handle: boxes[0], Width: 10, Height: 10, Visibility: Visibility.Hidden }, Block(boxes[1], 10, 10)), boxes)
        }),
        ("transform-keeps-the-layout", () -> {
            let boxes = Handles(2)
            Show(() -> Column{ AlignItems: AlignItems.Start, Container{ Handle: boxes[0], Width: 20, Height: 20, Transform: Transform(Length.Percent(50), 5, 0, 2) }, Block(boxes[1], 10, 10) })
            let raw = boxes[0].RawBorderBox
            return Join(Box(boxes[0]), "${N(raw.X)},${N(raw.Y)},${N(raw.Width)},${N(raw.Height)}", Box(boxes[1]))
        }),
        ("size-changes-with-the-window", () -> {
            let box = ElementHandle{}
            let host = Show(() -> Container{ Handle: box, Flex: 1 })
            let before = Box(box)
            host.Resize(200, 100, 200, 100)
            host.RenderFrame()
            return Join(before, Box(box))
        }),
        ("scale-of-the-window", () -> {
            let box = ElementHandle{}
            let host = Show(Page(() -> Container{ Handle: box, Width: Length.Percent(50), Height: 10.3 }), 200, 100, 2)
            let picture = host.Capture()
            let before = Box(box)
            host.Window!!.UiScale = 2
            host.RenderFrame()
            return Join(before, picture.Width, picture.Height, Box(box))
        }),
        ("grid-fixed-and-shared", () -> Laid(Grid(GridTrack.Fixed(50), GridTrack.Fr(), GridTrack.Fr(2)), 4, sized: true)),
        ("grid-content-tracks", () -> Laid(Grid(GridTrack.Auto(), GridTrack.MinContent(), GridTrack.MaxContent(30), GridTrack.Fr()), 4, sized: true)),
        ("grid-rows-and-gap", () -> {
            let boxes = Handles(4)
            return Boxes(() -> Container{ Width: 210, Height: 100, ColumnGap: 10, RowGap: 4, Layout: Grid([]GridTrack{ GridTrack.Fr(), GridTrack.Fr() }, []GridTrack{ GridTrack.Fixed(20), GridTrack.Fr() }), ...boxes.Select(box -> Container{ Handle: box }) }, boxes)
        }),
        ("grid-places", () -> Laid(Grid(GridTrack.Repeat(3, GridTrack.Fixed(30))){ AutoRows = GridTrack.Fixed(20) }, 4, (child, i) -> switch i {
            case 0: Grid.Place(child, column: 2, row: 1)
            case 1: Grid.Span(child, columns: 2)
            case 2: Grid.Span(child, rows: 2)
            default: child
        }, sized: true)),
        ("grid-aligns", () -> Laid(Grid(GridTrack.Fixed(60)){ AutoRows = GridTrack.Fixed(30), HorizontalAlign = LayoutAlign.Center, VerticalAlign = LayoutAlign.End }, 2, (child, i) -> i == 0 ? child : Grid.Align(child, LayoutAlign.End, LayoutAlign.Start))),
        ("grid-by-columns", () -> Laid(Grid{ Rows: []GridTrack{ GridTrack.Fixed(20), GridTrack.Fixed(20) }, AutoColumns: GridTrack.Fixed(30), Flow: GridFlow.Column }, 3, sized: true)),
        ("grid-dense", () -> {
            let place = (child Blob, i int32) -> i == 1 ? Grid.Span(child, columns: 2) : child
            let make = (dense bool) -> Grid(GridTrack.Repeat(2, GridTrack.Fixed(20))){ AutoRows = GridTrack.Fixed(10), Dense = dense }
            return Join(Laid(make(false), 3, place, sized: true), "|", Laid(make(true), 3, place, sized: true))
        }),
        ("grid-as-many-as-fit", () -> Join(Laid(Grid.AutoFill(60), 2, sized: true), "|", Laid(Grid.AutoFit(60), 2, sized: true))),
        ("grid-hidden-child", () -> {
            let boxes = Handles(2)
            return Boxes(() -> Container{ Width: 100, Layout: Grid(GridTrack.Fr(), GridTrack.Fr()), Container{ Display: Display.None }, Container{ Handle: boxes[0], Height: 5 }, Container{ Handle: boxes[1], Height: 5 } }, boxes)
        }),
        ("grid-right-to-left", () -> {
            let boxes = Handles(2)
            return Boxes(() -> Container{ Width: 100, Direction: Direction.RightToLeft, Layout: Grid(GridTrack.Fixed(20), GridTrack.Fixed(30)), ...boxes.Select(box -> Container{ Handle: box, Height: 5 }) }, boxes)
        }),
        ("dock-edges", () -> Laid(Dock.Default, 5, (child, i) -> switch i {
            case 0: Dock.Top(child)
            case 1: Dock.Left(child)
            case 2: Dock.Right(child)
            case 3: Dock.Bottom(child)
            default: child
        }, sized: true)),
        ("dock-keeps-the-last-size", () -> Laid(Dock(lastChildFill: false), 2, (child, i) -> i == 0 ? Dock.Start(child) : Dock.Place(child, DockEdge.End), sized: true)),
        ("dock-right-to-left", () -> {
            let boxes = Handles(2)
            return Boxes(() -> Container{ Width: 100, Height: 10, Direction: Direction.RightToLeft, Layout: Dock.Default, Dock.Start(Container{ Handle: boxes[0], Width: 20 }), Dock.Fill(Container{ Handle: boxes[1] }) }, boxes)
        }),
        ("overlay-places", () -> Laid(Overlay.Center, 3, (child, i) -> switch i {
            case 1: Overlay.Place(child, LayoutAlign.End, LayoutAlign.Start)
            case 2: Overlay.Place(child, LayoutAlign.Start)
            default: child
        })),
        ("overlay-size", () -> {
            let boxes = Handles(2)
            Show(() -> Container(Container{ Handle: boxes[1], Layout: Overlay.Default, AlignSelf: AlignSelf.Start, Container{ Handle: boxes[0], Width: 50, Height: 20 }, Overlay.Place(Container{ Width: 200, Height: 90 }, ignoreSize: true) }))
            return Box(boxes[1])
        }),
        ("sized-gets-the-space", () -> {
            var seen = ""
            let width = State[int32](100)
            let host = Show(() -> Container{ Width: width.Value, Height: 50, Sized((size LayoutSize) -> {
                seen += "${N(size.Width)}x${N(size.Height)} "
                return Container{}
            }){ Flex = 1 } })
            width.Value = 80
            Frames(host, 2)
            return seen.TrimEnd()
        }),
        ("sized-with-a-key", () -> {
            var builds = 0
            let host = Show(() -> Sized((size LayoutSize) -> size.Width < 90 ? 1 : 0, (wide int32) -> {
                builds++
                return Text("$wide")
            }){ Flex = 1 })
            host.Resize(95, 50, 95, 50)
            Frames(host, 2)
            let same = builds
            host.Resize(80, 50, 80, 50)
            Frames(host, 2)
            return Join(same, builds, Shown(host))
        }),
        ("custom-layout", () -> Laid(Stairs{}, 3)),
        ("custom-layout-measures", () -> {
            let box = ElementHandle{}
            return Boxes(() -> Container(Container{ Handle: box, Layout: Stairs{}, AlignSelf: AlignSelf.Start, Padding: 3, Container{ Width: 20, Height: 10 }, Container{ Width: 20, Height: 10 } }), box)
        }),
        ("custom-layout-values", () -> {
            let boxes = Handles(2)
            return Boxes(() -> Container{ Layout: Stairs{}, Width: 200, Height: 100, Stairs.Step.Set(Container{ Handle: boxes[0], Width: 5, Height: 5 }, 50), Container{ Handle: boxes[1], Width: 5, Height: 5 } }, boxes)
        }),
        ("layout-key", () -> {
            let key = LayoutKey[int32](7)
            let box = Container{}
            let before = Join(key.Has(box), key.Get(box), key.Default)
            key.Set(box, 9)
            return Join(before, key.Has(box), key.Get(box), key.Clear(box), key.Clear(box), key.Get(box))
        }),
        ("custom-layout-context", () -> {
            var seen = ""
            Show(() -> Container{ Width: 200, Height: 100, ColumnGap: 3, RowGap: 4, Direction: Direction.RightToLeft, Layout: Probe((text string) -> seen = text), Container{ Width: 30, Height: 10, Display: Display.None }, Text("a"){ FontFamily = "Test", FontSize = 20 } })
            return seen
        }),
        ("custom-layout-error", () -> {
            let page = Page(() -> Container{ Width: 10, Height: 10, Layout: Probe((_ string) -> throw FormatException("layout")) }){ OnFailed = error -> Text(error.Message) }
            let host = Show(page)
            host.RenderFrame()
            return Shown(host)
        }),
        ("z-order-in-the-picture", () -> {
            let at = (color Color, z int32?) -> Container{ Position: PositionType.Absolute, Width: 50, Height: 50, BackgroundColor: color, ZIndex: z }
            let red = Color.Rgb(255, 0, 0)
            let blue = Color.Rgb(0, 0, 255)
            return Join(Colors(() -> Container(at(red, nil), at(blue, nil)), 5, 5), Colors(() -> Container(at(red, 1), at(blue, nil)), 5, 5), Colors(() -> Container(at(red, nil), at(blue, -1)), 5, 5))
        }),
        ("overflow-cuts", () -> {
            let make = (overflow Overflow) -> Container{ Width: 50, Height: 50, Overflow: overflow, Container{ Width: 100, Height: 100, FlexShrink: 0, BackgroundColor: Color.Black } }
            return Join(Colors(() -> make(Overflow.Visible), 70, 20, 20, 20), Colors(() -> make(Overflow.Hidden), 70, 20, 20, 20), Colors(() -> make(Overflow.Scroll), 70, 20, 20, 20))
        }),
        ("fractions-meet", () -> {
            let boxes = Handles(3)
            Show(() -> Row{ Width: 100, Height: 10, ...boxes.Select(box -> Container{ Handle: box, Flex: 1 }) })
            return Join(boxes[0].BorderBox.Right == boxes[1].BorderBox.X, boxes[1].BorderBox.Right == boxes[2].BorderBox.X, N(boxes[2].BorderBox.Right))
        })
    }
}

// Puts each child below and right of the one before it.
class Stairs : LayoutAlgorithm {
    shared {
        let Step LayoutKey[float64] = LayoutKey[float64](10)
    }

    func Measure(context LayoutContext, available LayoutSize) LayoutSize {
        var width float64 = 0
        var height float64 = 0
        for i in 0 ... context.ChildCount {
            let size = context.MeasureChild(i, available)
            width += size.Width
            height += size.Height
        }
        return LayoutSize(width, height)
    }

    func Arrange(context LayoutContext, finalSize LayoutSize) {
        var at float64 = 0
        for i in 0 ... context.ChildCount {
            let size = context.MeasureChild(i, finalSize)
            context.ArrangeChild(i, ElementRect(at, at, size.Width, size.Height))
            at += context.GetChildTrait(i, Step)
        }
    }
}

// Reports what a layout can read.
class Probe(report Action[string]) : LayoutAlgorithm {
    func Measure(context LayoutContext, available LayoutSize) LayoutSize -> available

    func Arrange(context LayoutContext, finalSize LayoutSize) {
        report(context.ChildCount == 0 ? "" : Join(context.ChildCount, context.ChildDisplay(0), N(context.ColumnGap), N(context.RowGap), context.Direction, N(context.PixelDensity),
            N(context.ResolveLength(Length.Percent(10), LayoutAxis.Horizontal)!!), N(context.ResolveLength(Length.Percent(10), LayoutAxis.Vertical)!!), context.ResolveLength(Length.Auto, LayoutAxis.Vertical) == nil,
            context.MeasureChildBaseline(1, LayoutConstraint.Unbounded, LayoutConstraint.Unbounded) > 0, context.HasChildTrait(0, Stairs.Step), context.Scratch[List[int32]]() == context.Scratch[List[int32]]()))
        for i in 0 ... context.ChildCount { context.ArrangeChild(i, default(ElementRect)) }
    }
}
