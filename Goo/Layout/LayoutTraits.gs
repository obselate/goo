package Goo

import System
import System.Collections.Generic
import System.Threading

/// Identifies a typed child layout trait attached to a Blob and queried from LayoutContext during custom layout.
/// @typeparam T The trait value type.
public class LayoutKey[T any] {
  internal let Id int32 = LayoutTraits.NextKeyId()
  internal let DefaultValue T
  private let hasDefault bool

  /// Creates a layout trait key without a default value.
  public init() { DefaultValue = default(T) }

  /// Creates a layout trait key with an explicit fallback value used when a child omits the trait.
  /// @param defaultValue The value returned when a child does not declare this trait.
  public init(defaultValue T) {
    DefaultValue = defaultValue
    hasDefault = true
  }

  /// Gets the fallback value returned when a child does not declare this trait.
  /// @exception InvalidOperationException when the key has no default value.
  public prop Default T {
    get -> hasDefault ? DefaultValue : throw InvalidOperationException(
      "LayoutKey[${typeof(T).Name}] has no value: set it on the child or give the key a default value.")
  }

  private func checkChild(child Blob) {
    if Object.ReferenceEquals(child, nil) { throw ArgumentNullException("child") }
  }

  /// Attaches or replaces this trait on child and returns child for fluent composition.
  public func Set[TBlob Blob](child TBlob, value T) TBlob {
    checkChild(child)
    child.CheckMutable()
    LayoutTraits.SetBlob(child, this, value)
    return child
  }

  /// Reads this trait from child, or returns Default when absent.
  /// @param child The child blob to inspect.
  /// @returns The attached value or Default when absent.
  /// @exception InvalidOperationException when absent and the key has no default value.
  public func Get(child Blob) T {
    checkChild(child)
    return LayoutTraits.TryGetBlob[T](child, this, out var value) ? value : Default
  }

  /// Reports whether this trait is explicitly declared on child.
  /// @param child The child blob to inspect.
  /// @returns True when child declares this trait.
  public func Has(child Blob) bool {
    checkChild(child)
    return LayoutTraits.TryGetBlob[T](child, this, out _)
  }

  /// Removes this trait from child.
  /// @returns True when the trait was present and removed.
  public func Clear(child Blob) bool {
    checkChild(child)
    child.CheckMutable()
    return LayoutTraits.ClearBlob[T](child, this)
  }
}

internal abstract class LayoutTraitValue {
  internal let KeyId int32
  internal init(keyId int32) { KeyId = keyId }
  internal open func Matches(other LayoutTraitValue) bool;
}

internal sealed class LayoutTraitValue[T any] : LayoutTraitValue {
  internal let Value T
  internal init(keyId int32, value T) : base(keyId) { Value = value }

  internal override func Matches(other LayoutTraitValue) bool ->
    if other is LayoutTraitValue[T] t { EqualityComparer[T].Default.Equals(Value, t.Value) } else { false }
}

