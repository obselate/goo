package Goo

import System
import System.Collections.Generic
import System.Text

/// Selects whether a file clipboard publication prefers copying or a deferred move.
public enum ClipboardIntent {
    /// Publishes references without requesting source removal.
    Copy;
    /// Requests a deferred file move where the native clipboard supports that intent.
    Cut;
}

/// Reports a native data publication outcome without throwing for platform failures.
internal enum DataTransferStatus {
    /// Every requested representation was published.
    Success;
    /// The transfer was cancelled before completion.
    Cancelled;
    /// The host cannot provide the requested transfer or intent.
    Unsupported;
    /// The transfer exceeds a native or managed data budget.
    TooLarge;
    /// The operating system denied access to the transfer.
    Denied;
    /// A native transfer operation failed.
    Failed;
}

/// Owns immutable bytes for one exact MIME representation of a selection.
public struct TransferRepresentation : IEquatable[TransferRepresentation] {
    private let contentType string?
    private let bytes []?uint8
    /// Gets the exact MIME type offered to native consumers.
    public prop ContentType string { get -> contentType ?? "" }
    /// Gets owned bytes that remain valid after clipboard replacement or window close.
    public prop Bytes ReadOnlyMemory[uint8] { get -> if let b = bytes { ReadOnlyMemory[uint8](b) } else { ReadOnlyMemory[uint8].Empty } }
    internal prop Data []uint8 { get -> bytes ?? Array.Empty[uint8]() }

