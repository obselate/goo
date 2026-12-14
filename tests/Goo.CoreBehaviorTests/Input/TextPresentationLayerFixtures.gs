package Goo

import System
import System.Diagnostics
import System.Text
import Xunit

public class TextPresentationLayerFixtures {
    @Fact
    public func SelectionMergesTouchingRunsAndPreservesBidiGaps() -> UiTestThread.Check(
        check_SelectionMergesTouchingRunsAndPreservesBidiGaps
    )

    private func check_SelectionMergesTouchingRunsAndPreservesBidiGaps() bool {
        let document = TextDocument("Shape  مرحبا بالعالم\nSecond line")
        using let controller = TextEditorController(document)
        using let layer = TextPresentationLayer(document)
        layer.SetStyle("latin", TextRange(0, 3), Style{Color: Color.Parse("#ff0000")})
        layer.SetStyle("arabic", TextRange(7, 12), Style{Color: Color.Parse("#00ff00")})
        let node = Reconciler{Res: Resolver{}}.Mount(
            TextEditor{
                Controller: controller,
                Layers: []TextPresentationLayer{layer},
                Width: 640,
                Height: 240,
                FontSize: 32,
            }
        )
        Layout{}.Calculate(node, 640.0F, 240.0F)
        let layout = TextEditorLayouts.For(node, BoxGeometry.ContentWidth(node), BoxGeometry.ContentHeight(node))
        if layout.Lines.Count != 2 {
            return false
        }
        let line = layout.Lines[0]
        let partial = TextEditorLayouts.SelectionRects(line, 2, 12)
        if partial.Count != 4 || partial[1] <= partial[0]
        || partial[2] <= partial[1] + 1.0F || partial[3] <= partial[2] {
            return false
        }
        for current in layout.Lines {
            let full = TextEditorLayouts.SelectionRects(current, 0, current.DisplayLength)
            if full.Count != 2 || full[1] <= full[0] {
                return false
            }
        }
        return true
    }

    @Fact
    public func FullProjectionDeletionIgnoresInsertionsAndRestoresHistory() -> UiTestThread.Check(
        check_FullProjectionDeletionIgnoresInsertionsAndRestoresHistory
    )

    private func check_FullProjectionDeletionIgnoresInsertionsAndRestoresHistory() bool {
        let document = TextDocument("abcd")
        using let layer = TextPresentationLayer(document)
        layer.SetReplacement("projection", TextRange(1, 2), "B")
        document.Apply(TextChange(TextRange(0, 0), "x"))
        if layer.ReadProjections().Length != 1 {
            return false
        }
        document.Undo()
        document.ApplyTransaction(
            []TextChange{
                TextChange(TextRange(0, 0), "x"),
                TextChange(TextRange(1, 1), ""),
                TextChange(TextRange(2, 1), ""),
            }
        )
        if document.GetText() != "xad" || layer.ReadProjections().Length != 0 {
            return false
        }
        document.Undo()
        if layer.ReadProjections().Length != 1 || layer.ReadProjections()[0].Range != TextRange(1, 2) {
            return false
        }
        document.Redo()
        return document.GetText() == "xad" && layer.ReadProjections().Length == 0
    }

    @Fact
    public func InlineTextSlotsShareProseBaselineAfterWrapping() -> UiTestThread.Check(
        check_InlineTextSlotsShareProseBaselineAfterWrapping
    )

