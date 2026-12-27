// Every value that a page can set, and every value of the lists that a page can receive.
module Members

// A page and the animation that it reads are recursive values.
#nowarn "40"

open System
open System.Collections.Generic
open System.IO
open System.Numerics
open System.Threading
open System.Threading.Tasks
open Goo
open Goo.Embedding
open type Kit

let red, blue = Color.Rgb(255, 0, 0), Color.Rgb(0, 0, 255)
let second = TimeSpan.FromSeconds 1L

let paper (child: Blob) = Container(child, Width = 200, Height = 200, BackgroundColor = Color.White, AlignItems = AlignItems.Start)

let empty (values: Nullable<'T> list) = values |> List.forall (fun value -> not value.HasValue)

// Compares the page before a change, halfway through it and after it. Each picture is the first one of its window.
let change (build: bool -> Blob) =
    let at next frames =
        let changed = ref false
        let page = Page(fun () -> paper (build changed.Value))
        let host = ShowCell(page, 200, 200)
        changed.Value <- next
        page.Redraw()
        Frames(host, frames)
        host.Capture().Pixels
    let before, middle, after = at false 1, at true 30, at true 90
    if before = after then "same"
    elif middle = before || middle = after then "jumps"
    else "moves"

// One value that changes, on a box or a text with a transition.
let moves (changes: (string * (bool -> Style)) list) =
    let build style changed : Blob =
        Container(
            Text("some text", FontFamily = "Test"),
            Container(Width = 10, Height = 10, BackgroundColor = red),
            Container(Width = 10, Height = 10, BackgroundColor = blue),
            DefaultStyle = Style(Width = 100, Height = 100, BackgroundColor = Color.Rgb(220, 220, 220), BorderColor = Color.Black, TransitionDuration = second, TransitionEasing = Easing.Linear),
            Style = style changed)
    String.Join(" ", [ for name, style in changes -> $"{name}:{change (build style)}" ])

// One channel of an animated style, before and after its value changes.
let channel (first: 'T) (last: 'T) (style: Anim<'T> -> AnimatedStyle) (build: AnimatedStyle -> Blob) =
    let at value =
        let rec page: Page = Page(fun () -> paper (build (style anim)))
        and anim: Anim<'T> = page.Move first
        let host = ShowCell(page, 200, 200)
        anim.Snap value
        host.RenderFrame()
        host.Capture().Pixels
    if at first = at last then "same" else "changes"

let panel style : Blob =
    Container(
        Text("some text", FontFamily = "Test"),
        Width = 100,
        Height = 100,
        BackgroundColor = red,
        BorderWidth = 10,
        BorderColor = Color.Black,
        OutlineWidth = 5,
        OutlineColor = Color.Black,
        TextStrokeWidth = 1,
        TextStrokeColor = Color.Black,
        Animated = style)

let line style : Blob =
    Shape(VectorPath.Parse("M0 5 L100 5", 100, 10), Nullable(), Stroke(Color.Black, 6, dashes = [| 10.0; 10.0 |]), Width = 100, Height = 20, Animated = style)

let cases : (string * (unit -> string)) list = [
    "sizes-are-kept", fun () ->
        let e = Container(Width = 1, Height = 2, MinWidth = 3, MinHeight = 4, MaxWidth = 5, MaxHeight = 6, AspectRatio = 7, Flex = 8, FlexGrow = 9, FlexShrink = 10, FlexBasis = 11)
        let s = Style(Width = 1, Height = 2, MinWidth = 3, MinHeight = 4, MaxWidth = 5, MaxHeight = 6, AspectRatio = 7, Flex = 8, FlexGrow = 9, FlexShrink = 10, FlexBasis = 11)
        let set = Join(e.Width, e.Height, e.MinWidth, e.MinHeight, e.MaxWidth, e.MaxHeight, e.AspectRatio, e.Flex, e.FlexGrow, e.FlexShrink, e.FlexBasis)
        let same = Join(s.Width, s.Height, s.MinWidth, s.MinHeight, s.MaxWidth, s.MaxHeight, s.AspectRatio, s.Flex, s.FlexGrow, s.FlexShrink, s.FlexBasis)
        e.Width <- Nullable()
        e.Height <- Nullable()
        e.MinWidth <- Nullable()
        e.MinHeight <- Nullable()
        e.MaxWidth <- Nullable()
        e.MaxHeight <- Nullable()
        e.FlexBasis <- Nullable()
        e.AspectRatio <- Nullable()
        e.Flex <- Nullable()
        e.FlexGrow <- Nullable()
        e.FlexShrink <- Nullable()
        Join(set, (set = same), empty [ e.Width; e.Height; e.MinWidth; e.MinHeight; e.MaxWidth; e.MaxHeight; e.FlexBasis ], empty [ e.AspectRatio; e.Flex; e.FlexGrow; e.FlexShrink ])
    "spacing-is-kept", fun () ->
        let e = Container(Padding = 1.0, PaddingStart = 2, PaddingEnd = 3, Margin = 4.0, MarginStart = 5, MarginEnd = 6, Gap = 7, RowGap = 8, ColumnGap = 9)
        let s = Style(Padding = 1.0, PaddingStart = 2, PaddingEnd = 3, Margin = 4.0, MarginStart = 5, MarginEnd = 6, Gap = 7, RowGap = 8, ColumnGap = 9)
        let set = Join(e.Padding.Value.Top, e.PaddingStart, e.PaddingEnd, e.Margin.Value.Left, e.MarginStart, e.MarginEnd, e.Gap, e.RowGap, e.ColumnGap)
        let same = Join(s.Padding.Value.Top, s.PaddingStart, s.PaddingEnd, s.Margin.Value.Left, s.MarginStart, s.MarginEnd, s.Gap, s.RowGap, s.ColumnGap)
        e.Padding <- Nullable()
        e.Margin <- Nullable()
        e.PaddingStart <- Nullable()
        e.PaddingEnd <- Nullable()
        e.MarginStart <- Nullable()
        e.MarginEnd <- Nullable()
        e.Gap <- Nullable()
        e.RowGap <- Nullable()
        e.ColumnGap <- Nullable()
        Join(set, (set = same), empty [ e.Padding; e.Margin ], empty [ e.PaddingStart; e.PaddingEnd; e.MarginStart; e.MarginEnd; e.Gap; e.RowGap; e.ColumnGap ])
    "places-are-kept", fun () ->
        let e =
            Container(Position = PositionType.Absolute, Inset = 1.0, Left = 2, Top = 3, Right = 4, Bottom = 5, Start = 6, End = 7, ZIndex = 8, Display = Display.None, Direction = Direction.RightToLeft,
                Visibility = Visibility.Hidden, AlignSelf = AlignSelf.End, Overflow = Overflow.Hidden, OverflowX = Overflow.Scroll, OverflowY = Overflow.Visible, OverflowFade = 9.0)
        let s =
            Style(Position = PositionType.Absolute, Inset = 1.0, Left = 2, Top = 3, Right = 4, Bottom = 5, Start = 6, End = 7, ZIndex = 8, Display = Display.None, Direction = Direction.RightToLeft,
                Visibility = Visibility.Hidden, AlignSelf = AlignSelf.End, Overflow = Overflow.Hidden, OverflowX = Overflow.Scroll, OverflowY = Overflow.Visible, OverflowFade = 9.0)
        let set =
            Join(e.Position, e.Inset.Value.Top, e.Left, e.Top, e.Right, e.Bottom, e.Start, e.End, e.ZIndex, e.Display, e.Direction, e.Visibility, e.AlignSelf, e.Overflow, e.OverflowX, e.OverflowY, e.OverflowFade.Value.Left)
        let same =
            Join(s.Position, s.Inset.Value.Top, s.Left, s.Top, s.Right, s.Bottom, s.Start, s.End, s.ZIndex, s.Display, s.Direction, s.Visibility, s.AlignSelf, s.Overflow, s.OverflowX, s.OverflowY, s.OverflowFade.Value.Left)
        e.Left <- Nullable()
        e.Top <- Nullable()
        e.Right <- Nullable()
        e.Bottom <- Nullable()
        e.Start <- Nullable()
        e.End <- Nullable()
        Join(set, (set = same), empty [ e.Left; e.Top; e.Right; e.Bottom; e.Start; e.End ])
    "alignment-is-kept", fun () ->
        let e = Container(FlexDirection = FlexDirection.RowReverse, FlexWrap = FlexWrap.Wrap, JustifyContent = JustifyContent.Center, AlignItems = AlignItems.End, AlignContent = AlignContent.SpaceBetween)
        let s = Style(FlexDirection = FlexDirection.RowReverse, FlexWrap = FlexWrap.Wrap, JustifyContent = JustifyContent.Center, AlignItems = AlignItems.End, AlignContent = AlignContent.SpaceBetween)
        let b = Button(FlexDirection = FlexDirection.RowReverse, FlexWrap = FlexWrap.Wrap, JustifyContent = JustifyContent.Center, AlignItems = AlignItems.End, AlignContent = AlignContent.SpaceBetween)
        let set = Join(e.FlexDirection, e.FlexWrap, e.JustifyContent, e.AlignItems, e.AlignContent)
        Join(set, (set = Join(s.FlexDirection, s.FlexWrap, s.JustifyContent, s.AlignItems, s.AlignContent)), (set = Join(b.FlexDirection, b.FlexWrap, b.JustifyContent, b.AlignItems, b.AlignContent)))
    "borders-are-kept", fun () ->
        let e =
            Container(BorderWidth = 1.0, BorderStartWidth = 2, BorderEndWidth = 3, BorderColor = red, BorderStartColor = blue, BorderEndColor = blue, BorderStyle = BorderStyle.Dashed, BorderRadius = 4,
                BorderTopLeftRadius = 5, BorderTopRightRadius = 6, BorderBottomLeftRadius = 7, BorderBottomRightRadius = 8, OutlineWidth = 9, OutlineColor = red, OutlineOffset = 10)
        let s =
            Style(BorderWidth = 1.0, BorderStartWidth = 2, BorderEndWidth = 3, BorderColor = red, BorderStartColor = blue, BorderEndColor = blue, BorderStyle = BorderStyle.Dashed, BorderRadius = 4,
                BorderTopLeftRadius = 5, BorderTopRightRadius = 6, BorderBottomLeftRadius = 7, BorderBottomRightRadius = 8, OutlineWidth = 9, OutlineColor = red, OutlineOffset = 10)
        let set =
            Join(e.BorderWidth.Value.Top, e.BorderStartWidth, e.BorderEndWidth, (e.BorderColor.Value.Top = red), (e.BorderStartColor = Nullable blue), (e.BorderEndColor = Nullable blue), e.BorderStyle, e.BorderRadius,
                e.BorderTopLeftRadius, e.BorderTopRightRadius, e.BorderBottomLeftRadius, e.BorderBottomRightRadius, e.OutlineWidth, (e.OutlineColor = Nullable red), e.OutlineOffset)
        let same =
            Join(s.BorderWidth.Value.Top, s.BorderStartWidth, s.BorderEndWidth, (s.BorderColor.Value.Top = red), (s.BorderStartColor = Nullable blue), (s.BorderEndColor = Nullable blue), s.BorderStyle, s.BorderRadius,
                s.BorderTopLeftRadius, s.BorderTopRightRadius, s.BorderBottomLeftRadius, s.BorderBottomRightRadius, s.OutlineWidth, (s.OutlineColor = Nullable red), s.OutlineOffset)
        Join(set, (set = same))
    "paint-is-kept", fun () ->
        let gradient = LinearGradient(90, red, blue) :> Gradient
        let picture, path, animated = Fill red, VectorPath.Circle(), AnimatedStyle()
        let shadows = [| BoxShadow(4, 5, 6, red); BoxShadow(7, 8, 9, red) |]
        let e =
            Container(BackgroundColor = red, BackgroundGradient = gradient, BackgroundImageSource = picture, BackgroundImageFit = ContentFit.Cover, ClipPath = path, ClipPathFit = ContentFit.Contain,
                ClipPathFillRule = FillRule.EvenOdd, Opacity = 0.5, BlendMode = BlendMode.Screen, BackdropBlur = 3, Shader = Shader.None, Transform = Transform(1, 2, 3), TransformOriginX = 4,
                TransformOriginY = 5, BoxShadow = BoxShadow(1, 2, 3, red), BoxShadows = shadows, Cursor = Cursor.Move, Animated = animated)
        let s =
            Style(BackgroundColor = red, BackgroundGradient = gradient, BackgroundImageSource = picture, BackgroundImageFit = ContentFit.Cover, ClipPath = path, ClipPathFit = ContentFit.Contain,
                ClipPathFillRule = FillRule.EvenOdd, Opacity = 0.5, BlendMode = BlendMode.Screen, BackdropBlur = 3, Shader = Shader.None, Transform = Transform(1, 2, 3), TransformOriginX = 4,
                TransformOriginY = 5, BoxShadow = BoxShadow(1, 2, 3, red), BoxShadows = shadows, Cursor = Cursor.Move, Animated = animated)
        let set =
            Join((e.BackgroundColor = Nullable red), (e.BackgroundGradient = gradient), (e.BackgroundImageSource = picture), e.BackgroundImageFit, e.ClipPath.Value.Equals path, e.ClipPathFit, e.ClipPathFillRule,
                e.Opacity, e.BlendMode, e.BackdropBlur, (e.Shader = Shader.None), e.Transform.Value.TranslateX, e.TransformOriginX, e.TransformOriginY, e.BoxShadow.Value.OffsetX, e.BoxShadows.Count, e.Cursor,
                (e.Animated = animated))
        let same =
            Join((s.BackgroundColor = Nullable red), (s.BackgroundGradient = gradient), (s.BackgroundImageSource = picture), s.BackgroundImageFit, s.ClipPath.Value.Equals path, s.ClipPathFit, s.ClipPathFillRule,
                s.Opacity, s.BlendMode, s.BackdropBlur, (s.Shader = Shader.None), s.Transform.Value.TranslateX, s.TransformOriginX, s.TransformOriginY, s.BoxShadow.Value.OffsetX, s.BoxShadows.Count, s.Cursor,
                (s.Animated = animated))
        Join(set, (set = same))
    "text-values-are-kept", fun () ->
        let e =
            Text("a", FontFamily = "Test", FontSize = 1, FontWeight = 2, FontStyle = FontStyle.Italic, LetterSpacing = 3, LineHeight = 4, Color = red, TextAlign = TextAlign.End, TextDecoration = TextDecoration.LineThrough,
                TextWrap = TextWrap.NoWrap, TextTransform = TextTransform.Uppercase, TextTrimming = TextTrimming.Ellipsis, TextMaxLines = 5, TextShadow = TextShadow(1, 2, 3, red), TextShadows = [| TextShadow(1, 2, 3, red) |],
                TextStrokeWidth = 6, TextStrokeColor = blue, Language = "de", SelectionColor = red)
        let s =
            Style(FontFamily = "Test", FontSize = 1, FontWeight = 2, FontStyle = FontStyle.Italic, LetterSpacing = 3, LineHeight = 4, Color = red, TextAlign = TextAlign.End, TextDecoration = TextDecoration.LineThrough,
                TextWrap = TextWrap.NoWrap, TextTransform = TextTransform.Uppercase, TextTrimming = TextTrimming.Ellipsis, TextMaxLines = 5, TextShadow = TextShadow(1, 2, 3, red), TextShadows = [| TextShadow(1, 2, 3, red) |],
                TextStrokeWidth = 6, TextStrokeColor = blue, Language = "de", SelectionColor = red)
        let set =
            Join(e.FontFamily, e.FontSize, e.FontWeight, e.FontStyle, e.LetterSpacing, e.LineHeight, (e.Color = Nullable red), e.TextAlign, e.TextDecoration, e.TextWrap, e.TextTransform, e.TextTrimming, e.TextMaxLines,
                e.TextShadow.Value.Blur, e.TextShadows.Count, e.TextStrokeWidth, (e.TextStrokeColor = Nullable blue), e.Language, (e.SelectionColor = Nullable red))
        let same =
            Join(s.FontFamily, s.FontSize, s.FontWeight, s.FontStyle, s.LetterSpacing, s.LineHeight, (s.Color = Nullable red), s.TextAlign, s.TextDecoration, s.TextWrap, s.TextTransform, s.TextTrimming, s.TextMaxLines,
                s.TextShadow.Value.Blur, s.TextShadows.Count, s.TextStrokeWidth, (s.TextStrokeColor = Nullable blue), s.Language, (s.SelectionColor = Nullable red))
        Join(set, (set = same))
    "shape-values-are-kept", fun () ->
        let stroke = Stroke(red, 2)
        let e = Shape(VectorPath.Circle(), red, stroke, Fit = ContentFit.Cover, FillRule = FillRule.EvenOdd, CornerRadius = 1, StrokeStart = 0.25, StrokeEnd = 0.75)
        let s = Style(ShapeFill = red, ShapeStroke = stroke, ShapeFit = ContentFit.Cover, ShapeFillRule = FillRule.EvenOdd, ShapeCornerRadius = 1, StrokeStart = 0.25, StrokeEnd = 0.75)
        let set = Join((e.Fill.Value.Color = red), (e.Stroke = Nullable stroke), e.Fit, e.FillRule, e.CornerRadius, e.StrokeStart, e.StrokeEnd)
        let same = Join((s.ShapeFill.Value.Color = red), (s.ShapeStroke = Nullable stroke), s.ShapeFit, s.ShapeFillRule, s.ShapeCornerRadius, s.StrokeStart, s.StrokeEnd)
        Join(set, (set = same), e.Path.Equals(VectorPath.Circle()), isNull e.Draw)
    "changes-over-time-are-kept", fun () ->
        let layout = LayoutTransition(second, Easing.EaseIn)
        let properties = [| TransitionProperty.Opacity; TransitionProperty.Width |]
        let e = Container(TransitionDuration = second, TransitionDelay = second, TransitionEasing = Easing.EaseIn, TransitionProperties = properties, LayoutTransition = layout)
        let s = Style(TransitionDuration = second, TransitionDelay = second, TransitionEasing = Easing.EaseIn, TransitionProperties = properties, LayoutTransition = layout)
        let set = Join(e.TransitionDuration, e.TransitionDelay, e.TransitionEasing, String.Join(",", e.TransitionProperties), (e.LayoutTransition = Nullable layout))
        let same = Join(s.TransitionDuration, s.TransitionDelay, s.TransitionEasing, String.Join(",", s.TransitionProperties), (s.LayoutTransition = Nullable layout))
        Join(set, (set = same))
    "state-styles-are-kept", fun () ->
        let a, b, c, d, f = Style(), Style(), Style(), Style(), Style()
        let e = Container(DefaultStyle = f, Style = f, HoverStyle = a, ActiveStyle = b, FocusStyle = c, DisabledStyle = d, Class = "x y")
        let s = Style(HoverStyle = a, ActiveStyle = b, FocusStyle = c, DisabledStyle = d)
        Join((e.DefaultStyle = f), (e.Style = f), (e.HoverStyle = a), (e.ActiveStyle = b), (e.FocusStyle = c), (e.DisabledStyle = d), e.Class, (s.HoverStyle = a), (s.ActiveStyle = b), (s.FocusStyle = c),
            (s.DisabledStyle = d), (Style(BasedOn = a).BasedOn = a))
    "editor-colors-and-scrollbars-are-kept", fun () ->
        let one, two, three = Scrollbar(), Scrollbar(), Scrollbar()
        let s =
            Style(SelectionColor = red, CaretColor = red, PlaceholderColor = red, LineNumberColor = red, CurrentLineColor = red, Scrim = red, ImageFit = ContentFit.Cover, Scrollbar = one, ScrollbarX = two, ScrollbarY = three)
        let e =
            TextEditor(new TextEditorController(), SelectionColor = red, CaretColor = red, PlaceholderColor = red, LineNumberColor = red, CurrentLineColor = red, Scrollbar = one, ScrollbarX = two, ScrollbarY = three)
        let v = Virtual(1, 1.0, (fun _ -> Container() :> Blob), Scrollbar = one, ScrollbarX = two, ScrollbarY = three)
        let color = Nullable red
        Join((s.SelectionColor = color), (s.CaretColor = color), (s.PlaceholderColor = color), (s.LineNumberColor = color), (s.CurrentLineColor = color), (s.Scrim = color), s.ImageFit, (s.Scrollbar = one),
            (s.ScrollbarX = two), (s.ScrollbarY = three), (e.SelectionColor = color), (e.CaretColor = color), (e.PlaceholderColor = color), (e.LineNumberColor = color), (e.CurrentLineColor = color),
            (e.Scrollbar = one), (e.ScrollbarX = two), (e.ScrollbarY = three), (v.Scrollbar = one), (v.ScrollbarX = two), (v.ScrollbarY = three))
    "handlers-are-kept", fun () ->
        let handle = ElementHandle()
        let click = Action ignore
        let later = Func<Task>(fun () -> Task.CompletedTask)
        let pointer = Action<PointerEvent> ignore
        let drag = Action<PointerDragEvent> ignore
        let wheel = Action<WheelEvent> ignore
        let key = Func<KeyEvent, bool>(fun _ -> true)
        let focus = Action<FocusEvent> ignore
        let e =
            Container(Handle = handle, FocusTarget = handle, Focusable = true, TabStop = false, AutoFocus = true, Disabled = true, OnClick = click, OnClickAsync = later, OnPointerDown = pointer, OnPointerMove = pointer,
                OnPointerUp = pointer, OnPointerCancel = pointer, OnPointerEnter = pointer, OnPointerLeave = pointer, OnPointerDrag = drag, PointerDragThreshold = 5, PointerDragAxis = LayoutAxis.Horizontal,
                OnWheel = wheel, OnKeyDown = key, OnKeyUp = key, OnFocus = focus, OnBlur = focus, AccessibilityName = "name", AccessibilityRole = AccessibilityRole.Tab)
        let pointers = [ e.OnPointerDown; e.OnPointerMove; e.OnPointerUp; e.OnPointerCancel; e.OnPointerEnter; e.OnPointerLeave ]
        Join((e.Handle = handle), (e.FocusTarget = handle), e.Focusable, e.TabStop, e.AutoFocus, e.Disabled, (e.OnClick = click), (e.OnClickAsync = later), List.forall ((=) pointer) pointers, (e.OnPointerDrag = drag),
            e.PointerDragThreshold, e.PointerDragAxis, (e.OnWheel = wheel), (e.OnKeyDown = key), (e.OnKeyUp = key), (e.OnFocus = focus), (e.OnBlur = focus), e.AccessibilityName, e.AccessibilityRole)
    "accessibility-values-are-kept", fun () ->
        let target = ElementHandle()
        let one = [| target |]
        let links = AccessibilityRelationships(LabelledBy = one, DescribedBy = one, Controls = one, Owns = one, FlowTo = one, ErrorMessage = one, ActiveDescendant = target)
        let e =
            Accessibility(Role = AccessibilityRole.Custom, CustomRole = "own", Name = "n", Description = "d", Value = "v", ReadOnly = true, Modal = true, Multiline = true, MultiSelectable = true, Relationships = links,
                Range = AccessibilityValue(1, 0, 2, "one"))
        let range = e.Range.Value
        let all = [ links.LabelledBy; links.DescribedBy; links.Controls; links.Owns; links.FlowTo; links.ErrorMessage ]
        Join(e.Role, e.CustomRole, e.Name, e.Description, e.Value, e.ReadOnly, e.Modal, e.Multiline, e.MultiSelectable, (e.Relationships = links), range.Now, range.Minimum, range.Maximum, range.Text,
            all |> List.forall (fun list -> Seq.exactlyOne list = target), (links.ActiveDescendant = target))
    "children-are-listed", fun () ->
        let one, two = Text "1", Text "2"
        let box, row = Container(), Row()
        for child in [ one; two ] do
            box.Add child
            row.Add child
        Join(Container(one, two).Children.Count, Row(one, two).Children.Count, Column(one, two).Children.Count, Button(one, two).Children.Count, Portal(one, two).Children.Count, (box.Children[1] = two),
            String.Join("", [ for child in row.Children -> (child :?> Text).Content ]))
    "each-key-reaches-the-page", fun () ->
        let keys = List<Key>()
        let ups = ref 0
        let down (e: KeyEvent) =
            keys.Add e.Key
            true
        let up (_: KeyEvent) =
            ups.Value <- ups.Value + 1
            true
        let host = Show(fun () -> Container(Focusable = true, AutoFocus = true, OnKeyDown = down, OnKeyUp = up))
        host.RenderFrame()
        let all = Enum.GetValues<Key>() |> Array.distinct |> Array.filter (fun key -> key <> Key.Unknown)
        for key in all do Press(host, key)
        Join(all.Length, ups.Value, String.Join(" ", Array.except keys all), "|", String.Join(" ", Array.truncate 12 all))
    "each-modifier-reaches-the-page", fun () ->
        let seen = List<string>()
        let down (e: KeyEvent) =
            let held = e.Modifiers
            let names = [ held.HasCtrl, "ctrl"; held.HasShift, "shift"; held.HasAlt, "alt"; held.HasSuper, "super" ]
            seen.Add(String.Join("", [ for held, name in names do if held then name ]) + ".")
            true
        let host = Show(fun () -> Container(Focusable = true, AutoFocus = true, OnKeyDown = down))
        host.RenderFrame()
        for modifiers in [ KeyModifiers.None; KeyModifiers.Shift; KeyModifiers.Ctrl; KeyModifiers.Alt; KeyModifiers.Super; KeyModifiers.Ctrl ||| KeyModifiers.Shift ] do
            Press(host, Key.A, modifiers)
        String.Join(" ", seen)
    "each-button-reaches-the-page", fun () ->
        let seen = List<string>()
        let host = Show(fun () -> Container(Width = 50, Height = 50, OnPointerDown = (fun (e: PointerEvent) -> seen.Add $"{e.Button}:{e.Device}:{e.PointerId}")))
        for button in [ PointerButton.Primary; PointerButton.Secondary; PointerButton.Middle; PointerButton.Back; PointerButton.Forward ] do
            Down(host, 5, 5, PointerDevice.Mouse, button)
            Up(host, 5, 5, PointerDevice.Mouse, button)
        Down(host, 5, 5, PointerDevice.Pen)
        String.Join(" ", seen)
    "each-role-reaches-the-reader", fun () ->
        let roles = Enum.GetValues<AccessibilityRole>() |> Array.except [ AccessibilityRole.Auto; AccessibilityRole.None; AccessibilityRole.Custom ]
        let host = Show(fun () -> Column(Children = [| for role in roles -> Container(AccessibilityRole = role, AccessibilityName = $"{role}") :> Blob |]))
        Join(roles.Length, String.Join(" ", roles |> Array.filter (fun role -> isNull (host.Find(role, $"{role}")))))
    "own-role", fun () ->
        let accessibility = Accessibility(Role = AccessibilityRole.Custom, CustomRole = "own", Name = "a")
        let host = Show(fun () -> Container(Accessibility = accessibility))
        Join((host.Find AccessibilityRole.Custom).CustomRole, Error(fun () -> Show(fun () -> Container(AccessibilityRole = AccessibilityRole.Custom))))
    "each-blend-mode-differs", fun () ->
        let build mode () : Blob =
            Container(
                Container(Width = 50, Height = 50, BackgroundColor = Color.Rgb(100, 150, 200)),
                Container(Position = PositionType.Absolute, Width = 50, Height = 50, BackgroundColor = Color.Rgb(200, 100, 50), BlendMode = Nullable<BlendMode> mode))
        String.Join(" ", [ for mode in Enum.GetValues<BlendMode>() -> $"{mode}:{Colors [ 10, 10 ] (build mode)}" ])
    "each-easing-differs", fun () ->
        let play (easing: Easing) =
            let page = Page()
            let host = ShowCell page
            let anim = page.Move 0.0
            anim.Play(0, 100, Motion.Tween(second, easing))
            Frames(host, 16)
            $"{easing}:{N(Math.Round anim.Value)}"
        String.Join(" ", Array.map play (Enum.GetValues<Easing>()))
    "each-size-changes-over-time", fun () ->
        moves [
            "Width", fun on -> Style(Width = if on then 150 else 50)
            "Height", fun on -> Style(Height = if on then 150 else 50)
            "MinWidth", fun on -> Style(MinWidth = if on then 150 else 100)
            "MinHeight", fun on -> Style(MinHeight = if on then 150 else 100)
            "MaxWidth", fun on -> Style(MaxWidth = if on then 50 else 100)
            "MaxHeight", fun on -> Style(MaxHeight = if on then 50 else 100)
            "Padding", fun on -> Style(Padding = if on then 30.0 else 0.0)
            "Margin", fun on -> Style(Margin = if on then 30.0 else 0.0)
            "RowGap", fun on -> Style(RowGap = if on then 20 else 0)
            "Left", fun on -> Style(Left = if on then 50 else 0)
            "Top", fun on -> Style(Top = if on then 50 else 0)
            "Right", fun on -> Style(Right = if on then -50 else 0)
            "Bottom", fun on -> Style(Bottom = if on then -50 else 0)
        ]
    "each-paint-changes-over-time", fun () ->
        let color on = if on then blue else red
        moves [
            "BackgroundColor", fun on -> Style(BackgroundColor = color on)
            "BorderWidth", fun on -> Style(BorderWidth = if on then 20.0 else 0.0)
            "BorderColor", fun on -> Style(BorderWidth = 5.0, BorderColor = color on)
            "BorderRadius", fun on -> Style(BorderRadius = if on then 50 else 0)
            "Opacity", fun on -> Style(Opacity = if on then 0 else 1)
            "BoxShadow", fun on -> Style(BoxShadow = BoxShadow((if on then 20 else 0), 0, 0, red))
            "Transform", fun on -> Style(Transform = if on then Transform(translateX = 50) else Transform())
            "OutlineWidth", fun on -> Style(OutlineColor = red, OutlineWidth = if on then 20 else 0)
            "OutlineColor", fun on -> Style(OutlineColor = color on, OutlineWidth = 5)
            "BackgroundGradient", fun on -> Style(BackgroundGradient = LinearGradient(90, color on, color on))
        ]
    "each-text-value-changes-over-time", fun () ->
        let color on = if on then blue else red
        moves [
            "Color", fun on -> Style(Color = color on)
            "FontSize", fun on -> Style(FontSize = if on then 20 else 10)
            "FontWeight", fun on -> Style(FontWeight = if on then 900 else 200)
            "LetterSpacing", fun on -> Style(LetterSpacing = if on then 5 else 0)
            "LineHeight", fun on -> Style(LineHeight = if on then 3 else 1)
            "TextStrokeColor", fun on -> Style(TextStrokeWidth = 1, TextStrokeColor = color on)
            "TextShadow", fun on -> Style(TextShadow = TextShadow((if on then 20 else 0), 0, 0, red))
        ]
    "each-part-of-an-animated-style", fun () ->
        let color style = channel red blue style panel
        let length (last: float) style = channel (Length.Px 0.0) (Length.Px last) style panel
        let box style : Blob = Shape(VectorPath.Rect(), red, Width = 50, Height = 50, Animated = style)
        String.Join(" ", [
            "Opacity:" + channel 1.0 0.5 (fun a -> AnimatedStyle(Opacity = a)) panel
            "Translate:" + channel (Point()) (Point(9, 9)) (fun a -> AnimatedStyle(Translate = a)) panel
            "Rotate:" + channel 0.0 45.0 (fun a -> AnimatedStyle(Rotate = a)) panel
            "Scale:" + channel 1.0 0.5 (fun a -> AnimatedStyle(Scale = a)) panel
            "ScaleX:" + channel 1.0 0.5 (fun a -> AnimatedStyle(ScaleX = a)) panel
            "ScaleY:" + channel 1.0 0.5 (fun a -> AnimatedStyle(ScaleY = a)) panel
            "BackgroundColor:" + color (fun a -> AnimatedStyle(BackgroundColor = a))
            "Color:" + color (fun a -> AnimatedStyle(Color = a))
            "BorderColor:" + color (fun a -> AnimatedStyle(BorderColor = a))
            "BorderLeftColor:" + color (fun a -> AnimatedStyle(BorderLeftColor = a))
            "BorderTopColor:" + color (fun a -> AnimatedStyle(BorderTopColor = a))
            "BorderRightColor:" + color (fun a -> AnimatedStyle(BorderRightColor = a))
            "BorderBottomColor:" + color (fun a -> AnimatedStyle(BorderBottomColor = a))
            "BorderStartColor:" + color (fun a -> AnimatedStyle(BorderStartColor = a))
            "BorderEndColor:" + color (fun a -> AnimatedStyle(BorderEndColor = a))
            "BorderRadius:" + length 40 (fun a -> AnimatedStyle(BorderRadius = a))
            "OutlineColor:" + color (fun a -> AnimatedStyle(OutlineColor = a))
            "OutlineWidth:" + length 9 (fun a -> AnimatedStyle(OutlineWidth = a))
            "OutlineOffset:" + length 9 (fun a -> AnimatedStyle(OutlineOffset = a))
            "TextStrokeColor:" + color (fun a -> AnimatedStyle(TextStrokeColor = a))
            "TextStrokeWidth:" + length 3 (fun a -> AnimatedStyle(TextStrokeWidth = a))
            "Fill:" + channel red blue (fun a -> AnimatedStyle(Fill = a)) box
            "Stroke:" + channel red blue (fun a -> AnimatedStyle(Stroke = a)) line
            "StrokeStart:" + channel 0.0 0.5 (fun a -> AnimatedStyle(StrokeStart = a)) line
            "StrokeEnd:" + channel 1.0 0.5 (fun a -> AnimatedStyle(StrokeEnd = a)) line
            "DashOffset:" + channel 0.0 5.0 (fun a -> AnimatedStyle(DashOffset = a)) line
        ])
    "shader-values", fun () ->
        let shader = Shader("Internal.backdrop_blur", typeof<Container>.Assembly)
        use data = new ShaderData(Array.zeroCreate<byte> 16)
        let set =
            Join(shader.SetParameter(0, 1, 2, 3, 4), shader.SetParameter(0, 1, 2, 3, 4), shader.GetParameter 0, shader.SetParameter(1, red), shader.GetParameter(1).X, shader.SetParameter(2, Vector2(1f, 2f), 3),
                shader.GetParameter(2).Z, shader.SetParameter(3, Vector4 4f), shader.GetParameter(3).W)
        let kept = Join(shader.SetData(0, data), (shader.GetData 0 = data), data.ByteLength, data.IsDisposed)
        let version = data.ContentVersion
        data.Publish(Array.zeroCreate<byte> 32) |> ignore
        Join(set, kept, data.ByteLength, data.ContentVersion > version, shader.SamplesBackdrop, shader.Playing, Error(fun () -> shader.SetParameter(-1, 1.0)), Error(fun () -> shader.GetParameter 99), Shader.None.ReplacesBackdrop)
    "shader-data-gives-its-bytes-back", fun () ->
        let released = List<string>()
        let data = ShaderData.Transfer(Array.zeroCreate 16, fun () -> released.Add "first")
        data.PublishTransferred(Array.zeroCreate 16, fun () -> released.Add "second") |> ignore
        let after = String.Join(" ", released)
        data.Dispose()
        Join(after, "|", String.Join(" ", released), data.IsDisposed)
    "shader-on-the-processor", fun () -> Colors [ 10, 10 ] (fun () -> Container(Width = 50, Height = 50, BackgroundColor = red, Shader = Shader.None))
    "picture-that-moves-its-pixels", fun () ->
        let released = ref 0
        use source = new DynamicImageSource()
        source.PublishTransfer(2, 2, Array.zeroCreate 16, fun () -> released.Value <- released.Value + 1) |> ignore
        let size = Join(source.HasImage, source.Width, source.Height)
        source.Publish(Fill(red, 8, 8), true) |> ignore
        Join(size, released.Value, source.Width)
    "files-to-transfer", fun () ->
        let path = Path.Combine(Path.GetTempPath(), "a file.txt")
        let data = TransferData.FromFiles [| path |]
        Join(data.Uris.Count, (data.Uris[0].LocalPath = path), data.Representations.Count, Error(fun () -> TransferData.FromFiles [| "relative.txt" |]))
    "window-members", fun () ->
        let window = ShowCell(Page()).Window
        Join(window.IsVisible, window.Capabilities, window.Occlusion, window.BackdropAvailable, window.CanMove, window.NativeHandle.Kind, window.GetDisplays().Count, not (window.GetCurrentDisplay().HasValue), window.BeginMove(),
            window.BeginResize WindowEdge.Top, window.Hide(), window.RequestActivation(), not (window.CapturePlacement().HasValue), window.SupportsShaders, window.CanPickFiles, not window.TitlebarControlsRect.HasValue,
            window.ShowSystemMenu(Point()))
    "window-values-are-kept", fun () ->
        let owner, icon = Window(), Fill red
        let w =
            Window(Title = "a", X = 1, Y = 2, MinSize = LayoutSize(3, 4), MaxSize = LayoutSize(5, 6), Resizable = false, Decorated = false, ResizeBand = 7, State = WindowState.Maximized, Topmost = true, Focusable = false,
                Modal = true, Owner = owner, Icon = icon, VSync = false, SizeToContent = SizeToContent.Both, InitiallyVisible = false, ContentUnderTitlebar = true, Backdrop = WindowBackdrop.Blurred,
                BackdropFallbackColor = red, ThemeMode = ThemeMode.Dark, Foreground = red)
        Join(w.Title, w.X, w.Y, N w.MinSize.Height, N w.MaxSize.Width, w.Resizable, w.Decorated, w.ResizeBand, w.State, w.Topmost, w.Focusable, w.Modal, (w.Owner = owner), (w.Icon = icon), w.VSync, w.SizeToContent,
            w.InitiallyVisible, w.ContentUnderTitlebar, w.Backdrop, (w.BackdropFallbackColor = red), w.ThemeMode, (w.Foreground = red))
    "focus-by-code", fun () ->
        let one, two = ElementHandle(), ElementHandle()
        let host = Show(fun () -> Column(Button(Handle = one, Height = 20), Button(Handle = two, Height = 20)))
        let input = host.Window.Input
        let at () =
            host.RenderFrame()
            if one.IsFocused then "one" elif two.IsFocused then "two" else "none"
        input.MoveFocus() |> ignore
        let first = at ()
        input.MoveFocus() |> ignore
        let second = at ()
        input.MoveFocus false |> ignore
        let back = at ()
        two.Focus() |> ignore
        at () |> ignore
        two.Blur() |> ignore
        Join(first, second, back, at ())
    "editor-values-are-kept", fun () ->
        let editor = new TextEditorController("one two", TabWidth = 3, IndentWidth = 5, UseTabs = true, Overwrite = true)
        let layer = new TextPresentationLayer(editor.Document)
        let e = TextEditor(editor, Layers = [| layer |], RichTextLayer = layer, ReadOnly = true, AcceptsTab = false, Placeholder = "p", ShowLineNumbers = true, OverscanLines = 7)
        let revision = layer.Revision
        layer.ReplaceStyles [| TextStyleRange(TextRange(0, 3), Style(Color = red), "a") |]
        layer.SetHiddenRange("b", TextRange(3, 1))
        Join((e.Controller = editor), (Seq.exactlyOne e.Layers = layer), (e.RichTextLayer = layer), e.ReadOnly, e.AcceptsTab, e.Placeholder, e.ShowLineNumbers, e.OverscanLines, editor.TabWidth, editor.IndentWidth, editor.UseTabs,
            editor.Overwrite, layer.Revision > revision, layer.RemoveProjection "b", layer.RemoveProjection "b", (layer.Document = editor.Document))
    "editor-line-numbers", fun () ->
        let left numbers =
            let editor = new TextEditorController("a\nb")
            let host = Show(fun () -> TextEditor(editor, ShowLineNumbers = numbers, LineNumberColor = red, BackgroundColor = Color.White, Width = 100, Height = 100, FontFamily = "Test"))
            let picture = host.Capture()
            Seq.allPairs (seq { 0..29 }) (seq { 0..99 })
            |> Seq.map (fun (x, y) -> Pixel(picture, x, y))
            |> Seq.exists (fun color -> color.StartsWith "ff" && color <> "ffffff")
        Join(left true, left false)
    "picture-after-a-change", fun () ->
        let color = ref red
        let page = Page(fun () -> Container(Container(Container(Width = 10, Height = 10), Container(Width = 10, Height = 10), Width = 100, Height = 100, BackgroundColor = color.Value)))
        let host = ShowCell page
        let before = Pixel(host.Capture(), 50, 50)
        color.Value <- blue
        page.Redraw()
        host.RenderFrame()
        Join(before, Pixel(host.Capture(), 50, 50))
    "page-scroll-from-an-editor", fun () ->
        let editor = new TextEditorController(String.replicate 100 "line\n")
        let host = Show(fun () -> TextEditor(editor, Width = 100, Height = 100, FontFamily = "Test"))
        editor.ScrollTo(0, 200)
        Frames(host, 60)
        let top = N editor.ScrollTargetY
        editor.Execute(TextCommand TextCommandKind.PageDown) |> ignore
        let line = editor.Document.GetLineIndex editor.Selection.Active.Offset > 2
        editor.Execute(TextCommand TextCommandKind.PageUp) |> ignore
        Join(top, line, editor.Selection.Active.Offset)
]
