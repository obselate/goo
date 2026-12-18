package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Runtime.ExceptionServices

/// Selects the effects allowed or accepted by a drag operation.
@Flags
public enum DragEffect { None = 0; Copy = 1; Move = 2 }

/// Identifies a drop-target lifecycle callback.
public enum DragEventKind { Enter; Move; Leave; Drop }

/// Identifies how a drag operation ended.
public enum DragEndKind { Dropped; Canceled }

/// Holds the consumer-owned value, allowed effects, optional native representations, and offered OS formats.
public class DragData {
  private var offeredFormats IReadOnlyList[string]?
  /// Gets the consumer-owned payload. For inbound OS drops, this is TransferData (empty during preview).
  public prop Value object { get; }
  /// Gets the effects that a target may select.
  public prop AllowedEffects DragEffect { get; }
  /// Gets the owned MIME and URI representations offered to or received from external targets.
  public prop Transfer TransferData? { get; init; }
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
    let bits = int32(allowedEffects)
    if bits <= 0 || (bits & ~int32(3)) != 0 { throw ArgumentOutOfRangeException("allowedEffects") }
    Value = value
    AllowedEffects = allowedEffects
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
  /// Reports whether this callback is a preview before final native OS drop payloads are materialized.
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
public class DragSource {
  /// Gets the callback invoked at the pointer threshold or by PlatformInput.BeginDrag.
  public prop Create((DragStartEvent) -> DragData?) { get; }
  /// Gets the optional callback invoked after the operation terminates.
  public prop End Action[DragEndEvent]? { get; }

  /// Creates a source descriptor.
  /// @param create callback that creates or rejects drag data when a drag begins
  /// @param end optional terminal callback
  public init(create((DragStartEvent) -> DragData?), end Action[DragEndEvent]? = nil) {
    ArgumentNullException.ThrowIfNull(create)
    Create = create
    End = end
  }
}

/// Defines negotiation, lifecycle callbacks, and optional native OS drop formats for a drop target.
public class DropTarget {
  private var formats IReadOnlyList[string] = Array.Empty[string]()
  /// Gets the callback that selects one allowed effect or rejects the drag.
  public prop Query((DragEvent) -> DragEffect) { get; }
  /// Gets the optional enter, move, leave, and drop callback.
  public prop Changed Action[DragEvent]? { get; }
  /// Gets whether this target blocks ancestor fallback when its query rejects a drag.
  public prop StopAncestorRouting bool { get; }
  /// Gets or initializes whether this target automatically registers for external OS file drops.
  public prop AcceptFiles bool { get; init; }
  /// Gets or initializes exact external OS MIME formats registered while this target is mounted.
  public prop Formats IReadOnlyList[string] { get -> formats init -> formats = validateDropFormats(value) }

  /// Creates a target descriptor that can block rejected drops from ancestor targets.
  /// @param query callback that selects one allowed effect or None
  /// @param changed optional lifecycle callback
  /// @param stopAncestorRouting prevents ancestor fallback after this target rejects a drag
  public init(query((DragEvent) -> DragEffect), changed Action[DragEvent]? = nil) {
    ArgumentNullException.ThrowIfNull(query)
    Query = query
    Changed = changed
  }

  /// Creates a target descriptor that can block rejected drops from ancestor targets.
  /// @param query callback that selects one allowed effect or None
  /// @param changed optional lifecycle callback
  /// @param stopAncestorRouting prevents ancestor fallback after this target rejects a drag
  public init(query((DragEvent) -> DragEffect), changed Action[DragEvent]?, stopAncestorRouting bool) {
    ArgumentNullException.ThrowIfNull(query)
    Query = query
    Changed = changed
    StopAncestorRouting = stopAncestorRouting
  }

  internal func AcceptsNativeOffer(offeredFormats IReadOnlyList[string]) bool {
    if !AcceptFiles && formats.Count == 0 { return false }
    for offered in offeredFormats {
      if AcceptFiles && offered == "text/uri-list" { return true }
      for declared in formats { if declared == offered { return true } }
    }
    return false
  }

