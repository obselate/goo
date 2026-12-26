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
    for h in list { CallbackDispatch.Run(h.Owner, h.Call, call) }
  }
  internal func Raise[V any](value V, call Action[T, V]) {
    guard let list = items else { return }
    for h in list {
      if h.Owner == nil { call(h.Call, value) }
      else { CallbackDispatch.Run(h.Owner, (h.Call, value, call), (e (T, V, Action[T, V])) -> e.Item3(e.Item1, e.Item2)) }
    }
  }

  /// Raises an event that can fire on every frame. It rebuilds no Cell.
  internal func RaiseFrame[V any](value V, call Action[T, V]) {
    guard let list = items else { return }
    for h in list {
      try { call(h.Call, value) } catch (err Exception) { if !CallbackDispatch.Take(err, h.Owner) { rethrow } }
    }
  }

  /// Stops at the first handler that returns true.
  internal func Any[V any](value V, call Func[T, V, bool]) bool {
    guard let list = items else { return false }
    for h in list {
      if CallbackDispatch.Ask(h.Owner, (h.Call, value, call), (e (T, V, Func[T, V, bool])) -> e.Item3(e.Item1, e.Item2)) {
        return true
      }
    }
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
      return runScoped(cell, work, (w Func[T]) -> w())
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
  internal func Run(owner Cell?, call Action) { Run(owner, call, (c Action) -> c()) }

  internal func Run[T any](owner Cell?, value T, call Action[T]) {
    let _ = Ask(owner, (value, call), (p (T, Action[T])) -> {
      p.Item2(p.Item1)
      return true
    })
  }

  /// Runs a callback like Run and returns its answer.
  internal func Ask[T any, R any](owner Cell?, value T, call Func[T, R]) R {
    guard let cell = owner else { return call(value) }
    Cell.refusedError = nil
    // A document can change off the UI thread.
    if let window = cell.ContextWindow && !window.OwnsCurrentThread {
      return askOffThread(window, cell, value, call)
    }
    var result R
    try { result = runScoped(cell, value, call) } catch (err Exception) { if !Catch(err, cell) { rethrow } }
    return result
  }
  internal func Ask[R any](owner Cell?, call Func[R]) R -> Ask(owner, call, (c Func[R]) -> c())

  private func askOffThread[T any, R any](window Window, cell Cell, value T, call Func[T, R]) R {
    var result R
    try {
      result = call(value)
      window.Post(cell.RebuildFromState)
    } catch (err Exception) { if !window.Post(() -> DispatchErr(err, cell)) { rethrow } }
    return result
  }

  private func runScoped[T any, R any](cell Cell, value T, call Func[T, R]) R {
    let prev = cell.BeginCallbackScope()
    var ok = false
    try {
      let result = call(value)
      ok = true
      return result
    } finally { cell.EndCallbackScope(prev, ok) }
  }

  /// Runs a callback that does not rebuild its Cell.
  internal func Guard(owner Cell?, call Action) {
    try { call() } catch (err Exception) { if !Take(err, owner) { rethrow } }
  }

  internal func Take(error Exception, owner Cell?) bool -> owner?.CatchError(error, owner!!, true) != nil

  /// Sends an error of a callback to the nearest OnError. Returns false when no Cell takes it.
  internal func Catch(error Exception, owner Cell) bool {
    if owner.CatchError(error, owner, true) == nil { return false }
    owner.RebuildFromState()
    return true
  }

  internal func Invoke(cb Action?, fb Cell?) { if let h = cb { Run(ResolveOwner(h, fb), h) } }
  internal func Invoke[T any](cb Action[T]?, v T, fb Cell?) {
    if let h = cb { Run(ResolveOwner(h, fb), v, h) }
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
