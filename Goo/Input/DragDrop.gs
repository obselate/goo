package Goo

import Goo.Embedding
import System
import System.Collections.Generic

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

/// Holds the consumer-owned value, allowed effects, optional native representations, and offered OS formats.
public sealed class DragData {
  private let value object
  private let allowedEffects DragEffect
  private var nativeData TransferData?
  private var offeredFormats IReadOnlyList[string]?
  /// Gets the consumer-owned payload. For inbound OS drops, this is TransferData (empty during preview).
  public prop Value object{ get -> value }
  /// Gets the effects that a target may select.
  public prop AllowedEffects DragEffect{ get -> allowedEffects }
  /// Gets the owned MIME and URI representations offered to or received from native targets.
  public prop NativeData TransferData? {
    get -> nativeData
    init -> nativeData = value
  }
  /// Gets the MIME format names offered by an external OS drag, or empty for in-app drags.
  public prop OfferedFormats IReadOnlyList[string] {
    get -> offeredFormats ?? Array.Empty[string]()
    internal init -> offeredFormats = value
  }

  /// Creates drag data for a non-null payload and one or more allowed effects.
  /// @param value consumer-owned payload retained for the drag lifetime
  /// @param allowedEffects effects that a target may select
  public init(value object, allowedEffects DragEffect) {
    if Object.ReferenceEquals(value, nil) { throw ArgumentNullException("value") }
    this.value = value
    this.allowedEffects = requireAllowedDragEffects(allowedEffects)
  }
}

/// Describes the source position and input when an in-app drag begins.
public struct DragStartEvent {
  /// Reports whether a pointer started this drag. PointerId and Device apply only when true.
  public prop IsPointer bool { get; internal init; }
  /// Gets the stable pointer identifier.
  public prop PointerId int64 { get; internal init; }
  /// Gets the pointer device type.
  public prop Device PointerDevice { get; internal init; }
  /// Gets the modifier keys held at the threshold.
  public prop Modifiers KeyModifiers { get; internal init; }
  /// Gets the pointer position in source-local coordinates.
  public prop Position Point { get; internal init; }
  /// Gets the pointer position in logical window coordinates.
  public prop WindowPosition Point { get; internal init; }
}

/// Describes one callback in the lifetime of an accepting drop target.
public struct DragEvent {
  /// Reports whether a pointer started this drag. PointerId and Device apply only when true.
  public prop IsPointer bool { get; internal init; }
  /// Gets the lifecycle phase.
  public prop Kind DragEventKind { get; internal init; }
  /// Gets the drag data.
  public prop Data DragData { get; internal init; }
  /// Gets the stable pointer identifier.
  public prop PointerId int64 { get; internal init; }
  /// Gets the pointer device type.
  public prop Device PointerDevice { get; internal init; }
  /// Gets the modifier keys held for this callback.
  public prop Modifiers KeyModifiers { get; internal init; }
  /// Gets the pointer position in target-local coordinates.
  public prop Position Point { get; internal init; }
  /// Gets the pointer position in logical window coordinates.
  public prop WindowPosition Point { get; internal init; }
  /// Gets the effects allowed by the source.
  public prop AllowedEffects DragEffect { get; internal init; }
  /// Gets the effect selected by this target, or None while querying.
  public prop Effect DragEffect { get; internal init; }
  /// Reports whether this callback is a preview before final native OS drop payload bytes or file URIs are materialized.
  public prop IsPreview bool { get; internal init; }
}

/// Describes the terminal source callback for an in-app or native drag.
public struct DragEndEvent {
  /// Gets how the operation ended.
  public prop Kind DragEndKind { get; internal init; }
  /// Gets the completed effect, or None when canceled.
  public prop Effect DragEffect { get; internal init; }
  /// Gets whether an accepted Move requires application-owned source cleanup.
  /// Goo never deletes source data or files.
  public prop SourceRemovalRequired bool { get; internal init; }
}

