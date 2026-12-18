package Goo

import Microsoft.Win32.SafeHandles
import System
import System.Buffers
import System.Collections
import System.Collections.Generic
import System.Globalization
import System.IO
import System.Linq
import System.Runtime.CompilerServices
import System.Runtime.ExceptionServices
import System.Runtime.InteropServices
import System.Text
import System.Threading
import System.Threading.Tasks

@StructLayout(LayoutKind.Sequential)
internal data struct MacDragOffer(Writers nint, Service nint) { }

internal class DropOffer {
  internal let Paths List[string] = List[string]()
  internal var Units int32
  internal var Started bool
  internal var Rejected bool
  internal var X float32
  internal var Y float32
  internal var Modifiers KeyModifiers
}

internal class MimeOffer(token uint64, formats []string, generic bool, allowed DragEffect) {
  internal let Token uint64 = token
  internal let Formats []string = formats
  internal let Generic bool = generic
  internal let Cancellation CancellationTokenSource = CancellationTokenSource()
  internal var Allowed DragEffect = allowed
  internal var X float32
  internal var Y float32
  internal var Modifiers KeyModifiers
  internal var Capturing bool
}

internal unsafe class NativeDropState(getRoot (() -> Node?), canReceive (() -> bool), invalidate Action,
  getScale (() -> float32)? = nil) {
  private let router NativeDropRouter = NativeDropRouter(getRoot, canReceive, invalidate)
  private var native SdlHost?
  private var offer DropOffer?
  private var mimeOffer MimeOffer?
  private var boundData bool
  private var handle GCHandle
  private var pendingConfig (bool, []string)?
  internal var FileEnabled bool
  internal var Formats []string = []string{}
  internal var LastStatus DataTransferStatus = DataTransferStatus.Unsupported
  internal var LastTransferError string = ""
  internal var LastError string?

  internal prop HasActiveOffer bool { get -> offer != nil || mimeOffer != nil || CallbackDepth > 0 }
  internal prop PendingConfigDirty bool { get -> pendingConfig != nil }

  shared {
    private const UriList string = "text/uri-list"
    @ThreadStatic internal var CallbackDepth int32
    private let utf8 UTF8Encoding = UTF8Encoding(false, true)
    private let fileFmts IReadOnlyList[string] = Array.AsReadOnly[string]([]string{ UriList })
    private let emptyData TransferData =
      TransferData(Array.Empty[TransferRepresentation](), Array.Empty[Uri]())
    private let preview DragData = MakeDragData(TransferData.Empty, DragEffect.Copy, fileFmts)

    private func MakeDragData(data TransferData, eff DragEffect, fmts IReadOnlyList[string]) DragData ->
      DragData(data, eff){ Transfer = data, OfferedFormats = fmts }

    internal func Dispatch(host SdlHost, kind SDLEventType, data nint, x float32, y float32,
      mods KeyModifiers) {
      if let st = host.NativeDrop && st.FileEnabled && !st.boundData { st.Receive(kind, data, x, y, mods) }
    }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func DataDropCb(userData nint, kind int32, x float32, y float32, types nint, count uint32,
      effects uint32, token uint64, source nint) uint32 ->
      ReceiveDataDrop(userData, kind, x, y, types, count, effects, token, source)

    internal func ReceiveDataDrop(userData nint, kind int32, x float32, y float32,
      types nint, count uint32, effects uint32, token uint64, source nint) uint32 {
      CallbackDepth++
      try {
        if let st = GCHandle.FromIntPtr(userData).Target as NativeDropState? {
          try { return uint32(st.ReceiveMime(kind, x, y, types, count, effects, token, source)) }
          catch (err Exception) {
            st.SetTransferResult(DataTransferStatus.Failed, err.Message)
            if let host = st.native { host.nativeTransferFailure = err }
            st.router.Cancel()
          }
        }
      } catch (_ Exception) { } finally { CallbackDepth-- }
      return 0u
    }

    private func MapStatus(s ClipboardReadStatus, emptyUnsup bool) DataTransferStatus -> switch s {
      case ClipboardReadStatus.Success: DataTransferStatus.Success
      case ClipboardReadStatus.TooLarge: DataTransferStatus.TooLarge
      case ClipboardReadStatus.Unsupported: DataTransferStatus.Unsupported
      case ClipboardReadStatus.Empty: emptyUnsup ? DataTransferStatus.Unsupported : DataTransferStatus.Failed
      default: DataTransferStatus.Failed
    }

    private func ReadBytes(h SafeFileHandle, limit int32, cancel CancellationToken) []uint8 {
      let chunk = ArrayPool[uint8].Shared.Rent(65536)
      using let ms = MemoryStream()
      try {
        var total = 0
        fixed ptr *uint8 = chunk {
          while true {
            let n = WaylandTransferPipe.Read(int32(h.DangerousGetHandle()), nint(ptr),
              Math.Min(65536, limit - total + 1), cancel)
            if n == 0 { break }
            total += n
            if total > limit { throw ClipboardLimitException("Native MIME data exceeds byte budget") }
            ms.Write(chunk, 0, n)
          }
        }
        return ms.ToArray()
      } finally { ArrayPool[uint8].Shared.Return(chunk) }
    }
  }

  internal func Bind(host SdlHost) {
    if host.TransferCapabilities() == NativeTransferCapabilities.None {
      throw NotSupportedException("This SDL video driver does not support native file drops")
    }
    if native == host { return }
    Unbind()
    native = host
    host.NativeDrop = this
    if !ConfigureDataDrop() {
      Unbind()
      throw NotSupportedException("Native MIME drop registration failed")
    }
  }

  internal func Unbind() {
    if boundData { native?.SetDataDrop(Array.Empty[string](), nint(0), nint(0)) }
    boundData = false
    CancelMimeOffer()
    WinApi.FreeGC(ref handle)
    if let host = native && Object.ReferenceEquals(host.NativeDrop, this) { host.NativeDrop = nil }
    native = nil
    offer = nil
    router.Cancel()
  }

  internal func Validate() -> router.Validate()
  internal func RetainsInteraction(root Node) bool -> router.RetainsInteraction(root)

  internal func RequestConfiguration(fileEnabled bool, formats []string) bool {
    if !HasActiveOffer { return ApplyConfigNow(fileEnabled, formats) }
    pendingConfig = (fileEnabled, formats)
    return true
  }

  private func ApplyConfigNow(fileEnabled bool, formats []string) bool {
    pendingConfig = nil
    if FileEnabled == fileEnabled && Formats.AsSpan().SequenceEqual(formats) { return true }
    let prevFile = FileEnabled
    let prevFmts = Formats
    FileEnabled = fileEnabled
    Formats = formats
    if !fileEnabled && formats.Length == 0 {
      Unbind()
      return true
    }
    if ConfigureDataDrop() { return true }
    FileEnabled = prevFile
    Formats = prevFmts
    return false
  }

  internal func FlushPendingConfiguration() {
    guard let cfg = pendingConfig else { return }
    if offer != nil || mimeOffer != nil { return }
    if CallbackDepth > 0 { native?.TransferPost?.Invoke(() -> FlushPendingConfiguration()) }
    else { let _ = ApplyConfigNow(cfg.Item1, cfg.Item2) }
  }

  internal func ConfigureDataDrop() bool {
    guard let host = native else { return true }
    if (host.TransferCapabilities() & NativeTransferCapabilities.DataDrop)
      == NativeTransferCapabilities.None { return Formats.Length == 0 }
    let types = List[string](Formats)
    if FileEnabled && !types.Contains(UriList) { types.Add(UriList) }
    if types.Count > 128 { return false }
    if !handle.IsAllocated { handle = GCHandle.Alloc(this) }
    boundData = host.SetDataDrop(types, nint(&DataDropCb), GCHandle.ToIntPtr(handle))
    return boundData
  }

  private func CancelMimeOffer() {
    if let active = mimeOffer {
      active.Cancellation.Cancel()
      active.Cancellation.Dispose()
    }
    mimeOffer = nil
    FlushPendingConfiguration()
  }

  private func AbortMime() DragEffect {
    CancelMimeOffer()
    router.Cancel()
    SetTransferResult(DataTransferStatus.Cancelled)
    return DragEffect.None
  }

  internal func SetTransferResult(status DataTransferStatus, error string = "") {
    LastStatus = status
    LastTransferError = error.Length <= 1024 ? error : error.Substring(0, 1024)
    LastError = error == "" ? nil : LastTransferError
  }

  internal func Receive(kind SDLEventType, data nint, x float32, y float32, mods KeyModifiers) {
    if kind == SDLEventType.DropBegin {
      offer = DropOffer()
      LastError = nil
      router.Cancel()
      return
    }
    guard let active = offer else { return }
    if kind == SDLEventType.DropComplete {
      offer = nil
      try {
        if active.Started && !active.Rejected && active.Paths.Count > 0 {
          router.Complete(MakeDragData(TransferData.FromFiles(active.Paths), DragEffect.Copy, fileFmts),
            active.X, active.Y, active.Modifiers)
        } else { router.Cancel() }
      } finally { FlushPendingConfiguration() }
      return
    }
    if active.Rejected { return }
    if kind == SDLEventType.DropPosition {
      if !Single.IsFinite(x) || !Single.IsFinite(y) {
        Reject(active, "Native drop coordinates must be finite")
        return
      }
      let s = getScale?.Invoke() ?? 1.0F
      active.X = x / s
      active.Y = y / s
      active.Modifiers = mods
      if !active.Started {
        active.Started = true
        router.Begin(preview, active.X, active.Y, mods)
      } else { router.Move(active.X, active.Y, mods) }
    } else if kind == SDLEventType.DropText { Reject(active, "Text offers unsupported in file-drop") }
    else if kind == SDLEventType.DropFile {
      try { NativeFilePaths.Add(active.Paths, ReadPath(data), ref active.Units) }
      catch (e Exception) when (e is NativePathLimitException || e is InvalidDataException
        || e is DecoderFallbackException || e is ArgumentException) { Reject(active, e.Message) }
    }
  }

  private func Reject(active DropOffer, error string) {
    active.Rejected = true
    active.Paths.Clear()
    LastError = error
    router.Cancel()
    FlushPendingConfiguration()
  }

  private func ReadPath(data nint) string {
    if data == nint(0) { throw InvalidDataException("Missing native path") }
    let len = WinApi.Utf8Len(data, NativeFilePaths.MaxUtf8Bytes)
    if len > NativeFilePaths.MaxUtf8Bytes { throw NativePathLimitException("Native path exceeds budget") }
    let bytes = [len]uint8
    Marshal.Copy(data, bytes, 0, len)
    return utf8.GetString(bytes)
  }

  private func UpdatePos(a MimeOffer, x float32, y float32, scale float32, host SdlHost) {
    a.X = x / scale
    a.Y = y / scale
    a.Modifiers = host.NativeDropModifiers()
  }

  private func ReceiveMime(kind int32, x float32, y float32, types nint, count uint32,
    effects uint32, token uint64, source nint) DragEffect {
    guard let host = native else { return DragEffect.None }
    if kind == 2 || kind == 4 {
      return kind == 2 && mimeOffer?.Capturing == true ? DragEffect.None : AbortMime()
    }
    if !Single.IsFinite(x) || !Single.IsFinite(y) || count > 128u { return DragEffect.None }
    let scale = getScale?.Invoke() ?? 1.0F
    let allowed = DragEffect(effects & 3u)
    if allowed == DragEffect.None { return AbortMime() }
    let borrowed = PlatOs.Win || PlatOs.Mac
    if borrowed && source == nint(0) { throw InvalidDataException("The native data offer is missing") }
    let local DragBind? = PlatOs.Lin && source != nint(0)
      ? GCHandle.FromIntPtr(source).Target as DragBind? : nil
    if mimeOffer?.Token != token {
      CancelMimeOffer()
      router.Cancel()
      var avail IReadOnlyList[string]
      if borrowed {
        let q = PlatOs.Win ? ClipboardTransfer.WinQuery(source) : ClipboardTransfer.MacQuery(source)
        if q.Status != ClipboardReadStatus.Success {
          SetTransferResult(MapStatus(q.Status, true), q.Error)
          return DragEffect.None
        }
        avail = q.Formats
      } else { avail = ClipboardTransfer.ReadMimePtrs(types, int32(count)) }
      let matched = List[string]()
      for name in avail { if Array.IndexOf(Formats, name) >= 0 { matched.Add(name) } }
      let generic = matched.Count > 0
      if !generic && FileEnabled && Enumerable.Contains(avail, UriList) { matched.Add(UriList) }
      let eff = generic ? allowed : allowed & DragEffect.Copy
      if matched.Count == 0 || eff == DragEffect.None { return DragEffect.None }
      let active = MimeOffer(token, matched.ToArray(), generic, eff)
      mimeOffer = active
      UpdatePos(active, x, y, scale, host)
      SetTransferResult(DataTransferStatus.Success)
      router.Begin(MakeDragData(emptyData, active.Allowed, Array.AsReadOnly[string](active.Formats)),
        active.X, active.Y, active.Modifiers)
    }
    guard let active = mimeOffer else { return DragEffect.None }
    if active.Token != token || active.Capturing { return DragEffect.None }
    UpdatePos(active, x, y, scale, host)
    let sel = router.Move(active.X, active.Y, active.Modifiers) & allowed
    if kind != 3 { return sel }
    if sel == DragEffect.None { return AbortMime() }
    active.Allowed = allowed
    active.Capturing = true
    if borrowed {
      let cap = PlatOs.Win ? ClipboardTransfer.WinRead(active.Formats, source)
        : ClipboardTransfer.MacRead(active.Formats, source)
      var outcome = MapStatus(cap.Status, false)
      var err = cap.Error
      if outcome == DataTransferStatus.Success
        && cap.Data.Representations.Count + (cap.Data.Uris.Count > 0 ? 1 : 0) != active.Formats.Length {
        outcome = DataTransferStatus.Failed
        err = "The native offer did not contain every matched MIME type"
      }
      CompleteMime(active, cap.Data, outcome, err)
      return sel
    }
    if let binding = local {
      Task.Run(() -> CaptureMime(active, Array.Empty[SafeFileHandle](), binding.Representations))
      return sel
    }
    let handles = [active.Formats.Length]SafeFileHandle
    try {
      using let names = Utf8Arena()
      let tbl = names.BuildTable(active.Formats)
      for i in 0 ... handles.Length {
        let fd = host.ReceiveDataDrop(active.Token, Marshal.ReadIntPtr(tbl, i * nint.Size))
        if fd < 0 { throw IOException("Native MIME stream could not be opened") }
        handles[i] = SafeFileHandle(nint(fd), true)
      }
      Task.Run(() -> CaptureMime(active, handles))
    } catch (err Exception) {
      for h in handles { h?.Dispose() }
      CompleteMime(active, emptyData, DataTransferStatus.Failed, err.Message)
    }
    return sel
  }

  private func CaptureMime(active MimeOffer, handles []SafeFileHandle,
    owned IReadOnlyList[TransferRepresentation]? = nil) {
    var result = emptyData
    var status = DataTransferStatus.Success
    var err = ""
    try {
      let reps = List[TransferRepresentation]()
      var uris IReadOnlyList[Uri] = Array.Empty[Uri]()
      var total = 0L
      for i in 0 ... active.Formats.Length {
        let mime = active.Formats[i]
        let tok = active.Cancellation.Token
        tok.ThrowIfCancellationRequested()
        let limit = ClipboardTransfer.MimeBudget(mime, total)
        var bytes []uint8
        if let avail = owned {
          var found []?uint8 = nil
          for item in avail {
            if item.ContentType == mime {
              found = item.Data
              break
            }
          }
          bytes = found ?? throw InvalidDataException("Missing requested MIME data")
          if bytes.Length > limit { throw ClipboardLimitException("Native MIME data exceeds budget") }
        } else { bytes = ReadBytes(handles[i], limit, tok) }
        total += bytes.Length
        if mime == UriList {
          let text = utf8.GetString(bytes)
          if text.IndexOf(char(0)) >= 0 { throw InvalidDataException("Native URI data contains NUL") }
          let files = ClipboardTransfer.ParseFiles(text, false)
          if files.Status != ClipboardReadStatus.Success && files.Status != ClipboardReadStatus.Empty {
            throw InvalidDataException(files.Error)
          }
          uris = files.Paths.Select((p) -> Uri(p)).ToArray()
        } else { reps.Add(TransferRepresentation(mime, bytes)) }
      }
      result = TransferData(reps, uris)
    } catch (_ OperationCanceledException) { status = DataTransferStatus.Cancelled }
    catch (ex Exception) {
      status = ex is ClipboardLimitException || ex is NativePathLimitException
        ? DataTransferStatus.TooLarge : DataTransferStatus.Failed
      err = ex.Message
    } finally { for h in handles { h?.Dispose() } }
    native?.TransferPost?.Invoke(() -> CompleteMime(active, result, status, err))
  }

  private func CompleteMime(active MimeOffer, data TransferData, status DataTransferStatus, err string) {
    if mimeOffer != active { return }
    var outcome = status
    var effect = DragEffect.None
    let accepted Action[DragEffect] = (sel DragEffect) -> { native?.FinishDataDrop(active.Token, sel) }
    try {
      if status == DataTransferStatus.Success {
        if active.Generic || data.Uris.Count > 0 {
          let payload = MakeDragData(data, active.Generic ? active.Allowed : DragEffect.Copy,
            Array.AsReadOnly[string](active.Formats))
          effect = router.Complete(payload, active.X, active.Y, active.Modifiers, accepted)
        }
        if effect == DragEffect.None { outcome = DataTransferStatus.Cancelled }
      }
      SetTransferResult(outcome, err)
    } finally {
      try { router.Cancel() }
      finally {
        try { native?.FinishDataDrop(active.Token, effect) } finally { CancelMimeOffer() }
      }
    }
  }
}

