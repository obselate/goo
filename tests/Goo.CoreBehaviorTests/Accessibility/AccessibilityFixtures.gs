package Goo

import Goo.Embedding
import System
import System.Threading
import Xunit

internal func countNodes(n Node) int32 {
    var count int32 = 1
    for child in n.Children {
        count = count + countNodes(child)
    }
    return count
}

public class AccessibilityFixtures {
    @Fact
    public func DeclarativePortalModalFlagContract() -> UiTestThread.Check(check_DeclarativePortalModalFlagContract)

    private func check_DeclarativePortalModalFlagContract() bool {
        let cell = DeclarativePortalCell{Options: FocusScopeOptions{Modal: true}}
        let adapter = AccessibilityTestAdapter()
        let window = Window{Root: cell, Size: LayoutSize(200, 100), AccessibilityAdapter: adapter}
        window.UpdateTree()
        cell.Open = true
        cell.RequestRebuild()
        window.UpdateTree()
        if findPortalAccessibility(adapter.Tree?.Root, "dialog")?.Modal != true {
            return false
        }
        cell.Options = FocusScopeOptions()
        cell.RequestRebuild()
        window.UpdateTree()
        return findPortalAccessibility(adapter.Tree?.Root, "dialog")?.Modal != true
    }

    @Fact
    public func AccessibilityShorthandOrderContract() -> UiTestThread.Check(check_AccessibilityShorthandOrderContract)

    private func check_AccessibilityShorthandOrderContract() bool {
        let blobs = []Blob{Container{AccessibilityName: ""}, Container{AccessibilityRole: AccessibilityRole.Auto}}
        for blob in blobs {
            let root = Reconciler{Res: Resolver{}}.Mount(Container(){blob})
            try {
                let manager = AccessibilityManager(Window{})
                manager.CaptureForDiagnostics(root)
                if AccessibilityMetadata.Value(root.Children[0]) != nil
                || manager.DiagnosticNodeFor(root.Children[0]) != nil {
                    return false
                }
            } finally {
                NodeLifecycle.DisposeTree(root)
            }
        }
        let source = Accessibility{Name: "original", Role: AccessibilityRole.Button, Expanded: true}
        let reconciler = Reconciler{Res: Resolver{}}
        let node = reconciler.Mount(
            Container{Accessibility: source, AccessibilityName: "renamed", AccessibilityRole: AccessibilityRole.Group,}
        )
        guard let declaration = AccessibilityMetadata.Value(node) else {
            return false
        }
        if declaration.Name != "renamed" || declaration.Role != AccessibilityRole.Group
        || declaration.Expanded != true || source.Name != "original" || source.Role != AccessibilityRole.Button {
            return false
        }
        reconciler.Diff(
            node,
            Container{
                AccessibilityName: "discarded",
                AccessibilityRole: AccessibilityRole.Button,
                Accessibility: Accessibility{Name: "replacement"},
            }
        )
        guard let replaced = AccessibilityMetadata.Value(node) else {
            return false
        }
        return replaced.Name == "replacement" && replaced.Role == AccessibilityRole.Auto && replaced.Expanded == nil
    }

    @Fact
    public func AccessibilityShorthandRoundTripContract() -> UiTestThread.Check(
        check_AccessibilityShorthandRoundTripContract
    )

    private func check_AccessibilityShorthandRoundTripContract() bool {
        let empty = Container{}
        if empty.AccessibilityName != "" || empty.AccessibilityRole != AccessibilityRole.Auto {
            return false
        }
        let named = Container{AccessibilityName: "named", AccessibilityRole: AccessibilityRole.Group}
        if named.AccessibilityName != "named" || named.AccessibilityRole != AccessibilityRole.Group {
            return false
        }
        let source = Accessibility{Name: "original", Role: AccessibilityRole.Button, Expanded: true}
        let cleared = Container{Accessibility: source, AccessibilityName: "", AccessibilityRole: AccessibilityRole.Auto}
        return cleared.AccessibilityName == "" && cleared.AccessibilityRole == AccessibilityRole.Auto
        &&
            cleared.Accessibility?.Expanded == true &&
            source.Name == "original" &&
            source.Role == AccessibilityRole.Button
    }

    @Fact
    public func PrimitiveAndExclusionContract() -> UiTestThread.Check(check_PrimitiveAndExclusionContract)

