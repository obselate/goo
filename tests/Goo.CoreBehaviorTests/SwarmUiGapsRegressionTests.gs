package Goo

import System
import Xunit

class SwarmUiGapsRegressionTests {
  @Fact
  func PaintSlotTransformAndOutlineInvalidateSubtreeCullingAndHitTesting() {
    let cell = SwarmTransformCullCell()
    let window = Window{ Root: cell, Size: LayoutSize(200, 100) }
    try {
      window.UpdateTree()
      let root = window.Tree!!
      let outer = cell.OuterHandle.AttachedNode()!!
      let child = cell.ChildHandle.AttachedNode()!!
      Assert.True(outer.SubtreeCullable)
      Assert.True(outer.HitContained)
      Assert.True(child.SubtreeCullable)

      let compiler = VulkanSceneCompiler(64)
      compiler.Compile(root, Color.Black, 200.0F, 100.0F)
      Assert.Equal(2, compiler.Frame.SolidBoxCount)

      cell.TranslateAnim.Set(Point{ X: 160.0, Y: 0.0 })
      window.UpdateTree()

      Assert.False(child.SubtreeCullable)
      Assert.False(outer.SubtreeCullable)
      Assert.False(child.HitContained)
      Assert.False(outer.HitContained)
      Assert.False(child.PaintContained)
      Assert.False(outer.PaintContained)

      window.PlatformInput.PointerMove(0, PointerDevice.Mouse, 60.0, 20.0, KeyModifiers{}, 0.0F)
      window.PlatformInput.PointerPress(0, PointerDevice.Mouse, 60.0, 20.0, PointerButton.Primary, KeyModifiers{}, 1.0F)
      window.PlatformInput.PointerRelease(0, PointerDevice.Mouse, 60.0, 20.0, PointerButton.Primary, KeyModifiers{}, 0.0F)
      window.UpdateTree()
      Assert.Equal(1, cell.ChildClicks)

      compiler.Compile(root, Color.Black, 200.0F, 100.0F)
      Assert.Equal(3, compiler.Frame.SolidBoxCount)

      cell.TranslateAnim.Set(Point{ X: 0.0, Y: 0.0 })
      window.UpdateTree()
      Assert.False(child.HasVisualTransform)
      Assert.False(child.SubtreeCullable)

      let outlined = cell.OutlineHandle.AttachedNode()!!
      Assert.True(outlined.SubtreeCullable)
      Assert.True(outlined.PaintContained)
      cell.ShowOutline = true
      cell.Rebuild()
      window.UpdateTree()
      Assert.True(outlined.HasOutlineState)
      Assert.False(outlined.SubtreeCullable)
      Assert.False(outlined.PaintContained)
    } finally {
      window.Close()
    }
  }

  @Fact
  func TransitionMsZeroCancelsRetainedAndRemovedTransitionsImmediately() {
    let cell = SwarmTransitionCancelCell()
    let window = Window{ Root: cell, Size: LayoutSize(400, 120) }
    try {
      window.UpdateTree()
      let drawer = cell.DrawerHandle.AttachedNode()!!
      let faded = cell.FadedHandle.AttachedNode()!!
      Assert.Equal(344.0F, drawer.Rect.W)
      Assert.Equal(0.2F, faded.Opacity)
      Assert.Equal(120.0F, Transforming.TranslateX(faded).Value)

      cell.DrawerWidth = 0.0
      cell.DrawerTransitionMs = 130.0
      cell.OmitFadedStyles = true
      cell.FadedTransitionMs = 200.0
      cell.Rebuild()
      window.UpdateTree(0.05)

      Assert.True(drawer.Rect.W > 0.0F && drawer.Rect.W < 344.0F)
      Assert.True(faded.Opacity > 0.2F && faded.Opacity < 1.0F)
      let midTranslate = Transforming.TranslateX(faded).Value
      Assert.True(midTranslate > 0.0F && midTranslate < 120.0F)

      cell.DrawerTransitionMs = 0.0
      cell.FadedTransitionMs = 0.0
      cell.Rebuild()
      window.UpdateTree(0.0)

      Assert.Equal(0.0F, drawer.Rect.W)
      Assert.Equal(0, drawer.Transitions?.Count ?? 0)
      Assert.Equal(1.0F, faded.Opacity)
      Assert.Equal(0.0F, Transforming.TranslateX(faded).Value)
      Assert.Equal(0, faded.Transitions?.Count ?? 0)
    } finally {
      window.Close()
    }
  }

