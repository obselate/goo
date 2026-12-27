package GooTests

import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import System.IO
import System.Linq
import System.Text

internal sealed class FlexLayoutCell : Cell {
    internal let A ElementHandle = ElementHandle()
    internal let B ElementHandle = ElementHandle()
    internal let C ElementHandle = ElementHandle()
    internal let Abs ElementHandle = ElementHandle()
    internal let Aspect ElementHandle = ElementHandle()

    protected override func Build() Blob -> Container{
        Width: Length.Px(300),
        Height: Length.Px(200),
        Children: []Blob{
            Row{
                Width: Length.Px(300),
                Height: Length.Px(60),
                Gap: Length.Px(10),
                AlignItems: AlignItems.Center,
                Children: []Blob{
                    Container{ Handle: A, Width: Length.Px(50), Height: Length.Px(40) },
                    Container{ Handle: B, FlexGrow: 1.0, Height: Length.Px(40) },
                    Container{ Handle: C, FlexGrow: 2.0, Height: Length.Px(40) }
                }
            },
            Container{
                Handle: Abs,
                Position: PositionType.Absolute,
                Left: Length.Px(25),
                Top: Length.Px(80),
                Width: Length.Px(100),
                Height: Length.Px(50),
                MinWidth: Length.Px(120),
                MaxHeight: Length.Px(30)
            },
            Container{
                Handle: Aspect,
                Position: PositionType.Absolute,
                Left: Length.Px(180),
                Top: Length.Px(80),
                Width: Length.Px(80),
                AspectRatio: 2.0
            }
        }
    }
}

internal sealed class GridDockLayoutCell : Cell {
    internal let Cell00 ElementHandle = ElementHandle()
    internal let Cell10 ElementHandle = ElementHandle()
    internal let SpanCell ElementHandle = ElementHandle()
    internal let DockTop ElementHandle = ElementHandle()
    internal let DockFill ElementHandle = ElementHandle()

    protected override func Build() Blob -> Column{
        Width: Length.Px(300),
        Height: Length.Px(260),
        Children: []Blob{
            Container{
                Width: Length.Px(300),
                Height: Length.Px(120),
                Gap: Length.Px(10),
                Layout: Grid([]GridTrack{GridTrack.Fixed(100), GridTrack.Fr(1.0)}, []GridTrack{GridTrack.Fixed(50), GridTrack.Fixed(50)}),
                Children: []Blob{
                    Grid.Place(Container{ Handle: Cell00 }, column: 0, row: 0),
                    Grid.Place(Container{ Handle: Cell10 }, column: 1, row: 0),
                    Grid.Place(Container{ Handle: SpanCell }, column: 0, row: 1, columnSpan: 2, rowSpan: 1)
                }
            },
            Container{
                Width: Length.Px(300),
                Height: Length.Px(120),
                Layout: Dock.Default,
                Children: []Blob{
                    Dock.Place(Container{ Handle: DockTop, Height: Length.Px(30) }, DockEdge.Top),
                    Container{ Handle: DockFill }
                }
            }
        }
    }
}

internal sealed class Virtual10kCell : Cell {
    internal var Materialized HashSet[int32] = HashSet[int32]()

    protected override func Build() Blob {
        let list = Virtual.List(10000, 24.0, (idx int32) -> {
            Materialized.Add(idx)
            return Container{
                Width: Length.Percent(100),
                Height: Length.Px(24),
                Children: []Blob{ Text("Item #$idx") }
            }
        })
        list.Width = Length.Percent(100)
        list.Height = Length.Percent(100)
        return Container{
            Width: Length.Px(320),
            Height: Length.Px(240),
            Children: []Blob{ list }
        }
    }
}

internal sealed class CustomAlgoCell : Cell {
    internal let Child0 ElementHandle = ElementHandle()
    internal let Child1 ElementHandle = ElementHandle()

