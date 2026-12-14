package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Threading
import System.Threading.Tasks
import Xunit

public class StateFixtures {
    @Fact
    public func CellBuildRejectsStateWritesContract() -> UiTestThread.Check(check_CellBuildRejectsStateWritesContract)

    private func check_CellBuildRejectsStateWritesContract() bool {
        let cell = StateRigorFixtureCell("build-write")
        let window = Window{Root: cell, Size: LayoutSize(200, 100)}
        try {
            try {
                window.UpdateTree()
            } catch (error InvalidOperationException) {
                return error.Message.Contains("writes are not allowed during Build") && cell.Value.Value == 0
            }
            return false
        } finally {
            window.Close()
        }
    }

    @Fact
    public func StateWritesRequireReaderThreadContract() -> UiTestThread.Check(
        check_StateWritesRequireReaderThreadContract
    )

    private func check_StateWritesRequireReaderThreadContract() bool {
        let cell = StateRigorFixtureCell("plain")
        let window = Window{Root: cell, Size: LayoutSize(200, 100)}
        try {
            window.UpdateTree()
            var rejected = false
            let worker = Thread(
                () -> {
                    try {
                        cell.Value.Value = 1
                    } catch (error InvalidOperationException) {
                        rejected = error.Message.Contains("UI thread")
                    }
                }
            )
            worker.Start()
            worker.Join()
            if !rejected || cell.Value.Value != 0 || cell.IsDirty() {
                return false
            }
            cell.Value.Value = 2
            window.UpdateTree()
            return window.Tree?.Content == "2"
        } finally {
            window.Close()
        }
    }

    @Fact
    public func StateOnlySchedulingAndMountedContract() -> UiTestThread.Check(
        check_StateOnlySchedulingAndMountedContract
    )

    private func check_StateOnlySchedulingAndMountedContract() bool {
        for mode in[]string{"mounted-no-write", "mounted-write"} {
            StateTestTracker.Builds = 0
            let window = Window{Root: StateRigorFixtureCell(mode), Size: LayoutSize(200, 100)}
            try {
                window.UpdateTree()
                window.UpdateTree()
                let expected = mode == "mounted-write" ? 2 : 1
                if StateTestTracker.Builds != expected || window.Tree?.Content != (expected - 1).ToString() {
                    return false
                }
            } finally {
                window.Close()
            }
        }
        let window = Window{Root: StateRigorFixtureCell("plain"), Size: LayoutSize(200, 100)}
        return StateOnlySchedulingForTest(window)
    }

    @Fact
    public func InputChangedTracksOnlyBuildReadsContract() -> UiTestThread.Check(
        check_InputChangedTracksOnlyBuildReadsContract
    )

    private func check_InputChangedTracksOnlyBuildReadsContract() bool {
        StateTestTracker.Builds = 0
        StateTestTracker.Inputs = 0
        let child = StateInputRigorCell()
        let parent = StateInputRigorParent(child)
        let window = Window{Root: parent, Size: LayoutSize(200, 100)}
        try {
            window.UpdateTree()
            window.UpdateTree()
            if StateTestTracker.Inputs != 1 || StateTestTracker.Builds != 1 || window.Tree?.Content != "1:1" {
                return false
            }
            parent.RequestRebuild()
            window.UpdateTree()
            if StateTestTracker.Inputs != 1 || StateTestTracker.Builds != 1 {
                return false
            }
            parent.InputValue = 2
            parent.RequestRebuild()
            window.UpdateTree()
            window.UpdateTree()
            if StateTestTracker.Inputs != 2 || StateTestTracker.Builds != 2 || window.Tree?.Content != "2:2" {
                return false
            }
            child.Untracked.Value = 7
            window.UpdateTree()
            return StateTestTracker.Inputs == 2 && StateTestTracker.Builds == 2 && !parent.IsDirty() && !child.IsDirty()
        } finally {
            window.Close()
        }
    }

    @Fact
    public func FailedRootMountClearsReadsAndKeepsBuildErrorContract() -> UiTestThread.Check(
        check_FailedRootMountClearsReadsAndKeepsBuildErrorContract
    )

