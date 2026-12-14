package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import Xunit

public class TreeFixtures {
    @Fact
    public func TextRangeStylesFreezeAtHandOffContract() -> UiTestThread.Check(
        check_TextRangeStylesFreezeAtHandOffContract
    )

    private func check_TextRangeStylesFreezeAtHandOffContract() bool {
        for spans in[]bool{false, true} {
            let style = Style{Color: Color.Black}
            let text = spans ? Text(TextSpan("text", style))
            : Text{Content: "text", StyleRanges: []TextStyleRange{TextStyleRange(TextRange(0, 4), style)}}
            let node = Reconciler{Res: Resolver{}}.Mount(text)
            try {
                try {
                    style.Color = Color.White
                } catch (error InvalidOperationException) {
                    if !error.Message.Contains("Text") {
                        return false
                    }
                    continue
                }
                return false
            } finally {
                NodeLifecycle.DisposeTree(node)
            }
        }
        let source = Style{Color: Color.Black}
        let fragment = RichTextFragment("text", []TextStyleRange{TextStyleRange("style", TextRange(0, 4), source)})
        source.Width = 10
        let copy = fragment.Styles[0].Style
        let node = Reconciler{Res: Resolver{}}.Mount(Text(TextSpan(fragment.Text, copy)))
        try {
            source.Color = Color.White
            try {
                copy.Color = Color.White
            } catch (_ InvalidOperationException) {
                return true
            }
            return false
        } finally {
            NodeLifecycle.DisposeTree(node)
        }
    }

    @Fact
    public func FrozenChildrenCanInitializeMutableContainersContract() -> UiTestThread.Check(
        check_FrozenChildrenCanInitializeMutableContainersContract
    )

    private func check_FrozenChildrenCanInitializeMutableContainersContract() bool {
        for empty in[]bool{false, true} {
            let children = List[Blob]()
            if !empty {
                children.Add(Text("before"))
            }
            let declaration = Container{Children: children}
            let node = Reconciler{Res: Resolver{}}.Mount(declaration)
            try {
                if !declaration.Children.IsReadOnly {
                    return false
                }
                let copy = Container{Children: declaration.Children}
                copy.Add(Text("after"))
                if copy.Children.Count != children.Count + 1 || declaration.Children.Count != children.Count {
                    return false
                }
            } finally {
                NodeLifecycle.DisposeTree(node)
            }
        }
        return true
    }

    @Fact
    public func SizedReadEntryFailureRestoresContextContract() -> UiTestThread.Check(
        check_SizedReadEntryFailureRestoresContextContract
    )

    private func check_SizedReadEntryFailureRestoresContextContract() bool {
        let owner = SizedRootFixture(() -> Text("owner"))
        let previous = ContextEnvironment.Enter(ContextEnvironment{CallbackCell: owner})
        try {
            return Text("after").CallbackOwner == owner
        } finally {
            ContextEnvironment.Current = previous
        }
    }

    @Fact
    public func BuildReturnFreezesBeforeNestedCellContract() -> UiTestThread.Check(
        check_BuildReturnFreezesBeforeNestedCellContract
    )

    private func check_BuildReturnFreezesBeforeNestedCellContract() bool {
        let cell = FreezeBuildReturnCell()
        let node = Reconciler{Res: Resolver{}}.MountRoot(cell)
        try {
            return cell.Rejected && cell.Declaration?.Key == nil
        } finally {
            NodeLifecycle.DisposeTree(node)
        }
    }

    @Fact
    public func InputOptionsFreezeAtHandOffContract() -> UiTestThread.Check(check_InputOptionsFreezeAtHandOffContract)

    private func check_InputOptionsFreezeAtHandOffContract() bool {
        let hints = []string{"before"}
        let options = TextInputOptions{AutofillHints: hints}
        let node = Reconciler{Res: Resolver{}}.Mount(TextEntry{InputOptions: options})
        try {
            hints[0] = "after"
            return options.AutofillHints.Count == 1 && options.AutofillHints[0] == "before"
        } finally {
            NodeLifecycle.DisposeTree(node)
        }
    }

    @Fact
    public func ScrollbarDeclarationsFreezeAtHandOffContract() -> UiTestThread.Check(
        check_ScrollbarDeclarationsFreezeAtHandOffContract
    )

    private func check_ScrollbarDeclarationsFreezeAtHandOffContract() bool {
        let scrollbar = Scrollbar{Thickness: 6, ThumbColor: Color.Black}
        let node = Reconciler{Res: Resolver{}}.Mount(Container{ScrollbarY: scrollbar})
        try {
            let changes = []Action{
                () -> {
                    scrollbar.Thickness = 8
                },
                () -> {
                    scrollbar.ThumbColor = Color.White
                },
                () -> {
                    scrollbar.Visibility = ScrollbarVisibility.Always
                }
            }
            for change in changes {
                var rejected = false
                try {
                    change()
                } catch (error InvalidOperationException) {
                    rejected = error.Message.Contains("modified after it was returned to Goo")
                }
                if !rejected {
                    return false
                }
            }
            return true
        } finally {
            NodeLifecycle.DisposeTree(node)
        }
    }

    @Fact
    public func VectorStrokeFreezeAtHandOffContract() -> UiTestThread.Check(check_VectorStrokeFreezeAtHandOffContract)

    private func check_VectorStrokeFreezeAtHandOffContract() bool {
        for kind in 0 ... 3 {
            let stroke = Stroke(Color.Black, 1)
            var node Node?
            if kind == 0 {
                node = Reconciler{Res: Resolver{}}.Mount(Shape{Stroke: stroke})
            } else if kind == 1 {
                let vector = VectorNode(VectorPath.Empty, VectorNodeStyle{Stroke: stroke})
            } else {
                let vector = VectorNode(VectorPath.Empty, VectorNodeStyle{Stroke: stroke}, []VectorNode{})
            }
            try {
                if stroke.Width != 1.0 || stroke.Cap != StrokeCap.Butt || stroke.Join != StrokeJoin.Miter
                || stroke.MiterLimit != 4.0 || stroke.Dashes != nil || stroke.VectorEffect != VectorEffect.None {
                    return false
                }
            } finally {
                if let node = node {
                    NodeLifecycle.DisposeTree(node)
                }
            }
        }
        return true
    }

    @Fact
    public func RetainedImageBranchesFreezeAtHandOffContract() -> UiTestThread.Check(
        check_RetainedImageBranchesFreezeAtHandOffContract
    )

    private func check_RetainedImageBranchesFreezeAtHandOffContract() bool {
        let placeholder = Text("pending")
        let fallback = Text("failed")
        let image = Image{Placeholder: Container(){placeholder}, Fallback: Container(){fallback}}
        let node = Reconciler{Res: Resolver{}}.Mount(image)
        try {
            for content in[]Text{placeholder, fallback} {
                var rejected = false
                try {
                    content.Content = "changed"
                } catch (error InvalidOperationException) {
                    rejected = error.Message.Contains("Text") && error.Message.Contains(
                        "modified after it was returned to Goo"
                    )
                }
                if !rejected {
                    return false
                }
            }
            return true
        } finally {
            NodeLifecycle.DisposeTree(node)
        }
    }

