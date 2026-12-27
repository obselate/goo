Module Inputs
    ' Records what each element gets.
    Private Function Logged(build As Func(Of Action(Of String), Blob), act As Action(Of HeadlessWindowHost)) As String
        Dim log = New List(Of String)
        Dim host = Show(Function() build(AddressOf log.Add))
        act(host)
        Return String.Join(" ", log)
    End Function

    Private Sub Touch(host As HeadlessWindowHost, id As Long, x As Double, y As Double)
        host.Input.PointerPress(id, PointerDevice.Touch, x, y, PointerButton.Primary, KeyModifiers.None, 1)
    End Sub

    Private Sub TouchMove(host As HeadlessWindowHost, id As Long, x As Double, y As Double)
        host.Input.PointerMove(id, PointerDevice.Touch, x, y, KeyModifiers.None, 1)
    End Sub

    Private Sub TouchEnd(host As HeadlessWindowHost, id As Long, x As Double, y As Double)
        host.Input.PointerRelease(id, PointerDevice.Touch, x, y, PointerButton.Primary, KeyModifiers.None, 0)
    End Sub

    ' Runs touches over a box with one gesture.
    Private Sub WithGesture(gesture As GestureRecognizer, act As Action(Of HeadlessWindowHost))
        Dim host = Show(Function() New Container With {.Width = 200, .Height = 200, .Gestures = {gesture}})
        act(host)
        host.RenderFrame()
    End Sub

    Private Sub Drag(host As HeadlessWindowHost, ParamArray stops As Integer())
        Down(host, 10, 10)
        For Each x In stops
            Move(host, x, 10)
        Next
        Up(host, stops.Last(), 10)
    End Sub

    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("click-order", Function() Logged(
            Function(log) New Container(New Button(Sub() log("click")) With {.Width = 50, .Height = 50, .OnPointerDown = Sub(e) log("down"), .OnPointerUp = Sub(e) log("up")}) With {
                .OnPointerDown = Sub(e) log("parent-down"), .OnPointerUp = Sub(e) log("parent-up"), .OnClick = Sub() log("parent-click")},
            Sub(host) Click(host, 10, 10))),
        ("click-outside-the-press", Function() Logged(
            Function(log) New Button(Sub() log("click")) With {.Width = 50, .Height = 50},
            Sub(host)
                Down(host, 10, 10)
                Move(host, 100, 100)
                Up(host, 100, 100)
                Down(host, 10, 10)
                Up(host, 12, 12)
            End Sub)),
        ("click-with-other-buttons", Function() Logged(
            Function(log) New Button(Sub() log("click")) With {.Width = 50, .Height = 50, .OnPointerDown = Sub(e) log($"{e.Button}/{e.Buttons}")},
            Sub(host)
                For Each button In {PointerButton.Secondary, PointerButton.Middle, PointerButton.Back}
                    Down(host, 10, 10, button:=button)
                    Up(host, 10, 10, button:=button)
                Next
            End Sub)),
        ("click-inside-a-link", Function() Logged(
            Function(log) New Button(Sub() log("outer"), New Button(Sub() log("inner")) With {.Width = 20, .Height = 20}) With {.Width = 50, .Height = 50},
            Sub(host)
                Click(host, 25, 25)
                Click(host, 45, 45)
            End Sub)),
        ("click-under-a-disabled-child", Function() Logged(
            Function(log) New Container(New Button(Sub() log("child")) With {.Disabled = True, .Width = 50, .Height = 50}) With {
                .Width = 100, .Height = 100, .OnClick = Sub() log("click"), .OnPointerDown = Sub(e) log($"down:{e.IsFromInteractiveChild}"), .OnPointerEnter = Sub(e) log("enter")},
            Sub(host) Click(host, 10, 10))),
        ("click-count", Function() Logged(
            Function(log) New Container With {.Width = 200, .Height = 200, .OnPointerDown = Sub(e) log($"{e.ClickCount}")},
            Sub(host)
                Click(host, 10, 10)
                Click(host, 10, 10)
                Click(host, 10, 10)
                Click(host, 100, 100)
            End Sub)),
        ("prevent-the-click", Function() Logged(
            Function(log) New Container(New Button(Sub() log("click")) With {.Width = 50, .Height = 50, .OnPointerUp = Sub(e) e.PreventDefault()}, New Button(Sub() log("click")) With {.Width = 50, .Height = 50, .OnPointerDown = Sub(e) e.PreventDefault()}),
            Sub(host)
                Click(host, 10, 10)
                Click(host, 10, 60)
            End Sub)),
        ("stop-the-press", Function() Logged(
            Function(log)
                Dim stopPress = Sub(e As PointerEvent)
                    log("child")
                    e.StopPropagation()
                End Sub
                Return New Container(New Container With {.Width = 50, .Height = 50, .OnPointerDown = stopPress}) With {
                    .Width = 100, .Height = 100, .OnPointerDown = Sub(e) log("parent"), .OnPointerDrag = Sub(e) log($"drag:{e.Phase}"), .OnClick = Sub() log("click")}
            End Function,
            Sub(host)
                Click(host, 10, 10)
                Drag(host, 30)
            End Sub)),
        ("pointer-positions", Function() Logged(
            Function(log) New Container(New Container With {.Width = 50, .Height = 50, .OnPointerDown = Sub(e) log($"{N(e.Position.X)},{N(e.Position.Y)} {N(e.WindowPosition.X)},{N(e.WindowPosition.Y)} {e.Device} {e.IsPrimary} {N(e.Pressure)}")}) With {.Padding = 20},
            Sub(host) Down(host, 25, 30))),
        ("pointer-in-a-turned-box", Function() Logged(
            Function(log) New Container With {.Width = 100, .Height = 50, .Margin = 50, .Transform = Transform.Rotation(90), .OnPointerDown = Sub(e) log($"{N(e.Position.X)},{N(e.Position.Y)}")},
            Sub(host)
                Down(host, 100, 30)
                Up(host, 100, 30)
                Down(host, 55, 75)
            End Sub)),
        ("pointer-enter-and-leave", Function() Logged(
            Function(log) New Container(New Container With {.Width = 50, .Height = 50, .OnPointerEnter = Sub(e) log("+child"), .OnPointerLeave = Sub(e) log("-child")}) With {
                .Width = 100, .Height = 100, .OnPointerEnter = Sub(e) log("+parent"), .OnPointerLeave = Sub(e) log("-parent"), .OnPointerMove = Sub(e) log("move")},
            Sub(host)
                Move(host, 80, 80)
                Move(host, 10, 10)
                Move(host, 300, 200)
            End Sub)),
        ("pointer-capture", Function() Logged(
            Function(log) New Row(
                New Container With {.Width = 200, .Height = 200, .OnPointerDown = Sub(e) e.Capture(), .OnPointerMove = Sub(e) log($"{N(e.Position.X)}"), .OnPointerUp = Sub(e) log("up")},
                New Container With {.Width = 200, .Height = 200, .OnPointerMove = Sub(e) log("other")}),
            Sub(host)
                Down(host, 10, 10)
                Move(host, 300, 10)
                Up(host, 300, 10)
                Move(host, 310, 10)
            End Sub)),
        ("pointer-cancel", Function() Logged(
            Function(log) New Container With {.Width = 200, .Height = 200, .OnPointerDown = Sub(e) log("down"), .OnPointerCancel = Sub(e) log("cancel"), .OnClick = Sub() log("click")},
            Sub(host)
                Down(host, 10, 10, PointerDevice.Touch)
                host.Input.PointerCancel(1, PointerDevice.Touch)
                host.RenderFrame()
                Up(host, 10, 10, PointerDevice.Touch)
            End Sub)),
        ("pointer-hits-the-round-shape", Function() Logged(
            Function(log) New Container With {.Width = 100, .Height = 100, .BorderRadius = 50, .OnPointerDown = Sub(e) log("hit")},
            Sub(host)
                Down(host, 3, 3)
                Up(host, 3, 3)
                Down(host, 50, 50)
            End Sub)),
        ("pointer-hits-the-top-element", Function() Logged(
            Function(log) New Container(
                New Container With {.Position = PositionType.Absolute, .Width = 50, .Height = 50, .ZIndex = 1, .OnPointerDown = Sub(e) log("top")},
                New Container With {.Position = PositionType.Absolute, .Width = 50, .Height = 50, .OnPointerDown = Sub(e) log("below")}),
            Sub(host) Down(host, 10, 10))),
        ("pointer-outside-the-clip", Function() Logged(
            Function(log) New Container(New Container With {.Width = 100, .Height = 100, .FlexShrink = 0, .OnPointerDown = Sub(e) log("hit")}) With {.Width = 50, .Height = 50, .Overflow = Overflow.Hidden},
            Sub(host)
                Down(host, 70, 10)
                Up(host, 70, 10)
                Down(host, 10, 10)
            End Sub)),
        ("pointer-passes-a-plain-box", Function() Logged(
            Function(log) New Container(
                New Container With {.Position = PositionType.Absolute, .Width = 50, .Height = 50, .OnPointerDown = Sub(e) log("below")},
                New Container With {.Position = PositionType.Absolute, .Width = 50, .Height = 50, .BackgroundColor = Color.Black}),
            Sub(host) Down(host, 10, 10))),
        ("hit-test-self", Function() Logged(
            Function(log) New Container(
                New Container With {.Position = PositionType.Absolute, .Width = 50, .Height = 50, .OnPointerDown = Sub(e) log("below")},
                New Container With {.Position = PositionType.Absolute, .Width = 50, .Height = 50, .HitTestSelf = True}),
            Sub(host) Down(host, 10, 10))),
        ("wheel", Function() Logged(
            Function(log) New Container(New Container With {.Width = 200, .Height = 200, .OnWheel = Sub(e) log($"{Math.Sign(e.Delta.X)},{Math.Sign(e.Delta.Y)} {N(e.Position.X)}")}) With {.OnWheel = Sub(e) log("parent")},
            Sub(host) Wheel(host, 10, 10, 0, -1))),
        ("wheel-prevented", Function()
            Dim box = New ElementHandle()
            Dim host = Show(Function() New Container(New Container With {.Width = 100, .Height = 500, .FlexShrink = 0, .OnWheel = Sub(e) e.PreventDefault()}) With {.Handle = box, .Width = 100, .Height = 100, .OverflowY = Overflow.Scroll})
            Wheel(host, 10, 10, 0, -1)
            Return N(box.ScrollOffset.Y)
        End Function),
        ("drag", Function() Logged(
            Function(log) New Container With {.Width = 200, .Height = 200, .OnPointerDrag = Sub(e) log($"{e.Phase}:{N(e.Translation.X)}:{N(e.Delta.X)}")},
            Sub(host) Drag(host, 11, 30, 40))),
        ("drag-along-one-axis", Function() Logged(
            Function(log) New Container With {.Width = 200, .Height = 200, .PointerDragAxis = LayoutAxis.Horizontal, .PointerDragThreshold = 10, .OnPointerDrag = Sub(e) log($"{e.Phase}")},
            Sub(host)
                Down(host, 10, 10)
                Move(host, 10, 100)
                Move(host, 15, 100)
                Move(host, 30, 100)
                Up(host, 30, 100)
            End Sub)),
        ("drag-prevents-the-click", Function() Logged(
            Function(log) New Container With {.Width = 200, .Height = 200, .OnPointerDrag = Sub(e) Return, .OnClick = Sub() log("click")},
            Sub(host)
                Drag(host, 50)
                Click(host, 10, 10)
            End Sub)),
        ("drag-canceled", Function() Logged(
            Function(log) New Container With {.Width = 200, .Height = 200, .OnPointerDrag = Sub(e) log($"{e.Phase}:{e.Reason}")},
            Sub(host)
                Down(host, 10, 10)
                Move(host, 50, 10)
                host.Input.FocusLost()
                host.RenderFrame()
            End Sub)),
        ("drop", Function() Logged(
            Function(log)
                Dim changed = Sub(e As DragEvent)
                    If e.Kind <> DragEventKind.Move Then log($"{e.Kind}:{N(e.Position.X)}")
                End Sub
                Return New Row(
                    New Container With {.Width = 200, .Height = 200, .DragSource = New DragSource(Function(e) New DragData("item", DragEffect.Copy Or DragEffect.Move), Sub(e) log($"end:{e.Kind}:{e.Effect}"))},
                    New Container With {.Width = 200, .Height = 200, .DropTarget = New DropTarget(Function(e) If(CStr(e.Data.Value) = "item", DragEffect.Copy, DragEffect.None), changed)})
            End Function,
            Sub(host) Drag(host, 100, 250, 260))),
        ("drop-both-effects", Function() Logged(
            Function(log) New Row(
                New Container With {.Width = 200, .Height = 200, .DragSource = New DragSource(Function(e) New DragData("item", DragEffect.Copy Or DragEffect.Move), Sub(e) log($"{e.Effect}"))},
                New Container With {.Width = 200, .Height = 200, .DropTarget = New DropTarget(Function(e) DragEffect.Copy Or DragEffect.Move)}),
            Sub(host) Drag(host, 100, 250))),
        ("drop-refused", Function() Logged(
            Function(log) New Row(
                New Container With {.Width = 200, .Height = 200, .DragSource = New DragSource(Function(e) New DragData("item", DragEffect.Move), Sub(e) log($"end:{e.Kind}"))},
                New Container With {.Width = 200, .Height = 200, .DropTarget = New DropTarget(Function(e) DragEffect.Copy, Sub(e) log("changed"))}),
            Sub(host) Drag(host, 100, 250))),
        ("drop-on-the-parent", Function() Logged(
            Function(log)
                Dim target = Function(stops As Boolean) New Container(New Container With {.Width = 50, .Height = 50, .DropTarget = New DropTarget(Function(e) DragEffect.None, Nothing, stops)}) With {
                    .Width = 100, .Height = 200, .DropTarget = New DropTarget(Function(e) DragEffect.Copy,
                        Sub(e)
                            If e.Kind = DragEventKind.Drop Then log($"parent:{stops}")
                        End Sub)}
                Return New Row(New Container With {.Width = 200, .Height = 200, .DragSource = New DragSource(Function(e) New DragData("item", DragEffect.Copy))}, target(False), target(True))
            End Function,
            Sub(host)
                Drag(host, 100, 210)
                Drag(host, 100, 310)
            End Sub)),
        ("drop-with-the-keyboard", Function()
            Dim source, target As New ElementHandle()
            Dim log = ""
            Dim start = Function(e As DragStartEvent)
                log &= $"start:{e.IsPointer} "
                Return New DragData("item", DragEffect.Copy)
            End Function
            Dim host = Show(Function() New Row(
                New Container With {.Handle = source, .Width = 50, .Height = 50, .DragSource = New DragSource(start, Sub(e) log &= $"end:{e.Kind}")},
                New Container With {.Handle = target, .Width = 50, .Height = 50, .DropTarget = New DropTarget(Function(e) DragEffect.Copy, Sub(e) log &= $"{e.Kind} ")}))
            Dim steps = Join(host.Input.BeginDrag(source), host.Input.UpdateDrag(target), host.Input.DropDrag(), host.Input.CancelDrag())
            Return Join(steps, log)
        End Function),
        ("drop-after-the-source-is-gone", Function()
            Dim log = ""
            Dim visible = New State(Of Boolean)(True)
            Dim make = Function() New Container With {.Width = 200, .Height = 200, .DragSource = New DragSource(Function(e) New DragData("item", DragEffect.Copy), Sub(e) log &= $"{e.Kind}")}
            Dim host = Show(Function() New Container(If(visible.Value, make(), CType(New Text("a"), Blob))))
            Down(host, 10, 10)
            Move(host, 100, 10)
            visible.Value = False
            Frames(host, 2)
            Return log
        End Function),
        ("focus-order", Function()
            Dim all = MakeHandles(4)
            Dim host = Show(Function() New Column(New Button With {.Handle = all(0)}, New Button With {.Handle = all(1), .TabStop = False}, New Button With {.Handle = all(2), .Disabled = True}, New Container With {.Handle = all(3), .Focusable = True}))
            Dim log = ""
            For i = 1 To 3
                Press(host, Key.Tab)
                log &= Array.FindIndex(all, Function(h) h.IsFocused)
            Next
            Press(host, Key.Tab, KeyModifiers.Shift)
            Return Join(log, Array.FindIndex(all, Function(h) h.IsFocused), all(1).Focus(), all(2).Focus())
        End Function),
        ("focus-events", Function()
            Dim a, b As New ElementHandle()
            Return Logged(
                Function(log)
                    Dim focused = Sub(e As FocusEvent)
                        log("+b")
                        e.StopPropagation()
                    End Sub
                    Return New Container(New Button With {.Handle = a, .OnFocus = Sub(e) log("+a"), .OnBlur = Sub(e) log("-a")}, New Button With {.Handle = b, .OnFocus = focused}) With {.OnFocus = Sub(e) log("+parent"), .OnBlur = Sub(e) log("-parent")}
                End Function,
                Sub(host)
                    a.Focus()
                    host.RenderFrame()
                    b.Focus()
                    host.RenderFrame()
                    host.Window.Input.ClearFocus()
                    host.RenderFrame()
                End Sub)
        End Function),
        ("focus-is-visible-after-keys", Function()
            Dim button = New ElementHandle()
            Dim host = Show(Function() New Button With {.Handle = button, .Width = 50, .Height = 50})
            Click(host, 10, 10)
            Dim mouse = Join(button.IsFocused, button.IsFocusVisible)
            host.Window.Input.ClearFocus()
            Press(host, Key.Tab)
            Return Join(mouse, button.IsFocused, button.IsFocusVisible)
        End Function),
        ("autofocus-runs-once", Function()
            Dim box = New ElementHandle()
            Dim page = New Page(Function() New Column(New Button(), New Container With {.Handle = box, .AutoFocus = True}))
            Dim host = Show(page)
            host.RenderFrame()
            Dim first = box.IsFocused
            host.Window.Input.ClearFocus()
            page.Redraw()
            Frames(host, 2)
            Return Join(first, box.IsFocused)
        End Function),
        ("focus-returns-with-the-window", Function()
            Dim button = New ElementHandle()
            Dim host = Show(Function() New Row(New Button(), New Button With {.Handle = button}))
            button.Focus()
            host.RenderFrame()
            host.SetFocused(False)
            host.RenderFrame()
            Dim away = Join(button.IsFocused, host.Window.IsFocused)
            host.SetFocused(True)
            Frames(host, 2)
            Return Join(away, button.IsFocused, host.Window.IsFocused)
        End Function),
        ("focus-by-direction", Function()
            Dim all = MakeHandles(4)
            Dim make = Function(i As Integer) New Button With {.Handle = all(i), .Width = 50, .Height = 50}
            Dim build = Function()
                Dim first = make(0)
                first.FocusNavigation = New FocusNavigation(Nothing, left:=all(3))
                Return New Column(New Row(first, make(1)), New Row(make(2), make(3)))
            End Function
            Dim host = Show(build)
            all(0).Focus()
            host.RenderFrame()
            Dim at = Function()
                host.RenderFrame()
                Return $"{Array.FindIndex(all, Function(h) h.IsFocused)}"
            End Function
            Press(host, Key.Right)
            Dim off = at()
            host.Window.Input.DirectionalFocus = True
            Dim log = ""
            For Each arrow In {Key.Right, Key.Down, Key.Left, Key.Up, Key.Left}
                Press(host, arrow)
                log &= at()
            Next
            Return Join(off, log, host.Window.Input.MoveFocus(FocusDirection.Up), at())
        End Function),
        ("focus-scope", Function()
            Dim outside, first, second As New ElementHandle()
            Dim open = New State(Of Boolean)(False)
            Dim host = Show(Function() New Column(New Button With {.Handle = outside},
                If(open.Value, New Container(New Button With {.Handle = first}, New Button With {.Handle = second}) With {.FocusScope = New FocusScopeOptions(True)}, New Container())))
            outside.Focus()
            host.RenderFrame()
            open.Value = True
            Frames(host, 2)
            Dim log = $"{first.IsFocused}"
            Press(host, Key.Tab)
            Press(host, Key.Tab)
            log &= $" {first.IsFocused} {outside.Focus()}"
            open.Value = False
            Frames(host, 2)
            Return Join(log, outside.IsFocused)
        End Function),
        ("focus-target", Function()
            Dim owner, a, b As New ElementHandle()
            Dim host = Show(Function() New Container(
                New Container With {.Handle = a, .Width = 50, .Height = 50, .FocusStyle = New Style With {.BackgroundColor = Color.Rgb(255, 0, 0)}},
                New Container With {.Handle = b, .Width = 50, .Height = 50, .FocusStyle = New Style With {.BackgroundColor = Color.Rgb(0, 0, 255)}}) With {.Handle = owner, .Focusable = True, .FocusTarget = a, .BackgroundColor = Color.White})
            Press(host, Key.Tab)
            Dim picture = host.Capture()
            Dim before = Join(Pixel(picture, 10, 10), Pixel(picture, 10, 60))
            owner.SetFocusTarget(b)
            host.RenderFrame()
            picture = host.Capture()
            Return Join(before, Pixel(picture, 10, 10), Pixel(picture, 10, 60), owner.IsFocused, b.IsFocused, b.IsFocusVisible)
        End Function),
        ("keys-that-click", Function() String.Join(" ", {Key.Enter, Key.KeypadEnter, Key.Space, Key.Select, Key.GamepadA, Key.A}.Select(
            Function(pressed)
                Dim clicks = 0
                Dim host = Show(Function() New Container With {.AutoFocus = True, .Width = 50, .Height = 50, .OnClick = Sub() clicks += 1})
                host.RenderFrame()
                Press(host, pressed)
                Return $"{pressed}:{clicks}"
            End Function))),
        ("escape-cancels-a-held-key", Function()
            Dim clicks = 0
            Dim host = Show(Function() New Button(Sub() clicks += 1) With {.AutoFocus = True})
            host.RenderFrame()
            host.Input.KeyPress(Key.Space, KeyModifiers.None)
            host.Input.KeyPress(Key.Escape, KeyModifiers.None)
            host.Input.KeyRelease(Key.Escape)
            host.Input.KeyRelease(Key.Space)
            host.RenderFrame()
            Return $"{clicks}"
        End Function),
        ("activate", Function()
            Dim a, b, c As New ElementHandle()
            Dim clicks = 0
            Dim host = Show(Function() New Row(New Container With {.Handle = a, .OnClick = Sub() clicks += 1}, New Button(Sub() clicks += 10) With {.Handle = b, .Disabled = True}, New Container With {.Handle = c}))
            Return Join(a.Activate(), b.Activate(), c.Activate(), clicks)
        End Function),
        ("key-order", Function()
            Dim log = ""
            Dim write = Function(text As String)
                log &= text
                Return False
            End Function
            Dim host = Show(Function() New Container(New Container With {.AutoFocus = True, .OnKeyDown = Function(e) write("child "), .OnKeyUp = Function(e) write("up")}) With {.OnKeyDown = Function(e) write("parent ")})
            AddHandler host.Window.Input.PreviewKeyPressed, Function(pressed, modifiers) write("preview ")
            AddHandler host.Window.Input.KeyPressed, Sub(pressed, modifiers) log &= "window "
            host.RenderFrame()
            Press(host, Key.A)
            Return log
        End Function),
        ("key-is-handled", Function() Logged(
            Function(log)
                Dim write = Function(e As KeyEvent)
                    log($"{e.Key}")
                    Return False
                End Function
                Return New Container(New Container With {.AutoFocus = True, .OnKeyDown = Function(e) e.Key = Key.A}) With {.OnKeyDown = write}
            End Function,
            Sub(host)
                host.RenderFrame()
                Press(host, Key.A)
                Press(host, Key.B)
            End Sub)),
        ("key-modifiers-and-repeat", Function()
            Dim log = New List(Of String)
            Dim write = Function(e As KeyEvent)
                log.Add(Join(e.Is(Key.S, KeyModifiers.Primary), e.Is(Key.S, KeyModifiers.Primary, repeat:=True), e.Repeat))
                Return True
            End Function
            Dim host = Show(Function() New Container With {.AutoFocus = True, .OnKeyDown = write})
            host.RenderFrame()
            host.Input.KeyPress(Key.S, KeyModifiers.Primary)
            Wait(host, Function() log.Count > 1)
            host.Input.KeyRelease(Key.S)
            host.RenderFrame()
            Return Join(log(0), "|", log(1))
        End Function),
        ("key-with-a-platform-code", Function() Logged(
            Function(log)
                Dim write = Function(e As KeyEvent)
                    log($"{e.Key}:{e.PlatformCode}:{e.IsComposing}:{e.TargetEditsText}")
                    Return True
                End Function
                Return New Container With {.AutoFocus = True, .OnKeyDown = write}
            End Function,
            Sub(host)
                host.RenderFrame()
                host.Input.KeyPress(Key.Unknown, KeyModifiers.None, 77)
                host.RenderFrame()
            End Sub)),
        ("input-state", Function()
            Dim host = Show(Function() New TextEntry With {.Width = 100, .Height = 30})
            Dim input = host.Window.Input
            Dim before = Join(input.EditsText, input.PointerPosition Is Nothing)
            Move(host, 10, 10)
            Down(host, 10, 10)
            Dim held = input.PointerButtons
            Up(host, 10, 10)
            host.Input.KeyPress(Key.ShiftLeft, KeyModifiers.Shift)
            host.RenderFrame()
            Return Join(before, input.EditsText, N(input.PointerPosition.Value.X), held, input.PointerButtons, input.Modifiers = KeyModifiers.Shift)
        End Function),
        ("text-input-client", Function() Logged(
            Function(log) New Container With {.AutoFocus = True, .Width = 50, .Height = 20, .Ime = New TextIme(log, Sub(e) log($"compose:{e.Text}:{e.SelectionStart}"), Sub() log("cancel"))},
            Sub(host)
                host.RenderFrame()
                host.Input.SetComposition("ab", 1, 0)
                host.RenderFrame()
                host.Input.CancelComposition()
                host.RenderFrame()
                host.Input.CommitText("x")
                host.RenderFrame()
            End Sub)),
        ("gesture-pan", Function()
            Dim log = ""
            WithGesture(New PanGesture(Sub(e) log &= $"{e.Phase}:{N(e.Translation.X)} "),
                Sub(host)
                    Touch(host, 1, 10, 10)
                    TouchMove(host, 1, 30, 10)
                    TouchMove(host, 1, 50, 10)
                    TouchEnd(host, 1, 50, 10)
                End Sub)
            Return log.TrimEnd()
        End Function),
        ("gesture-pinch", Function()
            Dim log = New List(Of String)
            WithGesture(New TransformGesture(Sub(e) log.Add($"{e.Phase}:{N(e.Scale)}:{N(If(e.RotationRadians, 0))}:{e.Source}")),
                Sub(host)
                    Touch(host, 1, 50, 100)
                    Touch(host, 2, 100, 100)
                    TouchMove(host, 2, 150, 100)
                    TouchMove(host, 2, 50, 200)
                    TouchEnd(host, 2, 50, 200)
                    TouchEnd(host, 1, 50, 100)
                End Sub)
            Return Join(log.First(), log.Last(), log.Any(Function(line) line.Contains(":2:0:")), log.Any(Function(line) line.Contains(":2:1.57:")))
        End Function),
        ("gesture-long-press", Function()
            Dim log = ""
            Dim gesture = New LongPressGesture(Sub(e) log &= $"{e.Phase} ", TimeSpan.FromMilliseconds(30))
            WithGesture(gesture,
                Sub(host)
                    Touch(host, 1, 10, 10)
                    host.RenderFrame()
                    Wait(host, Function() log <> "")
                    TouchEnd(host, 1, 10, 10)
                End Sub)
            Return Join(gesture.Duration.TotalMilliseconds, log.TrimEnd(), New LongPressGesture(Sub(e) Return).Duration.TotalMilliseconds)
        End Function),
        ("gesture-double-tap", Function()
            Dim taps = 0
            WithGesture(New DoubleTapGesture(Sub(e) taps += 1),
                Sub(host)
                    For i = 1 To 2
                        Touch(host, 1, 10, 10)
                        host.RenderFrame()
                        TouchEnd(host, 1, 10, 10)
                        host.RenderFrame()
                    Next
                End Sub)
            Return $"{taps}"
        End Function),
        ("gesture-canceled-by-code", Function()
            Dim log = ""
            Dim box = New ElementHandle()
            Dim gesture = New PanGesture(Sub(e) log &= $"{e.Phase}:{e.Reason} ")
            Dim host = Show(Function() New Container With {.Width = 200, .Height = 200, .Handle = box, .Gestures = {gesture}})
            Touch(host, 1, 10, 10)
            TouchMove(host, 1, 50, 10)
            host.RenderFrame()
            Dim canceled = box.CancelGestures()
            host.RenderFrame()
            Return Join(canceled, log.TrimEnd())
        End Function),
        ("touch-scroll", Function()
            Dim box = New ElementHandle()
            Dim clicks = 0
            Dim host = Show(Function() New Container(New Button(Sub() clicks += 1) With {.Width = 100, .Height = 1000, .FlexShrink = 0}) With {.Handle = box, .Width = 100, .Height = 100, .OverflowY = Overflow.Scroll})
            Touch(host, 1, 50, 90)
            host.RenderFrame()
            For y = 80 To 40 Step -10
                TouchMove(host, 1, 50, y)
                host.RenderFrame()
            Next
            Dim held = box.ScrollOffset.Y
            TouchEnd(host, 1, 50, 40)
            host.RenderFrame()
            Return Join(held > 30 AndAlso held <= 50, clicks)
        End Function),
        ("back-and-forward", Function()
            Dim log = ""
            Dim host = Show(New Page())
            Dim window = host.Window
            Using window.RegisterNavigation(New NavigationHandler With {.OnBack = Sub() log &= "first "})
                Dim second = window.RegisterNavigation(New NavigationHandler(Function() True, Sub() log &= "second ", Function() False, Sub() log &= "forward "))
                Dim can = Join(window.CanNavigateBack, window.CanNavigateForward, window.TryNavigateBack(), window.TryNavigateForward())
                Press(host, Key.BrowserBack)
                second.Dispose()
                Down(host, 10, 10, button:=PointerButton.Back)
                Up(host, 10, 10, button:=PointerButton.Back)
                Return Join(can, log.TrimEnd())
            End Using
        End Function),
        ("cursor-and-selection-by-code", Function()
            Dim words = New ElementHandle()
            Dim host = Show(Function() New Text("one two three") With {.Handle = words, .Selectable = True, .FontFamily = "Test"})
            words.SelectText(4, 7)
            host.RenderFrame()
            Dim some = host.Window.Input.SelectedText
            host.Window.Input.Execute(New TextCommand(TextCommandKind.SelectAll))
            Return Join(some, "|", host.Window.Input.SelectedText, "|", host.Window.Input.Selection.Value.Active.Offset)
        End Function),
        ("selection-across-elements", Function()
            Dim host = Show(Function() New Column(
                New Row(New Text("ab") With {.Selectable = True, .FontFamily = "Test", .Width = 100}, New Text("cd") With {.Selectable = True, .FontFamily = "Test"}), New Text("ef") With {.Selectable = True, .FontFamily = "Test"}))
            Move(host, 1, 5)
            Down(host, 1, 5)
            Move(host, 390, 30)
            Up(host, 390, 30)
            Return host.Window.Input.SelectedText.Replace(vbTab, "<tab>").Replace(vbLf, "<line>")
        End Function)
    }
End Module
