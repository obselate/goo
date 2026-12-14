package Goo

import System
import System.Buffers
import System.Collections.Generic
import System.Threading.Tasks

/// Identifies one retained value independently of other keys of the same type.
/// @typeparam T The value type.
public class Context[T any] {
  private let defaultValue T
  private let hasDefault bool

  /// Creates a key without a default value.
  public init() {
    defaultValue = default(T)
  }

  /// Creates a key with a default value used when no Scope or window value is set.
  /// @param defaultValue The fallback value returned when no provider is active.
  public init(defaultValue T) {
    this.defaultValue = defaultValue
    hasDefault = true
  }

  /// Reads the nearest retained provider and records the current owner as a dependent.
  /// Returns the default value when configured and no provider is active.
  /// @returns The nearest provided value or the configured default.
  /// @exception InvalidOperationException when no owned build is active or no value or default exists.
  public func Read() T {
    let environment = ContextEnvironment.Current
    let window = ContextEnvironment.OwnedWindow()
    let frame = FindSlot(environment.Frame, window, hasDefault)
    guard let slot = frame else {
      throw InvalidOperationException("Context[${typeof(T).Name}].Read has no value in the active lineage: wrap the consumer in Scope(value, build) or call Set(window, value) on the same Context instance.")
    }
    if !slot.HasValue && !hasDefault {
      throw InvalidOperationException("Context[${typeof(T).Name}].Read has no value in the active lineage: wrap the consumer in Scope(value, build) or call Set(window, value) on the same Context instance.")
    }
    observe(environment, slot)
    return slot.HasValue ? slot.Value : defaultValue
  }

  /// Reports whether an active Scope or window value exists for this key and records the current owner as a dependent.
  /// @returns True when an active Scope or window value exists for this key.
  /// @exception InvalidOperationException when no owned build or virtual callback is active.
  public func HasValue() bool {
    let environment = ContextEnvironment.Current
    let window = ContextEnvironment.OwnedWindow()
    let slot = FindSlot(environment.Frame, window, true)!!
    observe(environment, slot)
    return slot.HasValue
  }

  /// Reads the nearest retained provider and records the current owner as a dependent, or returns the default value when absent.
  /// The dependent invalidates if a Scope or window value is later provided or changed.
  /// @returns The provided value, configured default, or default of T when absent.
  /// @exception InvalidOperationException when no owned build or virtual callback is active.
  public func ReadOrDefault() T {
    let environment = ContextEnvironment.Current
    let window = ContextEnvironment.OwnedWindow()
    let slot = FindSlot(environment.Frame, window, true)!!
    observe(environment, slot)
    if slot.HasValue { return slot.Value }
    return hasDefault ? defaultValue : default(T)
  }

  /// Reads the nearest retained provider and records the current owner as a dependent, or returns fallback when absent.
  /// The dependent invalidates if a Scope or window value is later provided or changed.
  /// @param fallback The value returned when no provider or configured default exists.
  /// @returns The provided value, configured default, or fallback when absent.
  /// @exception InvalidOperationException when no owned build or virtual callback is active.
  public func ReadOrDefault(fallback T) T {
    let environment = ContextEnvironment.Current
    let window = ContextEnvironment.OwnedWindow()
    let slot = FindSlot(environment.Frame, window, true)!!
    observe(environment, slot)
    if slot.HasValue { return slot.Value }
    return hasDefault ? defaultValue : fallback
  }

  private func observe(environment ContextEnvironment, slot ContextValue[T]) {
    guard let owner = environment.Reader ?? environment.Cell?.EnsureContextReader()
      ?? environment.Virtual?.EnsureContextReader() else {
      throw InvalidOperationException(
        "Context.Read requires a Cell build or virtual callback. Use Read(window) outside Build."
      )
    }
    if let existing = owner.FindSubscription(this) {
      cast[ContextDependency[T]](existing).Observe(slot, environment.StateCallback)
      return
    }
    let dependency = ContextDependency[T](this, owner)
    owner.AddSubscription(dependency)
    dependency.Observe(slot, environment.StateCallback)
  }

