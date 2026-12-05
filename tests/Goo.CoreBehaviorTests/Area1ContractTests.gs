package Goo.CoreBehaviorTests

import Goo
import System
import System.Collections.Generic
import Xunit

class Area1ContractTests {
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
  func GenericMotionAndPaintSlotsDriveNodesWithoutRebuild() {
    let cell = Area1MotionCell()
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

  @Fact
  func KeylessCellMountAndPublicPortalChildren() {
    let portal = Portal()
    portal.Children = []Blob{ Text("inside-portal") }
    Assert.Single(portal.Children)

    let root = Area1MountAndPortalCell()
    let window = Window{ Root: root, Size: LayoutSize(200, 100) }
    try {
      window.UpdateTree()
      let tree = window.Tree!!
      Assert.Equal(4, tree.Children.Count)
      Assert.Equal("factory:7", tree.Children[0].Content)
      Assert.Equal("input:11", tree.Children[1].Content)
      Assert.Equal("input-factory:13:9", tree.Children[2].Content)
      Assert.True(tree.Children[3].IsPortal)
      Assert.Equal("portal-child", tree.Children[3].Children[0].Content)
    } finally { window.Close() }
  }

  @Fact
  func ContextDefaultAndReactiveTryReadWakeOnLaterValue() {
    let defaultCtx = Context[int32](42)
    let optionalCtx = Context[string]()
    let cell = Area1ContextCell(defaultCtx, optionalCtx)
    let window = Window{ Root: cell, Size: LayoutSize(200, 100) }
    try {
      window.UpdateTree()
      Assert.Equal(42, defaultCtx.Read(window))
      Assert.False(optionalCtx.TryRead(window, out var missing))
      Assert.Equal("42:none", window.Tree!!.Content)

      optionalCtx.Set(window, "hello")
      window.UpdateTree()
      Assert.True(optionalCtx.TryRead(window, out var present))
      Assert.Equal("hello", present)
      Assert.Equal("42:hello", window.Tree!!.Content)

      defaultCtx.Set(window, 99)
      window.UpdateTree()
      Assert.Equal("99:hello", window.Tree!!.Content)

      cell.UseScope.Value = true
      window.UpdateTree()
      Assert.Equal("7:scoped", window.Tree!!.Children[0].Content)
    } finally { window.Close() }
  }

  @Fact
  func ExplicitCallbackRebuildAndStateUpdate() {
    let counter = State[int32](1)
    let cell = Area1ExplicitCounterCell("ok", Color.Hex(0x112233u), counter)
    let window = Window{ Root: cell, Size: LayoutSize(200, 100) }
    try {
      window.UpdateTree()
      let builds = cell.Builds
      Assert.Equal("ok:1:0", window.Tree!!.Content)

      // Callbacks that touch no State and call neither Set nor Rebuild never trigger a rebuild,
      // even when the Cell holds mutable scratch fields and arbitrary references.
      window.PlatformInput.PointerMove(0, PointerDevice.Mouse, 10, 10, KeyModifiers{}, 0)
      window.UpdateTree()
      Assert.Equal(1, cell.PointerMoves)
      Assert.Equal(builds, cell.Builds)

      // State.Update computes next value and rebuilds subscribed Cell.
      counter.Update(v -> v + 4)
      window.UpdateTree()
      Assert.Equal(builds + 1, cell.Builds)
      Assert.Equal("ok:5:0", window.Tree!!.Content)

      // Equal State.Update does not rebuild.
      counter.Update(v -> v)
      window.UpdateTree()
      Assert.Equal(builds + 1, cell.Builds)

      // Cell.Set rebuilds only when the value changes and throws during Build before mutating.
      Assert.False(cell.SetLocal(0))
      window.UpdateTree()
      Assert.Equal(builds + 1, cell.Builds)
      Assert.True(cell.SetLocal(3))
      window.UpdateTree()
      Assert.Equal(builds + 2, cell.Builds)
      Assert.Equal("ok:5:3", window.Tree!!.Content)

      cell.WriteInBuild = true
      cell.Rebuild()
      Assert.Throws[InvalidOperationException](() -> window.UpdateTree())
      Assert.Equal(3, cell.Local)
    } finally { window.Close() }
  }

  @Fact
  func ObservableTracksPerMemberAndSupportsBulkNotify() {
    let store = Area1ObservableStore()
    let cellA = Area1ObservableReaderCell(store, true)
    let cellB = Area1ObservableReaderCell(store, false)
    let root = Area1PairRoot(cellA, cellB)
    let win = Window{ Root: root, Size: LayoutSize(200, 100) }
    try {
      win.UpdateTree()
      Assert.Equal(1, cellA.Builds)
      Assert.Equal(1, cellB.Builds)
      Assert.Equal("a:init", win.Tree!!.Children[0].Content)
      Assert.Equal("b:0", win.Tree!!.Children[1].Content)

      // Updating Title via implicit @CallerMemberName property setter wakes only cellA, not cellB.
      store.Title = "init"
      win.UpdateTree()
      Assert.Equal(1, cellA.Builds)
      Assert.Equal(1, cellB.Builds)
      store.Title = "next"
      win.UpdateTree()
      Assert.Equal(2, cellA.Builds)
      Assert.Equal(1, cellB.Builds)
      Assert.Equal("a:next", win.Tree!!.Children[0].Content)

      // Updating Count wakes only cellB, not cellA.
      Assert.True(store.SetCount(7))
      win.UpdateTree()
      Assert.Equal(2, cellA.Builds)
      Assert.Equal(2, cellB.Builds)
      Assert.Equal("b:7", win.Tree!!.Children[1].Content)

      // Notify() with no member notifies all subscribed readers.
      store.BulkReplace("bulk", 9)
      win.UpdateTree()
      Assert.Equal(3, cellA.Builds)
      Assert.Equal(3, cellB.Builds)
      Assert.Equal("a:bulk", win.Tree!!.Children[0].Content)
      Assert.Equal("b:9", win.Tree!!.Children[1].Content)
    } finally { win.Close() }
  }

  @Fact
  func SingleObjectStateTransitionsAcrossZeroOneAndMultipleReaders() {
    let shared = State[int32](1)
    let c1 = Area1SharedStateReaderCell(shared)
    let c2 = Area1SharedStateReaderCell(shared)
    let c3 = Area1SharedStateReaderCell(shared)
    let root = Area1TripleRoot(c1, c2, c3)
    let win = Window{ Root: root, Size: LayoutSize(200, 100) }
    try {
      win.UpdateTree()
      Assert.Equal(1, c1.Builds)
      Assert.Equal(1, c2.Builds)
      Assert.Equal(1, c3.Builds)

      shared.Value = 2
      win.UpdateTree()
      Assert.Equal(2, c1.Builds)
      Assert.Equal(2, c2.Builds)
      Assert.Equal(2, c3.Builds)

      // Drop c1 (primary slot 0) so c3 moves into primary, then drop c2, leaving only c3.
      c1.Active = false
      c1.Rebuild()
      win.UpdateTree()
      c2.Active = false
      c2.Rebuild()
      win.UpdateTree()
      let b1 = c1.Builds
      let b2 = c2.Builds
      let b3 = c3.Builds

      shared.Value = 3
      win.UpdateTree()
      Assert.Equal(b1, c1.Builds)
      Assert.Equal(b2, c2.Builds)
      Assert.Equal(b3 + 1, c3.Builds)
      Assert.Equal("3", win.Tree!!.Children[2].Content)
    } finally { win.Close() }
  }

  @Fact
  func InlineCellMountSkipsOnEqualInputAndRetainsReactiveSubscriptions() {
    let store = Area1ObservableStore()
    let ctx = Context[string]("light")
    let host = Area1InlineMountHost(store, ctx)
    let win = Window{ Root: host, Size: LayoutSize(200, 100) }
    try {
      win.UpdateTree()
      Assert.Equal(1, host.Builds)
      Assert.Equal(1, host.InlineBuilds)
      Assert.Equal("0:init:light", win.Tree!!.Children[1].Content)

      // Changing host-only state rebuilds host, but inline Cell.Mount skips because tuple input is unchanged.
      host.SetOuter(5)
      win.UpdateTree()
      Assert.Equal(2, host.Builds)
      Assert.Equal(1, host.InlineBuilds)
      Assert.Equal("5", win.Tree!!.Children[0].Content)

      // Subscriptions inside the skipped inline Cell remain active and rebuild only the inline Cell.
      store.SetTitle("updated")
      win.UpdateTree()
      Assert.Equal(2, host.Builds)
      Assert.Equal(2, host.InlineBuilds)
      Assert.Equal("0:updated:light", win.Tree!!.Children[1].Content)

      ctx.Set(win, "dark")
      win.UpdateTree()
      Assert.Equal(2, host.Builds)
      Assert.Equal(3, host.InlineBuilds)
      Assert.Equal("0:updated:dark", win.Tree!!.Children[1].Content)

      // Changing inline input triggers inline rebuild.
      host.SetFilter(2)
      win.UpdateTree()
      Assert.Equal(3, host.Builds)
      Assert.Equal(4, host.InlineBuilds)
      Assert.Equal("2:updated:dark", win.Tree!!.Children[1].Content)
    } finally { win.Close() }
  }

  @Fact
  func InputValidationGuardsRejectInvalidValues() {
    Assert.Throws[ArgumentOutOfRangeException](() -> { let _ = VirtualItem{ Index: -1 } })
    Assert.Throws[ArgumentOutOfRangeException](() -> {
      let img = Image()
      img.Fit = ImageFit(99)
    })
    Assert.Throws[ArgumentOutOfRangeException](() -> {
      let surface = GpuSurface()
      surface.PixelsPerUnit = 0.0
    })
    Assert.Throws[ArgumentOutOfRangeException](() -> {
      let surface = GpuSurface()
      surface.Sampling = GpuSurfaceSampling(99)
    })
    Assert.Throws[ArgumentNullException](() -> {
      let _ = Each[string](Area1NullRef[IReadOnlyList[string]]{}.Value, s -> s, s -> Text(s))
    })
    Assert.Throws[ArgumentNullException](() -> {
      let _ = Color.Parse(Area1NullRef[string]{}.Value)
    })
    let badVirtual = Window{
      Root: Area1InvalidVirtualCell(),
      Size: LayoutSize(100, 100),
    }
    try {
      Assert.Throws[ArgumentOutOfRangeException](() -> badVirtual.UpdateTree())
    } finally { badVirtual.Close() }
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

  private func makeKeyedColumn(keys []string) Blob {
    let col = Column{}
    for k in keys { col.Children.Add(Text(k){ .Key: k }) }
    return col
  }

  @Fact
  func KeyedDiffPrefixSuffixAndMiddleReorderPreserveNodeIdentity() {
    let reconciler = Reconciler{ Res: Resolver{} }
    let root = reconciler.Mount(makeKeyedColumn([]string{ "a", "b", "c", "d" }))
    try {
      let nodeA = root.Children[0]
      let nodeB = root.Children[1]
      let nodeC = root.Children[2]
      let nodeD = root.Children[3]

      // Prepend ("x" before matching suffix a,b,c,d)
      reconciler.Diff(root, makeKeyedColumn([]string{ "x", "a", "b", "c", "d" }))
      Assert.Equal(5, root.Children.Count)
      Assert.Same(nodeA, root.Children[1])
      Assert.Same(nodeD, root.Children[4])

      // Append ("y" after matching prefix)
      reconciler.Diff(root, makeKeyedColumn([]string{ "x", "a", "b", "c", "d", "y" }))
      Assert.Equal(6, root.Children.Count)
      Assert.Same(nodeA, root.Children[1])
      Assert.Same(nodeD, root.Children[4])

      // Middle reorder (matching prefix "x" and suffix "y", swapped inner keys + drop "b", add "m")
      reconciler.Diff(root, makeKeyedColumn([]string{ "x", "d", "m", "a", "c", "y" }))
      Assert.Equal(6, root.Children.Count)
      Assert.Same(nodeD, root.Children[1])
      Assert.Same(nodeA, root.Children[3])
      Assert.Same(nodeC, root.Children[4])
      Assert.True(nodeB.Retired)
    } finally { NodeLifecycle.DisposeTree(root) }
  }

  @Fact
  func CellStateReadCountTransitionsAcrossInlinePrimaryAndOverflow() {
    let cell = Area1DynamicStateReadsCell()
    let win = Window{ Root: cell, Size: LayoutSize(200, 100) }
    try {
      win.UpdateTree()
      Assert.Equal("0", win.Tree!!.Content)

      // 0 -> 1 (inline primary slot)
      cell.Mode = 1
      cell.Rebuild()
      win.UpdateTree()
      Assert.Equal("1:10", win.Tree!!.Content)
      cell.S1.Value = 11
      win.UpdateTree()
      Assert.Equal("1:11", win.Tree!!.Content)

      // 1 -> 3 (overflow list)
      cell.Mode = 3
      cell.Rebuild()
      win.UpdateTree()
      Assert.Equal("3:11:20:30", win.Tree!!.Content)
      cell.S3.Value = 35
      win.UpdateTree()
      Assert.Equal("3:11:20:35", win.Tree!!.Content)

      // 3 -> 1 (shrinks back to inline primary; S3 unsubscribed)
      cell.Mode = 1
      cell.Rebuild()
      win.UpdateTree()
      let buildsBefore = cell.Builds
      cell.S3.Value = 99
      win.UpdateTree()
      Assert.Equal(buildsBefore, cell.Builds)

      // 1 -> 0 (clears primary; S1 unsubscribed)
      cell.Mode = 0
      cell.Rebuild()
      win.UpdateTree()
      let buildsZero = cell.Builds
      cell.S1.Value = 99
      win.UpdateTree()
      Assert.Equal(buildsZero, cell.Builds)
    } finally { win.Close() }
  }
}

private struct Area1NullRef[T] {
  internal var Value T
}

internal class Area1DynamicStateReadsCell : Cell {
  internal var Mode int32
  internal let S1 State[int32] = State[int32](10)
  internal let S2 State[int32] = State[int32](20)
  internal let S3 State[int32] = State[int32](30)
  internal var Builds int32

  public override func Build() Blob {
    Builds++
    if Mode == 0 { return Text("0") }
    if Mode == 1 { return Text("1:${S1.Value}") }
    return Text("3:${S1.Value}:${S2.Value}:${S3.Value}")
  }
}

internal class Area1ExplicitCounterCell : Cell {
  private let label string
  private let tint Color
  private let counter State[int32]
  internal var Local int32
  internal var PointerMoves int32
  internal var Builds int32
  internal var WriteInBuild bool

  init(label string, tint Color, counter State[int32]) {
    this.label = label
    this.tint = tint
    this.counter = counter
  }

  internal func SetLocal(next int32) bool -> Set(ref Local, next)

  public override func Build() Blob {
    Builds++
    if WriteInBuild {
      WriteInBuild = false
      Set(ref Local, 999)
    }
    return Text{
      Content: "$label:${counter.Value}:$Local",
      Color: tint,
      Width: 100,
      Height: 40,
      OnPointerMove: _ -> { PointerMoves++ },
    }
  }
}

internal class Area1ObservableStore : Observable {
  private var title string = "init"
  private var count int32

  public prop Title string {
    get -> Track(title, "Title")
    set { Set(ref title, value, "Title") }
  }

  public prop Count int32 {
    get -> Track(count, "Count")
    set { Set(ref count, value, "Count") }
  }

  public func SetTitle(next string) bool -> Set(ref title, next, "Title")
  public func SetCount(next int32) bool -> Set(ref count, next, "Count")
  public func BulkReplace(nextTitle string, nextCount int32) {
    title = nextTitle
    count = nextCount
    Notify()
  }
}

internal class Area1ObservableReaderCell : Cell {
  private let store Area1ObservableStore
  private let readTitle bool
  internal var Builds int32

  init(store Area1ObservableStore, readTitle bool) {
    this.store = store
    this.readTitle = readTitle
  }

  public override func Build() Blob {
    Builds++
    return readTitle ? Text("a:${store.Title}") : Text("b:${store.Count}")
  }
}

internal class Area1PairRoot(first Cell, second Cell) : Cell {
  public override func Build() Blob -> Column{
    Children: []Blob{
      Cell.Mount("a", () -> first),
      Cell.Mount("b", () -> second),
    },
  }
}

internal class Area1SharedStateReaderCell(shared State[int32]) : Cell {
  internal var Active bool = true
  internal var Builds int32

  public override func Build() Blob {
    Builds++
    return Text(Active ? shared.Value.ToString() : "off")
  }
}

internal class Area1TripleRoot(a Cell, b Cell, c Cell) : Cell {
  public override func Build() Blob -> Column{
    Children: []Blob{
      Cell.Mount("1", () -> a),
      Cell.Mount("2", () -> b),
      Cell.Mount("3", () -> c),
    },
  }
}

internal class Area1InlineMountHost(store Area1ObservableStore, ctx Context[string]) : Cell {
  private var outer int32
  private var filter int32
  internal var Builds int32
  internal var InlineBuilds int32

  internal func SetOuter(next int32) { Set(ref outer, next) }
  internal func SetFilter(next int32) { Set(ref filter, next) }

  public override func Build() Blob {
    Builds++
    return Column{
      Children: []Blob{
        Text(outer.ToString()),
        Cell.Mount("inline", (filter, store, ctx, this), d -> {
          d.Item4.InlineBuilds++
          return Text("${d.Item1}:${d.Item2.Title}:${d.Item3.Read()}")
        }),
      },
    }
  }
}

internal class Area1MotionCell : Cell {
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

internal class Area1FactoryChild : Cell {
  private let tag int32
  init(tag int32) { this.tag = tag }
  public override func Build() Blob -> Text("factory:$tag")
}

internal class Area1InputChild : Cell[int32] {
  protected override func Build(input int32) Blob -> Text("input:$input")
}

internal class Area1InputFactoryChild : Cell[int32] {
  private let extra int32
  init(extra int32) { this.extra = extra }
  protected override func Build(input int32) Blob -> Text("input-factory:$input:$extra")
}

internal class Area1MountAndPortalCell : Cell {
  public override func Build() Blob {
    let portal = Portal()
    portal.Children = []Blob{ Text("portal-child") }
    return Column{
      Children: []Blob{
        Cell.Mount(() -> Area1FactoryChild(7)),
        Cell.Mount[int32, Area1InputChild](11),
        Cell.Mount[int32, Area1InputFactoryChild](13, () -> Area1InputFactoryChild(9)),
        portal,
      },
    }
  }
}

internal class Area1ContextCell : Cell {
  private let defaultCtx Context[int32]
  private let optionalCtx Context[string]
  internal let UseScope State[bool] = State[bool](false)

  init(defaultCtx Context[int32], optionalCtx Context[string]) {
    this.defaultCtx = defaultCtx
    this.optionalCtx = optionalCtx
  }

  public override func Build() Blob {
    if UseScope.Value {
      return defaultCtx.Scope(7, () -> optionalCtx.Scope("scoped", () -> Container{
        Children: []Blob{ Cell.Mount(() -> Area1ContextLeaf(defaultCtx, optionalCtx)) },
      }))
    }
    let num = defaultCtx.Read()
    let text = if optionalCtx.TryRead(out var value) { value } else { "none" }
    return Text("$num:$text")
  }
}

internal class Area1ContextLeaf : Cell {
  private let defaultCtx Context[int32]
  private let optionalCtx Context[string]

  init(defaultCtx Context[int32], optionalCtx Context[string]) {
    this.defaultCtx = defaultCtx
    this.optionalCtx = optionalCtx
  }

  public override func Build() Blob {
    let num = defaultCtx.Read()
    let text = if optionalCtx.TryRead(out var value) { value } else { "none" }
    return Text("$num:$text")
  }
}

internal class Area1InvalidVirtualCell : Cell {
  public override func Build() Blob -> Virtual{
    Source: Area1InvalidVirtualSource(),
    Width: 100,
    Height: 100,
  }
}

internal class Area1InvalidVirtualSource : VirtualState, VirtualSource {
  public func State(current VirtualState?) VirtualState -> this
  public override func NeedsRealize(viewport VirtualViewport) bool -> false
  public override func Realize(viewport VirtualViewport, output VirtualOutput) {
    output.ItemCount = -1
  }
}