    private func check_PrimitiveAndExclusionContract() bool {
        let adapter = AccessibilityTestAdapter{}
        let cell = AccessibilityFixtureCell{}
        let window = Window{Root: cell, Size: LayoutSize(200, 100),}
        window.AccessibilityAdapter = adapter
        window.UpdateTree()
        guard let tree = adapter.Tree, let root = tree.Root else {
            return false
        }
        if root.Role != AccessibilityRole.Generic || root.Children.Count != 6 {
            return false
        }
        let text = root.Children[0]
        let button = root.Children[1]
        let entry = root.Children[2]
        let image = root.Children[3]
        let flattened = root.Children[4]
        let generic = root.Children[5]
        if text.Role != AccessibilityRole.Text || text.Value != "plain" || text.Name != ""
        || button.Role != AccessibilityRole.Button || button.Name != "Save" || button.Children.Count != 0
        || entry.Role != AccessibilityRole.TextInput || entry.Value != "edit" || entry.Multiline != false
        || image.Role != AccessibilityRole.Image || image.Name != "" || flattened.Value != "kept"
        || !hasAction(generic, AccessibilityAction.Increment) || !hasAction(generic, AccessibilityAction.Scroll) {
            return false
        }
        let increment = window.PerformAccessibilityAction(
            generic.Id,
            AccessibilityActionRequest(AccessibilityAction.Increment)
        )
        let scroll = window.PerformAccessibilityAction(generic.Id, AccessibilityActionRequest.Scroll(0.0, 0.0))
        return increment && scroll && cell.Actions == 2
    }

    @Fact
    public func SnapshotAndSelectionContract() -> UiTestThread.Check(check_SnapshotAndSelectionContract)

    private func check_SnapshotAndSelectionContract() bool {
        let adapter = AccessibilityTestAdapter{}
        let document = TextDocument("hello")
        let controller = TextEditorController(document)
        controller.Selection = TextSelection{
            Anchor: TextPosition{Offset: 1, Affinity: TextAffinity.Upstream},
            Active: TextPosition{Offset: 4, Affinity: TextAffinity.Downstream},
        }
        let window = Window{Root: AccessibilityEditorCell(document, controller), Size: LayoutSize(200, 100),}
        window.AccessibilityAdapter = adapter
        window.UpdateTree()
        guard let root = adapter.Tree?.Root else {
            return false
        }
        let editor = root.Role == AccessibilityRole.TextEditor ? root : root.Children[0]
        guard let snapshot = editor.TextSnapshot else {
            return false
        }
        return snapshot.Version == document.Version && snapshot.Length == 5 && editor.Value == ""
        && editor.SelectionStart == 1 && editor.SelectionLength == 3 && editor.Caret == 4
        && hasAction(editor, AccessibilityAction.Scroll)
    }

    @Fact
    public func ValidationAndRetryContract() -> UiTestThread.Check(check_ValidationAndRetryContract)

    private func check_ValidationAndRetryContract() bool {
        var rangeRejected = false
        var actionRejected = false
        try {
            Reconciler{Res: Resolver{}}.Mount(
                Text{Accessibility: Accessibility{Range: AccessibilityValue{Minimum: 3.0, Maximum: 2.0},}}
            )
        } catch (error ArgumentException) {
            rangeRejected = true
        }
        try {
            Reconciler{Res: Resolver{}}.Mount(
                Text{Accessibility: Accessibility{Actions: []AccessibilityAction{AccessibilityAction.Scroll},}}
            )
        } catch (error ArgumentException) {
            actionRejected = true
        }
        let adapter = AccessibilityTestAdapter{Failures: 2}
        let window = Window{Root: AccessibilityFixtureCell{}, Size: LayoutSize(200, 100),}
        window.AccessibilityAdapter = adapter
        window.UpdateTree()
        let firstVersion = adapter.Tree?.Version ?? -1
        window.UpdateTree()
        return rangeRejected && actionRejected && adapter.Updates == 2
        && adapter.Tree?.Version == firstVersion && window.LastAccessibilityError != nil
    }

    @Fact
    public func RetainedIdentityAndRelationshipsContract() -> UiTestThread.Check(
        check_RetainedIdentityAndRelationshipsContract
    )

    private func check_RetainedIdentityAndRelationshipsContract() bool {
        let adapter = AccessibilityTestAdapter{}
        let cell = AccessibilityEquivalentCell{}
        let window = Window{Root: cell, Size: LayoutSize(200, 100),}
        window.AccessibilityAdapter = adapter
        window.UpdateTree()
        guard let first = adapter.Tree, let node = first.Root else {
            return false
        }
        let firstVersion = first.Version
        let firstId = node.Id
        cell.Bump()
        window.UpdateTree()
        guard let retained = first.Root else {
            return false
        }
        if adapter.Updates != 1 || first.Version != firstVersion || retained.Id != firstId {
            return false
        }

        let localLabel = ElementHandle{}
        let relationAdapter = AccessibilityTestAdapter{}
        let relationWindow = Window{Root: AccessibilityRelationshipCell(localLabel), Size: LayoutSize(200, 100),}
        relationWindow.AccessibilityAdapter = relationAdapter
        relationWindow.UpdateTree()
        guard let relationRoot = relationAdapter.Tree?.Root else {
            return false
        }
        let source = relationRoot.Children[1]
        if source.Relationships.LabelledBy.Count != 1 || source.Relationships.LabelledBy[0]
        != relationRoot.Children[0].Id {
            return false
        }

        let foreignLabel = ElementHandle{}
        let otherAdapter = AccessibilityTestAdapter{}
        let otherWindow = Window{Root: AccessibilityTargetCell(foreignLabel), Size: LayoutSize(200, 100),}
        otherWindow.AccessibilityAdapter = otherAdapter
        otherWindow.UpdateTree()
        let crossAdapter = AccessibilityTestAdapter{}
        let crossWindow = Window{Root: AccessibilityExternalRelationshipCell(foreignLabel), Size: LayoutSize(200, 100),}
        crossWindow.AccessibilityAdapter = crossAdapter
        crossWindow.UpdateTree()
        guard let crossRoot = crossAdapter.Tree?.Root else {
            return false
        }
        return crossRoot.Relationships.LabelledBy.Count == 0
    }

