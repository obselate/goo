package GooTextOutputProof

import Android.App
import Android.Content.PM
import Android.Util
import Goo
import Goo.Android
import System
import System.Collections.Generic
import System.Linq
import System.Threading
import System.Threading.Tasks

@Activity(Name = "org.goo.textoutputproof.MainActivity", Label = "Goo text output proof", MainLauncher = true, Exported = true, ConfigurationChanges = ConfigChanges.Orientation | ConfigChanges.ScreenSize | ConfigChanges.ScreenLayout | ConfigChanges.SmallestScreenSize | ConfigChanges.Density | ConfigChanges.KeyboardHidden)
class MainActivity : GooActivity {
    private var started bool
    internal var paused bool

    protected override func CreateWindow() Window -> Window{Root: Page(240, 180, "Text output proof")}

    protected override func OnResume() {
        base.OnResume()
        paused = false
        if started { return }
        started = true
        GooView.PostDelayed(RunProof, 500)
    }

    protected override func OnPause() {
        paused = true
        base.OnPause()
    }

    private async func RunProof() void {
        try {
            using let deadline = CancellationTokenSource(TimeSpan.FromSeconds(45))
            await CheckRichClipboard(deadline.Token)
        } catch (error Exception) {
            Failure = error.ToString()
            Log.Error("GooTextOutputProof", Failure)
        }
    }

    private async func CheckRichClipboard(cancellation CancellationToken) Task {
        using let controller = TextEditorController(TextDocument("rich 🙂"))
        using let layer = TextPresentationLayer(controller.Document)
        layer.SetStyle("bold", TextRange(0, 7), Style{FontWeight: 700})
        using let clipboard = RichTextClipboard(GooView.Window, controller, layer)
        controller.Selection = TextSelection(TextPosition(0, TextAffinity.Upstream), TextPosition(7, TextAffinity.Downstream))
        let copied = await clipboard.CopyAsync(cancellation)
        Require(copied.Status == RichTextStatus.Success, "Android rich Copy: " + copied.Status.ToString() + " " + copied.Error)
        let data = await GooView.Window.Clipboard.ReadDataAsync([]string{"text/html", "text/rtf", "text/plain;charset=utf-8"})
        Require(data.Status == ClipboardReadStatus.Success && data.Data.Representations.Count == 3,
            "Android native clipboard lost rich alternatives")
        Require(controller.Execute(TextCommand(TextCommandKind.Insert, "before", false)), "Android editor did not replace selection")
        for contentType in []string{"text/html", "text/rtf"} {
            let representation = data.Data.Representations.Single(item -> item.ContentType == contentType)
            let written = await GooView.Window.Clipboard.WriteAsync(TransferData([]TransferRepresentation{representation}, []Uri{}), ClipboardIntent.Copy)
            Require(written.Status == DataTransferStatus.Success, "Android " + contentType + " publication failed: " + written.Error)
            controller.Selection = TextSelection(TextPosition(0, TextAffinity.Upstream),
                TextPosition(controller.Document.Length, TextAffinity.Downstream))
            let pasted = await clipboard.PasteAsync(cancellation)
            Require(pasted.Status == RichTextStatus.Success && controller.Document.GetText() == "rich 🙂",
                "Android " + contentType + " Paste: " + pasted.Status.ToString() + " " + pasted.Error)
            let styles = layer.GetStyles()
            for offset in 0 ... (controller.Document.Length - 1) {
                var weight float64 = 400
                for span in styles {
                    if span.Range.Start <= offset && offset < span.Range.Start + span.Range.Length
                        && span.Style.FontWeight is float64 explicitWeight {
                        weight = explicitWeight
                    }
                }
                Require(weight == 700, "Android $contentType lost bold at $offset: weight $weight, spans ${styles.Count}")
            }
            Require(controller.Document.Undo() && controller.Document.GetText() == "before",
                "Android " + contentType + " did not undo as one edit")
        }
        Log.Info("GooTextOutputProof", "PASS: native Android rich Copy, HTML-only and RTF-only Paste, Unicode, bold styles and atomic undo")
    }

    shared {
        internal var Failure string = ""

        internal func Require(condition bool, error string) {
            if !condition { throw InvalidOperationException(error) }
        }
    }
}

internal class Page(width int32, height int32, label string) : Cell {
    protected override func Build() Blob -> Container{
        Width: width,
        Height: height,
        BackgroundColor: Color.Rgb(20, 160, 60),
        Children: List[Blob]{Text{Content: label, FontSize: 20, Color: Color.Black}}
    }
}