    protected override func Build() Blob -> Container{
        Width: Length.Px(200),
        Height: Length.Px(100),
        Layout: DiagonalLayoutAlgorithm(),
        Children: []Blob{
            Container{ Handle: Child0, Width: Length.Px(40), Height: Length.Px(20) },
            Container{ Handle: Child1, Width: Length.Px(40), Height: Length.Px(20) }
        }
    }
}

internal sealed class DiagonalLayoutAlgorithm : LayoutAlgorithm {
    public func Measure(context LayoutContext, available LayoutSize) LayoutSize ->
        LayoutSize(200, 100)

    public func Arrange(context LayoutContext, finalSize LayoutSize) {
        for i in 0 ... context.ChildCount {
            let offset = float64(i * 30)
            context.ArrangeChild(i, ElementRect(offset, offset, 40, 20))
        }
    }
}

internal sealed class SizedHostCell(build Func[Blob]) : Cell {
    protected override func Build() Blob -> build()
    internal func Refresh() -> Rebuild()
}

internal enum SizedBreakpoint {
    Compact;
    Wide;
}

internal shared class BehaviorLayoutTextSuite {
    internal func Register(runner TestRunner) {
        runner.Add("Layout", "FlexGrowAbsoluteMinMaxAspectAndDpiSnapping", () -> TestFlexAbsoluteAndDpi(), false)
        runner.Add("Layout", "GridTracksSpanAndDockLayout", () -> TestGridAndDock(), false)
        runner.Add("Layout", "VirtualListTenThousandItemsWindowedMaterialization", () -> TestVirtual10k(), false)
        runner.Add("Layout", "CustomLayoutAlgorithmAndOverlay", () -> TestCustomLayout(), false)
        runner.Add("Layout", "SizedContentBoxBreakpointsStateContextAndComposition", () -> TestSized(), false)
        runner.Add("Text", "HarfBuzzShapingVendSansBidiWrapAndTrimming", () -> TestTextShapingAndBidi(), false)
        runner.Add("Text", "TextDocumentUndoRedoTransactionsAndLines", () -> TestTextDocument())
        runner.Add("Text", "UndoRestoresStyleRanges", () -> TestUndoStyleRange())
        runner.Add("Text", "TextEditorControllerSelectionCaretAndCommands", () -> TestTextEditorController())
        runner.Add("Text", "TextEditorCaretAndClicksFollowEdits", () -> TestTextEditorEdits(), false)
        runner.Add("Text", "RichTextCodecRoundTrip", () -> TestRichTextCodec())
    }

    private func TestFlexAbsoluteAndDpi() {
        let cell = FlexLayoutCell{}
        using let host = TestHost()
        let _ = host.Mount(cell, 300, 200, 2)

        Check.Approx(50.0, cell.A.BorderBox.Width, 1.0, "A width")
        Check.Approx(230.0 / 3.0, cell.B.BorderBox.Width, 1.5, "B flex-grow 1")
        Check.Approx(460.0 / 3.0, cell.C.BorderBox.Width, 1.5, "C flex-grow 2")
        Check.Approx(10.0, cell.A.BorderBox.Y, 1.0, "AlignItems.Center vertical offset")

        Check.Approx(25.0, cell.Abs.BorderBox.X, 1.0)
        Check.Approx(80.0, cell.Abs.BorderBox.Y, 1.0)
        Check.Approx(120.0, cell.Abs.BorderBox.Width, 1.0, "MinWidth clamp")
        Check.Approx(30.0, cell.Abs.BorderBox.Height, 1.0, "MaxHeight clamp")

        Check.Approx(80.0, cell.Aspect.BorderBox.Width, 1.0)
        Check.Approx(40.0, cell.Aspect.BorderBox.Height, 1.0, "AspectRatio height")
    }

    private func TestGridAndDock() {
        let cell = GridDockLayoutCell{}
        using let host = TestHost()
        let _ = host.Mount(cell, 300, 260)

        Check.Approx(100.0, cell.Cell00.BorderBox.Width, 1.0)
        Check.Approx(190.0, cell.Cell10.BorderBox.Width, 1.0)
        Check.Approx(110.0, cell.Cell10.BorderBox.X, 1.0)
        Check.Approx(300.0, cell.SpanCell.BorderBox.Width, 1.0)
        Check.Approx(60.0, cell.SpanCell.BorderBox.Y, 1.0)

        Check.Approx(30.0, cell.DockTop.BorderBox.Height, 1.0)
        Check.Approx(90.0, cell.DockFill.BorderBox.Height, 1.0)
    }

    private func TestVirtual10k() {
        let cell = Virtual10kCell{}
        using let host = TestHost()
        let _ = host.Mount(cell, 320, 240)
        host.Pump(1)

        Check.True(cell.Materialized.Count >= 8, "Virtual.List must materialize visible items, got ${cell.Materialized.Count}")
        Check.True(cell.Materialized.Count < 80, "Virtual.List must NOT materialize all 10,000 items, got ${cell.Materialized.Count}")
    }

    private func TestCustomLayout() {
        let cell = CustomAlgoCell{}
        using let host = TestHost()
        let _ = host.Mount(cell, 200, 100)
        Check.Approx(0.0, cell.Child0.BorderBox.X, 0.5)
        Check.Approx(30.0, cell.Child1.BorderBox.X, 0.5)
        Check.Approx(30.0, cell.Child1.BorderBox.Y, 0.5)
    }

    private func TestSized() {
        // Argument validation.
        let _ = Check.Throws[ArgumentNullException](() -> { let _ = Sized(default(Func[LayoutSize, Blob])) })
        let _ = Check.Throws[ArgumentNullException](() -> {
            let _ = Sized(default(Func[LayoutSize, int32]), (_ int32) -> Text("x"))
        })
        let _ = Check.Throws[ArgumentNullException](() -> {
            let _ = Sized((_ LayoutSize) -> 0, default(Func[int32, Blob]))
        })
        let _ = Check.Throws[ArgumentNullException](() -> {
            let build Func[SizedBreakpoint, Blob] = (_ SizedBreakpoint) -> Text("x")
            let _ = Sized.Create(default(Func[LayoutSize, SizedBreakpoint]), build)
        })

        // 1. Raw Sized receives content-box size, has zero intrinsic size, supports Element styles, and rebuilds on resize.
        var lastRawSize = LayoutSize(0, 0)
        var rawBuilds = 0
        let rawSizedHandle = ElementHandle()
        let rawChildHandle = ElementHandle()
        let rawCell = SizedHostCell(() -> {
            let sized = Sized((sz LayoutSize) -> {
                rawBuilds++
                lastRawSize = sz
                return Container{
                    Handle: rawChildHandle,
                    Width: Length.Px(900),
                    Height: Length.Px(500),
                    Children: []Blob{ Text("raw") }
                }
            })
            sized.Handle = rawSizedHandle
            sized.Flex = 1.0
            sized.Padding = Edges(10)
            sized.BorderWidth = Edges(2)
            return Row{
                Width: Length.Percent(100),
                Height: Length.Percent(100),
                Children: []Blob{ sized }
            }
        })
        {
            using let host = TestHost()
            let _ = host.Mount(rawCell, 324, 224)
            Check.Equal(1, rawBuilds)
            Check.Approx(300.0, lastRawSize.Width, 0.5, "Raw Sized must pass content-box width")
            Check.Approx(200.0, lastRawSize.Height, 0.5, "Raw Sized must pass content-box height")
            Check.Approx(324.0, rawSizedHandle.BorderBox.Width, 0.5, "Oversized child must not expand Sized")
            Check.Approx(224.0, rawSizedHandle.BorderBox.Height, 0.5)
            Check.Approx(12.0, rawChildHandle.BorderBox.X, 0.5, "Child must sit at padding + border inset")
            Check.Approx(12.0, rawChildHandle.BorderBox.Y, 0.5)

            host.Resize(424, 224, 424, 224)
            host.Pump(1)
            Check.Equal(2, rawBuilds, "Raw Sized must rebuild on resize")
            Check.Approx(400.0, lastRawSize.Width, 0.5)
        }

        // 2. Zero-boxing int keyed Sized + Sized.Create<TKey> skip rebuilds within a bucket while arranging child geometry,
        // and preserve State + Context subscriptions across skipped resizes.
        let threshold = State[float64](600.0)
        let labelState = State[string]("v1")
        let ctx = Context[string]("ctx1")
        var intSelects = 0
        var intBuilds = 0
        var lastIntBucket = -1
        var lastObservedLabel = ""
        var lastObservedCtx = ""
        var parentVersion = 1
        var enumSelects = 0
        var enumBuilds = 0
        var lastEnumMode = SizedBreakpoint.Compact
        let keyedChildHandle = ElementHandle()
        let nestedInnerHandle = ElementHandle()
        let portalSizedHandle = ElementHandle()
        let virtualSeen = HashSet[int32]()
        var showHiddenSized = false
        var hiddenBuilds = 0
        var zeroBuilds = 0
        var zeroSize = LayoutSize(-1, -1)
        var swapToContainer = false

        let keyedCell = SizedHostCell(() -> {
            let v = parentVersion
            if swapToContainer {
                return Container{ Width: Length.Percent(100), Height: Length.Percent(100) }
            }
            let intSized = Sized(
                (sz LayoutSize) -> {
                    intSelects++
                    return sz.Width < threshold.Value ? 0 : 1
                },
                (bucket int32) -> {
                    intBuilds++
                    lastIntBucket = bucket
                    lastObservedLabel = labelState.Value
                    lastObservedCtx = ctx.Read()
                    let inner = Sized((innerSz LayoutSize) -> Container{
                        Handle: nestedInnerHandle,
                        Width: Length.Px(innerSz.Width),
                        Height: Length.Px(20),
                        Children: []Blob{ Text("$v-$bucket-$lastObservedLabel-$lastObservedCtx") }
                    })
                    inner.Width = Length.Percent(100)
                    inner.Height = Length.Px(20)
                    let list = Virtual.List(50, 20.0, (idx int32) -> {
                        virtualSeen.Add(idx)
                        return Container{ Width: Length.Percent(100), Height: Length.Px(20), Children: []Blob{ Text("r$idx") } }
                    })
                    list.Width = Length.Percent(100)
                    list.Height = Length.Px(60)
                    return Column{
                        Handle: keyedChildHandle,
                        Width: Length.Percent(100),
                        Height: Length.Percent(100),
                        Children: []Blob{ inner, list }
                    }
                }
            )
            intSized.Width = Length.Percent(100)
            intSized.Height = Length.Px(100)

            let enumSized = Sized.Create(
                (sz LayoutSize) -> {
                    enumSelects++
                    return sz.Width < 600.0 ? SizedBreakpoint.Compact : SizedBreakpoint.Wide
                },
                (mode SizedBreakpoint) -> {
                    enumBuilds++
                    lastEnumMode = mode
                    return Text(mode.ToString())
                }
            )
            enumSized.Width = Length.Percent(100)
            enumSized.Height = Length.Px(24)

            let zeroSized = Sized((sz LayoutSize) -> {
                zeroBuilds++
                zeroSize = sz
                return Text("zero")
            })
            zeroSized.Width = Length.Px(0)
            zeroSized.Height = Length.Px(0)

            let hiddenSized = Sized((_ LayoutSize) -> {
                hiddenBuilds++
                return Text("hidden")
            })
            hiddenSized.Width = Length.Px(80)
            hiddenSized.Height = Length.Px(20)
            hiddenSized.Display = showHiddenSized ? Display.Flex : Display.None

            let portalSized = Sized((sz LayoutSize) -> Container{
                Handle: portalSizedHandle,
                Width: Length.Px(sz.Width),
                Height: Length.Px(sz.Height),
                Children: []Blob{ Text("portal") }
            })
            portalSized.Width = Length.Percent(100)
            portalSized.Height = Length.Percent(100)

            return Column{
                Width: Length.Percent(100),
                Height: Length.Percent(100),
                Children: []Blob{
                    intSized,
                    enumSized,
                    zeroSized,
                    hiddenSized,
                    Portal{
                        Width: Length.Px(140),
                        Height: Length.Px(60),
                        Children: []Blob{ portalSized }
                    }
                }
            }
        })

        {
            using let host = TestHost()
            let win = host.Mount(keyedCell, 500, 300)
            Check.Equal(1, intSelects)
            Check.Equal(1, intBuilds)
            Check.Equal(0, lastIntBucket)
            Check.Equal(1, enumSelects)
            Check.Equal(1, enumBuilds)
            Check.Equal(SizedBreakpoint.Compact, lastEnumMode)
            Check.Approx(500.0, keyedChildHandle.BorderBox.Width, 0.5)
            Check.Approx(500.0, nestedInnerHandle.BorderBox.Width, 0.5, "Nested Sized must converge on frame 1")
            Check.True(virtualSeen.Count >= 3, "Virtual list inside Sized must materialize on frame 1")
            Check.Approx(140.0, portalSizedHandle.BorderBox.Width, 0.5, "Sized inside Portal must receive Portal size")
            Check.Equal(1, zeroBuilds, "Zero-sized visible Sized must still build")
            Check.Approx(0.0, zeroSize.Width, 0.5)
            Check.Equal(0, hiddenBuilds, "Display.None Sized must defer building until shown")

            // Same-bucket resize: selectKey runs once, build is skipped, child still re-arranges to 550.
            host.Resize(550, 300, 550, 300)
            host.Pump(1)
            Check.Equal(2, intSelects, "selectKey must run once per resize")
            Check.Equal(1, intBuilds, "Same-bucket resize must skip int keyed rebuild")
            Check.Equal(2, enumSelects)
            Check.Equal(1, enumBuilds, "Same-bucket resize must skip generic Create<TKey> rebuild")
            Check.Approx(550.0, keyedChildHandle.BorderBox.Width, 0.5, "Skipped keyed resize must still arrange child")
            Check.Approx(550.0, nestedInnerHandle.BorderBox.Width, 0.5, "Nested Sized inside skipped keyed parent must still update")

            // State read inside build stays subscribed across skipped resize.
            labelState.Value = "v2"
            host.Pump(1)
            Check.Equal(2, intBuilds, "State read in build must trigger rebuild after skipped resize")
            Check.Equal("v2", lastObservedLabel)

            // Context read inside build stays subscribed across skipped resize.
            ctx.Set(win, "ctx2")
            host.Pump(1)
            Check.Equal(3, intBuilds, "Context read in build must trigger rebuild")
            Check.Equal("ctx2", lastObservedCtx)

            // State read inside selectKey stays subscribed and flips bucket without a resize.
            threshold.Value = 520.0
            host.Pump(1)
            Check.Equal(4, intBuilds, "State read in selectKey must trigger rebuild")
            Check.Equal(1, lastIntBucket)

            // Cross enum breakpoint via resize.
            host.Resize(640, 300, 640, 300)
            host.Pump(1)
            Check.Equal(2, enumBuilds, "Crossing breakpoint must rebuild generic Sized.Create<TKey>")
            Check.Equal(SizedBreakpoint.Wide, lastEnumMode)
            Check.Equal(4, intBuilds, "Already in bucket 1, so int keyed build stays skipped at 640")

            // Parent rebuild propagates new captured values and reveals Display.None Sized.
            parentVersion = 2
            showHiddenSized = true
            keyedCell.Refresh()
            host.Pump(1)
            Check.Equal(5, intBuilds, "Parent rebuild must re-run Sized builder for updated captures")
            Check.Equal(1, hiddenBuilds, "Toggling Display.None off must build Sized")

            // Replacing Sized with Container disposes cleanly.
            swapToContainer = true
            keyedCell.Refresh()
            host.Pump(1)
        }
    }

    private func TestTextShapingAndBidi() {
        let fontPath = TestPaths.Asset("VendSans-VariableFont_wght.ttf")
        using let font = FontSource.FromPath("VendSansTest", fontPath)
        font.Register()
        Check.True(font.IsRegistered)

        let style = Style{ FontFamily: "VendSansTest", FontSize: 16.0 }
        let singleLine = Text.Measure("Hello Goo HarfBuzz!", style)
        Check.True(singleLine.Width > 50.0, "Shaped ASCII text must have positive width")
        Check.True(singleLine.Height >= 14.0, "Shaped ASCII text must have positive height")

        let wrapped = Text.Measure("Hello Goo HarfBuzz wrapping across multiple lines cleanly", style, 90.0)
        Check.True(wrapped.Height > singleLine.Height * 1.8, "Wrapped text must grow taller: ${wrapped.Height} vs ${singleLine.Height}")

        let bidi = Text.Measure("Hello שלום مرحبا 123", style)
        Check.True(bidi.Width > 50.0 && bidi.Height >= 14.0, "BiDi mixed text must shape cleanly")

        let big = Text.Measure("Hello", Style{ FontFamily: "VendSansTest", FontSize: 32.0 })
        let small = Text.Measure("Hello", Style{ FontFamily: "VendSansTest", FontSize: 12.0 })
        Check.True(big.Width > small.Width * 1.8)
        Check.True(big.Height > small.Height * 1.8)
    }

    private func TestTextDocument() {
        let doc = TextDocument("Alpha\nBeta\nGamma")
        Check.Equal(3, doc.LineCount)
        Check.Equal("Alpha", doc.GetLineText(0))
        Check.Equal("Beta", doc.GetLineText(1))
        Check.Equal("Gamma", doc.GetLineText(2))
        Check.Equal(1, doc.GetLineIndex(7))

        var events = 0
        doc.Changed += (_ TextDocumentChange) -> { events++ }

        let _ = doc.Apply(TextChange(TextRange(5, 0), " One"))
        Check.Equal("Alpha One\nBeta\nGamma", doc.GetText())
        Check.Equal(1, events)
        Check.True(doc.CanUndo)

        doc.BreakUndoGroup()
        {
            using let _ = doc.UndoGroup()
            let _ = doc.Apply(TextChange(TextRange(0, 5), "ALPHA"))
            let _ = doc.Apply(TextChange(TextRange(5, 4), " TWO"))
        }
        Check.Equal("ALPHA TWO\nBeta\nGamma", doc.GetText())

        Check.True(doc.Undo())
        Check.Equal("Alpha One\nBeta\nGamma", doc.GetText())
        Check.True(doc.CanRedo)
        Check.True(doc.Redo())
        Check.Equal("ALPHA TWO\nBeta\nGamma", doc.GetText())

        let snap = doc.Snapshot()
        Check.Equal(doc.GetText(), snap.GetText())
    }

    private func TestUndoStyleRange() {
        let doc = TextDocument("one two three four")
        using let layer = TextPresentationLayer(doc)
        let three = TextRange(8, 5)
        layer.SetStyle("three", three, Style{ FontWeight: 700 })
        for (start, length, text) in [](int32, int32, string){ (10, 6, "XY"), (5, 5, "XY"), (13, 5, ""), (4, 4, "") } {
            let name = "Replace $length characters at $start"
            doc.Apply(TextChange(TextRange(start, length), text))
            let edited = layer.GetStyles()[0].Range
            doc.Undo()
            Check.Equal(three, layer.GetStyles()[0].Range, "$name, undo")
            doc.Redo()
            Check.Equal(edited, layer.GetStyles()[0].Range, "$name, redo")
            doc.Undo()
            Check.Equal(three, layer.GetStyles()[0].Range, "$name, second undo")
        }

        doc.Apply(TextChange(TextRange(12, 2), ""))
        doc.Apply(TextChange(TextRange(10, 3), ""))
        doc.Undo()
        doc.Undo()
        Check.Equal(three, layer.GetStyles()[0].Range, "Two edits, two undos")
    }

    private func TestTextEditorController() {
        let doc = TextDocument("hello world")
        using let ctrl = TextEditorController(doc)
        ctrl.Selection = TextSelection(TextPosition(0), TextPosition(5))
        Check.Equal(0, ctrl.Selection.Anchor.Offset)
        Check.Equal(5, ctrl.Selection.Active.Offset)
        Check.Equal("hello", doc.GetText(TextRange(0, 5)))

        ctrl.TabWidth = 4
        ctrl.IndentWidth = 2
        ctrl.UseTabs = false
        ctrl.Overwrite = true
        Check.Equal(4, ctrl.TabWidth)
        Check.Equal(2, ctrl.IndentWidth)
        Check.False(ctrl.UseTabs)
        Check.True(ctrl.Overwrite)

        ctrl.ScrollTo(12.0, 24.0)
        Check.Approx(12.0, ctrl.ScrollTargetX, 1e-4)
        Check.Approx(24.0, ctrl.ScrollTargetY, 1e-4)
    }

    private func TestTextEditorEdits() {
        using let ctrl = TextEditorController(TextDocument("First.\n\nSecond.\n\nThird line here.\n"))
        let handle = ElementHandle()
        using let host = HeadlessWindowHost(LambdaCell(() -> TextEditor{ Controller: ctrl, Handle: handle }), 400, 300)
        host.RenderFrame()
        handle.Focus()
        ctrl.Selection = TextSelection(TextPosition(6), TextPosition(6))
        host.RenderFrame()

        let before = handle.GetTextCaretRect(TextPosition(6), TextCoordinateSpace.Window).Value
        let target = handle.GetTextCaretRect(TextPosition(28), TextCoordinateSpace.Window).Value
        for text in []string{ "a", "bcd" } {
            host.Input.CommitText(text)
            host.RenderFrame()
        }
        Check.Approx(before.Y, handle.GetTextCaretRect(TextPosition(10), TextCoordinateSpace.Window).Value.Y, 0.01)

        let y = target.Y + target.Height / 2.0
        host.Input.PointerPress(1, PointerDevice.Mouse, target.X + 1.0, y, PointerButton.Primary, KeyModifiers.None, 1)
        host.Input.PointerRelease(1, PointerDevice.Mouse, target.X + 1.0, y, PointerButton.Primary, KeyModifiers.None, 0)
        host.Input.CommitText("#")
        Check.Equal("First.abcd\n\nSecond.\n\nThird line #here.\n", ctrl.Document.GetText())
    }

    private func TestRichTextCodec() {
        let frag = RichTextFragment(
            "Bold and Italic",
            []TextStyleRange{
                TextStyleRange("bold", TextRange(0, 4), Style{ FontWeight: 700, Color: Color.Rgb(220, 40, 40) }),
                TextStyleRange("italic", TextRange(9, 6), Style{ FontStyle: FontStyle.Italic, TextDecoration: TextDecoration.Underline })
            }
        )
        let transfer = RichTextCodec.Write(frag)
        Check.True(transfer.Representations.Count >= 2, "RichTextCodec.Write must emit plain + rich representations")

        var decoded RichTextFragment? = nil
        for rep in transfer.Representations {
            if let f = RichTextCodec.TryRead(rep.ContentType, rep.Bytes) {
                decoded = f
                if f.Styles.Count > 0 { break }
            }
        }
        let result = Check.NotNull(decoded, "RichTextCodec.TryRead must decode written representation")
        Check.Equal("Bold and Italic", result.Text)
        Check.True(result.Styles.Count >= 2, "Decoded rich text must preserve style ranges")
    }
}
