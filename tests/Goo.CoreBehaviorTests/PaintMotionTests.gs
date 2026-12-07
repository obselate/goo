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
      cell.RadiusAnim.Set(Length.Pixels(16))
      cell.BgAnim.Set(Color.Hex(0x336699u))
      cell.CallbackAnim.Set(7.0)
      window.UpdateTree()
      Assert.Equal(buildsAfterMount, cell.Builds)
      Assert.Equal(7.0, cell.LastCallback)
      let node = cell.BoxHandle.AttachedNode()!!
      Assert.Equal(0.25F, node.Opacity)
      Assert.Equal(16.0F, node.BorderRadius.Value)
      Assert.Equal(Color.Hex(0x336699u), node.BackgroundColor)

      cell.RebuildAnim.Set(5.0)
      window.UpdateTree()
      Assert.True(cell.Builds > buildsAfterMount)
      Assert.NotNull(MotionConverters.For[float64](0.0))
      Assert.NotNull(MotionConverters.For[Color](Color.Black))
      Assert.NotNull(MotionConverters.For[Point](Point{}))
      Assert.NotNull(MotionConverters.For[Length](Length.Pixels(4)))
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
    OpacityAnim = AnimateValue(1.0)
    RadiusAnim = AnimateValue(Length.Pixels(4))
    BgAnim = AnimateValue(Color.Black)
    CallbackAnim = AnimateValue[float64](0.0, (v float64) -> { LastCallback = v })
    RebuildAnim = Animate(0.0)
  }

  public override func Build() Blob {
    Builds++
    let style = Style{ Width: 100, Height: 40 }
    style.BindPaint(PaintSlot.BackgroundColor, BgAnim)
    return Container{ Handle: BoxHandle, BasedOn: style, Text(RebuildAnim.Value.ToString()) }
      .WithPaint(PaintSlot.Opacity, OpacityAnim)
      .WithPaint(PaintSlot.BorderRadius, RadiusAnim)
  }
}