internal unsafe class DragBind {
  internal let Host SdlHost
  internal let Data TransferData
  internal let Effects DragEffect
  internal let Completed Action[NativeTransferResult]
  internal let Representations IReadOnlyList[TransferRepresentation]
  internal let Types []string
  internal var Handle GCHandle
  internal var Started bool
  internal var Finished bool
  internal var MacRuntimeHeld bool
  internal var WindowsObject nint
  internal var WindowsSource WinDragSource?
  private let cancel CancellationTokenSource = CancellationTokenSource()
  private var failure string?

  internal init(host SdlHost, data TransferData, effects DragEffect, completed Action[NativeTransferResult]) {
    Host = host
    Data = data
    Effects = effects
    Completed = completed
    let count = data.Representations.Count + (data.Uris.Count > 0 ? 1 : 0)
    if count == 0 { throw InvalidDataException("Native drag requires MIME data or URI references") }
    if count > 128 { throw ClipboardLimitException("Native drag exceeds 128 MIME types") }
    var items IReadOnlyList[TransferRepresentation] = data.Representations
    if data.Uris.Count > 0 && PlatOs.Lin {
      let enc = List[TransferRepresentation](count)
      enc.AddRange(data.Representations)
      enc.Add(TransferRepresentation("text/uri-list",
        Encoding.UTF8.GetBytes(ClipboardTransfer.EncodeLocalUris(data.Uris))))
      items = enc
    }
    Representations = items
    Types = [count]string
    for i in 0 ... data.Representations.Count { Types[i] = data.Representations[i].ContentType }
    if data.Uris.Count > 0 { Types[count - 1] = "text/uri-list" }
    Handle = GCHandle.Alloc(this)
  }

