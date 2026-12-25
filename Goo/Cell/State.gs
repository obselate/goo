package Goo

import System
import System.Collections.Generic
import System.Collections.Specialized
import System.ComponentModel
import System.Runtime.CompilerServices
import System.Threading

private func isObservable(x object?) bool -> x is INotifyPropertyChanged || x is INotifyCollectionChanged

private func notifyReader(r object) {
  if r is Cell c { c.RebuildFromState() } else if r is StateReadScope s { s.Rebuild() }
}

internal sealed class StateDependency {
  private let gate object = Object()
  private var readers List[object]?
  private var threadId int32
  internal var OnReadersChanged Action[bool]?

  internal prop HasReaders bool { get { lock gate { return readers?.Count > 0 } } }
  internal prop ThreadId int32 { get -> Volatile.Read(&threadId) }

  shared {
    internal func Reader() object? ->
      Cell.StateReader ?? (StateReadScope.Current as object?) ?? ContextEnvironment.StateReader
  }

  internal func AddReader(reader object) {
    let cur = Environment.CurrentManagedThreadId
    var becameActive = false
    lock gate {
      let owner = Volatile.Read(&threadId)
      if owner == 0 { Volatile.Write(&threadId, cur) }
      else if owner != cur {
        throw InvalidOperationException("Reactive state cannot be read by Cells on different UI threads.")
      }
      let list = readers ??= List[object]()
      becameActive = list.Count == 0
      list.Add(reader)
    }
    if becameActive { OnReadersChanged?.Invoke(true) }
  }

  internal func RemoveReader(reader object) {
    var becameEmpty = false
    lock gate {
      if let list = readers && list.Remove(reader) && list.Count == 0 {
        Volatile.Write(&threadId, 0)
        becameEmpty = true
      }
    }
    if becameEmpty { OnReadersChanged?.Invoke(false) }
  }

  internal func Read(reader object) {
    if reader is Cell c { c.ReadState(this) } else if reader is StateReadScope s { s.ReadState(this) }
  }

  internal func PostToReaders(action Action) bool {
    let windows = List[Window]()
    lock gate {
      if let list = readers {
        for r in list {
          if let w = (r as Cell?)?.ContextWindow ?? (r as StateReadScope?)?.Window
            && !windows.Contains(w) { windows.Add(w) }
        }
      }
    }
    var posted = false
    for w in windows { if w.Post(action) { posted = true } }
    return posted || Application.PostUnowned(action)
  }

  internal func Changed() {
    var (single, snap) = (cast[object?](nil), cast[[]?object](nil))
    lock gate {
      guard let list = readers && list.Count > 0 else { return }
      if list.Count == 1 { single = list[0] } else { snap = list.ToArray() }
    }
    if let r = single { notifyReader(r) }
    else if let batch = snap { for r in batch { notifyReader(r) } }
  }
}

internal sealed class ExternalNotifyBridge(dep StateDependency, onNotify Action?) {
  shared {
    internal let Bridges ConditionalWeakTable[object, ExternalNotifyBridge] =
      ConditionalWeakTable[object, ExternalNotifyBridge]()
  }
  internal let Dep StateDependency = dep
  private var target object?
  private var pending int32

  private func bind(obj object?, add bool) {
    if let npc = obj as INotifyPropertyChanged? {
      if add { npc.PropertyChanged += onProp } else { npc.PropertyChanged -= onProp }
    }
    if let ncc = obj as INotifyCollectionChanged? {
      if add { ncc.CollectionChanged += onCol } else { ncc.CollectionChanged -= onCol }
    }
  }

  internal func Attach(value object?) {
    if object.ReferenceEquals(target, value) { return }
    let prev = target
    target = nil
    if prev != nil { bind(prev, false) }
    if !isObservable(value) { return }
    target = value
    bind(value, true)
  }

  private func onProp(s object?, a PropertyChangedEventArgs) -> notify()
  private func onCol(s object?, a NotifyCollectionChangedEventArgs) -> notify()

