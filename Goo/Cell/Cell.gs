package Goo

import System
import System.Collections.Concurrent
import System.Collections.Generic
import System.Collections.Specialized
import System.ComponentModel
import System.Diagnostics.CodeAnalysis
import System.Reflection
import System.Threading
import System.Threading.Tasks

internal sealed class CellMountFactory[TCell Cell init()] {
  shared {
    internal let Instance Func[Cell] = () -> TCell()
  }
}

internal sealed class CellTypeMetadata {
  internal let OverridesMounted bool
  internal let OverridesUnmounting bool
  internal let OverridesOnError bool

  internal init(overridesMounted bool, overridesUnmounting bool, overridesOnError bool) {
    OverridesMounted = overridesMounted
    OverridesUnmounting = overridesUnmounting
    OverridesOnError = overridesOnError
  }

  shared {
    private let cache ConcurrentDictionary[Type, CellTypeMetadata] = ConcurrentDictionary[Type, CellTypeMetadata]()

    internal func For(
      @DynamicallyAccessedMembers(DynamicallyAccessedMemberTypes.PublicMethods | DynamicallyAccessedMemberTypes.NonPublicMethods) type Type
    ) CellTypeMetadata {
      if cache.TryGetValue(type, out var existing) { return existing }
      let created = analyze(type)
      cache.TryAdd(type, created)
      return created
    }

    private func analyze(
      @DynamicallyAccessedMembers(DynamicallyAccessedMemberTypes.PublicMethods | DynamicallyAccessedMemberTypes.NonPublicMethods) type Type
    ) CellTypeMetadata {
      let mounted = type.GetMethod("Mounted", BindingFlags.Instance | BindingFlags.NonPublic, nil, Type.EmptyTypes, nil)
      let unmounting = type.GetMethod("Unmounting", BindingFlags.Instance | BindingFlags.NonPublic, nil, Type.EmptyTypes, nil)
      let onError = type.GetMethod("OnError", BindingFlags.Instance | BindingFlags.NonPublic, nil, []Type{ typeof(Exception), typeof(Cell) }, nil)
      let overridesMounted = mounted != nil && mounted.DeclaringType != typeof(Cell)
      let overridesUnmounting = unmounting != nil && unmounting.DeclaringType != typeof(Cell)
      let overridesOnError = onError != nil && onError.DeclaringType != typeof(Cell)
      return CellTypeMetadata(overridesMounted, overridesUnmounting, overridesOnError)
    }
  }
}

/// Defines a stateful Goo component.
/// Rebuilds happen on mount, State or Context changes, unequal View or Cell<T> props, tracked Anim ticks, UI callback completion, or Rebuild calls.
@DynamicallyAccessedMembers(DynamicallyAccessedMemberTypes.PublicMethods | DynamicallyAccessedMemberTypes.NonPublicMethods)
public open class Cell {
  private let rebuildGate object
  private var typeMeta CellTypeMetadata?
  internal var rebuildSubmission Action[Cell]?
  // Protected by rebuildGate: bit 0 = dirty, bit 1 = disposed, bit 2 = unmounting.
  private var lifecycleFlags uint8
  // UI-thread build flags: 1=building, 2=mountHookQueued, 4=mountHookRun, 8=skipCallbackRebuild, 16=inErrorFallback.
  private var buildFlags int32
  internal var DirtyCause LayoutCause
  internal var directChild Cell?
  internal var mountKey string?
  internal var mountType Type?
  internal var outputKey string?
  internal var anims List[MotionParticle]?
  internal var motionPump MotionPump?
  internal var retainedMotionInvalidation Action[ReconcileEffects]?
  internal var mountedNode Node?
  internal var mountedOwner Cell?
  internal var mountGeneration int64
  private var queuedBy object?
  internal var incomingContext ContextFrame?
  internal var incomingContextVersion uint64
  internal var outgoingContext ContextFrame?
  internal var contextWindow Window?
  internal var contextReader ContextReader?
  private var primaryState StateDependency?
  private var primaryStateSlot int32
  private var stateReads List[StateSubscriptionEntry]?
  private var stateReadCount int32
  private var lifetimeSource CancellationTokenSource?
  private var latestSources Dictionary[string, CancellationTokenSource]?
  private var ownedTimers List[WindowTimer]?
  private var callbackGeneration int64
  private var callbackContext WindowCallbackContext?
  private var callbackDepth int32
  internal var caughtError Exception?
  internal var caughtSource Cell?
  internal var slotLayoutTraits object?