  /// Reads only the window value without subscribing or looking up subtree providers.
  /// Returns the default value when configured and the window has no value.
  /// @param window The owner-thread window.
  /// @returns The window value or configured default.
  /// @exception InvalidOperationException when absent without a default or the owner-thread rule is violated.
  public func Read(window Window) T {
    window.RequireContextThread()
    if let frame = window.ContextValue(this) as ContextValue[T]? && frame.HasValue {
      return frame.Value
    }
    if hasDefault { return defaultValue }
    throw InvalidOperationException("Context[${typeof(T).Name}].Read(window) has no window value: call Set(window, value) on the same Context instance before reading.")
  }

  /// Reports whether the window has an explicit value for this key without registering a dependency.
  /// @param window The owner-thread window.
  /// @returns True when the window has a value for this key.
  public func HasValue(window Window) bool {
    window.RequireContextThread()
    return if let frame = window.ContextValue(this) as ContextValue[T]? { frame.HasValue } else { false }
  }

  /// Reads only the window value without registering a dependency, or returns the default value when absent.
  /// @param window The owner-thread window.
  /// @returns The window value, configured default, or default of T when absent.
  public func ReadOrDefault(window Window) T {
    window.RequireContextThread()
    if let frame = window.ContextValue(this) as ContextValue[T]? && frame.HasValue {
      return frame.Value
    }
    return hasDefault ? defaultValue : default(T)
  }

  /// Reads only the window value without registering a dependency, or returns fallback when absent.
  /// @param window The owner-thread window.
  /// @param fallback The value returned when the window has no value and no default is configured.
  /// @returns The window value, configured default, or fallback when absent.
  public func ReadOrDefault(window Window, fallback T) T {
    window.RequireContextThread()
    if let frame = window.ContextValue(this) as ContextValue[T]? && frame.HasValue {
      return frame.Value
    }
    return hasDefault ? defaultValue : fallback
  }

  /// Sets the window value and queues affected owners without synchronously building them.
  /// Equal values are suppressed with EqualityComparer[T].Default.
  /// @param window The owner-thread window.
  /// @param value The new window value.
  public func Set(window Window, value T) {
    window.RequireContextThread()
    if let frame = window.ContextValue(this) as ContextValue[T]? {
      if frame.Set(value) { frame.Notify() }
    } else {
      window.AddContextValue(this, ContextValue[T](this, value, true))
    }
  }

  /// Clears the window-level value for this key and notifies affected dependents.
  /// @param window The owner-thread window.
  /// @returns True when a window-level value existed and was cleared.
  public func Clear(window Window) bool {
    window.RequireContextThread()
    if let frame = window.ContextValue(this) as ContextValue[T]? && frame.HasValue {
      frame.ClearValue()
      frame.Notify()
      return true
    }
    return false
  }

  /// Describes a retained, layout-transparent provider whose builder runs under its value.
  /// @param value The subtree value.
  /// @param build The deferred subtree builder.
  /// @param key Optional stable sibling key.
  /// @returns A normal Cell mount declaration.
  public func Scope(value T, build Func[Blob], key string? = nil) Blob {
    if build == nil { throw ArgumentNullException("build") }
    return ContextScopeDeclaration[T]{
      Key: key,
      CellType: typeof(ContextProvider),
      ContextKey: this,
      Value: value,
      Builder: build,
    }
  }

