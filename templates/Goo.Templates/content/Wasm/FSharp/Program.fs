open System
open Goo
open Goo.Wasm

type Counter() =
    inherit Cell()
    let mutable count = 0

    override _.Build() : Blob =
        let col =
            Column(
                Width = Length.Percent 100.0,
                Height = Length.Percent 100.0,
                Padding = Edges(Length.Px 24.0),
                Gap = Length.Px 12.0,
                BackgroundColor = Color.Rgb(24, 31, 43)
            )
        col.Add(Text(Content = $"Count: {count}", FontSize = Length.Px 24.0, Color = Color.White))
        let btn =
            Button(
                Padding = Edges(Length.Px 10.0),
                BorderRadius = Length.Px 10.0,
                BackgroundColor = Color.Rgb(54, 100, 224),
                OnClick = Callback(Action(fun () -> count <- count + 1))
            )
        btn.Add(Text(Content = "Add one", Color = Color.White))
        col.Add(btn)
        col

[<EntryPoint>]
let main _ =
    if OperatingSystem.IsBrowser() then
        BrowserWindowHost.Configure()
    Application.Run(Window(Title = "Goo starter", Root = Counter()))
    0
