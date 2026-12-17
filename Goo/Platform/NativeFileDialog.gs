package Goo

import System
import System.Collections.Generic
import System.Globalization
import System.IO
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Text
import System.Threading
import System.Threading.Tasks

internal unsafe sealed class NativeFileDialog {
  private let owner Window
  private let window nint
  private let kind FileDialogKind
  private let title string
  private let initialPath string
  private let multiple bool
  private let filters []FileDialogFilter
  private let tcs TaskCompletionSource[FileDialogResult] =
    TaskCompletionSource[FileDialogResult](TaskCreationOptions.RunContinuationsAsynchronously)
  private let arena Utf8Arena = Utf8Arena()
  private var nativeFilters nint
  private var handle GCHandle
  private var nativeCompleted int32
  private var cancelRetry Timer?
  private var linuxPortal LinuxPortalFileDialog?
  private var result FileDialogResult?

  internal prop Task Task[FileDialogResult] { get -> tcs.Task }
  internal prop NativeCompleted bool { get -> Interlocked.CompareExchange(ref nativeCompleted, 0, 0) != 0 }

  internal init(owner Window, nativeWindow nint, kind FileDialogKind, options FileDialogOptions) {
    this.owner = owner
    window = nativeWindow
    this.kind = kind
    title = options.Title
    let raw = kind == FileDialogKind.SaveFile && options.SuggestedName.Length > 0
      ? (options.InitialPath == "" ? Path.Combine(Environment.CurrentDirectory, options.SuggestedName)
        : Directory.Exists(options.InitialPath) ? Path.Combine(options.InitialPath, options.SuggestedName)
        : options.InitialPath) : options.InitialPath
    initialPath = PlatOs.Lin && kind == FileDialogKind.OpenFile && File.Exists(raw)
      ? Path.GetDirectoryName(raw)!! : raw
    multiple = options.Multiple
    filters = [options.Filters.Count]FileDialogFilter
    for i in 0 ... filters.Length { filters[i] = options.Filters[i] }
  }

  internal func Start() {
    if PlatOs.Lin {
      let props = window != nint(0) ? SDL.GetWindowPropertiesRaw(window) : 0u
      let h = props != 0u
        ? SDL.GetStringPropertyS(props, "SDL.window.wayland.xdg_toplevel_export_handle") : ""
      linuxPortal = LinuxPortalFileDialog(CompleteLinuxPortal)
      linuxPortal!!.Start(h.Length > 0 ? "wayland:" + h : "", kind, title, initialPath, multiple, filters)
      return
    }
    var props uint32
    try {
      props = SDL.SDL_CreateProperties()
      if props == 0u { throw IOException(SDL.GetErrorS() ?? "Native chooser properties are unavailable") }
      Set(SDL.SDL_SetPointerProperty(props, "SDL.filedialog.window", window))
      Set(SDL.SDL_SetBooleanProperty(props, "SDL.filedialog.many", WinApi.U8(multiple)))
      if title != "" { Set(SDL.SDL_SetStringProperty(props, "SDL.filedialog.title", title)) }
      if initialPath != "" { Set(SDL.SDL_SetStringProperty(props, "SDL.filedialog.location", initialPath)) }
      if filters.Length > 0 {
        nativeFilters = Marshal.AllocHGlobal(filters.Length * 2 * nint.Size)
        for i in 0 ... filters.Length {
          Marshal.WriteIntPtr(nativeFilters, i * 2 * nint.Size, arena.Add(filters[i].Name))
          Marshal.WriteIntPtr(nativeFilters, (i * 2 + 1) * nint.Size, arena.Add(filters[i].Pattern))
        }
        Set(SDL.SDL_SetPointerProperty(props, "SDL.filedialog.filters", nativeFilters))
        Set(WinApi.U8(SDL.SetNumberProperty(props, "SDL.filedialog.nfilters", int64(filters.Length))))
      }
      handle = GCHandle.Alloc(this)
      SDL.SDL_ShowFileDialogWithProperties(int32(kind), nint(&Callback), GCHandle.ToIntPtr(handle), props)
    } catch (err Exception) {
      ReleaseBuffers()
      result = FileDialogResult(err is DllNotFoundException || err is EntryPointNotFoundException
        ? FileDialogStatus.Unsupported : FileDialogStatus.Failed, []string{}, error: err.Message)
      Interlocked.Exchange(ref nativeCompleted, 1)
    } finally { if props != 0u { SDL.SDL_DestroyProperties(props) } }
  }