internal class LayoutTraits {
  shared {
    private var nextKeyId int32
    internal func NextKeyId() int32 -> Interlocked.Increment(ref nextKeyId)

    private let dockEdgeTraits []LayoutTraitValue[DockEdge] = buildDockEdgeTraits()

    private func buildDockEdgeTraits() []LayoutTraitValue[DockEdge] {
      let arr = [7]LayoutTraitValue[DockEdge]
      for i in 0 ... 7 { arr[i] = LayoutTraitValue[DockEdge](Dock.Edge.Id, DockEdge(i)) }
      return arr
    }

    private func findIndex(entries List[LayoutTraitValue], keyId int32) int32 {
      for i in 0 ... entries.Count { if entries[i].KeyId == keyId { return i } }
      return -1
    }

    private func setStorage(storage object?, entry LayoutTraitValue) object {
      if storage == nil { return entry }
      if let s = storage as LayoutTraitValue {
        if s.KeyId == entry.KeyId { return entry }
        let list = List[LayoutTraitValue](2)
        list.Add(s)
        list.Add(entry)
        return list
      }
      let list = (storage as List[LayoutTraitValue])!!
      let idx = findIndex(list, entry.KeyId)
      if idx >= 0 { list[idx] = entry } else { list.Add(entry) }
      return list
    }

    private func findEntry(storage object?, keyId int32) LayoutTraitValue? {
      if let s = storage as LayoutTraitValue { return if s.KeyId == keyId { s } else { nil } }
      if let list = storage as List[LayoutTraitValue] {
        let i = findIndex(list, keyId)
        if i >= 0 { return list[i] }
      }
      return nil
    }

    private func tryGetStorage[T any](storage object?, key LayoutKey[T], out value T) bool {
      if let entry = findEntry(storage, key.Id) {
        value = (entry as LayoutTraitValue[T])!!.Value
        return true
      }
      value = key.DefaultValue
      return false
    }

    private func storageMatches(a object?, b object?) bool {
      if Object.ReferenceEquals(a, b) { return true }
      if a == nil || b == nil { return false }
      if let sa = a as LayoutTraitValue {
        return if let sb = b as LayoutTraitValue { sa.KeyId == sb.KeyId && sa.Matches(sb) } else { false }
      }
      guard let la = a as List[LayoutTraitValue], let lb = b as List[LayoutTraitValue] else { return false }
      if la.Count != lb.Count { return false }
      for i in 0 ... la.Count {
        let idx = findIndex(lb, la[i].KeyId)
        if idx < 0 || !la[i].Matches(lb[idx]) { return false }
      }
      return true
    }

    private func snapshotStorage(source object) object ->
      source is LayoutTraitValue ? source : List[LayoutTraitValue]((source as List[LayoutTraitValue])!!)

    private func putBlob(blob Blob, entry LayoutTraitValue) {
      blob.EnsureRare().LayoutTraits = setStorage(blob.Rare?.LayoutTraits, entry)
      blob.HasLayoutTraits = true
    }

    internal func SetDockEdgeBlob(blob Blob, edge DockEdge) {
      let i = int32(edge)
      putBlob(blob, i >= 0 && i < dockEdgeTraits.Length
        ? dockEdgeTraits[i] : LayoutTraitValue[DockEdge](Dock.Edge.Id, edge))
    }

    internal func SetBlob[T any](blob Blob, key LayoutKey[T], value T) {
      putBlob(blob, LayoutTraitValue[T](key.Id, value))
    }

    internal func TryGetBlob[T any](blob Blob, key LayoutKey[T], out value T) bool ->
      tryGetStorage(blob.Rare?.LayoutTraits, key, out value)

    internal func ClearBlob[T any](blob Blob, key LayoutKey[T]) bool {
      guard let rare = blob.Rare, let storage = rare.LayoutTraits else { return false }
      if let s = storage as LayoutTraitValue {
        if s.KeyId != key.Id { return false }
        rare.LayoutTraits = nil
      } else {
        let list = (storage as List[LayoutTraitValue])!!
        let idx = findIndex(list, key.Id)
        if idx < 0 { return false }
        list.RemoveAt(idx)
        if list.Count == 0 { rare.LayoutTraits = nil }
        else if list.Count == 1 { rare.LayoutTraits = list[0] }
      }
      blob.HasLayoutTraits = rare.LayoutTraits != nil
      return true
    }

    internal func SnapshotOrNil(source object?) object? ->
      if let v = source { snapshotStorage(v) } else { nil }

    internal func Merge(outer object?, inner object?) object? {
      if outer == nil { return inner }
      if inner == nil { return outer }
      var merged = snapshotStorage(inner)
      if let s = outer as LayoutTraitValue { return setStorage(merged, s) }
      let list = (outer as List[LayoutTraitValue])!!
      for i in 0 ... list.Count { merged = setStorage(merged, list[i]) }
      return merged
    }

    internal func TryGetNode[T any](node Node, key LayoutKey[T], out value T) bool ->
      (node.SlotLayoutTraitValues != nil && tryGetStorage(node.SlotLayoutTraitValues, key, out value))
        || tryGetStorage(node.LayoutTraitValues, key, out value)

    private func syncField(ref target object?, other object?, source object?, n Node) bool {
      guard let src = source else {
        if target == nil { return false }
        target = nil
        n.HasLayoutTraits = other != nil
        return true
      }
      if storageMatches(target, src) { return false }
      target = snapshotStorage(src)
      n.HasLayoutTraits = true
      return true
    }

    internal func Sync(node Node, blob Blob) bool ->
      syncField(ref node.LayoutTraitValues, node.SlotLayoutTraitValues, blob.Rare?.LayoutTraits, node)

    internal func SyncSlot(node Node, slotTraits object?) bool ->
      syncField(ref node.SlotLayoutTraitValues, node.LayoutTraitValues, slotTraits, node)

    internal func Remove(node Node) {
      if !node.HasLayoutTraits { return }
      node.LayoutTraitValues = nil
      node.SlotLayoutTraitValues = nil
      node.HasLayoutTraits = false
    }
  }
}
