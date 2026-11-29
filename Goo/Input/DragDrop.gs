package Goo

import System
import System.Runtime.CompilerServices

/// Selects the effects allowed or accepted by a drag operation.
@Flags
public enum DragEffect {
  None = 0;
  Copy = 1;
  Move = 2;
}

/// Identifies a drop-target lifecycle callback.
public enum DragEventKind { Enter; Move; Leave; Drop }

/// Identifies how a drag operation ended.
public enum DragEndKind { Dropped; Canceled }

/// Holds the consumer-owned value, allowed effects and optional native representations.
public class DragData {
  private let value object
  private let allowedEffects DragEffect
  private let nativeFiles NativeFileDrag?
  private var nativeData TransferData?
  /// Gets the consumer-owned payload.
  public prop Value object{ get -> value }
  /// Gets the effects that a target may select.
  public prop AllowedEffects DragEffect{ get -> allowedEffects }
  /// Gets the optional native file representation offered after a pointer leaves the window.
  public prop NativeFiles NativeFileDrag?{ get -> nativeFiles }
  /// Gets the owned MIME and URI representations offered to native targets.
  /// Cannot be combined with NativeFiles.
  public prop NativeData TransferData? {
    get -> nativeData
    init {
      if value != nil && nativeFiles != nil { throw ArgumentException("Use NativeData or NativeFiles, not both", "value") }
      nativeData = value
    }
  }

  /// Creates drag data for a non-null payload and one or more allowed effects.
  /// @param value consumer-owned payload retained for the drag lifetime
  /// @param allowedEffects effects that a target may select
  public init(value object, allowedEffects DragEffect) {
    if Object.ReferenceEquals(value, nil) { throw ArgumentNullException("value") }
    this.value = value
    this.allowedEffects = requireAllowedDragEffects(allowedEffects)
    nativeFiles = nil
  }

  /// Creates drag data with an optional native file representation.
  /// @param value consumer-owned payload retained for the drag lifetime
  /// @param allowedEffects effects that a target may select
  /// @param nativeFiles optional absolute local file paths for a native Copy offer when the pointer leaves the window. NativeTransferCapabilities reports host support.
  public init(value object, allowedEffects DragEffect, nativeFiles NativeFileDrag?) {
    if Object.ReferenceEquals(value, nil) { throw ArgumentNullException("value") }
    this.value = value
    this.allowedEffects = requireAllowedDragEffects(allowedEffects)
    if nativeFiles != nil && (this.allowedEffects & DragEffect.Copy) == DragEffect.None {
      throw ArgumentException("Native file offers require Copy", "allowedEffects")
    }
    this.nativeFiles = nativeFiles
  }
}

/// Describes the source position and input when an in-app drag begins.
public struct DragStartEvent {
  /// Reports whether a pointer started this drag. PointerId and Device apply only when true.
  public prop IsPointer bool{ get; init; }
  /// Gets the stable pointer identifier.
  public prop PointerId int64{ get; init; }
  /// Gets the pointer device type.
  public prop Device PointerDevice{ get; init; }
  /// Gets the modifier keys held at the threshold.
  public prop Modifiers KeyModifiers{ get; init; }
  /// Gets the pointer position in source-local coordinates.
  public prop Position Point{ get; init; }
  /// Gets the pointer position in logical window coordinates.
  public prop WindowPosition Point{ get; init; }
}

/// Describes one callback in the lifetime of an accepting drop target.
public struct DragEvent {
  /// Reports whether a pointer started this drag. PointerId and Device apply only when true.
  public prop IsPointer bool{ get; init; }
  /// Gets the lifecycle phase.
  public prop Kind DragEventKind{ get; init; }
  /// Gets the drag data.
  public prop Data DragData{ get; init; }
  /// Gets the stable pointer identifier.
  public prop PointerId int64{ get; init; }
  /// Gets the pointer device type.
  public prop Device PointerDevice{ get; init; }
  /// Gets the modifier keys held for this callback.
  public prop Modifiers KeyModifiers{ get; init; }
  /// Gets the pointer position in target-local coordinates.
  public prop Position Point{ get; init; }
  /// Gets the pointer position in logical window coordinates.
  public prop WindowPosition Point{ get; init; }
  /// Gets the effects allowed by the source.
  public prop AllowedEffects DragEffect{ get; init; }
  /// Gets the effect selected by this target, or None while querying.
  public prop Effect DragEffect{ get; init; }
}

/// Describes the terminal source callback for an in-app or native drag.
public struct DragEndEvent {
  /// Gets how the operation ended.
  public prop Kind DragEndKind{ get; init; }
  /// Gets the completed effect, or None when canceled.
  public prop Effect DragEffect{ get; init; }
  /// Gets Success for an accepted drop, Cancelled for cancellation, or the native failure.
  public prop Status DataTransferStatus { get; init; }
  /// Gets the bounded native failure message, or an empty string.
  public prop Error string { get; init; }
  /// Gets whether an accepted Move requires application-owned source cleanup.
  /// Goo never deletes source data or files.
  public prop SourceRemovalRequired bool { get; init; }
}

/// Defines data creation and terminal notification for a drag source.
public class DragSource {
  private let create((DragStartEvent) -> DragData?)
  private let end Action[DragEndEvent]?
  /// Gets the callback invoked at the pointer threshold or by PlatformInput.BeginDrag.
  public prop Create((DragStartEvent) -> DragData?) { get -> create }
  /// Gets the optional callback invoked after the operation terminates.
  public prop End Action[DragEndEvent]? { get -> end }

