package Goo

import System
import System.Collections.Generic
import System.Threading

/// Identifies a typed child layout trait attached to a Blob and queried from LayoutContext during custom layout.
/// @typeparam T The trait value type.
public class LayoutKey[T any] {
  internal let Id int32 = LayoutTraitIds.Next()
  internal let DefaultValue T

  /// Creates a layout trait key whose default value is the default of T.
  public init() {
    DefaultValue = default(T)
  }

  /// Creates a layout trait key with an explicit fallback value used when a child omits the trait.
  /// @param defaultValue The value returned when a child does not declare this trait.
  public init(defaultValue T) {
    DefaultValue = defaultValue
  }

  /// Gets the fallback value returned when a child does not declare this trait.
  public prop Default T { get -> DefaultValue }

  /// Attaches or replaces this trait on child and returns child for fluent composition.
  public func Set[TBlob Blob](child TBlob, value T) TBlob {
    if Object.ReferenceEquals(child, nil) { throw ArgumentNullException("child") }
    child.CheckMutable()
    LayoutTraits.SetBlob(child, this, value)
    return child
  }

  /// Reads this trait from child, or returns Default when absent.
  /// @param child The child blob to inspect.
  /// @returns The attached value or Default when absent.
  public func Get(child Blob) T {
    if Object.ReferenceEquals(child, nil) { throw ArgumentNullException("child") }
    LayoutTraits.TryGetBlob[T](child, this, out var value)
    return value
  }

  /// Reports whether this trait is explicitly declared on child.
  /// @param child The child blob to inspect.
  /// @returns True when child declares this trait.
  public func Has(child Blob) bool {
    if Object.ReferenceEquals(child, nil) { throw ArgumentNullException("child") }
    return LayoutTraits.TryGetBlob[T](child, this, out _)
  }

  /// Removes this trait from child.
  /// @returns True when the trait was present and removed.
  public func Clear(child Blob) bool {
    if Object.ReferenceEquals(child, nil) { throw ArgumentNullException("child") }
    child.CheckMutable()
    return LayoutTraits.ClearBlob[T](child, this)
  }
}

internal class LayoutTraitIds {
  shared {
    private var next int32

    internal func Next() int32 -> Interlocked.Increment(ref next)
  }
}

internal abstract class LayoutTraitValue {
  internal let KeyId int32

  internal init(keyId int32) {
    KeyId = keyId
  }

  internal open func Matches(other LayoutTraitValue) bool;
}

internal sealed class LayoutTraitValue[T any] : LayoutTraitValue {
  internal let Value T

  internal init(keyId int32, value T) : base(keyId) {
    Value = value
  }

  internal override func Matches(other LayoutTraitValue) bool {
    guard let typed = other as LayoutTraitValue[T] else { return false }
    return EqualityComparer[T].Default.Equals(Value, typed.Value)
  }
}

