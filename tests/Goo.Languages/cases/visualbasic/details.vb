Imports System.IO
Imports System.Text

' What events, models and options carry, and calls that no other file makes.
Module Details
    Private ReadOnly Red As Color = Color.Rgb(255, 0, 0), Blue As Color = Color.Rgb(0, 0, 255)
    Private Const Assets As String = "../../../Goo.Tests/Assets"

    Private Function At(point As Point) As String
        Return $"{N(point.X)},{N(point.Y)}"
    End Function

    ' The properties that a change of all properties at once moves when only one is named.
    Private Function Only(name As TransitionProperty) As String
        Dim box = New ElementHandle()
        Dim big = False
        Dim page = New Page(Function() New Container(New Container With {
            .Handle = box, .Position = PositionType.Absolute, .Width = If(big, 200, 100), .Height = If(big, 200, 100), .Left = If(big, 100, 0), .Top = If(big, 100, 0), .Padding = If(big, 40, 0),
            .TransitionDuration = TimeSpan.FromSeconds(1), .TransitionProperties = {name}
        }) With {.Width = 400, .Height = 300})
        Dim host = Show(page)
        big = True
        page.Redraw()
        Frames(host, 30)
        Dim part = Function(value As Double, first As Double, last As Double) If(value = last, "", If(value = first, "?", "~"))
        Return $"{name}:{part(box.BorderBox.X, 0, 100)}x{part(box.BorderBox.Y, 0, 100)}y{part(box.BorderBox.Width, 100, 200)}w{part(box.BorderBox.Height, 100, 200)}h{part(box.ContentBox.X - box.BorderBox.X, 0, 40)}p"
    End Function

    ' The last event of a gesture after its fingers went down and moved.
    Private Function LastEvent(gesture As Func(Of List(Of String), GestureRecognizer), ParamArray moves As (Finger As Long, X As Double)()) As String
        Dim log = New List(Of String)
        Dim one = gesture(log)
        Dim host = Show(Function() New Container(New Container With {.MarginStart = 50, .Width = 200, .Height = 200, .Gestures = {one}}))
        For Each finger In moves.Select(Function(m) m.Finger).Distinct()
            host.Input.PointerPress(finger, PointerDevice.Touch, 100 * finger, 100, PointerButton.Primary, KeyModifiers.None, 1)
            host.RenderFrame()
        Next
        For Each m In moves
            host.Input.PointerMove(m.Finger, PointerDevice.Touch, m.X, 100, KeyModifiers.None, 1)
            host.RenderFrame()
        Next
        Return log.Last()
    End Function

    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("each-cursor-reaches-the-window", Function()
            Dim seen = New List(Of Cursor)
            For Each cursor In [Enum].GetValues(Of Cursor)()
                Using host = Platform.Open(Function() New Container With {.Width = 50, .Height = 50, .Cursor = cursor})
                    host.Input.PointerMove(1, PointerDevice.Mouse, 10, 10, KeyModifiers.None, 0)
                    host.Pump()
                    If host.Pointer = cursor Then seen.Add(cursor)
                End Using
            Next
            Return String.Join(" ", seen)
        End Function),
        ("only-the-named-property-changes-over-time", Function() String.Join(" ", {TransitionProperty.All, TransitionProperty.Left, TransitionProperty.Top, TransitionProperty.Width, TransitionProperty.Height, TransitionProperty.Padding, TransitionProperty.PaddingLeft, TransitionProperty.Opacity}.Select(AddressOf Only))),
        ("each-action-reaches-the-page", Function()
            Dim seen = New List(Of AccessibilityAction)
            Dim all = [Enum].GetValues(Of AccessibilityAction)()
            Dim answer = Function(request As AccessibilityActionRequest)
                seen.Add(request.Action)
                Return True
            End Function
            Dim host = Show(Function() New Container With {.AccessibilityRole = AccessibilityRole.Slider, .Accessibility = New Accessibility With {.Actions = all, .OnAction = answer}})
            Dim node = host.Find(AccessibilityRole.Slider)
            For Each kind In all
                Dim request As AccessibilityActionRequest
                Select Case kind
                    Case AccessibilityAction.SetValue
                        request = AccessibilityActionRequest.SetValue("a")
                    Case AccessibilityAction.SetSelection
                        request = AccessibilityActionRequest.SetSelection(0, 1)
                    Case AccessibilityAction.Scroll
                        request = AccessibilityActionRequest.Scroll(1, 2)
                    Case Else
                        request = New AccessibilityActionRequest(kind)
                End Select
                host.PerformAccessibilityAction(node.Id, request)
            Next
            Return Join(node.Actions.Count, String.Join(" ", seen))
        End Function),
        ("reader-links", Function()
            Dim handle = New ElementHandle()
            Dim one = {handle}
            Dim host = Show(Function() New Column(New Text("a") With {.Handle = handle}, New Container With {.AccessibilityRole = AccessibilityRole.Dialog, .Accessibility = New Accessibility With {.Modal = False, .MultiSelectable = True, .Relationships = New AccessibilityRelationships With {.Controls = one, .Owns = one, .FlowTo = one, .ErrorMessage = one, .ActiveDescendant = handle}}}))
            Dim id = host.Find(AccessibilityRole.Text).Id
            Dim node = host.Find(AccessibilityRole.Dialog)
            Dim links = node.Relationships
            Return Join(links.Controls.Single() = id, links.Owns.Single() = id, links.FlowTo.Single() = id, links.ErrorMessage.Single() = id, links.ActiveDescendant = id, node.Modal, node.MultiSelectable)
        End Function),
        ("accessibility-defaults", Function()
            Dim a = New Accessibility()
            Return Join(a.Role, a.Checked Is Nothing, a.Selected Is Nothing, a.Expanded Is Nothing, a.Required Is Nothing, a.Invalid Is Nothing, a.Busy Is Nothing, a.Level Is Nothing, a.PositionInSet Is Nothing, a.SizeOfSet Is Nothing, a.RowIndex Is Nothing, a.ColumnIndex Is Nothing, a.RowCount Is Nothing, a.ColumnCount Is Nothing, a.Orientation Is Nothing, a.HasPopup Is Nothing, a.Live, a.Atomic Is Nothing, a.Hidden, a.Actions.Count, a.OnAction Is Nothing)
        End Function),
        ("drag-carries", Function()
            Dim log = New List(Of String)
            Dim start = Function(e As DragStartEvent)
                log.Add($"start:{At(e.Position)}:{At(e.WindowPosition)}:{e.Device}:{e.IsPointer}")
                Return New DragData("item", DragEffect.Move)
            End Function
            Dim drop = Sub(e As DragEvent)
                If e.Kind = DragEventKind.Enter OrElse e.Kind = DragEventKind.Drop Then log.Add($"{e.Kind}:{At(e.Position)}:{At(e.WindowPosition)}:{e.AllowedEffects}:{e.Effect}:{e.IsPointer}:{e.Device}:{e.IsPreview}:{e.Data.AllowedEffects}")
            End Sub
            Dim host = Show(Function() New Row(
                New Container With {.Width = 100, .Height = 100, .DragSource = New DragSource(start, Sub(e) log.Add($"end:{e.Kind}:{e.Effect}:{e.SourceRemovalRequired}"))},
                New Container With {.Width = 100, .Height = 100, .DropTarget = New DropTarget(Function(e) e.AllowedEffects, drop, True) With {.Formats = {"text/custom"}}}))
            Down(host, 10, 10)
            Move(host, 50, 10)
            Move(host, 150, 20)
            Move(host, 160, 20)
            Up(host, 160, 20)
            Return String.Join(" ", log)
        End Function),
        ("pointer-drag-carries", Function()
            Dim log = New List(Of String)
            Dim drag = Sub(e As PointerDragEvent)
                log.Add($"{e.Phase}:{At(e.Position)}:{At(e.WindowPosition)}:{e.Device}:{e.PointerId}:{e.IsOverTarget}")
                e.PreventDefault()
                e.StopPropagation()
            End Sub
            Dim host = Show(Function() New Container(New Container With {.MarginStart = 100, .Width = 100, .Height = 100, .OnPointerDrag = drag}) With {.OnPointerDrag = Sub(e) log.Add("parent")})
            Down(host, 110, 10)
            Move(host, 150, 10)
            Move(host, 350, 10)
            Up(host, 350, 10)
            Return String.Join(" ", log)
        End Function),
        ("pointer-carries", Function()
            Dim log = New List(Of String)
            Dim host = Show(Function() New Container With {
                .Width = 100, .Height = 100,
                .OnPointerMove = Sub(e) log.Add($"{At(e.Delta)}:{e.Buttons}:{e.IsPrimary}:{e.Pressure}:{e.Modifiers = KeyModifiers.Shift}"),
                .OnPointerDown = Sub(e)
                    e.Capture()
                    e.ReleaseCapture()
                End Sub
            })
            host.Input.PointerMove(1, PointerDevice.Pen, 10, 10, KeyModifiers.Shift, 0.5F)
            host.Input.PointerMove(1, PointerDevice.Pen, 15, 12, KeyModifiers.Shift, 0.5F)
            host.RenderFrame()
            Down(host, 15, 12)
            Move(host, 300, 12)
            Return String.Join(" ", log)
        End Function),
        ("wheel-carries", Function()
            Dim log = ""
            Dim turn = Sub(e As WheelEvent)
                log &= $"{At(e.Position)} {At(e.WindowPosition)} {At(e.Delta)} {e.Modifiers = KeyModifiers.Ctrl} "
                e.StopPropagation()
            End Sub
            Dim host = Show(Function() New Container(New Container With {.MarginStart = 50, .Width = 100, .Height = 100, .OnWheel = turn}) With {.OnWheel = Sub(e) log &= "parent"})
            host.Input.PointerWheel(60, 10, 0, -2, KeyModifiers.Ctrl)
            host.RenderFrame()
            Return log.TrimEnd()
        End Function),
        ("key-stops-before-the-parent", Function()
            Dim log = ""
            Dim child = Function(e As KeyEvent)
                log &= "child "
                If e.Key = Key.A Then e.StopPropagation()
                If e.Key = Key.B Then e.PreventDefault()
                Return False
            End Function
            Dim parent = Function(e As KeyEvent)
                log &= "parent "
                Return False
            End Function
            Dim host = Show(Function() New Container(New Container With {.Focusable = True, .AutoFocus = True, .OnKeyDown = child}) With {.OnKeyDown = parent})
            host.RenderFrame()
            Press(host, Key.A)
            Press(host, Key.B)
            Press(host, Key.C)
            Return log.TrimEnd()
        End Function),
        ("gestures-carry", Function() Join(
            LastEvent(Function(log) New PanGesture(Sub(e) log.Add($"{e.Phase}:{At(e.Position)}:{At(e.WindowPosition)}:{At(e.Delta)}")), (1, 150), (1, 160)),
            LastEvent(Function(log) New TransformGesture(Sub(e) log.Add($"{e.Phase}:{At(e.Center)}:{At(e.WindowCenter)}:{At(e.Translation)}")), (1, 60), (2, 240)))),
        ("gesture-made-in-build", Function()
            Dim log = New List(Of String)
            Dim host = Show(Function() New Container With {.Width = 200, .Height = 200, .Gestures = {New PanGesture(Sub(e) log.Add($"{e.Phase}:{e.Reason}"))}})
            host.Input.PointerPress(1, PointerDevice.Touch, 10, 10, PointerButton.Primary, KeyModifiers.None, 1)
            For Each x In {60, 100, 140}
                host.Input.PointerMove(1, PointerDevice.Touch, x, 10, KeyModifiers.None, 1)
                host.RenderFrame()
            Next
            host.Input.PointerRelease(1, PointerDevice.Touch, 140, 10, PointerButton.Primary, KeyModifiers.None, 0)
            Return String.Join(" ", log)
        End Function),
        ("event-models", Function()
            Dim back = New BackGestureProgress(0.5, BackSwipeEdge.Left, 1, 2)
            Dim pan = New PanGestureEvent(GesturePhase.Changed, New Point(1, 2), New Point(3, 4), New Point(5, 6), New Point(7, 8), GestureCancelReason.None)
            Dim press = New PressGestureEvent(GesturePhase.Started, New Point(1, 2), New Point(3, 4), GestureCancelReason.FocusLost)
            Dim tap = New TapGestureEvent(New Point(1, 2), New Point(3, 4))
            Dim candidates = New TextCandidateEvent({"a", "b"}, 1, True)
            Dim composition = New TextCompositionEvent("abc", 1, 2)
            Return Join(back.Progress, back.Edge, back.TouchX, back.TouchY, At(pan.Delta), At(pan.Translation), pan.Reason, press.Reason, At(press.WindowPosition), At(tap.Position), At(tap.WindowPosition), candidates.Candidates.Count, candidates.SelectedCandidate, candidates.Horizontal, composition.Text, composition.SelectionStart, composition.SelectionLength)
        End Function),
        ("focus-order-by-hand", Function()
            Dim one, two, three As New ElementHandle()
            Dim host = Show(Function() New Column(New Button With {.Handle = one, .Height = 20, .FocusNavigation = New FocusNavigation(True, down:=three)}, New Button With {.Handle = two, .Height = 20}, New Button With {.Handle = three, .Height = 20, .FocusNavigation = New FocusNavigation(True, up:=one, left:=two, right:=two)}))
            one.Focus()
            host.RenderFrame()
            Dim after = Function(pressed As Key)
                Press(host, pressed)
                Return If(one.IsFocused, "one", If(two.IsFocused, "two", If(three.IsFocused, "three", "none")))
            End Function
            Return Join(after(Key.Down), after(Key.Left), after(Key.Down), after(Key.Up))
        End Function),
        ("focus-scope-by-code", Function()
            Dim outside, box, inside As New ElementHandle()
            Dim host = Show(Function() New Column(New Button With {.Handle = outside, .Height = 20}, New Container(New Button With {.Height = 20}, New Button With {.Handle = inside, .Height = 20}) With {.Handle = box, .Focusable = True}))
            outside.Focus()
            host.RenderFrame()
            Dim scope = box.FocusScope(New FocusScopeOptions(True, True, inside))
            Frames(host, 2)
            Dim log = Join(scope.IsActive, scope.Order > 0, inside.IsFocused)
            scope.Close()
            Frames(host, 2)
            Return Join(log, scope.IsActive, outside.IsFocused)
        End Function),
        ("list-source-sees-the-list", Function()
            Dim log = New List(Of String)
            Dim list = New ElementHandle()
            Dim host = Show(Function() New Virtual(New Watcher(log)) With {.Handle = list, .Width = 100, .Height = 100, .RowGap = 3, .ColumnGap = 4, .FlexDirection = FlexDirection.Column, .FlexWrap = FlexWrap.NoWrap})
            Frames(host, 2)
            Return log.Last()
        End Function),
        ("alignment-in-each-box", Function() String.Join(" ", New Func(Of ElementHandle, Element)() {
            Function(h) New Row(New Container With {.Handle = h, .Width = 10, .Height = 10}) With {.Width = 100, .Height = 50, .JustifyContent = JustifyContent.End, .AlignItems = AlignItems.Center},
            Function(h) New Column(New Container With {.Handle = h, .Width = 10, .Height = 10}) With {.Width = 100, .Height = 50, .JustifyContent = JustifyContent.End, .AlignItems = AlignItems.Center},
            Function(h) New Button(New Container With {.Handle = h, .Width = 10, .Height = 10}) With {.Width = 100, .Height = 50, .JustifyContent = JustifyContent.End, .AlignItems = AlignItems.Center, .FlexDirection = FlexDirection.Row},
            Function(h) New Portal(New Container With {.Handle = h, .Width = 10, .Height = 10}) With {.Position = PositionType.Absolute, .Left = 0, .Top = 0, .Width = 100, .Height = 50, .JustifyContent = JustifyContent.End, .AlignItems = AlignItems.Center, .FlexDirection = FlexDirection.Row}
        }.Select(
            Function(build)
                Dim handle = New ElementHandle()
                Return Boxes(Function() New Container(build(handle)) With {.AlignItems = AlignItems.Start}, handle)
            End Function))),
        ("layout-and-wrap-in-each-box", Function() String.Join(" ", New Func(Of Blob(), Element)() {
            Function(c) New Row(c) With {.Width = 20, .FlexWrap = FlexWrap.Wrap, .RowGap = 5, .ColumnGap = 1}, Function(c) New Button(c) With {.Width = 20, .FlexDirection = FlexDirection.Row, .FlexWrap = FlexWrap.Wrap, .RowGap = 5, .ColumnGap = 1}, Function(c) New Portal(c) With {.Width = 20, .Position = PositionType.Absolute, .FlexDirection = FlexDirection.Row, .FlexWrap = FlexWrap.Wrap, .RowGap = 5, .ColumnGap = 1},
            Function(c) New Row(c) With {.Width = 20, .Layout = New Overlay(LayoutAlign.End)}, Function(c) New Column(c) With {.Width = 20, .Layout = New Overlay(LayoutAlign.End)}, Function(c) New Button(c) With {.Width = 20, .Layout = New Overlay(LayoutAlign.End)}, Function(c) New Portal(c) With {.Width = 20, .Position = PositionType.Absolute, .Layout = New Overlay(LayoutAlign.End)}
        }.Select(
            Function(build)
                Dim handle = New ElementHandle()
                Return Boxes(Function() New Container(build({New Container With {.Width = 15, .Height = 10}, New Container With {.Handle = handle, .Width = 15, .Height = 10}})) With {.AlignItems = AlignItems.Start}, handle)
            End Function))),
        ("scrollbar-values", Function()
            Dim bar = New Scrollbar With {.Visibility = ScrollbarVisibility.Always, .Thickness = 1, .ThumbThickness = 2, .Radius = 3, .Inset = 4, .HitThickness = 5, .MinThumbLength = 6, .ThumbColor = Red, .ThumbHoverColor = Blue, .ThumbActiveColor = Blue, .TrackColor = Red, .TrackHoverColor = Blue, .HideDelay = TimeSpan.FromSeconds(7), .FadeDuration = TimeSpan.FromSeconds(8), .ReserveSpace = True}
            Dim other = New Scrollbar(bar) With {.Thickness = 9}
            Return Join(other.Visibility, other.Thickness, other.ThumbThickness, other.Radius, other.Inset, other.HitThickness, other.MinThumbLength, other.ThumbColor = Red, other.ThumbHoverColor = Blue, other.ThumbActiveColor = Blue, other.TrackColor = Red, other.TrackHoverColor = Blue, other.HideDelay, other.FadeDuration, other.ReserveSpace)
        End Function),
        ("theme-values", Function()
            Dim a, b As New Style()
            Dim dark = New Theme()
            Dim font = FontSource.FromPath("Test", $"{Assets}/VendSans-VariableFont_wght.ttf")
            Dim theme = New Theme With {.Container = a, .Button = b, .Text = a, .TextEntry = b, .TextEditor = a, .Shape = b, .Svg = a, .Image = b, .Virtual = a, .Portal = b, .GpuSurface = a, .Dark = dark, .HighContrast = dark, .Fonts = {font}, .Backdrop = WindowBackdrop.Mica, .BackdropFallbackColor = Red, .ContentUnderTitlebar = True}
            theme.SetClass("x", a)
            Return Join(theme.Container Is a, theme.Button Is b, theme.Text Is a, theme.TextEntry Is b, theme.TextEditor Is a, theme.Shape Is b, theme.Svg Is a, theme.Image Is b, theme.Virtual Is a, theme.Portal Is b, theme.GpuSurface Is a, theme.Dark Is dark, theme.HighContrast Is dark, theme.Fonts.Single().Family, theme.Backdrop, theme.BackdropFallbackColor = Red, theme.ContentUnderTitlebar, theme.Classes("x") Is a, New Theme With {.BasedOn = theme}.BasedOn Is theme)
        End Function),
        ("theme-change-with-an-overlay", Function()
            Dim log = New List(Of String)
            Dim host = Show(Function() New Container With {.Flex = 1})
            Dim window = host.Window
            window.Theme = New Theme With {.Container = New Style With {.BackgroundColor = Color.Black}}
            host.RenderFrame()
            window.SetTheme(New Theme With {.Container = New Style With {.BackgroundColor = Color.White}}, Motion.Tween(TimeSpan.FromSeconds(1)),
                Function(frame)
                    log.Add($"{frame.Progress < 1}:{N(frame.Size.Width)}:{frame.Outgoing.Width}")
                    Return New Image(frame.Outgoing) With {.Width = 200, .Height = 300}
                End Function)
            Frames(host, 90)
            Return Join(log.Count > 0, log.FirstOrDefault(), Pixel(host.Capture(), 5, 5))
        End Function),
        ("picture-files", Function()
            Dim size = Function(source As ImageSource) $"{source.Width}x{source.Height}"
            Dim files = {"local-rgba.png", "local-rgb.jpg", "local-cmyk.jpg", "local-lossy.webp", "local-lossless-alpha.webp", "local-transparent.gif", "local-animated.gif", "local-animated.webp"}
            Dim saved = New MemoryStream()
            Fill(Red, 3, 2).SavePng(saved)
            saved.Position = 0
            Dim pixels(3) As Byte
            Call New ImageSource(1, 1, {128, 0, 0, 128}).CopyStraightPixels(pixels)
            Using stream = File.OpenRead($"{Assets}/local-rgba.png")
                Return Join(String.Join(" ", files.Select(Function(name) size(ImageSource.FromFile($"{Assets}/{name}")))), size(ImageSource.FromStream(stream)), size(ImageSource.TryDecode(saved)), String.Join(",", pixels), ImageSource.None.Width)
            End Using
        End Function),
        ("picture-options", Function()
            Dim options = New ImageDecodeOptions(1, 2, 3, False, True)
            Dim small = ImageDecodeOptions.Thumbnail(4, 5)
            Dim full = ImageDecodeOptions.Default
            Dim problem = ""
            Try
                ImageSource.FromBytes(Fill(Red, 20, 10).EncodePng(), New ImageDecodeOptions With {.MaxPixelsPerSide = 5})
            Catch limit As ImageLimitException
                problem = $"{limit.Width}x{limit.Height}"
            End Try
            Return Join(options.MaxEncodedBytes, options.MaxPixelsPerSide, options.MaxDecodedBytes, options.ColorManaged, options.StrictColorProfile, small.TargetWidth, small.TargetHeight, full.MaxPixelsPerSide, full.MaxDecodedBytes, full.ColorManaged, problem)
        End Function),
        ("picture-element-values", Function()
            Dim a As Blob = New Container(), b As Blob = New Container()
            Dim failed As Action(Of Exception) = Sub(problem) Return
            Dim source = Fill(Red)
            Dim e = New Image(source, ContentFit.Cover) With {.Placeholder = a, .Fallback = b, .OnLoadFailed = failed, .KeepPreviousWhilePending = True, .PixelsPerUnit = 2}
            Dim svg = New Svg(SvgSource.Parse(<svg viewBox="1 2 3 4"/>.ToString()), ContentFit.Fill) With {.Playing = False}
            Return Join(e.Source Is source, e.Fit, e.Placeholder Is a, e.Fallback Is b, e.OnLoadFailed = failed, e.KeepPreviousWhilePending, e.PixelsPerUnit, svg.Fit, svg.Playing, svg.Source.ViewBoxX, svg.Source.ViewBoxY, svg.Source.ViewBoxWidth, svg.Source.ViewBoxHeight)
        End Function),
        ("svg-from-a-stream", Function() Join(SvgSource.Load(New MemoryStream(Encoding.UTF8.GetBytes("<svg viewBox=""0 0 7 8""/>"))).ViewBoxHeight, ErrorOf(Sub() SvgSource.Load("missing.svg")))),
        ("field-values", Function()
            Dim change As Action(Of String) = Sub(value) Return
            Dim submit As Action(Of String) = Sub(value) Return
            Dim options = New TextInputOptions(InputPurpose.Email, EnterAction.Send)
            Dim e = New TextEntry("v", change) With {.DefaultValue = Nothing, .Placeholder = "p", .ReadOnly = True, .Password = True, .InputOptions = options, .OnSubmit = submit, .SelectionColor = Red, .CaretColor = Red, .PlaceholderColor = Red}
            Dim other = New TextEntry With {.DefaultValue = "d"}
            Return Join(e.Value, e.OnChange = change, e.Placeholder, e.ReadOnly, e.Password, e.InputOptions.Value.Purpose, e.InputOptions.Value.EnterAction, e.OnSubmit = submit, e.SelectionColor = Red, e.CaretColor = Red, e.PlaceholderColor = Red, other.DefaultValue, other.Value Is Nothing)
        End Function),
        ("text-models", Function()
            Dim click As Action = Sub() Return
            Dim style = New Style()
            Dim span = New TextSpan("a", style, click)
            Dim range = New TextStyleRange("k", 1, 2, style)
            Dim command = New TextCommand(TextCommandKind.MoveLeft, "t", True, New TextPosition(3, TextAffinity.Upstream))
            Dim composition = New TextComposition(New TextRange(1, 2), "ab", 1, 0)
            Dim ime = New TextIme(Sub(e) Return, Sub(e) Return, Sub() Return, Sub(e) Return)
            Dim plain As TextSpan = "b"
            Return Join(span.Text, span.Style Is style, span.OnClick = click, span.OnClickAsync Is Nothing, plain.Text, range.Key, range.Range.Start, range.Range.Length, range.Style Is style, command.Kind, command.Text, command.ExtendSelection, command.Position.Value.Offset, command.Position.Value.Affinity, composition.Range.Length, composition.Text, composition.SelectionStart, composition.SelectionLength, New Object() {ime.OnInput, ime.OnComposition, ime.OnCompositionCancel, ime.OnCandidates}.All(Function(o) o IsNot Nothing))
        End Function),
        ("snapshot-lines", Function()
            Dim words = New TextDocument($"one{vbLf}two{vbCrLf}three").Snapshot()
            Return Join(words.LineCount, words.GetLineText(2), words.GetLineRange(1).Start, words.GetLineIndex(5), words.GetText(New TextRange(4, 3)), words.Length)
        End Function),
        ("editor-command-from-the-system", Function()
            Dim log = ""
            Dim editor = New TextEditorController("ab")
            Dim host = Show(Function() New TextEditor(editor) With {.AutoFocus = True, .Height = 50})
            host.RenderFrame()
            editor.Selection = New TextSelection(New TextPosition(1), New TextPosition(1))
            Dim input = host.Input
            AddHandler input.EditorChanged, Sub(snapshot) Return
            input.SetComposition("xy", 1, 0)
            host.RenderFrame()
            log &= $"{editor.Composition?.Text} "
            input.FinishComposition()
            host.RenderFrame()
            log &= $"{editor.Document.GetText()} "
            input.DeleteSurroundingText(1, 1)
            host.RenderFrame()
            log &= $"{editor.Document.GetText()} "
            input.SetCompositionRange(0, 1)
            host.RenderFrame()
            log &= $"{editor.Composition?.Range.Length} "
            input.CancelComposition()
            host.RenderFrame()
            Dim now = input.Editor.Value
            Return Join(log & now.Text, now.IsMultiline, now.IsReadOnly, now.IsPassword, now.CaretArea.Height > 0, PlatformInput.For(host.Window) Is input)
        End Function),
        ("layer-changes-text-and-styles", Function()
            Dim document = New TextDocument("one two")
            Dim layer = New TextPresentationLayer(document)
            Dim change = layer.ApplyTransaction({New TextChange(New TextRange(0, 3), "three")}, {New TextStyleRange(New TextRange(0, 5), New Style With {.Color = Red}, "a")})
            Return Join(document.GetText(), change.Changes.Count, change.AfterVersion > change.BeforeVersion, layer.GetStyles().Single().Range.Length)
        End Function),
        ("own-value-to-animate", Function()
            Dim both = MotionVelocity.Components(1, 2) + MotionVelocity.Components(3, 4)
            Dim converter = New MotionConverter(Of Point)(2,
                Sub(point, parts)
                    parts(0) = point.X
                    parts(1) = point.Y
                End Sub, Function(parts) New Point(parts(0), parts(1)))
            Dim numbers(1) As Double
            converter.Read(New Point(5, 6), numbers)
            Return Join(both.Count, both(0), both(1), MotionVelocity.Uniform(7).Value, converter.Dimensions, numbers(1), At(converter.Write({8.0, 9.0})))
        End Function),
        ("motion-defaults", Function()
            Dim page = New Page()
            Dim host = Show(page)
            Dim old = Motion.Default
            Try
                Motion.Default = Motion.Tween(TimeSpan.FromSeconds(1))
                Dim anim = page.Move(0.0)
                anim.To(100)
                Frames(host, 31)
                Dim half = anim.Value > 40 AndAlso anim.Value < 60
                anim.To(0, MotionVelocity.Uniform(0))
                anim.Play(10, 20)
                Frames(host, 90)
                Return Join(Motion.TimeScale, half, anim.Value)
            Finally
                Motion.Default = old
            End Try
        End Function),
        ("layout-change-values", Function()
            Dim tween = Motion.Tween(TimeSpan.FromSeconds(2))
            Dim one = New LayoutTransition(TimeSpan.FromSeconds(1), Easing.EaseIn)
            Return Join(one.Duration, one.Easing, one.SimulationFactory Is Nothing, New LayoutTransition(tween).SimulationFactory = tween)
        End Function),
        ("message-box-and-notification-models", Function()
            Dim button = New MessageBoxButton(3, "Save", True, False)
            Dim box = New MessageBoxOptions With {.Title = "t", .Message = "m", .Icon = MessageBoxIcon.Warning, .Buttons = {button}}
            Dim note = New Notification("id", "title", "body", "data", True)
            Dim options = New NotificationOptions("scheme", "channel", "name", "icon")
            Dim tray = New TrayOptions(Fill(Red), "tip", {New MenuItem("a", "A")})
            Dim file = New FileDialogOptions("title", "/tmp", True, {New FileDialogFilter("Text", "txt")}, "name")
            Return Join(box.Title, box.Message, box.Icon, box.Buttons(0).Id, box.Buttons(0).Text, box.Buttons(0).Default, box.Buttons(0).Cancel, note.Id, note.Title, note.Body, note.Payload, note.Silent, options.ActivationScheme, options.ChannelId, options.ChannelName, options.SmallIconResource, tray.Icons.Count, tray.Tooltip, tray.Menu.Count, file.Title, file.InitialPath, file.Multiple, file.Filters(0).Name, file.SuggestedName)
        End Function),
        ("activation-model", Function()
            Dim a = New ApplicationActivation With {.Kind = ApplicationActivationKind.OpenUri, .IsInitial = True, .Target = New Uri("app:page"), .Arguments = {"a"}, .Documents = {New Uri("file:///a")}, .WorkingDirectory = "/", .NotificationId = "n", .ActionId = "x", .Payload = "p"}
            Return Join(a.Kind, a.IsInitial, a.Target, a.Arguments.Count, a.Documents.Count, a.WorkingDirectory, a.NotificationId, a.ActionId, a.Payload)
        End Function),
        ("window-numbers", Function()
            Dim m = Show(New Page(), 200, 100, 2).Window.Metrics
            Return Join(m.NativeWidth, m.NativeHeight, m.FramebufferWidth, m.FramebufferHeight, m.DisplayScaleX, m.DisplayScaleY, m.UiScale)
        End Function),
        ("window-place-model", Function()
            Dim p = New WindowPlacement With {.Fields = WindowPlacementFields.Position Or WindowPlacementFields.NormalSize, .NormalBounds = New ElementRect(1, 2, 3, 4), .State = WindowState.Maximized, .DisplayName = "d", .DisplayBounds = New ElementRect(0, 0, 5, 6), .DisplayScale = 2}
            Return Join(p.Fields, p.NormalBounds.Width, p.State, p.DisplayName, p.DisplayBounds.Height, p.DisplayScale)
        End Function),
        ("window-picture", Function()
            Dim host = Show(Function() New Container With {.Flex = 1, .BackgroundColor = Red}, 20, 10)
            Dim work = host.Window.CaptureAsync()
            Wait(host, Function() work.IsCompleted)
            Dim saved = New MemoryStream()
            work.Result.SavePng(saved)
            Return Join(work.Result.Width, work.Result.Height, Pixel(work.Result, 5, 5), saved.Length > 50)
        End Function),
        ("offscreen-options", Function()
            Dim o = New OffscreenRenderOptions(New LayoutSize(20, 10), 2) With {.Background = Red, .MaxBytes = 5000, .Settle = True}
            Dim p = OffscreenRenderOptions.FromPixels(30, 40)
            Return Join(N(o.Size.Width), o.PixelWidth, o.PixelHeight, o.Background = Red, o.MaxBytes, o.Settle, p.PixelWidth, p.PixelHeight)
        End Function),
        ("input-options-of-the-window", Function()
            Dim host = Show(Function() New TextEntry With {.AutoFocus = True, .DefaultValue = "one two"})
            host.RenderFrame()
            Dim input = host.Window.Input
            input.SmoothScrolling = False
            input.WheelScrollScale = 2
            input.DragStartDistance = 9
            input.SetSelection(4, 7)
            Dim selected = input.SelectedText
            input.SetSelection(New TextSelection(New TextPosition(0), New TextPosition(3)))
            Return Join(input.SmoothScrolling, input.WheelScrollScale, input.DragStartDistance, input.DirectionalFocus, selected, input.SelectedText)
        End Function),
        ("back-with-progress", Function()
            Dim window = Show(New Page()).Window
            Dim log = ""
            Dim handler = New NavigationHandler With {.CanGoBack = Function() True, .OnBack = Sub() log &= "back ", .CanGoForward = Function() False, .OnForward = Sub() log &= "forward ", .OnBackProgress = Sub(progress) Return, .OnBackCancelled = Sub() Return}
            Dim went As String
            Using window.RegisterNavigation(handler)
                went = Join(window.CanNavigateBack, window.CanNavigateForward, window.TryNavigateBack(), window.TryNavigateForward())
            End Using
            Return Join(log & went, window.CanNavigateBack)
        End Function),
        ("callbacks-with-values", Function()
            Dim log = ""
            Dim page = New Caller()
            Show(page)
            page.One(Sub(value) log &= value, "a")
            page.Two(Sub(x, y) log &= $"{x}{y}", "b", 1)
            page.Later(
                Function()
                    log &= "c"
                    Return Task.CompletedTask
                End Function)
            page.Later(
                Function(value)
                    log &= value
                    Return Task.CompletedTask
                End Function, "d")
            Return log
        End Function),
        ("own-rule-for-a-rebuild", Function()
            Dim value = 1
            Dim page = New Page(Function() Cell.Mount(Of Integer, Even)(value))
            Dim host = Show(page)
            Dim log = Shown(host)
            For Each number In {3, 4}
                value = number
                page.Redraw()
                host.RenderFrame()
                log &= $" {Shown(host)}"
            Next
            Return log
        End Function),
        ("context-of-a-given-window", Function()
            Dim context = New Context(Of String)("none")
            Dim host = Show(Function() New Text(context.ReadOrDefault()))
            Dim window = host.Window
            Dim before = Join(context.ReadOrDefault(window), context.HasValue(window))
            context.Set(window, "set")
            host.RenderFrame()
            Return Join(before, context.Read(window), Shown(host), context.Clear(window), context.HasValue(window))
        End Function),
        ("draw-many-at-once", Function() Colors(Function() New Shape(
            Sub(p, size)
                p.FillRects({New ElementRect(0, 0, 10, 10), New ElementRect(20, 0, 10, 10)}, Red)
                p.FillCircles({New Point(45, 5), New Point(65, 5)}, 5, Blue)
                p.Fill = Red
                p.Capsule(New ElementRect(80, 0, 20, 10))
                p.FillRule = FillRule.EvenOdd
            End Sub) With {.Width = 100, .Height = 100}, 5, 5, 15, 5, 25, 5, 45, 5, 65, 5, 90, 5, 81, 1)),
        ("mounts-with-a-key", Function()
            Named.Count = 0
            Show(Function() New Column(Cell.Mount(Of Named)("a"), Cell.Mount(Function() New Named(), "b")))
            Return $"{Named.Count}"
        End Function),
        ("handle-to-the-end-sideways", Function()
            Dim box = New ElementHandle()
            Dim host = Show(Function() New Container(New Container With {.Width = 500, .Height = 10, .FlexShrink = 0}) With {.Handle = box, .Width = 100, .Height = 50, .OverflowX = Overflow.Scroll, .AlignItems = AlignItems.Start})
            Dim before = box.IsAtEndX
            box.JumpTo(400)
            host.RenderFrame()
            Return Join(before, box.IsAtEndX, box.IsScrollSettling, N(box.ScrollOffset.X))
        End Function)
    }
