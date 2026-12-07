import Goo
import System
import System.Collections.Concurrent
import System.Collections.Generic
import System.IO
import System.Runtime.CompilerServices
import System.Runtime.ExceptionServices
import System.Threading
import Xunit
import Xunit.Abstractions
import Xunit.Sdk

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
    private let sync object = Object()
    private let queue BlockingCollection[UiTestWorkItem] = BlockingCollection[UiTestWorkItem]()
    private var ownerThreadId int32

    private func EnsureStarted() {
        if Volatile.Read(in ownerThreadId) != 0 { return }
        lock sync {
            if ownerThreadId != 0 { return }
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
        let runner = Thread(() -> {
            try {
                exitCode = worker()
            } catch (error Exception) {
                workerError = error
            } finally {
                queue.CompleteAdding()
            }
        })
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
}

internal sealed class InProcessTestOptions : LongLivedMarshalByRefObject, ITestFrameworkDiscoveryOptions, ITestFrameworkExecutionOptions {
    private let values Dictionary[string, object?] = Dictionary[string, object?]()

    public func GetValue[TValue](name string) TValue {
        if values.TryGetValue(name, out var raw) && raw != nil {
            return cast[TValue](raw)
        }
        return default(TValue)
    }

    public func SetValue[TValue](name string, value TValue) {
        values[name] = value
    }
}

internal sealed class InProcessTestSink : LongLivedMarshalByRefObject, IMessageSink {
    internal let Done ManualResetEventSlim = ManualResetEventSlim(false)
    internal var TestsRun int32
    internal var TestsFailed int32
    internal var TestsSkipped int32

    public func OnMessage(message IMessageSinkMessage) bool {
        if let failed = message as ITestFailed? {
            Console.Error.WriteLine("  Failed " + failed.Test.DisplayName)
            let msg = ExceptionUtility.CombineMessages(failed)
            if !String.IsNullOrEmpty(msg) { Console.Error.WriteLine("    " + msg) }
            let stack = ExceptionUtility.CombineStackTraces(failed)
            if !String.IsNullOrEmpty(stack) { Console.Error.WriteLine(stack) }
        } else if let finished = message as ITestAssemblyFinished? {
            TestsRun = finished.TestsRun
            TestsFailed = finished.TestsFailed
            TestsSkipped = finished.TestsSkipped
            Done.Set()
        }
        return true
    }
}

func Main() int32 -> UiTestThread.RunOnMainThread(() -> {
    let options = InProcessTestOptions()
    options.SetValue("xunit.discovery.PreEnumerateTheories", true)
    options.SetValue("xunit.execution.DisableParallelization", true)
    let sink = InProcessTestSink()
    using let framework = XunitTestFramework(NullMessageSink())
    using let executor = framework.GetExecutor(typeof(TestApplication).Assembly.GetName())
    executor.RunAll(sink, options, options)
    sink.Done.Wait()
    let passed = sink.TestsRun - sink.TestsFailed - sink.TestsSkipped
    Console.WriteLine("CoreBehaviorTests: Passed=" + passed.ToString()
        + " Failed=" + sink.TestsFailed.ToString()
        + " Skipped=" + sink.TestsSkipped.ToString()
        + " Total=" + sink.TestsRun.ToString())
    return if sink.TestsFailed > 0 || sink.TestsRun == 0 { 1 } else { 0 }
})

internal struct NullValue[T] {
    internal var Value T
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
