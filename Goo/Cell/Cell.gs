package Goo

import System
import System.Collections.Concurrent
import System.Collections.Generic
import System.Collections.Specialized
import System.ComponentModel
import System.Diagnostics.CodeAnalysis
import System.Reflection
import System.Runtime.ExceptionServices
import System.Threading
import System.Threading.Tasks

private sealed class CellMountFactory[TCell Cell init()] {
  shared { internal let Instance Func[Cell] = () -> TCell() }
}

// Kept outside Cell: Cell preserves all of its own methods for reflection, so a reflecting method there warns when trimmed.
private class CellHooks {
  shared {
    private let cache ConcurrentDictionary[Type, uint8] = ConcurrentDictionary[Type, uint8]()

    internal func Resolve(
      @DynamicallyAccessedMembers(
        DynamicallyAccessedMemberTypes.PublicMethods | DynamicallyAccessedMemberTypes.NonPublicMethods)
      t Type) uint8 {
      if cache.TryGetValue(t, out var cached) { return cached }
      let bits = uint8(8)
        | (overrides(t, "Mounted", Type.EmptyTypes) ? uint8(1) : uint8(0))
        | (overrides(t, "Unmounting", Type.EmptyTypes) ? uint8(2) : uint8(0))
        | (overrides(t, "OnError", []Type{ typeof(Exception), typeof(Cell) }) ? uint8(4) : uint8(0))
      cache.TryAdd(t, bits)
      return bits
    }

    private func overrides(
      @DynamicallyAccessedMembers(
        DynamicallyAccessedMemberTypes.PublicMethods | DynamicallyAccessedMemberTypes.NonPublicMethods)
      t Type, name string, args []Type) bool {
      let m = t.GetMethod(name, BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public, nil, args, nil)
      return m != nil && m.IsVirtual && m.DeclaringType != typeof(Cell)
    }
  }
}

/// Defines a stateful Goo component.
/// Rebuilds happen on mount, after every callback of this Cell, when a value that Build reads changes, on unequal View or Cell<T> props, or on Rebuild calls.
/// MetricsChanged, FramePresented, Animate onChange, DropTarget.Query, CanGoBack and CanGoForward callbacks do not rebuild.
@DynamicallyAccessedMembers(
  DynamicallyAccessedMemberTypes.PublicMethods | DynamicallyAccessedMemberTypes.NonPublicMethods)
public open class Cell {
  private let gate object = Object()
  private var typeFlags uint8
  internal var rebuildSubmission Action[Cell]?
  internal var dirty bool
  internal var disposed bool
  private var unmounting bool
  internal var building bool
  private var mountHookQueued bool
  private var mountHookRun bool
  private var skipCallbackRebuild bool
  private var callbackRebuild bool
  internal var DirtyCause LayoutCause
  internal var directChild Cell?
  internal var mountKey string?
  internal var mountType Type?
  internal var outputKey string?
  internal var anims List[MotionParticle]?
  internal var motionPump MotionPump?
  internal var mountedNode Node?
  internal var mountedOwner Cell?
  internal var mountGeneration int64
  private var queuedBy object?
  internal var incomingContext ContextFrame?
  internal var incomingContextVersion uint64
  internal var outgoingContext ContextFrame?
  internal var contextWindow Window?
  internal var contextReader ContextReader?
  private var stateReads List[StateDependency]?
  private var stateReadCount int32
  private var lifetimeSource CancellationTokenSource?
  private var latestSources Dictionary[string, CancellationTokenSource]?
  private var ownedTimers List[WindowTimer]?
  /// Work that the constructor started. It runs when the Cell mounts.
  private var mountWork List[Action]?
  private var callbackGeneration int64
  private var callbackContext WindowCallbackContext?
  private var skipContext WindowCallbackContext?
  private var callbackDepth int32
  private var caughtError Exception?
  private var caughtSource Cell?
  /// What OnError returned for caughtError, until Render shows it.
  private var fallback Blob?
  internal var slotLayoutTraits object?

