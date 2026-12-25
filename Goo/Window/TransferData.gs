package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.IO
import System.Text
import System.Threading
import System.Threading.Tasks

/// Selects whether a file clipboard publication prefers copying or a deferred move.
public enum ClipboardIntent {
  /// Publishes references without requesting source removal.
  Copy;
  /// Requests a deferred file move where the native clipboard supports that intent.
  Cut;
}

internal enum DataTransferStatus { Success; Cancelled; Unsupported; TooLarge; Denied; Failed }
internal enum ClipboardReadStatus { Success; Empty; Unsupported; TooLarge; Failed }

/// Owns immutable bytes for one exact MIME representation of a selection.
public struct TransferRepresentation : IEquatable[TransferRepresentation] {
  private let contentType string?
  private let bytes []?uint8
  /// Gets the exact MIME type offered to native consumers.
  public prop ContentType string { get -> contentType ?? "" }
  /// Gets owned bytes that remain valid after clipboard replacement or window close.
  public prop Bytes ReadOnlyMemory[uint8] {
    get -> bytes != nil ? ReadOnlyMemory[uint8](bytes) : ReadOnlyMemory[uint8].Empty
  }
  internal prop Data []uint8 { get -> bytes ?? Array.Empty[uint8]() }

  /// Copies a bounded MIME representation into managed ownership.
  /// @param contentType A MIME type of at most 256 ASCII bytes, without control characters.
  /// @param bytes Encoded bytes, at most 64 MiB, without a text terminator.
  public init(contentType string, bytes ReadOnlyMemory[uint8]) {
    ValidateType(contentType)
    WinSubRange(bytes.Length <= ClipboardTransfer.MaxImageBytes, "bytes")
    this.contentType = contentType
    this.bytes = bytes.ToArray()
  }

  internal init(contentType string, bytes []uint8) {
    this.contentType = contentType
    this.bytes = bytes
  }

  /// Reports whether this representation has the same MIME type and byte sequence as another.
  public func Equals(other TransferRepresentation) bool ->
    String.Equals(ContentType, other.ContentType, StringComparison.Ordinal)
      && Bytes.Span.SequenceEqual(other.Bytes.Span)
  /// Reports whether this representation equals another object.
  public override func Equals(obj object?) bool -> obj is TransferRepresentation o && Equals(o)
  /// Returns a bounded O(1) hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(ContentType, Bytes.Length)

  shared {
    internal func ValidateType(value string) {
      ArgumentNullException.ThrowIfNull(value, "contentType")
      WinSubArg(value.Length > 0 && value.Length <= 256, "contentType",
        "MIME type exceeds its length budget")
      for c in value {
        WinSubArg(c >= char(32) && c <= char(126), "contentType", "MIME types must contain printable ASCII")
      }
      WinSubArg(MimeContentType.Parse(value).MediaType.IndexOf('/') > 0,
        "contentType", "MIME type requires a type and subtype")
    }
  }
}

/// Reports whether two transfer representations are equal.
public func (left TransferRepresentation) operator == (right TransferRepresentation) bool ->
  left.Equals(right)
/// Reports whether two transfer representations differ.
public func (left TransferRepresentation) operator != (right TransferRepresentation) bool ->
  !left.Equals(right)

internal data struct MimeContentType(MediaType string, CharSet string?) {
  shared {
    internal func Parse(value string) MimeContentType {
      ArgumentNullException.ThrowIfNull(value, "value")
      var i = skipSpace(value, 0)
      WinSubArg(i < value.Length, "value", "MIME type cannot be empty")
      let typePart = readToken(value, ref i, "Invalid MIME content type.")
      if i >= value.Length || value[i] != '/' { throw FormatException("Invalid MIME content type.") }
      i++
      let subtypePart = readToken(value, ref i, "Invalid MIME content type.")
      var charSet string?
      i = skipSpace(value, i)
      while i < value.Length {
        if value[i] != ';' { throw FormatException("Invalid MIME parameter separator.") }
        i = skipSpace(value, i + 1)
        if i >= value.Length { break }
        let pName = readToken(value, ref i, "Invalid MIME parameter name.")
        i = skipSpace(value, i)
        if i >= value.Length || value[i] != '=' { throw FormatException("Invalid MIME parameter.") }
        i = skipSpace(value, i + 1)
        if i >= value.Length { throw FormatException("Missing MIME parameter value.") }
        let pVal = value[i] == '"' ? readQuoted(value, ref i)
          : readToken(value, ref i, "Invalid MIME parameter value.")
        if pName.Equals("charset", StringComparison.OrdinalIgnoreCase) { charSet = pVal }
        i = skipSpace(value, i)
      }
      return MimeContentType("$typePart/$subtypePart", charSet)
    }

    private func readToken(v string, ref i int32, err string) string {
      let start = i
      while i < v.Length && v[i] > char(32) && v[i] < char(127) && "()<>@,;:\\\"/[]?=".IndexOf(v[i]) < 0 {
        i++
      }
      if i == start { throw FormatException(err) }
      return v.Substring(start, i - start)
    }

    private func readQuoted(v string, ref i int32) string {
      i++
      let sb = StringBuilder()
      while i < v.Length {
        let ch = v[i]
        i++
        if ch == '\\' {
          if i >= v.Length { throw FormatException("Unterminated MIME escape.") }
          sb.Append(v[i])
          i++
        } else if ch == '"' { return sb.ToString() }
        else { sb.Append(ch) }
      }
      throw FormatException("Unterminated MIME quoted string.")
    }

    private func skipSpace(v string, start int32) int32 {
      var i = start
      while i < v.Length && (v[i] == ' ' || v[i] == '\t') { i++ }
      return i
    }
  }
}

