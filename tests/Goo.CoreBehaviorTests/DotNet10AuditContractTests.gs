package Goo.CoreBehaviorTests

import Goo
import System
import System.Collections.Generic
import System.Collections.ObjectModel
import System.ComponentModel
import System.IO
import System.Threading
import System.Threading.Tasks
import Xunit

class DotNet10AuditContractTests {
    @Fact
    func MultiWindowStateAndObserveSurviveFirstWindowCloseAndResetThreadOnZeroReaders() {
        let state = State[int32](1)
        let vm = AuditNotifyVm()
        let items = ObservableCollection[string]()
        items.Add("one")

        UiTestThread.Run(() -> {
            let win1 = Window{Root: MultiWindowObserverCell(state, vm, items), Size: LayoutSize(200, 100)}
            let win2 = Window{Root: MultiWindowObserverCell(state, vm, items), Size: LayoutSize(200, 100)}
            try {
                win1.UpdateTree()
                win2.UpdateTree()
                Assert.Equal("1:init:1", win1.Tree!!.Content)
                Assert.Equal("1:init:1", win2.Tree!!.Content)
                Assert.True(vm.SubscriberCount > 0)

                // Closing the first window must not drop notifications for the surviving second window.
                win1.Close()

                let bgDone = ManualResetEventSlim(false)
                let _ = Task.Run(() -> {
                    vm.Label = "bg"
                    items.Add("two")
                    state.Post(() -> { state.Value = 42 })
                    bgDone.Set()
                })
                Assert.True(bgDone.Wait(TimeSpan.FromSeconds(5.0)))

                for _ in 0 ... 4 {
                    win2.drainPostedActions()
                    win2.UpdateTree()
                }
                Assert.Equal("42:bg:2", win2.Tree!!.Content)
            } finally {
                if win1.IsOpen { win1.Close() }
                win2.Close()
            }
            Assert.Equal(0, vm.SubscriberCount)
        })

        // After all readers unmount (readers hit zero), the same State can bind to a brand-new UI thread.
        var reboundValue = 0
        var threadError Exception?
        let secondThread = Thread(() -> {
            try {
                let win3 = Window{Root: SingleStateReaderCell(state), Size: LayoutSize(200, 100)}
                try {
                    win3.UpdateTree()
                    Assert.Equal("42", win3.Tree!!.Content)
                    state.Value = 99
                    win3.UpdateTree()
                    Assert.Equal("99", win3.Tree!!.Content)
                    reboundValue = state.Value
                } finally {
                    win3.Close()
                }
            } catch (error Exception) {
                threadError = error
            }
        })
        secondThread.Start()
        Assert.True(secondThread.Join(TimeSpan.FromSeconds(5.0)))
        Assert.Null(threadError)
        Assert.Equal(99, reboundValue)
    }

    @Fact
    func PreMountLargeStructStateReadsAndWritesDoNotTear() {
        let state = State[LargeAuditSnapshot](LargeAuditSnapshot(0L, 0L, 0L))
        var stop = 0
        var torn = 0
        let writer = Task.Run(() -> {
            var i = 1L
            while Volatile.Read(&stop) == 0 {
                state.Value = LargeAuditSnapshot(i, i * 2L, i * 3L)
                i++
            }
        })
        let reader = Task.Run(() -> {
            for _ in 0 ... 50000 {
                let snap = state.Value
                if snap.A + snap.B != snap.C {
                    Interlocked.Exchange(&torn, 1)
                    break
                }
            }
            Volatile.Write(&stop, 1)
        })
        Task.WaitAll(writer, reader)
        Assert.Equal(0, torn)
    }

    @Fact
    async func PickedFileStreamsPropagateMissingFileAndCapabilityExceptions() Task {
        let missingPath = Path.Combine(Path.GetTempPath(), "goo-missing-" + Guid.NewGuid().ToString("N") + ".bin")
        let missingFile = PickedFile.FromLocalPath(missingPath, false, true)
        await Assert.ThrowsAsync[FileNotFoundException](() -> missingFile.OpenReadAsync())

        let readOnlyFile = PickedFile.FromLocalPath(missingPath, false, false)
        Assert.False(readOnlyFile.CanWrite)
        await Assert.ThrowsAsync[InvalidOperationException](() -> readOnlyFile.OpenWriteAsync())

        let folder = PickedFile.FromLocalPath(Path.GetTempPath(), true, false)
        Assert.False(folder.CanRead)
        Assert.False(folder.CanWrite)
        await Assert.ThrowsAsync[InvalidOperationException](() -> folder.OpenReadAsync())
        await Assert.ThrowsAsync[InvalidOperationException](() -> folder.OpenWriteAsync())
    }