  internal prop CallbackGenerationSnapshot int64 { get { lock gate { return callbackGeneration } } }
  internal prop ShowsFallback bool { get -> caughtError != nil && fallback == nil }
  /// The next Cell above, also when it shares its element with this one.
  internal prop CellAbove Cell? {
    get {
      // Handlers of an unmounted Cell can still run.
      if disposed { return PropsOwner }
      return mountedOwner ?? (if let parent = mountedNode?.Parent { CellOwnership.Nearest(parent) } else { nil })
    }
  }
  /// The Cell whose Build declared this mount.
  internal var PropsOwner Cell?
  internal prop ContextWindow Window? { get { lock gate { return contextWindow } } }
  internal func RebuildFromState() { if !building { RequestRebuild() } }

  private func hasFlag(bit uint8) bool {
    if typeFlags == uint8(0) { typeFlags = CellHooks.Resolve(GetType()) }
    return (typeFlags & bit) != uint8(0)
  }

  /// Gets the owning window on its UI thread from binding until Unmounting returns.
  protected prop Host Window {
    get {
      let w = (disposed ? nil : contextWindow)
        ?? throw InvalidOperationException(
          "${GetType().Name} has no window: read Host in Mounted, Build or an event, not in the constructor or after the unmount.")
      w.requireUiThread("Cell.Host")
      return w
    }
  }

  /// Gets a token on the UI thread that is cancelled after Unmounting returns.
  protected prop Lifetime CancellationToken {
    get {
      contextWindow?.requireUiThread("Cell.Lifetime")
      return disposed ? CancellationToken(true) : (lifetimeSource ??= CancellationTokenSource()).Token
    }
  }

  /// Cancels the previous request with this name and links a new token to Lifetime. Call on the UI thread.
  protected func Latest(name string) CancellationToken {
    contextWindow?.requireUiThread("Cell.Latest")
    let key = name ?? throw ArgumentNullException("name")
    if disposed { return CancellationToken(true) }
    let sources = latestSources ??= Dictionary[string, CancellationTokenSource](StringComparer.Ordinal)
    if sources.TryGetValue(key, out var prev) {
      prev.Cancel()
      prev.Dispose()
    }
    let src = CancellationTokenSource.CreateLinkedTokenSource(Lifetime)
    sources[key] = src
    return src.Token
  }

  /// Keeps work until the Cell mounts. Returns false when the Cell has a window or is gone.
  private func startOnMount(work Action) bool {
    lock gate {
      if disposed || contextWindow != nil { return false }
      (mountWork ??= List[Action]()).Add(work)
      return true
    }
  }

  private func runMountWork() {
    guard let work = mountWork else { return }
    mountWork = nil
    for start in work { start() }
  }

  /// Posts an action from any thread, then rebuilds. In the constructor it waits for the mount.
  /// Unmounting discards pending actions.
  /// @returns False after the unmount.
  protected func Post(action Action) bool {
    let fn = action ?? throw ArgumentNullException("action")
    if startOnMount(() -> RunOwnedAction(fn)) { return true }
    RejectInBuild("Cell.Post")
    var (w, gen) = (cast[Window?](nil), 0L)
    lock gate {
      if disposed || contextWindow == nil { return false }
      w = contextWindow
      gen = callbackGeneration
    }
    return w?.Post(() -> { if callbackGeneration == gen && MountedNode() != nil { RunOwnedAction(fn) } }) == true
  }

  private func prepAsync(op string, latest string?) (Window?, CancellationToken, int64) {
    RejectInBuild(op)
    if disposed || contextWindow == nil { return (nil, CancellationToken.None, 0L) }
    return (contextWindow, if let n = latest { Latest(n) } else { Lifetime }, CallbackGenerationSnapshot)
  }

