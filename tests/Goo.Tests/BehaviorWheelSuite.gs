package GooTests

import Goo
import System
import System.Collections.Generic
import System.Threading

/// A 300x300 page that scrolls over a 100px high inner area.
internal sealed class WheelPage : IDisposable {
    internal let Host TestHost = TestHost()
    internal let Page ElementHandle = ElementHandle()
    internal let Inner ElementHandle = ElementHandle()
    internal let Popup ElementHandle = ElementHandle()
    internal var InnerTop float64 = 40.0
    internal var InnerHeight float64 = 100.0
    internal var InnerContent float64 = 300.0
    internal var InnerDisabled bool
    internal var ShowInner bool = true
    internal var ShowPopup bool
    internal var ModalPopup bool
    internal var Wheel Action[WheelEvent]?
    internal var MakeInner Func[Element]?
    internal var Clock uint64 = 1000000000uL
    internal let Root NavTestCell
    internal let Win Window

    internal init(setup Action[WheelPage]? = nil) {
        setup?.Invoke(this)
        Root = NavTestCell(() -> build())
        Win = Host.Mount(Root, 300, 300)
        Win.Input.SmoothScrolling = false
        Host.Pump(1)
    }

    private func block(height float64) Blob ->
        Container{ Width: Length.Percent(100), Height: Length.Px(height), FlexShrink: 0.0 }

    private func innerArea() Element {
        let area = MakeInner?.Invoke() ?? Column{
            OverflowY: Overflow.Scroll,
            Children: []Blob{ block(InnerContent) }
        }
        area.Key = "inner"
        area.Handle = Inner
        area.Width = Length.Px(200)
        area.Height = Length.Px(InnerHeight)
        area.FlexShrink = 0.0
        area.Disabled = InnerDisabled
        area.OnWheel = Wheel
        return area
    }

    private func build() Blob {
        let page = List[Blob]{ block(InnerTop) }
        if ShowInner { page.Add(innerArea()) }
        page.Add(block(900.0))
        let all = List[Blob]{
            Column{
                Handle: Page,
                Width: Length.Px(300),
                Height: Length.Px(300),
                OverflowY: Overflow.Scroll,
                Children: page.ToArray()
            }
        }
        if ShowPopup {
            all.Add(Portal{
                FocusScope: if ModalPopup { FocusScopeOptions(modal: true) } else { default(FocusScopeOptions?) },
                Children: []Blob{
                    Column{
                        Handle: Popup,
                        Width: Length.Px(300),
                        Height: Length.Px(300),
                        OverflowY: Overflow.Scroll,
                        HitTestSelf: true,
                        Children: []Blob{ block(400.0) }
                    }
                }
            })
        }
        return Container{ Width: Length.Px(300), Height: Length.Px(300), Children: all.ToArray() }
    }

    internal func Refresh() {
        Root.Refresh()
        Host.Pump(2)
    }

    /// Turns the wheel down by `px` with a precise device, which scrolls 10px per unit.
    internal func Turn(px float64, times int32 = 1, x float64 = 60.0, y float64 = 80.0, px2 float64 = 0.0,
        modifiers KeyModifiers = default(KeyModifiers)) {
        for _ in 0 ... times {
            Clock += 16000000uL
            PopupInputContext.Timestamp = Clock
            try { Host.Input.PointerWheel(x, y, px2 / 10.0, -px / 10.0, modifiers, WheelPrecision.Precise) }
            finally { PopupInputContext.Timestamp = 0uL }
            Host.Pump(1)
        }
    }

    internal func Rest(ms uint64 = 400uL) { Clock += ms * 1000000uL }

    internal func Expect(inner float64, page float64, message string) {
        Check.Approx(inner, Inner.ScrollOffset.Y, 0.51, "$message (inner)")
        Check.Approx(page, Page.ScrollOffset.Y, 0.51, "$message (page)")
    }

    public func Dispose() { Host.Dispose() }
}

