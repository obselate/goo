package Goo.CoreBehaviorTests

import Goo
import System
import System.Collections.Generic
import System.Linq
import System.Threading
import Xunit

class PublicApiRedesignRegressionTests {
  @Fact
  func PainterAndShapeDrawCommandsSupportStrokeRangeAndObsoleteBoxPaint() {
    let shape = Shape((p Painter, size LayoutSize) -> {
      p.Fill = Paint(Color.Rgb(20, 120, 220))
      p.Stroke = Stroke(Color.White, 2.0)
      p.MoveTo(0.0, 0.0)
      p.LineTo(size.Width, 0.0)
      p.LineTo(size.Width, size.Height)
      p.Close()
      p.Rect(4.0, 4.0, 12.0, 12.0, 2.0)
    }){
      Width = 64,
      Height = 48,
      StrokeStart = 0.1,
      StrokeEnd = 0.8,
    }
    let window = Window{ Size: LayoutSize(100, 100), Root: StaticBlobCell(shape) }
    try {
      window.UpdateTree()
      let node = window.Tree!!
      Assert.Equal(NodeKind.Shape, node.Kind)
      Assert.Equal(0.1, node.StrokeStart, 6)
      Assert.Equal(0.8, node.StrokeEnd, 6)
      let painter = Painter()
      painter.EnsureRecorded(shape.Draw!!, 64.0F, 48.0F, 1uL)
      Assert.Equal(2, painter.Commands.Count)
      let fromPath = Shape.FromPath("M 0 0 L 10 0 L 10 10 Z", 10.0, 10.0)
      Assert.NotNull(fromPath.Path)
      Assert.Throws[ArgumentOutOfRangeException](() -> Shape{ StrokeStart: 1.5 })
      Assert.Throws[ArgumentOutOfRangeException](() -> Shape{ StrokeEnd: -0.1 })
    } finally {
      window.Close()
    }
  }

  @Fact
  func TextInlineBackgroundColorEmitsHighlightAndFadeRespectsNoWrapAndMaxLines() {
    let highlight = Color.Rgb(255, 220, 60)
    let text = Text("ab ", TextSpan("mark", Style{ BackgroundColor: highlight }), " cd"){
      Width = 200,
      FontSize = 16,
      Color = Color.White,
    }
    let styleRange = Assert.Single(text.StyleRanges)
    Assert.Equal(highlight, styleRange.Style.BackgroundColor)

    let created = OffscreenRenderSession.CreateSoftware(CancellationToken.None)
    Assert.Equal(OffscreenRenderStatus.Success, created.Status)
    using let session = created.Session!!
    let rendered = session.RenderAsync(
      StaticBlobCell(text),
      OffscreenRenderOptions(LayoutSize(200, 120), 1.0, Color.Black)
    ).GetAwaiter().GetResult()
    Assert.Equal(OffscreenRenderStatus.Success, rendered.Status)
    let px = rendered.Capture!!.Pixels
    var foundHighlight = false
    var i = 0
    while i + 3 < px.Length {
      if Math.Abs(int32(px[i]) - int32(highlight.R)) <= 2
        && Math.Abs(int32(px[i + 1]) - int32(highlight.G)) <= 2
        && Math.Abs(int32(px[i + 2]) - int32(highlight.B)) <= 2
        && px[i + 3] >= uint8(250) {
        foundHighlight = true
        break
      }
      i += 4
    }
    Assert.True(foundHighlight, "Expected inline TextSpan BackgroundColor to emit a highlight rect.")

    let fadedNoWrap = Text{
      Content: "This is a long single line that must fade under NoWrap",
      Width: 80,
      FontSize: 16,
      TextWrap: TextWrap.NoWrap,
      TextTrimming: TextTrimming.Fade,
      Color: Color.White,
    }
    let fadedMaxLines = Text{
      Content: "Line one words\nLine two words\nLine three words that overflow max lines",
      Width: 120,
      FontSize: 16,
      TextMaxLines: 2,
      TextTrimming: TextTrimming.Fade,
      Color: Color.White,
    }
    let fadeWindow = Window{
      Size: LayoutSize(200, 200),
      Root: StaticBlobCell(Column{ Children: []Blob{ fadedNoWrap, fadedMaxLines } }),
    }
    try {
      fadeWindow.UpdateTree()
      let noWrapNode = fadeWindow.Tree!!.Children[0]
      let maxLinesNode = fadeWindow.Tree!!.Children[1]
      let noWrapLayout = TextLayouts.For(noWrapNode, BoxGeometry.ContentWidth(noWrapNode))
      let maxLinesLayout = TextLayouts.For(maxLinesNode, BoxGeometry.ContentWidth(maxLinesNode))
      Assert.Equal(1, noWrapLayout.Lines.Count)
      Assert.True(maxLinesLayout.Lines.Count <= 2)
      let fadeCompiler = VulkanSceneCompiler(8)
      let _ = fadeCompiler.Compile(fadeWindow.Tree!!, Color.Black, 200.0F, 200.0F)
    } finally {
      fadeWindow.Close()
    }
  }