  /// Starts an asynchronous task bound to this Cell's Lifetime (or named Latest token) on the UI thread.
  /// Rebuilds at first await and on completion, ignores cancellation, and routes faults to OnError.
  /// In the constructor it waits for the mount.
  protected func Run(work Func[CancellationToken, Task], latest string? = nil) {
    let fn = work ?? throw ArgumentNullException("work")
    if startOnMount(() -> Run(fn, latest)) { return }
    let (win, token, gen) = prepAsync("Cell.Run", latest)
    if let w = win { CallbackDispatch.RunTask(this, w, gen, token, false, false, () -> fn(token)) }
  }

  /// Runs CPU or blocking work on the thread pool bound to this Cell's Lifetime (or named Latest token).
  /// Rebuilds after the work completes.
  /// Faults are marshaled to the UI thread and routed to OnError.
  /// In the constructor it waits for the mount.
  protected func RunBackground(work Action[CancellationToken], latest string? = nil) {
    let fn = work ?? throw ArgumentNullException("work")
    if startOnMount(() -> RunBackground(fn, latest)) { return }
    let (win, token, gen) = prepAsync("Cell.RunBackground", latest)
    guard let w = win else { return }
    let finish = (action Action) -> {
      let _ = w.Post(() -> { if !disposed && CallbackGenerationSnapshot == gen { action() } })
    }
    Task.Run(() -> {
      try {
        fn(token)
        if !token.IsCancellationRequested { finish(RebuildFromState) }
      } catch (err Exception) when !token.IsCancellationRequested {
        finish(() -> CallbackDispatch.DispatchErr(err, this))
      }
    }, token)
  }

  private func tmr(op string, span TimeSpan, action Action, repeat bool) WindowTimer {
    let timer = WindowTimer(action, span.TotalMilliseconds, repeat)
    if contextWindow != nil { RejectInBuild(op) }
    if !startOnMountTimer(timer) { startTimer(timer) }
    return timer
  }

  private func startOnMountTimer(timer WindowTimer) bool ->
    contextWindow == nil && startOnMount(() -> startTimer(timer))

  private func startTimer(timer WindowTimer) {
    if disposed { timer.Cancel() } else { Host.StartTimer(timer, this) }
  }

  /// Runs an action once on the UI thread after a delay. In the constructor the delay starts at the mount.
  /// @param delay The nonnegative delay before invoking action.
  /// @param action The callback to run once.
  /// @returns A cancellable window timer.
  protected func After(delay TimeSpan, action Action) WindowTimer -> tmr("Cell.After", delay, action, false)

  /// Runs an action repeatedly on the UI thread at an interval. In the constructor the first interval starts at the mount.
  /// @param interval The positive interval between invocations.
  /// @param action The callback to run repeatedly.
  /// @returns A cancellable window timer.
  protected func Every(interval TimeSpan, action Action) WindowTimer -> tmr("Cell.Every", interval, action, true)

  /// Runs once on the UI thread after the first layout and before paint, then rebuilds. Handles have geometry.
  protected open func Mounted() { }
  /// Runs once on the UI thread before elements are removed and Lifetime is cancelled, parent before child.
  protected open func Unmounting() { }
  /// Handles an uncaught exception in the code of this Cell or of a Cell below it. Runs once for each error.
  /// Return a fallback Blob to display until Retry() is called, or nil to pass the error to the next Cell above.
  /// Runs again, like Build, when the fallback rebuilds. An error of a Cell inside the fallback goes to the next Cell above.
  protected open func OnError(error Exception, source Cell) Blob? -> nil

  /// Clears a caught error on this boundary Cell and schedules a fresh Build.
  protected func Retry() {
    contextWindow?.requireUiThread("Cell.Retry")
    RejectInBuild("Cell.Retry")
    RequestHotReloadRebuild()
  }

  internal func RequestHotReloadRebuild() {
    clearError()
    RequestRebuild()
  }

