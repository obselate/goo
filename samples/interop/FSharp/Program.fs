open System
open System.Collections.Generic
open System.ComponentModel
open System.Linq
open System.Threading.Tasks
open Goo

module AppTheme =
    let background = Color.Rgb(24, 31, 43)
    let foreground = Color.Rgb(240, 244, 252)
    let accent = Color.Parse("#3664e0")
    let panelStyle =
        Style(
            Width = Length.Percent 100.0,
            Height = Length.Percent 100.0,
            Padding = Edges(24.0),
            Gap = Length.Px 12.0,
            BackgroundColor = background,
            Color = foreground
        )
    let buttonStyle =
        Style(
            Padding = Edges(10.0, 14.0),
            BorderRadius = Length.Px 8.0,
            BackgroundColor = accent,
            Color = foreground
        )

[<Struct>]
type AccountProps = { Name: string; OnEdit: Action<int> }

type AccountCell() =
    inherit Cell<AccountProps>()
    let mutable edits = 0

    override this.Build() : Blob =
        Button(
            (fun () ->
                edits <- edits + 1
                this.Dispatch(this.Props.OnEdit, edits)),
            Text($"{this.Props.Name}: {edits}"),
            Style = AppTheme.buttonStyle
        )

type ProfileModel(initialName: string) =
    let propertyChanged = Event<PropertyChangedEventHandler, PropertyChangedEventArgs>()
    let mutable name = initialName

    interface INotifyPropertyChanged with
        [<CLIEvent>]
        member _.PropertyChanged = propertyChanged.Publish

    member this.Name
        with get () = name
        and set value =
            if name <> value then
                name <- value
                propertyChanged.Trigger(this, PropertyChangedEventArgs("Name"))

type SummaryView(total: State<int>, model: ProfileModel) =
    inherit View()

    member this.RenderForCheck() : Blob = this.Build()

    override _.Build() : Blob =
        let profile = Cell.Observe(model)
        Column(
            Text($"{profile.Name}: {total.Value}"),
            Button((fun () -> Task.CompletedTask), Text("Async action"), Style = AppTheme.buttonStyle),
            Gap = Length.Px 8.0
        )

type Counter() =
    inherit Cell()
    let mutable count = 0
    let mutable totalEdits = 0

    member this.RenderForCheck() : Blob = this.Build()

    override _.Build() : Blob =
        Column(
            Text($"Count: {count} (edits: {totalEdits})", FontSize = Length.Px 24.0),
            Button((fun () -> count <- count + 1), Text("Add one"), Style = AppTheme.buttonStyle),
            Cell.Mount<AccountProps, AccountCell>({ Name = "Ada"; OnEdit = Action<int>(fun n -> totalEdits <- n) }, "account"),
            Style = AppTheme.panelStyle
        )

let pickFile (window: Window) : Task<IReadOnlyList<PickedFile>> =
    window.ShowFileDialogAsync(FileDialogKind.OpenFile)

let runChecks () =
    let counter = Counter()
    let initial = counter.RenderForCheck() :?> Column
    let btn = initial.Children[1] :?> Button
    btn.OnClick.Invoke()
    let updated = counter.RenderForCheck() :?> Column
    let label = updated.Children[0] :?> Text
    if label.Content <> "Count: 1 (edits: 0)" then
        invalidOp "Counter failed."

    let ok, parsed = Color.TryParse("#3664e0")
    if not ok || parsed <> AppTheme.accent then
        invalidOp "Color.TryParse tuple return failed."

    let total = State<int>(5)
    total.Value <- 8
    let model = ProfileModel("Grace")
    let summary = SummaryView(total, model)
    let summaryCol = summary.RenderForCheck() :?> Column
    if summaryCol.Children.Count <> 2 then
        invalidOp "View build failed."
    let summaryText = summaryCol.Children[0] :?> Text
    if summaryText.Content <> "Grace: 8" then
        invalidOp "State/Observe view text mismatch."

    let vlist = Virtual.List(10, 24.0, fun i -> Text(Content = $"Row {i}") :> Blob)
    if obj.ReferenceEquals(vlist.Source, null) then
        invalidOp "Virtual.List source was null."

    let closed = Window()
    if closed.SetTaskbarProgress(0.5)
       || closed.SetTaskbarProgress(0.5, TaskbarProgressState.Paused)
       || closed.SetTaskbarProgress(Nullable())
       || closed.RequestAttention() then
        invalidOp "A closed window accepted a taskbar change."

    printfn "F# interop checks passed."

[<EntryPoint>]
let main args =
    if args.Contains("--check") then
        runChecks ()
        0
    else
        let window = Window(Title = "F# interop", Size = LayoutSize(640.0, 480.0), Root = Counter())
        let onFocus = Action<bool>(fun value -> printfn $"Focused: {value}")
        window.add_FocusChanged(onFocus)
        window.remove_FocusChanged(onFocus)
        Application.Run(window)
        0
