package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import Xunit

public class ElementHandleFixtures {
    @Fact
    public func DeferredSelectionContract() -> UiTestThread.Check(check_DeferredSelectionContract)

    private func check_DeferredSelectionContract() bool {
        let handle = ElementHandle()
        if !handle.SelectText(0, 1) || !handle.SelectText(1, 3) {
            return false
        }
        let cell = DeferredCallbackContent(TextEntry{Handle: handle, Value: "a😀b"})
        let window = Window{Root: cell, Size: LayoutSize(100, 40)}
        try {
            window.UpdateTree()
            if window.Input.Selection?.Anchor.Offset != 1 || window.Input.Selection?.Active.Offset != 3 {
                return false
            }
            if !handle.SelectText(4, 4) || window.Input.Selection?.Active.Offset != 4 {
                return false
            }
            cell.Content = Container{}
            cell.RequestRebuild()
            window.UpdateTree()
            cell.Content = TextEntry{Handle: handle, Value: "next"}
            cell.RequestRebuild()
            window.UpdateTree()
            if window.Input.Selection != nil {
                return false
            }
            cell.Content = Container{Handle: handle}
            cell.RequestRebuild()
            window.UpdateTree()
            if handle.SelectText(0, 0) {
                return false
            }
            let closingHandle = ElementHandle()
            if !closingHandle.SelectText(0, 0) {
                return false
            }
            let closingCell = DeferredCallbackContent()
            let closingWindow = Window{Root: closingCell, Size: LayoutSize(100, 40)}
            closingCell.Content = TextEntry{Handle: closingHandle, OnFocus: (_ FocusEvent) -> closingWindow.Close()}
            try {
                closingWindow.UpdateTree()
                return !closingHandle.IsMounted
            } finally {
                closingWindow.Close()
            }
        } finally {
            window.Close()
        }
    }

    @Fact
    public func PendingItemAndNearestContract() -> UiTestThread.Check(check_PendingItemAndNearestContract)

    private func check_PendingItemAndNearestContract() bool {
        let cell = VirtualFixtureCell(10)
        cell.Items.RemoveAt(9)
        let window = Window{Root: cell, Size: LayoutSize(100, 60)}
        try {
            window.UpdateTree()
            if !cell.Handle.ScrollToItem("row-9") {
                return false
            }
            if !cell.Handle.ScrollToItem("row-10", ScrollAlignment.End, false) {
                return false
            }
            window.UpdateTree()
            cell.Items.Add(VirtualFixtureItem{Id: 9})
            cell.RequestRebuild()
            window.UpdateTree()
            if cell.Handle.ScrollOffset.Y != 0 {
                return false
            }
            cell.Items.Add(VirtualFixtureItem{Id: 10})
            cell.RequestRebuild()
            window.UpdateTree()
            if cell.Handle.ScrollOffset.Y != 160 || !cell.Handles[10].IsMounted {
                return false
            }
            if !cell.Handle.ScrollToItem("row-10", ScrollAlignment.Nearest) || cell.Handle.ScrollOffset.Y != 160 {
                return false
            }
            if !cell.Handle.ScrollToItem("row-0", ScrollAlignment.Nearest) || cell.Handle.ScrollOffset.Y != 0 {
                return false
            }
            cell.Items.RemoveAt(10)
            cell.RequestRebuild()
            window.UpdateTree()
            if !cell.Handle.ScrollToItem("row-10") {
                return false
            }
            for frame in 0 ... 3 {
                window.UpdateTree()
            }
            cell.Items.Add(VirtualFixtureItem{Id: 10})
            cell.RequestRebuild()
            window.UpdateTree()
            if cell.Handle.ScrollOffset.Y != 0 {
                return false
            }
            cell.Items.RemoveAt(10)
            cell.RequestRebuild()
            window.UpdateTree()
            if !cell.Handle.ScrollTo(y: 100) || !cell.Handle.ScrollToItem("row-10") {
                return false
            }
            window.UpdateTree(0.016)
            if !cell.Handle.IsScrollSettling || !cell.Handle.JumpTo(y: 20) {
                return false
            }
            cell.Items.Add(VirtualFixtureItem{Id: 10})
            cell.RequestRebuild()
            window.UpdateTree()
            if cell.Handle.ScrollOffset.Y != 20 {
                return false
            }
            cell.Items.Clear()
            cell.RequestRebuild()
            window.UpdateTree()
            if !cell.Handle.ScrollToItem("row-10") || !cell.Handle.IsScrollSettling {
                return false
            }
            PlatformInput.For(window).PointerWheel(5, 5, 0, -1, KeyModifiers{})
            if cell.Handle.IsScrollSettling {
                return false
            }
            if !cell.Handle.ScrollToItem("row-10") || !cell.Handle.ScrollIntoView() || cell.Handle.IsScrollSettling {
                return false
            }
            if !cell.Handle.ScrollToItem("row-10") {
                return false
            }
            window.Close()
            return !cell.Handle.IsScrollSettling && !cell.Handle.ScrollToItem("row-10")
        } finally {
            window.Close()
        }
    }

    @Fact
    public func OptionalAxesAndEndContract() -> UiTestThread.Check(check_OptionalAxesAndEndContract)

    private func check_OptionalAxesAndEndContract() bool {
        let handle = ElementHandle()
        let snapshots = List[ElementMetrics]()
        handle.MetricsChanged += value -> snapshots.Add(value)
        let cell = DeferredCallbackContent(
            Container{Handle: handle, Overflow: Overflow.Scroll, Container{Width: 300, Height: 200, FlexShrink: 0},}
        )
        let window = Window{Root: cell, Size: LayoutSize(100, 60)}
        window.UiScale = 2.0F
        try {
            window.UpdateTree()
            if !handle.JumpTo(20, 30) || !handle.JumpTo(y: 40) || handle.ScrollOffset.X != 20 {
                return false
            }
            if !handle.ScrollTo(x: 50) {
                return false
            }
            window.UpdateTree(1)
            if handle.ScrollOffset.X != 50 || handle.ScrollOffset.Y != 40 {
                return false
            }
            let maximum = handle.ScrollRange
            handle.JumpTo(maximum.X - 0.75, maximum.Y - 0.75)
            window.UpdateTree()
            if handle.IsAtEndX || handle.IsAtEndY || snapshots[^1].IsAtEndX || snapshots[^1].IsAtEndY {
                return false
            }
            handle.JumpTo(maximum.X - 0.25, maximum.Y - 0.25)
            window.UpdateTree()
            if !handle.IsAtEndX || !handle.IsAtEndY || !snapshots[^1].IsAtEndX || !snapshots[^1].IsAtEndY {
                return false
            }
            if !handle.ScrollToEnd() {
                return false
            }
            window.UpdateTree(1)
            return handle.ScrollOffset.X == maximum.X && handle.ScrollOffset.Y == maximum.Y
        } finally {
            window.Close()
        }
    }

    @Fact
    public func FocusProjectionContract() -> UiTestThread.Check(check_FocusProjectionContract)

