package Goo

import System
import System.Collections.Generic
import System.Threading.Tasks

private func nextCtxLineage() uint64 -> ContextEnvironment.NextLineage()

/// Identifies one retained value independently of other keys of the same type.
/// @typeparam T The value type.
public class Context[T any] {
  private let defVal T
  private let hasDef bool

  /// Creates a key without a default value.
  public init() { defVal = default(T) }

  /// Creates a key with a default value used when no Scope or window value is set.
  /// @param defaultValue The fallback value returned when no provider is active.
  public init(defaultValue T) {
    defVal = defaultValue
    hasDef = true
  }

  private func resolve(createSentinel bool) ContextValue[T]? {
    let env = ContextEnvironment.Current
    guard let slot = FindSlot(env.Frame, ContextEnvironment.OwnedWindow(), createSentinel) else { return nil }
    if !createSentinel && !slot.HasValue && !hasDef { return nil }
    let owner = env.Reader ?? env.Cell?.EnsureContextReader() ?? env.Virtual?.EnsureContextReader()
      ?? throw InvalidOperationException("Context.Read requires a Cell build or virtual callback.")
    owner.Dep[T](this).Observe(slot, env.StateCallback)
    return slot
  }

  private func readSlot(s ContextValue[T]?, fb T) T ->
    if let f = s && f.HasValue { f.Value } else { fb }

  private func req(s ContextValue[T]?, win bool) T {
    if let f = s && f.HasValue { return f.Value }
    if hasDef { return defVal }
    throw InvalidOperationException(win
      ? "Context[${typeof(T).Name}].Read(window) has no window value."
      : "Context[${typeof(T).Name}].Read has no value in the active lineage: wrap in Scope or call Set.")
  }

  /// Reads the nearest retained provider and records the current owner as a dependent.
  /// Returns the default value when configured and no provider is active.
  /// @returns The nearest provided value or the configured default.
  /// @exception InvalidOperationException when no owned build is active or no value or default exists.
  public func Read() T -> req(resolve(hasDef), false)

  /// Reports whether an active Scope or window value exists for this key and records the current owner as a dependent.
  /// @returns True when an active Scope or window value exists for this key.
  /// @exception InvalidOperationException when no owned build or virtual callback is active.
  public func HasValue() bool -> resolve(true)!!.HasValue

  /// Reads the nearest retained provider and records the current owner as a dependent, or returns the default value when absent.
  /// The dependent invalidates if a Scope or window value is later provided or changed.
  /// @returns The provided value, configured default, or default of T when absent.
  /// @exception InvalidOperationException when no owned build or virtual callback is active.
  public func ReadOrDefault() T -> ReadOrDefault(defVal)

  /// Reads the nearest retained provider and records the current owner as a dependent, or returns fallback when absent.
  /// The dependent invalidates if a Scope or window value is later provided or changed.
  /// @param fallback The value returned when no provider exists. It wins over the configured default.
  /// @returns The provided value, or fallback when absent.
  /// @exception InvalidOperationException when no owned build or virtual callback is active.
  public func ReadOrDefault(fallback T) T -> readSlot(resolve(true), fallback)

  private func winSlot(w Window) ContextValue[T]? {
    w.RequireContextThread()
    return w.ContextValue(this) as ContextValue[T]?
  }

  /// Reads only the window value without subscribing or looking up subtree providers.
  /// Returns the default value when configured and the window has no value.
  /// @param window The owner-thread window.
  /// @returns The window value or configured default.
  /// @exception InvalidOperationException when absent without a default or the owner-thread rule is violated.
  public func Read(window Window) T -> req(winSlot(window), true)

  /// Reports whether the window has an explicit value for this key without registering a dependency.
  /// @param window The owner-thread window.
  /// @returns True when the window has a value for this key.
  public func HasValue(window Window) bool -> winSlot(window)?.HasValue == true

  /// Reads only the window value without registering a dependency, or returns default(T) when absent.
  /// @param window The owner-thread window.
  /// @returns The window value, configured default, or default(T) when absent.
  public func ReadOrDefault(window Window) T -> ReadOrDefault(window, defVal)

