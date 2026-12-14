package Goo

import System
import System.Collections.Generic
import System.IO
import System.Linq
import System.Threading
import System.Threading.Tasks

/// Binds HTML and RTF clipboard commands to one editor and its persistent style layer.
internal class RichTextClipboard : IDisposable {
    private let owner Window
    private let controller TextEditorController
    private let layer TextPresentationLayer
    private let previous Func[TextCommand, bool]?
    private let interceptor Func[TextCommand, bool]
    private let threadId int32 = Environment.CurrentManagedThreadId
    private let lifetime CancellationTokenSource = CancellationTokenSource()
    private var readOnly bool
    private var disposed bool
    private var applying bool
    private var generation int32
    private var checking bool
    private var interceptAllowed bool

    /// Installs a command interceptor. Add the supplied persistent layer to TextEditor.Layers.
    init(owner Window, controller TextEditorController, layer TextPresentationLayer) {
        ArgumentNullException.ThrowIfNull(owner, paramName: "owner")
        ArgumentNullException.ThrowIfNull(controller, paramName: "controller")
        ArgumentNullException.ThrowIfNull(layer, paramName: "layer")
        if !object.ReferenceEquals(layer.Document, controller.Document) {
            throw ArgumentException("The layer belongs to another document.", "layer")
        }
        this.owner = owner
        this.controller = controller
        this.layer = layer
        previous = controller.OnCommand
        interceptor = Intercept
        controller.OnCommand = interceptor
    }

    /// Disables Cut and Paste. Set this with TextEditor.ReadOnly.
    prop ReadOnly bool {
        get -> readOnly
        set {
            RequireOwner()
            if readOnly != value {
                readOnly = value
                generation++
            }
        }
    }

    /// Reports commands started by the editor shortcut interceptor, on the owner thread.
    event Completed Action[bool]?

    /// Publishes the selected source text and persistent inline styles.
    func CopyAsync(cancellation CancellationToken = default(CancellationToken)) Task[bool] -> RunAsync(
        TextCommandKind.Copy,
        false,
        true,
        cancellation
    )

    /// Publishes Copy intent and deletes only after success while the captured editor state still matches.
    func CutAsync(cancellation CancellationToken = default(CancellationToken)) Task[bool] -> RunAsync(
        TextCommandKind.Cut,
        false,
        true,
        cancellation
    )

    /// Pastes supported rich content, or plain text only when no rich format is present.
    func PasteAsync(cancellation CancellationToken = default(CancellationToken)) Task[bool] -> RunAsync(
        TextCommandKind.Paste,
        false,
        true,
        cancellation
    )

    /// Pastes only the plain-text representation by explicit caller choice.
    func PastePlainTextAsync(cancellation CancellationToken = default(CancellationToken)) Task[bool] ->
        RunAsync(TextCommandKind.Paste, true, true, cancellation)

    /// Cancels pending commands and restores the previous interceptor if this binding still owns it.
    func Dispose() {
        if disposed {
            return
        }
        RequireOwner()
        disposed = true
        lifetime.Cancel()
        lifetime.Dispose()
        if controller.OnCommand == interceptor {
            this.controller.OnCommand = previous
        }
    }

    private func Intercept(command TextCommand) bool {
        if applying {
            return false
        }
        let cancelledByPrevious = previous?(command) ?? false
        if checking {
            interceptAllowed = !cancelledByPrevious
            return true
        }
        if (command.Kind == TextCommandKind.Paste || command.Kind == TextCommandKind.PastePlainText)
            && command.Text != nil {
            return cancelledByPrevious
        }
        if cancelledByPrevious ||
            disposed ||
            command.Kind is not(TextCommandKind.Copy or TextCommandKind.Cut
                or TextCommandKind.Paste or TextCommandKind.PastePlainText) {
            return cancelledByPrevious
        }
        let plain = command.Kind == TextCommandKind.PastePlainText
        let runKind = plain ? TextCommandKind.Paste : command.Kind
        let _ = ObserveAsync(RunAsync(runKind, plain, false, CancellationToken.None))
        return true
    }

    private async func ObserveAsync(pending Task[bool]) {
        var result = false
        try {
            result = await pending.ConfigureAwait(false)
        } catch (_ Exception) {
            result = false
        }
        try {
            await owner.InvokeAsync(() -> {
                if !disposed {
                    Completed?(result)
                }
            }, owner.Closed).ConfigureAwait(false)
        } catch (OperationCanceledException) { }
    }

