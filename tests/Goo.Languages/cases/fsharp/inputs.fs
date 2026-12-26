module Inputs

open System
open System.Collections.Generic
open Goo
open Goo.Embedding
open type Kit

// Records what each element gets.
let logged (build: (string -> unit) -> Blob) (act: HeadlessWindowHost -> unit) =
    let log = List<string>()
    act (Show(fun () -> build log.Add))
    String.Join(" ", log)

let pad (change: Container -> unit) =
    let pad = Container(Width = 200, Height = 200)
    change pad
    pad

let touch (host: HeadlessWindowHost) id (x: float) (y: float) = host.Input.PointerPress(id, PointerDevice.Touch, x, y, PointerButton.Primary, KeyModifiers.None, 1f)
let touchMove (host: HeadlessWindowHost) id (x: float) (y: float) = host.Input.PointerMove(id, PointerDevice.Touch, x, y, KeyModifiers.None, 1f)
let touchEnd (host: HeadlessWindowHost) id (x: float) (y: float) = host.Input.PointerRelease(id, PointerDevice.Touch, x, y, PointerButton.Primary, KeyModifiers.None, 0f)

// Runs touches over a box with one gesture.
let gesture (gesture: GestureRecognizer) (act: HeadlessWindowHost -> unit) =
    let host = Show(fun () -> pad (fun pad -> pad.Gestures <- [| gesture |]))
    act host
    host.RenderFrame()

let focused (all: ElementHandle[]) = Array.FindIndex(all, fun handle -> handle.IsFocused)

let item effect = DragData("item", effect)