    private func check_FocusProjectionContract() bool {
        let cell = VirtualFixtureCell(100)
        cell.ProjectFocus = true
        cell.ItemAccessibility = Accessibility{Role: AccessibilityRole.ListItem}
        cell.Target = cell.Handles[0]
        let adapter = AccessibilityTestAdapter{}
        let window = Window{Root: cell, Size: LayoutSize(100, 60),}
        window.AccessibilityAdapter = adapter
        try {
            window.UpdateTree()
            let owner = cell.Handle.AttachedNode()!!
            let first = cell.Handles[0].AttachedNode()!!
            let second = cell.Handles[1].AttachedNode()!!
            guard let semantic = adapter.Tree?.Root else {
                throw InvalidOperationException("Missing focus owner semantics")
            }
            guard let active = semantic.Relationships.ActiveDescendant else {
                throw InvalidOperationException("Missing active descendant")
            }
            let rowSemantic = semantic.Children[0].Children[0]
            if active != rowSemantic.Id {
                throw InvalidOperationException("Active descendant identity changed")
            }
            PlatformInput.For(window).PointerPress(
                0L,
                PointerDevice.Mouse,
                5.0F,
                5.0F,
                PointerButton.Primary,
                KeyModifiers{},
                1.0F
            )
            PlatformInput.For(window).PointerRelease(
                0L,
                PointerDevice.Mouse,
                5.0F,
                5.0F,
                PointerButton.Primary,
                KeyModifiers{},
                1.0F
            )
            if !owner.Focused || cell.Handle.IsFocusVisible || cell.Handles[0].IsFocusVisible
            || first.OutlineWidth.Value != 0.0F {
                throw InvalidOperationException("Pointer focus projection")
            }
            PlatformInput.For(window).KeyPress(Key.Down, KeyModifiers{})
            PlatformInput.For(window).KeyRelease(Key.Down)
            window.UpdateTree()
            if !owner.Focused || !cell.Handle.IsFocusVisible || !cell.Handles[0].IsFocusVisible
            || first.Focused || first.Focusable || first.OutlineWidth.Value != 2.0F
            || !semantic.Focused || rowSemantic.Focused {
                throw InvalidOperationException("Keyboard focus projection")
            }
            let version = adapter.Tree!!.Version
            let ownerPass = owner.StyleResolvedPass
            let third = cell.Handles[2].AttachedNode()!!
            let thirdPass = third.StyleResolvedPass
            cell.Builds.Clear()
            if !cell.Handle.SetFocusTarget(cell.Handles[1])
            || first.FocusVisible || !second.FocusVisible || first.OutlineWidth.Value != 0.0F
            || second.OutlineWidth.Value != 2.0F || owner.StyleResolvedPass != ownerPass
            || third.StyleResolvedPass != thirdPass || cell.Builds.Count != 0 {
                throw InvalidOperationException("Projection target invalidation")
            }
            window.UpdateTree()
            if adapter.Tree!!.Version != version || semantic.Relationships.ActiveDescendant?.Value != active.Value
            || semantic.Children.Count != owner.Children.Count || !semantic.Focused {
                throw InvalidOperationException("Projection changed accessibility")
            }
            if !cell.Handle.SetFocusTarget(cell.Handles[1]) || !cell.Handle.Blur() {
                throw InvalidOperationException("Projection blur request")
            }
            window.UpdateTree()
            if cell.Handles[1].IsFocusVisible || second.OutlineWidth.Value != 0.0F {
                throw InvalidOperationException("Projection blur style")
            }
            if !cell.Handle.Focus() || !cell.Handles[1].IsFocusVisible {
                throw InvalidOperationException("Projection refocus")
            }
            window.Close()
            return !cell.Handles[1].IsFocusVisible
        } finally {
            window.Close()
        }
    }

    @Fact
    public func VirtualDescendantAnchoringSuppressesOrigin() -> UiTestThread.Check(
        check_VirtualDescendantAnchoringSuppressesOrigin
    )

    private func check_VirtualDescendantAnchoringSuppressesOrigin() bool {
        for offset in[]float64{0.0, 5.0} {
            let cell = VirtualAnchorOriginFixtureCell{}
            let window = Window{Root: cell, Size: LayoutSize(100, 40),}
            try {
                window.UpdateTree()
                if !cell.Handle.JumpTo(0.0, offset) {
                    return false
                }
                cell.RequestRebuild()
                window.UpdateTree()
                guard let owner = window.Tree else {
                    return false
                }
                let row = owner.Children[0]
                let leaf = row.Children[0].Children[0]
                let rowTop = row.Rect.Y
                let leafTop = TransformGeometry.BoundsToWindow(leaf).Y
                let localTop = leaf.Rect.Y - row.Rect.Y
                cell.LeafHeight = 17
                cell.RequestRebuild()
                window.UpdateTree()
                let expected = offset == 0.0 ? 0.0 : offset + 3.0
                if owner.ScrollY != float32(expected) || owner.Children[0] != row
                || row.Rect.Y != rowTop || leaf.Rect.Y - row.Rect.Y != localTop + 3.0F
                || TransformGeometry.BoundsToWindow(leaf).Y != leafTop + (offset == 0.0 ? 3.0F : 0.0F) {
                    return false
                }
            } finally {
                window.Close()
            }
        }
        return true
    }

    @Fact
    public func FractionalVirtualDescendantAnchorContract() -> UiTestThread.Check(
        check_FractionalVirtualDescendantAnchorContract
    )

    private func check_FractionalVirtualDescendantAnchorContract() bool {
        let cell = FractionalVirtualAnchorFixtureCell()
        let window = Window{Root: cell, Size: LayoutSize(100, 200)}
        try {
            window.UpdateTree()
            let before = cell.TextHandle.BorderBox.Y
            cell.Shift = 0.5
            cell.RequestRebuild()
            for frame in 0 ... 4 {
                window.UpdateTree()
            }
            return cell.TextHandle.BorderBox.Y == before && cell.Handle.ScrollOffset.Y == 201.75
        } finally {
            window.Close()
        }
    }

    @Fact
    public func FocusProjectionVirtualizationContract() -> UiTestThread.Check(
        check_FocusProjectionVirtualizationContract
    )

    private func check_FocusProjectionVirtualizationContract() bool {
        let cell = VirtualFixtureCell(100)
        cell.ProjectFocus = true
        cell.Target = cell.Handles[0]
        let window = Window{Root: cell, Size: LayoutSize(100, 60),}
        try {
            window.UpdateTree()
            PlatformInput.For(window).KeyPress(Key.Tab, KeyModifiers{})
            PlatformInput.For(window).KeyRelease(Key.Tab)
            if !cell.Handle.Focus() || !cell.Handles[0].IsFocusVisible {
                return false
            }
            let old = cell.Handles[0].AttachedNode()!!
            cell.Handle.JumpTo(0.0, 1000.0)
            window.UpdateTree()
            if cell.Handles[0].IsMounted || old.FocusVisible || !cell.Handle.IsFocusVisible {
                return false
            }
            cell.Handle.JumpTo(0.0, 0.0)
            window.UpdateTree()
            if !cell.Handles[0].IsFocusVisible || cell.Handles[0].AttachedNode() == old {
                return false
            }
            let foreign = ElementHandle{}
            let foreignNode = Reconciler{Res: Resolver{}}.Mount(Container{Handle: foreign})
            if !cell.Handle.SetFocusTarget(foreign) || cell.Handles[0].IsFocusVisible
            || foreignNode.FocusVisible {
                return false
            }
            if !cell.Handle.SetFocusTarget(cell.Handle) || cell.Handles[0].IsFocusVisible {
                return false
            }
            cell.Target = nil
            cell.RequestRebuild()
            window.UpdateTree()
            return !cell.Handles[0].IsFocusVisible && cell.Handle.IsFocusVisible
        } finally {
            window.Close()
        }
    }

    @Fact
    public func ScrollToItemWithoutPresentationContract() -> UiTestThread.Check(
        check_ScrollToItemWithoutPresentationContract
    )

    private func check_ScrollToItemWithoutPresentationContract() bool {
        using let host = ElementHandleEmbeddedHost()
        host.Resize(100, 60, 100, 60)
        let cell = VirtualFixtureCell(1000)
        let window = Window{Root: cell}
        window.Attach(host)
        host.RenderFrame(TimeSpan.FromSeconds(0.016))
        if !cell.Handle.ScrollToItem("row-30") {
            return false
        }
        host.RenderFrame(TimeSpan.FromSeconds(0.016))
        if !cell.Handles[30].IsMounted || cell.Handles[0].IsMounted {
            return false
        }
        cell.Handle.JumpTo(0.0, 4000.0)
        host.RenderFrame(TimeSpan.FromSeconds(0.016))
        return cell.Handles[200].IsMounted && !cell.Handles[30].IsMounted
    }

    @Fact
    public func DeferredVirtualScrollContract() -> UiTestThread.Check(check_DeferredVirtualScrollContract)