  internal func FindSlot(lineage ContextFrame?, window Window?, createWindowSentinel bool) ContextValue[T]? {
    var current = lineage
    while let frame = current {
      if frame.Key == this { return cast[ContextValue[T]](frame) }
      current = frame.Parent
    }
    guard let host = window else { return nil }
    if let existing = host.ContextValue(this) as ContextValue[T]? { return existing }
    if !createWindowSentinel { return nil }
    let sentinel = ContextValue[T](this, defaultValue, false)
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
    @ThreadStatic
    private var current ContextEnvironment

    internal prop Current ContextEnvironment {
      get -> current
      set(v) { current = v }
    }

    internal prop CallbackOwner Cell? {
      get -> current.CallbackCell ?? current.Cell ?? current.Virtual?.CallbackOwner
    }

    internal prop StateReader Cell? {
      get -> current.StateCallback ? nil : current.Virtual?.CallbackOwner
    }

    internal func Enter(environment ContextEnvironment) ContextEnvironment {
      let previous = current
      current = environment
      current.taskId = Task.CurrentId ?? 0
      return previous
    }

    internal func EnterScope(environment ContextEnvironment) ContextEnvironmentScope ->
      ContextEnvironmentScope(Enter(environment))

    internal func HasActiveBuildScope() bool ->
      current.Window != nil
        && (current.Reader != nil || current.Cell != nil || current.Virtual != nil)
        && current.taskId == (Task.CurrentId ?? 0)

    internal func OwnedWindow() Window {
      if current.taskId != (Task.CurrentId ?? 0) {
        throw InvalidOperationException(
          "Async tasks do not inherit Context. Use Read(window) on the owner thread."
        )
      }
      guard let window = Current.Window else {
        throw InvalidOperationException(
          "Context requires an owned build or virtual callback. Use Read(window) outside Build."
        )
      }
      return window
    }
  }
}

internal open class ContextFrame {
  shared {
    private var nextLineageVersion uint64 = 1uL

    internal func NextLineageVersion() uint64 {
      nextLineageVersion++
      return nextLineageVersion
    }
  }

  internal let Key object
  internal var Parent ContextFrame?
  internal var Owner Window?
  internal var ValueVersion uint64
  internal var LineageVersion uint64 = ContextFrame.NextLineageVersion()
  private var dependents List[ContextDependency]?
  private var notifying bool

  internal init(key object) {
    Key = key
  }

  internal func Subscribe(dependency ContextDependency) {
    let list = dependents ?? List[ContextDependency]()
    dependents = list
    dependency.Slot = list.Count
    list.Add(dependency)
  }

  internal func Unsubscribe(dependency ContextDependency) {
    guard let list = dependents else {
      dependency.Slot = -1
      return
    }
    var index = dependency.Slot
    if index < 0 || index >= list.Count || !object.ReferenceEquals(list[index], dependency) {
      index = list.IndexOf(dependency)
      if index < 0 {
        dependency.Slot = -1
        return
      }
    }
    let last = list.Count - 1
    if index != last {
      let moved = list[last]
      list[index] = moved
      moved.Slot = index
    }
    list.RemoveAt(last)
    dependency.Slot = -1
  }

  internal func Notify(lineageChanged bool = false) {
    if notifying { return }
    notifying = true
    try {
      if let list = dependents {
        let count = list.Count
        if count == 1 {
          list[0].Refresh()
        } else if count > 1 {
          let snapshot = ArrayPool[ContextDependency].Shared.Rent(count)
          for i in 0 ... count { snapshot[i] = list[i] }
          try {
            var i = count - 1
            while i >= 0 {
              snapshot[i].Refresh()
              i--
            }
          } finally {
            ArrayPool[ContextDependency].Shared.Return(snapshot, true)
          }
        }
      }
    } finally {
      notifying = false
    }
    Owner?.InvalidateVirtualContexts(this, lineageChanged)
  }

  internal open func Commit() { }

  internal open func Cancel() { }

  internal func Clear() {
    if let list = dependents {
      for i in 0 ... list.Count {
        let dep = list[i]
        dep.Slot = -1
        dep.Subscribed = nil
      }
      list.Clear()
    }
    Owner = nil
    Parent = nil
  }
}

internal sealed class ContextValue[T any] : ContextFrame {
  internal var Value T
  internal var HasValue bool
  private var previous T = default(T)
  private var previousHasValue bool
  private var previousParent ContextFrame?
  private var pending bool

  internal init(key object, value T, hasValue bool) : base(key) {
    Value = value
    HasValue = hasValue
  }

  internal func Set(value T) bool {
    if HasValue && EqualityComparer[T].Default.Equals(Value, value) { return false }
    HasValue = true
    Value = value
    ValueVersion++
    return true
  }

  internal func ClearValue() {
    HasValue = false
    Value = default(T)
    ValueVersion++
  }

  internal func Stage(parent ContextFrame?, value T) {
    if !pending {
      previous = Value
      previousHasValue = HasValue
      previousParent = Parent
      pending = true
    }
    let moved = Parent != parent
    Parent = parent
    if moved { LineageVersion = ContextFrame.NextLineageVersion() }
    if Set(value) || moved { Notify(moved) }
  }