  private func CompleteLinuxPortal(outcome FileDialogResult) {
    result = outcome
    Interlocked.Exchange(ref nativeCompleted, 1)
    try { owner.Post(owner.DrainFileDialog) } catch (_ Exception) { }
  }

  internal func Cancel() {
    tcs.TrySetResult(FileDialogResult(FileDialogStatus.Cancelled, []string{}))
    if NativeCompleted { return }
    if let portal = linuxPortal {
      portal.Cancel()
      return
    }
    TryDismiss(window)
    if PlatOs.Win {
      lock (tcs) {
        cancelRetry ??= Timer((_) -> {
          try { owner.Post(() -> { if !NativeCompleted { TryDismiss(window) } }) } catch (_ Exception) { }
        }, nil, 50, 50)
      }
    }
  }

  internal func Complete() { if let value = result { tcs.TrySetResult(value) } }

  private func Receive(paths nint, filter int32) {
    try { result = ReadResult(paths, filter, filters.Length) }
    catch (err Exception) {
      let st = err is NativePathLimitException ? FileDialogStatus.TooLarge : FileDialogStatus.Failed
      result = FileDialogResult(st, []string{}, error: err.Message)
    } finally {
      ReleaseBuffers()
      Interlocked.Exchange(ref nativeCompleted, 1)
      lock (tcs) {
        cancelRetry?.Dispose()
        cancelRetry = nil
      }
      try { owner.Post(owner.DrainFileDialog) } catch (_ Exception) { }
    }
  }

  private func ReleaseBuffers() {
    WinApi.FreeGC(ref handle)
    arena.Dispose()
    WinApi.FreeHG(ref nativeFilters)
  }