  /// Reads only the window value without registering a dependency, or returns fallback when absent.
  /// @param window The owner-thread window.
  /// @param fallback The value returned when the window has no value. It wins over the configured default.
  /// @returns The window value, or fallback when absent.
  public func ReadOrDefault(window Window, fallback T) T -> readSlot(winSlot(window), fallback)

  /// Sets the window value and queues affected owners without synchronously building them.
  /// Equal values are suppressed with EqualityComparer[T].Default.
  /// @param window The owner-thread window.
  /// @param value The new window value.
  public func Set(window Window, value T) {
    Cell.RejectInBuild("Context.Set")
    SetWindow(window, value)
  }

  internal func SetWindow(window Window, value T) {
    if let f = winSlot(window) { if f.Set(value) { f.Notify() } }
    else { window.AddContextValue(this, ContextValue[T](this, value, true)) }
  }

  /// Clears the window-level value for this key and notifies affected dependents.
  /// @param window The owner-thread window.
  /// @returns True when a window-level value existed and was cleared.
  public func Clear(window Window) bool {
    Cell.RejectInBuild("Context.Clear")
    guard let f = winSlot(window) && f.HasValue else { return false }
    f.HasValue = false
    f.Value = default(T)
    f.ValueVersion++
    f.Notify()
    return true
  }

  /// Describes a retained, layout-transparent provider whose builder runs under its value.
  /// @param value The subtree value.
  /// @param build The deferred subtree builder.
  /// @param key Optional stable sibling key.
  /// @returns A normal Cell mount declaration.
  public func Scope(value T, build Func[Blob], key string? = nil) Blob {
    let fn = build ?? throw ArgumentNullException("build")
    return CellElement{ Key: key, CellType: typeof(ContextProvider), Factory: () -> ContextProvider(),
      Apply: c -> { if c is ContextProvider p { p.SetScope(p2 -> buildScope(p2, value, fn, c.PropsOwner)) } } }
  }

  private func buildScope(p ContextProvider, value T, build Func[Blob], owner Cell?) Blob {
    let r = p.EnsureContextReader()
    let frame = if let cur = r.Provider as ContextValue[T]? && cur.Key == this { cur } else {
      r.Provider?.Clear()
      let f = ContextValue[T](this, value, true)
      r.Provider = f
      f
    }
    frame.Owner = p.contextWindow
    frame.Stage(p.incomingContext, value)
    p.outgoingContext = frame
    r.Frame = frame
    let prev = ContextEnvironment.Enter(
      ContextEnvironment{ Window: p.contextWindow, Frame: frame, Reader: r, CallbackCell: owner })
    try { return build() } finally { ContextEnvironment.Current = prev }
  }

  internal func FindSlot(lineage ContextFrame?, window Window?, createSentinel bool) ContextValue[T]? {
    var cur = lineage
    while let frame = cur {
      if frame.Key == this { return cast[ContextValue[T]](frame) }
      cur = frame.Parent
    }
    guard let host = window else { return nil }
    if let existing = host.ContextValue(this) as ContextValue[T]? { return existing }
    if !createSentinel { return nil }
    let sentinel = ContextValue[T](this, defVal, false)
    host.EnsureContextSlot(this, sentinel)
    return sentinel
  }
}

internal data struct ContextEnvironment {
  internal var Window Window?
  internal var Frame ContextFrame?
  internal var Reader ContextReader?
  internal var Cell Cell?
  internal var Virtual VirtualNodeState?
  internal var CallbackCell Cell?
  internal var StateCallback bool
  private var taskId int32

