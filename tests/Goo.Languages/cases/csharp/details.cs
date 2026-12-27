using System.Text;
using Goo;
using Goo.Embedding;
using static Kit;

// What events, models and options carry, and calls that no other file makes.
static class Details
{
    private static readonly Color Red = Color.Rgb(255, 0, 0), Blue = Color.Rgb(0, 0, 255);
    private const string Assets = "../../../Goo.Tests/Assets";

    private static string At(Point point) => $"{N(point.X)},{N(point.Y)}";

    // The properties that a change of all properties at once moves when only one is named.
    private static string Only(TransitionProperty name)
    {
        var box = new ElementHandle();
        var big = false;
        var page = new Page(() => new Container(new Container
        {
            Handle = box, Position = PositionType.Absolute, Width = big ? 200 : 100, Height = big ? 200 : 100, Left = big ? 100 : 0, Top = big ? 100 : 0, Padding = big ? 40 : 0,
            TransitionDuration = TimeSpan.FromSeconds(1), TransitionProperties = [name]
        }) { Width = 400, Height = 300 });
        var host = Show(page);
        big = true;
        page.Redraw();
        Frames(host, 30);
        string Part(double value, double from, double to) => value == to ? "" : value == from ? "?" : "~";
        return $"{name}:{Part(box.BorderBox.X, 0, 100)}x{Part(box.BorderBox.Y, 0, 100)}y{Part(box.BorderBox.Width, 100, 200)}w{Part(box.BorderBox.Height, 100, 200)}h{Part(box.ContentBox.X - box.BorderBox.X, 0, 40)}p";
    }