    /// Copies a bounded MIME representation into managed ownership.
    /// @param contentType A MIME type of at most 256 ASCII bytes, without control characters.
    /// @param bytes Encoded bytes, at most 64 MiB, without a text terminator.
    public init(contentType string, bytes ReadOnlyMemory[uint8]) {
        ValidateType(contentType)
        if bytes.Length > ClipboardTransfer.MaxImageBytes { throw ArgumentOutOfRangeException("bytes") }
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
    public override func Equals(obj object?) bool -> if obj is TransferRepresentation other { Equals(other) } else { false }

    /// Returns a bounded O(1) hash code consistent with value equality.
    public override func GetHashCode() int32 -> HashCode.Combine(ContentType, Bytes.Length)

    shared {
        internal func ValidateType(value string) {
            if value == nil { throw ArgumentNullException("contentType") }
            if value.Length == 0 || value.Length > 256 { throw ArgumentException("MIME type exceeds its length budget", "contentType") }
            for c in value {
                if c < char(32) || c > char(126) { throw ArgumentException("MIME types must contain printable ASCII", "contentType") }
            }
            let parsed = MimeContentType.Parse(value)
            if parsed.MediaType.IndexOf('/') <= 0 { throw ArgumentException("MIME type requires a type and subtype", "contentType") }
        }
    }
}

/// Reports whether two transfer representations are equal.
public func (left TransferRepresentation) operator == (right TransferRepresentation) bool -> left.Equals(right)

/// Reports whether two transfer representations differ.
public func (left TransferRepresentation) operator != (right TransferRepresentation) bool -> !left.Equals(right)

internal data struct MimeContentType(MediaType string, CharSet string?) {
    shared {
        internal func Parse(value string) MimeContentType {
            if value == nil { throw ArgumentNullException("value") }
            if value.Length == 0 { throw ArgumentException("MIME type cannot be empty", "value") }
            var index = SkipSpace(value, 0)
            if index >= value.Length { throw ArgumentException("MIME type cannot be empty", "value") }
            let typeStart = index
            while index < value.Length && IsTokenChar(value[index]) { index++ }
            if index == typeStart || index >= value.Length || value[index] != '/' {
                throw FormatException("Invalid MIME content type.")
            }
            let typePart = value.Substring(typeStart, index - typeStart)
            index++
            let subtypeStart = index
            while index < value.Length && IsTokenChar(value[index]) { index++ }
            if index == subtypeStart { throw FormatException("Invalid MIME content type.") }
            let subtypePart = value.Substring(subtypeStart, index - subtypeStart)
            let mediaType = typePart + "/" + subtypePart
            var charSet string?
            index = SkipSpace(value, index)
            while index < value.Length {
                if value[index] != ';' { throw FormatException("Invalid MIME parameter separator.") }
                index = SkipSpace(value, index + 1)
                if index >= value.Length { break }
                let nameStart = index
                while index < value.Length && IsTokenChar(value[index]) { index++ }
                if index == nameStart { throw FormatException("Invalid MIME parameter name.") }
                let paramName = value.Substring(nameStart, index - nameStart)
                index = SkipSpace(value, index)
                if index >= value.Length || value[index] != '=' { throw FormatException("Invalid MIME parameter.") }
                index = SkipSpace(value, index + 1)
                if index >= value.Length { throw FormatException("Missing MIME parameter value.") }
                var paramValue string
                if value[index] == '"' {
                    index++
                    let builder = StringBuilder()
                    var closed = false
                    while index < value.Length {
                        let ch = value[index]
                        index++
                        if ch == '\\' {
                            if index >= value.Length { throw FormatException("Unterminated MIME escape.") }
                            builder.Append(value[index])
                            index++
                        } else if ch == '"' {
                            closed = true
                            break
                        } else {
                            builder.Append(ch)
                        }
                    }
                    if !closed { throw FormatException("Unterminated MIME quoted string.") }
                    paramValue = builder.ToString()
                } else {
                    let valueStart = index
                    while index < value.Length && IsTokenChar(value[index]) { index++ }
                    if index == valueStart { throw FormatException("Invalid MIME parameter value.") }
                    paramValue = value.Substring(valueStart, index - valueStart)
                }
                if paramName.Equals("charset", StringComparison.OrdinalIgnoreCase) {
                    charSet = paramValue
                }
                index = SkipSpace(value, index)
            }
            return MimeContentType(mediaType, charSet)
        }

        private func SkipSpace(value string, start int32) int32 {
            var i = start
            while i < value.Length && (value[i] == ' ' || value[i] == '\t') { i++ }
            return i
        }

        private func IsTokenChar(ch char) bool {
            if ch <= char(32) || ch >= char(127) { return false }
            return ch != '(' && ch != ')' && ch != '<' && ch != '>' && ch != '@'
                && ch != ',' && ch != ';' && ch != ':' && ch != '\\' && ch != '"'
                && ch != '/' && ch != '[' && ch != ']' && ch != '?' && ch != '='
        }
    }
}

/// Owns MIME alternatives and an ordered document URI selection without reading document contents.
public sealed class TransferData {
    private let representations IReadOnlyList[TransferRepresentation]
    private let uris IReadOnlyList[Uri]
    private var intent ClipboardIntent
    /// Gets immutable MIME alternatives for the same logical selection.
    public prop Representations IReadOnlyList[TransferRepresentation] { get -> representations }
    /// Gets document references, which do not imply local paths or persistent access grants.
    public prop Uris IReadOnlyList[Uri] { get -> uris }
    /// Gets or initializes the native file-transfer hint, defaulting to Copy.
    public prop Intent ClipboardIntent {
        get -> intent
        init {
            if value != ClipboardIntent.Copy && value != ClipboardIntent.Cut {
                throw ArgumentOutOfRangeException("value")
            }
            intent = value
        }
    }

    /// Captures at most 128 representations, 64 MiB total bytes and 4096 bounded absolute URIs.
    /// @param representations Owned MIME alternatives with unique exact type names.
    /// @param uris Absolute document references in selection order, without a duplicate text/uri-list representation.
    public init(representations IReadOnlyList[TransferRepresentation], uris IReadOnlyList[Uri]) {
        if representations == nil { throw ArgumentNullException("representations") }
        if uris == nil { throw ArgumentNullException("uris") }
        if representations.Count > 128 { throw ArgumentOutOfRangeException("representations") }
        if uris.Count > NativeFilePaths.MaxCount { throw ArgumentOutOfRangeException("uris") }
        let types = HashSet[string](StringComparer.Ordinal)
        let copied = [representations.Count]TransferRepresentation
        var total int64
        for i in 0 ... copied.Length {
            let item = representations[i]
            if string.IsNullOrEmpty(item.ContentType) { throw ArgumentException("Representations cannot be empty", "representations") }
            if !types.Add(item.ContentType) { throw ArgumentException("MIME representations must be unique", "representations") }
            total += item.Bytes.Length
            if total > ClipboardTransfer.MaxImageBytes { throw ArgumentOutOfRangeException("representations") }
            if item.ContentType.StartsWith("text/", StringComparison.Ordinal) && item.Bytes.Length > ClipboardTransfer.MaxTextBytes {
                throw ArgumentOutOfRangeException("representations")
            }
            copied[i] = item
        }
        if uris.Count > 0 && types.Contains("text/uri-list") { throw ArgumentException("Use Uris instead of a duplicate URI-list representation", "representations") }
        let references = [uris.Count]Uri
        var units int32
        for i in 0 ... references.Length {
            let uri = uris[i]
            if uri == nil || !uri.IsAbsoluteUri { throw ArgumentException("Document URIs must be absolute", "uris") }
            let value = uri.AbsoluteUri
            if value.Length > NativeFilePaths.MaxPathUnits || value.IndexOf(char(0)) >= 0
                || value.Length > NativeFilePaths.MaxTotalUnits - units { throw ArgumentOutOfRangeException("uris") }
            units += value.Length
            references[i] = uri
        }
        this.representations = Array.AsReadOnly[TransferRepresentation](copied)
        this.uris = Array.AsReadOnly[Uri](references)
    }

