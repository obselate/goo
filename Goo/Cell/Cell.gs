package Goo

import System
import System.Collections.Concurrent
import System.Collections.Generic
import System.Diagnostics.CodeAnalysis
import System.Reflection
import System.Threading

internal sealed class CellMountFactory[TCell Cell init()] {
  shared {
    internal let Instance Func[Cell] = () -> TCell()
  }
}

internal sealed class CellTypeMetadata {
  internal let OverridesMounted bool
  internal let OverridesUnmounting bool

  internal init(overridesMounted bool, overridesUnmounting bool) {
    OverridesMounted = overridesMounted
    OverridesUnmounting = overridesUnmounting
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
      let mounted = type.GetMethod("Mounted", BindingFlags.Instance | BindingFlags.NonPublic)
      let unmounting = type.GetMethod("Unmounting", BindingFlags.Instance | BindingFlags.NonPublic)
      let overridesMounted = mounted != nil && mounted.DeclaringType != typeof(Cell)
      let overridesUnmounting = unmounting != nil && unmounting.DeclaringType != typeof(Cell)
      return CellTypeMetadata(overridesMounted, overridesUnmounting)
    }
  }
}

/// Defines a stateful Goo component.
/// Rebuilds happen on mount, State or Observable changes, Context changes, unequal Cell[TInput] inputs, Animate ticks, or Rebuild / Set calls.
@DynamicallyAccessedMembers(DynamicallyAccessedMemberTypes.PublicMethods | DynamicallyAccessedMemberTypes.NonPublicMethods)
public open class Cell {
  private let rebuildGate object
  private var typeMeta CellTypeMetadata?
  internal var rebuildSubmission Action[Cell]?
  // Protected by rebuildGate: bit 0 = dirty, bit 1 = disposed, bit 2 = unmounting.
  private var lifecycleFlags uint8
  // UI-thread build flags: 1=building, 2=mountHookQueued, 4=mountHookRun.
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

  private func metadata() CellTypeMetadata {
    if let cached = typeMeta { return cached }
    let resolved = CellTypeMetadata.For(GetType())
    typeMeta = resolved
    return resolved
  }

  internal func RebuildFromState() {
    Rebuild()
  }

  /// Gets the owning window on its UI thread from binding until Unmounting returns.
  /// @exception InvalidOperationException before window binding, after unmount, or off the UI thread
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
  /// @returns the Cell lifetime token, or a cancelled token after unmount
  /// @exception InvalidOperationException before window binding or off the UI thread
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
  /// @param name case-sensitive request name
  /// @returns a new request token, or a cancelled token after unmount
  /// @exception InvalidOperationException before window binding or off the UI thread
  /// @exception ArgumentNullException when name is nil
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
  /// Goo applies the normal callback rebuild rule after the action, even if it throws.
  /// @param action callback to run on the UI thread
  /// @returns true when accepted, or false before window binding, after unmount, or when the window rejects posts
  /// @exception InvalidOperationException when called during Build
  /// @exception ArgumentNullException when action is nil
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

  /// Runs an action once on the UI thread after a delay. Call on the UI thread.
  /// Unmounting cancels the timer. Goo applies the normal callback rebuild rule after the action.
  /// @param delayMs finite, nonnegative delay in milliseconds
  /// @param action callback to run once
  /// @returns a timer to cancel on the UI thread, or an inactive timer before window binding, after unmount, or when the window rejects work
  /// @exception InvalidOperationException during Build, off the UI thread, or before the bound window opens
  /// @exception ArgumentNullException when action is nil and the Cell and window accept work
  /// @exception ArgumentOutOfRangeException when delayMs is invalid and the Cell and window accept work
  protected func After(delayMs float64, action Action) WindowTimer {
    if IsBuilding { throw InvalidOperationException("Cell.After is not allowed during Build.") }
    if disposed || contextWindow == nil { return WindowTimer.Inactive() }
    return Host.AddCellTimer(this, delayMs, action, false)
  }

