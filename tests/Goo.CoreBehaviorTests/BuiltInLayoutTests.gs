import Goo
import System
import Xunit

class BuiltInLayoutTests {
  private func mountAndLayout(root Blob, width float32, height float32) Node {
    let node = Reconciler{ Res: Resolver{} }.Mount(root)
    Layout().Calculate(node, width, height)
    return node
  }

  @Fact
  func GridVariadicAndRepeatPatternsArrangeTracks() {
    let repeated = GridTrack.Repeat(2, GridTrack.Fixed(40), GridTrack.Fr(1))
    Assert.Equal(4, repeated.Length)
    Assert.Equal(GridUnit.Fixed, repeated[0].Unit)
    Assert.Equal(GridUnit.Fraction, repeated[1].Unit)
    Assert.Equal(GridUnit.Fixed, repeated[2].Unit)
    Assert.Equal(GridUnit.Fraction, repeated[3].Unit)

    let root = Container{
      Width: 300, Height: 100,
      Layout: Grid(GridTrack.Fixed(60), GridTrack.Fr(1), GridTrack.Fixed(40)),
      Container{ Key: "a" },
      Container{ Key: "b" },
      Container{ Key: "c" },
    }
    let node = mountAndLayout(root, 300.0F, 100.0F)
    Assert.Equal(60.0F, node.Children[0].Rect.W)
    Assert.Equal(200.0F, node.Children[1].Rect.W)
    Assert.Equal(40.0F, node.Children[2].Rect.W)
  }

  @Fact
  func GridAutoFillPreservesEmptyTracksWhileAutoFitCollapsesThem() {
    let fillRoot = Container{
      Width: 320, Height: 60, ColumnGap: 10,
      Layout: Grid.AutoFill(100),
      Container{ Key: "a", Height: 40 },
    }
    let fitRoot = Container{
      Width: 320, Height: 60, ColumnGap: 10,
      Layout: Grid.AutoFit(100),
      Container{ Key: "a", Height: 40 },
    }
    let fillNode = mountAndLayout(fillRoot, 320.0F, 60.0F)
    let fitNode = mountAndLayout(fitRoot, 320.0F, 60.0F)
    Assert.InRange(fillNode.Children[0].Rect.W, 99.5F, 100.5F)
    Assert.InRange(fitNode.Children[0].Rect.W, 319.5F, 320.5F)
  }

  @Fact
  func GridEmptyExplicitAndIndefiniteFractionMeasurement() {
    let emptyGrid = Container{
      ColumnGap: 10, RowGap: 5,
      Layout: Grid{
        Columns: []GridTrack{ GridTrack.Fixed(40), GridTrack.Fixed(60) },
        Rows: []GridTrack{ GridTrack.Fixed(20), GridTrack.Fixed(30) },
      },
    }
    let emptyHost = mountAndLayout(Container{ Width: 400, Height: 400, AlignItems: AlignItems.FlexStart, emptyGrid }, 400.0F, 400.0F)
    Assert.Equal(110.0F, emptyHost.Children[0].Rect.W)
    Assert.Equal(55.0F, emptyHost.Children[0].Rect.H)

    let frGrid = Container{
      Layout: Grid(GridTrack.Fr(1), GridTrack.Fr(2)),
      Container{ Key: "c0", Width: 50, Height: 20 },
      Container{ Key: "c1", Width: 40, Height: 20 },
    }
    let frHost = mountAndLayout(Container{ Width: 400, Height: 200, FlexDirection: FlexDirection.Row, AlignItems: AlignItems.FlexStart, frGrid }, 400.0F, 200.0F)
    Assert.Equal(150.0F, frHost.Children[0].Rect.W)
  }

  @Fact
  func OverlayCenterDockPlaceAndInheritedRtlCustomLayout() {
    let overlayNode = mountAndLayout(Container{
      Width: 200, Height: 100, Layout: Overlay.Center,
      Container{ Key: "centered", Width: 40, Height: 20 },
    }, 200.0F, 100.0F)
    Assert.Equal(80.0F, overlayNode.Children[0].Rect.X)
    Assert.Equal(40.0F, overlayNode.Children[0].Rect.Y)

    let dockNode = mountAndLayout(Container{
      Width: 200, Height: 100, Direction: Direction.RightToLeft,
      Container{
        Width: 200, Height: 100, Layout: Dock.Default,
        Dock.Place(Container{ Key: "start", Width: 50 }, DockEdge.Start),
        Dock.Place(Container{ Key: "right", Width: 30 }, DockEdge.Right),
        Dock.Place(Container{ Key: "fill" }, DockEdge.Fill),
      },
    }, 200.0F, 100.0F)
    let inner = dockNode.Children[0]
    Assert.Equal(150.0F, inner.Children[0].Rect.X)
    Assert.Equal(120.0F, inner.Children[1].Rect.X)
    Assert.Equal(120.0F, inner.Children[2].Rect.W)
  }

  @Fact
  func BuiltInLayoutEqualityRetainsCustomLayoutStateAcrossRebuilds() {
    let g1 = Grid(GridTrack.Fixed(80), GridTrack.Fr(1))
    let g2 = Grid(GridTrack.Fixed(80), GridTrack.Fr(1))
    let g3 = Grid(GridTrack.Fixed(90), GridTrack.Fr(1))
    Assert.True(g1 == g2)
    Assert.Equal(g1.GetHashCode(), g2.GetHashCode())
    Assert.True(g1 != g3)
    Assert.True(Overlay.Center == Overlay{ HorizontalAlign: LayoutAlign.Center, VerticalAlign: LayoutAlign.Center })
    Assert.True(Dock.Default == Dock{ LastChildFill: true })
    Assert.True(Dock.Default != Dock{ LastChildFill: false })

    let rec = Reconciler{ Res: Resolver{} }
    let node = rec.Mount(Container{ Width: 200, Height: 80, Layout: g1, Container{ Key: "a" }, Container{ Key: "b" } })
    let layout = Layout()
    layout.Calculate(node, 200.0F, 80.0F)
    let stateBefore = node.RetainedCustomLayout!!
    let scratchBefore = stateBefore.RetainedAlgorithmScratch
    Assert.NotNull(scratchBefore)

    let _ = rec.Diff(node, Container{ Width: 200, Height: 80, Layout: g2, Container{ Key: "a" }, Container{ Key: "b" } })
    Assert.Same(stateBefore, node.RetainedCustomLayout)
    Assert.Same(scratchBefore, node.RetainedCustomLayout!!.RetainedAlgorithmScratch)
  }
}
