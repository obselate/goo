Imports System.IO
Imports System.Numerics

' Every value that a page can set, and every value of the lists that a page can receive.
Module Members
    Private ReadOnly Red As Color = Color.Rgb(255, 0, 0), Blue As Color = Color.Rgb(0, 0, 255)

    ' Compares the page before a change, halfway through it and after it. Each picture is the first one of its window.
    Private Function Change(build As Func(Of Boolean, Blob)) As String
        Dim picture = Function(changes As Boolean, count As Integer)
            Dim changed = False
            Dim page = New Page(Function() New Container(build(changed)) With {.Width = 200, .Height = 200, .BackgroundColor = Color.White, .AlignItems = AlignItems.Start})
            Dim host = Show(page, 200, 200)
            changed = changes
            page.Redraw()
            Frames(host, count)
            Return host.Capture().Pixels
        End Function
        Dim before = picture(False, 1)
        Dim middle = picture(True, 30)
        Dim after = picture(True, 90)
        If before.SequenceEqual(after) Then Return "same"
        Return If(middle.SequenceEqual(before) OrElse middle.SequenceEqual(after), "jumps", "moves")
    End Function

    ' One value that changes, on a box or a text with a transition.
    Private Function Moves(ParamArray changes As (Name As String, Before As Func(Of Style), After As Func(Of Style))()) As String
        Return String.Join(" ", changes.Select(Function(c) $"{c.Name}:{Change(Function(changed) Sample(If(changed, c.After(), c.Before())))}"))
    End Function

    Private Function Sample(style As Style) As Blob
        Return New Container(New Text("some text") With {.FontFamily = "Test"}, New Container With {.Width = 10, .Height = 10, .BackgroundColor = Red}, New Container With {.Width = 10, .Height = 10, .BackgroundColor = Blue}) With {
            .DefaultStyle = New Style With {.Width = 100, .Height = 100, .BackgroundColor = Color.Rgb(220, 220, 220), .BorderColor = Color.Black, .TransitionDuration = TimeSpan.FromSeconds(1), .TransitionEasing = Easing.Linear},
            .Style = style
        }
    End Function

    ' One channel of an animated style, before and after its value changes.
    Private Function Channel(Of T)(first As T, last As T, style As Func(Of Anim(Of T), AnimatedStyle), build As Func(Of AnimatedStyle, Blob)) As String
        Dim picture = Function(value As T)
            Dim anim As Anim(Of T) = Nothing
            Dim page = New Page(Function() New Container(build(style(anim))) With {.Width = 200, .Height = 200, .BackgroundColor = Color.White, .AlignItems = AlignItems.Start})
            anim = page.Move(first)
            Dim host = Show(page, 200, 200)
            anim.Snap(value)
            host.RenderFrame()
            Return host.Capture().Pixels
        End Function
        Return If(picture(first).SequenceEqual(picture(last)), "same", "changes")
    End Function

    Private Function Panel(style As AnimatedStyle) As Blob
        Return New Container(New Text("some text") With {.FontFamily = "Test"}) With {.Width = 100, .Height = 100, .BackgroundColor = Red, .BorderWidth = 10, .BorderColor = Color.Black, .OutlineWidth = 5, .OutlineColor = Color.Black, .TextStrokeWidth = 1, .TextStrokeColor = Color.Black, .Animated = style}
    End Function

    Private Function Line(style As AnimatedStyle) As Blob
        Return New Shape(VectorPath.Parse("M0 5 L100 5", 100, 10), Nothing, New Stroke(Color.Black, 6, dashes:={10, 10})) With {.Width = 100, .Height = 20, .Animated = style}
    End Function

    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("sizes-are-kept", Function()
            Dim e = New Container With {.Width = 1, .Height = 2, .MinWidth = 3, .MinHeight = 4, .MaxWidth = 5, .MaxHeight = 6, .AspectRatio = 7, .Flex = 8, .FlexGrow = 9, .FlexShrink = 10, .FlexBasis = 11}
            Dim s = New Style With {.Width = 1, .Height = 2, .MinWidth = 3, .MinHeight = 4, .MaxWidth = 5, .MaxHeight = 6, .AspectRatio = 7, .Flex = 8, .FlexGrow = 9, .FlexShrink = 10, .FlexBasis = 11}
            Dim kept = Join(e.Width, e.Height, e.MinWidth, e.MinHeight, e.MaxWidth, e.MaxHeight, e.AspectRatio, e.Flex, e.FlexGrow, e.FlexShrink, e.FlexBasis)
            Dim same = (kept = Join(s.Width, s.Height, s.MinWidth, s.MinHeight, s.MaxWidth, s.MaxHeight, s.AspectRatio, s.Flex, s.FlexGrow, s.FlexShrink, s.FlexBasis))
            e.Width = Nothing : e.Height = Nothing : e.MinWidth = Nothing : e.MinHeight = Nothing : e.MaxWidth = Nothing : e.MaxHeight = Nothing : e.FlexBasis = Nothing
            e.AspectRatio = Nothing : e.Flex = Nothing : e.FlexGrow = Nothing : e.FlexShrink = Nothing
            Return Join(kept, same, {e.Width, e.Height, e.MinWidth, e.MinHeight, e.MaxWidth, e.MaxHeight, e.FlexBasis}.All(Function(v) v Is Nothing), {e.AspectRatio, e.Flex, e.FlexGrow, e.FlexShrink}.All(Function(v) v Is Nothing))
        End Function),
        ("spacing-is-kept", Function()
            Dim e = New Container With {.Padding = 1, .PaddingStart = 2, .PaddingEnd = 3, .Margin = 4, .MarginStart = 5, .MarginEnd = 6, .Gap = 7, .RowGap = 8, .ColumnGap = 9}
            Dim s = New Style With {.Padding = 1, .PaddingStart = 2, .PaddingEnd = 3, .Margin = 4, .MarginStart = 5, .MarginEnd = 6, .Gap = 7, .RowGap = 8, .ColumnGap = 9}
            Dim kept = Join(e.Padding.Value.Top, e.PaddingStart, e.PaddingEnd, e.Margin.Value.Left, e.MarginStart, e.MarginEnd, e.Gap, e.RowGap, e.ColumnGap)
            Dim same = (kept = Join(s.Padding.Value.Top, s.PaddingStart, s.PaddingEnd, s.Margin.Value.Left, s.MarginStart, s.MarginEnd, s.Gap, s.RowGap, s.ColumnGap))
            e.Padding = Nothing : e.Margin = Nothing
            e.PaddingStart = Nothing : e.PaddingEnd = Nothing : e.MarginStart = Nothing : e.MarginEnd = Nothing : e.Gap = Nothing : e.RowGap = Nothing : e.ColumnGap = Nothing
            Return Join(kept, same, {e.Padding, e.Margin}.All(Function(v) v Is Nothing), {e.PaddingStart, e.PaddingEnd, e.MarginStart, e.MarginEnd, e.Gap, e.RowGap, e.ColumnGap}.All(Function(v) v Is Nothing))
        End Function),
        ("places-are-kept", Function()
            Dim e = New Container With {.Position = PositionType.Absolute, .Inset = 1, .Left = 2, .Top = 3, .Right = 4, .Bottom = 5, .Start = 6, .End = 7, .ZIndex = 8, .Display = Display.None, .Direction = Direction.RightToLeft, .Visibility = Visibility.Hidden, .AlignSelf = AlignSelf.End, .Overflow = Overflow.Hidden, .OverflowX = Overflow.Scroll, .OverflowY = Overflow.Visible, .OverflowFade = 9}
            Dim s = New Style With {.Position = PositionType.Absolute, .Inset = 1, .Left = 2, .Top = 3, .Right = 4, .Bottom = 5, .Start = 6, .End = 7, .ZIndex = 8, .Display = Display.None, .Direction = Direction.RightToLeft, .Visibility = Visibility.Hidden, .AlignSelf = AlignSelf.End, .Overflow = Overflow.Hidden, .OverflowX = Overflow.Scroll, .OverflowY = Overflow.Visible, .OverflowFade = 9}
            Dim kept = Join(e.Position, e.Inset.Value.Top, e.Left, e.Top, e.Right, e.Bottom, e.Start, e.End, e.ZIndex, e.Display, e.Direction, e.Visibility, e.AlignSelf, e.Overflow, e.OverflowX, e.OverflowY, e.OverflowFade.Value.Left)
            Dim same = (kept = Join(s.Position, s.Inset.Value.Top, s.Left, s.Top, s.Right, s.Bottom, s.Start, s.End, s.ZIndex, s.Display, s.Direction, s.Visibility, s.AlignSelf, s.Overflow, s.OverflowX, s.OverflowY, s.OverflowFade.Value.Left))
            e.Left = Nothing : e.Top = Nothing : e.Right = Nothing : e.Bottom = Nothing : e.Start = Nothing : e.End = Nothing
            Return Join(kept, same, {e.Left, e.Top, e.Right, e.Bottom, e.Start, e.End}.All(Function(v) v Is Nothing))
        End Function),
        ("alignment-is-kept", Function()
            Dim e = New Container With {.FlexDirection = FlexDirection.RowReverse, .FlexWrap = FlexWrap.Wrap, .JustifyContent = JustifyContent.Center, .AlignItems = AlignItems.End, .AlignContent = AlignContent.SpaceBetween}
            Dim s = New Style With {.FlexDirection = FlexDirection.RowReverse, .FlexWrap = FlexWrap.Wrap, .JustifyContent = JustifyContent.Center, .AlignItems = AlignItems.End, .AlignContent = AlignContent.SpaceBetween}
            Dim b = New Button With {.FlexDirection = FlexDirection.RowReverse, .FlexWrap = FlexWrap.Wrap, .JustifyContent = JustifyContent.Center, .AlignItems = AlignItems.End, .AlignContent = AlignContent.SpaceBetween}
            Dim kept = Join(e.FlexDirection, e.FlexWrap, e.JustifyContent, e.AlignItems, e.AlignContent)
            Return Join(kept, kept = Join(s.FlexDirection, s.FlexWrap, s.JustifyContent, s.AlignItems, s.AlignContent), kept = Join(b.FlexDirection, b.FlexWrap, b.JustifyContent, b.AlignItems, b.AlignContent))
        End Function),
        ("borders-are-kept", Function()
            Dim e = New Container With {.BorderWidth = 1, .BorderStartWidth = 2, .BorderEndWidth = 3, .BorderColor = Red, .BorderStartColor = Blue, .BorderEndColor = Blue, .BorderStyle = BorderStyle.Dashed, .BorderRadius = 4, .BorderTopLeftRadius = 5, .BorderTopRightRadius = 6, .BorderBottomLeftRadius = 7, .BorderBottomRightRadius = 8, .OutlineWidth = 9, .OutlineColor = Red, .OutlineOffset = 10}
            Dim s = New Style With {.BorderWidth = 1, .BorderStartWidth = 2, .BorderEndWidth = 3, .BorderColor = Red, .BorderStartColor = Blue, .BorderEndColor = Blue, .BorderStyle = BorderStyle.Dashed, .BorderRadius = 4, .BorderTopLeftRadius = 5, .BorderTopRightRadius = 6, .BorderBottomLeftRadius = 7, .BorderBottomRightRadius = 8, .OutlineWidth = 9, .OutlineColor = Red, .OutlineOffset = 10}
            Dim kept = Join(e.BorderWidth.Value.Top, e.BorderStartWidth, e.BorderEndWidth, e.BorderColor.Value.Top = Red, e.BorderStartColor = Blue, e.BorderEndColor = Blue, e.BorderStyle, e.BorderRadius, e.BorderTopLeftRadius, e.BorderTopRightRadius, e.BorderBottomLeftRadius, e.BorderBottomRightRadius, e.OutlineWidth, e.OutlineColor = Red, e.OutlineOffset)
            Return Join(kept, kept = Join(s.BorderWidth.Value.Top, s.BorderStartWidth, s.BorderEndWidth, s.BorderColor.Value.Top = Red, s.BorderStartColor = Blue, s.BorderEndColor = Blue, s.BorderStyle, s.BorderRadius, s.BorderTopLeftRadius, s.BorderTopRightRadius, s.BorderBottomLeftRadius, s.BorderBottomRightRadius, s.OutlineWidth, s.OutlineColor = Red, s.OutlineOffset))
        End Function),
        ("paint-is-kept", Function()
            Dim gradient As Gradient = New LinearGradient(90, Red, Blue)
            Dim picture = Fill(Red)
            Dim path = VectorPath.Circle()
            Dim animated = New AnimatedStyle()
            Dim e = New Container With {.BackgroundColor = Red, .BackgroundGradient = gradient, .BackgroundImageSource = picture, .BackgroundImageFit = ContentFit.Cover, .ClipPath = path, .ClipPathFit = ContentFit.Contain, .ClipPathFillRule = FillRule.EvenOdd, .Opacity = 0.5, .BlendMode = BlendMode.Screen, .BackdropBlur = 3, .Shader = Shader.None, .Transform = New Transform(1, 2, 3), .TransformOriginX = 4, .TransformOriginY = 5, .BoxShadow = New BoxShadow(1, 2, 3, Red), .BoxShadows = {New BoxShadow(4, 5, 6, Red), New BoxShadow(7, 8, 9, Red)}, .Cursor = Cursor.Move, .Animated = animated}
            Dim s = New Style With {.BackgroundColor = Red, .BackgroundGradient = gradient, .BackgroundImageSource = picture, .BackgroundImageFit = ContentFit.Cover, .ClipPath = path, .ClipPathFit = ContentFit.Contain, .ClipPathFillRule = FillRule.EvenOdd, .Opacity = 0.5, .BlendMode = BlendMode.Screen, .BackdropBlur = 3, .Shader = Shader.None, .Transform = New Transform(1, 2, 3), .TransformOriginX = 4, .TransformOriginY = 5, .BoxShadow = New BoxShadow(1, 2, 3, Red), .BoxShadows = {New BoxShadow(4, 5, 6, Red), New BoxShadow(7, 8, 9, Red)}, .Cursor = Cursor.Move, .Animated = animated}
            Dim kept = Join(e.BackgroundColor = Red, e.BackgroundGradient Is gradient, e.BackgroundImageSource Is picture, e.BackgroundImageFit, e.ClipPath.Value.Equals(path), e.ClipPathFit, e.ClipPathFillRule, e.Opacity, e.BlendMode, e.BackdropBlur, e.Shader Is Shader.None, e.Transform.Value.TranslateX, e.TransformOriginX, e.TransformOriginY, e.BoxShadow.Value.OffsetX, e.BoxShadows.Count, e.Cursor, e.Animated Is animated)
            Return Join(kept, kept = Join(s.BackgroundColor = Red, s.BackgroundGradient Is gradient, s.BackgroundImageSource Is picture, s.BackgroundImageFit, s.ClipPath.Value.Equals(path), s.ClipPathFit, s.ClipPathFillRule, s.Opacity, s.BlendMode, s.BackdropBlur, s.Shader Is Shader.None, s.Transform.Value.TranslateX, s.TransformOriginX, s.TransformOriginY, s.BoxShadow.Value.OffsetX, s.BoxShadows.Count, s.Cursor, s.Animated Is animated))
        End Function),
        ("text-values-are-kept", Function()
            Dim e = New Text("a") With {.FontFamily = "Test", .FontSize = 1, .FontWeight = 2, .FontStyle = FontStyle.Italic, .LetterSpacing = 3, .LineHeight = 4, .Color = Red, .TextAlign = TextAlign.End, .TextDecoration = TextDecoration.LineThrough, .TextWrap = TextWrap.NoWrap, .TextTransform = TextTransform.Uppercase, .TextTrimming = TextTrimming.Ellipsis, .TextMaxLines = 5, .TextShadow = New TextShadow(1, 2, 3, Red), .TextShadows = {New TextShadow(1, 2, 3, Red)}, .TextStrokeWidth = 6, .TextStrokeColor = Blue, .Language = "de", .SelectionColor = Red}
            Dim s = New Style With {.FontFamily = "Test", .FontSize = 1, .FontWeight = 2, .FontStyle = FontStyle.Italic, .LetterSpacing = 3, .LineHeight = 4, .Color = Red, .TextAlign = TextAlign.End, .TextDecoration = TextDecoration.LineThrough, .TextWrap = TextWrap.NoWrap, .TextTransform = TextTransform.Uppercase, .TextTrimming = TextTrimming.Ellipsis, .TextMaxLines = 5, .TextShadow = New TextShadow(1, 2, 3, Red), .TextShadows = {New TextShadow(1, 2, 3, Red)}, .TextStrokeWidth = 6, .TextStrokeColor = Blue, .Language = "de", .SelectionColor = Red}
            Dim kept = Join(e.FontFamily, e.FontSize, e.FontWeight, e.FontStyle, e.LetterSpacing, e.LineHeight, e.Color = Red, e.TextAlign, e.TextDecoration, e.TextWrap, e.TextTransform, e.TextTrimming, e.TextMaxLines, e.TextShadow.Value.Blur, e.TextShadows.Count, e.TextStrokeWidth, e.TextStrokeColor = Blue, e.Language, e.SelectionColor = Red)
            Return Join(kept, kept = Join(s.FontFamily, s.FontSize, s.FontWeight, s.FontStyle, s.LetterSpacing, s.LineHeight, s.Color = Red, s.TextAlign, s.TextDecoration, s.TextWrap, s.TextTransform, s.TextTrimming, s.TextMaxLines, s.TextShadow.Value.Blur, s.TextShadows.Count, s.TextStrokeWidth, s.TextStrokeColor = Blue, s.Language, s.SelectionColor = Red))
        End Function),
        ("shape-values-are-kept", Function()
            Dim stroke = New Stroke(Red, 2)
            Dim e = New Shape(VectorPath.Circle(), Red, stroke) With {.Fit = ContentFit.Cover, .FillRule = FillRule.EvenOdd, .CornerRadius = 1, .StrokeStart = 0.25, .StrokeEnd = 0.75}
            Dim s = New Style With {.ShapeFill = Red, .ShapeStroke = stroke, .ShapeFit = ContentFit.Cover, .ShapeFillRule = FillRule.EvenOdd, .ShapeCornerRadius = 1, .StrokeStart = 0.25, .StrokeEnd = 0.75}
            Dim kept = Join(e.Fill.Value.Color = Red, e.Stroke = stroke, e.Fit, e.FillRule, e.CornerRadius, e.StrokeStart, e.StrokeEnd)
            Return Join(kept, kept = Join(s.ShapeFill.Value.Color = Red, s.ShapeStroke = stroke, s.ShapeFit, s.ShapeFillRule, s.ShapeCornerRadius, s.StrokeStart, s.StrokeEnd), e.Path.Equals(VectorPath.Circle()), e.Draw Is Nothing)
        End Function),
        ("changes-over-time-are-kept", Function()
            Dim second = TimeSpan.FromSeconds(1)
            Dim layout = New LayoutTransition(second, Easing.EaseIn)
            Dim e = New Container With {.TransitionDuration = second, .TransitionDelay = second, .TransitionEasing = Easing.EaseIn, .TransitionProperties = {TransitionProperty.Opacity, TransitionProperty.Width}, .LayoutTransition = layout}
            Dim s = New Style With {.TransitionDuration = second, .TransitionDelay = second, .TransitionEasing = Easing.EaseIn, .TransitionProperties = {TransitionProperty.Opacity, TransitionProperty.Width}, .LayoutTransition = layout}
            Dim kept = Join(e.TransitionDuration, e.TransitionDelay, e.TransitionEasing, String.Join(",", e.TransitionProperties), e.LayoutTransition = layout)
            Return Join(kept, kept = Join(s.TransitionDuration, s.TransitionDelay, s.TransitionEasing, String.Join(",", s.TransitionProperties), s.LayoutTransition = layout))
        End Function),
        ("state-styles-are-kept", Function()
            Dim a, b, c, d, f As New Style()
            Dim e = New Container With {.DefaultStyle = f, .Style = f, .HoverStyle = a, .ActiveStyle = b, .FocusStyle = c, .DisabledStyle = d, .Class = "x y"}
            Dim s = New Style With {.HoverStyle = a, .ActiveStyle = b, .FocusStyle = c, .DisabledStyle = d}
            Return Join(e.DefaultStyle Is f, e.Style Is f, e.HoverStyle Is a, e.ActiveStyle Is b, e.FocusStyle Is c, e.DisabledStyle Is d, e.Class, s.HoverStyle Is a, s.ActiveStyle Is b, s.FocusStyle Is c, s.DisabledStyle Is d, New Style With {.BasedOn = a}.BasedOn Is a)
        End Function),
        ("editor-colors-and-scrollbars-are-kept", Function()
            Dim one, two, three As New Scrollbar()
            Dim s = New Style With {.SelectionColor = Red, .CaretColor = Red, .PlaceholderColor = Red, .LineNumberColor = Red, .CurrentLineColor = Red, .Scrim = Red, .ImageFit = ContentFit.Cover, .Scrollbar = one, .ScrollbarX = two, .ScrollbarY = three}
            Dim e = New TextEditor(New TextEditorController()) With {.SelectionColor = Red, .CaretColor = Red, .PlaceholderColor = Red, .LineNumberColor = Red, .CurrentLineColor = Red, .Scrollbar = one, .ScrollbarX = two, .ScrollbarY = three}
            Dim v = New Virtual(1, 1, Function(x) New Container()) With {.Scrollbar = one, .ScrollbarX = two, .ScrollbarY = three}
            Return Join(s.SelectionColor = Red, s.CaretColor = Red, s.PlaceholderColor = Red, s.LineNumberColor = Red, s.CurrentLineColor = Red, s.Scrim = Red, s.ImageFit, s.Scrollbar = one, s.ScrollbarX = two, s.ScrollbarY = three, e.SelectionColor = Red, e.CaretColor = Red, e.PlaceholderColor = Red, e.LineNumberColor = Red, e.CurrentLineColor = Red, e.Scrollbar = one, e.ScrollbarX = two, e.ScrollbarY = three, v.Scrollbar = one, v.ScrollbarX = two, v.ScrollbarY = three)
        End Function),
        ("handlers-are-kept", Function()
            Dim handle = New ElementHandle()
            Dim click As Action = Sub() Return
            Dim later As Func(Of Task) = Function() Task.CompletedTask
            Dim pointer As Action(Of PointerEvent) = Sub(args) Return
            Dim drag As Action(Of PointerDragEvent) = Sub(args) Return
            Dim wheel As Action(Of WheelEvent) = Sub(args) Return
            Dim key As Func(Of KeyEvent, Boolean) = Function(args) True
            Dim focus As Action(Of FocusEvent) = Sub(args) Return
            Dim e = New Container With {.Handle = handle, .FocusTarget = handle, .Focusable = True, .TabStop = False, .AutoFocus = True, .Disabled = True, .OnClick = click, .OnClickAsync = later, .OnPointerDown = pointer, .OnPointerMove = pointer, .OnPointerUp = pointer, .OnPointerCancel = pointer, .OnPointerEnter = pointer, .OnPointerLeave = pointer, .OnPointerDrag = drag, .PointerDragThreshold = 5, .PointerDragAxis = LayoutAxis.Horizontal, .OnWheel = wheel, .OnKeyDown = key, .OnKeyUp = key, .OnFocus = focus, .OnBlur = focus, .AccessibilityName = "name", .AccessibilityRole = AccessibilityRole.Tab}
            Return Join(e.Handle Is handle, e.FocusTarget Is handle, e.Focusable, e.TabStop, e.AutoFocus, e.Disabled, e.OnClick = click, e.OnClickAsync = later, {e.OnPointerDown, e.OnPointerMove, e.OnPointerUp, e.OnPointerCancel, e.OnPointerEnter, e.OnPointerLeave}.All(Function(p) p = pointer), e.OnPointerDrag = drag, e.PointerDragThreshold, e.PointerDragAxis, e.OnWheel = wheel, e.OnKeyDown = key, e.OnKeyUp = key, e.OnFocus = focus, e.OnBlur = focus, e.AccessibilityName, e.AccessibilityRole)
        End Function),
        ("accessibility-values-are-kept", Function()
            Dim target = New ElementHandle()
            Dim links = New AccessibilityRelationships With {.LabelledBy = {target}, .DescribedBy = {target}, .Controls = {target}, .Owns = {target}, .FlowTo = {target}, .ErrorMessage = {target}, .ActiveDescendant = target}
            Dim e = New Accessibility With {.Role = AccessibilityRole.Custom, .CustomRole = "own", .Name = "n", .Description = "d", .Value = "v", .ReadOnly = True, .Modal = True, .Multiline = True, .MultiSelectable = True, .Relationships = links, .Range = New AccessibilityValue(1, 0, 2, "one")}
            Return Join(e.Role, e.CustomRole, e.Name, e.Description, e.Value, e.ReadOnly, e.Modal, e.Multiline, e.MultiSelectable, e.Relationships Is links, e.Range.Value.Now, e.Range.Value.Minimum, e.Range.Value.Maximum, e.Range.Value.Text, {links.LabelledBy, links.DescribedBy, links.Controls, links.Owns, links.FlowTo, links.ErrorMessage}.All(Function(l) l.Single() Is target), links.ActiveDescendant Is target)
        End Function),
        ("children-are-listed", Function()
            Dim one As Blob = New Text("1"), two As Blob = New Text("2")
            Return Join(New Container(one, two).Children.Count, New Row(one, two).Children.Count, New Column(one, two).Children.Count, New Button(one, two).Children.Count, New Portal(one, two).Children.Count, New Container From {one, two}.Children(1) Is two, String.Join("", New Row From {one, two}.Children.Cast(Of Text).Select(Function(c) c.Content)))
        End Function),
        ("each-key-reaches-the-page", Function()
            Dim keys = New List(Of Key)
            Dim ups = 0
            Dim host = Show(Function() New Container With {
                .Focusable = True, .AutoFocus = True,
                .OnKeyDown = Function(e)
                    keys.Add(e.Key)
                    Return True
                End Function,
                .OnKeyUp = Function(e)
                    ups += 1
                    Return True
                End Function
            })
            host.RenderFrame()
            Dim all = [Enum].GetValues(Of Key)().Distinct().Where(Function(k) k <> Key.Unknown).ToArray()
            For Each pressed In all
                Press(host, pressed)
            Next
            Return Join(all.Length, ups, String.Join(" ", all.Except(keys)), "|", String.Join(" ", all.Take(12)))
        End Function),
        ("each-modifier-reaches-the-page", Function()
            Dim seen = ""
            Dim host = Show(Function() New Container With {
                .Focusable = True, .AutoFocus = True,
                .OnKeyDown = Function(e)
                    Dim m = e.Modifiers
                    seen &= $"{If(m.HasCtrl, "ctrl", "")}{If(m.HasShift, "shift", "")}{If(m.HasAlt, "alt", "")}{If(m.HasSuper, "super", "")}. "
                    Return True
                End Function
            })
            host.RenderFrame()
            For Each modifiers In {KeyModifiers.None, KeyModifiers.Shift, KeyModifiers.Ctrl, KeyModifiers.Alt, KeyModifiers.Super, KeyModifiers.Ctrl Or KeyModifiers.Shift}
                Press(host, Key.A, modifiers)
            Next
            Return seen.TrimEnd()
        End Function),
        ("each-button-reaches-the-page", Function()
            Dim seen = ""
            Dim host = Show(Function() New Container With {.Width = 50, .Height = 50, .OnPointerDown = Sub(e) seen &= $"{e.Button}:{e.Device}:{e.PointerId} "})
            For Each button In {PointerButton.Primary, PointerButton.Secondary, PointerButton.Middle, PointerButton.Back, PointerButton.Forward}
                Down(host, 5, 5, PointerDevice.Mouse, button)
                Up(host, 5, 5, PointerDevice.Mouse, button)
            Next
            Down(host, 5, 5, PointerDevice.Pen)
            Return seen.TrimEnd()
        End Function),
        ("each-role-reaches-the-reader", Function()
            Dim roles = [Enum].GetValues(Of AccessibilityRole)().Where(Function(r) r <> AccessibilityRole.Auto AndAlso r <> AccessibilityRole.None AndAlso r <> AccessibilityRole.Custom).ToArray()
            Dim host = Show(Function() New Column(roles.Select(Of Blob)(Function(role) New Container With {.AccessibilityRole = role, .AccessibilityName = $"{role}"}).ToArray()))
            Return Join(roles.Length, String.Join(" ", roles.Where(Function(role) host.Find(role, $"{role}") Is Nothing)))
        End Function),
        ("own-role", Function() Join(Show(Function() New Container With {.Accessibility = New Accessibility With {.Role = AccessibilityRole.Custom, .CustomRole = "own", .Name = "a"}}).Find(AccessibilityRole.Custom).CustomRole, ErrorOf(Function() Show(Function() New Container With {.AccessibilityRole = AccessibilityRole.Custom})))),
        ("each-blend-mode-differs", Function() String.Join(" ", [Enum].GetValues(Of BlendMode)().Select(Function(mode) $"{mode}:{Colors(Function() New Container(New Container With {.Width = 50, .Height = 50, .BackgroundColor = Color.Rgb(100, 150, 200)}, New Container With {.Position = PositionType.Absolute, .Width = 50, .Height = 50, .BackgroundColor = Color.Rgb(200, 100, 50), .BlendMode = mode}), 10, 10)}"))),
        ("each-easing-differs", Function() String.Join(" ", [Enum].GetValues(Of Easing)().Select(
            Function(easing)
                Dim page = New Page()
                Dim host = Show(page)
                Dim anim = page.Move(0.0)
                anim.Play(0, 100, Motion.Tween(TimeSpan.FromSeconds(1), easing))
                Frames(host, 16)
                Return $"{easing}:{N(Math.Round(anim.Value))}"
            End Function))),
        ("each-size-changes-over-time", Function() Moves(
            ("Width", Function() New Style With {.Width = 50}, Function() New Style With {.Width = 150}), ("Height", Function() New Style With {.Height = 50}, Function() New Style With {.Height = 150}), ("MinWidth", Function() New Style With {.MinWidth = 100}, Function() New Style With {.MinWidth = 150}), ("MinHeight", Function() New Style With {.MinHeight = 100}, Function() New Style With {.MinHeight = 150}),
            ("MaxWidth", Function() New Style With {.MaxWidth = 100}, Function() New Style With {.MaxWidth = 50}), ("MaxHeight", Function() New Style With {.MaxHeight = 100}, Function() New Style With {.MaxHeight = 50}), ("Padding", Function() New Style With {.Padding = 0}, Function() New Style With {.Padding = 30}), ("Margin", Function() New Style With {.Margin = 0}, Function() New Style With {.Margin = 30}), ("RowGap", Function() New Style With {.RowGap = 0}, Function() New Style With {.RowGap = 20}),
            ("Left", Function() New Style With {.Left = 0}, Function() New Style With {.Left = 50}), ("Top", Function() New Style With {.Top = 0}, Function() New Style With {.Top = 50}), ("Right", Function() New Style With {.Right = 0}, Function() New Style With {.Right = -50}), ("Bottom", Function() New Style With {.Bottom = 0}, Function() New Style With {.Bottom = -50}))),
        ("each-paint-changes-over-time", Function() Moves(
            ("BackgroundColor", Function() New Style With {.BackgroundColor = Red}, Function() New Style With {.BackgroundColor = Blue}), ("BorderWidth", Function() New Style With {.BorderWidth = 0}, Function() New Style With {.BorderWidth = 20}), ("BorderColor", Function() New Style With {.BorderWidth = 5, .BorderColor = Red}, Function() New Style With {.BorderWidth = 5, .BorderColor = Blue}), ("BorderRadius", Function() New Style With {.BorderRadius = 0}, Function() New Style With {.BorderRadius = 50}),
            ("Opacity", Function() New Style With {.Opacity = 1}, Function() New Style With {.Opacity = 0}), ("BoxShadow", Function() New Style With {.BoxShadow = New BoxShadow(0, 0, 0, Red)}, Function() New Style With {.BoxShadow = New BoxShadow(20, 0, 0, Red)}), ("Transform", Function() New Style With {.Transform = New Transform()}, Function() New Style With {.Transform = New Transform(translateX:=50)}), ("OutlineWidth", Function() New Style With {.OutlineColor = Red, .OutlineWidth = 0}, Function() New Style With {.OutlineColor = Red, .OutlineWidth = 20}),
            ("OutlineColor", Function() New Style With {.OutlineColor = Red, .OutlineWidth = 5}, Function() New Style With {.OutlineColor = Blue, .OutlineWidth = 5}), ("BackgroundGradient", Function() New Style With {.BackgroundGradient = New LinearGradient(90, Red, Red)}, Function() New Style With {.BackgroundGradient = New LinearGradient(90, Blue, Blue)}))),
        ("each-text-value-changes-over-time", Function() Moves(
            ("Color", Function() New Style With {.Color = Red}, Function() New Style With {.Color = Blue}), ("FontSize", Function() New Style With {.FontSize = 10}, Function() New Style With {.FontSize = 20}), ("FontWeight", Function() New Style With {.FontWeight = 200}, Function() New Style With {.FontWeight = 900}), ("LetterSpacing", Function() New Style With {.LetterSpacing = 0}, Function() New Style With {.LetterSpacing = 5}), ("LineHeight", Function() New Style With {.LineHeight = 1}, Function() New Style With {.LineHeight = 3}),
            ("TextStrokeColor", Function() New Style With {.TextStrokeWidth = 1, .TextStrokeColor = Red}, Function() New Style With {.TextStrokeWidth = 1, .TextStrokeColor = Blue}), ("TextShadow", Function() New Style With {.TextShadow = New TextShadow(0, 0, 0, Red)}, Function() New Style With {.TextShadow = New TextShadow(20, 0, 0, Red)}))),
        ("each-part-of-an-animated-style", Function() String.Join(" ", {
            ("Opacity", Function() Channel(1.0, 0.5, Function(a) New AnimatedStyle With {.Opacity = a}, AddressOf Panel)), ("Translate", Function() Channel(New Point(), New Point(9, 9), Function(a) New AnimatedStyle With {.Translate = a}, AddressOf Panel)), ("Rotate", Function() Channel(0.0, 45, Function(a) New AnimatedStyle With {.Rotate = a}, AddressOf Panel)), ("Scale", Function() Channel(1.0, 0.5, Function(a) New AnimatedStyle With {.Scale = a}, AddressOf Panel)), ("ScaleX", Function() Channel(1.0, 0.5, Function(a) New AnimatedStyle With {.ScaleX = a}, AddressOf Panel)), ("ScaleY", Function() Channel(1.0, 0.5, Function(a) New AnimatedStyle With {.ScaleY = a}, AddressOf Panel)),
            ("BackgroundColor", Function() Channel(Red, Blue, Function(a) New AnimatedStyle With {.BackgroundColor = a}, AddressOf Panel)), ("Color", Function() Channel(Red, Blue, Function(a) New AnimatedStyle With {.Color = a}, AddressOf Panel)), ("BorderColor", Function() Channel(Red, Blue, Function(a) New AnimatedStyle With {.BorderColor = a}, AddressOf Panel)), ("BorderLeftColor", Function() Channel(Red, Blue, Function(a) New AnimatedStyle With {.BorderLeftColor = a}, AddressOf Panel)), ("BorderTopColor", Function() Channel(Red, Blue, Function(a) New AnimatedStyle With {.BorderTopColor = a}, AddressOf Panel)), ("BorderRightColor", Function() Channel(Red, Blue, Function(a) New AnimatedStyle With {.BorderRightColor = a}, AddressOf Panel)), ("BorderBottomColor", Function() Channel(Red, Blue, Function(a) New AnimatedStyle With {.BorderBottomColor = a}, AddressOf Panel)), ("BorderStartColor", Function() Channel(Red, Blue, Function(a) New AnimatedStyle With {.BorderStartColor = a}, AddressOf Panel)), ("BorderEndColor", Function() Channel(Red, Blue, Function(a) New AnimatedStyle With {.BorderEndColor = a}, AddressOf Panel)),
            ("BorderRadius", Function() Channel(Length.Px(0), Length.Px(40), Function(a) New AnimatedStyle With {.BorderRadius = a}, AddressOf Panel)), ("OutlineColor", Function() Channel(Red, Blue, Function(a) New AnimatedStyle With {.OutlineColor = a}, AddressOf Panel)), ("OutlineWidth", Function() Channel(Length.Px(0), Length.Px(9), Function(a) New AnimatedStyle With {.OutlineWidth = a}, AddressOf Panel)), ("OutlineOffset", Function() Channel(Length.Px(0), Length.Px(9), Function(a) New AnimatedStyle With {.OutlineOffset = a}, AddressOf Panel)), ("TextStrokeColor", Function() Channel(Red, Blue, Function(a) New AnimatedStyle With {.TextStrokeColor = a}, AddressOf Panel)), ("TextStrokeWidth", Function() Channel(Length.Px(0), Length.Px(3), Function(a) New AnimatedStyle With {.TextStrokeWidth = a}, AddressOf Panel)),
            ("Fill", Function() Channel(Red, Blue, Function(a) New AnimatedStyle With {.Fill = a}, Function(a) New Shape(VectorPath.Rect(), Red) With {.Width = 50, .Height = 50, .Animated = a})), ("Stroke", Function() Channel(Red, Blue, Function(a) New AnimatedStyle With {.Stroke = a}, AddressOf Line)), ("StrokeStart", Function() Channel(0.0, 0.5, Function(a) New AnimatedStyle With {.StrokeStart = a}, AddressOf Line)), ("StrokeEnd", Function() Channel(1.0, 0.5, Function(a) New AnimatedStyle With {.StrokeEnd = a}, AddressOf Line)), ("DashOffset", Function() Channel(0.0, 5, Function(a) New AnimatedStyle With {.DashOffset = a}, AddressOf Line))
        }.Select(Function(c) $"{c.Item1}:{c.Item2()}"))),
        ("shader-values", Function()
            Dim shader = New Shader("Internal.backdrop_blur", GetType(Container).Assembly)
            Using data = New ShaderData(New Byte(15) {})
                Dim parameters = Join(shader.SetParameter(0, 1, 2, 3, 4), shader.SetParameter(0, 1, 2, 3, 4), shader.GetParameter(0), shader.SetParameter(1, Red), shader.GetParameter(1).X, shader.SetParameter(2, New Vector2(1, 2), 3), shader.GetParameter(2).Z, shader.SetParameter(3, New Vector4(4)), shader.GetParameter(3).W)
                Dim kept = Join(shader.SetData(0, data), shader.GetData(0) Is data, data.ByteLength, data.IsDisposed)
                Dim version = data.ContentVersion
                data.Publish(New Byte(31) {})
                Return Join(parameters, kept, data.ByteLength, data.ContentVersion > version, shader.SamplesBackdrop, shader.Playing, ErrorOf(Sub() shader.SetParameter(-1, 1)), ErrorOf(Sub() shader.GetParameter(99)), Shader.None.ReplacesBackdrop)
            End Using
        End Function),
        ("shader-data-gives-its-bytes-back", Function()
            Dim released = ""
            Dim data = ShaderData.Transfer(New Byte(15) {}, Sub() released &= "first ")
            data.PublishTransferred(New Byte(15) {}, Sub() released &= "second ")
            Dim after = released
            data.Dispose()
            Return Join(after.TrimEnd(), "|", released.TrimEnd(), data.IsDisposed)
        End Function),
        ("shader-on-the-processor", Function() Colors(Function() New Container With {.Width = 50, .Height = 50, .BackgroundColor = Red, .Shader = Shader.None}, 10, 10)),
        ("picture-that-moves-its-pixels", Function()
            Dim released = 0
            Using source = New DynamicImageSource()
                source.PublishTransfer(2, 2, New Byte(15) {}, Sub() released += 1)
                Dim size = Join(source.HasImage, source.Width, source.Height)
                source.Publish(Fill(Red, 8, 8), True)
                Return Join(size, released, source.Width)
            End Using
        End Function),
        ("files-to-transfer", Function()
            Dim name = Path.Combine(Path.GetTempPath(), "a file.txt")
            Dim data = TransferData.FromFiles({name})
            Return Join(data.Uris.Count, data.Uris(0).LocalPath = name, data.Representations.Count, ErrorOf(Sub() TransferData.FromFiles({"relative.txt"})))
        End Function),
        ("window-members", Function()
            Dim window = Show(New Page()).Window
            Return Join(window.IsVisible, window.Capabilities, window.Occlusion, window.BackdropAvailable, window.CanMove, window.NativeHandle.Kind, window.GetDisplays().Count, window.GetCurrentDisplay() Is Nothing, window.BeginMove(), window.BeginResize(WindowEdge.Top), window.Hide(), window.RequestActivation(), window.CapturePlacement() Is Nothing, window.SupportsShaders, window.CanPickFiles, window.TitlebarControlsRect Is Nothing, window.ShowSystemMenu(New Point()))
        End Function),
        ("window-values-are-kept", Function()
            Dim owner = New Window()
            Dim icon = Fill(Red)
            Dim w = New Window With {.Title = "a", .X = 1, .Y = 2, .MinSize = New LayoutSize(3, 4), .MaxSize = New LayoutSize(5, 6), .Resizable = False, .Decorated = False, .ResizeBand = 7, .State = WindowState.Maximized, .Topmost = True, .Focusable = False, .Modal = True, .Owner = owner, .Icon = icon, .VSync = False, .SizeToContent = SizeToContent.Both, .InitiallyVisible = False, .ContentUnderTitlebar = True, .Backdrop = WindowBackdrop.Blurred, .BackdropFallbackColor = Red, .ThemeMode = ThemeMode.Dark, .Foreground = Red}
            Return Join(w.Title, w.X, w.Y, N(w.MinSize.Height), N(w.MaxSize.Width), w.Resizable, w.Decorated, w.ResizeBand, w.State, w.Topmost, w.Focusable, w.Modal, w.Owner Is owner, w.Icon Is icon, w.VSync, w.SizeToContent, w.InitiallyVisible, w.ContentUnderTitlebar, w.Backdrop, w.BackdropFallbackColor = Red, w.ThemeMode, w.Foreground = Red)
        End Function),
        ("focus-by-code", Function()
            Dim one, two As New ElementHandle()
            Dim host = Show(Function() New Column(New Button With {.Handle = one, .Height = 20}, New Button With {.Handle = two, .Height = 20}))
            Dim input = host.Window.Input
            Dim at = Function()
                host.RenderFrame()
                Return If(one.IsFocused, "one", If(two.IsFocused, "two", "none"))
            End Function
            input.MoveFocus()
            Dim first = at()
            input.MoveFocus()
            Dim second = at()
            input.MoveFocus(False)
            Dim back = at()
            two.Focus()
            host.RenderFrame()
            two.Blur()
            Return Join(first, second, back, at())
        End Function),
        ("editor-values-are-kept", Function()
            Dim editor = New TextEditorController("one two") With {.TabWidth = 3, .IndentWidth = 5, .UseTabs = True, .Overwrite = True}
            Dim layer = New TextPresentationLayer(editor.Document)
            Dim e = New TextEditor(editor) With {.Layers = {layer}, .RichTextLayer = layer, .ReadOnly = True, .AcceptsTab = False, .Placeholder = "p", .ShowLineNumbers = True, .OverscanLines = 7}
            Dim revision = layer.Revision
            layer.ReplaceStyles({New TextStyleRange(New TextRange(0, 3), New Style With {.Color = Red}, "a")})
            layer.SetHiddenRange("b", New TextRange(3, 1))
            Return Join(e.Controller Is editor, e.Layers.Single() Is layer, e.RichTextLayer Is layer, e.ReadOnly, e.AcceptsTab, e.Placeholder, e.ShowLineNumbers, e.OverscanLines, editor.TabWidth, editor.IndentWidth, editor.UseTabs, editor.Overwrite, layer.Revision > revision, layer.RemoveProjection("b"), layer.RemoveProjection("b"), layer.Document Is editor.Document)
        End Function),
        ("editor-line-numbers", Function()
            Dim hasRed = Function(numbers As Boolean)
                Dim host = Show(Function() New TextEditor(New TextEditorController($"a{vbLf}b")) With {.ShowLineNumbers = numbers, .LineNumberColor = Red, .BackgroundColor = Color.White, .Width = 100, .Height = 100, .FontFamily = "Test"})
                Dim picture = host.Capture()
                Return Enumerable.Range(0, 100 * 30).Select(Function(i) Pixel(picture, i Mod 30, i \ 30)).Any(Function(c) c Like "ff*" AndAlso c <> "ffffff")
            End Function
            Return Join(hasRed(True), hasRed(False))
        End Function),
        ("picture-after-a-change", Function()
            Dim fill = Red
            Dim page = New Page(Function() New Container(New Container(New Container With {.Width = 10, .Height = 10}, New Container With {.Width = 10, .Height = 10}) With {.Width = 100, .Height = 100, .BackgroundColor = fill}))
            Dim host = Show(page)
            Dim before = Pixel(host.Capture(), 50, 50)
            fill = Blue
            page.Redraw()
            host.RenderFrame()
            Return Join(before, Pixel(host.Capture(), 50, 50))
        End Function),
        ("page-scroll-from-an-editor", Function()
            Dim editor = New TextEditorController(String.Concat(Enumerable.Repeat($"line{vbLf}", 100)))
            Dim host = Show(Function() New TextEditor(editor) With {.Width = 100, .Height = 100, .FontFamily = "Test"})
            editor.ScrollTo(0, 200)
            Frames(host, 60)
            Dim top = N(editor.ScrollTargetY)
            editor.Execute(New TextCommand(TextCommandKind.PageDown))
            Dim moved = editor.Document.GetLineIndex(editor.Selection.Active.Offset) > 2
            editor.Execute(New TextCommand(TextCommandKind.PageUp))
            Return Join(top, moved, editor.Selection.Active.Offset)
        End Function)
    }
End Module