    private func check_DeferredVirtualScrollContract() bool {
        let cell = VirtualFixtureCell(1000)
        let window = Window{Root: cell, Size: LayoutSize(100, 60),}
        try {
            window.UpdateTree()
            cell.Builds.Clear()
            for offset in[]float64{4000.0, 8000.0, 4000.0} {
                cell.Handle.JumpTo(0.0, offset)
                window.UpdateTree(0.01, 0.0, false)
                if cell.Builds.Count != 0 || !cell.Handles[0].IsMounted {
                    return false
                }
            }
            window.UpdateTree(0.01, 0.01, true)
            if cell.Builds.Count != 5 || !cell.Handles[200].IsMounted || cell.Handles[0].IsMounted {
                return false
            }
            cell.Builds.Clear()
            cell.Handle.JumpTo(0.0, 12000.0)
            window.UpdateTree(0.01, 0.0, false)
            if cell.Builds.Count != 0 {
                return false
            }
            PlatformInput.For(window).PointerWheel(5.0F, 5.0F, 0.0F, -3.0F, KeyModifiers{})
            if cell.Builds.Count != 0 {
                return false
            }
            let bounds = cell.Handle.BorderBox
            if bounds.Height != 60.0 || cell.Builds.Count != 5 || !cell.Handles[600].IsMounted {
                return false
            }
            cell.Builds.Clear()
            cell.Handle.JumpTo(0.0, 16000.0)
            window.UpdateTree(0.01, 0.0, false)
            if cell.Builds.Count != 0 {
                return false
            }
            PlatformInput.For(window).PointerPress(
                0L,
                PointerDevice.Mouse,
                5.0F,
                5.0F,
                PointerButton.Primary,
                KeyModifiers{},
                1.0F
            )
            if cell.Builds.Count != 5 || cell.Handles[800].AttachedNode()?.Focused != true {
                return false
            }
            cell.Builds.Clear()
            cell.Items[800] = VirtualFixtureItem{Id: 800, Revision: 1}
            cell.RequestRebuild()
            window.UpdateTree(0.01, 0.0, false)
            if cell.Builds.Count != 1 || cell.Builds[0] != 800 {
                return false
            }
            cell.Handle.JumpTo(0.0, 18000.0)
            window.UpdateTree(0.01, 0.0, false)
            window.Close()
            window.FlushDeferredVirtualization()
            return cell.Disposes == 1 && !cell.Handles[800].IsMounted && window.Tree == nil
        } finally {
            window.Close()
        }
    }

    @Fact
    public func ThrowingVirtualDisposalContract() -> UiTestThread.Check(check_ThrowingVirtualDisposalContract)

    private func check_ThrowingVirtualDisposalContract() bool {
        let node = Node{}
        let owner = VirtualNodeState()
        let first = ThrowingVirtualFixtureState{Fail: true}
        let second = ThrowingVirtualFixtureState{}
        owner.Prepare(node, ThrowingVirtualFixtureSource{Value: first}, false)
        owner.Commit()
        owner.Prepare(node, ThrowingVirtualFixtureSource{Value: second}, false)
        try {
            owner.Commit()
            return false
        } catch (error InvalidOperationException) {
            if error != first.Failure {
                return false
            }
        }
        owner.Cancel()
        if second.Commits != 1 || second.Disposals != 0 {
            return false
        }
        owner.Dispose()
        if second.Disposals != 1 {
            return false
        }
        let parent = Node{}
        let child = Node{Parent: parent}
        let sibling = Node{Parent: parent}
        parent.AddChild(child)
        parent.AddChild(sibling)
        let attached = Virtualization.Configure(parent)
        attached.Prepare(parent, ThrowingVirtualFixtureSource{Value: first}, false)
        attached.Commit()
        var failed = false
        try {
            NodeLifecycle.DisposeTree(parent)
        } catch (error InvalidOperationException) {
            failed = error == first.Failure
        }
        return failed && child.Retired && sibling.Retired && Virtualization.State(parent) == nil
    }

    @Fact
    public func LifecycleContract() -> UiTestThread.Check(check_LifecycleContract)

    private func check_LifecycleContract() bool {
        let owner = Window{}
        let handle = ElementHandle{}
        let rec = Reconciler{Res: Resolver{}}
        var node = mount(rec, owner, Container{Handle: handle, Key: "item", Width: 20, Height: 10})
        if !handle.IsMounted {
            return false
        }
        node = diff(rec, owner, node, Container{Handle: handle, Key: "item", Width: 30, Height: 10})
        if !handle.IsMounted {
            return false
        }
        node = diff(rec, owner, node, Text{Handle: handle, Key: "item", Content: "replacement"})
        if !handle.IsMounted {
            return false
        }
        node = diff(rec, owner, node, Text{Key: "item", Content: "without-handle"})
        if handle.IsMounted {
            return false
        }
        node = diff(rec, owner, node, Text{Handle: handle, Key: "item", Content: "reattached"})
        if !handle.IsMounted {
            return false
        }
        NodeLifecycle.DisposeTree(node)
        if handle.IsMounted || handle.Blur() || handle.ScrollTo(0.0, 0.0)
        || handle.ScrollIntoView() {
            return false
        }
        node = mount(rec, owner, Text{Handle: handle, Key: "item", Content: "remounted"})
        let remounted = handle.IsMounted
        NodeLifecycle.DisposeTree(node)
        return remounted && !handle.IsMounted
    }

    @Theory
    @InlineData("branch")
    @InlineData("keyed")
    @InlineData("unkeyed")
    @InlineData("parent")
    @InlineData("element")
    public func ElementHandleMovesInOneUpdate(scenario string) ->
    UiTestThread.Check(() -> check_MovesInOneUpdate(scenario))

    private func check_MovesInOneUpdate(scenario string) bool {
        using let host = ElementHandleEmbeddedHost()
        host.Resize(100, 60, 100, 60)
        let cell = ElementHandleMoveCell{Scenario: scenario}
        let window = Window{Root: cell}
        try {
            window.Attach(host)
            window.Pump(0)
            for step in 0 ... 4 {
                let previous = cell.Handle.AttachedNode()
                cell.Moved = !cell.Moved
                cell.RequestRebuild()
                window.Pump(0)
                let current = cell.Handle.AttachedNode()
                if !cell.Handle.IsMounted || current == previous
                || current?.Content != (cell.Moved ? "next" : "prior") {
                    return false
                }
            }
            cell.Duplicate = true
            cell.RequestRebuild()
            try {
                window.Pump(0)
                return false
            } catch (_ InvalidOperationException) {
                return true
            }
        } finally {
            window.Close()
        }
    }

    @Fact
    public func GeometryContract() -> UiTestThread.Check(check_GeometryContract)

    private func check_GeometryContract() bool {
        let handle = ElementHandle{}
        let owner = Window{}
        let root = mount(
            Reconciler{Res: Resolver{}},
            owner,
            Container{Handle: handle, Width: 100, Height: 80, Padding: 10, BorderWidth: 2,}
        )
        Layout().Calculate(root, 100.0F, 80.0F)
        let border = handle.BorderBox
        let content = handle.ContentBox
        NodeLifecycle.DisposeTree(root)
        return border.X == 0.0 && border.Y == 0.0 && border.Width == 100.0 && border.Height == 80.0
        && content.X == 12.0 && content.Y == 12.0 && content.Width == 76.0 && content.Height == 56.0
        && handle.BorderBox.Width == 0.0 && handle.ContentBox.Height == 0.0
    }

    @Fact
    public func FocusContract() -> UiTestThread.Check(check_FocusContract)

    private func check_FocusContract() bool {
        let owner = Window{}
        let first = ElementHandle{}
        let second = ElementHandle{}
        let root = mount(
            Reconciler{Res: Resolver{}},
            owner,
            Container(){Container{Handle: first, Focusable: true}, Container{Handle: second, Focusable: true},}
        )
        let focused = first.Focus() && first.Blur() && second.Focus() && !first.Blur()
        NodeLifecycle.DisposeTree(root)
        return focused && !second.IsMounted
    }

    @Fact
    public func ScrollContract() -> UiTestThread.Check(check_ScrollContract)

