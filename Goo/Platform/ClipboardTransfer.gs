package Goo

import System
import System.Buffers.Binary
import System.Collections.Generic
import System.Globalization
import System.IO
import System.Linq
import System.Runtime.CompilerServices
import System.Runtime.ExceptionServices
import System.Runtime.InteropServices
import System.Text
import System.Threading

@StructLayout(LayoutKind.Sequential)
internal data struct WinFmt(Format uint16, TargetDevice nint = default(nint),
  Aspect uint32 = 1u, Index int32 = -1, Medium uint32 = 0u) { }

@StructLayout(LayoutKind.Sequential)
internal data struct WinMed(Medium uint32 = 0u, Value nint = default(nint),
  Owner nint = default(nint)) { }

internal class ClipboardLimitException(message string) : Exception(message) { }
internal class NativePathLimitException(message string) : Exception(message) { }

internal sealed class WinTxEx(op string, res int32)
  : IOException(op + " failed: 0x" + uint32(res).ToString("X8", CultureInfo.InvariantCulture)) {
  internal let Status DataTransferStatus = res == int32(0x80070005u) ? DataTransferStatus.Denied
    : res == int32(0x80010106u) || res == int32(0x80004001u) ? DataTransferStatus.Unsupported
    : DataTransferStatus.Failed
}

internal shared class NativeFilePaths {
  internal const MaxCount int32 = 4096
  internal const MaxPathUnits int32 = 32768
  internal const MaxTotalUnits int32 = 1048576
  internal const MaxUtf8Bytes int32 = 131072

  internal func Add(paths List[string], path string, ref units int32) {
    Validate(path, paths.Count, ref units)
    paths.Add(path)
  }

  internal func Validate(path string, count int32, ref units int32) {
    if path.IndexOf(char(0)) >= 0 || !Path.IsPathFullyQualified(path) {
      throw InvalidDataException("File paths must be absolute and contain no NUL")
    }
    if count >= MaxCount || path.Length > MaxPathUnits || path.Length > MaxTotalUnits - units {
      throw NativePathLimitException("File list exceeds its path-count or text budget")
    }
    units += path.Length
  }
}

internal shared class ClipboardBitmap {
  internal func DibHeader(b []uint8, masks6 bool) (uint32, int32, uint32, int64) {
    let hdr = BinaryPrimitives.ReadUInt32LittleEndian(b.AsSpan(14))
    let bits = int32(BinaryPrimitives.ReadUInt16LittleEndian(b.AsSpan(28)))
    let comp = BinaryPrimitives.ReadUInt32LittleEndian(b.AsSpan(30))
    let used = BinaryPrimitives.ReadUInt32LittleEndian(b.AsSpan(46))
    let colors = used != 0u ? int64(used) : bits <= 8 ? int64(1 << bits) : 0L
    if bits <= 8 && colors > int64(1 << bits) { throw InvalidDataException("BMP palette exceeds bit depth") }
    let masks = hdr == 40u && comp == 3u ? 12 : masks6 && hdr == 40u && comp == 6u ? 16 : 0
    return (hdr, bits, comp, 14 + int64(hdr) + masks + colors * 4)
  }

  internal func ToPng(b []uint8) []uint8 {
    if b.Length < 54 || b[0] != uint8(66) || b[1] != uint8(77) { throw InvalidDataException("Invalid BMP") }
    let (hdr, bits, comp, minOff) = DibHeader(b, false)
    if hdr < 40u || int64(hdr) + 14 > b.Length { throw InvalidDataException("Unsupported BMP header") }
    let w = int32(BinaryPrimitives.ReadUInt32LittleEndian(b.AsSpan(18)))
    let sh = int32(BinaryPrimitives.ReadUInt32LittleEndian(b.AsSpan(22)))
    if sh == int32.MinValue { throw ClipboardLimitException("Native bitmap height too large") }
    let h = Math.Abs(sh)
    ValidateDimensions(w, h)
    if b[26] != uint8(1) || b[27] != uint8(0)
      || (bits != 1 && bits != 4 && bits != 8 && bits != 16 && bits != 24 && bits != 32)
      || (comp != 0u && comp != 3u) { throw InvalidDataException("Unsupported BMP encoding") }
    let off = int64(BinaryPrimitives.ReadUInt32LittleEndian(b.AsSpan(10)))
    let stride = (int64(w) * bits + 31) / 32 * 4
    if off < minOff || off + stride * h > b.Length { throw InvalidDataException("BMP truncated") }
    using let img = NativeImage.Decode(b)
    if img.Width != w || img.Height != h { throw InvalidDataException("BMP raster differs from header") }
    return ImageSource.EncodePng(w, h, img.Pixels, false, ClipboardTransfer.MaxImageBytes)
  }

  internal func ValidateDimensions(w int32, h int32) {
    if w <= 0 || h <= 0 || w > 8192 || h > 8192 || int64(w) * h * 4 > ClipboardTransfer.MaxImageBytes {
      throw ClipboardLimitException("Native clipboard bitmap exceeds 8192px or 64 MiB RGBA")
    }
  }
}

internal sealed class ClipPub {
  internal let Items IReadOnlyList[TransferRepresentation]
  internal let Pins []GCHandle
  internal var Handle GCHandle
  private var disposed bool

  internal init(items IReadOnlyList[TransferRepresentation]) {
    Items = items
    Pins = [items.Count]GCHandle
    try {
      for i in 0 ... items.Count { Pins[i] = GCHandle.Alloc(items[i].Data, GCHandleType.Pinned) }
      Handle = GCHandle.Alloc(this)
    } catch (err Exception) {
      Dispose()
      ExceptionDispatchInfo.Capture(err).Throw()
    }
  }

  internal func Dispose() {
    if disposed { return }
    disposed = true
    for i in 0 ... Pins.Length { WinApi.FreeGC(ref Pins[i]) }
    WinApi.FreeGC(ref Handle)
  }
}

