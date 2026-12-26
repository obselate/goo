package Goo

import System
import System.Collections.Generic
import System.Threading

/// Builds content from the element's allotted content-box size in layout units.
/// The element has no intrinsic size and its content cannot change its size.
/// Size this element through layout constraints (such as Flex, Width, Height, or Grid), not through its content.
/// Unkeyed builders run when the rounded device-pixel content-box size, inputs, or observed state changes.
/// Keyed builders evaluate selectKey during layout and rebuild content only when the selected key, inputs, or observed state changes.
public class Sized : Element {
  internal let Builder SizedBuilder

  internal override func coreBlob() { }

  private init(builder SizedBuilder) : base(BlobKind.Sized) {
    Builder = builder
  }

  /// Initializes a size-dependent element that rebuilds content when its content-box size changes.
  /// @param build Builds content for the element's current content-box size. Input callbacks belong to the declaring Cell.
  public init(build Func[LayoutSize, Blob]) : base(BlobKind.Sized) {
    if build == nil { throw ArgumentNullException("build") }
    Builder = SizedRawBuilder(build)
  }

  /// Initializes a breakpoint-keyed size-dependent element with zero boxing for integer keys.
  /// @param selectKey Maps the element's content-box size to an integer bucket key.
  /// @param build Builds content when the selected key, parent inputs, or observed state changes.
  public init(selectKey Func[LayoutSize, int32], build Func[int32, Blob]) : base(BlobKind.Sized) {
    if selectKey == nil { throw ArgumentNullException("selectKey") }
    if build == nil { throw ArgumentNullException("build") }
    Builder = SizedKeyedBuilder[int32](selectKey, build)
  }

  shared {
    /// Creates a breakpoint-keyed size-dependent element for any key type without boxing.
    /// @typeparam TKey The key type compared with EqualityComparer.Default.
    /// @param selectKey Maps the element's content-box size to a key.
    /// @param build Builds content when the selected key, parent inputs, or observed state changes.
    /// @returns A configured Sized element.
    public func Create[TKey any](selectKey Func[LayoutSize, TKey], build Func[TKey, Blob]) Sized {
      if selectKey == nil { throw ArgumentNullException("selectKey") }
      if build == nil { throw ArgumentNullException("build") }
      return Sized(SizedKeyedBuilder[TKey](selectKey, build))
    }
  }
}

internal abstract class SizedBuilder {
  internal open func TryBuild(size LayoutSize, forceRebuild bool, out skipped bool) Blob?;
}

internal sealed class SizedRawBuilder(build Func[LayoutSize, Blob]) : SizedBuilder {
  internal override func TryBuild(size LayoutSize, forceRebuild bool, out skipped bool) Blob? {
    skipped = false
    let content = build(size)
    if content == nil { throw InvalidOperationException("Sized builder returned nil.") }
    return content
  }
}

internal sealed class SizedKeyedBuilder[TKey any](
  selectKey Func[LayoutSize, TKey],
  build Func[TKey, Blob]
) : SizedBuilder {
  private var hasKey bool
  private var lastKey TKey

  internal override func TryBuild(size LayoutSize, forceRebuild bool, out skipped bool) Blob? {
    let nextKey = selectKey(size)
    if !forceRebuild && hasKey && EqualityComparer[TKey].Default.Equals(nextKey, lastKey) {
      skipped = true
      return nil
    }
    skipped = false
    let content = build(nextKey)
    if content == nil { throw InvalidOperationException("Sized builder returned nil.") }
    lastKey = nextKey
    hasKey = true
    return content
  }
}

internal sealed class SizedNodeState : IDisposable {
  shared {
    private var activeCount int32
    internal prop ActiveCount int32 { get -> Volatile.Read(in activeCount) }
  }

  internal var Builder SizedBuilder
  internal var Context ContextFrame?
  internal var ContextVersion uint64
  internal let Owner Window?
  internal let CallbackOwner Cell?
  internal let Reads StateReadScope
  internal let ContextReads ContextReader
  internal var Dirty bool = true
  internal var DirtyCause LayoutCause = LayoutOrigin.Current
  internal var Width float32 = -1.0F
  internal var Height float32 = -1.0F
  internal var Scale float32
  private var disposed bool
  private let invalidated Action[ReconcileEffects]?

