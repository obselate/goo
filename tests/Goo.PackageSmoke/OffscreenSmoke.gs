package GooPackageSmoke

import Goo
import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Reflection
import System.Threading
import System.Threading.Tasks

internal class RenderCommandPage : Cell {
    private let appearance Context[Style]

    internal init(appearance Context[Style]) { this.appearance = appearance }

    protected override func Build() Blob {
        let style = if let w = Window.Current && appearance.TryRead(w, out var configured) { configured } else { Style{} }
        return Container{
            FlexGrow: 1,
            Text{BasedOn: style, Content: "Registered font: WWW iii 0123"},
        }
    }
}

func RunRenderCommandSmoke() {
    let fontPath = Path.Combine(Path.GetTempPath(), "goo-smoke-vendsans-" + Guid.NewGuid().ToString("N") + ".ttf")
    using let resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("GooPackageSmoke.VendSans-VariableFont_wght.ttf")!!
    {
        using let output = File.Create(fontPath)
        resource.CopyTo(output)
    }
    try {
        using let font = FontSource.FromPath("Render command font", fontPath, 400, false)
        font.Register()
        let appearance = Context[Style]()
        let window = Window{
            Size: LayoutSize(320, 96), Background: Color.Rgb(32, 64, 96),
            Root: RenderCommandPage(appearance),
            Scenes: Dictionary[string, Func[Cell]]{
                ["registered"] = () -> RenderCommandPage(appearance),
            },
        }
        appearance.Set(window, Style{FontFamily: "Render command font", FontSize: 20, Color: Color.White})
        Application.Run(window)
    } finally {
        if File.Exists(fontPath) { File.Delete(fontPath) }
    }
}

internal class OffscreenEdgePage : Cell {
    protected override func Build() Blob -> Container{
        Width: 100, Height: 60, BackgroundColor: Color.White,
        Container{Position: PositionType.Absolute, Left: 7, Top: 7, Width: 40, Height: 20, BorderWidth: 1, BorderColor: Color.Black},
    }
}

internal class OffscreenPage : Cell {
    protected override func Build() Blob {
        let root = Container{Width: 240, Height: 180, BackgroundColor: Color.Rgb(20, 160, 60)}
        root.Add(Text{Content: "Offscreen", FontSize: 20, Color: Color.Black})
        return root
    }
}

internal class OffscreenFailingPage : Cell {
    internal var ArgumentFailure bool

    protected override func Build() Blob {
        if ArgumentFailure { throw ArgumentException("Fixture page build failed") }
        throw InvalidOperationException("Fixture page build failed")
    }
}

internal class OffscreenSessionOwner : Cell, IDisposable {
    internal var Session OffscreenRenderSession?
    internal var Pending Task[OffscreenRenderResult]?
    internal var Disposed bool
    protected override func Build() Blob -> Container{}

    public func Dispose() {
        Session?.Dispose()
        Disposed = true
    }
}