internal unsafe shared class ClipboardTransfer {
  internal const MaxImageBytes int32 = 67108864
  internal const MaxFileListBytes int32 = 1048576
  internal const MaxTextBytes int32 = 16777216
  private const UriList string = "text/uri-list"
  private const GnomeFiles string = "x-special/gnome-copied-files"
  private const KdeCut string = "application/x-kde-cutselection"
  private const MacPfx string = "io.github.obselate.goo.mime."
  private const EmptyFmt string = "Goo Empty MIME Types"
  private let dataObjId []uint8 = Guid("0000010e-0000-0000-c000-000000000046").ToByteArray()
  private let winImgLim ImageDecodeOptions = ImageDecodeOptions{ MaxEncodedBytes: MaxImageBytes }
  private let utf8 UTF8Encoding = UTF8Encoding(false, true)
  private let uni UnicodeEncoding = UnicodeEncoding(false, false, true)
  private let imgTypes []string = []string{"image/png", "image/jpeg", "image/gif", "image/bmp", "image/tiff"}
  private var clipGen int64

  @DllImport("ole32.dll", EntryPoint: "OleInitialize") internal func WinOleInit(r nint) int32;
  @DllImport("ole32.dll", EntryPoint: "OleUninitialize") internal func WinOleUninit();
  @DllImport("ole32.dll", EntryPoint: "OleSetClipboard") private func WinOleSet(o nint) int32;
  @DllImport("ole32.dll", EntryPoint: "OleGetClipboard") private func WinOleGet(out o nint) int32;
  @DllImport("ole32.dll", EntryPoint: "OleFlushClipboard") private func WinOleFlush() int32;
  @DllImport("ole32.dll", EntryPoint: "OleIsCurrentClipboard") private func WinOleCur(o nint) int32;
  @DllImport("ole32.dll", EntryPoint: "ReleaseStgMedium") private func WinRelMed(ref m WinMed);
  @DllImport("shell32.dll", EntryPoint: "SHCreateDataObject")
  private func WinCreateDO(f nint, c uint32, ch nint, inn nint, id nint, out r nint) int32;
  @DllImport("shell32.dll", EntryPoint: "DragQueryFileW", CharSet: CharSet.Unicode, SetLastError: true)
  private func WinDropFile(drop nint, idx uint32, buf nint, cap uint32) uint32;
  @DllImport("kernel32.dll", EntryPoint: "GlobalAlloc", SetLastError: true)
  private func WinGAlloc(fl uint32, sz nuint) nint;
  @DllImport("kernel32.dll", EntryPoint: "GlobalFree") private func WinGFree(m nint) nint;
  @DllImport("kernel32.dll", EntryPoint: "GlobalSize", SetLastError: true)
  private func WinGSize(m nint) nuint;
  @DllImport("kernel32.dll", EntryPoint: "GlobalLock", SetLastError: true)
  private func WinGLock(m nint) nint;
  @DllImport("kernel32.dll", EntryPoint: "GlobalUnlock") private func WinGUnlock(m nint) int32;
  @DllImport("user32.dll", EntryPoint: "GetClipboardFormatNameW", CharSet: CharSet.Unicode)
  private func WinFmtName(fmt uint32, name *char, cap int32) int32;

  private func Reg(n string) uint32 -> WinApi.RegClipFmt(n)
  private func Lim(m string) Exception -> ClipboardLimitException(m)
  private func Inv(m string) Exception -> InvalidDataException(m)
  private func Io(m string) Exception -> IOException(m)
  private func Unsup(m string) Exception -> NotSupportedException(m)
  private func FmtRes(s ClipboardReadStatus, f []string, e string = "") ClipboardFormats ->
    ClipboardFormats(s, f, e)
  private func FmtList(l List[string]) ClipboardFormats ->
    FmtRes(l.Count == 0 ? ClipboardReadStatus.Empty : ClipboardReadStatus.Success, l.ToArray())
  private func FileList(l List[string]) ClipboardFiles ->
    ClipboardFiles(l.Count == 0 ? ClipboardReadStatus.Empty : ClipboardReadStatus.Success, l.ToArray())
  private func WRes(s DataTransferStatus, e string = "") ClipboardWriteResult -> ClipboardWriteResult(s, e)
  private func DRes(s ClipboardReadStatus, e string = "") ClipboardDataResult ->
    ClipboardDataResult(s, error: e)

  private func AddFmt(fmts List[string], name string) {
    if name == "" || HasFmt(fmts, name) { return }
    if fmts.Count == 128 { throw Lim("Clipboard exceeds 128 MIME types") }
    fmts.Add(name)
  }

  internal func ReadMimePtrs(ptr nint, count int32) List[string] {
    let list = List[string](count)
    for i in 0 ... count {
      let v = BoundedUtf8(Marshal.ReadIntPtr(ptr, i * nint.Size), 256)
      if !list.Contains(v) { list.Add(v) }
    }
    return list
  }

  private func RunFmt(fn Func[ClipboardFormats]) ClipboardFormats {
    try { return fn() }
    catch (e Exception) {
      if ErrReadStatus(e, false) is ClipboardReadStatus st { return FmtRes(st, []string{}, e.Message) }
      rethrow
    }
  }
  private func RunRead(fn Func[ClipboardDataResult]) ClipboardDataResult {
    try { return fn() }
    catch (e Exception) {
      if ErrReadStatus(e, true) is ClipboardReadStatus st { return DRes(st, e.Message) }
      rethrow
    }
  }
  private func RunWrite(invUnsup bool, fn Func[ClipboardWriteResult]) ClipboardWriteResult {
    try { return fn() }
    catch (e Exception) {
      if WriteErrStatus(e, true, invUnsup) is DataTransferStatus st { return WRes(st, e.Message) }
      rethrow
    }
  }

  internal func TextFits(v string) bool ->
    v.Length <= MaxTextBytes && Encoding.UTF8.GetByteCount(v) <= MaxTextBytes
  internal func FileFormat(fmts IReadOnlyList[string]) string ->
    HasFmt(fmts, UriList) ? UriList : HasFmt(fmts, GnomeFiles) ? GnomeFiles : ""

  internal func ImageFormat(fmts IReadOnlyList[string]) string {
    for p in imgTypes { if (p != "image/tiff" || PlatOs.Mac) && HasFmt(fmts, p) { return p } }
    return ""
  }

  internal func ValidateTypes(cts IReadOnlyList[string]) []string {
    ArgumentNullException.ThrowIfNull(cts)
    if cts.Count > 128 { throw ArgumentOutOfRangeException("contentTypes") }
    let types = [cts.Count]string
    let seen = HashSet[string](StringComparer.Ordinal)
    for i in 0 ... types.Length {
      let v = cts[i]
      TransferRepresentation.ValidateType(v)
      if !seen.Add(v) { throw ArgumentException("Requested MIME types must be unique", "contentTypes") }
      types[i] = v
    }
    return types
  }

  internal func MimeBudget(ct string, total int64) int32 ->
    Math.Min(ct == UriList ? MaxFileListBytes
      : (ct.StartsWith("text/", StringComparison.Ordinal) ? MaxTextBytes : MaxImageBytes),
      int32(MaxImageBytes - total))

  internal func Query() ClipboardFormats {
    if PlatOs.Win { return WinQuery(nint(0)) }
    if PlatOs.Mac { return MacQuery(nint(0)) }
    if !PlatOs.Lin { return FmtRes(ClipboardReadStatus.Unsupported, []string{}) }
    SDL.SDL_ClearError()
    var count nuint
    let native = SDL.SDL_GetClipboardMimeTypes(&count)
    try {
      let err = SDL.GetErrorS() ?? ""
      if native == nil && err != "" { return FmtRes(ClipboardReadStatus.Failed, []string{}, err) }
      if count > nuint(128) { throw Lim("Clipboard exceeds 128 MIME types") }
      return FmtList(ReadMimePtrs(nint(native), int32(count)))
    } catch (e Exception) {
      return FmtRes(e is ClipboardLimitException
        ? ClipboardReadStatus.TooLarge : ClipboardReadStatus.Failed, []string{}, e.Message)
    } finally { SDL.Free(*void(native)) }
  }

  internal func ParseFiles(value string, gnome bool) ClipboardFiles {
    let paths = List[string]()
    var units = 0
    using let lines = StringReader(value.TrimEnd(char(0)))
    if gnome {
      let op = lines.ReadLine()
      if op != "copy" && op != "cut" { throw Inv("Invalid GNOME file-list operation") }
    }
    while let line = lines.ReadLine() {
      if line.Length == 0 || line[0] == '#' { continue }
      if !line.StartsWith("file:", StringComparison.OrdinalIgnoreCase)
        || !Uri.TryCreate(line, UriKind.Absolute, out var uri) || !uri.IsFile || uri.Query != ""
        || uri.Fragment != "" || (uri.Host != "" && !String.Equals(uri.Host, "localhost",
          StringComparison.OrdinalIgnoreCase)) { throw Inv("File lists must contain local file URIs") }
      NativeFilePaths.Add(paths, (uri.Host == "" ? uri : Uri("file://" + uri.AbsolutePath)).LocalPath,
        ref units)
    }
    return FileList(paths)
  }

  internal func BoundedUtf8(value nint, limit int32) string {
    if value == nint(0) { return "" }
    let len = WinApi.Utf8Len(value, limit)
    if len > limit { throw Lim("Native clipboard string exceeds limit") }
    return Marshal.PtrToStringUTF8(value, len)
  }

  internal func EncodeLocalUris(uris IReadOnlyList[Uri]) string {
    let sb = StringBuilder()
    var units = 0
    for i in 0 ... uris.Count {
      LocalPath(uris[i], i, ref units)
      sb.Append(uris[i].AbsoluteUri).Append("\r\n")
      if sb.Length > MaxFileListBytes - 5 { throw Lim("Clipboard URI list exceeds 1 MiB") }
    }
    return sb.ToString()
  }

  internal func WriteTransfer(data TransferData, intent ClipboardIntent) ClipboardWriteResult {
    if PlatOs.Win { return WinWrite(data, intent) }
    if PlatOs.Mac { return MacWrite(data, intent) }
    if !WaylandAvail() { return WRes(DataTransferStatus.Unsupported, "Host lacks multi-format write") }
    var pub ClipPub?
    return RunWrite(true, () -> {
      try {
        let items = List[TransferRepresentation](data.Representations.Count + 3)
        items.AddRange(data.Representations)
        if data.Uris.Count > 0 {
          for it in items {
            if it.ContentType == GnomeFiles || it.ContentType == KdeCut {
              throw ArgumentException("File intent representations are generated from Uris", "data")
            }
          }
          let uriList = EncodeLocalUris(data.Uris)
          let cut = intent == ClipboardIntent.Cut
          items.Add(TransferRepresentation(UriList, Encoding.UTF8.GetBytes(uriList)))
          items.Add(TransferRepresentation(GnomeFiles, Encoding.UTF8.GetBytes((cut ? "cut\n" : "copy\n")
            + uriList)))
          items.Add(TransferRepresentation(KdeCut, []uint8{ cut ? uint8(49) : uint8(48) }))
        }
        if items.Count > 128 { throw Lim("Generated file types exceed 128 MIME types") }
        var total int64
        let names = [items.Count]string
        for i in 0 ... items.Count {
          total += items[i].Data.Length
          if total > MaxImageBytes { throw Lim("Clipboard alternatives exceed 64 MiB") }
          names[i] = items[i].ContentType
        }
        let p = ClipPub(items)
        pub = p
        using let tbl = Utf8Arena()
        if SDL.SDL_SetClipboardData(nint(&SupplyData), nint(&ReleaseData),
          GCHandle.ToIntPtr(p.Handle), tbl.BuildTable(names), nuint(items.Count)) == 0 {
          let err = SDL.GetErrorS() ?? "Native clipboard publication failed"
          SDL.SDL_ClearClipboardData()
          p.Dispose()
          return WRes(DataTransferStatus.Failed, err)
        }
        return WRes(DataTransferStatus.Success)
      } catch {
        pub?.Dispose()
        rethrow
      }
    })
  }

  internal func ReadTransfer(types IReadOnlyList[string]) ClipboardDataResult {
    if PlatOs.Win { return WinRead(types, nint(0)) }
    if PlatOs.Mac { return MacRead(types, nint(0)) }
    if !WaylandAvail() { return DRes(ClipboardReadStatus.Unsupported, "Host lacks multi-format read") }
    return RunRead(() -> {
      if SDL.SDL_AddEventWatch(nint(&WatchClip), nint(0)) == 0 {
        throw Io(SDL.GetErrorS() ?? "Clipboard change observation failed")
      }
      try {
        let fmts = Query()
        if fmts.Status != ClipboardReadStatus.Success { return DRes(fmts.Status, fmts.Error) }
        let gen = Interlocked.Read(in clipGen)
        var intent = ClipboardIntent.Copy
        let res = Collect(types, () -> {
          let ft = FileFormat(fmts.Formats)
          if ft == "" { return Array.Empty[string]() }
          let paths = ParseFiles(utf8.GetString(ReadData(ft, MaxFileListBytes)), ft == GnomeFiles).Paths
          intent = ReadFileIntent(fmts.Formats, paths)
          return paths
        }, (ct, lim) -> HasFmt(fmts.Formats, ct) ? ReadData(ct, lim) : nil, () -> intent)
        if Interlocked.Read(in clipGen) != gen { throw Io("Clipboard changed during multi-format read") }
        return res
      } finally { SDL.SDL_RemoveEventWatch(nint(&WatchClip), nint(0)) }
    })
  }

  private func Collect(types IReadOnlyList[string], readFiles Func[IReadOnlyList[string]],
    readRep Func[string, int32, []?uint8], getIntent Func[ClipboardIntent]) ClipboardDataResult {
    let items = List[TransferRepresentation](types.Count)
    let uris = List[Uri]()
    var total int64
    for ct in types {
      if ct == UriList { for p in readFiles() { uris.Add(Uri(p)) } }
      else if let bytes = readRep(ct, MimeBudget(ct, total)) {
        total += bytes.Length
        items.Add(TransferRepresentation(ct, bytes))
      }
    }
    let intent = getIntent()
    let st = items.Count == 0 && uris.Count == 0 ? ClipboardReadStatus.Empty : ClipboardReadStatus.Success
    return ClipboardDataResult(st, TransferData(items, uris){ Intent = intent }, intent)
  }

  private func ReadData(ft string, limit int32) []uint8 {
    SDL.SDL_ClearError()
    var size nuint
    let nat = SDL.SDL_GetClipboardData(ft, &size)
    if nat == nil {
      let err = SDL.GetErrorS() ?? ""
      if size == nuint(0) && err == "" { return Array.Empty[uint8]() }
      throw Io("Native clipboard read failed: " + err)
    }
    try {
      if size > nuint(limit) { throw Lim("Clipboard payload exceeds budget") }
      let b = [int32(size)]uint8
      Marshal.Copy(nint(nat), b, 0, b.Length)
      return b
    } finally { SDL.Free(nat) }
  }

  private func ReadFileIntent(fmts IReadOnlyList[string], paths IReadOnlyList[string]) ClipboardIntent {
    var marker ClipboardIntent?
    if HasFmt(fmts, GnomeFiles) {
      let text = utf8.GetString(ReadData(GnomeFiles, MaxFileListBytes))
      let files = ParseFiles(text, true)
      if files.Paths.Count != paths.Count { throw Inv("Clipboard file intent mismatch") }
      for i in 0 ... paths.Count { if files.Paths[i] != paths[i] { throw Inv("File intent mismatch") } }
      marker = text.StartsWith("cut\n", StringComparison.Ordinal)
        || text.StartsWith("cut\r\n", StringComparison.Ordinal) ? ClipboardIntent.Cut : ClipboardIntent.Copy
    }
    if HasFmt(fmts, KdeCut) {
      let b = ReadData(KdeCut, 1)
      if b.Length != 1 || (b[0] != uint8(48) && b[0] != uint8(49)) { throw Inv("Invalid KDE cut marker") }
      let kde = b[0] == uint8(49) ? ClipboardIntent.Cut : ClipboardIntent.Copy
      if marker != nil && marker != kde { throw Inv("Clipboard file-cut markers disagree") }
      marker = kde
    }
    return marker ?? ClipboardIntent.Copy
  }

  private func LocalPath(uri Uri, index int32, ref units int32) string {
    if !uri.IsFile || uri.Query != "" || uri.Fragment != ""
      || (uri.Host != "" && !String.Equals(uri.Host, "localhost", StringComparison.OrdinalIgnoreCase)) {
      throw Unsup("Native desktop file publication requires local file URIs")
    }
    let path = uri.LocalPath
    NativeFilePaths.Validate(path, index, ref units)
    return path
  }

  private func WaylandAvail() bool -> PlatOs.Lin && SdlRuntime.CurrentVideoDriver() == "wayland"
  private func IsPlainText(ct string) bool ->
    ct == "text/plain" || ct.StartsWith("text/plain;", StringComparison.Ordinal)
  private func HasFmt(fmts IReadOnlyList[string], ct string) bool ->
    Enumerable.Contains(fmts, ct, StringComparer.Ordinal)

  internal func WriteErrStatus(e Exception, allowAll bool, invUnsup bool = false) DataTransferStatus? ->
    e is WinTxEx w ? w.Status
    : e is ClipboardLimitException || e is NativePathLimitException || (allowAll && e is ImageLimitException)
      ? DataTransferStatus.TooLarge
    : e is NotSupportedException || (allowAll && (e is DllNotFoundException
      || e is EntryPointNotFoundException)) || (invUnsup && e is InvalidDataException)
      ? DataTransferStatus.Unsupported
    : e is IOException || (allowAll && e is DecoderFallbackException) ? DataTransferStatus.Failed : nil

  private func ErrReadStatus(err Exception, allowArg bool) ClipboardReadStatus? ->
    err is ClipboardLimitException || err is NativePathLimitException ? ClipboardReadStatus.TooLarge
    : err is WinTxEx w ? (w.Status == DataTransferStatus.Unsupported
      ? ClipboardReadStatus.Unsupported : ClipboardReadStatus.Failed)
    : err is NotSupportedException || err is DllNotFoundException || err is EntryPointNotFoundException
      ? ClipboardReadStatus.Unsupported
    : err is IOException || (allowArg && err is ArgumentException) ? ClipboardReadStatus.Failed : nil

  @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
  private func SupplyData(userData nint, ct nint, size nint) nint {
    let sizePtr = *nuint(size)
    sizePtr[0] = nuint(0)
    if ct == nint(0) { return nint(0) }
    try {
      guard let pub = GCHandle.FromIntPtr(userData).Target as ClipPub? else { return nint(0) }
      let req = BoundedUtf8(ct, 256)
      for i in 0 ... pub.Items.Count {
        if pub.Items[i].ContentType == req {
          sizePtr[0] = nuint(pub.Items[i].Data.Length)
          return pub.Pins[i].AddrOfPinnedObject()
        }
      }
    } catch (_ Exception) { }
    return nint(0)
  }

  @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
  private func ReleaseData(userData nint) {
    try {
      if let pub = GCHandle.FromIntPtr(userData).Target as ClipPub? { pub.Dispose() }
    } catch (_ Exception) { }
  }

  @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
  private func WatchClip(userData nint, ev nint) uint8 {
    try {
      if ev != nint(0) && uint32(Marshal.ReadInt32(ev)) == uint32(SDLEventType.ClipboardUpdate) {
        Interlocked.Increment(ref clipGen)
      }
    } catch (_ Exception) { }
    return uint8(1)
  }

  internal func WinCheck(r int32, op string) { if r < 0 { throw WinTxEx(op, r) } }

  private func WinRetryRaw(call Func[int32]) int32 {
    var st = call()
    var n = 1
    while st == int32(0x800401D0u) && n < 20 {
      Thread.Sleep(10)
      n++
      st = call()
    }
    return st
  }

  private func WinRetry(op string, call Func[int32]) -> WinCheck(WinRetryRaw(call), op)

  private func WithOle[T](offer nint, getClip bool, fn Func[nint, T]) T {
    var init bool
    var obj = offer
    try {
      if obj == nint(0) {
        WinCheck(WinOleInit(nint(0)), "OleInitialize")
        init = true
        if getClip {
          var got = nint(0)
          WinRetry("OleGetClipboard", () -> WinOleGet(out got))
          obj = got
        }
      }
      return fn(obj)
    } finally {
      if offer == nint(0) { ComApi.Rel(obj) }
      if init { WinOleUninit() }
    }
  }

  internal func WinQuery(offer nint) ClipboardFormats {
    return RunFmt(() -> WithOle(offer, true, (obj) -> {
      var en = nint(0)
      WinRetry("IDataObject.EnumFormatEtc", () -> ComApi.GetPtrU32(obj, 8, 1u, out en))
      try {
        let next = cast[unmanaged[Stdcall](nint, uint32, *WinFmt, *uint32) -> int32](ComApi.Method(en, 3))
        let fmts = List[string]()
        while true {
          var fmt = WinFmt(uint16(0), Aspect: 0u, Index: 0)
          var got = 0u
          WinCheck(next(en, 1u, &fmt, &got), "IEnumFORMATETC.Next")
          if got == 0u { break }
          try { AddFmt(fmts, WinMime(uint32(fmt.Format))) }
          finally { if fmt.TargetDevice != nint(0) { Marshal.FreeCoTaskMem(fmt.TargetDevice) } }
        }
        return FmtList(fmts)
      } finally { ComApi.Rel(en) }
    }))
  }

  private func WinMime(fmt uint32) string {
    switch fmt {
      case 13u { return "text/plain;charset=utf-8" }
      case 1u { return "text/plain" }
      case 15u { return UriList }
      case 17u or 8u { return "image/bmp" }
    }
    let buf *char = stackalloc [257]char
    let len = WinFmtName(fmt, buf, 257)
    if len == 0 { return "" }
    let name = Marshal.PtrToStringUni(nint(buf), len)
    if name == "PNG" { return "image/png" }
    if name == "HTML Format" { return "text/html" }
    if name == "Rich Text Format" { return "text/rtf" }
    try {
      TransferRepresentation.ValidateType(name)
      return name
    } catch (err Exception) when (err is ArgumentException || err is FormatException) { return "" }
  }

  internal func WinOffer(data TransferData, intent ClipboardIntent) nint {
    if data.Representations.Count > 1 {
      let seen = HashSet[string](StringComparer.OrdinalIgnoreCase)
      for it in data.Representations {
        if !seen.Add(it.ContentType) { throw Unsup("Windows MIME names cannot differ only by case") }
      }
    }
    let files = data.Uris.Count > 0 ? WinFileList(data.Uris) : Array.Empty[uint8]()
    var res nint
    var done bool
    fixed id *uint8 = dataObjId {
      WinCheck(WinCreateDO(nint(0), 0u, nint(0), nint(0), nint(id), out res), "SHCreateDataObject")
    }
    var plainDone bool
    var bmpDone bool
    var emptyTypes StringBuilder?
    try {
      for it in data.Representations {
        let ct = it.ContentType
        WinAddFmt(res, WinRegType(ct), it.Data)
        if it.Data.Length == 0 {
          emptyTypes ??= StringBuilder()
          emptyTypes.Append(ct).Append('\n')
        }
        if IsPlainText(ct) && !plainDone {
          let text = utf8.GetString(it.Data)
          if text.IndexOf(char(0)) >= 0 { throw Unsup("Plain text cannot contain NUL") }
          WinAddFmt(res, 13u, uni.GetBytes(text + "\0"))
          plainDone = true
        } else if ct == "text/html" { WinAddFmt(res, Reg("HTML Format"), WinHtml(it.Data)) }
        else if ct == "text/rtf" || ct == "application/rtf" {
          WinAddFmt(res, Reg("Rich Text Format"), it.Data, true)
        } else if ct == "image/png" { WinAddFmt(res, Reg("PNG"), it.Data) }
        if !bmpDone && (ct == "image/png" || ct == "image/jpeg" || ct == "image/gif") {
          WinAddFmt(res, 17u, WinBitmap(it.Data))
          bmpDone = true
        }
      }
      if let empty = emptyTypes { WinAddFmt(res, Reg(EmptyFmt), utf8.GetBytes(empty.ToString())) }
      if data.Uris.Count > 0 {
        WinAddFmt(res, 15u, files)
        let eff Span[uint8] = stackalloc [4]uint8
        BinaryPrimitives.WriteUInt32LittleEndian(eff, intent == ClipboardIntent.Cut ? 2u : 1u)
        WinAddFmt(res, Reg("Preferred DropEffect"), eff)
      }
      done = true
      return res
    } finally { if !done { ComApi.Rel(res) } }
  }

  private func WinRegType(ct string) uint32 {
    if ct.Length > 255 { throw Unsup("Windows MIME name exceeds 255 chars") }
    let fmt = WinApi.RegClipFmt(ct)
    return fmt != 0u ? fmt : throw Unsup("Cannot register MIME type " + ct)
  }

  private func WinAddFmt(obj nint, fmt uint32, bytes ReadOnlySpan[uint8], nul bool = false) {
    if fmt == 0u { throw Io("Clipboard format registration failed") }
    var med = WinMed(1u, WinGAlloc(66u, nuint(Math.Max(1, bytes.Length + (nul ? 1 : 0)))))
    if med.Value == nint(0) { throw Io("Cannot allocate clipboard data") }
    let ptr = WinGLock(med.Value)
    if ptr == nint(0) {
      WinGFree(med.Value)
      throw Io("Cannot lock clipboard data")
    }
    try { bytes.CopyTo(Span[uint8](cast[*uint8](ptr), bytes.Length)) }
    finally { WinGUnlock(med.Value) }
    var desc = WinFmt(uint16(fmt), Medium: 1u)
    let st = cast[unmanaged[Stdcall](nint, *WinFmt, *WinMed, int32) -> int32](
      ComApi.Method(obj, 7))(obj, &desc, &med, 1)
    if st < 0 {
      WinRelMed(ref med)
      throw WinTxEx("IDataObject.SetData", st)
    }
  }

  private func WinWrite(data TransferData, intent ClipboardIntent) ClipboardWriteResult ->
    data.Representations.Count + (data.Uris.Count > 0 ? 1 : 0) > 128
      ? WRes(DataTransferStatus.TooLarge, "Generated file types exceed 128 MIME types")
      : RunWrite(false, () -> WithOle(nint(0), false, (_) -> {
          let obj = WinOffer(data, intent)
          try {
            WinRetry("OleSetClipboard", () -> WinOleSet(obj))
            let own = WinOleCur(obj)
            WinCheck(own, "OleIsCurrentClipboard")
            if own != 0 { throw Io("Clipboard offer changed before publication") }
            WinRetry("OleFlushClipboard", () -> WinOleFlush())
            return WRes(DataTransferStatus.Success)
          } finally { ComApi.Rel(obj) }
        }))

  internal func WinRead(types IReadOnlyList[string], offer nint) ClipboardDataResult {
    return RunRead(() -> WithOle(offer, true, (obj) -> {
      var intent = ClipboardIntent.Copy
      let emptyTypes = WinReadFmt(obj, Reg(EmptyFmt), 128 * 256, out var names)
        ? "\n" + utf8.GetString(names) : ""
      return Collect(types, () -> {
        if WinGetMed(obj, 15u, 1u, out var med) {
          var paths IReadOnlyList[string]
          try { paths = WinReadDrop(med.Value).Paths }
          finally { WinRelMed(ref med) }
          if WinReadFmt(obj, Reg("Preferred DropEffect"), 4, out var eff) {
            if eff.Length != 4 { throw Inv("Invalid file-transfer intent") }
            intent = (BitConverter.ToUInt32(eff, 0) & 2u) != 0u ? ClipboardIntent.Cut : ClipboardIntent.Copy
          }
          return paths
        }
        return WinReadFmt(obj, WinRegType(UriList), MaxFileListBytes, out var enc)
          ? ParseFiles(utf8.GetString(enc), false).Paths : Array.Empty[string]()
      }, (ct, lim) -> {
        let empty = emptyTypes.Length > 0 && emptyTypes.Contains("\n" + ct + "\n", StringComparison.Ordinal)
        if !WinReadRep(obj, ct, empty ? 1 : lim, out var bytes) { return nil }
        if empty {
          if bytes.Length != 1 || bytes[0] != uint8(0) { throw Inv("Invalid empty MIME") }
          return Array.Empty[uint8]()
        }
        return bytes
      }, () -> intent)
    }))
  }

  internal func WinReadFmt(obj nint, fmt uint32, limit int32, out bytes []uint8) bool {
    bytes = Array.Empty[uint8]()
    if !WinGetMed(obj, fmt, 5u, out var med) { return false }
    try {
      bytes = med.Medium == 4u ? WinReadStream(med.Value, limit)
        : med.Medium == 1u ? WinReadGlobal(med.Value, limit)
        : throw Unsup("Clipboard representation is not a byte stream")
      return true
    } finally { WinRelMed(ref med) }
  }

  private func WinGetMed(obj nint, fmt uint32, media uint32, out med WinMed) bool {
    var local = WinMed()
    var desc = WinFmt(uint16(fmt), Medium: media)
    let get = cast[unmanaged[Stdcall](nint, *WinFmt, *WinMed) -> int32](ComApi.Method(obj, 3))
    let st = WinRetryRaw(() -> get(obj, &desc, &local))
    med = local
    if st == int32(0x80040064u) || st == int32(0x80040069u) { return false }
    WinCheck(st, "IDataObject.GetData")
    return true
  }

  private func WinReadDrop(drop nint) ClipboardFiles {
    let count = WinDropFile(drop, uint32.MaxValue, nint(0), 0u)
    if count > uint32(NativeFilePaths.MaxCount) { throw Lim("Exceeds 4096 file paths") }
    let paths = List[string](int32(count))
    var units = 0
    for i in 0 ... int32(count) {
      let len = WinDropFile(drop, uint32(i), nint(0), 0u)
      if len > uint32(NativeFilePaths.MaxPathUnits) || len > uint32(NativeFilePaths.MaxTotalUnits - units) {
        throw Lim("Clipboard paths exceed budget")
      }
      let buf = [int32(len) + 1]char
      fixed ptr *char = buf {
        if WinDropFile(drop, uint32(i), nint(ptr), len + 1u) != len { throw Io("CF_HDROP path changed") }
        NativeFilePaths.Add(paths, Marshal.PtrToStringUni(nint(ptr), int32(len)), ref units)
      }
    }
    return FileList(paths)
  }

  private func WinReadStream(stream nint, limit int32) []uint8 {
    let stat *uint8 = stackalloc [80]uint8
    WinCheck(cast[unmanaged[Stdcall](nint, *uint8, uint32) -> int32](
      ComApi.Method(stream, 12))(stream, stat, 1u), "IStream.Stat")
    let size = Marshal.ReadInt64(nint(stat), nint.Size == 8 ? 16 : 8)
    if size < 0 || size > limit { throw Lim("Clipboard stream exceeds budget") }
    if size == 0 { return Array.Empty[uint8]() }
    let bytes = [int32(size)]uint8
    var pos = 0uL
    WinCheck(cast[unmanaged[Stdcall](nint, int64, uint32, *uint64) -> int32](
      ComApi.Method(stream, 5))(stream, 0L, 0u, &pos), "IStream.Seek")
    let readFn = cast[unmanaged[Stdcall](nint, *uint8, uint32, *uint32) -> int32](ComApi.Method(stream, 3))
    fixed ptr *uint8 = bytes {
      var off = 0
      while off < bytes.Length {
        var n = 0u
        WinCheck(readFn(stream, ptr + off, uint32(bytes.Length - off), &n), "IStream.Read")
        if n == 0u || n > uint32(bytes.Length - off) { throw Io("Truncated clipboard stream") }
        off += int32(n)
      }
    }
    return bytes
  }

  private func WinReadGlobal(mem nint, limit int32, prefix int32 = 0) []uint8 {
    let size = WinGSize(mem)
    if limit < prefix || size > nuint(limit - prefix) { throw Lim("Clipboard data exceeds budget") }
    if size == nuint(0) && prefix == 0 { return Array.Empty[uint8]() }
    let ptr = WinGLock(mem)
    if ptr == nint(0) { throw Io("Cannot lock clipboard data") }
    try {
      let b = [int32(size) + prefix]uint8
      Marshal.Copy(ptr, b, prefix, int32(size))
      return b
    } finally { WinGUnlock(mem) }
  }

  private func WinReadDib(mem nint, limit int32) []uint8 {
    let b = WinReadGlobal(mem, limit, 14)
    if b.Length < 54 { throw Inv("Truncated native DIB") }
    let (hdr, _w, _h, off) = ClipboardBitmap.DibHeader(b, true)
    if hdr < 40u || off > b.Length { throw Inv("Invalid native DIB palette") }
    b[0] = uint8(66)
    b[1] = uint8(77)
    BinaryPrimitives.WriteUInt32LittleEndian(b.AsSpan(2), uint32(b.Length))
    BinaryPrimitives.WriteUInt32LittleEndian(b.AsSpan(10), uint32(off))
    return b
  }

  private func WinReadRep(obj nint, ct string, limit int32, out bytes []uint8) bool {
    if WinReadFmt(obj, WinRegType(ct), limit, out bytes) { return true }
    let textLim = Math.Min(limit, MaxTextBytes)
    if IsPlainText(ct) {
      if !WinReadFmt(obj, 13u, textLim * 2 + 2, out var nat) { return false }
      var end = 0
      while end + 1 < nat.Length && (nat[end] != uint8(0) || nat[end + 1] != uint8(0)) { end += 2 }
      bytes = utf8.GetBytes(uni.GetString(nat, 0, end))
    } else if ct == "text/html" {
      if !WinReadFmt(obj, Reg("HTML Format"), textLim + 4096, out var nat) { return false }
      let hdr = Encoding.ASCII.GetString(nat, 0, Math.Min(nat.Length, 4096))
      let s = WinHtmlOff(hdr, "StartFragment:")
      let e = WinHtmlOff(hdr, "EndFragment:")
      if s < 0 || e < s || e > nat.Length { throw Inv("Invalid HTML fragment offsets") }
      bytes = nat.AsSpan(s, e - s).ToArray()
    } else if ct == "text/rtf" || ct == "application/rtf" {
      if !WinReadFmt(obj, Reg("Rich Text Format"), textLim + 1, out var nat) { return false }
      var end = nat.Length
      while end > 0 && nat[end - 1] == uint8(0) { end-- }
      bytes = nat.AsSpan(0, end).ToArray()
    } else if ct == "image/png" { if !WinReadFmt(obj, Reg("PNG"), limit, out bytes) { return false } }
    else if ct == "image/bmp" {
      if !WinGetMed(obj, 17u, 1u, out var med) && !WinGetMed(obj, 8u, 1u, out med) { return false }
      try { bytes = WinReadDib(med.Value, limit) } finally { WinRelMed(ref med) }
    } else { return false }
    if bytes.Length > limit { throw Lim("Clipboard representation exceeds budget") }
    return true
  }

  internal func WinHtml(frag []uint8) []uint8 {
    const pfx string = "<html><body><!--StartFragment-->"
    const sfx string = "<!--EndFragment--></body></html>"
    let first = 105 + pfx.Length
    let last = first + frag.Length
    let end = last + sfx.Length
    let inv = CultureInfo.InvariantCulture
    let hdr = "Version:1.0\r\nStartHTML:0000000105\r\nEndHTML:" + end.ToString("D10", inv)
      + "\r\nStartFragment:" + first.ToString("D10", inv)
      + "\r\nEndFragment:" + last.ToString("D10", inv) + "\r\n"
    let b = [end + 1]uint8
    Encoding.ASCII.GetBytes(hdr, 0, hdr.Length, b, 0)
    Encoding.ASCII.GetBytes(pfx, 0, pfx.Length, b, 105)
    frag.CopyTo(b, first)
    Encoding.ASCII.GetBytes(sfx, 0, sfx.Length, b, last)
    return b
  }

  private func WinHtmlOff(hdr string, key string) int32 {
    let i = hdr.IndexOf(key, StringComparison.Ordinal)
    if i < 0 { throw Inv("Native HTML missing " + key) }
    let s = i + key.Length
    let e = hdr.IndexOf('\n', s)
    if e < 0 || !Int32.TryParse(hdr.Substring(s, e - s).Trim(), NumberStyles.Integer,
      CultureInfo.InvariantCulture, out var v) { throw Inv("Invalid native HTML " + key) }
    return v
  }

  private func WinFileList(uris IReadOnlyList[Uri]) []uint8 {
    let sb = StringBuilder()
    var units = 0
    for i in 0 ... uris.Count { sb.Append(LocalPath(uris[i], i, ref units)).Append('\0') }
    let text = sb.Append('\0').ToString()
    let b = [20 + uni.GetByteCount(text)]uint8
    BinaryPrimitives.WriteUInt32LittleEndian(b.AsSpan(), 20u)
    BinaryPrimitives.WriteUInt32LittleEndian(b.AsSpan(16), 1u)
    uni.GetBytes(text, 0, text.Length, b, 20)
    return b
  }

  private func WinBitmap(encoded []uint8) []uint8 {
    using let img = RasterImageDecoder.DecodeRaw(encoded, RasterDecodeBounds{ Options: winImgLim },
      CancellationToken.None, false)
    let b = [124 + img.Width * img.Height * 4]uint8
    for p in [](int32, uint32){
      (0, 124u), (4, unchecked(uint32(img.Width))), (8, unchecked(uint32(-img.Height))),
      (12, 0x00200001u), (16, 3u), (20, uint32(b.Length - 124)),
      (40, 0x00ff0000u), (44, 0x0000ff00u), (48, 0x000000ffu), (52, 0xff000000u), (56, 0x73524742u),
    } { BinaryPrimitives.WriteUInt32LittleEndian(b.AsSpan(p.Item1), p.Item2) }
    let px = img.Pixels
    for i in 0 ... img.Width * img.Height {
      let s = i * 4
      let t = 124 + s
      b[t] = px[s + 2]
      b[t + 1] = px[s + 1]
      b[t + 2] = px[s]
      b[t + 3] = px[s + 3]
    }
    return b
  }

  private func MacBoard(offer nint) nint {
    let b = offer != nint(0) ? offer : ObjC.CM("NSPasteboard", "generalPasteboard")
    return b != nint(0) ? b : throw Unsup("The native pasteboard is unavailable")
  }

  private func MacUtf8(obj nint, maxChars nuint, maxBytes int32, err string) string {
    if ObjC.Cnt(obj, "length") > maxChars { throw Lim(err) }
    return BoundedUtf8(ObjC.M(obj, "UTF8String"), maxBytes)
  }

  private func MacRawType(ct string) nint ->
    ObjC.Str(MacPfx + Convert.ToHexString(Encoding.ASCII.GetBytes(ct)))

  private func MacXferType(ct string) nint {
    if IsPlainText(ct) { return ObjC.Str("public.utf8-plain-text") }
    if ct == "text/rtf" || ct == "application/rtf" { return ObjC.Str("public.rtf") }
    let v = ObjC.UTTypeCreatePreferredIdentifierForTag(ObjC.Str("public.mime-type"), ObjC.Str(ct), nint(0))
    return v != nint(0) ? ObjC.M(v, "autorelease") : throw Unsup("Cannot represent MIME type " + ct)
  }

  private func MacMime(ft nint) string {
    let name = MacUtf8(ft, nuint(4096), 16384, "Pasteboard type too long")
    if name == "public.file-url" || name == "NSFilenamesPboardType" { return UriList }
    if name == "public.utf8-plain-text" || name == "public.utf16-plain-text"
      || name == "public.utf16-external-plain-text" { return "text/plain;charset=utf-8" }
    if name.StartsWith(MacPfx, StringComparison.Ordinal) {
      let enc = name.Substring(MacPfx.Length)
      if enc.Length > 512 { return "" }
      try { return Encoding.ASCII.GetString(Convert.FromHexString(enc)) }
      catch (_ FormatException) { return "" }
    }
    let mime = ObjC.UTTypeCopyPreferredTagWithClass(ft, ObjC.Str("public.mime-type"))
    if mime == nint(0) { return "" }
    try { return MacUtf8(mime, nuint(256), 256, "Pasteboard MIME too long") }
    finally { ObjC.CFRelease(mime) }
  }

  private func MacReadFiles(board nint) ClipboardFiles {
    let items = ObjC.M(board, "pasteboardItems")
    let count = ObjC.Cnt(items, "count")
    if count > nuint(NativeFilePaths.MaxCount + 1) { throw Lim("Clipboard exceeds 4097 items") }
    let paths = List[string](int32(count))
    let fileUrl = ObjC.Str("public.file-url")
    var units = 0
    for i in 0 ... int32(count) {
      let val = ObjC.M(ObjC.At(items, "objectAtIndex:", nuint(i)), "stringForType:", fileUrl)
      if val == nint(0) { continue }
      for p in ParseFiles(MacUtf8(val, nuint(131072), 524288, "File URL too long"), false).Paths {
        NativeFilePaths.Add(paths, p, ref units)
      }
    }
    if paths.Count == 0 {
      let names = ObjC.MS(board, "propertyListForType:", "NSFilenamesPboardType")
      if names != nint(0) {
        if !ObjC.B(names, "isKindOfClass:", ObjC.Cls("NSArray")) { throw Io("File names not an array") }
        let len = ObjC.Cnt(names, "count")
        if len > nuint(NativeFilePaths.MaxCount) { throw Lim("Too many file paths") }
        paths.EnsureCapacity(int32(len))
        let strCls = ObjC.Cls("NSString")
        for i in 0 ... int32(len) {
          let name = ObjC.At(names, "objectAtIndex:", nuint(i))
          if !ObjC.B(name, "isKindOfClass:", strCls) { throw Io("Native file path is not text") }
          NativeFilePaths.Add(paths, MacUtf8(name, nuint(NativeFilePaths.MaxPathUnits),
            NativeFilePaths.MaxUtf8Bytes, "Path too long"), ref units)
        }
      }
    }
    return FileList(paths)
  }

  internal func MacQuery(offer nint) ClipboardFormats {
    return RunFmt(() -> ObjC.WithPool(() -> {
      let board = MacBoard(offer)
      let gen = ObjC.M(board, "changeCount")
      let types = ObjC.M(board, "types")
      let count = ObjC.Cnt(types, "count")
      if count > nuint(512) { throw Lim("Pasteboard exceeds 512 native types") }
      let fmts = List[string]()
      for i in 0 ... int32(count) {
        let name = MacMime(ObjC.At(types, "objectAtIndex:", nuint(i)))
        if name == "" { continue }
        try { TransferRepresentation.ValidateType(name) }
        catch (err Exception) when (err is ArgumentException || err is FormatException) { continue }
        AddFmt(fmts, name)
      }
      if gen != ObjC.M(board, "changeCount") { throw Io("Pasteboard changed during format read") }
      return FmtList(fmts)
    }))
  }

  internal func MacOffer(data TransferData) nint {
    var units = 0
    for i in 0 ... data.Uris.Count { LocalPath(data.Uris[i], i, ref units) }
    let count = data.Uris.Count + (data.Representations.Count > 0 ? 1 : 0)
    let objs = ObjC.CM("NSMutableArray", "arrayWithCapacity:", nint(count))
    if objs == nint(0) { throw Io("Cannot allocate pasteboard items") }
    if data.Representations.Count > 0 {
      let item = ObjC.New("NSPasteboardItem")
      if item == nint(0) { throw Io("Cannot allocate pasteboard item") }
      ObjC.M(item, "autorelease")
      for rep in data.Representations {
        var nat nint
        fixed ptr *uint8 = rep.Data { nat = ObjC.CFDataCreate(nint(0), ptr, nint(rep.Data.Length)) }
        if nat == nint(0) { throw Io("Cannot copy pasteboard bytes") }
        try {
          if !ObjC.B(item, "setData:forType:", nat, MacRawType(rep.ContentType)) {
            throw Io("Cannot set pasteboard MIME data")
          }
          let ft = MacXferType(rep.ContentType)
          if ObjC.M(item, "dataForType:", ft) == nint(0) && !ObjC.B(item, "setData:forType:", nat, ft) {
            throw Io("Cannot set native pasteboard data")
          }
        } finally { ObjC.CFRelease(nat) }
      }
      ObjC.M(objs, "addObject:", item)
    }
    for uri in data.Uris {
      let url = ObjC.CMS("NSURL", "URLWithString:", uri.AbsoluteUri)
      if url == nint(0) { throw Io("Cannot create native file URL") }
      ObjC.M(objs, "addObject:", url)
    }
    return objs
  }

  private func MacWrite(data TransferData, intent ClipboardIntent) ClipboardWriteResult ->
    intent == ClipboardIntent.Cut ? WRes(DataTransferStatus.Unsupported, "macOS lacks Cut")
    : data.Representations.Count + (data.Uris.Count > 0 ? 1 : 0) > 128
      ? WRes(DataTransferStatus.TooLarge, "Generated file types exceed 128 MIME types")
    : RunWrite(false, () -> ObjC.WithPool(() -> {
        let board = MacBoard(nint(0))
        if data.Representations.Count == 0 && data.Uris.Count == 0 {
          ObjC.M(board, "clearContents")
          return WRes(DataTransferStatus.Success)
        }
        let objs = MacOffer(data)
        ObjC.M(board, "clearContents")
        if !ObjC.B(board, "writeObjects:", objs) { throw Io("Cannot publish native pasteboard items") }
        return WRes(DataTransferStatus.Success)
      }))

  private func MacReadType(board nint, ft nint, limit int32, out bytes []uint8) bool {
    bytes = Array.Empty[uint8]()
    let data = ObjC.M(board, "dataForType:", ft)
    if data == nint(0) {
      if ObjC.B(ObjC.M(board, "types"), "containsObject:", ft) { throw Io("Missing advertised data") }
      return false
    }
    let len = ObjC.CFDataGetLength(data)
    if len < nint(0) || len > nint(limit) { throw Lim("Pasteboard data exceeds budget") }
    if len == nint(0) { return true }
    let ptr = ObjC.CFDataGetBytePtr(data)
    if ptr == nint(0) { throw Io("Native pasteboard bytes unavailable") }
    bytes = [int32(len)]uint8
    Marshal.Copy(ptr, bytes, 0, bytes.Length)
    return true
  }

  private func MacReadRep(board nint, ct string, limit int32, out bytes []uint8) bool {
    if MacReadType(board, MacRawType(ct), limit, out bytes)
      || MacReadType(board, MacXferType(ct), limit, out bytes) { return true }
    if !IsPlainText(ct) { return false }
    for i in 0 ... 2 {
      let ft = ObjC.Str(i == 0 ? "public.utf16-plain-text" : "public.utf16-external-plain-text")
      if !MacReadType(board, ft, Math.Min(limit, MaxTextBytes) * 2 + 2, out var nat) { continue }
      let be = nat.Length >= 2 && nat[0] == uint8(254) && nat[1] == uint8(255)
      let bom = be || (nat.Length >= 2 && nat[0] == uint8(255) && nat[1] == uint8(254))
      if i == 1 && !bom { throw Inv("External UTF-16 pasteboard text has no BOM") }
      let off = bom ? 2 : 0
      let text = (be ? UnicodeEncoding(true, false, true) : uni).GetString(nat, off, nat.Length - off)
      if utf8.GetByteCount(text) > limit { throw Lim("Pasteboard text exceeds budget") }
      bytes = utf8.GetBytes(text)
      return true
    }
    return false
  }

  internal func MacRead(types IReadOnlyList[string], offer nint) ClipboardDataResult {
    return RunRead(() -> ObjC.WithPool(() -> {
      let board = MacBoard(offer)
      let gen = ObjC.M(board, "changeCount")
      let res = Collect(types, () -> (MacReadType(board, MacRawType(UriList), MaxFileListBytes, out var enc)
          ? ParseFiles(utf8.GetString(enc), false) : MacReadFiles(board)).Paths,
        (ct, lim) -> MacReadRep(board, ct, lim, out var b) ? b : nil, () -> ClipboardIntent.Copy)
      if gen != ObjC.M(board, "changeCount") { throw Io("Pasteboard changed during transfer") }
      return res
    }))
  }
}
