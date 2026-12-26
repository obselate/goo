using Goo;
using Goo.Embedding;
using static Kit;

static class Inputs
{
    // Records what each element gets.
    private static string Log(Func<Action<string>, Blob> build, Action<HeadlessWindowHost> act)
    {
        var log = new List<string>();
        var host = Show(() => build(log.Add));
        act(host);
        return string.Join(" ", log);
    }

    private static Container Pad(Action<Container> change)
    {
        var pad = new Container { Width = 200, Height = 200 };
        change(pad);
        return pad;
    }

    private static void Touch(HeadlessWindowHost host, long id, double x, double y) => host.Input.PointerPress(id, PointerDevice.Touch, x, y, PointerButton.Primary, KeyModifiers.None, 1);

    private static void TouchMove(HeadlessWindowHost host, long id, double x, double y) => host.Input.PointerMove(id, PointerDevice.Touch, x, y, KeyModifiers.None, 1);

    private static void TouchEnd(HeadlessWindowHost host, long id, double x, double y) => host.Input.PointerRelease(id, PointerDevice.Touch, x, y, PointerButton.Primary, KeyModifiers.None, 0);

    public static readonly (string, Func<string>)[] Cases =
    [
        ("click-order", () => Log(log => new Container(new Button(() => log("click")) { Width = 50, Height = 50, OnPointerDown = _ => log("down"), OnPointerUp = _ => log("up") }) { OnPointerDown = _ => log("parent-down"), OnPointerUp = _ => log("parent-up"), OnClick = () => log("parent-click") },
            host => Click(host, 10, 10))),
        ("click-outside-the-press", () => Log(log => new Button(() => log("click")) { Width = 50, Height = 50 }, host => { Down(host, 10, 10); Move(host, 100, 100); Up(host, 100, 100); Down(host, 10, 10); Up(host, 12, 12); })),
        ("click-with-other-buttons", () => Log(log => new Button(() => log("click")) { Width = 50, Height = 50, OnPointerDown = e => log($"{e.Button}/{e.Buttons}") }, host =>
        {
            foreach (var button in new[] { PointerButton.Secondary, PointerButton.Middle, PointerButton.Back }) { Down(host, 10, 10, button: button); Up(host, 10, 10, button: button); }
        })),
        ("click-inside-a-link", () => Log(log => new Button(() => log("outer"), new Button(() => log("inner")) { Width = 20, Height = 20 }) { Width = 50, Height = 50 }, host => { Click(host, 25, 25); Click(host, 45, 45); })),
        ("click-under-a-disabled-child", () => Log(log => new Container(new Button(() => log("child")) { Disabled = true, Width = 50, Height = 50 }) { Width = 100, Height = 100, OnClick = () => log("click"), OnPointerDown = e => log($"down:{e.IsFromInteractiveChild}"), OnPointerEnter = _ => log("enter") }, host => Click(host, 10, 10))),
        ("click-count", () => Log(log => Pad(pad => pad.OnPointerDown = e => log($"{e.ClickCount}")), host => { Click(host, 10, 10); Click(host, 10, 10); Click(host, 10, 10); Click(host, 100, 100); })),
        ("prevent-the-click", () => Log(log => new Container(new Button(() => log("click")) { Width = 50, Height = 50, OnPointerUp = e => e.PreventDefault() }, new Button(() => log("click")) { Width = 50, Height = 50, OnPointerDown = e => e.PreventDefault() }), host => { Click(host, 10, 10); Click(host, 10, 60); })),
        ("stop-the-press", () => Log(log => new Container(new Container { Width = 50, Height = 50, OnPointerDown = e => { log("child"); e.StopPropagation(); } }) { Width = 100, Height = 100, OnPointerDown = _ => log("parent"), OnPointerDrag = e => log($"drag:{e.Phase}"), OnClick = () => log("click") },
            host => { Click(host, 10, 10); Down(host, 10, 10); Move(host, 30, 10); Up(host, 30, 10); })),
        ("pointer-positions", () => Log(log => new Container(new Container { Width = 50, Height = 50, OnPointerDown = e => log($"{N(e.Position.X)},{N(e.Position.Y)} {N(e.WindowPosition.X)},{N(e.WindowPosition.Y)} {e.Device} {e.IsPrimary} {N(e.Pressure)}") }) { Padding = 20 }, host => Down(host, 25, 30))),
        ("pointer-in-a-turned-box", () => Log(log => new Container { Width = 100, Height = 50, Margin = 50, Transform = Transform.Rotation(90), OnPointerDown = e => log($"{N(e.Position.X)},{N(e.Position.Y)}") }, host => { Down(host, 100, 30); Up(host, 100, 30); Down(host, 55, 75); })),
        ("pointer-enter-and-leave", () => Log(log => new Container(new Container { Width = 50, Height = 50, OnPointerEnter = _ => log("+child"), OnPointerLeave = _ => log("-child") }) { Width = 100, Height = 100, OnPointerEnter = _ => log("+parent"), OnPointerLeave = _ => log("-parent"), OnPointerMove = _ => log("move") },
            host => { Move(host, 80, 80); Move(host, 10, 10); Move(host, 300, 200); })),
        ("pointer-capture", () => Log(log => new Row(Pad(pad => { pad.OnPointerDown = e => e.Capture(); pad.OnPointerMove = e => log($"{N(e.Position.X)}"); pad.OnPointerUp = _ => log("up"); }), Pad(pad => pad.OnPointerMove = _ => log("other"))), host => { Down(host, 10, 10); Move(host, 300, 10); Up(host, 300, 10); Move(host, 310, 10); })),
        ("pointer-cancel", () => Log(log => Pad(pad => { pad.OnPointerDown = _ => log("down"); pad.OnPointerCancel = _ => log("cancel"); pad.OnClick = () => log("click"); }), host => { Down(host, 10, 10, PointerDevice.Touch); host.Input.PointerCancel(1, PointerDevice.Touch); host.RenderFrame(); Up(host, 10, 10, PointerDevice.Touch); })),
        ("pointer-hits-the-round-shape", () => Log(log => new Container { Width = 100, Height = 100, BorderRadius = 50, OnPointerDown = _ => log("hit") }, host => { Down(host, 3, 3); Up(host, 3, 3); Down(host, 50, 50); })),
        ("pointer-hits-the-top-element", () => Log(log => new Container(new Container { Position = PositionType.Absolute, Width = 50, Height = 50, ZIndex = 1, OnPointerDown = _ => log("top") }, new Container { Position = PositionType.Absolute, Width = 50, Height = 50, OnPointerDown = _ => log("below") }), host => Down(host, 10, 10))),
        ("pointer-outside-the-clip", () => Log(log => new Container(new Container { Width = 100, Height = 100, FlexShrink = 0, OnPointerDown = _ => log("hit") }) { Width = 50, Height = 50, Overflow = Overflow.Hidden }, host => { Down(host, 70, 10); Up(host, 70, 10); Down(host, 10, 10); })),
        ("pointer-passes-a-plain-box", () => Log(log => new Container(new Container { Position = PositionType.Absolute, Width = 50, Height = 50, OnPointerDown = _ => log("below") }, new Container { Position = PositionType.Absolute, Width = 50, Height = 50, BackgroundColor = Color.Black }), host => Down(host, 10, 10))),
        ("hit-test-self", () => Log(log => new Container(new Container { Position = PositionType.Absolute, Width = 50, Height = 50, OnPointerDown = _ => log("below") }, new Container { Position = PositionType.Absolute, Width = 50, Height = 50, HitTestSelf = true }), host => Down(host, 10, 10))),
        ("wheel", () => Log(log => new Container(Pad(pad => pad.OnWheel = e => { log($"{Math.Sign(e.Delta.X)},{Math.Sign(e.Delta.Y)} {N(e.Position.X)}"); })) { OnWheel = _ => log("parent") }, host => Wheel(host, 10, 10, 0, -1))),
        ("wheel-prevented", () =>
        {
            var box = new ElementHandle();
            var host = Show(() => new Container(new Container { Width = 100, Height = 500, FlexShrink = 0, OnWheel = e => e.PreventDefault() }) { Handle = box, Width = 100, Height = 100, OverflowY = Overflow.Scroll });
            Wheel(host, 10, 10, 0, -1);
            return N(box.ScrollOffset.Y);
        }),
        ("drag", () => Log(log => Pad(pad => pad.OnPointerDrag = e => log($"{e.Phase}:{N(e.Translation.X)}:{N(e.Delta.X)}")), host => { Down(host, 10, 10); Move(host, 11, 10); Move(host, 30, 10); Move(host, 40, 10); Up(host, 40, 10); })),
        ("drag-along-one-axis", () => Log(log => Pad(pad => { pad.PointerDragAxis = LayoutAxis.Horizontal; pad.PointerDragThreshold = 10; pad.OnPointerDrag = e => log($"{e.Phase}"); }), host => { Down(host, 10, 10); Move(host, 10, 100); Move(host, 15, 100); Move(host, 30, 100); Up(host, 30, 100); })),
        ("drag-prevents-the-click", () => Log(log => Pad(pad => { pad.OnPointerDrag = _ => { }; pad.OnClick = () => log("click"); }), host => { Down(host, 10, 10); Move(host, 50, 10); Up(host, 50, 10); Click(host, 10, 10); })),
        ("drag-canceled", () => Log(log => Pad(pad => pad.OnPointerDrag = e => log($"{e.Phase}:{e.Reason}")), host => { Down(host, 10, 10); Move(host, 50, 10); host.Input.FocusLost(); host.RenderFrame(); })),
        ("drop", () => Log(log => new Row(
            Pad(pad => pad.DragSource = new DragSource(_ => new DragData("item", DragEffect.Copy | DragEffect.Move), e => log($"end:{e.Kind}:{e.Effect}"))),
            Pad(pad => pad.DropTarget = new DropTarget(e => (string)e.Data.Value == "item" ? DragEffect.Copy : DragEffect.None, e => { if (e.Kind != DragEventKind.Move) log($"{e.Kind}:{N(e.Position.X)}"); }))),
            host => { Down(host, 10, 10); Move(host, 100, 10); Move(host, 250, 10); Move(host, 260, 10); Up(host, 260, 10); })),
        ("drop-both-effects", () => Log(log => new Row(Pad(pad => pad.DragSource = new DragSource(_ => new DragData("item", DragEffect.Copy | DragEffect.Move), e => log($"{e.Effect}"))), Pad(pad => pad.DropTarget = new DropTarget(_ => DragEffect.Copy | DragEffect.Move))),
            host => { Down(host, 10, 10); Move(host, 100, 10); Move(host, 250, 10); Up(host, 250, 10); })),
        ("drop-refused", () => Log(log => new Row(Pad(pad => pad.DragSource = new DragSource(_ => new DragData("item", DragEffect.Move), e => log($"end:{e.Kind}"))), Pad(pad => pad.DropTarget = new DropTarget(_ => DragEffect.Copy, _ => log("changed")))),
            host => { Down(host, 10, 10); Move(host, 100, 10); Move(host, 250, 10); Up(host, 250, 10); })),
        ("drop-on-the-parent", () => Log(log =>
        {
            Blob Target(bool stops) => new Container(Pad(pad => { pad.Width = 50; pad.Height = 50; pad.DropTarget = new DropTarget(_ => DragEffect.None, null, stops); })) { Width = 100, Height = 200, DropTarget = new DropTarget(_ => DragEffect.Copy, e => { if (e.Kind == DragEventKind.Drop) log($"parent:{stops}"); }) };
            return new Row(Pad(pad => pad.DragSource = new DragSource(_ => new DragData("item", DragEffect.Copy))), Target(false), Target(true));
        }, host => { foreach (var x in new[] { 210, 310 }) { Down(host, 10, 10); Move(host, 100, 10); Move(host, x, 10); Up(host, x, 10); } })),
        ("drop-with-the-keyboard", () =>
        {
            ElementHandle from = new(), to = new();
            var log = "";
            var host = Show(() => new Row(
                new Container { Handle = from, Width = 50, Height = 50, DragSource = new DragSource(e => { log += $"start:{e.IsPointer} "; return new DragData("item", DragEffect.Copy); }, e => log += $"end:{e.Kind}") },
                new Container { Handle = to, Width = 50, Height = 50, DropTarget = new DropTarget(_ => DragEffect.Copy, e => log += $"{e.Kind} ") }));
            var steps = Join(host.Input.BeginDrag(from), host.Input.UpdateDrag(to), host.Input.DropDrag(), host.Input.CancelDrag());
            return Join(steps, log);
        }),
        ("drop-after-the-source-is-gone", () =>
        {
            var log = "";
            var shown = new State<bool>(true);
            var host = Show(() => new Container(shown.Value ? Pad(pad => pad.DragSource = new DragSource(_ => new DragData("item", DragEffect.Copy), e => log += $"{e.Kind}")) : new Text("a")));
            Down(host, 10, 10);
            Move(host, 100, 10);
            shown.Value = false;
            Frames(host, 2);
            return log;
        }),
        ("focus-order", () =>
        {
            ElementHandle[] all = [new(), new(), new(), new()];
            var host = Show(() => new Column(new Button { Handle = all[0] }, new Button { Handle = all[1], TabStop = false }, new Button { Handle = all[2], Disabled = true }, new Container { Handle = all[3], Focusable = true }));
            var log = "";
            for (var i = 0; i < 3; i++) { Press(host, Key.Tab); log += Array.FindIndex(all, h => h.IsFocused); }
            Press(host, Key.Tab, KeyModifiers.Shift);
            return Join(log, Array.FindIndex(all, h => h.IsFocused), all[1].Focus(), all[2].Focus());
        }),
        ("focus-events", () =>
        {
            ElementHandle a = new(), b = new();
            return Log(log => new Container(new Button { Handle = a, OnFocus = _ => log("+a"), OnBlur = _ => log("-a") }, new Button { Handle = b, OnFocus = e => { log("+b"); e.StopPropagation(); } }) { OnFocus = _ => log("+parent"), OnBlur = _ => log("-parent") },
                host => { a.Focus(); host.RenderFrame(); b.Focus(); host.RenderFrame(); host.Window!.Input.ClearFocus(); host.RenderFrame(); });
        }),
        ("focus-is-visible-after-keys", () =>
        {
            var button = new ElementHandle();
            var host = Show(() => new Button { Handle = button, Width = 50, Height = 50 });
            Click(host, 10, 10);
            var mouse = Join(button.IsFocused, button.IsFocusVisible);
            host.Window!.Input.ClearFocus();
            Press(host, Key.Tab);
            return Join(mouse, button.IsFocused, button.IsFocusVisible);
        }),
        ("autofocus-runs-once", () =>
        {
            var box = new ElementHandle();
            var page = new Page(() => new Column(new Button(), new Container { Handle = box, AutoFocus = true }));
            var host = Show(page);
            host.RenderFrame();
            var first = box.IsFocused;
            host.Window!.Input.ClearFocus();
            page.Redraw();
            Frames(host, 2);
            return Join(first, box.IsFocused);
        }),
        ("focus-returns-with-the-window", () =>
        {
            var button = new ElementHandle();
            var host = Show(() => new Row(new Button(), new Button { Handle = button }));
            button.Focus();
            host.RenderFrame();
            host.SetFocused(false);
            host.RenderFrame();
            var away = Join(button.IsFocused, host.Window!.IsFocused);
            host.SetFocused(true);
            Frames(host, 2);
            return Join(away, button.IsFocused, host.Window.IsFocused);
        }),
        ("focus-by-direction", () =>
        {
            ElementHandle[] all = [new(), new(), new(), new()];
            Blob Make(int i) => new Button { Handle = all[i], Width = 50, Height = 50, FocusNavigation = i == 0 ? new FocusNavigation(null, left: all[3]) : null };
            var host = Show(() => new Column(new Row(Make(0), Make(1)), new Row(Make(2), Make(3))));
            all[0].Focus();
            host.RenderFrame();
            string At() { host.RenderFrame(); return $"{Array.FindIndex(all, h => h.IsFocused)}"; }
            Press(host, Key.Right);
            var off = At();
            host.Window!.Input.DirectionalFocus = true;
            var log = "";
            foreach (var key in new[] { Key.Right, Key.Down, Key.Left, Key.Up, Key.Left }) { Press(host, key); log += At(); }
            return Join(off, log, host.Window.Input.MoveFocus(FocusDirection.Up), At());
        }),
        ("focus-scope", () =>
        {
            ElementHandle outside = new(), first = new(), second = new();
            var open = new State<bool>(false);
            var host = Show(() => new Column(new Button { Handle = outside }, open.Value ? new Container(new Button { Handle = first }, new Button { Handle = second }) { FocusScope = new FocusScopeOptions(true) } : new Container()));
            outside.Focus();
            host.RenderFrame();
            open.Value = true;
            Frames(host, 2);
            var log = $"{first.IsFocused}";
            Press(host, Key.Tab);
            Press(host, Key.Tab);
            log += $" {first.IsFocused} {outside.Focus()}";
            open.Value = false;
            Frames(host, 2);
            return Join(log, outside.IsFocused);
        }),
        ("focus-target", () =>
        {
            ElementHandle owner = new(), a = new(), b = new();
            var host = Show(() => new Container(new Container { Handle = a, Width = 50, Height = 50, FocusStyle = new Style { BackgroundColor = Color.Rgb(255, 0, 0) } }, new Container { Handle = b, Width = 50, Height = 50, FocusStyle = new Style { BackgroundColor = Color.Rgb(0, 0, 255) } }) { Handle = owner, Focusable = true, FocusTarget = a, BackgroundColor = Color.White });
            Press(host, Key.Tab);
            var picture = host.Capture();
            var before = Join(Pixel(picture, 10, 10), Pixel(picture, 10, 60));
            owner.SetFocusTarget(b);
            host.RenderFrame();
            picture = host.Capture();
            return Join(before, Pixel(picture, 10, 10), Pixel(picture, 10, 60), owner.IsFocused, b.IsFocused, b.IsFocusVisible);
        }),
        ("keys-that-click", () => string.Join(" ", new[] { Key.Enter, Key.KeypadEnter, Key.Space, Key.Select, Key.GamepadA, Key.A }.Select(key =>
        {
            var clicks = 0;
            var host = Show(() => new Container { AutoFocus = true, Width = 50, Height = 50, OnClick = () => clicks++ });
            host.RenderFrame();
            Press(host, key);
            return $"{key}:{clicks}";
        }))),
        ("escape-cancels-a-held-key", () =>
        {
            var clicks = 0;
            var host = Show(() => new Button(() => clicks++) { AutoFocus = true });
            host.RenderFrame();
            host.Input.KeyPress(Key.Space, KeyModifiers.None);
            host.Input.KeyPress(Key.Escape, KeyModifiers.None);
            host.Input.KeyRelease(Key.Escape);
            host.Input.KeyRelease(Key.Space);
            host.RenderFrame();
            return $"{clicks}";
        }),
        ("activate", () =>
        {
            ElementHandle a = new(), b = new(), c = new();
            var clicks = 0;
            var host = Show(() => new Row(new Container { Handle = a, OnClick = () => clicks++ }, new Button(() => clicks += 10) { Handle = b, Disabled = true }, new Container { Handle = c }));
            return Join(a.Activate(), b.Activate(), c.Activate(), clicks);
        }),
        ("key-order", () =>
        {
            var log = "";
            var host = Show(() => new Container(new Container { AutoFocus = true, OnKeyDown = _ => { log += "child "; return false; }, OnKeyUp = _ => { log += "up"; return false; } }) { OnKeyDown = _ => { log += "parent "; return false; } });
            host.Window!.Input.PreviewKeyPressed += (_, _) => { log += "preview "; return false; };
            host.Window.Input.KeyPressed += (_, _) => log += "window ";
            host.RenderFrame();
            Press(host, Key.A);
            return log;
        }),
        ("key-is-handled", () => Log(log => new Container(new Container { AutoFocus = true, OnKeyDown = e => e.Key == Key.A }) { OnKeyDown = e => { log($"{e.Key}"); return false; } }, host => { host.RenderFrame(); Press(host, Key.A); Press(host, Key.B); })),
        ("key-modifiers-and-repeat", () =>
        {
            var log = new List<string>();
            var host = Show(() => new Container { AutoFocus = true, OnKeyDown = e => { log.Add(Join(e.Is(Key.S, KeyModifiers.Primary), e.Is(Key.S, KeyModifiers.Primary, repeat: true), e.Repeat)); return true; } });
            host.RenderFrame();
            host.Input.KeyPress(Key.S, KeyModifiers.Primary);
            Wait(host, () => log.Count > 1);
            host.Input.KeyRelease(Key.S);
            host.RenderFrame();
            return Join(log[0], "|", log[1]);
        }),
        ("key-with-a-platform-code", () => Log(log => new Container { AutoFocus = true, OnKeyDown = e => { log($"{e.Key}:{e.PlatformCode}:{e.IsComposing}:{e.TargetEditsText}"); return true; } }, host => { host.RenderFrame(); host.Input.KeyPress(Key.Unknown, KeyModifiers.None, 77); host.RenderFrame(); })),
        ("input-state", () =>
        {
            var host = Show(() => new TextEntry { Width = 100, Height = 30 });
            var input = host.Window!.Input;
            var before = Join(input.EditsText, input.PointerPosition is null);
            Move(host, 10, 10);
            Down(host, 10, 10);
            var held = input.PointerButtons;
            Up(host, 10, 10);
            host.Input.KeyPress(Key.ShiftLeft, KeyModifiers.Shift);
            host.RenderFrame();
            return Join(before, input.EditsText, N(input.PointerPosition!.Value.X), held, input.PointerButtons, input.Modifiers == KeyModifiers.Shift);
        }),
        ("text-input-client", () => Log(log => new Container { AutoFocus = true, Width = 50, Height = 20, Ime = new TextIme(log, e => log($"compose:{e.Text}:{e.SelectionStart}"), () => log("cancel")) }, host =>
        {
            host.RenderFrame();
            host.Input.SetComposition("ab", 1, 0);
            host.RenderFrame();
            host.Input.CancelComposition();
            host.RenderFrame();
            host.Input.CommitText("x");
            host.RenderFrame();
        })),
        ("gesture-pan", () => { var pan = ""; var gesture = new PanGesture(e => pan += $"{e.Phase}:{N(e.Translation.X)} "); Gesture(gesture, host => { Touch(host, 1, 10, 10); TouchMove(host, 1, 30, 10); TouchMove(host, 1, 50, 10); TouchEnd(host, 1, 50, 10); }); return pan.TrimEnd(); }),
        ("gesture-pinch", () =>
        {
            var log = new List<string>();
            var gesture = new TransformGesture(e => log.Add($"{e.Phase}:{N(e.Scale)}:{N(e.RotationRadians ?? 0)}:{e.Source}"));
            Gesture(gesture, host => { Touch(host, 1, 50, 100); Touch(host, 2, 100, 100); TouchMove(host, 2, 150, 100); TouchMove(host, 2, 50, 200); TouchEnd(host, 2, 50, 200); TouchEnd(host, 1, 50, 100); });
            return Join(log[0], log[^1], log.Any(line => line.Contains(":2:0:")), log.Any(line => line.Contains(":2:1.57:")));
        }),
        ("gesture-long-press", () =>
        {
            var log = "";
            var gesture = new LongPressGesture(e => log += $"{e.Phase} ", TimeSpan.FromMilliseconds(30));
            Gesture(gesture, host => { Touch(host, 1, 10, 10); host.RenderFrame(); Wait(host, () => log != ""); TouchEnd(host, 1, 10, 10); });
            return Join(gesture.Duration.TotalMilliseconds, log.TrimEnd(), new LongPressGesture(_ => { }).Duration.TotalMilliseconds);
        }),
        ("gesture-double-tap", () => { var taps = 0; Gesture(new DoubleTapGesture(_ => taps++), host => { for (var i = 0; i < 2; i++) { Touch(host, 1, 10, 10); host.RenderFrame(); TouchEnd(host, 1, 10, 10); host.RenderFrame(); } }); return $"{taps}"; }),
        ("gesture-canceled-by-code", () =>
        {
            var log = "";
            var box = new ElementHandle();
            var gesture = new PanGesture(e => log += $"{e.Phase}:{e.Reason} ");
            var host = Show(() => Pad(pad => { pad.Handle = box; pad.Gestures = [gesture]; }));
            Touch(host, 1, 10, 10);
            TouchMove(host, 1, 50, 10);
            host.RenderFrame();
            var canceled = box.CancelGestures();
            host.RenderFrame();
            return Join(canceled, log.TrimEnd());
        }),
        ("touch-scroll", () =>
        {
            var box = new ElementHandle();
            var clicks = 0;
            var host = Show(() => new Container(new Button(() => clicks++) { Width = 100, Height = 1000, FlexShrink = 0 }) { Handle = box, Width = 100, Height = 100, OverflowY = Overflow.Scroll });
            Touch(host, 1, 50, 90);
            host.RenderFrame();
            for (var y = 80; y >= 40; y -= 10) { TouchMove(host, 1, 50, y); host.RenderFrame(); }
            var held = box.ScrollOffset.Y;
            TouchEnd(host, 1, 50, 40);
            host.RenderFrame();
            return Join(held > 30 && held <= 50, clicks);
        }),
        ("back-and-forward", () =>
        {
            var log = "";
            var host = Show(new Page());
            var window = host.Window!;
            using var first = window.RegisterNavigation(new NavigationHandler { OnBack = () => log += "first " });
            var second = window.RegisterNavigation(new NavigationHandler(() => true, () => log += "second ", () => false, () => log += "forward "));
            var can = Join(window.CanNavigateBack, window.CanNavigateForward, window.TryNavigateBack(), window.TryNavigateForward());
            Press(host, Key.BrowserBack);
            second.Dispose();
            Down(host, 10, 10, button: PointerButton.Back);
            Up(host, 10, 10, button: PointerButton.Back);
            return Join(can, log.TrimEnd());
        }),
        ("cursor-and-selection-by-code", () =>
        {
            var text = new ElementHandle();
            var host = Show(() => new Text("one two three") { Handle = text, Selectable = true, FontFamily = "Test" });
            text.SelectText(4, 7);
            host.RenderFrame();
            var some = host.Window!.Input.SelectedText;
            host.Window.Input.Execute(new TextCommand(TextCommandKind.SelectAll));
            return Join(some, "|", host.Window.Input.SelectedText, "|", host.Window.Input.Selection!.Value.Active.Offset);
        }),
        ("selection-across-elements", () =>
        {
            var host = Show(() => new Column(new Row(new Text("ab") { Selectable = true, FontFamily = "Test", Width = 100 }, new Text("cd") { Selectable = true, FontFamily = "Test" }), new Text("ef") { Selectable = true, FontFamily = "Test" }));
            Move(host, 1, 5);
            Down(host, 1, 5);
            Move(host, 390, 30);
            Up(host, 390, 30);
            return host.Window!.Input.SelectedText.Replace("\t", "<tab>").Replace("\n", "<line>");
        }),
    ];

    // Runs touches over a box with one gesture.
    private static void Gesture(GestureRecognizer gesture, Action<HeadlessWindowHost> act)
    {
        var host = Show(() => Pad(pad => pad.Gestures = [gesture]));
        act(host);
        host.RenderFrame();
    }
}
