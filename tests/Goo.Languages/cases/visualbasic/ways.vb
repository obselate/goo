Imports System.Numerics
Imports System.Text

' The other ways to write a value: each constructor, setter, conversion and list.
Module Ways
    Private ReadOnly Red As Color = Color.Rgb(255, 0, 0), Blue As Color = Color.Rgb(0, 0, 255)

    Private Function Look(c As Color) As String
        Return $"{c.R},{c.G},{c.B},{c.A}"
    End Function

    Private Function Look(stops As IEnumerable(Of GradientStop)) As String
        Return String.Join(";", stops.Select(Function(s) $"{N(s.Offset)}={s.Color.R}"))
    End Function

    Private Function Look(g As LinearGradient) As String
        Return $"{g.Angle}:{Look(g.Stops)}"
    End Function

    Private Function Look(g As RadialGradient) As String
        Return $"{g.CenterX}:{g.CenterY}:{g.Radius}:{Look(g.Stops)}"
    End Function

    ' Every value reads back until it is removed.
    Private Function Kept(Of T As Element)(box As T, remove As Action(Of T), read As Func(Of T, Object())) As String
        Dim values = Join(read(box))
        remove(box)
        Return Join(values, read(box).All(Function(value) value Is Nothing OrElse value.Equals(False)))
    End Function

    ' Whether the picture is between the first and the last one half a second after the property changes.
    Private Function Moves(name As TransitionProperty, build As Func(Of Boolean, Element)) As String
        Dim picture = Function(count As Integer)
            Dim changed = False
            Dim page = New Page(
                Function()
                    Dim element = build(changed)
                    element.TransitionDuration = TimeSpan.FromSeconds(1)
                    element.TransitionEasing = Easing.Linear
                    element.TransitionProperties = {name}
                    Return New Container(element) With {.BackgroundColor = Color.White, .AlignItems = AlignItems.Start}
                End Function)
            Dim host = Show(page, 80, 80)
            If count > 0 Then
                changed = True
                page.Redraw()
                Frames(host, count)
            End If
            Return host.Capture().Pixels
        End Function
        Dim first = picture(0)
        Dim half = picture(30)
        Dim last = picture(70)
        Return If(first.SequenceEqual(last), "same", If(half.SequenceEqual(first), "late", If(half.SequenceEqual(last), "at-once", "moves")))
    End Function

    ' The names of the properties grouped by what they do.
    Private Function Groups(ParamArray properties As (Name As TransitionProperty, Build As Func(Of Boolean, Element))()) As String
        Return String.Join(" ", properties.GroupBy(Function(p) Moves(p.Name, p.Build)).Select(Function(group) $"{group.Key}: {String.Join(",", group.Select(Function(p) p.Name))}"))
    End Function

    ' A property and the box that shows it. The box starts with the values of the last argument.
    Private Function Square(name As TransitionProperty, change As Action(Of Container, Boolean), Optional start As Action(Of Container) = Nothing) As (Name As TransitionProperty, Build As Func(Of Boolean, Element))
        Return (name, Function(changed)
            Dim box = New Container(New Container With {.Width = 10, .Height = 10, .BackgroundColor = Blue}, New Container With {.Width = 10, .Height = 10, .BackgroundColor = Blue}) With {.Width = 40, .Height = 40, .BackgroundColor = Red}
            start?.Invoke(box)
            change(box, changed)
            Return box
        End Function)
    End Function

    Private Function Letters(name As TransitionProperty, change As Action(Of Text, Boolean), Optional start As Action(Of Text) = Nothing) As (Name As TransitionProperty, Build As Func(Of Boolean, Element))
        Return (name, Function(changed)
            Dim words = New Text("abc") With {.FontFamily = "Test", .FontSize = 20, .Color = Red}
            start?.Invoke(words)
            change(words, changed)
            Return words
        End Function)
    End Function

    Private Function Drawn(name As TransitionProperty, change As Action(Of Shape, Boolean), Optional start As Action(Of Shape) = Nothing) As (Name As TransitionProperty, Build As Func(Of Boolean, Element))
        Return (name, Function(changed)
            Dim shape = New Shape(VectorPath.Rect()) With {.Width = 60, .Height = 60, .Stroke = New Stroke(Blue, 5)}
            start?.Invoke(shape)
            change(shape, changed)
            Return shape
        End Function)
    End Function

    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("sizes-and-spaces-change-over-time", Function()
            Dim absolute = Sub(b As Container) b.Position = PositionType.Absolute
            Dim bottom = Sub(b As Container)
                b.Position = PositionType.Absolute
                b.Bottom = 0
            End Sub
            Return Groups(
                Square(TransitionProperty.Width, Sub(b, last) b.Width = If(last, 60, 30)), Square(TransitionProperty.Height, Sub(b, last) b.Height = If(last, 60, 30)),
                Square(TransitionProperty.MinWidth, Sub(b, last) b.MinWidth = If(last, 70, 50)), Square(TransitionProperty.MinHeight, Sub(b, last) b.MinHeight = If(last, 70, 50)),
                Square(TransitionProperty.MaxWidth, Sub(b, last) b.MaxWidth = If(last, 10, 30)), Square(TransitionProperty.MaxHeight, Sub(b, last) b.MaxHeight = If(last, 10, 30)),
                Square(TransitionProperty.AspectRatio, Sub(b, last) b.AspectRatio = If(last, 1, 2), Sub(b) b.Height = Nothing),
                Square(TransitionProperty.Padding, Sub(b, last) b.Padding = If(last, 10, 0)), Square(TransitionProperty.PaddingLeft, Sub(b, last) b.Padding = New Edges With {.Left = If(last, 10, 0)}), Square(TransitionProperty.PaddingTop, Sub(b, last) b.Padding = New Edges With {.Top = If(last, 10, 0)}),
                Square(TransitionProperty.PaddingRight, Sub(b, last) b.Padding = New Edges With {.Right = If(last, 10, 0)}, Sub(b) b.AlignItems = AlignItems.End), Square(TransitionProperty.PaddingBottom, Sub(b, last) b.Padding = New Edges With {.Bottom = If(last, 10, 0)}, Sub(b) b.JustifyContent = JustifyContent.End),
                Square(TransitionProperty.Margin, Sub(b, last) b.Margin = If(last, 10, 0)), Square(TransitionProperty.MarginLeft, Sub(b, last) b.Margin = New Edges With {.Left = If(last, 10, 0)}), Square(TransitionProperty.MarginTop, Sub(b, last) b.Margin = New Edges With {.Top = If(last, 10, 0)}),
                Square(TransitionProperty.MarginRight, Sub(b, last) b.Margin = New Edges With {.Right = If(last, 10, 0)}, Sub(b) b.AlignSelf = AlignSelf.End), Square(TransitionProperty.MarginBottom, Sub(b, last) b.Margin = New Edges With {.Bottom = If(last, 10, 0)}, bottom),
                Square(TransitionProperty.Gap, Sub(b, last) b.Gap = If(last, 20, 0)), Square(TransitionProperty.RowGap, Sub(b, last) b.RowGap = If(last, 20, 0)), Square(TransitionProperty.ColumnGap, Sub(b, last) b.ColumnGap = If(last, 20, 0), Sub(b) b.FlexDirection = FlexDirection.Row),
                Square(TransitionProperty.FlexBasis, Sub(b, last) b.FlexBasis = If(last, 60, 30), Sub(b) b.FlexShrink = 0),
                Square(TransitionProperty.Left, Sub(b, last) b.Left = If(last, 20, 0), absolute), Square(TransitionProperty.Top, Sub(b, last) b.Top = If(last, 20, 0), absolute),
                Square(TransitionProperty.Right, Sub(b, last) b.Right = If(last, 20, 0), absolute), Square(TransitionProperty.Bottom, Sub(b, last) b.Bottom = If(last, 20, 0), absolute))
        End Function),
        ("paint-changes-over-time", Function()
            Dim blueBorder = Sub(b As Container) b.BorderColor = Blue
            Dim wideBorder = Sub(b As Container) b.BorderWidth = 5
            Dim outline = Sub(b As Container)
                b.OutlineWidth = 5
                b.OutlineColor = Blue
            End Sub
            Return Groups(
                Square(TransitionProperty.BackgroundColor, Sub(b, last) b.BackgroundColor = If(last, Blue, Red)), Square(TransitionProperty.BackgroundGradient, Sub(b, last) b.BackgroundGradient = New LinearGradient(If(last, Blue, Red), Red)),
                Square(TransitionProperty.BorderRadius, Sub(b, last) b.BorderRadius = If(last, 20, 0)), Square(TransitionProperty.BorderTopLeftRadius, Sub(b, last) b.BorderTopLeftRadius = If(last, 20, 0), Sub(b) b.Padding = 20), Square(TransitionProperty.BorderTopRightRadius, Sub(b, last) b.BorderTopRightRadius = If(last, 20, 0)),
                Square(TransitionProperty.BorderBottomLeftRadius, Sub(b, last) b.BorderBottomLeftRadius = If(last, 20, 0)), Square(TransitionProperty.BorderBottomRightRadius, Sub(b, last) b.BorderBottomRightRadius = If(last, 20, 0)),
                Square(TransitionProperty.BorderWidth, Sub(b, last) b.BorderWidth = If(last, 10, 0), blueBorder), Square(TransitionProperty.BorderLeftWidth, Sub(b, last) b.BorderWidth = New Edges With {.Left = If(last, 10, 0)}, blueBorder), Square(TransitionProperty.BorderTopWidth, Sub(b, last) b.BorderWidth = New Edges With {.Top = If(last, 10, 0)}, blueBorder),
                Square(TransitionProperty.BorderRightWidth, Sub(b, last) b.BorderWidth = New Edges With {.Right = If(last, 10, 0)}, blueBorder), Square(TransitionProperty.BorderBottomWidth, Sub(b, last) b.BorderWidth = New Edges With {.Bottom = If(last, 10, 0)}, blueBorder),
                Square(TransitionProperty.BorderColor, Sub(b, last) b.BorderColor = If(last, Blue, Red), wideBorder), Square(TransitionProperty.BorderLeftColor, Sub(b, last) b.BorderColor = New Edges(Of Color) With {.Left = If(last, Blue, Red)}, wideBorder), Square(TransitionProperty.BorderTopColor, Sub(b, last) b.BorderColor = New Edges(Of Color) With {.Top = If(last, Blue, Red)}, wideBorder),
                Square(TransitionProperty.BorderRightColor, Sub(b, last) b.BorderColor = New Edges(Of Color) With {.Right = If(last, Blue, Red)}, wideBorder), Square(TransitionProperty.BorderBottomColor, Sub(b, last) b.BorderColor = New Edges(Of Color) With {.Bottom = If(last, Blue, Red)}, wideBorder),
                Square(TransitionProperty.Opacity, Sub(b, last) b.Opacity = If(last, 0, 1)), Square(TransitionProperty.BoxShadow, Sub(b, last) b.BoxShadows = {New BoxShadow(If(last, 20, 0), 0, 2, Blue)}), Square(TransitionProperty.Transform, Sub(b, last) b.Transform = Transform.Rotation(If(last, 90, 0))),
                Square(TransitionProperty.OutlineWidth, Sub(b, last) b.OutlineWidth = If(last, 10, 0), Sub(b) b.OutlineColor = Blue), Square(TransitionProperty.OutlineColor, Sub(b, last) b.OutlineColor = If(last, Blue, Red), Sub(b) b.OutlineWidth = 5), Square(TransitionProperty.OutlineOffset, Sub(b, last) b.OutlineOffset = If(last, 10, 0), outline))
        End Function),
        ("text-changes-over-time", Function() Groups(
            Letters(TransitionProperty.Color, Sub(t, last) t.Color = If(last, Blue, Red)), Letters(TransitionProperty.FontSize, Sub(t, last) t.FontSize = If(last, 40, 20)), Letters(TransitionProperty.LetterSpacing, Sub(t, last) t.LetterSpacing = If(last, 10, 0)), Letters(TransitionProperty.LineHeight, Sub(t, last) t.LineHeight = If(last, 3, 1)),
            Letters(TransitionProperty.TextStrokeWidth, Sub(t, last) t.TextStrokeWidth = If(last, 4, 0), Sub(t) t.TextStrokeColor = Blue), Letters(TransitionProperty.TextStrokeColor, Sub(t, last) t.TextStrokeColor = If(last, Blue, Red), Sub(t) t.TextStrokeWidth = 4), Letters(TransitionProperty.TextShadow, Sub(t, last) t.TextShadows = {New TextShadow(If(last, 20, 0), 0, 0, Blue)}))),
        ("strokes-of-shapes-change-over-time", Function() Groups(
            Drawn(TransitionProperty.StrokeStart, Sub(s, last) s.StrokeStart = If(last, 1, 0)), Drawn(TransitionProperty.StrokeEnd, Sub(s, last) s.StrokeEnd = If(last, 0, 1)), Drawn(TransitionProperty.ShapeCornerRadius, Sub(s, last) s.CornerRadius = If(last, 20, 0), Sub(s) s.Fill = Red),
            Drawn(TransitionProperty.DashOffset, Sub(s, last) s.Stroke = New Stroke(Blue, 5, dashes:={8, 8}, dashOffset:=If(last, 8, 0))), Drawn(TransitionProperty.DashIntervals, Sub(s, last) s.Stroke = New Stroke(Blue, 5, dashes:=If(last, {20.0, 20.0}, {8.0, 8.0}))),
            Drawn(TransitionProperty.BorderColor, Sub(s, last) s.Stroke = New Stroke(If(last, Blue, Red), 5)), Drawn(TransitionProperty.BorderWidth, Sub(s, last) s.Stroke = New Stroke(Blue, If(last, 15, 5))))),
        ("shape-has-no-background-or-border", Function()
            ' Visual Basic refuses these properties on a Shape, so the variable has the base type.
            Dim shape As Element = New Shape()
            Return Join(ErrorOf(Sub() shape.BackgroundColor = Red), ErrorOf(Sub() shape.BackgroundGradient = New LinearGradient(Red, Blue)), ErrorOf(Sub() shape.BackgroundImageSource = Fill(Red)), ErrorOf(Sub() shape.BorderWidth = 1), ErrorOf(Sub() shape.BorderColor = Red), ErrorOf(Sub() shape.BorderStyle = BorderStyle.Dashed), ErrorOf(Sub() shape.BorderRadius = 5))
        End Function),
        ("color-conversions", Function()
            Dim other As Drawing.Color = Color.Rgba(1, 2, 3, 4)
            Dim back As Color = other
            Dim r, g, b, a As Byte
            back.Deconstruct(r, g, b, a)
            Dim changed = New Color(1, 2, 3, 4) With {.R = 9, .G = 8, .B = 7, .A = 6}
            Return Join(other.A, Look(back), r + g + b + a, Look(changed), Look(New Color(1, 2, 3)), Look(New Color(1, 2, 3, 4)), Look(CType(New Vector4(1, 0, 0.5F, 1), Color)), CType(Red, Vector4).X, Look(Color.Hex(&H102030UI, 0.5)), Look(Color.Hex(&H102030)), Look(Color.FromRgba32(&H1020304UI)), Look(Color.FromArgb32(&H1020304UI)), Look(Color.FromRgba32(&H1020304)), Look(Color.FromArgb32(&H1020304)))
        End Function),
        ("text-in-parts", Function()
            Dim words = "x #102030 12px"
            Return Join(Look(Color.Parse(words.AsSpan(2, 7))), Color.TryParse(words.AsSpan(0, 1), Nothing), Length.Parse(words.AsSpan(10)), Length.TryParse(words.AsSpan(0, 3), Nothing))
        End Function),
        ("edges-from-lengths", Function()
            Dim all = Function(e As Edges) $"{e.Top}/{e.Right}/{e.Bottom}/{e.Left}"
            Dim one = Length.Px(1), two = Length.Percent(2), three = Length.Em(3), four = Length.Px(4)
            Dim number As Edges = 2.5, whole As Edges = 3, same As Edges = two
            Dim mixed = New Edges With {.Top = one, .Right = two, .Bottom = three, .Left = four}
            Dim top, right, bottom, left As Length
            mixed.Deconstruct(top, right, bottom, left)
            Return Join(all(New Edges(two)), all(New Edges(one, two)), all(New Edges(one, two, three)), all(New Edges(one, two, three, four)), all(Edges.Horizontal(two)), all(Edges.Vertical(two)), all(Edges.Horizontal(5)), all(number), all(whole), all(same), all(mixed), Join(top, right, bottom, left))
        End Function),
        ("edges-of-colors-from-parts", Function()
            Dim all = Function(e As Edges(Of Color)) String.Join("/", {e.Top, e.Right, e.Bottom, e.Left}.Select(Function(c) If(c.R > 0, "red", If(c.B > 0, "blue", "none"))))
            Dim mixed = New Edges(Of Color) With {.Top = Red, .Right = Blue, .Bottom = Red, .Left = Blue}
            Dim top, right, bottom, left As Color
            mixed.Deconstruct(top, right, bottom, left)
            Return Join(all(New Edges(Of Color)(Red, Blue)), all(New Edges(Of Color)(Red, Blue, Red)), all(New Edges(Of Color)(Red, Red, Blue, Blue)), all(Edges(Of Color).Horizontal(Red)), all(Edges(Of Color).Vertical(Blue)), all(mixed), top = bottom, right = left)
        End Function),
        ("gradients-from-lists", Function()
            Dim stops = {New GradientStop(0, Red), New GradientStop(0.25, Blue), New GradientStop With {.Offset = 1, .Color = Red}}
            Dim shades = {Red, Blue, Red}
            Return Join(Look(New LinearGradient(Red, Blue)), Look(New LinearGradient(shades)), Look(New LinearGradient(45, shades)), Look(New LinearGradient(stops)), Look(New LinearGradient(45, stops)), Look(New LinearGradient(45, stops.Take(2))),
                Look(New RadialGradient(shades)), Look(New RadialGradient(stops)), Look(New RadialGradient(0.1, 0.2, 0.3, shades)), Look(New RadialGradient(0.1, 0.2, 0.3, stops)), Look(New RadialGradient(0.1, 0.2, 0.3, stops.Take(2))), New Paint(New LinearGradient(Red, Blue)) = New Paint(Red))
        End Function),
        ("buttons-from-parts", Function()
            Dim clicks = ""
            Dim children As Blob() = {New Text("a"), New Text("b")}
            Dim later = Function(name As String) As Func(Of Task)
                Return Function()
                    clicks &= name
                    Return Task.CompletedTask
                End Function
            End Function
            Dim host = Show(Function() New Column(New Button(Sub() clicks &= "1") With {.Height = 20}, New Button(Sub() clicks &= "2", New Text("a")) With {.Height = 20}, New Button(later("3")) With {.Height = 20}, New Button(later("4"), New Text("a"), New Text("b")) With {.Height = 20}, New Button(New Text("c")) With {.Height = 20, .OnClick = Sub() clicks &= "5"}))
            For y = 10 To 90 Step 20
                Click(host, 50, y)
            Next
            Return Join(clicks, New Button(Sub() Return, children).Children.Count, New Button(children).Children.Count, New Button(CType(Nothing, Action)).Children.Count, New Button(Function() Task.CompletedTask, children).Children.Count)
        End Function),
        ("button-is-a-box", Function()
            Dim boxes = MakeHandles(4)
            Dim places = Kit.Boxes(Function() New Column(
                New Button(New Container With {.Handle = boxes(0), .Width = 10, .Height = 10}, New Container With {.Handle = boxes(1), .Width = 10, .Height = 10}) With {.Width = 100, .Height = 20, .ColumnGap = 7, .JustifyContent = JustifyContent.Start, .AlignItems = AlignItems.Start},
                New Button(New Container With {.Handle = boxes(2), .Height = 10}, New Container With {.Handle = boxes(3), .Height = 10}) With {.Width = 100, .Height = 20, .Layout = New Grid(GridTrack.Fixed(30), GridTrack.Fixed(40))}), boxes)
            Dim bar = New Scrollbar()
            Return Join(places, Kept(New Button With {.Gap = 1, .RowGap = 2, .ColumnGap = 3, .MaximizesWindow = True, .Scrollbar = bar, .ScrollbarX = bar, .ScrollbarY = bar, .Layout = Overlay.Default},
                Sub(b)
                    b.Gap = Nothing
                    b.RowGap = Nothing
                    b.ColumnGap = Nothing
                    b.MaximizesWindow = False
                    b.Scrollbar = Nothing
                    b.ScrollbarX = Nothing
                    b.ScrollbarY = Nothing
                    b.Layout = Nothing
                End Sub,
                Function(b) New Object() {b.Gap, b.RowGap, b.ColumnGap, b.MaximizesWindow, b.Scrollbar = bar, b.ScrollbarX = bar, b.ScrollbarY = bar, TypeOf b.Layout Is Overlay}))
        End Function),
        ("column-and-row-are-boxes", Function()
            Dim bar = New Scrollbar()
            Dim scope = New FocusScopeOptions(True)
            Dim column = Kept(New Column With {.Gap = 1, .RowGap = 2, .ColumnGap = 3, .DragsWindow = True, .HitTestSelf = True, .FocusScope = scope, .FlexWrap = FlexWrap.Wrap, .JustifyContent = JustifyContent.End, .AlignItems = AlignItems.End, .AlignContent = AlignContent.End, .Scrollbar = bar, .ScrollbarX = bar, .ScrollbarY = bar, .Layout = Dock.Default},
                Sub(c)
                    c.Gap = Nothing
                    c.RowGap = Nothing
                    c.ColumnGap = Nothing
                    c.DragsWindow = False
                    c.HitTestSelf = False
                    c.FocusScope = Nothing
                    c.FlexWrap = Nothing
                    c.JustifyContent = Nothing
                    c.AlignItems = Nothing
                    c.AlignContent = Nothing
                    c.Scrollbar = Nothing
                    c.ScrollbarX = Nothing
                    c.ScrollbarY = Nothing
                    c.Layout = Nothing
                End Sub,
                Function(c) New Object() {c.Gap, c.RowGap, c.ColumnGap, c.DragsWindow, c.HitTestSelf, c.FocusScope = scope, c.FlexWrap, c.JustifyContent, c.AlignItems, c.AlignContent, c.Scrollbar = bar, c.ScrollbarX = bar, c.ScrollbarY = bar, TypeOf c.Layout Is Dock})
            Dim row = Kept(New Row With {.Gap = 1, .RowGap = 2, .ColumnGap = 3, .DragsWindow = True, .HitTestSelf = True, .FocusScope = scope, .FlexWrap = FlexWrap.Wrap, .JustifyContent = JustifyContent.End, .AlignItems = AlignItems.End, .AlignContent = AlignContent.End, .Scrollbar = bar, .ScrollbarX = bar, .ScrollbarY = bar, .Layout = Dock.Default},
                Sub(r)
                    r.Gap = Nothing
                    r.RowGap = Nothing
                    r.ColumnGap = Nothing
                    r.DragsWindow = False
                    r.HitTestSelf = False
                    r.FocusScope = Nothing
                    r.FlexWrap = Nothing
                    r.JustifyContent = Nothing
                    r.AlignItems = Nothing
                    r.AlignContent = Nothing
                    r.Scrollbar = Nothing
                    r.ScrollbarX = Nothing
                    r.ScrollbarY = Nothing
                    r.Layout = Nothing
                End Sub,
                Function(r) New Object() {r.Gap, r.RowGap, r.ColumnGap, r.DragsWindow, r.HitTestSelf, r.FocusScope = scope, r.FlexWrap, r.JustifyContent, r.AlignItems, r.AlignContent, r.Scrollbar = bar, r.ScrollbarX = bar, r.ScrollbarY = bar, TypeOf r.Layout Is Dock})
            Return Join(column, row)
        End Function),
        ("container-and-portal-are-boxes", Function()
            Dim bar = New Scrollbar()
            Dim scope = New FocusScopeOptions(True)
            Dim anchor = New ElementHandle()
            Dim container = Kept(New Container With {.DragsWindow = True, .HitTestSelf = True, .FocusScope = scope, .Scrollbar = bar, .ScrollbarX = bar, .ScrollbarY = bar, .Layout = Dock.Default},
                Sub(c)
                    c.DragsWindow = False
                    c.HitTestSelf = False
                    c.FocusScope = Nothing
                    c.Scrollbar = Nothing
                    c.ScrollbarX = Nothing
                    c.ScrollbarY = Nothing
                    c.Layout = Nothing
                End Sub,
                Function(c) New Object() {c.DragsWindow, c.HitTestSelf, c.FocusScope = scope, c.Scrollbar = bar, c.ScrollbarX = bar, c.ScrollbarY = bar, TypeOf c.Layout Is Dock})
            Dim portal = Kept(New Portal With {.Gap = 1, .RowGap = 2, .ColumnGap = 3, .HitTestSelf = True, .FlexDirection = FlexDirection.Row, .FlexWrap = FlexWrap.Wrap, .JustifyContent = JustifyContent.End, .AlignItems = AlignItems.End, .AlignContent = AlignContent.End, .Scrollbar = bar, .ScrollbarX = bar, .ScrollbarY = bar, .Layout = Dock.Default, .Scrim = Red, .Anchor = anchor, .AnchorRect = New ElementRect(1, 2, 3, 4), .CollisionBounds = New ElementRect(1, 2, 3, 4), .HideWhenAnchorClipped = True, .FocusScope = scope},
                Sub(p)
                    p.Gap = Nothing
                    p.RowGap = Nothing
                    p.ColumnGap = Nothing
                    p.HitTestSelf = False
                    p.HideWhenAnchorClipped = False
                    p.FlexDirection = Nothing
                    p.FlexWrap = Nothing
                    p.JustifyContent = Nothing
                    p.AlignItems = Nothing
                    p.AlignContent = Nothing
                    p.Scrollbar = Nothing
                    p.ScrollbarX = Nothing
                    p.ScrollbarY = Nothing
                    p.Layout = Nothing
                    p.Scrim = Nothing
                    p.Anchor = Nothing
                    p.AnchorRect = Nothing
                    p.CollisionBounds = Nothing
                    p.FocusScope = Nothing
                End Sub,
                Function(p) New Object() {p.Gap, p.RowGap, p.ColumnGap, p.HitTestSelf, p.HideWhenAnchorClipped, p.FlexDirection, p.FlexWrap, p.JustifyContent, p.AlignItems, p.AlignContent, p.Scrollbar = bar, p.ScrollbarX = bar, p.ScrollbarY = bar, TypeOf p.Layout Is Dock, p.Scrim = Red, p.Anchor Is anchor, p.AnchorRect?.Width, p.CollisionBounds?.Height, p.FocusScope = scope})
            Return Join(container, portal)
        End Function),
        ("children-from-a-list", Function()
            Dim list As Blob() = {New Text("a"), New Text("b")}
            Dim names = Function(children As IList(Of Blob)) String.Concat(children.Cast(Of Text).Select(Function(child) child.Content))
            Dim column = New Column With {.Children = list}
            column.Children = {New Text("c")}
            Return Join(names(column.Children), names(New Row With {.Children = list}.Children), names(New Container With {.Children = list}.Children), names(New Button With {.Children = list}.Children), names(New Portal With {.Children = list}.Children), names(New Column From {New Text("d"), New Text("e")}.Children))
        End Function),
        ("children-from-an-array-of-texts", Function()
            Dim texts = {"a", "b"}.Select(Function(name) New Text(name)).ToArray()
            Return Join(New Column(texts).Children.Count, New Row(texts).Children.Count, New Container(texts).Children.Count, New Button(texts).Children.Count, New Portal(texts).Children.Count)
        End Function),
        ("text-from-spans", Function()
            Dim clicked = ""
            Dim plain As TextSpan = "a"
            Dim span = New TextSpan With {.Text = "b", .Style = New Style With {.FontWeight = 700}, .OnClick = Sub() clicked &= "b"}
            Dim later = New TextSpan("c", Nothing,
                Function()
                    clicked &= "c"
                    Return Task.CompletedTask
                End Function)
            span.OnClick.Invoke()
            later.OnClickAsync.Invoke()
            Dim words = New Text With {.Content = "abc", .Selectable = True, .StyleRanges = {New TextStyleRange(1, 1, New Style With {.Color = Red})}}
            Return Join(New Text(plain, span, later).Content, New Text(New List(Of TextSpan) From {plain, span}).Content, New Text(plain, span).StyleRanges.Count, clicked, words.Content, words.Selectable, words.StyleRanges(0).Range.Start, New TextSpan(Nothing).Text.Length, New Text With {.Content = "x"}.Content)
        End Function),
        ("text-models-by-setter", Function()
            Dim range = New TextRange With {.Start = 1, .Length = 2}
            Dim start, length As Integer
            range.Deconstruct(start, length)
            Dim position = New TextPosition With {.Offset = 3, .Affinity = TextAffinity.Upstream}
            Dim selection = New TextSelection With {.Anchor = position, .Active = 5}
            Dim change = New TextChange With {.Range = range, .InsertedText = "x"}
            Dim command = New TextCommand With {.Kind = TextCommandKind.Insert, .Text = "y", .ExtendSelection = True, .Position = position}
            Dim composition = New TextComposition With {.Range = range, .Text = "z", .SelectionStart = 1, .SelectionLength = 0}
            Dim style = New TextStyleRange With {.Key = "k", .Range = range, .Style = New Style With {.Width = 1}}
            Dim shadow = New TextShadow With {.OffsetX = 1, .OffsetY = 2, .Blur = 3, .Color = Red}
            Return Join(start, length, selection.Anchor.Offset, selection.Anchor.Affinity, selection.Active.Offset, selection.Active.Affinity, change.InsertedText, change.Range.End, command.Kind, command.Text, command.ExtendSelection, command.Position?.Offset, composition.Text, composition.SelectionStart, composition.SelectionLength,
                style.Key, style.Range.Length, style.Style.Width, New TextStyleRange("q", 1, 2, New Style()).Key, New TextStyleRange(range, New Style(), "r").Key, shadow.OffsetX, shadow.OffsetY, shadow.Blur, shadow.Color = Red, TextCommand.PastePlainText().Kind)
        End Function),
        ("values-by-setter", Function()
            Dim rect = New ElementRect With {.X = 1, .Y = 2, .Width = 3, .Height = 4}
            Dim x, y, width, height, w, h As Double
            rect.Deconstruct(x, y, width, height)
            Call New LayoutSize(5, 6) With {.Width = 7}.Deconstruct(w, h)
            Dim point = New Point With {.X = 8, .Y = 9}
            Dim shadow = New BoxShadow With {.OffsetX = 1, .OffsetY = 2, .Blur = 3, .Spread = 4, .Color = Red, .Inset = True}
            Dim transform = New Transform With {.TranslateX = 1, .TranslateY = Length.Percent(2), .Rotate = 3, .Scale = 4, .ScaleX = 5, .ScaleY = 6, .SkewX = 7, .SkewY = 8}
            Dim transition = New LayoutTransition With {.Duration = TimeSpan.FromSeconds(1), .Easing = Easing.EaseIn}
            Dim axis = New FontVariation With {.Tag = "wght", .Value = 5}
            Return Join(x + y + width + height, w, h, point.X, point.Y, shadow.OffsetX, shadow.OffsetY, shadow.Blur, shadow.Spread, shadow.Color = Red, shadow.Inset, transform.TranslateX, transform.TranslateY, transform.Rotate, transform.Scale, transform.ScaleX, transform.ScaleY, transform.SkewX, transform.SkewY, transition.Duration.TotalSeconds, transition.Easing, axis.Tag, axis.Value)
        End Function),
        ("grid-by-setter", Function()
            Dim grid = New Grid With {.Columns = {GridTrack.Fixed(10), GridTrack.Fr(2, 3, 4)}, .Rows = {GridTrack.MinContent()}, .AutoColumns = GridTrack.MaxContent(), .AutoRows = GridTrack.Auto(), .Flow = GridFlow.Column, .Dense = True, .HorizontalAlign = LayoutAlign.Center, .VerticalAlign = LayoutAlign.End}
            Dim place = New GridPlacement With {.Column = 1, .Row = 2, .ColumnSpan = 3, .RowSpan = 4, .HorizontalAlign = LayoutAlign.Start, .VerticalAlign = LayoutAlign.End}
            Dim child = Grid.Placement.Set(New Container(), place)
            Dim read = Grid.Placement.Get(child)
            Return Join(grid.Columns.Count, grid.Columns(1).Unit, grid.Columns(1).Value, grid.Columns(1).Minimum, grid.Columns(1).Maximum, grid.Rows(0).Unit, grid.AutoColumns.Unit, grid.AutoRows.Unit, grid.Columns(0).Unit, grid.Flow, grid.Dense, grid.HorizontalAlign, grid.VerticalAlign, read.Column, read.Row, read.ColumnSpan, read.RowSpan, read.HorizontalAlign, read.VerticalAlign,
                Grid.Placement.Clear(child), Grid.Placement.Has(child), New GridPlacement(5).Column, String.Join(",", GridTrack.Repeat(2, GridTrack.Fixed(1), GridTrack.Fixed(2)).Select(Function(t) t.Value)), New Grid(New List(Of GridTrack) From {GridTrack.Fixed(1)}, {GridTrack.Fixed(2)}).Rows(0).Value)
        End Function),
        ("overlay-and-dock-by-setter", Function()
            Dim layer = New Overlay With {.HorizontalAlign = LayoutAlign.End, .VerticalAlign = LayoutAlign.Center}
            Dim placed = Overlay.Placement.Get(Overlay.Placement.Set(New Container(), New OverlayPlacement With {.HorizontalAlign = LayoutAlign.Start, .VerticalAlign = LayoutAlign.End, .IgnoreSize = True}))
            Dim sides = New Dock With {.LastChildFill = True}
            Return Join(layer.HorizontalAlign, layer.VerticalAlign, placed.HorizontalAlign, placed.VerticalAlign, placed.IgnoreSize, sides.LastChildFill, Dock.Edge.Get(Dock.End(New Container())), Dock.Edge.Get(Dock.Place(New Container(), DockEdge.Bottom)), Dock.Edge.Get(New Container()))
        End Function),
        ("focus-by-setter", Function()
            Dim a, b As New ElementHandle()
            Dim navigation = New FocusNavigation With {.Directional = True, .Up = a, .Down = b, .Left = a, .Right = b}
            Dim options = New FocusScopeOptions With {.Modal = True, .RestoreFocus = False, .InitialFocus = b}
            Dim host = Show(Function() New Column(New Button With {.Handle = a}, New Button With {.Handle = b, .FocusNavigation = navigation}))
            Dim scope = b.FocusScope(options)
            Using scope
                host.RenderFrame()
                If Not scope.IsActive Then Return "not active"
            End Using
            Return Join(navigation.Directional, navigation.Up Is a, navigation.Down Is b, navigation.Left Is a, navigation.Right Is b, options.Modal, options.RestoreFocus, options.InitialFocus Is b, scope.IsActive)
        End Function),
        ("menus-and-messages-by-setter", Function()
            Dim menu = New MenuItem With {.Id = "a", .Text = "b", .Enabled = False, .Checked = True, .Shortcut = New MenuShortcut With {.Key = "K", .Modifiers = KeyModifiers.Ctrl}, .Items = {MenuItem.CreateSeparator(), New MenuItem With {.Separator = True}}}
            Dim button = New MessageBoxButton With {.Id = 1, .Text = "Yes", .Default = True, .Cancel = True}
            Return Join(menu.Id, menu.Text, menu.Enabled, menu.Checked, menu.Shortcut?.Key, menu.Shortcut?.Modifiers.HasCtrl, menu.Items.Count, menu.Items(1).Separator, button.Id, button.Text, button.Default, button.Cancel, New MenuShortcut("Q", KeyModifiers.Alt).Modifiers.HasAlt, MenuItem.Submenu("s", "t", menu).Items(0).Id)
        End Function),
        ("drawing-from-lists", Function() Colors(Function() New Shape(
            Sub(p, size)
                p.FillRects({New ElementRect(0, 0, 10, 10), New ElementRect(20, 0, 10, 10)}, Red)
                p.FillCircles({New Point(5, 30), New Point(25, 30)}, 5, Blue)
                p.Stroke = New Stroke(Red, 4)
                p.Polyline(New List(Of Point) From {New Point(0, 50), New Point(40, 50), New Point(40, 90)})
                p.Stroke = New Stroke(Blue, 4)
                p.LineSmooth(New List(Of Point) From {New Point(60, 10), New Point(60, 50), New Point(60, 90)})
                p.Stroke = Nothing
                p.Fill = Blue
                p.MoveTo(New Point(70, 70))
                p.LineTo(New Point(100, 70))
                p.LineTo(New Point(70, 100))
                p.ClosePath()
            End Sub) With {.Width = 100, .Height = 100}, 5, 5, 15, 5, 25, 5, 5, 30, 15, 30, 20, 50, 40, 80, 60, 30, 75, 75, 98, 98)),
        ("painter-values", Function()
            Dim log = ""
            Show(Function() New Shape(
                Sub(p, size)
                    p.Fill = Red
                    p.Stroke = New Stroke(Blue, 3)
                    p.Opacity = 0.5
                    p.FillRule = FillRule.EvenOdd
                    log = Join(p.Fill = New Paint(Red), p.Stroke?.Width, p.Stroke?.Paint = New Paint(Blue), p.Opacity, p.FillRule, N(p.MeasureText("text", New Style With {.FontFamily = "Test", .FontSize = 20}).Height))
                    Dim scope = p.Transform(Transform.Rotation(5))
                    scope.Dispose()
                    p.Text("t", New ElementRect(0, 0, 50, 50))
                End Sub) With {.Width = 50, .Height = 50}).Capture()
            Return log
        End Function),
        ("shader-data-from-bytes", Function()
            Dim shader = New Shader("Internal.backdrop_blur", GetType(Container).Assembly)
            Return Join(shader.SetData(0, New Byte() {1, 2, 3, 4}), shader.GetData(0)?.ByteLength, shader.SetData(0, CType(Nothing, ShaderData)), shader.GetData(0) Is Nothing, ErrorOf(Sub() Shader.FromFile("missing.shader")))
        End Function),
        ("changing-picture-values", Function()
            Dim picture = New DynamicImageSource(Fill(Red, 3, 2), True)
            Dim before = Join(picture.Width, picture.Height, picture.HasImage, picture.IsDisposed)
            picture.Dispose()
            Return Join(before, picture.IsDisposed, picture.Publish(1, 1, New Byte(3) {}))
        End Function),
        ("editor-by-setter", Function()
            Dim document = New TextDocument("abc")
            Dim editor = New TextEditorController(document)
            Dim sent = 0
            Dim view = New TextEditor With {.Controller = editor, .OnSubmit = Sub() sent += 1, .InputOptions = New TextInputOptions With {.Purpose = InputPurpose.Search, .EnterAction = EnterAction.Go, .AutofillHints = {"name"}}}
            Dim values = Join(view.Controller Is editor, view.InputOptions?.Purpose, view.InputOptions?.EnterAction, view.InputOptions?.AutofillHints(0))
            Dim host = Show(Function() New TextEditor With {.Controller = editor, .OnSubmit = Sub() sent += 1, .AutoFocus = True, .Width = 100, .Height = 50})
            host.RenderFrame()
            editor.Execute(New TextCommand(TextCommandKind.Submit))
            Dim log = ""
            For Each request In {New TextCommand(TextCommandKind.BeginComposition), New TextCommand(TextCommandKind.UpdateComposition, "xy"), New TextCommand(TextCommandKind.CommitComposition, "z"), New TextCommand(TextCommandKind.BeginComposition), New TextCommand(TextCommandKind.UpdateComposition, "q"), New TextCommand(TextCommandKind.CancelComposition)}
                log &= $"{editor.Execute(request)}:{document.GetText()}:{editor.Composition?.Text} "
            Next
            Return Join(values, sent, $"{log}{editor.ScrollTargetX}")
        End Function),
        ("drag-with-transfer-data", Function()
            Dim transfer = New TransferData({New TransferRepresentation("text/plain", Encoding.UTF8.GetBytes("hi"))}, {})
            Dim data = New DragData("x", DragEffect.Copy) With {.Transfer = transfer}
            Dim query As Func(Of DragEvent, DragEffect) = Function(e) DragEffect.Copy
            Dim changed As Action(Of DragEvent) = Sub(e) Return
            Dim target = New DropTarget(query, changed, True) With {.AcceptFiles = True, .Formats = {"text/plain", "image/png"}}
            Dim create As Func(Of DragStartEvent, DragData) = Function(e) data
            Dim finish As Action(Of DragEndEvent) = Sub(e) Return
            Dim source = New DragSource(create, finish)
            Return Join(data.Transfer Is transfer, data.OfferedFormats.Count, target.Query = query, target.Changed = changed, target.StopAncestorRouting, target.AcceptFiles, target.Formats.Count, source.Create = create, source.End = finish)
        End Function),
        ("navigation-values", Function()
            Dim can As Func(Of Boolean) = Function() True
            Dim go As Action = Sub() Return
            Dim progress As Action(Of BackGestureProgress) = Sub(e) Return
            Dim handler = New NavigationHandler(can, go, can, go) With {.OnBackProgress = progress, .OnBackCancelled = go}
            Return Join(handler.CanGoBack = can, handler.OnBack = go, handler.CanGoForward = can, handler.OnForward = go, handler.OnBackProgress = progress, handler.OnBackCancelled = go)
        End Function),
        ("composition-callbacks-by-setter", Function()
            Dim input As Action(Of String) = Sub(value) Return
            Dim composition As Action(Of TextCompositionEvent) = Sub(e) Return
            Dim cancel As Action = Sub() Return
            Dim candidates As Action(Of TextCandidateEvent) = Sub(e) Return
            Dim ime = New TextIme With {.OnInput = input, .OnComposition = composition, .OnCompositionCancel = cancel, .OnCandidates = candidates}
            Dim box = New Container With {.Ime = ime}
            Return Join(ime.OnInput = input, ime.OnComposition = composition, ime.OnCompositionCancel = cancel, ime.OnCandidates = candidates, box.Ime Is ime)
        End Function),
        ("system-colors-and-contrast", Function()
            Dim host = Show(Function() New Container())
            host.UpdatePreferences(New PlatformPreferences With {.Theme = SystemTheme.Light, .HighContrast = True, .EventSoundsEnabled = False, .AccentColor = Red, .AccentLight1 = Blue, .AccentLight2 = Blue, .AccentLight3 = Blue, .AccentDark1 = Red, .AccentDark2 = Red, .AccentDark3 = Red})
            host.RenderFrame()
            Dim current = host.Preferences
            Return Join(current.Theme, current.HighContrast, current.EventSoundsEnabled, current.AccentColor = Red, current.AccentLight1 = current.AccentLight3, current.AccentLight2 = Blue, current.AccentDark1 = current.AccentDark3, current.AccentDark2 = Red)
        End Function),
        ("click-a-node", Function()
            Dim log = ""
            Dim host = Show(Function() New Row(New Button(Sub() log &= "a") With {.AccessibilityName = "a", .Width = 50, .Height = 50}, New Button(Sub() log &= "b") With {.AccessibilityName = "b", .Width = 50, .Height = 50}))
            Dim node = host.Find(AccessibilityRole.Button, "b")
            host.Click(node)
            Dim hit = AccessibilityHost.HitTest(host.Window, 25, 25).Value
            host.RenderFrame()
            Return Join(log, AccessibilityHost.PerformAction(host.Window, hit, New AccessibilityActionRequest(AccessibilityAction.Activate)), log, node.Id.Value > 0, New AccessibilityId(5).Value)
        End Function),
        ("text-area-of-an-own-editor", Function()
            Dim box = New ElementHandle()
            Dim host = Show(Function() New Container With {.Handle = box, .Focusable = True, .AutoFocus = True, .Width = 100, .Height = 50, .Ime = New TextIme(Sub(value) Return)})
            host.RenderFrame()
            Return Join(box.SetTextInputArea(New ElementRect(10, 5, 2, 20)), New ElementHandle().SetTextInputArea(New ElementRect(1, 1, 1, 1)), ErrorOf(Sub() box.SetTextInputArea(New ElementRect(Double.NaN, 0, 1, 1))))
        End Function),
        ("speeds-can-be-added", Function()
            Dim sum = MotionVelocity.Components(1, 2) + MotionVelocity.Components(3, 4)
            Return Join(sum.Count, sum(0), sum(1), MotionVelocity.Uniform(1).Add(MotionVelocity.Uniform(2)).Value)
        End Function),
        ("keys-of-a-theme-and-a-layout", Function()
            Dim plain = New ThemeKey(Of Integer)()
            Dim given = New ThemeKey(Of Integer)(4)
            Dim named = New ThemeKey(Of Integer)("size", 5)
            Dim theme = New Theme With {.BasedOn = New Theme().With(given, 7)}
            Dim key = New LayoutKey(Of String)()
            Dim child = key.Set(New Container(), "x")
            Return Join(ErrorOf(Sub() plain.Default.ToString()), given.Default, named.Name, named.Default, theme.Get(given), theme.Get(plain, 9), theme.Has(plain), theme.BasedOn IsNot Nothing, ErrorOf(Sub() key.Default.ToString()), key.Get(child), key.Has(child))
        End Function),
        ("errors-carry-their-cause", Function()
            Dim cause = New Exception("a")
            Return Join(New SvgParseException("b", cause).InnerException Is cause, New SvgParseException("b").Message, New GraphicsUnavailableException("c", cause).InnerException Is cause, New GraphicsUnavailableException("c").Message)
        End Function)
    }
End Module