  private func Res(s DataTransferStatus, e string = "") NativeTransferResult ->
    NativeTransferResult(s, error: e)

  internal func Start() {
    if Finished { return }
    try {
      let st = Host.StartNativeDrag(this)
      if st != DataTransferStatus.Success { Finish(Res(st, SDL.GetErrorS() ?? "Native drag setup failed")) }
    } catch (e Exception) {
      guard let st = ClipboardTransfer.WriteErrStatus(e, true) else { rethrow }
      Finish(Res(st, e.Message))
    }
    Host.ThrowNativeTransferFailure()
  }

  internal func Send(handle SafeFileHandle, contentType string) {
    let tok = cancel.Token
    Task.Run(() -> {
      using let owned = handle
      try {
        for item in Representations {
          if item.ContentType != contentType { continue }
          fixed ptr *uint8 = item.Data {
            WaylandTransferPipe.Write(
              int32(handle.DangerousGetHandle()), nint(ptr), item.Data.Length, tok)
          }
          return
        }
        Interlocked.CompareExchange(ref failure, "Native target requested an unoffered MIME type", nil)
      } catch (_ OperationCanceledException) { }
      catch (e Exception) when (e is IOException || e is ObjectDisposedException) {
        Interlocked.CompareExchange(ref failure, e.Message, nil)
      }
    })
  }