  private func flag(mask int32) bool -> (buildFlags & mask) != 0
  private func setFlag(mask int32, value bool) {
    buildFlags = value ? (buildFlags | mask) : (buildFlags & ~mask)
  }

  internal prop dirty bool {
    get -> (lifecycleFlags & uint8(1)) != uint8(0)
    set -> lifecycleFlags = value ? (lifecycleFlags | uint8(1)) : (lifecycleFlags & ~uint8(1))
  }
  internal prop disposed bool {
    get -> (lifecycleFlags & uint8(2)) != uint8(0)
    set -> lifecycleFlags = value ? (lifecycleFlags | uint8(2)) : (lifecycleFlags & ~uint8(2))
  }
  private prop unmounting bool {
    get -> (lifecycleFlags & uint8(4)) != uint8(0)
    set -> lifecycleFlags = value ? (lifecycleFlags | uint8(4)) : (lifecycleFlags & ~uint8(4))
  }

  internal prop building bool { get -> flag(1); set -> setFlag(1, value) }
  private prop mountHookQueued bool { get -> flag(2); set -> setFlag(2, value) }
  private prop mountHookRun bool { get -> flag(4); set -> setFlag(4, value) }
  private prop skipCallbackRebuild bool { get -> flag(8); set -> setFlag(8, value) }
  internal prop inErrorFallback bool { get -> flag(16); set -> setFlag(16, value) }

  internal prop CallbackGenerationSnapshot int64 {
    get { lock rebuildGate { return callbackGeneration } }
  }

  private func metadata() CellTypeMetadata {
    if let cached = typeMeta { return cached }
    let resolved = CellTypeMetadata.For(GetType())
    typeMeta = resolved
    return resolved
  }

  internal prop OverridesOnError bool { get -> metadata().OverridesOnError }

  internal func RebuildFromState() {
    Rebuild()
  }

  internal open prop PropsOwner Cell? { get -> nil }

  internal prop ContextWindow Window? {
    get { lock rebuildGate { return contextWindow } }
  }

  /// Gets the owning window on its UI thread from binding until Unmounting returns.
  protected prop Host Window {
    get {
      guard let window = disposed ? nil : contextWindow else {
        throw InvalidOperationException("${GetType().Name}.Host requires a mounted Cell.")
      }
      window.requireUiThread("Cell.Host")
      return window
    }
  }

  /// Gets a token on the UI thread, valid from window binding and cancelled after Unmounting returns.
  protected prop Lifetime CancellationToken {
    get {
      contextWindow?.requireUiThread("Cell.Lifetime")
      if disposed { return CancellationToken(true) }
      if contextWindow == nil { throw InvalidOperationException("${GetType().Name}.Lifetime requires window binding.") }
      lifetimeSource ??= CancellationTokenSource()
      return lifetimeSource!!.Token
    }
  }

  /// Cancels the previous request with this name and links a new token to Lifetime. Call on the UI thread.
  protected func Latest(name string) CancellationToken {
    contextWindow?.requireUiThread("Cell.Latest")
    if name == nil { throw ArgumentNullException("name") }
    if disposed { return CancellationToken(true) }
    if contextWindow == nil { throw InvalidOperationException("${GetType().Name}.Latest requires window binding.") }
    let sources = latestSources ?? Dictionary[string, CancellationTokenSource](StringComparer.Ordinal)
    latestSources = sources
    if sources.TryGetValue(name, out var previous) {
      previous.Cancel()
      previous.Dispose()
    }
    let source = CancellationTokenSource.CreateLinkedTokenSource(Lifetime)
    sources[name] = source
    return source.Token
  }

  /// Posts an action from any thread. Unmounting discards pending actions.
  protected func Post(action Action) bool {
    if action == nil { throw ArgumentNullException("action") }
    if IsBuilding { throw InvalidOperationException("Cell.Post is not allowed during Build.") }
    var window Window?
    var generation int64
    lock rebuildGate {
      if disposed || contextWindow == nil { return false }
      window = contextWindow
      generation = callbackGeneration
    }
    guard let host = window else { return false }
    return host.Post(() -> {
      if callbackGeneration == generation && MountedNode() != nil { RunOwnedAction(action) }
    })
  }

