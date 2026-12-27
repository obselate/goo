package GooTests

import Goo
import System
import System.Collections.Generic
import System.IO
import System.Linq

internal sealed class LoginPage : Cell { protected override func Build() Blob -> TextEntry{ AutoFocus: true } }
internal sealed class ProfilePage : Cell { protected override func Build() Blob -> TextEntry{ AutoFocus: true } }
internal sealed class LoginView : View { protected override func Build() Blob -> TextEntry{ AutoFocus: true } }
internal sealed class ProfileView : View { protected override func Build() Blob -> TextEntry{ AutoFocus: true } }

/// Checks who owns an object after it is assigned, and which objects stay the same after a rebuild.
internal shared class BehaviorIdentitySuite {
    private let red Color = Color.Rgb(200, 0, 0)

    internal func Register(runner TestRunner) {
        runner.Add("Identity", "StyleEditsShowUntilBuildReturns", () -> TestSharedStyles(), false)
        runner.Add("Identity", "ThemeEditsShowUntilTheThemeIsUsed", () -> TestSharedThemes(), false)
        runner.Add("Identity", "StylesCannotBeBasedOnThemselves", () -> TestStyleCycles(), false)
        runner.Add("Identity", "CopyConstructorsAreGone", () -> TestCopies(), false)
        runner.Add("Identity", "TextLayersLockTheirStyles", () -> TestLayerStyles(), false)
        runner.Add("Identity", "ChildrenAreReadOnce", () -> TestChildren(), false)
        runner.Add("Identity", "MountedCellsStayForTheirClassAndKey", () -> TestDeclaredCells(), false)
        runner.Add("Identity", "ANewCellGetsNewElements", () -> TestNewElements(), false)
        runner.Add("Identity", "ListRowsAreFoundByTheirKey", () -> TestRowKeys(), false)
        runner.Add("Identity", "RowLookupsRenderEachRowOnce", () -> TestRowLookups(), false)
        runner.Add("Identity", "EmptyKeysAreKeys", () -> TestEmptyKeys(), false)
        runner.Add("Identity", "GesturesSurviveARebuild", () -> TestGestures(), false)
        runner.Add("Identity", "ShaderNamesAreNotFiles", () -> TestShaderNames(), false)
    }

    private func locked(edit Action, name string) {
        let _ = Check.Throws[InvalidOperationException](edit, name)
    }

    private func TestSharedStyles() {
        let shared = Style{ Width: 10 }
        let derived = Style{ BasedOn: shared, Height: 10 }
        let element = Container{ Style: derived }
        shared.Width = 40
        shared.HoverStyle = Style{ Width: 50 }
        derived.Height = 20
        Check.Equal(Length.Px(40), derived.Width.Value)
        Check.Equal(Length.Px(40), element.Width.Value)
        Check.Equal(Length.Px(50), element.HoverStyle!!.Width.Value)
        Check.Equal(shared.HoverStyle, element.HoverStyle)

        let handle = ElementHandle()
        element.Handle = handle
        using let host = TestHost()
        let _ = host.Mount(LambdaCell(() -> Column(element)))
        Check.Equal((40.0, 20.0), (handle.BorderBox.Width, handle.BorderBox.Height))
        locked(() -> { shared.Width = 30 }, "Style.BasedOn")
        locked(() -> { derived.Width = 30 }, "Element.Style")
        locked(() -> { shared.HoverStyle!!.Width = 30 }, "HoverStyle of a base")

        // A mix of two styles belongs to neither of them.
        let mixed = Style{ BasedOn: Style{ HoverStyle: Style{ Width: 10 } }, HoverStyle: Style{ Height: 10 } }
        locked(() -> { mixed.HoverStyle!!.Width = 30 }, "HoverStyle on top of the one of the base")

        let (reset, plain) = (Style(), ElementHandle())
        let button = Button{ Style: Style{ BasedOn: reset }, Handle: plain }
        reset.BasedOn = Style.None
        using let themed = TestHost()
        let _ = themed.Mount(LambdaCell(() -> Theme.Scope(Theme{ Button: Style{ Width: 77 } }, () -> Column(button))))
        Check.True(plain.BorderBox.Width != 77.0, "A base that gets Style.None later")
    }

    private func TestSharedThemes() {
        let shared = Theme()
        let theme = Theme{ BasedOn: shared }
        shared.Button = Style{ Width: 40 }
        shared.SetClass("card", Style{ Width: 50 }).SetColor("accent", red).SetMetric("pad", 7)
        shared.Dark = Theme{ BasedOn: shared, Button: Style{ Height: 30 } }
        shared.Color = red
        Check.Equal(Length.Px(40), theme.Button!!.Width.Value)
        Check.Equal(Length.Px(50), theme.Classes["card"].Width.Value)
        Check.Equal(red, theme.GetColor("accent").Value)
        Check.Equal(7.0, theme.GetMetric("pad").Value)
        Check.Equal(red, theme.Color.Value)
        shared.Classes.Remove("card")
        Check.False(theme.Classes.ContainsKey("card"))

        let handle = ElementHandle()
        using let host = TestHost()
        let window = host.Mount(LambdaCell(() -> Column(Button{ Handle: handle })))
        window.Theme = theme
        window.ThemeMode = ThemeMode.Dark
        host.Pump()
        Check.Equal((40.0, 30.0), (handle.BorderBox.Width, handle.BorderBox.Height))
        locked(() -> { shared.Button = nil }, "Theme.Button")
        locked(() -> { shared.Color = red }, "Theme.Color")
        locked(() -> { shared.SetClass("card", Style()) }, "Theme.SetClass")
        locked(() -> { shared.SetColor("accent", red) }, "Theme.SetColor")
    }

    private func TestStyleCycles() {
        let (style, theme) = (Style(), Theme())
        let (derived, dark) = (Style{ BasedOn: style }, Theme{ BasedOn: theme })
        for (cycle, name) in [](Action, string){
            (() -> { style.BasedOn = style }, "itself"),
            (() -> { style.BasedOn = derived }, "a style based on it"),
            (() -> { theme.BasedOn = dark }, "a theme based on it"),
        } { let _ = Check.Throws[ArgumentException](cycle, name) }
        Check.True(style.BasedOn == nil && theme.BasedOn == nil)
    }

    private func TestCopies() {
        let _ = Check.Throws[NotSupportedException](() -> { let _ = Style(Style()) })
        let _ = Check.Throws[NotSupportedException](() -> { let _ = Theme(Theme()) })
    }

    private func TestLayerStyles() {
        let document = TextDocument("Hello")
        using let layer = TextPresentationLayer(document)
        let part = TextRange(0, 2)
        let cases = [](string, Action[Style]){
            ("SetStyle", style -> layer.SetStyle("a", part, style)),
            ("ReplaceStyles", style -> layer.ReplaceStyles([]TextStyleRange{ TextStyleRange("a", part, style) })),
            ("ApplyTransaction", style -> {
                let _ = layer.ApplyTransaction([]TextChange{ TextChange(TextRange(5, 0), "!") },
                    []TextStyleRange{ TextStyleRange("a", part, style) })
            }),
        }
        for (name, set) in cases {
            let style = Style{ Color: red }
            set(style)
            Check.True(Object.ReferenceEquals(style, layer.GetStyles()[0].Style), name)
            locked(() -> { style.Color = Color.Black }, name)
        }
        let style = Style{ Color: red }
        let fragment = RichTextFragment("Hello", []TextStyleRange{ TextStyleRange("a", part, style) })
        Check.True(Object.ReferenceEquals(style, fragment.Styles[0].Style))
        locked(() -> { style.Color = Color.Black }, "RichTextFragment")
    }

    private func TestChildren() {
        for (name, set) in [](string, Func[IList[Blob], IList[Blob]]){
            ("Container", list -> Container{ Children: list }.Children),
            ("Row", list -> Row{ Children: list }.Children),
            ("Column", list -> Column{ Children: list }.Children),
            ("Button", list -> Button{ Children: list }.Children),
            ("Portal", list -> Portal{ Children: list }.Children),
        } {
            let list = List[Blob]()
            list.Add(Text("a"))
            let children = set(list)
            children.Add(Text("b"))
            Check.Equal(1, list.Count, "$name: the list of the caller")
            list.Clear()
            Check.Equal(2, children.Count, "$name: its own list")
        }
    }

    private func page(name string, log List[string]) Cell {
        log.Add("new")
        if name == "settings" { return SettingsPage(log) }
        return HomePage(log)
    }

    private func mounts(log List[string], build Func[string, Blob]) string {
        let (turn, pages) = (State[int32](0), []string{ "home", "home", "settings", "settings", "home" })
        using let host = TestHost()
        let _ = host.Mount(LambdaCell(() -> Column(build(pages[turn.Value]))))
        for next in 1 ... pages.Length {
            turn.Value = next
            host.Pump()
        }
        return String.Join(" ", log)
    }

    private func TestDeclaredCells() {
        let switched = "new +HomePage new -HomePage +SettingsPage new -SettingsPage +HomePage"
        var log = List[string]()
        Check.Equal(switched, mounts(log, name -> Cell.Mount[Cell](() -> page(name, log), name)))
        log = List[string]()
        Check.Equal(switched, mounts(log, name -> name == "home"
            ? Cell.Mount[LoggedPage](() -> cast[LoggedPage](page(name, log)), "page")
            : Cell.Mount[SettingsPage](() -> cast[SettingsPage](page(name, log)), "page")))
        let error = Check.Throws[InvalidOperationException](
            () -> mounts(log, name -> Cell.Mount[Cell](() -> page(name, log))), "a base class without a key")
        Check.Equal("Cell.Mount factory for Cell created a HomePage: give each class its own key, or mount HomePage by its own type.",
            error.Message)
    }

    private func field() Blob -> TextEntry{ AutoFocus: true }

    private func TestNewElements() {
        let login = () -> Cell.Mount[LoginPage]()
        for (name, before, after) in [](string, Func[Blob], Func[Blob]){
            ("Another Cell", login, () -> Cell.Mount[ProfilePage]()),
            ("Another View", () -> LoginView(), () -> ProfileView()),
            ("A Cell for an element", field, login),
            ("A Cell that returns another Cell", () -> Cell.Mount[LambdaCell](() -> LambdaCell(login)),
                () -> Cell.Mount[ProfilePage]()),
        } {
            for direct in []bool{ false, true } {
                let next = State[bool](false)
                using let host = TestHost()
                let _ = host.Mount(LambdaCell(() -> {
                    let page = next.Value ? after() : before()
                    return direct ? page : Column(page)
                }))
                host.Pump()
                host.Input.CommitText("secret")
                Check.Equal("secret", host.Input.Editor?.Text, name)
                next.Value = true
                host.Pump(2)
                Check.Equal("", host.Input.Editor?.Text, "$name, direct: $direct")
            }
        }
    }

    private func list(handle ElementHandle, row Func[int32, Blob]) Blob {
        let result = Virtual.List(100, 20, row)
        result.Handle = handle
        return result
    }

    private func TestRowKeys() {
        let (first, made, handle) = (State[int32](50), List[string](), ElementHandle())
        using let host = TestHost()
        let _ = host.Mount(LambdaCell(() -> {
            let start = first.Value
            return list(handle, i -> {
                let key = (start + i).ToString()
                return Cell.Mount[LambdaCell](() -> {
                    made.Add(key)
                    return LambdaCell(() -> Container{ })
                }, key)
            })
        }), 200, 100)
        host.Pump(2)
        made.Clear()
        first.Value = 49
        host.Pump(2)
        Check.Equal("49", String.Join(", ", made), "A new first row keeps the state of the other rows")

        for (key, row) in [](string, int32){ ("70", 21), ("120", 71), ("51", 2) } {
            Check.True(handle.ScrollToItem(key))
            host.Pump(4)
            Check.Equal(float64(row) * 20.0, handle.ScrollOffset.Y, "ScrollToItem $key")
            Check.Equal(key, handle.VisibleAnchor.Value.Key)
        }
        Check.True(handle.ScrollOffsetOf("3") == nil, "An index is not a key when the row has a key")
    }

    private func TestRowLookups() {
        for keyed in []bool{ false, true } {
            let (handle, prefix) = (ElementHandle(), keyed ? "row" : "")
            var rendered = 0
            using let host = TestHost()
            let _ = host.Mount(LambdaCell(() -> list(handle, i -> {
                rendered++
                return Container{ Key: keyed ? "row$i" : nil }
            })), 200, 100)
            let count = (look Action) -> {
                rendered = 0
                look()
                return rendered
            }
            Check.Equal(keyed ? 81 : 0, count(() -> { let _ = handle.ScrollOffsetOf("${prefix}80") }), "A known key")
            Check.True(count(() -> {
                Check.True(handle.ScrollOffsetOf("nothing") == nil)
                Check.True(handle.ScrollToItem("nothing"))
                host.Pump(4)
                Check.True(handle.ScrollOffsetOf("nothing") == nil)
            }) <= 100, "An unknown key")
        }
    }

    private func TestEmptyKeys() {
        let handle = ElementHandle()
        using let host = TestHost()
        let _ = host.Mount(LambdaCell(() -> list(handle, i -> Container{ Key: i == 50 ? "" : nil })), 200, 100)
        Check.True(handle.ScrollToItem(""))
        host.Pump(4)
        Check.Equal(1000.0, handle.ScrollOffset.Y)
        let anchor = handle.VisibleAnchor.Value
        Check.Equal("", anchor.Key)
        Check.True(handle.JumpTo(nil, 0) && handle.RestoreAnchor(anchor))
        host.Pump(4)
        Check.Equal(1000.0, handle.ScrollOffset.Y)
        let _ = Check.Throws[ArgumentException](() -> { handle.RestoreAnchor(VirtualScrollAnchor{ }) })
    }

    private func TestGestures() {
        let (seen, area, axis) = (List[string](), ElementHandle(), State[PanAxis](PanAxis.Both))
        let turn = State[int32](0)
        using let host = TestHost()
        let _ = host.Mount(LambdaCell(() -> {
            let built = turn.Value
            return Column(Container{ Handle: area, Width: 200, Height: 200, Gestures: []GestureRecognizer{
                PanGesture((e PanGestureEvent) -> {
                    seen.Add("$built ${e.Phase}")
                    turn.Value = built + 1
                }, axis.Value)
            } })
        }))
        let move = (x float64) -> {
            host.Input.PointerMove(7L, PointerDevice.Touch, x, 20, KeyModifiers.None, 1.0F)
            host.Pump()
        }
        let press = () -> host.Input.PointerPress(7L, PointerDevice.Touch, 20, 20, PointerButton.Primary, KeyModifiers.None, 1.0F)
        press()
        move(40)
        move(50)
        host.Input.PointerRelease(7L, PointerDevice.Touch, 50, 20, PointerButton.Primary, KeyModifiers.None, 0.0F)
        host.Pump()
        Check.Equal("0 Started, 1 Changed, 2 Completed", String.Join(", ", seen))

        seen.Clear()
        press()
        move(40)
        axis.Value = PanAxis.Vertical
        host.Pump()
        move(50)
        Check.Equal("3 Started, 4 Canceled", String.Join(", ", seen), "Another axis is another gesture")
    }

    private func TestShaderNames() {
        let path = Path.GetTempFileName()
        try {
            let error = Check.Throws[FileNotFoundException](() -> { let _ = Shader(path) })
            Check.Contains("Shader.FromFile", error.Message)
        } finally { File.Delete(path) }
    }
}

internal open class LoggedPage(log List[string]) : Cell {
    protected override func Mounted() { log.Add("+" + GetType().Name) }
    protected override func Unmounting() { log.Add("-" + GetType().Name) }
    protected override func Build() Blob -> Container{ }
}

internal class HomePage(log List[string]) : LoggedPage(log) { }
internal class SettingsPage(log List[string]) : LoggedPage(log) { }
