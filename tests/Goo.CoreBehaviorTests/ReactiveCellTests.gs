package Goo.CoreBehaviorTests

import Goo
import System
import Xunit

class ReactiveCellTests {
    @Fact
    func KeylessCellMountAndPublicPortalChildren() {
        let portal = Portal()
        portal.Children = []Blob{Text("inside-portal")}
        Assert.Single(portal.Children)

        let root = KeylessMountAndPortalCell()
        let window = Window{Root: root, Size: LayoutSize(200, 100)}
        try {
            window.UpdateTree()
            let tree = window.Tree!!
            Assert.Equal(4, tree.Children.Count)
            Assert.Equal("factory:7", tree.Children[0].Content)
            Assert.Equal("input:11", tree.Children[1].Content)
            Assert.Equal("input-factory:13:9", tree.Children[2].Content)
            Assert.True(tree.Children[3].IsPortal)
            Assert.Equal("portal-child", tree.Children[3].Children[0].Content)
        } finally {
            window.Close()
        }
    }

    @Fact
    func ContextDefaultAndReactiveTryReadWakeOnLaterValue() {
        let defaultCtx = Context[int32](42)
        let optionalCtx = Context[string]()
        let cell = DefaultAndOptionalContextCell(defaultCtx, optionalCtx)
        let window = Window{Root: cell, Size: LayoutSize(200, 100)}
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

            cell.UseScope = true
            cell.RequestRebuild()
            window.UpdateTree()
            Assert.Equal("7:scoped", window.Tree!!.Children[0].Content)
        } finally {
            window.Close()
        }
    }

    @Fact
    func ExplicitCallbackRebuildAndObservableUpdate() {
        let counter = TestObservableValue[int32](1)
        let cell = ExplicitCounterCell("ok", Color.Hex(0x112233), counter)
        let window = Window{Root: cell, Size: LayoutSize(200, 100)}
        try {
            window.UpdateTree()
            let builds = cell.Builds
            Assert.Equal("ok:1:0", window.Tree!!.Content)

            window.PlatformInput.PointerMove(0, PointerDevice.Mouse, 10, 10, KeyModifiers.None, 0)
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
            cell.RequestRebuild()
            Assert.Throws[InvalidOperationException](() -> window.UpdateTree())
            Assert.Equal(3, cell.Local)
        } finally {
            window.Close()
        }
    }

    @Fact
    func ObservableTracksPerMemberAndSupportsBulkNotify() {
        let store = ObservableCounterStore()
        let cellA = ObservableMemberReaderCell(store, true)
        let cellB = ObservableMemberReaderCell(store, false)
        let root = MountedPairRootCell(cellA, cellB)
        let win = Window{Root: root, Size: LayoutSize(200, 100)}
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
        } finally {
            win.Close()
        }
    }

    @Fact
    func SingleObjectStateTransitionsAcrossZeroOneAndMultipleReaders() {
        let shared = TestObservableValue[int32](1)
        let c1 = SharedStateReaderCell(shared)
        let c2 = SharedStateReaderCell(shared)
        let c3 = SharedStateReaderCell(shared)
        let root = MountedTripleRootCell(c1, c2, c3)
        let win = Window{Root: root, Size: LayoutSize(200, 100)}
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
            c1.RequestRebuild()
            win.UpdateTree()
            c2.Active = false
            c2.RequestRebuild()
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
        } finally {
            win.Close()
        }
    }

    @Fact
    func InlineCellMountSkipsOnEqualInputAndRetainsReactiveSubscriptions() {
        let store = ObservableCounterStore()
        let ctx = Context[string]("light")
        let host = InlineMountHostCell(store, ctx)
        let win = Window{Root: host, Size: LayoutSize(200, 100)}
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
        } finally {
            win.Close()
        }
    }

    @Fact
    func CellOnErrorCatchesSubtreeFailureAndRetryRecovers() {
        let boundary = OnErrorBoundaryCell()
        let window = Window{Size: LayoutSize(160, 100), Root: boundary}
        try {
            window.UpdateTree()
            Assert.Equal(1, boundary.CaughtCount)
            Assert.Equal("recovered: boom", window.Tree!!.Content)

            boundary.ShouldThrow = false
            boundary.TriggerRetry()
            window.UpdateTree()
            Assert.Equal("healthy", window.Tree!!.Content)
        } finally {
            window.Close()
        }
    }

    private class OnErrorThrowingChildCell : Cell[bool] {
        protected override func Build() Blob {
            if Props {
                throw InvalidOperationException("boom")
            }
            return Text{Content: "healthy"}
        }
    }

    private class OnErrorBoundaryCell : Cell {
        internal var ShouldThrow bool = true
        internal var CaughtCount int32
        internal func TriggerRetry() {
            Retry()
        }

        protected override func Build() Blob -> Cell.Mount[bool, OnErrorThrowingChildCell](ShouldThrow, "child")

        protected override func OnError(error Exception, source Cell) Blob? {
            CaughtCount++
            return Text{Content: "recovered: " + error.Message}
        }
    }

    @Fact
    func CellStateReadCountTransitionsAcrossInlinePrimaryAndOverflow() {
        let cell = DynamicStateReadsCell()
        let win = Window{Root: cell, Size: LayoutSize(200, 100)}
        try {
            win.UpdateTree()
            Assert.Equal("0", win.Tree!!.Content)

            cell.Mode = 1
            cell.RequestRebuild()
            win.UpdateTree()
            Assert.Equal("1:10", win.Tree!!.Content)
            cell.S1.Value = 11
            win.UpdateTree()
            Assert.Equal("1:11", win.Tree!!.Content)

            cell.Mode = 3
            cell.RequestRebuild()
            win.UpdateTree()
            Assert.Equal("3:11:20:30", win.Tree!!.Content)
            cell.S3.Value = 35
            win.UpdateTree()
            Assert.Equal("3:11:20:35", win.Tree!!.Content)

            cell.Mode = 1
            cell.RequestRebuild()
            win.UpdateTree()
            let buildsBefore = cell.Builds
            cell.S3.Value = 99
            win.UpdateTree()
            Assert.Equal(buildsBefore, cell.Builds)

            cell.Mode = 0
            cell.RequestRebuild()
            win.UpdateTree()
            let buildsZero = cell.Builds
            cell.S1.Value = 99
            win.UpdateTree()
            Assert.Equal(buildsZero, cell.Builds)
        } finally {
            win.Close()
        }
    }

    @Fact
    func HotReloadRebuildClearsErrorBoundaryAndInvalidatesCustomLayout() {
        let algorithm = HotReloadCountingLayout()
        let cell = HotReloadErrorBoundaryCell(algorithm)
        let win = Window{Root: cell, Size: LayoutSize(200, 100)}
        try {
            win.UpdateTree()
            Assert.Equal("fallback", win.Tree!!.Content)

            cell.ShouldThrow = false
            win.RebuildAllCells()
            win.UpdateTree()
            Assert.Equal("ok", win.Tree!!.Children[0].Content)
            let arrangesBefore = algorithm.ArrangeCalls
            Assert.True(arrangesBefore > 0)

            win.RebuildAllCells()
            win.UpdateTree()
            Assert.True(algorithm.ArrangeCalls > arrangesBefore)
        } finally {
            win.Close()
        }
    }
}

