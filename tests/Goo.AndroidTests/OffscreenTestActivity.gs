package GooAndroidTestsApp

import Android.App
import Android.Content
import Android.Content.PM
import Android.OS
import Android.Util
import Android.Widget
import Goo
import Goo.Android
import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Threading
import System.Threading.Tasks

@Activity(
    Name = "org.goo.androidtests.OffscreenTestActivity",
    Label = "Goo offscreen check",
    MainLauncher = false,
    Exported = true,
    ConfigurationChanges = ConfigChanges.Density | ConfigChanges.SmallestScreenSize | ConfigChanges.ScreenSize | ConfigChanges.ScreenLayout | ConfigChanges.Orientation | ConfigChanges.KeyboardHidden
)
class OffscreenTestActivity : GooActivity {
    internal var Paused bool
    internal var Session OffscreenRenderSession?
    private var started bool
    protected override func CreateWindow() Window -> Window{Root: OffscreenPage()}
    internal prop HasSurface bool -> GooView.Holder?.Surface?.IsValid == true

    protected override func OnResume() {
        base.OnResume()
        Paused = false
        if started {
            return
        }
        GooView.PostDelayed(StartCheck, 500)
    }

    private func StartCheck() {
        if started || Paused || IsDestroyed || IsFinishing {
            return
        }
        started = true
        guard let created = OffscreenRenderSession.Open(GooView.Window) else {
            throw InvalidOperationException("session creation failed")
        }
        Source = this
        Session = created
        StartActivity(Intent(this, typeof(OffscreenPageActivity)))
    }

    protected override func OnPause() {
        Paused = true
        GooView.RemoveCallbacks(StartCheck)
        base.OnPause()
    }

    protected override func OnDestroy() {
        GooView.RemoveCallbacks(StartCheck)
        Session?.Dispose()
        Session = nil
        if object.ReferenceEquals(Source, this) {
            Source = nil
        }
        base.OnDestroy()
    }

    shared {
        internal var Source OffscreenTestActivity?
    }
}

@Activity(Label = "Offscreen page check", Exported = false)
class OffscreenPageActivity : Android.App.Activity {
    private let handler Handler = Handler(Looper.MainLooper!!)
    private var source OffscreenTestActivity?
    private var session OffscreenRenderSession?

    protected override func OnCreate(savedInstanceState Bundle?) {
        base.OnCreate(savedInstanceState)
        guard let owner = OffscreenTestActivity.Source, let pending = owner.Session else {
            Finish()
            return
        }
        source = owner
        session = pending
        owner.Session = nil
        SetContentView(TextView(this){Text = "Rendering a page with no Goo surface"})
        handler.PostDelayed(RunCheck, 750)
    }

    protected override func OnDestroy() {
        handler.RemoveCallbacksAndMessages(nil)
        session?.Dispose()
        session = nil
        source = nil
        base.OnDestroy()
    }

    private async func RunCheck() void {
        guard let source = this.source, let pending = session else {
            return
        }
        this.source = nil
        session = nil
        try {
            using let session = pending
            let deadline = Stopwatch.StartNew()
            while !source.IsDestroyed && !IsDestroyed && (!source.Paused || source.HasSurface)
            && deadline.Elapsed < TimeSpan.FromSeconds(10) {
                await Task.Delay(20)
            }
            if source.IsDestroyed || IsDestroyed {
                Finish()
                return
            }
            Require(source.Paused && !source.HasSurface, "source activity did not lose its surface")
            let task = session.RenderAsync(
                OffscreenPage(),
                OffscreenRenderOptions{
                    Size: LayoutSize(240.0, 180.0),
                    PixelWidth: 480,
                    PixelHeight: 360,
                    Background: Color.White,
                    MaxBytes: 134217728L,
                },
                CancellationToken.None
            )
            deadline.Restart()
            while !source.IsDestroyed && !IsDestroyed && !task.IsCompleted
            && deadline.Elapsed < TimeSpan.FromSeconds(30) {
                session.Service()
                await Task.Delay(1)
            }
            if source.IsDestroyed || IsDestroyed {
                Finish()
                return
            }
            Require(task.IsCompleted, "detached page render did not complete")
            guard let image = await task else {
                throw InvalidOperationException("detached render failed")
            }
            let pixel = 330 * int32(image.RowBytes) + 450 * 4
            Require(
                image.Width == uint32(480) && image.Height == uint32(360) && image.Pixels[pixel + 1] > uint8(140),
                "detached page pixels are missing"
            )
            let report = "PASS: paused Android activity, destroyed presentation surface, retained Vulkan renderer, 480x360 page pixels"
            File.WriteAllText(Path.Combine(FilesDir!!.AbsolutePath, "offscreen-check.txt"), report)
            Log.Info("GooOffscreenCheck", report)
            Finish()
        } catch (error Exception) {
            File.WriteAllText(Path.Combine(FilesDir!!.AbsolutePath, "offscreen-check.txt"), "FAIL: " + error.ToString())
            Log.Error("GooOffscreenCheck", error.ToString())
            rethrow
        }
    }

    shared {
        private func Require(condition bool, error string) {
            if !condition {
                throw InvalidOperationException(error)
            }
        }
    }
}

internal class OffscreenPage : Cell {
    protected override func Build() Blob -> Container{
        Width: 240,
        Height: 180,
        BackgroundColor: Color.Rgb(20, 160, 60),
        Children: List[Blob]{Text{Content: "Offscreen Android", FontSize: 20, Color: Color.Black}}
    }
}