    @Fact
    public func OverlayDeclarationsFreezeAtHandOffContract() -> UiTestThread.Check(
        check_OverlayDeclarationsFreezeAtHandOffContract
    )

    private func check_OverlayDeclarationsFreezeAtHandOffContract() bool {
        let scopeOptions = FocusScopeOptions{}
        let portal = Portal{FocusScope: scopeOptions, Text("content")}
        let node = Reconciler{Res: Resolver{}}.Mount(portal)
        try {
            let changes = []Action{
                () -> {
                    portal.Scrim = Color.Black
                },
                () -> {
                    portal.FocusScope = nil
                },
                () -> portal.Add(Text("extra"))
            }
            for change in changes {
                var rejected = false
                try {
                    change()
                } catch (error InvalidOperationException) {
                    rejected = error.Message.Contains("Portal") && error.Message.Contains(
                        "modified after it was returned to Goo"
                    )
                }
                if !rejected {
                    return false
                }
            }
            return true
        } finally {
            NodeLifecycle.DisposeTree(node)
        }
    }

    @Fact
    public func BlobAssignmentAfterHandOffContract() -> UiTestThread.Check(check_BlobAssignmentAfterHandOffContract)

    private func check_BlobAssignmentAfterHandOffContract() bool {
        let blob = Text("before")
        let node = Reconciler{Res: Resolver{}}.Mount(blob)
        try {
            try {
                blob.Content = "after"
            } catch (error InvalidOperationException) {
                return error.Message.Contains("Text") && error.Message.Contains("modified after it was returned to Goo")
                && node.Content == "before"
            }
            return false
        } finally {
            NodeLifecycle.DisposeTree(node)
        }
    }

    @Fact
    public func AccessibilityAssignmentAfterHandOffContract() -> UiTestThread.Check(
        check_AccessibilityAssignmentAfterHandOffContract
    )

    private func check_AccessibilityAssignmentAfterHandOffContract() bool {
        let declaration = Accessibility{
            Name: "before",
            Range: AccessibilityValue{Now: 1},
            Relationships: AccessibilityRelationships{}
        }
        let blob = Container{Accessibility: declaration}
        let node = Reconciler{Res: Resolver{}}.Mount(blob)
        try {
            let changes = []Action{
                () -> {
                    declaration.Name = "after"
                },
                () -> {
                    declaration.Range = AccessibilityValue{Now: 2}
                },
                () -> {
                    declaration.Relationships!!.ActiveDescendant = ElementHandle()
                }
            }
            for change in changes {
                var rejected = false
                try {
                    change()
                } catch (error InvalidOperationException) {
                    rejected = error.Message.Contains("Container") && error.Message.Contains(
                        "modified after it was returned to Goo"
                    )
                }
                if !rejected {
                    return false
                }
            }
            return declaration.Name == "before" && declaration.Range!!.Now == 1
        } finally {
            NodeLifecycle.DisposeTree(node)
        }
    }

    @Fact
    public func ChildrenMutationAfterHandOffContract() -> UiTestThread.Check(check_ChildrenMutationAfterHandOffContract)

    private func check_ChildrenMutationAfterHandOffContract() bool {
        let blob = Container(){Text("before")}
        let node = Reconciler{Res: Resolver{}}.Mount(blob)
        try {
            let changes = []Action{
                () -> blob.Add(Text("after")),
                () -> blob.Children.Add(Text("after")),
                () -> blob.Children.Clear(),
                () -> blob.Children.RemoveAt(0),
                () -> blob.Children.Insert(0, Text("after")),
                () -> {
                    blob.Children[0] = Text("after")
                }
            }
            for change in changes {
                var rejected = false
                try {
                    change()
                } catch (error InvalidOperationException) {
                    rejected = error.Message.Contains("Container") && error.Message.Contains(
                        "modified after it was returned to Goo"
                    )
                }
                if !rejected {
                    return false
                }
            }
            return node.Children.Count == 1 && node.Children[0].Content == "before"
        } finally {
            NodeLifecycle.DisposeTree(node)
        }
    }

    @Fact
    public func ChildrenConstructionBeforeHandOffContract() -> UiTestThread.Check(
        check_ChildrenConstructionBeforeHandOffContract
    )

    private func check_ChildrenConstructionBeforeHandOffContract() bool {
        let blob = Row(){Text("brace")}
        blob.Add(Text("add"))
        blob.Children.Add(Text("list"))
        let node = Reconciler{Res: Resolver{}}.Mount(blob)
        try {
            return node.Children.Count == 3 && node.Children[0].Content == "brace"
            && node.Children[1].Content == "add" && node.Children[2].Content == "list"
        } finally {
            NodeLifecycle.DisposeTree(node)
        }
    }

    @Fact
    public func SharedChildrenCopiedAtHandOffContract() -> UiTestThread.Check(
        check_SharedChildrenCopiedAtHandOffContract
    )

    private func check_SharedChildrenCopiedAtHandOffContract() bool {
        for kind in 0 ... 4 {
            let children = List[Blob](){Text("before")}
            let blob Blob = switch kind {
                case 0: Container{Children: children}
                case 1: Row{Children: children}
                case 2: Column{Children: children}
                case _: Button{Children: children}
            }
            let reconciler = Reconciler{Res: Resolver{}}
            let node = reconciler.Mount(blob)
            try {
                children[0] = Text("after")
                children.Add(Text("extra"))
                reconciler.Diff(node, blob)
                if node.Children.Count != 1 || node.Children[0].Content != "before" {
                    return false
                }
            } finally {
                NodeLifecycle.DisposeTree(node)
            }
        }
        let owner = Container(){Text("before")}
        let blob = Container{Children: owner.Children}
        let reconciler = Reconciler{Res: Resolver{}}
        let node = reconciler.Mount(blob)
        try {
            owner.Add(Text("after"))
            reconciler.Diff(node, blob)
            return node.Children.Count == 1 && node.Children[0].Content == "before"
        } finally {
            NodeLifecycle.DisposeTree(node)
        }
    }

    @Fact
    public func EachFrozenKeylessBlobContract() -> UiTestThread.Check(check_EachFrozenKeylessBlobContract)

    private func check_EachFrozenKeylessBlobContract() bool {
        let blob = Text("frozen")
        let reconciler = Reconciler{Res: Resolver{}}
        let node = reconciler.Mount(blob)
        var list Node?
        try {
            list = reconciler.Mount(Container(){Text{Key: "key", Content: blob.Content}})
            return blob.Key == nil && list.Children.Count == 1
            && list.Children[0].Key == "key" && list.Children[0].Content == "frozen"
        } finally {
            if let root = list {
                NodeLifecycle.DisposeTree(root)
            }
            NodeLifecycle.DisposeTree(node)
        }
    }

    @Fact
    public func SizedStateAndContextContract() -> UiTestThread.Check(check_SizedStateAndContextContract)