  @Fact
  func WindowIconsAndTrayOptionsSupportMultiSizeIcons() {
    using let small = ImageSource(16, 16, [16 * 16 * 4]uint8)
    using let large = ImageSource(32, 32, [32 * 32 * 4]uint8)
    let window = Window{
      Size: LayoutSize(100, 100),
      Icons: []ImageSource{ small, large },
    }
    Assert.Equal(2, window.Icons!!.Count)
    Assert.Same(small, window.Icons!![0])
    Assert.Same(large, window.Icons!![1])
    let tray = TrayOptions{ Icons: []ImageSource{ small, large }, Tooltip: "Multi-size" }
    Assert.Equal(2, tray.Icons.Count)
    Assert.Equal("Multi-size", tray.Tooltip)
  }

  @Fact
  func AnimatedStyleDashOffsetPreservesOffsetAcrossStrokeUpdates() {
    let cell = DashMotionCell()
    let window = Window{ Size: LayoutSize(120, 120), Root: cell }
    try {
      window.UpdateTree(0.0)
      cell.DashOffsetAnim.Set(12.5)
      window.UpdateTree(0.016)
      let node = window.Tree!!
      Assert.Equal(12.5, node.Dashes!!.Offset, 3)

      cell.StrokeWidth = 4.0
      cell.Dashes = []float64{ 6.0, 4.0 }
      cell.TriggerRebuild()
      window.UpdateTree(0.016)
      Assert.Equal(12.5, node.Dashes!!.Offset, 3)
      Assert.Equal(4.0F, node.ShapeStrokeWidth.Value)
    } finally {
      window.Close()
    }
  }

  @Fact
  func CellOnErrorCatchesSubtreeFailureAndRetryRecovers() {
    let boundary = ErrorBoundaryCell()
    let window = Window{ Size: LayoutSize(160, 100), Root: boundary }
    try {
      window.UpdateTree()
      Assert.Equal(1, boundary.CaughtCount)
      Assert.Equal("recovered: boom", (window.Tree!!.Content))

      boundary.ShouldThrow = false
      boundary.TriggerRetry()
      window.UpdateTree()
      Assert.Equal("healthy", window.Tree!!.Content)
    } finally {
      window.Close()
    }
  }

  @Fact
  func WindowCurrentAndKeyEventIsAndScrollbarWorkCleanly() {
    Assert.Null(Window.Current)
    let probe = WindowCurrentCell()
    let window = Window{ Size: LayoutSize(200, 120), Root: probe }
    try {
      window.UpdateTree()
      Assert.Same(window, probe.ObservedWindow)
      Assert.Null(Window.Current)

      let ev = KeyEvent{ Key: Key.S, Modifiers: KeyModifiers.Primary, Repeat: false, IsComposing: false }
      Assert.True(ev.Is(Key.S, KeyModifiers.Primary))
      Assert.False(ev.Is(Key.S, KeyModifiers.None))
      let repeated = KeyEvent{ Key: Key.S, Modifiers: KeyModifiers.Primary, Repeat: true, IsComposing: false }
      Assert.False(repeated.Is(Key.S, KeyModifiers.Primary))
      Assert.True(repeated.Is(Key.S, KeyModifiers.Primary, true))
      let composing = KeyEvent{ Key: Key.S, Modifiers: KeyModifiers.Primary, Repeat: false, IsComposing: true }
      Assert.False(composing.Is(Key.S, KeyModifiers.Primary, true))

      let sb = Scrollbar{ Visibility: ScrollbarVisibility.Always, Thickness: 10.0, ReserveSpace: true, ThumbColor: Color.Rgb(80, 120, 200) }
      Assert.Equal(ScrollbarVisibility.Always, sb.Visibility)
      Assert.True(sb.ReserveSpace)
      Assert.Equal(10.0, sb.Thickness)
      Assert.Equal(Color.Rgb(80, 120, 200), sb.ThumbColor)
    } finally {
      window.Close()
    }
  }

