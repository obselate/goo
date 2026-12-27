package GooCases

import Goo
import System
import System.Collections.Generic
import System.IO
import System.Linq
import System.Numerics
import System.Threading.Tasks

// One channel of an animated style, before and after its value changes.
private func Channel[T](from T, to T, style Func[Anim[T], AnimatedStyle], build Func[AnimatedStyle, Blob]) string {
    let at = (value T) -> {
        var anim = default(Anim[T])
        let page = Page(() -> Container{ Width: 200, Height: 200, BackgroundColor: Color.White, AlignItems: AlignItems.Start, build(style(anim)) })
        anim = page.Move(from)
        let host = Show(page, 200, 200)
        anim.Snap(value)
        host.RenderFrame()
        return host.Capture().Pixels
    }
    return at(from).AsSpan().SequenceEqual(at(to)) ? "same" : "changes"
}

// Every value that a page can set, and every value of the lists that a page can receive.
shared class Members {
    private let Red Color = Color.Rgb(255, 0, 0)
    private let Blue Color = Color.Rgb(0, 0, 255)

    // Compares the page before a change, halfway through it and after it. Each picture is the first one of its window.
    private func Change(build Func[bool, Blob]) string {
        let at = (change bool, frames int32) -> {
            var changed = false
            let page = Page(() -> Container{ Width: 200, Height: 200, BackgroundColor: Color.White, AlignItems: AlignItems.Start, build(changed) })
            let host = Show(page, 200, 200)
            changed = change
            page.Redraw()
            Frames(host, frames)
            return host.Capture().Pixels
        }
        let before = at(false, 1)
        let middle = at(true, 30)
        let after = at(true, 90)
        return before.AsSpan().SequenceEqual(after) ? "same" : middle.AsSpan().SequenceEqual(before) || middle.AsSpan().SequenceEqual(after) ? "jumps" : "moves"
    }

    // One value that changes, on a box or a text with a transition.
    private func Moves(changes ...(string, Func[Style], Func[Style])) string -> string.Join(" ", changes.Select(c -> "${c.Item1}:${Change(changed -> Container{ DefaultStyle: Style{ Width: 100, Height: 100, BackgroundColor: Color.Rgb(220, 220, 220), BorderColor: Color.Black, TransitionDuration: TimeSpan.FromSeconds(1), TransitionEasing: Easing.Linear }, Style: changed ? c.Item3() : c.Item2(), Text("some text"){ FontFamily = "Test" }, Container{ Width: 10, Height: 10, BackgroundColor: Red }, Container{ Width: 10, Height: 10, BackgroundColor: Blue } })}"))

    private func Panel(style AnimatedStyle) Blob -> Container{ Width: 100, Height: 100, BackgroundColor: Red, BorderWidth: 10, BorderColor: Color.Black, OutlineWidth: 5, OutlineColor: Color.Black, TextStrokeWidth: 1, TextStrokeColor: Color.Black, Animated: style, Text("some text"){ FontFamily = "Test" } }
    private func Line(style AnimatedStyle) Blob -> Shape(VectorPath.Parse("M0 5 L100 5", 100, 10), nil, Stroke(Color.Black, 6, dashes: []float64{ 10, 10 })){ Width = 100, Height = 20, Animated = style }

    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("sizes-are-kept", () -> {
            let e = Container{ Width: 1, Height: 2, MinWidth: 3, MinHeight: 4, MaxWidth: 5, MaxHeight: 6, AspectRatio: 7, Flex: 8, FlexGrow: 9, FlexShrink: 10, FlexBasis: 11 }
            let s = Style{ Width: 1, Height: 2, MinWidth: 3, MinHeight: 4, MaxWidth: 5, MaxHeight: 6, AspectRatio: 7, Flex: 8, FlexGrow: 9, FlexShrink: 10, FlexBasis: 11 }
            let set = Join(e.Width, e.Height, e.MinWidth, e.MinHeight, e.MaxWidth, e.MaxHeight, e.AspectRatio, e.Flex, e.FlexGrow, e.FlexShrink, e.FlexBasis)
            let same = set == Join(s.Width, s.Height, s.MinWidth, s.MinHeight, s.MaxWidth, s.MaxHeight, s.AspectRatio, s.Flex, s.FlexGrow, s.FlexShrink, s.FlexBasis)
            e.Width = e.Height = e.MinWidth = e.MinHeight = e.MaxWidth = e.MaxHeight = e.FlexBasis = nil
            e.AspectRatio = e.Flex = e.FlexGrow = e.FlexShrink = nil
            return Join(set, same, (e.Width ?? e.Height ?? e.MinWidth ?? e.MinHeight ?? e.MaxWidth ?? e.MaxHeight ?? e.FlexBasis) == nil, (e.AspectRatio ?? e.Flex ?? e.FlexGrow ?? e.FlexShrink) == nil)
        }),
        ("spacing-is-kept", () -> {
            let e = Container{ Padding: 1, PaddingStart: 2, PaddingEnd: 3, Margin: 4, MarginStart: 5, MarginEnd: 6, Gap: 7, RowGap: 8, ColumnGap: 9 }
            let s = Style{ Padding: 1, PaddingStart: 2, PaddingEnd: 3, Margin: 4, MarginStart: 5, MarginEnd: 6, Gap: 7, RowGap: 8, ColumnGap: 9 }
            let set = Join(e.Padding!!.Top, e.PaddingStart, e.PaddingEnd, e.Margin!!.Left, e.MarginStart, e.MarginEnd, e.Gap, e.RowGap, e.ColumnGap)
            let same = set == Join(s.Padding!!.Top, s.PaddingStart, s.PaddingEnd, s.Margin!!.Left, s.MarginStart, s.MarginEnd, s.Gap, s.RowGap, s.ColumnGap)
            e.Padding = e.Margin = nil
            e.PaddingStart = e.PaddingEnd = e.MarginStart = e.MarginEnd = e.Gap = e.RowGap = e.ColumnGap = nil
            return Join(set, same, (e.Padding ?? e.Margin) == nil, (e.PaddingStart ?? e.PaddingEnd ?? e.MarginStart ?? e.MarginEnd ?? e.Gap ?? e.RowGap ?? e.ColumnGap) == nil)
        }),
        ("places-are-kept", () -> {
            let e = Container{ Position: PositionType.Absolute, Inset: 1, Left: 2, Top: 3, Right: 4, Bottom: 5, Start: 6, End: 7, ZIndex: 8, Display: Display.None, Direction: Direction.RightToLeft, Visibility: Visibility.Hidden, AlignSelf: AlignSelf.End, Overflow: Overflow.Hidden, OverflowX: Overflow.Scroll, OverflowY: Overflow.Visible, OverflowFade: 9 }
            let s = Style{ Position: PositionType.Absolute, Inset: 1, Left: 2, Top: 3, Right: 4, Bottom: 5, Start: 6, End: 7, ZIndex: 8, Display: Display.None, Direction: Direction.RightToLeft, Visibility: Visibility.Hidden, AlignSelf: AlignSelf.End, Overflow: Overflow.Hidden, OverflowX: Overflow.Scroll, OverflowY: Overflow.Visible, OverflowFade: 9 }
            let set = Join(e.Position, e.Inset!!.Top, e.Left, e.Top, e.Right, e.Bottom, e.Start, e.End, e.ZIndex, e.Display, e.Direction, e.Visibility, e.AlignSelf, e.Overflow, e.OverflowX, e.OverflowY, e.OverflowFade!!.Left)
            let same = set == Join(s.Position, s.Inset!!.Top, s.Left, s.Top, s.Right, s.Bottom, s.Start, s.End, s.ZIndex, s.Display, s.Direction, s.Visibility, s.AlignSelf, s.Overflow, s.OverflowX, s.OverflowY, s.OverflowFade!!.Left)
            e.Left = e.Top = e.Right = e.Bottom = e.Start = e.End = nil
            return Join(set, same, (e.Left ?? e.Top ?? e.Right ?? e.Bottom ?? e.Start ?? e.End) == nil)
        }),
        ("alignment-is-kept", () -> {
            let e = Container{ FlexDirection: FlexDirection.RowReverse, FlexWrap: FlexWrap.Wrap, JustifyContent: JustifyContent.Center, AlignItems: AlignItems.End, AlignContent: AlignContent.SpaceBetween }
            let s = Style{ FlexDirection: FlexDirection.RowReverse, FlexWrap: FlexWrap.Wrap, JustifyContent: JustifyContent.Center, AlignItems: AlignItems.End, AlignContent: AlignContent.SpaceBetween }
            let b = Button{ FlexDirection: FlexDirection.RowReverse, FlexWrap: FlexWrap.Wrap, JustifyContent: JustifyContent.Center, AlignItems: AlignItems.End, AlignContent: AlignContent.SpaceBetween }
            let set = Join(e.FlexDirection, e.FlexWrap, e.JustifyContent, e.AlignItems, e.AlignContent)
            return Join(set, set == Join(s.FlexDirection, s.FlexWrap, s.JustifyContent, s.AlignItems, s.AlignContent), set == Join(b.FlexDirection, b.FlexWrap, b.JustifyContent, b.AlignItems, b.AlignContent))
        }),
        ("borders-are-kept", () -> {
            let e = Container{ BorderWidth: 1, BorderStartWidth: 2, BorderEndWidth: 3, BorderColor: Red, BorderStartColor: Blue, BorderEndColor: Blue, BorderStyle: BorderStyle.Dashed, BorderRadius: 4, BorderTopLeftRadius: 5, BorderTopRightRadius: 6, BorderBottomLeftRadius: 7, BorderBottomRightRadius: 8, OutlineWidth: 9, OutlineColor: Red, OutlineOffset: 10 }
            let s = Style{ BorderWidth: 1, BorderStartWidth: 2, BorderEndWidth: 3, BorderColor: Red, BorderStartColor: Blue, BorderEndColor: Blue, BorderStyle: BorderStyle.Dashed, BorderRadius: 4, BorderTopLeftRadius: 5, BorderTopRightRadius: 6, BorderBottomLeftRadius: 7, BorderBottomRightRadius: 8, OutlineWidth: 9, OutlineColor: Red, OutlineOffset: 10 }
            let set = Join(e.BorderWidth!!.Top, e.BorderStartWidth, e.BorderEndWidth, e.BorderColor!!.Top == Red, e.BorderStartColor == Blue, e.BorderEndColor == Blue, e.BorderStyle, e.BorderRadius, e.BorderTopLeftRadius, e.BorderTopRightRadius, e.BorderBottomLeftRadius, e.BorderBottomRightRadius, e.OutlineWidth, e.OutlineColor == Red, e.OutlineOffset)
            return Join(set, set == Join(s.BorderWidth!!.Top, s.BorderStartWidth, s.BorderEndWidth, s.BorderColor!!.Top == Red, s.BorderStartColor == Blue, s.BorderEndColor == Blue, s.BorderStyle, s.BorderRadius, s.BorderTopLeftRadius, s.BorderTopRightRadius, s.BorderBottomLeftRadius, s.BorderBottomRightRadius, s.OutlineWidth, s.OutlineColor == Red, s.OutlineOffset))
        }),
        ("paint-is-kept", () -> {
            let gradient Gradient = LinearGradient(90, Red, Blue)
            let picture = Fill(Red)
            let path = VectorPath.Circle()
            let animated = AnimatedStyle{}
            let e = Container{ BackgroundColor: Red, BackgroundGradient: gradient, BackgroundImageSource: picture, BackgroundImageFit: ContentFit.Cover, ClipPath: path, ClipPathFit: ContentFit.Contain, ClipPathFillRule: FillRule.EvenOdd, Opacity: 0.5, BlendMode: BlendMode.Screen, BackdropBlur: 3, Shader: Shader.None, Transform: Transform(1, 2, 3), TransformOriginX: 4, TransformOriginY: 5, BoxShadow: BoxShadow(1, 2, 3, Red), BoxShadows: []BoxShadow{ BoxShadow(4, 5, 6, Red), BoxShadow(7, 8, 9, Red) }, Cursor: Cursor.Move, Animated: animated }
            let s = Style{ BackgroundColor: Red, BackgroundGradient: gradient, BackgroundImageSource: picture, BackgroundImageFit: ContentFit.Cover, ClipPath: path, ClipPathFit: ContentFit.Contain, ClipPathFillRule: FillRule.EvenOdd, Opacity: 0.5, BlendMode: BlendMode.Screen, BackdropBlur: 3, Shader: Shader.None, Transform: Transform(1, 2, 3), TransformOriginX: 4, TransformOriginY: 5, BoxShadow: BoxShadow(1, 2, 3, Red), BoxShadows: []BoxShadow{ BoxShadow(4, 5, 6, Red), BoxShadow(7, 8, 9, Red) }, Cursor: Cursor.Move, Animated: animated }
            let set = Join(e.BackgroundColor == Red, e.BackgroundGradient == gradient, e.BackgroundImageSource == picture, e.BackgroundImageFit, e.ClipPath!!.Equals(path), e.ClipPathFit, e.ClipPathFillRule, e.Opacity, e.BlendMode, e.BackdropBlur, e.Shader == Shader.None, e.Transform!!.TranslateX, e.TransformOriginX, e.TransformOriginY, e.BoxShadow!!.OffsetX, e.BoxShadows!!.Count, e.Cursor, e.Animated == animated)
            return Join(set, set == Join(s.BackgroundColor == Red, s.BackgroundGradient == gradient, s.BackgroundImageSource == picture, s.BackgroundImageFit, s.ClipPath!!.Equals(path), s.ClipPathFit, s.ClipPathFillRule, s.Opacity, s.BlendMode, s.BackdropBlur, s.Shader == Shader.None, s.Transform!!.TranslateX, s.TransformOriginX, s.TransformOriginY, s.BoxShadow!!.OffsetX, s.BoxShadows!!.Count, s.Cursor, s.Animated == animated))
        }),
        ("text-values-are-kept", () -> {
            let e = Text("a"){ FontFamily = "Test", FontSize = 1, FontWeight = 2, FontStyle = FontStyle.Italic, LetterSpacing = 3, LineHeight = 4, Color = Red, TextAlign = TextAlign.End, TextDecoration = TextDecoration.LineThrough, TextWrap = TextWrap.NoWrap, TextTransform = TextTransform.Uppercase, TextTrimming = TextTrimming.Ellipsis, TextMaxLines = 5, TextShadow = TextShadow(1, 2, 3, Red), TextShadows = []TextShadow{ TextShadow(1, 2, 3, Red) }, TextStrokeWidth = 6, TextStrokeColor = Blue, Language = "de", SelectionColor = Red }
            let s = Style{ FontFamily: "Test", FontSize: 1, FontWeight: 2, FontStyle: FontStyle.Italic, LetterSpacing: 3, LineHeight: 4, Color: Red, TextAlign: TextAlign.End, TextDecoration: TextDecoration.LineThrough, TextWrap: TextWrap.NoWrap, TextTransform: TextTransform.Uppercase, TextTrimming: TextTrimming.Ellipsis, TextMaxLines: 5, TextShadow: TextShadow(1, 2, 3, Red), TextShadows: []TextShadow{ TextShadow(1, 2, 3, Red) }, TextStrokeWidth: 6, TextStrokeColor: Blue, Language: "de", SelectionColor: Red }
            let set = Join(e.FontFamily, e.FontSize, e.FontWeight, e.FontStyle, e.LetterSpacing, e.LineHeight, e.Color == Red, e.TextAlign, e.TextDecoration, e.TextWrap, e.TextTransform, e.TextTrimming, e.TextMaxLines, e.TextShadow!!.Blur, e.TextShadows!!.Count, e.TextStrokeWidth, e.TextStrokeColor == Blue, e.Language, e.SelectionColor == Red)
            return Join(set, set == Join(s.FontFamily, s.FontSize, s.FontWeight, s.FontStyle, s.LetterSpacing, s.LineHeight, s.Color == Red, s.TextAlign, s.TextDecoration, s.TextWrap, s.TextTransform, s.TextTrimming, s.TextMaxLines, s.TextShadow!!.Blur, s.TextShadows!!.Count, s.TextStrokeWidth, s.TextStrokeColor == Blue, s.Language, s.SelectionColor == Red))
        }),
        ("shape-values-are-kept", () -> {
            let stroke = Stroke(Red, 2)
            let e = Shape(VectorPath.Circle(), Red, stroke){ Fit = ContentFit.Cover, FillRule = FillRule.EvenOdd, CornerRadius = 1, StrokeStart = 0.25, StrokeEnd = 0.75 }
            let s = Style{ ShapeFill: Red, ShapeStroke: stroke, ShapeFit: ContentFit.Cover, ShapeFillRule: FillRule.EvenOdd, ShapeCornerRadius: 1, StrokeStart: 0.25, StrokeEnd: 0.75 }
            let set = Join(e.Fill!!.Color == Red, e.Stroke == stroke, e.Fit, e.FillRule, e.CornerRadius, e.StrokeStart, e.StrokeEnd)
            return Join(set, set == Join(s.ShapeFill!!.Color == Red, s.ShapeStroke == stroke, s.ShapeFit, s.ShapeFillRule, s.ShapeCornerRadius, s.StrokeStart, s.StrokeEnd), e.Path.Equals(VectorPath.Circle()), e.Draw == nil)
        }),
        ("changes-over-time-are-kept", () -> {
            let second = TimeSpan.FromSeconds(1)
            let layout = LayoutTransition(second, Easing.EaseIn)
            let e = Container{ TransitionDuration: second, TransitionDelay: second, TransitionEasing: Easing.EaseIn, TransitionProperties: []TransitionProperty{ TransitionProperty.Opacity, TransitionProperty.Width }, LayoutTransition: layout }
            let s = Style{ TransitionDuration: second, TransitionDelay: second, TransitionEasing: Easing.EaseIn, TransitionProperties: []TransitionProperty{ TransitionProperty.Opacity, TransitionProperty.Width }, LayoutTransition: layout }
            let set = Join(e.TransitionDuration, e.TransitionDelay, e.TransitionEasing, string.Join(",", e.TransitionProperties!!), e.LayoutTransition == layout)
            return Join(set, set == Join(s.TransitionDuration, s.TransitionDelay, s.TransitionEasing, string.Join(",", s.TransitionProperties!!), s.LayoutTransition == layout))
        }),
        ("state-styles-are-kept", () -> {
            let a = Style{}
            let b = Style{}
            let c = Style{}
            let d = Style{}
            let f = Style{}
            let e = Container{ DefaultStyle: f, Style: f, HoverStyle: a, ActiveStyle: b, FocusStyle: c, DisabledStyle: d, Class: "x y" }
            let s = Style{ HoverStyle: a, ActiveStyle: b, FocusStyle: c, DisabledStyle: d }
            return Join(e.DefaultStyle == f, e.Style == f, e.HoverStyle == a, e.ActiveStyle == b, e.FocusStyle == c, e.DisabledStyle == d, e.Class, s.HoverStyle == a, s.ActiveStyle == b, s.FocusStyle == c, s.DisabledStyle == d, Style{ BasedOn: a }.BasedOn == a)
        }),
        ("editor-colors-and-scrollbars-are-kept", () -> {
            let one = Scrollbar{}
            let two = Scrollbar{}
            let three = Scrollbar{}
            let s = Style{ SelectionColor: Red, CaretColor: Red, PlaceholderColor: Red, LineNumberColor: Red, CurrentLineColor: Red, Scrim: Red, ImageFit: ContentFit.Cover, Scrollbar: one, ScrollbarX: two, ScrollbarY: three }
            let e = TextEditor(TextEditorController()){ SelectionColor = Red, CaretColor = Red, PlaceholderColor = Red, LineNumberColor = Red, CurrentLineColor = Red, Scrollbar = one, ScrollbarX = two, ScrollbarY = three }
            let v = Virtual(1, 1, _ -> Container{}){ Scrollbar = one, ScrollbarX = two, ScrollbarY = three }
            return Join(s.SelectionColor == Red, s.CaretColor == Red, s.PlaceholderColor == Red, s.LineNumberColor == Red, s.CurrentLineColor == Red, s.Scrim == Red, s.ImageFit, s.Scrollbar == one, s.ScrollbarX == two, s.ScrollbarY == three, e.SelectionColor == Red, e.CaretColor == Red, e.PlaceholderColor == Red, e.LineNumberColor == Red, e.CurrentLineColor == Red, e.Scrollbar == one, e.ScrollbarX == two, e.ScrollbarY == three, v.Scrollbar == one, v.ScrollbarX == two, v.ScrollbarY == three)
        }),
        ("handlers-are-kept", () -> {
            let handle = ElementHandle{}
            let click Action = () -> { }
            let later Func[Task] = () -> Task.CompletedTask
            let pointer Action[PointerEvent] = _ -> { }
            let drag Action[PointerDragEvent] = _ -> { }
            let wheel Action[WheelEvent] = _ -> { }
            let key Func[KeyEvent, bool] = _ -> true
            let focus Action[FocusEvent] = _ -> { }
            let e = Container{ Handle: handle, FocusTarget: handle, Focusable: true, TabStop: false, AutoFocus: true, Disabled: true, OnClick: click, OnClickAsync: later, OnPointerDown: pointer, OnPointerMove: pointer, OnPointerUp: pointer, OnPointerCancel: pointer, OnPointerEnter: pointer, OnPointerLeave: pointer, OnPointerDrag: drag, PointerDragThreshold: 5, PointerDragAxis: LayoutAxis.Horizontal, OnWheel: wheel, OnKeyDown: key, OnKeyUp: key, OnFocus: focus, OnBlur: focus, AccessibilityName: "name", AccessibilityRole: AccessibilityRole.Tab }
            return Join(e.Handle == handle, e.FocusTarget == handle, e.Focusable, e.TabStop, e.AutoFocus, e.Disabled, e.OnClick == click, e.OnClickAsync == later, []Action[PointerEvent]?{ e.OnPointerDown, e.OnPointerMove, e.OnPointerUp, e.OnPointerCancel, e.OnPointerEnter, e.OnPointerLeave }.All(p -> p == pointer), e.OnPointerDrag == drag, e.PointerDragThreshold, e.PointerDragAxis, e.OnWheel == wheel, e.OnKeyDown == key, e.OnKeyUp == key, e.OnFocus == focus, e.OnBlur == focus, e.AccessibilityName, e.AccessibilityRole)
        }),
        ("accessibility-values-are-kept", () -> {
            let target = ElementHandle{}
            let links = AccessibilityRelationships{ LabelledBy: []ElementHandle{ target }, DescribedBy: []ElementHandle{ target }, Controls: []ElementHandle{ target }, Owns: []ElementHandle{ target }, FlowTo: []ElementHandle{ target }, ErrorMessage: []ElementHandle{ target }, ActiveDescendant: target }
            let e = Accessibility{ Role: AccessibilityRole.Custom, CustomRole: "own", Name: "n", Description: "d", Value: "v", ReadOnly: true, Modal: true, Multiline: true, MultiSelectable: true, Relationships: links, Range: AccessibilityValue(1, 0, 2, "one") }
            return Join(e.Role, e.CustomRole, e.Name, e.Description, e.Value, e.ReadOnly, e.Modal, e.Multiline, e.MultiSelectable, e.Relationships == links, e.Range!!.Now, e.Range!!.Minimum, e.Range!!.Maximum, e.Range!!.Text, []IReadOnlyList[ElementHandle]{ links.LabelledBy, links.DescribedBy, links.Controls, links.Owns, links.FlowTo, links.ErrorMessage }.All(l -> l.Single() == target), links.ActiveDescendant == target)
        }),
        ("children-are-listed", () -> {
            let one Blob = Text("1")
            let two Blob = Text("2")
            return Join(Container(one, two).Children.Count, Row(one, two).Children.Count, Column(one, two).Children.Count, Button(one, two).Children.Count, Portal(one, two).Children.Count, Container(){ one, two }.Children[1] == two, string.Join("", Row(){ one, two }.Children.Select(c -> cast[Text](c).Content)))
        }),
        ("each-key-reaches-the-page", () -> {
            let keys = List[Key]{}
            var ups = 0
            let host = Show(() -> Container{ Focusable: true, AutoFocus: true, OnKeyDown: e -> {
                keys.Add(e.Key)
                return true
            }, OnKeyUp: _ -> {
                ups++
                return true
            } })
            host.RenderFrame()
            let all = Enum.GetValues[Key]().Distinct().Where(k -> k != Key.Unknown).ToArray()
            for key in all { Press(host, key) }
            return Join(all.Length, ups, string.Join(" ", all.Except(keys)), "|", string.Join(" ", all.Take(12)))
        }),
        ("each-modifier-reaches-the-page", () -> {
            var seen = ""
            let host = Show(() -> Container{ Focusable: true, AutoFocus: true, OnKeyDown: e -> {
                let m = e.Modifiers
                seen += "${(m.HasCtrl ? "ctrl" : "")}${(m.HasShift ? "shift" : "")}${(m.HasAlt ? "alt" : "")}${(m.HasSuper ? "super" : "")}. "
                return true
            } })
            host.RenderFrame()
            for modifiers in []KeyModifiers{ KeyModifiers.None, KeyModifiers.Shift, KeyModifiers.Ctrl, KeyModifiers.Alt, KeyModifiers.Super, KeyModifiers.Ctrl | KeyModifiers.Shift } { Press(host, Key.A, modifiers) }
            return seen.TrimEnd()
        }),
        ("each-button-reaches-the-page", () -> {
            var seen = ""
            let host = Show(() -> Container{ Width: 50, Height: 50, OnPointerDown: e -> seen += "${e.Button}:${e.Device}:${e.PointerId} " })
            for button in []PointerButton{ PointerButton.Primary, PointerButton.Secondary, PointerButton.Middle, PointerButton.Back, PointerButton.Forward } {
                Down(host, 5, 5, PointerDevice.Mouse, button)
                Up(host, 5, 5, PointerDevice.Mouse, button)
            }
            Down(host, 5, 5, PointerDevice.Pen)
            return seen.TrimEnd()
        }),
        ("each-role-reaches-the-reader", () -> {
            let roles = Enum.GetValues[AccessibilityRole]().Where(r -> r is not (AccessibilityRole.Auto or AccessibilityRole.None or AccessibilityRole.Custom)).ToArray()
            let host = Show(() -> Column(){ ...roles.Select(role -> Container{ AccessibilityRole: role, AccessibilityName: "$role" }) })
            return Join(roles.Length, string.Join(" ", roles.Where(role -> host.Find(role, "$role") == nil)))
        }),
        ("own-role", () -> Join(Show(() -> Container{ Accessibility: Accessibility{ Role: AccessibilityRole.Custom, CustomRole: "own", Name: "a" } }).Find(AccessibilityRole.Custom)!!.CustomRole, Error(() -> Show(() -> Container{ AccessibilityRole: AccessibilityRole.Custom })))),
        ("each-blend-mode-differs", () -> string.Join(" ", Enum.GetValues[BlendMode]().Select(mode -> "$mode:${Colors(() -> Container(Container{ Width: 50, Height: 50, BackgroundColor: Color.Rgb(100, 150, 200) }, Container{ Position: PositionType.Absolute, Width: 50, Height: 50, BackgroundColor: Color.Rgb(200, 100, 50), BlendMode: mode }), 10, 10)}"))),
        ("each-easing-differs", () -> string.Join(" ", Enum.GetValues[Easing]().Select(easing -> {
            let page = Page{}
            let host = Show(page)
            let anim = page.Move(0.0)
            anim.Play(0, 100, Motion.Tween(TimeSpan.FromSeconds(1), easing))
            Frames(host, 16)
            return "$easing:${N(Math.Round(anim.Value))}"
        }))),
        ("each-size-changes-over-time", () -> Moves(
            ("Width", () -> Style{ Width: 50 }, () -> Style{ Width: 150 }), ("Height", () -> Style{ Height: 50 }, () -> Style{ Height: 150 }), ("MinWidth", () -> Style{ MinWidth: 100 }, () -> Style{ MinWidth: 150 }), ("MinHeight", () -> Style{ MinHeight: 100 }, () -> Style{ MinHeight: 150 }),
            ("MaxWidth", () -> Style{ MaxWidth: 100 }, () -> Style{ MaxWidth: 50 }), ("MaxHeight", () -> Style{ MaxHeight: 100 }, () -> Style{ MaxHeight: 50 }), ("Padding", () -> Style{ Padding: 0 }, () -> Style{ Padding: 30 }), ("Margin", () -> Style{ Margin: 0 }, () -> Style{ Margin: 30 }), ("RowGap", () -> Style{ RowGap: 0 }, () -> Style{ RowGap: 20 }),
            ("Left", () -> Style{ Left: 0 }, () -> Style{ Left: 50 }), ("Top", () -> Style{ Top: 0 }, () -> Style{ Top: 50 }), ("Right", () -> Style{ Right: 0 }, () -> Style{ Right: -50 }), ("Bottom", () -> Style{ Bottom: 0 }, () -> Style{ Bottom: -50 }))),
        ("each-paint-changes-over-time", () -> Moves(
            ("BackgroundColor", () -> Style{ BackgroundColor: Red }, () -> Style{ BackgroundColor: Blue }), ("BorderWidth", () -> Style{ BorderWidth: 0 }, () -> Style{ BorderWidth: 20 }), ("BorderColor", () -> Style{ BorderWidth: 5, BorderColor: Red }, () -> Style{ BorderWidth: 5, BorderColor: Blue }), ("BorderRadius", () -> Style{ BorderRadius: 0 }, () -> Style{ BorderRadius: 50 }),
            ("Opacity", () -> Style{ Opacity: 1 }, () -> Style{ Opacity: 0 }), ("BoxShadow", () -> Style{ BoxShadow: BoxShadow(0, 0, 0, Red) }, () -> Style{ BoxShadow: BoxShadow(20, 0, 0, Red) }), ("Transform", () -> Style{ Transform: Transform{} }, () -> Style{ Transform: Transform(translateX: 50) }), ("OutlineWidth", () -> Style{ OutlineColor: Red, OutlineWidth: 0 }, () -> Style{ OutlineColor: Red, OutlineWidth: 20 }),
            ("OutlineColor", () -> Style{ OutlineColor: Red, OutlineWidth: 5 }, () -> Style{ OutlineColor: Blue, OutlineWidth: 5 }), ("BackgroundGradient", () -> Style{ BackgroundGradient: LinearGradient(90, Red, Red) }, () -> Style{ BackgroundGradient: LinearGradient(90, Blue, Blue) }))),
        ("each-text-value-changes-over-time", () -> Moves(
            ("Color", () -> Style{ Color: Red }, () -> Style{ Color: Blue }), ("FontSize", () -> Style{ FontSize: 10 }, () -> Style{ FontSize: 20 }), ("FontWeight", () -> Style{ FontWeight: 200 }, () -> Style{ FontWeight: 900 }), ("LetterSpacing", () -> Style{ LetterSpacing: 0 }, () -> Style{ LetterSpacing: 5 }), ("LineHeight", () -> Style{ LineHeight: 1 }, () -> Style{ LineHeight: 3 }),
            ("TextStrokeColor", () -> Style{ TextStrokeWidth: 1, TextStrokeColor: Red }, () -> Style{ TextStrokeWidth: 1, TextStrokeColor: Blue }), ("TextShadow", () -> Style{ TextShadow: TextShadow(0, 0, 0, Red) }, () -> Style{ TextShadow: TextShadow(20, 0, 0, Red) }))),
        ("each-part-of-an-animated-style", () -> string.Join(" ", [](string, Func[string]){
            ("Opacity", () -> Channel(1.0, 0.5, a -> AnimatedStyle{ Opacity: a }, Panel)), ("Translate", () -> Channel(Point{}, Point(9, 9), a -> AnimatedStyle{ Translate: a }, Panel)), ("Rotate", () -> Channel(0.0, 45, a -> AnimatedStyle{ Rotate: a }, Panel)), ("Scale", () -> Channel(1.0, 0.5, a -> AnimatedStyle{ Scale: a }, Panel)), ("ScaleX", () -> Channel(1.0, 0.5, a -> AnimatedStyle{ ScaleX: a }, Panel)), ("ScaleY", () -> Channel(1.0, 0.5, a -> AnimatedStyle{ ScaleY: a }, Panel)),
            ("BackgroundColor", () -> Channel(Red, Blue, a -> AnimatedStyle{ BackgroundColor: a }, Panel)), ("Color", () -> Channel(Red, Blue, a -> AnimatedStyle{ Color: a }, Panel)), ("BorderColor", () -> Channel(Red, Blue, a -> AnimatedStyle{ BorderColor: a }, Panel)), ("BorderLeftColor", () -> Channel(Red, Blue, a -> AnimatedStyle{ BorderLeftColor: a }, Panel)), ("BorderTopColor", () -> Channel(Red, Blue, a -> AnimatedStyle{ BorderTopColor: a }, Panel)), ("BorderRightColor", () -> Channel(Red, Blue, a -> AnimatedStyle{ BorderRightColor: a }, Panel)), ("BorderBottomColor", () -> Channel(Red, Blue, a -> AnimatedStyle{ BorderBottomColor: a }, Panel)), ("BorderStartColor", () -> Channel(Red, Blue, a -> AnimatedStyle{ BorderStartColor: a }, Panel)), ("BorderEndColor", () -> Channel(Red, Blue, a -> AnimatedStyle{ BorderEndColor: a }, Panel)),
            ("BorderRadius", () -> Channel(Length.Px(0), Length.Px(40), a -> AnimatedStyle{ BorderRadius: a }, Panel)), ("OutlineColor", () -> Channel(Red, Blue, a -> AnimatedStyle{ OutlineColor: a }, Panel)), ("OutlineWidth", () -> Channel(Length.Px(0), Length.Px(9), a -> AnimatedStyle{ OutlineWidth: a }, Panel)), ("OutlineOffset", () -> Channel(Length.Px(0), Length.Px(9), a -> AnimatedStyle{ OutlineOffset: a }, Panel)), ("TextStrokeColor", () -> Channel(Red, Blue, a -> AnimatedStyle{ TextStrokeColor: a }, Panel)), ("TextStrokeWidth", () -> Channel(Length.Px(0), Length.Px(3), a -> AnimatedStyle{ TextStrokeWidth: a }, Panel)),
            ("Fill", () -> Channel(Red, Blue, a -> AnimatedStyle{ Fill: a }, a -> Shape(VectorPath.Rect(), Red){ Width = 50, Height = 50, Animated = a })), ("Stroke", () -> Channel(Red, Blue, a -> AnimatedStyle{ Stroke: a }, Line)), ("StrokeStart", () -> Channel(0.0, 0.5, a -> AnimatedStyle{ StrokeStart: a }, Line)), ("StrokeEnd", () -> Channel(1.0, 0.5, a -> AnimatedStyle{ StrokeEnd: a }, Line)), ("DashOffset", () -> Channel(0.0, 5, a -> AnimatedStyle{ DashOffset: a }, Line))
        }.Select(c -> "${c.Item1}:${c.Item2()}"))),
        ("shader-values", () -> {
            let shader = Shader("Internal.backdrop_blur", typeof(Container).Assembly)
            using let data = ShaderData([16]uint8)
            let set = Join(shader.SetParameter(0, 1, 2, 3, 4), shader.SetParameter(0, 1, 2, 3, 4), shader.GetParameter(0), shader.SetParameter(1, Red), shader.GetParameter(1).X, shader.SetParameter(2, Vector2(1, 2), 3), shader.GetParameter(2).Z, shader.SetParameter(3, Vector4(4)), shader.GetParameter(3).W)
            let kept = Join(shader.SetData(0, data), shader.GetData(0) == data, data.ByteLength, data.IsDisposed)
            let version = data.ContentVersion
            data.Publish([32]uint8)
            return Join(set, kept, data.ByteLength, data.ContentVersion > version, shader.SamplesBackdrop, shader.Playing, Error(() -> shader.SetParameter(-1, 1)), Error(() -> shader.GetParameter(99)), Shader.None.ReplacesBackdrop)
        }),
        ("shader-data-gives-its-bytes-back", () -> {
            var released = ""
            let data = ShaderData.Transfer([16]uint8, () -> released += "first ")
            data.PublishTransferred([16]uint8, () -> released += "second ")
            let after = released
            data.Dispose()
            return Join(after.TrimEnd(), "|", released.TrimEnd(), data.IsDisposed)
        }),
        ("shader-on-the-processor", () -> Colors(() -> Container{ Width: 50, Height: 50, BackgroundColor: Red, Shader: Shader.None }, 10, 10)),
        ("picture-that-moves-its-pixels", () -> {
            var released = 0
            using let source = DynamicImageSource()
            source.PublishTransfer(2, 2, [16]uint8, () -> released++)
            let size = Join(source.HasImage, source.Width, source.Height)
            source.Publish(Fill(Red, 8, 8), true)
            return Join(size, released, source.Width)
        }),
        ("files-to-transfer", () -> {
            let path = Path.Combine(Path.GetTempPath(), "a file.txt")
            let data = TransferData.FromFiles([]string{ path })
            return Join(data.Uris.Count, data.Uris[0].LocalPath == path, data.Representations.Count, Error(() -> TransferData.FromFiles([]string{ "relative.txt" })))
        }),
        ("window-members", () -> {
            let host = Show(Page{})
            let window = host.Window!!
            return Join(window.IsVisible, window.Capabilities, window.Occlusion, window.BackdropAvailable, window.CanMove, window.NativeHandle.Kind, window.GetDisplays().Count, window.GetCurrentDisplay() == nil, window.BeginMove(), window.BeginResize(WindowEdge.Top), window.Hide(), window.RequestActivation(), window.CapturePlacement() == nil, window.SupportsShaders, window.CanPickFiles, window.TitlebarControlsRect == nil, window.ShowSystemMenu(Point{}))
        }),
        ("window-values-are-kept", () -> {
            let owner = Window{}
            let icon = Fill(Red)
            let w = Window{ Title: "a", X: 1, Y: 2, MinSize: LayoutSize(3, 4), MaxSize: LayoutSize(5, 6), Resizable: false, Decorated: false, ResizeBand: 7, State: WindowState.Maximized, Topmost: true, Focusable: false, Modal: true, Owner: owner, Icon: icon, VSync: false, SizeToContent: SizeToContent.Both, InitiallyVisible: false, ContentUnderTitlebar: true, Backdrop: WindowBackdrop.Blurred, BackdropFallbackColor: Red, ThemeMode: ThemeMode.Dark, Foreground: Red }
            return Join(w.Title, w.X, w.Y, N(w.MinSize.Height), N(w.MaxSize.Width), w.Resizable, w.Decorated, w.ResizeBand, w.State, w.Topmost, w.Focusable, w.Modal, w.Owner == owner, w.Icon == icon, w.VSync, w.SizeToContent, w.InitiallyVisible, w.ContentUnderTitlebar, w.Backdrop, w.BackdropFallbackColor == Red, w.ThemeMode, w.Foreground == Red)
        }),
        ("focus-by-code", () -> {
            let one = ElementHandle{}
            let two = ElementHandle{}
            let host = Show(() -> Column(Button{ Handle: one, Height: 20 }, Button{ Handle: two, Height: 20 }))
            let input = host.Window!!.Input
            let at = () -> {
                host.RenderFrame()
                return one.IsFocused ? "one" : two.IsFocused ? "two" : "none"
            }
            input.MoveFocus()
            let first = at()
            input.MoveFocus()
            let second = at()
            input.MoveFocus(false)
            let back = at()
            two.Focus()
            at()
            two.Blur()
            return Join(first, second, back, at())
        }),
        ("editor-values-are-kept", () -> {
            let editor = TextEditorController("one two"){ TabWidth = 3, IndentWidth = 5, UseTabs = true, Overwrite = true }
            let layer = TextPresentationLayer(editor.Document)
            let e = TextEditor(editor){ Layers = []TextPresentationLayer{ layer }, RichTextLayer = layer, ReadOnly = true, AcceptsTab = false, Placeholder = "p", ShowLineNumbers = true, OverscanLines = 7 }
            let revision = layer.Revision
            layer.ReplaceStyles([]TextStyleRange{ TextStyleRange(TextRange(0, 3), Style{ Color: Red }, "a") })
            layer.SetHiddenRange("b", TextRange(3, 1))
            return Join(e.Controller == editor, e.Layers.Single() == layer, e.RichTextLayer == layer, e.ReadOnly, e.AcceptsTab, e.Placeholder, e.ShowLineNumbers, e.OverscanLines, editor.TabWidth, editor.IndentWidth, editor.UseTabs, editor.Overwrite, layer.Revision > revision, layer.RemoveProjection("b"), layer.RemoveProjection("b"), layer.Document == editor.Document)
        }),
        ("editor-line-numbers", () -> {
            let left = (numbers bool) -> {
                let host = Show(() -> TextEditor(TextEditorController("a\nb")){ ShowLineNumbers = numbers, LineNumberColor = Red, BackgroundColor = Color.White, Width = 100, Height = 100, FontFamily = "Test" })
                let picture = host.Capture()
                return "${Enumerable.Range(0, 100 * 30).Select(i -> Pixel(picture, i % 30, i / 30)).Any(color -> color.StartsWith("ff") && color != "ffffff")}"
            }
            return Join(left(true), left(false))
        }),
        ("picture-after-a-change", () -> {
            var color = Red
            let page = Page(() -> Container(Container{ Width: 100, Height: 100, BackgroundColor: color, Container{ Width: 10, Height: 10 }, Container{ Width: 10, Height: 10 } }))
            let host = Show(page)
            let before = Pixel(host.Capture(), 50, 50)
            color = Blue
            page.Redraw()
            host.RenderFrame()
            return Join(before, Pixel(host.Capture(), 50, 50))
        }),
        ("page-scroll-from-an-editor", () -> {
            let editor = TextEditorController(string.Concat(Enumerable.Repeat("line\n", 100)))
            let host = Show(() -> TextEditor(editor){ Width = 100, Height = 100, FontFamily = "Test" })
            editor.ScrollTo(0, 200)
            Frames(host, 60)
            let top = N(editor.ScrollTargetY)
            editor.Execute(TextCommand(TextCommandKind.PageDown))
            let line = editor.Document.GetLineIndex(editor.Selection.Active.Offset) > 2
            editor.Execute(TextCommand(TextCommandKind.PageUp))
            return Join(top, line, editor.Selection.Active.Offset)
        })
    }
}
