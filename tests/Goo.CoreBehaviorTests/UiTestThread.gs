package Goo

import System
import System.Collections.Concurrent
import System.Runtime.ExceptionServices
import System.Threading
import Xunit

internal sealed class UiTestWorkItem {
    internal let Action Action
    internal let Done ManualResetEventSlim = ManualResetEventSlim(false)
    internal var Error Exception?

    internal init(action Action) {
        Action = action
    }
}

internal shared class UiTestThread {
    private let sync object = Object()
    private let queue BlockingCollection[UiTestWorkItem] = BlockingCollection[UiTestWorkItem]()
    private var ownerThreadId int32

    private func EnsureStarted() {
        if Volatile.Read(in ownerThreadId) != 0 {
            return
        }
        lock sync {
            if ownerThreadId != 0 {
                return
            }
            let worker = Thread(Pump)
            worker.IsBackground = true
            worker.Name = "Goo Test UI Thread"
            ownerThreadId = worker.ManagedThreadId
            worker.Start()
        }
    }

    internal func RunOnMainThread(worker Func[int32]) int32 {
        lock sync {
            ownerThreadId = Environment.CurrentManagedThreadId
        }
        var exitCode = 1
        var workerError Exception?
        let runner = Thread(
            () -> {
                try {
                    exitCode = worker()
                } catch (error Exception) {
                    workerError = error
                } finally {
                    queue.CompleteAdding()
                }
            }
        )
        runner.IsBackground = true
        runner.Name = "Goo xUnit Runner"
        runner.Start()
        Pump()
        runner.Join()
        if let error = workerError {
            ExceptionDispatchInfo.Capture(error).Throw()
        }
        return exitCode
    }

    private func Pump() {
        for item in queue.GetConsumingEnumerable() {
            SynchronizationContext.SetSynchronizationContext(nil)
            try {
                item.Action()
            } catch (error Exception) {
                item.Error = error
            } finally {
                try {
                    Window.DrainLiveWindowsForTest()
                    Application.DrainPostedActions()
                } catch (drainError Exception) {
                    item.Error ??= drainError
                }
                SynchronizationContext.SetSynchronizationContext(nil)
                item.Done.Set()
            }
        }
    }

    internal func Run(action Action) {
        EnsureStarted()
        if Environment.CurrentManagedThreadId == Volatile.Read(in ownerThreadId) {
            action()
            return
        }
        let item = UiTestWorkItem(action)
        queue.Add(item)
        item.Done.Wait()
        item.Done.Dispose()
        if let error = item.Error {
            ExceptionDispatchInfo.Capture(error).Throw()
        }
    }

    internal func Check(body Func[bool]) -> Run(() -> Assert.True(body()))
}
