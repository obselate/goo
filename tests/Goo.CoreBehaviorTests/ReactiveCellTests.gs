package Goo.CoreBehaviorTests

import Goo
import System
import Xunit

class ReactiveCellTests {
  @Fact
  func KeylessCellMountAndPublicPortalChildren() {
    let portal = Portal()
    portal.Children = []Blob{ Text("inside-portal") }
    Assert.Single(portal.Children)

    let root = KeylessMountAndPortalCell()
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
    let cell = DefaultAndOptionalContextCell(defaultCtx, optionalCtx)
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
    let cell = ExplicitCounterCell("ok", Color.Hex(0x112233u), counter)
    let window = Window{ Root: cell, Size: LayoutSize(200, 100) }
    try {
      window.UpdateTree()
      let builds = cell.Builds
      Assert.Equal("ok:1:0", window.Tree!!.Content)

      window.PlatformInput.PointerMove(0, PointerDevice.Mouse, 10, 10, KeyModifiers{}, 0)
      window.UpdateTree()
      Assert.Equal(1, cell.PointerMoves)
      Assert.Equal(builds, cell.Builds)

      counter.Update(v -> v + 4)
      window.UpdateTree()
      Assert.Equal(builds + 1, cell.Builds)
      Assert.Equal("ok:5:0", window.Tree!!.Content)

      counter.Update(v -> v)
      window.UpdateTree()
      Assert.Equal(builds + 1, cell.Builds)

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
    let store = ObservableCounterStore()
    let cellA = ObservableMemberReaderCell(store, true)
    let cellB = ObservableMemberReaderCell(store, false)
    let root = MountedPairRootCell(cellA, cellB)
    let win = Window{ Root: root, Size: LayoutSize(200, 100) }
    try {
      win.UpdateTree()
      Assert.Equal(1, cellA.Builds)
      Assert.Equal(1, cellB.Builds)
      Assert.Equal("a:init", win.Tree!!.Children[0].Content)
      Assert.Equal("b:0", win.Tree!!.Children[1].Content)

      store.Title = "init"
      win.UpdateTree()
      Assert.Equal(1, cellA.Builds)
      Assert.Equal(1, cellB.Builds)
      store.Title = "next"
      win.UpdateTree()
      Assert.Equal(2, cellA.Builds)
      Assert.Equal(1, cellB.Builds)
      Assert.Equal("a:next", win.Tree!!.Children[0].Content)

      Assert.True(store.SetCount(7))
      win.UpdateTree()
      Assert.Equal(2, cellA.Builds)
      Assert.Equal(2, cellB.Builds)
      Assert.Equal("b:7", win.Tree!!.Children[1].Content)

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
    let c1 = SharedStateReaderCell(shared)
    let c2 = SharedStateReaderCell(shared)
    let c3 = SharedStateReaderCell(shared)
    let root = MountedTripleRootCell(c1, c2, c3)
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
    let store = ObservableCounterStore()
    let ctx = Context[string]("light")
    let host = InlineMountHostCell(store, ctx)
    let win = Window{ Root: host, Size: LayoutSize(200, 100) }
    try {
      win.UpdateTree()
      Assert.Equal(1, host.Builds)
      Assert.Equal(1, host.InlineBuilds)
      Assert.Equal("0:init:light", win.Tree!!.Children[1].Content)

      host.SetOuter(5)
      win.UpdateTree()
      Assert.Equal(2, host.Builds)
      Assert.Equal(1, host.InlineBuilds)
      Assert.Equal("5", win.Tree!!.Children[0].Content)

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

      host.SetFilter(2)
      win.UpdateTree()
      Assert.Equal(3, host.Builds)
      Assert.Equal(4, host.InlineBuilds)
      Assert.Equal("2:updated:dark", win.Tree!!.Children[1].Content)
    } finally { win.Close() }
  }

  private func MakeKeyedColumn(keys []string) Blob {
    let col = Column{}
    for k in keys { col.Children.Add(Text(k){ .Key: k }) }
    return col
  }

  @Fact
  func KeyedDiffPrefixSuffixAndMiddleReorderPreserveNodeIdentity() {
    let reconciler = Reconciler{ Res: Resolver{} }
    let root = reconciler.Mount(MakeKeyedColumn([]string{ "a", "b", "c", "d" }))
    try {
      let nodeA = root.Children[0]
      let nodeB = root.Children[1]
      let nodeC = root.Children[2]
      let nodeD = root.Children[3]

      reconciler.Diff(root, MakeKeyedColumn([]string{ "x", "a", "b", "c", "d" }))
      Assert.Equal(5, root.Children.Count)
      Assert.Same(nodeA, root.Children[1])
      Assert.Same(nodeD, root.Children[4])

      reconciler.Diff(root, MakeKeyedColumn([]string{ "x", "a", "b", "c", "d", "y" }))
      Assert.Equal(6, root.Children.Count)
      Assert.Same(nodeA, root.Children[1])
      Assert.Same(nodeD, root.Children[4])

      reconciler.Diff(root, MakeKeyedColumn([]string{ "x", "d", "m", "a", "c", "y" }))
      Assert.Equal(6, root.Children.Count)
      Assert.Same(nodeD, root.Children[1])
      Assert.Same(nodeA, root.Children[3])
      Assert.Same(nodeC, root.Children[4])
      Assert.True(nodeB.Retired)
    } finally { NodeLifecycle.DisposeTree(root) }
  }

  @Fact
  func CellStateReadCountTransitionsAcrossInlinePrimaryAndOverflow() {
    let cell = DynamicStateReadsCell()
    let win = Window{ Root: cell, Size: LayoutSize(200, 100) }
    try {
      win.UpdateTree()
      Assert.Equal("0", win.Tree!!.Content)

      cell.Mode = 1
      cell.Rebuild()
      win.UpdateTree()
      Assert.Equal("1:10", win.Tree!!.Content)
      cell.S1.Value = 11
      win.UpdateTree()
      Assert.Equal("1:11", win.Tree!!.Content)

      cell.Mode = 3
      cell.Rebuild()
      win.UpdateTree()
      Assert.Equal("3:11:20:30", win.Tree!!.Content)
      cell.S3.Value = 35
      win.UpdateTree()
      Assert.Equal("3:11:20:35", win.Tree!!.Content)

      cell.Mode = 1
      cell.Rebuild()
      win.UpdateTree()
      let buildsBefore = cell.Builds
      cell.S3.Value = 99
      win.UpdateTree()
      Assert.Equal(buildsBefore, cell.Builds)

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

private class DynamicStateReadsCell : Cell {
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

private class ExplicitCounterCell : Cell {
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

private class ObservableCounterStore : Observable {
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

private class ObservableMemberReaderCell : Cell {
  private let store ObservableCounterStore
  private let readTitle bool
  internal var Builds int32

  init(store ObservableCounterStore, readTitle bool) {
    this.store = store
    this.readTitle = readTitle
  }

  public override func Build() Blob {
    Builds++
    return readTitle ? Text("a:${store.Title}") : Text("b:${store.Count}")
  }
}

private class MountedPairRootCell(first Cell, second Cell) : Cell {
  public override func Build() Blob -> Column{
    Children: []Blob{
      Cell.Mount("a", () -> first),
      Cell.Mount("b", () -> second),
    },
  }
}

private class SharedStateReaderCell(shared State[int32]) : Cell {
  internal var Active bool = true
  internal var Builds int32

  public override func Build() Blob {
    Builds++
    return Text(Active ? shared.Value.ToString() : "off")
  }
}

private class MountedTripleRootCell(a Cell, b Cell, c Cell) : Cell {
  public override func Build() Blob -> Column{
    Children: []Blob{
      Cell.Mount("1", () -> a),
      Cell.Mount("2", () -> b),
      Cell.Mount("3", () -> c),
    },
  }
}

private class InlineMountHostCell(store ObservableCounterStore, ctx Context[string]) : Cell {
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

private class KeylessFactoryChildCell : Cell {
  private let tag int32
  init(tag int32) { this.tag = tag }
  public override func Build() Blob -> Text("factory:$tag")
}

private class KeylessInputChildCell : Cell[int32] {
  protected override func Build(input int32) Blob -> Text("input:$input")
}

private class KeylessInputFactoryChildCell : Cell[int32] {
  private let extra int32
  init(extra int32) { this.extra = extra }
  protected override func Build(input int32) Blob -> Text("input-factory:$input:$extra")
}

private class KeylessMountAndPortalCell : Cell {
  public override func Build() Blob {
    let portal = Portal()
    portal.Children = []Blob{ Text("portal-child") }
    return Column{
      Children: []Blob{
        Cell.Mount(() -> KeylessFactoryChildCell(7)),
        Cell.Mount[int32, KeylessInputChildCell](11),
        Cell.Mount[int32, KeylessInputFactoryChildCell](13, () -> KeylessInputFactoryChildCell(9)),
        portal,
      },
    }
  }
}

private class DefaultAndOptionalContextCell : Cell {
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
        Children: []Blob{ Cell.Mount(() -> ScopedContextLeafCell(defaultCtx, optionalCtx)) },
      }))
    }
    let num = defaultCtx.Read()
    let text = if optionalCtx.TryRead(out var value) { value } else { "none" }
    return Text("$num:$text")
  }
}

private class ScopedContextLeafCell : Cell {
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
