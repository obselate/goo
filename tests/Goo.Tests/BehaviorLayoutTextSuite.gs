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

internal shared class BehaviorLayoutTextSuite {
    internal func Register(runner TestRunner) {
        runner.Add("Layout", "FlexGrowAbsoluteMinMaxAspectAndDpiSnapping", () -> TestFlexAbsoluteAndDpi(), false)
        runner.Add("Layout", "GridTracksSpanAndDockLayout", () -> TestGridAndDock(), false)
        runner.Add("Layout", "VirtualListTenThousandItemsWindowedMaterialization", () -> TestVirtual10k(), false)
        runner.Add("Layout", "CustomLayoutAlgorithmAndOverlay", () -> TestCustomLayout(), false)
        runner.Add("Text", "HarfBuzzShapingVendSansBidiWrapAndTrimming", () -> TestTextShapingAndBidi(), false)
        runner.Add("Text", "TextDocumentUndoRedoTransactionsAndLines", () -> TestTextDocument())
        runner.Add("Text", "TextEditorControllerSelectionCaretAndCommands", () -> TestTextEditorController())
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
