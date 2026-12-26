package GooTests

import Goo
import Goo.Embedding
import System
import System.Collections.Concurrent
import System.Collections.Generic
import System.Diagnostics
import System.Globalization
import System.IO
import System.Linq
import System.Text
import System.Threading
import System.Threading.Tasks
import System.Xml.Linq

internal sealed class TestFailureException : Exception {
    internal init(message string) : base(message) { }
}

internal sealed class TestCase {
    internal let Suite string
    internal let Name string
    internal let ParallelSafe bool
    internal let Run Action

    internal init(suite string, name string, run Action, parallelSafe bool = true) {
        Suite = suite
        Name = name
        Run = run
        ParallelSafe = parallelSafe
    }

    internal prop FullName string { get -> "$Suite.$Name" }
}

internal sealed class TestOutcome {
    internal let Suite string
    internal let Name string
    internal let Passed bool
    internal let ElapsedMs float64
    internal let Error string?

    internal init(suite string, name string, passed bool, elapsedMs float64, error string? = nil) {
        Suite = suite
        Name = name
        Passed = passed
        ElapsedMs = elapsedMs
        Error = error
    }
}

internal shared class Check {
    private var assertionCount int64

    internal prop Assertions int64 {
        get -> Interlocked.Read(&assertionCount)
    }

    internal func ResetAssertions() {
        Interlocked.Exchange(&assertionCount, 0L)
    }

    private func pass() {
        Interlocked.Increment(&assertionCount)
    }

    internal func True(condition bool, message string = "Expected true") {
        if !condition { throw TestFailureException(message) }
        pass()
    }

    internal func False(condition bool, message string = "Expected false") {
        if condition { throw TestFailureException(message) }
        pass()
    }

    internal func Equal[T](expected T, actual T, message string = "") {
        if !EqualityComparer[T].Default.Equals(expected, actual) {
            let prefix = if message.Length > 0 { message + ": " } else { "" }
            throw TestFailureException("${prefix}expected <$expected> but got <$actual>")
        }
        pass()
    }

    internal func NotEqual[T](unexpected T, actual T, message string = "") {
        if EqualityComparer[T].Default.Equals(unexpected, actual) {
            let prefix = if message.Length > 0 { message + ": " } else { "" }
            throw TestFailureException("${prefix}did not expect <$unexpected>")
        }
        pass()
    }

    internal func Null(value object?, message string = "Expected nil") {
        if value != nil { throw TestFailureException("$message, got <$value>") }
        pass()
    }

    internal func NotNull[T class](value T?, message string = "Expected non-nil") T {
        if value == nil { throw TestFailureException(message) }
        pass()
        return value
    }

    internal func NotNullStruct[T struct](value T?, message string = "Expected non-nil") T {
        if !value.HasValue { throw TestFailureException(message) }
        pass()
        return value.Value
    }

    internal func Approx(expected float64, actual float64, tolerance float64 = 1e-4, message string = "") {
        if Double.IsNaN(actual) || Math.Abs(expected - actual) > tolerance {
            let prefix = if message.Length > 0 { message + ": " } else { "" }
            throw TestFailureException("${prefix}expected $expected (+/- $tolerance) but got $actual")
        }
        pass()
    }

    internal func Contains(substring string, text string, message string = "") {
        if !text.Contains(substring, StringComparison.Ordinal) {
            let prefix = if message.Length > 0 { message + ": " } else { "" }
            throw TestFailureException("${prefix}expected '$text' to contain '$substring'")
        }
        pass()
    }

    internal func Empty[T](items IEnumerable[T], message string = "") {
        let materialized = items.ToArray()
        if materialized.Length != 0 {
            let preview = string.Join(", ", materialized.Take(8).Select(item -> item?.ToString() ?? "nil"))
            let prefix = if message.Length > 0 { message + ": " } else { "" }
            throw TestFailureException("${prefix}expected empty sequence, got ${materialized.Length} item(s): [$preview]")
        }
        pass()
    }

    internal func Throws[TException Exception](action Action, message string = "") TException {
        try {
            action()
        } catch (ex TException) {
            pass()
            return ex
        } catch (other Exception) {
            let prefix = if message.Length > 0 { message + ": " } else { "" }
            throw TestFailureException("${prefix}expected ${typeof(TException).Name} but caught ${other.GetType().Name}: ${other.Message}")
        }
        let prefix = if message.Length > 0 { message + ": " } else { "" }
        throw TestFailureException("${prefix}expected ${typeof(TException).Name} but no exception was thrown")
    }
}

internal sealed class TestRunner {
    private let cases List[TestCase] = List[TestCase]()

    internal func Add(suite string, name string, run Action, parallelSafe bool = true) {
        cases.Add(TestCase(suite, name, run, parallelSafe))
    }

