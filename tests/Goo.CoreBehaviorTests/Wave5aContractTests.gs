package Goo.CoreBehaviorTests

import Goo
import System
import System.Collections.Generic
import Xunit

class Wave5aContractTests {
    private class InnerTraitCell : Cell {
        internal var Label string = "inner"

        protected override func Build() Blob -> Container{
            Width: 20,
            Height: 20,
            Text(Label),
        }
    }

    private class OuterTraitCell : Cell {
        internal var Inner InnerTraitCell?

        protected override func Build() Blob -> Cell.Mount(() -> {
            let child = InnerTraitCell()
            Inner = child
            return child
        })
    }

    private class FailingFallbackBoundaryCell : Cell {
        internal var Fail bool

        protected override func Build() Blob {
            if Fail {
                return Cell.Mount(() -> ThrowingInnerCell())
            }
            return Container{Width: 20, Height: 20}
        }

        protected override func OnError(error Exception, source Cell) Blob? ->
            Text("fallback")
    }

    private class ThrowingInnerCell : Cell {
        protected override func Build() Blob {
            throw InvalidOperationException("boom")
        }
    }

    private class ThrowingDisposeCell : Cell, IDisposable {
        private let message string
        private let onDispose Action

        internal init(message string, onDispose Action) {
            this.message = message
            this.onDispose = onDispose
        }

        protected override func Build() Blob -> Container{Width: 10, Height: 10}

        public func Dispose() {
            onDispose()
            throw InvalidOperationException(message)
        }
    }

    @Fact
    func NestedCellChainPreservesOuterSlotLayoutTraitsAcrossMountAndInnerRebuild() {
        let key = LayoutKey[string]("default")
        let outer = OuterTraitCell()
        let blob = key.Set(Cell.Mount(() -> outer), "from-outer")
        let reconciler = Reconciler{Res: Resolver{}}
        let root = reconciler.Mount(blob)
        try {
            Assert.True(LayoutTraits.TryGetNode(root, key, out var mountedValue))
            Assert.Equal("from-outer", mountedValue)

            let inner = outer.Inner!!
            inner.Label = "updated"
            inner.MarkDirtyFromInput()
            let rebuilt = reconciler.RebuildFiber(root, outer)
            Assert.True(LayoutTraits.TryGetNode(rebuilt, key, out var rebuiltValue))
            Assert.Equal("from-outer", rebuiltValue)
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    func OnErrorFallbackDoesNotDiffAgainstRetiredExistingNode() {
        let boundary = FailingFallbackBoundaryCell()
        let reconciler = Reconciler{Res: Resolver{}}
        let mounted = reconciler.Mount(Cell.Mount(() -> boundary))
        try {
            mounted.Retired = true
            boundary.Fail = true
            boundary.MarkDirtyFromInput()
            let fallback = reconciler.RebuildFiber(mounted, boundary)
            try {
                Assert.NotSame(mounted, fallback)
                Assert.False(fallback.Retired)
                Assert.Equal("fallback", fallback.Content)
            } finally {
                if fallback != mounted {
                    NodeLifecycle.DisposeTree(fallback)
                }
            }
        } finally {
            NodeLifecycle.DisposeTree(mounted)
        }
    }

    @Fact
    func UnkeyedChildrenRollbackOnMountFailureAndDisposeAllRetiredChildren() {
        var disposedCount = 0
        let reconciler = Reconciler{Res: Resolver{}}
        let initial = Container{Width: 40, Height: 40}
        initial.Children.Add(Cell.Mount(() -> ThrowingDisposeCell("u1", () -> { disposedCount++ })))
        initial.Children.Add(Cell.Mount(() -> ThrowingDisposeCell("u2", () -> { disposedCount++ })))
        let root = reconciler.Mount(initial)
        try {
            let firstBefore = root.Children[0]
            let secondBefore = root.Children[1]
            let failing = Container{Width: 40, Height: 40}
            failing.Children.Add(Container{Width: 15, Height: 15})
            failing.Children.Add(Cell.Mount(() -> ThrowingInnerCell()))
            let _ = Assert.Throws[InvalidOperationException](() -> {
                let _ = reconciler.Diff(root, failing)
            })
            Assert.Equal(2, root.Children.Count)
            Assert.Same(firstBefore, root.Children[0])
            Assert.Same(secondBefore, root.Children[1])
            Assert.False(firstBefore.Retired)
            Assert.False(secondBefore.Retired)
            Assert.Equal(0, disposedCount)

            let err = Assert.Throws[InvalidOperationException](() -> {
                let _ = reconciler.Diff(root, Container{Width: 40, Height: 40})
            })
            Assert.Equal("u1", err.Message)
            Assert.Equal(2, disposedCount)
        } finally {
            try { NodeLifecycle.DisposeTree(root) } catch (_ Exception) { }
        }
    }
}
