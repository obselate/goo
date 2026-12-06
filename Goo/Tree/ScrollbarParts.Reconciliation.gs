package Goo

import System.Collections.Generic

internal partial class ScrollbarParts {
    private let pending List[Node] = List[Node]()
    internal prop HasPending bool { get -> pending.Count != 0 }

    internal func Queue(owner Node) {
        if owner.Retired || owner.IsScrollbarPart {
            return
        }
        guard let state = stateFor(owner) else {
            return
        }
        if state.Queued {
            return
        }
        state.Queued = true
        pending.Add(owner)
    }

    internal func Flush(reconciler Reconciler) bool {
        var processed = false
        var index int32
        while index < pending.Count {
            processed = true
            let owner = pending[index]
            index++
            guard let state = stateFor(owner, false) else {
                continue
            }
            state.Queued = false
            if owner.Retired {
                Dispose(owner)
                continue
            }
            reconcile(owner, state, reconciler)
        }
        pending.Clear()
        return processed
    }

    internal func Discard() {
        for owner in pending {
            if let state = stateFor(owner, false) {
                state.Queued = false
            }
        }
        pending.Clear()
    }

    shared {
        private func reconcile(owner Node, state ScrollbarPartState, reconciler Reconciler) {
            let previousContext = reconciler.Context
            reconciler.Context = owner.Context
            try {
                state.Slots[0] = reconcilePart(owner, state.Slots[0], owner.ScrollbarX?.Track, reconciler)
                state.Slots[1] = reconcilePart(owner, state.Slots[1], owner.ScrollbarX?.Thumb, reconciler)
                state.Slots[2] = reconcilePart(owner, state.Slots[2], owner.ScrollbarY?.Track, reconciler)
                state.Slots[3] = reconcilePart(owner, state.Slots[3], owner.ScrollbarY?.Thumb, reconciler)
                state.Parts.Clear()
                for i in 0 ... 4 {
                    if let root = state.Slots[i] { state.Parts.Add(root) }
                }
                FlexLayoutEngine.Invalidate(owner)
                reconciler.MarkEffects(
                    ReconcileEffects.Structure | ReconcileEffects.Layout
                    | ReconcileEffects.Paint | ReconcileEffects.Input | ReconcileEffects.Accessibility
                )
            } finally { reconciler.Context = previousContext }
        }

        private func markScrollbarSubtree(n Node) {
            n.IsScrollbarPart = true
            for i in 0 ... n.Children.Count {
                markScrollbarSubtree(n.Children[i])
            }
        }

        private func reconcilePart(owner Node, current Node?, next Container?, reconciler Reconciler) Node? {
            guard let blob = next else {
                if let old = current {
                    NodeLifecycle.DisposeTree(old)
                }
                return nil
            }
            if let old = current {
                let result = reconciler.Diff(old, blob)
                result.Parent = owner
                markScrollbarSubtree(result)
                return result
            }
            let result = reconciler.Mount(blob, owner)
            result.Parent = owner
            markScrollbarSubtree(result)
            return result
        }

    }
}
