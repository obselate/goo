using System.Numerics;
using Goo;
using Goo.Embedding;
using static Kit;

// Every value that a page can set, and every value of the lists that a page can receive.
static class Members
{
    private static readonly Color Red = Color.Rgb(255, 0, 0), Blue = Color.Rgb(0, 0, 255);

    // Compares the page before a change, halfway through it and after it. Each picture is the first one of its window.
    private static string Change(Func<bool, Blob> build)
    {
        byte[] At(bool change, int frames)
        {
            var changed = false;
            var page = new Page(() => new Container(build(changed)) { Width = 200, Height = 200, BackgroundColor = Color.White, AlignItems = AlignItems.Start });
            var host = Show(page, 200, 200);
            changed = change;
            page.Redraw();
            Frames(host, frames);
            return host.Capture().Pixels;
        }
        byte[] before = At(false, 1), middle = At(true, 30), after = At(true, 90);
        return before.AsSpan().SequenceEqual(after) ? "same" : middle.AsSpan().SequenceEqual(before) || middle.AsSpan().SequenceEqual(after) ? "jumps" : "moves";
    }

    // One value that changes, on a box or a text with a transition.
    private static string Moves(params (string Name, Func<Style> From, Func<Style> To)[] changes) => string.Join(" ", changes.Select(c => $"{c.Name}:{Change(changed => new Container(new Text("some text") { FontFamily = "Test" }, new Container { Width = 10, Height = 10, BackgroundColor = Red }, new Container { Width = 10, Height = 10, BackgroundColor = Blue })
    {
        DefaultStyle = new Style { Width = 100, Height = 100, BackgroundColor = Color.Rgb(220, 220, 220), BorderColor = Color.Black, TransitionDuration = TimeSpan.FromSeconds(1), TransitionEasing = Easing.Linear },
        Style = changed ? c.To() : c.From()
    })}"));

    // One channel of an animated style, before and after its value changes.
    private static string Channel<T>(T from, T to, Func<Anim<T>, AnimatedStyle> style, Func<AnimatedStyle, Blob> build)
    {
        byte[] At(T value)
        {
            Anim<T> anim = null!;
            var page = new Page(() => new Container(build(style(anim))) { Width = 200, Height = 200, BackgroundColor = Color.White, AlignItems = AlignItems.Start });
            anim = page.Move(from);
            var host = Show(page, 200, 200);
            anim.Snap(value);
            host.RenderFrame();
            return host.Capture().Pixels;
        }
        return At(from).AsSpan().SequenceEqual(At(to)) ? "same" : "changes";
    }

    private static Blob Panel(AnimatedStyle style) => new Container(new Text("some text") { FontFamily = "Test" }) { Width = 100, Height = 100, BackgroundColor = Red, BorderWidth = 10, BorderColor = Color.Black, OutlineWidth = 5, OutlineColor = Color.Black, TextStrokeWidth = 1, TextStrokeColor = Color.Black, Animated = style };
    private static Blob Line(AnimatedStyle style) => new Shape(VectorPath.Parse("M0 5 L100 5", 100, 10), null, new Stroke(Color.Black, 6, dashes: [10, 10])) { Width = 100, Height = 20, Animated = style };

