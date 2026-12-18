package Goo

import System
import System.Runtime.ExceptionServices
import System.Threading
import System.Threading.Tasks

internal shared class CallbackDispatch {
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

  private func run(d Delegate, fallback Cell?, call Action) {
    let owner = ResolveOwner(d, fallback)
    let prev = owner?.BeginCallbackScope()
    var ok = false
    try {
      call()
      ok = true
    } finally { owner?.EndCallbackScope(prev, ok) }
  }

  internal func Invoke(cb Action?, fb Cell?) { if let h = cb { run(h, fb, h) } }
  internal func Invoke[T any](cb Action[T]?, v T, fb Cell?) { if let h = cb { run(h, fb, () -> h(v)) } }
  internal func Invoke[T1 any, T2 any](cb Action[T1, T2]?, a T1, b T2, fb Cell?) {
    if let h = cb { run(h, fb, () -> h(a, b)) }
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
    let prev = owner?.BeginCallbackScope() ?? SynchronizationContext.Current
    var ctx WindowCallbackContext?
    if trackCtx {
      if owner != nil { ctx = SynchronizationContext.Current as WindowCallbackContext? }
      else if let host = window {
        ctx = host.CallbackContext().ForHost(prev)
        SynchronizationContext.SetSynchronizationContext(ctx)
      }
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
          else if !completed.IsCanceled { owner?.RebuildFromState() }
        } finally { ctx?.OperationCompleted() }
      }
      if let c = ctx { c.Post(_ -> finish(), nil) }
      else if let host = window { host.Post(finish) }
      else { Application.Post(finish) }
    }, TaskScheduler.Default)
  }

  private func endScope(owner Cell?, prev SynchronizationContext?, autoRebuild bool) {
    if let o = owner { o.EndCallbackScope(prev, autoRebuild) }
    else { SynchronizationContext.SetSynchronizationContext(prev) }
  }

  private func reportFault(t Task, owner Cell?, token CancellationToken, ignoreAllCancel bool) {
    guard let agg = t.Exception else { return }
    let err = agg.InnerExceptions.Count == 1 ? agg.InnerExceptions[0] : agg
    if !(err is OperationCanceledException && (ignoreAllCancel || token.IsCancellationRequested)) {
      DispatchErr(err, owner)
    }
  }

  internal func DispatchErr(error Exception, owner Cell?) {
    if let o = owner && !o.disposed && o.TryDispatchError(error, o) { return }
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