  internal func Finish(result NativeTransferResult, notify bool = true) {
    if Finished { return }
    Finished = true
    if Host.nativeDrag == this { Host.nativeDrag = nil }
    cancel.Cancel()
    cancel.Dispose()
    WinApi.FreeGC(ref Handle)
    if MacRuntimeHeld {
      MacRuntimeHeld = false
      SdlRuntime.Release()
    }
    let err = Interlocked.CompareExchange(ref failure, nil, nil)
    let term = result.Status == DataTransferStatus.Success && err != nil
      ? Res(DataTransferStatus.Failed, err) : result
    if !notify { return }
    try { Completed(term) } catch (ex Exception) { Host.nativeTransferFailure = ex }
  }

  internal func CompleteOutcome(status int32, effect uint32, srcRem bool,
    cancelOnEmpty bool, failMsg string = "") {
    let outc = status >= int32(DataTransferStatus.Success) && status <= int32(DataTransferStatus.Failed)
      ? DataTransferStatus(status) : DataTransferStatus.Failed
    let sel = DragEffect(effect & uint32(Effects))
    let ok = outc == DataTransferStatus.Success && (sel == DragEffect.Copy || sel == DragEffect.Move)
    let res = ok ? DataTransferStatus.Success
      : (outc == DataTransferStatus.Success
        ? (cancelOnEmpty ? DataTransferStatus.Cancelled : DataTransferStatus.Failed) : outc)
    let msg = res == DataTransferStatus.Success || res == DataTransferStatus.Cancelled ? ""
      : (failMsg != "" ? failMsg : "Native drag did not complete")
    Finish(NativeTransferResult(res, ok ? sel : DragEffect.None, ok && sel == DragEffect.Move && srcRem, msg))
  }

