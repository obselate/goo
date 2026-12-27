package GooCases

import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import System.Globalization
import System.Linq
import System.Threading
import System.Threading.Tasks

// A Cell that builds what a case passes and lets the case call the protected members.
open class Page(build Func[Blob]? = nil) : Cell {
    var Builds int32
    var OnMounted Action?
    var OnUnmounting Action?
    var OnFailed Func[Exception, Blob?]?

    protected override func Build() Blob {
        Builds++
        return if let make = build { make() } else { Container{} }
    }

    protected override func Mounted() {
        if let mounted = OnMounted { mounted() } else { SkipRebuild() }
    }

    protected override func Unmounting() { OnUnmounting?.Invoke() }
    protected override func OnError(error Exception, source Cell) Blob? -> OnFailed?.Invoke(error)

    prop Window Window -> Host
    prop Life CancellationToken -> Lifetime
    func Redraw() -> Rebuild()
    func Skip() -> SkipRebuild()
    func TryAgain() -> Retry()
    func Later(action Action) bool -> Post(action)
    func Once(milliseconds float64, action Action) WindowTimer -> After(TimeSpan.FromMilliseconds(milliseconds), action)
    func Repeat(milliseconds float64, action Action) WindowTimer -> Every(TimeSpan.FromMilliseconds(milliseconds), action)
    func Work(work Func[CancellationToken, Task], latest string? = nil) -> Run(work, latest)
    func Background(work Action[CancellationToken]) -> RunBackground(work)
    func Newest(name string) CancellationToken -> Latest(name)
    func Call(callback Action?) -> Dispatch(callback)
    func Move[T](initial T, onChange Action[T]? = nil) Anim[T] -> Animate(initial, onChange)
}

shared class Open {
    let Hosts List[HeadlessWindowHost] = List[HeadlessWindowHost]()
}

func Show(build Func[Blob], width int32 = 400, height int32 = 300) HeadlessWindowHost -> Show(Page(build), width, height)

func Show(cell Cell, width int32 = 400, height int32 = 300, scale float64 = 1) HeadlessWindowHost {
    let host = HeadlessWindowHost(cell, width, height, scale)
    Open.Hosts.Add(host)
    return host
}

func CloseAll() {
    for host in Open.Hosts { host.Dispose() }
    Open.Hosts.Clear()
}

func N(value float64) string -> (Math.Round(value, 2) + 0).ToString(CultureInfo.InvariantCulture)

func Join(parts ...object?) string -> string.Join(" ", parts)

// The place and size of each element: "x,y,width,height".
func Box(handle ElementHandle) string ->
    "${N(handle.BorderBox.X)},${N(handle.BorderBox.Y)},${N(handle.BorderBox.Width)},${N(handle.BorderBox.Height)}"

func Boxes(build Func[Blob], handles ...ElementHandle) string {
    Show(build)
    return string.Join(" ", handles.Select(Box))
}

func Pixel(picture WindowCapture, x int32, y int32) string {
    let at = y * picture.RowBytes + x * 4
    return "${picture.Pixels[at]:x2}${picture.Pixels[at + 1]:x2}${picture.Pixels[at + 2]:x2}"
}

// The colors at points of the picture that a case draws on white.
func Colors(build Func[Blob], points ...int32) string {
    let picture = Show(() -> Container{ Width: 400, Height: 300, BackgroundColor: Color.White, build() }).Capture()
    return string.Join(" ", points.Chunk(2).Select(p -> Pixel(picture, p[0], p[1])))
}

func Shown(host HeadlessWindowHost) string -> host.Find(AccessibilityRole.Text)?.Value ?? "nothing"

// A picture of one color.
func Fill(color Color, width int32 = 4, height int32 = 4) ImageSource {
    let pixels = [width * height * 4]uint8
    for var i = 0; i < pixels.Length; i += 4 {
        pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3] = color.R, color.G, color.B, color.A
    }
    return ImageSource(width, height, pixels)
}

func Error(action Action) string {
    try {
        action()
        return "None"
    } catch (error Exception) {
        return error.GetType().Name
    }
}

func Press(host HeadlessWindowHost, key Key, modifiers KeyModifiers = default(KeyModifiers)) {
    host.Input.KeyPress(key, modifiers)
    host.Input.KeyRelease(key, modifiers)
    host.RenderFrame()
}

func Move(host HeadlessWindowHost, x float64, y float64, device PointerDevice = PointerDevice.Mouse) {
    host.Input.PointerMove(1, device, x, y, KeyModifiers.None, 1)
    host.RenderFrame()
}

func Down(host HeadlessWindowHost, x float64, y float64, device PointerDevice = PointerDevice.Mouse, button PointerButton = PointerButton.Primary) {
    host.Input.PointerPress(1, device, x, y, button, KeyModifiers.None, 1)
    host.RenderFrame()
}

func Up(host HeadlessWindowHost, x float64, y float64, device PointerDevice = PointerDevice.Mouse, button PointerButton = PointerButton.Primary) {
    host.Input.PointerRelease(1, device, x, y, button, KeyModifiers.None, 0)
    host.RenderFrame()
}

func Click(host HeadlessWindowHost, x float64, y float64, device PointerDevice = PointerDevice.Mouse) {
    Move(host, x, y, device)
    Down(host, x, y, device)
    Up(host, x, y, device)
}

func Wheel(host HeadlessWindowHost, x float64, y float64, deltaX float64, deltaY float64) {
    host.Input.PointerWheel(x, y, deltaX, deltaY, KeyModifiers.None)
    Frames(host, 60)
}

func Frames(host HeadlessWindowHost, count int32) {
    for _ in 0 ... count { host.RenderFrame() }
}

// Runs frames until work on other threads or timers is done.
func Wait(host HeadlessWindowHost, done Func[bool]) bool -> SpinWait.SpinUntil(() -> {
    host.RenderFrame()
    return done()
}, TimeSpan.FromSeconds(5))