  /// Suppresses the automatic rebuild after the callback of this Cell that runs now.
  /// In an async callback it covers the rest of the callback, also after an await.
  protected func SkipRebuild() {
    skipCallbackRebuild = true
    if let context = SynchronizationContext.Current as WindowCallbackContext? && context.Owner == this {
      if let operation = context.Operation { operation.SkipRebuild = true }
      else {
        // An await in this callback captures the context.
        let skipping = skipContext ??= WindowCallbackContext(context.Window, this, nil,
          CallbackOperation{ SkipRebuild: true })
        SynchronizationContext.SetSynchronizationContext(skipping.ForHost(context))
      }
    }
  }

  private func dispatchOwner() Cell -> PropsOwner ?? mountedOwner ?? this

  /// Invokes an upward callback under the mounting owner's callback and auto-rebuild scope.
  /// @param callback The optional callback supplied via props.
  protected func Dispatch(callback Action?) -> CallbackDispatch.Invoke(callback, dispatchOwner())

  /// Invokes a one-argument upward callback under the mounting owner's callback and auto-rebuild scope.
  /// @typeparam T The callback argument type.
  /// @param callback The optional callback supplied via props.
  /// @param value The argument passed to callback.
  protected func Dispatch[T any](callback Action[T]?, value T) ->
    CallbackDispatch.Invoke(callback, value, dispatchOwner())

  /// Invokes a two-argument upward callback under the mounting owner's callback and auto-rebuild scope.
  /// @typeparam T1 The first callback argument type.
  /// @typeparam T2 The second callback argument type.
  /// @param callback The optional callback supplied via props.
  /// @param first The first argument passed to callback.
  /// @param second The second argument passed to callback.
  protected func Dispatch[T1 any, T2 any](callback Action[T1, T2]?, first T1, second T2) ->
    CallbackDispatch.Invoke(callback, first, second, dispatchOwner())

  /// Invokes an asynchronous upward callback under the mounting owner's callback, rebuild, and error-boundary scope.
  /// @param callback The optional asynchronous callback supplied via props.
  protected func DispatchAsync(callback Func[Task]?) -> CallbackDispatch.InvokeAsync(callback, dispatchOwner())

  /// Invokes a one-argument asynchronous upward callback under the mounting owner's callback, rebuild, and error-boundary scope.
  /// @typeparam T The callback argument type.
  /// @param callback The optional asynchronous callback supplied via props.
  /// @param value The argument passed to callback.
  protected func DispatchAsync[T any](callback Func[T, Task]?, value T) ->
    CallbackDispatch.InvokeAsync(callback, value, dispatchOwner())

  private func clearError() {
    caughtError = nil
    caughtSource = nil
    fallback = nil
  }

  /// Asks this Cell and then the Cells above it to take an error. Returns the Cell that took it.
  /// A Cell that shows its fallback is asked again only for a callback of its own or of a Cell that the fallback replaced.
  internal func CatchError(error Exception, source Cell, callback bool = false) Cell? {
    var cur Cell? = this
    while let c = cur {
      // A closing window shows no fallback. An error inside a Build leaves it, and that Cell is asked then.
      if c.building || c.contextWindow?.callbackClosing == true { return nil }
      if !c.ShowsFallback || (callback && (c == source || source.disposed)) {
        try {
          if c.TakeError(error, source) {
            c.RestoreDirtyAndSubmit()
            return c
          }
        } catch (failure Exception) {
          guard let taker = c.CellAbove?.CatchError(failure, c) else { rethrow }
          return taker
        }
      }
      cur = c.CellAbove
    }
    refusedError = error
    return nil
  }

  /// Asks OnError. The next Render returns its answer.
  internal func TakeError(error Exception, source Cell) bool {
    if disposed || error == refusedError || !hasFlag(uint8(4)) { return false }
    contextReader?.Begin()
    let (reader, reads) = (StateReader, StateReadScope.Current)
    let context = ContextEnvironment.Enter(ContextEnvironment{
      Window: contextWindow, Frame: incomingContext, Cell: this, Reader: contextReader })
    StateReader = this
    StateReadScope.Current = nil
    stateReadCount = 0
    building = true
    var answer Blob?
    try { answer = OnError(error, source) }
    finally {
      building = false
      StateReader = reader
      StateReadScope.Current = reads
      ContextEnvironment.Current = context
      if answer == nil {
        // The Cell still follows what its last Build read.
        stateReadCount = stateReads?.Count ?? 0
        contextReader?.Commit(true)
      }
    }
    if answer == nil { return false }
    caughtError = error
    caughtSource = source
    fallback = answer
    return true
  }

