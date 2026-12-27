package GooTests

import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import System.Linq

/// Checks that keys, focus, pointers and text commands follow one rule on each element.
internal shared class BehaviorInputRuleSuite {
    internal func Register(runner TestRunner) {
        runner.Add("Input", "KeysClickEveryFocusedElement", () -> TestKeyClicks(), false)
        runner.Add("Input", "TextFieldsKeepTheirKeys", () -> TestFieldKeys(), false)
        runner.Add("Input", "AutoFocusRunsOnce", () -> TestAutoFocus(), false)
        runner.Add("Input", "WindowFocusBringsTheElementFocusBack", () -> TestWindowFocus(), false)
        runner.Add("Input", "AutoFocusMakesAnElementFocusable", () -> TestAutoFocusable(), false)
        runner.Add("Input", "FocusableFalseWorksOnEveryElement", () -> TestNotFocusable(), false)
        runner.Add("Input", "FocusScopeRootsShareOneTabRule", () -> TestScopeTab(), false)
        runner.Add("Input", "EscapeLeavesATextFieldAlone", () -> TestEscape(), false)
        runner.Add("Input", "KeysReportACompositionOfTheHost", () -> TestHostComposition(), false)
        runner.Add("Input", "DisabledChildBlocksOnlyTheClick", () -> TestDisabledChild(), false)
        runner.Add("Input", "DisabledChildLeavesTouchScrolling", () -> TestDisabledTouchScroll(), false)
        runner.Add("Input", "DisabledChildBlocksOnlyTheDoubleTap", () -> TestDisabledGestures(), false)
        runner.Add("Input", "DisabledPortalBlocksThePage", () -> TestDisabledPortal(), false)
        runner.Add("Input", "StopPropagationStopsOnlyItsOwnCallback", () -> TestStopPropagation(), false)
        runner.Add("Input", "PreventDefaultOnThePressTurnsTheDragOff", () -> TestPreventedDrag(), false)
        runner.Add("Input", "DropTargetWithTwoEffectsMoves", () -> TestDropEffect(), false)
        runner.Add("Input", "DragSourceEndAlwaysRuns", () -> TestDragEnd(), false)
        runner.Add("Input", "ControllerUsesTheClipboard", () -> TestControllerClipboard(), false)
        runner.Add("Input", "ControllerFollowsReadOnlyAndOnCommand", () -> TestControllerRules(), false)
        runner.Add("Input", "TextFieldsRejectWhatTheyCannotDo", () -> TestTextFieldErrors(), false)
        runner.Add("Input", "ClosingAsksEveryHandler", () -> TestClosing(), false)
        runner.Add("Input", "AccessibilityActionsFallBackToTheBuiltIn", () -> TestAccessibilityFallback(), false)
        runner.Add("Input", "EscapeAndBackCloseATooltipFirst", () -> TestTooltipKeys(), false)
    }

    private func press(host TestHost, keys ...Key) {
        for key in keys {
            host.Input.KeyPress(key, KeyModifiers.None)
            host.Input.KeyRelease(key)
        }
        host.Pump()
    }

    private func move(host TestHost, over ElementHandle, x float64 = 5, y float64 = 5) {
        host.Input.PointerMove(1L, PointerDevice.Mouse, over.BorderBox.X + x, over.BorderBox.Y + y, KeyModifiers.None, 0.0F)
    }

    private func down(host TestHost, over ElementHandle, x float64 = 5, y float64 = 5) {
        move(host, over, x, y)
        host.Input.PointerPress(1L, PointerDevice.Mouse, over.BorderBox.X + x, over.BorderBox.Y + y,
            PointerButton.Primary, KeyModifiers.None, 1.0F)
    }

    private func up(host TestHost, over ElementHandle, x float64 = 5, y float64 = 5) {
        move(host, over, x, y)
        host.Input.PointerRelease(1L, PointerDevice.Mouse, over.BorderBox.X + x, over.BorderBox.Y + y,
            PointerButton.Primary, KeyModifiers.None, 0.0F)
    }

    private func click(host TestHost, over ElementHandle) {
        down(host, over)
        up(host, over)
    }

    private func TestKeyClicks() {
        let elements = []Element{ Container{ }, Row{ }, Button{ }, Text("text"), Text("selectable"){ .Selectable: true },
            Shape((_ Painter, _ LayoutSize) -> { }) }
        for element in elements {
            var clicks = 0
            let handle = ElementHandle()
            element.Handle = handle
            element.Focusable = true
            element.Width = 60
            element.Height = 20
            element.OnClick = () -> { clicks++ }
            using let host = TestHost()
            host.Mount(LambdaCell(() -> Column(element)))
            Check.True(handle.Focus(), "${element.GetType().Name} takes the focus")
            for key in []Key{ Key.Enter, Key.KeypadEnter, Key.Space, Key.Select, Key.GamepadA } {
                clicks = 0
                press(host, key)
                Check.Equal(1, clicks, "$key on ${element.GetType().Name}")
            }
            clicks = 0
            Check.True(handle.Activate(), "Activate on ${element.GetType().Name}")
            Check.Equal(1, clicks, "Activate on ${element.GetType().Name}")
        }
    }

    private func TestFieldKeys() {
        var clicks = 0
        var submits = 0
        let handle = ElementHandle()
        using let host = TestHost()
        let window = host.Mount(LambdaCell(() -> Column(
            TextEntry{ Handle: handle, OnClick: () -> { clicks++ }, OnSubmit: (_ string) -> { submits++ } }
        )))
        handle.Focus()
        press(host, Key.Enter, Key.Space)
        Check.Equal(0, clicks, "Enter and Space belong to the text field")
        Check.Equal(1, submits, "Enter submits")
        Check.True(handle.Activate(), "Activate clicks a text field")
        Check.Equal(1, clicks, "Activate clicks a text field")
        Check.True(window.Input.EditsText, "The field keeps the focus")
    }

    private func TestAutoFocus() {
        let (auto, other) = (ElementHandle(), ElementHandle())
        var extra = false
        var shown = true
        using let host = TestHost()
        let cell = NavTestCell(() -> {
            let children = List[Blob]{ Button{ Handle: other, Key: "other" } }
            if shown { children.Add(Button{ Handle: auto, AutoFocus: true, Key: "auto" }) }
            if extra { children.Add(Container{ Key: "extra" }) }
            return Column{ Children: children }
        })
        host.Mount(cell)
        Check.True(auto.IsFocused, "AutoFocus takes the focus at mount")
        auto.Blur()
        extra = true
        cell.Refresh()
        host.Pump()
        Check.False(auto.IsFocused, "AutoFocus does not come back when the tree changes")

        shown = false
        cell.Refresh()
        host.Pump()
        other.Focus()
        shown = true
        cell.Refresh()
        host.Pump()
        Check.True(other.IsFocused, "AutoFocus does not take the focus from another element")
        other.Blur()
        extra = false
        cell.Refresh()
        host.Pump()
        Check.False(auto.IsFocused, "AutoFocus does not wait for the focus to become free")

        shown = false
        cell.Refresh()
        host.Pump()
        host.SetFocused(false)
        shown = true
        cell.Refresh()
        host.Pump()
        Check.False(auto.IsFocused, "A window without the focus gives none")
        host.SetFocused(true)
        host.Pump()
        Check.True(auto.IsFocused, "AutoFocus waits for the window")
    }

    private func TestWindowFocus() {
        let (button, field, blank) = (ElementHandle(), ElementHandle(), ElementHandle())
        using let host = TestHost()
        let window = host.Mount(LambdaCell(() -> Column(
            Button{ Handle: button, Width: 60, Height: 20 },
            TextEntry{ Handle: field, DefaultValue: "text", Width: 60, Height: 20 },
            Container{ Handle: blank, Width: 60, Height: 20 }
        )))
        for handle in []ElementHandle{ button, field } {
            handle.Focus()
            window.Input.SetSelection(1, 3)
            host.SetFocused(false)
            host.Pump()
            Check.False(handle.IsFocused, "An inactive window has no focused element")
            host.SetFocused(true)
            host.Pump()
            Check.True(handle.IsFocused, "The focus comes back with the window")
        }
        Check.Equal("ex", window.Input.SelectedText, "The selection comes back with the window")

        host.SetFocused(false)
        host.SetFocused(true)
        click(host, blank)
        host.Pump()
        Check.False(field.IsFocused, "A click next to the elements leaves the focus empty")
    }

    private func TestAutoFocusable() {
        let handle = ElementHandle()
        var keys = 0
        using let host = TestHost()
        host.Mount(LambdaCell(() -> Column(
            Container{ Handle: handle, AutoFocus: true, OnKeyDown: (_ KeyEvent) -> {
                keys++
                return true
            } }
        )))
        press(host, Key.F5)
        Check.Equal(1, keys, "An element with AutoFocus gets keys")

        let off = ElementHandle()
        using let second = TestHost()
        second.Mount(LambdaCell(() -> Column(Container{ Handle: off, AutoFocus: true, Focusable: false })))
        Check.False(off.IsFocused, "Focusable: false beats AutoFocus")
    }

    // Returns the names of the elements that Tab visits.
    private func tabs(elements ...(string, Element)) string {
        let children = List[Blob]()
        for (_, element) in elements {
            element.Handle = ElementHandle()
            element.Width = 40
            element.Height = 20
            children.Add(element)
        }
        using let host = TestHost()
        host.Mount(LambdaCell(() -> Column{ Children: children }))
        let seen = List[string]()
        for _ in 0 ... elements.Length {
            press(host, Key.Tab)
            for (name, element) in elements { if element.Handle!!.IsFocused && !seen.Contains(name) { seen.Add(name) } }
        }
        return String.Join(" ", seen)
    }

    private func TestNotFocusable() {
        let link = TextSpan("link"){ .OnClick: () -> { } }
        Check.Equal("a selectable links b", tabs(("a", Button{ }), ("selectable", Text("text"){ .Selectable: true }),
            ("links", Text(link)), ("b", Button{ })), "Selectable text and links are Tab stops")
        Check.Equal("a b", tabs(("a", Button{ }), ("selectable", Text("text"){ .Selectable: true, .Focusable: false }),
            ("links", Text(link){ .Focusable: false }), ("button", Button{ Focusable: false }), ("b", Button{ })),
            "Focusable: false removes them")

        var clicks = 0
        let (text, links) = (ElementHandle(), ElementHandle())
        using let host = TestHost()
        let window = host.Mount(LambdaCell(() -> Column(
            Text("text"){ .Handle: text, .Selectable: true, .Focusable: false, .Width: 100, .Height: 20 },
            Text(TextSpan("link"){ .OnClick: () -> { clicks++ } }){ .Handle: links, .Focusable: false, .Height: 20 }
        )))
        down(host, text, 0)
        up(host, text, 99)
        Check.Equal("text", window.Input.SelectedText, "The mouse still selects the text")
        click(host, links)
        Check.Equal(1, clicks, "The mouse still clicks the link")
    }

    private func TestScopeTab() {
        for portal in []bool{ false, true } {
            for focusable in []bool{ false, true } {
                let (root, first, second) = (ElementHandle(), ElementHandle(), ElementHandle())
                let options = FocusScopeOptions(modal: false)
                let children = []Blob{ Button{ Handle: first }, Button{ Handle: second } }
                var area Element = Container{ FocusScope: options, Children: children }
                if portal { area = Portal{ FocusScope: options, Children: children } }
                area.Handle = root
                if focusable { area.Focusable = true }
                using let host = TestHost()
                host.Mount(LambdaCell(() -> Column(area)))
                let name = "${area.GetType().Name} with Focusable $focusable"
                Check.True(first.IsFocused, "$name opens on its first Tab stop")
                press(host, Key.Tab, Key.Tab)
                Check.Equal(focusable, root.IsFocused, "$name is a Tab stop")
                Check.Equal(!focusable, first.IsFocused, "$name wraps to its first Tab stop")
            }
        }
    }

    private func TestEscape() {
        for name in []string{ "TextEntry", "read-only TextEntry", "TextEditor", "read-only TextEditor" } {
            let handle = ElementHandle()
            let controller = TextEditorController(TextDocument("old"))
            var escapes = 0
            let readOnly = name.StartsWith("read-only")
            let field Element = if name.EndsWith("Entry") {
                TextEntry{ Handle: handle, DefaultValue: "old", ReadOnly: readOnly }
            } else { TextEditor(controller){ .Handle: handle, .ReadOnly: readOnly } }
            using let host = TestHost()
            let window = host.Mount(LambdaCell(() -> Column{
                OnKeyDown: (e KeyEvent) -> {
                    if e.Key == Key.Escape { escapes++ }
                    return false
                },
                Children: []Blob{ field }
            }))
            handle.Focus()
            window.Input.Execute(TextCommand(TextCommandKind.MoveDocumentEnd))
            host.Input.CommitText("er")
            host.Pump()
            press(host, Key.Escape)
            window.Input.Execute(TextCommand(TextCommandKind.SelectAll))
            Check.Equal(readOnly ? "old" : "older", window.Input.SelectedText, "$name keeps its text")
            Check.True(handle.IsFocused, "$name keeps the focus")
            Check.Equal(1, escapes, "The parent of the $name gets Escape")
            if readOnly { continue }
            host.Input.SetComposition("x", 0, 1)
            host.Pump()
            press(host, Key.Escape)
            Check.Equal(1, escapes, "Escape cancels the composition of the $name first")
        }
    }

    private func TestHostComposition() {
        for field in []Element{
            TextEntry(), TextEditor(TextEditorController()),
            Container{ Focusable: true, Ime: TextIme((_ string) -> { }) }
        } {
            let seen = List[string]()
            field.AutoFocus = true
            using let host = TestHost()
            host.Mount(LambdaCell(() -> Column{
                OnKeyDown: (e KeyEvent) -> {
                    seen.Add("${e.IsComposing}:${e.Is(Key.F5)}")
                    return false
                },
                Children: []Blob{ field }
            }))
            press(host, Key.F5)
            host.Input.SetComposition("x", 1, 0)
            press(host, Key.F5)
            host.Input.CommitText("y")
            press(host, Key.F5)
            host.Input.SetComposition("x", 1, 0)
            host.Input.CancelComposition()
            press(host, Key.F5)
            Check.Equal("False:True True:False False:True False:True", String.Join(" ", seen), field.GetType().Name)
        }
    }

    private func TestDisabledChild() {
        let seen = List[string]()
        let (row, off, free) = (ElementHandle(), ElementHandle(), ElementHandle())
        using let host = TestHost()
        host.Mount(LambdaCell(() -> Column(Row{
            Handle: row, Width: 200, Height: 40, Focusable: true, Cursor: Cursor.Pointer,
            ActiveStyle: Style{ Width: 210 },
            OnClick: () -> { seen.Add("click") },
            OnPointerEnter: (_ PointerEvent) -> { seen.Add("enter") },
            OnPointerLeave: (_ PointerEvent) -> { seen.Add("leave") },
            OnPointerDown: (e PointerEvent) -> { seen.Add("down child=${e.IsFromInteractiveChild}") },
            OnPointerUp: (_ PointerEvent) -> { seen.Add("up") },
            OnWheel: (_ WheelEvent) -> { seen.Add("wheel") },
            DropTarget: DropTarget((_ DragEvent) -> DragEffect.Copy, (e DragEvent) -> { seen.Add("${e.Kind}") }),
            DragSource: DragSource((_ DragStartEvent) -> DragData("row", DragEffect.Copy)),
            Children: []Blob{
                Button{ Handle: off, Disabled: true, OnClick: () -> { seen.Add("wrong") }, Width: 60, Height: 40, Cursor: Cursor.NotAllowed },
                Container{ Handle: free, Width: 60, Height: 40 }
            }
        })))
        let cursor = () -> {
            host.Pump()
            return host.LastCursor
        }
        let expect = (text string) -> {
            Check.Equal(text, String.Join(", ", seen))
            seen.Clear()
        }
        move(host, off)
        expect("enter")
        Check.Equal(Cursor.NotAllowed, cursor(), "The disabled child shows its own cursor")
        down(host, off)
        host.Pump()
        Check.Equal(200.0, row.BorderBox.Width, "The row does not look pressed")
        Check.True(row.IsFocused, "The press focuses the row")
        up(host, off)
        expect("down child=True, up")
        click(host, free)
        expect("down child=False, up, click")
        Check.Equal(Cursor.Pointer, cursor(), "The row shows its own cursor next to the disabled child")
        down(host, free, 1)
        up(host, off, 59)
        expect("down child=False, up, click")
        Check.Equal(Cursor.NotAllowed, cursor(), "The cursor changes back over the disabled child")
        host.Input.PointerWheel(off.BorderBox.X + 5, off.BorderBox.Y + 5, 0.0, 1.0, KeyModifiers.None)
        expect("wheel")
        down(host, off)
        move(host, off, 25)
        move(host, off, 30)
        up(host, off, 30)
        expect("down child=True, Enter, Move, up, Drop")
    }

    private func TestDisabledTouchScroll() {
        for disabled in []bool{ false, true } {
            let (area, child) = (ElementHandle(), ElementHandle())
            using let host = TestHost()
            host.Mount(LambdaCell(() -> Column{
                Handle: area, Height: 100, OverflowY: Overflow.Scroll,
                Children: []Blob{ Button{ Handle: child, Disabled: disabled, Height: 400, FlexShrink: 0 } }
            }))
            let (x, y) = (child.BorderBox.X + 20, 90.0)
            host.Input.PointerPress(7L, PointerDevice.Touch, x, y, PointerButton.Primary, KeyModifiers.None, 1.0F)
            for step in 1 ... 6 {
                host.Input.PointerMove(7L, PointerDevice.Touch, x, y - float64(step) * 10.0, KeyModifiers.None, 1.0F)
                host.Pump()
            }
            Check.True(area.ScrollOffset.Y >= 30.0, "Touch scrolls with Disabled $disabled, offset ${area.ScrollOffset.Y}")
        }
    }

    private func TestDisabledGestures() {
        let seen = List[string]()
        let (off, free) = (ElementHandle(), ElementHandle())
        using let host = TestHost()
        host.Mount(LambdaCell(() -> Column(Row{
            Width: 200, Height: 40,
            Gestures: []GestureRecognizer{ DoubleTapGesture((_ TapGestureEvent) -> { seen.Add("double tap") }),
                PanGesture((e PanGestureEvent) -> { if e.Phase == GesturePhase.Started { seen.Add("pan") } }) },
            Children: []Blob{ Button{ Handle: off, Disabled: true, Width: 60, Height: 40 }, Container{ Handle: free, Width: 60, Height: 40 } }
        })))
        for (child, expected) in [](ElementHandle, string){ (off, "pan"), (free, "double tap, pan") } {
            let (x, y) = (child.BorderBox.X + 5, 20.0)
            for toX in []float64{ x, x, x + 40 } {
                host.Input.PointerPress(7L, PointerDevice.Touch, x, y, PointerButton.Primary, KeyModifiers.None, 1.0F)
                host.Input.PointerMove(7L, PointerDevice.Touch, toX, y, KeyModifiers.None, 1.0F)
                host.Input.PointerRelease(7L, PointerDevice.Touch, toX, y, PointerButton.Primary, KeyModifiers.None, 0.0F)
            }
            Check.Equal(expected, String.Join(", ", seen))
            seen.Clear()
        }
    }

    private func TestDisabledPortal() {
        var hits = 0
        let (page, popup) = (ElementHandle(), ElementHandle())
        using let host = TestHost()
        host.Mount(LambdaCell(() -> Column{
            Handle: page, Width: 200, Height: 200,
            OnPointerDown: (_ PointerEvent) -> { hits++ },
            OnPointerEnter: (_ PointerEvent) -> { hits++ },
            OnWheel: (_ WheelEvent) -> { hits++ },
            DropTarget: DropTarget((_ DragEvent) -> { hits++ return DragEffect.Copy }),
            Children: []Blob{ Portal{ Disabled: true, Children: []Blob{ Button{ Handle: popup, Width: 80, Height: 40 } } } }
        }))
        click(host, popup)
        host.Input.PointerWheel(popup.BorderBox.X + 5, popup.BorderBox.Y + 5, 0.0, 1.0, KeyModifiers.None)
        Check.Equal(0, hits, "A disabled Portal keeps all input from the page")
    }

    private func TestStopPropagation() {
        let seen = List[string]()
        let child = ElementHandle()
        using let host = TestHost()
        host.Mount(LambdaCell(() -> Column(Container{
            Width: 200, Height: 40,
            OnPointerDown: (_ PointerEvent) -> { seen.Add("down") },
            OnPointerMove: (_ PointerEvent) -> { seen.Add("move") },
            OnPointerDrag: (e PointerDragEvent) -> { seen.Add("${e.Phase}") },
            Children: []Blob{ Container{
                Handle: child, Width: 60, Height: 40,
                OnPointerDown: (e PointerEvent) -> { e.StopPropagation() },
                OnPointerMove: (e PointerEvent) -> { e.StopPropagation() }
            } }
        })))
        down(host, child)
        move(host, child, 30)
        up(host, child, 30)
        Check.Equal("Started, Completed", String.Join(", ", seen.Where((s string) -> s != "Changed" && s != "move")),
            "The drag of the parent works")
    }

    private func TestPreventedDrag() {
        var drags = 0
        let child = ElementHandle()
        using let host = TestHost()
        host.Mount(LambdaCell(() -> Column(Container{
            Width: 200, Height: 40, OnPointerDrag: (_ PointerDragEvent) -> { drags++ },
            Children: []Blob{ Container{
                Handle: child, Width: 60, Height: 40, OnPointerDown: (e PointerEvent) -> { e.PreventDefault() } } }
        })))
        down(host, child)
        move(host, child, 30)
        up(host, child, 30)
        Check.Equal(0, drags, "PreventDefault on the press turns the drag off")
    }

    private func TestDropEffect() {
        let both = DragEffect.Copy | DragEffect.Move
        for (allowed, accepted, expected) in [](DragEffect, DragEffect, DragEffect){
            (both, both, DragEffect.Move), (DragEffect.Copy, both, DragEffect.Copy), (both, DragEffect.Copy, DragEffect.Copy),
            (DragEffect.Copy, DragEffect.Move, DragEffect.None)
        } {
            var end DragEffect? = nil
            let (source, target) = (ElementHandle(), ElementHandle())
            using let host = TestHost()
            host.Mount(LambdaCell(() -> Column(
                Container{ Handle: source, Width: 40, Height: 40,
                    DragSource: DragSource((_ DragStartEvent) -> DragData("x", allowed), (e DragEndEvent) -> { end = e.Effect }) },
                Container{ Handle: target, Width: 40, Height: 40, DropTarget: DropTarget((_ DragEvent) -> accepted) }
            )))
            host.Input.BeginDrag(source)
            host.Input.UpdateDrag(target)
            host.Input.DropDrag()
            Check.Equal(expected, end ?? DragEffect.None, "$accepted on a source that allows $allowed")
        }
    }

    private func TestDragEnd() {
        let ends = List[DragEndKind]()
        var shown = true
        let (source, other) = (ElementHandle(), ElementHandle())
        let card = () -> Container{ Handle: source, Width: 40, Height: 40,
            DragSource: DragSource((_ DragStartEvent) -> DragData("x", DragEffect.Copy), (e DragEndEvent) -> { ends.Add(e.Kind) }) }
        let cell = NavTestCell(() -> {
            let children = List[Blob]{ Container{ Handle: other, Width: 40, Height: 40, Key: "other" } }
            if shown { children.Add(Cell.Mount[LambdaCell](() -> LambdaCell(() -> card()))) }
            return Column{ Children: children }
        })
        using let host = TestHost()
        host.Mount(cell)
        down(host, source)
        move(host, source, 30)
        shown = false
        cell.Refresh()
        host.Pump()
        up(host, other)
        host.Pump()
        Check.Equal("Canceled", String.Join(", ", ends), "End runs once after the source and its Cell left the tree")
    }

    private let copy TextCommand = TextCommand(TextCommandKind.Copy)
    private let cut TextCommand = TextCommand(TextCommandKind.Cut)
    private let selectAll TextCommand = TextCommand(TextCommandKind.SelectAll)

    private func TestControllerClipboard() {
        for focused in []bool{ true, false } {
            using let editor = TextEditorController("text")
            editor.Execute(selectAll)
            for command in []TextCommand{ copy, cut, TextCommand.PasteFromClipboard(), TextCommand.PastePlainText() } {
                Check.False(editor.Execute(command), "${command.Kind} needs a mounted editor")
            }
            Check.Equal("text", editor.Document.GetText())

            let handle = ElementHandle()
            using let host = TestHost()
            host.Mount(LambdaCell(() -> TextEditor(editor){ .Handle: handle }))
            if focused { handle.Focus() }
            editor.Execute(selectAll)
            Check.True(editor.Execute(copy))
            Check.Equal("text", host.ClipboardText)
            host.ClipboardFails = true
            Check.False(editor.Execute(cut), "The clipboard failed")
            Check.Equal("text", editor.Document.GetText(), "Cut keeps the text when the clipboard fails")
            host.ClipboardFails = false
            Check.True(editor.Execute(cut))
            Check.Equal("", editor.Document.GetText())
            host.ClipboardText = "new"
            Check.True(editor.Execute(TextCommand.PasteFromClipboard()))
            Check.True(editor.Execute(TextCommand(TextCommandKind.Paste, "er")))
            Check.Equal("newer", editor.Document.GetText())
        }
    }

    private func TestControllerRules() {
        for rich in []bool{ false, true } {
            var readOnly = true
            var handled = false
            let document = TextDocument("text")
            using let editor = TextEditorController(document)
            let layer = rich ? TextPresentationLayer(document) : nil
            let handle = ElementHandle()
            let cell = NavTestCell(() -> TextEditor(editor){
                .Handle: handle, .ReadOnly: readOnly, .RichTextLayer: layer, .OnCommand: (_ TextCommand) -> handled })
            using let host = TestHost()
            let window = host.Mount(cell)
            handle.Focus()
            let runs = []Func[TextCommand, bool]{ (c TextCommand) -> editor.Execute(c), (c TextCommand) -> window.Input.Execute(c) }
            let commands = []TextCommand{ TextCommand.Insert("x"), cut, TextCommand(TextCommandKind.Paste, "x"),
                TextCommand(TextCommandKind.DeleteBackward), copy, selectAll }
            for run in runs {
                run(selectAll)
                for command in commands {
                    Check.Equal(command == copy || command == selectAll, run(command), "${command.Kind} on a read-only editor, rich $rich")
                }
                Check.Equal("text", document.GetText(), "A read-only editor keeps its text")
            }
            readOnly = false
            handled = true
            cell.Refresh()
            host.Pump()
            for run in runs {
                for command in commands { Check.True(run(command), "OnCommand handled ${command.Kind}, rich $rich") }
                Check.Equal("text", document.GetText(), "A handled command changes nothing")
            }
        }
    }

    private func TestTextFieldErrors() {
        let password = TextInputOptions(InputPurpose.Password)
        Check.Throws[ArgumentException](() -> { let _ = TextEditor{ InputOptions: password } })
        Check.True(TextEntry{ InputOptions: password }.InputOptions == password)
        for field in []Element{ TextEntry{ }, TextEditor{ } } {
            Check.Throws[InvalidOperationException](() -> { field.Ime = TextIme((_ string) -> { }) })
            field.Ime = TextIme(nil, (_ TextCompositionEvent) -> { })
        }
        Container{ }.Ime = TextIme((_ string) -> { })
    }

    private func TestClosing() {
        using let host = TestHost()
        let window = host.Mount(LambdaCell(() -> Container{ }))
        var cancel = true
        let heard = List[string]()
        window.Closing += (e WindowClosingEvent) -> {
            heard.Add("ask")
            if cancel { e.Cancel = true }
        }
        let save Action[WindowClosingEvent] = (e WindowClosingEvent) -> heard.Add("save ${e.Cancel}")
        window.Closing += save
        window.RequestClose()
        host.Pump()
        Check.True(window.IsOpen, "One handler cancels")
        window.Closing -= save
        cancel = false
        window.RequestClose()
        host.Pump()
        Check.False(window.IsOpen)
        Check.Equal("ask, save True, ask", string.Join(", ", heard))
    }

    private func TestAccessibilityFallback() {
        var handled = false
        var clicks = 0
        using let host = HeadlessWindowHost(LambdaCell(() -> Button{ OnClick: () -> { clicks++ },
            Accessibility: Accessibility{ Name: "go",
                Actions: []AccessibilityAction{ AccessibilityAction.Activate, AccessibilityAction.Increment },
                OnAction: (_ AccessibilityActionRequest) -> handled } }), 200, 200)
        host.RenderFrame()
        let node = Check.NotNull(host.Find(AccessibilityRole.Button, "go"))
        let act = (action AccessibilityAction) -> host.PerformAccessibilityAction(node.Id, AccessibilityActionRequest(action))
        Check.True(act(AccessibilityAction.Activate), "The built-in action runs when OnAction returns false")
        Check.Equal(1, clicks)
        Check.False(act(AccessibilityAction.Increment), "Increment has no built-in action")
        handled = true
        Check.True(act(AccessibilityAction.Activate))
        Check.Equal(1, clicks, "OnAction handled it")
    }

    private func TestTooltipKeys() {
        for back in []bool{ false, true } {
            using let surface = PopupHostProbe()
            let keys = List[Key]()
            using let host = HeadlessWindowHost(LambdaCell(() -> Container{ AutoFocus: true, OnKeyDown: (e KeyEvent) -> {
                keys.Add(e.Key)
                return false
            } }), 200, 200)
            host.RenderFrame()
            let window = host.Window!!
            window.EmbeddedPopupFactory = (popup Window, _ PopupKind, _ Action[PopupDismissReason]) -> {
                let _ = popup.Attach(surface.Host)
                return surface
            }
            using let tooltip = PopupWindow(window, CounterCell(), PopupKind.Tooltip)
            var reason PopupDismissReason?
            tooltip.Dismissed += (r PopupDismissReason) -> { reason = r }
            Check.True(tooltip.Open(ElementRect(0.0, 0.0, 10.0, 10.0), LayoutSize(50.0, 50.0)))
            let leave = () -> {
                if back { return window.TryNavigateBack() }
                host.Input.KeyPress(Key.Escape, KeyModifiers.None)
                return keys.Count == 0
            }
            Check.True(leave(), "The tooltip takes it, Back $back")
            surface.Host.Pump()
            Check.True(reason == PopupDismissReason.Escape)
            Check.False(leave(), "The next one goes on, Back $back")
        }
    }
}