internal class LayoutTraits {
  shared {
    private let dockEdgeTraits []LayoutTraitValue[DockEdge] = buildDockEdgeTraits()

    private func buildDockEdgeTraits() []LayoutTraitValue[DockEdge] {
      let keyId = Dock.Edge.Id
      return []LayoutTraitValue[DockEdge]{
        LayoutTraitValue[DockEdge](keyId, DockEdge.Start),
        LayoutTraitValue[DockEdge](keyId, DockEdge.End),
        LayoutTraitValue[DockEdge](keyId, DockEdge.Top),
        LayoutTraitValue[DockEdge](keyId, DockEdge.Bottom),
        LayoutTraitValue[DockEdge](keyId, DockEdge.Left),
        LayoutTraitValue[DockEdge](keyId, DockEdge.Right),
        LayoutTraitValue[DockEdge](keyId, DockEdge.Fill),
      }
    }

    private func findIndex(entries List[LayoutTraitValue], keyId int32) int32 {
      for i in 0 ... entries.Count {
        if entries[i].KeyId == keyId { return i }
      }
      return -1
    }

    private func setStorage(storage object?, entry LayoutTraitValue) object {
      if storage == nil { return entry }
      if let single = storage as LayoutTraitValue {
        if single.KeyId == entry.KeyId { return entry }
        let list = List[LayoutTraitValue](2)
        list.Add(single)
        list.Add(entry)
        return list
      }
      let list = (storage as List[LayoutTraitValue])!!
      let index = findIndex(list, entry.KeyId)
      if index >= 0 {
        list[index] = entry
      } else {
        list.Add(entry)
      }
      return list
    }

    private func tryGetStorage[T any](storage object?, key LayoutKey[T], out value T) bool {
      if let single = storage as LayoutTraitValue {
        if single.KeyId == key.Id {
          value = (single as LayoutTraitValue[T])!!.Value
          return true
        }
      } else if let list = storage as List[LayoutTraitValue] {
        let index = findIndex(list, key.Id)
        if index >= 0 {
          value = (list[index] as LayoutTraitValue[T])!!.Value
          return true
        }
      }
      value = key.DefaultValue
      return false
    }

    private func storageMatches(a object?, b object?) bool {
      if Object.ReferenceEquals(a, b) { return true }
      if a == nil || b == nil { return false }
      if let sa = a as LayoutTraitValue {
        if let sb = b as LayoutTraitValue {
          return sa.KeyId == sb.KeyId && sa.Matches(sb)
        }
        return false
      }
      guard let la = a as List[LayoutTraitValue], let lb = b as List[LayoutTraitValue] else {
        return false
      }
      if la.Count != lb.Count { return false }
      for i in 0 ... la.Count {
        let entry = la[i]
        let index = findIndex(lb, entry.KeyId)
        if index < 0 || !entry.Matches(lb[index]) { return false }
      }
      return true
    }

    private func snapshotStorage(source object) object {
      if source is LayoutTraitValue { return source }
      let list = (source as List[LayoutTraitValue])!!
      let copy = List[LayoutTraitValue](list.Count)
      for i in 0 ... list.Count {
        copy.Add(list[i])
      }
      return copy
    }

    internal func SetDockEdgeBlob(blob Blob, edge DockEdge) {
      let rare = blob.EnsureRare()
      let index = int32(edge)
      let entry = index >= 0 && index < dockEdgeTraits.Length
        ? dockEdgeTraits[index]
        : LayoutTraitValue[DockEdge](Dock.Edge.Id, edge)
      rare.LayoutTraits = setStorage(rare.LayoutTraits, entry)
      blob.HasLayoutTraits = true
    }

    internal func SetBlob[T any](blob Blob, key LayoutKey[T], value T) {
      let rare = blob.EnsureRare()
      rare.LayoutTraits = setStorage(rare.LayoutTraits, LayoutTraitValue[T](key.Id, value))
      blob.HasLayoutTraits = true
    }

    internal func TryGetBlob[T any](blob Blob, key LayoutKey[T], out value T) bool ->
      tryGetStorage(blob.Rare?.LayoutTraits, key, out value)

    internal func ClearBlob[T any](blob Blob, key LayoutKey[T]) bool {
      guard let rare = blob.Rare, let storage = rare.LayoutTraits else { return false }
      if let single = storage as LayoutTraitValue {
        if single.KeyId != key.Id { return false }
        rare.LayoutTraits = nil
        blob.HasLayoutTraits = false
        return true
      }
      let list = (storage as List[LayoutTraitValue])!!
      let index = findIndex(list, key.Id)
      if index < 0 { return false }
      list.RemoveAt(index)
      if list.Count == 0 {
        rare.LayoutTraits = nil
        blob.HasLayoutTraits = false
      } else if list.Count == 1 {
        rare.LayoutTraits = list[0]
      }
      return true
    }

    internal func SnapshotOrNil(source object?) object? {
      guard let value = source else { return nil }
      return snapshotStorage(value)
    }

    internal func Merge(outer object?, inner object?) object? {
      if outer == nil { return inner }
      if inner == nil { return outer }
      var merged = snapshotStorage(inner)
      if let single = outer as LayoutTraitValue {
        return setStorage(merged, single)
      }
      let list = (outer as List[LayoutTraitValue])!!
      for i in 0 ... list.Count {
        merged = setStorage(merged, list[i])
      }
      return merged
    }

    internal func TryGetNode[T any](node Node, key LayoutKey[T], out value T) bool {
      if let slot = node.SlotLayoutTraitValues {
        if tryGetStorage(slot, key, out value) { return true }
      }
      return tryGetStorage(node.LayoutTraitValues, key, out value)
    }

    internal func Sync(node Node, blob Blob) bool {
      guard let source = blob.Rare?.LayoutTraits else {
        if node.LayoutTraitValues == nil { return false }
        node.LayoutTraitValues = nil
        node.HasLayoutTraits = node.SlotLayoutTraitValues != nil
        return true
      }
      if storageMatches(node.LayoutTraitValues, source) { return false }
      node.LayoutTraitValues = snapshotStorage(source)
      node.HasLayoutTraits = true
      return true
    }

    internal func SyncSlot(node Node, slotTraits object?) bool {
      guard let source = slotTraits else {
        if node.SlotLayoutTraitValues == nil { return false }
        node.SlotLayoutTraitValues = nil
        node.HasLayoutTraits = node.LayoutTraitValues != nil
        return true
      }
      if storageMatches(node.SlotLayoutTraitValues, source) { return false }
      node.SlotLayoutTraitValues = snapshotStorage(source)
      node.HasLayoutTraits = true
      return true
    }

    internal func Remove(node Node) {
      if !node.HasLayoutTraits { return }
      node.LayoutTraitValues = nil
      node.SlotLayoutTraitValues = nil
      node.HasLayoutTraits = false
    }
  }
}