  shared {
    private func validateDropFormats(value IReadOnlyList[string]?) IReadOnlyList[string] {
      if value == nil || value.Count == 0 { return Array.Empty[string]() }
      if value.Count > 128 {
        throw ArgumentOutOfRangeException("value", "DropTarget formats cannot exceed 128 entries")
      }
      let copied = [value.Count]string
      let seen = HashSet[string](StringComparer.Ordinal)
      for i in 0 ... copied.Length {
        let fmt = value[i]
        TransferRepresentation.ValidateType(fmt)
        if !seen.Add(fmt) { throw ArgumentException("DropTarget MIME formats must be unique", "value") }
        copied[i] = fmt
      }
      return Array.AsReadOnly[string](copied)
    }
  }
}

internal func acceptedDragEffect(v DragEffect, allowed DragEffect) DragEffect ->
  (v == DragEffect.Copy || v == DragEffect.Move) && (int32(v) & int32(allowed)) != 0 ? v : DragEffect.None

internal class DragDropBinding {
  internal var Source DragSource?
  internal var Target DropTarget?
  internal func Empty() bool -> Source == nil && Target == nil
}

internal shared class DragDropMetadata {
  internal func Remove(n Node) {
    guard let st = n.InputCallbacksState else { return }
    st.DragDrop = nil
    InputCallbacks.PruneNodeCallbacks(n, st)
  }

  internal func BlobSource(b Blob) DragSource? -> b.Rare?.DragDrop?.Source
  internal func BlobTarget(b Blob) DropTarget? -> b.Rare?.DragDrop?.Target
  internal func Source(n Node) DragSource? -> n.HasSparseInputState ? n.InputCallbacksState?.DragDrop?.Source : nil
  internal func Target(n Node) DropTarget? -> n.HasSparseInputState ? n.InputCallbacksState?.DragDrop?.Target : nil
  internal func HasBlobBindings(b Blob) bool -> b.Rare?.DragDrop?.Empty() == false
  internal func HasNodeBindings(n Node) bool -> n.InputCallbacksState?.DragDrop?.Empty() == false
  internal func SetBlobSource(b Blob, v DragSource?) -> setBlob(b, v != nil, d -> { d.Source = v })
  internal func SetBlobTarget(b Blob, v DropTarget?) -> setBlob(b, v != nil, d -> { d.Target = v })

  private func setBlob(b Blob, has bool, apply Action[DragDropBinding]) {
    let cur = b.Rare?.DragDrop
    if cur == nil && !has { return }
    let d = cur ?? (b.EnsureRare().DragDrop ??= DragDropBinding())
    apply(d)
    if d.Empty() { if let rare = b.Rare { rare.DragDrop = nil } }
  }

  internal func Sync(n Node, b Blob) bool {
    let (src, dst) = (b.Rare?.DragDrop, n.InputCallbacksState?.DragDrop)
    if src == nil && dst == nil { return false }
    let changed = dst?.Source != src?.Source || dst?.Target != src?.Target
    if src == nil {
      Remove(n)
      return changed
    }
    let t = dst ?? (InputCallbacks.EnsureNodeCallbacks(n).DragDrop ??= DragDropBinding())
    t.Source = src.Source
    t.Target = src.Target
    return changed
  }
}

internal shared class DragTargetRouting {
  internal func Available(root Node, target Node) bool ->
    !target.Retired && containsPath(root, target) && canReceiveInput(target)
      && DragDropMetadata.Target(target) != nil

  internal func CreateEvent(data DragData, target Node, kind DragEventKind, x float32, y float32,
    modifiers KeyModifiers, allowedEffects DragEffect, effect DragEffect, pointerId int64,
    device PointerDevice, isPointer bool = true, isPreview bool = false) DragEvent? ->
    !inputSubLocalPt(target, x, y, out var pos) ? nil : DragEvent{
      Kind: kind, Data: data, PointerId: pointerId, Device: device, IsPointer: isPointer,
      Position: pos, WindowPosition: inputSubPt(x, y), Modifiers: modifiers,
      AllowedEffects: allowedEffects, Effect: effect, IsPreview: isPreview }

  internal func Query(root Node, path List[NodeMount], data DragData, x float32, y float32,
    modifiers KeyModifiers, pointerId int64, device PointerDevice, isPointer bool, isPreview bool,
    filterNativeOffer bool, onQueryDone Action?, stillValid(() -> bool),
    out effect DragEffect, out targetPos Point, out aborted bool) Node? {
    effect = DragEffect.None
    targetPos = Point{}
    aborted = false
    if path.Count == 0 || path[path.Count - 1].Current == nil
      || !canReceiveInput(path[path.Count - 1].Current!!) { return nil }
    var start = 0
    for i in path.Count ... 0 {
      if path[i - 1].Current?.FocusScopeBoundary == true {
        start = i - 1
        break
      }
    }
    for var i = path.Count; i > start; i-- {
      let mount = path[i - 1]
      guard let target = mount.Current, let desc = DragDropMetadata.Target(target)
        && Available(root, target) else { continue }
      if filterNativeOffer && data.OfferedFormats.Count > 0
        && !desc.AcceptsNativeOffer(data.OfferedFormats) { continue }
      guard let ev = CreateEvent(data, target, DragEventKind.Move, x, y, modifiers,
        data.AllowedEffects, DragEffect.None, pointerId, device, isPointer, isPreview) else { continue }
      let owner = CellOwnership.Within(root, target)
      var queried DragEffect
      let prevCtx = owner?.BeginCallback()
      try { queried = desc.Query(ev) }
      finally {
        owner?.EndCallback(prevCtx)
        onQueryDone?.Invoke()
      }
      if !stillValid() || (filterNativeOffer && mount.Current == nil) {
        aborted = true
        return nil
      }
      if mount.Current != nil && Available(root, target) {
        let accepted = acceptedDragEffect(queried, data.AllowedEffects)
        if accepted != DragEffect.None {
          effect = accepted
          targetPos = ev.Position
          return target
        }
        if desc.StopAncestorRouting { break }
      }
    }
    return nil
  }

  internal func Transition(root Node, prev Node?, selected Node?, notifyMove bool, stillValid(() -> bool),
    ref targetMount NodeMount, onLeave Action[Node], onDeliver Action[Node, DragEventKind]) {
    let selM = NodeMount(selected)
    if prev != selected {
      targetMount = NodeMount{}
      if let old = prev {
        onLeave(old)
        if !stillValid() { return }
      }
      if let next = selM.Current && Available(root, next) {
        targetMount = NodeMount(next)
        onDeliver(next, DragEventKind.Enter)
      }
    } else if let cur = selM.Current && notifyMove { onDeliver(cur, DragEventKind.Move) }
  }
}

@Flags
internal enum NativeTransferCapabilities {
  None = 0; FileDrop = 1; DropPreview = 2; OutboundData = 4; EffectNegotiation = 8; DataDrop = 16
}

private class InputSubNativeDrop(data DragData) {
  internal var Data DragData = data
  internal var IsPreview bool = true
  internal var TargetMount NodeMount
  internal var X float32
  internal var Y float32
  internal var Modifiers KeyModifiers
  internal var Effect DragEffect
}

internal class NativeDropRouter(getRoot(() -> Node?), canReceive(() -> bool), invalidate Action) {
  private let path List[NodeMount] = List[NodeMount]()
  private var current InputSubNativeDrop?
  private var generation int64

