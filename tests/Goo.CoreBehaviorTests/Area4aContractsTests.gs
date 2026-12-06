package Goo.CoreBehaviorTests

import Goo
import Goo.RichText
import System
import System.IO
import Xunit

class Area4aContractsTests {
    @Fact
    func Dx3TextRichTextAndFontSourceHelpersWork() {
        let fontPath = Path.Combine(AppContext.BaseDirectory, "Layout", "VendSans-VariableFont_wght.ttf")
        let fontBytes = File.ReadAllBytes(fontPath)
        using let fromBytes = FontSource("Area4aBytesFont", fontBytes)
        Assert.Equal("Area4aBytesFont", fromBytes.Family)
        Assert.Equal(400, fromBytes.Weight)
        Assert.False(fromBytes.Italic)

        using let fromPath = FontSource.FromPath("Area4aPathFont", fontPath, weight: 700, italic: true)
        Assert.Equal("Area4aPathFont", fromPath.Family)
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

    @Fact
    func Dx5NativeMenuDialogAndSingleInstanceHelpersWork() {
        let plainShortcut = NativeMenuShortcut("k")
        Assert.Equal("k", plainShortcut.Key)
        Assert.Equal(default(KeyModifiers), plainShortcut.Modifiers)

        let primaryShortcut = NativeMenuShortcut.Primary("s", shift: true, alt: true)
        Assert.Equal("s", primaryShortcut.Key)
        Assert.True(primaryShortcut.Modifiers.Shift)
        Assert.True(primaryShortcut.Modifiers.Alt)
        Assert.True(primaryShortcut.Modifiers.HasPrimary)

        let leaf = NativeMenuItem("save", "Save", primaryShortcut, enabled: false, isChecked: true)
        Assert.Equal("save", leaf.Id)
        Assert.Equal("Save", leaf.Text)
        Assert.Equal(primaryShortcut, leaf.Shortcut)
        Assert.False(leaf.Enabled)
        Assert.True(leaf.Checked)
        Assert.False(leaf.Separator)
        Assert.Empty(leaf.Items)

        let separator = NativeMenuItem.CreateSeparator()
        Assert.True(separator.Separator)
        Assert.Equal("", separator.Id)
        Assert.Empty(separator.Items)

        let submenu = NativeMenuItem.Submenu("file", "File", leaf, separator)
        Assert.Equal("file", submenu.Id)
        Assert.Equal("File", submenu.Text)
        Assert.Equal(2, submenu.Items.Count)
        Assert.Same(leaf, submenu.Items[0])
        Assert.Same(separator, submenu.Items[1])

        let button = MessageBoxButton(42, "Confirm", isDefault: true, isCancel: false)
        Assert.Equal(42, button.Id)
        Assert.Equal("Confirm", button.Text)
        Assert.True(button.Default)
        Assert.False(button.Cancel)

        Assert.Throws[ArgumentOutOfRangeException](() -> Application.AcquireSingleInstance(0.0))
    }

    @Fact
    func SvgVectorEffectRemainsNonInheritedAcrossGroups() {
        let asset = Svg.Parse(
            "<svg viewBox='0 0 10 10' stroke='white'>"
            + "<g vector-effect='non-scaling-stroke'>"
            + "<path d='M0 0 L10 10'/>"
            + "<path d='M0 0 L10 10' vector-effect='non-scaling-stroke'/>"
            + "<path d='M0 0 L10 10' vector-effect='non-scaling-stroke' style='vector-effect:none'/>"
            + "<path d='M0 0 L10 10' vector-effect='none' style='vector-effect:non-scaling-stroke'/>"
            + "</g></svg>"
        )
        let children = asset.Nodes[0].Children[0].Children
        Assert.Equal(VectorEffect.None, children[0].Stroke!!.VectorEffect)
        Assert.Equal(VectorEffect.NonScalingStroke, children[1].Stroke!!.VectorEffect)
        Assert.Equal(VectorEffect.None, children[2].Stroke!!.VectorEffect)
        Assert.Equal(VectorEffect.NonScalingStroke, children[3].Stroke!!.VectorEffect)
    }
}