  /// Runs an action repeatedly on the UI thread. Call on the UI thread. Missed ticks are skipped.
  /// Unmounting cancels the timer. Goo applies the normal callback rebuild rule after each action.
  /// @param intervalMs finite, positive interval in milliseconds
  /// @param action callback to run at each interval
  /// @returns a timer to cancel on the UI thread, or an inactive timer before window binding, after unmount, or when the window rejects work
  /// @exception InvalidOperationException during Build, off the UI thread, or before the bound window opens
  /// @exception ArgumentNullException when action is nil and the Cell and window accept work
  /// @exception ArgumentOutOfRangeException when intervalMs is invalid and the Cell and window accept work
  protected func Every(intervalMs float64, action Action) WindowTimer {
    if IsBuilding { throw InvalidOperationException("Cell.Every is not allowed during Build.") }
    if disposed || contextWindow == nil { return WindowTimer.Inactive() }
    return Host.AddCellTimer(this, intervalMs, action, true)
  }

  /// Runs once on the UI thread after the first layout and before paint. Handles have geometry.
  protected open func Mounted() {}

  /// Runs once on the UI thread before elements are removed and Lifetime is cancelled, parent before child.
  /// May run without Mounted when mounting fails. Does not request a rebuild.
  protected open func Unmounting() {}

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

  internal func RunOwnedAction(action Action) {
    if disposed { return }
    let previous = BeginCallback()
    try { action() } finally { EndCallback(previous) }
  }