    private func check_ScrollContract() bool {
        let rootHandle = ElementHandle{}
        let innerHandle = ElementHandle{}
        let childHandle = ElementHandle{}
        let owner = Window{}
        let root = mount(
            Reconciler{Res: Resolver{}},
            owner,
            Container(){
                .Handle: rootHandle,
                .Width: 100,
                .Height: 100,
                .OverflowY: Overflow.Scroll,
                Container{Height: 120},
                Container(){
                    .Handle: innerHandle,
                    .Height: 80,
                    .FlexShrink: 0,
                    .OverflowY: Overflow.Scroll,
                    Container{Handle: childHandle, Height: 130},
                },
            }
        )
        Layout().Calculate(root, 100.0F, 100.0F)
        let inner = root.Children[1]
        if !innerHandle.ScrollTo(0.0, 50.0) || inner.ScrollTargetY != 50.0F
        || innerHandle.ScrollOffset.Y != 0.0 {
            return false
        }
        if !childHandle.ScrollIntoView() || inner.ScrollTargetY != 50.0F
        || root.ScrollTargetY != 100.0F {
            return false
        }
        if !childHandle.ScrollIntoView() || inner.ScrollTargetY != 50.0F
        || root.ScrollTargetY != 100.0F {
            return false
        }
        NodeLifecycle.DisposeTree(root)
        if rootHandle.ScrollTo(0.0, 0.0) {
            return false
        }
        let gutterTarget = ElementHandle{}
        let gutterRoot = mount(
            Reconciler{Res: Resolver{}},
            owner,
            Container{
                Width: 100,
                Height: 100,
                Overflow: Overflow.Scroll,
                Scrollbar: Scrollbar{Thickness: 10, Inset: 0, ReserveSpace: true},
                Container{Width: 200, Height: 200, FlexShrink: 0},
                Container{
                    Handle: gutterTarget,
                    Position: PositionType.Absolute,
                    Left: 85,
                    Top: 85,
                    Width: 10,
                    Height: 10,
                },
            }
        )
        Layout().Calculate(gutterRoot, 100.0F, 100.0F)
        let visible = gutterTarget.ScrollIntoView()
        && gutterRoot.ScrollTargetX == 5.0F && gutterRoot.ScrollTargetY == 5.0F
        NodeLifecycle.DisposeTree(gutterRoot)
        return visible
    }

    @Fact
    public func NestedScrollIntoViewKeepsTargetBounds() -> UiTestThread.Check(
        check_NestedScrollIntoViewKeepsTargetBounds
    )

    private func check_NestedScrollIntoViewKeepsTargetBounds() bool {
        for start in[]float32{0.0F, 463.0F} {
            let target = ElementHandle{}
            let owner = Window{}
            let root = mount(
                Reconciler{Res: Resolver{}},
                owner,
                Container{
                    Width: 387,
                    Height: 100,
                    OverflowY: Overflow.Scroll,
                    Container{Height: 120, FlexShrink: 0},
                    Container{
                        Width: 387,
                        Height: 80,
                        FlexShrink: 0,
                        OverflowX: Overflow.Scroll,
                        Container{
                            Width: 850,
                            Height: 80,
                            FlexShrink: 0,
                            OverflowY: Overflow.Scroll,
                            Container{Height: 500, FlexShrink: 0},
                            TextEntry{Handle: target, Width: 126, Height: 20, MarginStart: 250, FlexShrink: 0},
                        },
                    },
                    Container{Height: 600, FlexShrink: 0},
                }
            )
            let layout = Layout()
            layout.Calculate(root, 387.0F, 100.0F)
            let horizontal = root.Children[1]
            let body = horizontal.Children[0]
            let entry = body.Children[1]
            ScrollState.To(horizontal, start, 0.0F, true)
            layout.RefreshRects(root)
            let expectedX = start == 0.0F ? 0.0F : 250.0F
            for repeat in 0 ... 2 {
                if !target.ScrollIntoView() || horizontal.ScrollTargetX != expectedX
                || body.ScrollTargetY != 440.0F || root.ScrollTargetY != 100.0F {
                    return false
                }
            }
            ScrollState.To(body, 0.0F, body.ScrollTargetY, true)
            ScrollState.To(horizontal, horizontal.ScrollTargetX, 0.0F, true)
            ScrollState.To(root, 0.0F, root.ScrollTargetY, true)
            layout.RefreshRects(root)
            let entryBounds = TransformGeometry.BoundsToWindow(entry)
            let horizontalBounds = TransformGeometry.BoundsToWindow(horizontal)
            let bodyBounds = TransformGeometry.BoundsToWindow(body)
            if entryBounds.X < horizontalBounds.X || entryBounds.X + entryBounds.W > horizontalBounds.X + 387.0F
            || entryBounds.Y < bodyBounds.Y || entryBounds.Y + entryBounds.H > 100.0F
            || !target.ScrollIntoView() || horizontal.ScrollTargetX != expectedX {
                return false
            }
            NodeLifecycle.DisposeTree(root)
        }
        return true
    }

    @Fact
    public func DuplicateAndCellContract() -> UiTestThread.Check(check_DuplicateAndCellContract)

    private func check_DuplicateAndCellContract() bool {
        let owner = Window{}
        let duplicate = ElementHandle{}
        let rec = Reconciler{Res: Resolver{}}
        var rejected = false
        try {
            mount(
                rec,
                owner,
                Container(){Text{Handle: duplicate, Content: "first"}, Text{Handle: duplicate, Content: "second"},}
            )
        } catch (error InvalidOperationException) {
            rejected = true
        }
        if !rejected || duplicate.IsMounted {
            return false
        }

        let rootHandle = ElementHandle{}
        let child = ElementHandle{}
        let existing = mount(rec, owner, Text{Handle: rootHandle, Content: "existing"})
        rejected = false
        try {
            mount(rec, owner, Container(){.Handle: rootHandle, Text{Handle: child, Content: "provisional"},})
        } catch (error InvalidOperationException) {
            rejected = true
        }
        if !rejected || !rootHandle.IsMounted || child.IsMounted {
            return false
        }
        NodeLifecycle.DisposeTree(existing)
        if rootHandle.IsMounted {
            return false
        }

        let nested = ElementHandle{}
        ElementHandleNestedCell.Target = nested
        let root = mount(rec, owner, Container(){Cell.Mount[ElementHandleNestedCell]("nested"),})
        let retained = nested.IsMounted
        NodeLifecycle.DisposeTree(root)
        ElementHandleNestedCell.Target = nil
        return retained && !nested.IsMounted
    }

    @Fact
    public func PrimitiveMatrixContract() -> UiTestThread.Check(check_PrimitiveMatrixContract)

    private func check_PrimitiveMatrixContract() bool {
        let owner = Window{}
        let rec = Reconciler{Res: Resolver{}}
        let button = ElementHandle{}
        let entry = ElementHandle{}
        let editor = ElementHandle{}
        let shape = ElementHandle{}
        let image = ElementHandle{}
        var node = mount(rec, owner, Button{Handle: button})
        if !button.IsMounted {
            return false
        }
        NodeLifecycle.DisposeTree(node)
        node = mount(rec, owner, TextEntry{Handle: entry})
        if !entry.IsMounted {
            return false
        }
        NodeLifecycle.DisposeTree(node)
        let document = TextDocument{}
        node = mount(rec, owner, TextEditor(){Controller = TextEditorController(document), Handle = editor,})
        if !editor.IsMounted {
            return false
        }
        NodeLifecycle.DisposeTree(node)
        node = mount(rec, owner, Shape{Handle: shape})
        if !shape.IsMounted {
            return false
        }
        NodeLifecycle.DisposeTree(node)
        node = mount(rec, owner, Image{Handle: image})
        if !image.IsMounted {
            return false
        }
        NodeLifecycle.DisposeTree(node)
        return !button.IsMounted && !entry.IsMounted && !editor.IsMounted
        && !shape.IsMounted && !image.IsMounted
    }

    @Fact
    public func RetiredTreeDoesNotRetainThroughHandle() -> UiTestThread.Check(
        check_RetiredTreeDoesNotRetainThroughHandle
    )

    private func check_RetiredTreeDoesNotRetainThroughHandle() bool {
        let handle = ElementHandle{}
        let weak = makeRetiredTree(handle)
        for i in 0 ... 3 {
            GC.Collect()
            GC.WaitForPendingFinalizers()
            GC.Collect()
            if !weak.IsAlive {
                return !handle.IsMounted
            }
        }
        return false
    }