/// Owns MIME alternatives and an ordered document URI selection without reading document contents.
public class TransferData {
  private var intent ClipboardIntent
  /// Gets immutable MIME alternatives for the same logical selection.
  public prop Representations IReadOnlyList[TransferRepresentation] { get; }
  /// Gets document references, which do not imply local paths or persistent access grants.
  public prop Uris IReadOnlyList[Uri] { get; }
  /// Gets or initializes the native file-transfer hint, defaulting to Copy.
  public prop Intent ClipboardIntent {
    get -> intent
    init {
      WinSubRange(value == ClipboardIntent.Copy || value == ClipboardIntent.Cut, "value")
      intent = value
    }
  }

  /// Captures at most 128 representations, 64 MiB total bytes and 4096 bounded absolute URIs.
  /// @param representations Owned MIME alternatives with unique exact type names.
  /// @param uris Absolute document references in selection order, without a duplicate text/uri-list representation.
  public init(representations IReadOnlyList[TransferRepresentation], uris IReadOnlyList[Uri]) {
    ArgumentNullException.ThrowIfNull(representations, "representations")
    ArgumentNullException.ThrowIfNull(uris, "uris")
    WinSubRange(representations.Count <= 128, "representations")
    WinSubRange(uris.Count <= NativeFilePaths.MaxCount, "uris")
    let types = HashSet[string](StringComparer.Ordinal)
    let copied = [representations.Count]TransferRepresentation
    var total int64
    for i in 0 ... copied.Length {
      let item = representations[i]
      WinSubArg(!string.IsNullOrEmpty(item.ContentType), "representations", "Representations cannot be empty")
      WinSubArg(types.Add(item.ContentType), "representations", "MIME representations must be unique")
      total += item.Bytes.Length
      WinSubRange(total <= ClipboardTransfer.MaxImageBytes
        && !(item.ContentType.StartsWith("text/", StringComparison.Ordinal)
          && item.Bytes.Length > ClipboardTransfer.MaxTextBytes), "representations")
      copied[i] = item
    }
    WinSubArg(!(uris.Count > 0 && types.Contains("text/uri-list")), "representations",
      "Use Uris instead of a duplicate URI-list representation")
    let refs = [uris.Count]Uri
    var units int32
    for i in 0 ... refs.Length {
      let uri = uris[i]
      WinSubArg(uri != nil && uri.IsAbsoluteUri, "uris", "Document URIs must be absolute")
      let s = uri.AbsoluteUri
      WinSubRange(s.Length <= NativeFilePaths.MaxPathUnits && s.IndexOf(char(0)) < 0
        && s.Length <= NativeFilePaths.MaxTotalUnits - units, "uris")
      units += s.Length
      refs[i] = uri
    }
    Representations = Array.AsReadOnly[TransferRepresentation](copied)
    Uris = Array.AsReadOnly[Uri](refs)
  }

  shared {
    internal let Empty TransferData =
      TransferData(Array.Empty[TransferRepresentation](), Array.Empty[Uri]())

    /// Creates transfer data for an ordered selection of absolute local file paths without reading file contents.
    /// @param paths Absolute local file paths in selection order.
    /// @returns Owned transfer data with file URIs ready for clipboard or drag-and-drop publication.
    public func FromFiles(paths IReadOnlyList[string]) TransferData {
      ArgumentNullException.ThrowIfNull(paths, "paths")
      WinSubArg(paths.Count > 0, "paths", "A file transfer requires at least one path")
      WinSubRange(paths.Count <= NativeFilePaths.MaxCount, "paths", "File list exceeds 4096 paths")
      let validated = List[string](paths.Count)
      var (units, encoded) = (0, 0)
      for i in 0 ... paths.Count {
        let p = paths[i]
        WinSubArg(p != nil, "paths", "File paths cannot be null")
        try { NativeFilePaths.Add(validated, p, ref units) }
        catch (e NativePathLimitException) { throw ArgumentOutOfRangeException("paths", e.Message) }
        catch (e InvalidDataException) { throw ArgumentException(e.Message, "paths") }
        encoded += 9
        var start = 0
        while true {
          let slash = p.IndexOf('/', start)
          let seg = slash < 0 ? p.Substring(start) : p.Substring(start, slash - start)
          encoded += Uri.EscapeDataString(seg).Length
          if slash < 0 { break }
          encoded++
          start = slash + 1
        }
        WinSubRange(encoded <= NativeFilePaths.MaxTotalUnits, "paths", "Native URI list exceeds 1 MiB")
      }
      let uris = [validated.Count]Uri
      for i in 0 ... uris.Length { uris[i] = Uri(validated[i]) }
      return TransferData(Array.Empty[TransferRepresentation](), uris)
    }
  }
}

