package Goo

import System
import System.Collections.Generic
import System.IO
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
    interceptor = intercept
    controller.OnCommand = interceptor
  }

  prop ReadOnly bool {
    get -> readOnly
    set {
      requireOwner()
      if readOnly != value {
        readOnly = value
        generation++
      }
    }
  }

  event Completed Action[bool]?

  func CopyAsync(cancellation CancellationToken = default(CancellationToken)) Task[bool] ->
    runAsync(TextCommandKind.Copy, false, true, cancellation)
  func CutAsync(cancellation CancellationToken = default(CancellationToken)) Task[bool] ->
    runAsync(TextCommandKind.Cut, false, true, cancellation)
  func PasteAsync(cancellation CancellationToken = default(CancellationToken)) Task[bool] ->
    runAsync(TextCommandKind.Paste, false, true, cancellation)
  func PastePlainTextAsync(cancellation CancellationToken = default(CancellationToken)) Task[bool] ->
    runAsync(TextCommandKind.Paste, true, true, cancellation)

  func Dispose() {
    if disposed { return }
    requireOwner()
    disposed = true
    lifetime.Cancel()
    lifetime.Dispose()
    if controller.OnCommand == interceptor { controller.OnCommand = previous }
  }

  private func intercept(command TextCommand) bool {
    if applying { return false }
    let cancelled = previous?(command) ?? false
    if checking {
      interceptAllowed = !cancelled
      return true
    }
    let plain = command.Kind == TextCommandKind.PastePlainText
    if cancelled || disposed
      || ((plain || command.Kind == TextCommandKind.Paste) && command.Text != nil)
      || command.Kind is not (TextCommandKind.Copy or TextCommandKind.Cut
        or TextCommandKind.Paste or TextCommandKind.PastePlainText) { return cancelled }
    let _ = observeAsync(runAsync(
      plain ? TextCommandKind.Paste : command.Kind, plain, false, CancellationToken.None))
    return true
  }

  private async func observeAsync(pending Task[bool]) {
    var result = false
    try { result = await pending.ConfigureAwait(false) } catch (_ Exception) { result = false }
    try {
      await owner.InvokeAsync(() -> { if !disposed { Completed?(result) } }, owner.Closed).ConfigureAwait(false)
    } catch (OperationCanceledException) { }
  }

  private async func runAsync(
    kind TextCommandKind, plain bool, checkIntercept bool, cancellation CancellationToken
  ) bool {
    requireOwner()
    if checkIntercept {
      checking = true
      interceptAllowed = false
      try { controller.Execute(TextCommand(kind, nil, false)) } finally { checking = false }
      if !interceptAllowed { return false }
    }
    if kind != TextCommandKind.Copy && readOnly { return false }
    let (snap, sel, rev, gen, comp) = (
      controller.Document.Snapshot(), controller.Selection, layer.Revision, generation, controller.Composition)
    let isCurrent = () -> !disposed && snap.Version == controller.Document.Version
      && sel.Equals(controller.Selection) && rev == layer.Revision
      && gen == generation && object.Equals(comp, controller.Composition)
    let r = TextRange(
      Math.Min(sel.Anchor.Offset, sel.Active.Offset), Math.Abs(sel.Active.Offset - sel.Anchor.Offset))
    using let linked = CancellationTokenSource.CreateLinkedTokenSource(cancellation, lifetime.Token, owner.Closed)
    let applyOnOwner = (text string, styles IReadOnlyList[TextStyleRange]) ->
      owner.InvokeAsync[bool](() -> isCurrent() && !readOnly && apply(text, styles), linked.Token)
    try {
      linked.Token.ThrowIfCancellationRequested()
      if kind is TextCommandKind.Copy or TextCommandKind.Cut {
        if r.Length == 0 { return false }
        let written = await owner.Clipboard.WriteAsync(RichTextCodec.Write(capture(snap, r)),
          ClipboardIntent.Copy).WaitAsync(linked.Token).ConfigureAwait(false)
        return written && (kind == TextCommandKind.Copy
          || await applyOnOwner("", Array.Empty[TextStyleRange]()).ConfigureAwait(false))
      }
      let types = plain ? PlainTypes : RichTypes
      guard let data = await owner.Clipboard.ReadAsync(types).WaitAsync(linked.Token).ConfigureAwait(false),
        let fragment = decodeFirst(data, types) && fragment.Text.Length != 0 else { return false }
      return await applyOnOwner(fragment.Text, fragment.Styles).ConfigureAwait(false)
    } catch (e Exception) when e is OperationCanceledException || e is FormatException || e is IOException {
      return false
    }
  }

  private func decodeFirst(data TransferData, types []string) RichTextFragment? {
    for type in types {
      for item in data.Representations {
        if item.ContentType.Equals(type, StringComparison.OrdinalIgnoreCase) {
          return RichTextCodec.TryRead(item.ContentType, item.Bytes)
        }
      }
    }
    return nil
  }

  private func capture(snapshot TextSnapshot, $range TextRange) RichTextFragment {
    if $range.Length > RichInput.MaxText { throw RichLimitException() }
    let spans = List[TextStyleRange]()
    for span in layer.GetStyles() {
      let (s, e) = (Math.Max($range.Start, span.Range.Start), Math.Min($range.End, span.Range.End))
      if s < e { spans.Add(TextStyleRange(TextRange(s - $range.Start, e - s), span.Style, span.Key)) }
    }
    if spans.Count > RichInput.MaxStyles { throw RichLimitException() }
    return RichTextFragment(snapshot.GetText($range), spans)
  }

  private func apply(text string, styles IReadOnlyList[TextStyleRange]) bool {
    applying = true
    try { return controller.ReplaceSelection(layer, text, styles) } finally { applying = false }
  }

  private func requireOwner() {
    ObjectDisposedException.ThrowIf(disposed, this)
    if threadId != Environment.CurrentManagedThreadId {
      throw InvalidOperationException("Use the rich clipboard binding on its owner thread.")
    }
  }

  shared {
    private let RichTypes []string = []string{
      "text/html", "text/rtf", "application/rtf", "text/plain;charset=utf-8", "text/plain",
    }
    private let PlainTypes []string = []string{"text/plain;charset=utf-8", "text/plain"}
  }
}
