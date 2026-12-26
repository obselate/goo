package Goo

import System
import System.Collections.Generic
import System.Runtime.ExceptionServices
import System.Threading
import System.Threading.Tasks

internal data struct CellHandler[T Delegate](Call T, Owner Cell?)

/// Keeps the handlers of one event with the Cells that added them. Raising it rebuilds each Cell after its handler.
internal struct CellHandlers[T Delegate] {
  private var items []?CellHandler[T]

  internal prop IsEmpty bool { get -> items == nil }

  internal func Add(handler T?, fallback Cell? = nil) {
    guard let h = handler else { return }
    let parts = h.GetInvocationList()
    while true {
      let old = items
      let list = List[CellHandler[T]](old ?? Array.Empty[CellHandler[T]]())
      for d in parts { list.Add(CellHandler[T](cast[T](d), CallbackDispatch.OwnerOf(d) ?? fallback)) }
      if replace(old, list) { return }
    }
  }

  internal func Remove(handler T?) {
    guard let h = handler else { return }
    let parts = h.GetInvocationList()
    while let old = items {
      var at = old.Length - parts.Length
      while at >= 0 && !holds(old, at, parts) { at-- }
      if at < 0 { return }
      let list = List[CellHandler[T]](old)
      list.RemoveRange(at, parts.Length)
      if replace(old, list) { return }
    }
  }

  private func holds(list []CellHandler[T], at int32, parts []Delegate) bool {
    for i in 0 ... parts.Length { if !Object.Equals(list[at + i].Call, parts[i]) { return false } }
    return true
  }

  // A document can get and lose handlers on any thread.
  private func replace(old []?CellHandler[T], list List[CellHandler[T]]) bool ->
    Object.ReferenceEquals(Interlocked.CompareExchange(&items, list.Count == 0 ? nil : list.ToArray(), old), old)

  internal func Clear() { items = nil }

  internal func Raise(call Action[T]) {
    guard let list = items else { return }
    for h in list { CallbackDispatch.Run(h.Owner, () -> call(h.Call)) }
  }

  /// Raises an event that can fire on every frame. It rebuilds no Cell.
  internal func RaiseFrame(call Action[T]) {
    guard let list = items else { return }
    for h in list { CallbackDispatch.Guard(h.Owner, () -> call(h.Call)) }
  }

  /// Stops at the first handler that returns true.
  internal func Any(call Func[T, bool]) bool {
    guard let list = items else { return false }
    for h in list { if CallbackDispatch.Ask(h.Owner, () -> call(h.Call)) { return true } }
    return false
  }
}

