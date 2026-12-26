// What events, models and options carry, and calls that no other file makes.
module Details

open System
open System.Collections.Generic
open System.IO
open System.Text
open System.Threading.Tasks
open Goo
open Goo.Embedding
open type Kit

type Rows(log: List<string>) =
    inherit VirtualState()
    override _.NeedsRealize _ = log.Count < 3

    override _.Realize(viewport, output) =
        log.Add(Join(viewport.Size.Width, viewport.Size.Height, viewport.PixelScale, viewport.ScrollOffset.Y, viewport.RowGap, viewport.ColumnGap, viewport.Direction, viewport.Wrap, viewport.ChildCount, viewport.FocusedChild, not viewport.VisibleAnchor.HasValue))
        output.ContentSize <- LayoutSize(100, 50)
        output.ItemCount <- 1
        output.Add(VirtualItem("row", 0, 0, 0, Text "row", 100, 50))

    override _.OffsetOf(_, _) = Nullable()
    override _.BoundsOf(_, _) = Nullable()

type Watcher(log: List<string>) =
    interface VirtualSource with
        member _.State current = if isNull current then new Rows(log) else current

type Caller() =
    inherit Cell()
    override _.Build() = Container()
    member this.One(action: Action<string>, value: string) = this.Dispatch(action, value)
    member this.Two(action: Action<string, int>, first: string, second: int) = this.Dispatch(action, first, second)
    member this.Later(action: Func<Task>) = this.DispatchAsync action
    member this.Later(action: Func<string, Task>, value: string) = this.DispatchAsync(action, value)

// Builds again only for an even number.
type Even() =
    inherit Cell<int>()
    override _.ShouldRebuild(_, next) = next % 2 = 0
    override this.Build() = Text $"{this.Props}"

type Named() =
    inherit Cell()
    static member val Count = 0 with get, set
    override _.Mounted() = Named.Count <- Named.Count + 1
    override _.Build() = Container()

let red, blue = Color.Rgb(255, 0, 0), Color.Rgb(0, 0, 255)
let second = TimeSpan.FromSeconds 1L
let assets = "../../../Goo.Tests/Assets"

let at (point: Point) = $"{N point.X},{N point.Y}"

// The properties that a change of all properties at once moves when only one is named.
let only (name: TransitionProperty) =
    let box = ElementHandle()
    let big = ref false
    let page = Page(fun () ->
        let pick small large = if big.Value then large else small
        let inner =
            Container(Handle = box, Position = PositionType.Absolute, Width = pick 100 200, Height = pick 100 200, Left = pick 0 100, Top = pick 0 100, Padding = float (pick 0 40),
                TransitionDuration = second, TransitionProperties = [| name |])
        Container(inner, Width = 400, Height = 300))
    let host = ShowCell page
    big.Value <- true
    page.Redraw()
    Frames(host, 30)
    let part value first last = if value = last then "" elif value = first then "?" else "~"
    let border = box.BorderBox
    let x, y, width, height = part border.X 0.0 100.0, part border.Y 0.0 100.0, part border.Width 100.0 200.0, part border.Height 100.0 200.0
    $"{name}:{x}x{y}y{width}w{height}h{part (box.ContentBox.X - border.X) 0.0 40.0}p"