  internal func FinishWindows(status int32, effect uint32, sourceRemoval bool, failMsg string = "") {
    try {
      var eff = effect
      if status == int32(DataTransferStatus.Success) && Data.Uris.Count > 0 {
        let fmt = WinApi.RegClipFmt("Logical Performed DropEffect")
        if fmt == 0u { throw IOException("Cannot register logical drop effect") }
        if ClipboardTransfer.WinReadFmt(WindowsObject, fmt, 4, out var bytes) {
          if bytes.Length != 4 { throw InvalidDataException("Invalid logical drop effect") }
          let logical = BitConverter.ToUInt32(bytes, 0)
          if (logical != 0u && logical != uint32(DragEffect.Copy) && logical != uint32(DragEffect.Move))
            || (logical & ~uint32(Effects)) != 0u {
            throw InvalidDataException("Unsupported or unoffered logical drop effect")
          }
          eff = logical
        }
      }
      CompleteOutcome(status, eff, Data.Uris.Count == 0 && sourceRemoval, true, failMsg)
    } catch (e Exception) {
      guard let st = ClipboardTransfer.WriteErrStatus(e, false) else { rethrow }
      if e is NotSupportedException || e is NativePathLimitException { rethrow }
      Finish(Res(st, e.Message))
    }
  }
}

internal unsafe class WinDragCom : ComWrappers {
  shared {
    internal let TargetId Guid = Guid("00000122-0000-0000-c000-000000000046")
    internal let SourceId Guid = Guid("00000121-0000-0000-c000-000000000046")
    private let instance WinDragCom = WinDragCom()
    private let targetEntry nint = DefineEntry(
      TargetId, []nint{ nint(&DropEnter), nint(&DropOver), nint(&DropLeave), nint(&Drop) })
    private let sourceEntry nint = DefineEntry(SourceId, []nint{ nint(&ContinueDrag), nint(&DefaultCursor) })
    private const EFail int32 = int32(0x80004005u)

    @DllImport("ole32.dll", EntryPoint: "RegisterDragDrop") internal func Register(w nint, t nint) int32;
    @DllImport("ole32.dll", EntryPoint: "RevokeDragDrop") internal func Revoke(w nint) int32;
    @DllImport("ole32.dll", EntryPoint: "DoDragDrop")
    internal func Start(d nint, s nint, e uint32, out sel uint32) int32;
    @DllImport("user32.dll", EntryPoint: "GetAsyncKeyState") internal func KeyState(key int32) int16;

    internal func Create(value object, id Guid) nint {
      let unk = instance.GetOrCreateComInterfaceForObject(value, CreateComInterfaceFlags.None)
      try {
        let hr = ComApi.Query(unk, id, out var res)
        if hr < 0 { throw WinTxEx("IUnknown.QueryInterface", hr) }
        return res
      } finally { ComApi.Rel(unk) }
    }

    private func DefineEntry(id Guid, methods []nint) nint {
      GetIUnknownImpl(out var q, out var add, out var rel)
      let t = typeof(WinDragCom)
      let tbl = *nint(RuntimeHelpers.AllocateTypeAssociatedMemory(t, (3 + methods.Length) * nint.Size))
      tbl[0] = q
      tbl[1] = add
      tbl[2] = rel
      for i in 0 ... methods.Length { tbl[i + 3] = methods[i] }
      let entry = RuntimeHelpers.AllocateTypeAssociatedMemory(
        t, Marshal.SizeOf[ComWrappers.ComInterfaceEntry]())
      Marshal.StructureToPtr[ComWrappers.ComInterfaceEntry](
        ComWrappers.ComInterfaceEntry{ IID: id, Vtable: nint(tbl) }, entry, false)
      return entry
    }

    private func RunDrop(self nint, eff nint, needEff bool, fn Func[WinDropTarget, int32]) int32 {
      if needEff && eff == nint(0) { return int32(0x80004003u) }
      var t WinDropTarget?
      try {
        t = ComWrappers.ComInterfaceDispatch.GetInstance[WinDropTarget](
          cast[*ComWrappers.ComInterfaceDispatch](self))
        return fn(t)
      } catch (e Exception) {
        t?.Fail(e)
        if eff != nint(0) { (*int32(eff))[0] = 0 }
        return EFail
      }
    }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvStdcall)})
    private func DropEnter(self nint, d nint, k uint32, pt WinPt, eff nint) int32 ->
      RunDrop(self, eff, true, (t) -> t.Enter(d, k, pt, eff))
    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvStdcall)})
    private func DropOver(self nint, k uint32, pt WinPt, eff nint) int32 ->
      RunDrop(self, eff, true, (t) -> t.Over(k, pt, eff))
    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvStdcall)})
    private func DropLeave(self nint) int32 -> RunDrop(self, nint(0), false, (t) -> t.Leave())
    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvStdcall)})
    private func Drop(self nint, d nint, k uint32, pt WinPt, eff nint) int32 ->
      RunDrop(self, eff, true, (t) -> t.Drop(d, k, pt, eff))
    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvStdcall)})
    private func ContinueDrag(self nint, esc int32, keys uint32) int32 {
      try {
        return ComWrappers.ComInterfaceDispatch.GetInstance[WinDragSource](
          cast[*ComWrappers.ComInterfaceDispatch](self)).Continue(esc != 0, keys)
      } catch (_ Exception) { return EFail }
    }
    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvStdcall)})
    private func DefaultCursor(self nint, eff uint32) int32 -> int32(0x00040102u)
  }

  protected override func ComputeVtables(v object, f CreateComInterfaceFlags,
    out count int32) *ComWrappers.ComInterfaceEntry {
    count = 1
    if v is WinDropTarget { return cast[*ComWrappers.ComInterfaceEntry](targetEntry) }
    if v is WinDragSource { return cast[*ComWrappers.ComInterfaceEntry](sourceEntry) }
    throw NotSupportedException("Only Goo Windows drop objects can be projected to COM")
  }
  protected override func CreateObject(v nint, f CreateObjectFlags) object? ->
    throw NotSupportedException("No native COM wrapper creation")
  protected override func ReleaseObjects(v IEnumerable) ->
    throw NotSupportedException("No reference-tracker wrappers")
}

internal class WinDragSource(binding DragBind) {
  internal var Cancelled bool
  internal func Continue(esc bool, keys uint32) int32 ->
    esc || Cancelled || binding.Host.IsClosing ? int32(0x00040101u)
      : ((keys & 1u) == 0u ? int32(0x00040100u) : 0)
}