internal data struct ClipboardDataResult(status ClipboardReadStatus, data TransferData? = nil,
  intent ClipboardIntent = ClipboardIntent.Copy, error string = "") {
  internal prop Status ClipboardReadStatus { get -> status }
  internal prop IsSuccess bool { get -> status == ClipboardReadStatus.Success }
  internal prop Data TransferData { get -> data ?? TransferData.Empty }
  internal prop Intent ClipboardIntent { get -> intent }
  internal prop Error string { get -> WinSubCapStr(error, 1024) }
}

internal data struct ClipboardWriteResult(status DataTransferStatus, error string = "") {
  internal prop Status DataTransferStatus { get -> status }
  internal prop IsSuccess bool { get -> status == DataTransferStatus.Success }
  internal prop Error string { get -> WinSubCapStr(error, 1024) }
}

internal data struct ClipboardFormats(status ClipboardReadStatus, formats []string, error string = "") {
  private let list IReadOnlyList[string]? = Array.AsReadOnly[string](formats)
  internal prop Status ClipboardReadStatus { get -> status }
  internal prop IsSuccess bool { get -> status == ClipboardReadStatus.Success }
  internal prop Formats IReadOnlyList[string] { get -> list ?? Array.Empty[string]() }
  internal prop HasFiles bool { get -> ClipboardTransfer.FileFormat(Formats) != "" }
  internal prop HasImage bool { get -> ClipboardTransfer.ImageFormat(Formats) != "" }
  internal prop Error string { get -> error ?? "" }
}

internal data struct ClipboardFiles(status ClipboardReadStatus, paths []string, error string = "") {
  private let list IReadOnlyList[string]? = Array.AsReadOnly[string](paths)
  internal prop Status ClipboardReadStatus { get -> status }
  internal prop IsSuccess bool { get -> status == ClipboardReadStatus.Success }
  internal prop Paths IReadOnlyList[string] { get -> list ?? Array.Empty[string]() }
  internal prop Error string { get -> error ?? "" }
}

internal data struct ClipboardImage {
  private let contentType string?
  private let error string?
  internal prop Status ClipboardReadStatus { get; }
  internal prop IsSuccess bool { get -> Status == ClipboardReadStatus.Success }
  internal prop ContentType string { get -> contentType ?? "" }
  internal prop Bytes ReadOnlyMemory[uint8] { get; }
  internal prop Error string { get -> error ?? "" }

  internal init(status ClipboardReadStatus, contentType string = "", error string = "") {
    Status = status
    this.contentType = contentType
    Bytes = ReadOnlyMemory[uint8].Empty
    this.error = error
  }

  internal init(status ClipboardReadStatus, contentType string, bytes []uint8, error string = "") {
    Status = status
    this.contentType = contentType
    Bytes = ReadOnlyMemory[uint8](bytes)
    this.error = error
  }
}

internal data struct ClipboardTextResult(status ClipboardReadStatus, text string = "", error string = "") {
  internal prop Status ClipboardReadStatus { get -> status }
  internal prop IsSuccess bool { get -> status == ClipboardReadStatus.Success }
  internal prop Text string { get -> text ?? "" }
  internal prop Error string { get -> error ?? "" }
}

/// Reads and writes clipboard data asynchronously on an open window's UI thread.
public class WindowClipboard {
  private let owner Window
  internal init(owner Window) { this.owner = owner }
  /// Reads bounded plain text from the clipboard.
  /// @param cancellationToken Cancels the wait and discards a late native result.
  /// @returns Owned text on success, or nil when empty, unavailable, too large, or failed.
  public func ReadTextAsync(cancellationToken CancellationToken = default(CancellationToken)) Task[string?] ->
    runClip[string?]("WindowClipboard.ReadTextAsync", cancellationToken,
      e -> e.HostReadClipboardTextAsync(cancellationToken), () -> {
        let r = owner.ClipboardHost.GetClipboardText()
        return r.IsSuccess ? r.Text : nil
      })