    public static readonly (string, Func<string>)[] Cases =
    [
        ("each-cursor-reaches-the-window", () =>
        {
            var seen = new List<Cursor>();
            foreach (var cursor in Enum.GetValues<Cursor>())
            {
                using var host = Windows.Open(() => new Container { Width = 50, Height = 50, Cursor = cursor });
                host.Input.PointerMove(1, PointerDevice.Mouse, 10, 10, KeyModifiers.None, 0);
                host.Pump();
                if (host.Shown == cursor) seen.Add(cursor);
            }
            return string.Join(" ", seen);
        }),
        ("only-the-named-property-changes-over-time", () => string.Join(" ", new[] { TransitionProperty.All, TransitionProperty.Left, TransitionProperty.Top, TransitionProperty.Width, TransitionProperty.Height, TransitionProperty.Padding, TransitionProperty.PaddingLeft, TransitionProperty.Opacity }.Select(Only))),
        ("each-action-reaches-the-page", () =>
        {
            var seen = new List<AccessibilityAction>();
            var all = Enum.GetValues<AccessibilityAction>();
            var host = Show(() => new Container { AccessibilityRole = AccessibilityRole.Slider, Accessibility = new Accessibility { Actions = all, OnAction = request => { seen.Add(request.Action); return true; } } });
            var node = host.Find(AccessibilityRole.Slider)!;
            foreach (var action in all)
                host.PerformAccessibilityAction(node.Id, action switch { AccessibilityAction.SetValue => AccessibilityActionRequest.SetValue("a"), AccessibilityAction.SetSelection => AccessibilityActionRequest.SetSelection(0, 1), AccessibilityAction.Scroll => AccessibilityActionRequest.Scroll(1, 2), _ => new AccessibilityActionRequest(action) });
            return Join(node.Actions.Count, string.Join(" ", seen));
        }),
        ("reader-links", () =>
        {
            var handle = new ElementHandle();
            ElementHandle[] one = [handle];
            var host = Show(() => new Column(new Text("a") { Handle = handle }, new Container { AccessibilityRole = AccessibilityRole.Dialog, Accessibility = new Accessibility { Modal = false, MultiSelectable = true, Relationships = new AccessibilityRelationships { Controls = one, Owns = one, FlowTo = one, ErrorMessage = one, ActiveDescendant = handle } } }));
            var id = host.Find(AccessibilityRole.Text)!.Id;
            var node = host.Find(AccessibilityRole.Dialog)!;
            var links = node.Relationships;
            return Join(links.Controls.Single() == id, links.Owns.Single() == id, links.FlowTo.Single() == id, links.ErrorMessage.Single() == id, links.ActiveDescendant == id, node.Modal, node.MultiSelectable);
        }),
        ("accessibility-defaults", () =>
        {
            var a = new Accessibility();
            return Join(a.Role, a.Checked is null, a.Selected is null, a.Expanded is null, a.Required is null, a.Invalid is null, a.Busy is null, a.Level is null, a.PositionInSet is null, a.SizeOfSet is null, a.RowIndex is null, a.ColumnIndex is null, a.RowCount is null, a.ColumnCount is null, a.Orientation is null, a.HasPopup is null, a.Live, a.Atomic is null, a.Hidden, a.Actions.Count, a.OnAction is null);
        }),
        ("drag-carries", () =>
        {
            var log = new List<string>();
            var host = Show(() => new Row(
                new Container { Width = 100, Height = 100, DragSource = new DragSource(e => { log.Add($"start:{At(e.Position)}:{At(e.WindowPosition)}:{e.Device}:{e.IsPointer}"); return new DragData("item", DragEffect.Move); }, e => log.Add($"end:{e.Kind}:{e.Effect}:{e.SourceRemovalRequired}")) },
                new Container { Width = 100, Height = 100, DropTarget = new DropTarget(e => e.AllowedEffects, e => { if (e.Kind is DragEventKind.Enter or DragEventKind.Drop) log.Add($"{e.Kind}:{At(e.Position)}:{At(e.WindowPosition)}:{e.AllowedEffects}:{e.Effect}:{e.IsPointer}:{e.Device}:{e.IsPreview}:{e.Data.AllowedEffects}"); }, true) { Formats = ["text/custom"] } }));
            Down(host, 10, 10);
            Move(host, 50, 10);
            Move(host, 150, 20);
            Move(host, 160, 20);
            Up(host, 160, 20);
            return string.Join(" ", log);
        }),
        ("pointer-drag-carries", () =>
        {
            var log = new List<string>();
            var host = Show(() => new Container(new Container { MarginStart = 100, Width = 100, Height = 100, OnPointerDrag = e => { log.Add($"{e.Phase}:{At(e.Position)}:{At(e.WindowPosition)}:{e.Device}:{e.PointerId}:{e.IsOverTarget}"); e.PreventDefault(); e.StopPropagation(); } }) { OnPointerDrag = _ => log.Add("parent") });
            Down(host, 110, 10);
            Move(host, 150, 10);
            Move(host, 350, 10);
            Up(host, 350, 10);
            return string.Join(" ", log);
        }),
        ("pointer-carries", () =>
        {
            var log = new List<string>();
            var host = Show(() => new Container { Width = 100, Height = 100, OnPointerMove = e => log.Add($"{At(e.Delta)}:{e.Buttons}:{e.IsPrimary}:{e.Pressure}:{e.Modifiers == KeyModifiers.Shift}"), OnPointerDown = e => { e.Capture(); e.ReleaseCapture(); } });
            host.Input.PointerMove(1, PointerDevice.Pen, 10, 10, KeyModifiers.Shift, 0.5f);
            host.Input.PointerMove(1, PointerDevice.Pen, 15, 12, KeyModifiers.Shift, 0.5f);
            host.RenderFrame();
            Down(host, 15, 12);
            Move(host, 300, 12);
            return string.Join(" ", log);
        }),
        ("wheel-carries", () =>
        {
            var log = "";
            var host = Show(() => new Container(new Container { MarginStart = 50, Width = 100, Height = 100, OnWheel = e => { log += $"{At(e.Position)} {At(e.WindowPosition)} {At(e.Delta)} {e.Modifiers == KeyModifiers.Ctrl} "; e.StopPropagation(); } }) { OnWheel = _ => log += "parent" });
            host.Input.PointerWheel(60, 10, 0, -2, KeyModifiers.Ctrl);
            host.RenderFrame();
            return log.TrimEnd();
        }),
        ("key-stops-before-the-parent", () =>
        {
            var log = "";
            var host = Show(() => new Container(new Container { Focusable = true, AutoFocus = true, OnKeyDown = e => { log += "child "; if (e.Key == Key.A) e.StopPropagation(); if (e.Key == Key.B) e.PreventDefault(); return false; } }) { OnKeyDown = _ => { log += "parent "; return false; } });
            host.RenderFrame();
            Press(host, Key.A);
            Press(host, Key.B);
            Press(host, Key.C);
            return log.TrimEnd();
        }),
        ("gestures-carry", () =>
        {
            string Last(Func<List<string>, GestureRecognizer> gesture, params (long Finger, double X)[] moves)
            {
                var log = new List<string>();
                var one = gesture(log);
                var host = Show(() => new Container(new Container { MarginStart = 50, Width = 200, Height = 200, Gestures = [one] }));
                foreach (var finger in moves.Select(m => m.Finger).Distinct()) { host.Input.PointerPress(finger, PointerDevice.Touch, 100 * finger, 100, PointerButton.Primary, KeyModifiers.None, 1); host.RenderFrame(); }
                foreach (var (finger, x) in moves) { host.Input.PointerMove(finger, PointerDevice.Touch, x, 100, KeyModifiers.None, 1); host.RenderFrame(); }
                return log[^1];
            }
            return Join(Last(log => new PanGesture(e => log.Add($"{e.Phase}:{At(e.Position)}:{At(e.WindowPosition)}:{At(e.Delta)}")), (1, 150), (1, 160)),
                Last(log => new TransformGesture(e => log.Add($"{e.Phase}:{At(e.Center)}:{At(e.WindowCenter)}:{At(e.Translation)}")), (1, 60), (2, 240)));
        }),
        ("gesture-made-in-build", () =>
        {
            var log = new List<string>();
            var host = Show(() => new Container { Width = 200, Height = 200, Gestures = [new PanGesture(e => log.Add($"{e.Phase}:{e.Reason}"))] });
            host.Input.PointerPress(1, PointerDevice.Touch, 10, 10, PointerButton.Primary, KeyModifiers.None, 1);
            foreach (var x in new[] { 60, 100, 140 }) { host.Input.PointerMove(1, PointerDevice.Touch, x, 10, KeyModifiers.None, 1); host.RenderFrame(); }
            host.Input.PointerRelease(1, PointerDevice.Touch, 140, 10, PointerButton.Primary, KeyModifiers.None, 0);
            return string.Join(" ", log);
        }),
        ("event-models", () =>
        {
            var back = new BackGestureProgress(0.5, BackSwipeEdge.Left, 1, 2);
            var pan = new PanGestureEvent(GesturePhase.Changed, new Point(1, 2), new Point(3, 4), new Point(5, 6), new Point(7, 8), GestureCancelReason.None);
            var press = new PressGestureEvent(GesturePhase.Started, new Point(1, 2), new Point(3, 4), GestureCancelReason.FocusLost);
            var tap = new TapGestureEvent(new Point(1, 2), new Point(3, 4));
            var candidates = new TextCandidateEvent(["a", "b"], 1, true);
            var composition = new TextCompositionEvent("abc", 1, 2);
            return Join(back.Progress, back.Edge, back.TouchX, back.TouchY, At(pan.Delta), At(pan.Translation), pan.Reason, press.Reason, At(press.WindowPosition), At(tap.Position), At(tap.WindowPosition), candidates.Candidates.Count, candidates.SelectedCandidate, candidates.Horizontal, composition.Text, composition.SelectionStart, composition.SelectionLength);
        }),
        ("focus-order-by-hand", () =>
        {
            ElementHandle one = new(), two = new(), three = new();
            var host = Show(() => new Column(new Button { Handle = one, Height = 20, FocusNavigation = new FocusNavigation(true, down: three) }, new Button { Handle = two, Height = 20 }, new Button { Handle = three, Height = 20, FocusNavigation = new FocusNavigation(true, up: one, left: two, right: two) }));
            one.Focus();
            host.RenderFrame();
            string After(Key key) { Press(host, key); return one.IsFocused ? "one" : two.IsFocused ? "two" : three.IsFocused ? "three" : "none"; }
            return Join(After(Key.Down), After(Key.Left), After(Key.Down), After(Key.Up));
        }),
        ("focus-scope-by-code", () =>
        {
            ElementHandle outside = new(), box = new(), inside = new();
            var host = Show(() => new Column(new Button { Handle = outside, Height = 20 }, new Container(new Button { Height = 20 }, new Button { Handle = inside, Height = 20 }) { Handle = box, Focusable = true }));
            outside.Focus();
            host.RenderFrame();
            var scope = box.FocusScope(new FocusScopeOptions(true, true, inside));
            Frames(host, 2);
            var log = Join(scope.IsActive, scope.Order > 0, inside.IsFocused);
            scope.Close();
            Frames(host, 2);
            return Join(log, scope.IsActive, outside.IsFocused);
        }),
        ("list-source-sees-the-list", () =>
        {
            var log = new List<string>();
            var list = new ElementHandle();
            var host = Show(() => new Virtual(new Watcher(log)) { Handle = list, Width = 100, Height = 100, RowGap = 3, ColumnGap = 4, FlexDirection = FlexDirection.Column, FlexWrap = FlexWrap.NoWrap });
            Frames(host, 2);
            return log[^1];
        }),
        ("alignment-in-each-box", () => string.Join(" ", new Func<ElementHandle, Element>[]
        {
            h => new Row(new Container { Handle = h, Width = 10, Height = 10 }) { Width = 100, Height = 50, JustifyContent = JustifyContent.End, AlignItems = AlignItems.Center },
            h => new Column(new Container { Handle = h, Width = 10, Height = 10 }) { Width = 100, Height = 50, JustifyContent = JustifyContent.End, AlignItems = AlignItems.Center },
            h => new Button(new Container { Handle = h, Width = 10, Height = 10 }) { Width = 100, Height = 50, JustifyContent = JustifyContent.End, AlignItems = AlignItems.Center, FlexDirection = FlexDirection.Row },
            h => new Portal(new Container { Handle = h, Width = 10, Height = 10 }) { Position = PositionType.Absolute, Left = 0, Top = 0, Width = 100, Height = 50, JustifyContent = JustifyContent.End, AlignItems = AlignItems.Center, FlexDirection = FlexDirection.Row }
        }.Select(build => { var handle = new ElementHandle(); return Boxes(() => new Container(build(handle)) { AlignItems = AlignItems.Start }, handle); }))),
        ("layout-and-wrap-in-each-box", () => string.Join(" ", new Func<Blob[], Element>[]
        {
            c => new Row(c) { Width = 20, FlexWrap = FlexWrap.Wrap, RowGap = 5, ColumnGap = 1 }, c => new Button(c) { Width = 20, FlexDirection = FlexDirection.Row, FlexWrap = FlexWrap.Wrap, RowGap = 5, ColumnGap = 1 }, c => new Portal(c) { Width = 20, Position = PositionType.Absolute, FlexDirection = FlexDirection.Row, FlexWrap = FlexWrap.Wrap, RowGap = 5, ColumnGap = 1 },
            c => new Row(c) { Width = 20, Layout = new Overlay(LayoutAlign.End) }, c => new Column(c) { Width = 20, Layout = new Overlay(LayoutAlign.End) }, c => new Button(c) { Width = 20, Layout = new Overlay(LayoutAlign.End) }, c => new Portal(c) { Width = 20, Position = PositionType.Absolute, Layout = new Overlay(LayoutAlign.End) }
        }.Select(build => { var handle = new ElementHandle(); return Boxes(() => new Container(build([new Container { Width = 15, Height = 10 }, new Container { Handle = handle, Width = 15, Height = 10 }])) { AlignItems = AlignItems.Start }, handle); }))),
        ("scrollbar-values", () =>
        {
            var bar = new Scrollbar { Visibility = ScrollbarVisibility.Always, Thickness = 1, ThumbThickness = 2, Radius = 3, Inset = 4, HitThickness = 5, MinThumbLength = 6, ThumbColor = Red, ThumbHoverColor = Blue, ThumbActiveColor = Blue, TrackColor = Red, TrackHoverColor = Blue, HideDelay = TimeSpan.FromSeconds(7), FadeDuration = TimeSpan.FromSeconds(8), ReserveSpace = true };
            var next = new Scrollbar(bar) { Thickness = 9 };
            return Join(next.Visibility, next.Thickness, next.ThumbThickness, next.Radius, next.Inset, next.HitThickness, next.MinThumbLength, next.ThumbColor == Red, next.ThumbHoverColor == Blue, next.ThumbActiveColor == Blue, next.TrackColor == Red, next.TrackHoverColor == Blue, next.HideDelay, next.FadeDuration, next.ReserveSpace);
        }),
        ("theme-values", () =>
        {
            Style a = new(), b = new();
            var dark = new Theme();
            var font = FontSource.FromPath("Test", $"{Assets}/VendSans-VariableFont_wght.ttf");
            var theme = new Theme { Container = a, Button = b, Text = a, TextEntry = b, TextEditor = a, Shape = b, Svg = a, Image = b, Virtual = a, Portal = b, GpuSurface = a, Dark = dark, HighContrast = dark, Fonts = [font], Backdrop = WindowBackdrop.Mica, BackdropFallbackColor = Red, ContentUnderTitlebar = true };
            theme.SetClass("x", a);
            return Join(theme.Container == a, theme.Button == b, theme.Text == a, theme.TextEntry == b, theme.TextEditor == a, theme.Shape == b, theme.Svg == a, theme.Image == b, theme.Virtual == a, theme.Portal == b, theme.GpuSurface == a, theme.Dark == dark, theme.HighContrast == dark, theme.Fonts!.Single().Family, theme.Backdrop, theme.BackdropFallbackColor == Red, theme.ContentUnderTitlebar, theme.Classes["x"] == a, new Theme { BasedOn = theme }.BasedOn == theme);
        }),
        ("theme-change-with-an-overlay", () =>
        {
            var log = new List<string>();
            var host = Show(() => new Container { Flex = 1 });
            var window = host.Window!;
            window.Theme = new Theme { Container = new Style { BackgroundColor = Color.Black } };
            host.RenderFrame();
            window.SetTheme(new Theme { Container = new Style { BackgroundColor = Color.White } }, Motion.Tween(TimeSpan.FromSeconds(1)), frame => { log.Add($"{frame.Progress < 1}:{N(frame.Size.Width)}:{frame.Outgoing.Width}"); return new Image(frame.Outgoing) { Width = 200, Height = 300 }; });
            Frames(host, 90);
            return Join(log.Count > 0, log.FirstOrDefault(), Pixel(host.Capture(), 5, 5));
        }),
        ("picture-files", () =>
        {
            string Size(ImageSource source) => $"{source.Width}x{source.Height}";
            using var stream = File.OpenRead($"{Assets}/local-rgba.png");
            var saved = new MemoryStream();
            Fill(Red, 3, 2).SavePng(saved);
            saved.Position = 0;
            var pixels = new byte[4];
            new ImageSource(1, 1, [128, 0, 0, 128]).CopyStraightPixels(pixels);
            return Join(string.Join(" ", new[] { "local-rgba.png", "local-rgb.jpg", "local-cmyk.jpg", "local-lossy.webp", "local-lossless-alpha.webp", "local-transparent.gif", "local-animated.gif", "local-animated.webp" }.Select(name => Size(ImageSource.FromFile($"{Assets}/{name}")))), Size(ImageSource.FromStream(stream)), Size(ImageSource.TryDecode(saved)!), string.Join(",", pixels), ImageSource.None.Width);
        }),
        ("picture-options", () =>
        {
            var options = new ImageDecodeOptions(1, 2, 3, false, true);
            var small = ImageDecodeOptions.Thumbnail(4, 5);
            var full = ImageDecodeOptions.Default;
            var error = "";
            try { ImageSource.FromBytes(Fill(Red, 20, 10).EncodePng(), new ImageDecodeOptions { MaxPixelsPerSide = 5 }); } catch (ImageLimitException limit) { error = $"{limit.Width}x{limit.Height}"; }
            return Join(options.MaxEncodedBytes, options.MaxPixelsPerSide, options.MaxDecodedBytes, options.ColorManaged, options.StrictColorProfile, small.TargetWidth, small.TargetHeight, full.MaxPixelsPerSide, full.MaxDecodedBytes, full.ColorManaged, error);
        }),
        ("picture-element-values", () =>
        {
            Blob a = new Container(), b = new Container();
            Action<Exception> failed = _ => { };
            var source = Fill(Red);
            var e = new Image(source, ContentFit.Cover) { Placeholder = a, Fallback = b, OnLoadFailed = failed, KeepPreviousWhilePending = true, PixelsPerUnit = 2 };
            var svg = new Svg(SvgSource.Parse("<svg viewBox=\"1 2 3 4\"/>"), ContentFit.Fill) { Playing = false };
            return Join(e.Source == source, e.Fit, e.Placeholder == a, e.Fallback == b, e.OnLoadFailed == failed, e.KeepPreviousWhilePending, e.PixelsPerUnit, svg.Fit, svg.Playing, svg.Source!.ViewBoxX, svg.Source.ViewBoxY, svg.Source.ViewBoxWidth, svg.Source.ViewBoxHeight);
        }),
        ("svg-from-a-stream", () => Join(SvgSource.Load(new MemoryStream(Encoding.UTF8.GetBytes("<svg viewBox=\"0 0 7 8\"/>"))).ViewBoxHeight, Error(() => SvgSource.Load("missing.svg")))),
        ("field-values", () =>
        {
            Action<string> change = _ => { }, submit = _ => { };
            var options = new TextInputOptions(InputPurpose.Email, EnterAction.Send);
            var e = new TextEntry("v", change) { DefaultValue = null, Placeholder = "p", ReadOnly = true, Password = true, InputOptions = options, OnSubmit = submit, SelectionColor = Red, CaretColor = Red, PlaceholderColor = Red };
            var next = new TextEntry { DefaultValue = "d" };
            return Join(e.Value, e.OnChange == change, e.Placeholder, e.ReadOnly, e.Password, e.InputOptions!.Value.Purpose, e.InputOptions.Value.EnterAction, e.OnSubmit == submit, e.SelectionColor == Red, e.CaretColor == Red, e.PlaceholderColor == Red, next.DefaultValue, next.Value is null);
        }),
        ("text-models", () =>
        {
            Action click = () => { };
            var style = new Style();
            var span = new TextSpan("a", style, click);
            var range = new TextStyleRange("k", 1, 2, style);
            var command = new TextCommand(TextCommandKind.MoveLeft, "t", true, new TextPosition(3, TextAffinity.Upstream));
            var composition = new TextComposition(new TextRange(1, 2), "ab", 1, 0);
            var ime = new TextIme(_ => { }, _ => { }, () => { }, _ => { });
            TextSpan plain = "b";
            return Join(span.Text, span.Style == style, span.OnClick == click, span.OnClickAsync is null, plain.Text, range.Key, range.Range.Start, range.Range.Length, range.Style == style, command.Kind, command.Text, command.ExtendSelection, command.Position!.Value.Offset, command.Position.Value.Affinity, composition.Range.Length, composition.Text, composition.SelectionStart, composition.SelectionLength, new object?[] { ime.OnInput, ime.OnComposition, ime.OnCompositionCancel, ime.OnCandidates }.All(o => o is not null));
        }),
        ("snapshot-lines", () => { var text = new TextDocument("one\ntwo\r\nthree").Snapshot(); return Join(text.LineCount, text.GetLineText(2), text.GetLineRange(1).Start, text.GetLineIndex(5), text.GetText(new TextRange(4, 3)), text.Length); }),
        ("editor-command-from-the-system", () =>
        {
            var log = "";
            EmbeddedInput(out var host, out var editor, value => log += value);
            var input = host.Input;
            input.SetComposition("xy", 1, 0);
            host.RenderFrame();
            log += $"{editor.Composition?.Text} ";
            input.FinishComposition();
            host.RenderFrame();
            log += $"{editor.Document.GetText()} ";
            input.DeleteSurroundingText(1, 1);
            host.RenderFrame();
            log += $"{editor.Document.GetText()} ";
            input.SetCompositionRange(0, 1);
            host.RenderFrame();
            log += $"{editor.Composition?.Range.Length} ";
            input.CancelComposition();
            host.RenderFrame();
            var now = input.Editor!.Value;
            return Join(log + now.Text, now.IsMultiline, now.IsReadOnly, now.IsPassword, now.CaretArea.Height > 0, PlatformInput.For(host.Window!) == input);
        }),
        ("layer-changes-text-and-styles", () =>
        {
            var document = new TextDocument("one two");
            var layer = new TextPresentationLayer(document);
            var change = layer.ApplyTransaction([new TextChange(new TextRange(0, 3), "three")], [new TextStyleRange(new TextRange(0, 5), new Style { Color = Red }, "a")]);
            return Join(document.GetText(), change.Changes.Count, change.AfterVersion > change.BeforeVersion, layer.GetStyles().Single().Range.Length);
        }),
        ("own-value-to-animate", () =>
        {
            var both = MotionVelocity.Components(1, 2) + MotionVelocity.Components(3, 4);
            var converter = new MotionConverter<Point>(2, (point, to) => (to[0], to[1]) = (point.X, point.Y), from => new Point(from[0], from[1]));
            var numbers = new double[2];
            converter.Read(new Point(5, 6), numbers);
            return Join(both.Count, both[0], both[1], MotionVelocity.Uniform(7).Value, converter.Dimensions, numbers[1], At(converter.Write([8, 9])));
        }),
        ("motion-defaults", () =>
        {
            var page = new Page();
            var host = Show(page);
            var old = Motion.Default;
            var log = "";
            try
            {
                Motion.Default = Motion.Tween(TimeSpan.FromSeconds(1));
                var anim = page.Move(0.0);
                anim.To(100);
                Frames(host, 31);
                log = Join(Motion.TimeScale, anim.Value is > 40 and < 60);
                anim.To(0, MotionVelocity.Uniform(0));
                anim.Play(10, 20);
                Frames(host, 90);
                log = Join(log, anim.Value);
            }
            finally { Motion.Default = old; }
            return log;
        }),
        ("layout-change-values", () =>
        {
            var spring = Motion.Tween(TimeSpan.FromSeconds(2));
            var one = new LayoutTransition(TimeSpan.FromSeconds(1), Easing.EaseIn);
            return Join(one.Duration, one.Easing, one.SimulationFactory is null, new LayoutTransition(spring).SimulationFactory == spring);
        }),
        ("message-box-and-notification-models", () =>
        {
            var button = new MessageBoxButton(3, "Save", true, false);
            var box = new MessageBoxOptions { Title = "t", Message = "m", Icon = MessageBoxIcon.Warning, Buttons = [button] };
            var note = new Notification("id", "title", "body", "data", true);
            var options = new NotificationOptions("scheme", "channel", "name", "icon");
            var tray = new TrayOptions(Fill(Red), "tip", [new MenuItem("a", "A")]);
            var file = new FileDialogOptions("title", "/tmp", true, [new FileDialogFilter("Text", "txt")], "name");
            return Join(box.Title, box.Message, box.Icon, box.Buttons[0].Id, box.Buttons[0].Text, box.Buttons[0].Default, box.Buttons[0].Cancel, note.Id, note.Title, note.Body, note.Payload, note.Silent, options.ActivationScheme, options.ChannelId, options.ChannelName, options.SmallIconResource, tray.Icons.Count, tray.Tooltip, tray.Menu.Count, file.Title, file.InitialPath, file.Multiple, file.Filters[0].Name, file.SuggestedName);
        }),
        ("activation-model", () => { var a = new ApplicationActivation { Kind = ApplicationActivationKind.OpenUri, IsInitial = true, Target = new Uri("app:page"), Arguments = ["a"], Documents = [new Uri("file:///a")], WorkingDirectory = "/", NotificationId = "n", ActionId = "x", Payload = "p" }; return Join(a.Kind, a.IsInitial, a.Target, a.Arguments.Count, a.Documents.Count, a.WorkingDirectory, a.NotificationId, a.ActionId, a.Payload); }),
        ("window-numbers", () => { var m = Show(new Page(), 200, 100, 2).Window!.Metrics; return Join(m.NativeWidth, m.NativeHeight, m.FramebufferWidth, m.FramebufferHeight, m.DisplayScaleX, m.DisplayScaleY, m.UiScale); }),
        ("window-place-model", () => { var p = new WindowPlacement { Fields = WindowPlacementFields.Position | WindowPlacementFields.NormalSize, NormalBounds = new ElementRect(1, 2, 3, 4), State = WindowState.Maximized, DisplayName = "d", DisplayBounds = new ElementRect(0, 0, 5, 6), DisplayScale = 2 }; return Join(p.Fields, p.NormalBounds.Width, p.State, p.DisplayName, p.DisplayBounds.Height, p.DisplayScale); }),
        ("window-picture", () =>
        {
            var host = Show(() => new Container { Flex = 1, BackgroundColor = Red }, 20, 10);
            var task = host.Window!.CaptureAsync();
            Wait(host, () => task.IsCompleted);
            var saved = new MemoryStream();
            task.Result!.SavePng(saved);
            return Join(task.Result.Width, task.Result.Height, Pixel(task.Result, 5, 5), saved.Length > 50);
        }),
        ("offscreen-options", () => { var o = new OffscreenRenderOptions(new LayoutSize(20, 10), 2) { Background = Red, MaxBytes = 5000, Settle = true }; var p = OffscreenRenderOptions.FromPixels(30, 40); return Join(N(o.Size.Width), o.PixelWidth, o.PixelHeight, o.Background == Red, o.MaxBytes, o.Settle, p.PixelWidth, p.PixelHeight); }),
        ("input-options-of-the-window", () =>
        {
            var host = Show(() => new TextEntry { AutoFocus = true, DefaultValue = "one two" });
            host.RenderFrame();
            var input = host.Window!.Input;
            input.SmoothScrolling = false;
            input.WheelScrollScale = 2;
            input.DragStartDistance = 9;
            input.SetSelection(4, 7);
            var text = input.SelectedText;
            input.SetSelection(new TextSelection(new TextPosition(0), new TextPosition(3)));
            return Join(input.SmoothScrolling, input.WheelScrollScale, input.DragStartDistance, input.DirectionalFocus, text, input.SelectedText);
        }),
        ("back-with-progress", () =>
        {
            var host = Show(new Page());
            var log = "";
            var handler = new NavigationHandler { CanGoBack = () => true, OnBack = () => log += "back ", CanGoForward = () => false, OnForward = () => log += "forward ", OnBackProgress = _ => { }, OnBackCancelled = () => { } };
            string went;
            using (host.Window!.RegisterNavigation(handler)) went = Join(host.Window.CanNavigateBack, host.Window.CanNavigateForward, host.Window.TryNavigateBack(), host.Window.TryNavigateForward());
            return Join(log + went, host.Window.CanNavigateBack);
        }),
        ("callbacks-with-values", () => { var log = ""; var page = new Caller(); Show(page); page.One(value => log += value, "a"); page.Two((x, y) => log += $"{x}{y}", "b", 1); page.Later(() => { log += "c"; return Task.CompletedTask; }); page.Later(value => { log += value; return Task.CompletedTask; }, "d"); return log; }),
        ("own-rule-for-a-rebuild", () =>
        {
            var value = 1;
            var page = new Page(() => Cell.Mount<int, Even>(value));
            var host = Show(page);
            var log = Shown(host);
            foreach (var next in new[] { 3, 4 }) { value = next; page.Redraw(); host.RenderFrame(); log += $" {Shown(host)}"; }
            return log;
        }),
        ("context-of-a-given-window", () => { var context = new Context<string>("none"); var host = Show(() => new Text(context.ReadOrDefault()!)); var window = host.Window!; var before = Join(context.ReadOrDefault(window), context.HasValue(window)); context.Set(window, "set"); host.RenderFrame(); return Join(before, context.Read(window), Shown(host), context.Clear(window), context.HasValue(window)); }),
        ("draw-many-at-once", () => Colors(() => new Shape((p, _) =>
        {
            p.FillRects([new ElementRect(0, 0, 10, 10), new ElementRect(20, 0, 10, 10)], Red);
            p.FillCircles([new Point(45, 5), new Point(65, 5)], 5, Blue);
            p.Fill = Red;
            p.Capsule(new ElementRect(80, 0, 20, 10));
            p.FillRule = FillRule.EvenOdd;
        }) { Width = 100, Height = 100 }, 5, 5, 15, 5, 25, 5, 45, 5, 65, 5, 90, 5, 81, 1)),
        ("mounts-with-a-key", () => { Named.Count = 0; Show(() => new Column(Cell.Mount<Named>("a"), Cell.Mount(() => new Named(), "b"))); return $"{Named.Count}"; }),
        ("handle-to-the-end-sideways", () => { var box = new ElementHandle(); var host = Show(() => new Container(new Container { Width = 500, Height = 10, FlexShrink = 0 }) { Handle = box, Width = 100, Height = 50, OverflowX = Overflow.Scroll, AlignItems = AlignItems.Start }); var before = box.IsAtEndX; box.JumpTo(400); host.RenderFrame(); return Join(before, box.IsAtEndX, box.IsScrollSettling, N(box.ScrollOffset.X)); }),
    ];

