package Goo

import System
import Xunit

class StyleTransitionCancellationTests {
  @Fact
  func TransitionMsZeroCancelsRetainedAndRemovedTransitionsImmediately() {
    let cell = TransitionCancelCell()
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
      cell.RequestRebuild()
      window.UpdateTree(0.05)

      Assert.True(drawer.Rect.W > 0.0F && drawer.Rect.W < 344.0F)
      Assert.True(faded.Opacity > 0.2F && faded.Opacity < 1.0F)
      let midTranslate = Transforming.TranslateX(faded).Value
      Assert.True(midTranslate > 0.0F && midTranslate < 120.0F)

      cell.DrawerTransitionMs = 0.0
      cell.FadedTransitionMs = 0.0
      cell.RequestRebuild()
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
    let cell = DeferredTransitionCell()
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
}

internal class TransitionCancelCell : Cell {
  internal let DrawerHandle ElementHandle = ElementHandle()
  internal let FadedHandle ElementHandle = ElementHandle()
  internal var DrawerWidth float64 = 344.0
  internal var DrawerTransitionMs float64 = 0.0
  internal var OmitFadedStyles bool
  internal var FadedTransitionMs float64 = 0.0

  protected override func Build() Blob {
    let faded = Container{
      Handle: FadedHandle, Width: 40, Height: 40,
      TransitionDuration: TimeSpan.FromMilliseconds(FadedTransitionMs),
    }
    if !OmitFadedStyles {
      faded.Opacity = 0.2
      faded.Transform = Transform{ TranslateX: 120 }
    }
    return Container{
      Width: 400, Height: 120, FlexDirection: FlexDirection.Row,
      Container{
        Handle: DrawerHandle, Width: DrawerWidth, Height: 100,
        TransitionDuration: TimeSpan.FromMilliseconds(DrawerTransitionMs),
        TransitionProperties: []TransitionProperty{ TransitionProperty.Width },
      },
      faded,
    }
  }
}

internal class DeferredTransitionCell : Cell {
  internal let BoxHandle ElementHandle = ElementHandle()

  protected override func Build() Blob -> Container{
    Width: 400, Height: 120, FlexDirection: FlexDirection.Row,
    Container{
      Width: 20, Height: 20,
      LayoutTransition: LayoutTransition{ Duration: TimeSpan.FromMilliseconds(120) },
    },
    Container{
      Handle: BoxHandle, Width: 100, Height: 40,
      HoverStyle: Style{ Width: 240 },
      TransitionDuration: TimeSpan.FromMilliseconds(200),
      TransitionProperties: []TransitionProperty{ TransitionProperty.Width },
    },
  }
}