  /// Publishes plain text to the clipboard.
  public func WriteTextAsync(value string,
    cancellationToken CancellationToken = default(CancellationToken)) Task[bool] {
    owner.RequireClipboardThread("WindowClipboard.WriteTextAsync")
    ArgumentNullException.ThrowIfNull(value, "value")
    return runClipValidated[bool](cancellationToken,
      e -> e.HostWriteClipboardTextAsync(value, cancellationToken),
      () -> owner.ClipboardHost.SetClipboardText(value).IsSuccess)
  }

  /// Queries available clipboard MIME representations without reading payload bytes.
  public func GetFormatsAsync(
    cancellationToken CancellationToken = default(CancellationToken)) Task[IReadOnlyList[string]] ->
    runClip[IReadOnlyList[string]]("WindowClipboard.GetFormatsAsync", cancellationToken,
      e -> e.HostGetClipboardFormatsAsync(cancellationToken), () -> {
        let r = ClipboardTransfer.Query()
        return r.IsSuccess ? r.Formats : Array.Empty[string]()
      })

  /// Copies requested available MIME alternatives and URI references from one native offer.
  public func ReadAsync(contentTypes IReadOnlyList[string],
    cancellationToken CancellationToken = default(CancellationToken)) Task[TransferData?] {
    owner.RequireClipboardThread("WindowClipboard.ReadAsync")
    let types = ClipboardTransfer.ValidateTypes(contentTypes)
    return runClipValidated[TransferData?](cancellationToken,
      e -> e.HostReadClipboardAsync(types, cancellationToken), () -> {
        let r = ClipboardTransfer.ReadTransfer(types)
        return r.IsSuccess ? r.Data : nil
      })
  }

  /// Publishes every MIME alternative and URI reference in one native clipboard publication.
  public func WriteAsync(data TransferData, intent ClipboardIntent = ClipboardIntent.Copy,
    cancellationToken CancellationToken = default(CancellationToken)) Task[bool] {
    owner.RequireClipboardThread("WindowClipboard.WriteAsync")
    ArgumentNullException.ThrowIfNull(data, "data")
    WinSubRange(intent == ClipboardIntent.Copy || intent == ClipboardIntent.Cut, "intent")
    WinSubArg(!(intent == ClipboardIntent.Cut && data.Uris.Count == 0),
      "intent", "Cut requires document references")
    WinSubArg(data.Representations.Count > 0 || data.Uris.Count > 0,
      "data", "Clipboard publication requires data")
    return runClipValidated[bool](cancellationToken,
      e -> e.HostWriteClipboardAsync(data, intent, cancellationToken),
      () -> ClipboardTransfer.WriteTransfer(data, intent).IsSuccess)
  }

  internal func WriteTextSync(value string) ClipboardWriteResult {
    owner.RequireClipboardThread("WindowClipboard.WriteText")
    ArgumentNullException.ThrowIfNull(value, "value")
    return owner.ClipboardHost.SetClipboardText(value)
  }

  private func runClip[T any](op string, ct CancellationToken,
    embedded Func[EmbeddedWindowHost, Task[T]], native Func[T]) Task[T] {
    owner.RequireClipboardThread(op)
    return runClipValidated[T](ct, embedded, native)
  }

  private func runClipValidated[T any](ct CancellationToken,
    embedded Func[EmbeddedWindowHost, Task[T]], native Func[T]) Task[T] {
    if ct.IsCancellationRequested { return Task.FromCanceled[T](ct) }
    if let host = owner.ClipboardEmbeddedHost { return waitForClipboard(embedded(host), ct) }
    let res = native()
    return ct.IsCancellationRequested ? Task.FromCanceled[T](ct) : Task.FromResult[T](res)
  }

  private async func waitForClipboard[T any](pending Task[T], ct CancellationToken) Task[T] {
    using let life = CancellationTokenSource.CreateLinkedTokenSource(owner.Closed, ct)
    return await pending.WaitAsync(life.Token).ConfigureAwait(false)
  }
}

/// Hosts a Goo tree on one process-wide UI thread.
/// After Open or Attach, only RequestClose is safe from another thread. Use Application.Post or Application.InvokeAsync to marshal work to the UI thread.
/// Each instance has one lifetime. Create a new Window after closing.
/// A Cell or retained builder that reads a property in Build rebuilds when that property changes.
/// Event handlers and timers rebuild the Cell that adds them, except MetricsChanged and FramePresented handlers.
public partial class Window {
  internal prop ClipboardHost WindowHost { get -> host!! }
  internal prop ClipboardEmbeddedHost EmbeddedWindowHost? { get -> embeddedHost }
  internal func RequireClipboardThread(operation string) {
    requireUiThread(operation)
    WinSubCheck(openHost != nil, "Clipboard access requires an open window")
  }
}