    private func check_FailedRootMountClearsReadsAndKeepsBuildErrorContract() bool {
        let cell = StateRigorFixtureCell("mount-failure")
        let window = Window{Root: cell, Size: LayoutSize(200, 100)}
        try {
            try {
                window.UpdateTree()
            } catch (error InvalidOperationException) {
                if error.Message != "Build failure" ||
                    !(error.Data["Goo.Cell.CancellationError"] is AggregateException) {
                    return false
                }
                cell.ClearDirty()
                cell.Value.Value = 1
                return !cell.IsDirty()
            }
            return false
        } finally {
            window.Close()
        }
    }

    @Fact
    public func BuilderScopeDependencyTransactionContract() -> UiTestThread.Check(
        check_BuilderScopeDependencyTransactionContract
    )

    private func check_BuilderScopeDependencyTransactionContract() bool {
        let cell = StateScopeFixtureCell()
        let window = Window{Root: cell, Size: LayoutSize(200, 100)}
        try {
            window.UpdateTree()
            cell.Value.Value = 1
            window.UpdateTree()
            if window.Tree?.Content != "1" || cell.Invalidations != 1 {
                return false
            }
            cell.Value.Value = 1
            if cell.Invalidations != 1 {
                return false
            }
            cell.Fail = true
            cell.RequestRebuild()
            var failed = false
            try {
                window.UpdateTree()
            } catch (_ InvalidOperationException) {
                failed = true
            }
            if !failed {
                return false
            }
            cell.Fail = false
            cell.Other.Value = 7
            if cell.Invalidations != 1 {
                return false
            }
            cell.Value.Value = 2
            window.UpdateTree()
            if window.Tree?.Content != "2" || cell.Invalidations != 2 {
                return false
            }
            cell.UseOther = true
            cell.RequestRebuild()
            window.UpdateTree()
            cell.Value.Value = 3
            if cell.Invalidations != 2 {
                return false
            }
            cell.Other.Value = 8
            window.UpdateTree()
            return window.Tree?.Content == "8" && cell.Invalidations == 3
        } finally {
            window.Close()
            let before = cell.Invalidations
            cell.Other.Value = 9
            if before != cell.Invalidations {
                throw InvalidOperationException("Disposed builder retained a State subscription.")
            }
        }
    }

    @Fact
    public func BuilderScopeIncrementalAndNestedContract() -> UiTestThread.Check(
        check_BuilderScopeIncrementalAndNestedContract
    )

    private func check_BuilderScopeIncrementalAndNestedContract() bool {
        let cell = StateScopeFixtureCell()
        let window = Window{Root: cell, Size: LayoutSize(200, 100)}
        using let outer = StateReadScope(() -> cell.RequestRebuild())
        using let inner = StateReadScope(() -> cell.RequestRebuild())
        let first = FixtureBox[int32](0)
        let second = FixtureBox[int32](0)
        try {
            window.UpdateTree()
            let previous = outer.Enter()
            let one = first.Value
            let nested = inner.Enter()
            let two = second.Value
            inner.Exit(nested, true)
            if StateReadScope.Current != outer {
                return false
            }
            outer.Exit(previous, true)
            if StateReadScope.Current != nil || Cell.StateReader != nil {
                return false
            }
            let incremental = outer.Enter(true)
            let three = second.Value
            outer.Exit(incremental, true)
            first.Value = 1
            if !cell.IsDirty() {
                return false
            }
            window.UpdateTree()
            second.Value = 1
            if !cell.IsDirty() {
                return false
            }
            window.UpdateTree()
            let replaced = outer.Enter()
            let four = second.Value
            outer.Exit(replaced, true)
            first.Value = 2
            return !cell.IsDirty() && one + two + three + four == 1
        } finally {
            window.Close()
        }
    }

    @Fact
    public func VirtualRetainedStateContract() -> UiTestThread.Check(check_VirtualRetainedStateContract)