    @Fact
    public func MetricsContract() -> UiTestThread.Check(check_MetricsContract)

    private func check_MetricsContract() bool {
        let cell = ElementMetricsFixtureCell{}
        let window = Window{Root: cell, Size: LayoutSize(100, 60),}
        let snapshots = List[ElementMetrics]()
        cell.Handle.MetricsChanged += func (value ElementMetrics) {
            snapshots.Add(value)
        }
        window.UpdateTree()
        if snapshots.Count != 1 {
            return false
        }
        let initial = snapshots[0]
        if !initial.IsMounted || initial.BorderBox.Width != 100.0 || initial.BorderBox.Height != 60.0
        || initial.ScrollOffset.Y != 0.0 {
            return false
        }
        window.UpdateTree()
        if snapshots.Count != 1 {
            return false
        }
        cell.Width = 120
        cell.RequestRebuild()
        window.UpdateTree()
        if snapshots.Count != 2 || snapshots[1].BorderBox.Width != 120.0 {
            return false
        }
        if !cell.Handle.ScrollTo(0.0, 40.0) {
            return false
        }
        window.UpdateTree(1.0)
        if snapshots.Count != 3 || snapshots[2].ScrollOffset.Y != 40.0 {
            return false
        }
        cell.Attached = false
        cell.RequestRebuild()
        window.UpdateTree()
        return snapshots.Count == 4 && !snapshots[3].IsMounted
    }

    @Fact
    public func MetricsScrollFollowerUpdatesRectsInSameFrame() -> UiTestThread.Check(
        check_MetricsScrollFollowerUpdatesRectsInSameFrame
    )

    private func check_MetricsScrollFollowerUpdatesRectsInSameFrame() bool {
        let cell = SynchronizedScrollFixtureCell()
        let window = Window{Root: cell, Size: LayoutSize(120, 60),}
        cell.Leader.MetricsChanged += (value ElementMetrics) -> {
            if value.IsMounted {
                cell.Follower.JumpTo(value.ScrollOffset.X, 0)
            }
        }
        try {
            window.UpdateTree()
            let initial = cell.LeaderChild.BorderBox.X
            if !cell.Leader.JumpTo(48, 0) || cell.LeaderChild.BorderBox.X != initial {
                return false
            }
            window.UpdateTree()
            if cell.FollowerChild.BorderBox.X != cell.LeaderChild.BorderBox.X {
                return false
            }
            cell.Leader.ScrollTo(192, 0)
            for frame in 0 ... 24 {
                window.UpdateTree(.016)
                if cell.Follower.ScrollOffset.X != cell.Leader.ScrollOffset.X
                || cell.FollowerChild.BorderBox.X != cell.LeaderChild.BorderBox.X {
                    return false
                }
            }
            return cell.Leader.ScrollOffset.X > 190
        } finally {
            window.Close()
        }
    }

    @Fact
    public func MetricsTailFollowContract() -> UiTestThread.Check(check_MetricsTailFollowContract)

    private func check_MetricsTailFollowContract() bool {
        let cell = ElementMetricsFixtureCell{}
        let window = Window{Root: cell, Size: LayoutSize(100, 60),}
        var follow = true
        var lastRange = -1.0
        cell.Handle.MetricsChanged += value -> {
            if !value.IsMounted {
                return
            }
            if follow && lastRange != value.ScrollRange.Y {
                cell.Handle.JumpTo(0, value.ScrollRange.Y)
            } else {
                follow = value.IsAtEndY
            }
            lastRange = value.ScrollRange.Y
        }
        try {
            window.UpdateTree()
            if cell.Handle.ScrollOffset.Y != 140 {
                return false
            }
            cell.ContentHeight = 300
            cell.RequestRebuild()
            window.UpdateTree()
            if cell.Handle.ScrollOffset.Y != 240 {
                return false
            }
            cell.Handle.JumpTo(0, 100)
            window.UpdateTree()
            cell.ContentHeight = 400
            cell.RequestRebuild()
            window.UpdateTree()
            if follow || cell.Handle.ScrollOffset.Y != 100 {
                return false
            }
            cell.ContentHeight = 20
            cell.RequestRebuild()
            window.UpdateTree()
            cell.ContentHeight = 500
            cell.RequestRebuild()
            window.UpdateTree()
            return follow && cell.Handle.ScrollOffset.Y == 440
        } finally {
            window.Close()
        }
    }

    @Fact
    public func MetricsCallbackRebuildAndBatchContract() -> UiTestThread.Check(
        check_MetricsCallbackRebuildAndBatchContract
    )

    private func check_MetricsCallbackRebuildAndBatchContract() bool {
        let cell = ElementMetricsPairCell{}
        let window = Window{Root: cell, Size: LayoutSize(100, 60),}
        var firstCount int32
        var secondCount int32
        var subscribed bool
        cell.First.MetricsChanged += func (value ElementMetrics) {
            firstCount = firstCount + 1
            cell.Width = 140
            cell.RequestRebuild()
            if !subscribed {
                subscribed = true
                cell.Second.MetricsChanged += func (next ElementMetrics) {
                    secondCount = secondCount + 1
                }
            }
        }
        window.UpdateTree()
        if firstCount != 1 || secondCount != 0 {
            return false
        }
        window.UpdateTree()
        return firstCount == 2 && secondCount == 1
    }

    @Fact
    public func MetricsCloseContract() -> UiTestThread.Check(check_MetricsCloseContract)

    private func check_MetricsCloseContract() bool {
        let cell = ElementMetricsFixtureCell{}
        let window = Window{Root: cell, Size: LayoutSize(100, 60),}
        let snapshots = List[ElementMetrics]()
        cell.Handle.MetricsChanged += func (value ElementMetrics) {
            snapshots.Add(value)
        }
        window.UpdateTree()
        window.Close()
        return snapshots.Count == 2 && snapshots[0].IsMounted && !snapshots[1].IsMounted
    }

    @Fact
    public func VirtualContract() -> UiTestThread.Check(check_VirtualContract)

    private func check_VirtualContract() bool {
        let cell = VirtualFixtureCell(1000)
        let semantics = AccessibilityTestAdapter{}
        let window = Window{Root: cell, Size: LayoutSize(100, 60),}
        window.AccessibilityAdapter = semantics
        window.UpdateTree()
        guard let root = window.Tree else {
            return false
        }
        // Only the items that the state places are mounted, and the content size sets the scroll range.
        if root.Children.Count != 4 || cell.Builds.Count != 4 || cell.Handle.ScrollRange.Y != 19940.0
        || !cell.Handles[0].IsMounted || semantics.Tree?.Root?.SizeOfSet != 1000
        || semantics.Tree?.Root?.Children[0].Role != AccessibilityRole.ListItem
        || semantics.Tree?.Root?.Children[0].PositionInSet != 0
        || semantics.Tree?.Root?.Children[0].SizeOfSet != 1000 {
            return false
        }

        // A frame without a change builds nothing.
        cell.Builds.Clear()
        window.UpdateTree()
        if cell.Builds.Count != 0 {
            return false
        }

        // A scroll realizes the new items in the same frame.
        if !cell.Handle.JumpTo(0.0, 10000.0) {
            return false
        }
        window.UpdateTree()
        if root.Children.Count != 5 || cell.Builds.Count != 5 || cell.Handles[0].IsMounted
        || !cell.Handles[500].IsMounted || semantics.Tree?.Root?.Children[0].PositionInSet != 499
        || semantics.Tree?.Root?.Children[0].SizeOfSet != 1000 {
            return false
        }

        // An item without content keeps its mounted content.
        cell.Builds.Clear()
        cell.Items[500] = VirtualFixtureItem{Id: 500, Revision: 1}
        cell.RequestRebuild()
        window.UpdateTree()
        if cell.Builds.Count != 1 || cell.Builds[0] != 500 {
            return false
        }

        // NeedsRealize picks up a change that no build announced.
        cell.Items.Add(VirtualFixtureItem{Id: 1000})
        window.UpdateTree()
        if cell.Handle.ScrollRange.Y != 19960.0 || semantics.Tree?.Root?.SizeOfSet != 1001 {
            return false
        }

        if !cell.Handle.ScrollToItem("row-900") || !cell.Handle.ScrollToItem("row-missing") {
            return false
        }
        window.UpdateTree()
        if cell.Handle.ScrollOffset.Y != 18000.0 || !cell.Handles[900].IsMounted {
            return false
        }

        // With another role, items have no role and the content gets the item position.
        cell.Role = AccessibilityRole.Tree
        cell.RequestRebuild()
        window.UpdateTree()
        if semantics.Tree?.Root?.Role != AccessibilityRole.Tree
        || semantics.Tree?.Root?.Children[0].Role != AccessibilityRole.Generic
        || semantics.Tree?.Root?.Children[0].PositionInSet != 899
        || semantics.Tree?.Root?.Children[0].SizeOfSet != 1001 {
            return false
        }
        window.Close()
        return Virtualization.State(root) == nil && !cell.Handles[900].IsMounted && cell.Disposes == 1
    }