internal shared class BehaviorWheelSuite {
    internal func Register(runner TestRunner) {
        runner.Add("Wheel", "InnerAreaKeepsTheTurnAtItsEnd", () -> TestInnerEnd(), false)
        runner.Add("Wheel", "AreaSlidingUnderThePointerDoesNotTakeTheTurn", () -> TestSlidingArea(), false)
        runner.Add("Wheel", "AreaAtItsEndPassesANewTurnOutward", () -> TestStartAtEnd(), false)
        runner.Add("Wheel", "DirectionChangeStaysWithTheArea", () -> TestDirectionChange(), false)
        runner.Add("Wheel", "PointerMoveStartsANewTurn", () -> TestPointerMove(), false)
        runner.Add("Wheel", "AxesAndShiftHoldSeparateAreas", () -> TestAxes(), false)
        runner.Add("Wheel", "RemovedDisabledOrResizedAreaReleasesTheTurn", () -> TestHolderChanges(), false)
        runner.Add("Wheel", "VirtualListAndEditorKeepTheTurn", () -> TestVirtualAndEditor(), false)
        runner.Add("Wheel", "TurnStopsAtPortalAndScopeBoundaries", () -> TestBoundaries(), false)
        runner.Add("Wheel", "PreventedNotchesDoNotStartATurn", () -> TestPrevented(), false)
        runner.Add("Wheel", "HandlerThatScrollsItselfStillWorks", () -> TestCustomHandler(), false)
        runner.Add("Wheel", "TouchPanAndProgrammaticScrollingKeepTheirBehavior", () -> TestOtherScrolling(), false)
        runner.Add("Wheel", "RestUsesTheTimeOfTheEvents", () -> TestRest(), false)
        runner.Add("Wheel", "SmoothMouseNotchesKeepTheTurn", () -> TestSmoothNotches(), false)
    }

    private func TestInnerEnd() {
        using let w = WheelPage()
        w.Turn(60.0, 3)
        w.Expect(180.0, 0.0, "The inner area must scroll first")
        w.Turn(60.0)
        w.Expect(200.0, 0.0, "The notch that reaches the end must not leak to the page")
        w.Turn(60.0, 5)
        w.Expect(200.0, 0.0, "The page must not move while the turn continues")
        w.Rest()
        w.Turn(60.0)
        w.Expect(200.0, 60.0, "After a rest the page must take the turn")
    }

    private func TestSlidingArea() {
        using let w = WheelPage(p -> { p.InnerTop = 350.0 })
        w.Turn(50.0, 3, y: 200.0)
        w.Expect(0.0, 150.0, "The page must take the turn")
        w.Turn(50.0, 3, y: 200.0)
        w.Expect(0.0, 300.0, "The page must keep the turn above the inner area")
        w.Rest()
        w.Turn(20.0, y: 80.0)
        w.Expect(20.0, 300.0, "After a rest the inner area must take the turn")
    }

    private func TestStartAtEnd() {
        using let w = WheelPage()
        w.Inner.JumpTo(0.0, 200.0)
        w.Host.Pump(2)
        w.Turn(30.0, 2)
        w.Expect(200.0, 60.0, "An inner area at its end must not take the turn")
        w.Turn(-30.0)
        w.Expect(200.0, 30.0, "The page must keep the turn when it reverses")

        // A turn that nothing can take stays open for the first area that can.
        using let top = WheelPage()
        top.Turn(-30.0, 2)
        top.Expect(0.0, 0.0, "Nothing can scroll up at the start")
        top.Turn(30.0)
        top.Expect(30.0, 0.0, "The inner area must take the first notch that can scroll")
    }

    private func TestDirectionChange() {
        using let w = WheelPage()
        w.Turn(100.0, 4)
        w.Expect(200.0, 0.0, "The inner area must hold the turn at its end")
        w.Turn(-50.0, 2)
        w.Expect(100.0, 0.0, "The inner area must scroll back")
        w.Turn(-100.0, 3)
        w.Expect(0.0, 0.0, "The inner area must hold the turn at its start")
    }

    private func TestPointerMove() {
        using let w = WheelPage()
        w.Turn(100.0, 3)
        w.Turn(20.0, x: 63.0, y: 82.0)
        w.Expect(200.0, 0.0, "A small pointer move must not end the turn")
        w.Turn(20.0, x: 60.0, y: 90.0)
        w.Expect(200.0, 20.0, "A noticeable pointer move must start a new turn")
    }

    private func TestAxes() {
        using let w = WheelPage(p -> {
            p.MakeInner = () -> Row{
                OverflowX: Overflow.Scroll,
                Children: []Blob{ Container{ Width: Length.Px(500), Height: Length.Px(80), FlexShrink: 0.0 } }
            }
        })
        w.Turn(30.0, 2, px2: 40.0)
        Check.Approx(80.0, w.Inner.ScrollOffset.X, 0.51, "The strip must take horizontal movement")
        Check.Approx(60.0, w.Page.ScrollOffset.Y, 0.51, "The page must take vertical movement of the same notch")
        w.Page.JumpTo(0.0, 0.0)
        w.Host.Pump(2)
        w.Turn(30.0, 2, modifiers: KeyModifiers.Shift)
        Check.Approx(140.0, w.Inner.ScrollOffset.X, 0.51, "Shift must turn the wheel sideways")
        Check.Approx(0.0, w.Page.ScrollOffset.Y, 0.51, "Shift must not move the page")
        w.Turn(30.0)
        Check.Approx(30.0, w.Page.ScrollOffset.Y, 0.51, "The page must scroll again without Shift")

        // An inner area without horizontal range leaves sideways movement alone.
        using let plain = WheelPage()
        plain.Turn(30.0, 2, px2: 40.0)
        plain.Expect(60.0, 0.0, "Sideways movement must not affect the vertical turn")
    }

    private func TestHolderChanges() {
        using let removed = WheelPage()
        removed.Turn(100.0, 3)
        removed.ShowInner = false
        removed.Refresh()
        removed.Turn(20.0)
        Check.Approx(20.0, removed.Page.ScrollOffset.Y, 0.51, "The page must take over from a removed area")

        using let disabled = WheelPage()
        disabled.Turn(100.0, 3)
        disabled.InnerDisabled = true
        disabled.Refresh()
        disabled.Turn(20.0)
        disabled.Expect(200.0, 20.0, "The page must take over from a disabled area")

        using let fits = WheelPage()
        fits.Turn(50.0)
        fits.InnerContent = 80.0
        fits.Refresh()
        fits.Turn(20.0)
        fits.Expect(0.0, 20.0, "The page must take over from an area that no longer scrolls")

        using let shrunk = WheelPage()
        shrunk.Turn(50.0)
        shrunk.InnerContent = 160.0
        shrunk.Refresh()
        shrunk.Turn(50.0, 2)
        shrunk.Expect(60.0, 0.0, "A shorter area must hold the turn at its new end")

        using let small = WheelPage()
        small.Turn(50.0)
        small.InnerHeight = 20.0
        small.Refresh()
        small.Turn(50.0)
        small.Expect(100.0, 0.0, "An area that shrinks away from the pointer must keep the turn")
    }

    private func TestVirtualAndEditor() {
        using let list = WheelPage(p -> {
            p.MakeInner = () -> Virtual.List(20, 20.0, (i int32) -> Container{
                Width: Length.Percent(100), Height: Length.Px(20), Children: []Blob{ Text("Row $i") }
            })
        })
        list.Turn(100.0, 6)
        list.Expect(300.0, 0.0, "A virtual list must keep the turn at its end")
        list.Rest()
        list.Turn(40.0)
        list.Expect(300.0, 40.0, "After a rest the page must scroll past the list")

        let controller = TextEditorController(string.Join("\n", [40]int32))
        using let editor = WheelPage(p -> {
            p.MakeInner = () -> TextEditor{ Controller: controller }
        })
        editor.Turn(400.0, 8)
        Check.True(editor.Inner.ScrollOffset.Y > 100.0, "The editor must scroll")
        Check.Approx(0.0, editor.Page.ScrollOffset.Y, 0.51, "An editor must keep the turn at its end")
    }

    private func TestBoundaries() {
        for modal in []bool{false, true} {
            using let w = WheelPage(p -> { p.ModalPopup = modal })
            w.Turn(50.0)
            w.ShowPopup = true
            w.Refresh()
            w.Turn(60.0)
            Check.Approx(60.0, w.Popup.ScrollOffset.Y, 0.51, "A portal that opens must get the wheel (modal=$modal)")
            w.Turn(60.0, 3)
            w.Rest()
            w.Turn(60.0)
            Check.Approx(100.0, w.Popup.ScrollOffset.Y, 0.51, "The portal must stop at its end (modal=$modal)")
            w.Expect(50.0, 0.0, "The wheel must not cross the portal (modal=$modal)")
        }
    }

    private func TestPrevented() {
        var prevent = true
        var seen = 0
        using let w = WheelPage(p -> {
            p.Wheel = (e WheelEvent) -> {
                seen++
                if prevent { e.PreventDefault() }
            }
        })
        w.Turn(50.0, 2)
        w.Expect(0.0, 0.0, "A prevented notch must not scroll")
        prevent = false
        w.Turn(100.0, 3)
        w.Expect(200.0, 0.0, "The first notch that is not prevented must start the turn")
        prevent = true
        w.Turn(50.0)
        w.Expect(200.0, 0.0, "A prevented notch must not scroll during a turn")
        prevent = false
        w.Turn(-50.0)
        w.Expect(150.0, 0.0, "The turn must continue after a prevented notch")
        Check.Equal(7, seen, "The handler must see every notch")
    }

    private func TestCustomHandler() {
        using let w = WheelPage(p -> {
            p.Wheel = (e WheelEvent) -> {
                p.Inner.ScrollBy(0.0, -e.Delta.Y * 10.0)
                e.PreventDefault()
                e.StopPropagation()
            }
        })
        w.Turn(80.0, 5)
        for _ in 0 ... 4 { let _ = w.Win.UpdateTree(0.016, 0.016) }
        w.Expect(200.0, 0.0, "A handler that scrolls and prevents the default must keep the wheel")
        w.Turn(40.0, y: 200.0)
        w.Expect(200.0, 40.0, "The page must scroll outside that area")
    }

    private func TestOtherScrolling() {
        // Touch follows the finger, so unused movement still passes to the page.
        using let touch = WheelPage()
        let input = touch.Host.Input
        input.PointerPress(7L, PointerDevice.Touch, 60.0, 130.0, PointerButton.Primary, KeyModifiers.None, 1.0F)
        for i in 1 ... 26 {
            input.PointerMove(7L, PointerDevice.Touch, 60.0, 130.0 - float64(i) * 10.0, KeyModifiers.None, 1.0F)
            touch.Host.Pump(1)
        }
        Check.Approx(200.0, touch.Inner.ScrollOffset.Y, 0.51, "Touch must scroll the inner area to its end")
        Check.True(touch.Page.ScrollOffset.Y > 20.0, "Touch must pass unused movement to the page")
        input.PointerCancel(7L, PointerDevice.Touch)

        using let w = WheelPage()
        w.Turn(50.0)
        w.Page.JumpTo(0.0, 30.0)
        w.Host.Pump(2)
        w.Expect(50.0, 30.0, "Programmatic scrolling must work during a turn")
        w.Turn(50.0)
        w.Expect(100.0, 30.0, "The turn must continue after programmatic scrolling")
        w.Turn(100.0, 2)
        w.Host.SetFocused(false)
        w.Turn(20.0)
        w.Expect(200.0, 30.0, "Losing window focus must not end the turn")
        w.Host.SetFocused(true)
        w.Turn(20.0)
        w.Expect(200.0, 30.0, "Getting window focus must not end the turn")
    }

    private func TestRest() {
        using let w = WheelPage()
        w.Turn(100.0, 3)
        w.Rest(350uL)
        w.Turn(20.0)
        w.Expect(200.0, 0.0, "A shorter pause must not end the turn")

        // An app that stalls gets the notches late, but the wheel never rested.
        Thread.Sleep(450)
        w.Turn(20.0)
        w.Expect(200.0, 0.0, "A stalled app must not end the turn")

        // Hosts without event times use the time the notch arrives.
        using let plain = WheelPage()
        let notch = () -> {
            plain.Host.Input.PointerWheel(60.0, 80.0, 0.0, -10.0, KeyModifiers.None, WheelPrecision.Precise)
            plain.Host.Pump(1)
        }
        for _ in 0 ... 3 { notch() }
        plain.Expect(200.0, 0.0, "Notches that follow each other must be one turn")
        Thread.Sleep(450)
        notch()
        plain.Expect(200.0, 100.0, "A rest must end the turn")
    }

    private func TestSmoothNotches() {
        using let w = WheelPage()
        w.Win.Input.SmoothScrolling = true
        for _ in 0 ... 40 {
            w.Host.Input.PointerWheel(60.0, 80.0, 0.0, -1.0, KeyModifiers.None, WheelPrecision.Discrete)
            let _ = w.Win.UpdateTree(0.008, 0.008)
        }
        for _ in 0 ... 120 { let _ = w.Win.UpdateTree(0.008, 0.008) }
        w.Expect(200.0, 0.0, "Mouse notches must stay with the inner area")
    }
}
