import Goo
import System
import System.Diagnostics
import System.Threading
import Xunit

class SdlCleanupContractTests {
    @Fact
    func LinuxPortalFileDialogExpandsCaseInsensitiveGlobs() {
        Assert.Equal([]string{"*"}, LinuxPortalFileDialog.ExpandFilterPatterns("*"))
        Assert.Equal(
            []string{"*.[pP][nN][gG]", "*.[jJ][pP][gG]", "*.[tT][aA][rR].[gG][zZ]"},
            LinuxPortalFileDialog.ExpandFilterPatterns("png;Jpg;tar.gz")
        )
    }

    @Fact
    func LinuxPortalFileDialogDecodesValidLocalUrisAndEnforcesLimits() {
        let empty = LinuxPortalFileDialog.DecodeFileUris([]string{})
        Assert.Equal(FileDialogStatus.Cancelled, empty.Status)
        Assert.Empty(empty.Paths)

        let valid = LinuxPortalFileDialog.DecodeFileUris([]string{"file:///tmp/hello%20world.txt"})
        Assert.Equal(FileDialogStatus.Success, valid.Status)
        Assert.Equal([]string{"/tmp/hello world.txt"}, valid.Paths)

        let remoteHttp = LinuxPortalFileDialog.DecodeFileUris([]string{"https://example.com/a.txt"})
        Assert.Equal(FileDialogStatus.Failed, remoteHttp.Status)

        let remoteFile = LinuxPortalFileDialog.DecodeFileUris([]string{"file://remote/share/a.txt"})
        Assert.Equal(FileDialogStatus.Failed, remoteFile.Status)

        let tooMany = [4097]string
        for i in 0 ... tooMany.Length {
            tooMany[i] = "file:///tmp/file_" + i.ToString() + ".txt"
        }
        let overflow = LinuxPortalFileDialog.DecodeFileUris(tooMany)
        Assert.Equal(FileDialogStatus.TooLarge, overflow.Status)
    }

    @Fact
    func SdlHostLiveMoveExposeHeartbeatDoesNotRedrawAndMovePreservesMetrics() -> UiTestThread.Run(() -> {
        let root = SdlCleanupTestCell{}
        let window = Window{
            Title: "Goo SDL cleanup contract test",
            Root: root,
            Size: LayoutSize(320, 200),
        }.Open()
        try {
            let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 5
            while !window.IsVisible && Stopwatch.GetTimestamp() < deadline {
                SdlRuntime.PumpEvents(64)
                window.PumpScheduled(0.0)
                Thread.Sleep(5)
            }
            Assert.True(window.IsVisible)
            WindowReadbackTestFixture.StabilizeNativeMetrics(window)
            WindowReadbackTestFixture.ForceRender(window, 0.0)
            let host = window.SdlHostForTest()!!
            Thread.Sleep(25)
            host.PollEvents()

            var exposedCount = 0
            var movedCount = 0
            var metricsChangedCount = 0
            host.Exposed += () -> { exposedCount++ }
            host.Moved += (x int32, y int32) -> { movedCount++ }
            host.MetricsChanged += (lw int32, lh int32, fw int32, fh int32) -> { metricsChangedCount++ }

            let windowId = SDL.GetWindowID(SDLWindowPtr(host.WindowHandle))

            var liveMoveExpose = SDLEvent{}
            liveMoveExpose.Window.Type = SDLEventType.WindowExposed
            liveMoveExpose.Window.WindowID = windowId
            liveMoveExpose.Window.Timestamp = 11111uL
            liveMoveExpose.Window.Data1 = 1
            Assert.True(SDL.PushEvent(ref liveMoveExpose))
            host.PollEvents()
            Assert.Equal(0, exposedCount)

            var realExpose = SDLEvent{}
            realExpose.Window.Type = SDLEventType.WindowExposed
            realExpose.Window.WindowID = windowId
            realExpose.Window.Timestamp = 12345uL
            realExpose.Window.Data1 = 0
            Assert.True(SDL.PushEvent(ref realExpose))
            host.PollEvents()
            Assert.Equal(1, exposedCount)

            let movedBefore = movedCount
            let metricsBefore = metricsChangedCount
            var moved = SDLEvent{}
            moved.Window.Type = SDLEventType.WindowMoved
            moved.Window.WindowID = windowId
            moved.Window.Data1 = 140
            moved.Window.Data2 = 180
            Assert.True(SDL.PushEvent(ref moved))
            host.PollEvents()
            Assert.Equal(movedBefore + 1, movedCount)
            Assert.Equal(140, host.X)
            Assert.Equal(180, host.Y)
            Assert.Equal(metricsBefore, metricsChangedCount)
        } finally {
            window.RequestClose()
            let closeDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 5
            while window.IsOpen && Stopwatch.GetTimestamp() < closeDeadline {
                SdlRuntime.PumpEvents(64)
                window.PumpScheduled(0.0)
                Thread.Sleep(2)
            }
        }
    })
}

private class SdlCleanupTestCell : Cell {
    protected override func Build() Blob -> Container{
        Width: Length.Percent(100),
        Height: Length.Percent(100),
        BackgroundColor: Color.Rgb(40, 120, 200),
    }
}
