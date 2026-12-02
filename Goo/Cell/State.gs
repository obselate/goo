package Goo

import System
import System.Buffers
import System.Collections.Generic
import System.Threading

internal data struct StateSubscriptionEntry {
  internal var State StateDependency
  internal var Slot int32
}

internal class StateDependency {
  private var readers List[object]?
  private var threadId int32
  private let safePayload bool
  internal let IsStateValue bool

  internal init(safePayload bool, isStateValue bool = true) {
    this.safePayload = safePayload
    IsStateValue = isStateValue
  }

  internal func IsSafePayload() bool -> safePayload

  shared {
    private let edgesGenericDef Type = typeof(Edges[Color]).GetGenericTypeDefinition()

    internal func SafePayload(type Type) bool {
      if let underlying = Nullable.GetUnderlyingType(type) { return SafePayload(underlying) }
      if type.IsPrimitive || type.IsEnum || type == typeof(string) || type == typeof(ElementHandle)
        || type == typeof(Color) || type == typeof(Length) || type == typeof(Edges)
        || type == typeof(Point) || type == typeof(LayoutSize) || type == typeof(ElementRect)
        || type == typeof(PanelTransform) || type == typeof(BoxShadow) || type == typeof(TextShadow)
        || type == typeof(Decimal) || type == typeof(Guid) || type == typeof(TimeSpan)
        || type == typeof(DateTime) || type == typeof(DateTimeOffset) {
        return true
      }
      if type.IsGenericType && type.GetGenericTypeDefinition() == edgesGenericDef {
        return SafePayload(type.GetGenericArguments()[0])
      }
      return false
    }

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
  }

  internal func AddReader(reader object) int32 {
    let current = Environment.CurrentManagedThreadId
    var owner = Volatile.Read(&threadId)
    if owner == 0 { owner = Interlocked.CompareExchange(&threadId, current, 0) }
    if owner != 0 && owner != current {
      throw InvalidOperationException("State cannot be read by Cells on different UI threads.")
    }
    let list = readers ?? List[object]()
    readers = list
    let slot = list.Count
    list.Add(reader)
    return slot
  }

  internal func RemoveReader(reader object, slot int32) {
    guard let list = readers else { return }
    var index = slot
    if index < 0 || index >= list.Count || !object.ReferenceEquals(list[index], reader) {
      index = list.IndexOf(reader)
      if index < 0 { return }
    }
    let last = list.Count - 1
    if index != last {
      let moved = list[last]
      list[index] = moved
      if moved is Cell { moved.UpdateStateSlot(this, index) }
      else if moved is StateReadScope { moved.UpdateStateSlot(this, index) }
    }
    list.RemoveAt(last)
  }

  internal func Read(reader object) {
    if reader is Cell { reader.ReadState(this) }
    else if reader is StateReadScope { reader.ReadState(this) }
  }

  private func notifyReader(reader object) {
    if reader is Cell { reader.RebuildFromState() }
    else if reader is StateReadScope { reader.RebuildFromState() }
  }

  internal func Changed() {
    guard let list = readers else { return }
    let count = list.Count
    if count == 0 { return }
    if count == 1 {
      notifyReader(list[0])
      return
    }
    let snapshot = ArrayPool[object].Shared.Rent(count)
    for i in 0 ... count { snapshot[i] = list[i] }
    try {
      for i in 0 ... count { notifyReader(snapshot[i]) }
    } finally {
      ArrayPool[object].Shared.Return(snapshot, true)
    }
  }
}

/// Holds a value that invalidates the Cells and retained builders that read it.
/// In-place changes and reads of mutable global or service state are not tracked.
/// Keep values read by Build in State. Verification reports tree changes without a tracked write.
/// A Cell with mutable fields or a mutable primary constructor rebuilds after callbacks.
public class State[T any] {
  private var current T
  private var dependency StateDependency?

  /// Creates state with an initial value.
  public init(initial T) { current = initial }

  /// Gets or sets the value. Reads in Build and retained builders subscribe their owner.
  /// Equal writes do nothing. Changed writes invalidate the subscribed readers.
  /// Writes during Build throw. After its first reader, writes require that reader's UI thread.
  public prop Value T {
    get {
      if let reader = StateDependency.Reader() {
        var tracked = Volatile.Read(&dependency)
        if tracked == nil {
          let created = StateDependency(StateDependency.SafePayload(typeof(T)))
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

  /// Reads the current value without subscribing the active Build or builder scope.
  /// @returns The current value.
  public func Peek() T -> current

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
