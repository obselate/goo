package Goo.CoreBehaviorTests

import Goo
import System
import System.Collections.Generic
import System.Threading.Tasks
import Xunit

class Wave4bContractTests {
  @Fact
  func TextMeasureWorksWithoutWindowAndSupportsWrapping() {
    let single = Text.Measure("Hello Goo 0.34", Style{ FontSize: 16 })
    Assert.True(single.Width > 0.0)
    Assert.True(single.Height > 0.0)
    let wrapped = Text.Measure("Hello Goo 0.34 world wrapping across lines", Style{ FontSize: 16 }, maxWidth: 80.0)
    Assert.True(wrapped.Width <= 85.0)
    Assert.True(wrapped.Height > single.Height)
  }

  @Fact
  func DynamicImageSourceInheritsImageSourceAndPreservesOnDisposedPublish() {
    using let initial = ImageSource(2, 2, [16]uint8)
    using let dyn = DynamicImageSource(initial)
    Assert.False(initial.IsDisposed)
    let asBase ImageSource = dyn
    Assert.Equal(2, asBase.Width)
    Assert.Equal(2, asBase.Height)
    using let replacement = ImageSource(3, 2, [24]uint8)
    dyn.Publish(replacement)
    Assert.False(replacement.IsDisposed)
    Assert.Equal(3, dyn.Width)
    let disposed = ImageSource(1, 1, [4]uint8)
    disposed.Dispose()
    Assert.Throws[ObjectDisposedException](() -> dyn.Publish(disposed))
    Assert.True(dyn.HasImage)
    Assert.Equal(3, dyn.Width)
  }

  @Fact
  func VirtualListFixedAndVariableMountVisibleSubset() {
    var fixedRendered = 0
    let fixedWindow = Window{
      Size: LayoutSize(200, 100),
      Root: BuildCell(() -> Virtual.List(1000, 25.0, (i int32) -> {
        fixedRendered++
        return Text{ Content: "Row " + i.ToString(), Height: 25 }
      })),
    }
    try {
      fixedWindow.UpdateTree()
      Assert.InRange(fixedRendered, 1, 20)
    } finally {
      fixedWindow.Close()
    }

    var varRendered = 0
    let varWindow = Window{
      Size: LayoutSize(200, 100),
      Root: BuildCell(() -> Virtual.List(500, (i int32) -> i % 2 == 0 ? 20.0 : 40.0, (i int32) -> {
        varRendered++
        return Text{ Content: "Var " + i.ToString() }
      })),
    }
    try {
      varWindow.UpdateTree()
      Assert.InRange(varRendered, 1, 20)
    } finally {
      varWindow.Close()
    }
  }

  @Fact
  func TextSpanOnClickSupportsPointerClickKeyboardEnterAndLinkAccessibility() {
    UiTestThread.Check(() -> {
      var firstClicks = 0
      var secondClicks = 0
      let driver = InputFixtureDriver(BuildCell(() -> Container{
        Width: 320, Height: 80, FontSize: 16,
        Text(
          TextSpan("Read "),
          TextSpan("docs", Style{ Color: Color.Rgb(30, 120, 255) }, () -> { firstClicks++ }),
          TextSpan(" or "),
          TextSpan("guide", Style{ Color: Color.Rgb(30, 120, 255) }, () -> { secondClicks++ })
        ),
      }), 320, 80)
      try {
        let textNode = driver.Window.Tree!!.Children[0]
        if textNode.TextLinks == nil || textNode.TextLinks!!.Length != 2 { return false }

        let linkRect = TextLinks.Bounds(textNode, textNode.TextLinks!![0].Range, 0.0, 0.0)
        let cx = float32(linkRect.X + linkRect.Width * 0.5)
        let cy = float32(linkRect.Y + linkRect.Height * 0.5)
        driver.Move(cx, cy)
        if driver.Input.CurrentCursor() != Cursor.Pointer { return false }
        driver.Press(cx, cy)
        driver.Release(cx, cy)
        if firstClicks != 1 || secondClicks != 0 { return false }

        if !driver.Window.Input.MoveFocus(true) || textNode.FocusedTextLink != 0 { return false }
        if !driver.Window.Input.MoveFocus(true) || textNode.FocusedTextLink != 1 { return false }
        driver.Key(Key.Enter, false, false)
        return secondClicks == 1
      } finally {
        driver.Window.Close()
      }
    })
  }

  @Fact
  func TextCommandPasteDefaultsToNilAndRichTextLayerAutoAttaches() {
    let paste = TextCommand.PasteFromClipboard()
    Assert.Equal(TextCommandKind.Paste, paste.Kind)
    Assert.Null(paste.Text)
    let plain = TextCommand.PastePlainText()
    Assert.Equal(TextCommandKind.PastePlainText, plain.Kind)
    Assert.Null(plain.Text)

    let doc = TextDocument("hello")
    using let controller = TextEditorController(doc)
    using let layer = TextPresentationLayer(doc)
    let editor = TextEditor{ Controller: controller, RichTextLayer: layer }
    Assert.Single(editor.LayerValues)
    Assert.Same(layer, editor.LayerValues[0])
  }

  @Fact
  func PainterScopesUnwindAndRecordTextAndImage() {
    using let img = ImageSource(2, 2, []uint8{255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255})
    let draw Action[Painter, LayoutSize] = (p Painter, size LayoutSize) -> {
      let measured = p.MeasureText("Hi")
      Assert.True(measured.Width > 0.0)
      let _ = p.Clip(ElementRect(0, 0, size.Width, size.Height), 4.0)
      using let _t = p.Transform(Transform{ TranslateX: 4, TranslateY: 2 })
      p.Fill = Color.White
      p.Rect(0, 0, 20, 10)
      p.Text("Hi", Point(2, 2))
      p.Image(img, ElementRect(0, 12, 16, 16))
    }
    let window = Window{
      Size: LayoutSize(120, 80),
      Root: BuildCell(() -> Shape{ Draw: draw, Width: 100, Height: 60 }),
    }
    try {
      window.UpdateTree()
      let shapeNode = window.Tree!!
      let painter = ShapeGeometry.EnsurePainter(shapeNode, shapeNode.Rect)
      Assert.NotNull(painter)
      let actual = painter!!
      Assert.True(actual.HasText)
      Assert.True(actual.HasImages)
      Assert.Equal(1, actual.TransformPushCount)
      Assert.Equal(PainterCommandKind.ClipEnd, actual.Commands[actual.Commands.Count - 1].Kind)
    } finally {
      window.Close()
    }
  }
}