    private func check_InlineTextSlotsShareProseBaselineAfterWrapping() bool {
        let document = TextDocument("before code after")
        using let controller = TextEditorController(document)
        using let layer = TextPresentationLayer(document)
        let code = Container{Padding: 3, BorderWidth: 1}
        code.Children.Add(Text{Content: "code", FontFamily: "monospace", FontSize: 11, LineHeight: 1.0})
        layer.SetInlineSlot("code", TextRange(7, 4), code)
        let cell = TextInlineBaselineCell(controller, layer)
        let driver = InputFixtureDriver(cell, 320, 160)
        for width in[]int32{300, 70} {
            cell.Width = width
            cell.RequestRebuild()
            driver.Update()
            let editor = driver.Window.Tree!!
            let slot = editor.Children[0]
            let text = slot.Children[0].Children[0]
            guard let shape = text.TextLayout else {
                throw InvalidOperationException("Inline text has no layout")
            }
            let baseline = BoxGeometry.ContentTop(text)
            + (TextLayouts.resolvedLineHeight(text) - (shape.Descent - shape.Ascent)) * 0.5F - shape.Ascent
            let layout = TextEditorLayouts.For(
                editor,
                BoxGeometry.ContentWidth(editor),
                BoxGeometry.ContentHeight(editor)
            )
            var found bool
            for line in layout.Lines {
                if line.Slots.Count == 0 {
                    continue
                }
                let proseBaseline = BoxGeometry.ContentTop(editor) + line.Top
                + (line.Height - (line.Descent - line.Ascent)) * 0.5F - line.Ascent
                if Math.Abs(proseBaseline - baseline) > 0.01F
                || slot.Rect.Y < BoxGeometry.ContentTop(editor) + line.Top - 0.01F
                || slot.Rect.Y + slot.Rect.H > BoxGeometry.ContentTop(editor) + line.Top + line.Height + 0.01F {
                    throw InvalidOperationException(
                        "Inline baseline=" + baseline.ToString() + " prose=" + proseBaseline.ToString()
                        + " slot=" + slot.Rect.ToString() + " lineTop=" + line.Top.ToString() +
                            " lineHeight=" +
                            line.Height.ToString()
                    )
                }
                found = true
            }
            if !found || (width == 70 && layout.Lines.Count < 2) {
                throw InvalidOperationException(
                    "Missing wrapped slot: width=" +
                        editor.Rect.W.ToString() +
                        " lines=" +
                        layout.Lines.Count.ToString()
                )
            }
        }
        return true
    }

    @Fact
    public func StyledLinesUseFontSizeLineHeight() -> UiTestThread.Check(check_StyledLinesUseFontSizeLineHeight)

    private func check_StyledLinesUseFontSizeLineHeight() bool {
        for lineHeight in[]float64{1.0, 1.43} {
            let document = TextDocument("styled\nplain")
            using let controller = TextEditorController(document)
            using let layer = TextPresentationLayer(document)
            layer.SetStyle("color", TextRange(0, 6), Style{Color: Color.Parse("#ff0000")})
            let node = Reconciler{Res: Resolver{}}.Mount(
                TextEditor(){
                    Controller = controller,
                    Layers = []TextPresentationLayer{layer},
                    Width = 200,
                    FontSize = 14,
                    LineHeight = lineHeight,
                }
            )
            Layout{}.Calculate(node, 200.0F, 100.0F)
            let layout = TextEditorLayouts.For(node, BoxGeometry.ContentWidth(node), BoxGeometry.ContentHeight(node))
            let first = layout.Lines[0]
            let last = layout.Lines[1]
            let ascentTop = first.Top + (first.Height - (first.Descent - first.Ascent)) * 0.5F
            let descentBottom = last.Top + (last.Height + (last.Descent - last.Ascent)) * 0.5F
            if first.Height != TextLayouts.resolvedLineHeight(node) || last.Height != TextLayouts.resolvedLineHeight(
                node
            )
            || ascentTop < 0.0F || descentBottom > BoxGeometry.ContentHeight(node) + 0.001F
            || descentBottom > layout.ContentHeight + 0.001F {
                return false
            }
        }
        return true
    }

    @Fact
    public func EditBelowViewportRefreshesLastLineOverflow() -> UiTestThread.Check(
        check_EditBelowViewportRefreshesLastLineOverflow
    )

