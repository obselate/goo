package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Threading
import System.Threading.Tasks

/// Reports a native clipboard query/read outcome independently of payload contents.
internal enum ClipboardReadStatus { Success; Empty; Unsupported; TooLarge; Failed }

/// Describes the available clipboard MIME representations without reading payload bytes.
internal data struct ClipboardFormats {
  private let status ClipboardReadStatus
  private let formats IReadOnlyList[string]?
  private let error string?
  internal prop Status ClipboardReadStatus { get -> status }
  internal prop IsSuccess bool { get -> status == ClipboardReadStatus.Success }
  internal prop Formats IReadOnlyList[string] { get -> formats ?? Array.Empty[string]() }
  internal prop HasFiles bool { get -> ClipboardTransfer.FileFormat(Formats) != "" }
  internal prop HasImage bool { get -> ClipboardTransfer.ImageFormat(Formats) != "" }
  internal prop Error string { get -> error ?? "" }
  internal init(status ClipboardReadStatus, formats []string, error string = "") {
    this.status = status
    this.formats = Array.AsReadOnly[string](formats)
    this.error = error
  }
}

/// Contains an immutable owned file-path list copied from the native clipboard.
internal data struct ClipboardFiles {
  private let status ClipboardReadStatus
  private let paths IReadOnlyList[string]?
  private let error string?
  internal prop Status ClipboardReadStatus { get -> status }
  internal prop IsSuccess bool { get -> status == ClipboardReadStatus.Success }
  internal prop Paths IReadOnlyList[string] { get -> paths ?? Array.Empty[string]() }
  internal prop Error string { get -> error ?? "" }
  internal init(status ClipboardReadStatus, paths []string, error string = "") {
    this.status = status
    this.paths = Array.AsReadOnly[string](paths)
    this.error = error
  }
}

/// Contains encoded image bytes copied into managed ownership from the clipboard.
internal data struct ClipboardImage {
  private let status ClipboardReadStatus
  private let contentType string?
  private let bytes ReadOnlyMemory[uint8]
  private let error string?
  internal prop Status ClipboardReadStatus { get -> status }
  internal prop IsSuccess bool { get -> status == ClipboardReadStatus.Success }
  internal prop ContentType string { get -> contentType ?? "" }
  internal prop Bytes ReadOnlyMemory[uint8] { get -> bytes }
  internal prop Error string { get -> error ?? "" }
  internal init(status ClipboardReadStatus, contentType string = "", error string = "") {
    this.status = status
    this.contentType = contentType
    this.bytes = ReadOnlyMemory[uint8].Empty
    this.error = error
  }
  internal init(status ClipboardReadStatus, contentType string, bytes []uint8, error string = "") {
    this.status = status
    this.contentType = contentType
    this.bytes = ReadOnlyMemory[uint8](bytes)
    this.error = error
  }
}

/// Contains owned clipboard text and an explicit native outcome.
internal data struct ClipboardTextResult {
  private let status ClipboardReadStatus
  private let text string?
  private let error string?
  internal prop Status ClipboardReadStatus { get -> status }
  internal prop IsSuccess bool { get -> status == ClipboardReadStatus.Success }
  internal prop Text string { get -> text ?? "" }
  internal prop Error string { get -> error ?? "" }
  internal init(status ClipboardReadStatus, text string = "", error string = "") {
    this.status = status
    this.text = text
    this.error = error
  }
}

/// Reads and writes clipboard data asynchronously on an open window's UI thread.
public sealed class WindowClipboard {
  private let owner Window
  internal init(owner Window) { this.owner = owner }

  /// Reads bounded plain text from the clipboard.
  /// @param cancellationToken Cancels the wait and discards a late native result.
  /// @returns Owned text on success, or nil when empty, unavailable, too large, or failed.
  public func ReadTextAsync(cancellationToken CancellationToken = default(CancellationToken)) Task[string?] {
    owner.RequireClipboardThread("WindowClipboard.ReadTextAsync")
    if cancellationToken.IsCancellationRequested { return Task.FromCanceled[string?](cancellationToken) }
    if let embedded = owner.ClipboardEmbeddedHost {
      return waitForClipboard(embedded.HostReadClipboardTextAsync(cancellationToken), cancellationToken)
    }
    let result = owner.ClipboardHost.GetClipboardText()
    if cancellationToken.IsCancellationRequested { return Task.FromCanceled[string?](cancellationToken) }
    return Task.FromResult[string?](if result.Status == ClipboardReadStatus.Success { result.Text } else { nil })
  }

  /// Publishes plain text to the clipboard.
  /// @param value The text to publish.
  /// @param cancellationToken Cancels the wait and discards a late native result.
  /// @returns True when published, or false when unsupported, too large, or failed.
  public func WriteTextAsync(value string, cancellationToken CancellationToken = default(CancellationToken)) Task[bool] {
    owner.RequireClipboardThread("WindowClipboard.WriteTextAsync")
    if value == nil { throw ArgumentNullException("value") }
    if cancellationToken.IsCancellationRequested { return Task.FromCanceled[bool](cancellationToken) }
    if let embedded = owner.ClipboardEmbeddedHost {
      return waitForClipboard(embedded.HostWriteClipboardTextAsync(value, cancellationToken), cancellationToken)
    }
    let result = owner.ClipboardHost.SetClipboardText(value)
    if cancellationToken.IsCancellationRequested { return Task.FromCanceled[bool](cancellationToken) }
    return Task.FromResult(result.Status == DataTransferStatus.Success)
  }