    @Fact
    public func ReboundStorageRejectsPreviousSemanticIdentityContract() -> UiTestThread.Check(
        check_ReboundStorageRejectsPreviousSemanticIdentityContract
    )

    private func check_ReboundStorageRejectsPreviousSemanticIdentityContract() bool {
        let reconciler = Reconciler{Res: Resolver{}}
        let node = reconciler.Mount(
            Button{Width: 100, Height: 40, Accessibility: Accessibility{Name: "outgoing"}, OnClick: () -> { }}
        )
        Layout().Calculate(node, 100.0F, 40.0F)
        let manager = AccessibilityManager(Window{Root: AccessibilityFixtureCell{}})
        manager.CaptureForDiagnostics(node)
        guard let previous = manager.DiagnosticNodeFor(node) else {
            return false
        }
        if manager.NodeFor(previous.Id) != node {
            return false
        }
        AccessibilityButtonNames.Set(node, 7, "outgoing cache")
        NodeLifecycle.DisposeTree(node)
        if !node.TryBeginRebind() {
            return false
        }
        if reconciler.Diff(
            node,
            Button{Width: 100, Height: 40, Accessibility: Accessibility{Name: "incoming"}, OnClick: () -> { }}
        ) != node {
            return false
        }
        if manager.NodeFor(previous.Id) != nil || manager.DiagnosticNodeFor(node) != nil
        || AccessibilityButtonNames.Get(node, 7) != nil {
            return false
        }
        manager.CaptureForDiagnostics(node)
        guard let current = manager.DiagnosticNodeFor(node) else {
            return false
        }
        return current.Id != previous.Id && current.Name == "incoming"
        && manager.NodeFor(previous.Id) == nil && manager.NodeFor(current.Id) == node
    }

    @Fact
    public func FailedDiffPreservesPublishedTreeContract() -> UiTestThread.Check(
        check_FailedDiffPreservesPublishedTreeContract
    )

    private func check_FailedDiffPreservesPublishedTreeContract() bool {
        let adapter = AccessibilityTestAdapter{}
        let cell = AccessibilityTransactionalCell{}
        let window = Window{Root: cell, Size: LayoutSize(200, 100),}
        window.AccessibilityAdapter = adapter
        window.UpdateTree()
        guard let prior = adapter.Tree, let priorRoot = prior.Root else {
            return false
        }
        let version = prior.Version
        let id = priorRoot.Id
        cell.Fail()
        var rejected = false
        try {
            window.UpdateTree()
        } catch (error ArgumentException) {
            rejected = true
        }
        guard let retained = prior.Root else {
            return false
        }
        return rejected && adapter.Updates == 1 && prior.Version == version && retained.Id == id
        && window.LastAccessibilityError == nil
    }

    @Fact
    public func StateAndActionCapabilityContract() -> UiTestThread.Check(check_StateAndActionCapabilityContract)

    private func check_StateAndActionCapabilityContract() bool {
        let adapter = AccessibilityTestAdapter{}
        let cell = AccessibilityActionCell{}
        let window = Window{Root: cell, Size: LayoutSize(100, 40),}
        window.AccessibilityAdapter = adapter
        window.UpdateTree()
        guard let tree = adapter.Tree, let root = tree.Root else {
            return false
        }
        if root.Children.Count != 3 {
            return false
        }
        let disabled = root.Children[0]
        let entry = root.Children[1]
        let scroll = root.Children[2]
        let priorVersion = tree.Version
        if !disabled.Disabled || disabled.Actions.Count != 1 || !hasAction(disabled, AccessibilityAction.ScrollIntoView)
        || window.PerformAccessibilityAction(disabled.Id, AccessibilityActionRequest(AccessibilityAction.Increment))
        || !hasAction(entry, AccessibilityAction.SetValue)
        || !hasAction(entry, AccessibilityAction.SetSelection)
        || !hasAction(scroll, AccessibilityAction.Scroll) {
            return false
        }
        if !window.PerformAccessibilityAction(entry.Id, AccessibilityActionRequest.SetValue("next"))
        || !window.PerformAccessibilityAction(entry.Id, AccessibilityActionRequest.SetSelection(1, 2))
        || !window.PerformAccessibilityAction(scroll.Id, AccessibilityActionRequest.Scroll(0.0, 4.0)) {
            return false
        }
        window.UpdateTree(0.1)
        if tree.Version <= priorVersion || entry.Value != "next" || entry.SelectionStart != 1
        || entry.SelectionLength != 2 || entry.Caret != 3 {
            return false
        }
        cell.ReadOnly = true
        cell.RequestRebuild()
        window.UpdateTree()
        if entry.ReadOnly != true || entry.Role != AccessibilityRole.TextInput
        || hasAction(entry, AccessibilityAction.SetValue)
        || !hasAction(entry, AccessibilityAction.SetSelection)
        || window.PerformAccessibilityAction(entry.Id, AccessibilityActionRequest.SetValue("blocked")) {
            return false
        }
        cell.HideAction = true
        cell.RequestRebuild()
        window.UpdateTree()
        if window.PerformAccessibilityAction(disabled.Id, AccessibilityActionRequest(AccessibilityAction.Increment)) {
            return false
        }
        let replacement = AccessibilityTestAdapter{}
        window.AccessibilityAdapter = replacement
        window.UpdateTree()
        return replacement.Updates == 1 && replacement.Tree == tree
    }