internal shared class CallbackDispatch {
  /// Gets the Cell whose Build, Mounted or callback runs now.
  internal prop Running Cell? {
    get -> ContextEnvironment.CallbackOwner ?? (SynchronizationContext.Current as WindowCallbackContext?)?.Owner
  }

  internal func OwnerOf(callback Delegate) Cell? -> ResolveOwner(callback, Running)

  /// Returns work that rebuilds the Cell that wrote it, whenever it runs.
  internal func Bind(work Action) Action {
    let owner = OwnerOf(work)
    return () -> Run(owner, work)
  }

  /// Returns work that rebuilds the Cell that wrote `code`. Its errors go to the caller, not to OnError.
  internal func BindTask[T any](code Delegate, work Func[T]) Func[T] {
    let owner = OwnerOf(code)
    return () -> {
      guard let cell = owner else { return work() }
      var result T
      runScoped(cell, () -> { result = work() })
      return result
    }
  }

  internal func ResolveOwner(callback Delegate, fallbackOwner Cell?) Cell? {
    if let direct = callback.Target as Cell? { return direct }
    if callback.Target != nil {
      if let fb = fallbackOwner, let decl = declaringCellType(callback.Method.DeclaringType) {
        var cur Cell? = fb
        while let c = cur {
          if matchesCellType(decl, c) { return c }
          cur = c.PropsOwner ?? c.mountedOwner
        }
      }
    }
    return fallbackOwner
  }

  /// Runs a callback and rebuilds its Cell. An error that no Cell takes leaves this call.
  internal func Run(owner Cell?, call Action) {
    guard let cell = owner else {
      call()
      return
    }
    Cell.refusedError = nil
    // A document can change off the UI thread.
    if let window = cell.ContextWindow && !window.OwnsCurrentThread {
      runOffThread(window, cell, call)
      return
    }
    try { runScoped(cell, call) } catch (err Exception) { if !Catch(err, cell) { rethrow } }
  }

  private func runOffThread(window Window, cell Cell, call Action) {
    try {
      call()
      window.Post(cell.RebuildFromState)
    } catch (err Exception) { if !window.Post(() -> DispatchErr(err, cell)) { rethrow } }
  }

  private func runScoped(cell Cell, call Action) {
    let prev = cell.BeginCallbackScope()
    var ok = false
    try {
      call()
      ok = true
    } finally { cell.EndCallbackScope(prev, ok) }
  }

  /// Runs a callback that does not rebuild its Cell.
  internal func Guard(owner Cell?, call Action) {
    try { call() } catch (err Exception) { if owner?.CatchError(err, owner!!, true) == nil { rethrow } }
  }

  /// Sends an error of a callback to the nearest OnError. Returns false when no Cell takes it.
  internal func Catch(error Exception, owner Cell) bool {
    if owner.CatchError(error, owner, true) == nil { return false }
    owner.RebuildFromState()
    return true
  }

  internal func Ask[T any](owner Cell?, call Func[T]) T {
    var result T
    Run(owner, () -> { result = call() })
    return result
  }

  internal func Invoke(cb Action?, fb Cell?) { if let h = cb { Run(ResolveOwner(h, fb), h) } }
  internal func Invoke[T any](cb Action[T]?, v T, fb Cell?) {
    if let h = cb { Run(ResolveOwner(h, fb), () -> h(v)) }
  }
  internal func Invoke[T1 any, T2 any](cb Action[T1, T2]?, a T1, b T2, fb Cell?) {
    if let h = cb { Run(ResolveOwner(h, fb), () -> h(a, b)) }
  }

  private func runAsync(d Delegate, fallback Cell?, call Func[Task]) {
    let owner = ResolveOwner(d, fallback)
    let win = owner?.ContextWindow ?? ContextEnvironment.Current.Window ?? Window.Current
    RunTask(owner, win, owner?.CallbackGenerationSnapshot ?? 0L, CancellationToken.None, true, true, call)
  }

  internal func InvokeAsync(cb Func[Task]?, fb Cell?) { if let h = cb { runAsync(h, fb, h) } }
  internal func InvokeAsync[T any](cb Func[T, Task]?, v T, fb Cell?) {
    if let h = cb { runAsync(h, fb, () -> h(v)) }
  }

  internal func RunTask(owner Cell?, window Window?, gen int64, token CancellationToken,
    ignoreAllCancel bool, trackCtx bool, call Func[Task]) {
    let operation = CallbackOperation()
    var prev = CallbackScopeState(SynchronizationContext.Current, false)
    var ctx WindowCallbackContext?
    if let o = owner {
      prev = o.BeginCallbackScope(operation)
      if trackCtx { ctx = SynchronizationContext.Current as WindowCallbackContext? }
    } else if let host = window && trackCtx {
      ctx = host.CallbackContext().ForHost(prev.Context)
      SynchronizationContext.SetSynchronizationContext(ctx)
    }
    var task Task?
    try { task = call() } catch (err Exception) {
      endScope(owner, prev, false)
      if !(err is OperationCanceledException && (ignoreAllCancel || token.IsCancellationRequested)) {
        DispatchErr(err, owner)
      }
      return
    }
    endScope(owner, prev, !trackCtx || task == nil || (!task.IsFaulted && !task.IsCanceled))
    let running = task
    if running.IsCompleted {
      if running.IsFaulted && !token.IsCancellationRequested {
        reportFault(running, owner, token, ignoreAllCancel)
      }
      return
    }
    ctx?.OperationStarted()
    let _ = running.ContinueWith((completed Task) -> {
      let finish = () -> {
        try {
          if token.IsCancellationRequested || (ignoreAllCancel && window?.callbackClosing == true) { return }
          if let o = owner && (o.disposed || o.CallbackGenerationSnapshot != gen
            || (ignoreAllCancel && o.ContextWindow?.callbackClosing == true)) { return }
          if completed.IsFaulted { reportFault(completed, owner, token, ignoreAllCancel) }
          else if !completed.IsCanceled && !operation.SkipRebuild { owner?.RebuildFromState() }
        } finally { ctx?.OperationCompleted() }
      }
      if let c = ctx { c.Post(_ -> finish(), nil) }
      else if let host = window { host.Post(finish) }
      else { Application.PostUnowned(finish) }
    }, TaskScheduler.Default)
  }

  private func endScope(owner Cell?, prev CallbackScopeState, autoRebuild bool) {
    if let o = owner { o.EndCallbackScope(prev, autoRebuild) }
    else { SynchronizationContext.SetSynchronizationContext(prev.Context) }
  }

  private func reportFault(t Task, owner Cell?, token CancellationToken, ignoreAllCancel bool) {
    guard let agg = t.Exception else { return }
    let err = agg.InnerExceptions.Count == 1 ? agg.InnerExceptions[0] : agg
    if !(err is OperationCanceledException && (ignoreAllCancel || token.IsCancellationRequested)) {
      DispatchErr(err, owner)
    }
  }

  internal func DispatchErr(error Exception, owner Cell?) {
    if let o = owner && Catch(error, o) { return }
    ExceptionDispatchInfo.Capture(error).Throw()
  }

  private func declaringCellType(start Type?) Type? {
    var cur = start
    while let c = cur {
      if typeof(Cell).IsAssignableFrom(c) { return c }
      cur = c.DeclaringType
    }
    return nil
  }

  private func matchesCellType(declaring Type, candidate Cell) bool {
    if !declaring.IsGenericTypeDefinition { return declaring.IsInstanceOfType(candidate) }
    var cur Type? = candidate.GetType()
    while let t = cur {
      if t.IsGenericType && t.GetGenericTypeDefinition() == declaring { return true }
      cur = t.BaseType
    }
    return false
  }
}
