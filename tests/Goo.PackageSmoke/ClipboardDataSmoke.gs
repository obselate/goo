package GooPackageSmoke

import Goo
import System
import System.Reflection
import System.Text
import System.Threading.Tasks

func RunClipboardDataSmoke(preserve bool = false) {
    let window = Window{ Title: "Goo MIME clipboard contract", Size: LayoutSize(240, 120), Root: EmptySmokeCell{} }
    let path = Environment.ProcessPath!!
    try {
        window.Open()
        RunSmokeWindow(window, async () -> {
            await NextTickAsync(window)
            let source = Encoding.UTF8.GetBytes("clipboard plain")
            let plain = TransferRepresentation("text/plain;charset=utf-8", ReadOnlyMemory[uint8](source))
            let html = TransferRepresentation("text/html", ReadOnlyMemory[uint8](Encoding.UTF8.GetBytes("<b>clipboard plain</b>")))
            let rtf = TransferRepresentation("text/rtf", ReadOnlyMemory[uint8](Encoding.UTF8.GetBytes("{\\rtf1 clipboard plain}")))
            let png = TransferRepresentation(
                "image/png",
                ReadOnlyMemory[uint8](Assets.ReadAllBytes(Assembly.GetExecutingAssembly(), "Resources/local-rgba.png"))
            )
            let empty = TransferRepresentation("application/x-goo-empty", ReadOnlyMemory[uint8].Empty)
            let zero = TransferRepresentation("application/x-goo-zero", ReadOnlyMemory[uint8]([]uint8{0}))
            let secondEmpty = TransferRepresentation("application/x-goo-empty-two", ReadOnlyMemory[uint8].Empty)
            let data = TransferData([]TransferRepresentation{plain, html, rtf, png, empty, zero, secondEmpty}, []Uri{Uri(path)})
            source[0] = uint8(120)
            let intent = if OperatingSystem.IsMacOS() { ClipboardIntent.Copy } else { ClipboardIntent.Cut }
            let written = await window.Clipboard.WriteAsync(data, intent)
            ClipboardDataRequire(written.Status == DataTransferStatus.Success, "MIME clipboard publication failed: " + written.Error)
            if OperatingSystem.IsMacOS() {
                let cut = await window.Clipboard.WriteAsync(data, ClipboardIntent.Cut)
                ClipboardDataRequire(cut.Status == DataTransferStatus.Unsupported, "macOS file Cut was not reported Unsupported")
            }
            let types = []string{
                "text/plain;charset=utf-8", "text/html", "text/rtf", "image/png",
                "application/x-goo-empty", "application/x-goo-zero", "application/x-goo-empty-two", "text/uri-list",
            }
            let read = await window.Clipboard.ReadDataAsync(types)
            ClipboardDataRequire(read.Status == ClipboardReadStatus.Success, "MIME clipboard read failed: " + read.Error)
            ClipboardDataRequire(
                read.Intent == intent && read.Data.Uris.Count == 1 && read.Data.Uris[0].LocalPath == path,
                "Clipboard file selection or intent changed"
            )
            ClipboardDataRequire(read.Data.Representations.Count == data.Representations.Count, "A MIME alternative was silently discarded")
            for i in 0 ... data.Representations.Count {
                let expected = data.Representations[i]
                let actual = read.Data.Representations[i]
                ClipboardDataRequire(
                    actual.ContentType == expected.ContentType && actual.Bytes.Span.SequenceEqual(expected.Bytes.Span),
                    "Clipboard representation changed: " + expected.ContentType
                )
            }
            ClipboardDataRequire(
                Encoding.UTF8.GetString(read.Data.Representations[0].Bytes.Span) == "clipboard plain",
                "Caller mutation changed published clipboard bytes"
            )
            if !preserve {
                ClipboardDataRequire(
                    window.Clipboard.WriteText("replacement").Status == DataTransferStatus.Success,
                    "Clipboard text replacement failed"
                )
                ClipboardDataRequire(
                    Encoding.UTF8.GetString(read.Data.Representations[0].Bytes.Span) == "clipboard plain",
                    "Clipboard replacement invalidated owned snapshot bytes"
                )
            }
            let missing = await window.Clipboard.ReadDataAsync([]string{"application/x-goo-missing"})
            ClipboardDataRequire(
                missing.Status == ClipboardReadStatus.Empty && missing.Data.Representations.Count == 0,
                "An absent MIME type was not reported Empty"
            )
            Console.WriteLine("Clipboard MIME alternatives, PNG, file intent, empty representation and owned snapshot passed")
        })
    } finally {
        CloseWindow(window)
    }
}

func ClipboardDataRequire(value bool, message string) {
    if !value { throw InvalidOperationException(message) }
}
