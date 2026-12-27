// The other ways to write a value: each constructor, setter, conversion and list.
module Ways

open System
open System.Collections.Generic
open System.Numerics
open System.Text
open System.Threading.Tasks
open Goo
open Goo.Embedding
open type Kit

let red, blue = Color.Rgb(255, 0, 0), Color.Rgb(0, 0, 255)

let look (color: Color) = $"{color.R},{color.G},{color.B},{color.A}"

let lookAt (gradient: Gradient) =
    let list (stops: GradientStop seq) = String.Join(";", [ for stop in stops -> $"{N stop.Offset}={stop.Color.R}" ])
    match gradient with
    | :? LinearGradient as g -> $"{g.Angle}:{list g.Stops}"
    | :? RadialGradient as g -> $"{g.CenterX}:{g.CenterY}:{g.Radius}:{list g.Stops}"
    | _ -> ""

// Every value reads back until it is removed.
let keeps (element: 'T) (remove: 'T -> unit) (read: 'T -> obj list) =
    let set = String.Join(" ", read element)
    remove element
    Join(set, read element |> List.forall (fun value -> isNull value || value.Equals false))

// Whether the picture is between the first and the last one half a second after the property changes.
let moves (name: TransitionProperty) (build: bool -> Element) =
    let after frames =
        let changed = ref false
        let page = Page(fun () ->
            let element = build changed.Value
            element.TransitionDuration <- TimeSpan.FromSeconds 1L
            element.TransitionEasing <- Easing.Linear
            element.TransitionProperties <- [| name |]
            Container(element, BackgroundColor = Color.White, AlignItems = AlignItems.Start))
        let host = ShowCell(page, 80, 80)
        if frames > 0 then
            changed.Value <- true
            page.Redraw()
            Frames(host, frames)
        host.Capture().Pixels
    let first, half, last = after 0, after 30, after 70
    if first = last then "same"
    elif half = first then "late"
    elif half = last then "at-once"
    else "moves"

// The names of the properties grouped by what they do.
let groups (properties: (TransitionProperty * (bool -> Element)) list) =
    let group (result, members) = $"{result}: " + String.concat "," [ for name, _ in members -> $"{name}" ]
    properties |> List.groupBy (fun (name, build) -> moves name build) |> List.map group |> String.concat " "

let square (set: bool -> Container -> unit) on : Element =
    let dot () = Container(Width = 10, Height = 10, BackgroundColor = blue)
    let box = Container(dot (), dot (), Width = 40, Height = 40, BackgroundColor = red)
    set on box
    box

let letters (set: bool -> Text -> unit) on : Element =
    let text = Text("abc", FontFamily = "Test", FontSize = 20, Color = red)
    set on text
    text

let drawn (set: bool -> Shape -> unit) on : Element =
    let shape = Shape(VectorPath.Rect(), Width = 60, Height = 60, Stroke = Stroke(blue, 5))
    set on shape
    shape

let cases : (string * (unit -> string)) list = [
    "sizes-and-spaces-change-over-time", fun () ->
        let placed (set: bool -> Container -> unit) =
            square (fun on box ->
                box.Position <- PositionType.Absolute
                set on box)
        groups [
            TransitionProperty.Width, square (fun on box -> box.Width <- if on then 60 else 30)
            TransitionProperty.Height, square (fun on box -> box.Height <- if on then 60 else 30)
            TransitionProperty.MinWidth, square (fun on box -> box.MinWidth <- if on then 70 else 50)
            TransitionProperty.MinHeight, square (fun on box -> box.MinHeight <- if on then 70 else 50)
            TransitionProperty.MaxWidth, square (fun on box -> box.MaxWidth <- if on then 10 else 30)
            TransitionProperty.MaxHeight, square (fun on box -> box.MaxHeight <- if on then 10 else 30)
            TransitionProperty.AspectRatio, square (fun on box ->
                box.Height <- Nullable()
                box.AspectRatio <- if on then 1 else 2)
            TransitionProperty.Padding, square (fun on box -> box.Padding <- if on then 10 else 0)
            TransitionProperty.PaddingLeft, square (fun on box -> box.Padding <- Edges(Left = if on then 10 else 0))
            TransitionProperty.PaddingTop, square (fun on box -> box.Padding <- Edges(Top = if on then 10 else 0))
            TransitionProperty.PaddingRight, square (fun on box ->
                box.AlignItems <- AlignItems.End
                box.Padding <- Edges(Right = if on then 10 else 0))
            TransitionProperty.PaddingBottom, square (fun on box ->
                box.JustifyContent <- JustifyContent.End
                box.Padding <- Edges(Bottom = if on then 10 else 0))
            TransitionProperty.Margin, square (fun on box -> box.Margin <- if on then 10 else 0)
            TransitionProperty.MarginLeft, square (fun on box -> box.Margin <- Edges(Left = if on then 10 else 0))
            TransitionProperty.MarginTop, square (fun on box -> box.Margin <- Edges(Top = if on then 10 else 0))
            TransitionProperty.MarginRight, square (fun on box ->
                box.AlignSelf <- AlignSelf.End
                box.Margin <- Edges(Right = if on then 10 else 0))
            TransitionProperty.MarginBottom, placed (fun on box ->
                box.Bottom <- 0
                box.Margin <- Edges(Bottom = if on then 10 else 0))
            TransitionProperty.Gap, square (fun on box -> box.Gap <- if on then 20 else 0)
            TransitionProperty.RowGap, square (fun on box -> box.RowGap <- if on then 20 else 0)
            TransitionProperty.ColumnGap, square (fun on box ->
                box.FlexDirection <- FlexDirection.Row
                box.ColumnGap <- if on then 20 else 0)
            TransitionProperty.FlexBasis, square (fun on box ->
                box.FlexShrink <- 0
                box.FlexBasis <- if on then 60 else 30)
            TransitionProperty.Left, placed (fun on box -> box.Left <- if on then 20 else 0)
            TransitionProperty.Top, placed (fun on box -> box.Top <- if on then 20 else 0)
            TransitionProperty.Right, placed (fun on box -> box.Right <- if on then 20 else 0)
            TransitionProperty.Bottom, placed (fun on box -> box.Bottom <- if on then 20 else 0)
        ]
    "paint-changes-over-time", fun () ->
        let color on = if on then blue else red
        let bordered (width: bool -> Edges) =
            square (fun on box ->
                box.BorderColor <- blue
                box.BorderWidth <- width on)
        let colored (color: bool -> Edges<Color>) =
            square (fun on box ->
                box.BorderWidth <- 5
                box.BorderColor <- color on)
        groups [
            TransitionProperty.BackgroundColor, square (fun on box -> box.BackgroundColor <- color on)
            TransitionProperty.BackgroundGradient, square (fun on box -> box.BackgroundGradient <- LinearGradient(color on, red))
            TransitionProperty.BorderRadius, square (fun on box -> box.BorderRadius <- if on then 20 else 0)
            TransitionProperty.BorderTopLeftRadius, square (fun on box ->
                box.Padding <- 20
                box.BorderTopLeftRadius <- if on then 20 else 0)
            TransitionProperty.BorderTopRightRadius, square (fun on box -> box.BorderTopRightRadius <- if on then 20 else 0)
            TransitionProperty.BorderBottomLeftRadius, square (fun on box -> box.BorderBottomLeftRadius <- if on then 20 else 0)
            TransitionProperty.BorderBottomRightRadius, square (fun on box -> box.BorderBottomRightRadius <- if on then 20 else 0)
            TransitionProperty.BorderWidth, bordered (fun on -> Edges(if on then 10.0 else 0.0))
            TransitionProperty.BorderLeftWidth, bordered (fun on -> Edges(Left = if on then 10 else 0))
            TransitionProperty.BorderTopWidth, bordered (fun on -> Edges(Top = if on then 10 else 0))
            TransitionProperty.BorderRightWidth, bordered (fun on -> Edges(Right = if on then 10 else 0))
            TransitionProperty.BorderBottomWidth, bordered (fun on -> Edges(Bottom = if on then 10 else 0))
            TransitionProperty.BorderColor, colored (fun on -> Edges<Color>(color on))
            TransitionProperty.BorderLeftColor, colored (fun on -> Edges<Color>(Left = color on))
            TransitionProperty.BorderTopColor, colored (fun on -> Edges<Color>(Top = color on))
            TransitionProperty.BorderRightColor, colored (fun on -> Edges<Color>(Right = color on))
            TransitionProperty.BorderBottomColor, colored (fun on -> Edges<Color>(Bottom = color on))
            TransitionProperty.Opacity, square (fun on box -> box.Opacity <- if on then 0 else 1)
            TransitionProperty.BoxShadow, square (fun on box -> box.BoxShadows <- [| BoxShadow((if on then 20 else 0), 0, 2, blue) |])
            TransitionProperty.Transform, square (fun on box -> box.Transform <- Transform.Rotation(if on then 90 else 0))
            TransitionProperty.OutlineWidth, square (fun on box ->
                box.OutlineColor <- blue
                box.OutlineWidth <- if on then 10 else 0)
            TransitionProperty.OutlineColor, square (fun on box ->
                box.OutlineWidth <- 5
                box.OutlineColor <- color on)
            TransitionProperty.OutlineOffset, square (fun on box ->
                box.OutlineWidth <- 5
                box.OutlineColor <- blue
                box.OutlineOffset <- if on then 10 else 0)
        ]
    "text-changes-over-time", fun () ->
        let color on = if on then blue else red
        groups [
            TransitionProperty.Color, letters (fun on text -> text.Color <- color on)
            TransitionProperty.FontSize, letters (fun on text -> text.FontSize <- if on then 40 else 20)
            TransitionProperty.LetterSpacing, letters (fun on text -> text.LetterSpacing <- if on then 10 else 0)
            TransitionProperty.LineHeight, letters (fun on text -> text.LineHeight <- if on then 3 else 1)
            TransitionProperty.TextStrokeWidth, letters (fun on text ->
                text.TextStrokeColor <- blue
                text.TextStrokeWidth <- if on then 4 else 0)
            TransitionProperty.TextStrokeColor, letters (fun on text ->
                text.TextStrokeWidth <- 4
                text.TextStrokeColor <- color on)
            TransitionProperty.TextShadow, letters (fun on text -> text.TextShadows <- [| TextShadow((if on then 20 else 0), 0, 0, blue) |])
        ]
    "strokes-of-shapes-change-over-time", fun () ->
        groups [
            TransitionProperty.StrokeStart, drawn (fun on shape -> shape.StrokeStart <- if on then 1 else 0)
            TransitionProperty.StrokeEnd, drawn (fun on shape -> shape.StrokeEnd <- if on then 0 else 1)
            TransitionProperty.ShapeCornerRadius, drawn (fun on shape ->
                shape.Fill <- red
                shape.CornerRadius <- if on then 20 else 0)
            TransitionProperty.DashOffset, drawn (fun on shape -> shape.Stroke <- Stroke(blue, 5, dashes = [| 8.0; 8.0 |], dashOffset = if on then 8 else 0))
            TransitionProperty.DashIntervals, drawn (fun on shape -> shape.Stroke <- Stroke(blue, 5, dashes = if on then [| 20.0; 20.0 |] else [| 8.0; 8.0 |]))
            TransitionProperty.BorderColor, drawn (fun on shape -> shape.Stroke <- Stroke((if on then blue else red), 5))
            TransitionProperty.BorderWidth, drawn (fun on shape -> shape.Stroke <- Stroke(blue, if on then 15 else 5))
        ]
    "shape-has-no-background-or-border", fun () ->
        Join(Error(fun () -> Shape(BackgroundColor = red)), Error(fun () -> Shape(BackgroundGradient = LinearGradient(red, blue))), Error(fun () -> Shape(BackgroundImageSource = Fill red)),
            Error(fun () -> Shape(BorderWidth = 1)), Error(fun () -> Shape(BorderColor = red)), Error(fun () -> Shape(BorderStyle = BorderStyle.Dashed)), Error(fun () -> Shape(BorderRadius = 5)))
    "color-conversions", fun () ->
        let system: Drawing.Color = Color.op_Implicit (Color.Rgba(1, 2, 3, 4))
        let back: Color = Color.op_Implicit system
        let r, g, b, a = back.Deconstruct()
        let vector: Vector4 = Color.op_Explicit red
        let color: Color = Color.op_Explicit (Vector4(1f, 0f, 0.5f, 1f))
        Join(system.A, look back, int r + int g + int b + int a, look (Color(9uy, 8uy, 7uy, 6uy)), look (Color(1uy, 2uy, 3uy)), look (Color(1uy, 2uy, 3uy, 4uy)), look color, vector.X, look (Color.Hex(0x102030u, 0.5)),
            look (Color.Hex 0x102030), look (Color.FromRgba32 0x01020304u), look (Color.FromArgb32 0x01020304u), look (Color.FromRgba32 0x01020304), look (Color.FromArgb32 0x01020304))
    "text-in-parts", fun () ->
        let text = "x #102030 12px"
        let isColor, _ = Color.TryParse(text.AsSpan(0, 1))
        let isLength, _ = Length.TryParse(text.AsSpan(0, 3))
        Join(look (Color.Parse(text.AsSpan(2, 7))), isColor, Length.Parse(text.AsSpan 10), isLength)
    "edges-from-lengths", fun () ->
        let all (e: Edges) = $"{e.Top}/{e.Right}/{e.Bottom}/{e.Left}"
        let one, two, three, four = Length.Px 1, Length.Percent 2, Length.Em 3, Length.Px 4
        let number, whole, length = Style(Padding = 2.5), Style(Padding = 3), Style(Padding = two)
        let set = Edges(Top = one, Right = two, Bottom = three, Left = four)
        let top, right, bottom, left = set.Deconstruct()
        Join(all (Edges two), all (Edges(one, two)), all (Edges(one, two, three)), all (Edges(one, two, three, four)), all (Edges.Horizontal two), all (Edges.Vertical two), all (Edges.Horizontal 5.0),
            all number.Padding.Value, all whole.Padding.Value, all length.Padding.Value, all set, Join(top, right, bottom, left))
    "edges-of-colors-from-parts", fun () ->
        let name (color: Color) = if color.R > 0uy then "red" elif color.B > 0uy then "blue" else "none"
        let all (e: Edges<Color>) = String.Join("/", List.map name [ e.Top; e.Right; e.Bottom; e.Left ])
        let set = Edges<Color>(Top = red, Right = blue, Bottom = red, Left = blue)
        let top, right, bottom, left = set.Deconstruct()
        Join(all (Edges<Color>(red, blue)), all (Edges<Color>(red, blue, red)), all (Edges<Color>(red, red, blue, blue)), all (Edges<Color>.Horizontal red), all (Edges<Color>.Vertical blue), all set, (top = bottom), (right = left))
    "gradients-from-lists", fun () ->
        let stops = [| GradientStop(0, red); GradientStop(0.25, blue); GradientStop(Offset = 1, Color = red) |]
        let colors = [| red; blue; red |]
        Join(lookAt (LinearGradient(red, blue)), lookAt (LinearGradient colors), lookAt (LinearGradient(45.0, colors)), lookAt (LinearGradient stops), lookAt (LinearGradient(45.0, stops)), lookAt (LinearGradient(45, Seq.take 2 stops)),
            lookAt (RadialGradient colors), lookAt (RadialGradient stops), lookAt (RadialGradient(0.1, 0.2, 0.3, colors)), lookAt (RadialGradient(0.1, 0.2, 0.3, stops)), lookAt (RadialGradient(0.1, 0.2, 0.3, Seq.take 2 stops)),
            (Paint(LinearGradient(red, blue)) = Paint red))
    "buttons-from-parts", fun () ->
        let clicks = List<string>()
        let click text () = clicks.Add text
        let later text () =
            clicks.Add text
            Task.CompletedTask
        let children: Blob[] = [| Text "a"; Text "b" |]
        let host = Show(fun () ->
            Column(
                Button(click "1", Height = 20),
                Button(click "2", Text "a", Height = 20),
                Button(later "3", Height = 20),
                Button(later "4", Text "a", Text "b", Height = 20),
                Button(Text "c", Height = 20, OnClick = click "5")))
        for y in 10..20..90 do Click(host, 50, y)
        Join(String.Join("", clicks), Button(click "", children).Children.Count, Button(children).Children.Count, Button(null: Action).Children.Count, Button(later "", children).Children.Count)
    "button-is-a-box", fun () ->
        let boxes = Array.init 4 (fun _ -> ElementHandle())
        let places =
            Boxes boxes (fun () ->
                Column(
                    Button(
                        Container(Handle = boxes[0], Width = 10, Height = 10),
                        Container(Handle = boxes[1], Width = 10, Height = 10),
                        Width = 100,
                        Height = 20,
                        ColumnGap = 7,
                        JustifyContent = JustifyContent.Start,
                        AlignItems = AlignItems.Start),
                    Button(Container(Handle = boxes[2], Height = 10), Container(Handle = boxes[3], Height = 10), Width = 100, Height = 20, Layout = Grid(GridTrack.Fixed 30, GridTrack.Fixed 40))))
        let bar = Scrollbar()
        let button = Button(Gap = 1, RowGap = 2, ColumnGap = 3, MaximizesWindow = true, Scrollbar = bar, ScrollbarX = bar, ScrollbarY = bar, Layout = Overlay.Default)
        let remove (b: Button) =
            b.Gap <- Nullable()
            b.RowGap <- Nullable()
            b.ColumnGap <- Nullable()
            b.MaximizesWindow <- false
            b.Scrollbar <- null
            b.ScrollbarX <- null
            b.ScrollbarY <- null
            b.Layout <- null
        Join(places, keeps button remove (fun b -> [ b.Gap; b.RowGap; b.ColumnGap; b.MaximizesWindow; b.Scrollbar = bar; b.ScrollbarX = bar; b.ScrollbarY = bar; b.Layout :? Overlay ]))
    "column-and-row-are-boxes", fun () ->
        let bar = Scrollbar()
        let scope = FocusScopeOptions true
        let column =
            Column(Gap = 1, RowGap = 2, ColumnGap = 3, DragsWindow = true, HitTestSelf = true, FocusScope = scope, FlexWrap = FlexWrap.Wrap, JustifyContent = JustifyContent.End, AlignItems = AlignItems.End,
                AlignContent = AlignContent.End, Scrollbar = bar, ScrollbarX = bar, ScrollbarY = bar, Layout = Dock.Default)
        let removeColumn (c: Column) =
            c.Gap <- Nullable()
            c.RowGap <- Nullable()
            c.ColumnGap <- Nullable()
            c.DragsWindow <- false
            c.HitTestSelf <- false
            c.FocusScope <- Nullable()
            c.FlexWrap <- Nullable()
            c.JustifyContent <- Nullable()
            c.AlignItems <- Nullable()
            c.AlignContent <- Nullable()
            c.Scrollbar <- null
            c.ScrollbarX <- null
            c.ScrollbarY <- null
            c.Layout <- null
        let readColumn (c: Column) : obj list =
            [ c.Gap; c.RowGap; c.ColumnGap; c.DragsWindow; c.HitTestSelf; c.FocusScope = Nullable scope; c.FlexWrap; c.JustifyContent; c.AlignItems; c.AlignContent; c.Scrollbar = bar; c.ScrollbarX = bar; c.ScrollbarY = bar
              c.Layout :? Dock ]
        let row =
            Row(Gap = 1, RowGap = 2, ColumnGap = 3, DragsWindow = true, HitTestSelf = true, FocusScope = scope, FlexWrap = FlexWrap.Wrap, JustifyContent = JustifyContent.End, AlignItems = AlignItems.End,
                AlignContent = AlignContent.End, Scrollbar = bar, ScrollbarX = bar, ScrollbarY = bar, Layout = Dock.Default)
        let removeRow (r: Row) =
            r.Gap <- Nullable()
            r.RowGap <- Nullable()
            r.ColumnGap <- Nullable()
            r.DragsWindow <- false
            r.HitTestSelf <- false
            r.FocusScope <- Nullable()
            r.FlexWrap <- Nullable()
            r.JustifyContent <- Nullable()
            r.AlignItems <- Nullable()
            r.AlignContent <- Nullable()
            r.Scrollbar <- null
            r.ScrollbarX <- null
            r.ScrollbarY <- null
            r.Layout <- null
        let readRow (r: Row) : obj list =
            [ r.Gap; r.RowGap; r.ColumnGap; r.DragsWindow; r.HitTestSelf; r.FocusScope = Nullable scope; r.FlexWrap; r.JustifyContent; r.AlignItems; r.AlignContent; r.Scrollbar = bar; r.ScrollbarX = bar; r.ScrollbarY = bar
              r.Layout :? Dock ]
        Join(keeps column removeColumn readColumn, keeps row removeRow readRow)
    "container-and-portal-are-boxes", fun () ->
        let bar = Scrollbar()
        let scope = FocusScopeOptions true
        let anchor = ElementHandle()
        let area = ElementRect(1, 2, 3, 4)
        let container = Container(DragsWindow = true, HitTestSelf = true, FocusScope = scope, Scrollbar = bar, ScrollbarX = bar, ScrollbarY = bar, Layout = Dock.Default)
        let removeContainer (c: Container) =
            c.DragsWindow <- false
            c.HitTestSelf <- false
            c.FocusScope <- Nullable()
            c.Scrollbar <- null
            c.ScrollbarX <- null
            c.ScrollbarY <- null
            c.Layout <- null
        let readContainer (c: Container) : obj list =
            [ c.DragsWindow; c.HitTestSelf; c.FocusScope = Nullable scope; c.Scrollbar = bar; c.ScrollbarX = bar; c.ScrollbarY = bar; c.Layout :? Dock ]
        let portal =
            Portal(Gap = 1, RowGap = 2, ColumnGap = 3, HitTestSelf = true, FlexDirection = FlexDirection.Row, FlexWrap = FlexWrap.Wrap, JustifyContent = JustifyContent.End, AlignItems = AlignItems.End,
                AlignContent = AlignContent.End, Scrollbar = bar, ScrollbarX = bar, ScrollbarY = bar, Layout = Dock.Default, Scrim = red, Anchor = anchor, AnchorRect = area, CollisionBounds = area,
                HideWhenAnchorClipped = true, FocusScope = scope)
        let removePortal (p: Portal) =
            p.Gap <- Nullable()
            p.RowGap <- Nullable()
            p.ColumnGap <- Nullable()
            p.HitTestSelf <- false
            p.HideWhenAnchorClipped <- false
            p.FlexDirection <- Nullable()
            p.FlexWrap <- Nullable()
            p.JustifyContent <- Nullable()
            p.AlignItems <- Nullable()
            p.AlignContent <- Nullable()
            p.Scrollbar <- null
            p.ScrollbarX <- null
            p.ScrollbarY <- null
            p.Layout <- null
            p.Scrim <- Nullable()
            p.Anchor <- null
            p.AnchorRect <- Nullable()
            p.CollisionBounds <- Nullable()
            p.FocusScope <- Nullable()
        let part (area: Nullable<ElementRect>) (read: ElementRect -> float) = if area.HasValue then Nullable(read area.Value) else Nullable()
        let readPortal (p: Portal) : obj list =
            [ p.Gap; p.RowGap; p.ColumnGap; p.HitTestSelf; p.HideWhenAnchorClipped; p.FlexDirection; p.FlexWrap; p.JustifyContent; p.AlignItems; p.AlignContent; p.Scrollbar = bar; p.ScrollbarX = bar; p.ScrollbarY = bar
              p.Layout :? Dock; p.Scrim = Nullable red; p.Anchor = anchor; part p.AnchorRect _.Width; part p.CollisionBounds _.Height
              p.FocusScope = Nullable scope ]
        Join(keeps container removeContainer readContainer, keeps portal removePortal readPortal)
    "children-from-a-list", fun () ->
        let list: Blob[] = [| Text "a"; Text "b" |]
        let names (children: IList<Blob>) = String.Join("", [ for child in children -> (child :?> Text).Content ])
        let column = Column(Children = list)
        column.Children <- [| Text "c" |]
        let added = Column()
        added.Add(Text "d")
        added.Add(Text "e")
        Join(names column.Children, names (Row(Children = list).Children), names (Container(Children = list).Children), names (Button(Children = list).Children), names (Portal(Children = list).Children), names added.Children)
    "children-from-an-array-of-texts", fun () ->
        let texts = box [| Text "a"; Text "b" |] :?> Blob[]
        Join(Column(texts).Children.Count, Row(texts).Children.Count, Container(texts).Children.Count, Button(texts).Children.Count, Portal(texts).Children.Count)
    "children-from-an-array-of-texts", fun () ->
        let texts = box [| Text "a"; Text "b" |] :?> Blob[]
        Join(Column(texts).Children.Count, Row(texts).Children.Count, Container(texts).Children.Count, Button(texts).Children.Count, Portal(texts).Children.Count)
    "text-from-spans", fun () ->
        let clicked = List<string>()
        let plain = TextSpan "a"
        let span = TextSpan(Text = "b", Style = Style(FontWeight = 700), OnClick = (fun () -> clicked.Add "b"))
        let later = TextSpan("c", null, fun () ->
            clicked.Add "c"
            Task.CompletedTask)
        span.OnClick.Invoke()
        later.OnClickAsync.Invoke() |> ignore
        let set = Text(Content = "abc", Selectable = true, StyleRanges = [| TextStyleRange(1, 1, Style(Color = red)) |])
        Join(Text(plain, span, later).Content, Text([ plain; span ]).Content, Text(plain, span).StyleRanges.Count, String.Join("", clicked), set.Content, set.Selectable, set.StyleRanges[0].Range.Start, TextSpan(null: string).Text.Length,
            Text(Content = "x").Content)
    "text-models-by-setter", fun () ->
        let range = TextRange(1, 2)
        let start, length = range.Deconstruct()
        let position = TextPosition(Offset = 3, Affinity = TextAffinity.Upstream)
        let selection = TextSelection(Anchor = position, Active = 5)
        let change = TextChange(Range = range, InsertedText = "x")
        let command = TextCommand(Kind = TextCommandKind.Insert, Text = "y", ExtendSelection = true, Position = position)
        let composition = TextComposition(Range = range, Text = "z", SelectionStart = 1, SelectionLength = 0)
        let style = TextStyleRange(Key = "k", Range = range, Style = Style(Width = 1))
        let shadow = TextShadow(OffsetX = 1, OffsetY = 2, Blur = 3, Color = red)
        Join(start, length, selection.Anchor.Offset, selection.Anchor.Affinity, selection.Active.Offset, selection.Active.Affinity, change.InsertedText, change.Range.End, command.Kind, command.Text, command.ExtendSelection,
            command.Position.Value.Offset, composition.Text, composition.SelectionStart, composition.SelectionLength, style.Key, style.Range.Length, style.Style.Width, TextStyleRange("q", 1, 2, Style()).Key,
            TextStyleRange(range, Style(), "r").Key, shadow.OffsetX, shadow.OffsetY, shadow.Blur, (shadow.Color = red), TextCommand.PastePlainText().Kind)
    "values-by-setter", fun () ->
        let rect = ElementRect(X = 1, Y = 2, Width = 3, Height = 4)
        let x, y, width, height = rect.Deconstruct()
        let w, h = LayoutSize(7, 6).Deconstruct()
        let point = Point(X = 8, Y = 9)
        let shadow = BoxShadow(OffsetX = 1, OffsetY = 2, Blur = 3, Spread = 4, Color = red, Inset = true)
        let transform = Transform(TranslateX = 1, TranslateY = Length.Percent 2, Rotate = 3, Scale = 4, ScaleX = 5, ScaleY = 6, SkewX = 7, SkewY = 8)
        let transition = LayoutTransition(Duration = TimeSpan.FromSeconds 1L, Easing = Easing.EaseIn)
        let axis = FontVariation(Tag = "wght", Value = 5f)
        Join(x + y + width + height, w, h, point.X, point.Y, shadow.OffsetX, shadow.OffsetY, shadow.Blur, shadow.Spread, (shadow.Color = red), shadow.Inset, transform.TranslateX, transform.TranslateY, transform.Rotate,
            transform.Scale, transform.ScaleX, transform.ScaleY, transform.SkewX, transform.SkewY, transition.Duration.TotalSeconds, transition.Easing, axis.Tag, axis.Value)
    "grid-by-setter", fun () ->
        let grid =
            Grid(Columns = [| GridTrack.Fixed 10; GridTrack.Fr(2, 3, 4) |], Rows = [| GridTrack.MinContent() |], AutoColumns = GridTrack.MaxContent(), AutoRows = GridTrack.Auto(), Flow = GridFlow.Column, Dense = true,
                HorizontalAlign = LayoutAlign.Center, VerticalAlign = LayoutAlign.End)
        let place = GridPlacement(Column = 1, Row = 2, ColumnSpan = 3, RowSpan = 4, HorizontalAlign = LayoutAlign.Start, VerticalAlign = LayoutAlign.End)
        let child = Grid.Placement.Set(Container(), place)
        let read = Grid.Placement.Get child
        let second = grid.Columns[1]
        Join(grid.Columns.Count, second.Unit, second.Value, second.Minimum, second.Maximum, grid.Rows[0].Unit, grid.AutoColumns.Unit, grid.AutoRows.Unit, grid.Columns[0].Unit, grid.Flow, grid.Dense, grid.HorizontalAlign,
            grid.VerticalAlign, read.Column, read.Row, read.ColumnSpan, read.RowSpan, read.HorizontalAlign, read.VerticalAlign, Grid.Placement.Clear child, Grid.Placement.Has child, GridPlacement(5).Column,
            String.Join(",", [ for track in GridTrack.Repeat(2, GridTrack.Fixed 1, GridTrack.Fixed 2) -> track.Value ]), Grid([ GridTrack.Fixed 1 ], [ GridTrack.Fixed 2 ]).Rows[0].Value)
    "overlay-and-dock-by-setter", fun () ->
        let overlay = Overlay(HorizontalAlign = LayoutAlign.End, VerticalAlign = LayoutAlign.Center)
        let placed = Overlay.Placement.Get(Overlay.Placement.Set(Container(), OverlayPlacement(HorizontalAlign = LayoutAlign.Start, VerticalAlign = LayoutAlign.End, IgnoreSize = true)))
        let dock = Dock(LastChildFill = true)
        Join(overlay.HorizontalAlign, overlay.VerticalAlign, placed.HorizontalAlign, placed.VerticalAlign, placed.IgnoreSize, dock.LastChildFill, Dock.Edge.Get(Dock.End(Container())),
            Dock.Edge.Get(Dock.Place(Container(), DockEdge.Bottom)), Dock.Edge.Get(Container()))
    "focus-by-setter", fun () ->
        let a, b = ElementHandle(), ElementHandle()
        let navigation = FocusNavigation(Directional = true, Up = a, Down = b, Left = a, Right = b)
        let options = FocusScopeOptions(Modal = true, RestoreFocus = false, InitialFocus = b)
        let host = Show(fun () -> Column(Button(Handle = a), Button(Handle = b, FocusNavigation = navigation)))
        let scope = b.FocusScope options
        let active =
            using scope (fun scope ->
                host.RenderFrame()
                scope.IsActive)
        if not active then "not active"
        else
            Join(navigation.Directional, (navigation.Up = a), (navigation.Down = b), (navigation.Left = a), (navigation.Right = b), options.Modal, options.RestoreFocus, (options.InitialFocus = b), scope.IsActive)
    "menus-and-messages-by-setter", fun () ->
        let menu =
            MenuItem(Id = "a", Text = "b", Enabled = false, Checked = true, Shortcut = MenuShortcut(Key = "K", Modifiers = KeyModifiers.Ctrl), Items = [| MenuItem.CreateSeparator(); MenuItem(Separator = true) |])
        let button = MessageBoxButton(Id = 1, Text = "Yes", Default = true, Cancel = true)
        let shortcut = menu.Shortcut.Value
        Join(menu.Id, menu.Text, menu.Enabled, menu.Checked, shortcut.Key, shortcut.Modifiers.HasCtrl, menu.Items.Count, menu.Items[1].Separator, button.Id, button.Text, button.Default, button.Cancel,
            MenuShortcut("Q", KeyModifiers.Alt).Modifiers.HasAlt, MenuItem.Submenu("s", "t", menu).Items[0].Id)
    "drawing-from-lists", fun () ->
        Painting.drawn [ 5, 5; 15, 5; 25, 5; 5, 30; 15, 30; 20, 50; 40, 80; 60, 30; 75, 75; 98, 98 ] (fun p ->
            p.FillRects([| ElementRect(0, 0, 10, 10); ElementRect(20, 0, 10, 10) |], Paint red)
            p.FillCircles([| Point(5, 30); Point(25, 30) |], 5.0, Paint blue)
            p.Stroke <- Stroke(red, 4)
            p.Polyline [ Point(0, 50); Point(40, 50); Point(40, 90) ]
            p.Stroke <- Stroke(blue, 4)
            p.LineSmooth [ Point(60, 10); Point(60, 50); Point(60, 90) ]
            p.Stroke <- Nullable()
            p.Fill <- blue
            p.MoveTo(Point(70, 70))
            p.LineTo(Point(100, 70))
            p.LineTo(Point(70, 100))
            p.ClosePath())
    "painter-values", fun () ->
        let log = ref ""
        let draw (p: Painter) _ =
            p.Fill <- red
            p.Stroke <- Stroke(blue, 3)
            p.Opacity <- 0.5
            p.FillRule <- FillRule.EvenOdd
            let size = p.MeasureText("text", Style(FontFamily = "Test", FontSize = 20))
            log.Value <- Join((p.Fill = Nullable(Paint red)), p.Stroke.Value.Width, (p.Stroke.Value.Paint = Paint blue), p.Opacity, p.FillRule, N size.Height)
            let scope = p.Transform(Transform.Rotation 5)
            scope.Dispose()
            p.Text("t", ElementRect(0, 0, 50, 50))
        Show(fun () -> Shape(draw, Width = 50, Height = 50)).Capture() |> ignore
        log.Value
    "shader-data-from-bytes", fun () ->
        let shader = Shader("Internal.backdrop_blur", typeof<Container>.Assembly)
        Join(shader.SetData(0, [| 1uy; 2uy; 3uy; 4uy |]), (shader.GetData 0).ByteLength, shader.SetData(0, (null: ShaderData)), isNull (shader.GetData 0), Error(fun () -> Shader.FromFile "missing.shader"))
    "changing-picture-values", fun () ->
        let picture = new DynamicImageSource(Fill(red, 3, 2), true)
        let before = Join(picture.Width, picture.Height, picture.HasImage, picture.IsDisposed)
        picture.Dispose()
        Join(before, picture.IsDisposed, picture.Publish(1, 1, Array.zeroCreate<byte> 4))
    "editor-by-setter", fun () ->
        let document = TextDocument "abc"
        let editor = new TextEditorController(document)
        let sent = ref 0
        let submit () = sent.Value <- sent.Value + 1
        let options = TextInputOptions(Purpose = InputPurpose.Search, EnterAction = EnterAction.Go, AutofillHints = [| "name" |])
        let view = TextEditor(Controller = editor, OnSubmit = submit, InputOptions = options)
        let read = view.InputOptions.Value
        let values = Join((view.Controller = editor), read.Purpose, read.EnterAction, read.AutofillHints[0])
        let host = Show(fun () -> TextEditor(Controller = editor, OnSubmit = submit, AutoFocus = true, Width = 100, Height = 50))
        host.RenderFrame()
        editor.Execute(TextCommand TextCommandKind.Submit) |> ignore
        let after (command: TextCommand) =
            let accepted = editor.Execute command
            let composition = if editor.Composition.HasValue then editor.Composition.Value.Text else ""
            $"{accepted}:{document.GetText()}:{composition}"
        let commands =
            [ TextCommand TextCommandKind.BeginComposition
              TextCommand(TextCommandKind.UpdateComposition, "xy")
              TextCommand(TextCommandKind.CommitComposition, "z")
              TextCommand TextCommandKind.BeginComposition
              TextCommand(TextCommandKind.UpdateComposition, "q")
              TextCommand TextCommandKind.CancelComposition ]
        Join(values, sent.Value, String.Join(" ", List.map after commands), editor.ScrollTargetX)
    "drag-with-transfer-data", fun () ->
        let transfer = TransferData([| TransferRepresentation("text/plain", Encoding.UTF8.GetBytes "hi") |], [||])
        let data = DragData("x", DragEffect.Copy, Transfer = transfer)
        let query = Func<DragEvent, DragEffect>(fun _ -> DragEffect.Copy)
        let changed = Action<DragEvent> ignore
        let target = DropTarget(query, changed, true, AcceptFiles = true, Formats = [| "text/plain"; "image/png" |])
        let create = Func<DragStartEvent, DragData>(fun _ -> data)
        let ended = Action<DragEndEvent> ignore
        let source = DragSource(create, ended)
        Join((data.Transfer = transfer), data.OfferedFormats.Count, (target.Query = query), (target.Changed = changed), target.StopAncestorRouting, target.AcceptFiles, target.Formats.Count, (source.Create = create), (source.End = ended))
    "navigation-values", fun () ->
        let can = Func<bool>(fun () -> true)
        let go = Action ignore
        let move = Action<BackGestureProgress> ignore
        let handler = NavigationHandler(can, go, can, go, OnBackProgress = move, OnBackCancelled = go)
        Join((handler.CanGoBack = can), (handler.OnBack = go), (handler.CanGoForward = can), (handler.OnForward = go), (handler.OnBackProgress = move), (handler.OnBackCancelled = go))
    "composition-callbacks-by-setter", fun () ->
        let input = Action<string> ignore
        let composition = Action<TextCompositionEvent> ignore
        let cancel = Action ignore
        let candidates = Action<TextCandidateEvent> ignore
        let ime = TextIme(OnInput = input, OnComposition = composition, OnCompositionCancel = cancel, OnCandidates = candidates)
        let box = Container(Ime = ime)
        Join((ime.OnInput = input), (ime.OnComposition = composition), (ime.OnCompositionCancel = cancel), (ime.OnCandidates = candidates), (box.Ime = ime))
    "system-colors-and-contrast", fun () ->
        let host = Show(fun () -> Container())
        host.UpdatePreferences(
            PlatformPreferences(Theme = SystemTheme.Light, HighContrast = true, EventSoundsEnabled = false, AccentColor = red, AccentLight1 = blue, AccentLight2 = blue, AccentLight3 = blue, AccentDark1 = red,
                AccentDark2 = red, AccentDark3 = red))
        host.RenderFrame()
        let now = host.Preferences
        Join(now.Theme, now.HighContrast, now.EventSoundsEnabled, (now.AccentColor = Nullable red), (now.AccentLight1 = now.AccentLight3), (now.AccentLight2 = Nullable blue), (now.AccentDark1 = now.AccentDark3),
            (now.AccentDark2 = Nullable red))
    "click-a-node", fun () ->
        let log = ref ""
        let button name =
            Button((fun () -> log.Value <- log.Value + name), AccessibilityName = name, Width = 50, Height = 50)
        let host = Show(fun () -> Row(button "a", button "b"))
        let node = host.Find(AccessibilityRole.Button, "b")
        host.Click node
        let hit = AccessibilityHost.HitTest(host.Window, 25, 25).Value
        host.RenderFrame()
        let before = log.Value
        let accepted = AccessibilityHost.PerformAction(host.Window, hit, AccessibilityActionRequest AccessibilityAction.Activate)
        Join(before, accepted, log.Value, node.Id.Value > 0, AccessibilityId(5).Value)
    "text-area-of-an-own-editor", fun () ->
        let box = ElementHandle()
        let host = Show(fun () -> Container(Handle = box, Focusable = true, AutoFocus = true, Width = 100, Height = 50, Ime = TextIme ignore))
        host.RenderFrame()
        Join(box.SetTextInputArea(ElementRect(10, 5, 2, 20)), ElementHandle().SetTextInputArea(ElementRect(1, 1, 1, 1)), Error(fun () -> box.SetTextInputArea(ElementRect(nan, 0, 1, 1))))
    "speeds-can-be-added", fun () ->
        let sum = MotionVelocity.Components(1, 2) + MotionVelocity.Components(3, 4)
        Join(sum.Count, sum[0], sum[1], (MotionVelocity.Uniform 1).Add(MotionVelocity.Uniform 2).Value)
    "keys-of-a-theme-and-a-layout", fun () ->
        let plain, given, named = ThemeKey<int>(), ThemeKey<int> 4, ThemeKey<int>("size", 5)
        let theme = Theme(BasedOn = Theme().With(given, 7))
        let key = LayoutKey<string>()
        let child = key.Set(Container(), "x")
        Join(Error(fun () -> plain.Default), given.Default, named.Name, named.Default, theme.Get given, theme.Get(plain, 9), theme.Has plain, not (isNull theme.BasedOn), Error(fun () -> key.Default), key.Get child, key.Has child)
    "errors-carry-their-cause", fun () ->
        let cause = Exception "a"
        Join((SvgParseException("b", cause).InnerException = cause), SvgParseException("b").Message, (GraphicsUnavailableException("c", cause).InnerException = cause), GraphicsUnavailableException("c").Message)
]