    @Fact
    public func FractionalVirtualRowsFollowEndContract() -> UiTestThread.Check(
        check_FractionalVirtualRowsFollowEndContract
    )

    private func check_FractionalVirtualRowsFollowEndContract() bool {
        let cell = VirtualFixtureCell(10)
        cell.ItemHeight = 64.25
        cell.RowHeight = 64.25
        cell.FollowEnd = true
        let window = Window{Root: cell, Size: LayoutSize(100, 60)}
        try {
            for frame in 0 ... 4 {
                window.UpdateTree()
            }
            let last = cell.Handles[9].BorderBox
            let viewport = cell.Handle.ContentBox
            if cell.Handle.ScrollOffset.Y != cell.Handle.ScrollRange.Y
            || last.Y + last.Height != viewport.Y + viewport.Height {
                return false
            }
            cell.FollowEnd = false
            if !cell.Handle.JumpTo(y: 0) || !cell.Handle.ScrollToItem("row-9", ScrollAlignment.End) {
                return false
            }
            window.UpdateTree()
            return cell.Handle.ScrollOffset.Y == cell.Handle.ScrollRange.Y
            && cell.Handles[9].BorderBox.Y + cell.Handles[9].BorderBox.Height == viewport.Y + viewport.Height
        } finally {
            window.Close()
        }
    }

    @Fact
    public func VirtualViewportContract() -> UiTestThread.Check(check_VirtualViewportContract)

    private func check_VirtualViewportContract() bool {
        let cell = VirtualFixtureCell(1000)
        cell.Inset = 10
        cell.Measure = true
        cell.Jump = Point{X: 0, Y: 19960}
        let window = Window{Root: cell, Size: LayoutSize(100, 60),}
        window.Input.SmoothScrolling = false
        window.UpdateTree()
        // Content coordinates start at the content box, so padding is not part of the scroll range.
        if cell.Handle.ScrollRange.Y != 19960.0 || cell.Handle.ScrollOffset.Y != 19960.0
        || !cell.Handles[999].IsMounted
        || cell.Handles[999].BorderBox.Y - cell.Handle.BorderBox.Y != 30.0 {
            return false
        }

        // An item without a height takes it from its content, and the state reads the measured size.
        if !cell.First.Measured || cell.First.Key != "row-997" || cell.First.Size.Width != 80.0
        || cell.First.Size.Height != 13.0 {
            return false
        }

        cell.RowHeight = 37.0
        cell.Items[997] = VirtualFixtureItem{Id: 997, Revision: 1}
        cell.RequestRebuild()
        window.UpdateTree()
        if !cell.First.Measured || cell.First.Size.Height != 37.0 {
            return false
        }

        if cell.Focused != -1 || !cell.Handles[998].Focus() {
            return false
        }
        window.UpdateTree()
        if cell.Focused != 1 {
            return false
        }

        // The scroll offset of a result applies together with its items.
        cell.Jump = Point{X: 0.0, Y: 5000.0}
        cell.RequestRebuild()
        window.UpdateTree()
        let moved = cell.Handle.ScrollOffset.Y == 5000.0 && cell.Handles[250].IsMounted
        let version = cell.ContextVersion
        window.UiScale = 1.5F
        window.UpdateTree()
        if cell.PixelScale != 1.5 || cell.ContextVersion <= version {
            return false
        }
        cell.RequestRebuild()
        window.UpdateTree()
        if !cell.First.Measured || cell.First.Size.Height != 37.0 {
            return false
        }
        let scaledVersion = cell.ContextVersion
        window.UiScale = 2.25F
        window.UpdateTree()
        if cell.PixelScale != 2.25 || cell.ContextVersion <= scaledVersion {
            return false
        }
        window.Close()
        return moved
    }

    @Fact
    public func VirtualTransactionContract() -> UiTestThread.Check(check_VirtualTransactionContract)

    private func check_VirtualTransactionContract() bool {
        let cell = VirtualFixtureCell(10)
        let window = Window{Root: cell, Size: LayoutSize(100, 60),}
        window.UpdateTree()

        // A repeated key fails the build and cancels the state.
        cell.Items.Insert(1, VirtualFixtureItem{Id: 0})
        cell.RequestRebuild()
        var repeated = false
        try {
            window.UpdateTree()
        } catch (error InvalidOperationException) {
            repeated = true
        }
        cell.Items.RemoveAt(1)
        if !repeated || cell.Cancels != 1 {
            return false
        }

        // An item without content must be mounted.
        cell.Retain = "row-missing"
        cell.RequestRebuild()
        var unmounted = false
        try {
            window.UpdateTree()
        } catch (error InvalidOperationException) {
            unmounted = true
        }
        cell.Retain = nil
        if !unmounted || cell.Cancels != 2 {
            return false
        }

        // The mounted items stay usable, and a different state replaces and disposes the retained one.
        cell.Builds.Clear()
        cell.Fresh = true
        cell.RequestRebuild()
        window.UpdateTree()
        let replaced = cell.Disposes == 1 && cell.Builds.Count == 4 && cell.Handles[0].IsMounted
        window.Close()
        return replaced && cell.Disposes == 2
    }

    @Fact
    public func KeyedRollbackRestoresHandle() -> UiTestThread.Check(check_KeyedRollbackRestoresHandle)

    private func check_KeyedRollbackRestoresHandle() bool {
        let handle = ElementHandle{}
        ElementHandleRollbackCell.Target = handle
        let owner = Window{}
        let rec = Reconciler{Res: Resolver{}}
        let root = mount(
            rec,
            owner,
            Container(){Cell.Mount[ElementHandleRollbackCell]("a"), Text{Key: "b", Content: "stable"},}
        )
        if !handle.IsMounted {
            return false
        }
        var rejected = false
        try {
            diff(
                rec,
                owner,
                root,
                Container(){
                    Text{Key: "a", Handle: handle, Content: "replacement"},
                    Text{Key: "b", Handle: handle, Content: "duplicate"},
                }
            )
        } catch (error InvalidOperationException) {
            rejected = true
        }
        let restored = rejected && handle.IsMounted
        NodeLifecycle.DisposeTree(root)
        ElementHandleRollbackCell.Target = nil
        return restored && !handle.IsMounted
    }

    @Fact
    public func KeyedSiblingMoveContract() -> UiTestThread.Check(check_KeyedSiblingMoveContract)

    private func check_KeyedSiblingMoveContract() bool {
        let owner = Window{}
        let handle = ElementHandle{}
        let rec = Reconciler{Res: Resolver{}}
        var root = mount(
            rec,
            owner,
            Container(){
                Text{Key: "owner", Handle: handle, Content: "owner"},
                Text{Key: "receiver", Content: "receiver"},
            }
        )
        root = diff(
            rec,
            owner,
            root,
            Container(){
                Text{Key: "receiver", Handle: handle, Content: "receiver"},
                Text{Key: "owner", Content: "owner"},
            }
        )
        let moved = handle.IsMounted && ElementHandles.Owns(root.Children[0], handle)
        && !ElementHandles.Owns(root.Children[1], handle)
        NodeLifecycle.DisposeTree(root)
        return moved && !handle.IsMounted
    }

    @Fact
    public func OwnerScopeFailureContract() -> UiTestThread.Check(check_OwnerScopeFailureContract)

