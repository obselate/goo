package Goo

import System
import System.Collections.Generic
import System.Collections.ObjectModel
import System.Runtime.CompilerServices
import System.Threading

internal sealed class ObservableCollectionEntry {
  internal let Dep StateDependency = StateDependency()
  internal var CachedWrapper object?
}

/// Base class for shared domain stores with per-field and per-collection reactive tracking.
public abstract class Observable {
  private var anchor uint8
  private var whole StateDependency?
  private var fields Dictionary[nint, StateDependency]?
  private var collections Dictionary[object, ObservableCollectionEntry]?
  private var threadId int32
  private var boundWindow Window?

  /// Creates an observable store.
  protected init() { }

  private func bindContext() {
    let current = Environment.CurrentManagedThreadId
    var owner = Volatile.Read(&threadId)
    if owner == 0 { owner = Interlocked.CompareExchange(&threadId, current, 0) }
    if owner != 0 && owner != current {
      throw InvalidOperationException("Observable cannot be read by Cells on different UI threads.")
    }
    if let window = ContextEnvironment.Current.Window ?? Window.Current {
      Volatile.Write(&boundWindow, window)
    }
  }

  private func checkWrite() {
    let owner = Volatile.Read(&threadId)
    if owner != 0 && Environment.CurrentManagedThreadId != owner {
      throw InvalidOperationException("Observable writes require the UI thread of its first reader. Use Observable.Post from background threads.")
    }
    if Cell.IsBuilding {
      throw InvalidOperationException("Observable writes are not allowed during Build.")
    }
  }

  private func fieldOffset[T any](ref field T) nint ->
    Unsafe.ByteOffset(in anchor, in Unsafe.As[T, uint8](ref field))

  /// Subscribes the active Build or retained scope to any change on this store.
  protected func Track() {
    guard let reader = StateDependency.Reader() else { return }
    bindContext()
    let dep = whole ?? StateDependency()
    whole = dep
    dep.Read(reader)
  }

  /// Subscribes the active Build or retained scope to one backing field and returns its value.
  protected func Track[T any](ref field T) T {
    if let reader = StateDependency.Reader() {
      bindContext()
      let offset = fieldOffset(ref field)
      let table = fields ?? Dictionary[nint, StateDependency]()
      fields = table
      if !table.TryGetValue(offset, out var dep) {
        dep = StateDependency()
        table[offset] = dep
      }
      dep.Read(reader)
    }
    return field
  }

  /// Subscribes the active Build or retained scope to a tracked list and returns a read-only view.
  /// The wrapper reference rotates when Notify(list) is called so Cell[T] detects collection changes.
  protected func Track[T any](list List[T]) IReadOnlyList[T] {
    ArgumentNullException.ThrowIfNull(list, "list")
    let table = collections ?? Dictionary[object, ObservableCollectionEntry](ReferenceEqualityComparer.Instance)
    collections = table
    if !table.TryGetValue(list, out var entry) {
      entry = ObservableCollectionEntry()
      table[list] = entry
    }
    if let reader = StateDependency.Reader() {
      bindContext()
      entry.Dep.Read(reader)
    }
    if let cached = entry.CachedWrapper as IReadOnlyList[T]? { return cached }
    let created = ReadOnlyCollection[T](list)
    entry.CachedWrapper = created
    return created
  }

  /// Subscribes the active Build or retained scope to a tracked dictionary and returns a read-only view.
  /// The wrapper reference rotates when Notify(dictionary) is called so Cell[T] detects collection changes.
  protected func Track[TKey notnull, TValue any](dictionary Dictionary[TKey, TValue]) IReadOnlyDictionary[TKey, TValue] {
    ArgumentNullException.ThrowIfNull(dictionary, "dictionary")
    let table = collections ?? Dictionary[object, ObservableCollectionEntry](ReferenceEqualityComparer.Instance)
    collections = table
    if !table.TryGetValue(dictionary, out var entry) {
      entry = ObservableCollectionEntry()
      table[dictionary] = entry
    }
    if let reader = StateDependency.Reader() {
      bindContext()
      entry.Dep.Read(reader)
    }
    if let cached = entry.CachedWrapper as IReadOnlyDictionary[TKey, TValue]? { return cached }
    let created = ReadOnlyDictionary[TKey, TValue](dictionary)
    entry.CachedWrapper = created
    return created
  }

  /// Assigns a backing field and notifies readers subscribed to that field when value differs.
  protected func Set[T any](ref field T, value T, comparer IEqualityComparer[T]? = nil) bool {
    checkWrite()
    let cmp = comparer ?? EqualityComparer[T].Default
    if cmp.Equals(field, value) { return false }
    field = value
    let offset = fieldOffset(ref field)
    if let table = fields && table.TryGetValue(offset, out var dep) {
      dep.Changed()
    }
    whole?.Changed()
    return true
  }

  /// Notifies all readers subscribed to this store or any of its fields and collections.
  protected func Notify() {
    checkWrite()
    whole?.Changed()
    if let table = fields {
      for (_, dep) in table { dep.Changed() }
    }
    if let table = collections {
      for (_, entry) in table {
        entry.CachedWrapper = nil
        entry.Dep.Changed()
      }
    }
  }

  /// Notifies readers subscribed to a tracked List or Dictionary and rotates its cached wrapper.
  protected func Notify(collection object) {
    ArgumentNullException.ThrowIfNull(collection, "collection")
    checkWrite()
    if let table = collections && table.TryGetValue(collection, out var entry) {
      entry.CachedWrapper = nil
      entry.Dep.Changed()
    }
    whole?.Changed()
  }

  /// Marshals a store mutation onto the UI thread of the window observing this store.
  protected func Post(mutation Action) {
    ArgumentNullException.ThrowIfNull(mutation, "mutation")
    if let window = Volatile.Read(&boundWindow) ?? Window.Current {
      window.Post(mutation)
    } else {
      mutation()
    }
  }
}
