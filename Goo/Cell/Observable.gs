package Goo

import System
import System.Collections.Generic
import System.Runtime.CompilerServices
import System.Threading

/// Base class for shared domain stores with lazy per-property reactive tracking.
public open class Observable {
  private var whole StateDependency?
  private var members Dictionary[string, StateDependency]?
  private var threadId int32

  /// Creates an observable store.
  public init() {}

  private func bindThread() {
    let current = Environment.CurrentManagedThreadId
    var owner = Volatile.Read(&threadId)
    if owner == 0 { owner = Interlocked.CompareExchange(&threadId, current, 0) }
    if owner != 0 && owner != current {
      throw InvalidOperationException("Observable cannot be read by Cells on different UI threads.")
    }
  }

  private func checkWrite() {
    let owner = Volatile.Read(&threadId)
    if owner != 0 && Environment.CurrentManagedThreadId != owner {
      throw InvalidOperationException("Observable writes require the UI thread of its first reader.")
    }
    if Cell.IsBuilding {
      throw InvalidOperationException("Observable writes are not allowed during Build.")
    }
  }

  private func notifyMember(member string) {
    if member.Length == 0 {
      notifyAll()
      return
    }
    if let table = members && table.TryGetValue(member, out var dep) {
      dep.Changed()
    }
    whole?.Changed()
  }

  private func notifyAll() {
    whole?.Changed()
    if let table = members {
      for (_, dep) in table { dep.Changed() }
    }
  }

  /// Subscribes the active Build or retained scope to member and returns value.
  /// @typeparam T value type
  /// @param value value to return
  /// @param member property name filled by the compiler, or empty to track the whole store
  /// @returns value
  protected func Track[T any](value T, @CallerMemberName member string = "") T {
    TrackMember(member)
    return value
  }

  /// Subscribes the active Build or retained scope to member.
  /// @param member property name filled by the compiler, or empty to track the whole store
  protected func TrackMember(@CallerMemberName member string = "") {
    guard let reader = StateDependency.Reader() else { return }
    bindThread()
    if String.IsNullOrEmpty(member) {
      let dep = whole ?? StateDependency()
      whole = dep
      dep.Read(reader)
      return
    }
    let table = members ?? Dictionary[string, StateDependency](StringComparer.Ordinal)
    members = table
    if !table.TryGetValue(member, out var dep) {
      dep = StateDependency()
      table[member] = dep
    }
    dep.Read(reader)
  }

  /// Assigns field and notifies readers of member when value differs by EqualityComparer[T].Default.
  /// Writes during Build or off the first reader's UI thread throw before modifying field.
  /// @typeparam T field value type
  /// @param field backing field to compare and update
  /// @param value next value
  /// @param member property name filled by the compiler, or empty to notify all readers
  /// @returns true when the field changed
  protected func Set[T any](ref field T, value T, @CallerMemberName member string = "") bool {
    checkWrite()
    if EqualityComparer[T].Default.Equals(field, value) { return false }
    field = value
    notifyMember(member ?? "")
    return true
  }

  /// Notifies readers of one member, or all subscribed readers when member is nil or empty.
  /// Writes during Build or off the first reader's UI thread throw.
  /// @param member property name, or nil to notify all readers
  protected func Notify(member string? = nil) {
    checkWrite()
    if String.IsNullOrEmpty(member) {
      notifyAll()
      return
    }
    notifyMember(member)
  }
}
