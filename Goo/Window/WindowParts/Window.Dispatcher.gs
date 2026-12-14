package Goo

import System
import System.Collections.Generic
import System.Threading
import System.Threading.Tasks

internal data struct WindowPostedWork {
  internal var Action Action
  internal var Cause LayoutCause
}

/// Hosts a Goo tree in a native window.
public partial class Window {
  private var closedSource CancellationTokenSource?
  private var nativeClosed bool
  private var pendingTaskSource CancellationTokenSource?
  private var presentationWaiters List[TaskCompletionSource[WindowPresentationAccepted]]?

  internal func PendingTaskToken() CancellationToken {
    lock cellQueueGate {
      if !acceptingPosts { return CancellationToken(true) }
      pendingTaskSource ??= CancellationTokenSource()
      return pendingTaskSource!!.Token
    }
  }

  private func cancelPendingTasks() {
    var source CancellationTokenSource?
    lock cellQueueGate { source = pendingTaskSource }
    source?.Cancel()
  }

  /// Queues an action on the UI thread and awaits its result or exception.
  /// @param action action to run
  /// @param cancellationToken cancels pending dispatch
  /// @returns the pending dispatch task
  public func InvokeAsync(action Action, cancellationToken CancellationToken = default(CancellationToken)) Task {
    if action == nil { throw ArgumentNullException("action") }
    return InvokeAsync[bool](() -> {
      action()
      return true
    }, cancellationToken)
  }

  /// Queues a function on the UI thread and awaits its result or exception.
  /// @typeparam T result type
  /// @param action function to run
  /// @param cancellationToken cancels pending dispatch
  /// @returns the function result
  public async func InvokeAsync[T any](action Func[T], cancellationToken CancellationToken = default(CancellationToken)) Task[T] {
    if action == nil { throw ArgumentNullException("action") }
    let token = PendingTaskToken()
    let completion = TaskCompletionSource[T](TaskCreationOptions.RunContinuationsAsynchronously)
    using let callerRegistration = cancellationToken.Register(() -> { completion.TrySetCanceled(cancellationToken) })
    using let closeRegistration = token.Register(() -> { completion.TrySetCanceled(token) })
    if !completion.Task.IsCompleted {
      if !Post(() -> {
        if completion.Task.IsCompleted { return }
        try { completion.TrySetResult(action()) }
        catch (error OperationCanceledException) { completion.TrySetCanceled() }
        catch (error Exception) { completion.TrySetException(error) }
      }) { completion.TrySetCanceled() }
    }
    return await completion.Task.ConfigureAwait(false)
  }

  /// Queues an async action on the UI thread and awaits its work or exception.
  /// @param action async action to run
  /// @param cancellationToken cancels dispatch or the wait for its work
  /// @returns the task that completes after the action's work
  public func InvokeAsync(action Func[Task], cancellationToken CancellationToken = default(CancellationToken)) Task {
    if action == nil { throw ArgumentNullException("action") }
    let close = PendingTaskToken()
    let work = TaskExtensions.Unwrap(InvokeAsync[Task](action, cancellationToken))
    return work.WaitAsync(cancellationToken).WaitAsync(close)
  }

  /// Queues an async function on the UI thread and awaits its result or exception.
  /// @typeparam T result type
  /// @param action async function to run
  /// @param cancellationToken cancels dispatch or the wait for its work
  /// @returns the result after the function's work completes
  public async func InvokeAsync[T any](action Func[Task[T]], cancellationToken CancellationToken = default(CancellationToken)) Task[T] {
    if action == nil { throw ArgumentNullException("action") }
    let close = PendingTaskToken()
    let work = await InvokeAsync[Task[T]](action, cancellationToken).ConfigureAwait(false)
    return await work.WaitAsync(cancellationToken).WaitAsync(close).ConfigureAwait(false)
  }