    @Fact
    public func DeliveryDemandAndReplacementContract() -> UiTestThread.Check(check_DeliveryDemandAndReplacementContract)

    private func check_DeliveryDemandAndReplacementContract() bool {
        let adapter = AccessibilityTestAdapter{}
        let cell = AccessibilityActionCell{}
        let window = Window{Root: cell, Size: LayoutSize(100, 40),}
        window.AccessibilityAdapter = adapter
        window.UpdateTree()
        window.markFrameRendered()
        window.MarkAccessibilityDirtyForTest()
        if !window.AccessibilityHasDemandForTest() {
            return false
        }
        cell.HideAction = true
        cell.RequestRebuild()
        adapter.Failures = 1
        window.UpdateTree()
        if !window.AccessibilityHasDemandForTest() {
            return false
        }
        window.UpdateTree()
        window.markFrameRendered()
        if window.AccessibilityHasDemandForTest() || adapter.Updates != 3 {
            return false
        }

        let first = AccessibilityTestAdapter{}
        let replacement = AccessibilityTestAdapter{}
        let reentrant = Window{Root: AccessibilityFixtureCell{}, Size: LayoutSize(100, 40),}
        first.ReplacementWindow = reentrant
        first.Replacement = replacement
        reentrant.AccessibilityAdapter = first
        reentrant.UpdateTree()
        if first.Updates != 1 || replacement.Updates != 0
        || reentrant.AccessibilityAdapter != replacement {
            return false
        }
        reentrant.UpdateTree()
        return replacement.Updates == 1
    }

    @Fact
    public func DisplayAndVisibilityExclusionContract() -> UiTestThread.Check(
        check_DisplayAndVisibilityExclusionContract
    )

    private func check_DisplayAndVisibilityExclusionContract() bool {
        let adapter = AccessibilityTestAdapter{}
        let cell = AccessibilityExclusionCell{}
        let window = Window{Root: cell, Size: LayoutSize(200, 100),}
        window.AccessibilityAdapter = adapter
        window.UpdateTree()
        guard let root = adapter.Tree?.Root else {
            return false
        }
        if root.Children.Count != 1 || root.Children[0].Value != "visible" {
            return false
        }
        cell.Show()
        window.UpdateTree()
        return root.Children.Count == 3 && root.Children[0].Value == "display"
        && root.Children[1].Value == "visibility" && root.Children[2].Value == "visible"
    }

    @Fact
    public func FocusLayoutAndScrollContract() -> UiTestThread.Check(check_FocusLayoutAndScrollContract)

    private func check_FocusLayoutAndScrollContract() bool {
        let adapter = AccessibilityTestAdapter{}
        let cell = AccessibilityGeometryCell{}
        let window = Window{Root: cell, Size: LayoutSize(200, 100),}
        window.AccessibilityAdapter = adapter
        window.UpdateTree()
        guard let root = adapter.Tree?.Root else {
            return false
        }
        let entry = root.Children[0]
        let scroller = root.Children[1]
        if scroller.Children.Count != 1 {
            return false
        }
        let child = scroller.Children[0]
        let version = adapter.Tree!!.Version
        let width = root.Bounds.Width
        let childY = child.Bounds.Y
        if !window.PerformAccessibilityAction(entry.Id, AccessibilityActionRequest(AccessibilityAction.Focus)) {
            return false
        }
        window.UpdateTree()
        if !entry.Focused || !hasAction(entry, AccessibilityAction.Blur)
        || !window.PerformAccessibilityAction(entry.Id, AccessibilityActionRequest(AccessibilityAction.Blur)) {
            return false
        }
        window.UpdateTree()
        if entry.Focused || hasAction(entry, AccessibilityAction.Blur) {
            return false
        }
        cell.Widen()
        window.UpdateTree()
        if root.Bounds.Width <= width || adapter.Tree!!.Version <= version {
            return false
        }
        if !window.PerformAccessibilityAction(scroller.Id, AccessibilityActionRequest.Scroll(0.0, 48.0)) {
            return false
        }
        window.UpdateTree(1.0)
        guard let metrics = scroller.ScrollInfo, let visible = child.VisibleBounds else {
            return false
        }
        return child.Bounds.Y < childY && metrics.Y > 0.0 && metrics.MaximumY > 0.0
        && visible.Height <= metrics.ViewportHeight && metrics.TargetY == 48.0
    }

