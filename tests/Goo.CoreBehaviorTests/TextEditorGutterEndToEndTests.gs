import Goo
import Xunit

class TextEditorGutterEndToEndTests {
    @Fact
    func LineNumbersRemainOutsideInputAcrossRebuilds() -> Assert.True(
        TextEditorInputFixtures().LineNumbersRemainOutsideInputAcrossRebuilds()
    )

    @Fact
    func WrappedPreviewResizeAtEndDoesNotInventHorizontalScrollbar() -> Assert.True(
        TextEditorInputFixtures().WrappedPreviewResizeAtEndDoesNotInventHorizontalScrollbar()
    )

    @Fact
    func LineNumberWidthUpdatesForOffscreenDigitBoundary() -> Assert.True(
        TextEditorInputFixtures().LineNumberWidthUpdatesForOffscreenDigitBoundary()
    )

    @Fact
    func TextEditorAcceptsTabControlsIndentationVsFocusTraversal() {
        let document = TextDocument("abc")
        using let controller = TextEditorController(document)
        let cell = TextEditorAcceptsTabCell(controller)
        let window = Window{ Root: cell, Size: LayoutSize(320, 120) }
        try {
            window.UpdateTree()
            let editor = cell.EditorHandle.AttachedNode()!!
            let next = cell.ButtonHandle.AttachedNode()!!
            Assert.True(editor.EditorAcceptsTab)

            Assert.True(cell.EditorHandle.Focus())
            window.UpdateTree()
            Assert.True(editor.Focused)

            window.PlatformInput.KeyPress(Key.Tab, KeyModifiers{})
            window.PlatformInput.KeyRelease(Key.Tab)
            window.UpdateTree()
            Assert.Equal("\tabc", document.GetText())
            Assert.True(editor.Focused)

            window.PlatformInput.KeyPress(Key.Tab, KeyModifiers{ Shift: true })
            window.PlatformInput.KeyRelease(Key.Tab)
            window.UpdateTree()
            Assert.Equal("abc", document.GetText())
            Assert.True(editor.Focused)

            cell.AcceptsTab = false
            cell.Rebuild()
            window.UpdateTree()
            Assert.False(editor.EditorAcceptsTab)

            window.PlatformInput.KeyPress(Key.Tab, KeyModifiers{})
            window.PlatformInput.KeyRelease(Key.Tab)
            window.UpdateTree()
            Assert.Equal("abc", document.GetText())
            Assert.False(editor.Focused)
            Assert.True(next.Focused)

            window.PlatformInput.KeyPress(Key.Tab, KeyModifiers{ Shift: true })
            window.PlatformInput.KeyRelease(Key.Tab)
            window.UpdateTree()
            Assert.Equal("abc", document.GetText())
            Assert.True(editor.Focused)

            window.PlatformInput.KeyPress(Key.Tab, KeyModifiers{ Shift: true })
            window.PlatformInput.KeyRelease(Key.Tab)
            window.UpdateTree()
            Assert.Equal("abc", document.GetText())
            Assert.True(next.Focused)

            cell.AcceptsTab = true
            cell.Rebuild()
            window.UpdateTree()
            Assert.True(cell.EditorHandle.Focus())
            window.UpdateTree()
            window.PlatformInput.KeyPress(Key.Tab, KeyModifiers{})
            window.PlatformInput.KeyRelease(Key.Tab)
            window.UpdateTree()
            Assert.Equal("\tabc", document.GetText())
            Assert.True(editor.Focused)
        } finally {
            window.Close()
        }
    }
}

internal class TextEditorAcceptsTabCell : Cell {
    private let controller TextEditorController
    internal let EditorHandle ElementHandle = ElementHandle()
    internal let ButtonHandle ElementHandle = ElementHandle()
    internal var AcceptsTab bool = true

    init(controller TextEditorController) {
        this.controller = controller
    }

    public override func Build() Blob -> Container{
        Width: 320, Height: 120, FlexDirection: FlexDirection.Column,
        TextEditor{
            Handle: EditorHandle, Controller: controller,
            AcceptsTab: AcceptsTab, Width: 200, Height: 60,
        },
        Button{ Handle: ButtonHandle, Width: 80, Height: 30, Text("Next") },
    }
}