    private static void EmbeddedInput(out HeadlessWindowHost host, out TextEditorController editor, Action<string> log)
    {
        var controller = new TextEditorController("ab");
        host = Show(() => new TextEditor(controller) { AutoFocus = true, Height = 50 });
        host.RenderFrame();
        controller.Selection = new TextSelection(new TextPosition(1), new TextPosition(1));
        host.Input.EditorChanged += _ => log("");
        editor = controller;
    }
}

sealed class Watcher(List<string> log) : VirtualSource
{
    public VirtualState State(VirtualState? current) => current ?? new Rows(log);

    private sealed class Rows(List<string> log) : VirtualState
    {
        public override bool NeedsRealize(VirtualViewport viewport) => log.Count < 3;

        public override void Realize(VirtualViewport viewport, VirtualOutput output)
        {
            log.Add(Kit.Join(viewport.Size.Width, viewport.Size.Height, viewport.PixelScale, viewport.ScrollOffset.Y, viewport.RowGap, viewport.ColumnGap, viewport.Direction, viewport.Wrap, viewport.ChildCount, viewport.FocusedChild, viewport.VisibleAnchor is null));
            output.ContentSize = new LayoutSize(100, 50);
            output.ItemCount = 1;
            output.Add(new VirtualItem("row", 0, 0, 0, new Text("row"), 100, 50));
        }

        public override Point? OffsetOf(VirtualViewport viewport, string key) => null;
        public override ElementRect? BoundsOf(VirtualViewport viewport, string key) => null;
    }
}

sealed class Caller : Cell
{
    protected override Blob Build() => new Container();
    public void One(Action<string> action, string value) => Dispatch(action, value);
    public void Two(Action<string, int> action, string first, int second) => Dispatch(action, first, second);
    public void Later(Func<Task> action) => DispatchAsync(action);
    public void Later(Func<string, Task> action, string value) => DispatchAsync(action, value);
}

// Builds again only for an even number.
sealed class Even : Cell<int>
{
    protected override bool ShouldRebuild(int previous, int next) => next % 2 == 0;
    protected override Blob Build() => new Text($"{Props}");
}

sealed class Named : Cell
{
    public static int Count;

    protected override void Mounted() => Count++;
    protected override Blob Build() => new Container();
}
