package Goo

import System
import System.Runtime.ExceptionServices
import System.Threading
import System.Threading.Tasks

internal shared class CallbackDispatch {
  internal func ResolveOwner(callback Delegate, fallbackOwner Cell?) Cell? {
    if let direct = callback.Target as Cell? { return direct }
    if callback.Target != nil {
      if let fallback = fallbackOwner {
        if let declaring = declaringCellType(callback.Method.DeclaringType) {
          var current Cell? = fallback
          while let candidate = current {
            if matchesCellType(declaring, candidate) { return candidate }
            current = candidate.PropsOwner ?? candidate.mountedOwner
          }
        }
      }
    }
    return fallbackOwner
  }

  internal func Invoke(callback Action?, fallbackOwner Cell?) {
    guard let handler = callback else { return }
    let owner = ResolveOwner(handler, fallbackOwner)
    let previous = owner?.BeginCallbackScope()
    var completed = false
    try {
      handler()
      completed = true
    } finally {
      owner?.EndCallbackScope(previous, completed)
    }
  }

  internal func Invoke[T any](callback Action[T]?, value T, fallbackOwner Cell?) {
    guard let handler = callback else { return }
    let owner = ResolveOwner(handler, fallbackOwner)
    let previous = owner?.BeginCallbackScope()
    var completed = false
    try {
      handler(value)
      completed = true
    } finally {
      owner?.EndCallbackScope(previous, completed)
    }
  }

  internal func Invoke[T1 any, T2 any](callback Action[T1, T2]?, first T1, second T2, fallbackOwner Cell?) {
    guard let handler = callback else { return }
    let owner = ResolveOwner(handler, fallbackOwner)
    let previous = owner?.BeginCallbackScope()
    var completed = false
    try {
      handler(first, second)
      completed = true
    } finally {
      owner?.EndCallbackScope(previous, completed)
    }
  }

  internal func InvokeAsync(callback Func[Task]?, fallbackOwner Cell?) {
    guard let handler = callback else { return }
    let owner = ResolveOwner(handler, fallbackOwner)
    let generation = owner?.CallbackGenerationSnapshot ?? 0L
    let window = owner?.ContextWindow ?? ContextEnvironment.Current.Window ?? Window.Current
    let previous = beginAsyncScope(owner, window, out var callbackCtx)
    var task Task?
    try {
      task = handler()
    } catch (_ OperationCanceledException) {
      endAsyncScope(owner, previous, false)
      return
    } catch (error Exception) {
      endAsyncScope(owner, previous, false)
      dispatchAsyncError(error, owner)
      return
    }
    completeAsync(owner, window, generation, previous, callbackCtx, task)
  }

  internal func InvokeAsync[T any](callback Func[T, Task]?, value T, fallbackOwner Cell?) {
    guard let handler = callback else { return }
    let owner = ResolveOwner(handler, fallbackOwner)
    let generation = owner?.CallbackGenerationSnapshot ?? 0L
    let window = owner?.ContextWindow ?? ContextEnvironment.Current.Window ?? Window.Current
    let previous = beginAsyncScope(owner, window, out var callbackCtx)
    var task Task?
    try {
      task = handler(value)
    } catch (_ OperationCanceledException) {
      endAsyncScope(owner, previous, false)
      return
    } catch (error Exception) {
      endAsyncScope(owner, previous, false)
      dispatchAsyncError(error, owner)
      return
    }
    completeAsync(owner, window, generation, previous, callbackCtx, task)
  }

  private func beginAsyncScope(owner Cell?, window Window?, out callbackCtx WindowCallbackContext?) SynchronizationContext? {
    let previous = if let activeOwner = owner {
      activeOwner.BeginCallbackScope()
    } else {
      SynchronizationContext.Current
    }
    callbackCtx = nil
    if owner != nil {
      callbackCtx = SynchronizationContext.Current as WindowCallbackContext?
    } else if let hostWindow = window {
      let ctx = hostWindow.CallbackContext().ForHost(previous)
      SynchronizationContext.SetSynchronizationContext(ctx)
      callbackCtx = ctx
    }
    return previous
  }

  private func completeAsync(
    owner Cell?,
    window Window?,
    generation int64,
    previous SynchronizationContext?,
    callbackCtx WindowCallbackContext?,
    task Task?
  ) {
    let syncOk = task == nil || (!task.IsFaulted && !task.IsCanceled)
    endAsyncScope(owner, previous, syncOk)
    let running = task
    if running == nil { return }
    if running.IsCompleted {
      if running.IsFaulted {
        if let err = unwrapTaskError(running) && err is not OperationCanceledException {
          dispatchAsyncError(err, owner)
        }
      }
      return
    }
    let trackedCtx = callbackCtx
    trackedCtx?.OperationStarted()
    let _ = running.ContinueWith((completed Task) -> {
      let finish = () -> {
        try {
          if window?.callbackClosing == true { return }
          if let activeOwner = owner {
            if activeOwner.disposed || activeOwner.CallbackGenerationSnapshot != generation
              || activeOwner.ContextWindow?.callbackClosing == true { return }
          }
          if completed.IsFaulted {
            if let err = unwrapTaskError(completed) && err is not OperationCanceledException {
              dispatchAsyncError(err, owner)
            }
          } else if !completed.IsCanceled {
            owner?.RebuildFromState()
          }
        } finally {
          trackedCtx?.OperationCompleted()
        }
      }
      if let ctx = trackedCtx {
        ctx.Post(_ -> finish(), nil)
      } else if let hostWindow = window {
        if !hostWindow.Post(finish) { trackedCtx?.OperationCompleted() }
      } else {
        if !Application.Post(finish) { trackedCtx?.OperationCompleted() }
      }
    }, TaskScheduler.Default)
  }

  private func endAsyncScope(owner Cell?, previous SynchronizationContext?, autoRebuild bool) {
    if let activeOwner = owner {
      activeOwner.EndCallbackScope(previous, autoRebuild)
    } else {
      SynchronizationContext.SetSynchronizationContext(previous)
    }
  }

  private func unwrapTaskError(completed Task) Exception? {
    guard let aggregate = completed.Exception else { return nil }
    return if aggregate.InnerExceptions.Count == 1 { aggregate.InnerExceptions[0] } else { aggregate }
  }

  private func dispatchAsyncError(error Exception, owner Cell?) {
    if let activeOwner = owner && !activeOwner.disposed && activeOwner.TryDispatchError(error, activeOwner) { return }
    ExceptionDispatchInfo.Capture(error).Throw()
  }

  private func declaringCellType(start Type?) Type? {
    var current = start
    while let candidate = current {
      if typeof(Cell).IsAssignableFrom(candidate) { return candidate }
      current = candidate.DeclaringType
    }
    return nil
  }

  private func matchesCellType(declaring Type, candidate Cell) bool {
    if !declaring.IsGenericTypeDefinition { return declaring.IsInstanceOfType(candidate) }
    var current Type? = candidate.GetType()
    while let type = current {
      if type.IsGenericType && type.GetGenericTypeDefinition() == declaring { return true }
      current = type.BaseType
    }
    return false
  }
}