  internal func BeginCallback(operation CallbackOperation? = nil) SynchronizationContext? {
    let prev = SynchronizationContext.Current
    if let cur = prev as WindowCallbackContext? && operation != nil && cur.Owner == this
      && cur.Operation == operation { return prev }
    if let w = contextWindow {
      let context = operation == nil ? (callbackContext ??= WindowCallbackContext(w, this))
        : WindowCallbackContext(w, this, nil, operation)
      SynchronizationContext.SetSynchronizationContext(context.ForHost(prev))
    }
    return prev
  }

  internal func EndCallback(p SynchronizationContext?) -> SynchronizationContext.SetSynchronizationContext(p)

  internal func BeginCallbackScope(operation CallbackOperation? = nil) CallbackScopeState {
    let skip = skipCallbackRebuild
    callbackDepth++
    skipCallbackRebuild = operation?.SkipRebuild == true
    return CallbackScopeState(BeginCallback(operation), skip)
  }

  internal func EndCallbackScope(previous CallbackScopeState, autoRebuild bool) {
    callbackDepth--
    if autoRebuild && !skipCallbackRebuild && !building { callbackRebuild = true }
    skipCallbackRebuild = previous.SkipRebuild
    EndCallback(previous.Context)
    if callbackDepth != 0 || !callbackRebuild { return }
    callbackRebuild = false
    RequestRebuild()
  }

  internal func RunOwnedAction(action Action) { if !disposed { CallbackDispatch.Run(this, action) } }

  internal func CompleteMount() {
    if disposed || mountHookRun || mountedNode == nil { return }
    mountHookRun = true
    runMountWork()
    if !hasFlag(uint8(1)) { return }
    CallbackDispatch.Run(this, Mounted)
  }

  internal func OwnTimer(t WindowTimer) -> (ownedTimers ??= List[WindowTimer]()).Add(t)
  internal func ReleaseTimer(t WindowTimer) { ownedTimers?.Remove(t) }

  internal func ReadState(state StateDependency) {
    let reads = stateReads ??= List[StateDependency]()
    var idx = reads.IndexOf(state)
    if idx >= 0 && idx < stateReadCount { return }
    if idx < 0 {
      state.AddReader(this)
      reads.Add(state)
      idx = reads.Count - 1
    }
    reads[idx] = reads[stateReadCount]
    reads[stateReadCount++] = state
  }

  private func commitStateReads() {
    guard let reads = stateReads else { return }
    while reads.Count > stateReadCount {
      let i = reads.Count - 1
      reads[i].RemoveReader(this)
      reads.RemoveAt(i)
    }
  }

  internal func EnsureContextReader() ContextReader {
    let r = contextReader ??= ContextReader{ Window: contextWindow, Frame: incomingContext, Cell: this }
    r.Begin()
    return r
  }

  internal func BindContext(frame ContextFrame?, window Window?) {
    let ver = frame?.LineageVersion ?? 0uL
    if incomingContext == frame && incomingContextVersion == ver && contextWindow == window { return }
    incomingContext = frame
    incomingContextVersion = ver
    if contextWindow != window {
      callbackContext = nil
      skipContext = nil
    }
    lock gate { contextWindow = window }
    outgoingContext = contextReader?.Provider ?? frame
    if let r = contextReader {
      r.Frame = outgoingContext
      r.Window = window
      r.Refresh()
      if r.Provider != nil { MarkDirtyFromInput() }
    }
    directChild?.BindContext(outgoingContext, window)
  }

  /// Creates a component.
  protected init() { }
  /// Builds the component tree.
  protected open func Build() Blob;