  /// Starts an asynchronous task bound to this Cell's Lifetime (or named Latest token) on the UI thread.
  /// Rebuilds at first await and on completion, ignores cancellation, and routes faults to OnError.
  protected func Run(work Func[CancellationToken, Task], latest string? = nil) {
    if work == nil { throw ArgumentNullException("work") }
    if IsBuilding { throw InvalidOperationException("Cell.Run is not allowed during Build.") }
    if disposed || contextWindow == nil { return }
    let token = if let name = latest { Latest(name) } else { Lifetime }
    let generation = CallbackGenerationSnapshot
    let previous = BeginCallbackScope()
    var task Task?
    try {
      task = work(token)
    } catch (error OperationCanceledException) when token.IsCancellationRequested {
      EndCallbackScope(previous, false)
      return
    } catch (error Exception) {
      EndCallbackScope(previous, false)
      ReportAsyncError(error)
      return
    }
    EndCallbackScope(previous, true)
    let running = task
    if running == nil { return }
    if running.IsCompleted {
      if running.IsFaulted && !token.IsCancellationRequested {
        if let err = running.Exception {
          ReportAsyncError(err.InnerExceptions.Count == 1 ? err.InnerExceptions[0] : err)
        }
      }
      return
    }
    let window = contextWindow
    running.ContinueWith((completed Task) -> {
      let finish = () -> {
        if disposed || CallbackGenerationSnapshot != generation || token.IsCancellationRequested { return }
        if completed.IsFaulted {
          if let err = completed.Exception {
            let inner = err.InnerExceptions.Count == 1 ? err.InnerExceptions[0] : err
            if inner is OperationCanceledException && token.IsCancellationRequested { return }
            ReportAsyncError(inner)
          }
        } else if !completed.IsCanceled {
          Rebuild()
        }
      }
      if let host = window { host.Post(finish) }
    }, TaskScheduler.Default)
  }

  /// Runs CPU or blocking work on the thread pool bound to this Cell's Lifetime (or named Latest token).
  /// Faults are marshaled to the UI thread and routed to OnError.
  protected func RunBackground(work Action[CancellationToken], latest string? = nil) {
    if work == nil { throw ArgumentNullException("work") }
    if IsBuilding { throw InvalidOperationException("Cell.RunBackground is not allowed during Build.") }
    if disposed || contextWindow == nil { return }
    let token = if let name = latest { Latest(name) } else { Lifetime }
    let generation = CallbackGenerationSnapshot
    let window = contextWindow
    Task.Run(() -> {
      try {
        work(token)
      } catch (error OperationCanceledException) when token.IsCancellationRequested {
        return
      } catch (error Exception) {
        if token.IsCancellationRequested { return }
        if let host = window {
          host.Post(() -> {
            if !disposed && CallbackGenerationSnapshot == generation { ReportAsyncError(error) }
          })
        }
      }
    }, token)
  }

  /// Runs an action once on the UI thread after a delay.
  /// @param delay The nonnegative delay before invoking action.
  /// @param action The callback to run once.
  /// @returns A cancellable window timer.
  protected func After(delay TimeSpan, action Action) WindowTimer {
    if IsBuilding { throw InvalidOperationException("Cell.After is not allowed during Build.") }
    if disposed || contextWindow == nil { return WindowTimer.Inactive() }
    return Host.AddCellTimer(this, delay.TotalMilliseconds, action, false)
  }

  /// Runs an action repeatedly on the UI thread at an interval.
  /// @param interval The positive interval between invocations.
  /// @param action The callback to run repeatedly.
  /// @returns A cancellable window timer.
  protected func Every(interval TimeSpan, action Action) WindowTimer {
    if IsBuilding { throw InvalidOperationException("Cell.Every is not allowed during Build.") }
    if disposed || contextWindow == nil { return WindowTimer.Inactive() }
    return Host.AddCellTimer(this, interval.TotalMilliseconds, action, true)
  }

  /// Runs once on the UI thread after the first layout and before paint. Handles have geometry.
  protected open func Mounted() { }

  /// Runs once on the UI thread before elements are removed and Lifetime is cancelled, parent before child.
  protected open func Unmounting() { }

  /// Handles an uncaught exception thrown while building, mounting, or running async work in this Cell or a descendant.
  /// Return a fallback Blob to display until Retry() is called, or nil to let the error bubble to an ancestor Cell.
  protected open func OnError(error Exception, source Cell) Blob? -> nil

  /// Clears a caught error on this boundary Cell and schedules a fresh Build.
  protected func Retry() {
    contextWindow?.requireUiThread("Cell.Retry")
    caughtError = nil
    caughtSource = nil
    Rebuild()
  }

  internal func RequestHotReloadRebuild() {
    caughtError = nil
    caughtSource = nil
    RequestRebuild()
  }

