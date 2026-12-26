package GooCases

import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import System.IO
import System.Linq
import System.Threading.Tasks

shared class Elements {
    // A list of 1000 rows of 20 units in a window of 100 units.
    private func List(row Func[int32, Blob], change Action[Virtual]? = nil) (HeadlessWindowHost, ElementHandle) {
        let list = ElementHandle{}
        return (Show(() -> {
            let rows = Virtual.List(1000, 20, row)
            rows.Handle = list
            rows.Flex = 1
            change?.Invoke(rows)
            return rows
        }, 200, 100), list)
    }

    // A box of 100 units that scrolls 1000 units of content.
    private func Scroller(change Action[Container]? = nil) (HeadlessWindowHost, ElementHandle) {
        let box = ElementHandle{}
        return (Show(() -> {
            let scroller = Container{ Handle: box, Width: 100, Height: 100, Overflow: Overflow.Scroll, ...Enumerable.Range(0, 10).Select(i -> Container{ Key: "$i", Width: 100, Height: 100, FlexShrink: 0 }) }
            change?.Invoke(scroller)
            return scroller
        }), box)
    }

    // A menu under a button of 50 by 20 units at 100, 100.
    private func Menu(placement PortalPlacement, change Action[Portal]? = nil, left float64 = 100, top float64 = 100) string {
        let button = ElementHandle{}
        let menu = ElementHandle{}
        Show(() -> {
            let portal = Portal{ Handle: menu, Anchor: button, Placement: placement, Container{ Width: 80, Height: 40 } }
            change?.Invoke(portal)
            return Container{ Flex: 1, Container{ Handle: button, Position: PositionType.Absolute, Left: left, Top: top, Width: 50, Height: 20 }, portal }
        })
        return Box(menu)
    }

    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("list-builds-what-is-visible", () -> {
            let built = HashSet[int32]{}
            let (_, list) = List(i -> {
                built.Add(i)
                return Text("$i")
            })
            return Join(built.Count < 30, built.Contains(4), built.Contains(500), N(list.ScrollRange.Y))
        }),
        ("list-scrolls-to-an-item", () -> {
            let row = ElementHandle{}
            let (host, list) = List(i -> Container{ Handle: i == 500 ? row : nil, Height: 20 })
            let found = list.ScrollToItem("500")
            Frames(host, 5)
            let start = Join(found, N(list.ScrollOffset.Y), Box(row))
            list.ScrollToItem("500", ScrollAlignment.End)
            Frames(host, 5)
            let end = N(list.ScrollOffset.Y)
            list.ScrollToItem("500", ScrollAlignment.Center)
            Frames(host, 5)
            let center = N(list.ScrollOffset.Y)
            list.ScrollToItem("503", ScrollAlignment.Nearest)
            Frames(host, 5)
            return Join(start, end, center, N(list.ScrollOffset.Y))
        }),
        ("list-offset-of-an-item", () -> {
            let (_, list) = List(i -> Container{})
            return Join(N(list.ScrollOffsetOf("700")!!.Y), N(list.ScrollOffsetOf("700", ScrollAlignment.End)!!.Y), list.ScrollOffsetOf("nothing") == nil, list.VisibleAnchor!!.Key)
        }),
        ("list-with-many-heights", () -> {
            let list = ElementHandle{}
            let third = ElementHandle{}
            Show(() -> Virtual(100, i -> 10 + i, i -> Container{ Handle: i == 3 ? third : nil, Height: 10 + i }){ Handle = list, Flex = 1 })
            return Join(Box(third), N(list.ScrollOffsetOf("10")!!.Y))
        }),
        ("list-sideways", () -> {
            let list = ElementHandle{}
            let third = ElementHandle{}
            Show(() -> Virtual(100, 50, i -> Container{ Handle: i == 3 ? third : nil }, LayoutAxis.Horizontal){ Handle = list, Flex = 1 })
            return Join(N(third.BorderBox.X), N(third.BorderBox.Width), N(list.ScrollRange.X), N(list.ScrollRange.Y))
        }),
        ("list-gap", () -> {
            let third = ElementHandle{}
            let (_, list) = List(i -> Container{ Handle: i == 3 ? third : nil, Height: 20 }, rows -> rows.Gap = 5)
            return Join(N(third.BorderBox.Y), N(list.ScrollRange.Y))
        }),
        ("list-follows-state", () -> {
            let state = State[string]("a")
            let page = Page(() -> Virtual(1, 20, i -> Text("${state.Value}$i")){ Flex = 1 })
            let host = Show(page)
            state.Value = "b"
            host.RenderFrame()
            return Join(Shown(host), page.Builds)
        }),
        ("list-keeps-its-place", () -> {
            let count = State[int32](1000)
            let list = ElementHandle{}
            let host = Show(() -> Virtual(count.Value, 20, i -> Container{ Height: 20 }){ Handle = list, Flex = 1 }, 200, 100)
            list.JumpTo(y: 5000)
            host.RenderFrame()
            count.Value = 1100
            Frames(host, 3)
            let kept = N(list.ScrollOffset.Y)
            count.Value = 10
            Frames(host, 3)
            return Join(kept, N(list.ScrollOffset.Y))
        }),
        ("list-anchor", () -> {
            let (host, list) = List(i -> Container{ Height: 20 })
            let found = list.RestoreAnchor(VirtualScrollAnchor("40", Point(0, 5)))
            Frames(host, 3)
            return Join(found, N(list.ScrollOffset.Y), list.RestoreAnchor(VirtualScrollAnchor("nothing", default(Point))))
        }),
        ("list-without-a-source", () -> Error(() -> Show(() -> Virtual{}))),
        ("own-list-source", () -> {
            let log = List[string]{}
            let host = Show(() -> Virtual(Ladder(log)){ Flex = 1 })
            return Join(Shown(host), log.Contains("commit"), Error(() -> Ladder.Last!!.ItemCount), Error(() -> Ladder.Last!!.Add(default(VirtualItem))))
        }),
        ("scroll-by-code", () -> {
            let (host, box) = Scroller()
            let jumped = box.JumpTo(y: 250)
            host.RenderFrame()
            let jump = N(box.ScrollOffset.Y)
            box.ScrollBy(dy: 100)
            Frames(host, 120)
            let by = N(box.ScrollOffset.Y)
            box.ScrollTo(y: 50)
            Frames(host, 120)
            let to = N(box.ScrollOffset.Y)
            box.ScrollToEnd()
            Frames(host, 120)
            return Join(jumped, jump, by, to, N(box.ScrollOffset.Y), box.IsAtEndY, N(box.ScrollRange.Y))
        }),
        ("scroll-past-the-end", () -> {
            let (host, box) = Scroller()
            box.JumpTo(y: 5000)
            host.RenderFrame()
            let end = N(box.ScrollOffset.Y)
            box.JumpTo(y: 0)
            host.RenderFrame()
            return Join(end, N(box.ScrollOffset.Y), Error(() -> box.JumpTo(y: -5)))
        }),
        ("scroll-into-view", () -> {
            let outer = ElementHandle{}
            let inner = ElementHandle{}
            let target = ElementHandle{}
            let host = Show(() -> Container{
                Handle: outer, Height: 100, Width: 100, OverflowY: Overflow.Scroll,
                Container{ Height: 300, FlexShrink: 0 },
                Container{ Handle: inner, Height: 100, FlexShrink: 0, OverflowY: Overflow.Scroll, Container{ Height: 200, FlexShrink: 0 }, Container{ Handle: target, Height: 20, FlexShrink: 0 } },
            })
            target.ScrollIntoView()
            Frames(host, 120)
            return Join(N(inner.ScrollOffset.Y), N(outer.ScrollOffset.Y), target.BorderBox.Y >= 0 && target.BorderBox.Bottom <= 100)
        }),
        ("scroll-with-the-wheel", () -> {
            let (host, box) = Scroller()
            Wheel(host, 50, 50, 0, -1)
            let one = box.ScrollOffset.Y
            Wheel(host, 50, 50, 0, 1)
            return Join(one > 0, N(box.ScrollOffset.Y))
        }),
        ("scroll-inside-a-scroll", () -> {
            let outer = ElementHandle{}
            let inner = ElementHandle{}
            let box = ElementHandle{}
            let host = Show(() -> Container{
                Handle: outer, Width: 100, Height: 100, OverflowY: Overflow.Scroll, BackgroundColor: Color.White,
                Container{ Handle: inner, Width: 100, Height: 50, FlexShrink: 0, OverflowX: Overflow.Scroll, Margin: Edges(150, 0, 0, 0), Container{ Handle: box, Width: 400, Height: 50, FlexShrink: 0, BackgroundColor: Color.Black } },
                Container{ Height: 300, FlexShrink: 0 },
            })
            outer.JumpTo(y: 100)
            host.RenderFrame()
            return Join(Pixel(host.Capture(), 50, 70), N(inner.ScrollRange.X), N(inner.ScrollRange.Y))
        }),
        ("scrollbar-takes-space", () -> {
            let width = (bar Scrollbar) -> {
                let row = ElementHandle{}
                Show(() -> Container{ Width: 100, Height: 100, OverflowY: Overflow.Scroll, Scrollbar: bar, Container{ Handle: row, Height: 500, FlexShrink: 0 } })
                return N(row.BorderBox.Width)
            }
            return Join(width(Scrollbar.Default), width(Scrollbar.Hidden), width(Scrollbar{ ReserveSpace: true, Thickness: 20 }))
        }),
        ("scrollbar-is-visible", () -> {
            let make = (visibility ScrollbarVisibility) -> Container{ Width: 100, Height: 100, OverflowY: Overflow.Scroll, Scrollbar: Scrollbar{ Visibility: visibility, Thickness: 20, Inset: 0, ThumbColor: Color.Rgb(255, 0, 0), TrackColor: Color.Rgb(0, 0, 255) }, Container{ Height: 500, FlexShrink: 0 } }
            return Join(Colors(() -> make(ScrollbarVisibility.Always), 90, 10, 90, 90), Colors(() -> make(ScrollbarVisibility.Hidden), 90, 10))
        }),
        ("scrollbar-drag", () -> {
            let (host, box) = Scroller(scroller -> {
                scroller.OverflowX = Overflow.Hidden
                scroller.Scrollbar = Scrollbar{ Visibility: ScrollbarVisibility.Always, Thickness: 20, Inset: 0 }
            })
            Move(host, 90, 5)
            Down(host, 90, 5)
            Move(host, 90, 50)
            Move(host, 90, 200)
            let end = box.IsAtEndY
            Up(host, 90, 200)
            return Join(end, N(box.ScrollOffset.Y))
        }),
        ("menu-places", () -> string.Join(" ", []PortalPlacement{
            PortalPlacement.Bottom, PortalPlacement.BottomStart, PortalPlacement.BottomEnd, PortalPlacement.Top, PortalPlacement.TopStart, PortalPlacement.TopEnd,
            PortalPlacement.Left, PortalPlacement.LeftStart, PortalPlacement.LeftEnd, PortalPlacement.Right, PortalPlacement.RightStart, PortalPlacement.RightEnd
        }.Select(place -> Menu(place)))),
        ("menu-flips-and-stays-inside", () -> Join(Menu(PortalPlacement.BottomStart, top: 270), Menu(PortalPlacement.TopStart, top: 10), Menu(PortalPlacement.BottomStart, left: 380), Menu(PortalPlacement.RightStart, left: 330))),
        ("menu-limits", () -> Join(Menu(PortalPlacement.BottomStart, portal -> portal.AnchorRect = ElementRect(10, 5, 5, 5)), Menu(PortalPlacement.BottomStart, portal -> portal.CollisionBounds = ElementRect(0, 0, 150, 200)))),
        ("menu-without-an-anchor", () -> {
            let free = ElementHandle{}
            let lost = ElementHandle{}
            Show(() -> Container{ Padding: 30, Overflow: Overflow.Hidden, Width: 50, Height: 50, Portal{ Handle: free, Container{ Width: 10, Height: 10 } }, Portal{ Handle: lost, Anchor: ElementHandle{}, Container{ Width: 10, Height: 10 } } })
            return Join("${N(free.BorderBox.X)},${N(free.BorderBox.Y)}", lost.IsMounted)
        }),
        ("menu-above-the-page", () -> Colors(() -> Container(
            Portal{ ZIndex: 2, Container{ Width: 50, Height: 50, BackgroundColor: Color.Rgb(255, 0, 0) } }, Portal{ ZIndex: 1, Container{ Width: 50, Height: 80, BackgroundColor: Color.Rgb(0, 255, 0) } },
            Container{ Width: 50, Height: 100, BackgroundColor: Color.Rgb(0, 0, 255) }), 25, 25, 25, 70, 25, 90)),
        ("menu-dismiss", () -> {
            var log = ""
            let isOpen = State[bool](true)
            let menu = () -> Portal{
                Position: PositionType.Absolute, Left: 0, Top: 0,
                OnDismiss: reason -> {
                    log += "$reason "
                    isOpen.Value = false
                },
                Container{ Width: 50, Height: 50 },
            }
            let host = Show(() -> Container(Button(() -> log += "button "){ Width = 400, Height = 300 }, isOpen.Value ? Blob(menu()) : Container{}))
            Click(host, 25, 25)
            log += "| "
            Click(host, 200, 200)
            isOpen.Value = true
            host.RenderFrame()
            Press(host, Key.Escape)
            return log.TrimEnd()
        }),
        ("menu-scrim", () -> {
            let host = Show(() -> Container{ Width: 400, Height: 300, BackgroundColor: Color.White, Portal{ Scrim: Color.Rgba(0, 0, 0, 128), Position: PositionType.Absolute, Left: 100, Top: 100, Container{ Width: 50, Height: 50 } } })
            let gray = Pixel(host.Capture(), 5, 5)
            return gray != "ffffff" && gray != "000000" ? "dark" : gray
        }),
        ("menu-hides-with-its-anchor", () -> {
            let box = ElementHandle{}
            let button = ElementHandle{}
            let menu = ElementHandle{}
            let host = Show(() -> Container{
                Width: 400, Height: 300, BackgroundColor: Color.White,
                Container{ Handle: box, Width: 100, Height: 100, OverflowY: Overflow.Scroll, Container{ Handle: button, Height: 20, FlexShrink: 0 }, Container{ Height: 500, FlexShrink: 0 } },
                Portal{ Handle: menu, Anchor: button, HideWhenAnchorClipped: true, Container{ Width: 80, Height: 40, BackgroundColor: Color.Rgb(255, 0, 0) } },
            })
            let before = Pixel(host.Capture(), 10, 40)
            box.JumpTo(y: 100)
            host.RenderFrame()
            host.RenderFrame()
            return Join(before, Pixel(host.Capture(), 10, 40), Pixel(host.Capture(), 10, 10), menu.IsMounted)
        }),
        ("handle-without-an-element", () -> {
            let handle = ElementHandle{}
            return Join(handle.IsMounted, handle.Activate(), handle.ScrollTo(y: 5), handle.ScrollIntoView(), handle.CancelGestures(), handle.IsFocused, Box(handle))
        }),
        ("handle-focus-before-the-mount", () -> {
            let handle = ElementHandle{}
            let stored = handle.Focus()
            Show(() -> Row(Button{}, Button{ Handle: handle })).RenderFrame()
            return Join(stored, handle.IsFocused)
        }),
        ("handle-on-two-elements", () -> {
            let handle = ElementHandle{}
            return Error(() -> Show(() -> Row(Container{ Handle: handle }, Container{ Handle: handle })))
        }),
        ("handle-changes", () -> {
            let handle = ElementHandle{}
            let width = State[int32](50)
            let log = List[string]{}
            handle.MetricsChanged += metrics -> log.Add("${metrics.IsMounted}:${N(metrics.BorderBox.Width)}")
            let host = Show(() -> width.Value == 0 ? Blob(Text("a")) : Container{ Handle: handle, Width: width.Value, Height: 5 })
            host.RenderFrame()
            width.Value = 70
            Frames(host, 2)
            Frames(host, 2)
            width.Value = 0
            Frames(host, 2)
            return string.Join(" ", log)
        }),
        ("picture-size", () -> {
            let a = ElementHandle{}
            let b = ElementHandle{}
            let c = ElementHandle{}
            let picture = Fill(Color.White, 40, 20)
            return Boxes(() -> Column{ AlignItems: AlignItems.Start, Image(picture){ Handle = a }, Image(picture){ Handle = b, Width = 100 }, Image(picture){ Handle = c, PixelsPerUnit = 2 } }, a, b, c)
        }),
        ("picture-fit", () -> string.Join(" | ", []ContentFit{ ContentFit.Fill, ContentFit.Contain, ContentFit.Cover, ContentFit.None }.Select(fit -> Colors(() -> Image(Fill(Color.Rgb(255, 0, 0), 40, 20), fit){ Width = 100, Height = 100 }, 50, 50, 50, 5, 5, 50, 5, 5)))),
        ("picture-while-loading", () -> {
            let gate = TaskCompletionSource[ImageSource]{}
            let source = ImageSource.FromAsync(_ -> gate.Task)
            let host = Show(() -> Image(source){ Width = 50, Height = 50, Placeholder = Text("loading"), Fallback = Text("failed") })
            host.RenderFrame()
            let loading = Shown(host)
            gate.SetResult(Fill(Color.Rgb(255, 0, 0)))
            Wait(host, () -> host.Find(AccessibilityRole.Text) == nil)
            return Join(loading, Shown(host), Pixel(host.Capture(), 25, 25))
        }),
        ("picture-that-fails", () -> {
            var errors = 0
            let source = ImageSource.FromAsync(_ -> Task.FromException[ImageSource](IOException("gone")))
            let host = Show(() -> Image(source){ Width = 50, Height = 50, Fallback = Text("failed"), OnLoadFailed = _ -> errors++ })
            Wait(host, () -> errors > 0 && host.Find(AccessibilityRole.Text) != nil)
            return Join(Shown(host), errors)
        }),
        ("picture-reads-and-writes", () -> {
            let picture = Fill(Color.Rgba(200, 100, 50, 255), 8, 4)
            let copy = ImageSource.FromBytes(picture.EncodePng())
            let pixels = [8 * 4 * 4]uint8
            copy.CopyPixels(pixels)
            let crop = copy.Crop(1, 1, 3, 2)
            let small = copy.Resize(4, 2)
            return Join(copy.Width, copy.Height, pixels[0], pixels[1], pixels[2], pixels[3], crop.Width, crop.Height, small.Width, small.Height, Error(() -> copy.Crop(5, 0, 5, 1)))
        }),
        ("picture-from-bad-bytes", () -> Join(ImageSource.TryDecode([]uint8{ 1, 2, 3 }) == nil, Error(() -> ImageSource.FromBytes([]uint8{ 1, 2, 3 })) != "None", Error(() -> ImageSource(2, 2, [3]uint8)))),
        ("picture-limits", () -> Error(() -> ImageSource.FromBytes(Fill(Color.White, 64, 64).EncodePng(), ImageDecodeOptions{ MaxPixelsPerSide: 32 }))),
        ("picture-thumbnail", () -> {
            let small = ImageSource.FromBytes(Fill(Color.White, 64, 32).EncodePng(), ImageDecodeOptions.Thumbnail(16, 16))
            return Join(small.Width, small.Height)
        }),
        ("picture-dispose", () -> {
            let picture = Fill(Color.White)
            picture.Dispose()
            picture.Dispose()
            return Join(picture.IsDisposed, Error(() -> picture.EncodePng()))
        }),
        ("picture-that-changes", () -> {
            let source = DynamicImageSource()
            let host = Show(() -> Image(source){ Width = 50, Height = 50 })
            let empty = source.HasImage
            source.Publish(1, 1, []uint8{ 255, 0, 0, 255 })
            host.RenderFrame()
            let red = Pixel(host.Capture(), 25, 25)
            source.Publish(1, 1, []uint8{ 0, 255, 0, 255 })
            host.RenderFrame()
            let green = Pixel(host.Capture(), 25, 25)
            source.Clear()
            return Join(empty, red, green, source.HasImage)
        }),
        ("picture-as-a-background", () -> Colors(() -> Container{ Width: 50, Height: 50, BackgroundColor: Color.Rgb(0, 0, 255), BackgroundImageSource: Fill(Color.Rgb(255, 0, 0), 40, 20), BackgroundImageFit: ContentFit.Contain }, 25, 25, 25, 2)),
        ("svg-size-and-colors", () -> {
            let svg = SvgSource.Parse(`<svg viewBox="0 0 40 20"><rect width="20" height="20" fill="#ff0000"/><circle cx="30" cy="10" r="9" fill="currentColor"/></svg>`)
            let box = ElementHandle{}
            let picture = Colors(() -> Container{ AlignItems: AlignItems.Start, Svg(svg){ Handle = box, Width = 80, Color = Color.Rgb(0, 255, 0) } }, 10, 10, 60, 20, 41, 1)
            return Join(N(svg.ViewBoxWidth), N(svg.ViewBoxHeight), Box(box), picture)
        }),
        ("svg-transform-of-the-root", () -> Colors(() -> Svg(SvgSource.Parse(`<svg viewBox="0 0 100 100" transform="translate(30 0)"><rect x="10" y="10" width="20" height="20" fill="black"/></svg>`)){ Width = 100, Height = 100 }, 20, 20, 50, 20)),
        ("svg-bad-text", () -> Join(Error(() -> SvgSource.Parse("<svg")), Error(() -> SvgSource.Parse("")))),
        ("text-spans-and-content", () -> {
            let text = Text(TextSpan("a", Style{ FontWeight: 700 }), "b")
            let before = Join(text.Content, text.StyleRanges.Count)
            text.Content = "new"
            return Join(before, text.Content, text.StyleRanges.Count)
        }),
        ("disabled-reaches-the-children", () -> {
            var clicks = 0
            let host = Show(() -> Container{ Disabled: true, Button(() -> clicks++){ Width = 50, Height = 50 } })
            Click(host, 20, 20)
            return Join(clicks, host.Find(AccessibilityRole.Button)!!.Disabled)
        }),
        ("hidden-elements-take-no-input", () -> {
            var clicks = 0
            let host = Show(() -> Button(() -> clicks++){ Width = 50, Height = 50, Visibility = Visibility.Hidden })
            Click(host, 20, 20)
            return Join(clicks, host.Find(AccessibilityRole.Button) == nil)
        }),
        ("button-without-a-handler", () -> {
            let host = Show(() -> Button(Text("a")))
            host.Click(AccessibilityRole.Button)
            return host.Find(AccessibilityRole.Button)!!.Name
        }),
        ("deep-tree", () -> {
            let box = ElementHandle{}
            return Boxes(() -> {
                var inner Blob = Container{ Handle: box, Width: 5, Height: 5 }
                for _ in 0 ... 50 { inner = Container(inner) }
                return inner
            }, box)
        })
    }
}

// A list source with one row per 50 units.
class Ladder(log List[string]) : VirtualSource {
    shared {
        var Last VirtualOutput?
    }

    func State(current VirtualState?) VirtualState -> current ?? Ladder.Rows(log)

    class Rows(log List[string]) : VirtualState {
        override func NeedsRealize(viewport VirtualViewport) bool -> Last == nil || log.Count == 0

        override func Realize(viewport VirtualViewport, output VirtualOutput) {
            Last = output
            output.ContentSize = LayoutSize(100, 500)
            output.ItemCount = 10
            output.Add(VirtualItem("row", 3, 0, 150, Text("row"), 100, 50))
        }

        override func Commit() { log.Add("commit") }
        override func Cancel() { log.Add("cancel") }
        override func OffsetOf(viewport VirtualViewport, key string) Point? -> nil
        override func BoundsOf(viewport VirtualViewport, key string) ElementRect? -> nil
        override func Dispose() { log.Add("dispose") }
    }
}