    private func check_OwnerScopeFailureContract() bool {
        let duplicate = ElementHandle{}
        ElementHandleFailureCell.Target = duplicate
        let window = Window{Root: ElementHandleFailureCell{}}
        var rejected = false
        try {
            window.UpdateTree()
        } catch (error InvalidOperationException) {
            rejected = true
        }
        ElementHandleFailureCell.Target = nil
        let handle = ElementHandle{}
        let node = Reconciler{Res: Resolver{}}.Mount(Container{Handle: handle, Focusable: true})
        let leaked = handle.Focus()
        NodeLifecycle.DisposeTree(node)
        return rejected && !leaked
    }

    @Fact
    public func UnmountedFocusQueuesUntilMountAndBlurCancels() -> UiTestThread.Check(
        check_UnmountedFocusQueuesUntilMountAndBlurCancels
    )

    private func check_UnmountedFocusQueuesUntilMountAndBlurCancels() bool {
        let queued = ElementHandle{}
        let canceled = ElementHandle{}
        if !queued.Focus() || !canceled.Focus() || canceled.Blur() {
            return false
        }
        let cell = DeferredCallbackContent()
        cell.Content = Column(){
            TextEntry{Handle: queued},
            TextEntry{Handle: canceled},
        }
        let window = Window{Root: cell, Size: LayoutSize(200, 100)}
        try {
            window.UpdateTree()
            return queued.IsMounted && queued.IsFocused && canceled.IsMounted && !canceled.IsFocused
        } finally {
            window.Close()
        }
    }

    private func mount(rec Reconciler, owner Window, b Blob) Node ->
    Reconciler{Res: rec.Res, Owner: owner}.Mount(b)

    private func diff(rec Reconciler, owner Window, n Node, b Blob) Node ->
    Reconciler{Res: rec.Res, Owner: owner}.Diff(n, b)

    private func makeRetiredTree(handle ElementHandle) WeakReference {
        let owner = Window{}
        let root = mount(Reconciler{Res: Resolver{}}, owner, Container(){.Handle: handle, Text{Content: "retired"},})
        let weak = WeakReference(root)
        NodeLifecycle.DisposeTree(root)
        return weak
    }
}

internal class ElementHandleEmbeddedHost : EmbeddedWindowHost {
    protected override func RequestFrame() { }

    protected override func LoadVulkanLibrary() bool -> throw NotSupportedException()

    protected override func GetVulkanGetInstanceProcAddr() nint -> throw NotSupportedException()

    protected override func UnloadVulkanLibrary() {
        throw NotSupportedException()
    }

    protected override func GetVulkanInstanceExtensions()[]string -> throw NotSupportedException()

    protected override func CreateVulkanSurface(instance nint) int64? {
        throw NotSupportedException()
    }

    protected override func DestroyVulkanSurface(instance nint, surface int64) {
        throw NotSupportedException()
    }
}

internal class ElementHandleMoveCell : Cell {
    internal let Handle ElementHandle = ElementHandle()
    internal var Scenario string = ""
    internal var Moved bool
    internal var Duplicate bool

    protected override func Build() Blob {
        let text = Text{
            Key: Scenario == "element" ? (Moved ? "next" : "prior") : nil,
            Handle: Handle,
            Content: Moved ? "next" : "prior",
        }
        if Duplicate {
            return Container(){Container(){text,}, Container(){Text{Handle: Handle},},}
        }
        if Scenario == "element" {
            return text
        }
        if Scenario == "parent" {
            return Moved ? Button(){text,} : Container(){text,}
        }
        if Scenario == "branch" {
            return Container(){Container{Key: Moved ? "next" : "prior", text,},}
        }
        let first = Container{Key: Scenario == "keyed" ? "first" : nil}
        let second = Container{Key: Scenario == "keyed" ? "second" : nil}
        if Moved {
            first.Add(text)
        } else {
            second.Add(text)
        }
        return if Scenario == "keyed" && !Moved {
            Container(){second, first,}
        } else {
            Container(){first, second,}
        }
    }
}

internal class ElementHandleNestedCell : Cell {
    shared {
        var Target ElementHandle?
    }

    protected override func Build() Blob -> Text{Handle: Target, Content: "nested"}
}

internal class ElementHandleRollbackCell : Cell {
    shared {
        var Target ElementHandle?
    }

    protected override func Build() Blob -> Text{Handle: Target, Content: "rollback"}
}

internal class ElementHandleFailureCell : Cell {
    shared {
        var Target ElementHandle?
    }

    protected override func Build() Blob -> Container(){
        Text{Handle: Target, Content: "first"},
        Text{Handle: Target, Content: "second"},
    }
}

internal class ElementMetricsFixtureCell : Cell {
    internal let Handle ElementHandle
    internal var Width int32
    internal var Attached bool
    internal var ContentHeight int32 = 200

    init() {
        Handle = ElementHandle{}
        Width = 100
        Attached = true
    }

    protected override func Build() Blob {
        if !Attached {
            return Container{Width: Width, Height: 60}
        }
        return Container(){
            .Handle: Handle,
            .Width: Width,
            .Height: 60,
            .OverflowY: Overflow.Scroll,
            Container{Height: ContentHeight},
        }
    }
}

internal class ElementMetricsPairCell : Cell {
    internal let First ElementHandle
    internal let Second ElementHandle
    internal var Width int32

    init() {
        First = ElementHandle{}
        Second = ElementHandle{}
        Width = 100
    }

    protected override func Build() Blob -> Container(){
        Container{Handle: First, Width: Width, Height: 30},
        Container{Handle: Second, Width: 100, Height: 30},
    }
}

internal class SynchronizedScrollFixtureCell : Cell {
    internal let Leader ElementHandle = ElementHandle()
    internal let Follower ElementHandle = ElementHandle()
    internal let LeaderChild ElementHandle = ElementHandle()
    internal let FollowerChild ElementHandle = ElementHandle()

    protected override func Build() Blob -> Container(){
        Container{
            Handle: Follower,
            Width: 120,
            Height: 30,
            FlexShrink: 0,
            OverflowX: Overflow.Scroll,
            Container{Handle: FollowerChild, Width: 600, Height: 30, FlexShrink: 0},
        },
        Container{
            Handle: Leader,
            Width: 120,
            Height: 30,
            FlexShrink: 0,
            OverflowX: Overflow.Scroll,
            Container{Handle: LeaderChild, Width: 600, Height: 30, FlexShrink: 0},
        },
    }
}

internal data struct VirtualFixtureItem {
    internal var Id int32
    internal var Revision int32
}

internal class VirtualAnchorOriginFixtureCell : Cell {
    internal let Handle ElementHandle = ElementHandle{}
    internal var LeafHeight float64 = 23
    protected override func Build() Blob -> Virtual(){
        Source = VirtualAnchorOriginFixtureSource(LeafHeight),
        Handle = Handle,
        Width = 100,
        Height = 40,
    }
}

internal class VirtualAnchorOriginFixtureSource(height float64) : VirtualSource {
    public func State(current VirtualState?) VirtualState -> VirtualAnchorOriginFixtureState(height)
}

internal class VirtualAnchorOriginFixtureState(height float64) : VirtualState {
    public override func Realize(viewport VirtualViewport, output VirtualOutput) {
        output.Add(
            VirtualItem{
                Key: "anchor-row",
                Index: 0,
                Y: 0,
                Width: 100,
                Height: 25,
                Content: Container(){
                    .Width: 100,
                    .Height: 25,
                    .FlexDirection: FlexDirection.Row,
                    .AlignItems: AlignItems.Center,
                    Container{Key: "leaf", Width: 20, Height: height}
                }
            }
        )
        output.ContentSize = LayoutSize(100, 200)
        output.ItemCount = 1
        output.AnchorKey = "anchor-row"
    }

    public override func NeedsRealize(viewport VirtualViewport) bool -> false
}

internal class FractionalVirtualAnchorFixtureCell : Cell {
    internal let Handle ElementHandle = ElementHandle()
    internal let TextHandle ElementHandle = ElementHandle()
    internal var Shift float64
    protected override func Build() Blob -> Virtual{
        Source: FractionalVirtualAnchorFixtureSource(this),
        Handle: Handle,
        Width: 100,
        Height: 200
    }
}