    private func check_EditBelowViewportRefreshesLastLineOverflow() bool {
        let text = StringBuilder()
        for i in 0 ... 300 {
            text.Append("alpha\n")
        }
        text.Append("BIG\ntail")
        let document = TextDocument(text.ToString())
        using let controller = TextEditorController(document)
        using let layer = TextPresentationLayer(document)
        let big = document.GetLineRange(300)
        layer.SetStyle("big", big, Style{FontSize: 30, LineHeight: 1.0})
        let driver = InputFixtureDriver(TextPresentationCacheCell(controller, layer), 320, 120)
        document.Apply(TextChange(TextRange(big.Start + big.Length, 5), ""))
        driver.Update()
        let node = driver.Window.Tree!!
        let scrollContentHeight = node.ContentH
        controller.ScrollTo(0.0, 100000.0)
        driver.Update()
        let layout = TextEditorLayouts.For(node, BoxGeometry.ContentWidth(node), BoxGeometry.ContentHeight(node))
        let last = layout.Lines[layout.Lines.Count - 1]
        let descentBottom = last.Top + (last.Height + (last.Descent - last.Ascent)) * 0.5F
        return descentBottom <= scrollContentHeight + 0.01F
    }

    @Fact
    public func BulkStyleReplacementIsAtomicAndPreservesProjections() -> UiTestThread.Check(
        check_BulkStyleReplacementIsAtomicAndPreservesProjections
    )

    private func check_BulkStyleReplacementIsAtomicAndPreservesProjections() bool {
        let document = TextDocument("alpha beta")
        using let layer = TextPresentationLayer(document)
        layer.SetStyle("old", TextRange(0, 5), Style{Color: Color.Parse("#ff0000")})
        layer.SetReplacement("projection", TextRange(6, 4), "B")
        let first = TextStyleRange("first", TextRange(0, 5), Style{Color: Color.Parse("#00ff00")})
        let second = TextStyleRange("second", TextRange(6, 4), Style{Color: Color.Parse("#0000ff")})
        let before = layer.Revision
        layer.ReplaceStyles([]TextStyleRange{first, second})
        if layer.Revision != before + 1 || layer.ReadStyleSpans().Length != 2
        || layer.ReadStyleSpans()[0].Key != "first" || layer.ReadProjections().Length != 1 {
            return false
        }
        let replaced = layer.Revision
        try {
            layer.ReplaceStyles([]TextStyleRange{first, TextStyleRange("first", second.Range, second.Style)})
            return false
        } catch (ArgumentException) { }
        try {
            layer.ReplaceStyles([]TextStyleRange{first, TextStyleRange(second.Key!!, TextRange(99, 1), second.Style)})
            return false
        } catch (ArgumentOutOfRangeException) { }
        if layer.Revision != replaced || layer.ReadStyleSpans().Length != 2
        || layer.ReadStyleSpans()[1].Range != second.Range || layer.ReadProjections().Length != 1 {
            return false
        }
        document.Apply(TextChange(TextRange(0, 1), ""))
        if layer.ReadStyleSpans()[1].Range.Start != 5 {
            return false
        }
        document.Undo()
        if layer.ReadStyleSpans()[1].Range != second.Range {
            return false
        }
        layer.ReplaceStyles([]TextStyleRange{})
        return layer.ReadStyleSpans().Length == 0 && layer.ReadProjections().Length == 1
    }

    @Fact
    public func ViewportScrollReusesStyleSpansUntilRevisionChanges() -> UiTestThread.Check(
        check_ViewportScrollReusesStyleSpansUntilRevisionChanges
    )