    public static readonly (string, Func<string>)[] Cases =
    [
        ("sizes-are-kept", () =>
        {
            var e = new Container { Width = 1, Height = 2, MinWidth = 3, MinHeight = 4, MaxWidth = 5, MaxHeight = 6, AspectRatio = 7, Flex = 8, FlexGrow = 9, FlexShrink = 10, FlexBasis = 11 };
            var s = new Style { Width = 1, Height = 2, MinWidth = 3, MinHeight = 4, MaxWidth = 5, MaxHeight = 6, AspectRatio = 7, Flex = 8, FlexGrow = 9, FlexShrink = 10, FlexBasis = 11 };
            var set = Join(e.Width, e.Height, e.MinWidth, e.MinHeight, e.MaxWidth, e.MaxHeight, e.AspectRatio, e.Flex, e.FlexGrow, e.FlexShrink, e.FlexBasis);
            var same = set == Join(s.Width, s.Height, s.MinWidth, s.MinHeight, s.MaxWidth, s.MaxHeight, s.AspectRatio, s.Flex, s.FlexGrow, s.FlexShrink, s.FlexBasis);
            e.Width = e.Height = e.MinWidth = e.MinHeight = e.MaxWidth = e.MaxHeight = e.FlexBasis = null;
            e.AspectRatio = e.Flex = e.FlexGrow = e.FlexShrink = null;
            return Join(set, same, (e.Width ?? e.Height ?? e.MinWidth ?? e.MinHeight ?? e.MaxWidth ?? e.MaxHeight ?? e.FlexBasis) is null, (e.AspectRatio ?? e.Flex ?? e.FlexGrow ?? e.FlexShrink) is null);
        }),
        ("spacing-is-kept", () =>
        {
            var e = new Container { Padding = 1, PaddingStart = 2, PaddingEnd = 3, Margin = 4, MarginStart = 5, MarginEnd = 6, Gap = 7, RowGap = 8, ColumnGap = 9 };
            var s = new Style { Padding = 1, PaddingStart = 2, PaddingEnd = 3, Margin = 4, MarginStart = 5, MarginEnd = 6, Gap = 7, RowGap = 8, ColumnGap = 9 };
            var set = Join(e.Padding!.Value.Top, e.PaddingStart, e.PaddingEnd, e.Margin!.Value.Left, e.MarginStart, e.MarginEnd, e.Gap, e.RowGap, e.ColumnGap);
            var same = set == Join(s.Padding!.Value.Top, s.PaddingStart, s.PaddingEnd, s.Margin!.Value.Left, s.MarginStart, s.MarginEnd, s.Gap, s.RowGap, s.ColumnGap);
            e.Padding = e.Margin = null;
            e.PaddingStart = e.PaddingEnd = e.MarginStart = e.MarginEnd = e.Gap = e.RowGap = e.ColumnGap = null;
            return Join(set, same, (e.Padding ?? e.Margin) is null, (e.PaddingStart ?? e.PaddingEnd ?? e.MarginStart ?? e.MarginEnd ?? e.Gap ?? e.RowGap ?? e.ColumnGap) is null);
        }),
        ("places-are-kept", () =>
        {
            var e = new Container { Position = PositionType.Absolute, Inset = 1, Left = 2, Top = 3, Right = 4, Bottom = 5, Start = 6, End = 7, ZIndex = 8, Display = Display.None, Direction = Direction.RightToLeft, Visibility = Visibility.Hidden, AlignSelf = AlignSelf.End, Overflow = Overflow.Hidden, OverflowX = Overflow.Scroll, OverflowY = Overflow.Visible, OverflowFade = 9 };
            var s = new Style { Position = PositionType.Absolute, Inset = 1, Left = 2, Top = 3, Right = 4, Bottom = 5, Start = 6, End = 7, ZIndex = 8, Display = Display.None, Direction = Direction.RightToLeft, Visibility = Visibility.Hidden, AlignSelf = AlignSelf.End, Overflow = Overflow.Hidden, OverflowX = Overflow.Scroll, OverflowY = Overflow.Visible, OverflowFade = 9 };
            var set = Join(e.Position, e.Inset!.Value.Top, e.Left, e.Top, e.Right, e.Bottom, e.Start, e.End, e.ZIndex, e.Display, e.Direction, e.Visibility, e.AlignSelf, e.Overflow, e.OverflowX, e.OverflowY, e.OverflowFade!.Value.Left);
            var same = set == Join(s.Position, s.Inset!.Value.Top, s.Left, s.Top, s.Right, s.Bottom, s.Start, s.End, s.ZIndex, s.Display, s.Direction, s.Visibility, s.AlignSelf, s.Overflow, s.OverflowX, s.OverflowY, s.OverflowFade!.Value.Left);
            e.Left = e.Top = e.Right = e.Bottom = e.Start = e.End = null;
            return Join(set, same, (e.Left ?? e.Top ?? e.Right ?? e.Bottom ?? e.Start ?? e.End) is null);
        }),
        ("alignment-is-kept", () =>
        {
            var e = new Container { FlexDirection = FlexDirection.RowReverse, FlexWrap = FlexWrap.Wrap, JustifyContent = JustifyContent.Center, AlignItems = AlignItems.End, AlignContent = AlignContent.SpaceBetween };
            var s = new Style { FlexDirection = FlexDirection.RowReverse, FlexWrap = FlexWrap.Wrap, JustifyContent = JustifyContent.Center, AlignItems = AlignItems.End, AlignContent = AlignContent.SpaceBetween };
            var b = new Button { FlexDirection = FlexDirection.RowReverse, FlexWrap = FlexWrap.Wrap, JustifyContent = JustifyContent.Center, AlignItems = AlignItems.End, AlignContent = AlignContent.SpaceBetween };
            var set = Join(e.FlexDirection, e.FlexWrap, e.JustifyContent, e.AlignItems, e.AlignContent);
            return Join(set, set == Join(s.FlexDirection, s.FlexWrap, s.JustifyContent, s.AlignItems, s.AlignContent), set == Join(b.FlexDirection, b.FlexWrap, b.JustifyContent, b.AlignItems, b.AlignContent));
        }),
        ("borders-are-kept", () =>
        {
            var e = new Container { BorderWidth = 1, BorderStartWidth = 2, BorderEndWidth = 3, BorderColor = Red, BorderStartColor = Blue, BorderEndColor = Blue, BorderStyle = BorderStyle.Dashed, BorderRadius = 4, BorderTopLeftRadius = 5, BorderTopRightRadius = 6, BorderBottomLeftRadius = 7, BorderBottomRightRadius = 8, OutlineWidth = 9, OutlineColor = Red, OutlineOffset = 10 };
            var s = new Style { BorderWidth = 1, BorderStartWidth = 2, BorderEndWidth = 3, BorderColor = Red, BorderStartColor = Blue, BorderEndColor = Blue, BorderStyle = BorderStyle.Dashed, BorderRadius = 4, BorderTopLeftRadius = 5, BorderTopRightRadius = 6, BorderBottomLeftRadius = 7, BorderBottomRightRadius = 8, OutlineWidth = 9, OutlineColor = Red, OutlineOffset = 10 };
            var set = Join(e.BorderWidth!.Value.Top, e.BorderStartWidth, e.BorderEndWidth, e.BorderColor!.Value.Top == Red, e.BorderStartColor == Blue, e.BorderEndColor == Blue, e.BorderStyle, e.BorderRadius, e.BorderTopLeftRadius, e.BorderTopRightRadius, e.BorderBottomLeftRadius, e.BorderBottomRightRadius, e.OutlineWidth, e.OutlineColor == Red, e.OutlineOffset);
            return Join(set, set == Join(s.BorderWidth!.Value.Top, s.BorderStartWidth, s.BorderEndWidth, s.BorderColor!.Value.Top == Red, s.BorderStartColor == Blue, s.BorderEndColor == Blue, s.BorderStyle, s.BorderRadius, s.BorderTopLeftRadius, s.BorderTopRightRadius, s.BorderBottomLeftRadius, s.BorderBottomRightRadius, s.OutlineWidth, s.OutlineColor == Red, s.OutlineOffset));
        }),
        ("paint-is-kept", () =>
        {
            Gradient gradient = new LinearGradient(90, Red, Blue);
            var picture = Fill(Red);
            var path = VectorPath.Circle();
            var animated = new AnimatedStyle();
            var e = new Container { BackgroundColor = Red, BackgroundGradient = gradient, BackgroundImageSource = picture, BackgroundImageFit = ContentFit.Cover, ClipPath = path, ClipPathFit = ContentFit.Contain, ClipPathFillRule = FillRule.EvenOdd, Opacity = 0.5, BlendMode = BlendMode.Screen, BackdropBlur = 3, Shader = Shader.None, Transform = new Transform(1, 2, 3), TransformOriginX = 4, TransformOriginY = 5, BoxShadow = new BoxShadow(1, 2, 3, Red), BoxShadows = [new BoxShadow(4, 5, 6, Red), new BoxShadow(7, 8, 9, Red)], Cursor = Cursor.Move, Animated = animated };
            var s = new Style { BackgroundColor = Red, BackgroundGradient = gradient, BackgroundImageSource = picture, BackgroundImageFit = ContentFit.Cover, ClipPath = path, ClipPathFit = ContentFit.Contain, ClipPathFillRule = FillRule.EvenOdd, Opacity = 0.5, BlendMode = BlendMode.Screen, BackdropBlur = 3, Shader = Shader.None, Transform = new Transform(1, 2, 3), TransformOriginX = 4, TransformOriginY = 5, BoxShadow = new BoxShadow(1, 2, 3, Red), BoxShadows = [new BoxShadow(4, 5, 6, Red), new BoxShadow(7, 8, 9, Red)], Cursor = Cursor.Move, Animated = animated };
            var set = Join(e.BackgroundColor == Red, e.BackgroundGradient == gradient, e.BackgroundImageSource == picture, e.BackgroundImageFit, e.ClipPath!.Value.Equals(path), e.ClipPathFit, e.ClipPathFillRule, e.Opacity, e.BlendMode, e.BackdropBlur, e.Shader == Shader.None, e.Transform!.Value.TranslateX, e.TransformOriginX, e.TransformOriginY, e.BoxShadow!.Value.OffsetX, e.BoxShadows!.Count, e.Cursor, e.Animated == animated);
            return Join(set, set == Join(s.BackgroundColor == Red, s.BackgroundGradient == gradient, s.BackgroundImageSource == picture, s.BackgroundImageFit, s.ClipPath!.Value.Equals(path), s.ClipPathFit, s.ClipPathFillRule, s.Opacity, s.BlendMode, s.BackdropBlur, s.Shader == Shader.None, s.Transform!.Value.TranslateX, s.TransformOriginX, s.TransformOriginY, s.BoxShadow!.Value.OffsetX, s.BoxShadows!.Count, s.Cursor, s.Animated == animated));
        }),
        ("text-values-are-kept", () =>
        {
            var e = new Text("a") { FontFamily = "Test", FontSize = 1, FontWeight = 2, FontStyle = FontStyle.Italic, LetterSpacing = 3, LineHeight = 4, Color = Red, TextAlign = TextAlign.End, TextDecoration = TextDecoration.LineThrough, TextWrap = TextWrap.NoWrap, TextTransform = TextTransform.Uppercase, TextTrimming = TextTrimming.Ellipsis, TextMaxLines = 5, TextShadow = new TextShadow(1, 2, 3, Red), TextShadows = [new TextShadow(1, 2, 3, Red)], TextStrokeWidth = 6, TextStrokeColor = Blue, Language = "de", SelectionColor = Red };
            var s = new Style { FontFamily = "Test", FontSize = 1, FontWeight = 2, FontStyle = FontStyle.Italic, LetterSpacing = 3, LineHeight = 4, Color = Red, TextAlign = TextAlign.End, TextDecoration = TextDecoration.LineThrough, TextWrap = TextWrap.NoWrap, TextTransform = TextTransform.Uppercase, TextTrimming = TextTrimming.Ellipsis, TextMaxLines = 5, TextShadow = new TextShadow(1, 2, 3, Red), TextShadows = [new TextShadow(1, 2, 3, Red)], TextStrokeWidth = 6, TextStrokeColor = Blue, Language = "de", SelectionColor = Red };
            var set = Join(e.FontFamily, e.FontSize, e.FontWeight, e.FontStyle, e.LetterSpacing, e.LineHeight, e.Color == Red, e.TextAlign, e.TextDecoration, e.TextWrap, e.TextTransform, e.TextTrimming, e.TextMaxLines, e.TextShadow!.Value.Blur, e.TextShadows!.Count, e.TextStrokeWidth, e.TextStrokeColor == Blue, e.Language, e.SelectionColor == Red);
            return Join(set, set == Join(s.FontFamily, s.FontSize, s.FontWeight, s.FontStyle, s.LetterSpacing, s.LineHeight, s.Color == Red, s.TextAlign, s.TextDecoration, s.TextWrap, s.TextTransform, s.TextTrimming, s.TextMaxLines, s.TextShadow!.Value.Blur, s.TextShadows!.Count, s.TextStrokeWidth, s.TextStrokeColor == Blue, s.Language, s.SelectionColor == Red));
        }),
        ("shape-values-are-kept", () =>
        {
            var stroke = new Stroke(Red, 2);
            var e = new Shape(VectorPath.Circle(), Red, stroke) { Fit = ContentFit.Cover, FillRule = FillRule.EvenOdd, CornerRadius = 1, StrokeStart = 0.25, StrokeEnd = 0.75 };
            var s = new Style { ShapeFill = Red, ShapeStroke = stroke, ShapeFit = ContentFit.Cover, ShapeFillRule = FillRule.EvenOdd, ShapeCornerRadius = 1, StrokeStart = 0.25, StrokeEnd = 0.75 };
            var set = Join(e.Fill!.Value.Color == Red, e.Stroke == stroke, e.Fit, e.FillRule, e.CornerRadius, e.StrokeStart, e.StrokeEnd);
            return Join(set, set == Join(s.ShapeFill!.Value.Color == Red, s.ShapeStroke == stroke, s.ShapeFit, s.ShapeFillRule, s.ShapeCornerRadius, s.StrokeStart, s.StrokeEnd), e.Path.Equals(VectorPath.Circle()), e.Draw is null);
        }),
        ("changes-over-time-are-kept", () =>
        {
            var second = TimeSpan.FromSeconds(1);
            var layout = new LayoutTransition(second, Easing.EaseIn);
            var e = new Container { TransitionDuration = second, TransitionDelay = second, TransitionEasing = Easing.EaseIn, TransitionProperties = [TransitionProperty.Opacity, TransitionProperty.Width], LayoutTransition = layout };
            var s = new Style { TransitionDuration = second, TransitionDelay = second, TransitionEasing = Easing.EaseIn, TransitionProperties = [TransitionProperty.Opacity, TransitionProperty.Width], LayoutTransition = layout };
            var set = Join(e.TransitionDuration, e.TransitionDelay, e.TransitionEasing, string.Join(",", e.TransitionProperties!), e.LayoutTransition == layout);
            return Join(set, set == Join(s.TransitionDuration, s.TransitionDelay, s.TransitionEasing, string.Join(",", s.TransitionProperties!), s.LayoutTransition == layout));
        }),
        ("state-styles-are-kept", () =>
        {
            Style a = new(), b = new(), c = new(), d = new(), f = new();
            var e = new Container { DefaultStyle = f, Style = f, HoverStyle = a, ActiveStyle = b, FocusStyle = c, DisabledStyle = d, Class = "x y" };
            var s = new Style { HoverStyle = a, ActiveStyle = b, FocusStyle = c, DisabledStyle = d };
            return Join(e.DefaultStyle == f, e.Style == f, e.HoverStyle == a, e.ActiveStyle == b, e.FocusStyle == c, e.DisabledStyle == d, e.Class, s.HoverStyle == a, s.ActiveStyle == b, s.FocusStyle == c, s.DisabledStyle == d, new Style { BasedOn = a }.BasedOn == a);
        }),
        ("editor-colors-and-scrollbars-are-kept", () =>
        {
            Scrollbar one = new(), two = new(), three = new();
            var s = new Style { SelectionColor = Red, CaretColor = Red, PlaceholderColor = Red, LineNumberColor = Red, CurrentLineColor = Red, Scrim = Red, ImageFit = ContentFit.Cover, Scrollbar = one, ScrollbarX = two, ScrollbarY = three };
            var e = new TextEditor(new TextEditorController()) { SelectionColor = Red, CaretColor = Red, PlaceholderColor = Red, LineNumberColor = Red, CurrentLineColor = Red, Scrollbar = one, ScrollbarX = two, ScrollbarY = three };
            var v = new Virtual(1, 1, _ => new Container()) { Scrollbar = one, ScrollbarX = two, ScrollbarY = three };
            return Join(s.SelectionColor == Red, s.CaretColor == Red, s.PlaceholderColor == Red, s.LineNumberColor == Red, s.CurrentLineColor == Red, s.Scrim == Red, s.ImageFit, s.Scrollbar == one, s.ScrollbarX == two, s.ScrollbarY == three, e.SelectionColor == Red, e.CaretColor == Red, e.PlaceholderColor == Red, e.LineNumberColor == Red, e.CurrentLineColor == Red, e.Scrollbar == one, e.ScrollbarX == two, e.ScrollbarY == three, v.Scrollbar == one, v.ScrollbarX == two, v.ScrollbarY == three);
        }),
        ("handlers-are-kept", () =>
        {
            var handle = new ElementHandle();
            Action click = () => { };
            Func<Task> later = () => Task.CompletedTask;
            Action<PointerEvent> pointer = _ => { };
            Action<PointerDragEvent> drag = _ => { };
            Action<WheelEvent> wheel = _ => { };
            Func<KeyEvent, bool> key = _ => true;
            Action<FocusEvent> focus = _ => { };
            var e = new Container { Handle = handle, FocusTarget = handle, Focusable = true, TabStop = false, AutoFocus = true, Disabled = true, OnClick = click, OnClickAsync = later, OnPointerDown = pointer, OnPointerMove = pointer, OnPointerUp = pointer, OnPointerCancel = pointer, OnPointerEnter = pointer, OnPointerLeave = pointer, OnPointerDrag = drag, PointerDragThreshold = 5, PointerDragAxis = LayoutAxis.Horizontal, OnWheel = wheel, OnKeyDown = key, OnKeyUp = key, OnFocus = focus, OnBlur = focus, AccessibilityName = "name", AccessibilityRole = AccessibilityRole.Tab };
            return Join(e.Handle == handle, e.FocusTarget == handle, e.Focusable, e.TabStop, e.AutoFocus, e.Disabled, e.OnClick == click, e.OnClickAsync == later, new[] { e.OnPointerDown, e.OnPointerMove, e.OnPointerUp, e.OnPointerCancel, e.OnPointerEnter, e.OnPointerLeave }.All(p => p == pointer), e.OnPointerDrag == drag, e.PointerDragThreshold, e.PointerDragAxis, e.OnWheel == wheel, e.OnKeyDown == key, e.OnKeyUp == key, e.OnFocus == focus, e.OnBlur == focus, e.AccessibilityName, e.AccessibilityRole);
        }),
        ("accessibility-values-are-kept", () =>
        {
            var target = new ElementHandle();
            var links = new AccessibilityRelationships { LabelledBy = [target], DescribedBy = [target], Controls = [target], Owns = [target], FlowTo = [target], ErrorMessage = [target], ActiveDescendant = target };
            var e = new Accessibility { Role = AccessibilityRole.Custom, CustomRole = "own", Name = "n", Description = "d", Value = "v", ReadOnly = true, Modal = true, Multiline = true, MultiSelectable = true, Relationships = links, Range = new AccessibilityValue(1, 0, 2, "one") };
            return Join(e.Role, e.CustomRole, e.Name, e.Description, e.Value, e.ReadOnly, e.Modal, e.Multiline, e.MultiSelectable, e.Relationships == links, e.Range!.Value.Now, e.Range.Value.Minimum, e.Range.Value.Maximum, e.Range.Value.Text, new[] { links.LabelledBy, links.DescribedBy, links.Controls, links.Owns, links.FlowTo, links.ErrorMessage }.All(l => l!.Single() == target), links.ActiveDescendant == target);
        }),
        ("children-are-listed", () =>
        {
            Blob one = new Text("1"), two = new Text("2");
            return Join(new Container(one, two).Children.Count, new Row(one, two).Children.Count, new Column(one, two).Children.Count, new Button(one, two).Children.Count, new Portal(one, two).Children.Count, new Container { one, two }.Children[1] == two, string.Join("", new Row { one, two }.Children.Select(c => ((Text)c).Content)));
        }),
        ("each-key-reaches-the-page", () =>
        {
            var keys = new List<Key>();
            var ups = 0;
            var host = Show(() => new Container { Focusable = true, AutoFocus = true, OnKeyDown = e => { keys.Add(e.Key); return true; }, OnKeyUp = _ => { ups++; return true; } });
            host.RenderFrame();
            var all = Enum.GetValues<Key>().Distinct().Where(k => k != Key.Unknown).ToArray();
            foreach (var key in all) Press(host, key);
            return Join(all.Length, ups, string.Join(" ", all.Except(keys)), "|", string.Join(" ", all.Take(12)));
        }),
        ("each-modifier-reaches-the-page", () =>
        {
            var seen = "";
            var host = Show(() => new Container { Focusable = true, AutoFocus = true, OnKeyDown = e => { var m = e.Modifiers; seen += $"{(m.HasCtrl ? "ctrl" : "")}{(m.HasShift ? "shift" : "")}{(m.HasAlt ? "alt" : "")}{(m.HasSuper ? "super" : "")}. "; return true; } });
            host.RenderFrame();
            foreach (var modifiers in new[] { KeyModifiers.None, KeyModifiers.Shift, KeyModifiers.Ctrl, KeyModifiers.Alt, KeyModifiers.Super, KeyModifiers.Ctrl | KeyModifiers.Shift }) Press(host, Key.A, modifiers);
            return seen.TrimEnd();
        }),
        ("each-button-reaches-the-page", () =>
        {
            var seen = "";
            var host = Show(() => new Container { Width = 50, Height = 50, OnPointerDown = e => seen += $"{e.Button}:{e.Device}:{e.PointerId} " });
            foreach (var button in new[] { PointerButton.Primary, PointerButton.Secondary, PointerButton.Middle, PointerButton.Back, PointerButton.Forward }) { Down(host, 5, 5, PointerDevice.Mouse, button); Up(host, 5, 5, PointerDevice.Mouse, button); }
            Down(host, 5, 5, PointerDevice.Pen);
            return seen.TrimEnd();
        }),
        ("each-role-reaches-the-reader", () =>
        {
            var roles = Enum.GetValues<AccessibilityRole>().Where(r => r is not (AccessibilityRole.Auto or AccessibilityRole.None or AccessibilityRole.Custom)).ToArray();
            var host = Show(() => new Column([.. roles.Select(role => new Container { AccessibilityRole = role, AccessibilityName = $"{role}" })]));
            return Join(roles.Length, string.Join(" ", roles.Where(role => host.Find(role, $"{role}") is null)));
        }),
        ("own-role", () => Join(Show(() => new Container { Accessibility = new Accessibility { Role = AccessibilityRole.Custom, CustomRole = "own", Name = "a" } }).Find(AccessibilityRole.Custom)!.CustomRole, Error(() => Show(() => new Container { AccessibilityRole = AccessibilityRole.Custom })))),
        ("each-blend-mode-differs", () => string.Join(" ", Enum.GetValues<BlendMode>().Select(mode => $"{mode}:{Colors(() => new Container(new Container { Width = 50, Height = 50, BackgroundColor = Color.Rgb(100, 150, 200) }, new Container { Position = PositionType.Absolute, Width = 50, Height = 50, BackgroundColor = Color.Rgb(200, 100, 50), BlendMode = mode }), 10, 10)}"))),
        ("each-easing-differs", () => string.Join(" ", Enum.GetValues<Easing>().Select(easing =>
        {
            var page = new Page();
            var host = Show(page);
            var anim = page.Move(0.0);
            anim.Play(0, 100, Motion.Tween(TimeSpan.FromSeconds(1), easing));
            Frames(host, 16);
            return $"{easing}:{N(Math.Round(anim.Value))}";
        }))),
        ("each-size-changes-over-time", () => Moves(
            ("Width", () => new Style { Width = 50 }, () => new Style { Width = 150 }), ("Height", () => new Style { Height = 50 }, () => new Style { Height = 150 }), ("MinWidth", () => new Style { MinWidth = 100 }, () => new Style { MinWidth = 150 }), ("MinHeight", () => new Style { MinHeight = 100 }, () => new Style { MinHeight = 150 }),
            ("MaxWidth", () => new Style { MaxWidth = 100 }, () => new Style { MaxWidth = 50 }), ("MaxHeight", () => new Style { MaxHeight = 100 }, () => new Style { MaxHeight = 50 }), ("Padding", () => new Style { Padding = 0 }, () => new Style { Padding = 30 }), ("Margin", () => new Style { Margin = 0 }, () => new Style { Margin = 30 }), ("RowGap", () => new Style { RowGap = 0 }, () => new Style { RowGap = 20 }),
            ("Left", () => new Style { Left = 0 }, () => new Style { Left = 50 }), ("Top", () => new Style { Top = 0 }, () => new Style { Top = 50 }), ("Right", () => new Style { Right = 0 }, () => new Style { Right = -50 }), ("Bottom", () => new Style { Bottom = 0 }, () => new Style { Bottom = -50 }))),
        ("each-paint-changes-over-time", () => Moves(
            ("BackgroundColor", () => new Style { BackgroundColor = Red }, () => new Style { BackgroundColor = Blue }), ("BorderWidth", () => new Style { BorderWidth = 0 }, () => new Style { BorderWidth = 20 }), ("BorderColor", () => new Style { BorderWidth = 5, BorderColor = Red }, () => new Style { BorderWidth = 5, BorderColor = Blue }), ("BorderRadius", () => new Style { BorderRadius = 0 }, () => new Style { BorderRadius = 50 }),
            ("Opacity", () => new Style { Opacity = 1 }, () => new Style { Opacity = 0 }), ("BoxShadow", () => new Style { BoxShadow = new BoxShadow(0, 0, 0, Red) }, () => new Style { BoxShadow = new BoxShadow(20, 0, 0, Red) }), ("Transform", () => new Style { Transform = new Transform() }, () => new Style { Transform = new Transform(translateX: 50) }), ("OutlineWidth", () => new Style { OutlineColor = Red, OutlineWidth = 0 }, () => new Style { OutlineColor = Red, OutlineWidth = 20 }),
            ("OutlineColor", () => new Style { OutlineColor = Red, OutlineWidth = 5 }, () => new Style { OutlineColor = Blue, OutlineWidth = 5 }), ("BackgroundGradient", () => new Style { BackgroundGradient = new LinearGradient(90, Red, Red) }, () => new Style { BackgroundGradient = new LinearGradient(90, Blue, Blue) }))),
        ("each-text-value-changes-over-time", () => Moves(
            ("Color", () => new Style { Color = Red }, () => new Style { Color = Blue }), ("FontSize", () => new Style { FontSize = 10 }, () => new Style { FontSize = 20 }), ("FontWeight", () => new Style { FontWeight = 200 }, () => new Style { FontWeight = 900 }), ("LetterSpacing", () => new Style { LetterSpacing = 0 }, () => new Style { LetterSpacing = 5 }), ("LineHeight", () => new Style { LineHeight = 1 }, () => new Style { LineHeight = 3 }),
            ("TextStrokeColor", () => new Style { TextStrokeWidth = 1, TextStrokeColor = Red }, () => new Style { TextStrokeWidth = 1, TextStrokeColor = Blue }), ("TextShadow", () => new Style { TextShadow = new TextShadow(0, 0, 0, Red) }, () => new Style { TextShadow = new TextShadow(20, 0, 0, Red) }))),
        ("each-part-of-an-animated-style", () => string.Join(" ", new (string Name, Func<string> Run)[]
        {
            ("Opacity", () => Channel(1.0, 0.5, a => new AnimatedStyle { Opacity = a }, Panel)), ("Translate", () => Channel(new Point(), new Point(9, 9), a => new AnimatedStyle { Translate = a }, Panel)), ("Rotate", () => Channel(0.0, 45, a => new AnimatedStyle { Rotate = a }, Panel)), ("Scale", () => Channel(1.0, 0.5, a => new AnimatedStyle { Scale = a }, Panel)), ("ScaleX", () => Channel(1.0, 0.5, a => new AnimatedStyle { ScaleX = a }, Panel)), ("ScaleY", () => Channel(1.0, 0.5, a => new AnimatedStyle { ScaleY = a }, Panel)),
            ("BackgroundColor", () => Channel(Red, Blue, a => new AnimatedStyle { BackgroundColor = a }, Panel)), ("Color", () => Channel(Red, Blue, a => new AnimatedStyle { Color = a }, Panel)), ("BorderColor", () => Channel(Red, Blue, a => new AnimatedStyle { BorderColor = a }, Panel)), ("BorderLeftColor", () => Channel(Red, Blue, a => new AnimatedStyle { BorderLeftColor = a }, Panel)), ("BorderTopColor", () => Channel(Red, Blue, a => new AnimatedStyle { BorderTopColor = a }, Panel)), ("BorderRightColor", () => Channel(Red, Blue, a => new AnimatedStyle { BorderRightColor = a }, Panel)), ("BorderBottomColor", () => Channel(Red, Blue, a => new AnimatedStyle { BorderBottomColor = a }, Panel)), ("BorderStartColor", () => Channel(Red, Blue, a => new AnimatedStyle { BorderStartColor = a }, Panel)), ("BorderEndColor", () => Channel(Red, Blue, a => new AnimatedStyle { BorderEndColor = a }, Panel)),
            ("BorderRadius", () => Channel(Length.Px(0), Length.Px(40), a => new AnimatedStyle { BorderRadius = a }, Panel)), ("OutlineColor", () => Channel(Red, Blue, a => new AnimatedStyle { OutlineColor = a }, Panel)), ("OutlineWidth", () => Channel(Length.Px(0), Length.Px(9), a => new AnimatedStyle { OutlineWidth = a }, Panel)), ("OutlineOffset", () => Channel(Length.Px(0), Length.Px(9), a => new AnimatedStyle { OutlineOffset = a }, Panel)), ("TextStrokeColor", () => Channel(Red, Blue, a => new AnimatedStyle { TextStrokeColor = a }, Panel)), ("TextStrokeWidth", () => Channel(Length.Px(0), Length.Px(3), a => new AnimatedStyle { TextStrokeWidth = a }, Panel)),
            ("Fill", () => Channel(Red, Blue, a => new AnimatedStyle { Fill = a }, a => new Shape(VectorPath.Rect(), Red) { Width = 50, Height = 50, Animated = a })), ("Stroke", () => Channel(Red, Blue, a => new AnimatedStyle { Stroke = a }, Line)), ("StrokeStart", () => Channel(0.0, 0.5, a => new AnimatedStyle { StrokeStart = a }, Line)), ("StrokeEnd", () => Channel(1.0, 0.5, a => new AnimatedStyle { StrokeEnd = a }, Line)), ("DashOffset", () => Channel(0.0, 5, a => new AnimatedStyle { DashOffset = a }, Line))
        }.Select(c => $"{c.Name}:{c.Run()}"))),
        ("shader-values", () =>
        {
            var shader = new Shader("Internal.backdrop_blur", typeof(Container).Assembly);
            using var data = new ShaderData(new byte[16]);
            var set = Join(shader.SetParameter(0, 1, 2, 3, 4), shader.SetParameter(0, 1, 2, 3, 4), shader.GetParameter(0), shader.SetParameter(1, Red), shader.GetParameter(1).X, shader.SetParameter(2, new Vector2(1, 2), 3), shader.GetParameter(2).Z, shader.SetParameter(3, new Vector4(4)), shader.GetParameter(3).W);
            var kept = Join(shader.SetData(0, data), shader.GetData(0) == data, data.ByteLength, data.IsDisposed);
            var version = data.ContentVersion;
            data.Publish(new byte[32]);
            return Join(set, kept, data.ByteLength, data.ContentVersion > version, shader.SamplesBackdrop, shader.Playing, Error(() => shader.SetParameter(-1, 1)), Error(() => shader.GetParameter(99)), Shader.None.ReplacesBackdrop);
        }),
        ("shader-data-gives-its-bytes-back", () =>
        {
            var released = "";
            var data = ShaderData.Transfer(new byte[16], () => released += "first ");
            data.PublishTransferred(new byte[16], () => released += "second ");
            var after = released;
            data.Dispose();
            return Join(after.TrimEnd(), "|", released.TrimEnd(), data.IsDisposed);
        }),
        ("shader-on-the-processor", () => Colors(() => new Container { Width = 50, Height = 50, BackgroundColor = Red, Shader = Shader.None }, 10, 10)),
        ("picture-that-moves-its-pixels", () =>
        {
            var released = 0;
            using var source = new DynamicImageSource();
            source.PublishTransfer(2, 2, new byte[16], () => released++);
            var size = Join(source.HasImage, source.Width, source.Height);
            source.Publish(Fill(Red, 8, 8), true);
            return Join(size, released, source.Width);
        }),
        ("files-to-transfer", () =>
        {
            var path = Path.Combine(Path.GetTempPath(), "a file.txt");
            var data = TransferData.FromFiles([path]);
            return Join(data.Uris.Count, data.Uris[0].LocalPath == path, data.Representations.Count, Error(() => TransferData.FromFiles(["relative.txt"])));
        }),
        ("window-members", () =>
        {
            var host = Show(new Page());
            var window = host.Window!;
            return Join(window.IsVisible, window.Capabilities, window.Occlusion, window.BackdropAvailable, window.CanMove, window.NativeHandle.Kind, window.GetDisplays().Count, window.GetCurrentDisplay() is null, window.BeginMove(), window.BeginResize(WindowEdge.Top), window.Hide(), window.RequestActivation(), window.CapturePlacement() is null, window.SupportsShaders, window.CanPickFiles, window.TitlebarControlsRect is null, window.ShowSystemMenu(new Point()));
        }),
        ("window-values-are-kept", () =>
        {
            var owner = new Window();
            var icon = Fill(Red);
            var w = new Window { Title = "a", X = 1, Y = 2, MinSize = new LayoutSize(3, 4), MaxSize = new LayoutSize(5, 6), Resizable = false, Decorated = false, ResizeBand = 7, State = WindowState.Maximized, Topmost = true, Focusable = false, Modal = true, Owner = owner, Icon = icon, VSync = false, SizeToContent = SizeToContent.Both, InitiallyVisible = false, ContentUnderTitlebar = true, Backdrop = WindowBackdrop.Blurred, BackdropFallbackColor = Red, ThemeMode = ThemeMode.Dark, Foreground = Red };
            return Join(w.Title, w.X, w.Y, N(w.MinSize.Height), N(w.MaxSize.Width), w.Resizable, w.Decorated, w.ResizeBand, w.State, w.Topmost, w.Focusable, w.Modal, w.Owner == owner, w.Icon == icon, w.VSync, w.SizeToContent, w.InitiallyVisible, w.ContentUnderTitlebar, w.Backdrop, w.BackdropFallbackColor == Red, w.ThemeMode, w.Foreground == Red);
        }),
        ("focus-by-code", () =>
        {
            ElementHandle one = new(), two = new();
            var host = Show(() => new Column(new Button { Handle = one, Height = 20 }, new Button { Handle = two, Height = 20 }));
            var input = host.Window!.Input;
            string At() { host.RenderFrame(); return one.IsFocused ? "one" : two.IsFocused ? "two" : "none"; }
            input.MoveFocus();
            var first = At();
            input.MoveFocus();
            var second = At();
            input.MoveFocus(false);
            var back = At();
            two.Focus();
            At();
            two.Blur();
            return Join(first, second, back, At());
        }),
        ("editor-values-are-kept", () =>
        {
            var editor = new TextEditorController("one two") { TabWidth = 3, IndentWidth = 5, UseTabs = true, Overwrite = true };
            var layer = new TextPresentationLayer(editor.Document);
            var e = new TextEditor(editor) { Layers = [layer], RichTextLayer = layer, ReadOnly = true, AcceptsTab = false, Placeholder = "p", ShowLineNumbers = true, OverscanLines = 7 };
            var revision = layer.Revision;
            layer.ReplaceStyles([new TextStyleRange(new TextRange(0, 3), new Style { Color = Red }, "a")]);
            layer.SetHiddenRange("b", new TextRange(3, 1));
            return Join(e.Controller == editor, e.Layers!.Single() == layer, e.RichTextLayer == layer, e.ReadOnly, e.AcceptsTab, e.Placeholder, e.ShowLineNumbers, e.OverscanLines, editor.TabWidth, editor.IndentWidth, editor.UseTabs, editor.Overwrite, layer.Revision > revision, layer.RemoveProjection("b"), layer.RemoveProjection("b"), layer.Document == editor.Document);
        }),
        ("editor-line-numbers", () =>
        {
            string Left(bool numbers) { var host = Show(() => new TextEditor(new TextEditorController("a\nb")) { ShowLineNumbers = numbers, LineNumberColor = Red, BackgroundColor = Color.White, Width = 100, Height = 100, FontFamily = "Test" }); var picture = host.Capture(); return $"{Enumerable.Range(0, 100 * 30).Any(i => Pixel(picture, i % 30, i / 30) is ['f', 'f', .. var rest] && rest != "ffff")}"; }
            return Join(Left(true), Left(false));
        }),
        ("picture-after-a-change", () =>
        {
            var color = Red;
            var page = new Page(() => new Container(new Container(new Container { Width = 10, Height = 10 }, new Container { Width = 10, Height = 10 }) { Width = 100, Height = 100, BackgroundColor = color }));
            var host = Show(page);
            var before = Pixel(host.Capture(), 50, 50);
            color = Blue;
            page.Redraw();
            host.RenderFrame();
            return Join(before, Pixel(host.Capture(), 50, 50));
        }),
        ("page-scroll-from-an-editor", () =>
        {
            var editor = new TextEditorController(string.Concat(Enumerable.Repeat("line\n", 100)));
            var host = Show(() => new TextEditor(editor) { Width = 100, Height = 100, FontFamily = "Test" });
            editor.ScrollTo(0, 200);
            Frames(host, 60);
            var top = N(editor.ScrollTargetY);
            editor.Execute(new TextCommand(TextCommandKind.PageDown));
            var line = editor.Document.GetLineIndex(editor.Selection.Active.Offset) > 2;
            editor.Execute(new TextCommand(TextCommandKind.PageUp));
            return Join(top, line, editor.Selection.Active.Offset);
        }),
    ];
}
