import Goo
import System
import System.Collections.Concurrent
import System.IO
import System.Runtime.CompilerServices
import System.Runtime.ExceptionServices
import System.Threading
import Xunit

@assembly: CollectionBehavior(DisableTestParallelization = true)

internal sealed class UiTestWorkItem {
    internal let Action Action
    internal let Done ManualResetEventSlim = ManualResetEventSlim(false)
    internal var Error Exception?

    internal init(action Action) {
        Action = action
    }
}

internal shared class UiTestThread {
    private let queue BlockingCollection[UiTestWorkItem] = BlockingCollection[UiTestWorkItem]()
    private let thread Thread = StartThread()

    private func StartThread() Thread {
        let worker = Thread(Pump)
        worker.IsBackground = true
        worker.Name = "Goo Test UI Thread"
        worker.Start()
        return worker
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
                } catch (drainError Exception) {
                    item.Error ??= drainError
                }
                SynchronizationContext.SetSynchronizationContext(nil)
                item.Done.Set()
            }
        }
    }

    internal func Run(action Action) {
        if Environment.CurrentManagedThreadId == thread.ManagedThreadId {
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
}

internal shared class TestApplication {
    @ModuleInitializer
    internal func Configure() {
        Application.Configure(typeof(TestApplication).Assembly)
    }
}

class ApplicationIdentityTests {
    @Fact
    func AssemblyMetadataConfiguresIdentity() {
        Assert.Throws[System.InvalidOperationException](() ->
            Application.Configure("Different product", "0.1.0", "io.github.obselate.goo.tests"))
        Assert.Throws[System.InvalidOperationException](() ->
            Application.Configure("Goo Tests", "0.1.0+application-contract", "io.github.obselate.goo.tests"))
        Assert.Throws[System.InvalidOperationException](() ->
            Application.Configure("Goo Tests", "0.1.0", "io.github.obselate.goo.other"))
        Application.Configure("Goo Tests", "0.1.0", "io.github.obselate.goo.tests")
    }

    @Fact
    func SingleInstanceScopeSeparatesAddressesAndPreservesTheDefault() {
        Assert.Throws[ArgumentException](() -> Application.AcquireSingleInstance([]string{}, instanceScope: ""))
        if !OperatingSystem.IsLinux() { return }
        let previous = Environment.GetEnvironmentVariable("XDG_RUNTIME_DIR")
        let runtime = Directory.CreateTempSubdirectory()
        try {
            Environment.SetEnvironmentVariable("XDG_RUNTIME_DIR", runtime.FullName)
            let identity = "org.goo.scope-test"
            let unscoped = InstanceScope.Create(identity)
            let path = Path.Combine(runtime.FullName, "goo", "515DD88983FDDB72BE47A728D6723F2F")
            Assert.Equal(path + ".lock", unscoped.LeasePath)
            Assert.Equal(path + ".pipe", unscoped.PipeName)
            let first = InstanceScope.Create(identity, "first")
            let second = InstanceScope.Create(identity, "second")
            Assert.NotEqual(unscoped.LeasePath, first.LeasePath)
            Assert.NotEqual(unscoped.PipeName, first.PipeName)
            Assert.NotEqual(first.LeasePath, second.LeasePath)
            Assert.NotEqual(first.PipeName, second.PipeName)
        } finally {
            Environment.SetEnvironmentVariable("XDG_RUNTIME_DIR", previous)
            runtime.Delete(true)
        }
    }
}