/// Defines data creation and terminal notification for a drag source.
public sealed class DragSource {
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

/// Defines negotiation, lifecycle callbacks, and optional native OS drop formats for a drop target.
public sealed class DropTarget {
  private let query((DragEvent) -> DragEffect)
  private let changed Action[DragEvent]?
  private let stopAncestorRouting bool
  private var acceptFiles bool
  private var formats IReadOnlyList[string] = Array.Empty[string]()
  /// Gets the callback that selects one allowed effect or rejects the drag.
  public prop Query((DragEvent) -> DragEffect) { get -> query }
  /// Gets the optional enter, move, leave, and drop callback.
  public prop Changed Action[DragEvent]? { get -> changed }
  /// Gets whether this target blocks ancestor fallback when its query rejects a drag.
  public prop StopAncestorRouting bool { get -> stopAncestorRouting }
  /// Gets or initializes whether this target automatically registers for external OS file drops.
  public prop AcceptFiles bool {
    get -> acceptFiles
    init -> acceptFiles = value
  }
  /// Gets or initializes exact external OS MIME formats automatically registered while this target is mounted.
  public prop Formats IReadOnlyList[string] {
    get -> formats
    init -> formats = validateDropFormats(value)
  }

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

  internal func AcceptsNativeOffer(offeredFormats IReadOnlyList[string]) bool {
    if !acceptFiles && formats.Count == 0 { return false }
    for offered in offeredFormats {
      if acceptFiles && offered == "text/uri-list" { return true }
      for declared in formats {
        if declared == offered { return true }
      }
    }
    return false
  }

  shared {
    private func validateDropFormats(value IReadOnlyList[string]?) IReadOnlyList[string] {
      if value == nil || value.Count == 0 { return Array.Empty[string]() }
      if value.Count > 128 { throw ArgumentOutOfRangeException("value", "DropTarget formats cannot exceed 128 entries") }
      let copied = [value.Count]string
      let seen = HashSet[string](StringComparer.Ordinal)
      for i in 0 ... copied.Length {
        let format = value[i]
        TransferRepresentation.ValidateType(format)
        if !seen.Add(format) { throw ArgumentException("DropTarget MIME formats must be unique", "value") }
        copied[i] = format
      }
      return Array.AsReadOnly[string](copied)
    }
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
    internal func Remove(node Node) {
      guard let state = node.InputCallbacksState else { return }
      state.DragDrop = nil
      InputCallbacks.PruneNodeCallbacks(node, state)
    }

    internal func SetBlobSource(blob Blob, value DragSource?) {
      guard let binding = blobBinding(blob, value != nil) else { return }
      binding.Source = value
      finishBlob(blob, binding)
    }

    internal func BlobSource(blob Blob) DragSource ? -> blob.Rare?.DragDrop?.Source

    internal func SetBlobTarget(blob Blob, value DropTarget?) {
      guard let binding = blobBinding(blob, value != nil) else { return }
      binding.Target = value
      finishBlob(blob, binding)
    }

    internal func BlobTarget(blob Blob) DropTarget ? -> blob.Rare?.DragDrop?.Target

    internal func Sync(node Node, blob Blob) bool {
      let source = blob.Rare?.DragDrop
      let destination = node.InputCallbacksState?.DragDrop
      if source == nil && destination == nil { return false }
      let sourceChanged = destination?.Source != source?.Source
      let targetChanged = destination?.Target != source?.Target
      if source == nil {
        if let state = node.InputCallbacksState {
          state.DragDrop = nil
          InputCallbacks.PruneNodeCallbacks(node, state)
        }
        return sourceChanged || targetChanged
      }
      if let current = destination {
        current.Source = source?.Source
        current.Target = source?.Target
      } else {
        let created = DragDropBinding()
        created.Source = source?.Source
        created.Target = source?.Target
        InputCallbacks.EnsureNodeCallbacks(node).DragDrop = created
      }
      return sourceChanged || targetChanged
    }

    internal func Source(node Node) DragSource ? -> nodeBinding(node)?.Source

    internal func Target(node Node) DropTarget ? -> nodeBinding(node)?.Target

    internal func HasBlobBindings(blob Blob) bool ->
      if let value = blob.Rare?.DragDrop { !value.Empty() } else { false }

    internal func HasNodeBindings(node Node) bool ->
      if let value = node.InputCallbacksState?.DragDrop { !value.Empty() } else { false }

    private func blobBinding(blob Blob, create bool) DragDropBinding? {
      if let existing = blob.Rare?.DragDrop { return existing }
      if !create { return nil }
      let created = DragDropBinding()
      blob.EnsureRare().DragDrop = created
      return created
    }

    private func finishBlob(blob Blob, value DragDropBinding) {
      if value.Empty() {
        if let rare = blob.Rare { rare.DragDrop = nil }
      }
    }

    private func nodeBinding(node Node) DragDropBinding? ->
      node.HasSparseInputState ? node.InputCallbacksState?.DragDrop : nil
  }
}