    private func check_VirtualRetainedStateContract() bool {
        let cell = StateVirtualFixtureCell()
        let window = Window{Root: cell, Size: LayoutSize(200, 100)}
        window.Input.SmoothScrolling = false
        try {
            window.UpdateTree()
            window.UpdateTree()
            let built = cell.Rows.Built
            let ownerBuilds = cell.Builds
            cell.Rows.Values[1].Value = 7
            window.UpdateTree()
            guard let tree = window.Tree else {
                return false
            }
            if cell.Rows.Built != built + 3 || cell.Builds != ownerBuilds || !containsText(tree, "1:7") {
                return false
            }
            let before = cell.Rows.Built
            cell.Rows.Values[9].Value = 9
            window.UpdateTree()
            if cell.Rows.Built != before {
                return false
            }
            ScrollState.To(cell.Handle.AttachedNode()!!, 0, 20, true, false)
            window.UpdateTree()
            if cell.Rows.Built != before + 1 {
                return false
            }
            let scrolled = cell.Rows.Built
            cell.Rows.Values[0].Value = 8
            window.UpdateTree()
            if cell.Rows.Built != scrolled + 3 {
                return false
            }
            cell.Rows.Values[0].Value = 10
            window.UpdateTree()
            return cell.Rows.Built == scrolled + 3
        } finally {
            window.Close()
        }
    }

    private func containsText(node Node, text string) bool {
        if node.Content == text {
            return true
        }
        for index in 0 ... node.Children.Count {
            if containsText(node.Children[index], text) {
                return true
            }
        }
        return false
    }
}

internal class StateTestTracker {
    shared {
        internal var Builds int32
        internal var Inputs int32
        internal let Context Goo.Context[int32] = Goo.Context[int32]()
    }
}

internal class StateRigorFixtureCell : Cell {
    internal let Value FixtureBox[int32] = FixtureBox[int32](0)
    private let mode string

    internal init(mode string) {
        this.mode = mode
    }

    internal func Enqueue(action Action) bool -> Post(action)

    internal func Delay(action Action) WindowTimer -> After(TimeSpan.Zero, action)

    internal func Repeat(action Action) WindowTimer -> Every(TimeSpan.FromMilliseconds(1.0), action)

    internal func SuppressRebuild() {
        SkipRebuild()
    }

    protected override func Mounted() {
        if mode == "mounted-write" {
            Value.Value = 1
        }
    }

    protected override func Build() Blob {
        StateTestTracker.Builds++
        let value = Value.Value
        if mode == "build-write" {
            Value.Value = 1
        }
        if mode == "mount-failure" {
            Lifetime.Register(
                () -> {
                    throw InvalidOperationException("Cancellation failure")
                }
            )
            throw InvalidOperationException("Build failure")
        }
        if mode == "scope" {
            return Portal{FocusScope: FocusScopeOptions{Modal: true}, Text("scope")}
        }
        if mode == "dismiss" {
            return Portal{OnDismiss: (_ PopupDismissReason) -> { }, Text("dismiss")}
        }
        if mode == "scrim" {
            return Portal{Scrim: Color.Black, Text("scrim")}
        }
        return Text(mode == "context" ? StateTestTracker.Context.Read().ToString() : value.ToString())
    }
}

internal class StateInputRigorCell : Cell[int32] {
    internal let Untracked FixtureBox[int32] = FixtureBox[int32](0)
    private let value FixtureBox[int32] = FixtureBox[int32](0)

    protected override func PropsChanged(previous int32) {
        StateTestTracker.Inputs++
        let ignored = Untracked.Value
        value.Value = Props
    }

    protected override func Build() Blob {
        StateTestTracker.Builds++
        return Text("${Props}:${value.Value}")
    }
}

internal class StateInputRigorParent : Cell {
    private let child StateInputRigorCell
    internal var InputValue int32 = 1
    internal init(child StateInputRigorCell) {
        this.child = child
    }

    protected override func Build() Blob -> Cell.Mount[int32, StateInputRigorCell](InputValue, () -> child)
}