  shared {
    private let unsupHints []string = []string{
      "not built with dialog support", "not supported",
      DBusWire.ErrPfx + "UnknownMethod:", DBusWire.ErrPfx + "UnknownInterface:",
      DBusWire.ErrPfx + "NotSupported:", DBusWire.ErrPfx + "ServiceUnknown:",
      DBusWire.ErrPfx + "NameHasNoOwner:",
    }

    @DllImport("user32.dll") private func EnumWindows(visitor nint, owner nint) int32;
    @DllImport("user32.dll") private func GetWindow(window nint, command uint32) nint;
    @DllImport("user32.dll", CharSet: CharSet.Unicode)
    private func GetClassNameW(window nint, name nint, cap int32) int32;

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func Callback(userData nint, paths nint, filter int32) {
      try {
        if let dlg = GCHandle.FromIntPtr(userData).Target as NativeFileDialog? { dlg.Receive(paths, filter) }
      } catch (_ Exception) { }
    }

    private func Set(ok uint8) {
      if ok == 0 { throw IOException(SDL.GetErrorS() ?? "Native chooser option failed") }
    }

    private func TryDismiss(window nint) {
      try {
        if PlatOs.Win {
          let owner = WinApi.SdlWin(window)
          if owner != nint(0) { EnumWindows(nint(&DismissOwnedDialog), owner) }
        } else if PlatOs.Mac {
          let owner = WinApi.SdlMac(window)
          let sheet = owner != nint(0) ? ObjC.M(owner, "attachedSheet") : nint(0)
          if sheet != nint(0) { ObjC.M(sheet, "cancel:", nint(0)) }
        }
      } catch (_ Exception) { }
    }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvStdcall)})
    private func DismissOwnedDialog(window nint, owner nint) int32 {
      try {
        if GetWindow(window, 4u) != owner { return 1 }
        let buf *char = stackalloc [64]char
        let len = GetClassNameW(window, nint(buf), 64)
        if len > 0 && Marshal.PtrToStringUni(nint(buf), len) == "#32770" {
          WinApi.PostMessageW(window, 16u, nuint(0), nint(0))
        }
      } catch (_ Exception) { }
      return 1
    }

    internal func Validate(kind FileDialogKind, options FileDialogOptions, embedded bool = false) {
      if kind < FileDialogKind.OpenFile || kind > FileDialogKind.Folder {
        throw ArgumentOutOfRangeException("kind")
      }
      ValidateStr(options.Title, 256, "Title")
      ValidateStr(options.InitialPath, 32768, "InitialPath")
      ValidateStr(options.SuggestedName, 256, "SuggestedName")
      if !embedded && options.InitialPath != "" && !Path.IsPathFullyQualified(options.InitialPath) {
        throw ArgumentException("InitialPath must be absolute")
      }
      if options.Multiple && kind == FileDialogKind.SaveFile {
        throw ArgumentException("Save dialogs select one file")
      }
      if options.Filters == nil || options.Filters.Count > 64 {
        throw ArgumentException("Filters must contain at most 64 entries")
      }
      if kind == FileDialogKind.Folder && options.Filters.Count != 0 {
        throw ArgumentException("Folder dialogs do not use file filters")
      }
      for f in options.Filters {
        ValidateStr(f.Name, 256, "Filter.Name")
        ValidateStr(f.Pattern, 1024, "Filter.Pattern")
        if f.Name.Length == 0 || f.Pattern.Length == 0 {
          throw ArgumentException("Filters need a label and extension pattern")
        }
        if f.Pattern == "*" { continue }
        for ext in f.Pattern.Split(';') {
          if ext.Length == 0 { throw ArgumentException("Filter extensions must be nonempty") }
          for ch in ext {
            if !Char.IsAsciiLetterOrDigit(ch) && ch != '-' && ch != '_' && ch != '.' {
              throw ArgumentException("Filters use semicolon-separated extensions or '*'")
            }
          }
        }
      }
    }

    private func ValidateStr(value string, limit int32, name string) {
      if value == nil || value.Length > limit || value.IndexOf(char(0)) >= 0 {
        throw ArgumentException(name + " exceeds its limit or contains NUL")
      }
    }

    internal func ReadResult(paths nint, filter int32, filterCount int32) FileDialogResult {
      if paths == nint(0) {
        let err = SDL.GetErrorS() ?? "Native chooser failed"
        var unsup = false
        for h in unsupHints { if err.Contains(h, StringComparison.OrdinalIgnoreCase) { unsup = true } }
        let big = err.Contains("exceeds", StringComparison.OrdinalIgnoreCase)
          || err.Contains("excessive", StringComparison.OrdinalIgnoreCase)
        return FileDialogResult(unsup ? FileDialogStatus.Unsupported
          : big ? FileDialogStatus.TooLarge : FileDialogStatus.Failed, []string{}, error: err)
      }
      let values = List[string]()
      var units = 0
      for i in 0 ... (NativeFilePaths.MaxCount + 1) {
        let ptr = Marshal.ReadIntPtr(paths, i * nint.Size)
        if ptr == nint(0) {
          let sel = filter >= 0 && filter < filterCount ? filter : -1
          return FileDialogResult(values.Count == 0 ? FileDialogStatus.Cancelled : FileDialogStatus.Success,
            values.ToArray(), sel)
        }
        if i == NativeFilePaths.MaxCount { throw NativePathLimitException("Exceeds 4096 paths") }
        let len = WinApi.Utf8Len(ptr, NativeFilePaths.MaxUtf8Bytes)
        if len > NativeFilePaths.MaxUtf8Bytes { throw NativePathLimitException("Path exceeds budget") }
        NativeFilePaths.Add(values, Marshal.PtrToStringUTF8(ptr, len), ref units)
      }
      throw InvalidDataException("Native chooser file list is unterminated")
    }
  }
}

internal sealed class LinuxPortalFileDialog(onComplete Action[FileDialogResult]) {
  private const Dest string = "org.freedesktop.portal.Desktop"
  private const PortalPath string = "/org/freedesktop/portal/desktop"
  private const Chooser string = "org.freedesktop.portal.FileChooser"
  private const Request string = "org.freedesktop.portal.Request"

  private let gate object = Object()
  private var client DBusClient?
  private var sub IDisposable?
  private var expectedPath string = ""
  private var actualPath string = ""
  private var buffered DBusMessage?
  private var completed int32
  private var cancelled bool

  internal func Start(parentWin string, kind FileDialogKind, title string, initialPath string,
    multiple bool, filters []FileDialogFilter) {
    let _ = Task.Run(() -> RunAsync(parentWin, kind, title, initialPath, multiple, filters))
  }

  internal func Cancel() {
    var active DBusClient?
    var path = ""
    lock (gate) {
      cancelled = true
      active = client
      path = actualPath.Length > 0 ? actualPath : expectedPath
    }
    if let conn = active && path.Length > 0 && conn.IsConnected {
      let _ = Task.Run(() -> CloseAsync(conn, path))
    }
    Complete(Res(FileDialogStatus.Cancelled))
  }