    @Fact
    public func RetiredAndInvalidRelationshipContract() -> UiTestThread.Check(
        check_RetiredAndInvalidRelationshipContract
    )

    private func check_RetiredAndInvalidRelationshipContract() bool {
        let visible = ElementHandle{}
        let hidden = ElementHandle{}
        let flattened = ElementHandle{}
        let detached = ElementHandle{}
        let adapter = AccessibilityTestAdapter{}
        let cell = AccessibilityRelationshipTargetsCell(visible, hidden, flattened, detached)
        let window = Window{Root: cell, Size: LayoutSize(200, 100),}
        window.AccessibilityAdapter = adapter
        window.UpdateTree()
        guard let root = adapter.Tree?.Root else {
            return false
        }
        if root.Children.Count != 3 {
            return false
        }
        let detachedNode = root.Children[1]
        let source = root.Children[2]
        if source.Relationships.LabelledBy.Count != 2 {
            return false
        }
        cell.Detach()
        window.UpdateTree()
        if root.Children.Count != 2 {
            return false
        }
        let updatedSource = root.Children[1]
        if updatedSource.Relationships.LabelledBy.Count != 1 || updatedSource.Relationships.LabelledBy[0]
        != root.Children[0].Id || window.PerformAccessibilityAction(
            detachedNode.Id,
            AccessibilityActionRequest(AccessibilityAction.Focus)
        ) {
            return false
        }
        let foreign = ElementHandle{}
        let foreignWindow = Window{Root: AccessibilityTargetCell(foreign), Size: LayoutSize(100, 40),}
        foreignWindow.AccessibilityAdapter = AccessibilityTestAdapter{}
        foreignWindow.UpdateTree()
        let foreignAdapter = AccessibilityTestAdapter{}
        let foreignSource = Window{Root: AccessibilityExternalRelationshipCell(foreign), Size: LayoutSize(100, 40),}
        foreignSource.AccessibilityAdapter = foreignAdapter
        foreignSource.UpdateTree()
        return foreignAdapter.Tree?.Root?.Relationships.LabelledBy.Count == 0
    }

    @Fact
    public func SyntheticRootAndPrimitiveActionContract() -> UiTestThread.Check(
        check_SyntheticRootAndPrimitiveActionContract
    )

    private func check_SyntheticRootAndPrimitiveActionContract() bool {
        let adapter = AccessibilityTestAdapter{}
        let cell = AccessibilitySyntheticRootCell{}
        let window = Window{Root: cell, Size: LayoutSize(200, 100),}
        window.AccessibilityAdapter = adapter
        window.UpdateTree()
        guard let tree = adapter.Tree, let synthetic = tree.Root else {
            return false
        }
        if synthetic.Id.Value != 0 || synthetic.Children.Count != 2 {
            return false
        }
        cell.One()
        window.UpdateTree()
        guard let single = tree.Root else {
            return false
        }
        if single.Id.Value == 0 || single.Value != "first" {
            return false
        }
        cell.None()
        window.UpdateTree()
        if tree.Root != nil {
            return false
        }
        let primitives = AccessibilityTestAdapter{}
        let primitiveWindow = Window{Root: AccessibilityPrimitiveActionCell{}, Size: LayoutSize(100, 40),}
        primitiveWindow.AccessibilityAdapter = primitives
        primitiveWindow.UpdateTree()
        guard let primitiveRoot = primitives.Tree?.Root else {
            return false
        }
        let image = primitiveWindow.Tree!!.Children[1].Rect
        return image.W == 100.0F && image.H == 21.0F && primitiveRoot.Id.Value == 0
        && hasAction(primitiveRoot.Children[0], AccessibilityAction.Activate)
        && primitiveRoot.Children[1].Name == ""
    }

    @Fact
    public func DeclaredActionFailureContract() -> UiTestThread.Check(check_DeclaredActionFailureContract)

    private func check_DeclaredActionFailureContract() bool {
        let adapter = AccessibilityTestAdapter{}
        let window = Window{Root: AccessibilityActionFailureCell{}, Size: LayoutSize(100, 40),}
        window.AccessibilityAdapter = adapter
        window.UpdateTree()
        guard let root = adapter.Tree?.Root else {
            return false
        }
        if root.Children.Count != 2 || window.PerformAccessibilityAction(
            root.Children[0].Id,
            AccessibilityActionRequest(AccessibilityAction.Select)
        ) {
            return false
        }
        var threw bool
        try {
            window.PerformAccessibilityAction(
                root.Children[1].Id,
                AccessibilityActionRequest(AccessibilityAction.Select)
            )
        } catch (error InvalidOperationException) {
            threw = true
        }
        window.UpdateTree()
        return threw && adapter.Updates == 1 && window.LastAccessibilityError == nil
    }