  internal override func Commit() {
    pending = false
    previous = default(T)
    previousParent = nil
  }

  internal override func Cancel() {
    if !pending { return }
    let moved = Parent != previousParent
    Value = previous
    HasValue = previousHasValue
    Parent = previousParent
    ValueVersion++
    if moved { LineageVersion = ContextFrame.NextLineageVersion() }
    pending = false
    previous = default(T)
    previousParent = nil
    Notify(moved)
  }
}

internal open class ContextDependency {
  internal let Key object
  internal let Owner ContextReader
  internal var Subscribed ContextFrame?
  internal var Slot int32 = -1
  internal var Seen bool
  internal var Committed bool
  internal var FromState bool
  internal var StateSeen bool

  internal init(key object, owner ContextReader) {
    Key = key
    Owner = owner
  }

  internal open func Commit() { }

  internal open func Refresh() { }

  internal func Detach() {
    if let frame = Subscribed {
      Subscribed = nil
      frame.Unsubscribe(this)
    }
  }
}

internal sealed class ContextDependency[T any] : ContextDependency {
  private let key Context[T]
  private var value T = default(T)
  private var hasValue bool
  private var observed T = default(T)
  private var observedHasValue bool
  private var source ContextValue[T]?
  private var sourceVersion uint64
  private var observedSource ContextValue[T]?
  private var observedVersion uint64

  internal init(key Context[T], owner ContextReader) : base(key, owner) {
    this.key = key
  }

  internal func Observe(frame ContextValue[T], stateCallback bool) {
    Seen = true
    observed = frame.Value
    observedHasValue = frame.HasValue
    observedSource = frame
    observedVersion = frame.ValueVersion
    if stateCallback {
      StateSeen = true
      Owner.StateReading = true
    }
  }

  internal override func Commit() {
    value = observed
    hasValue = observedHasValue
    source = observedSource
    sourceVersion = observedVersion
    Committed = true
    Refresh()
  }