    private func check_SizedStateAndContextContract() bool {
        SizedFixtureProbe.OwnerBuilds = 0
        SizedFixtureProbe.ContentBuilds = 0
        let cell = SizedStateFixtureCell()
        let window = Window{Root: cell, Size: LayoutSize(200, 100)}
        SizedFixtureProbe.Context.Set(window, 10)
        try {
            window.UpdateTree()
            let root = window.Tree!!
            let content = root.Children[1]
            cell.Store.Value = 1
            window.UpdateTree()
            if content.Children[0].Content != "1:10" {
                return false
            }
            SizedFixtureProbe.Context.Set(window, 11)
            window.UpdateTree()
            if content.Children[0].Content != "1:11" {
                return false
            }
            cell.Store.UseOther = true
            window.UpdateTree()
            let builds = SizedFixtureProbe.ContentBuilds
            cell.Store.Value = 2
            window.UpdateTree()
            if SizedFixtureProbe.ContentBuilds != builds {
                return false
            }
            cell.Store.Other = 7
            window.UpdateTree()
            return SizedFixtureProbe.ContentBuilds == builds + 1 && content.Children[0].Content == "7:11"
        } finally {
            window.Close()
        }
    }

    @Fact
    public func SizedCallbackOwnershipAndVerificationContract() -> UiTestThread.Check(
        check_SizedCallbackOwnershipAndVerificationContract
    )

    private func check_SizedCallbackOwnershipAndVerificationContract() bool {
        SizedFixtureProbe.Mode = 0
        SizedFixtureProbe.Inside = 0
        SizedFixtureProbe.Outside = 0
        let cell = SizedVerificationFixtureCell()
        let window = Window{Root: cell, Size: LayoutSize(200, 100)}
        try {
            window.UpdateTree()
            PlatformInput.For(window).PointerMove(0, PointerDevice.Mouse, 10, 30, KeyModifiers.None, 0)
            window.UpdateTree()
            let content = window.Tree!!.Children[1]
            if content.Children[0].Content != "1:0" {
                return false
            }
            SizedFixtureProbe.Mode = 1
            PlatformInput.For(window).PointerMove(0, PointerDevice.Mouse, 11, 30, KeyModifiers.None, 0)
            window.UpdateTree()
            return content.Children[0].Content == "1:1" && !cell.IsDirty()
        } finally {
            window.Close()
        }
    }

    @Fact
    public func SizedFailedBuildRetainsSubscriptionsContract() -> UiTestThread.Check(
        check_SizedFailedBuildRetainsSubscriptionsContract
    )

    private func check_SizedFailedBuildRetainsSubscriptionsContract() bool {
        let previousFailure = SizedFixtureProbe.Fail
        SizedFixtureProbe.Fail = false
        let cell = SizedStateFixtureCell()
        let window = Window{Root: cell, Size: LayoutSize(200, 100)}
        SizedFixtureProbe.Context.Set(window, 0)
        try {
            window.UpdateTree()
            SizedFixtureProbe.Fail = true
            cell.RequestRebuild()
            var failed = false
            try {
                window.UpdateTree()
            } catch (error InvalidOperationException) {
                failed = error.Message == "Sized fixture failure."
            }
            if !failed || StateReadScope.Current != nil {
                return false
            }
            cell.Store.Value = 2
            SizedFixtureProbe.Fail = false
            window.UpdateTree()
            return window.Tree!!.Children[1].Children[0].Content == "2:0"
        } finally {
            SizedFixtureProbe.Fail = previousFailure
            window.Close()
        }
    }

    @Fact
    public func EachAssignsDataKeysContract() -> UiTestThread.Check(check_EachAssignsDataKeysContract)