  private func setDirty(submit bool, skipIfDirty bool) {
    var hook Action[Cell]?
    lock gate {
      if submit && !skipIfDirty && disposed { return }
      DirtyCause = LayoutOrigin.Combine(DirtyCause, LayoutOrigin.Current)
      if skipIfDirty && dirty { return }
      dirty = true
      if submit { hook = rebuildSubmission }
    }
    hook?.Invoke(this)
  }

  /// Requests a rebuild of this component.
  protected func Rebuild() {
    if contextWindow != nil { RejectInBuild("Cell.Rebuild") }
    RequestRebuild()
  }

  internal func RequestRebuild() {
    if disposed || unmounting || contextWindow?.callbackClosing == true { return }
    contextWindow?.requireUiThread("Cell.Rebuild")
    if building { RejectInBuild("Cell.Rebuild") }
    setDirty(true, true)
  }

  internal func SetRebuildSubmission(h Action[Cell]?) { lock gate { rebuildSubmission = h } }
  internal func MarkDirtyFromInput() -> setDirty(false, false)
  internal func RestoreDirtyAndSubmit() -> setDirty(true, false)
  internal func IsDirty() bool { lock gate { return dirty } }

  internal func ClearDirty() {
    lock gate {
      dirty = false
      DirtyCause = LayoutCause.None
    }
  }

  internal func IsDirtyFor(c LayoutCause) bool -> IsDirty()
    && (c == LayoutCause.None || LayoutOrigin.IsApplication(DirtyCause) == LayoutOrigin.IsApplication(c))

  internal func HasDirtyFor(c LayoutCause) bool -> IsDirtyFor(c) || directChild?.HasDirtyFor(c) == true

  internal func TryQueueCanonical(owner object, out queued Cell) int64 {
    queued = this
    var target Cell = this
    lock gate {
      guard let m = disposed ? nil : mountedNode else { return 0 }
      target = m.Fiber ?? this
    }
    queued = target
    lock target.gate {
      if target.disposed || target.mountedNode == nil || target.queuedBy == owner { return 0 }
      target.queuedBy = owner
      return target.mountGeneration
    }
  }

  internal func ClearQueue(owner object) { lock gate { if queuedBy == owner { queuedBy = nil } } }

  internal func MountedNodeFor(generation int64) Node? {
    lock gate { return disposed || mountGeneration != generation ? nil : mountedNode }
  }

  internal func MountedNode() Node? { lock gate { return disposed ? nil : mountedNode } }

  internal func AttachMount(n Node, owner Cell?) {
    lock gate {
      if mountedNode == n && mountedOwner == owner { return }
      mountedNode = n
      mountedOwner = owner
      mountGeneration++
    }
    if !mountHookQueued && (mountWork != nil || hasFlag(uint8(1))) {
      mountHookQueued = true
      contextWindow?.QueueCellMount(this)
    }
  }

  internal func ClaimMount(declaredType Type) {
    lock gate {
      if disposed { throw InvalidOperationException("Cannot mount disposed Cell ${GetType().Name}.") }
      if mountType != nil || mountedNode != nil {
        throw InvalidOperationException("Cell ${GetType().Name} is already mounted or being mounted: "
          + "return a fresh Cell instance for each Cell.Mount factory call.")
      }
      mountType = declaredType
    }
  }

  internal func ReleaseMountClaim(error Exception) {
    lock gate {
      if mountedNode != nil { return }
      mountType = nil
      contextWindow = nil
      callbackContext = nil
      skipContext = nil
    }
    if let err = CancelOwnedWork() { error.Data["Goo.Cell.CancellationError"] = err }
  }

  internal func RefreshDirectMounts(n Node) {
    lock gate {
      if mountedNode != n {
        mountedNode = n
        mountGeneration++
      }
    }
    if let a = this as AccessibilityAttachmentCell { a.Invalidate() }
    directChild?.RefreshDirectMounts(n)
  }