    @Fact
    public func AdapterDeliveryThreadContract() -> UiTestThread.Check(check_AdapterDeliveryThreadContract)

    private func check_AdapterDeliveryThreadContract() bool {
        let adapter = AccessibilityThreadAdapter{}
        let expected = Thread.CurrentThread.ManagedThreadId
        let window = Window{Root: AccessibilityFixtureCell{}, Size: LayoutSize(100, 40),}
        window.AccessibilityAdapter = adapter
        window.UpdateTree()
        return adapter.ThreadId == expected
    }

    @Fact
    public func HostExplorationAndRevealContract() -> UiTestThread.Check(check_HostExplorationAndRevealContract)

    private func check_HostExplorationAndRevealContract() bool {
        let adapter = AccessibilityTestAdapter{}
        let window = Window{
            Root: AccessibilityHostCell{},
            Size: LayoutSize(float64(100) / 2.0, float64(100) / 2.0),
            UiScale: 2.0F
        }
        window.AccessibilityAdapter = adapter
        window.UpdateTree()
        guard let root = adapter.Tree?.Root else {
            return false
        }
        let password = root.Children[0]
        let scroller = root.Children[1]
        let visible = scroller.Children[0]
        let offscreen = scroller.Children[1]
        if !password.IsPassword || password.Value.Contains("secret") || visible.IsPassword
        || offscreen.VisibleBounds != nil || !visible.Disabled || scroller.Role != AccessibilityRole.Generic
        || !hasAction(scroller, AccessibilityAction.Scroll) {
            return false
        }
        guard let bounds = visible.VisibleBounds else {
            return false
        }
        guard let hit = window.AccessibilityHitTest(
            bounds.X + bounds.Width / 2.0,
            bounds.Y + bounds.Height / 2.0
        ) else {
            return false
        }
        if hit != visible.Id || window.AccessibilityHitTest(80.0, 80.0) != nil {
            return false
        }
        if !window.PerformAccessibilityAction(
            offscreen.Id,
            AccessibilityActionRequest(AccessibilityAction.ScrollIntoView)
        ) {
            return false
        }
        window.UpdateTree(1.0)
        return offscreen.VisibleBounds != nil && !offscreen.Focused && scroller.ScrollInfo?.Y > 0.0
    }

    @Fact
    public func HostClipAndTransformContract() -> UiTestThread.Check(check_HostClipAndTransformContract)

    private func check_HostClipAndTransformContract() bool {
        let adapter = AccessibilityTestAdapter{}
        let window = Window{Root: AccessibilityClipCell{}, Size: LayoutSize(200, 100),}
        window.AccessibilityAdapter = adapter
        window.UpdateTree()
        guard let root = adapter.Tree?.Root else {
            return false
        }
        let child = root.Children[0]
        guard let bounds = child.VisibleBounds else {
            return false
        }
        guard let inside = window.AccessibilityHitTest(60.0, 10.0), let outside = window.AccessibilityHitTest(
            110.0,
            10.0
        ) else {
            return false
        }
        return child.Bounds.X == 40.0 && bounds.X == 40.0 && bounds.Width == 50.0
        && inside == child.Id && outside == root.Id
    }

    @Fact
    public func KeyedMoveOrderContract() -> UiTestThread.Check(check_KeyedMoveOrderContract)

    private func check_KeyedMoveOrderContract() bool {
        let adapter = AccessibilityTestAdapter{}
        let cell = AccessibilityKeyedOrderCell{}
        let window = Window{Root: cell, Size: LayoutSize(100, 100),}
        window.AccessibilityAdapter = adapter
        for order in[]string{"abc", "bca", "abc", "bac"} {
            cell.Order = order
            cell.RequestRebuild()
            window.UpdateTree()
            guard let root = adapter.Tree?.Root, let hit = window.AccessibilityHitTest(10.0, 10.0) else {
                return false
            }
            var names = ""
            for child in root.Children {
                names += child.Name
            }
            if names != order || hit != root.Children[2].Id {
                return false
            }
        }
        return true
    }
}

internal class AccessibilityKeyedOrderCell : Cell {
    internal var Order string = ""

    protected override func Build() Blob {
        let root = Container{Width: 100, Height: 100, Accessibility: Accessibility{Role: AccessibilityRole.Group}}
        root.Add(Container{Width: 1, Height: 1})
        for key in Order {
            root.Add(
                Container{
                    Key: key.ToString(),
                    Position: PositionType.Absolute,
                    Width: 40,
                    Height: 40,
                    Accessibility: Accessibility{Role: AccessibilityRole.Generic, Name: key.ToString()}
                }
            )
        }
        return root
    }
}

internal class AccessibilityTestAdapter : AccessibilityAdapter {
    internal var Tree AccessibilityTree?
    internal var Updates int32
    internal var Failures int32
    internal var ReplacementWindow Window?
    internal var Replacement AccessibilityAdapter?