  /// Suppresses the automatic post-callback Rebuild for the currently executing UI event handler on this Cell.
  protected func SkipRebuild() {
    skipCallbackRebuild = true
  }

  private func dispatchOwner() Cell -> PropsOwner ?? mountedOwner ?? this

  /// Invokes an upward callback under the mounting owner's callback and auto-rebuild scope.
  /// @param callback The optional callback supplied via props.
  protected func Dispatch(callback Action?) {
    CallbackDispatch.Invoke(callback, dispatchOwner())
  }

  /// Invokes a one-argument upward callback under the mounting owner's callback and auto-rebuild scope.
  /// @typeparam T The callback argument type.
  /// @param callback The optional callback supplied via props.
  /// @param value The argument passed to callback.
  protected func Dispatch[T any](callback Action[T]?, value T) {
    CallbackDispatch.Invoke(callback, value, dispatchOwner())
  }

  /// Invokes a two-argument upward callback under the mounting owner's callback and auto-rebuild scope.
  /// @typeparam T1 The first callback argument type.
  /// @typeparam T2 The second callback argument type.
  /// @param callback The optional callback supplied via props.
  /// @param first The first argument passed to callback.
  /// @param second The second argument passed to callback.
  protected func Dispatch[T1 any, T2 any](callback Action[T1, T2]?, first T1, second T2) {
    CallbackDispatch.Invoke(callback, first, second, dispatchOwner())
  }

  /// Invokes an asynchronous upward callback under the mounting owner's callback, rebuild, and error-boundary scope.
  /// @param callback The optional asynchronous callback supplied via props.
  protected func DispatchAsync(callback Func[Task]?) {
    CallbackDispatch.InvokeAsync(callback, dispatchOwner())
  }

  /// Invokes a one-argument asynchronous upward callback under the mounting owner's callback, rebuild, and error-boundary scope.
  /// @typeparam T The callback argument type.
  /// @param callback The optional asynchronous callback supplied via props.
  /// @param value The argument passed to callback.
  protected func DispatchAsync[T any](callback Func[T, Task]?, value T) {
    CallbackDispatch.InvokeAsync(callback, value, dispatchOwner())
  }

  internal func ReportAsyncError(error Exception) {
    if TryDispatchError(error, this) { return }
    System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(error).Throw()
  }

  internal func TryHandleError(error Exception, source Cell) bool {
    if disposed || inErrorFallback || caughtError != nil || !OverridesOnError { return false }
    caughtError = error
    caughtSource = source
    RestoreDirtyAndSubmit()
    return true
  }

  internal func TryDispatchError(error Exception, source Cell) bool {
    var current Cell? = this
    while let candidate = current {
      if candidate.TryHandleError(error, source) { return true }
      if let owner = candidate.mountedOwner {
        current = owner
      } else {
        var node = candidate.mountedNode?.Parent
        current = nil
        while let parent = node {
          if let fiber = parent.Fiber {
            current = fiber
            break
          }
          node = parent.Parent
        }
      }
    }
    return false
  }

  internal func BeginCallback() SynchronizationContext? {
    let previous = SynchronizationContext.Current
    if let window = contextWindow {
      let context = callbackContext ?? WindowCallbackContext(window, this)
      callbackContext = context
      SynchronizationContext.SetSynchronizationContext(context.ForHost(previous))
    }
    return previous
  }

  internal func EndCallback(previous SynchronizationContext?) {
    SynchronizationContext.SetSynchronizationContext(previous)
  }

  internal func BeginCallbackScope() SynchronizationContext? {
    if callbackDepth == 0 { skipCallbackRebuild = false }
    callbackDepth++
    return BeginCallback()
  }

  internal func EndCallbackScope(previous SynchronizationContext?, autoRebuild bool) {
    callbackDepth--
    let shouldRebuild = autoRebuild && !skipCallbackRebuild && !building && callbackDepth == 0
    if callbackDepth == 0 { skipCallbackRebuild = false }
    EndCallback(previous)
    if shouldRebuild { Rebuild() }
  }

  internal func RunOwnedAction(action Action) {
    if disposed { return }
    let previous = BeginCallbackScope()
    var completed = false
    try {
      action()
      completed = true
    } finally {
      EndCallbackScope(previous, completed)
    }
  }

  internal func CompleteMount() {
    if disposed || mountHookRun || mountedNode == nil { return }
    mountHookRun = true
    if !metadata().OverridesMounted { return }
    let previous = BeginCallbackScope()
    try {
      Mounted()
      EndCallbackScope(previous, false)
    } catch (error Exception) {
      EndCallbackScope(previous, false)
      if !TryDispatchError(error, this) { rethrow }
    }
  }

