package Goo

import System
import System.Buffers
import System.Collections.Generic
import System.Threading

internal data struct StateSubscriptionEntry {
  internal var State StateDependency
  internal var Slot int32
}

internal sealed class StateDependency {
  private var primary object?
  private var extra List[object]?
  private var threadId int32

  internal init() {}

  shared {
    internal func Reader() object? {
      if let cell = Cell.StateReader { return cell }
      if let builderScope = StateReadScope.Current { return builderScope }
      return ContextEnvironment.StateReader
    }

    internal func CheckWrite(dependency StateDependency?) {
      let owner = if let value = dependency { Volatile.Read(&value.threadId) } else { 0 }
      if owner != 0 && Environment.CurrentManagedThreadId != owner {
        throw InvalidOperationException("State writes require the UI thread of its first reader.")
      }
      if Cell.IsBuilding {
        throw InvalidOperationException("State writes are not allowed during Build.")
      }
    }

    private func updateSlot(reader object, dep StateDependency, slot int32) {
      if reader is Cell { reader.UpdateStateSlot(dep, slot) }
      else if reader is StateReadScope { reader.UpdateStateSlot(dep, slot) }
    }

    private func notifyReader(reader object) {
      if reader is Cell { reader.RebuildFromState() }
      else if reader is StateReadScope { reader.RebuildFromState() }
    }
  }

  internal func AddReader(reader object) int32 {
    let current = Environment.CurrentManagedThreadId
    var owner = Volatile.Read(&threadId)
    if owner == 0 { owner = Interlocked.CompareExchange(&threadId, current, 0) }
    if owner != 0 && owner != current {
      throw InvalidOperationException("State cannot be read by Cells on different UI threads.")
    }
    if primary == nil {
      primary = reader
      return 0
    }
    let list = extra ?? List[object]()
    extra = list
    let slot = list.Count + 1
    list.Add(reader)
    return slot
  }

  internal func RemoveReader(reader object, slot int32) {
    if slot == 0 && object.ReferenceEquals(primary, reader) {
      if let list = extra && list.Count > 0 {
        let last = list.Count - 1
        let moved = list[last]
        list.RemoveAt(last)
        primary = moved
        updateSlot(moved, this, 0)
      } else {
        primary = nil
      }
      return
    }
    guard let list = extra else {
      if object.ReferenceEquals(primary, reader) { primary = nil }
      return
    }
    var extraIndex = slot - 1
    if extraIndex < 0 || extraIndex >= list.Count || !object.ReferenceEquals(list[extraIndex], reader) {
      if object.ReferenceEquals(primary, reader) {
        if list.Count > 0 {
          let last = list.Count - 1
          let moved = list[last]
          list.RemoveAt(last)
          primary = moved
          updateSlot(moved, this, 0)
        } else {
          primary = nil
        }
        return
      }
      extraIndex = list.IndexOf(reader)
      if extraIndex < 0 { return }
    }
    let last = list.Count - 1
    if extraIndex != last {
      let moved = list[last]
      list[extraIndex] = moved
      updateSlot(moved, this, extraIndex + 1)
    }
    list.RemoveAt(last)
  }

  internal func Read(reader object) {
    if reader is Cell { reader.ReadState(this) }
    else if reader is StateReadScope { reader.ReadState(this) }
  }

  internal func Changed() {
    guard let first = primary else { return }
    let list = extra
    let extraCount = list?.Count ?? 0
    if extraCount == 0 {
      notifyReader(first)
      return
    }
    let total = extraCount + 1
    let snapshot = ArrayPool[object].Shared.Rent(total)
    snapshot[0] = first
    for i in 0 ... extraCount { snapshot[i + 1] = list!![i] }
    try {
      for i in 0 ... total { notifyReader(snapshot[i]) }
    } finally {
      ArrayPool[object].Shared.Return(snapshot, true)
    }
  }
}

/// Holds a value that invalidates the Cells and retained scopes that read it.
public class State[T any] {
  private var current T
  private var dependency StateDependency?

  /// Creates state with an initial value.
  public init(initial T) { current = initial }

  /// Gets or sets the value. Reads in Build and retained scopes subscribe their owner.
  /// Equal writes do nothing. Changed writes invalidate subscribed readers.
  /// Writes during Build throw. After its first reader, writes require that reader's UI thread.
  public prop Value T {
    get {
      if let reader = StateDependency.Reader() {
        var tracked = Volatile.Read(&dependency)
        if tracked == nil {
          let created = StateDependency()
          tracked = Interlocked.CompareExchange(&dependency, created, nil) ?? created
        }
        tracked.Read(reader)
      }
      return current
    }
    set {
      let tracked = Volatile.Read(&dependency)
      StateDependency.CheckWrite(tracked)
      if EqualityComparer[T].Default.Equals(current, value) { return }
      current = value
      tracked?.Changed()
    }
  }

  /// Computes and writes a new value from the current value without subscribing the active reader.
  /// Equal results do nothing. Writes during Build or off the first reader's UI thread throw.
  /// @param updater Produces the next value from the current value.
  public func Update(updater (T) -> T) {
    ArgumentNullException.ThrowIfNull(updater, "updater")
    let tracked = Volatile.Read(&dependency)
    StateDependency.CheckWrite(tracked)
    let next = updater(current)
    if EqualityComparer[T].Default.Equals(current, next) { return }
    current = next
    tracked?.Changed()
  }

  /// Returns the text of the current value.
  public override func ToString() string -> if let text = Value?.ToString() { text } else { "" }

  /// Converts state to its current value.
  public func operator implicit(value State[T]) T -> value.Value
}