  private async func RunAsync(parentWin string, kind FileDialogKind, title string, initialPath string,
    multiple bool, filters []FileDialogFilter) Task {
    guard let address = DBusAddress.Session else {
      Complete(Res(FileDialogStatus.Unsupported, "D-Bus session bus is unavailable"))
      return
    }
    let conn = DBusClient(address,
      (_ Exception) -> Complete(Res(FileDialogStatus.Failed, "Portal D-Bus closed")))
    lock (gate) {
      if cancelled || Volatile.Read(in completed) != 0 {
        conn.Dispose()
        return
      }
      client = conn
    }
    try {
      using let c1 = CancellationTokenSource(5000)
      await conn.ConnectAsync(c1.Token).ConfigureAwait(false)
      let tok = "goo_" + Interlocked.Increment(ref nextToken).ToString(CultureInfo.InvariantCulture)
      let sender = conn.UniqueName.TrimStart(':').Replace('.', '_')
      lock (gate) { expectedPath = "/org/freedesktop/portal/desktop/request/" + sender + "/" + tok }
      let s = await conn.AddMatchAsync(Dest, nil, Request, "Response", OnSignal).ConfigureAwait(false)
      lock (gate) {
        if cancelled || Volatile.Read(in completed) != 0 {
          s.Dispose()
          return
        }
        sub = s
      }
      let w = DBusWriter(256).S(parentWin).S(title.Length > 0 ? title
        : kind == FileDialogKind.SaveFile ? "Save File"
        : kind == FileDialogKind.Folder ? "Open Folder" : "Open File")
      w.Arr(8, () -> {
        w.DS("handle_token", tok).DB("modal", parentWin.Length > 0)
        if kind == FileDialogKind.Folder { w.DB("directory", true) }
        if kind != FileDialogKind.SaveFile && multiple { w.DB("multiple", true) }
        if filters.Length > 0 { WriteFilters(w, filters) }
        if initialPath.Length > 0 {
          let isDir = Directory.Exists(initialPath)
          let folder = isDir ? initialPath : Path.GetDirectoryName(initialPath) ?? ""
          if folder.Length > 0 { WritePathOpt(w, "current_folder", folder) }
          if kind == FileDialogKind.SaveFile && !isDir {
            let name = Path.GetFileName(initialPath)
            if name.Length > 0 { w.DS("current_name", name) }
            if File.Exists(initialPath) { WritePathOpt(w, "current_file", initialPath) }
          }
        }
      })
      using let c2 = CancellationTokenSource(10000)
      let method = kind == FileDialogKind.SaveFile ? "SaveFile" : "OpenFile"
      let reply = await conn.CallAsync(Dest, PortalPath, Chooser, method,
        "ssa{sv}", w.ToArray(), cancellationToken: c2.Token).ConfigureAwait(false)
      let reqPath = reply.Reader().S()
      var pending DBusMessage?
      var shouldClose = false
      lock (gate) {
        actualPath = reqPath
        if cancelled { shouldClose = true }
        else if let buf = buffered && buf.Path == reqPath {
          pending = buf
          buffered = nil
        }
      }
      if shouldClose {
        if reqPath.Length > 0 && conn.IsConnected { await CloseAsync(conn, reqPath).ConfigureAwait(false) }
        Complete(Res(FileDialogStatus.Cancelled))
        return
      }
      if let msg = pending { Complete(ParseResponseMessage(msg)) }
    } catch (err DBusErrorReplyException) {
      Complete(Res(DBusWire.IsUnsupported(err.ErrorName)
        ? FileDialogStatus.Unsupported : FileDialogStatus.Failed, err.Message))
    } catch (err DBusConnectionException) { Complete(Res(FileDialogStatus.Unsupported, err.Message)) }
    catch (err Exception) { Complete(Res(FileDialogStatus.Failed, err.Message)) }
  }

  private func OnSignal(msg DBusMessage) {
    if Volatile.Read(in completed) != 0 { return }
    var hit = false
    lock (gate) {
      if actualPath.Length > 0 { hit = msg.Path == actualPath }
      else if expectedPath.Length > 0 && msg.Path == expectedPath { hit = true }
      else { buffered = msg }
    }
    if hit { Complete(ParseResponseMessage(msg)) }
  }