  internal func OwnTimer(timer WindowTimer) {
    let list = ownedTimers ?? List[WindowTimer]()
    ownedTimers = list
    list.Add(timer)
  }

  internal func ReleaseTimer(timer WindowTimer) {
    ownedTimers?.Remove(timer)
  }

  internal func UpdateStateSlot(state StateDependency, slot int32) {
    if object.ReferenceEquals(primaryState, state) {
      primaryStateSlot = slot
      return
    }
    guard let reads = stateReads else { return }
    for i in 0 ... reads.Count {
      if object.ReferenceEquals(reads[i].State, state) {
        var entry = reads[i]
        entry.Slot = slot
        reads[i] = entry
        return
      }
    }
  }

  internal func ReadState(state StateDependency) {
    if stateReadCount == 0 {
      if object.ReferenceEquals(primaryState, state) {
        stateReadCount = 1
        return
      }
      if primaryState == nil {
        primaryState = state
        primaryStateSlot = state.AddReader(this)
        stateReadCount = 1
        return
      }
    } else if object.ReferenceEquals(primaryState, state) {
      return
    } else if let reads = stateReads {
      let extraIdx = stateReadCount - 1
      if extraIdx < reads.Count && object.ReferenceEquals(reads[extraIdx].State, state) {
        stateReadCount++
        return
      }
    }
    var index = -1
    if let reads = stateReads {
      for i in 0 ... reads.Count {
        if object.ReferenceEquals(reads[i].State, state) {
          index = i + 1
          break
        }
      }
    }
    if index >= 0 && index < stateReadCount { return }
    if index < 0 {
      let slot = state.AddReader(this)
      let reads = stateReads ?? List[StateSubscriptionEntry]()
      stateReads = reads
      reads.Add(StateSubscriptionEntry{ State: state, Slot: slot })
      index = reads.Count
    }
    if index != stateReadCount {
      let reads = stateReads!!
      if stateReadCount == 0 {
        let moved = reads[index - 1]
        reads[index - 1] = StateSubscriptionEntry{ State: primaryState!!, Slot: primaryStateSlot }
        primaryState = moved.State
        primaryStateSlot = moved.Slot
      } else {
        let swapped = reads[stateReadCount - 1]
        reads[stateReadCount - 1] = reads[index - 1]
        reads[index - 1] = swapped
      }
    }
    stateReadCount++
  }

  private func ClearStateReads() {
    if let state = primaryState {
      state.RemoveReader(this, primaryStateSlot)
      primaryState = nil
      primaryStateSlot = 0
    }
    if let reads = stateReads {
      for index in 0 ... reads.Count {
        let entry = reads[index]
        entry.State.RemoveReader(this, entry.Slot)
      }
      reads.Clear()
    }
    stateReadCount = 0
  }

  private func CommitStateReads() {
    if stateReadCount == 0 {
      ClearStateReads()
      return
    }
    if let reads = stateReads {
      let keepExtra = stateReadCount - 1
      while reads.Count > keepExtra {
        let index = reads.Count - 1
        let entry = reads[index]
        entry.State.RemoveReader(this, entry.Slot)
        reads.RemoveAt(index)
      }
    }
  }

  internal func EnsureContextReader() ContextReader {
    let reader = contextReader ?? ContextReader{Window: contextWindow, Frame: incomingContext, Cell: this}
    contextReader = reader
    reader.Begin()
    return reader
  }

  internal func BindContext(frame ContextFrame?, window Window?) {
    let version = frame?.LineageVersion ?? 0uL
    if incomingContext == frame && incomingContextVersion == version && contextWindow == window { return }
    incomingContext = frame
    incomingContextVersion = version
    if contextWindow != window { callbackContext = nil }
    lock rebuildGate { contextWindow = window }
    outgoingContext = contextReader?.Provider ?? frame
    if let reader = contextReader {
      reader.Frame = outgoingContext
      reader.Window = window
      reader.Refresh()
      if reader.Provider != nil { MarkDirtyFromInput() }
    }
    if let child = directChild { child.BindContext(outgoingContext, window) }
  }

  /// Creates a component.
  protected init() {
    rebuildGate = Object()
  }

  /// Builds the component tree.
  protected open func Build() Blob -> Container{}