internal unsafe class WinDropTarget : IDisposable {
  private let host SdlHost
  private let window nint
  private var userData nint
  private var pointer nint
  private var initialized bool
  private var registered bool
  private var closed bool
  private var dataObject nint
  private var token uint64
  private var sourceEffects uint32
  private var queryEffects uint32
  private var dropping bool
  private var finished bool
  private var result uint32
  internal var Modifiers KeyModifiers

  internal init(host SdlHost, window nint, userData nint) {
    this.host = host
    this.window = window
    this.userData = userData
    ClipboardTransfer.WinCheck(ClipboardTransfer.WinOleInit(nint(0)), "OleInitialize")
    initialized = true
    try {
      pointer = WinDragCom.Create(this, WinDragCom.TargetId)
      let rev = WinDragCom.Revoke(window)
      if rev != int32(0x80040100u) { ClipboardTransfer.WinCheck(rev, "RevokeDragDrop") }
      ClipboardTransfer.WinCheck(WinDragCom.Register(window, pointer), "RegisterDragDrop")
      registered = true
    } catch {
      Dispose()
      rethrow
    }
  }

  internal func Configure(userData nint) { this.userData = userData }
  private func ValidEff(v uint32) uint32 -> v == 1u || v == 2u ? v : 0u
  private func WriteEff(eff nint, v uint32) int32 {
    (*int32(eff))[0] = int32(v)
    return 0
  }

  internal func Enter(data nint, keys uint32, pt WinPt, eff nint) int32 {
    if closed { return WriteEff(eff, 0u) }
    if data == nint(0) { return int32(0x80070057u) }
    OwnData(data)
    token++
    sourceEffects = uint32((*int32(eff))[0]) & 3u
    queryEffects = 0u
    return WriteEff(eff, Query(0, keys, pt))
  }

  internal func Over(keys uint32, pt WinPt, eff nint) int32 -> WriteEff(eff, Query(1, keys, pt))

  internal func Leave() int32 {
    if !closed && dataObject != nint(0) { Notify(2, 0.0F, 0.0F, 0u) }
    OwnData(nint(0))
    return 0
  }

  internal func Drop(data nint, keys uint32, pt WinPt, eff nint) int32 {
    if closed || data == nint(0) { return WriteEff(eff, 0u) }
    if dataObject != data { OwnData(data) }
    result = 0u
    finished = false
    dropping = true
    try {
      Query(3, keys, pt)
      return WriteEff(eff, result)
    } finally {
      dropping = false
      OwnData(nint(0))
    }
  }

  private func Query(kind int32, keys uint32, pt WinPt) uint32 {
    if closed || userData == nint(0) || dataObject == nint(0) { return 0u }
    var client = pt
    if WinApi.ScreenToClient(window, ref client) == 0 { return 0u }
    Modifiers = KeyModifiers.FromFlags(WinDragCom.KeyState(18) < int16(0),
      (keys & 4u) != 0u, (keys & 8u) != 0u,
      WinDragCom.KeyState(91) < int16(0) || WinDragCom.KeyState(92) < int16(0))
    var allowed = sourceEffects
    if Modifiers.HasCtrl && Modifiers.HasShift { allowed = 0u }
    else if Modifiers.HasCtrl { allowed &= uint32(DragEffect.Copy) }
    else if Modifiers.HasShift { allowed &= uint32(DragEffect.Move) }
    if allowed != queryEffects {
      queryEffects = allowed
      token++
    }
    if allowed == 0u {
      Notify(kind == 3 ? 4 : 2, float32(client.X), float32(client.Y), 0u)
      return 0u
    }
    let cur = token
    let sel = Notify(kind, float32(client.X), float32(client.Y), allowed) & allowed
    return closed || cur != token || dataObject == nint(0) ? 0u : ValidEff(sel)
  }

  private func Notify(kind int32, x float32, y float32, eff uint32) uint32 ->
    NativeDropState.ReceiveDataDrop(userData, kind, x, y, nint(0), 0u, eff, token, dataObject)

  internal func Commit(current uint64, effect DragEffect) {
    if closed || !dropping || finished || current != token { return }
    result = ValidEff(uint32(effect) & queryEffects)
    finished = true
  }

  internal func Fail(error Exception) {
    host.nativeTransferFailure ??= error
    OwnData(nint(0))
  }

  private func OwnData(value nint) {
    ComApi.Zero(ref dataObject)
    if value == nint(0) { return }
    ComApi.AddRef(value)
    dataObject = value
  }

  public func Dispose() {
    if closed { return }
    closed = true
    userData = nint(0)
    OwnData(nint(0))
    if registered {
      WinDragCom.Revoke(window)
      registered = false
    }
    ComApi.Zero(ref pointer)
    if initialized {
      ClipboardTransfer.WinOleUninit()
      initialized = false
    }
  }
}

internal unsafe partial class SdlHost {
  internal var nativeDrag DragBind?
  internal var nativeTransferFailure Exception?
  internal var TransferPost ((Action) -> bool)?
  internal var NativeDragPost ((Action) -> bool)?
  private var windowsDrop WinDropTarget?
  private var windowsDragDisposePending bool