  @Fact
  func DeferredLayoutTargetMatchCancelsQueuedTransition() {
    let cell = SwarmDeferredTransitionCell()
    let window = Window{ Root: cell, Size: LayoutSize(400, 120) }
    try {
      window.UpdateTree()
      let box = cell.BoxHandle.AttachedNode()!!
      Assert.Equal(100.0F, box.Rect.W)
      Assert.True(window.DeferLayoutTargets)

      box.Hovered = true
      window.ResolverForTest.Invalidate(box, false)
      window.ResolverForTest.Flush()
      window.UpdateTree(0.0)
      Assert.Equal(100.0F, box.Rect.W)
      Assert.True((box.Transitions?.Count ?? 0) > 0)

      let prevOrigin = LayoutOrigin.Current
      LayoutOrigin.Current = LayoutCause.Application
      try {
        box.Hovered = false
        window.ResolverForTest.Invalidate(box, false)
        window.ResolverForTest.Flush()
      } finally {
        LayoutOrigin.Current = prevOrigin
      }

      Assert.Equal(0, box.Transitions?.Count ?? 0)
      window.UpdateTree(0.1)
      Assert.Equal(100.0F, box.Rect.W)
    } finally {
      window.Close()
    }
  }

  @Fact
  func TextEditorAcceptsTabControlsIndentationVsFocusTraversal() {
    let document = TextDocument("abc")
    using let controller = TextEditorController(document)
    let cell = SwarmAcceptsTabCell(controller)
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

internal class SwarmTransformCullCell : Cell {
  internal let OuterHandle ElementHandle = ElementHandle()
  internal let ChildHandle ElementHandle = ElementHandle()
  internal let OutlineHandle ElementHandle = ElementHandle()
  internal let TranslateAnim Anim[Point]
  internal var ShowOutline bool
  internal var ChildClicks int32

  init() {
    TranslateAnim = AnimateValue(Point{})
  }

  public override func Build() Blob {
    let outlined = Container{
      Handle: OutlineHandle, Position: PositionType.Absolute,
      Left: 10, Top: 70, Width: 40, Height: 20, BackgroundColor: Color.Rgb(40, 80, 220),
    }
    if ShowOutline {
      outlined.OutlineWidth = Length.Pixels(6)
      outlined.OutlineColor = Color.Rgb(40, 200, 80)
    }
    return Container{
      Width: 200, Height: 100, Position: PositionType.Relative,
      Container{
        Handle: OuterHandle, Position: PositionType.Absolute,
        Left: -120, Top: 0, Width: 80, Height: 60, Overflow: Overflow.Visible,
        Container{
          Handle: ChildHandle, Width: 80, Height: 60, BackgroundColor: Color.Rgb(220, 40, 60),
          OnClick: () -> { ChildClicks++ },
        }.WithPaint(PaintSlot.Translate, TranslateAnim),
      },
      outlined,
    }
  }
}

internal class SwarmTransitionCancelCell : Cell {
  internal let DrawerHandle ElementHandle = ElementHandle()
  internal let FadedHandle ElementHandle = ElementHandle()
  internal var DrawerWidth float64 = 344.0
  internal var DrawerTransitionMs float64 = 0.0
  internal var OmitFadedStyles bool
  internal var FadedTransitionMs float64 = 0.0

  public override func Build() Blob {
    let faded = Container{
      Handle: FadedHandle, Width: 40, Height: 40,
      TransitionMs: FadedTransitionMs,
    }
    if !OmitFadedStyles {
      faded.Opacity = 0.2
      faded.Transform = PanelTransform{ TranslateX: 120 }
    }
    return Container{
      Width: 400, Height: 120, FlexDirection: FlexDirection.Row,
      Container{
        Handle: DrawerHandle, Width: DrawerWidth, Height: 100,
        TransitionMs: DrawerTransitionMs,
        TransitionProperties: []TransitionProperty{ TransitionProperty.Width },
      },
      faded,
    }
  }
}

internal class SwarmDeferredTransitionCell : Cell {
  internal let BoxHandle ElementHandle = ElementHandle()

  public override func Build() Blob -> Container{
    Width: 400, Height: 120, FlexDirection: FlexDirection.Row,
    Container{
      Width: 20, Height: 20,
      LayoutTransition: LayoutTransition{ DurationMs: 120 },
    },
    Container{
      Handle: BoxHandle, Width: 100, Height: 40,
      HoverStyle: Style{ Width: 240 },
      TransitionMs: 200,
      TransitionProperties: []TransitionProperty{ TransitionProperty.Width },
    },
  }
}

internal class SwarmAcceptsTabCell : Cell {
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