internal class FractionalVirtualAnchorFixtureSource(cell FractionalVirtualAnchorFixtureCell) : VirtualState,
VirtualSource {
    public func State(current VirtualState?) VirtualState -> this

    public override func NeedsRealize(viewport VirtualViewport) bool -> false

    public override func Realize(viewport VirtualViewport, output VirtualOutput) {
        output.Add(
            VirtualItem{
                Key: "anchor-row",
                Y: 192.75 + cell.Shift,
                Width: 100,
                Content: Container{
                    Height: 64.25,
                    FlexShrink: 0,
                    JustifyContent: JustifyContent.Center,
                    Text{Handle: cell.TextHandle, Content: "anchor", FontSize: 14, LineHeight: 1.3}
                }
            }
        )
        output.ContentSize = LayoutSize(100, 1000)
        output.ItemCount = 1
        output.ScrollOffset = Point{Y: 201.25 + cell.Shift}
        output.AnchorKey = "anchor-row"
    }
}

internal class VirtualFixtureCell : Cell {
    internal let Items List[VirtualFixtureItem] = List[VirtualFixtureItem]()
    internal let Builds List[int32] = List[int32]()
    internal let Handles List[ElementHandle] = List[ElementHandle]()
    internal let Handle ElementHandle = ElementHandle{}
    internal var Inset int32
    internal var Role AccessibilityRole = AccessibilityRole.List
    internal var Measure bool
    internal var Fresh bool
    internal var Jump Point?
    internal var Retain string?
    internal var Cancels int32
    internal var Disposes int32
    internal var Focused int32
    internal var First VirtualChild
    internal var RowHeight float64 = 13.0
    internal var ItemHeight float64 = 20.0
    internal var FollowEnd bool
    internal var PixelScale float64
    internal var ContextVersion int64
    internal var ItemAccessibility Accessibility?
    internal var ProjectFocus bool
    internal var Target ElementHandle?
    internal var Output VirtualOutput?

    init(count int32) {
        for i in 0 ... count {
            Items.Add(VirtualFixtureItem{Id: i})
        }
        for i in 0 ... count + 1 {
            Handles.Add(ElementHandle{})
        }
    }

    protected override func Build() Blob -> Virtual(){
        Source = VirtualFixtureSource(this),
        Handle = Handle,
        Width = 100,
        Height = 60,
        Padding = Inset,
        Focusable = ProjectFocus,
        FocusTarget = Target,
        Accessibility = Accessibility{
            Role: Role,
            Relationships: ProjectFocus ?
            AccessibilityRelationships{ActiveDescendant: Handles[0]} : nil
        },
    }

    internal func BuildItem(item VirtualFixtureItem) Blob {
        Builds.Add(item.Id)
        return Container(){
            .Handle: Handles[item.Id],
            .Accessibility: ItemAccessibility,
            .Focusable: !ProjectFocus,
            .Width: 75,
            .Height: RowHeight,
            .FocusStyle: ProjectFocus ? Style{OutlineWidth: 2.0, OutlineColor: Color.White} : nil,
            Text{Content: "row ${item.Id}:${item.Revision}"},
        }
    }
}

internal class VirtualFixtureSource : VirtualSource {
    private let cell VirtualFixtureCell
    internal init(cell VirtualFixtureCell) {
        this.cell = cell
    }

    public func State(current VirtualState?) VirtualState {
        if !cell.Fresh {
            if let state = current as VirtualFixtureState {
                return state
            }
        }
        cell.Fresh = false
        return VirtualFixtureState(cell)
    }
}

internal class VirtualFixtureState : VirtualState {
    private let cell VirtualFixtureCell
    private var current Dictionary[string, VirtualFixtureItem] = Dictionary[string, VirtualFixtureItem]()
    private var next Dictionary[string, VirtualFixtureItem] = Dictionary[string, VirtualFixtureItem]()
    private var start int32
    private var end int32
    private var total int32
    private var pendingStart int32
    private var pendingEnd int32
    internal init(cell VirtualFixtureCell) {
        this.cell = cell
    }

    public override func Realize(viewport VirtualViewport, output VirtualOutput) {
        cell.Output = output
        next.Clear()
        observe(viewport)
        var scroll = viewport.ScrollOffset.Y
        if let jump = cell.Jump {
            scroll = jump.Y
            output.ScrollOffset = jump
            cell.Jump = nil
        }
        let size = viewport.Size
        let count = cell.Items.Count
        if cell.FollowEnd {
            scroll = Math.Max(0.0, float64(count) * cell.ItemHeight - size.Height)
            output.ScrollOffset = Point{Y: scroll}
        }
        let height float64? = if cell.Measure {
            nil
        } else {
            cell.ItemHeight
        }
        pendingStart = first(scroll, count)
        pendingEnd = last(scroll + size.Height, count, pendingStart)
        for index in pendingStart ... pendingEnd {
            let item = cell.Items[index]
            let key = "row-${item.Id}"
            var content Blob?
            if !current.TryGetValue(key, out var previous) || previous.Revision != item.Revision {
                content = cell.BuildItem(item)
            }
            output.Add(
                VirtualItem{
                    Key: key,
                    Index: index,
                    Y: float64(index) * cell.ItemHeight,
                    Width: size.Width,
                    Height: height,
                    Content: content
                }
            )
            next[key] = item
        }
        if let key = cell.Retain {
            output.Add(VirtualItem{Key: key, Index: count})
        }
        output.ContentSize = LayoutSize(size.Width, float64(count) * cell.ItemHeight)
        output.ItemCount = count
    }

    public override func NeedsRealize(viewport VirtualViewport) bool {
        observe(viewport)
        let count = cell.Items.Count
        let scroll = viewport.ScrollOffset.Y
        let from = first(scroll, count)
        return count != total || from != start || last(scroll + viewport.Size.Height, count, from) != end
    }

    public override func OffsetOf(viewport VirtualViewport, key string) Point? {
        for i in 0 ... cell.Items.Count {
            if "row-${cell.Items[i].Id}" == key {
                return Point{X: 0.0, Y: float64(i) * cell.ItemHeight}
            }
        }
        return nil
    }

    public override func BoundsOf(viewport VirtualViewport, key string) ElementRect? {
        guard let offset = OffsetOf(viewport, key) else {
            return nil
        }
        return ElementRect{X: offset.X, Y: offset.Y, Width: viewport.Size.Width, Height: cell.ItemHeight}
    }

    public override func Commit() {
        let old = current
        current = next
        next = old
        start = pendingStart
        end = pendingEnd
        total = cell.Items.Count
    }

    public override func Cancel() {
        cell.Cancels++
        next.Clear()
    }

    public override func Dispose() {
        cell.Disposes++
        current.Clear()
    }

    private func observe(viewport VirtualViewport) {
        cell.PixelScale = viewport.PixelScale
        cell.ContextVersion = viewport.ContextVersion
        cell.Focused = viewport.FocusedChild
        if viewport.ChildCount > 0 {
            cell.First = viewport.Child(0)
        }
    }

    private func first(scroll float64, count int32) int32 -> Math.Clamp(
        int32(Math.Floor(scroll / cell.ItemHeight)) - 1,
        0,
        count
    )

    private func last(bottom float64, count int32, from int32) int32 ->
    Math.Clamp(int32(Math.Ceiling(bottom / cell.ItemHeight)) + 1, from, count)
}

internal class ThrowingVirtualFixtureSource : VirtualSource {
    internal var Value VirtualState
    public func State(current VirtualState?) VirtualState -> Value
}

internal class ThrowingVirtualFixtureState : VirtualState {
    internal var Fail bool
    internal var Commits int32
    internal var Disposals int32
    internal let Failure InvalidOperationException = InvalidOperationException("retire failed")
    public override func Realize(viewport VirtualViewport, output VirtualOutput) { }

    public override func NeedsRealize(viewport VirtualViewport) bool -> false

    public override func Commit() {
        Commits++
    }

    public override func Dispose() {
        Disposals++
        if Fail {
            throw Failure
        }
    }
}