  internal func RetainsInteraction(root Node) bool -> FocusScopes.Contains(root, current?.TargetMount.Current)

  internal func Begin(data DragData, x float32, y float32, modifiers KeyModifiers) DragEffect {
    let ver = generation + 1
    Cancel()
    if generation != ver || !canReceive() { return DragEffect.None }
    let s = InputSubNativeDrop(data)
    current = s
    update(s, x, y, modifiers, true)
    return current == s ? s.Effect : DragEffect.None
  }

  internal func Move(x float32, y float32, modifiers KeyModifiers) DragEffect {
    guard let s = current else { return DragEffect.None }
    update(s, x, y, modifiers, true)
    return current == s ? s.Effect : DragEffect.None
  }

  internal func Complete(data DragData, x float32, y float32, modifiers KeyModifiers,
    accepted Action[DragEffect]? = nil) DragEffect {
    guard let s = current else { return DragEffect.None }
    s.Data = data
    s.IsPreview = false
    update(s, x, y, modifiers, false)
    if current != s { return DragEffect.None }
    guard let root = getRoot(), let target = s.TargetMount.Current else {
      Cancel()
      return DragEffect.None
    }
    current = nil
    generation++
    if !canReceive() || !DragTargetRouting.Available(root, target) { return DragEffect.None }
    let mount = NodeMount(target)
    accepted?.Invoke(s.Effect)
    if mount.Current != nil { notify(root, s, target, DragEventKind.Drop, s.Effect) }
    return s.Effect
  }

  internal func Cancel() {
    let prev = current
    current = nil
    generation++
    if let s = prev, let t = s.TargetMount.Current, let root = getRoot()
      && DragTargetRouting.Available(root, t) { notify(root, s, t, DragEventKind.Leave, DragEffect.None) }
  }

  internal func Validate() {
    guard let s = current else { return }
    let root = getRoot()
    if root == nil || !canReceive()
      || (s.TargetMount.Current != nil && !DragTargetRouting.Available(root, s.TargetMount.Current!!)) {
      Cancel()
    }
  }

  private func update(s InputSubNativeDrop, x float32, y float32, mods KeyModifiers, moved bool) {
    guard let root = getRoot() && canReceive() && Single.IsFinite(x) && Single.IsFinite(y) else {
      Cancel()
      return
    }
    s.X = x
    s.Y = y
    s.Modifiers = mods
    try {
      path.Clear()
      hitChainInto(root, x, y, path)
      let valid = () -> current == s && canReceive()
      let selected = DragTargetRouting.Query(root, path, s.Data, x, y, mods, -1L,
        PointerDevice.Mouse, true, s.IsPreview, true, invalidate, valid, out var eff, out _, out var aborted)
      if aborted || current != s { return }
      let prev = s.TargetMount.Current
      s.Effect = eff
      DragTargetRouting.Transition(root, prev, selected, moved, valid, ref s.TargetMount, old -> {
        if DragTargetRouting.Available(root, old) { notify(root, s, old, DragEventKind.Leave, DragEffect.None) }
      }, (t, k) -> notify(root, s, t, k, s.Effect))
    } catch (e Exception) {
      if current == s { try { Cancel() } catch (_ Exception) { } }
      ExceptionDispatchInfo.Capture(e).Throw()
    } finally { path.Clear() }
  }

  private func notify(root Node, s InputSubNativeDrop, target Node, kind DragEventKind, eff DragEffect) {
    guard let desc = DragDropMetadata.Target(target),
      let ev = DragTargetRouting.CreateEvent(s.Data, target, kind, s.X, s.Y, s.Modifiers,
        s.Data.AllowedEffects, eff, -1L, PointerDevice.Mouse, true, s.IsPreview) else { return }
    try { CallbackDispatch.Invoke(desc.Changed, ev, CellOwnership.Within(root, target)) }
    finally { invalidate() }
  }
}