  shared {
    @ThreadStatic private var current ContextEnvironment
    private var lineageVer uint64 = 1uL
    internal prop Current ContextEnvironment { get -> current set(v) -> current = v }
    internal prop CallbackOwner Cell? {
      get -> current.CallbackCell ?? current.Cell ?? current.Virtual?.CallbackOwner
    }
    internal prop StateReader Cell? { get -> current.StateCallback ? nil : current.Virtual?.CallbackOwner }
    internal func NextLineage() uint64 -> ++lineageVer

    internal func Enter(environment ContextEnvironment) ContextEnvironment {
      let prev = current
      current = environment
      current.taskId = Task.CurrentId ?? 0
      return prev
    }

    internal func HasActiveBuildScope() bool -> current.Window != nil
      && (current.Reader != nil || current.Cell != nil || current.Virtual != nil)
      && current.taskId == (Task.CurrentId ?? 0)

    internal func OwnedWindow() Window {
      if current.taskId != (Task.CurrentId ?? 0) {
        throw InvalidOperationException("Async tasks do not inherit Context. Use Read(window).")
      }
      return Current.Window ?? throw InvalidOperationException(
        "Context requires an owned build or virtual callback. Use Read(window) outside Build.")
    }
  }
}

internal open class ContextFrame(key object) {
  internal let Key object = key
  internal var Parent ContextFrame?
  internal var Owner Window?
  internal var ValueVersion uint64
  internal var LineageVersion uint64 = nextCtxLineage()
  private var dependents List[ContextDependency]?
  private var notifying bool

  internal func Subscribe(dep ContextDependency) -> (dependents ??= List[ContextDependency]()).Add(dep)
  internal func Unsubscribe(dep ContextDependency) { dependents?.Remove(dep) }

  internal func Notify(lineageChanged bool = false) {
    if notifying { return }
    notifying = true
    try {
      if let list = dependents {
        let snap = list.ToArray()
        for i in 0 ... snap.Length { snap[snap.Length - 1 - i].Refresh() }
      }
    } finally { notifying = false }
    Owner?.InvalidateVirtualContexts(this, lineageChanged)
  }

  internal open func Commit() { }
  internal open func Cancel() { }

  internal func Clear() {
    if let list = dependents {
      for i in 0 ... list.Count { list[i].Subscribed = nil }
      list.Clear()
    }
    Owner = nil
    Parent = nil
  }
}

private data struct SavedFrame[T any](Val T, Has bool, Parent ContextFrame?) { }

internal sealed class ContextValue[T any](key object, value T, hasValue bool) : ContextFrame(key) {
  internal var Value T = value
  internal var HasValue bool = hasValue
  private var saved SavedFrame[T]
  private var hasSaved bool

  internal func Set(value T) bool {
    if HasValue && EqualityComparer[T].Default.Equals(Value, value) { return false }
    HasValue = true
    Value = value
    ValueVersion++
    return true
  }

  private func reparent(p ContextFrame?) bool {
    if Parent == p { return false }
    Parent = p
    LineageVersion = nextCtxLineage()
    return true
  }

  internal func Stage(parent ContextFrame?, value T) {
    if !hasSaved {
      saved = SavedFrame[T](Value, HasValue, Parent)
      hasSaved = true
    }
    let moved = reparent(parent)
    if Set(value) || moved { Notify(moved) }
  }

  internal override func Commit() {
    hasSaved = false
    saved = default(SavedFrame[T])
  }

  internal override func Cancel() {
    if !hasSaved { return }
    let s = saved
    hasSaved = false
    saved = default(SavedFrame[T])
    Value = s.Val
    HasValue = s.Has
    ValueVersion++
    Notify(reparent(s.Parent))
  }
}

internal open class ContextDependency(key object, owner ContextReader) {
  internal let Key object = key
  internal let Owner ContextReader = owner
  internal var Subscribed ContextFrame?
  internal var Seen bool
  internal var Committed bool
  internal var FromState bool
  internal var StateSeen bool

  internal open func Commit() { }
  internal open func Refresh() { }

  internal func Detach() {
    let frame = Subscribed
    Subscribed = nil
    frame?.Unsubscribe(this)
  }
}

private data struct ContextSnap[T any](Val T, Has bool, Src ContextValue[T]?, Ver uint64) { }

