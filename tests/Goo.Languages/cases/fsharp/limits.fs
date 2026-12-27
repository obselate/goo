module Limits

open System
open Goo
open type Kit

let nested count (wrap: Blob -> Blob) (inner: Blob) = Seq.fold (fun inner _ -> wrap inner) inner (seq { 1..count })

let cases : (string * (unit -> string)) list = [
    "tree-of-200-levels", fun () ->
        let box = ElementHandle()
        Boxes [ box ] (fun () -> Container(Handle = box, Width = 5, Height = 5) |> nested 200 (fun inner -> Container inner))
    "cells-of-200-levels", fun () ->
        let box = ElementHandle()
        let mutable build: unit -> Blob = fun () -> Container(Handle = box, Width = 5, Height = 5)
        for _ in 1..200 do
            let inner = build
            build <- fun () -> Cell.Mount<Page>(fun () -> Page inner)
        Boxes [ box ] build
    "line-of-2-million-characters", fun () ->
        let box = ElementHandle()
        Show(fun () -> Container(Text(String('a', 2_000_000), Handle = box, FontFamily = "Test", TextWrap = TextWrap.NoWrap), Width = 100, Overflow = Overflow.Hidden)) |> ignore
        $"{box.BorderBox.Height > 0.0}"
    "grid-of-70000-children", fun () ->
        let box = ElementHandle()
        Boxes [ box ] (fun () ->
            let children: Blob[] = [| for i in 1..70_000 -> Container(Handle = (if i = 70_000 then box else null), Height = 1) |]
            Container(Children = children, Width = 400, Layout = Grid(GridTrack.Repeat(100, GridTrack.Fixed 4))))
    "grid-with-a-far-row", fun () ->
        let box = ElementHandle()
        Boxes [ box ] (fun () ->
            Container(Grid.Place(Container(Handle = box, Width = 5, Height = 5), column = 3, row = 90_000), Width = 400, Layout = Grid(GridTrack.Repeat(200, GridTrack.Fixed 2), AutoRows = GridTrack.Fixed 1)))
    "svg-of-1000-paths", fun () ->
        let curve i j = $"c{(i + j * 17) % 90 - 30} {(i * 3 + j) % 90 - 30} {(i * 7 + j) % 90 - 30} {(i + j * 5) % 90 - 30} {(i * 11 + j) % 90 - 40} {(i * 13 + j) % 90 - 40}"
        let path i = $"<path d='M{i % 900} {i * 7 % 900}{Seq.map (curve i) (seq { 0..7 }) |> String.concat String.Empty}z'/>"
        let paths = Seq.map path (seq { 0..999 }) |> String.concat ""
        N(SvgSource.Parse($"<svg viewBox='0 0 1000 1000'>{paths}</svg>").ViewBoxWidth)
    "twenty-rounded-clips", fun () ->
        Colors [ 50, 50; 1, 1 ] (fun () ->
            Container(Width = 100, Height = 100, BackgroundColor = Color.Black)
            |> nested 20 (fun inner -> Container(inner, Width = 100, Height = 100, BorderRadius = 20, Overflow = Overflow.Hidden)))
    "row-of-20000-children", fun () ->
        let box = ElementHandle()
        Boxes [ box ] (fun () ->
            let children: Blob[] = [| for i in 1..20_000 -> Container(Handle = (if i = 20_000 then box else null), Width = 1, Height = 1, FlexShrink = 0) |]
            Row children)
    "list-of-a-million-rows", fun () ->
        let list = ElementHandle()
        let host = Show(fun () -> Virtual(1_000_000, 20.0, (fun _ -> Container(Height = 20) :> Blob), Handle = list, Flex = 1))
        list.ScrollToEnd() |> ignore
        Frames(host, 60)
        Join(list.IsAtEndY, N list.ScrollRange.Y)
    "editor-of-200000-lines", fun () ->
        let editor = new TextEditorController(String.replicate 200_000 "line\n")
        Show(fun () -> TextEditor(editor, Width = 200, Height = 100)) |> ignore
        editor.Execute(TextCommand TextCommandKind.MoveDocumentEnd) |> ignore
        editor.Execute(TextCommand.Insert "end") |> ignore
        Join(editor.Document.LineCount, editor.Document.GetLineText 200_000)
    "gradient-of-200-stops", fun () ->
        let colors = [| for i in 0..199 -> if i < 100 then Color.Black else Color.White |]
        Colors [ 10, 5; 190, 5 ] (fun () -> Container(Width = 200, Height = 10, BackgroundGradient = LinearGradient(90.0, colors)))
    "shadows-of-one-box", fun () ->
        Colors [ 105, 5; 115, 5 ] (fun () -> Container(Width = 10, Height = 10, BoxShadows = [| for i in 1..100 -> BoxShadow(i, 0, 0, Color.Black) |]))
    "path-of-20000-lines", fun () ->
        let twoDigits = "0.##"
        let lines = String.concat "" (seq { for i in 0..19_999 -> $" L{i % 100} {(float i / 200.0).ToString twoDigits}" })
        Colors [ 10, 50; 150, 50 ] (fun () -> Shape(VectorPath.Parse($"M0 0{lines} L0 100 Z", 100, 100), Color.Black, Width = 100, Height = 100))
    "text-of-5000-spans", fun () ->
        let text = ElementHandle()
        let spans () = [| for i in 1..5000 -> TextSpan("a ", Style(FontWeight = if i % 2 = 0 then 700 else 400)) |]
        Show(fun () -> Text(spans (), Handle = text, FontFamily = "Test")) |> ignore
        $"{text.BorderBox.Height > 100.0}"
    "fifty-windows", fun () ->
        for i in 1..50 do Show(fun () -> Text $"{i}") |> ignore
        "open"
    "clicks-that-rebuild-10000-times", fun () ->
        let page = Page()
        let host = ShowCell page
        for _ in 1..10_000 do
            page.Redraw()
            host.RenderFrame()
        $"{page.Builds}"
]