    internal func Execute(filter string?, junitPath string?) int32 {
        let selected = if let f = filter && f.Length > 0 {
            cases.Where(c -> c.FullName.Contains(f, StringComparison.OrdinalIgnoreCase)).ToList()
        } else {
            cases
        }
        let start = Stopwatch.GetTimestamp()
        let outcomes = ConcurrentBag[TestOutcome]()

        // Run parallel-safe pure tests across all cores first, then owner-thread UI/host suites sequentially.
        let parallelCases = selected.Where(c -> c.ParallelSafe).ToArray()
        let serialCases = selected.Where(c -> !c.ParallelSafe).ToArray()

        if parallelCases.Length > 0 {
            Parallel.ForEach(parallelCases, (tc TestCase) -> {
                outcomes.Add(RunOne(tc))
            })
        }
        for tc in serialCases {
            outcomes.Add(RunOne(tc))
        }

        let ordered = outcomes.OrderBy(o -> o.Suite, StringComparer.Ordinal).ThenBy(o -> o.Name, StringComparer.Ordinal).ToArray()
        let elapsedMs = Stopwatch.GetElapsedTime(start).TotalMilliseconds
        let passed = ordered.Count(o -> o.Passed)
        let failed = ordered.Length - passed

        for item in ordered {
            if !item.Passed {
                Console.Error.WriteLine("FAIL ${item.Suite}.${item.Name} (${item.ElapsedMs.ToString("F2", CultureInfo.InvariantCulture)} ms)")
                Console.Error.WriteLine("  ${item.Error}")
            }
        }

        Console.WriteLine(
            "SUMMARY|passed=$passed|failed=$failed|total=${ordered.Length}|assertions=${Check.Assertions}|ms=${elapsedMs.ToString("F2", CultureInfo.InvariantCulture)}"
        )

        if let path = junitPath && path.Length > 0 {
            WriteJUnit(path, ordered, elapsedMs)
        }

        return if failed == 0 { 0 } else { 1 }
    }

    private func RunOne(tc TestCase) TestOutcome {
        let t0 = Stopwatch.GetTimestamp()
        try {
            tc.Run()
            return TestOutcome(tc.Suite, tc.Name, true, Stopwatch.GetElapsedTime(t0).TotalMilliseconds)
        } catch (ex Exception) {
            return TestOutcome(tc.Suite, tc.Name, false, Stopwatch.GetElapsedTime(t0).TotalMilliseconds, ex.ToString())
        }
    }

    private func WriteJUnit(path string, outcomes[]TestOutcome, elapsedMs float64) {
        let dir = Path.GetDirectoryName(path)
        if let d = dir && d.Length > 0 { Directory.CreateDirectory(d) }
        let failed = outcomes.Count(o -> !o.Passed)
        let suite = XElement(
            "testsuite",
            XAttribute("name", "Goo.Tests"),
            XAttribute("tests", outcomes.Length),
            XAttribute("failures", failed),
            XAttribute("time", (elapsedMs / 1000.0).ToString("F4", CultureInfo.InvariantCulture))
        )
        for item in outcomes {
            let elem = XElement(
                "testcase",
                XAttribute("classname", item.Suite),
                XAttribute("name", item.Name),
                XAttribute("time", (item.ElapsedMs / 1000.0).ToString("F4", CultureInfo.InvariantCulture))
            )
            if !item.Passed {
                elem.Add(XElement("failure", XAttribute("message", item.Error ?? "Test failed"), item.Error ?? ""))
            }
            suite.Add(elem)
        }
        let doc = XDocument(XElement("testsuites", suite))
        File.WriteAllText(path, doc.ToString() + "\n", UTF8Encoding(false))
    }
}

internal sealed class TestAccessibilityAdapter : AccessibilityAdapter {
    internal var Updates int32
    internal var LastVersion int64 = -1L
    internal var LastTree AccessibilityTree?

    public func Update(tree AccessibilityTree) {
        Updates++
        LastVersion = tree.Version
        LastTree = tree
    }
}

internal sealed class TestHost : EmbeddedWindowHost {
    internal var FrameRequests int32
    internal var LastCursor Cursor = Cursor.Default
    internal var TextInputStarts int32
    internal var TextInputStops int32
    internal var LastImeArea(X int32, Y int32, W int32, H int32, Cursor int32)
    internal var ClipboardText string?
    internal var ClipboardFails bool
    internal var ClipboardTransfer TransferData?
    internal var MockPickedFiles IReadOnlyList[PickedFile] = Array.Empty[PickedFile]()
    internal var AllowFilePicker bool

    protected override func RequestFrame() {
        Interlocked.Increment(&FrameRequests)
    }

    protected override func SetCursor(value Cursor) {
        LastCursor = value
    }

    protected override func StartTextInput() bool {
        TextInputStarts++
        return true
    }

    protected override func StopTextInput() {
        TextInputStops++
    }

