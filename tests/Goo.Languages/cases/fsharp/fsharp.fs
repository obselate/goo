open System
open System.Diagnostics
open Goo

let result (run: unit -> string) =
    try
        try run ()
        with error -> error.GetType().Name + ": " + error.Message.ReplaceLineEndings " "
    finally
        Kit.CloseAll()

// The second run shows what the case costs when everything is warm.
let bytes run =
    let before = GC.GetAllocatedBytesForCurrentThread()
    result run |> ignore
    GC.GetAllocatedBytesForCurrentThread() - before

let cases = List.concat [
    Values.cases
    Cells.cases
    Styles.cases
    Layouts.cases
    Elements.cases
    Painting.cases
    Inputs.cases
    Texts.cases
    Motions.cases
    Access.cases
    Windows.cases
    Members.cases
    Details.cases
    Trees.cases
    Editing.cases
    Formats.cases
    Pixels.cases
    Ways.cases
    Limits.cases
]

let report tests =
    for id, run in tests do
        // The name comes first, so that a report can tell which case ended the program.
        Console.Write $"{id}\t"
        Console.WriteLine $"{result run}\t{bytes run}"

let measure (work: unit -> unit) count =
    for _ in 1..3 do work ()
    let bytes = GC.GetTotalAllocatedBytes true
    let start = Stopwatch.GetTimestamp()
    for _ in 1..count do work ()
    let time = Stopwatch.GetElapsedTime start
    Console.WriteLine $"{GC.GetTotalAllocatedBytes true - bytes}\t{time.Ticks}"

[<EntryPoint>]
let main args =
    Application.Renderer <- RendererPreference.Software
    FontSource.FromPath("Test", "../../../Goo.Tests/Assets/VendSans-VariableFont_wght.ttf").Register()

    match args with
    | [| "performance"; name; count |] -> measure (snd (List.find (fun (id, _) -> id = name) Performance.cases) ()) (int count)
    | [| "--after"; id |] -> cases |> List.skipWhile (fun (name, _) -> name <> id) |> List.tail |> report
    | _ -> report cases
    0