  @Fact
  func OffscreenRenderOptionsSettleConvergesAndBoundsPasses() {
    let converging = SettlingCell(3)
    let w1 = Window{ Size: LayoutSize(100, 100), Root: converging }
    try {
      w1.PrepareOffscreenPage(OffscreenRenderOptions(LayoutSize(100, 100), 1.0, Color.Black, OffscreenRenderOptions.DefaultMaxBytes, true))
      Assert.Equal(3, converging.Builds)
      Assert.Equal("pass-3", w1.Tree!!.Content)
    } finally {
      w1.Close()
    }

    let unbounded = SettlingCell(100)
    let w2 = Window{ Size: LayoutSize(100, 100), Root: unbounded }
    try {
      w2.PrepareOffscreenPage(OffscreenRenderOptions(LayoutSize(100, 100), 1.0, Color.Black, OffscreenRenderOptions.DefaultMaxBytes, true))
      Assert.InRange(unbounded.Builds, 2, 33)
    } finally {
      w2.Close()
    }
  }

  private class StaticBlobCell(content Blob) : Cell {
    protected override func Build() Blob -> content
  }

  private class DashMotionCell : Cell {
    internal let DashOffsetAnim Anim[float64]
    internal var StrokeWidth float64 = 2.0
    internal var Dashes []float64 = []float64{ 4.0, 2.0 }

    internal init() {
      DashOffsetAnim = Animate(0.0)
    }

    internal func TriggerRebuild() { Rebuild() }

    protected override func Build() Blob -> Shape{
      Path: VectorPath.Rect(),
      Width: 80,
      Height: 40,
      Stroke: Stroke.Dashed(Color.White, StrokeWidth, Dashes, 0.0),
      Animated: AnimatedStyle{ DashOffset: DashOffsetAnim },
    }
  }

  private class ThrowingChildCell : Cell[bool] {
    protected override func Build() Blob {
      if Props { throw InvalidOperationException("boom") }
      return Text{ Content: "healthy" }
    }
  }

  private class ErrorBoundaryCell : Cell {
    internal var ShouldThrow bool = true
    internal var CaughtCount int32

    internal func TriggerRetry() { Retry() }

    protected override func Build() Blob -> Cell.Mount[bool, ThrowingChildCell](ShouldThrow, "child")

    protected override func OnError(error Exception, source Cell) Blob? {
      CaughtCount++
      return Text{ Content: "recovered: " + error.Message }
    }
  }

  private class WindowCurrentCell : Cell {
    internal var ObservedWindow Window?

    protected override func Build() Blob {
      ObservedWindow = Window.Current
      return Container{ Width: 100, Height: 60 }
    }
  }

  private class SettlingStepCell(parent SettlingCell, targetBuilds int32) : Cell[int32] {
    protected override func Build() Blob -> Text{ Content: "pass-" + Props.ToString() }

    protected override func Mounted() {
      if parent.Builds < targetBuilds {
        let _ = Post(() -> { parent.TriggerRebuild() })
      }
    }
  }

  private class SettlingCell(targetBuilds int32) : Cell {
    internal var Builds int32

    internal func TriggerRebuild() { Rebuild() }

    protected override func Build() Blob {
      Builds++
      return Cell.Mount[int32, SettlingStepCell](
        Builds,
        () -> SettlingStepCell(this, targetBuilds),
        "step-" + Builds.ToString()
      )
    }
  }
}