    protected override func SetImeArea(x int32, y int32, width int32, height int32, cursor int32) bool {
        LastImeArea = (x, y, width, height, cursor)
        return true
    }

    protected override func ReadClipboardTextAsync(cancellationToken CancellationToken) Task[string?] ->
        Task.FromResult(ClipboardText)

    protected override func WriteClipboardTextAsync(value string, cancellationToken CancellationToken) Task[bool] {
        if !ClipboardFails { ClipboardText = value }
        return Task.FromResult(!ClipboardFails)
    }

    protected override func ReadClipboardAsync(contentTypes IReadOnlyList[string], cancellationToken CancellationToken) Task[TransferData?] ->
        Task.FromResult(ClipboardTransfer)

    protected override func WriteClipboardAsync(data TransferData, intent ClipboardIntent, cancellationToken CancellationToken) Task[bool] {
        ClipboardTransfer = data
        return Task.FromResult(true)
    }

    protected override func GetClipboardFormatsAsync(cancellationToken CancellationToken) Task[IReadOnlyList[string]] {
        if let data = ClipboardTransfer {
            return Task.FromResult[IReadOnlyList[string]](data.Representations.Select(r -> r.ContentType).ToArray())
        }
        return Task.FromResult[IReadOnlyList[string]](Array.Empty[string]())
    }

    protected override prop CanPickFiles bool { get -> AllowFilePicker }

    protected override func ShowFileDialogAsync(
        kind FileDialogKind,
        options FileDialogOptions,
        cancellationToken CancellationToken
    ) Task[IReadOnlyList[PickedFile]] -> Task.FromResult(MockPickedFiles)

    internal func Mount(root Cell, width int32 = 400, height int32 = 300, scale int32 = 1) Window {
        let win = Window{ Title: "TestHost", Size: LayoutSize(width, height), Root: root }.Attach(this)
        Resize(width, height, width * scale, height * scale)
        SetFocused(true)
        RenderFrame(TimeSpan.Zero)
        return win
    }

    internal func Pump(frames int32 = 1, dtMs float64 = 16.0) {
        let step = TimeSpan.FromMilliseconds(dtMs)
        for _ in 0 ... frames {
            RenderFrame(step)
        }
    }
}

internal sealed class SoftwareTestHost : EmbeddedWindowHost, SoftwareSurfaceHost {
    internal var LoaderCalls int32
    internal var Presenters int32
    internal var Frames int32
    internal var LastSize(Width int32, Height int32)
    internal var LastPixel uint32

    protected override func RequestFrame() { }

    protected override func LoadVulkanLibrary() bool {
        LoaderCalls++
        return false
    }

    public func CreateSoftwarePresenter() SoftwarePresenter {
        Presenters++
        return SoftwareTestPresenter(this)
    }

    internal func Mount() Window {
        let window = Window{ Size: LayoutSize(80, 60), Background: Color.Parse("#3366CC") }.Attach(this)
        Resize(80, 60, 80, 60)
        AttachPresentation()
        RenderFrame(TimeSpan.Zero)
        return window
    }
}

internal sealed class SoftwareTestPresenter(host SoftwareTestHost) : SoftwarePresenter {
    public prop SupportsPerPixelAlpha bool { get -> false }

    public func Present(pixels ReadOnlySpan[uint32], width int32, height int32, damage VulkanDamageRegion) bool {
        host.Frames++
        host.LastSize = (width, height)
        host.LastPixel = pixels[0]
        return true
    }

    public func Dispose() { }
}

internal shared class TestPaths {
    internal func RepoRoot() string {
        for start in []string{Directory.GetCurrentDirectory(), AppContext.BaseDirectory} {
            for var dir DirectoryInfo? = DirectoryInfo(start); dir != nil; dir = dir!!.Parent {
                if File.Exists(Path.Combine(dir.FullName, "Goo", "Goo.gsproj")) {
                    return dir.FullName
                }
            }
        }
        return Directory.GetCurrentDirectory()
    }

    internal func Asset(name string) string {
        let direct = Path.Combine(AppContext.BaseDirectory, "Assets", name)
        if File.Exists(direct) { return direct }
        return Path.Combine(RepoRoot(), "tests", "Goo.Tests", "Assets", name)
    }

    internal func GoldensDir(forWrite bool = false) string {
        let source = Path.Combine(RepoRoot(), "tests", "Goo.Tests", "Goldens")
        if forWrite || Directory.Exists(source) { return source }
        return Path.Combine(AppContext.BaseDirectory, "Goldens")
    }

    internal func SnapshotPath() string {
        let source = Path.Combine(RepoRoot(), "tests", "Goo.Tests", "PublicApiSnapshot.txt")
        if File.Exists(source) { return source }
        return Path.Combine(AppContext.BaseDirectory, "PublicApiSnapshot.txt")
    }
}
