package Goo.CoreBehaviorTests

import Goo
import System
import System.Collections.ObjectModel
import INotifyPropertyChanged = System.ComponentModel.INotifyPropertyChanged
import PropertyChangedEventArgs = System.ComponentModel.PropertyChangedEventArgs
import PropertyChangedEventHandler = System.ComponentModel.PropertyChangedEventHandler
import System.Threading.Tasks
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
            Assert.Equal(builds + 1, cell.Builds)

            cell.SkipNextPointerMove = true
            window.PlatformInput.PointerMove(0, PointerDevice.Mouse, 12, 10, KeyModifiers.None, 0)
            window.UpdateTree()
            Assert.Equal(2, cell.PointerMoves)
            Assert.Equal(builds + 1, cell.Builds)

            counter.Update(v -> v + 4)
            window.UpdateTree()
            Assert.Equal(builds + 2, cell.Builds)
            Assert.Equal("ok:5:0", window.Tree!!.Content)

            counter.Update(v -> v)
            window.UpdateTree()
            Assert.Equal(builds + 2, cell.Builds)

            Assert.False(cell.SetLocal(0))
            window.UpdateTree()
            Assert.Equal(builds + 2, cell.Builds)
            Assert.True(cell.SetLocal(3))
            window.UpdateTree()
            Assert.Equal(builds + 3, cell.Builds)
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

    @Fact
    func StatelessComponentSkipsEqualAndRebuildsParentOnClick() -> UiTestThread.Run(() -> {
        let shared = State[int32](1)
        let host = StatelessComponentHostCell(shared)
        let driver = InputFixtureDriver(host, 200, 100)
        try {
            Assert.Equal(1, host.Builds)
            Assert.Equal(1, host.BadgeBuilds)
            Assert.Equal("0", driver.Window.Tree!!.Children[0].Content)

            // Equal component props skip stateless subtree rebuild.
            host.SetUnrelated(1)
            driver.Update()
            Assert.Equal(2, host.Builds)
            Assert.Equal(1, host.BadgeBuilds)

            // State read inside stateless Component.Build rebuilds only the stateless component.
            shared.Value = 4
            driver.Update()
            Assert.Equal(2, host.Builds)
            Assert.Equal(2, host.BadgeBuilds)
            Assert.Equal("hi:4", driver.Window.Tree!!.Children[1].Children[0].Content)

            // Clicking button inside stateless Component rebuilds parent Cell.
            let button = driver.Window.Tree!!.Children[1]
            driver.Press(button.Rect.X + button.Rect.W * 0.5F, button.Rect.Y + button.Rect.H * 0.5F)
            driver.Release(button.Rect.X + button.Rect.W * 0.5F, button.Rect.Y + button.Rect.H * 0.5F)
            driver.Update()
            Assert.Equal(3, host.Builds)
            Assert.Equal(1, host.Clicks)
            Assert.Equal("1", driver.Window.Tree!!.Children[0].Content)
        } finally {
            driver.Window.Close()
        }
    })

    @Fact
    func StatefulComponentRetainsCellAndResolvesForwardedClosureOwner() -> UiTestThread.Run(() -> {
        let host = StatefulComponentHostCell()
        let driver = InputFixtureDriver(host, 200, 100)
        try {
            Assert.Equal(1, host.Builds)
            let child = (driver.Window.Tree!!.Children[1].Fiber as StatefulCounterCell)!!
            Assert.Equal(1, child.Builds)
            Assert.Equal(1, child.PropsChangedCount)

            // Equal component skips child rebuild and retains same Cell instance.
            host.SetUnrelated(1)
            driver.Update()
            Assert.Equal(2, host.Builds)
            Assert.Same(child, driver.Window.Tree!!.Children[1].Fiber)
            Assert.Equal(1, child.Builds)

            // Changed prop triggers PropsChanged on retained Cell.
            host.SetStep(5)
            driver.Update()
            Assert.Equal(3, host.Builds)
            Assert.Same(child, driver.Window.Tree!!.Children[1].Fiber)
            Assert.Equal(2, child.PropsChangedCount)
            Assert.Equal(2, child.Builds)

            // Multi-variable parent closure forwarded via Component<TCell> rebuilds parent Cell.
            let buildsBeforeClick = host.Builds
            let button = driver.Window.Tree!!.Children[1]
            driver.Press(button.Rect.X + button.Rect.W * 0.5F, button.Rect.Y + button.Rect.H * 0.5F)
            driver.Release(button.Rect.X + button.Rect.W * 0.5F, button.Rect.Y + button.Rect.H * 0.5F)
            driver.Update()
            Assert.Equal(5, host.Total)
            Assert.Equal(buildsBeforeClick + 1, host.Builds)
            Assert.Equal("5", driver.Window.Tree!!.Children[0].Content)
        } finally {
            driver.Window.Close()
        }
    })

    @Fact
    func StateAndCellObserveBridgeNotifyPropertyAndCollectionAndUnsubscribeOnUnmount() -> UiTestThread.Run(() -> {
        let vm = CountingNotifyViewModel()
        let items = ObservableCollection[string]()
        items.Add("one")
        let observedVm = CountingNotifyViewModel()
        let stateVm = State[CountingNotifyViewModel](vm)
        let stateItems = State[ObservableCollection[string]](items)
        let host = NotifyObserverHostCell(stateVm, stateItems, observedVm)
        let win = Window{Root: host, Size: LayoutSize(200, 100)}
        try {
            win.UpdateTree()
            Assert.True(vm.SubscriberCount > 0)
            Assert.True(observedVm.SubscriberCount > 0)
            Assert.Equal("init:1:init:0", win.Tree!!.Content)

            // INotifyPropertyChanged via State<T>
            vm.Name = "alpha"
            win.UpdateTree()
            Assert.Equal("alpha:1:init:1", win.Tree!!.Content)

            // INotifyCollectionChanged via State<ObservableCollection<T>>
            let itemsVersionBefore = stateItems.Version
            items.Add("two")
            win.UpdateTree()
            Assert.True(stateItems.Version > itemsVersionBefore)
            Assert.Equal("alpha:2:init:${stateVm.Version + stateItems.Version}", win.Tree!!.Content)

            // INotifyPropertyChanged via Cell.Observe(vm)
            observedVm.Name = "beta"
            win.UpdateTree()
            Assert.Equal("alpha:2:beta:${stateVm.Version + stateItems.Version}", win.Tree!!.Content)

            // Explicit Notify() bumps Version and triggers rebuild
            let versionBefore = stateVm.Version
            stateVm.Notify()
            win.UpdateTree()
            Assert.Equal(versionBefore + 1L, stateVm.Version)

            // State.Post executes mutation on UI thread
            stateVm.Post(() -> { vm.Name = "posted" })
            win.drainPostedActions()
            win.UpdateTree()
            Assert.Equal("posted:2:beta:${stateVm.Version + stateItems.Version}", win.Tree!!.Content)

            // Unmounting drops all external event subscriptions
            host.MountedChild = false
            host.RequestRebuild()
            win.UpdateTree()
            Assert.Equal(0, vm.SubscriberCount)
            Assert.Equal(0, observedVm.SubscriberCount)
        } finally {
            win.Close()
        }
    })

    @Fact
    func AsyncVoidActionRebuildsAfterEachAwaitAndRoutesErrorsToOnError() -> UiTestThread.Run(() -> {
        let step1 = TaskCompletionSource[bool]()
        let step2 = TaskCompletionSource[bool]()
        let boundary = AsyncErrorBoundaryCell(step1.Task, step2.Task)
        let driver = InputFixtureDriver(boundary, 200, 100)
        try {
            Assert.Equal("step:0", driver.Window.Tree!!.Children[0].Content)
            let okBtn = driver.Window.Tree!!.Children[1]
            driver.Press(okBtn.Rect.X + okBtn.Rect.W * 0.5F, okBtn.Rect.Y + okBtn.Rect.H * 0.5F)
            driver.Release(okBtn.Rect.X + okBtn.Rect.W * 0.5F, okBtn.Rect.Y + okBtn.Rect.H * 0.5F)
            driver.Update()
            Assert.Equal("step:1", driver.Window.Tree!!.Children[0].Content)

            step1.SetResult(true)
            driver.Window.drainPostedActions()
            driver.Update()
            Assert.Equal("step:2", driver.Window.Tree!!.Children[0].Content)

            step2.SetResult(true)
            driver.Window.drainPostedActions()
            driver.Update()
            Assert.Equal("step:3", driver.Window.Tree!!.Children[0].Content)

            let faultGate = TaskCompletionSource[bool]()
            boundary.FaultTask = faultGate.Task
            let failBtn = driver.Window.Tree!!.Children[2]
            driver.Press(failBtn.Rect.X + failBtn.Rect.W * 0.5F, failBtn.Rect.Y + failBtn.Rect.H * 0.5F)
            driver.Release(failBtn.Rect.X + failBtn.Rect.W * 0.5F, failBtn.Rect.Y + failBtn.Rect.H * 0.5F)
            driver.Update()

            faultGate.SetResult(true)
            driver.Window.drainPostedActions()
            driver.Window.drainPostedActions()
            driver.Update()
            Assert.Equal("caught:async-boom", driver.Window.Tree!!.Content)
        } finally {
            driver.Window.Close()
        }
    })
}