  /// Queries available clipboard MIME representations without reading payload bytes.
  /// @param cancellationToken Cancels the wait and discards a late native result.
  /// @returns Available MIME format names, or an empty list when empty or unavailable.
  public func GetFormatsAsync(cancellationToken CancellationToken = default(CancellationToken)) Task[IReadOnlyList[string]] {
    owner.RequireClipboardThread("WindowClipboard.GetFormatsAsync")
    if cancellationToken.IsCancellationRequested { return Task.FromCanceled[IReadOnlyList[string]](cancellationToken) }
    if let embedded = owner.ClipboardEmbeddedHost {
      return waitForClipboard(embedded.HostGetClipboardFormatsAsync(cancellationToken), cancellationToken)
    }
    let result = ClipboardTransfer.Query()
    if cancellationToken.IsCancellationRequested { return Task.FromCanceled[IReadOnlyList[string]](cancellationToken) }
    return Task.FromResult[IReadOnlyList[string]](if result.Status == ClipboardReadStatus.Success { result.Formats } else { Array.Empty[string]() })
  }

  /// Copies requested available MIME alternatives and URI references from one native clipboard offer.
  /// @param contentTypes Exact MIME types to read, including text/uri-list for document references.
  /// @param cancellationToken Cancels the wait and discards a late native result.
  /// @returns Owned transfer data (including Intent), or nil when none matched, unavailable, too large, or failed.
  public func ReadAsync(contentTypes IReadOnlyList[string], cancellationToken CancellationToken = default(CancellationToken)) Task[TransferData?] {
    owner.RequireClipboardThread("WindowClipboard.ReadAsync")
    let types = ClipboardTransfer.ValidateTypes(contentTypes)
    if cancellationToken.IsCancellationRequested { return Task.FromCanceled[TransferData?](cancellationToken) }
    if let embedded = owner.ClipboardEmbeddedHost {
      return waitForClipboard(embedded.HostReadClipboardAsync(types, cancellationToken), cancellationToken)
    }
    let result = ClipboardTransfer.ReadTransfer(types)
    if cancellationToken.IsCancellationRequested { return Task.FromCanceled[TransferData?](cancellationToken) }
    return Task.FromResult[TransferData?](if result.Status == ClipboardReadStatus.Success { result.Data } else { nil })
  }

  /// Publishes every MIME alternative and URI reference in one native clipboard publication.
  /// @param data The immutable selection to publish without opening referenced documents.
  /// @param intent Copy or a supported deferred file-cut hint, never an instruction to delete source files.
  /// @param cancellationToken Cancels the wait and discards a late native result.
  /// @returns True when published, or false when unsupported, too large, denied, or failed.
  public func WriteAsync(data TransferData, intent ClipboardIntent = ClipboardIntent.Copy, cancellationToken CancellationToken = default(CancellationToken)) Task[bool] {
    owner.RequireClipboardThread("WindowClipboard.WriteAsync")
    if data == nil { throw ArgumentNullException("data") }
    if intent != ClipboardIntent.Copy && intent != ClipboardIntent.Cut { throw ArgumentOutOfRangeException("intent") }
    if intent == ClipboardIntent.Cut && data.Uris.Count == 0 { throw ArgumentException("Cut requires document references", "intent") }
    if data.Representations.Count == 0 && data.Uris.Count == 0 { throw ArgumentException("Clipboard publication requires data", "data") }
    if cancellationToken.IsCancellationRequested { return Task.FromCanceled[bool](cancellationToken) }
    if let embedded = owner.ClipboardEmbeddedHost {
      return waitForClipboard(embedded.HostWriteClipboardAsync(data, intent, cancellationToken), cancellationToken)
    }
    let result = ClipboardTransfer.WriteTransfer(data, intent)
    if cancellationToken.IsCancellationRequested { return Task.FromCanceled[bool](cancellationToken) }
    return Task.FromResult(result.Status == DataTransferStatus.Success)
  }

  internal func ReadTextSync() ClipboardTextResult {
    owner.RequireClipboardThread("WindowClipboard.ReadText")
    return owner.ClipboardHost.GetClipboardText()
  }

  internal func WriteTextSync(value string) ClipboardWriteResult {
    owner.RequireClipboardThread("WindowClipboard.WriteText")
    if value == nil { throw ArgumentNullException("value") }
    return owner.ClipboardHost.SetClipboardText(value)
  }

  private async func waitForClipboard[T](pending Task[T], cancellationToken CancellationToken) T {
    using let lifetime = CancellationTokenSource.CreateLinkedTokenSource(owner.Closed, cancellationToken)
    return await pending.WaitAsync(lifetime.Token).ConfigureAwait(false)
  }
}

/// Provides clipboard services on the window's owning UI thread.
public partial class Window {
  internal prop ClipboardHost WindowHost { get -> host!! }
  internal prop ClipboardEmbeddedHost EmbeddedWindowHost? { get -> embeddedHost }
  internal func RequireClipboardThread(operation string) {
    requireUiThread(operation)
    if !IsOpen || host == nil || host?.IsClosing == true {
      throw InvalidOperationException("Clipboard access requires an open window")
    }
  }
}