let cases : (string * (unit -> string)) list = [
    "each-cursor-reaches-the-window", fun () ->
        let reaches cursor =
            use host = Windows.openWindow (fun () -> Container(Width = 50, Height = 50, Cursor = cursor))
            host.Input.PointerMove(1, PointerDevice.Mouse, 10, 10, KeyModifiers.None, 0f)
            host.Pump()
            Nullable host.Shown = cursor
        String.Join(" ", Enum.GetValues<Cursor>() |> Array.filter (fun cursor -> reaches (Nullable cursor)))
    "only-the-named-property-changes-over-time", fun () ->
        let names =
            [ TransitionProperty.All; TransitionProperty.Left; TransitionProperty.Top; TransitionProperty.Width; TransitionProperty.Height; TransitionProperty.Padding; TransitionProperty.PaddingLeft; TransitionProperty.Opacity ]
        String.Join(" ", List.map only names)
    "each-action-reaches-the-page", fun () ->
        let seen = List<AccessibilityAction>()
        let all = Enum.GetValues<AccessibilityAction>()
        let act (request: AccessibilityActionRequest) =
            seen.Add request.Action
            true
        let host = Show(fun () -> Container(AccessibilityRole = AccessibilityRole.Slider, Accessibility = Accessibility(Actions = all, OnAction = act)))
        let node = host.Find AccessibilityRole.Slider
        for action in all do
            let request =
                match action with
                | AccessibilityAction.SetValue -> AccessibilityActionRequest.SetValue "a"
                | AccessibilityAction.SetSelection -> AccessibilityActionRequest.SetSelection(0, 1)
                | AccessibilityAction.Scroll -> AccessibilityActionRequest.Scroll(1, 2)
                | _ -> AccessibilityActionRequest action
            host.PerformAccessibilityAction(node.Id, request) |> ignore
        Join(node.Actions.Count, String.Join(" ", seen))
    "reader-links", fun () ->
        let handle = ElementHandle()
        let one = [| handle |]
        let relationships = AccessibilityRelationships(Controls = one, Owns = one, FlowTo = one, ErrorMessage = one, ActiveDescendant = handle)
        let accessibility = Accessibility(Modal = false, MultiSelectable = true, Relationships = relationships)
        let host = Show(fun () -> Column(Text("a", Handle = handle), Container(AccessibilityRole = AccessibilityRole.Dialog, Accessibility = accessibility)))
        let id = (host.Find AccessibilityRole.Text).Id
        let node = host.Find AccessibilityRole.Dialog
        let links = node.Relationships
        Join((Seq.exactlyOne links.Controls = id), (Seq.exactlyOne links.Owns = id), (Seq.exactlyOne links.FlowTo = id), (Seq.exactlyOne links.ErrorMessage = id), (links.ActiveDescendant = Nullable id), node.Modal,
            node.MultiSelectable)
    "accessibility-defaults", fun () ->
        let a = Accessibility()
        Join(a.Role, not a.Checked.HasValue, not a.Selected.HasValue, not a.Expanded.HasValue, not a.Required.HasValue, not a.Invalid.HasValue, not a.Busy.HasValue, not a.Level.HasValue, not a.PositionInSet.HasValue,
            not a.SizeOfSet.HasValue, not a.RowIndex.HasValue, not a.ColumnIndex.HasValue, not a.RowCount.HasValue, not a.ColumnCount.HasValue, not a.Orientation.HasValue, not a.HasPopup.HasValue, a.Live,
            not a.Atomic.HasValue, a.Hidden, a.Actions.Count, isNull a.OnAction)
    "drag-carries", fun () ->
        let log = List<string>()
        let start (e: DragStartEvent) =
            log.Add $"start:{at e.Position}:{at e.WindowPosition}:{e.Device}:{e.IsPointer}"
            DragData("item", DragEffect.Move)
        let source = DragSource(start, fun e -> log.Add $"end:{e.Kind}:{e.Effect}:{e.SourceRemovalRequired}")
        let changed (e: DragEvent) =
            if e.Kind = DragEventKind.Enter || e.Kind = DragEventKind.Drop then
                log.Add $"{e.Kind}:{at e.Position}:{at e.WindowPosition}:{e.AllowedEffects}:{e.Effect}:{e.IsPointer}:{e.Device}:{e.IsPreview}:{e.Data.AllowedEffects}"
        let target = DropTarget(_.AllowedEffects, changed, true, Formats = [| "text/custom" |])
        let host = Show(fun () -> Row(Container(Width = 100, Height = 100, DragSource = source), Container(Width = 100, Height = 100, DropTarget = target)))
        Down(host, 10, 10)
        Move(host, 50, 10)
        Move(host, 150, 20)
        Move(host, 160, 20)
        Up(host, 160, 20)
        String.Join(" ", log)
    "pointer-drag-carries", fun () ->
        let log = List<string>()
        let drag (e: PointerDragEvent) =
            log.Add $"{e.Phase}:{at e.Position}:{at e.WindowPosition}:{e.Device}:{e.PointerId}:{e.IsOverTarget}"
            e.PreventDefault()
            e.StopPropagation()
        let host = Show(fun () -> Container(Container(MarginStart = 100, Width = 100, Height = 100, OnPointerDrag = drag), OnPointerDrag = (fun _ -> log.Add "parent")))
        Down(host, 110, 10)
        Move(host, 150, 10)
        Move(host, 350, 10)
        Up(host, 350, 10)
        String.Join(" ", log)
    "pointer-carries", fun () ->
        let log = List<string>()
        let move (e: PointerEvent) = log.Add $"{at e.Delta}:{e.Buttons}:{e.IsPrimary}:{e.Pressure}:{e.Modifiers = KeyModifiers.Shift}"
        let down (e: PointerEvent) =
            e.Capture() |> ignore
            e.ReleaseCapture() |> ignore
        let host = Show(fun () -> Container(Width = 100, Height = 100, OnPointerMove = move, OnPointerDown = down))
        host.Input.PointerMove(1, PointerDevice.Pen, 10, 10, KeyModifiers.Shift, 0.5f)
        host.Input.PointerMove(1, PointerDevice.Pen, 15, 12, KeyModifiers.Shift, 0.5f)
        host.RenderFrame()
        Down(host, 15, 12)
        Move(host, 300, 12)
        String.Join(" ", log)
    "wheel-carries", fun () ->
        let log = List<string>()
        let wheel (e: WheelEvent) =
            log.Add(Join(at e.Position, at e.WindowPosition, at e.Delta, (e.Modifiers = KeyModifiers.Ctrl)))
            e.StopPropagation()
        let host = Show(fun () -> Container(Container(MarginStart = 50, Width = 100, Height = 100, OnWheel = wheel), OnWheel = (fun _ -> log.Add "parent")))
        host.Input.PointerWheel(60, 10, 0, -2, KeyModifiers.Ctrl)
        host.RenderFrame()
        String.Join(" ", log)
    "key-stops-before-the-parent", fun () ->
        let log = List<string>()
        let child (e: KeyEvent) =
            log.Add "child"
            if e.Key = Key.A then e.StopPropagation()
            if e.Key = Key.B then e.PreventDefault()
            false
        let parent (_: KeyEvent) =
            log.Add "parent"
            false
        let host = Show(fun () -> Container(Container(Focusable = true, AutoFocus = true, OnKeyDown = child), OnKeyDown = parent))
        host.RenderFrame()
        Press(host, Key.A)
        Press(host, Key.B)
        Press(host, Key.C)
        String.Join(" ", log)
    "gestures-carry", fun () ->
        let log = List<string>()
        let last (gesture: GestureRecognizer) (moves: (int64 * float) list) =
            let host = Show(fun () -> Container(Container(MarginStart = 50, Width = 200, Height = 200, Gestures = [| gesture |])))
            for finger in moves |> List.map fst |> List.distinct do
                host.Input.PointerPress(finger, PointerDevice.Touch, 100.0 * float finger, 100, PointerButton.Primary, KeyModifiers.None, 1f)
                host.RenderFrame()
            for finger, x in moves do
                host.Input.PointerMove(finger, PointerDevice.Touch, x, 100, KeyModifiers.None, 1f)
                host.RenderFrame()
            Seq.last log
        let pan = PanGesture(fun e -> log.Add $"{e.Phase}:{at e.Position}:{at e.WindowPosition}:{at e.Delta}")
        let transform = TransformGesture(fun e -> log.Add $"{e.Phase}:{at e.Center}:{at e.WindowCenter}:{at e.Translation}")
        Join(last pan [ 1L, 150.0; 1L, 160.0 ], last transform [ 1L, 60.0; 2L, 240.0 ])
    "gesture-made-in-build", fun () ->
        let log = List<string>()
        let pan () : GestureRecognizer = PanGesture(fun e -> log.Add $"{e.Phase}:{e.Reason}")
        let host = Show(fun () -> Container(Width = 200, Height = 200, Gestures = [| pan () |]))
        host.Input.PointerPress(1, PointerDevice.Touch, 10, 10, PointerButton.Primary, KeyModifiers.None, 1f)
        for x in [ 60; 100; 140 ] do
            host.Input.PointerMove(1, PointerDevice.Touch, x, 10, KeyModifiers.None, 1f)
            host.RenderFrame()
        host.Input.PointerRelease(1, PointerDevice.Touch, 140, 10, PointerButton.Primary, KeyModifiers.None, 0f)
        String.Join(" ", log)
    "event-models", fun () ->
        let back = BackGestureProgress(0.5, BackSwipeEdge.Left, 1, 2)
        let pan = PanGestureEvent(GesturePhase.Changed, Point(1, 2), Point(3, 4), Point(5, 6), Point(7, 8), GestureCancelReason.None)
        let press = PressGestureEvent(GesturePhase.Started, Point(1, 2), Point(3, 4), GestureCancelReason.FocusLost)
        let tap = TapGestureEvent(Point(1, 2), Point(3, 4))
        let candidates = TextCandidateEvent([| "a"; "b" |], 1, true)
        let composition = TextCompositionEvent("abc", 1, 2)
        Join(back.Progress, back.Edge, back.TouchX, back.TouchY, at pan.Delta, at pan.Translation, pan.Reason, press.Reason, at press.WindowPosition, at tap.Position, at tap.WindowPosition, candidates.Candidates.Count,
            candidates.SelectedCandidate, candidates.Horizontal, composition.Text, composition.SelectionStart, composition.SelectionLength)
    "focus-order-by-hand", fun () ->
        let one, two, three = ElementHandle(), ElementHandle(), ElementHandle()
        let host = Show(fun () ->
            Column(
                Button(Handle = one, Height = 20, FocusNavigation = FocusNavigation(true, down = three)),
                Button(Handle = two, Height = 20),
                Button(Handle = three, Height = 20, FocusNavigation = FocusNavigation(true, up = one, left = two, right = two))))
        one.Focus() |> ignore
        host.RenderFrame()
        let after key =
            Press(host, key)
            if one.IsFocused then "one" elif two.IsFocused then "two" elif three.IsFocused then "three" else "none"
        Join(after Key.Down, after Key.Left, after Key.Down, after Key.Up)
    "focus-scope-by-code", fun () ->
        let outside, box, inside = ElementHandle(), ElementHandle(), ElementHandle()
        let host = Show(fun () ->
            Column(Button(Handle = outside, Height = 20), Container(Button(Height = 20), Button(Handle = inside, Height = 20), Handle = box, Focusable = true)))
        outside.Focus() |> ignore
        host.RenderFrame()
        let scope = box.FocusScope(FocusScopeOptions(true, true, inside))
        Frames(host, 2)
        let before = Join(scope.IsActive, scope.Order > 0, inside.IsFocused)
        scope.Close()
        Frames(host, 2)
        Join(before, scope.IsActive, outside.IsFocused)
    "list-source-sees-the-list", fun () ->
        let log = List<string>()
        let list = ElementHandle()
        let host = Show(fun () -> Virtual(Watcher log, Handle = list, Width = 100, Height = 100, RowGap = 3, ColumnGap = 4, FlexDirection = FlexDirection.Column, FlexWrap = FlexWrap.NoWrap))
        Frames(host, 2)
        Seq.last log
    "alignment-in-each-box", fun () ->
        let builds: (Blob -> Blob) list =
            [ fun c -> Row(c, Width = 100, Height = 50, JustifyContent = JustifyContent.End, AlignItems = AlignItems.Center)
              fun c -> Column(c, Width = 100, Height = 50, JustifyContent = JustifyContent.End, AlignItems = AlignItems.Center)
              fun c -> Button(c, Width = 100, Height = 50, JustifyContent = JustifyContent.End, AlignItems = AlignItems.Center, FlexDirection = FlexDirection.Row)
              fun c -> Portal(c, Position = PositionType.Absolute, Left = 0, Top = 0, Width = 100, Height = 50, JustifyContent = JustifyContent.End, AlignItems = AlignItems.Center, FlexDirection = FlexDirection.Row) ]
        let place (build: Blob -> Blob) =
            let handle = ElementHandle()
            Boxes [ handle ] (fun () -> Container(build (Container(Handle = handle, Width = 10, Height = 10)), AlignItems = AlignItems.Start))
        String.Join(" ", List.map place builds)
    "layout-and-wrap-in-each-box", fun () ->
        let builds: (Blob[] -> Blob) list =
            [ fun c -> Row(Children = c, Width = 20, FlexWrap = FlexWrap.Wrap, RowGap = 5, ColumnGap = 1)
              fun c -> Button(Children = c, Width = 20, FlexDirection = FlexDirection.Row, FlexWrap = FlexWrap.Wrap, RowGap = 5, ColumnGap = 1)
              fun c -> Portal(Children = c, Width = 20, Position = PositionType.Absolute, FlexDirection = FlexDirection.Row, FlexWrap = FlexWrap.Wrap, RowGap = 5, ColumnGap = 1)
              fun c -> Row(Children = c, Width = 20, Layout = Overlay LayoutAlign.End)
              fun c -> Column(Children = c, Width = 20, Layout = Overlay LayoutAlign.End)
              fun c -> Button(Children = c, Width = 20, Layout = Overlay LayoutAlign.End)
              fun c -> Portal(Children = c, Width = 20, Position = PositionType.Absolute, Layout = Overlay LayoutAlign.End) ]
        let place (build: Blob[] -> Blob) =
            let handle = ElementHandle()
            Boxes [ handle ] (fun () -> Container(build [| Container(Width = 15, Height = 10); Container(Handle = handle, Width = 15, Height = 10) |], AlignItems = AlignItems.Start))
        String.Join(" ", List.map place builds)
    "scrollbar-values", fun () ->
        let bar =
            Scrollbar(Visibility = ScrollbarVisibility.Always, Thickness = 1, ThumbThickness = 2, Radius = 3, Inset = 4, HitThickness = 5, MinThumbLength = 6, ThumbColor = red, ThumbHoverColor = blue, ThumbActiveColor = blue,
                TrackColor = red, TrackHoverColor = blue, HideDelay = TimeSpan.FromSeconds 7L, FadeDuration = TimeSpan.FromSeconds 8L, ReserveSpace = true)
        let next = Scrollbar(bar, Thickness = 9)
        Join(next.Visibility, next.Thickness, next.ThumbThickness, next.Radius, next.Inset, next.HitThickness, next.MinThumbLength, (next.ThumbColor = red), (next.ThumbHoverColor = Nullable blue),
            (next.ThumbActiveColor = Nullable blue), (next.TrackColor = red), (next.TrackHoverColor = Nullable blue), next.HideDelay, next.FadeDuration, next.ReserveSpace)
    "theme-values", fun () ->
        let a, b, dark = Style(), Style(), Theme()
        let font = FontSource.FromPath("Test", $"{assets}/VendSans-VariableFont_wght.ttf")
        let theme =
            Theme(Container = a, Button = b, Text = a, TextEntry = b, TextEditor = a, Shape = b, Svg = a, Image = b, Virtual = a, Portal = b, GpuSurface = a, Dark = dark, HighContrast = dark, Fonts = [| font |],
                Backdrop = WindowBackdrop.Mica, BackdropFallbackColor = red, ContentUnderTitlebar = true)
        theme.SetClass("x", a) |> ignore
        Join((theme.Container = a), (theme.Button = b), (theme.Text = a), (theme.TextEntry = b), (theme.TextEditor = a), (theme.Shape = b), (theme.Svg = a), (theme.Image = b), (theme.Virtual = a), (theme.Portal = b),
            (theme.GpuSurface = a), (theme.Dark = dark), (theme.HighContrast = dark), (Seq.exactlyOne theme.Fonts).Family, theme.Backdrop, (theme.BackdropFallbackColor = Nullable red), theme.ContentUnderTitlebar,
            (theme.Classes["x"] = a), (Theme(BasedOn = theme).BasedOn = theme))
    "theme-change-with-an-overlay", fun () ->
        let log = List<string>()
        let host = Show(fun () -> Container(Flex = 1))
        let window = host.Window
        window.Theme <- Theme(Container = Style(BackgroundColor = Color.Black))
        host.RenderFrame()
        window.SetTheme(Theme(Container = Style(BackgroundColor = Color.White)), Motion.Tween second, fun frame ->
            log.Add $"{frame.Progress < 1.0}:{N frame.Size.Width}:{frame.Outgoing.Width}"
            Image(frame.Outgoing, Width = 200, Height = 300))
        Frames(host, 90)
        Join(log.Count > 0, log[0], Pixel(host.Capture(), 5, 5))
    "picture-files", fun () ->
        let size (source: ImageSource) = $"{source.Width}x{source.Height}"
        use stream = File.OpenRead $"{assets}/local-rgba.png"
        use saved = new MemoryStream()
        Fill(red, 3, 2).SavePng saved
        saved.Position <- 0
        let pixels = Array.zeroCreate<byte> 4
        (new ImageSource(1, 1, [| 128uy; 0uy; 0uy; 128uy |])).CopyStraightPixels pixels
        let names =
            [ "local-rgba.png"; "local-rgb.jpg"; "local-cmyk.jpg"; "local-lossy.webp"; "local-lossless-alpha.webp"; "local-transparent.gif"; "local-animated.gif"; "local-animated.webp" ]
        Join(String.Join(" ", [ for name in names -> size (ImageSource.FromFile $"{assets}/{name}") ]), size (ImageSource.FromStream stream), size (ImageSource.TryDecode saved), String.Join(",", pixels), ImageSource.None.Width)
    "picture-options", fun () ->
        let options = ImageDecodeOptions(1, 2, 3, false, true)
        let small, full = ImageDecodeOptions.Thumbnail(4, 5), ImageDecodeOptions.Default
        let error =
            try
                ImageSource.FromBytes(Fill(red, 20, 10).EncodePng(), ImageDecodeOptions(MaxPixelsPerSide = 5)) |> ignore
                ""
            with :? ImageLimitException as limit -> $"{limit.Width}x{limit.Height}"
        Join(options.MaxEncodedBytes, options.MaxPixelsPerSide, options.MaxDecodedBytes, options.ColorManaged, options.StrictColorProfile, small.TargetWidth, small.TargetHeight, full.MaxPixelsPerSide, full.MaxDecodedBytes,
            full.ColorManaged, error)
    "picture-element-values", fun () ->
        let a, b = Container(), Container()
        let failed = Action<exn> ignore
        let source = Fill red
        let e = Image(source, ContentFit.Cover, Placeholder = a, Fallback = b, OnLoadFailed = failed, KeepPreviousWhilePending = true, PixelsPerUnit = 2)
        let svg = Svg(SvgSource.Parse "<svg viewBox=\"1 2 3 4\"/>", ContentFit.Fill, Playing = false)
        Join((e.Source = source), e.Fit, (e.Placeholder = a), (e.Fallback = b), (e.OnLoadFailed = failed), e.KeepPreviousWhilePending, e.PixelsPerUnit, svg.Fit, svg.Playing, svg.Source.ViewBoxX, svg.Source.ViewBoxY,
            svg.Source.ViewBoxWidth, svg.Source.ViewBoxHeight)
    "svg-from-a-stream", fun () ->
        let stream = new MemoryStream(Encoding.UTF8.GetBytes "<svg viewBox=\"0 0 7 8\"/>")
        Join((SvgSource.Load stream).ViewBoxHeight, Error(fun () -> SvgSource.Load "missing.svg"))
    "field-values", fun () ->
        let change, submit = Action<string> ignore, Action<string> ignore
        let options = TextInputOptions(InputPurpose.Email, EnterAction.Send)
        let e =
            TextEntry("v", change, DefaultValue = null, Placeholder = "p", ReadOnly = true, Password = true, InputOptions = options, OnSubmit = submit, SelectionColor = red, CaretColor = red, PlaceholderColor = red)
        let next = TextEntry(DefaultValue = "d")
        let color = Nullable red
        Join(e.Value, (e.OnChange = change), e.Placeholder, e.ReadOnly, e.Password, e.InputOptions.Value.Purpose, e.InputOptions.Value.EnterAction, (e.OnSubmit = submit), (e.SelectionColor = color), (e.CaretColor = color),
            (e.PlaceholderColor = color), next.DefaultValue, isNull next.Value)
    "text-models", fun () ->
        let click = Action ignore
        let style = Style()
        let span = TextSpan("a", style, click)
        let range = TextStyleRange("k", 1, 2, style)
        let command = TextCommand(TextCommandKind.MoveLeft, "t", true, TextPosition(3, TextAffinity.Upstream))
        let composition = TextComposition(TextRange(1, 2), "ab", 1, 0)
        let ime = TextIme(ignore, ignore, ignore, ignore)
        let plain = TextSpan "b"
        let parts: obj list = [ ime.OnInput; ime.OnComposition; ime.OnCompositionCancel; ime.OnCandidates ]
        Join(span.Text, (span.Style = style), (span.OnClick = click), isNull span.OnClickAsync, plain.Text, range.Key, range.Range.Start, range.Range.Length, (range.Style = style), command.Kind, command.Text, command.ExtendSelection,
            command.Position.Value.Offset, command.Position.Value.Affinity, composition.Range.Length, composition.Text, composition.SelectionStart, composition.SelectionLength, parts |> List.forall (fun part -> not (isNull part)))
    "snapshot-lines", fun () ->
        let text = TextDocument("one\ntwo\r\nthree").Snapshot()
        Join(text.LineCount, text.GetLineText 2, text.GetLineRange(1).Start, text.GetLineIndex 5, text.GetText(TextRange(4, 3)), text.Length)
    "editor-command-from-the-system", fun () ->
        let log = List<string>()
        let editor = new TextEditorController("ab")
        let host = Show(fun () -> TextEditor(editor, AutoFocus = true, Height = 50))
        host.RenderFrame()
        editor.Selection <- TextSelection(TextPosition 1, TextPosition 1)
        let input = host.Input
        input.add_EditorChanged(fun _ -> ())
        input.SetComposition("xy", 1, 0) |> ignore
        host.RenderFrame()
        log.Add editor.Composition.Value.Text
        input.FinishComposition() |> ignore
        host.RenderFrame()
        log.Add(editor.Document.GetText())
        input.DeleteSurroundingText(1, 1) |> ignore
        host.RenderFrame()
        log.Add(editor.Document.GetText())
        input.SetCompositionRange(0, 1) |> ignore
        host.RenderFrame()
        log.Add $"{editor.Composition.Value.Range.Length}"
        input.CancelComposition() |> ignore
        host.RenderFrame()
        let now = input.Editor.Value
        Join(String.Join(" ", log), now.Text, now.IsMultiline, now.IsReadOnly, now.IsPassword, now.CaretArea.Height > 0.0, (PlatformInput.For host.Window = input))
    "layer-changes-text-and-styles", fun () ->
        let document = TextDocument "one two"
        let layer = new TextPresentationLayer(document)
        let change = layer.ApplyTransaction([| TextChange(TextRange(0, 3), "three") |], [| TextStyleRange(TextRange(0, 5), Style(Color = red), "a") |])
        Join(document.GetText(), change.Changes.Count, change.AfterVersion > change.BeforeVersion, (Seq.exactlyOne (layer.GetStyles())).Range.Length)
    "own-value-to-animate", fun () ->
        let both = MotionVelocity.Components(1, 2) + MotionVelocity.Components(3, 4)
        let read (point: Point) (parts: float[]) =
            parts[0] <- point.X
            parts[1] <- point.Y
        let converter = MotionConverter<Point>(2, read, fun parts -> Point(parts[0], parts[1]))
        let numbers = Array.zeroCreate<float> 2
        converter.Read(Point(5, 6), numbers)
        Join(both.Count, both[0], both[1], MotionVelocity.Uniform(7).Value, converter.Dimensions, numbers[1], at (converter.Write(ReadOnlySpan [| 8.0; 9.0 |])))
    "motion-defaults", fun () ->
        let page = Page()
        let host = ShowCell page
        let old = Motion.Default
        try
            Motion.Default <- Motion.Tween second
            let anim = page.Move 0.0
            anim.To 100
            Frames(host, 31)
            let half = Join(Motion.TimeScale, anim.Value > 40.0 && anim.Value < 60.0)
            anim.To(0, MotionVelocity.Uniform 0)
            anim.Play(10, 20)
            Frames(host, 90)
            Join(half, anim.Value)
        finally
            Motion.Default <- old
    "layout-change-values", fun () ->
        let spring = Motion.Tween(TimeSpan.FromSeconds 2L)
        let one = LayoutTransition(second, Easing.EaseIn)
        Join(one.Duration, one.Easing, isNull one.SimulationFactory, (LayoutTransition(spring).SimulationFactory = spring))
    "message-box-and-notification-models", fun () ->
        let button = MessageBoxButton(3, "Save", true, false)
        let box = MessageBoxOptions(Title = "t", Message = "m", Icon = MessageBoxIcon.Warning, Buttons = [| button |])
        let note = Notification("id", "title", "body", "data", true)
        let options = NotificationOptions("scheme", "channel", "name", "icon")
        let tray = TrayOptions(Fill red, "tip", [| MenuItem("a", "A") |])
        let file = FileDialogOptions("title", "/tmp", true, [| FileDialogFilter("Text", "txt") |], "name")
        let first = box.Buttons[0]
        Join(box.Title, box.Message, box.Icon, first.Id, first.Text, first.Default, first.Cancel, note.Id, note.Title, note.Body, note.Payload, note.Silent, options.ActivationScheme, options.ChannelId, options.ChannelName,
            options.SmallIconResource, tray.Icons.Count, tray.Tooltip, tray.Menu.Count, file.Title, file.InitialPath, file.Multiple, file.Filters[0].Name, file.SuggestedName)
    "activation-model", fun () ->
        let a =
            ApplicationActivation(Kind = ApplicationActivationKind.OpenUri, IsInitial = true, Target = Uri "app:page", Arguments = [| "a" |], Documents = [| Uri "file:///a" |], WorkingDirectory = "/", NotificationId = "n",
                ActionId = "x", Payload = "p")
        Join(a.Kind, a.IsInitial, a.Target, a.Arguments.Count, a.Documents.Count, a.WorkingDirectory, a.NotificationId, a.ActionId, a.Payload)
    "window-numbers", fun () ->
        let m = ShowCell(Page(), 200, 100, 2).Window.Metrics
        Join(m.NativeWidth, m.NativeHeight, m.FramebufferWidth, m.FramebufferHeight, m.DisplayScaleX, m.DisplayScaleY, m.UiScale)
    "window-place-model", fun () ->
        let p =
            WindowPlacement(Fields = (WindowPlacementFields.Position ||| WindowPlacementFields.NormalSize), NormalBounds = ElementRect(1, 2, 3, 4), State = WindowState.Maximized, DisplayName = "d",
                DisplayBounds = ElementRect(0, 0, 5, 6), DisplayScale = 2)
        Join(p.Fields, p.NormalBounds.Width, p.State, p.DisplayName, p.DisplayBounds.Height, p.DisplayScale)
    "window-picture", fun () ->
        let host = Show((fun () -> Container(Flex = 1, BackgroundColor = red)), 20, 10)
        let task = host.Window.CaptureAsync()
        Wait(host, fun () -> task.IsCompleted) |> ignore
        use saved = new MemoryStream()
        task.Result.SavePng saved
        Join(task.Result.Width, task.Result.Height, Pixel(task.Result, 5, 5), saved.Length > 50L)
    "offscreen-options", fun () ->
        let o = OffscreenRenderOptions(LayoutSize(20, 10), 2, Background = red, MaxBytes = 5000, Settle = true)
        let p = OffscreenRenderOptions.FromPixels(30, 40)
        Join(N o.Size.Width, o.PixelWidth, o.PixelHeight, (o.Background = red), o.MaxBytes, o.Settle, p.PixelWidth, p.PixelHeight)
    "input-options-of-the-window", fun () ->
        let host = Show(fun () -> TextEntry(AutoFocus = true, DefaultValue = "one two"))
        host.RenderFrame()
        let input = host.Window.Input
        input.SmoothScrolling <- false
        input.WheelScrollScale <- 2
        input.DragStartDistance <- 9
        input.SetSelection(4, 7) |> ignore
        let text = input.SelectedText
        input.SetSelection(TextSelection(TextPosition 0, TextPosition 3)) |> ignore
        Join(input.SmoothScrolling, input.WheelScrollScale, input.DragStartDistance, input.DirectionalFocus, text, input.SelectedText)
    "back-with-progress", fun () ->
        let window = ShowCell(Page()).Window
        let log = ref ""
        let add text = log.Value <- log.Value + text
        let handler =
            NavigationHandler(CanGoBack = (fun () -> true), OnBack = (fun () -> add "back "), CanGoForward = (fun () -> false), OnForward = (fun () -> add "forward "), OnBackProgress = ignore, OnBackCancelled = ignore)
        let went =
            using (window.RegisterNavigation handler) (fun _ ->
                Join(window.CanNavigateBack, window.CanNavigateForward, window.TryNavigateBack(), window.TryNavigateForward()))
        Join(log.Value + went, window.CanNavigateBack)
    "callbacks-with-values", fun () ->
        let log = List<string>()
        let page = Caller()
        ShowCell page |> ignore
        page.One((fun value -> log.Add value), "a")
        page.Two((fun x y -> log.Add $"{x}{y}"), "b", 1)
        page.Later(fun () ->
            log.Add "c"
            Task.CompletedTask)
        page.Later((fun value ->
            log.Add value
            Task.CompletedTask), "d")
        String.Join("", log)
    "own-rule-for-a-rebuild", fun () ->
        let value = ref 1
        let page = Page(fun () -> Cell.Mount<int, Even>(value.Value))
        let host = ShowCell page
        let after next =
            value.Value <- next
            page.Redraw()
            host.RenderFrame()
            Shown host
        Join(Shown host, after 3, after 4)
    "context-of-a-given-window", fun () ->
        let context = Context<string> "none"
        let host = Show(fun () -> Text(context.ReadOrDefault()))
        let window = host.Window
        let before = Join(context.ReadOrDefault window, context.HasValue window)
        context.Set(window, "set")
        host.RenderFrame()
        Join(before, context.Read window, Shown host, context.Clear window, context.HasValue window)
    "draw-many-at-once", fun () ->
        Colors [ 5, 5; 15, 5; 25, 5; 45, 5; 65, 5; 90, 5; 81, 1 ] (fun () ->
            Shape((fun p _ ->
                p.FillRects([| ElementRect(0, 0, 10, 10); ElementRect(20, 0, 10, 10) |], Paint red)
                p.FillCircles([| Point(45, 5); Point(65, 5) |], 5.0, Paint blue)
                p.Fill <- red
                p.Capsule(ElementRect(80, 0, 20, 10))
                p.FillRule <- FillRule.EvenOdd), Width = 100, Height = 100))
    "mounts-with-a-key", fun () ->
        Named.Count <- 0
        Show(fun () -> Column(Cell.Mount<Named> "a", Cell.Mount<Named>((fun () -> Named()), "b"))) |> ignore
        $"{Named.Count}"
    "handle-to-the-end-sideways", fun () ->
        let box = ElementHandle()
        let host = Show(fun () -> Container(Container(Width = 500, Height = 10, FlexShrink = 0), Handle = box, Width = 100, Height = 50, OverflowX = Overflow.Scroll, AlignItems = AlignItems.Start))
        let before = box.IsAtEndX
        box.JumpTo 400 |> ignore
        host.RenderFrame()
        Join(before, box.IsAtEndX, box.IsScrollSettling, N box.ScrollOffset.X)
]
