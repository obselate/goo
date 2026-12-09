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

internal sealed class InProcessTestOptions : LongLivedMarshalByRefObject,
ITestFrameworkDiscoveryOptions,
ITestFrameworkExecutionOptions {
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
            if !String.IsNullOrEmpty(msg) {
                Console.Error.WriteLine("    " + msg)
            }
            let stack = ExceptionUtility.CombineStackTraces(failed)
            if !String.IsNullOrEmpty(stack) {
                Console.Error.WriteLine(stack)
            }
        } else if let finished = message as ITestAssemblyFinished? {
            TestsRun = finished.TestsRun
            TestsFailed = finished.TestsFailed
            TestsSkipped = finished.TestsSkipped
            Done.Set()
        }
        return true
    }
}

func Main() int32 -> UiTestThread.RunOnMainThread(
    () -> {
        let options = InProcessTestOptions()
        options.SetValue("xunit.discovery.PreEnumerateTheories", true)
        options.SetValue("xunit.execution.DisableParallelization", true)
        let sink = InProcessTestSink()
        using let framework = XunitTestFramework(NullMessageSink())
        using let executor = framework.GetExecutor(typeof(TestApplication).Assembly.GetName())
        executor.RunAll(sink, options, options)
        sink.Done.Wait()
        let passed = sink.TestsRun - sink.TestsFailed - sink.TestsSkipped
        Console.WriteLine(
            "CoreBehaviorTests: Passed=" + passed.ToString()
            + " Failed=" + sink.TestsFailed.ToString()
            + " Skipped=" + sink.TestsSkipped.ToString()
            + " Total=" + sink.TestsRun.ToString()
        )
        return if sink.TestsFailed > 0 || sink.TestsRun == 0 {
            1
        } else {
            0
        }
    }
)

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
        Assert.Throws[System.InvalidOperationException](
            () ->
            Application.Configure("Different product", "0.1.0", "io.github.obselate.goo.tests")
        )
        Assert.Throws[System.InvalidOperationException](
            () ->
            Application.Configure("Goo Tests", "0.1.0+application-contract", "io.github.obselate.goo.tests")
        )
        Assert.Throws[System.InvalidOperationException](
            () ->
            Application.Configure("Goo Tests", "0.1.0", "io.github.obselate.goo.other")
        )
        Application.Configure("Goo Tests", "0.1.0", "io.github.obselate.goo.tests")
    }

    @Fact
    func SingleInstanceScopeSeparatesAddressesAndPreservesTheDefault() {
        Assert.Throws[ArgumentException](() -> Application.AcquireSingleInstance([]string{}, instanceScope: ""))
        if !OperatingSystem.IsLinux() {
            return
        }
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