    public func Update(tree AccessibilityTree) {
        Tree = tree
        Updates++
        if let window = ReplacementWindow {
            ReplacementWindow = nil
            window.AccessibilityAdapter = Replacement
        }
        if Failures > 0 {
            Failures--
            throw InvalidOperationException("Synthetic accessibility delivery failure")
        }
    }
}

internal class AccessibilityThreadAdapter : AccessibilityAdapter {
    internal var ThreadId int32 = -1

    public func Update(tree AccessibilityTree) {
        ThreadId = Thread.CurrentThread.ManagedThreadId
    }
}

internal class AccessibilityFixtureCell : Cell {
    internal var Actions int32

    protected override func Build() Blob -> Container(){
        Text{Content: "plain"},
        Button(){Text{Content: "Save"}},
        TextEntry{Value: "edit"},
        Image{},
        Image{Accessibility: Accessibility{Role: AccessibilityRole.None}},
        Container(){.Accessibility: Accessibility{Role: AccessibilityRole.None}, Text{Content: "kept"}},
        Container(){.Accessibility: Accessibility{Hidden: true}, Text{Content: "hidden"}},
        Container{
            Accessibility: Accessibility{
                Role: AccessibilityRole.Generic,
                Actions: []AccessibilityAction{AccessibilityAction.Increment, AccessibilityAction.Scroll},
                OnAction: func (request AccessibilityActionRequest) bool {
                    Actions++
                    return request.Action == AccessibilityAction.Increment ||
                        request.Action == AccessibilityAction.Scroll
                },
            }
        }
    }
}

internal class AccessibilityEditorCell(document TextDocument, controller TextEditorController) : Cell {
    protected override func Build() Blob -> TextEditor{Controller: controller}
}

internal class AccessibilityEquivalentCell : Cell {
    internal var Revision int32

    init() { }

    func Bump() {
        Revision++
        Rebuild()
    }

    protected override func Build() Blob {
        let revision = Revision
        return Text{
            Content: revision >= 0 ? "same" : "unreachable",
            Accessibility: Accessibility{Role: AccessibilityRole.Text, Name: "same",}
        }
    }
}

internal class AccessibilityRelationshipCell(label ElementHandle) : Cell {
    protected override func Build() Blob -> Container(){
        Text{Handle: label, Content: "label"},
        Container{
            Accessibility: Accessibility{
                Role: AccessibilityRole.Generic,
                Relationships: AccessibilityRelationships{LabelledBy: []ElementHandle{label}},
            }
        }
    }
}

internal class AccessibilityTargetCell(label ElementHandle) : Cell {
    protected override func Build() Blob -> Text{Handle: label, Content: "other"}
}

internal class AccessibilityExternalRelationshipCell(label ElementHandle) : Cell {
    protected override func Build() Blob -> Container{
        Accessibility: Accessibility{
            Role: AccessibilityRole.Generic,
            Relationships: AccessibilityRelationships{LabelledBy: []ElementHandle{label}},
        }
    }
}

internal class AccessibilityTransactionalCell : Cell {
    internal var Invalid bool

    init() { }

    func Fail() {
        Invalid = true
        Rebuild()
    }

    protected override func Build() Blob -> Text{
        Content: "stable",
        Accessibility: Invalid ? Accessibility{Range: AccessibilityValue{Minimum: 3.0, Maximum: 2.0},} : Accessibility{
            Name: "stable"
        }
    }
}

internal class AccessibilityActionCell : Cell {
    internal var HideAction bool
    internal var ReadOnly bool

    init() { }

    protected override func Build() Blob -> Container(){
        Container(){
            .Disabled: true,
            .Accessibility: Accessibility{Role: AccessibilityRole.None},
            Container{
                Accessibility: Accessibility{
                    Role: AccessibilityRole.Generic,
                    Hidden: HideAction,
                    Actions: []AccessibilityAction{AccessibilityAction.Increment},
                    OnAction: func (request AccessibilityActionRequest) bool {
                        return true
                    },
                }
            }
        },
        TextEntry{Value: "start", ReadOnly: ReadOnly, Accessibility: Accessibility{ReadOnly: false}},
        Container(){
            .Accessibility: Accessibility{Role: AccessibilityRole.Generic},
            .Height: 8,
            .OverflowY: Overflow.Scroll,
            Text{Content: "scroll content"}
        }
    }
}

internal class AccessibilityExclusionCell : Cell {
    private var visible bool

    init() { }

    func Show() {
        visible = true
        Rebuild()
    }

    protected override func Build() Blob -> Container(){
        .Accessibility: Accessibility{Role: AccessibilityRole.Generic},
        Text{Content: "display", Display: visible ? Display.Flex : Display.None},
        Text{Content: "visibility", Visibility: visible ? Visibility.Visible : Visibility.Hidden},
        Text{Content: "visible"}
    }
}

internal class AccessibilityGeometryCell : Cell {
    private var wide bool

    init() { }

    func Widen() {
        wide = true
        Rebuild()
    }

