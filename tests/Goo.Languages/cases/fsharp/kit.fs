namespace global

open System
open System.Collections.Generic
open System.Globalization
open System.Threading
open System.Threading.Tasks
open Goo
open Goo.Embedding

// A Cell that builds what a case passes and lets the case call the protected members.
type Page(build: unit -> Blob) =
    inherit Cell()
    new() = Page(fun () -> Container())

    member val Builds = 0 with get, set
    member val OnMounted: Action = null with get, set
    member val OnUnmounting: Action = null with get, set
    member val OnFailed: Func<exn, Blob> = null with get, set

    override this.Build() =
        this.Builds <- this.Builds + 1
        build ()

    override this.Mounted() =
        if isNull this.OnMounted then this.SkipRebuild() else this.OnMounted.Invoke()

    override this.Unmounting() =
        if not (isNull this.OnUnmounting) then this.OnUnmounting.Invoke()

    override this.OnError(error, _) =
        if isNull this.OnFailed then null else this.OnFailed.Invoke error

    member this.Window = this.Host
    member this.Life = this.Lifetime
    member this.Redraw() = this.Rebuild()
    member this.Skip() = this.SkipRebuild()
    member this.TryAgain() = this.Retry()
    member this.Later(action: Action) = this.Post action
    member this.Once(milliseconds: float, action: Action) = this.After(TimeSpan.FromMilliseconds milliseconds, action)
    member this.Repeat(milliseconds: float, action: Action) = this.Every(TimeSpan.FromMilliseconds milliseconds, action)
    member this.Work(work: Func<CancellationToken, Task>, ?latest: string) = this.Run(work, Option.toObj latest)
    member this.Background(work: Action<CancellationToken>) = this.RunBackground work
    member this.Newest(name: string) = this.Latest name
    member this.Call(callback: Action) = this.Dispatch callback
    member this.Move<'T>(initial: 'T, ?onChange: Action<'T>) = this.Animate(initial, Option.toObj onChange)

[<AbstractClass; Sealed>]
type Kit private () =
    static let hosts = List<HeadlessWindowHost>()

    static member Show(build: unit -> Blob, ?width: int, ?height: int) = Kit.ShowCell(Page build, ?width = width, ?height = height)

    static member ShowCell(cell: Cell, ?width: int, ?height: int, ?scale: float) =
        let host = new HeadlessWindowHost(cell, defaultArg width 400, defaultArg height 300, defaultArg scale 1.0)
        hosts.Add host
        host

    static member CloseAll() =
        for host in hosts do host.Dispose()
        hosts.Clear()

    static member N(value: float) = (Math.Round(value, 2) + 0.0).ToString CultureInfo.InvariantCulture

    static member Join([<ParamArray>] parts: obj[]) = String.Join(" ", parts)

    // The place and size of each element: "x,y,width,height".
    static member Box(handle: ElementHandle) =
        let box = handle.BorderBox
        String.Join(",", Kit.N box.X, Kit.N box.Y, Kit.N box.Width, Kit.N box.Height)

    static member Boxes (handles: ElementHandle seq) (build: unit -> Blob) =
        Kit.Show build |> ignore
        String.Join(" ", Seq.map Kit.Box handles)

    static member Pixel(picture: WindowCapture, x: int, y: int) =
        Convert.ToHexStringLower(picture.Pixels, y * picture.RowBytes + x * 4, 3)

    // The colors at points of the picture that a case draws on white.
    static member Colors (points: (int * int) list) (build: unit -> Blob) =
        let page () : Blob = Container(build (), Width = 400, Height = 300, BackgroundColor = Color.White)
        let picture = Kit.Show(page).Capture()
        String.Join(" ", [ for x, y in points -> Kit.Pixel(picture, x, y) ])

    static member Shown(host: HeadlessWindowHost) =
        match host.Find AccessibilityRole.Text with
        | null -> "nothing"
        | text -> text.Value

    // A picture of one color.
    static member Fill(color: Color, ?width: int, ?height: int) =
        let width, height = defaultArg width 4, defaultArg height 4
        new ImageSource(width, height, Array.init (width * height) (fun _ -> [| color.R; color.G; color.B; color.A |]) |> Array.concat)

    static member Error(action: unit -> 'T) =
        try
            action () |> ignore
            "None"
        with error -> error.GetType().Name

    static member Press(host: HeadlessWindowHost, key: Key, ?modifiers: KeyModifiers) =
        let modifiers = defaultArg modifiers KeyModifiers.None
        host.Input.KeyPress(key, modifiers)
        host.Input.KeyRelease(key, modifiers)
        host.RenderFrame()

    static member Move(host: HeadlessWindowHost, x: float, y: float, ?device: PointerDevice) =
        host.Input.PointerMove(1L, defaultArg device PointerDevice.Mouse, x, y, KeyModifiers.None, 1f)
        host.RenderFrame()

    static member Down(host: HeadlessWindowHost, x: float, y: float, ?device: PointerDevice, ?button: PointerButton) =
        host.Input.PointerPress(1L, defaultArg device PointerDevice.Mouse, x, y, defaultArg button PointerButton.Primary, KeyModifiers.None, 1f)
        host.RenderFrame()

    static member Up(host: HeadlessWindowHost, x: float, y: float, ?device: PointerDevice, ?button: PointerButton) =
        host.Input.PointerRelease(1L, defaultArg device PointerDevice.Mouse, x, y, defaultArg button PointerButton.Primary, KeyModifiers.None, 0f)
        host.RenderFrame()

    static member Click(host: HeadlessWindowHost, x: float, y: float, ?device: PointerDevice) =
        Kit.Move(host, x, y, ?device = device)
        Kit.Down(host, x, y, ?device = device)
        Kit.Up(host, x, y, ?device = device)

    static member Wheel(host: HeadlessWindowHost, x: float, y: float, deltaX: float, deltaY: float) =
        host.Input.PointerWheel(x, y, deltaX, deltaY, KeyModifiers.None)
        Kit.Frames(host, 60)

    static member Frames(host: HeadlessWindowHost, count: int) =
        for _ in 1..count do host.RenderFrame()

    // Runs frames until work on other threads or timers is done.
    static member Wait(host: HeadlessWindowHost, ready: unit -> bool) =
        SpinWait.SpinUntil((fun () -> host.RenderFrame(); ready ()), TimeSpan.FromSeconds 5.0)