  shared {
    private let WinDragTimerId nuint = nuint(0x474F4Fu)
    private const WinDragMsg uint32 = 0x8474u
    private var winPulsePending int32
    private var macEventCls nint
    private var macModSel nint
    @ThreadStatic private var winTracking DragBind?
    @ThreadStatic private var dragTick bool

    @DllImport("kernel32.dll", SetLastError: true)
    private func CreateTimerQueueTimer(out t nint, q nint, cb nint, ctx nint,
      due uint32, p uint32, f uint32) int32;
    @DllImport("kernel32.dll") private func DeleteTimerQueueTimer(q nint, t nint, comp nint) int32;
    @DllImport("user32.dll", EntryPoint: "SendMessageTimeoutW")
    private func SendMsgTimeout(w nint, m uint32, wp nuint, lp nint, f uint32, ms uint32, out r nuint) nint;

    private func DragRes(s DataTransferStatus, e string = "") NativeTransferResult ->
      NativeTransferResult(s, error: e)

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func DataDragFinished(userData nint, status int32, effect uint32, srcRem uint8) {
      try {
        if let b = GCHandle.FromIntPtr(userData).Target as DragBind? {
          b.CompleteOutcome(status, effect, srcRem != 0, false)
        }
      } catch (_ Exception) { }
    }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func DataDragSend(userData nint, contentType nint, fd int32) {
      let owned = SafeFileHandle(nint(fd), true)
      try {
        if let b = GCHandle.FromIntPtr(userData).Target as DragBind? {
          b.Send(owned, ClipboardTransfer.BoundedUtf8(contentType, 256))
          return
        }
      } catch (_ Exception) { }
      owned.Dispose()
    }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvStdcall)})
    private func PulseWindowsDrag(w nint, fired uint8) {
      if Interlocked.CompareExchange(ref winPulsePending, 1, 0) != 0 { return }
      try { SendMsgTimeout(w, WinDragMsg, nuint(0), nint(0), 3u, 100u, out var _) }
      catch (_ Exception) { } finally { Interlocked.Exchange(ref winPulsePending, 0) }
    }

    private func RunTrackingTick(b DragBind, keepFirst bool) {
      if dragTick || NativeDropState.CallbackDepth != 0 { return }
      dragTick = true
      try { Window.ServiceNativeTracking() }
      catch (err Exception) {
        if keepFirst { b.Host.nativeTransferFailure ??= err } else { b.Host.nativeTransferFailure = err }
        try { b.Host.CancelNativeDrag() } catch (_ Exception) { }
      } finally { dragTick = false }
    }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvStdcall)})
    private func ServiceWindowsDrag(w nint, m uint32, wp nuint, lp nint, id nuint, d nuint) nint {
      try {
        if m != WinDragMsg { return WinApi.DefSub(w, m, wp, lp) }
        if let b = winTracking { RunTrackingTick(b, true) }
      } catch (_ Exception) { }
      return nint(0)
    }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func ServiceMacDrag(userData nint) {
      try {
        if let b = GCHandle.FromIntPtr(userData).Target as DragBind? && !b.Finished {
          RunTrackingTick(b, false)
        }
      } catch (_ Exception) { }
    }

    private func MacNativeDropModifiers() KeyModifiers {
      if macEventCls == nint(0) {
        macEventCls = ObjC.Cls("NSEvent")
        macModSel = ObjC.Sel("modifierFlags")
      }
      let f = ObjC.GetU64(macEventCls, macModSel)
      return KeyModifiers.FromFlags((f & (1uL << 19)) != 0uL, (f & (1uL << 17)) != 0uL,
        (f & (1uL << 18)) != 0uL, (f & (1uL << 20)) != 0uL)
    }
  }

  internal func TransferCapabilities() NativeTransferCapabilities {
    ThrowIfDisposed()
    if PlatOs.Win {
      try {
        if ClipboardTransfer.WinOleInit(nint(0)) < 0 { return NativeTransferCapabilities.None }
        ClipboardTransfer.WinOleUninit()
        return NativeTransferCapabilities.FileDrop | NativeTransferCapabilities.DropPreview
          | NativeTransferCapabilities.OutboundData | NativeTransferCapabilities.EffectNegotiation
          | NativeTransferCapabilities.DataDrop
      } catch (e Exception) when (e is DllNotFoundException || e is EntryPointNotFoundException) {
        return NativeTransferCapabilities.None
      }
    }
    try { return NativeTransferCapabilities(SDL.Goo_GetDataTransferCapabilities(windowHandle)) }
    catch (e Exception) when (e is DllNotFoundException || e is EntryPointNotFoundException) { }
    let d = SdlRuntime.VideoDriver
    return d == "wayland" || d == "windows" || d == "cocoa"
      ? NativeTransferCapabilities.FileDrop | NativeTransferCapabilities.DropPreview
      : NativeTransferCapabilities.None
  }

  internal func SetDataDrop(types IReadOnlyList[string], cb nint, userData nint) bool {
    if PlatOs.Win { return SetWindowsDataDrop(cb, userData) }
    using let names = Utf8Arena()
    return SDL.Goo_SetDataDropCallback(
      windowHandle, cb, userData, names.BuildTable(types), uint32(types.Count)) != 0
  }

  internal func ReceiveDataDrop(token uint64, contentType nint) int32 ->
    SDL.Goo_ReceiveDataDrop(windowHandle, token, contentType)

  internal func FinishDataDrop(token uint64, effect DragEffect) {
    if PlatOs.Win { windowsDrop?.Commit(token, effect) }
    else { SDL.Goo_FinishDataDrop(windowHandle, token, uint32(effect)) }
  }

  internal func NativeDropModifiers() KeyModifiers ->
    PlatOs.Mac ? MacNativeDropModifiers() : (windowsDrop?.Modifiers ?? MapModifiers(SDL.GetModState()))

  private func SetWindowsDataDrop(cb nint, userData nint) bool {
    if cb == nint(0) {
      windowsDrop?.Dispose()
      windowsDrop = nil
      return true
    }
    if let target = windowsDrop {
      target.Configure(userData)
      return true
    }
    try {
      let hwnd = WindowsHandle()
      if hwnd == nint(0) { throw NotSupportedException("Windows drop window is unavailable") }
      windowsDrop = WinDropTarget(this, hwnd, userData)
      return true
    } catch (e Exception) when (e is WinTxEx || e is NotSupportedException
      || e is DllNotFoundException || e is EntryPointNotFoundException) {
      let st = e is WinTxEx we ? we.Status : DataTransferStatus.Unsupported
      if userData != nint(0) && GCHandle.FromIntPtr(userData).Target is NativeDropState s {
        s.SetTransferResult(st, e.Message)
      }
      return false
    }
  }

  private func StartWindowsNativeDrag(b DragBind) DataTransferStatus {
    if winTracking != nil { throw IOException("Another native drag is active on this thread") }
    if WinDragCom.KeyState(1) >= int16(0) {
      throw NotSupportedException("Native drag requires a current primary mouse gesture")
    }
    let hwnd = WindowsHandle()
    if hwnd == nint(0) { throw NotSupportedException("Windows drag window is unavailable") }
    SdlRuntime.Acquire()
    var initOle = false
    var src nint
    var timer nint
    var sub = false
    try {
      ClipboardTransfer.WinCheck(ClipboardTransfer.WinOleInit(nint(0)), "OleInitialize")
      initOle = true
      b.WindowsObject = ClipboardTransfer.WinOffer(b.Data,
        b.Effects == DragEffect.Move ? ClipboardIntent.Cut : ClipboardIntent.Copy)
      if b.Finished { return DataTransferStatus.Cancelled }
      let srcObj = WinDragSource(b)
      b.WindowsSource = srcObj
      src = WinDragCom.Create(srcObj, WinDragCom.SourceId)
      winTracking = b
      if WinApi.Sub(hwnd, nint(&ServiceWindowsDrag), WinDragTimerId, nuint(0)) == 0 {
        throw IOException("Cannot install native drag service callback")
      }
      sub = true
      if CreateTimerQueueTimer(out timer, nint(0), nint(&PulseWindowsDrag), hwnd, 16u, 16u, 0u) == 0 {
        throw IOException("Cannot start native drag timer: " + Marshal.GetLastPInvokeError().ToString())
      }
      b.Started = true
      let hr = WinDragCom.Start(b.WindowsObject, src, uint32(b.Effects), out var sel)
      let outc = switch hr {
        case int32(0x00040100u): DataTransferStatus.Success
        case int32(0x00040101u): DataTransferStatus.Cancelled
        case int32(0x80070005u): DataTransferStatus.Denied
        default: DataTransferStatus.Failed
      }
      let err = outc == DataTransferStatus.Failed || outc == DataTransferStatus.Denied
        ? "DoDragDrop failed: 0x" + uint32(hr).ToString("X8", CultureInfo.InvariantCulture) : ""
      b.FinishWindows(int32(outc), sel, true, err)
      return DataTransferStatus.Success
    } finally {
      if timer != nint(0) { DeleteTimerQueueTimer(nint(0), timer, nint(0)) }
      if sub { WinApi.Unsub(hwnd, nint(&ServiceWindowsDrag), WinDragTimerId) }
      winTracking = nil
      b.WindowsSource = nil
      ComApi.Rel(src)
      ComApi.Zero(ref b.WindowsObject)
      try {
        if windowsDragDisposePending {
          windowsDragDisposePending = false
          Dispose()
        }
      } finally {
        if initOle { ClipboardTransfer.WinOleUninit() }
        SdlRuntime.Release()
      }
    }
  }

  private func StartSdlDataDrag(b DragBind, offer nint) DataTransferStatus {
    using let names = Utf8Arena()
    b.Started = true
    return DataTransferStatus(SDL.Goo_StartDataDrag(windowHandle, names.BuildTable(b.Types),
      uint32(b.Types.Length), uint32(b.Effects), offer, nint(&DataDragSend),
      nint(&DataDragFinished), GCHandle.ToIntPtr(b.Handle)))
  }

  internal func StartNativeDrag(b DragBind) DataTransferStatus {
    if b.Finished || nativeDrag != b { return DataTransferStatus.Cancelled }
    if PlatOs.Win { return StartWindowsNativeDrag(b) }
    if !PlatOs.Mac { return StartSdlDataDrag(b, nint(0)) }
    return ObjC.WithPool(() -> {
      SdlRuntime.Acquire()
      b.MacRuntimeHeld = true
      var offer = MacDragOffer(ClipboardTransfer.MacOffer(b.Data), nint(&ServiceMacDrag))
      return StartSdlDataDrag(b, nint(&offer))
    })
  }

  public func BeginNativeDrag(data TransferData, effects DragEffect,
    completed Action[NativeTransferResult]) NativeTransferResult {
    ThrowIfDisposed()
    if nativeDrag != nil { return DragRes(DataTransferStatus.Failed, "A native drag is already active") }
    if (TransferCapabilities() & NativeTransferCapabilities.OutboundData) == NativeTransferCapabilities.None {
      return DragRes(DataTransferStatus.Unsupported, "MIME drag unsupported")
    }
    guard let post = NativeDragPost else { return DragRes(DataTransferStatus.Unsupported, "No dispatcher") }
    try {
      let b = DragBind(this, data, effects, completed)
      nativeDrag = b
      if !post(b.Start) {
        b.Finish(DragRes(DataTransferStatus.Cancelled), false)
        return DragRes(DataTransferStatus.Cancelled)
      }
      return DragRes(DataTransferStatus.Success)
    } catch (e Exception) {
      guard let st = ClipboardTransfer.WriteErrStatus(e, false) else { rethrow }
      if e is WinTxEx { rethrow }
      return DragRes(st, e.Message)
    }
  }

  public func CancelNativeDrag() {
    guard let b = nativeDrag else { return }
    if b.Started {
      if PlatOs.Win { if let s = b.WindowsSource { s.Cancelled = true } }
      else { SDL.Goo_CancelDataDrag(windowHandle) }
      return
    }
    if nativeDrag == b { b.Finish(DragRes(DataTransferStatus.Cancelled)) }
  }

  internal func ThrowNativeTransferFailure() {
    if let err = nativeTransferFailure {
      nativeTransferFailure = nil
      ExceptionDispatchInfo.Capture(err).Throw()
    }
  }
}
