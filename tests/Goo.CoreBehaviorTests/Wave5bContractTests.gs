package Goo.CoreBehaviorTests

import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import INotifyPropertyChanged = System.ComponentModel.INotifyPropertyChanged
import PropertyChangedEventArgs = System.ComponentModel.PropertyChangedEventArgs
import PropertyChangedEventHandler = System.ComponentModel.PropertyChangedEventHandler
import System.Threading
import System.Threading.Tasks
import Xunit

class Wave5bContractTests {
    private class BurstNotifyModel : INotifyPropertyChanged {
        private var count int32
        public event PropertyChanged PropertyChangedEventHandler?

        internal prop Count int32 {
            get -> Volatile.Read(&count)
            set(value) {
                Volatile.Write(&count, value)
                PropertyChanged?.Invoke(this, PropertyChangedEventArgs("Count"))
            }
        }
    }

    private class BurstObserverCell : Cell {
        private let state State[BurstNotifyModel]
        internal var Builds int32

        internal init(state State[BurstNotifyModel]) {
            this.state = state
        }

        protected override func Build() Blob {
            Builds++
            let model = state.Value
            return Text(model.Count.ToString())
        }
    }

    @Fact
    func OffThreadPropertyChangedBurstCoalescesToSingleUiRebuild() -> UiTestThread.Run(() -> {
        let model = BurstNotifyModel()
        let state = State[BurstNotifyModel](model)
        let cell = BurstObserverCell(state)
        let win = Window{Root: cell, Size: LayoutSize(200, 80)}
        try {
            win.UpdateTree()
            Assert.Equal(1, cell.Builds)
            Assert.Equal("0", win.Tree!!.Content)

            let worker = Task.Run(() -> {
                for i in 1 ... 101 {
                    model.Count = i
                }
            })
            worker.GetAwaiter().GetResult()

            win.drainPostedActions()
            win.UpdateTree()
            Assert.Equal(2, cell.Builds)
            Assert.Equal("100", win.Tree!!.Content)

            let second = Task.Run(() -> {
                model.Count = 101
            })
            second.GetAwaiter().GetResult()

            win.drainPostedActions()
            win.UpdateTree()
            Assert.Equal(3, cell.Builds)
            Assert.Equal("101", win.Tree!!.Content)
        } finally {
            win.Close()
        }
    })

    @Fact
    func PassiveSelectableTextSurvivesFocusLostAndCopies() -> UiTestThread.Run(() -> {
        let textHandle = ElementHandle()
        let otherHandle = ElementHandle()
        let win = Window{
            Size: LayoutSize(240, 120),
            Root: BuildCell(() -> Container{
                Children: []Blob{
                    Text{Content: "copyable text", Selectable: true, Handle: textHandle, Width: 200},
                    Button{Handle: otherHandle, Width: 100, Text("Other")},
                },
            }),
        }
        try {
            win.UpdateTree()
            Assert.True(textHandle.Focus())
            Assert.True(win.Input.SetSelection(0, 8))
            Assert.Equal("copyable", win.Input.SelectedText)

            let input = PlatformInput.For(win)
            input.FocusLost()
            Assert.Equal("copyable", win.Input.SelectedText)
            Assert.True(win.Input.Execute(TextCommand(TextCommandKind.Copy)))

            win.InputForTest.FocusGained()
            Assert.True(otherHandle.Focus())
            Assert.Equal("", win.Input.SelectedText)
        } finally {
            win.Close()
        }
    })

    @Fact
    func MenuBarShortcutRoutesThroughKeyboardDispatchAndHonorsPreventDefaultAndModalScope() -> UiTestThread.Run(() -> {
        let activated = List[string]()
        var prevent bool
        let boxHandle = ElementHandle()
        let modalHandle = ElementHandle()
        let win = Window{
            Size: LayoutSize(240, 120),
            MenuBar: []NativeMenuItem{
                NativeMenuItem.Submenu("file", "File",
                    NativeMenuItem("save", "Save", NativeMenuShortcut.Primary("s"))
                ),
            },
            Root: BuildCell(() -> Container{
                Children: []Blob{
                    Container{
                        Handle: boxHandle,
                        Focusable: true,
                        Width: 100,
                        Height: 40,
                        OnKeyDown: (e KeyEvent) -> {
                            if prevent {
                                e.PreventDefault()
                                return true
                            }
                            return false
                        },
                    },
                    Container{
                        Handle: modalHandle,
                        Focusable: true,
                        Width: 100,
                        Height: 40,
                    },
                },
            }),
        }
        win.MenuActivated += (id string) -> { activated.Add(id) }
        try {
            win.UpdateTree()
            Assert.True(boxHandle.Focus())
            let input = PlatformInput.For(win)

            input.KeyPress(Key.S, KeyModifiers.Primary)
            input.KeyRelease(Key.S, KeyModifiers.Primary)
            Assert.Equal([]string{"save"}, activated)

            prevent = true
            input.KeyPress(Key.S, KeyModifiers.Primary)
            input.KeyRelease(Key.S, KeyModifiers.Primary)
            Assert.Single(activated)

            prevent = false
            using let modalScope = modalHandle.FocusScope(FocusScopeOptions{Modal: true})
            win.UpdateTree()
            input.KeyPress(Key.S, KeyModifiers.Primary)
            input.KeyRelease(Key.S, KeyModifiers.Primary)
            Assert.Single(activated)
        } finally {
            win.Close()
        }
    })

    @Fact
    func TouchDragOverSelectableTextPansScrollContainer() -> UiTestThread.Run(() -> {
        let scrollerHandle = ElementHandle()
        let rows = List[Blob]()
        for i in 0 ... 20 {
            rows.Add(Text{Content: "Selectable line $i", Selectable: true, Width: 200, Height: 24})
        }
        let win = Window{
            Size: LayoutSize(240, 120),
            Root: BuildCell(() -> Container{
                Handle: scrollerHandle,
                Width: 240,
                Height: 120,
                OverflowY: Overflow.Scroll,
                Children: rows.ToArray(),
            }),
        }
        try {
            win.UpdateTree()
            let scroller = scrollerHandle.AttachedNode()!!
            Assert.Equal(0.0F, scroller.ScrollY)

            let input = PlatformInput.For(win)
            input.PointerPress(1, PointerDevice.Touch, 40.0, 90.0, PointerButton.Primary, KeyModifiers.None, 1.0F)
            input.PointerMove(1, PointerDevice.Touch, 40.0, 60.0, KeyModifiers.None, 1.0F)
            input.PointerMove(1, PointerDevice.Touch, 40.0, 30.0, KeyModifiers.None, 1.0F)
            input.PointerRelease(1, PointerDevice.Touch, 40.0, 30.0, PointerButton.Primary, KeyModifiers.None, 1.0F)

            Assert.True(scroller.ScrollY > 0.0F)
            Assert.Equal("", win.Input.SelectedText)
        } finally {
            win.Close()
        }
    })
}
