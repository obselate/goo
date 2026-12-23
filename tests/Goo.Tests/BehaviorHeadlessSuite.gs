package GooTests

import Goo
import Goo.Embedding
import System
import System.Threading

internal sealed class HeadlessCell : Cell {
    internal var Clicks int32
    private var name string = ""

    protected override func Build() Blob -> Column{
        Width: Length.Percent(100), Height: Length.Percent(100),
        BackgroundColor: if Clicks == 0 { Color.Rgb(200, 0, 0) } else { Color.Rgb(0, 0, 200) },
        FontFamily: "HeadlessFont",
        Children: []Blob{
            TextEntry{ Value: name, OnChange: (value string) -> { name = value }, Accessibility: Accessibility{ Name: "Name" } },
            Button(() -> { Clicks++ }, Text("Greet")),
            Text("Hello, $name"),
            Button(() -> { }, Text("Same")),
            Button(() -> { }, Text("Same")),
            Container{
                Height: Length.Px(0), Overflow: Overflow.Hidden,
                Children: []Blob{ Button(() -> { Clicks += 100 }, Text("Clipped")) }
            }
        }
    }
}

internal sealed class BrokenCell : Cell {
    protected override func Build() Blob -> throw NotSupportedException("broken")
}

internal shared class BehaviorHeadlessSuite {
    private var fontRegistered bool

    internal func Register(runner TestRunner) {
        runner.Add("Headless", "FindClickTypeAndCapture", () -> TestUse(), false)
        runner.Add("Headless", "ClicksAndPicturesFollowScale", () -> TestScale(), false)
        runner.Add("Headless", "FailedStartReleasesTheWindow", () -> TestFailedStart(), false)
    }

    private func Open(cell Cell, width int32 = 200, height int32 = 160, scale float64 = 1.0) HeadlessWindowHost {
        if !fontRegistered {
            FontSource.FromPath("HeadlessFont", TestPaths.Asset("VendSans-VariableFont_wght.ttf")).Register()
            fontRegistered = true
        }
        return HeadlessWindowHost(cell, width, height, scale)
    }

    private func Corner(capture WindowCapture) (uint8, uint8, uint8) {
        let last = capture.Pixels.Length - 4
        return (capture.Pixels[last], capture.Pixels[last + 1], capture.Pixels[last + 2])
    }

    private func TestUse() {
        let cell = HeadlessCell{}
        using let host = Open(cell)
        Check.Equal((uint8(200), uint8(0), uint8(0)), Corner(host.Capture()), "Before the click")

        host.Click(AccessibilityRole.TextInput, "Name")
        host.TypeText("Ada")
        host.Click(AccessibilityRole.Button, "Greet")
        Check.Equal(1, cell.Clicks)
        Check.NotNull(host.Find(AccessibilityRole.Text, "Hello, Ada"), "Text is found by its content")
        Check.Equal("Ada", Check.NotNull(host.Find(AccessibilityRole.TextInput)).Value)
        Check.Equal((uint8(0), uint8(0), uint8(200)), Corner(host.Capture()), "After the click")

        Check.Null(host.Find(AccessibilityRole.Button, "Missing"))
        let missing = Check.Throws[InvalidOperationException](() -> host.Click(AccessibilityRole.Button, "Missing"))
        Check.Contains("Button 'Greet'", missing.Message)
        Check.Throws[InvalidOperationException](() -> { let _ = host.Find(AccessibilityRole.Button, "Same") })
        Check.Throws[InvalidOperationException](() -> host.Click(AccessibilityRole.Button, "Clipped"))
        Check.Throws[InvalidOperationException](() -> host.TypeText("no field has focus"))
        Check.Equal(1, cell.Clicks)
    }

    private func TestScale() {
        let cell = HeadlessCell{}
        using let host = Open(cell, 300, 300, 1.5)
        Check.NotNull(host.Window).UiScale = 2.0
        host.RenderFrame()
        host.Click(AccessibilityRole.Button, "Greet")
        Check.Equal(1, cell.Clicks, "The click lands on the button under UiScale")

        let capture = host.Capture()
        Check.Equal((450, 450), (capture.Width, capture.Height))
        Check.Throws[ArgumentOutOfRangeException](() -> { let _ = Open(HeadlessCell{}, 0) })
        Check.Throws[ArgumentOutOfRangeException](() -> { let _ = Open(HeadlessCell{}, 10, 10, Double.NaN) })
    }

    private func TestFailedStart() {
        Check.Throws[NotSupportedException](() -> { let _ = Open(BrokenCell{}) })

        // Live windows must share a thread, so a window that stayed open would fail this one.
        var error Exception? = nil
        let thread = Thread(() -> {
            try { using let _ = Open(HeadlessCell{}) } catch (e Exception) { error = e }
        })
        thread.Start()
        thread.Join()
        Check.Null(error)
    }
}
