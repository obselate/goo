package Goo

import System
import System.Buffers
import System.Collections.Generic
import System.Collections.Specialized
import System.ComponentModel
import System.Runtime.CompilerServices
import System.Threading

internal data struct StateSubscriptionEntry {
  internal var State StateDependency
  internal var Slot int32
}

internal sealed class StateDependency {
  private var primary object?
  private var extra List[object]?
  private var threadId int32
  internal var OnReadersChanged Action[bool]?

  internal init() { }

  internal prop HasReaders bool { get -> primary != nil }
  internal prop ThreadId int32 { get -> Volatile.Read(&threadId) }

  shared {
    internal func Reader() object? {
      if let cell = Cell.StateReader { return cell }
      if let builderScope = StateReadScope.Current { return builderScope }
      return ContextEnvironment.StateReader
    }

    internal func CheckWrite(dependency StateDependency?) {
      let owner = if let value = dependency { Volatile.Read(&value.threadId) } else { 0 }
      if owner != 0 && Environment.CurrentManagedThreadId != owner {
        throw InvalidOperationException("Reactive writes require the UI thread of its first reader.")
      }
      if Cell.IsBuilding {
        throw InvalidOperationException("Reactive writes are not allowed during Build.")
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
      throw InvalidOperationException("Reactive state cannot be read by Cells on different UI threads.")
    }
    if primary == nil {
      primary = reader
      OnReadersChanged?.Invoke(true)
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
        OnReadersChanged?.Invoke(false)
      }
      return
    }
    guard let list = extra else {
      if object.ReferenceEquals(primary, reader) {
        primary = nil
        OnReadersChanged?.Invoke(false)
      }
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
          OnReadersChanged?.Invoke(false)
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

internal sealed class ExternalNotifyBridge {
  private let target object
  private let dependency StateDependency
  private var boundWindow Window?
  private var attached bool
  private var pendingExternalNotify int32
  private let propertyHandler PropertyChangedEventHandler
  private let collectionHandler NotifyCollectionChangedEventHandler

  internal init(target object) {
    this.target = target
    dependency = StateDependency()
    propertyHandler = onPropertyChanged
    collectionHandler = onCollectionChanged
    dependency.OnReadersChanged = onReadersChanged
  }

  private func onReadersChanged(hasReaders bool) {
    if hasReaders {
      if attached { return }
      attached = true
      if let npc = target as INotifyPropertyChanged? { npc.PropertyChanged += propertyHandler }
      if let ncc = target as INotifyCollectionChanged? { ncc.CollectionChanged += collectionHandler }
    } else {
      if !attached { return }
      attached = false
      if let npc = target as INotifyPropertyChanged? { npc.PropertyChanged -= propertyHandler }
      if let ncc = target as INotifyCollectionChanged? { ncc.CollectionChanged -= collectionHandler }
    }
  }

  private func onPropertyChanged(sender object?, args PropertyChangedEventArgs) {
    notifyExternal()
  }

  private func onCollectionChanged(sender object?, args NotifyCollectionChangedEventArgs) {
    notifyExternal()
  }

  private func notifyExternal() {
    let ownerThread = dependency.ThreadId
    if ownerThread != 0 && Environment.CurrentManagedThreadId != ownerThread {
      if Interlocked.Exchange(&pendingExternalNotify, 1) != 0 { return }
      let dispatch = () -> {
        Interlocked.Exchange(&pendingExternalNotify, 0)
        if dependency.HasReaders { dependency.Changed() }
      }
      let posted = if let window = Volatile.Read(&boundWindow) {
        window.Post(dispatch)
      } else {
        Application.Post(dispatch)
      }
      if !posted { Interlocked.Exchange(&pendingExternalNotify, 0) }
      return
    }
    if Cell.IsBuilding { return }
    dependency.Changed()
  }

  internal func Read(reader object) {
    if let window = ContextEnvironment.Current.Window ?? Window.Current {
      Volatile.Write(&boundWindow, window)
    }
    dependency.Read(reader)
  }

  shared {
    private let bridges ConditionalWeakTable[object, ExternalNotifyBridge] = ConditionalWeakTable[object, ExternalNotifyBridge]()

    internal func Observe(target object) {
      guard let reader = StateDependency.Reader() else { return }
      if !(target is INotifyPropertyChanged) && !(target is INotifyCollectionChanged) { return }
      let bridge = bridges.GetValue(target, obj -> ExternalNotifyBridge(obj))
      bridge.Read(reader)
    }
  }
}

/// Holds one reactive value shared across Cells or updated from external code.
/// Automatically observes INotifyPropertyChanged and INotifyCollectionChanged values while read.
/// @typeparam T stored value type
public sealed class State[T any] {
  private var currentValue T
  private let comparer IEqualityComparer[T]
  private let dependency StateDependency
  private var version int64
  private var threadId int32
  private var boundWindow Window?
  private var attachedExternal bool
  private var pendingExternalNotify int32
  private var propertyHandler PropertyChangedEventHandler?
  private var collectionHandler NotifyCollectionChangedEventHandler?

  /// Creates reactive state initialized to initial.
  public init(initial T, comparer IEqualityComparer[T]? = nil) {
    currentValue = initial
    this.comparer = comparer ?? EqualityComparer[T].Default
    dependency = StateDependency()
    dependency.OnReadersChanged = onReadersChanged
  }

  private func onReadersChanged(hasReaders bool) {
    if hasReaders {
      attachExternal(currentValue)
    } else {
      detachExternal(currentValue)
    }
  }

  private func attachExternal(value T) {
    if attachedExternal { return }
    let npc = value as INotifyPropertyChanged?
    let ncc = value as INotifyCollectionChanged?
    if npc == nil && ncc == nil { return }
    attachedExternal = true
    if let propNotifier = npc {
      let handler = propertyHandler ?? onPropertyChanged
      propertyHandler = handler
      propNotifier.PropertyChanged += handler
    }
    if let colNotifier = ncc {
      let handler = collectionHandler ?? onCollectionChanged
      collectionHandler = handler
      colNotifier.CollectionChanged += handler
    }
  }

  private func detachExternal(value T) {
    if !attachedExternal { return }
    attachedExternal = false
    if let propNotifier = value as INotifyPropertyChanged?, let handler = propertyHandler {
      propNotifier.PropertyChanged -= handler
    }
    if let colNotifier = value as INotifyCollectionChanged?, let handler = collectionHandler {
      colNotifier.CollectionChanged -= handler
    }
  }

  private func onPropertyChanged(sender object?, args PropertyChangedEventArgs) {
    notifyExternal()
  }

  private func onCollectionChanged(sender object?, args NotifyCollectionChangedEventArgs) {
    notifyExternal()
  }

  private func notifyExternal() {
    let owner = Volatile.Read(&threadId)
    if owner != 0 && Environment.CurrentManagedThreadId != owner {
      if Interlocked.Exchange(&pendingExternalNotify, 1) != 0 { return }
      let dispatch = () -> {
        Interlocked.Exchange(&pendingExternalNotify, 0)
        Interlocked.Increment(&version)
        dependency.Changed()
      }
      let posted = if let window = Volatile.Read(&boundWindow) {
        window.Post(dispatch)
      } else {
        Application.Post(dispatch)
      }
      if !posted { Interlocked.Exchange(&pendingExternalNotify, 0) }
      return
    }
    if Cell.IsBuilding { return }
    Interlocked.Increment(&version)
    dependency.Changed()
  }

  private func bindContext() {
    let current = Environment.CurrentManagedThreadId
    var owner = Volatile.Read(&threadId)
    if owner == 0 { owner = Interlocked.CompareExchange(&threadId, current, 0) }
    if owner != 0 && owner != current {
      throw InvalidOperationException("State cannot be read by Cells on different UI threads.")
    }
    if let window = ContextEnvironment.Current.Window ?? Window.Current {
      Volatile.Write(&boundWindow, window)
    }
  }

  private func checkWrite() {
    let owner = Volatile.Read(&threadId)
    if owner != 0 && Environment.CurrentManagedThreadId != owner {
      throw InvalidOperationException("State writes require the UI thread of its first reader. Use State.Post from background threads.")
    }
    if Cell.IsBuilding {
      throw InvalidOperationException("State writes are not allowed during Build.")
    }
  }

  /// Gets or sets the current value. Reading inside Build subscribes the active Cell or scope.
  public prop Value T {
    get {
      if let reader = StateDependency.Reader() {
        bindContext()
        dependency.Read(reader)
      }
      return currentValue
    }
    set {
      let _ = Set(value)
    }
  }

  /// Gets the monotonically increasing mutation version. Reading inside Build subscribes the active Cell or scope.
  public prop Version int64 {
    get {
      if let reader = StateDependency.Reader() {
        bindContext()
        dependency.Read(reader)
      }
      return Volatile.Read(&version)
    }
  }

  /// Assigns value and notifies readers when it differs from the current value.
  public func Set(value T) bool {
    checkWrite()
    if comparer.Equals(currentValue, value) { return false }
    let hadReaders = dependency.HasReaders
    if hadReaders { detachExternal(currentValue) }
    currentValue = value
    if hadReaders { attachExternal(currentValue) }
    Interlocked.Increment(&version)
    dependency.Changed()
    return true
  }

  /// Replaces the current value by applying updater to the stored value.
  public func Update(updater Func[T, T]) {
    ArgumentNullException.ThrowIfNull(updater, "updater")
    let _ = Set(updater(currentValue))
  }

  /// Increments Version and notifies subscribed readers after an in-place mutation such as a List or Dictionary edit.
  public func Notify() {
    checkWrite()
    Interlocked.Increment(&version)
    dependency.Changed()
  }

  /// Marshals a state mutation onto the UI thread of the window observing this state.
  public func Post(mutation Action) {
    ArgumentNullException.ThrowIfNull(mutation, "mutation")
    if let window = Volatile.Read(&boundWindow) ?? Window.Current {
      let _ = window.Post(mutation)
      return
    }
    if Application.Post(mutation) { return }
    mutation()
  }
}
