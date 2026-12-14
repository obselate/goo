import Goo
import System
import System.IO
import System.Text
import System.Threading
import System.Threading.Tasks
import Xunit

public class Wave3aContractTests {
    @Fact
    public func ApplicationDispatcherPostAndInvokeAsyncOverloadsWork() -> UiTestThread.Run(
        () -> {
            let uiThreadId = Environment.CurrentManagedThreadId
            var postCount = 0
            Assert.True(Application.Post(() -> { postCount++ }))
            Application.DrainPostedActions()
            Assert.Equal(1, postCount)

            var actionRan = false
            var resumedThreadId = 0
            let t1 = Application.InvokeAsync(() -> { actionRan = true })
            let t2 = Application.InvokeAsync(() -> 42)
            let t3 = Application.InvokeAsync(async () -> {
                let value = await Task.Run(() -> 7)
                resumedThreadId = Environment.CurrentManagedThreadId
                postCount += value
            })
            let t4 = Application.InvokeAsync(async () -> {
                await Task.Yield()
                return "wave3a"
            })

            using let preCancelled = CancellationTokenSource()
            preCancelled.Cancel()
            let t5 = Application.InvokeAsync(() -> { postCount += 100 }, preCancelled.Token)

            let deadline = Environment.TickCount64 + 5000L
            while (!t3.IsCompleted || !t4.IsCompleted) && Environment.TickCount64 < deadline {
                Application.DrainPostedActions()
                Thread.Sleep(1)
            }
            t1.GetAwaiter().GetResult()
            Assert.True(actionRan)
            Assert.Equal(42, t2.GetAwaiter().GetResult())
            t3.GetAwaiter().GetResult()
            Assert.Equal(uiThreadId, resumedThreadId)
            Assert.Equal(8, postCount)
            Assert.Equal("wave3a", t4.GetAwaiter().GetResult())
            Assert.True(t5.IsCanceled)
        }
    )

    @Fact
    public func WindowBackdropAndTopmostFocusableAreSafeOnEmbeddedHosts() -> UiTestThread.Run(
        () -> {
            using let host = ElementHandleEmbeddedHost()
            let window = Window{
                Title: "Wave3a embedded",
                InitiallyVisible: false,
                Topmost: true,
                Focusable: false,
                Backdrop: WindowBackdrop.Opaque,
            }
            window.Backdrop = WindowBackdrop.Transparent
            Assert.Equal(WindowBackdrop.Transparent, window.Backdrop)
            window.Attach(host)
            try {
                window.Backdrop = WindowBackdrop.Blurred
                Assert.Equal(WindowBackdrop.Blurred, window.Backdrop)
                window.Backdrop = WindowBackdrop.Opaque
                Assert.Equal(WindowBackdrop.Opaque, window.Backdrop)

                Assert.True(window.Topmost)
                window.Topmost = false
                Assert.False(window.Topmost)

                Assert.False(window.Focusable)
                window.Focusable = true
                Assert.True(window.Focusable)
            } finally {
                window.Close()
            }
        }
    )

    @Fact
    public func WindowMenuBarValidationAndUnsupportedDialogsReturnNil() -> UiTestThread.Run(
        () -> {
            using let host = ElementHandleEmbeddedHost()
            let window = Window{ Title: "Wave3a menus" }
            Assert.Throws[ArgumentException](() -> {
                window.MenuBar = []NativeMenuItem{
                    NativeMenuItem{ Id: "dup", Text: "One" },
                    NativeMenuItem{ Id: "dup", Text: "Two" },
                }
            })
            let valid = []NativeMenuItem{ NativeMenuItem{ Id: "file", Text: "File" } }
            window.MenuBar = valid
            Assert.Single(window.MenuBar)
            window.Attach(host)
            try {
                Assert.Null(window.ShowContextMenuAsync(Point(), valid).GetAwaiter().GetResult())
                let msg = MessageBoxOptions{
                    Title: "Check",
                    Buttons: []MessageBoxButton{ MessageBoxButton{ Id: 1, Text: "OK", Default: true } },
                }
                Assert.Null(window.ShowMessageBoxAsync(msg).GetAwaiter().GetResult())
                Assert.False(window.CanPickFiles)
                Assert.Empty(window.ShowFileDialogAsync(FileDialogKind.OpenFile).GetAwaiter().GetResult())
            } finally {
                window.Close()
            }
        }
    )

    @Fact
    public async func PickedFileLocalPathStreamsRoundTripAndHonorCancellation() Task {
        let dir = Path.Combine(Path.GetTempPath(), "goo-wave3a-picked-" + Guid.NewGuid().ToString("N"))
        Directory.CreateDirectory(dir)
        let path = Path.Combine(dir, "sample.txt")
        try {
            let file = PickedFile.FromLocalPath(path, false, true)
            Assert.Equal("sample.txt", file.Name)
            Assert.Equal(Path.GetFullPath(path), file.LocalPath)
            Assert.True(file.Uri.IsFile)
            Assert.True(file.CanRead)
            Assert.True(file.CanWrite)

            let payload = Encoding.UTF8.GetBytes("hello picked file")
            {
                using let writer = (await file.OpenWriteAsync())!!
                await writer.WriteAsync(payload)
            }
            {
                using let reader = (await file.OpenReadAsync())!!
                using let copy = MemoryStream()
                await reader.CopyToAsync(copy)
                Assert.Equal("hello picked file", Encoding.UTF8.GetString(copy.ToArray()))
            }

            using let cancelled = CancellationTokenSource()
            cancelled.Cancel()
            await Assert.ThrowsAnyAsync[OperationCanceledException](() -> file.OpenReadAsync(cancelled.Token))
            await Assert.ThrowsAnyAsync[OperationCanceledException](() -> file.OpenWriteAsync(cancelled.Token))
        } finally {
            if Directory.Exists(dir) { Directory.Delete(dir, true) }
        }
    }
}