private class TestObservableValue[T any](initial T) {
    private let state State[T] = State[T](initial)

    public prop Value T {
        get -> state.Value
        set -> state.Value = value
    }

    public func Update(transform Func[T, T]) {
        state.Update(transform)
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
    internal var SkipNextPointerMove bool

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
                if SkipNextPointerMove {
                    SkipNextPointerMove = false
                    SkipRebuild()
                }
            },
        }
    }
}

private class ObservableCounterStore {
    private let title State[string] = State[string]("init")
    private let count State[int32] = State[int32](0)

    public prop Title string {
        get -> title.Value
        set -> title.Value = value
    }

    public prop Count int32 {
        get -> count.Value
        set -> count.Value = value
    }

    public func SetTitle(next string) bool -> title.Set(next)

    public func SetCount(next int32) bool -> count.Set(next)

    public func BulkReplace(nextTitle string, nextCount int32) {
        title.Value = nextTitle
        count.Value = nextCount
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

private sealed class StatelessBadge : Component, IEquatable[StatelessBadge] {
    public prop Label string { get; init; }
    public prop Shared State[int32] { get; init; }
    public prop OnTap Action? { get; init; }
    public prop OnBuilt Action? { get; init; }

    protected override func Build() Blob {
        OnBuilt?.Invoke()
        return Button{
            Width: 100,
            Height: 30,
            OnClick: OnTap,
            Text("$Label:${Shared.Value}"),
        }
    }

    public func Equals(other StatelessBadge?) bool ->
        other != nil && Label == other.Label && Object.ReferenceEquals(Shared, other.Shared)

    public override func Equals(obj object?) bool -> Equals(obj as StatelessBadge?)
    public override func GetHashCode() int32 -> HashCode.Combine(Label, Shared)
}

private class StatelessComponentHostCell(shared State[int32]) : Cell {
    private var unrelated int32
    internal var Clicks int32
    internal var Builds int32
    internal var BadgeBuilds int32

    internal func SetUnrelated(next int32) {
        unrelated = next
        Rebuild()
    }

    protected override func Build() Blob {
        Builds++
        return Column{
            Width: 200,
            Height: 100,
            Text("$Clicks"),
            StatelessBadge(){
                Key = "badge",
                Label = "hi",
                Shared = shared,
                OnTap = () -> { Clicks++ },
                OnBuilt = () -> { BadgeBuilds++ },
            },
        }
    }
}

private sealed class StatefulCounterProps : Component[StatefulCounterCell], IEquatable[StatefulCounterProps] {
    public prop Step int32 { get; init; }
    public prop OnIncrement Action? { get; init; }

    public func Equals(other StatefulCounterProps?) bool ->
        other != nil && Step == other.Step

    public override func Equals(obj object?) bool -> Equals(obj as StatefulCounterProps?)
    public override func GetHashCode() int32 -> Step.GetHashCode()
}

private class StatefulCounterCell : Cell[StatefulCounterProps] {
    internal var Builds int32
    internal var PropsChangedCount int32

    protected override func PropsChanged(previous StatefulCounterProps) {
        PropsChangedCount++
    }

    protected override func Build() Blob {
        Builds++
        return Button{
            Width: 100,
            Height: 30,
            OnClick: Props.OnIncrement,
            Text("step:${Props.Step}"),
        }
    }
}

private class StatefulComponentHostCell : Cell {
    private var unrelated int32
    private var step int32 = 1
    internal var Total int32
    internal var Builds int32

    internal func SetUnrelated(next int32) {
        unrelated = next
        Rebuild()
    }

    internal func SetStep(next int32) {
        step = next
        Rebuild()
    }

    protected override func Build() Blob {
        Builds++
        let capturedStep = step
        return Column{
            Width: 200,
            Height: 100,
            Text(Total.ToString()),
            StatefulCounterProps(){
                Key = "counter",
                Step = capturedStep,
                OnIncrement = () -> { Total += capturedStep },
            },
        }
    }
}

private class CountingNotifyViewModel : INotifyPropertyChanged {
    private var name string = "init"
    private var handlers PropertyChangedEventHandler?
    internal var SubscriberCount int32

    public event PropertyChanged PropertyChangedEventHandler? {
        add {
            handlers = cast[PropertyChangedEventHandler?](Delegate.Combine(handlers, value))
            SubscriberCount++
        }
        remove {
            handlers = cast[PropertyChangedEventHandler?](Delegate.Remove(handlers, value))
            SubscriberCount--
        }
    }

    public prop Name string {
        get -> name
        set {
            if name == value { return }
            name = value
            handlers?.Invoke(this, PropertyChangedEventArgs("Name"))
        }
    }
}

private class NotifyObserverChildCell(
    stateVm State[CountingNotifyViewModel],
    stateItems State[ObservableCollection[string]],
    observedVm CountingNotifyViewModel) : Cell {
    protected override func Build() Blob {
        let vm = stateVm.Value
        let items = stateItems.Value
        let direct = Cell.Observe(observedVm)
        let version = stateVm.Version + stateItems.Version
        return Text("${vm.Name}:${items.Count}:${direct.Name}:$version")
    }
}

private class NotifyObserverHostCell(
    stateVm State[CountingNotifyViewModel],
    stateItems State[ObservableCollection[string]],
    observedVm CountingNotifyViewModel) : Cell {
    internal var MountedChild bool = true

    protected override func Build() Blob ->
        MountedChild
            ? Cell.Mount(() -> NotifyObserverChildCell(stateVm, stateItems, observedVm), "child")
            : Text("unmounted")
}

private class AsyncErrorBoundaryCell(step1 Task[bool], step2 Task[bool]) : Cell {
    internal var Step int32
    internal var FaultTask Task[bool]?

    protected override func OnError(error Exception, source Cell) Blob? ->
        Text("caught:${error.Message}")

    private async func RunSteps() void {
        Step = 1
        let _ = await step1
        Step = 2
        let _ = await step2
        Step = 3
    }

    private async func RunFault() void {
        if let gate = FaultTask { let _ = await gate }
        throw InvalidOperationException("async-boom")
    }

    protected override func Build() Blob -> Column{
        Width: 200,
        Height: 100,
        Text("step:$Step"),
        Button{
            Width: 100,
            Height: 30,
            OnClick: RunSteps,
        },
        Button{
            Width: 100,
            Height: 30,
            OnClick: RunFault,
        },
    }
}