private class TestObservableValue[T any] : Observable {
    private var current T

    init(initial T) {
        current = initial
    }

    public prop Value T {
        get -> Track(ref current)
        set {
            Set(ref current, value)
        }
    }

    public func Update(transform Func[T, T]) {
        Set(ref current, transform(current))
    }
}

private class DynamicStateReadsCell : Cell {
    internal var Mode int32
    internal let S1 TestObservableValue[int32] = TestObservableValue[int32](10)
    internal let S2 TestObservableValue[int32] = TestObservableValue[int32](20)
    internal let S3 TestObservableValue[int32] = TestObservableValue[int32](30)
    internal var Builds int32

    protected override func Build() Blob {
        Builds++
        if Mode == 0 {
            return Text("0")
        }
        if Mode == 1 {
            return Text("1:${S1.Value}")
        }
        return Text("3:${S1.Value}:${S2.Value}:${S3.Value}")
    }
}

private class ExplicitCounterCell : Cell {
    private let label string
    private let tint Color
    private let counter TestObservableValue[int32]
    internal var Local int32
    internal var PointerMoves int32
    internal var Builds int32
    internal var WriteInBuild bool

    init(label string, tint Color, counter TestObservableValue[int32]) {
        this.label = label
        this.tint = tint
        this.counter = counter
    }

    internal func SetLocal(next int32) bool {
        if Local == next {
            return false
        }
        Local = next
        Rebuild()
        return true
    }

    protected override func Build() Blob {
        Builds++
        if WriteInBuild {
            WriteInBuild = false
            Rebuild()
        }
        return Text{
            Content: "$label:${counter.Value}:$Local",
            Color: tint,
            Width: 100,
            Height: 40,
            OnPointerMove: _ -> {
                PointerMoves++
            },
        }
    }
}

private class ObservableCounterStore : Observable {
    private var title string = "init"
    private var count int32

    public prop Title string {
        get -> Track(ref title)
        set {
            Set(ref title, value)
        }
    }