  /// Requests a rebuild of this component.
  protected func Rebuild() {
    if disposed || unmounting || contextWindow?.callbackClosing == true { return }
    contextWindow?.requireUiThread("Cell.Rebuild")
    if building {
      throw InvalidOperationException("${GetType().Name}.Rebuild was called during Build: change state in an input handler or Cell.Post callback instead of Build.")
    }
    var submit Action[Cell]?
    lock rebuildGate {
      DirtyCause = LayoutOrigin.Combine(DirtyCause, LayoutOrigin.Current)
      if dirty { return }
      dirty = true
      submit = rebuildSubmission
    }
    if let hook = submit { hook(this) }
  }

  internal func SetRebuildSubmission(h Action[Cell]?) {
    lock rebuildGate { rebuildSubmission = h }
  }

  internal func MarkDirtyFromInput() {
    lock rebuildGate {
      DirtyCause = LayoutOrigin.Combine(DirtyCause, LayoutOrigin.Current)
      dirty = true
    }
  }

  internal func ClearDirty() {
    lock rebuildGate {
      dirty = false
      DirtyCause = LayoutCause.None
    }
  }

  internal func RestoreDirtyAndSubmit() {
    var submit Action[Cell]?
    lock rebuildGate {
      if disposed { return }
      DirtyCause = LayoutOrigin.Combine(DirtyCause, LayoutOrigin.Current)
      dirty = true
      submit = rebuildSubmission
    }
    if let hook = submit { hook(this) }
  }

  internal func IsDirty() bool {
    lock rebuildGate { return dirty }
  }

  internal func IsDirtyFor(cause LayoutCause) bool ->
    IsDirty() && (cause == LayoutCause.None
      || LayoutOrigin.IsApplication(DirtyCause) == LayoutOrigin.IsApplication(cause))

  internal func HasDirtyFor(cause LayoutCause) bool ->
    IsDirtyFor(cause) || directChild?.HasDirtyFor(cause) == true

  internal func TryQueue(owner object) int64 {
    lock rebuildGate {
      if disposed || mountedNode == nil || queuedBy == owner { return 0 }
      queuedBy = owner
      return mountGeneration
    }
  }

  internal func TryQueueCanonical(owner object, out queued Cell) int64 {
    lock rebuildGate {
      guard let mounted = disposed ? nil : mountedNode else {
        queued = this
        return 0
      }
      queued = mounted.Fiber ?? this
      if queued == this {
        if queuedBy == owner { return 0 }
        queuedBy = owner
        return mountGeneration
      }
    }
    return queued.TryQueue(owner)
  }

  internal func ClearQueue(owner object) {
    lock rebuildGate {
      if queuedBy == owner { queuedBy = nil }
    }
  }

  internal func MountedNodeFor(generation int64) Node? {
    lock rebuildGate {
      return if disposed || mountGeneration != generation { nil } else { mountedNode }
    }
  }

  internal func MountedNode() Node? {
    lock rebuildGate { return disposed ? nil : mountedNode }
  }

  internal func AttachMount(n Node, owner Cell?) {
    lock rebuildGate {
      if mountedNode == n && mountedOwner == owner { return }
      mountedNode = n
      mountedOwner = owner
      mountGeneration++
    }
    if !mountHookQueued && metadata().OverridesMounted {
      mountHookQueued = true
      contextWindow?.QueueCellMount(this)
    }
  }

  internal func ClaimMount(declaredType Type) {
    lock rebuildGate {
      if disposed {
        throw InvalidOperationException("Cannot mount disposed Cell ${GetType().Name}: return a fresh Cell instance from the Cell.Mount factory.")
      }
      if mountType != nil || mountedNode != nil {
        throw InvalidOperationException("Cell ${GetType().Name} is already mounted or being mounted: return a fresh Cell instance for each Cell.Mount factory call.")
      }
      mountType = declaredType
    }
  }

  internal func ReleaseMountClaim(error Exception) {
    lock rebuildGate {
      if mountedNode != nil { return }
      mountType = nil
      contextWindow = nil
      callbackContext = nil
    }
    ClearStateReads()
    if let cancellationError = CancelOwnedWork() {
      error.Data["Goo.Cell.CancellationError"] = cancellationError
    }
  }

  internal func RequestRebuild() { Rebuild() }

  internal func RefreshDirectMounts(n Node) {
    lock rebuildGate {
      if mountedNode != n {
        mountedNode = n
        mountGeneration++
      }
    }
    if let attachment = this as AccessibilityAttachmentCell { attachment.Invalidate() }
    if let child = directChild { child.RefreshDirectMounts(n) }
  }

