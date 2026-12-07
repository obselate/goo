package Goo.CoreBehaviorTests

import Goo
import System
import Xunit

class StyleValueTests {
  @Fact
  func StyleValueEqualityAndAxesAndColorHelpers() {
    let a = Length.Pixels(12.0)
    let b = Length.Pixels(12.0)
    let negZero = Length.Pixels(-0.0)
    let posZero = Length.Pixels(0.0)
    Assert.True(a == b)
    Assert.False(a != b)
    Assert.Equal(a.GetHashCode(), b.GetHashCode())
    Assert.True(negZero == posZero)
    Assert.Equal(negZero.GetHashCode(), posZero.GetHashCode())

    let h = Edges.Horizontal(10)
    Assert.True(h.HasLeft && h.HasRight && !h.HasTop && !h.HasBottom)
    Assert.Equal(Length.Pixels(10), h.Left)
    Assert.Equal(Length.Pixels(10), h.Right)

    let v = Edges.Vertical(6)
    Assert.True(v.HasTop && v.HasBottom && !v.HasLeft && !v.HasRight)
    Assert.True(h != v)
    Assert.True(Edges.Horizontal(10) == h)
    Assert.Equal(Edges.Horizontal(10).GetHashCode(), h.GetHashCode())

    let red = Color.Rgb(255, 0, 0)
    let blue = Color.Rgb(0, 0, 255)
    let ch = Edges[Color].Horizontal(red)
    let cv = Edges[Color].Vertical(blue)
    Assert.True(ch.HasLeft && ch.HasRight && !ch.HasTop && !ch.HasBottom)
    Assert.True(cv.HasTop && cv.HasBottom && !cv.HasLeft && !cv.HasRight)
    Assert.True(ch == Edges[Color].Horizontal(red))
    Assert.True(ch != cv)

    Assert.Equal(BoxShadow{}, BoxShadow{ OffsetX: 0 })

    let hex = Color.Hex(0x112233u)
    Assert.Equal(Color.Rgb(0x11, 0x22, 0x33), hex)
    Assert.Equal(1.0F, hex.A)
    Assert.Throws[ArgumentOutOfRangeException](() -> { let _ = Color.Hex(0x1000000u) })

    let mid = Color.Lerp(Color.Rgb(0, 100, 200), Color.Rgb(100, 200, 0), 0.5)
    Assert.True(MathF.Abs(mid.R - 50.0F / 255.0F) < 0.002F)
    Assert.True(MathF.Abs(mid.G - 150.0F / 255.0F) < 0.002F)
    Assert.True(MathF.Abs(mid.B - 100.0F / 255.0F) < 0.002F)
    Assert.Equal(1.0F, mid.A)
  }

  @Fact
  func PseudoStateDeltaResolvesAndRestoresBaseInheritedAndDefault() {
    let resolver = Resolver{}
    let reconciler = Reconciler{ Res: resolver }
    let parentColor = Color.Rgb(10, 20, 30)
    let baseBg = Color.Rgb(40, 50, 60)
    let hoverBg = Color.Rgb(100, 110, 120)
    let hoverColor = Color.Rgb(200, 210, 220)
    let focusBg = Color.Rgb(150, 160, 170)
    let disabledBg = Color.Rgb(5, 6, 7)
    let root = reconciler.Mount(Column{
      Color: parentColor,
      Children: []Blob{
        Container{
          BackgroundColor: baseBg,
          HoverStyle: Style{ BackgroundColor: hoverBg, Color: hoverColor, Opacity: 0.5 },
          FocusStyle: Style{ BackgroundColor: focusBg },
          DisabledStyle: Style{ BackgroundColor: disabledBg },
          Children: []Blob{ Text("child") },
        },
      },
    })
    try {
      let box = root.Children[0]
      let text = box.Children[0]
      Assert.Equal(baseBg, box.BackgroundColor)
      Assert.Equal(parentColor, box.Color)
      Assert.Equal(parentColor, text.Color)
      Assert.Equal(1.0F, box.Opacity)

      box.Hovered = true
      resolver.Invalidate(box, false)
      resolver.Flush()
      Assert.Equal(hoverBg, box.BackgroundColor)
      Assert.Equal(hoverColor, box.Color)
      Assert.Equal(hoverColor, text.Color)
      Assert.Equal(0.5F, box.Opacity)

      box.FocusVisible = true
      resolver.Invalidate(box, false)
      resolver.Flush()
      Assert.Equal(focusBg, box.BackgroundColor)
      Assert.Equal(hoverColor, box.Color)

      box.Disabled = true
      resolver.Invalidate(box, false)
      resolver.Flush()
      Assert.Equal(disabledBg, box.BackgroundColor)
      Assert.Equal(parentColor, box.Color)
      Assert.Equal(parentColor, text.Color)
      Assert.Equal(1.0F, box.Opacity)

      box.Disabled = false
      box.FocusVisible = false
      box.Hovered = false
      resolver.Invalidate(box, false)
      resolver.Flush()
      Assert.Equal(baseBg, box.BackgroundColor)
      Assert.Equal(parentColor, box.Color)
      Assert.Equal(parentColor, text.Color)
      Assert.Equal(1.0F, box.Opacity)
    } finally { NodeLifecycle.DisposeTree(root) }
  }
}