    public prop Count int32 {
        get -> Track(ref count)
        set {
            Set(ref count, value)
        }
    }

    public func SetTitle(next string) bool -> Set(ref title, next)

    public func SetCount(next int32) bool -> Set(ref count, next)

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

    protected override func Build() Blob {
        Builds++
        return readTitle ? Text("a:${store.Title}") : Text("b:${store.Count}")
    }
}

private class MountedPairRootCell(first Cell, second Cell) : Cell {
    protected override func Build() Blob -> Column{
        Children: []Blob{Cell.Mount(() -> first, "a"), Cell.Mount(() -> second, "b"),},
    }
}

private class SharedStateReaderCell(shared TestObservableValue[int32]) : Cell {
    internal var Active bool = true
    internal var Builds int32

    protected override func Build() Blob {
        Builds++
        return Text(Active ? shared.Value.ToString() : "off")
    }
}

private class MountedTripleRootCell(a Cell, b Cell, c Cell) : Cell {
    protected override func Build() Blob -> Column{
        Children: []Blob{Cell.Mount(() -> a, "1"), Cell.Mount(() -> b, "2"), Cell.Mount(() -> c, "3"),},
    }
}

private class InlineMountHostCell(store ObservableCounterStore, ctx Context[string]) : Cell {
    private var outer int32
    private var filter int32
    internal var Builds int32
    internal var InlineBuilds int32

    internal func SetOuter(next int32) {
        if outer == next {
            return
        }
        outer = next
        Rebuild()
    }

    internal func SetFilter(next int32) {
        if filter == next {
            return
        }
        filter = next
        Rebuild()
    }

    protected override func Build() Blob {
        Builds++
        return Column{
            Children: []Blob{
                Text(outer.ToString()),
                Cell.Scope(
                    (filter, store, ctx, this),
                    d -> {
                        d.Item4.InlineBuilds++
                        return Text("${d.Item1}:${d.Item2.Title}:${d.Item3.Read()}")
                    },
                    "inline"
                ),
            },
        }
    }
}

private class KeylessFactoryChildCell : Cell {
    private let tag int32
    init(tag int32) {
        this.tag = tag
    }

    protected override func Build() Blob -> Text("factory:$tag")
}

private class KeylessInputChildCell : Cell[int32] {
    protected override func Build() Blob -> Text("input:$Props")
}

private class KeylessInputFactoryChildCell : Cell[int32] {
    private let extra int32
    init(extra int32) {
        this.extra = extra
    }

    protected override func Build() Blob -> Text("input-factory:$Props:$extra")
}

private class KeylessMountAndPortalCell : Cell {
    protected override func Build() Blob {
        let portal = Portal()
        portal.Children = []Blob{Text("portal-child")}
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
    internal var UseScope bool

    init(defaultCtx Context[int32], optionalCtx Context[string]) {
        this.defaultCtx = defaultCtx
        this.optionalCtx = optionalCtx
    }

    protected override func Build() Blob {
        if UseScope {
            return defaultCtx.Scope(
                7,
                () -> optionalCtx.Scope(
                    "scoped",
                    () -> Container{Children: []Blob{Cell.Mount(() -> ScopedContextLeafCell(defaultCtx, optionalCtx))},}
                )
            )
        }
        let num = defaultCtx.Read()
        let text = if optionalCtx.TryRead(out var value) {
            value
        } else {
            "none"
        }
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

    protected override func Build() Blob {
        let num = defaultCtx.Read()
        let text = if optionalCtx.TryRead(out var value) {
            value
        } else {
            "none"
        }
        return Text("$num:$text")
    }
}

private class HotReloadCountingLayout : LayoutAlgorithm {
    internal var ArrangeCalls int32

    public func Measure(context LayoutContext, available LayoutSize) LayoutSize -> available

    public func Arrange(context LayoutContext, finalSize LayoutSize) {
        ArrangeCalls++
        for i in 0 ... context.ChildCount {
            context.ArrangeChild(i, ElementRect{X: 0, Y: 0, Width: finalSize.Width, Height: finalSize.Height})
        }
    }
}

private class HotReloadErrorBoundaryCell : Cell {
    private let algorithm HotReloadCountingLayout
    internal var ShouldThrow bool = true

    init(algorithm HotReloadCountingLayout) {
        this.algorithm = algorithm
    }

    protected override func OnError(error Exception, source Cell) Blob? -> Text("fallback")

    protected override func Build() Blob {
        if ShouldThrow {
            throw InvalidOperationException("boom")
        }
        return Container{Width: 200, Height: 100, Layout: algorithm, Text("ok")}
    }
}