  internal func CompleteMount() {
    if disposed || mountHookRun || mountedNode == nil { return }
    mountHookRun = true
    if !metadata().OverridesMounted { return }
    let previous = BeginCallback()
    try { Mounted() } finally { EndCallback(previous) }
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
  public init() {
    rebuildGate = Object()
  }

  /// Builds the component tree.
  /// @returns the root blob for this component
  public open func Build() Blob -> Container {}

  /// Assigns field and requests a rebuild when value differs by EqualityComparer[T].Default.
  /// Mounted cells must use their window's UI thread. Calling during Build throws before modifying field.
  /// @typeparam T field value type
  /// @param field backing field to compare and update
  /// @param value next value
  /// @returns true when the field changed and a rebuild was requested
  protected func Set[T any](ref field T, value T) bool {
    contextWindow?.requireUiThread("Cell.Set")
    if building {
      throw InvalidOperationException("${GetType().Name}.Set was called during Build: change state in an input handler or Cell.Post callback instead of Build.")
    }
    if EqualityComparer[T].Default.Equals(field, value) { return false }
    field = value
    Rebuild()
    return true
  }

  /// Requests a rebuild of this component.
  /// Mounted cells must use their window's UI thread. Use Cell.Post for background results.
  public func Rebuild() {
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
      let result = BuildOutput()
      CommitStateReads()
      return result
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

  /// Creates a value animated by this component that rebuilds this Cell on each motion tick.
  /// @typeparam T animated value type
  /// @param initial initial value
  /// @param converter optional coordinate converter; omit for built-in float64, Point, Color, or single-unit Length
  /// @returns an animation bridge owned by this component
  public func Animate[T](initial T, converter MotionConverter[T]? = nil) Anim[T] ->
    registerAnim[T](Anim[T](initial, converter ?? MotionConverters.For[T](initial), Rebuild, nil))

  /// Creates a Cell-owned value animation without rebuilding this component.
  /// @typeparam T animated value type
  /// @param initial initial value
  /// @param converter optional coordinate converter; omit for built-in float64, Point, Color, or single-unit Length
  /// @returns an animation bridge owned by this component
  public func AnimateValue[T](initial T, converter MotionConverter[T]? = nil) Anim[T] ->
    registerAnim[T](Anim[T](initial, converter ?? MotionConverters.For[T](initial), nil, nil))

  /// Creates a Cell-owned value animation that reports values via callback without rebuilding this component.
  /// @typeparam T animated value type
  /// @param initial initial value
  /// @param onChange receives values from Set and each motion tick
  /// @param converter optional coordinate converter; omit for built-in float64, Point, Color, or single-unit Length
  /// @returns an animation bridge owned by this component
  public func AnimateValue[T](initial T, onChange Action[T], converter MotionConverter[T]? = nil) Anim[T] ->
    registerCallbackAnim[T](initial, converter ?? MotionConverters.For[T](initial), onChange)

  private func registerCallbackAnim[T](initial T, converter MotionConverter[T], onChange Action[T]) Anim[T] {
    if onChange == nil { throw ArgumentNullException("onChange") }
    return registerAnim[T](Anim[T](initial, converter, nil, onChange))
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
    internal prop IsBuilding bool {
      get -> StateReader != nil || StateReadScope.Current != nil || ContextEnvironment.StateReader != nil
    }

    /// Describes a positional inline component mount driven by an immutable input snapshot and builder.
    /// @typeparam TInput component input type
    /// @param input immutable input snapshot
    /// @param build builds the subtree when input or observed reactive state changes
    /// @returns a blob that mounts the inline component
    public func Mount[TInput any](input TInput, build Func[TInput, Blob]) Blob ->
      Mount[TInput](nil, input, build)

    /// Describes a keyed inline component mount driven by an immutable input snapshot and builder.
    /// @typeparam TInput component input type
    /// @param key stable sibling key, or nil for positional identity
    /// @param input immutable input snapshot
    /// @param build builds the subtree when input or observed reactive state changes
    /// @returns a blob that mounts the inline component
    public func Mount[TInput any](key string?, input TInput, build Func[TInput, Blob]) Blob {
      if build == nil { throw ArgumentNullException("build") }
      return CellFuncElement[TInput]{
        Key: key,
        CellType: typeof(FuncCell[TInput]),
        Input: input,
        Builder: build,
      }
    }

    /// Describes a child component mount created by a factory.
    /// @typeparam TCell declared child component type
    /// @param key stable sibling key, or nil for positional identity
    /// @param factory creates a fresh child component when the mount has no retained instance
    /// @returns a blob that mounts the child component
    public func Mount[TCell Cell](key string?, factory Func[TCell]) Blob {
      if factory == nil { throw ArgumentNullException("factory") }
      return CellElement{
        Key: key,
        CellType: typeof(TCell),
        Factory: factory as Func[Cell]?,
      }
    }

    /// Describes a positional child component mount created by a factory.
    /// @typeparam TCell declared child component type
    /// @param factory creates a fresh child component when the mount has no retained instance
    /// @returns a blob that mounts the child component
    public func Mount[TCell Cell](factory Func[TCell]) Blob -> Mount[TCell](nil, factory)

    /// Describes a child component mount.
    /// @typeparam TCell child component type
    /// @param key stable sibling key, or nil for positional identity
    /// @returns a blob that mounts the child component
    public func Mount[TCell Cell init()](key string? = nil) Blob ->
      CellElement{
        Key: key,
        CellType: typeof(TCell),
        Factory: CellMountFactory[TCell].Instance,
      }

    /// Describes a child component mount with an immutable input snapshot.
    /// @typeparam TInput component input type
    /// @typeparam TCell child component type
    /// @param key stable sibling key, or nil for positional identity
    /// @param input immutable input snapshot
    /// @returns a blob that mounts the child component
    public func Mount[TInput any, TCell Cell[TInput]init()](key string?, input TInput) Blob ->
      CellInputElement[TInput]{
        Key: key,
        CellType: typeof(TCell),
        Factory: CellMountFactory[TCell].Instance,
        Input: input,
      }

    /// Describes a positional child component mount with an immutable input snapshot.
    /// @typeparam TInput component input type
    /// @typeparam TCell child component type
    /// @param input immutable input snapshot
    /// @returns a blob that mounts the child component
    public func Mount[TInput any, TCell Cell[TInput]init()](input TInput) Blob ->
      Mount[TInput, TCell](nil, input)

    /// Describes a child mount with input and constructor dependencies.
    /// @typeparam TInput component input type
    /// @typeparam TCell declared child component type
    /// @param key stable sibling key, or nil for positional identity
    /// @param input input snapshot stored on every parent diff
    /// @param factory creates a fresh component only for a new mount
    /// @returns a blob that mounts the child component
    public func Mount[TInput any, TCell Cell[TInput]](key string?, input TInput, factory Func[TCell]) Blob {
      if factory == nil { throw ArgumentNullException("factory") }
      return CellInputElement[TInput]{
        Key: key,
        CellType: typeof(TCell),
        Factory: factory as Func[Cell]?,
        Input: input,
      }
    }

    /// Describes a positional child mount with input and constructor dependencies.
    /// @typeparam TInput component input type
    /// @typeparam TCell declared child component type
    /// @param input input snapshot stored on every parent diff
    /// @param factory creates a fresh component only for a new mount
    /// @returns a blob that mounts the child component
    public func Mount[TInput any, TCell Cell[TInput]](input TInput, factory Func[TCell]) Blob ->
      Mount[TInput, TCell](nil, input, factory)
  }
}