  private func notify() {
    let owner = Dep.ThreadId
    if owner != 0 && Environment.CurrentManagedThreadId != owner {
      if Interlocked.Exchange(&pending, 1) != 0 { return }
      if !Dep.PostToReaders(() -> {
        if Interlocked.Exchange(&pending, 0) != 1 { return }
        onNotify?.Invoke()
        if Dep.HasReaders { Dep.Changed() }
      }) { Interlocked.Exchange(&pending, 0) }
      return
    }
    if Cell.IsBuilding { return }
    onNotify?.Invoke()
    Dep.Changed()
  }
}

internal func CoreSubCellObserve(target object?) {
  let obj = target ?? throw ArgumentNullException("target")
  guard let reader = StateDependency.Reader() && isObservable(obj) else { return }
  ExternalNotifyBridge.Bridges.GetValue(obj, o -> {
    let b = ExternalNotifyBridge(StateDependency(), nil)
    b.Dep.OnReadersChanged = has -> b.Attach(has ? o : nil)
    return b
  }).Dep.Read(reader)
}

/// Holds one reactive value shared across Cells or updated from external code.
/// Automatically observes INotifyPropertyChanged and INotifyCollectionChanged values while read.
/// @typeparam T stored value type
public class State[T any] {
  private let gate object = Object()
  private var cur T
  private let comparer IEqualityComparer[T]
  private let dep StateDependency = StateDependency()
  private var version int64
  private var external ExternalNotifyBridge?

  /// Creates reactive state initialized to initial.
  public init(initial T, comparer IEqualityComparer[T]? = nil) {
    cur = initial
    this.comparer = comparer ?? EqualityComparer[T].Default
    dep.OnReadersChanged = has -> { if has { attachExternal(readValue()) } else { external?.Attach(nil) } }
  }

  private func readValue() T { lock gate { return cur } }
  private func subscribe() { if let r = StateDependency.Reader() { dep.Read(r) } }

  private func attachExternal(value T) {
    if typeof(T).IsValueType { return }
    let obj = value as object?
    if !isObservable(obj) {
      external?.Attach(nil)
      return
    }
    (external ??= ExternalNotifyBridge(dep, () -> { let _ = Interlocked.Increment(&version) })).Attach(obj)
  }

  private func checkWrite() {
    let owner = dep.ThreadId
    if owner != 0 && Environment.CurrentManagedThreadId != owner {
      throw InvalidOperationException(
        "State writes require the UI thread of its first reader. Use State.Post from background threads.")
    }
    if Cell.IsBuilding { throw InvalidOperationException("State writes are not allowed during Build.") }
  }

  /// Gets or sets the current value. Reading inside Build subscribes the active Cell or scope.
  public prop Value T {
    get {
      subscribe()
      return readValue()
    }
    set -> Set(value)
  }

  /// Gets the monotonically increasing mutation version. Reading inside Build subscribes the active Cell or scope.
  public prop Version int64 {
    get {
      subscribe()
      return Volatile.Read(&version)
    }
  }

  /// Assigns value and notifies readers when it differs from the current value.
  public func Set(value T) bool {
    checkWrite()
    if comparer.Equals(readValue(), value) { return false }
    var hadReaders = false
    lock gate {
      checkWrite()
      cur = value
      hadReaders = dep.HasReaders
      Interlocked.Increment(&version)
    }
    if hadReaders { attachExternal(value) }
    dep.Changed()
    return true
  }

  /// Replaces the current value by applying updater to the stored value.
  public func Update(updater Func[T, T]) {
    let _ = Set((updater ?? throw ArgumentNullException("updater"))(readValue()))
  }

  /// Increments Version and notifies subscribed readers after an in-place mutation such as a List or Dictionary edit.
  public func Notify() {
    checkWrite()
    Interlocked.Increment(&version)
    dep.Changed()
  }

  /// Marshals a state mutation onto the UI thread of the window observing this state.
  /// Rebuilds the Cell whose callback posted it.
  public func Post(mutation Action) {
    let fn = CallbackDispatch.Bind(mutation ?? throw ArgumentNullException("mutation"))
    var ran = 0
    let runOnce = () -> { if Interlocked.Exchange(&ran, 1) == 0 { fn() } }
    if dep.PostToReaders(runOnce) || Window.Current?.Post(runOnce) == true { return }
    runOnce()
  }
}