End Module

NotInheritable Class Watcher
    Implements VirtualSource

    Private ReadOnly log As List(Of String)

    Sub New(log As List(Of String))
        Me.log = log
    End Sub

    Public Function State(current As VirtualState) As VirtualState Implements VirtualSource.State
        Return If(current, New Rows(log))
    End Function

    Private NotInheritable Class Rows
        Inherits VirtualState

        Private ReadOnly log As List(Of String)

        Sub New(log As List(Of String))
            Me.log = log
        End Sub

        Public Overrides Function NeedsRealize(viewport As VirtualViewport) As Boolean
            Return log.Count < 3
        End Function

        Public Overrides Sub Realize(viewport As VirtualViewport, output As VirtualOutput)
            log.Add(Join(viewport.Size.Width, viewport.Size.Height, viewport.PixelScale, viewport.ScrollOffset.Y, viewport.RowGap, viewport.ColumnGap, viewport.Direction, viewport.Wrap, viewport.ChildCount, viewport.FocusedChild, viewport.VisibleAnchor Is Nothing))
            output.ContentSize = New LayoutSize(100, 50)
            output.ItemCount = 1
            output.Add(New VirtualItem("row", 0, 0, 0, New Text("row"), 100, 50))
        End Sub

        Public Overrides Function OffsetOf(viewport As VirtualViewport, key As String) As Point?
            Return Nothing
        End Function

        Public Overrides Function BoundsOf(viewport As VirtualViewport, key As String) As ElementRect?
            Return Nothing
        End Function
    End Class
End Class

NotInheritable Class Caller
    Inherits Cell

    Protected Overrides Function Build() As Blob
        Return New Container()
    End Function

    Public Sub One(action As Action(Of String), value As String)
        Dispatch(action, value)
    End Sub

    Public Sub Two(action As Action(Of String, Integer), first As String, second As Integer)
        Dispatch(action, first, second)
    End Sub

    Public Sub Later(action As Func(Of Task))
        DispatchAsync(action)
    End Sub

    Public Sub Later(action As Func(Of String, Task), value As String)
        DispatchAsync(action, value)
    End Sub
End Class

' Builds again only for an even number.
NotInheritable Class Even
    Inherits Cell(Of Integer)

    Protected Overrides Function ShouldRebuild(previous As Integer, [next] As Integer) As Boolean
        Return [next] Mod 2 = 0
    End Function

    Protected Overrides Function Build() As Blob
        Return New Text($"{Props}")
    End Function
End Class

NotInheritable Class Named
    Inherits Cell

    Public Shared Count As Integer

    Protected Overrides Sub Mounted()
        Count += 1
    End Sub

    Protected Overrides Function Build() As Blob
        Return New Container()
    End Function
End Class