internal shared class OffscreenSmoke {
    private func Require(condition bool, error string) {
        if !condition { throw InvalidOperationException(error) }
    }

    private func Pump[T](session OffscreenRenderSession, pending Task[T]) T {
        let timer = Stopwatch.StartNew()
        while !pending.IsCompleted && timer.Elapsed < TimeSpan.FromSeconds(30) {
            session.Service()
            Thread.Sleep(1)
        }
        Require(pending.IsCompleted, "offscreen session did not complete without the presentation pump")
        return pending.GetAwaiter().GetResult()
    }

    private func RunAutomaticSessionSmoke() {
        let owner = Window{Root: OffscreenPage(), Size: LayoutSize(96, 96), InitiallyVisible: false, Title: "Offscreen automatic service"}.Open()
        let software = owner.RenderingDevice.Name == "Goo software rasterizer"
        using let session = owner.CreateOffscreenSession().Session!!
        let options = OffscreenRenderOptions{ Size: LayoutSize(240.0, 180.0), PixelWidth: 480, PixelHeight: 360, Background: Color.White, MaxBytes: 134217728L }
        let pending = session.RenderAsync(OffscreenPage(), options, CancellationToken.None)
        var completed = false
        var timedOut = false
        var closing Task[OffscreenRenderResult]?
        let timeout = owner.After(15000.0, () -> {
            timedOut = true
            owner.RequestClose()
        })
        pending.ContinueWith((result Task[OffscreenRenderResult]) -> {
            owner.Post(() -> {
                let rendered = result.GetAwaiter().GetResult()
                Require(rendered.Status == OffscreenRenderStatus.Success && rendered.Capture != nil, "automatic session render failed")
                let capture = rendered.Capture!!
                let corner = 330 * int32(capture.RowBytes) + 450 * 4
                Require(capture.Width == 480 && capture.Height == 360
                    && capture.Pixels[corner + 1] > uint8(140) && capture.Pixels[corner + 2] < uint8(100),
                    "automatic session pixels are incorrect")
                completed = true
                timeout.Dispose()
                Console.WriteLine("offscreen: automatic completion with correct pixels without Service")
                owner.OnClosing = () -> {
                    closing = session.RenderAsync(OffscreenPage(), options, CancellationToken.None)
                    Require(closing.IsCompleted == software, "automatic close regression requires a pending Vulkan page")
                    return true
                }
                owner.RequestClose()
            })
        })
        Application.Run(owner)
        Require(!timedOut && completed, "window-created session timed out without Service")
        let completedClose = closing
        Require(completedClose != nil && completedClose.IsCompleted
            && completedClose.GetAwaiter().GetResult().Status
                == (software ? OffscreenRenderStatus.Success : OffscreenRenderStatus.Cancelled),
            "window close produced an unexpected page result")
        Require(session.RenderAsync(OffscreenPage(), options, CancellationToken.None).GetAwaiter().GetResult().Status
            == OffscreenRenderStatus.Cancelled, "closed source session was disposed instead of cancelled")
        if !software { Console.WriteLine("offscreen: close cancelled and drained caller-owned session without disposing it") }
    }

    internal func VerifyExclusiveEmptyDriverList() {
        if !OperatingSystem.IsLinux() && !OperatingSystem.IsWindows() { return }
        VulkanDrivers.Direct = []string{}
        VulkanDrivers.Exclusive = true
        let created = OffscreenRenderSession.Create()
        created.Session?.Dispose()
        Require(created.Status == OffscreenRenderStatus.Failed && created.Error.Length != 0,
            "an empty exclusive driver list did not return a failure: " + created.Status.ToString())
        Console.WriteLine("offscreen: empty exclusive driver list rejected")
    }

    internal func Run() {
        RunAutomaticSessionSmoke()

        let root = OffscreenSessionOwner()
        let owner = Window{Root: root, Size: LayoutSize(96, 96), Title: "Offscreen proof"}.Open()
        let software = owner.RenderingDevice.Name == "Goo software rasterizer"
        try {
            owner.Pump(0.0)
            let ownerWidth = owner.NativeWidth
            let ownerHeight = owner.NativeHeight
            let options = OffscreenRenderOptions{ Size: LayoutSize(240.0, 180.0), PixelWidth: 480, PixelHeight: 360, Background: Color.White, MaxBytes: 134217728L }
            let creation = owner.CreateOffscreenSession()
            Require(creation.Status == OffscreenRenderStatus.Success && creation.Session != nil, "session creation failed")
            using let session = creation.Session!!
            var rejected = false
            try {
                let _ = session.RenderAsync(
                    OffscreenPage(),
                    OffscreenRenderOptions{ Size: LayoutSize(float64(int32.MaxValue), 180.0), PixelWidth: 480, PixelHeight: 360, Background: Color.White, MaxBytes: 134217728L },
                    CancellationToken.None
                )
            } catch (ArgumentOutOfRangeException) {
                rejected = true
            }
            Require(rejected, "a logical viewport outside the layout integer range was accepted")
            for render in []Func[Task[OffscreenRenderResult]]{
                () -> session.RenderAsync(owner.Root!!, options, CancellationToken.None),
                () -> owner.RenderOffscreenAsync(owner.Root!!, options, CancellationToken.None)
            } {
                rejected = false
                try {
                    let _ = render()
                } catch (error InvalidOperationException) {
                    rejected = error.Message ==
                        "The Cell is attached to a window. Offscreen rendering requires an unattached Cell."
                }
                Require(rejected, "an attached Cell was not rejected with its cause")
            }
            let failed = Pump(session, session.RenderAsync(OffscreenFailingPage(), options, CancellationToken.None))
            Require(
                failed.Status == OffscreenRenderStatus.Failed && failed.Error == "Fixture page build failed",
                "offscreen failure lost its cause"
            )
            let argumentFailure = Pump(session, session.RenderAsync(
                OffscreenFailingPage{ ArgumentFailure: true }, options, CancellationToken.None))
            Require(argumentFailure.Status == OffscreenRenderStatus.Failed
                && argumentFailure.Error == "Fixture page build failed", "offscreen argument failure lost its cause")
            let first = Pump(session, session.RenderAsync(OffscreenPage(), options, CancellationToken.None))
            Require(
                first.Status == OffscreenRenderStatus.Success && first.Capture != nil,
                "session render failed: " + first.Status.ToString()
            )
            let capture = first.Capture!!
            Require(
                capture.Width == 480 && capture.Height == 360
                    && owner.NativeWidth == ownerWidth && owner.NativeHeight == ownerHeight,
                "offscreen size changed its owner"
            )
            let corner = 330 * int32(capture.RowBytes) + 450 * 4
            Require(
                capture.Pixels[corner + 1] > uint8(140) && capture.Pixels[corner + 2] < uint8(100),
                "independent page pixels are missing"
            )
            let edges = Pump(
                session,
                session.RenderAsync(OffscreenEdgePage(), OffscreenRenderOptions{ Size: LayoutSize(100.0, 60.0), PixelWidth: 150, PixelHeight: 90, Background: Color.White, MaxBytes: 134217728L }, CancellationToken.None)
            )
            Require(edges.Status == OffscreenRenderStatus.Success && edges.Capture != nil, "fractional scale render failed")
            let edgeRow = 25 * int32(edges.Capture!!.RowBytes)
            Require(
                edges.Capture!!.Pixels[edgeRow + 10 * 4] == uint8(255) && edges.Capture!!.Pixels[edgeRow + 11 * 4] == uint8(0),
                "a 1 px border at logical x 7 was not snapped to device pixel 11 at scale 1.5: "
                + edges.Capture!!.Pixels[edgeRow + 10 * 4].ToString() + "/" + edges.Capture!!.Pixels[edgeRow + 11 * 4].ToString()
            )
            let second = Pump(session, session.RenderAsync(OffscreenPage(), options, CancellationToken.None, capture))
            Require(
                second.Status == OffscreenRenderStatus.Success && object.ReferenceEquals(
                    capture.Pixels,
                    second.Capture?.Pixels
                ),
                "session pixels were not reused"
            )
            let limited = Pump(
                session,
                session.RenderAsync(
                    OffscreenPage(),
                    OffscreenRenderOptions{ Size: LayoutSize(240.0, 180.0), PixelWidth: 480, PixelHeight: 360, Background: Color.White, MaxBytes: 1024L },
                    CancellationToken.None
                )
            )
            Require(limited.Status == OffscreenRenderStatus.BudgetExceeded, "page allocation limit was not reported")
            let closing = owner.CreateOffscreenSession().Session!!
            let cancelled = closing.RenderAsync(OffscreenPage(), options, CancellationToken.None)
            closing.Dispose()
            Require(
                cancelled.GetAwaiter().GetResult().Status
                    == (software ? OffscreenRenderStatus.Success : OffscreenRenderStatus.Cancelled),
                "disposing the session produced an unexpected page result"
            )
            Console.WriteLine(
                "offscreen: independent page, owner-thread service, shared runtime lease, reusable pixels, allocation limit, safe cancellation"
            )
            root.Session = owner.CreateOffscreenSession().Session!!
            root.Pending = root.Session!!.RenderAsync(OffscreenPage(), options, CancellationToken.None)
            Require(root.Pending!!.IsCompleted == software, "close regression requires a pending Vulkan page")
        } finally {
            owner.RequestClose()
            let timer = Stopwatch.StartNew()
            while owner.IsOpen && timer.Elapsed < TimeSpan.FromSeconds(20) {
                owner.Pump(0.0)
            }
            Require(!owner.IsOpen, "owner did not close")
        }
        Require(root.Disposed, "window close did not dispose its Cell")
        Require(
            root.Pending!!.GetAwaiter().GetResult().Status
                == (software ? OffscreenRenderStatus.Success : OffscreenRenderStatus.Cancelled),
            "window close produced an unexpected Cell-owned page result"
        )
        if !software { Console.WriteLine("offscreen: pending page disposed from Cell during window close") }
    }
}