  /// Creates a source descriptor.
  /// @param create callback that creates or rejects drag data when a drag begins
  /// @param end optional terminal callback
  public init(create((DragStartEvent) -> DragData?), end Action[DragEndEvent]? = nil) {
    if create == nil { throw ArgumentNullException("create") }
    this.create = create
    this.end = end
  }
}

/// Defines negotiation and lifecycle callbacks for an in-app drop target.
public class DropTarget {
  private let query((DragEvent) -> DragEffect)
  private let changed Action[DragEvent]?
  private let stopAncestorRouting bool
  /// Gets the callback that selects one allowed effect or rejects the drag.
  public prop Query((DragEvent) -> DragEffect) { get -> query }
  /// Gets the optional enter, move, leave, and drop callback.
  public prop Changed Action[DragEvent]? { get -> changed }
  /// Gets whether this target blocks ancestor fallback when its query rejects a drag.
  public prop StopAncestorRouting bool { get -> stopAncestorRouting }

  /// Creates a target descriptor.
  /// @param query callback that selects one allowed effect or None
  /// @param changed optional lifecycle callback
  public init(query((DragEvent) -> DragEffect), changed Action[DragEvent]? = nil) {
    if query == nil { throw ArgumentNullException("query") }
    this.query = query
    this.changed = changed
    stopAncestorRouting = false
  }

  /// Creates a target descriptor that can block rejected drops from ancestor targets.
  /// @param query callback that selects one allowed effect or None
  /// @param changed optional lifecycle callback
  /// @param stopAncestorRouting prevents ancestor fallback after this target rejects a drag
  public init(query((DragEvent) -> DragEffect), changed Action[DragEvent]?,
    stopAncestorRouting bool) {
    if query == nil { throw ArgumentNullException("query") }
    this.query = query
    this.changed = changed
    this.stopAncestorRouting = stopAncestorRouting
  }
}

private func requireAllowedDragEffects(value DragEffect) DragEffect {
  let bits = int32(value)
  if bits <= 0 || (bits & ~int32(3)) != 0 {
    throw ArgumentOutOfRangeException("allowedEffects")
  }
  return value
}

internal func acceptedDragEffect(value DragEffect, allowed DragEffect) DragEffect {
  let bits = int32(value)
  if (bits != int32(DragEffect.Copy) && bits != int32(DragEffect.Move))
    || (bits & int32(allowed)) == 0 {
      return DragEffect.None
    }
  return value
}

internal class DragDropBinding {
  internal var Source DragSource?
  internal var Target DropTarget?

  internal func Empty() bool -> Source == nil && Target == nil
}

internal class DragDropMetadata {
  shared {
    private var blobValues ConditionalWeakTable[Blob, DragDropBinding]?
    private var nodeValues ConditionalWeakTable[Node, DragDropBinding]?

    internal func Remove(node Node) { nodeValues?.Remove(node) }

    internal func SetBlobSource(blob Blob, value DragSource?) {
      guard let binding = blobBinding(blob, value != nil) else { return }
      binding.Source = value
      finishBlob(blob, binding)
    }

    internal func BlobSource(blob Blob) DragSource ? -> blobBinding(blob, false)?.Source

    internal func SetBlobTarget(blob Blob, value DropTarget?) {
      guard let binding = blobBinding(blob, value != nil) else { return }
      binding.Target = value
      finishBlob(blob, binding)
    }

    internal func BlobTarget(blob Blob) DropTarget ? -> blobBinding(blob, false)?.Target

    internal func Sync(node Node, blob Blob) bool {
      var source DragDropBinding?
      if let table = blobValues {
        if table.TryGetValue(blob, out var blobBindingValue) { source = blobBindingValue }
      }
      var destination DragDropBinding?
      if let table = nodeValues {
        if table.TryGetValue(node, out var nodeBindingValue) { destination = nodeBindingValue }
      }
      if source == nil && destination == nil { return false }
      let sourceChanged = destination?.Source != source?.Source
      let targetChanged = destination?.Target != source?.Target
      if source == nil {
        nodeValues?.Remove(node)
        return sourceChanged || targetChanged
      }
      if let current = destination {
        current.Source = source?.Source
        current.Target = source?.Target
      } else {
        let created = DragDropBinding()
        created.Source = source?.Source
        created.Target = source?.Target
        nodeValues ??= ConditionalWeakTable[Node, DragDropBinding]()
        nodeValues!!.Add(node, created)
      }
      return sourceChanged || targetChanged
    }

    internal func Source(node Node) DragSource ? -> nodeBinding(node)?.Source

    internal func Target(node Node) DropTarget ? -> nodeBinding(node)?.Target

    internal func HasBlobBindings(blob Blob) bool {
      if let table = blobValues {
        return table.TryGetValue(blob, out var value) && !value.Empty()
      }
      return false
    }

    internal func HasNodeBindings(node Node) bool {
      if let table = nodeValues {
        return table.TryGetValue(node, out var value) && !value.Empty()
      }
      return false
    }

    private func blobBinding(blob Blob, create bool) DragDropBinding? {
      if let table = blobValues {
        if table.TryGetValue(blob, out var value) { return value }
      }
      if !create { return nil }
      let created = DragDropBinding()
      blobValues ??= ConditionalWeakTable[Blob, DragDropBinding]()
      blobValues!!.Add(blob, created)
      return created
    }

    private func finishBlob(blob Blob, value DragDropBinding) {
      if value.Empty() { blobValues?.Remove(blob) }
    }

    private func nodeBinding(node Node) DragDropBinding? {
      if !node.HasSparseInputState { return nil }
      if let table = nodeValues {
        if table.TryGetValue(node, out var value) { return value }
      }
      return nil
    }

  }
}
