package Goo.CoreBehaviorTests

import Goo
import Goo.RichText
import System
import System.IO
import Xunit

class TextModelTests {
  @Fact
  func TextCommandAndKeyBindingConvenienceConstructorsExecute() {
    let moveRight = TextCommand(TextCommandKind.MoveRight)
    Assert.Equal(TextCommandKind.MoveRight, moveRight.Kind)
    Assert.Equal("", moveRight.Text)
    Assert.False(moveRight.ExtendSelection)

    let moveLeftExtend = TextCommand(TextCommandKind.MoveLeft, true)
    Assert.True(moveLeftExtend.ExtendSelection)

    let insert = TextCommand.Insert("hello")
    Assert.Equal(TextCommandKind.Insert, insert.Kind)
    Assert.Equal("hello", insert.Text)
    Assert.Throws[ArgumentNullException](() -> { let _ = TextCommand.Insert(NullValue[string]{}.Value) })

    let doc = TextDocument("")
    using let controller = TextEditorController(doc)
    Assert.True(controller.Execute(insert))
    Assert.Equal("hello", doc.GetText())
    Assert.True(controller.Execute(moveLeftExtend))
    Assert.Equal(4, controller.Selection.Active.Offset)
    Assert.Equal(5, controller.Selection.Anchor.Offset)

    var invoked = false
    let binding = KeyBinding(Key.Escape, () -> { invoked = true })
    Assert.Equal(Key.Escape, binding.Key)
    Assert.Equal(KeyModifiers.None, binding.Modifiers)
    binding.OnPress?.Invoke()
    Assert.True(invoked)
  }

  @Fact
  func TextSelectionRangesWordDocumentMatchesFullString() {
    let sample = "alpha_one, two  three\nfour-five\r\ncafe\u0301 \uD83D\uDE00 \uD83D\uDC68\u200D\uD83D\uDC69\u200D\uD83D\uDC67\u200D\uD83D\uDC66 end\rlast\r\n"
    let doc = TextDocument(sample)
    for offset in 0 ... doc.Length + 1 {
      let expected = TextSelectionRanges.Word(sample, offset)
      let actual = TextSelectionRanges.Word(doc, offset)
      Assert.Equal(expected.Start, actual.Start)
      Assert.Equal(expected.Length, actual.Length)
    }
    let empty = TextDocument("")
    Assert.Equal(TextRange{}, TextSelectionRanges.Word(empty, 0))
  }

  @Fact
  func FontSourceTextRangeAndRichTextFragmentHelpersPreserveDefaults() {
    let fontPath = Path.Combine(AppContext.BaseDirectory, "Layout", "VendSans-VariableFont_wght.ttf")
    let fontBytes = File.ReadAllBytes(fontPath)
    using let fromBytes = FontSource("CustomBytesFont", fontBytes)
    Assert.Equal("CustomBytesFont", fromBytes.Family)
    Assert.Equal(400, fromBytes.Weight)
    Assert.False(fromBytes.Italic)

    using let fromPath = FontSource.FromPath("CustomPathFont", fontPath, weight: 700, italic: true)
    Assert.Equal("CustomPathFont", fromPath.Family)
    Assert.Equal(700, fromPath.Weight)
    Assert.True(fromPath.Italic)

    let textRange = TextRange(4, 9)
    Assert.Equal(13, textRange.End)

    let boldStyle = Style{ FontWeight: 700 }
    let styleRange = TextStyleRange(2, 5, boldStyle)
    Assert.Equal(TextRange(2, 5), styleRange.Range)
    Assert.Same(boldStyle, styleRange.Style)

    let styleSpan = TextStyleSpan("bold", 1, 6, boldStyle)
    Assert.Equal("bold", styleSpan.Key)
    Assert.Equal(TextRange(1, 6), styleSpan.Range)
    Assert.Same(boldStyle, styleSpan.Style)

    let pos = TextPosition(7)
    Assert.Equal(7, pos.Offset)
    Assert.Equal(TextAffinity.Downstream, pos.Affinity)

    let implicitPos TextPosition = 11
    Assert.Equal(TextPosition(11, TextAffinity.Downstream), implicitPos)

    let selection = TextSelection(3, 10)
    Assert.Equal(TextPosition(3, TextAffinity.Downstream), selection.Anchor)
    Assert.Equal(TextPosition(10, TextAffinity.Downstream), selection.Active)

    let plainSpan = TextSpan("hello")
    Assert.Equal("hello", plainSpan.Text)
    Assert.Null(plainSpan.Style)

    Assert.Equal("", RichTextFragment.Empty.Text)
    Assert.Empty(RichTextFragment.Empty.Styles)

    let plainFragment = RichTextFragment("plain")
    Assert.Equal("plain", plainFragment.Text)
    Assert.Empty(plainFragment.Styles)
    Assert.Empty(plainFragment.ToStyleRanges())

    let styledFragment = RichTextFragment("hello world", []TextStyleSpan{
      TextStyleSpan("k1", 0, 5, Style{ FontWeight: 700 }),
    })
    let ranges = styledFragment.ToStyleRanges()
    Assert.Single(ranges)
    Assert.Equal(TextRange(0, 5), ranges[0].Range)
    Assert.NotSame(styledFragment.Styles[0].Style, ranges[0].Style)
  }
}