    @Fact
    func ButtonFuncTaskRebuildsBeforeAndAfterAwaitAndRoutesFaultsToOnError() -> UiTestThread.Run(() -> {
        let gate = TaskCompletionSource[bool](TaskCreationOptions.RunContinuationsAsynchronously)
        let boundary = AsyncClickBoundaryCell(gate)
        let driver = InputFixtureDriver(boundary, 200, 100)
        try {
            Assert.Equal("idle", driver.Window.Tree!!.Children[0].Content)

            let button = driver.Window.Tree!!.Children[0]
            driver.Press(button.Rect.X + button.Rect.W * 0.5F, button.Rect.Y + button.Rect.H * 0.5F)
            driver.Release(button.Rect.X + button.Rect.W * 0.5F, button.Rect.Y + button.Rect.H * 0.5F)
            driver.Update()
            Assert.Equal("saving", driver.Window.Tree!!.Children[0].Content)

            gate.SetResult(true)
            for _ in 0 ... 6 {
                Thread.Sleep(5)
                driver.Window.drainPostedActions()
                driver.Update()
                if driver.Window.Tree!!.Children[0].Content == "saved" { break }
            }
            Assert.Equal("saved", driver.Window.Tree!!.Children[0].Content)

            // Faulting Func<Task> routes to Cell.OnError.
            let failGate = TaskCompletionSource[bool](TaskCreationOptions.RunContinuationsAsynchronously)
            let failBoundary = AsyncClickBoundaryCell(failGate, shouldFail: true)
            let failDriver = InputFixtureDriver(failBoundary, 200, 100)
            try {
                let failBtn = failDriver.Window.Tree!!.Children[0]
                failDriver.Press(failBtn.Rect.X + failBtn.Rect.W * 0.5F, failBtn.Rect.Y + failBtn.Rect.H * 0.5F)
                failDriver.Release(failBtn.Rect.X + failBtn.Rect.W * 0.5F, failBtn.Rect.Y + failBtn.Rect.H * 0.5F)
                failDriver.Update()

                failGate.SetException(InvalidOperationException("async-boom"))
                for _ in 0 ... 6 {
                    Thread.Sleep(5)
                    failDriver.Window.drainPostedActions()
                    failDriver.Update()
                    if failBoundary.CaughtMessage == "async-boom" { break }
                }
                Assert.Equal("async-boom", failBoundary.CaughtMessage)
                Assert.Equal("caught:async-boom", failDriver.Window.Tree!!.Content)
            } finally {
                failDriver.Window.Close()
            }
        } finally {
            driver.Window.Close()
        }
    })

    @Fact
    func TextSpanOnClickAsyncActivatesAndRebuildsOnCompletion() -> UiTestThread.Run(() -> {
        let gate = TaskCompletionSource[bool](TaskCreationOptions.RunContinuationsAsynchronously)
        let host = AsyncTextLinkCell(gate)
        let win = Window{Root: host, Size: LayoutSize(200, 100)}
        try {
            win.UpdateTree()
            Assert.Equal("open:idle", win.Tree!!.Content)
            Assert.True(TextLinks.Activate(win.Tree!!, 0))
            win.UpdateTree()
            Assert.Equal("open:pending", win.Tree!!.Content)

            gate.SetResult(true)
            for _ in 0 ... 6 {
                Thread.Sleep(5)
                win.drainPostedActions()
                win.UpdateTree()
                if win.Tree!!.Content == "open:done" { break }
            }
            Assert.Equal("open:done", win.Tree!!.Content)
        } finally {
            win.Close()
        }
    })