    shared {
        internal let Empty TransferData = TransferData(Array.Empty[TransferRepresentation](), Array.Empty[Uri]())

        /// Creates transfer data for an ordered selection of absolute local file paths without reading file contents.
        /// @param paths Absolute local file paths in selection order.
        /// @returns Owned transfer data with file URIs ready for clipboard or drag-and-drop publication.
        public func FromFiles(paths IReadOnlyList[string]) TransferData {
            if paths == nil { throw ArgumentNullException("paths") }
            if paths.Count == 0 { throw ArgumentException("A file transfer requires at least one path", "paths") }
            if paths.Count > NativeFilePaths.MaxCount { throw ArgumentOutOfRangeException("paths", "File list exceeds 4096 paths") }
            let validated = List[string](paths.Count)
            var units int32 = 0
            var encodedUnits int32 = 0
            for i in 0 ... paths.Count {
                let path = paths[i]
                if path == nil { throw ArgumentException("File paths cannot be null", "paths") }
                try {
                    NativeFilePaths.Add(validated, path, ref units)
                } catch (error NativePathLimitException) {
                    throw ArgumentOutOfRangeException("paths", error.Message)
                } catch (error System.IO.InvalidDataException) {
                    throw ArgumentException(error.Message, "paths")
                }
                encodedUnits += 9
                var start = 0
                while true {
                    let slash = path.IndexOf('/', start)
                    let segment = if slash < 0 { path.Substring(start) } else { path.Substring(start, slash - start) }
                    encodedUnits += Uri.EscapeDataString(segment).Length
                    if slash < 0 { break }
                    encodedUnits++
                    start = slash + 1
                }
                if encodedUnits > NativeFilePaths.MaxTotalUnits {
                    throw ArgumentOutOfRangeException("paths", "Native URI list exceeds 1 MiB")
                }
            }
            let uris = [validated.Count]Uri
            for i in 0 ... uris.Length { uris[i] = Uri(validated[i]) }
            return TransferData(Array.Empty[TransferRepresentation](), uris)
        }
    }
}

/// Contains an owned multi-format clipboard snapshot and its file-transfer intent.
internal data struct ClipboardDataResult {
    private let status ClipboardReadStatus
    private let data TransferData?
    private let intent ClipboardIntent
    private let error string?

    internal prop Status ClipboardReadStatus { get -> status }
    internal prop IsSuccess bool { get -> status == ClipboardReadStatus.Success }
    internal prop Data TransferData { get -> data ?? TransferData.Empty }
    internal prop Intent ClipboardIntent { get -> intent }
    internal prop Error string { get -> error ?? "" }

    internal init(status ClipboardReadStatus, data TransferData? = nil, intent ClipboardIntent = ClipboardIntent.Copy, error string = "") {
        this.status = status
        this.data = data ?? TransferData.Empty
        this.intent = intent
        this.error = if error.Length > 1024 { error.Substring(0, 1024) } else { error }
    }
}

/// Reports whether all requested clipboard representations were published.
internal data struct ClipboardWriteResult {
    private let status DataTransferStatus
    private let error string?

    internal prop Status DataTransferStatus { get -> status }
    internal prop IsSuccess bool { get -> status == DataTransferStatus.Success }
    internal prop Error string { get -> error ?? "" }

    internal init(status DataTransferStatus, error string = "") {
        this.status = status
        this.error = if error.Length > 1024 { error.Substring(0, 1024) } else { error }
    }
}
