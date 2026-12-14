package GooPackageSmoke

import Goo
import System
import System.IO
import System.Reflection
import System.Text

struct NativeTransferOptions {
    internal var Role string = ""
    internal var Title string = ""
    internal var Directory string = ""
    internal var Effect int32 = 0
    internal var Kind string = "mime"
    internal var Reject bool
    internal var Cancel bool
}

func NativeTransferRequire(condition bool, message string) {
    if !condition { throw InvalidOperationException(message) }
}

func NativeTransferExpected(directory string, files bool) TransferData {
    if files {
        return TransferData(Array.Empty[TransferRepresentation](), []Uri{
            Uri(Path.Combine(directory, "source-0.txt")), Uri(Path.Combine(directory, "source-1.txt")),
        })
    }
    let bytes = [1048576]uint8
    for i in 0 ... bytes.Length { bytes[i] = uint8(i % 256) }
    return TransferData([]TransferRepresentation{
        TransferRepresentation("text/plain;charset=utf-8", ReadOnlyMemory[uint8](Encoding.UTF8.GetBytes("native MIME transfer"))),
        TransferRepresentation("image/png", ReadOnlyMemory[uint8](Assets.ReadAllBytes(Assembly.GetExecutingAssembly(), "Resources/local-rgba.png"))),
        TransferRepresentation("application/x-goo-transfer-check", ReadOnlyMemory[uint8](bytes)),
        TransferRepresentation("application/x-goo-empty", ReadOnlyMemory[uint8].Empty),
    }, Array.Empty[Uri]())
}

class NativeTransferTicker : Cell {
    internal var Ticks int32
    internal func Advance() {
        Ticks++
        Rebuild()
    }
    protected override func Build() Blob -> Text{Content: Ticks.ToString(), FontSize: 24}
}

class NativeTransferScene : Cell {
    internal var Owner Window?
    internal var OnStart Action?
    internal var OnEnd Action?
    internal var EndCount int32
    internal var DropCount int32
    internal var Previews int32
    internal var Captured TransferData?
    private let expected TransferData
    private let outgoing bool
    private let effect DragEffect
    private let reject bool
    private let cancel bool
    private let files bool
    private let directory string

    internal init(expected TransferData, outgoing bool, effect DragEffect, reject bool, cancel bool, files bool, directory string) {
        this.expected = expected
        this.outgoing = outgoing
        this.effect = effect
        this.reject = reject
        this.cancel = cancel
        this.files = files
        this.directory = directory
    }

    protected override func Build() Blob -> Container{
        Width: Length.Percent(100), Height: Length.Percent(100), BackgroundColor: Color.Rgb(32, 56, 72),
        DragSource: if outgoing { DragSource(_ -> Begin(), e -> End(e)) } else { nil },
        DropTarget: if outgoing { nil } else { DropTarget(e -> Query(e), e -> Changed(e)) },
        Text{Content: if outgoing { "Drag from Goo" } else { "Drop into Goo" }, FontSize: 24, Color: Color.White},
    }

    private func Begin() DragData {
        OnStart?.Invoke()
        Console.WriteLine("start 0")
        return DragData("native transfer", DragEffect.Copy | DragEffect.Move){NativeData = expected}
    }

    private func End(e DragEndEvent) {
        EndCount++
        Console.WriteLine("source-end " + int32(e.Status).ToString() + " " + int32(e.Effect).ToString() + " " + if e.SourceRemovalRequired { "1" } else { "0" })
        if cancel || reject {
            NativeTransferRequire(
                e.Status == DataTransferStatus.Cancelled && e.Effect == DragEffect.None && !e.SourceRemovalRequired,
                "Canceled native source result changed"
            )
        } else {
            NativeTransferRequire(e.Status == DataTransferStatus.Success && e.Effect == effect, "Native source effect changed: " + e.Error)
            NativeTransferRequire(e.SourceRemovalRequired == (!files && effect == DragEffect.Move), "Native source removal intent changed")
        }
        OnEnd?.Invoke()
        Owner?.RequestClose()
    }

    private func Query(e DragEvent) DragEffect {
        if let drop = e.Data.Value as NativeDataDrop? {
            return if !reject || drop.IsPreview { effect } else { DragEffect.None }
        }
        if e.Data.Value is NativeFileDrop { return DragEffect.Copy }
        return DragEffect.None
    }

    private func Changed(e DragEvent) {
        if let drop = e.Data.Value as NativeDataDrop? {
            if drop.IsPreview {
                NativeTransferRequire(drop.Data.Representations.Count == 0 && drop.Data.Uris.Count == 0, "Preview exposed final bytes")
                Previews++
                return
            }
            if e.Kind != DragEventKind.Drop { return }
            Captured = drop.Data
            Check(drop.Data)
        } else if let drop = e.Data.Value as NativeFileDrop? {
            if drop.IsPreview {
                Previews++
                return
            }
            if e.Kind != DragEventKind.Drop { return }
            NativeTransferRequire(drop.Paths.Count == 2, "Legacy native file count changed")
            for i in 0 ... drop.Paths.Count { ReceiveFile(drop.Paths[i], i) }
        } else { return }
        DropCount++
        Console.WriteLine("drop-complete " + int32(effect).ToString())
        Owner?.RequestClose()
    }