    protected override func Build() Blob -> Container(){
        .Width: wide ? 160.0 : 80.0,
        .Accessibility: Accessibility{Role: AccessibilityRole.Generic,},
        TextEntry{Value: "entry"},
        Container(){
            .Height: 12.0,
            .OverflowY: Overflow.Scroll,
            .Accessibility: Accessibility{Role: AccessibilityRole.Generic,},
            Container{Height: 100.0, Accessibility: Accessibility{Role: AccessibilityRole.Generic}}
        }
    }
}

internal class AccessibilityHostCell : Cell {
    protected override func Build() Blob -> Container(){
        .Width: 50.0,
        .Accessibility: Accessibility{Role: AccessibilityRole.Group},
        TextEntry{Value: "secret", Password: true, Height: 10.0, FlexShrink: 0.0},
        Container(){
            .Height: 20.0,
            .FlexShrink: 0.0,
            .OverflowY: Overflow.Scroll,
            Container{
                Height: 40.0,
                FlexShrink: 0.0,
                Disabled: true,
                HitTestSelf: false,
                Accessibility: Accessibility{Role: AccessibilityRole.ListItem},
            },
            Container{
                Height: 20.0,
                FlexShrink: 0.0,
                Disabled: true,
                Accessibility: Accessibility{Role: AccessibilityRole.ListItem},
            },
        },
    }
}

internal class AccessibilityClipCell : Cell {
    protected override func Build() Blob -> Container(){
        .Accessibility: Accessibility{Role: AccessibilityRole.Group},
        Container(){
            .Width: 100.0,
            .Height: 40.0,
            .Transform: Transform{TranslateX: 40},
            .TransformOriginX: Length.Percent(0),
            .TransformOriginY: Length.Percent(0),
            .ClipPath: leftHalf(),
            Container{
                Width: 100.0,
                Height: 40.0,
                Disabled: true,
                HitTestSelf: false,
                Accessibility: Accessibility{Role: AccessibilityRole.Generic},
            },
        },
    }
}

internal class AccessibilityRelationshipTargetsCell : Cell {
    private let visible ElementHandle
    private let hidden ElementHandle
    private let flattened ElementHandle
    private let detached ElementHandle
    private var attached bool

    init(visible ElementHandle, hidden ElementHandle, flattened ElementHandle, detached ElementHandle) {
        this.visible = visible
        this.hidden = hidden
        this.flattened = flattened
        this.detached = detached
        attached = true
    }

    func Detach() {
        attached = false
        Rebuild()
    }

    protected override func Build() Blob {
        let root = Container{Accessibility: Accessibility{Role: AccessibilityRole.Generic}}
        root.Children.Add(Text{Handle: visible, Content: "visible"})
        root.Children.Add(Text{Handle: hidden, Content: "hidden", Accessibility: Accessibility{Hidden: true}})
        root.Children.Add(Image{Accessibility: Accessibility{Role: AccessibilityRole.None}, Handle: flattened})
        if attached {
            root.Children.Add(Text{Handle: detached, Content: "detached", Focusable: true})
        }
        root.Children.Add(
            Container{
                Accessibility: Accessibility{
                    Role: AccessibilityRole.Generic,
                    Relationships: AccessibilityRelationships{
                        LabelledBy: []ElementHandle{visible, hidden, flattened, detached,}
                    },
                }
            }
        )
        return root
    }
}

internal class AccessibilitySyntheticRootCell : Cell {
    private var stage int32

    init() { }

    func One() {
        stage = 1
        Rebuild()
    }

    func None() {
        stage = 2
        Rebuild()
    }

    protected override func Build() Blob {
        let root = Container{Accessibility: Accessibility{Role: AccessibilityRole.None}}
        if stage != 2 {
            root.Children.Add(Text{Content: "first"})
        }
        if stage == 0 {
            root.Children.Add(Text{Content: "second"})
        }
        return root
    }
}

internal class AccessibilityPrimitiveActionCell : Cell, IDisposable {
    private let image ImageSource = ImageSource(1, 1, [4]uint8)
    public func Dispose() {
        image.Dispose()
    }

    protected override func Build() Blob -> Container(){
        .Accessibility: Accessibility{Role: AccessibilityRole.None},
        Button(){Text{Content: "Run"}},
        Image{Source: image}
    }
}

internal class AccessibilityActionFailureCell : Cell {
    protected override func Build() Blob -> Container(){
        .Accessibility: Accessibility{Role: AccessibilityRole.None},
        Container{
            Accessibility: Accessibility{
                Role: AccessibilityRole.Generic,
                Actions: []AccessibilityAction{AccessibilityAction.Select},
                OnAction: func (request AccessibilityActionRequest) bool {
                    return false
                },
            }
        },
        Container{
            Accessibility: Accessibility{
                Role: AccessibilityRole.Generic,
                Actions: []AccessibilityAction{AccessibilityAction.Select},
                OnAction: func (request AccessibilityActionRequest) bool {
                    throw InvalidOperationException("Synthetic declared accessibility action failure")
                },
            }
        }
    }
}

private func hasAction(node AccessibilityNode, action AccessibilityAction) bool {
    for value in node.Actions {
        if value == action {
            return true
        }
    }
    return false
}