    @Fact
    func ReadOnlySpanParamCollectionConstructorsAndFactoriesWork() {
        let c = Goo.Container(([]Blob{Text("a"), Text("b")}).AsSpan())
        Assert.Equal(2, c.Children.Count)
        let r = Row(([]Blob{Text("r1")}).AsSpan())
        Assert.Equal(1, r.Children.Count)
        let col = Column(([]Blob{Text("c1"), Text("c2")}).AsSpan())
        Assert.Equal(2, col.Children.Count)
        let p = Portal(([]Blob{Text("p1")}).AsSpan())
        Assert.Equal(1, p.Children.Count)
        let b = Button(() -> { }, ([]Blob{Text("ok")}).AsSpan())
        Assert.Equal(1, b.Children.Count)
        let bAsync = Button(() -> Task.CompletedTask, ([]Blob{Text("async-span")}).AsSpan())
        Assert.Equal(1, bAsync.Children.Count)

        let spans = []TextSpan{TextSpan("hi "), TextSpan("there")}
        let t = Text(spans.AsSpan())
        Assert.Equal("hi there", t.Content)

        let colors = []Color{Color.White, Color.Black}
        let lg = LinearGradient(colors.AsSpan())
        Assert.Equal(2, lg.Stops.Count)
        let rg = RadialGradient(colors.AsSpan())
        Assert.Equal(2, rg.Stops.Count)

        let tracks = []GridTrack{GridTrack.Fr(1.0), GridTrack.Auto()}
        let g = Grid(tracks.AsSpan())
        Assert.Equal(2, g.Columns.Count)
        let repeated = GridTrack.Repeat(3, tracks.AsSpan())
        Assert.Equal(6, repeated.Length)

        let items = []MenuItem{MenuItem("open", "Open"), MenuItem("save", "Save")}
        let sub = MenuItem.Submenu("file", "File", items.AsSpan())
        Assert.Equal(2, sub.Items.Count)
    }
}

private data struct LargeAuditSnapshot(A int64, B int64, C int64)

private class AuditNotifyVm : INotifyPropertyChanged {
    private var label string = "init"
    private var handlers PropertyChangedEventHandler?
    internal var SubscriberCount int32

    public event PropertyChanged PropertyChangedEventHandler? {
        add {
            handlers = cast[PropertyChangedEventHandler?](Delegate.Combine(handlers, value))
            SubscriberCount++
        }
        remove {
            handlers = cast[PropertyChangedEventHandler?](Delegate.Remove(handlers, value))
            SubscriberCount--
        }
    }

    public prop Label string {
        get -> label
        set {
            label = value
            handlers?.Invoke(this, PropertyChangedEventArgs("Label"))
        }
    }
}

private class MultiWindowObserverCell(
    state State[int32],
    vm AuditNotifyVm,
    items ObservableCollection[string]) : Cell {
    protected override func Build() Blob {
        let observedVm = Cell.Observe(vm)
        let observedItems = Cell.ObserveCollection(items)
        return Text("${state.Value}:${observedVm.Label}:${observedItems.Count}")
    }
}

private class SingleStateReaderCell(state State[int32]) : Cell {
    protected override func Build() Blob -> Text("${state.Value}")
}

private class AsyncClickInnerCell(gate TaskCompletionSource[bool], shouldFail bool) : Cell {
    private var status string = "idle"

    private async func handleClickAsync() Task {
        status = "saving"
        let _ = await gate.Task
        if shouldFail { throw InvalidOperationException("unexpected") }
        status = "saved"
    }

    protected override func Build() Blob {
        let button = Button(handleClickAsync)
        button.Width = 100
        button.Height = 30
        button.Add(Text(status))
        return button
    }
}

private class AsyncClickBoundaryCell(gate TaskCompletionSource[bool], shouldFail bool = false) : Cell {
    internal var CaughtMessage string = ""

    protected override func OnError(error Exception, source Cell) Blob? {
        CaughtMessage = error.Message
        return Text("caught:${error.Message}")
    }

    protected override func Build() Blob -> Cell.Mount(() -> AsyncClickInnerCell(gate, shouldFail), "inner")
}

private class AsyncTextLinkCell(gate TaskCompletionSource[bool]) : Cell {
    private var status string = "idle"

    private async func onLinkAsync() Task {
        status = "pending"
        let _ = await gate.Task
        status = "done"
    }

    protected override func Build() Blob -> Text(TextSpan("open:$status", nil, onLinkAsync))
}
