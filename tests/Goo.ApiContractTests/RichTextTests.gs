package Goo.ApiContractTests

import Goo
import System
import System.Linq
import System.Text
import Xunit

public class RichTextTests {
    @Fact
    public func TextSpansConcatenateAndKeepUtf16Ranges() {
        let style = Style{Color: Color.Rgb(210, 30, 40)}
        let text = Text("a😀", TextSpan("styled", style), " tail")
        Assert.Equal("a😀styled tail", text.Content)
        let styled = Assert.Single(text.StyleRanges)
        Assert.Equal(TextRange(3, 6), styled.Range)
        Assert.Same(style, styled.Style)
        Assert.Empty(Text("plain").StyleRanges)
        Assert.Empty(Text("a", "b").StyleRanges)
    }

    @Fact
    public func HtmlAndRtfRoundTripPersistentUnicodeStyles() {
        const text string = "red 😀\r\nsecond\tline"
        let style = Style{FontFamily: "DejaVu Sans", FontSize: 20, FontWeight: 700, FontStyle: FontStyle.Italic,
            Color: Color.Rgb(210, 30, 40), BackgroundColor: Color.Rgb(250, 230, 120),
            TextDecoration: TextDecoration.Underline | TextDecoration.LineThrough}
        let fragment = RichTextFragment(text, []TextStyleSpan{TextStyleSpan("format", TextRange(0, text.Length), style)})
        let data = RichTextCodec.Write(fragment)
        for type in []string{"text/html", "text/rtf"} {
            let bytes = data.Representations.Single(value -> value.ContentType == type).Bytes
            let decoded = RichTextCodec.Read(type, bytes)
            Assert.Equal(RichTextStatus.Success, decoded.Status)
            Assert.Equal(text, decoded.Fragment.Text)
            Assert.Single(decoded.Fragment.Styles)
            let actual = decoded.Fragment.Styles[0].Style
            Assert.Equal(style.FontFamily, actual.FontFamily)
            Assert.Equal(style.FontSize, actual.FontSize)
            Assert.Equal(style.FontWeight, actual.FontWeight)
            Assert.Equal(style.FontStyle, actual.FontStyle)
            Assert.Equal(style.Color, actual.Color)
            Assert.Equal(style.BackgroundColor, actual.BackgroundColor)
            Assert.Equal(style.TextDecoration, actual.TextDecoration)
        }
        let html = RichTextCodec.Read("text/html", Encoding.UTF8.GetBytes("<p><b>A&amp;😀</b></p><p>B<br>C</p>"))
        Assert.Equal("A&😀\nB\nC", html.Fragment.Text)
        Assert.Equal(RichTextStatus.UnsupportedContent,
            RichTextCodec.Read("text/html", Encoding.UTF8.GetBytes("<table><tr><td>x</td></tr></table>")).Status)
        Assert.Equal(RichTextStatus.UnsupportedContent,
            RichTextCodec.Read("text/rtf", Encoding.ASCII.GetBytes("{\\rtf1 {\\pict content}}")).Status)
        let encoded = RichTextCodec.Read("text/rtf", Encoding.ASCII.GetBytes("{\\rtf1\\ansi\\ansicpg1252 caf\\'e9 \\uc2\\u233??}"))
        Assert.Equal("café é", encoded.Fragment.Text)
        let cyrillic = RichTextCodec.Read(
            "text/rtf",
            Encoding.ASCII.GetBytes("{\\rtf1\\ansi\\ansicpg1252{\\fonttbl{\\f0\\fcharset204 Arial;}}\\f0 \\'cf\\'f0\\'e8\\'e2\\'e5\\'f2}")
        )
        Assert.Equal(RichTextStatus.Success, cyrillic.Status)
        Assert.Equal("Привет", cyrillic.Fragment.Text)
        let unsupportedCharset = RichTextCodec.Read(
            "text/rtf",
            Encoding.ASCII.GetBytes("{\\rtf1{\\fonttbl{\\f0\\fcharset2 Symbol;}}\\f0 \\'41}")
        )
        Assert.Equal(RichTextStatus.UnsupportedContent, unsupportedCharset.Status)
    }

    @Fact
    public func RichReplacementFormattingAndTextShareUndoHistory() {
        let document = TextDocument("abc")
        using let controller = TextEditorController(document)
        using let layer = TextPresentationLayer(document)
        let red = Style{Color: Color.Rgb(210, 30, 40)}
        let bold = Style{FontWeight: 700}
        layer.SetStyle("old", TextRange(0, 3), red)
        let owned = layer.GetStyles()
        var callbacks = 0
        controller.OnCommand = command -> {
            if command.Kind == TextCommandKind.Paste { callbacks++ }
            return false
        }
        controller.Selection = Selection(0, 3)
        Assert.True(controller.ReplaceSelection(layer, "abc", []TextStyleSpan{TextStyleSpan("new", TextRange(0, 3), bold)}))
        Assert.Equal(1, callbacks)
        Assert.Equal("abc", document.GetText())
        Assert.Equal(3, controller.Selection.Active.Offset)
        let applied = layer.GetStyles().Single().Style
        Assert.Equal[float64?](700.0, applied.FontWeight)
        Assert.True(document.Undo())
        Assert.Equal("abc", document.GetText())
        Assert.Equal("old", layer.GetStyles().Single().Key)
        Assert.True(document.Redo())
        let restored = layer.GetStyles().Single().Style
        Assert.Equal(applied.FontWeight, restored.FontWeight)
        Assert.Equal("old", owned.Single().Key)
        layer.ApplyTransaction(Array.Empty[TextChange](), []TextStyleSpan{TextStyleSpan("only", TextRange(1, 1), red)})
        Assert.True(document.Undo())
        Assert.Equal(applied.FontWeight, layer.GetStyles().Single().Style.FontWeight)
        document.Apply(TextChange(TextRange(3, 0), "d"))
        Assert.False(document.CanRedo)
        controller.Selection = Selection(1, 2)
        Assert.True(controller.ReplaceSelection(layer, "😀", []TextStyleSpan{TextStyleSpan("emoji", TextRange(0, 2), red)}))
        Assert.Equal("a😀cd", document.GetText())
        Assert.True(document.Undo())
        Assert.Equal("abcd", document.GetText())
        Assert.Throws[ArgumentOutOfRangeException](() -> layer.ApplyTransaction(Array.Empty[TextChange](),
            []TextStyleSpan{TextStyleSpan("bad", TextRange(99, 1), red)}))
        Assert.Equal("abcd", document.GetText())
    }

    shared {
        private func Selection(start int32, end int32) TextSelection -> TextSelection(
            TextPosition(start, TextAffinity.Upstream), TextPosition(end, TextAffinity.Downstream))
    }
}