  internal func Render() Blob {
    let prev = StateReader
    StateReader = this
    building = true
    refusedError = nil
    try {
      var output = fallback
      fallback = nil
      if output == nil {
        stateReadCount = 0
        if let err = caughtError {
          output = OnError(err, caughtSource ?? this)
          if output == nil { ExceptionDispatchInfo.Capture(err).Throw() }
        } else { output = BuildOutput() }
      }
      commitStateReads()
      return output ?? throw InvalidOperationException(
        "${GetType().Name}.Build returned null: return an empty Container to show nothing.")
    } finally {
      building = false
      StateReader = prev
    }
  }

  internal open func BuildOutput() Blob -> Build()

  private func CancelOwnedWork() Exception? {
    lock gate { callbackGeneration++ }
    stateReadCount = 0
    commitStateReads()
    var firstError Exception?
    try { lifetimeSource?.Cancel() } catch (e Exception) { firstError ??= e }
    if let sources = latestSources {
      for (_, src) in sources {
        try { src.Cancel() } catch (e Exception) { firstError ??= e }
        src.Dispose()
      }
      sources.Clear()
    }
    lifetimeSource?.Dispose()
    if let timers = ownedTimers { while timers.Count != 0 { timers[^1].Dispose() } }
    lifetimeSource = nil
    return firstError
  }

  internal func DisposeMounted() {
    lock gate {
      if disposed || unmounting { return }
      unmounting = true
      rebuildSubmission = nil
    }
    var firstError Exception?
    if contextWindow != nil && hasFlag(uint8(2)) {
      let prev = BeginCallback()
      try { Unmounting() } catch (e Exception) { firstError = e } finally { EndCallback(prev) }
    }
    lock gate {
      disposed = true
      contextWindow = nil
      callbackContext = nil
      skipContext = nil
      motionPump = nil
      mountedNode = nil
      mountedOwner = nil
      mountGeneration++
      queuedBy = nil
    }
    firstError ??= CancelOwnedWork()
    // The Cell left before its mount ended, so each start only cancels itself.
    runMountWork()
    contextReader?.Dispose()
    contextReader = nil
    incomingContext = nil
    outgoingContext = nil
    clearError()
    if let list = anims { for p in list { try { p.Dispose() } catch (e Exception) { firstError ??= e } } }
    if let child = directChild {
      directChild = nil
      try { child.DisposeMounted() } catch (e Exception) { firstError ??= e }
    }
    if let d = this as IDisposable? { try { d.Dispose() } catch (e Exception) { firstError ??= e } }
    if let err = firstError { ExceptionDispatchInfo.Capture(err).Throw() }
  }

  /// Creates an animation owned by this component.
  /// Reading Anim.Value during Build subscribes only the reading Cell; passing the Anim to AnimatedStyle causes zero rebuilds.
  /// The onChange callback runs on every tick and does not rebuild.
  protected func Animate[TValue](initial TValue, onChange Action[TValue]? = nil,
    converter MotionConverter[TValue]? = nil) Anim[TValue] {
    if contextWindow != nil { RejectInBuild("Cell.Animate") }
    let a = Anim[TValue](initial, converter ?? MotionConverters.For[TValue](initial), this, onChange)
    (anims ??= List[MotionParticle]()).Add(a.Handle)
    if !disposed { if let pump = motionPump { a.Handle.Bind(pump) } }
    return a
  }

  internal func BindPump(pump MotionPump) {
    if disposed { return }
    motionPump = pump
    if let list = anims { for p in list { p.Bind(pump) } }
    directChild?.BindPump(pump)
  }

  internal func SetRetainedMotionInvalidation(h Action[ReconcileEffects]?) { }