    private func check_EachAssignsDataKeysContract() bool {
        let items = []string{"a", "b"}
        let children = List[Blob]()
        for item in items {
            children.Add(Text{Key: item, Content: item})
        }
        let rec = Reconciler{Res: Resolver{}}
        let root = rec.Mount(Container{Children: children})
        try {
            return root.Children.Count == 2 && root.Children[0].Key == "a" && root.Children[1].Key == "b"
            && root.Children[0].Content == "a" && root.Children[1].Content == "b"
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func EachPreservesExplicitKeysContract() -> UiTestThread.Check(check_EachPreservesExplicitKeysContract)

    private func check_EachPreservesExplicitKeysContract() bool {
        let children = List[Blob]()
        for item in[]string{"a", "b"} {
            children.Add(Text{Key: "explicit-" + item, Content: item})
        }
        return children.Count == 2 && children[0].Key == "explicit-a" && children[1].Key == "explicit-b"
    }

    @Fact
    public func EachReorderRetainsIdentityContract() -> UiTestThread.Check(check_EachReorderRetainsIdentityContract)

    private func check_EachReorderRetainsIdentityContract() bool {
        let rec = Reconciler{Res: Resolver{}}
        let first = List[Blob]()
        for item in[]string{"a", "b"} {
            first.Add(Cell.Mount[string, TreeKeyedCell](item, item))
        }
        let root = rec.Mount(Container{Children: first})
        try {
            let a = root.Children[0]
            let b = root.Children[1]
            guard let cell = a.Fiber as TreeKeyedCell else {
                return false
            }
            cell.Value = "kept"
            cell.RequestRebuild()
            let reordered = List[Blob]()
            for item in[]string{"b", "a"} {
                reordered.Add(Cell.Mount[string, TreeKeyedCell](item, item))
            }
            rec.Diff(root, Container{Children: reordered})
            return root.Children[0] == b && root.Children[1] == a && a.Fiber == cell && a.Content == "a:kept"
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    public func EmptyChildrenPreserveStyleRetryRootContract() -> UiTestThread.Check(
        check_EmptyChildrenPreserveStyleRetryRootContract
    )

    private func check_EmptyChildrenPreserveStyleRetryRootContract() bool {
        let rec = Reconciler{Res: Resolver{}}
        let node = rec.Mount(Container{})
        try {
            rec.FlushStyles()
            if node.StylePendingSelf {
                return false
            }
            rec.diffChildren(node, []Blob{})
            rec.DiscardStyles()
            return node.StylePendingSelf
        } finally {
            NodeLifecycle.DisposeTree(node)
        }
    }

    @Fact
    public func NodeMountLifetimeContract() -> UiTestThread.Check(check_NodeMountLifetimeContract)

    private func check_NodeMountLifetimeContract() bool {
        let rec = Reconciler{Res: Resolver{}}
        let node = rec.Mount(Text{Content: "old"})
        let original = NodeMount(node)
        let same = NodeMount(node)
        let empty = NodeMount(nil)
        let identities = HashSet[NodeMount]()
        if node.MountGeneration != 1uL || original.Current != node || original.Captured != node
        || !original.Equals(same) || original.GetHashCode() != same.GetHashCode()
        || !empty.Equals(NodeMount{}) || empty.Current != nil || empty.Captured != nil
        || !identities.Add(original) || identities.Add(same) {
            return false
        }
        try {
            node.TryBeginRebind()
            return false
        } catch (_ InvalidOperationException) { }
        NodeLifecycle.DisposeTree(node)
        if original.Current != nil || original.Captured != node || node.MountGeneration != 1uL {
            return false
        }
        if !node.TryBeginRebind() {
            return false
        }
        let rebound = rec.Diff(node, Text{Content: "new"})
        let current = NodeMount(rebound)
        return Object.ReferenceEquals(node, rebound) && node.MountGeneration == 2uL
        && original.Current == nil && original.Captured == nil && current.Current == node
        && !original.Equals(current) && identities.Add(current) && rebound.Content == "new"
    }

    @Fact
    public func TreeDepthLimitContract() -> UiTestThread.Check(check_TreeDepthLimitContract)

    private func check_TreeDepthLimitContract() bool {
        let message = "Node tree depth exceeds the limit of " + Reconciler.MaximumTreeDepth.ToString() + "."
        var blob Blob = Text{}
        for i in 0 ... Reconciler.MaximumTreeDepth {
            blob = Container(){blob}
        }
        let rec = Reconciler{Res: Resolver{}}
        try {
            rec.Mount(blob)
            return false
        } catch (error InvalidOperationException) {
            if error.Message != message {
                return false
            }
        }
        guard let container = blob as Container else {
            return false
        }
        let root = rec.Mount(container.Children[0])
        rec.Diff(root, container.Children[0])
        try {
            rec.Diff(root, blob)
            return false
        } catch (error InvalidOperationException) {
            if error.Message != message {
                return false
            }
        }
        var leaf = root
        while leaf.Children.Count > 0 {
            leaf = leaf.Children[0]
        }
        try {
            rec.Diff(leaf, Container(){Text{}})
            return false
        } catch (error InvalidOperationException) {
            if error.Message != message {
                return false
            }
        }
        try {
            rec.Mount(Text{}, leaf)
            return false
        } catch (error InvalidOperationException) {
            if error.Message != message {
                return false
            }
        }
        try {
            rec.MountRoot(TreeDepthCell{Depth: Reconciler.MaximumTreeDepth})
            return false
        } catch (error InvalidOperationException) {
            if error.Message != message {
                return false
            }
        }
        NodeLifecycle.DisposeTree(root)
        return rec.Mount(Text{Content: "recovered"}).Content == "recovered"
    }

    @Fact
    public func KeyedReconciliationContract() -> UiTestThread.Check(check_KeyedReconciliationContract)

    private func check_KeyedReconciliationContract() bool {
        TreeKeyedCell.DisposedA = 0
        let parent = TreeKeyedParent{}
        let window = Window{Root: parent, Size: LayoutSize(200, 100),}
        window.UpdateTree()
        guard let first = window.Tree else {
            return false
        }
        guard let a = first.Children[0].Fiber else {
            return false
        }
        guard let b = first.Children[1].Fiber else {
            return false
        }
        if !(a is TreeKeyedCell) || !(b is TreeKeyedCell) {
            return false
        }
        a.Value = "A"
        b.Value = "B"
        a.RequestRebuild()
        b.RequestRebuild()
        window.UpdateTree()

        parent.Mode = 1
        parent.RequestRebuild()
        window.UpdateTree()
        guard let reordered = window.Tree else {
            return false
        }
        if reordered.Children.Count != 2 ||
            reordered.Children[0].Content != "b:B" ||
            reordered.Children[1].Content != "a:A" {
            return false
        }

        parent.Mode = 2
        parent.RequestRebuild()
        window.UpdateTree()
        guard let inserted = window.Tree else {
            return false
        }
        if inserted.Children.Count != 3 || inserted.Children[0].Content != "b:B"
        || inserted.Children[1].Content != "c:initial" || inserted.Children[2].Content != "a:A" {
            return false
        }

        parent.Mode = 3
        parent.RequestRebuild()
        window.UpdateTree()
        guard let removed = window.Tree else {
            return false
        }
        if removed.Children.Count != 2 || removed.Children[0].Content != "b:B" || removed.Children[1].Content != "a:A" {
            return false
        }

        parent.Mode = 4
        parent.RequestRebuild()
        window.UpdateTree()
        guard let replaced = window.Tree else {
            return false
        }
        if replaced.Children.Count != 2 || replaced.Children[0].Content != "b:B"
        || replaced.Children[1].Content != "replacement" || TreeKeyedCell.DisposedA != 1 {
            return false
        }
        a.Value = "stale"
        a.RequestRebuild()
        window.UpdateTree()
        guard let afterStaleUpdate = window.Tree else {
            return false
        }
        if afterStaleUpdate.Children.Count != 2 || afterStaleUpdate.Children[0].Content != "b:B"
        || afterStaleUpdate.Children[1].Content != "replacement" || TreeKeyedCell.DisposedA != 1 {
            return false
        }
        return freshSubtreeOnCellReplacement()
    }

    internal func freshSubtreeOnCellReplacement() bool {
        let rec = Reconciler{Res: Resolver{}}
        let root = rec.Mount(Container(){Cell.Mount[TreeContainerCell]("slot"),})
        let entry = root.Children[0].Children[0]
        entry.Focused = true
        entry.Buffer = "typed"
        rec.Diff(root, Container(){Container(){.Key: "slot", TextEntry{Key: "entry", Value: "new"},},})
        let replacement = root.Children[0].Children[0]
        return !replacement.Focused && replacement.Buffer == "new"
    }

    @Fact
    public func PositionalReconciliationContract() -> UiTestThread.Check(check_PositionalReconciliationContract)

    private func check_PositionalReconciliationContract() bool {
        let parent = TreePositionalParent{}
        let window = Window{Root: parent, Size: LayoutSize(200, 100),}
        window.UpdateTree()
        guard let first = window.Tree else {
            return false
        }
        guard let child = first.Children[1].Fiber else {
            return false
        }
        if !(child is TreePositionalCell) {
            return false
        }
        child.Value = "kept"
        child.RequestRebuild()
        window.UpdateTree()
        parent.Label = "after"
        parent.RequestRebuild()
        window.UpdateTree()
        guard let after = window.Tree else {
            return false
        }
        return after.Children.Count == 3 && after.Children[0].Content == "after"
        && after.Children[1].Content == "slot:kept" && after.Children[2].Content == "tail"
    }

    @Fact
    public func MixedReconciliationContract() -> UiTestThread.Check(check_MixedReconciliationContract)

    private func check_MixedReconciliationContract() bool {
        let rec = Reconciler{Res: Resolver{}}
        let root = rec.Mount(
            Container(){
                Cell.Mount[string, TreeKeyedCell]("a", "a"),
                Cell.Mount[TreePositionalCell](),
                Cell.Mount[string, TreeKeyedCell]("b", "b"),
            }
        )
        let a = root.Children[0]
        let positional = root.Children[1]
        let b = root.Children[2]
        guard let bCell = b.Fiber else {
            return false
        }
        guard let cell = positional.Fiber as TreePositionalCell else {
            return false
        }
        cell.Value = "kept"
        cell.RequestRebuild()

        rec.Diff(
            root,
            Container(){
                Cell.Mount[string, TreeKeyedCell]("b", "b"),
                Cell.Mount[TreePositionalCell](),
                Cell.Mount[string, TreeKeyedCell]("a", "a"),
            }
        )
        if root.Children[0] != b || root.Children[1] != positional || root.Children[2] != a
        || positional.Content != "slot:kept" {
            return false
        }

        rec.Diff(
            root,
            Container(){
                Cell.Mount[string, TreeKeyedCell]("b", "b"),
                Cell.Mount[TreePositionalCell](),
                Text{Key: "inserted", Content: "inserted"},
                Cell.Mount[string, TreeKeyedCell]("a", "a"),
            }
        )
        let inserted = root.Children[2]
        if root.Children[3] != a || root.Children[1] != positional {
            return false
        }

        rec.Diff(
            root,
            Container(){
                Cell.Mount[string, TreeKeyedCell]("b", "b"),
                Cell.Mount[TreePositionalCell](),
                Cell.Mount[string, TreeKeyedCell]("a", "changed"),
            }
        )
        if !inserted.Retired || !a.Retired || root.Children[0] != b
        || root.Children[1] != positional || root.Children[2].Fiber == a.Fiber {
            return false
        }

        rec.Diff(
            root,
            Container(){
                Cell.Mount[TreePositionalCell](),
                Cell.Mount[TreePositionalCell](),
                Cell.Mount[TreePositionalCell](),
            }
        )
        if !bCell.disposed || root.Children[0].Fiber == bCell || root.Children[1] != positional
        || root.Children[0].Content != "slot:initial" || positional.Content != "slot:kept" {
            return false
        }

        rec.Diff(
            root,
            Container(){
                Text{Key: "inserted", Content: "inserted"},
                Cell.Mount[string, TreeKeyedCell]("a", "a"),
                Cell.Mount[TreePositionalCell](),
            }
        )
        let shifted = root.Children[2]
        if !positional.Retired || shifted == positional || shifted.Content != "slot:initial" {
            return false
        }
        rec.Diff(root, Container(){Cell.Mount[string, TreeKeyedCell]("a", "a"),})
        let retained = root.Children[0]
        rec.Diff(root, Container(){Text("plain"), Cell.Mount[string, TreeKeyedCell]("a", "a"),})
        let passed = root.Children[1] == retained && shifted.Retired
        NodeLifecycle.DisposeTree(root)
        return passed
    }

    @Fact
    public func MixedHandleRollbackContract() -> UiTestThread.Check(check_MixedHandleRollbackContract)

    private func check_MixedHandleRollbackContract() bool {
        let handle = ElementHandle{}
        let provisional = ElementHandle{}
        ElementHandleRollbackCell.Target = handle
        let rec = Reconciler{Res: Resolver{}, Owner: Window{}}
        let root = rec.Mount(Container(){Cell.Mount[ElementHandleRollbackCell]("a"), Text("plain"),})
        let original = root.Children[0]
        let positional = root.Children[1]
        var rejected = false
        try {
            rec.Diff(
                root,
                Container(){
                    Text{Key: "a", Handle: handle, Content: "replacement"},
                    Text("plain"),
                    Text{Key: "provisional", Handle: provisional},
                    Container(){.Key: "fail", Text{Handle: provisional},},
                }
            )
        } catch (error InvalidOperationException) {
            rejected = true
        }
        if !rejected || root.Children.Count != 2 || root.Children[0] != original
        || root.Children[1] != positional || original.Retired
        || !ElementHandles.Owns(original, handle) || provisional.IsMounted {
            return false
        }

        rejected = false
        try {
            rec.Diff(root, Container(){Text{Key: "a", Handle: handle}, Text{Handle: handle},})
        } catch (error InvalidOperationException) {
            rejected = true
        }
        if !rejected || !ElementHandles.Owns(original, handle) {
            return false
        }

        rec.Diff(root, Container(){Text{Key: "a"}, Text{Handle: handle},})
        if !original.Retired || !ElementHandles.Owns(root.Children[1], handle) {
            return false
        }
        rec.Diff(root, Container(){Text{Handle: handle}, Text{Key: "a"},})
        let passed = ElementHandles.Owns(root.Children[0], handle)
        && !ElementHandles.Owns(root.Children[1], handle)
        NodeLifecycle.DisposeTree(root)
        ElementHandleRollbackCell.Target = nil
        return passed && !handle.IsMounted
    }

    @Fact
    public func OutputAndKindReplacementContract() -> UiTestThread.Check(check_OutputAndKindReplacementContract)

    private func check_OutputAndKindReplacementContract() bool {
        let rec = Reconciler{Res: Resolver{}}
        let node = rec.Mount(Container(){Text("original"),})
        rec.Diff(node, Container(){Text("changed"),})
        if node.Children[0].Content != "changed" {
            return false
        }
        rec.Diff(node, Container(){Container(){Text("nested"),},})
        let container = node.Children[0]
        if container.Children.Count != 1 || container.Children[0].Content != "nested" {
            return false
        }
        rec.Diff(node, Container(){Text("replaced"),})
        let replacement = node.Children[0]
        return replacement.Content == "replaced" && replacement.Children.Count == 0
    }

    @Theory
    @InlineData("mount-duplicate")
    @InlineData("diff-duplicate")
    public func InvalidChildListsAreRejected(scenario string) ->
    UiTestThread.Check(() -> check_RejectsInvalidChildList(scenario))

    private func check_RejectsInvalidChildList(scenario string) bool {
        try {
            let rec = Reconciler{Res: Resolver{}}
            switch scenario {
                case "mount-duplicate" {
                    rec.Mount(
                        Container(){Text{Key: "same", Content: "a"}, Text("plain"), Text{Key: "same", Content: "b"},}
                    )
                }
                case "diff-duplicate" {
                    let node = rec.Mount(Container(){Text{Key: "a", Content: "a"},})
                    rec.Diff(
                        node,
                        Container(){Text{Key: "same", Content: "a"}, Text("plain"), Text{Key: "same", Content: "b"},}
                    )
                }
                case _ {
                    return false
                }
            }
        } catch (error NotSupportedException) {
            return true
        }
        return false
    }

    @Fact
    public func LeafDirtyUpdateContract() -> UiTestThread.Check(check_LeafDirtyUpdateContract)

    private func check_LeafDirtyUpdateContract() bool {
        let parent = TreeBuildCountingParent{}
        let window = Window{Root: parent, Size: LayoutSize(200, 100),}
        window.UpdateTree()
        let parentBuilds = parent.Builds
        guard let first = window.Tree else {
            return false
        }
        guard let child = first.Children[1].Fiber else {
            return false
        }
        if !(child is TreeIncrementalChild) {
            return false
        }
        child.Count = 42
        child.RequestRebuild()
        window.UpdateTree()
        guard let after = window.Tree else {
            return false
        }
        return parent.Builds == parentBuilds && after.Children[0].Content == "stable"
        && after.Children[1].Children[1].Content == "42"
    }

    @Theory
    @InlineData(true)
    @InlineData(false)
    public func HiddenPointerContract(displayNone bool) -> UiTestThread.Check(
        () -> check_HiddenPointerContract(displayNone)
    )

    private func check_HiddenPointerContract(displayNone bool) bool {
        var visibleHits = 0
        var hiddenHits = 0
        let root = Node{Kind: NodeKind.Container, Rect: Rect{X: 0.0F, Y: 0.0F, W: 100.0F, H: 100.0F}}
        let visible = Node{
            Kind: NodeKind.Container,
            Rect: Rect{X: 0.0F, Y: 0.0F, W: 100.0F, H: 100.0F},
            OnClick: () -> {
                visibleHits++
            }
        }
        let hidden = Node{
            Kind: NodeKind.Container,
            Display: displayNone ? Display.None : Display.Flex,
            Visibility: displayNone ? Visibility.Visible : Visibility.Hidden,
            Rect: Rect{X: 0.0F, Y: 0.0F, W: 100.0F, H: 100.0F},
            OnClick: () -> {
                hiddenHits++
            },
        }
        hidden.AddChild(
            Node{
                Kind: NodeKind.Container,
                Visibility: Visibility.Visible,
                Rect: Rect{X: 0.0F, Y: 0.0F, W: 100.0F, H: 100.0F},
                OnClick: () -> {
                    hiddenHits++
                }
            }
        )
        root.AddChild(visible)
        root.AddChild(hidden)
        let input = InputCoordinator()
        input.QueuePointerPress(25.0F, 25.0F)
        input.QueuePointerRelease(25.0F, 25.0F)
        input.Drain(root, Resolver{}, 0.0, nil)
        return visibleHits == 1 && hiddenHits == 0
    }

    @Theory
    @InlineData(true)
    @InlineData(false)
    public func HiddenFocusContract(displayNone bool) -> UiTestThread.Check(
        () -> check_HiddenFocusContract(displayNone)
    )

    private func check_HiddenFocusContract(displayNone bool) bool {
        let cell = TreeHiddenFocusCell(displayNone)
        let window = Window{Size: LayoutSize(300, 100), Root: cell}
        let input = InputCoordinator()
        let resolver = Resolver{}
        window.UpdateTree()
        input.AfterTreeUpdated(window.Tree, resolver, true)
        input.MoveEditorFocus(window.Tree, resolver, true)
        input.MoveEditorFocus(window.Tree, resolver, true)
        guard let before = window.Tree else {
            return false
        }
        if !before.Children[1].Children[0].Focused {
            return false
        }
        cell.Hide()
        window.UpdateTree()
        input.AfterTreeUpdated(window.Tree, resolver, true)
        guard let hidden = window.Tree else {
            return false
        }
        input.QueueText("x")
        if hidden.Children[1].Children[0].Focused || input.Drain(window.Tree, resolver, 0.0, nil) {
            return false
        }
        input.MoveEditorFocus(window.Tree, resolver, true)
        if !hidden.Children[0].Focused {
            return false
        }
        input.MoveEditorFocus(window.Tree, resolver, true)
        return hidden.Children[2].Focused
    }

    @Theory
    @InlineData(true)
    @InlineData(false)
    public func HiddenLifecycleContract(displayNone bool) -> UiTestThread.Check(
        () -> check_HiddenLifecycleContract(displayNone)
    )

    private func check_HiddenLifecycleContract(displayNone bool) bool {
        TreeDisplayRetainedCell.Disposed = false
        let parent = TreeHiddenRetainedParent(displayNone)
        let window = Window{Size: LayoutSize(200, 100), Root: parent}
        window.UpdateTree()
        guard let mounted = window.Tree else {
            return false
        }
        guard let child = mounted.Children[0].Children[0].Fiber else {
            return false
        }
        if !(child is TreeDisplayRetainedCell) {
            return false
        }
        parent.Hide()
        window.UpdateTree()
        child.Increment()
        window.UpdateTree()
        guard let hidden = window.Tree else {
            return false
        }
        if hidden.Children[0].Children[0].Children[0].Content != "1" || TreeDisplayRetainedCell.Disposed {
            return false
        }
        parent.Show()
        window.UpdateTree()
        guard let shown = window.Tree else {
            return false
        }
        return shown.Children[0].Children[0].Children[0].Content == "1" && !TreeDisplayRetainedCell.Disposed
    }

    @Fact
    public func ButtonSemanticPrimitiveContract() -> UiTestThread.Check(check_ButtonSemanticPrimitiveContract)

    private func check_ButtonSemanticPrimitiveContract() bool {
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let node = reconciler.Mount(
            Button(){
                .BackgroundColor: Color.Rgb(100, 100, 100),
                .Color: Color.Rgb(200, 20, 10),
                .HoverStyle: Style{BackgroundColor: Color.White},
                Shape{Key: "icon", Path: VectorPath.Parse("M 0 0 L 1 1", 1.0, 1.0)},
                Text{Key: "label", Content: "Hi"},
            }
        )
        if node.Kind != NodeKind.Button || !node.Focusable || node.TransitionMs != 0.0
        || node.JustifyContent != JustifyContent.Center || node.AlignItems != AlignItems.Center
        || node.ActiveStyle != nil || node.FocusStyle != nil || node.Children.Count != 2
        || node.Children[0].Kind != NodeKind.Shape || node.Children[1].Content != "Hi"
        || node.Children[1].Color != Color.Rgb(200, 20, 10)
        || node.HoverStyle == nil {
            return false
        }
        node.Hovered = true
        resolver.Invalidate(node, false)
        resolver.Flush()
        if node.BackgroundColor != Color.White {
            return false
        }
        reconciler.Diff(
            node,
            Button(){
                .Color: Color.Rgb(10, 20, 200),
                Shape{Key: "icon", Path: VectorPath.Parse("M 0 0 L 1 0", 1.0, 1.0)},
                Text{Key: "label", Content: "Updated"},
            }
        )
        return node.Kind == NodeKind.Button && node.Children.Count == 2
        && node.Children[1].Content == "Updated" && node.Children[1].Color == Color.Rgb(10, 20, 200)
    }

    @Fact
    public func ButtonStyleSpillContract() -> UiTestThread.Check(check_ButtonStyleSpillContract)

    private func check_ButtonStyleSpillContract() bool {
        let reconciler = Reconciler{Res: Resolver{}}
        let node = reconciler.Mount(
            Button{
                Width: 100,
                Height: 40,
                Gap: 8,
                BackgroundColor: Color.Rgb(41, 41, 51),
                Color: Color.White,
                JustifyContent: JustifyContent.End,
            }
        )
        if node.JustifyContent != JustifyContent.End || node.AlignItems != AlignItems.Center
        || node.Width.Value != 100.0F || node.Height.Value != 40.0F
        || node.Gap.Value != 8.0F || node.BackgroundColor != Color.Rgb(41, 41, 51)
        || node.Color != Color.White {
            return false
        }
        var clicked = false
        reconciler.Diff(
            node,
            Button{
                Width: 100,
                Height: 40,
                Gap: 8,
                BackgroundColor: Color.Rgb(41, 41, 51),
                Color: Color.White,
                JustifyContent: JustifyContent.End,
                HoverStyle: Style{BackgroundColor: Color.Rgb(51, 51, 61)},
                ActiveStyle: Style{BackgroundColor: Color.Rgb(31, 31, 41)},
                FocusStyle: Style{OutlineWidth: 1},
                DisabledStyle: Style{Opacity: 0.5},
                Disabled: true,
                OnClick: () -> {
                    clicked = true
                },
            }
        )
        if node.HoverStyle == nil || node.ActiveStyle == nil
        || node.FocusStyle == nil || node.DisabledStyle == nil
        || !node.Disabled || node.Focusable {
            return false
        }
        if node.OnClick == nil {
            return false
        }
        node.OnClick!!()
        if !clicked {
            return false
        }
        reconciler.Diff(
            node,
            Button{
                Width: 120,
                Height: 40,
                Gap: 8,
                BackgroundColor: Color.Rgb(41, 41, 51),
                Color: Color.White,
                JustifyContent: JustifyContent.End,
            }
        )
        return node.Width.Value == 120.0F
        && node.JustifyContent == JustifyContent.End
        && node.HoverStyle == nil && node.ActiveStyle == nil
        && node.FocusStyle == nil && node.DisabledStyle == nil
        && !node.Disabled && node.Focusable
    }

    @Fact
    public func TextEntryControlledValueContract() -> UiTestThread.Check(check_TextEntryControlledValueContract)

    private func check_TextEntryControlledValueContract() bool {
        let rec = Reconciler{Res: Resolver{}}
        var calls = 0
        let node = rec.Mount(
            TextEntry{Key: "entry", DefaultValue: "original", Placeholder: "first", Color: Color.Rgb(255, 0, 0)}
        )
        node.Caret = 10
        node.Anchor = 10
        rec.Diff(
            node,
            TextEntry{
                Key: "entry",
                Value: "x",
                Placeholder: "second",
                Color: Color.Rgb(0, 255, 0),
                OnChange: (value string) -> {
                    calls = calls + 1
                },
            }
        )
        if node.Buffer != "x" ||
            node.Caret != 1 ||
            node.Anchor != 1 ||
            node.Placeholder != "second" ||
            node.Color.G != uint8(255) {
            return false
        }
        node.Focused = true
        node.Buffer = "typed"
        node.Caret = 5
        node.Anchor = 5
        rec.Diff(
            node,
            TextEntry{
                Key: "entry",
                DefaultValue: "external",
                Placeholder: "updated",
                Color: Color.Rgb(0, 0, 255),
                OnChange: (value string) -> {
                    calls = calls + 1
                },
            }
        )
        if let onChange = node.OnChange {
            onChange("event")
        }
        return node.Buffer == "typed" && node.Caret == 5 && node.Anchor == 5
        && node.Placeholder == "updated" && node.Color.B == uint8(255) && calls == 1
    }

    @Fact
    public func ExplicitControlledEntryValue() -> UiTestThread.Check(check_ExplicitControlledEntryValue)

    private func check_ExplicitControlledEntryValue() bool {
        let resolver = Resolver{}
        let rec = Reconciler{Res: resolver}
        let focus = FocusManager()
        let input = TextInput(focus)
        var calls = 0
        let node = rec.Mount(TextEntry{DefaultValue: "original"})
        focus.SetFocus(resolver, node)
        node.Anchor = 5
        node.Caret = 2
        rec.Diff(
            node,
            TextEntry{
                Value: "a😀b",
                OnChange: (value string) -> {
                    calls++
                }
            }
        )
        if node.Buffer != "a😀b" || node.Anchor != 4 || node.Caret != 1 || !node.Focused || calls != 0 {
            return false
        }
        node.Anchor = 2
        node.Caret = 2
        rec.Diff(node, TextEntry{Value: "xa\u0301z"})
        if node.Caret != 1 || node.Anchor != 1 {
            return false
        }
        rec.Diff(node, TextEntry{Value: ""})
        if node.Caret != 0 || node.Anchor != 0 || node.Buffer != "" || !node.Focused {
            return false
        }
        node.Buffer = "local"
        rec.Diff(node, TextEntry{DefaultValue: "external"})
        return node.Buffer == "local" && TextEntry{}.Value == nil
    }

    @Fact
    public func ControlledEntryComposition() -> UiTestThread.Check(check_ControlledEntryComposition)

    private func check_ControlledEntryComposition() bool {
        let resolver = Resolver{}
        let rec = Reconciler{Res: resolver}
        let focus = FocusManager()
        let input = TextInput(focus)
        var calls = 0
        let node = rec.Mount(
            TextEntry{
                Value: "hello",
                OnChange: (value string) -> {
                    calls++
                }
            }
        )
        focus.SetFocus(resolver, node)
        input.HandleComposition(node, "😀", 0, 2)
        if node.Buffer != "hello😀" || input.SyncControlledEntry(node, "hello") {
            return false
        }
        if input.EditorSnapshot()!!.CompositionStart != 5 {
            return false
        }
        if !input.SyncControlledEntry(node, "external") || node.Buffer != "external"
        || input.EditorSnapshot()!!.CompositionStart != -1 || !node.Focused || calls != 0 {
            return false
        }
        input.HandleCompositionCancel(node)
        if node.Buffer != "external" {
            return false
        }
        input.HandleChar(node, "!")
        if calls != 1 {
            return false
        }
        input.HandleComposition(node, "x", 0, 1)
        let effective = node.Buffer
        if !input.SyncControlledEntry(node, effective) {
            return false
        }
        input.HandleCompositionCancel(node)
        return node.Buffer == effective && input.EditorSnapshot()!!.CompositionStart == -1 && calls == 1
    }
}

internal class TreeDepthCell : Cell {
    internal var Depth int32
    protected override func Build() Blob -> if Depth == 0 {
        Text{}
    } else {
        Cell.Mount[TreeDepthCell](() -> TreeDepthCell{Depth: Depth - 1}, nil)
    }
}

internal class TreeKeyedParent : Cell {
    internal var Mode int32

    init() { }

    protected override func Build() Blob -> switch Mode {
        case 0: Container(){keyedCell("a"), keyedCell("b"),}
        case 1: Container(){keyedCell("b"), keyedCell("a"),}
        case 2: Container(){keyedCell("b"), keyedCell("c"), keyedCell("a"),}
        case 3: Container(){keyedCell("b"), keyedCell("a"),}
        case _: Container(){keyedCell("b"), Text{Key: "a", Content: "replacement"},}
    }

    internal func keyedCell(label string) Blob -> Cell.Mount[string, TreeKeyedCell](label, label)
}

internal class TreeKeyedCell : Cell[string], IDisposable {
    shared {
        var DisposedA int32
    }
    internal var Value string

    init() {
        Value = "initial"
    }

    protected override func Build() Blob -> Text{Content: "$Props:${Value}"}

    func Dispose() {
        if Props == "a" {
            DisposedA = DisposedA + 1
        }
    }
}

internal class TreeContainerCell : Cell {
    protected override func Build() Blob -> Container(){TextEntry{Key: "entry", Value: "old"},}
}

internal class TreePositionalParent : Cell {
    internal var Label string

    init() {
        Label = "before"
    }

    protected override func Build() Blob -> Container(){
        Text{Content: Label},
        Cell.Mount[TreePositionalCell](nil),
        Text{Content: "tail"},
    }
}

internal class TreePositionalCell : Cell {
    internal var Value string

    init() {
        Value = "initial"
    }

    protected override func Build() Blob -> Text{Content: "slot:${Value}"}
}

internal class TreeIncrementalParent : Cell {
    internal var Title string

    init() {
        Title = "old"
    }

    protected override func Build() Blob -> Container(){
        Text{Key: "title", Content: Title},
        Cell.Mount[string, TreeIncrementalChild](Title, "child"),
    }
}

internal class TreeBuildCountingParent : Cell {
    internal var Builds int32

    protected override func Build() Blob {
        Builds = Builds + 1
        return Container(){
            Text{Key: "stable", Content: "stable"},
            Cell.Mount[string, TreeIncrementalChild]("", "child"),
        }
    }
}

internal class TreeRemovedChildParent : Cell {
    internal var ShowChild bool

    init() {
        ShowChild = true
    }

    protected override func Build() Blob {
        if ShowChild {
            return Container(){Cell.Mount[string, TreeIncrementalChild]("", "child"),}
        }
        return Container(){Text{Content: "empty"},}
    }
}

internal class TreeIncrementalChild : Cell[string] {
    internal var Count int32
    internal var Builds int32

    init() { }

    protected override func Build() Blob {
        Builds = Builds + 1
        return Container(){Text{Content: Props}, Text{Content: "${Count}"},}
    }
}

internal class TreeHiddenFocusCell(displayNone bool) : Cell {
    internal var Hidden bool

    func Hide() {
        Hidden = true
        Rebuild()
    }

    protected override func Build() Blob -> Container(){
        .Width: 300.0,
        .Height: 100.0,
        TextEntry{Key: "a", Width: 100.0, Height: 30.0},
        Container(){
            .Key: "hidden",
            .Display: displayNone && Hidden ? Display.None : Display.Flex,
            .Visibility: !displayNone && Hidden ? Visibility.Hidden : Visibility.Visible,
            TextEntry{Key: "hidden-entry", Width: 100.0, Height: 30.0, Visibility: Visibility.Visible},
        },
        TextEntry{Key: "c", Width: 100.0, Height: 30.0},
    }
}

internal class TreeHiddenRetainedParent(displayNone bool) : Cell {
    internal var Hidden bool

    func Hide() {
        Hidden = true
        Rebuild()
    }

    func Show() {
        Hidden = false
        Rebuild()
    }

    protected override func Build() Blob -> Container(){
        .Width: 200.0,
        .Height: 100.0,
        Container(){
            .Key: "wrapper",
            .Display: displayNone && Hidden ? Display.None : Display.Flex,
            .Visibility: !displayNone && Hidden ? Visibility.Hidden : Visibility.Visible,
            Cell.Mount[TreeDisplayRetainedCell]("retained"),
        },
    }
}

internal class TreeDisplayRetainedCell : Cell, IDisposable {
    shared {
        var Disposed bool
    }
    internal var Count int32

    init() { }

    func Increment() {
        Count = Count + 1
        Rebuild()
    }

    func Dispose() {
        Disposed = true
    }

    protected override func Build() Blob -> Container(){Text{Content: "${Count}"},}
}

internal class SizedRootFixture(builder Func[Blob]) : Cell {
    protected override func Build() Blob -> builder()
}

internal class SizedMountedFixture : Cell {
    private let handle ElementHandle = ElementHandle()
    shared {
        internal var Ready bool
    }
    protected override func Build() Blob -> Container{
        Handle: handle,
        Width: Length.Percent(100),
        Height: Length.Percent(100)
    }

    protected override func Mounted() {
        Ready = handle.BorderBox.Width == 160 && handle.BorderBox.Height == 70
    }
}

internal class SizedFixtureProbe {
    shared {
        internal let Context Goo.Context[int32] = Goo.Context[int32]()
        internal var OwnerBuilds int32
        internal var Fail bool
        internal var ContentBuilds int32
        internal var Mode int32
        internal var Inside int32
        internal var Outside int32
    }
}

internal class SizedTestObservable {
    private let val State[int32] = State[int32](0)
    private let other State[int32] = State[int32](0)
    private let useOther State[bool] = State[bool](false)

    internal prop Value int32 {
        get -> val.Value
        set -> val.Value = value
    }
    internal prop Other int32 {
        get -> other.Value
        set -> other.Value = value
    }
    internal prop UseOther bool {
        get -> useOther.Value
        set -> useOther.Value = value
    }
}

internal class SizedStateFixtureCell : Cell {
    internal let Store SizedTestObservable = SizedTestObservable()

    protected override func Build() Blob {
        SizedFixtureProbe.OwnerBuilds++
        return Container{
            Width: Length.Percent(100),
            Height: Length.Percent(100),
            Text{Content: "sibling", Height: 20},
            Cell.Scope(
                () -> {
                    if SizedFixtureProbe.Fail {
                        let _ = Store.Other
                        throw InvalidOperationException("Sized fixture failure.")
                    }
                    SizedFixtureProbe.ContentBuilds++
                    let value = Store.UseOther ? Store.Other : Store.Value
                    let context = SizedFixtureProbe.Context.Read()
                    return Container{
                        Key: "content",
                        Width: Length.Percent(100),
                        Height: Length.Percent(100),
                        Text("$value:$context")
                    }
                },
                "content"
            )
        }
    }
}

internal class SizedVerificationFixtureCell : Cell {
    internal let Store SizedTestObservable = SizedTestObservable()

    protected override func Build() Blob -> Container{
        Width: Length.Percent(100),
        Height: Length.Percent(100),
        Text{Content: SizedFixtureProbe.Outside.ToString(), Height: 20},
        Cell.Mount[SizedTestObservable, SizedVerificationContentCell](Store, "content")
    }
}

internal class SizedVerificationContentCell : Cell[SizedTestObservable] {
    protected override func Build() Blob ->
    Container{
        Width: Length.Percent(100),
        Height: Length.Percent(100),
        OnPointerMove: Move,
        Text("${Props.Value}:${SizedFixtureProbe.Inside}")
    }

    private func Move(event PointerEvent) {
        if SizedFixtureProbe.Mode == 0 {
            let store = Props
            store.Value = store.Value + 1
        } else if SizedFixtureProbe.Mode == 1 {
            SizedFixtureProbe.Inside++
        } else {
            SizedFixtureProbe.Outside++
        }
    }
}

internal class FreezeBuildReturnCell : Cell {
    internal var Declaration Blob?
    internal var Rejected bool

    protected override func Build() Blob {
        let result = Cell.Mount[TreeDepthCell](
            () -> {
                try {
                    Declaration!!.Key = "changed"
                } catch (_ InvalidOperationException) {
                    Rejected = true
                }
                return TreeDepthCell()
            },
            nil
        )
        Declaration = result
        return result
    }
}