    private async func RunAsync(
        kind TextCommandKind,
        plain bool,
        intercept bool,
        cancellation CancellationToken
    ) bool {
        RequireOwner()
        if intercept {
            checking = true
            interceptAllowed = false
            try {
                controller.Execute(TextCommand(kind, nil, false))
            } finally {
                checking = false
            }
            if !interceptAllowed {
                return false
            }
        }
        if kind != TextCommandKind.Copy && readOnly {
            return false
        }
        let snapshot = controller.Document.Snapshot()
        let selection = controller.Selection
        let revision = layer.Revision
        let capturedGeneration = generation
        let composition = controller.Composition
        let Current = () -> !disposed && snapshot.Version == controller.Document.Version &&
            selection.Equals(controller.Selection) && revision == layer.Revision && capturedGeneration == generation &&
            object.Equals(composition, controller.Composition)
        let start = Math.Min(selection.Anchor.Offset, selection.Active.Offset)
        let range_ = TextRange(start, Math.Abs(selection.Active.Offset - selection.Anchor.Offset))
        using let linked = CancellationTokenSource.CreateLinkedTokenSource(cancellation, lifetime.Token, owner.Closed)
        try {
            linked.Token.ThrowIfCancellationRequested()
            if kind == TextCommandKind.Copy || kind == TextCommandKind.Cut {
                if range_.Length == 0 {
                    return false
                }
                let selected = Capture(snapshot, range_)
                let publication = RichTextCodec.Write(selected)
                let written = await owner
                    .Clipboard.WriteAsync(publication, ClipboardIntent.Copy)
                    .WaitAsync(linked.Token)
                    .ConfigureAwait(false)
                if !written {
                    return false
                }
                if kind == TextCommandKind.Copy {
                    return true
                }
                return await owner.InvokeAsync[bool](
                    () -> {
                        if !Current() || readOnly { return false }
                        return Apply("", Array.Empty[TextStyleRange]())
                    },
                    linked.Token
                ).ConfigureAwait(false)
            }
            let data = await owner.Clipboard.ReadAsync(if plain { PlainTypes } else { RichTypes })
                .WaitAsync(linked.Token).ConfigureAwait(false)
            if data == nil {
                return false
            }
            var decoded RichTextFragment? = nil
            for type in (if plain { PlainTypes } else { RichTypes }) {
                var matched = false
                var found = default(TransferRepresentation)
                for item in data.Representations {
                    if item.ContentType.Equals(type, StringComparison.OrdinalIgnoreCase) {
                        found = item
                        matched = true
                        break
                    }
                }
                if !matched {
                    continue
                }
                decoded = RichTextCodec.TryRead(found.ContentType, found.Bytes)
                break
            }
            guard let fragment = decoded && fragment.Text.Length != 0 else {
                return false
            }
            return await owner.InvokeAsync[bool](
                () -> {
                    if !Current() || readOnly { return false }
                    return Apply(fragment.Text, fragment.Styles)
                },
                linked.Token
            ).ConfigureAwait(false)
        } catch (OperationCanceledException) {
            return false
        } catch (RichLimitException) {
            return false
        } catch (UnsupportedContentException) {
            return false
        } catch (FormatException) {
            return false
        } catch (IOException) {
            return false
        }
    }

    private func Capture(snapshot TextSnapshot, $range TextRange) RichTextFragment {
        if $range.Length > RichInput.MaxText {
            throw RichLimitException()
        }
        let spans = List[TextStyleRange]()
        for span in layer.GetStyles() {
            let start = Math.Max($range.Start, span.Range.Start)
            let end = Math.Min($range.Start + $range.Length, span.Range.Start + span.Range.Length)
            if start < end {
                spans.Add(TextStyleRange(TextRange(start - $range.Start, end - start), span.Style, span.Key))
            }
        }
        if spans.Count > RichInput.MaxStyles {
            throw RichLimitException()
        }
        return RichTextFragment(snapshot.GetText($range), spans)
    }

    private func Apply(text string, styles IReadOnlyList[TextStyleRange]) bool {
        applying = true
        try {
            return controller.ReplaceSelection(layer, text, styles)
        } finally {
            applying = false
        }
    }

    private func RequireOwner() {
        ObjectDisposedException.ThrowIf(disposed, this)
        if threadId != Environment.CurrentManagedThreadId {
            throw InvalidOperationException("Use the rich clipboard binding on its owner thread.")
        }
    }

    shared {
        private let RichTypes[]string = []string{
            "text/html",
            "text/rtf",
            "application/rtf",
            "text/plain;charset=utf-8",
            "text/plain"
        }
        private let PlainTypes[]string = []string{"text/plain;charset=utf-8", "text/plain"}
    }
}