  internal func Render() Blob {
    stateReadCount = 0
    let previous = StateReader
    StateReader = this
    building = true
    try {
      if let err = caughtError {
        let src = caughtSource ?? this
        inErrorFallback = true
        try {
          if let fallback = OnError(err, src) {
            CommitStateReads()
            return fallback
          }
        } finally {
          inErrorFallback = false
        }
        caughtError = nil
        caughtSource = nil
        System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(err).Throw()
      }
      let result = BuildOutput()
      CommitStateReads()
      return result
    } catch (error Exception) {
      if !inErrorFallback && OverridesOnError {
        inErrorFallback = true
        try {
          if let fallback = OnError(error, this) {
            caughtError = error
            caughtSource = this
            CommitStateReads()
            return fallback
          }
        } finally {
          inErrorFallback = false
        }
      }
      rethrow
    } finally {
      building = false
      StateReader = previous
    }
  }

  internal open func BuildOutput() Blob -> Build()

  private func CancelOwnedWork() Exception? {
    lock rebuildGate { callbackGeneration++ }
    var firstError Exception?
    try { lifetimeSource?.Cancel() } catch (error Exception) { firstError ??= error }
    if let sources = latestSources {
      for (_, source) in sources {
        try { source.Cancel() } catch (error Exception) { firstError ??= error }
        source.Dispose()
      }
      sources.Clear()
    }
    lifetimeSource?.Dispose()
    if let timers = ownedTimers {
      while timers.Count != 0 { timers[timers.Count - 1].Dispose() }
    }
    lifetimeSource = nil
    return firstError
  }

  internal func DisposeMounted() {
    lock rebuildGate {
      if disposed || unmounting { return }
      unmounting = true
      rebuildSubmission = nil
    }
    var firstError Exception?
    if contextWindow != nil && metadata().OverridesUnmounting {
      try {
        let previous = BeginCallback()
        try { Unmounting() } finally { EndCallback(previous) }
      } catch (error Exception) { firstError = error }
    }
    lock rebuildGate {
      disposed = true
      contextWindow = nil
      callbackContext = nil
    }
    let cancellationError = CancelOwnedWork()
    firstError ??= cancellationError
    lock rebuildGate {
      motionPump = nil
      retainedMotionInvalidation = nil
      mountedNode = nil
      mountedOwner = nil
      mountGeneration++
      queuedBy = nil
    }
    ClearStateReads()
    contextReader?.Dispose()
    contextReader = nil
    incomingContext = nil
    incomingContextVersion = 0uL
    outgoingContext = nil
    caughtError = nil
    caughtSource = nil

    if let list = anims {
      for i in 0 ... list.Count {
        try { list[i].Dispose() }
        catch (error Exception) { firstError ??= error }
      }
    }
    if let child = directChild {
      directChild = nil
      try { child.DisposeMounted() }
      catch (error Exception) { firstError ??= error }
    }
    if let disposable = this as IDisposable? {
      try { disposable.Dispose() }
      catch (error Exception) { firstError ??= error }
    }
    if let error = firstError {
      System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(error).Throw()
    }
  }

  /// Creates an animation owned by this component.
  /// Reading Anim.Value during Build subscribes only the reading Cell; passing the Anim to AnimatedStyle causes zero rebuilds.
  protected func Animate[TValue](initial TValue, onChange Action[TValue]? = nil,
    converter MotionConverter[TValue]? = nil) Anim[TValue] {
    if building {
      throw InvalidOperationException("${GetType().Name}.Animate cannot be called during Build: create Anim instances as fields or in Mounted/handlers.")
    }
    return registerAnim[TValue](Anim[TValue](initial, converter ?? MotionConverters.For[TValue](initial), nil, onChange))
  }

  private func registerAnim[T](a Anim[T]) Anim[T] {
    a.SetOwner(this)
    OwnMotionParticle(a.Handle)
    return a
  }

  internal func BindPump(pump MotionPump) {
    if disposed { return }
    motionPump = pump
    if let list = anims {
      for i in 0 ... list.Count { list[i].Bind(pump) }
    }
    if let child = directChild { child.BindPump(pump) }
  }

  internal func OwnMotionParticle(p MotionParticle) {
    let list = anims ?? List[MotionParticle]()
    anims = list
    list.Add(p)
    if !disposed {
      if let pump = motionPump { p.Bind(pump) }
    }
  }

  internal func ReleaseMotionParticle(p MotionParticle) {
    anims?.Remove(p)
  }

