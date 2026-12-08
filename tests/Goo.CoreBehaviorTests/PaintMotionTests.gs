package Goo.CoreBehaviorTests

import Goo
import Xunit

class PaintMotionTests {
  @Fact
  func GenericMotionAndPaintSlotsDriveNodesWithoutRebuild() {
    let cell = PaintSlotMotionCell()
    let window = Window{ Root: cell, Size: LayoutSize(200, 100) }
    try {
      window.UpdateTree()
      let buildsAfterMount = cell.Builds
      cell.OpacityAnim.Set(0.25)
      cell.RadiusAnim.Set(Length.Px(16))
      cell.BgAnim.Set(Color.Hex(0x336699))
      cell.CallbackAnim.Set(7.0)
      window.UpdateTree()
      Assert.Equal(buildsAfterMount, cell.Builds)
      Assert.Equal(7.0, cell.LastCallback)
      let node = cell.BoxHandle.AttachedNode()!!
      Assert.Equal(0.25F, node.Opacity)
      Assert.Equal(16.0F, node.BorderRadius.Value)
      Assert.Equal(Color.Hex(0x336699), node.BackgroundColor)

      cell.RebuildAnim.Set(5.0)
      window.UpdateTree()
      Assert.True(cell.Builds > buildsAfterMount)
      Assert.NotNull(MotionConverters.For[float64](0.0))
      Assert.NotNull(MotionConverters.For[Color](Color.Black))
      Assert.NotNull(MotionConverters.For[Point](Point{}))
      Assert.NotNull(MotionConverters.For[Length](Length.Px(4)))
    } finally { window.Close() }
  }
}

private class PaintSlotMotionCell : Cell {
  internal let BoxHandle ElementHandle = ElementHandle()
  internal let OpacityAnim Anim[float64]
  internal let RadiusAnim Anim[Length]
  internal let BgAnim Anim[Color]
  internal let CallbackAnim Anim[float64]
  internal let RebuildAnim Anim[float64]
  internal var Builds int32
  internal var LastCallback float64

  init() {
    OpacityAnim = Animate(1.0)
    RadiusAnim = Animate(Length.Px(4))
    BgAnim = Animate(Color.Black)
    CallbackAnim = Animate[float64](0.0, (v float64) -> { LastCallback = v })
    RebuildAnim = Animate(0.0)
  }

  protected override func Build() Blob {
    Builds++
    let style = Style{ Width: 100, Height: 40, Animated: AnimatedStyle{ BackgroundColor: BgAnim } }
    return Container{
      Handle: BoxHandle,
      BasedOn: style,
      Animated: AnimatedStyle{ Opacity: OpacityAnim, BorderRadius: RadiusAnim },
      Text(RebuildAnim.Value.ToString()),
    }
  }
}