internal func StateOnlySchedulingForTest(window Window) bool {
    window.OpenForTest()
    StateTestTracker.Builds = 0
    let cell = cast[StateRigorFixtureCell](window.Root!!)
    try {
        window.UpdateTree()
        if !cell.Enqueue(
            () -> {
                cell.SuppressRebuild()
            }
        ) {
            return false
        }
        window.drainPostedActions()
        window.UpdateTree()
        if StateTestTracker.Builds != 1 {
            return false
        }
        using let once = cell.Delay(
            () -> {
                cell.SuppressRebuild()
            }
        )
        window.DrainTimersForTest(float64(Stopwatch.GetTimestamp()) + float64(Stopwatch.Frequency))
        window.UpdateTree()
        if StateTestTracker.Builds != 1 || once.IsActive {
            return false
        }
        using let repeat = cell.Repeat(
            () -> {
                cell.SuppressRebuild()
            }
        )
        window.DrainTimersForTest(float64(Stopwatch.GetTimestamp()) + float64(Stopwatch.Frequency))
        window.UpdateTree()
        if StateTestTracker.Builds != 1 || !repeat.IsActive {
            return false
        }
        cell.Enqueue(
            () -> {
                cell.Value.Value = 1
            }
        )
        window.drainPostedActions()
        window.UpdateTree()
        return StateTestTracker.Builds == 2 && window.Tree?.Content == "1"
    } finally {
        window.Close()
    }
}

internal class StateScopeFixtureCell : Cell, IDisposable {
    internal let Value FixtureBox[int32] = FixtureBox[int32](0)
    internal let Other FixtureBox[int32] = FixtureBox[int32](0)
    internal var Invalidations int32
    internal var Fail bool
    internal var UseOther bool
    private let builderScope StateReadScope

    init() {
        builderScope = StateReadScope(
            () -> {
                Invalidations++
                Rebuild()
            }
        )
    }

    protected override func Build() Blob {
        let previous = builderScope.Enter()
        var succeeded = false
        try {
            if Fail {
                let observed = Other.Value
                throw InvalidOperationException("Failed builder after reading $observed.")
            }
            let value = UseOther ? Other.Value : Value.Value
            let result = Text{Content: value.ToString()}
            succeeded = true
            return result
        } finally {
            builderScope.Exit(previous, succeeded)
        }
    }

    public func Dispose() {
        builderScope.Dispose()
    }
}

internal class StateVirtualFixtureCell : Cell {
    internal let Handle ElementHandle = ElementHandle()
    internal let Rows StateVirtualFixtureRows = StateVirtualFixtureRows()
    internal var Builds int32

    protected override func Build() Blob {
        Builds++
        return Virtual{Source: StateVirtualFixtureSource(Rows), Handle: Handle, Width: 200, Height: 60}
    }
}

internal class StateVirtualFixtureSource(rows StateVirtualFixtureRows) : VirtualSource {
    public func State(current VirtualState?) VirtualState -> rows
}

internal class StateVirtualFixtureRows : VirtualState {
    internal let Values[]FixtureBox[int32] = [1000]FixtureBox[int32]
    internal var Built int32
    private var first int32 = -1
    private var nextFirst int32
    private var version int64 = -1
    private var nextVersion int64

    init() {
        for index in 0 ... Values.Length {
            Values[index] = FixtureBox[int32](0)
        }
    }

    public override func Realize(viewport VirtualViewport, output VirtualOutput) {
        nextFirst = int32(viewport.ScrollOffset.Y / 20)
        nextVersion = viewport.ContextVersion
        for index in nextFirst ... nextFirst + 3 {
            var content Blob?
            if nextVersion != version || index < first || index >= first + 3 {
                Built++
                content = Text{Content: "$index:${Values[index].Value}"}
            }
            output.Add(
                VirtualItem{
                    Key: "row-$index",
                    Index: index,
                    Y: float64(index * 20),
                    Width: 200,
                    Height: 20,
                    Content: content
                }
            )
        }
        output.ContentSize = LayoutSize(200, 20000)
        output.ItemCount = 1000
    }

    public override func NeedsRealize(viewport VirtualViewport) bool ->
    int32(viewport.ScrollOffset.Y / 20) != first

    public override func Commit() {
        first = nextFirst
        version = nextVersion
    }
}