let cases : (string * (unit -> string)) list = [
    "click-order", fun () ->
        logged (fun log ->
            Container(
                Button((fun () -> log "click"), Width = 50, Height = 50, OnPointerDown = (fun _ -> log "down"), OnPointerUp = (fun _ -> log "up")),
                OnPointerDown = (fun _ -> log "parent-down"),
                OnPointerUp = (fun _ -> log "parent-up"),
                OnClick = (fun () -> log "parent-click"))) (fun host -> Click(host, 10, 10))
    "click-outside-the-press", fun () ->
        logged (fun log -> Button((fun () -> log "click"), Width = 50, Height = 50)) (fun host ->
            Down(host, 10, 10)
            Move(host, 100, 100)
            Up(host, 100, 100)
            Down(host, 10, 10)
            Up(host, 12, 12))
    "click-with-other-buttons", fun () ->
        logged (fun log -> Button((fun () -> log "click"), Width = 50, Height = 50, OnPointerDown = (fun (e: PointerEvent) -> log $"{e.Button}/{e.Buttons}"))) (fun host ->
            for button in [ PointerButton.Secondary; PointerButton.Middle; PointerButton.Back ] do
                Down(host, 10, 10, button = button)
                Up(host, 10, 10, button = button))
    "click-inside-a-link", fun () ->
        logged (fun log -> Button((fun () -> log "outer"), Button((fun () -> log "inner"), Width = 20, Height = 20), Width = 50, Height = 50)) (fun host ->
            Click(host, 25, 25)
            Click(host, 45, 45))
    "click-under-a-disabled-child", fun () ->
        logged (fun log ->
            Container(
                Button((fun () -> log "child"), Disabled = true, Width = 50, Height = 50),
                Width = 100,
                Height = 100,
                OnClick = (fun () -> log "click"),
                OnPointerDown = (fun (e: PointerEvent) -> log $"down:{e.IsFromInteractiveChild}"),
                OnPointerEnter = (fun _ -> log "enter"))) (fun host -> Click(host, 10, 10))
    "click-count", fun () ->
        logged (fun log -> pad (fun pad -> pad.OnPointerDown <- fun e -> log $"{e.ClickCount}")) (fun host ->
            Click(host, 10, 10)
            Click(host, 10, 10)
            Click(host, 10, 10)
            Click(host, 100, 100))
    "prevent-the-click", fun () ->
        logged (fun log ->
            Container(
                Button((fun () -> log "click"), Width = 50, Height = 50, OnPointerUp = (fun (e: PointerEvent) -> e.PreventDefault())),
                Button((fun () -> log "click"), Width = 50, Height = 50, OnPointerDown = (fun (e: PointerEvent) -> e.PreventDefault())))) (fun host ->
            Click(host, 10, 10)
            Click(host, 10, 60))
    "stop-the-press", fun () ->
        logged (fun log ->
            Container(
                Container(Width = 50, Height = 50, OnPointerDown = (fun (e: PointerEvent) -> log "child"; e.StopPropagation())),
                Width = 100,
                Height = 100,
                OnPointerDown = (fun _ -> log "parent"),
                OnPointerDrag = (fun (e: PointerDragEvent) -> log $"drag:{e.Phase}"),
                OnClick = (fun () -> log "click"))) (fun host ->
            Click(host, 10, 10)
            Down(host, 10, 10)
            Move(host, 30, 10)
            Up(host, 30, 10))
    "pointer-positions", fun () ->
        logged (fun log ->
            let report (e: PointerEvent) = log $"{N e.Position.X},{N e.Position.Y} {N e.WindowPosition.X},{N e.WindowPosition.Y} {e.Device} {e.IsPrimary} {N e.Pressure}"
            Container(Container(Width = 50, Height = 50, OnPointerDown = report), Padding = 20)) (fun host -> Down(host, 25, 30))
    "pointer-in-a-turned-box", fun () ->
        logged (fun log -> Container(Width = 100, Height = 50, Margin = 50, Transform = Transform.Rotation 90, OnPointerDown = (fun (e: PointerEvent) -> log $"{N e.Position.X},{N e.Position.Y}"))) (fun host ->
            Down(host, 100, 30)
            Up(host, 100, 30)
            Down(host, 55, 75))
    "pointer-enter-and-leave", fun () ->
        logged (fun log ->
            Container(
                Container(Width = 50, Height = 50, OnPointerEnter = (fun _ -> log "+child"), OnPointerLeave = (fun _ -> log "-child")),
                Width = 100,
                Height = 100,
                OnPointerEnter = (fun _ -> log "+parent"),
                OnPointerLeave = (fun _ -> log "-parent"),
                OnPointerMove = (fun _ -> log "move"))) (fun host ->
            Move(host, 80, 80)
            Move(host, 10, 10)
            Move(host, 300, 200))
    "pointer-capture", fun () ->
        logged (fun log ->
            Row(
                pad (fun pad ->
                    pad.OnPointerDown <- fun e -> e.Capture()
                    pad.OnPointerMove <- fun e -> log $"{N e.Position.X}"
                    pad.OnPointerUp <- fun _ -> log "up"),
                pad (fun pad -> pad.OnPointerMove <- fun _ -> log "other"))) (fun host ->
            Down(host, 10, 10)
            Move(host, 300, 10)
            Up(host, 300, 10)
            Move(host, 310, 10))
    "pointer-cancel", fun () ->
        logged (fun log ->
            pad (fun pad ->
                pad.OnPointerDown <- fun _ -> log "down"
                pad.OnPointerCancel <- fun _ -> log "cancel"
                pad.OnClick <- fun () -> log "click")) (fun host ->
            Down(host, 10, 10, PointerDevice.Touch)
            host.Input.PointerCancel(1, PointerDevice.Touch)
            host.RenderFrame()
            Up(host, 10, 10, PointerDevice.Touch))
    "pointer-hits-the-round-shape", fun () ->
        logged (fun log -> Container(Width = 100, Height = 100, BorderRadius = 50, OnPointerDown = (fun _ -> log "hit"))) (fun host ->
            Down(host, 3, 3)
            Up(host, 3, 3)
            Down(host, 50, 50))
    "pointer-hits-the-top-element", fun () ->
        logged (fun log ->
            Container(
                Container(Position = PositionType.Absolute, Width = 50, Height = 50, ZIndex = 1, OnPointerDown = (fun _ -> log "top")),
                Container(Position = PositionType.Absolute, Width = 50, Height = 50, OnPointerDown = (fun _ -> log "below")))) (fun host -> Down(host, 10, 10))
    "pointer-outside-the-clip", fun () ->
        logged (fun log ->
            Container(Container(Width = 100, Height = 100, FlexShrink = 0, OnPointerDown = (fun _ -> log "hit")), Width = 50, Height = 50, Overflow = Overflow.Hidden)) (fun host ->
            Down(host, 70, 10)
            Up(host, 70, 10)
            Down(host, 10, 10))
    "pointer-passes-a-plain-box", fun () ->
        logged (fun log ->
            Container(
                Container(Position = PositionType.Absolute, Width = 50, Height = 50, OnPointerDown = (fun _ -> log "below")),
                Container(Position = PositionType.Absolute, Width = 50, Height = 50, BackgroundColor = Color.Black))) (fun host -> Down(host, 10, 10))
    "hit-test-self", fun () ->
        logged (fun log ->
            Container(
                Container(Position = PositionType.Absolute, Width = 50, Height = 50, OnPointerDown = (fun _ -> log "below")),
                Container(Position = PositionType.Absolute, Width = 50, Height = 50, HitTestSelf = true))) (fun host -> Down(host, 10, 10))
    "wheel", fun () ->
        logged (fun log ->
            Container(pad (fun pad -> pad.OnWheel <- fun e -> log $"{sign e.Delta.X},{sign e.Delta.Y} {N e.Position.X}"), OnWheel = (fun _ -> log "parent"))) (fun host -> Wheel(host, 10, 10, 0, -1))
    "wheel-prevented", fun () ->
        let box = ElementHandle()
        let host = Show(fun () -> Container(Container(Width = 100, Height = 500, FlexShrink = 0, OnWheel = (fun (e: WheelEvent) -> e.PreventDefault())), Handle = box, Width = 100, Height = 100, OverflowY = Overflow.Scroll))
        Wheel(host, 10, 10, 0, -1)
        N box.ScrollOffset.Y
    "drag", fun () ->
        logged (fun log -> pad (fun pad -> pad.OnPointerDrag <- fun e -> log $"{e.Phase}:{N e.Translation.X}:{N e.Delta.X}")) (fun host ->
            Down(host, 10, 10)
            Move(host, 11, 10)
            Move(host, 30, 10)
            Move(host, 40, 10)
            Up(host, 40, 10))
    "drag-along-one-axis", fun () ->
        logged (fun log ->
            pad (fun pad ->
                pad.PointerDragAxis <- LayoutAxis.Horizontal
                pad.PointerDragThreshold <- 10
                pad.OnPointerDrag <- fun e -> log $"{e.Phase}")) (fun host ->
            Down(host, 10, 10)
            Move(host, 10, 100)
            Move(host, 15, 100)
            Move(host, 30, 100)
            Up(host, 30, 100))
    "drag-prevents-the-click", fun () ->
        logged (fun log ->
            pad (fun pad ->
                pad.OnPointerDrag <- fun _ -> ()
                pad.OnClick <- fun () -> log "click")) (fun host ->
            Down(host, 10, 10)
            Move(host, 50, 10)
            Up(host, 50, 10)
            Click(host, 10, 10))
    "drag-canceled", fun () ->
        logged (fun log -> pad (fun pad -> pad.OnPointerDrag <- fun e -> log $"{e.Phase}:{e.Reason}")) (fun host ->
            Down(host, 10, 10)
            Move(host, 50, 10)
            host.Input.FocusLost()
            host.RenderFrame())
    "drop", fun () ->
        logged (fun log ->
            let query (e: DragEvent) = if (e.Data.Value :?> string) = "item" then DragEffect.Copy else DragEffect.None
            let changed (e: DragEvent) = if e.Kind <> DragEventKind.Move then log $"{e.Kind}:{N e.Position.X}"
            Row(
                pad (fun pad -> pad.DragSource <- DragSource((fun _ -> item (DragEffect.Copy ||| DragEffect.Move)), fun e -> log $"end:{e.Kind}:{e.Effect}")),
                pad (fun pad -> pad.DropTarget <- DropTarget(query, changed)))) (fun host ->
            Down(host, 10, 10)
            Move(host, 100, 10)
            Move(host, 250, 10)
            Move(host, 260, 10)
            Up(host, 260, 10))
    "drop-both-effects", fun () ->
        logged (fun log ->
            Row(
                pad (fun pad -> pad.DragSource <- DragSource((fun _ -> item (DragEffect.Copy ||| DragEffect.Move)), fun e -> log $"{e.Effect}")),
                pad (fun pad -> pad.DropTarget <- DropTarget(fun _ -> DragEffect.Copy ||| DragEffect.Move)))) (fun host ->
            Down(host, 10, 10)
            Move(host, 100, 10)
            Move(host, 250, 10)
            Up(host, 250, 10))
    "drop-refused", fun () ->
        logged (fun log ->
            Row(
                pad (fun pad -> pad.DragSource <- DragSource((fun _ -> item DragEffect.Move), fun e -> log $"end:{e.Kind}")),
                pad (fun pad -> pad.DropTarget <- DropTarget((fun _ -> DragEffect.Copy), fun _ -> log "changed")))) (fun host ->
            Down(host, 10, 10)
            Move(host, 100, 10)
            Move(host, 250, 10)
            Up(host, 250, 10))
    "drop-on-the-parent", fun () ->
        logged (fun log ->
            let target stops =
                let child = Container(Width = 50, Height = 50, DropTarget = DropTarget((fun _ -> DragEffect.None), null, stops))
                let changed (e: DragEvent) = if e.Kind = DragEventKind.Drop then log $"parent:{stops}"
                Container(child, Width = 100, Height = 200, DropTarget = DropTarget((fun _ -> DragEffect.Copy), changed))
            Row(pad (fun pad -> pad.DragSource <- DragSource(fun _ -> item DragEffect.Copy)), target false, target true)) (fun host ->
            for x in [ 210; 310 ] do
                Down(host, 10, 10)
                Move(host, 100, 10)
                Move(host, x, 10)
                Up(host, x, 10))
    "drop-with-the-keyboard", fun () ->
        let source, target = ElementHandle(), ElementHandle()
        let log = List<string>()
        let start (e: DragStartEvent) =
            log.Add $"start:{e.IsPointer}"
            item DragEffect.Copy
        let host = Show(fun () ->
            Row(
                Container(Handle = source, Width = 50, Height = 50, DragSource = DragSource(start, fun e -> log.Add $"end:{e.Kind}")),
                Container(Handle = target, Width = 50, Height = 50, DropTarget = DropTarget((fun _ -> DragEffect.Copy), fun e -> log.Add $"{e.Kind}"))))
        let steps = Join(host.Input.BeginDrag source, host.Input.UpdateDrag target, host.Input.DropDrag(), host.Input.CancelDrag())
        Join(steps, String.Join(" ", log))
    "drop-after-the-source-is-gone", fun () ->
        let log = List<string>()
        let shown = State<bool> true
        let source () : Blob =
            if shown.Value then pad (fun pad -> pad.DragSource <- DragSource((fun _ -> item DragEffect.Copy), fun e -> log.Add $"{e.Kind}")) else Text "a"
        let host = Show(fun () -> Container(source ()))
        Down(host, 10, 10)
        Move(host, 100, 10)
        shown.Value <- false
        Frames(host, 2)
        String.Join(" ", log)
    "focus-order", fun () ->
        let all = Array.init 4 (fun _ -> ElementHandle())
        let host = Show(fun () -> Column(Button(Handle = all[0]), Button(Handle = all[1], TabStop = false), Button(Handle = all[2], Disabled = true), Container(Handle = all[3], Focusable = true)))
        let order = [ for _ in 1..3 do
                          Press(host, Key.Tab)
                          focused all ]
        Press(host, Key.Tab, KeyModifiers.Shift)
        Join(String.Join("", order), focused all, all[1].Focus(), all[2].Focus())
    "focus-events", fun () ->
        let a, b = ElementHandle(), ElementHandle()
        logged (fun log ->
            Container(
                Button(Handle = a, OnFocus = (fun _ -> log "+a"), OnBlur = (fun _ -> log "-a")),
                Button(Handle = b, OnFocus = (fun (e: FocusEvent) -> log "+b"; e.StopPropagation())),
                OnFocus = (fun _ -> log "+parent"),
                OnBlur = (fun _ -> log "-parent"))) (fun host ->
            a.Focus() |> ignore
            host.RenderFrame()
            b.Focus() |> ignore
            host.RenderFrame()
            host.Window.Input.ClearFocus()
            host.RenderFrame())
    "focus-is-visible-after-keys", fun () ->
        let button = ElementHandle()
        let host = Show(fun () -> Button(Handle = button, Width = 50, Height = 50))
        Click(host, 10, 10)
        let mouse = Join(button.IsFocused, button.IsFocusVisible)
        host.Window.Input.ClearFocus()
        Press(host, Key.Tab)
        Join(mouse, button.IsFocused, button.IsFocusVisible)
    "autofocus-runs-once", fun () ->
        let box = ElementHandle()
        let page = Page(fun () -> Column(Button(), Container(Handle = box, AutoFocus = true)))
        let host = ShowCell page
        host.RenderFrame()
        let first = box.IsFocused
        host.Window.Input.ClearFocus()
        page.Redraw()
        Frames(host, 2)
        Join(first, box.IsFocused)
    "focus-returns-with-the-window", fun () ->
        let button = ElementHandle()
        let host = Show(fun () -> Row(Button(), Button(Handle = button)))
        button.Focus() |> ignore
        host.RenderFrame()
        host.SetFocused false
        host.RenderFrame()
        let away = Join(button.IsFocused, host.Window.IsFocused)
        host.SetFocused true
        Frames(host, 2)
        Join(away, button.IsFocused, host.Window.IsFocused)
    "focus-by-direction", fun () ->
        let all = Array.init 4 (fun _ -> ElementHandle())
        let make i = Button(Handle = all[i], Width = 50, Height = 50, FocusNavigation = if i = 0 then Nullable(FocusNavigation(Nullable(), left = all[3])) else Nullable())
        let host = Show(fun () -> Column(Row(make 0, make 1), Row(make 2, make 3)))
        all[0].Focus() |> ignore
        host.RenderFrame()
        let at () =
            host.RenderFrame()
            string (focused all)
        Press(host, Key.Right)
        let off = at ()
        host.Window.Input.DirectionalFocus <- true
        let steps = [ for key in [ Key.Right; Key.Down; Key.Left; Key.Up; Key.Left ] do
                          Press(host, key)
                          at () ]
        Join(off, String.concat "" steps, host.Window.Input.MoveFocus FocusDirection.Up, at ())
    "focus-scope", fun () ->
        let outside, first, second = ElementHandle(), ElementHandle(), ElementHandle()
        let shown = State<bool> false
        let menu () = if shown.Value then Container(Button(Handle = first), Button(Handle = second), FocusScope = FocusScopeOptions true) else Container()
        let host = Show(fun () -> Column(Button(Handle = outside), menu ()))
        outside.Focus() |> ignore
        host.RenderFrame()
        shown.Value <- true
        Frames(host, 2)
        let started = first.IsFocused
        Press(host, Key.Tab)
        Press(host, Key.Tab)
        let around = first.IsFocused
        let left = outside.Focus()
        shown.Value <- false
        Frames(host, 2)
        Join(started, around, left, outside.IsFocused)
    "focus-target", fun () ->
        let owner, a, b = ElementHandle(), ElementHandle(), ElementHandle()
        let host = Show(fun () ->
            Container(
                Container(Handle = a, Width = 50, Height = 50, FocusStyle = Style(BackgroundColor = Color.Rgb(255, 0, 0))),
                Container(Handle = b, Width = 50, Height = 50, FocusStyle = Style(BackgroundColor = Color.Rgb(0, 0, 255))),
                Handle = owner,
                Focusable = true,
                FocusTarget = a,
                BackgroundColor = Color.White))
        Press(host, Key.Tab)
        let first = host.Capture()
        let before = Join(Pixel(first, 10, 10), Pixel(first, 10, 60))
        owner.SetFocusTarget b |> ignore
        host.RenderFrame()
        let second = host.Capture()
        Join(before, Pixel(second, 10, 10), Pixel(second, 10, 60), owner.IsFocused, b.IsFocused, b.IsFocusVisible)
    "keys-that-click", fun () ->
        [ Key.Enter; Key.KeypadEnter; Key.Space; Key.Select; Key.GamepadA; Key.A ]
        |> List.map (fun key ->
            let clicks = ref 0
            let host = Show(fun () -> Container(AutoFocus = true, Width = 50, Height = 50, OnClick = (fun () -> clicks.Value <- clicks.Value + 1)))
            host.RenderFrame()
            Press(host, key)
            $"{key}:{clicks.Value}")
        |> String.concat " "
    "escape-cancels-a-held-key", fun () ->
        let clicks = ref 0
        let host = Show(fun () -> Button((fun () -> clicks.Value <- clicks.Value + 1), AutoFocus = true))
        host.RenderFrame()
        host.Input.KeyPress(Key.Space, KeyModifiers.None)
        host.Input.KeyPress(Key.Escape, KeyModifiers.None)
        host.Input.KeyRelease Key.Escape
        host.Input.KeyRelease Key.Space
        host.RenderFrame()
        $"{clicks.Value}"
    "activate", fun () ->
        let a, b, c = ElementHandle(), ElementHandle(), ElementHandle()
        let clicks = ref 0
        let click count () = clicks.Value <- clicks.Value + count
        Show(fun () -> Row(Container(Handle = a, OnClick = click 1), Button(click 10, Handle = b, Disabled = true), Container(Handle = c))) |> ignore
        Join(a.Activate(), b.Activate(), c.Activate(), clicks.Value)
    "key-order", fun () ->
        let log = List<string>()
        let key name _ =
            log.Add name
            false
        let host = Show(fun () -> Container(Container(AutoFocus = true, OnKeyDown = key "child", OnKeyUp = key "up"), OnKeyDown = key "parent"))
        host.Window.Input.add_PreviewKeyPressed(fun _ _ -> key "preview" ())
        host.Window.Input.add_KeyPressed(fun _ _ -> log.Add "window")
        host.RenderFrame()
        Press(host, Key.A)
        String.Join(" ", log)
    "key-is-handled", fun () ->
        logged (fun log ->
            Container(Container(AutoFocus = true, OnKeyDown = (fun (e: KeyEvent) -> e.Key = Key.A)), OnKeyDown = (fun (e: KeyEvent) -> log $"{e.Key}"; false))) (fun host ->
            host.RenderFrame()
            Press(host, Key.A)
            Press(host, Key.B))
    "key-modifiers-and-repeat", fun () ->
        let log = List<string>()
        let down (e: KeyEvent) =
            log.Add(Join(e.Is(Key.S, KeyModifiers.Primary), e.Is(Key.S, KeyModifiers.Primary, repeat = true), e.Repeat))
            true
        let host = Show(fun () -> Container(AutoFocus = true, OnKeyDown = down))
        host.RenderFrame()
        host.Input.KeyPress(Key.S, KeyModifiers.Primary)
        Wait(host, fun () -> log.Count > 1) |> ignore
        host.Input.KeyRelease Key.S
        host.RenderFrame()
        Join(log[0], "|", log[1])
    "key-with-a-platform-code", fun () ->
        logged (fun log -> Container(AutoFocus = true, OnKeyDown = (fun (e: KeyEvent) -> log $"{e.Key}:{e.PlatformCode}:{e.IsComposing}:{e.TargetEditsText}"; true))) (fun host ->
            host.RenderFrame()
            host.Input.KeyPress(Key.Unknown, KeyModifiers.None, 77)
            host.RenderFrame())
    "input-state", fun () ->
        let host = Show(fun () -> TextEntry(Width = 100, Height = 30))
        let input = host.Window.Input
        let before = Join(input.EditsText, not input.PointerPosition.HasValue)
        Move(host, 10, 10)
        Down(host, 10, 10)
        let held = input.PointerButtons
        Up(host, 10, 10)
        host.Input.KeyPress(Key.ShiftLeft, KeyModifiers.Shift)
        host.RenderFrame()
        Join(before, input.EditsText, N input.PointerPosition.Value.X, held, input.PointerButtons, input.Modifiers = KeyModifiers.Shift)
    "text-input-client", fun () ->
        logged (fun log ->
            let ime = TextIme(log, (fun e -> log $"compose:{e.Text}:{e.SelectionStart}"), fun () -> log "cancel")
            Container(AutoFocus = true, Width = 50, Height = 20, Ime = ime)) (fun host ->
            host.RenderFrame()
            host.Input.SetComposition("ab", 1, 0) |> ignore
            host.RenderFrame()
            host.Input.CancelComposition() |> ignore
            host.RenderFrame()
            host.Input.CommitText "x" |> ignore
            host.RenderFrame())
    "gesture-pan", fun () ->
        let log = List<string>()
        gesture (PanGesture(fun e -> log.Add $"{e.Phase}:{N e.Translation.X}")) (fun host ->
            touch host 1 10 10
            touchMove host 1 30 10
            touchMove host 1 50 10
            touchEnd host 1 50 10)
        String.Join(" ", log)
    "gesture-pinch", fun () ->
        let log = List<string>()
        gesture (TransformGesture(fun e -> log.Add $"{e.Phase}:{N e.Scale}:{N(e.RotationRadians.GetValueOrDefault())}:{e.Source}")) (fun host ->
            touch host 1 50 100
            touch host 2 100 100
            touchMove host 2 150 100
            touchMove host 2 50 200
            touchEnd host 2 50 200
            touchEnd host 1 50 100)
        Join(log[0], Seq.last log, log |> Seq.exists _.Contains(":2:0:"), log |> Seq.exists _.Contains(":2:1.57:"))
    "gesture-long-press", fun () ->
        let log = List<string>()
        let press = LongPressGesture((fun e -> log.Add $"{e.Phase}"), TimeSpan.FromMilliseconds 30L)
        gesture press (fun host ->
            touch host 1 10 10
            host.RenderFrame()
            Wait(host, fun () -> log.Count > 0) |> ignore
            touchEnd host 1 10 10)
        Join(press.Duration.TotalMilliseconds, String.Join(" ", log), LongPressGesture(ignore).Duration.TotalMilliseconds)
    "gesture-double-tap", fun () ->
        let taps = ref 0
        gesture (DoubleTapGesture(fun _ -> taps.Value <- taps.Value + 1)) (fun host ->
            for _ in 1..2 do
                touch host 1 10 10
                host.RenderFrame()
                touchEnd host 1 10 10
                host.RenderFrame())
        $"{taps.Value}"
    "gesture-canceled-by-code", fun () ->
        let log = List<string>()
        let box = ElementHandle()
        let pan = PanGesture(fun e -> log.Add $"{e.Phase}:{e.Reason}")
        let host = Show(fun () ->
            pad (fun pad ->
                pad.Handle <- box
                pad.Gestures <- [| pan |]))
        touch host 1 10 10
        touchMove host 1 50 10
        host.RenderFrame()
        let canceled = box.CancelGestures()
        host.RenderFrame()
        Join(canceled, String.Join(" ", log))
    "touch-scroll", fun () ->
        let box = ElementHandle()
        let clicks = ref 0
        let host = Show(fun () ->
            Container(Button((fun () -> clicks.Value <- clicks.Value + 1), Width = 100, Height = 1000, FlexShrink = 0), Handle = box, Width = 100, Height = 100, OverflowY = Overflow.Scroll))
        touch host 1 50 90
        host.RenderFrame()
        for y in 80 .. -10 .. 40 do
            touchMove host 1 50 y
            host.RenderFrame()
        let held = box.ScrollOffset.Y
        touchEnd host 1 50 40
        host.RenderFrame()
        Join(held > 30.0 && held <= 50.0, clicks.Value)
    "back-and-forward", fun () ->
        let log = List<string>()
        let host = ShowCell(Page())
        let window = host.Window
        use _ = window.RegisterNavigation(NavigationHandler(OnBack = (fun () -> log.Add "first")))
        let second = window.RegisterNavigation(NavigationHandler((fun () -> true), (fun () -> log.Add "second"), (fun () -> false), (fun () -> log.Add "forward")))
        let can = Join(window.CanNavigateBack, window.CanNavigateForward, window.TryNavigateBack(), window.TryNavigateForward())
        Press(host, Key.BrowserBack)
        second.Dispose()
        Down(host, 10, 10, button = PointerButton.Back)
        Up(host, 10, 10, button = PointerButton.Back)
        Join(can, String.Join(" ", log))
    "cursor-and-selection-by-code", fun () ->
        let text = ElementHandle()
        let host = Show(fun () -> Text("one two three", Handle = text, Selectable = true, FontFamily = "Test"))
        text.SelectText(4, 7) |> ignore
        host.RenderFrame()
        let input = host.Window.Input
        let some = input.SelectedText
        input.Execute(TextCommand TextCommandKind.SelectAll) |> ignore
        Join(some, "|", input.SelectedText, "|", input.Selection.Value.Active.Offset)
    "selection-across-elements", fun () ->
        let host = Show(fun () ->
            Column(
                Row(Text("ab", Selectable = true, FontFamily = "Test", Width = 100), Text("cd", Selectable = true, FontFamily = "Test")),
                Text("ef", Selectable = true, FontFamily = "Test")))
        Move(host, 1, 5)
        Down(host, 1, 5)
        Move(host, 390, 30)
        Up(host, 390, 30)
        host.Window.Input.SelectedText.Replace("\t", "<tab>").Replace("\n", "<line>")
]