  internal init(
    blob Sized,
    frame ContextFrame?,
    owner Window?,
    declaring Cell?,
    invalidated Action[ReconcileEffects]?
  ) {
    Builder = blob.Builder
    Context = frame
    ContextVersion = frame?.LineageVersion ?? 0uL
    Owner = owner
    CallbackOwner = blob.CallbackOwner ?? declaring
    this.invalidated = invalidated
    Reads = StateReadScope(Invalidate)
    Reads.Window = owner
    ContextReads = ContextReader{ Window: owner, Frame: frame, Invalidated: Invalidate }
    let _ = Interlocked.Increment(ref activeCount)
  }

  internal func Invalidate() {
    if disposed { return }
    Dirty = true
    DirtyCause = LayoutOrigin.Combine(DirtyCause, LayoutOrigin.Current)
    invalidated?.Invoke(ReconcileEffects.Content)
  }

  internal func BindContext(frame ContextFrame?, owner Window?, callbackOwner Cell?) {
    let ver = frame?.LineageVersion ?? 0uL
    if Context == frame && ContextVersion == ver { return }
    Context = frame
    ContextVersion = ver
    ContextReads.Frame = frame
    ContextReads.Refresh()
  }

  internal func TryBuild(size LayoutSize, forceRebuild bool, out skipped bool) Blob? {
    ContextReads.Begin()
    let previousReads = Reads.Enter(false)
    let previousContext = ContextEnvironment.Enter(ContextEnvironment{
      Window: Owner, Frame: Context, Reader: ContextReads, CallbackCell: CallbackOwner })
    var succeeded = false
    skipped = false
    try {
      let content = Builder.TryBuild(size, forceRebuild, out skipped)
      if skipped {
        Reads.PreserveOnExit()
        succeeded = true
        return nil
      }
      content!!.Freeze()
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
      let _ = Interlocked.Decrement(ref activeCount)
    }
    Reads.Dispose()
    ContextReads.Dispose()
  }
}

internal partial class Reconciler {
  private func reconcileSized(n Node, blob Sized, initial bool) {
    applyStyle(n, blob, blob.TakesFocus, initial)
    if initial || n.RetainedSizedState == nil {
      n.RetainedSizedState = SizedNodeState(blob, Context, Owner, expandingCell, RetainedInvalidated)
      return
    }
    var state = n.RetainedSizedState!!
    let ownerCell = blob.CallbackOwner ?? expandingCell
    if state.Owner != Owner || state.CallbackOwner != ownerCell {
      n.RetainedSizedState = nil
      state.Dispose()
      state = SizedNodeState(blob, Context, Owner, expandingCell, RetainedInvalidated)
      n.RetainedSizedState = state
      return
    }
    state.Dirty = true
    state.DirtyCause = LayoutOrigin.Combine(state.DirtyCause, LayoutOrigin.Current)
    state.Builder = blob.Builder
    state.Context = Context
    state.ContextVersion = Context?.LineageVersion ?? 0uL
    state.ContextReads.Frame = Context
    state.ContextReads.Refresh()
  }

  internal func BuildSized(node Node, size LayoutSize, forceRebuild bool) bool {
    let state = node.RetainedSizedState!!
    let previousContext = Context
    Context = state.Context
    try {
      let content = state.TryBuild(size, forceRebuild, out var skipped)
      if skipped {
        state.ContextReads.Commit(true)
        state.Dirty = false
        state.DirtyCause = LayoutCause.None
        return false
      }
      diffChildren(node, []Blob{ content!! })
      state.ContextReads.Commit(false)
      state.Dirty = false
      state.DirtyCause = LayoutCause.None
      return true
    } catch (error Exception) {
      state.ContextReads.Cancel()
      state.Dirty = !CatchContentError(node, state.CallbackOwner, error)
      if state.Dirty { rethrow }
      return false
    } finally { Context = previousContext }
  }
}