    private func check_ViewportScrollReusesStyleSpansUntilRevisionChanges() bool {
        let text = StringBuilder()
        let spans = [2000]TextStyleRange
        let style = Style{Color: Color.Parse("#aabbcc")}
        for i in 0 ... spans.Length {
            text.Append("alpha\n")
            spans[i] = TextStyleRange(i.ToString(), TextRange(i * 6, 5), style)
        }
        let document = TextDocument(text.ToString())
        using let controller = TextEditorController(document)
        using let layer = TextPresentationLayer(document)
        layer.ReplaceStyles(spans)
        let driver = InputFixtureDriver(TextPresentationCacheCell(controller, layer), 320, 120)
        let node = driver.Window.Tree!!
        let revision = int64(17 * 31) + layer.Revision
        let initial = node.EditorState!!.CachedStyles(revision)
        if initial == nil || initial.Count != spans.Length {
            return false
        }
        let first = initial[0]
        let start = Stopwatch.GetTimestamp()
        for i in 1 ... 101 {
            controller.ScrollTo(0.0, float64(i * 15))
            driver.Update()
            let current = driver.Window.Tree!!.EditorState!!.CachedStyles(revision)
            if current == nil || !Object.ReferenceEquals(first, current[0]) {
                return false
            }
        }
        Console.WriteLine(
            "100 styled viewport scroll updates: "
            + Stopwatch.GetElapsedTime(start).TotalMilliseconds.ToString("F2") + " ms"
        )
        layer.ReplaceStyles([]TextStyleRange{spans[0]})
        driver.Update()
        let changed = driver.Window.Tree!!.EditorState!!.CachedStyles(int64(17 * 31) + layer.Revision)
        return changed != nil && changed.Count == 1 && !Object.ReferenceEquals(first, changed[0])
    }

    @Fact
    public func AbsolutePreviewEditorAvoidsFullDocumentInitialMeasure() -> UiTestThread.Check(
        check_AbsolutePreviewEditorAvoidsFullDocumentInitialMeasure
    )

    private func check_AbsolutePreviewEditorAvoidsFullDocumentInitialMeasure() bool {
        let text = StringBuilder()
        for i in 0 ... 2000 {
            text.Append("alpha\n")
        }
        let document = TextDocument(text.ToString())
        using let controller = TextEditorController(document)
        let driver = InputFixtureDriver(TextPreviewMeasureCell(controller), 320, 120)
        let editor = driver.Window.Tree!!.Children[1].Children[0]
        let count = editor.EditorState!!.ParagraphBuildCount
        Console.WriteLine("Absolute preview initial paragraphs: " + count.ToString())
        return count > 0 && count < 100
    }
}

internal class TextPreviewMeasureCell : Cell {
    private let controller TextEditorController

    internal init(controller TextEditorController) {
        this.controller = controller
    }

    protected override func Build() Blob {
        let root = Container{Width: 320, Height: 120, FlexDirection: FlexDirection.Column}
        root.Children.Add(Container{Height: 20})
        let wrapper = Container{FlexGrow: 1, FlexBasis: 0, MinWidth: 0, MinHeight: 0}
        wrapper.Children.Add(
            TextEditor(){
                Controller = controller,
                Position = PositionType.Absolute,
                Left = 0,
                Right = 0,
                Top = 0,
                Bottom = 0,
                ReadOnly = true,
                TextWrap = TextWrap.NoWrap,
                OverscanLines = 3,
            }
        )
        root.Children.Add(wrapper)
        return root
    }
}

internal class TextPresentationCacheCell : Cell {
    private let controller TextEditorController
    private let layer TextPresentationLayer

    internal init(controller TextEditorController, layer TextPresentationLayer) {
        this.controller = controller
        this.layer = layer
    }

    protected override func Build() Blob -> TextEditor(){
        Controller = controller,
        Layers = []TextPresentationLayer{layer},
        Width = 300,
        Height = 100,
        ReadOnly = true,
        TextWrap = TextWrap.NoWrap,
    }
}

internal class TextInlineBaselineCell : Cell {
    private let controller TextEditorController
    private let layer TextPresentationLayer
    internal var Width int32 = 300

    internal init(controller TextEditorController, layer TextPresentationLayer) {
        this.controller = controller
        this.layer = layer
    }

    protected override func Build() Blob -> TextEditor(){
        Controller = controller,
        Layers = []TextPresentationLayer{layer},
        Width = float64(this.Width),
        Height = 150,
        ReadOnly = true,
        FontSize = 14,
        LineHeight = 1.5,
    }
}