private sealed class ContextDependency[T any](key Context[T], owner ContextReader) :
  ContextDependency(key, owner) {
  private var cur ContextSnap[T]
  private var hasCur bool
  private var obs ContextSnap[T]
  private var hasObs bool

  internal func Observe(frame ContextValue[T], stateCallback bool) {
    Seen = true
    obs = ContextSnap[T](frame.Value, frame.HasValue, frame, frame.ValueVersion)
    hasObs = true
    if stateCallback {
      StateSeen = true
      Owner.StateReading = true
    }
  }

  internal override func Commit() {
    cur = obs
    hasCur = hasObs
    Committed = true
    Refresh()
  }

  internal override func Refresh() {
    if !hasCur { return }
    let c = cur
    let sel = cast[Context[T]](Key).FindSlot(Owner.Frame, Owner.Window, Owner.Window != nil)
    if Subscribed != sel {
      Detach()
      Subscribed = sel
      sel?.Subscribe(this)
    }
    let same = if let f = sel {
      (f == c.Src && f.ValueVersion == c.Ver)
        || (c.Has == f.HasValue && (!c.Has || EqualityComparer[T].Default.Equals(c.Val, f.Value)))
    } else { !c.Has }
    if !same { Owner.Invalidate() }
    else { cur = ContextSnap[T](c.Val, c.Has, sel, if let s = sel { s.ValueVersion } else { 0uL }) }
  }
}

internal sealed class ContextReader {
  internal var Window Window?
  internal var Frame ContextFrame?
  internal var Provider ContextFrame?
  internal var Cell Cell?
  internal var Virtual VirtualNodeState?
  internal var Invalidated Action?
  internal var Preserve bool
  internal var Queued bool
  internal var NextCommit ContextReader?
  internal var StateReading bool
  private var deps List[ContextDependency]?
  private var reading bool

  internal func Dep[T any](key Context[T]) ContextDependency[T] {
    let list = deps ??= List[ContextDependency]()
    for i in 0 ... list.Count {
      let d = list[i]
      if d.Key == key { return cast[ContextDependency[T]](d) }
    }
    let created = ContextDependency[T](key, this)
    list.Add(created)
    return created
  }

  internal func Begin() {
    if reading { return }
    reading = true
    Preserve = false
    if let list = deps { for i in 0 ... list.Count { list[i].Seen = false } }
  }

  internal func BeginState() {
    Begin()
    StateReading = true
    if let list = deps { for i in 0 ... list.Count { list[i].StateSeen = false } }
  }

  internal func Refresh() { if let list = deps { for i in 0 ... list.Count { list[i].Refresh() } } }

  internal func Commit(preserve bool = false) {
    if let list = deps {
      var i = list.Count
      while i > 0 {
        let d = list[--i]
        if StateReading { d.FromState = d.StateSeen }
        if d.Seen { d.Commit() }
        else if !preserve && !d.FromState {
          d.Detach()
          list.RemoveAt(i)
        }
      }
    }
    Provider?.Commit()
    reading = false
    StateReading = false
  }

  internal func Cancel() {
    Provider?.Cancel()
    if let list = deps {
      var i = list.Count
      while i > 0 { if !list[--i].Committed { list.RemoveAt(i) } }
    }
    reading = false
    StateReading = false
  }

  internal func Invalidate() {
    if let cell = Cell && !cell.building { cell.RestoreDirtyAndSubmit() }
    Virtual?.InvalidateContext()
    Invalidated?.Invoke()
  }

  internal func Dispose() {
    if let list = deps { for i in 0 ... list.Count { list[i].Detach() } }
    deps = nil
    Provider?.Clear()
    Provider = nil
    Frame = nil
    Window = nil
    Cell = nil
    Virtual = nil
    Invalidated = nil
  }
}

private sealed class ContextProvider : Cell {
  private var buildFn ((ContextProvider) -> Blob)?
  internal func SetScope(fn (ContextProvider) -> Blob) {
    buildFn = fn
    MarkDirtyFromInput()
  }
  override func Build() Blob -> buildFn!!(this)
}