  internal override func Refresh() {
    if !Committed { return }
    let selected = key.FindSlot(Owner.Frame, Owner.Window, Owner.Window != nil)
    if Subscribed != selected {
      Detach()
      if let next = selected {
        Subscribed = next
        next.Subscribe(this)
      }
    }
    if let frame = selected {
      if frame == source && frame.ValueVersion == sourceVersion { return }
      if hasValue == frame.HasValue && (!hasValue || EqualityComparer[T].Default.Equals(value, frame.Value)) {
        source = frame
        sourceVersion = frame.ValueVersion
        return
      }
    } else if !hasValue {
      source = nil
      sourceVersion = 0uL
      return
    }
    Owner.Invalidate()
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
  private var primaryDep ContextDependency?
  private var dependencies List[ContextDependency]?
  private var reading bool

  internal func FindSubscription(key object) ContextDependency? {
    if let first = primaryDep && first.Key == key { return first }
    if let list = dependencies {
      for index in 0 ... list.Count {
        if list[index].Key == key { return list[index] }
      }
    }
    return nil
  }

  internal func AddSubscription(dependency ContextDependency) {
    if primaryDep == nil {
      primaryDep = dependency
      return
    }
    let list = dependencies ?? List[ContextDependency]()
    dependencies = list
    list.Add(dependency)
  }

  internal func Begin() {
    if reading { return }
    reading = true
    Preserve = false
    if let first = primaryDep { first.Seen = false }
    if let list = dependencies {
      for index in 0 ... list.Count { list[index].Seen = false }
    }
  }

  internal func BeginState() {
    Begin()
    StateReading = true
    if let first = primaryDep { first.StateSeen = false }
    if let list = dependencies {
      for index in 0 ... list.Count { list[index].StateSeen = false }
    }
  }

  internal func Refresh() {
    if let first = primaryDep { first.Refresh() }
    if let list = dependencies {
      for index in 0 ... list.Count { list[index].Refresh() }
    }
  }

  internal func Commit(preserve bool = false) {
    if let first = primaryDep {
      if StateReading { first.FromState = first.StateSeen }
      if first.Seen {
        first.Commit()
      } else if !preserve && !first.FromState {
        first.Detach()
        primaryDep = nil
      }
    }
    if let list = dependencies {
      var index = list.Count - 1
      while index >= 0 {
        let dependency = list[index]
        if StateReading { dependency.FromState = dependency.StateSeen }
        if dependency.Seen {
          dependency.Commit()
        } else if !preserve && !dependency.FromState {
          dependency.Detach()
          list.RemoveAt(index)
        }
        index--
      }
      if primaryDep == nil && list.Count > 0 {
        primaryDep = list[list.Count - 1]
        list.RemoveAt(list.Count - 1)
      }
    }
    Provider?.Commit()
    reading = false
    StateReading = false
  }

  internal func Cancel() {
    Provider?.Cancel()
    if let first = primaryDep && !first.Committed { primaryDep = nil }
    if let list = dependencies {
      var index = list.Count - 1
      while index >= 0 {
        if !list[index].Committed { list.RemoveAt(index) }
        index--
      }
      if primaryDep == nil && list.Count > 0 {
        primaryDep = list[list.Count - 1]
        list.RemoveAt(list.Count - 1)
      }
    }
    reading = false
    StateReading = false
  }

  internal func Invalidate() {
    if let cell = Cell {
      if !cell.building { cell.RestoreDirtyAndSubmit() }
    }
    Virtual?.InvalidateContext()
    Invalidated?.Invoke()
  }

  internal func Dispose() {
    if let first = primaryDep {
      first.Detach()
      primaryDep = nil
    }
    if let list = dependencies {
      for index in 0 ... list.Count { list[index].Detach() }
      list.Clear()
    }
    Provider?.Clear()
    Provider = nil
    Frame = nil
    Window = nil
    Cell = nil
    Virtual = nil
    Invalidated = nil
  }
}

internal interface IContextScopeDeclaration {
  prop Builder Func[Blob] { get; }
  prop ScopeCallbackOwner Cell? { get; }
  func Prepare(provider ContextProvider) ContextFrame;
}

internal sealed class ContextScopeDeclaration[T any] : CellElement, IContextScopeDeclaration {
  internal prop ContextKey Context[T] { get; init; }
  internal prop Value T { get; init; }
  internal prop Builder Func[Blob] { get; init; }
  internal prop ScopeCallbackOwner Cell? { get -> CallbackOwner }

  prop (IContextScopeDeclaration) Builder Func[Blob] { get -> Builder }
  prop (IContextScopeDeclaration) ScopeCallbackOwner Cell? { get -> ScopeCallbackOwner }

  internal override func CreateCell() Cell -> ContextProvider()

  internal override func ApplyCellInput(cell Cell) {
    if cell is ContextProvider {
      cell.SetDeclaration(this)
    }
  }

  func (IContextScopeDeclaration) Prepare(provider ContextProvider) ContextFrame {
    let reader = provider.EnsureContextReader()
    var frame = reader.Provider as ContextValue[T]?
    if frame == nil || frame.Key != ContextKey {
      reader.Provider?.Clear()
      frame = ContextValue[T](ContextKey, Value, true)
      reader.Provider = frame
    }
    frame.Owner = provider.contextWindow
    frame.Stage(provider.incomingContext, Value)
    return frame
  }
}

internal sealed class ContextProvider : Cell {
  private var declaration IContextScopeDeclaration?

  internal func SetDeclaration(value IContextScopeDeclaration) {
    declaration = value
    MarkDirtyFromInput()
  }

  override func Build() Blob {
    let input = declaration!!
    let frame = input.Prepare(this)
    let reader = EnsureContextReader()
    outgoingContext = frame
    reader.Frame = frame
    using let _ = ContextEnvironment.EnterScope(ContextEnvironment{
      Window: contextWindow, Frame: frame, Reader: reader, CallbackCell: input.ScopeCallbackOwner,
    })
    return input.Builder()
  }
}

internal struct ContextEnvironmentScope : IDisposable {
  private let previous ContextEnvironment
  internal init(previous ContextEnvironment) { this.previous = previous }
  public func Dispose() { ContextEnvironment.Current = previous }
}