  shared {
    @ThreadStatic internal var StateReader Cell?
    /// The last error that no Cell took. It is not offered again while it leaves the callbacks around it.
    @ThreadStatic internal var refusedError Exception?
    internal prop IsBuilding bool {
      get -> StateReader != nil || StateReadScope.Current != nil || ContextEnvironment.StateReader != nil
    }

    /// Build only reads. What it starts or changes would happen again at every rebuild.
    internal func RejectInBuild(operation string) {
      if IsBuilding {
        throw InvalidOperationException(
          "$operation is not allowed during Build: call it in an event, in Mounted or in PropsChanged.")
      }
    }

    /// Subscribes the active Build or retained scope to an INotifyPropertyChanged object (and INotifyCollectionChanged when also implemented) and returns it.
    /// @typeparam T The observable reference type.
    /// @param target The non-nil object to observe.
    /// @returns The target instance.
    public func Observe[T INotifyPropertyChanged class](target T) T {
      CoreSubCellObserve(target)
      return target
    }

    /// Subscribes the active Build or retained scope to an INotifyCollectionChanged collection (and INotifyPropertyChanged when also implemented) and returns it.
    /// @typeparam T The observable collection reference type.
    /// @param target The non-nil collection to observe.
    /// @returns The target collection instance.
    public func ObserveCollection[T INotifyCollectionChanged class](target T) T {
      CoreSubCellObserve(target)
      return target
    }

    private func elem[TCell Cell](key string?, factory Func[Cell]?,
      apply ((Cell) -> void)? = nil) Blob ->
      CellElement{ Key: key, CellType: typeof(TCell), Factory: factory, Apply: apply }

    private func reqFactory[TCell Cell](f Func[TCell]) Func[Cell]? ->
      (f ?? throw ArgumentNullException("factory")) as Func[Cell]?

    /// Creates an isolated reactive build scope without defining a Cell subclass.
    public func Scope(build Func[Blob], key string? = nil) Blob {
      let fn = build ?? throw ArgumentNullException("build")
      return elem[ScopeCell](key, () -> ScopeCell(fn),
        c -> { if c is ScopeCell s { s.SetBuilder(fn) } })
    }

    /// Creates an isolated reactive build scope driven by a value snapshot.
    public func Scope[TValue any](value TValue, build Func[TValue, Blob], key string? = nil) Blob {
      let fn = build ?? throw ArgumentNullException("build")
      return elem[FuncCell[TValue]](key, () -> FuncCell[TValue](fn),
        c -> { if c is FuncCell[TValue] f { f.SetInput(fn, value) } })
    }

    /// Describes a child component mount using its parameterless constructor.
    public func Mount[TCell Cell init()](key string? = nil) Blob ->
      elem[TCell](key, CellMountFactory[TCell].Instance)

    /// Describes a child component mount created by a factory.
    public func Mount[TCell Cell](factory Func[TCell], key string? = nil) Blob ->
      elem[TCell](key, reqFactory(factory))

    private func mountProps[TProps any, TCell Cell[TProps]](props TProps, factory Func[Cell]?,
      key string?) Blob ->
      elem[TCell](key, factory, c -> { if c is Cell[TProps] p { let _ = p.SetProps(props) } })

    /// Describes a child component mount driven by an immutable props value using TCell's parameterless constructor.
    /// @typeparam TProps The immutable props value type.
    /// @typeparam TCell The retained stateful Cell type.
    /// @param props The props snapshot delivered to TCell.
    /// @param key Optional stable sibling key.
    /// @returns A declarative cell mount blob.
    public func Mount[TProps any, TCell Cell[TProps] init()](props TProps, key string? = nil) Blob ->
      mountProps[TProps, TCell](props, CellMountFactory[TCell].Instance, key)

    /// Describes a child component mount driven by an immutable props value and created by a factory.
    /// @typeparam TProps The immutable props value type.
    /// @typeparam TCell The retained stateful Cell type.
    /// @param props The props snapshot delivered to TCell.
    /// @param factory Factory invoked once when mounting a new TCell instance.
    /// @param key Optional stable sibling key.
    /// @returns A declarative cell mount blob.
    public func Mount[TProps any, TCell Cell[TProps]](props TProps, factory Func[TCell],
      key string? = nil) Blob -> mountProps[TProps, TCell](props, reqFactory(factory), key)
  }
}