  /// Requests a frame and awaits its next accepted presentation, not display scanout.
  /// Call this on the UI thread. Closing the window cancels the task.
  /// @param cancellationToken cancels the wait
  /// @returns the next presentation receipt
  internal async func NextPresentationAsync(cancellationToken CancellationToken = default(CancellationToken)) Task[WindowPresentationAccepted] {
    requireUiThread("Window.NextPresentationAsync")
    let token = PendingTaskToken()
    let completion = TaskCompletionSource[WindowPresentationAccepted](TaskCreationOptions.RunContinuationsAsynchronously)
    using let callerRegistration = cancellationToken.Register(() -> { completion.TrySetCanceled(cancellationToken) })
    using let closeRegistration = token.Register(() -> { completion.TrySetCanceled(token) })
    lock cellQueueGate {
      if !completion.Task.IsCompleted {
        presentationWaiters ??= List[TaskCompletionSource[WindowPresentationAccepted]]()
        presentationWaiters!!.Add(completion)
      }
    }
    if !completion.Task.IsCompleted { requestPresent() }
    try { return await completion.Task.ConfigureAwait(false) }
    finally {
      lock cellQueueGate { presentationWaiters?.Remove(completion) }
    }
  }

  private func completePresentationWaiters(receipt WindowPresentationAccepted) {
    lock cellQueueGate {
      guard let waiters = presentationWaiters else { return }
      for waiter in waiters { waiter.TrySetResult(receipt) }
      waiters.Clear()
    }
  }

  /// Gets a token cancelled after this window's native teardown finishes or fails.
  /// Posted work stops earlier and can be discarded while the window is closing.
  public prop Closed CancellationToken{
    get {
      lock cellQueueGate {
        if nativeClosed { return CancellationToken(true) }
        closedSource ??= CancellationTokenSource()
        return closedSource!!.Token
      }
    }
  }

  /// Attempts to queue an action for the UI thread.
  /// A successful enqueue can still be discarded if teardown begins before the action runs.
  /// @param action action to run during a later Pump
  /// @returns True when the action was accepted into the queue.
  public func Post(action Action) bool -> postWork(action, LayoutCause.Application)

  internal func PostEnvironment(action Action) bool -> postWork(action, LayoutCause.Environment)

  private func postWork(action Action, cause LayoutCause) bool {
    if action == nil { throw ArgumentNullException("action") }
    var wake = false
    lock cellQueueGate {
      if !acceptingPosts {
        return false
      }
      if postedActions == nil { postedActions = Queue[WindowPostedWork]() }
      let queue = postedActions!!
      let wasEmpty = queue.Count == 0
      queue.Enqueue(WindowPostedWork{Action: action, Cause: cause})
      wake = wasEmpty && Interlocked.Exchange(&pendingPostedActions, 1) == 0
    }
    if wake {
      host?.Wake()
    }
    return true
  }

  private func stopPosts() {
    lock cellQueueGate {
      acceptingPosts = false
      postedActions?.Clear()
      postedActions = nil
      Interlocked.Exchange(&pendingPostedActions, 0)
    }
  }

  private func completeClose() {
    var cancellation CancellationTokenSource?
    lock cellQueueGate {
      nativeClosed = true
      cancellation = closedSource
    }
    cancellation?.Cancel()
  }

  private func hasPostedActions() bool -> Interlocked.CompareExchange(&pendingPostedActions, 0, 0) != 0 || hasContinuations()

  internal func drainPostedActions() {
    using let context = CallbackScope(CallbackContext())
    var count int32
    var hasBatch bool
    lock cellQueueGate {
      if let queue = postedActions {
        count = queue.Count
        hasBatch = count != 0
      } else {
        count = 0
        hasBatch = false
      }
      if !hasBatch {
        Interlocked.Exchange(&pendingPostedActions, 0)
      }
    }
    if !hasBatch {
      return
    }
    let previousWindow = Window.EnterCurrent(this)
    try {
      for i in 0 ... count {
        var work WindowPostedWork
        lock cellQueueGate {
          guard let queue = postedActions else { return }
          if !queue.TryDequeue(out work) { return }
        }
        let previous = LayoutOrigin.Current
        LayoutOrigin.Current = work.Cause
        try { work.Action() }
        finally { LayoutOrigin.Current = previous }
      }
    } finally {
      Window.ExitCurrent(previousWindow)
      lock cellQueueGate {
        if let queue = postedActions {
          if queue.Count == 0 {
            Interlocked.Exchange(&pendingPostedActions, 0)
          } else {
            Interlocked.Exchange(&pendingPostedActions, 1)
          }
        } else {
          Interlocked.Exchange(&pendingPostedActions, 0)
        }
      }
    }
  }
}