    internal func Check(data TransferData) {
        NativeTransferRequire(
            data.Representations.Count == expected.Representations.Count && data.Uris.Count == expected.Uris.Count,
            "Native transfer item count changed"
        )
        for wanted in expected.Representations {
            var found = false
            for actual in data.Representations {
                if actual.ContentType != wanted.ContentType { continue }
                NativeTransferRequire(actual.Bytes.Span.SequenceEqual(wanted.Bytes.Span), "Native MIME bytes changed")
                found = true
            }
            NativeTransferRequire(found, "Native MIME type is missing")
        }
        for i in 0 ... data.Uris.Count {
            NativeTransferRequire(data.Uris[i] == expected.Uris[i], "Native document URI changed")
            if DropCount == 0 { ReceiveFile(data.Uris[i].LocalPath, i) }
        }
    }

    private func ReceiveFile(path string, index int32) {
        NativeTransferRequire(File.ReadAllText(path) == "native file " + index.ToString(), "Native document contents changed")
        let destination = Path.Combine(directory, "destination-" + index.ToString() + ".txt")
        if effect == DragEffect.Move { File.Move(path, destination, true) }
        else { File.Copy(path, destination, true) }
    }
}

func RunNativeDataTransferSmoke(options NativeTransferOptions) {
    NativeTransferRequire(options.Role == "source" || options.Role == "target", "Native transfer requires --role source or target")
    NativeTransferRequire(!string.IsNullOrEmpty(options.Title), "Native transfer requires --title")
    NativeTransferRequire(!string.IsNullOrEmpty(options.Directory), "Native transfer requires --dir")
    NativeTransferRequire(options.Effect > 0, "Native transfer requires --effect")
    let outgoing = options.Role == "source"
    let kind = if string.IsNullOrEmpty(options.Kind) { "mime" } else { options.Kind }
    let files = kind != "mime"
    let cancel = options.Cancel
    let reject = options.Reject
    let directory = options.Directory
    let effect = DragEffect(options.Effect)
    let expected = NativeTransferExpected(directory, files)
    let scene = NativeTransferScene(expected, outgoing, effect, reject, cancel, files, directory)
    let window = Window{Title: options.Title, Size: LayoutSize(480, 160), Root: scene}
    scene.Owner = window
    var sibling Window?
    var ticker NativeTransferTicker?
    var startTicks = 0
    try {
        window.Open()
        var readyPrinted = false
        window.Every(TimeSpan.FromMilliseconds(16.0), () -> {
            if readyPrinted || !window.IsVisible { return }
            readyPrinted = true
            Console.WriteLine("ready")
        })
        let all = NativeTransferCapabilities.FileDrop | NativeTransferCapabilities.DropPreview
            | NativeTransferCapabilities.OutboundData | NativeTransferCapabilities.EffectNegotiation
            | NativeTransferCapabilities.DataDrop
        NativeTransferRequire((window.NativeTransferCapabilities & all) == all, "Native transfer capabilities are incomplete")
        window.NativeFileDropEnabled = true
        if !outgoing && kind != "legacy" {
            let types = if files { []string{"text/uri-list"} } else { []string{"text/plain;charset=utf-8", "image/png", "application/x-goo-transfer-check", "application/x-goo-empty"} }
            NativeTransferRequire(window.SetNativeDataDropFormats(types), "Native format allow-list was not accepted")
        }
        if cancel {
            let counter = NativeTransferTicker{}
            ticker = counter
            let other = Window{Title: "Goo transfer animation", Size: LayoutSize(240, 120), Root: counter}
            sibling = other
            other.Open()
            other.Every(TimeSpan.FromMilliseconds(16.0), () -> counter.Advance())
            scene.OnStart = () -> {
                startTicks = counter.Ticks
                other.After(TimeSpan.FromMilliseconds(600.0), () -> window.RequestClose())
            }
            scene.OnEnd = () -> {
                NativeTransferRequire(counter.Ticks - startTicks >= 5, "Stationary native tracking stopped sibling animation")
                other.RequestClose()
            }
        }
        window.After(TimeSpan.FromMilliseconds(45000.0), () -> { throw InvalidOperationException("Native transfer did not finish") })
        Application.Run(window)
        if outgoing { NativeTransferRequire(scene.EndCount == 1, "Native source did not end exactly once") }
        else {
            NativeTransferRequire(scene.Previews > 0 && scene.DropCount == if reject { 0 } else { 1 }, "Native target lifecycle changed")
            if let captured = scene.Captured { scene.Check(captured) }
        }
        if let counter = ticker { Console.WriteLine("animation-ticks " + (counter.Ticks - startTicks).ToString()) }
        Console.WriteLine("transfer-pass")
    } finally {
        if window.IsOpen { window.RequestClose() }
        if let other = sibling { if other.IsOpen { other.RequestClose() } }
        if window.IsOpen { Application.Run(window) }
        else if let other = sibling { if other.IsOpen { Application.Run(other) } }
    }
}
