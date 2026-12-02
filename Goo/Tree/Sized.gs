package Goo

import System
import System.Collections.Generic

/// Builds content from the element's allotted border-box size in layout units.
/// The element has no intrinsic size. Content cannot change its size.
/// The builder runs before paint when the rounded device-pixel size, inputs, or observed state changes.
/// Zero-sized elements still build. An unbounded axis with no authored size, minimum, or padding resolves to zero.
/// The builder must not write State. Content keeps normal keyed and positional identity.
/// @param build Builds content. Input callbacks belong to the declaring Cell.
/// @returns A retained size-dependent element. Set its size through layout, not through its content.
public func Sized(build (LayoutSize) -> Blob) Blob -> SizedBlob(build)

internal sealed class SizedBlob : Blob {
  internal let Builder (LayoutSize) -> Blob

  internal init(build (LayoutSize) -> Blob) : base(BlobKind.Sized) {
    if build == nil { throw ArgumentNullException("build") }
    Builder = build
  }

  internal override func coreBlob() { }
}

internal sealed class SizedNodeState : IDisposable {
  shared {
    internal var ActiveCount int32
  }

  internal var Builder (LayoutSize) -> Blob
  internal var Context ContextFrame?
  internal var ContextVersion uint64
  internal let Owner Window?
  internal let CallbackOwner Cell?
  internal var Verifier Cell?
  internal let Reads StateReadScope
  internal let ContextReads ContextReader
  internal var Dirty bool = true
  internal var DirtyCause LayoutCause = LayoutOrigin.Current
  internal var Width float32 = -1.0F
  internal var Height float32 = -1.0F
  internal var ContentWidth float32 = -1.0F
  internal var ContentHeight float32 = -1.0F
  internal var Scale float32
  private var disposed bool
  private let invalidated Action[ReconcileEffects]?

  internal init(blob SizedBlob, frame ContextFrame?, owner Window?, declaring Cell?, invalidated Action[ReconcileEffects]?) {
    Builder = blob.Builder
    Context = frame
    ContextVersion = frame?.LineageVersion ?? 0uL
    Owner = owner
    CallbackOwner = blob.CallbackOwner ?? declaring
    this.invalidated = invalidated
    Reads = StateReadScope(CallbackOwner, Invalidate)
    ContextReads = ContextReader{Window: owner, Frame: frame, Invalidated: Invalidate}
    ActiveCount++
  }

  internal func Invalidate() {
    Dirty = true
    DirtyCause = LayoutOrigin.Combine(DirtyCause, LayoutOrigin.Current)
    invalidated?.Invoke(ReconcileEffects.Content)
  }

  internal func Build(size LayoutSize) Blob {
    ContextReads.Begin()
    let previousReads = Reads.Enter()
    let previousContext = ContextEnvironment.Enter(ContextEnvironment{
      Window: Owner, Frame: Context, Reader: ContextReads, CallbackCell: CallbackOwner})
    var succeeded = false
    try {
      let content = Builder(size)
      if content == nil { throw InvalidOperationException("Sized builder returned nil.") }
      content.Freeze()
      succeeded = true
      return content
    } finally {
      Reads.Exit(previousReads, succeeded)
      ContextEnvironment.Current = previousContext
    }
  }

  public func Dispose() {
    if !disposed {
      disposed = true
      if ActiveCount > 0 { ActiveCount-- }
    }
    Reads.Dispose()
    ContextReads.Dispose()
    Verifier = nil
  }

}

internal partial class Reconciler {
  private func mountSized(blob SizedBlob) Node {
    let node = Node{Kind: NodeKind.Container, Key: blob.Key}
    applyStyle(node, blob, blob.Focusable, true)
    node.RetainedSizedState = SizedNodeState(blob, Context, Owner, expandingCell, RetainedInvalidated)
    return node
  }

  private func diffSized(node Node, blob SizedBlob) Node {
    if !canReuseNode(node, blob) { return replace(node, blob) }
    applyStyle(node, blob, blob.Focusable, false)
    var state = node.RetainedSizedState!!
    if state.Owner != Owner || state.CallbackOwner != (blob.CallbackOwner ?? expandingCell) {
      state.Dispose()
      state = SizedNodeState(blob, Context, Owner, expandingCell, RetainedInvalidated)
      node.RetainedSizedState = state
    }
    state.Dirty = true
    state.DirtyCause = LayoutOrigin.Combine(state.DirtyCause, LayoutOrigin.Current)
    state.Builder = blob.Builder
    state.Context = Context
    state.ContextVersion = Context?.LineageVersion ?? 0uL
    state.ContextReads.Frame = Context
    state.ContextReads.Refresh()
    state.Verifier = verifyingCell
    return node
  }

  internal func BuildSized(node Node, size LayoutSize) {
    let state = node.RetainedSizedState!!
    let previousContext = Context
    let previousVerifier = verifyingCell
    Context = state.Context
    try {
      let content = state.Build(size)
      verifyingCell = state.Reads.StateChanged ? nil : state.Verifier
      diffChildren(node, []Blob{content})
      if let verifier = verifyingCell && verifier.verificationChanged {
        throw InvalidOperationException("${verifier.GetType().Name}.Build changed its tree without a tracked State write.")
      }
      state.ContextReads.Commit()
      state.Reads.StateChanged = false
      state.Dirty = false
      state.DirtyCause = LayoutCause.None
      state.Verifier = nil
    } catch (_ Exception) {
      state.ContextReads.Cancel()
      state.Dirty = true
      rethrow
    } finally {
      Context = previousContext
      verifyingCell = previousVerifier
    }
  }
}
