package Goo.CoreBehaviorTests

import Goo
import System
import Xunit

class ElementGeometryAndScrollTests {
  @Fact
  func ElementHandleScrollByAndElementRectBoundsContainPoints() {
    let unmounted = ElementHandle()
    Assert.False(unmounted.ScrollBy(0.0, 10.0))
    let cell = ScrollByViewportCell()
    let win = Window{ Root: cell, Size: LayoutSize(200, 150) }
    try {
      win.UpdateTree()
      Assert.False(cell.Plain.ScrollBy(0.0, 20.0))
      Assert.Throws[ArgumentOutOfRangeException](() -> { let _ = cell.Scroller.ScrollBy(Double.NaN, 0.0) })
      Assert.Throws[ArgumentOutOfRangeException](() -> { let _ = cell.Scroller.ScrollBy(0.0, Double.PositiveInfinity) })
      Assert.True(cell.Scroller.ScrollBy(0.0, 60.0))
      Assert.True(cell.Scroller.ScrollBy(0.0, -20.0))
      for _ in 0 ... 40 { win.UpdateTree(0.05) }
      Assert.True(Math.Abs(cell.Scroller.ScrollOffset.Y - 40.0) < 1.0)
    } finally {
      win.Close()
    }

    let rect = ElementRect(10.0, 20.0, 30.0, 40.0)
    Assert.Equal(10.0, rect.X)
    Assert.Equal(20.0, rect.Y)
    Assert.Equal(30.0, rect.Width)
    Assert.Equal(40.0, rect.Height)
    Assert.Equal(40.0, rect.Right)
    Assert.Equal(60.0, rect.Bottom)
    Assert.True(rect.Contains(Point{ X: 10.0, Y: 20.0 }))
    Assert.True(rect.Contains(Point{ X: 39.9, Y: 59.9 }))
    Assert.False(rect.Contains(Point{ X: 40.0, Y: 20.0 }))
    Assert.False(rect.Contains(Point{ X: 10.0, Y: 60.0 }))
    Assert.False(rect.Contains(Point{ X: 9.9, Y: 20.0 }))
    Assert.False(ElementRect{}.Contains(Point{ X: 0.0, Y: 0.0 }))
  }
}

private class ScrollByViewportCell : Cell {
  internal let Scroller ElementHandle = ElementHandle()
  internal let Plain ElementHandle = ElementHandle()

  protected override func Build() Blob {
    let items = Column{ Handle: Scroller, Width: 200, Height: 100, OverflowY: Overflow.Scroll }
    for i in 0 ... 20 {
      items.Children.Add(Container{ Height: 25, Children: []Blob{ Text("Item " + i.ToString()) } })
    }
    return Column{
      Width: 200, Height: 150,
      Children: []Blob{
        items,
        Container{ Handle: Plain, Height: 30 },
      },
    }
  }
}