  private func Complete(res FileDialogResult) {
    if Interlocked.Exchange(ref completed, 1) != 0 { return }
    var s IDisposable?
    var c DBusClient?
    lock (gate) {
      s = sub
      sub = nil
      c = client
      client = nil
      buffered = nil
    }
    try { s?.Dispose() } catch (_ Exception) { }
    try { c?.Dispose() } catch (_ Exception) { }
    onComplete(res)
  }

  shared {
    private var nextToken int64

    private func Res(st FileDialogStatus, err string = "") FileDialogResult ->
      FileDialogResult(st, []string{}, error: err)

    private async func CloseAsync(conn DBusClient, path string) Task {
      try {
        using let cts = CancellationTokenSource(2000)
        let _ = await conn.CallAsync(Dest, path, Request, "Close", cancellationToken: cts.Token)
          .ConfigureAwait(false)
      } catch (_ Exception) { }
    }

    private func WritePathOpt(w DBusWriter, key string, path string) {
      let n = Encoding.UTF8.GetByteCount(path)
      let bytes = [n + 1]uint8
      if n > 0 { Encoding.UTF8.GetBytes(path, 0, path.Length, bytes, 0) }
      w.Dict(key, "ay").Bytes(bytes)
    }

    private func WriteFilters(w DBusWriter, filters []FileDialogFilter) {
      w.Dict("filters", "a(sa(us))").Arr(8, () -> {
        for f in filters {
          w.A(8).S(f.Name).Arr(8, () -> {
            for glob in ExpandFilterPatterns(f.Pattern) { w.A(8).U(0u).S(glob) }
          })
        }
      })
    }

    internal func ExpandFilterPatterns(pattern string) []string {
      if pattern == "*" { return []string{"*"} }
      let parts = pattern.Split(';')
      let res = [parts.Length]string
      for i in 0 ... parts.Length {
        let sb = StringBuilder(parts[i].Length * 4 + 2).Append("*.")
        for ch in parts[i] {
          if (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') {
            sb.Append('[').Append(Char.ToLowerInvariant(ch)).Append(Char.ToUpperInvariant(ch)).Append(']')
          } else { sb.Append(ch) }
        }
        res[i] = sb.ToString()
      }
      return res
    }

    internal func ParseResponseMessage(msg DBusMessage) FileDialogResult {
      try {
        if msg.Signature != "ua{sv}" { return Res(FileDialogStatus.Failed, "Malformed portal response") }
        let r = msg.Reader()
        let code = r.U()
        if code == 1u { return Res(FileDialogStatus.Cancelled) }
        if code != 0u {
          return Res(FileDialogStatus.Failed,
            "Portal file chooser failed (" + code.ToString(CultureInfo.InvariantCulture) + ")")
        }
        var uris []?string
        var bad = false
        r.Dict((k) -> {
          if k != "uris" { r.SkipVar() }
          else if r.Sig() == "as" { uris = r.SArr() }
          else { bad = true }
          return
        })
        return !bad && uris != nil ? DecodeFileUris(uris)
          : Res(FileDialogStatus.Failed, "Malformed portal response")
      } catch (err NativePathLimitException) { return Res(FileDialogStatus.TooLarge, err.Message) }
      catch (err Exception) { return Res(FileDialogStatus.Failed, err.Message) }
    }

    internal func DecodeFileUris(rawUris []string) FileDialogResult {
      if rawUris.Length > NativeFilePaths.MaxCount {
        return Res(FileDialogStatus.TooLarge, "Portal file chooser exceeds 4096 paths")
      }
      let vals = List[string](rawUris.Length)
      var total = 0
      var units = 0
      for uri in rawUris {
        let n = Encoding.UTF8.GetByteCount(uri)
        total += n
        if n > 131072 || total > 4194304 {
          return Res(FileDialogStatus.TooLarge, "Portal file chooser exceeds its path text budget")
        }
        if !uri.StartsWith("file:///", StringComparison.Ordinal) {
          return Res(FileDialogStatus.Failed, "Portal file chooser returned a nonlocal URI")
        }
        if !Uri.TryCreate(uri, UriKind.Absolute, out var parsed) || !parsed.IsFile {
          return Res(FileDialogStatus.Failed, "Portal file chooser returned an invalid file URI")
        }
        NativeFilePaths.Add(vals, parsed.LocalPath, ref units)
      }
      return FileDialogResult(vals.Count == 0 ? FileDialogStatus.Cancelled : FileDialogStatus.Success,
        vals.ToArray(), -1)
    }
  }
}