  internal func SetRetainedMotionInvalidation(h Action[ReconcileEffects]?) {
    retainedMotionInvalidation = h
  }

  internal func InvalidateRetainedMotion(e ReconcileEffects) {
    if !disposed { retainedMotionInvalidation?.Invoke(e) }
  }

  shared {
    @ThreadStatic
    internal var StateReader Cell?
    internal func EnterStateReaderScope(cell Cell?) CellReaderScope {
      let previous = StateReader
      StateReader = cell
      return CellReaderScope(previous)
    }
    internal prop IsBuilding bool {
      get -> StateReader != nil || StateReadScope.Current != nil || ContextEnvironment.StateReader != nil
    }

    /// Subscribes the active Build or retained scope to an INotifyPropertyChanged object (and INotifyCollectionChanged when also implemented) and returns it.
    /// @typeparam T The observable reference type.
    /// @param target The non-nil object to observe.
    /// @returns The target instance.
    public func Observe[T INotifyPropertyChanged class](target T) T {
      ArgumentNullException.ThrowIfNull(target, "target")
      ExternalNotifyBridge.Observe(target)
      return target
    }

    /// Subscribes the active Build or retained scope to an INotifyCollectionChanged collection (and INotifyPropertyChanged when also implemented) and returns it.
    /// @typeparam T The observable collection reference type.
    /// @param target The non-nil collection to observe.
    /// @returns The target collection instance.
    public func ObserveCollection[T INotifyCollectionChanged class](target T) T {
      ArgumentNullException.ThrowIfNull(target, "target")
      ExternalNotifyBridge.Observe(target)
      return target
    }

    /// Creates an isolated reactive build scope without defining a Cell subclass.
    public func Scope(build Func[Blob], key string? = nil) Blob {
      if build == nil { throw ArgumentNullException("build") }
      return CellScopeElement{
        Key: key,
        CellType: typeof(ScopeCell),
        Builder: build,
      }
    }

    /// Creates an isolated reactive build scope driven by a value snapshot.
    public func Scope[TValue any](value TValue, build Func[TValue, Blob], key string? = nil) Blob {
      if build == nil { throw ArgumentNullException("build") }
      return CellFuncElement[TValue]{
        Key: key,
        CellType: typeof(FuncCell[TValue]),
        Value: value,
        Builder: build,
      }
    }

    /// Describes a child component mount using its parameterless constructor.
    public func Mount[TCell Cell init()](key string? = nil) Blob ->
      CellElement{
        Key: key,
        CellType: typeof(TCell),
        Factory: CellMountFactory[TCell].Instance,
      }

    /// Describes a child component mount created by a factory.
    public func Mount[TCell Cell](factory Func[TCell], key string? = nil) Blob {
      if factory == nil { throw ArgumentNullException("factory") }
      return CellElement{
        Key: key,
        CellType: typeof(TCell),
        Factory: factory as Func[Cell]?,
      }
    }

    /// Describes a child component mount driven by an immutable props value using TCell's parameterless constructor.
    /// @typeparam TProps The immutable props value type.
    /// @typeparam TCell The retained stateful Cell type.
    /// @param props The props snapshot delivered to TCell.
    /// @param key Optional stable sibling key.
    /// @returns A declarative cell mount blob.
    public func Mount[TProps any, TCell Cell[TProps] init()](props TProps, key string? = nil) Blob ->
      CellInputElement[TProps]{
        Key: key,
        CellType: typeof(TCell),
        Factory: CellMountFactory[TCell].Instance,
        Props: props,
      }

    /// Describes a child component mount driven by an immutable props value and created by a factory.
    /// @typeparam TProps The immutable props value type.
    /// @typeparam TCell The retained stateful Cell type.
    /// @param props The props snapshot delivered to TCell.
    /// @param factory Factory invoked once when mounting a new TCell instance.
    /// @param key Optional stable sibling key.
    /// @returns A declarative cell mount blob.
    public func Mount[TProps any, TCell Cell[TProps]](props TProps, factory Func[TCell], key string? = nil) Blob {
      if factory == nil { throw ArgumentNullException("factory") }
      return CellInputElement[TProps]{
        Key: key,
        CellType: typeof(TCell),
        Factory: factory as Func[Cell]?,
        Props: props,
      }
    }
  }
}

internal struct CellReaderScope : IDisposable {
  private let previous Cell?
  internal init(previous Cell?) { this.previous = previous }
  public func Dispose() { Cell.StateReader = previous }
}
