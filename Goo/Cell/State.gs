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
  private let gate object = Object()
  private var primary object?
  private var extra List[object]?
  private var threadId int32
  internal var OnReadersChanged Action[bool]?

  internal init() { }

  internal prop HasReaders bool {
    get { lock gate { return primary != nil } }
  }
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

    private func readerWindow(reader object) Window? {
      if reader is Cell { return reader.ContextWindow }
      if reader is StateReadScope { return reader.Window }
      return nil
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
    var becameActive = false
    var slot int32 = 0
    lock gate {
      let owner = Volatile.Read(&threadId)
      if owner == 0 {
        Volatile.Write(&threadId, current)
      } else if owner != current {
        throw InvalidOperationException("Reactive state cannot be read by Cells on different UI threads.")
      }
      if primary == nil {
        primary = reader
        becameActive = true
        slot = 0
      } else {
        let list = extra ?? List[object]()
        extra = list
        slot = list.Count + 1
        list.Add(reader)
      }
    }
    if becameActive { OnReadersChanged?.Invoke(true) }
    return slot
  }

  internal func RemoveReader(reader object, slot int32) {
    var becameEmpty = false
    lock gate {
      if slot == 0 && object.ReferenceEquals(primary, reader) {
        if let list = extra && list.Count > 0 {
          let last = list.Count - 1
          let moved = list[last]
          list.RemoveAt(last)
          primary = moved
          updateSlot(moved, this, 0)
        } else {
          primary = nil
          Volatile.Write(&threadId, 0)
          becameEmpty = true
        }
      } else if let list = extra {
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
              Volatile.Write(&threadId, 0)
              becameEmpty = true
            }
            extraIndex = -1
          } else {
            extraIndex = list.IndexOf(reader)
          }
        }
        if extraIndex >= 0 {
          let last = list.Count - 1
          if extraIndex != last {
            let moved = list[last]
            list[extraIndex] = moved
            updateSlot(moved, this, extraIndex + 1)
          }
          list.RemoveAt(last)
        }
      } else if object.ReferenceEquals(primary, reader) {
        primary = nil
        Volatile.Write(&threadId, 0)
        becameEmpty = true
      }
    }
    if becameEmpty { OnReadersChanged?.Invoke(false) }
  }

  internal func Read(reader object) {
    if reader is Cell { reader.ReadState(this) }
    else if reader is StateReadScope { reader.ReadState(this) }
  }

  internal func PostToReaders(action Action) bool {
    var firstWindow Window?
    var extraWindows List[Window]?
    lock gate {
      if let first = primary {
        firstWindow = readerWindow(first)
      }
      if let list = extra {
        for i in 0 ... list.Count {
          guard let w = readerWindow(list[i]) else { continue }
          if firstWindow == nil {
            firstWindow = w
          } else if !object.ReferenceEquals(firstWindow, w) {
            let others = extraWindows ?? List[Window]()
            extraWindows = others
            if !others.Contains(w) { others.Add(w) }
          }
        }
      }
    }
    var posted = false
    if let w = firstWindow {
      if w.Post(action) { posted = true }
    }
    if let others = extraWindows {
      for i in 0 ... others.Count {
        if others[i].Post(action) { posted = true }
      }
    }
    return if posted { true } else { Application.Post(action) }
  }

  internal func Changed() {
    var single object?
    var snapshot []?object
    var total int32
    lock gate {
      guard let first = primary else { return }
      let list = extra
      let extraCount = list?.Count ?? 0
      if extraCount == 0 {
        single = first
      } else {
        total = extraCount + 1
        let rented = ArrayPool[object].Shared.Rent(total)
        rented[0] = first
        for i in 0 ... extraCount { rented[i + 1] = list!![i] }
        snapshot = rented
      }
    }
    if let reader = single {
      notifyReader(reader)
      return
    }
    guard let batch = snapshot else { return }
    try {
      for i in 0 ... total { notifyReader(batch[i]) }
    } finally {
      ArrayPool[object].Shared.Return(batch, true)
    }
  }
}

internal sealed class ExternalNotifyBridge {
  private let target object
  private let dependency StateDependency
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
        if Interlocked.Exchange(&pendingExternalNotify, 0) != 1 { return }
        if dependency.HasReaders { dependency.Changed() }
      }
      if !dependency.PostToReaders(dispatch) {
        Interlocked.Exchange(&pendingExternalNotify, 0)
      }
      return
    }
    if Cell.IsBuilding { return }
    dependency.Changed()
  }

  internal func Read(reader object) {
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
public class State[T any] {
  private let valueGate object = Object()
  private var currentValue T
  private let comparer IEqualityComparer[T]
  private let dependency StateDependency
  private var version int64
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

  private func readValue() T {
    lock valueGate { return currentValue }
  }

  private func onReadersChanged(hasReaders bool) {
    let value = readValue()
    if hasReaders {
      attachExternal(value)
    } else {
      detachExternal(value)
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
    let owner = dependency.ThreadId
    if owner != 0 && Environment.CurrentManagedThreadId != owner {
      if Interlocked.Exchange(&pendingExternalNotify, 1) != 0 { return }
      let dispatch = () -> {
        if Interlocked.Exchange(&pendingExternalNotify, 0) != 1 { return }
        Interlocked.Increment(&version)
        if dependency.HasReaders { dependency.Changed() }
      }
      if !dependency.PostToReaders(dispatch) {
        Interlocked.Exchange(&pendingExternalNotify, 0)
      }
      return
    }
    if Cell.IsBuilding { return }
    Interlocked.Increment(&version)
    dependency.Changed()
  }

  private func checkWrite() {
    let owner = dependency.ThreadId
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
        dependency.Read(reader)
      }
      return readValue()
    }
    set {
      let _ = Set(value)
    }
  }

  /// Gets the monotonically increasing mutation version. Reading inside Build subscribes the active Cell or scope.
  public prop Version int64 {
    get {
      if let reader = StateDependency.Reader() {
        dependency.Read(reader)
      }
      return Volatile.Read(&version)
    }
  }

  /// Assigns value and notifies readers when it differs from the current value.
  public func Set(value T) bool {
    checkWrite()
    let previous = readValue()
    if comparer.Equals(previous, value) { return false }
    var hadReaders = false
    var oldForDetach = previous
    lock valueGate {
      checkWrite()
      oldForDetach = currentValue
      currentValue = value
      hadReaders = dependency.HasReaders
      Interlocked.Increment(&version)
    }
    if hadReaders {
      detachExternal(oldForDetach)
      attachExternal(value)
    }
    dependency.Changed()
    return true
  }

  /// Replaces the current value by applying updater to the stored value.
  public func Update(updater Func[T, T]) {
    ArgumentNullException.ThrowIfNull(updater, "updater")
    let _ = Set(updater(readValue()))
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
    var executed = 0
    let runOnce = () -> {
      if Interlocked.Exchange(&executed, 1) == 0 { mutation() }
    }
    if dependency.PostToReaders(runOnce) { return }
    if let current = Window.Current {
      if current.Post(runOnce) { return }
    }
    runOnce()
  }
}
