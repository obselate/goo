package Goo

import System
import System.Collections.Generic
import System.Globalization
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Security.Cryptography
import System.Text
import System.Threading
import System.Threading.Channels
import System.Threading.Tasks

/// Reports native tray registration, not whether the user can see the icon.
public enum TrayStatus {
  /// The native host accepted the icon.
  Registered;
  /// No tray host is available. The live icon registers when a host appears.
  NoHost;
  /// The platform or requested menu feature is not supported.
  Unsupported;
  /// The icon or its owner is closed.
  Closed;
  /// The native operation failed.
  Failed;
}

/// Describes tray icon images, tooltip, and menu. Create and Update copy pixels and menu before returning.
public class TrayOptions {
  private var tooltip string = ""
  private var menu IReadOnlyList[MenuItem] = Array.Empty[MenuItem]()
  private var icons IReadOnlyList[ImageSource] = Array.Empty[ImageSource]()

  /// Gets one or more icon sizes (1 to 512 pixels per side). The first entry is the primary icon.
  public prop Icons IReadOnlyList[ImageSource] { get -> icons init -> icons = value ?? Array.Empty[ImageSource]() }
  /// Gets the tooltip, with at most 127 UTF-16 units and no NUL characters. Hosts may hide it.
  public prop Tooltip string { get -> tooltip init -> tooltip = value ?? "" }
  /// Gets the native menu. Include an Open command because some hosts consume primary clicks.
  public prop Menu IReadOnlyList[MenuItem] { get -> menu init -> menu = value ?? Array.Empty[MenuItem]() }

  /// Creates empty options. Set Icons before use.
  public init() { }

  /// Creates tray options from a single ImageSource.
  public init(icon ImageSource, tooltip string = "", menu IReadOnlyList[MenuItem]? = nil) {
    ArgumentNullException.ThrowIfNull(icon)
    Icons = []ImageSource{ icon }
    Tooltip = tooltip
    Menu = menu ?? Array.Empty[MenuItem]()
  }

  /// Creates tray options from multi-size ImageSource entries.
  public init(icons IReadOnlyList[ImageSource], tooltip string = "", menu IReadOnlyList[MenuItem]? = nil) {
    ArgumentNullException.ThrowIfNull(icons)
    Icons = icons
    Tooltip = tooltip
    Menu = menu ?? Array.Empty[MenuItem]()
  }
}

/// Owns a native tray icon on the application's UI thread.
public class TrayIcon : IDisposable {
  private let ownerThreadId int32 = Environment.CurrentManagedThreadId
  private let id string
  private var backend TrayBackend?
  private var status TrayStatus
  private var statusChanged CellHandlers[Action[TrayStatus]]
  private var activated CellHandlers[Action]
  private var commandActivated CellHandlers[Action[string]]

  /// Gets the stable icon identity supplied when opened.
  public prop Id string { get -> id }
  /// Gets the current registration status on the UI thread.
  public prop Status TrayStatus { get -> status }
  /// Occurs on the UI thread when registration changes.
  public event StatusChanged Action[TrayStatus] {
    add { statusChanged.Add(value) }
    remove { statusChanged.Remove(value) }
  }
  /// Occurs on the UI thread after native primary activation. A menu can consume this gesture.
  public event Activated Action {
    add { activated.Add(value) }
    remove { activated.Remove(value) }
  }
  /// Occurs on the UI thread after a native menu selects a stable item ID.
  public event CommandActivated Action[string] {
    add { commandActivated.Add(value) }
    remove { commandActivated.Remove(value) }
  }

  private init(identity string) { id = identity }

  private func requireUiThread(op string) {
    if Environment.CurrentManagedThreadId != ownerThreadId {
      throw InvalidOperationException(op + " must run on the UI thread that opened the tray icon")
    }
  }

  /// Replaces icon images, tooltip, and menu while keeping the immutable Id.
  /// @param options The replacement icon images, tooltip, and menu.
  /// @returns True when the icon remains registered or observing host availability.
  public func Update(options TrayOptions) bool {
    requireUiThread("TrayIcon.Update")
    if status == TrayStatus.Closed { return false }
    let res = backend!!.Update(TrayContent(id, options))
    if res != TrayStatus.Failed && res != TrayStatus.Unsupported { SetStatus(res) }
    return res == TrayStatus.Registered || res == TrayStatus.NoHost
  }

  /// Unregisters the icon on its UI thread. Repeated calls have no effect.
  public func Dispose() {
    requireUiThread("TrayIcon.Dispose")
    if status == TrayStatus.Closed { return }
    backend?.Dispose()
    backend = nil
    activeIcons.Remove(this)
    SetStatus(TrayStatus.Closed)
  }

  internal func SetStatus(value TrayStatus) {
    if status == value { return }
    status = value
    statusChanged.Raise(value, (h, v) -> h(v))
  }

  internal func PostStatus(value TrayStatus) {
    let _ = Application.PostUnowned(() -> { if status != TrayStatus.Closed { SetStatus(value) } })
  }

  private func PostWithToken(nativeToken string?, run Action) {
    let _ = Application.PostUnowned(() -> {
      if status == TrayStatus.Closed { return }
      let prev = Application.CurrentActivationToken
      Application.CurrentActivationToken = nativeToken
      try { run() } finally { Application.CurrentActivationToken = prev }
    })
  }

  internal func PostActivation(nativeToken string? = nil) ->
    PostWithToken(nativeToken, () -> activated.Raise(h -> h()))
  internal func PostCommand(itemId string, nativeToken string? = nil) ->
    PostWithToken(nativeToken, () -> commandActivated.Raise(itemId, (h, v) -> h(v)))

  shared {
    private let activeIcons List[TrayIcon] = List[TrayIcon]()
    internal prop ActiveCount int32 { get -> activeIcons.Count }

    internal func DisposeAll() {
      while activeIcons.Count > 0 { activeIcons[activeIcons.Count - 1].Dispose() }
    }

    internal func Open(id string, options TrayOptions) TrayIcon? {
      let content = TrayContent(id, options)
      if !PlatOs.Desktop || OperatingSystem.IsBrowser() { return nil }
      let icon = TrayIcon(content.Id)
      var res = TrayStatus.Unsupported
      icon.backend = PlatOs.Win ? WindowsTrayBackend.Create(icon, content, out res)
        : PlatOs.Mac ? MacTrayBackend.Create(icon, content, out res)
        : LinuxTrayBackend.Create(icon, content, out res)
      icon.status = res
      if icon.backend == nil { return nil }
      activeIcons.Add(icon)
      return icon
    }
  }
}

internal interface TrayBackend : IDisposable {
  func Update(content TrayContent) TrayStatus;
}

internal class TrayContent {
  internal let Id string
  internal let Width int32
  internal let Height int32
  internal let PrimaryPixels []uint8
  internal let Tooltip string
  internal let Menu NativeMenuSnapshot

  internal init(id string, options TrayOptions) {
    ArgumentNullException.ThrowIfNull(id)
    ArgumentNullException.ThrowIfNull(options)
    if id.Length == 0 || id.Length > 255 || id.Contains(char(0)) {
      throw ArgumentException("Id must be 1..255 UTF-16 units with no NUL", "id")
    }
    if options.Icons.Count == 0 {
      throw ArgumentException("TrayOptions.Icons must contain at least one ImageSource", "options")
    }
    if options.Tooltip.Length > 127 || options.Tooltip.Contains(char(0)) {
      throw ArgumentException("Tooltip must be at most 127 UTF-16 units with no NUL", "options")
    }
    var primary = Array.Empty[uint8]()
    var pw = 0
    var ph = 0
    for i in 0 ... options.Icons.Count {
      let src = options.Icons[i]
      if Object.ReferenceEquals(src, nil) { throw ArgumentNullException("options") }
      ObjectDisposedException.ThrowIf(src.IsDisposed, "ImageSource")
      if src.Width <= 0 || src.Width > 512 || src.Height <= 0 || src.Height > 512 {
        throw ArgumentOutOfRangeException("options", "Tray icon dimensions must be 1 to 512 pixels")
      }
      let rgba = [src.Width * src.Height * 4]uint8
      src.CopyStraightPixels(rgba)
      if i == 0 {
        pw = src.Width
        ph = src.Height
        primary = rgba
      }
    }
    Id = id
    Width = pw
    Height = ph
    PrimaryPixels = primary
    Tooltip = options.Tooltip
    Menu = NativeMenuSnapshot(options.Menu)
  }
}

@StructLayout(LayoutKind.Explicit, Size: 976)
internal struct TrayWinData {
  @FieldOffset(0) internal var Size uint32
  @FieldOffset(8) internal var Window nint
  @FieldOffset(16) internal var Id uint32
  @FieldOffset(20) internal var Flags uint32
  @FieldOffset(24) internal var Callback uint32
  @FieldOffset(32) internal var Image nint
  @FieldOffset(40) internal var Tip uint16
  @FieldOffset(816) internal var Version uint32
  @FieldOffset(952) internal var Guid Guid
}

@StructLayout(LayoutKind.Sequential)
internal data struct TrayWinIcon(Icon int32, X uint32 = 0u, Y uint32 = 0u,
  Mask nint = default(nint), Color nint = default(nint)) { }

@StructLayout(LayoutKind.Explicit, Size: 40)
internal struct TrayWinIdent {
  @FieldOffset(0) internal var Size uint32
  @FieldOffset(8) internal var Window nint
  @FieldOffset(16) internal var Id uint32
  @FieldOffset(20) internal var Guid Guid
}

internal unsafe class WindowsTrayBackend(owner TrayIcon, handle nint,
  value TrayContent, identifier uint32) : TrayBackend {
  private let icon TrayIcon = owner
  private var window nint = handle
  private let identity Guid = Guid(SHA256.HashData(Encoding.UTF8.GetBytes(value.Id)).AsSpan(0, 16))
  private let id uint32 = identifier
  private var root GCHandle
  private var image nint
  private var content TrayContent = value
  private var registered bool
  private var closed bool

  public func Update(value TrayContent) TrayStatus {
    if closed { return TrayStatus.Closed }
    if value.Menu.Actions.Count > int16.MaxValue { return TrayStatus.Unsupported }
    let next = CreateImage(value)
    if next == nint(0) { return TrayStatus.Failed }
    let res = registered && FindWindowW("Shell_TrayWnd", nint(0)) != nint(0)
      ? (Notify(1u, next, value.Tooltip) ? TrayStatus.Registered : TrayStatus.Failed)
      : Register(next, value.Tooltip)
    if res == TrayStatus.Failed {
      DestroyIcon(next)
      return res
    }
    if image != nint(0) { DestroyIcon(image) }
    image = next
    content = value
    return res
  }

  public func Dispose() {
    if closed { return }
    closed = true
    if registered { Notify(2u, image, content.Tooltip) }
    registered = false
    if root.IsAllocated {
      WinApi.Unsub(window, nint(&Dispatch), nuint(id))
      root.Free()
    }
    if window != nint(0) {
      DestroyWindow(window)
      window = nint(0)
    }
    if image != nint(0) {
      DestroyIcon(image)
      image = nint(0)
    }
    ReleaseId(id)
  }

  private func Register(v nint, tooltip string) TrayStatus {
    registered = false
    if FindWindowW("Shell_TrayWnd", nint(0)) == nint(0) { return TrayStatus.NoHost }
    if !Notify(0u, v, tooltip) { return TrayStatus.Failed }
    if !Notify(4u, v, tooltip) {
      Notify(2u, v, tooltip)
      return TrayStatus.Failed
    }
    registered = true
    return TrayStatus.Registered
  }

  private func Notify(op uint32, v nint, tooltip string) bool {
    var data = TrayWinData{
      Size: uint32(Marshal.SizeOf[TrayWinData]()), Window: window, Id: id,
      Flags: 0xA7u, Callback: cbMsg, Image: v, Version: 4u, Guid: identity,
    }
    let tip *uint16 = &data.Tip
    for i in 0 ... tooltip.Length { tip[i] = uint16(tooltip[i]) }
    tip[tooltip.Length] = uint16(0)
    return Shell_NotifyIconW(op, &data) != 0
  }

  private func ShowMenu() {
    if closed || content.Menu.Items.Count == 0 { return }
    var loc = WinPt()
    var bounds = WindowsRect(0, 0, 0, 0)
    var ident = TrayWinIdent{
      Size: uint32(Marshal.SizeOf[TrayWinIdent]()), Window: window, Id: id, Guid: identity,
    }
    if Shell_NotifyIconGetRect(&ident, &bounds) >= 0 {
      loc = WinPt(bounds.Left + (bounds.Right - bounds.Left) / 2, bounds.Bottom)
    } else if WinApi.GetCursorPos(out loc) == 0 {
      icon.PostStatus(TrayStatus.Failed)
      return
    }
    SetForegroundWindow(window)
    let res = WindowsMenuBridge.ShowTrayContext(window, loc.X, loc.Y, content.Menu)
    if res.Status == NativeMenuStatus.Success { icon.PostCommand(res.ItemId) }
    else if res.Status == NativeMenuStatus.Failed { icon.PostStatus(TrayStatus.Failed) }
    if !closed {
      Notify(3u, image, content.Tooltip)
      WinApi.PostMessageW(window, 0u, nuint(0), nint(0))
    }
  }

  shared {
    private let idGate object = Object()
    private let recycled Stack[uint32] = Stack[uint32]()
    private var nextId int32
    private var cbMsg uint32
    private var taskbarMsg uint32

    private func AcquireId() uint32 {
      lock idGate {
        if recycled.Count > 0 { return recycled.Pop() }
        return nextId >= uint16.MaxValue ? 0u : uint32(++nextId)
      }
    }

    private func ReleaseId(v uint32) {
      if v != 0u && v <= uint16.MaxValue { lock idGate { recycled.Push(v) } }
    }

    @DllImport("user32.dll", CharSet: CharSet.Unicode, SetLastError: true)
    private func CreateWindowExW(ex uint32, cls string, name string, style uint32, x int32, y int32,
      w int32, h int32, parent nint, menu nint, inst nint, param nint) nint;
    @DllImport("user32.dll") private func DestroyWindow(w nint) int32;
    @DllImport("shell32.dll") private func Shell_NotifyIconW(op uint32, v *TrayWinData) int32;
    @DllImport("shell32.dll") private func Shell_NotifyIconGetRect(v *TrayWinIdent, r *WindowsRect) int32;
    @DllImport("user32.dll", CharSet: CharSet.Unicode) private func RegisterWindowMessageW(n string) uint32;
    @DllImport("user32.dll", CharSet: CharSet.Unicode) private func FindWindowW(n string, t nint) nint;
    @DllImport("user32.dll") private func CreateIconIndirect(v *TrayWinIcon) nint;
    @DllImport("user32.dll") private func DestroyIcon(v nint) int32;
    @DllImport("user32.dll") private func SetForegroundWindow(w nint) int32;
    @DllImport("gdi32.dll") private func CreateBitmap(w int32, h int32, p uint32, b uint32, px nint) nint;

    internal func Create(icon TrayIcon, content TrayContent, out status TrayStatus) TrayBackend? {
      status = TrayStatus.Unsupported
      if content.Menu.Actions.Count > int16.MaxValue { return nil }
      let h = CreateWindowExW(0u, "STATIC", "GooTrayHost", 0u, 0, 0, 0, 0,
        nint(-3), nint(0), nint(0), nint(0))
      if h == nint(0) {
        status = TrayStatus.Failed
        return nil
      }
      let ident = AcquireId()
      if cbMsg == 0u {
        cbMsg = RegisterWindowMessageW("Goo.Tray.Callback.1")
        taskbarMsg = RegisterWindowMessageW("TaskbarCreated")
      }
      if ident == 0u || cbMsg == 0u || taskbarMsg == 0u {
        if ident != 0u { status = TrayStatus.Failed }
        DestroyWindow(h)
        ReleaseId(ident)
        return nil
      }
      status = TrayStatus.Failed
      let res = WindowsTrayBackend(icon, h, content, ident)
      res.root = GCHandle.Alloc(res)
      if WinApi.Sub(h, nint(&Dispatch), nuint(res.id), nuint(GCHandle.ToIntPtr(res.root))) != 0 {
        status = res.Update(content)
        if status != TrayStatus.Failed { return res }
      }
      res.Dispose()
      return nil
    }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvStdcall)})
    private func Dispatch(window nint, msg uint32, wp nuint, lp nint, id nuint, data nuint) nint {
      var b WindowsTrayBackend?
      try {
        b = GCHandle.FromIntPtr(nint(data)).Target as WindowsTrayBackend
        if let cur = b && !cur.closed {
          if msg == taskbarMsg { cur.icon.PostStatus(cur.Register(cur.image, cur.content.Tooltip)) }
          else if msg == cbMsg && uint32((nuint(lp) >> 16) & nuint(0xFFFF)) == cur.id {
            let act = uint32(nuint(lp) & nuint(0xFFFF))
            if act == 0x400u || act == 0x401u { cur.icon.PostActivation() }
            else if act == 0x7Bu { let _ = Application.PostUnowned(cur.ShowMenu) }
            return nint(0)
          }
        }
      } catch (_ Exception) { b?.icon.PostStatus(TrayStatus.Failed) }
      return WinApi.DefSub(window, msg, wp, lp)
    }

    private func CreateImage(content TrayContent) nint {
      var hdr = WinApi.BmpHdr(content.Width, content.Height)
      let bmp = WinApi.CreateDIBSection(nint(0), in hdr, 0u, out var mem, nint(0), 0u)
      if bmp == nint(0) { return nint(0) }
      var mask = nint(0)
      try {
        if mem == nint(0) { return nint(0) }
        let dst = *uint8(mem)
        let px = content.PrimaryPixels
        for i in 0 ... content.Width * content.Height {
          let o = i * 4
          let a = int32(px[o + 3])
          dst[o] = uint8((int32(px[o + 2]) * a + 127) / 255)
          dst[o + 1] = uint8((int32(px[o + 1]) * a + 127) / 255)
          dst[o + 2] = uint8((int32(px[o]) * a + 127) / 255)
          dst[o + 3] = uint8(a)
        }
        let maskLen = ((content.Width + 15) / 16) * 2 * content.Height
        let empty *uint8 = stackalloc[maskLen]uint8
        Span[uint8](empty, maskLen).Clear()
        mask = CreateBitmap(content.Width, content.Height, 1u, 1u, nint(empty))
        if mask == nint(0) { return nint(0) }
        var info = TrayWinIcon(1, Mask: mask, Color: bmp)
        return CreateIconIndirect(&info)
      } finally {
        if mask != nint(0) { WinApi.DeleteObject(mask) }
        WinApi.DeleteObject(bmp)
      }
    }
  }
}

internal unsafe class MacTrayBackend(owner TrayIcon, value TrayContent) : TrayBackend {
  private let icon TrayIcon = owner
  private var item nint
  private var target nint
  private var menu nint
  private var content TrayContent = value
  private var closed bool

  public func Update(value TrayContent) TrayStatus {
    if closed { return TrayStatus.Closed }
    let img = CreateImage(value)
    if img == nint(0) { return TrayStatus.Failed }
    var next = nint(0)
    try {
      if value.Menu.Items.Count != 0 {
        next = MacMenuBridge.Build(value.Menu.Items, value.Menu, target)
        if next == nint(0) { return TrayStatus.Failed }
      }
      let btn = ObjC.M(item, "button")
      ObjC.M(btn, "setImage:", img)
      ObjC.MS(btn, "setToolTip:", value.Tooltip)
      ObjC.M(item, "setMenu:", next)
      ObjC.Rel(menu)
      menu = next
      next = nint(0)
      content = value
      return TrayStatus.Registered
    } finally {
      ObjC.Rel(img)
      ObjC.Rel(next)
    }
  }

  public func Dispose() {
    if closed { return }
    closed = true
    if item != nint(0) {
      ObjC.M(item, "setMenu:", nint(0))
      let btn = ObjC.M(item, "button")
      ObjC.M(btn, "setTarget:", nint(0))
      ObjC.M(btn, "setAction:", nint(0))
      ObjC.M(ObjC.CM("NSStatusBar", "systemStatusBar"), "removeStatusItem:", item)
      ObjC.ZeroRel(ref item)
    }
    ObjC.ZeroRel(ref menu)
    if target != nint(0) {
      targets.Remove(target)
      ObjC.ZeroRel(ref target)
    }
  }

  shared {
    private let targets Dictionary[nint, MacTrayBackend] = Dictionary[nint, MacTrayBackend]()
    private var targetClass nint
    private var activateSel nint
    private var clickSel nint

    internal func Create(icon TrayIcon, content TrayContent, out status TrayStatus) TrayBackend? {
      status = TrayStatus.Failed
      if targetClass == nint(0) {
        activateSel = ObjC.Sel("activate:")
        clickSel = ObjC.Sel("clicked:")
        targetClass = ObjC.RegClass("GooNativeTrayTarget",
          []string{"activate:", "clicked:"}, nint(&Dispatch), "v@:@")
        if targetClass == nint(0) { return nil }
      }
      let res = MacTrayBackend(icon, content)
      res.target = ObjC.AllocInit(targetClass)
      let bar = ObjC.CM("NSStatusBar", "systemStatusBar")
      res.item = ObjC.Retain(ObjC.DblArg(bar, ObjC.Sel("statusItemWithLength:"), -1.0))
      let btn = res.item != nint(0) ? ObjC.M(res.item, "button") : nint(0)
      if res.target != nint(0) && btn != nint(0) {
        targets.Add(res.target, res)
        ObjC.M(btn, "setTarget:", res.target)
        ObjC.M(btn, "setAction:", clickSel)
        status = res.Update(content)
        if status != TrayStatus.Failed { return res }
      }
      res.Dispose()
      return nil
    }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func Dispatch(receiver nint, sel nint, arg nint) {
      try {
        if !targets.TryGetValue(receiver, out var b) || b.closed { return }
        if sel == clickSel { b.icon.PostActivation() }
        else if sel == activateSel {
          let tag = int64(ObjC.M(arg, "tag"))
          if tag > 0 && tag <= b.content.Menu.Actions.Count {
            b.icon.PostCommand(b.content.Menu.Actions[int32(tag) - 1].Id)
          }
        }
      } catch (_ Exception) {
        if targets.TryGetValue(receiver, out var b) { b.icon.PostStatus(TrayStatus.Failed) }
      }
    }

    private func CreateImage(content TrayContent) nint {
      let sel = ObjC.Sel("initWithBitmapDataPlanes:pixelsWide:pixelsHigh:bitsPerSample:samplesPerPixel:"
        + "hasAlpha:isPlanar:colorSpaceName:bitmapFormat:bytesPerRow:bitsPerPixel:")
      let bmp = ObjC.InitBmp(ObjC.Alloc("NSBitmapImageRep"),
        sel, nint(0), nint(content.Width), nint(content.Height), nint(8), nint(4), uint8(1), uint8(0),
        ObjC.Str("NSDeviceRGBColorSpace"), nuint(2), nint(content.Width * 4), nint(32))
      if bmp == nint(0) { return nint(0) }
      try {
        let mem = ObjC.M(bmp, "bitmapData")
        if mem == nint(0) { return nint(0) }
        Marshal.Copy(content.PrimaryPixels, 0, mem, content.PrimaryPixels.Length)
        let tagged = ObjC.M(bmp, "bitmapImageRepByRetaggingWithColorSpace:",
          ObjC.CM("NSColorSpace", "sRGBColorSpace"))
        if tagged == nint(0) { return nint(0) }
        let scale = 18.0 / float64(Math.Max(content.Width, content.Height))
        let img = ObjC.InitSize(ObjC.Alloc("NSImage"), ObjC.Sel("initWithSize:"),
          MacPt(float64(content.Width) * scale, float64(content.Height) * scale))
        if img != nint(0) { ObjC.M(img, "addRepresentation:", tagged) }
        return img
      } finally { ObjC.Rel(bmp) }
    }
  }
}

internal sealed class LinuxTrayNode(id int32, item MenuItem?, enabled bool, children []LinuxTrayNode) {
  internal let Id int32 = id
  internal let Item MenuItem? = item
  internal let Children []LinuxTrayNode = children
  internal let Enabled bool = enabled
  internal let Label string = item?.Text.Replace("_", "__", StringComparison.Ordinal) ?? ""
}

internal sealed class LinuxTrayState {
  internal let Content TrayContent
  internal let Argb []uint8
  internal let Revision uint32
  internal let Direction string = CultureInfo.CurrentUICulture.TextInfo.IsRightToLeft ? "rtl" : "ltr"
  internal let Nodes Dictionary[int32, LinuxTrayNode] = Dictionary[int32, LinuxTrayNode]()
  internal let Ids Dictionary[string, int32] = Dictionary[string, int32](StringComparer.Ordinal)
  internal let Root LinuxTrayNode

  internal init(content TrayContent, prev LinuxTrayState?, ref nextId int32) {
    Content = content
    let px = content.PrimaryPixels
    Argb = [px.Length]uint8
    for i in 0 ... content.Width * content.Height {
      let o = i * 4
      Argb[o] = px[o + 3]
      Argb[o + 1] = px[o]
      Argb[o + 2] = px[o + 1]
      Argb[o + 3] = px[o + 2]
    }
    Revision = prev == nil ? 1u : prev.Revision + 1u
    Root = LinuxTrayNode(0, nil, true, Build(content.Menu.Items, true, prev, ref nextId))
    Nodes.Add(0, Root)
  }

  private func Build(items IReadOnlyList[MenuItem], on bool, prev LinuxTrayState?,
    ref nextId int32) []LinuxTrayNode {
    if items.Count == 0 { return Array.Empty[LinuxTrayNode]() }
    let nodes = [items.Count]LinuxTrayNode
    for i in 0 ... items.Count {
      let it = items[i]
      var id int32
      if it.Separator || prev == nil || !prev.Ids.TryGetValue(it.Id, out id) {
        if nextId == int32.MaxValue { throw OverflowException("Tray menu identity space exhausted") }
        id = ++nextId
      }
      if !it.Separator { Ids.Add(it.Id, id) }
      let active = on && it.Enabled
      let node = LinuxTrayNode(id, it, active, Build(it.Items, active, prev, ref nextId))
      nodes[i] = node
      Nodes.Add(id, node)
    }
    return nodes
  }
}

internal sealed class LinuxTrayBackend : TrayBackend, IDBusPathHandler {
  private let icon TrayIcon
  private let conn DBusClient
  private let stop CancellationTokenSource = CancellationTokenSource()
  private let changes Channel[uint8]
  private let ready TaskCompletionSource[TrayStatus] =
    TaskCompletionSource[TrayStatus](TaskCreationOptions.RunContinuationsAsynchronously)
  private let subs List[IDisposable] = List[IDisposable](2)
  private let service string
  private var current LinuxTrayState
  private var run Task?
  private var nextMenuId int32
  private var closed int32
  private var connected int32
  private var reg int32
  private var token string?
  private var tokenSender string?

  public prop Path string { get -> ItemPath }
  public prop HandlesChildPaths bool { get -> true }

  private init(owner TrayIcon, content TrayContent, addr string) {
    icon = owner
    service = "org.kde.StatusNotifierItem-" + Environment.ProcessId.ToString() + "-"
      + Interlocked.Increment(ref nextSvc).ToString()
    let opts = BoundedChannelOptions(1)
    opts.FullMode = BoundedChannelFullMode.DropWrite
    opts.SingleReader = true
    changes = Channel.CreateBounded[uint8](opts)
    current = LinuxTrayState(content, nil, ref nextMenuId)
    conn = DBusClient(addr, (_ Exception) -> { changes.Writer.TryWrite(uint8(0)) })
  }

  public func Update(content TrayContent) TrayStatus {
    if Volatile.Read(in closed) != 0 { return TrayStatus.Closed }
    if Volatile.Read(in connected) == 0 { return TrayStatus.Failed }
    var next LinuxTrayState
    try { next = LinuxTrayState(content, Volatile.Read(in current), ref nextMenuId) }
    catch (_ OverflowException) { return TrayStatus.Unsupported }
    Volatile.Write(ref current, next)
    try {
      for sig in []string{"NewIcon", "NewToolTip", "NewTitle", "NewMenu"} {
        if !conn.TrySendSignal(ItemPath, ItemIface, sig) { return TrayStatus.Failed }
      }
      return conn.TrySendSignal(MenuPath, MenuIface, "LayoutUpdated", "ui",
        DBusWriter(16).U(next.Revision).I(0).ToArray())
        ? TrayStatus(Volatile.Read(in reg)) : TrayStatus.Failed
    } catch (err Exception) when (err is DBusConnectionException || err is ObjectDisposedException) {
      return TrayStatus.Failed
    }
  }

  public func Dispose() {
    if Interlocked.Exchange(ref closed, 1) != 0 { return }
    stop.Cancel()
    conn.Dispose()
    run?.GetAwaiter().GetResult()
    stop.Dispose()
  }

  private func WatchHost(m string) Task[IDisposable] ->
    conn.AddMatchAsync(WatchName, WatchPath, WatchName, m, (_) -> { changes.Writer.TryWrite(uint8(0)) })

  private async func RunAsync() Task {
    try {
      await conn.ConnectAsync().ConfigureAwait(false)
      conn.AddMethodHandler(this)
      if !await conn.TryRequestNameAsync(service).ConfigureAwait(false) {
        ready.TrySetResult(TrayStatus.Failed)
        return
      }
      using let watcher = await conn.WatchNameOwnerAsync(WatchName).ConfigureAwait(false)
      subs.Add(await WatchHost("StatusNotifierHostRegistered").ConfigureAwait(false))
      subs.Add(await WatchHost("StatusNotifierHostUnregistered").ConfigureAwait(false))
      Volatile.Write(ref connected, 1)
      var regOwner string?
      while !stop.IsCancellationRequested {
        if !conn.IsConnected { throw DBusConnectionException("Session D-Bus closed") }
        var owner = watcher.GetCurrentOwner()
        if owner == nil {
          Report(TrayStatus.NoHost)
          owner = await watcher.WaitForOwnerAsync(stop.Token).ConfigureAwait(false)
        }
        let changed = watcher.GetOwnerChangedCancellationToken(owner)
        using let _ = changed.Register(() -> { changes.Writer.TryWrite(uint8(0)) })
        try {
          if owner != regOwner {
            let _ = await conn.CallAsync(owner, WatchPath, WatchName, "RegisterStatusNotifierItem",
              "s", DBusClient.StrBody(service), DBusWire.FlagNoAutoStart)
              .WaitAsync(Timeout, stop.Token).ConfigureAwait(false)
            regOwner = owner
          }
          let body = DBusWriter(96).S(WatchName).S("IsStatusNotifierHostRegistered").ToArray()
          let reply = await conn.CallAsync(owner, WatchPath, PropsIface, "Get", "ss",
            body, DBusWire.FlagNoAutoStart).WaitAsync(Timeout, stop.Token).ConfigureAwait(false)
          let r = reply.Reader()
          if r.Sig() != "b" { throw DBusMessageException("Unexpected signature") }
          Report(r.Bool() ? TrayStatus.Registered : TrayStatus.NoHost)
          let _ = await changes.Reader.ReadAsync(stop.Token).ConfigureAwait(false)
        } catch (err DBusErrorReplyException) {
          if !changed.IsCancellationRequested && err.ErrorName != DBusWire.ErrPfx + "ServiceUnknown"
            && err.ErrorName != DBusWire.ErrPfx + "NameHasNoOwner" { rethrow }
        }
      }
    } catch (err Exception) when (err is OperationCanceledException || err is ObjectDisposedException) {
      if Volatile.Read(in closed) == 0 { Report(TrayStatus.Failed) }
    } catch (err Exception) when (err is DBusException || err is TimeoutException) {
      Report(TrayStatus.Failed)
    } finally {
      Volatile.Write(ref connected, 0)
      ready.TrySetResult(TrayStatus.Failed)
      for s in subs { s.Dispose() }
      conn.Dispose()
    }
  }

  private func Report(v TrayStatus) {
    Volatile.Write(ref reg, int32(v))
    if !ready.TrySetResult(v) && Volatile.Read(in closed) == 0 { icon.PostStatus(v) }
  }

  private func Err(ctx DBusMethodContext, kind string, msg string) ->
    ctx.ReplyError(DBusWire.ErrPfx + kind, msg)

  public func HandleMethod(ctx DBusMethodContext) {
    try {
      let req = ctx.Request
      if Volatile.Read(in closed) != 0 || (req.Path != ItemPath && req.Path != MenuPath) {
        Err(ctx, "UnknownObject", "Unknown or closed tray object")
      } else if req.Interface == PropsIface { HandleProps(ctx) }
      else if req.Interface == "org.freedesktop.DBus.Introspectable"
        && req.Member == "Introspect" && req.Signature == "" {
        ctx.Reply("s", DBusClient.StrBody(req.Path == ItemPath ? ItemXml : MenuXml))
      } else if req.Interface == "org.freedesktop.DBus.Peer" && req.Member == "Ping" && req.Signature == "" {
        ctx.ReplyEmpty()
      } else if req.Path == ItemPath && req.Interface == ItemIface { HandleItem(ctx) }
      else if req.Path == MenuPath && req.Interface == MenuIface { HandleMenu(ctx) }
      else { ctx.ReplyUnknownMethodError() }
    } catch (_ DBusMessageException) { Err(ctx, "InvalidArgs", "Invalid tray method arguments") }
    catch (_ Exception) {
      icon.PostStatus(TrayStatus.Failed)
      Err(ctx, "Failed", "The tray method failed")
    }
  }

  private func HandleItem(ctx DBusMethodContext) {
    let m = ctx.Request.Member
    let sig = ctx.Request.Signature
    let r = ctx.Request.Reader()
    if m == "ProvideXdgActivationToken" && sig == "s" {
      let b = r.Span()
      if b.Length > ApplicationActivation.MaxNativeTokenBytes {
        Err(ctx, "InvalidArgs", "Activation token too large")
        return
      }
      token = Encoding.UTF8.GetString(b)
      tokenSender = ctx.Request.Sender
      ctx.ReplyEmpty()
    } else if (m == "Activate" || m == "SecondaryActivate") && sig == "ii" {
      r.I()
      r.I()
      icon.PostActivation(ConsumeToken(ctx.Request.Sender))
      ctx.ReplyEmpty()
    } else if m == "ContextMenu" && sig == "ii" {
      r.I()
      r.I()
      if Volatile.Read(in current).Root.Children.Length == 0 { Err(ctx, "NotSupported", "No menu") }
      else if conn.TrySendSignal(MenuPath, MenuIface, "ItemActivationRequested", "iu",
        DBusWriter(16).I(0).U(0u).ToArray()) { ctx.ReplyEmpty() }
      else { Err(ctx, "Failed", "Menu host unavailable") }
    } else if m == "Scroll" && sig == "is" { Err(ctx, "NotSupported", "Scroll unsupported") }
    else { ctx.ReplyUnknownMethodError() }
  }

  private func ConsumeToken(sender string?) string? {
    let res = sender == tokenSender ? token : nil
    token = nil
    tokenSender = nil
    return res
  }

  private func HandleProps(ctx DBusMethodContext) {
    let menu = ctx.Request.Path == MenuPath
    let m = ctx.Request.Member
    if (m != "Get" || ctx.Request.Signature != "ss") && (m != "GetAll" || ctx.Request.Signature != "s") {
      ctx.ReplyUnknownMethodError()
      return
    }
    let r = ctx.Request.Reader()
    if r.S() != (menu ? MenuIface : ItemIface) {
      Err(ctx, "InvalidArgs", "Unknown tray interface")
      return
    }
    let st = Volatile.Read(in current)
    let w = DBusWriter()
    if m == "Get" {
      if !WriteProp(w, st, menu, r.S()) { Err(ctx, "UnknownProperty", "Unknown tray property") }
      else { ctx.Reply("v", w) }
      return
    }
    w.Arr(8, () -> {
      for spec in (menu ? MenuProps : ItemProps) {
        let k = spec.Substring(0, spec.IndexOf(':'))
        w.A(8).S(k)
        WriteProp(w, st, menu, k)
      }
    })
    ctx.Reply("a{sv}", w)
  }

  private func WriteProp(w DBusWriter, st LinuxTrayState, menu bool, name string) bool {
    if menu {
      switch name {
        case "Version" { w.VU(3u) }
        case "Status" { w.VS("normal") }
        case "TextDirection" { w.VS(st.Direction) }
        case "IconThemePath" { w.Sig("as").SArr(Array.Empty[string]()) }
        default { return false }
      }
      return true
    }
    switch name {
      case "Category" { w.VS("ApplicationStatus") }
      case "Id" { w.VS(st.Content.Id) }
      case "Title" { w.VS(st.Content.Tooltip) }
      case "Status" { w.VS("Active") }
      case "WindowId" { w.VU(0u) }
      case "ItemIsMenu" { w.VB(false) }
      case "Menu" { w.Sig("o").S(MenuPath) }
      case "IconPixmap" or "OverlayIconPixmap" or "AttentionIconPixmap" {
        WritePixmap(w.Sig("a(iiay)"), st, name == "IconPixmap")
      }
      case "ToolTip" {
        WritePixmap(w.Sig("(sa(iiay)ss)").A(8).S(""), st, true).S(st.Content.Tooltip).S("")
      }
      case "IconThemePath" or "IconName" or "OverlayIconName"
        or "AttentionIconName" or "AttentionMovieName" { w.VS("") }
      default { return false }
    }
    return true
  }

  private func HandleMenu(ctx DBusMethodContext) {
    let m = ctx.Request.Member
    let sig = ctx.Request.Signature
    let st = Volatile.Read(in current)
    let r = ctx.Request.Reader()
    if m == "GetLayout" && sig == "iias" {
      let id = r.I()
      let depth = r.I()
      let names = r.SArr()
      if depth < -1 || !st.Nodes.TryGetValue(id, out var node) {
        Err(ctx, "InvalidArgs", "Unknown menu node or depth")
        return
      }
      let w = DBusWriter().U(st.Revision)
      WriteLayout(w, node, depth, names)
      ctx.Reply("u(ia{sv}av)", w)
    } else if m == "GetGroupProperties" && sig == "aias" {
      let ids = r.IArr()
      let names = r.SArr()
      let w = DBusWriter()
      w.Arr(8, () -> {
        if ids.Length == 0 { for n in st.Nodes.Values { WriteGroupNode(w, n, names) } }
        else { for id in ids { if st.Nodes.TryGetValue(id, out var n) { WriteGroupNode(w, n, names) } } }
      })
      ctx.Reply("a(ia{sv})", w)
    } else if m == "GetProperty" && sig == "is" {
      let w = DBusWriter()
      if !st.Nodes.TryGetValue(r.I(), out var n) || !WriteNodeProp(w, n, r.S()) {
        Err(ctx, "InvalidArgs", "Unknown menu node or property")
      } else { ctx.Reply("v", w) }
    } else if m == "Event" && sig == "isvu" {
      let id = r.I()
      let act = r.S()
      r.SkipVar()
      r.U()
      if !MenuEvent(st, id, act, ctx.Request.Sender) { Err(ctx, "InvalidArgs", "Unknown menu node") }
      else { ctx.ReplyEmpty() }
    } else if (m == "EventGroup" && sig == "a(isvu)") || (m == "AboutToShowGroup" && sig == "ai") {
      let isEvt = m == "EventGroup"
      let end = r.Arr(isEvt ? 8 : 4)
      let w = DBusWriter()
      if !isEvt { w.IArr(Array.Empty[int32]()) }
      var recv = 0
      var found = 0
      w.Arr(4, () -> {
        while r.HasNext(end) {
          if isEvt { r.A(8) }
          let id = r.I()
          var ok = false
          if isEvt {
            let act = r.S()
            r.SkipVar()
            r.U()
            ok = MenuEvent(st, id, act, ctx.Request.Sender)
          } else { ok = st.Nodes.ContainsKey(id) }
          recv++
          if ok { found++ } else { w.I(id) }
        }
      })
      if recv > 0 && found == 0 { Err(ctx, "InvalidArgs", "No requested menu nodes exist") }
      else { ctx.Reply(isEvt ? "ai" : "aiai", w) }
    } else if m == "AboutToShow" && sig == "i" {
      if !st.Nodes.ContainsKey(r.I()) { Err(ctx, "InvalidArgs", "Unknown menu node") }
      else { ctx.Reply("b", DBusWriter(8).Bool(false)) }
    } else { ctx.ReplyUnknownMethodError() }
  }

  private func MenuEvent(st LinuxTrayState, id int32, act string, sender string?) bool {
    if !st.Nodes.TryGetValue(id, out var node) { return false }
    if act == "clicked" {
      let tok = ConsumeToken(sender)
      if let it = node.Item && node.Enabled && !it.Separator && node.Children.Length == 0 {
        icon.PostCommand(it.Id, tok)
      }
    }
    return true
  }

  shared {
    private const ItemPath string = "/StatusNotifierItem"
    private const MenuPath string = "/StatusNotifierItem/Menu"
    private const ItemIface string = "org.kde.StatusNotifierItem"
    private const MenuIface string = "com.canonical.dbusmenu"
    private const PropsIface string = "org.freedesktop.DBus.Properties"
    private const WatchName string = "org.kde.StatusNotifierWatcher"
    private const WatchPath string = "/StatusNotifierWatcher"
    private let Timeout TimeSpan = TimeSpan.FromSeconds(3)
    private var nextSvc int32

    private let ItemProps []string = ("Category:s Id:s Title:s Status:s WindowId:u ItemIsMenu:b "
      + "Menu:o IconName:s IconPixmap:a(iiay) IconThemePath:s OverlayIconName:s OverlayIconPixmap:a(iiay) "
      + "AttentionIconName:s AttentionIconPixmap:a(iiay) AttentionMovieName:s ToolTip:(sa(iiay)ss)").Split(' ')
    private let MenuProps []string = "Version:u Status:s TextDirection:s IconThemePath:as".Split(' ')
    private let NodeProps []string = ("type label enabled visible icon-name icon-data shortcut "
      + "toggle-type toggle-state children-display disposition").Split(' ')

    private let ItemXml string = BuildXml(ItemIface, ItemProps,
      "ProvideXdgActivationToken|s|;Activate|i,i|;SecondaryActivate|i,i|;ContextMenu|i,i|;Scroll|i,s|",
      "NewTitle|;NewIcon|;NewAttentionIcon|;NewOverlayIcon|;NewMenu|;NewToolTip|;NewStatus|s",
      "<node name='Menu'/>")

    private let MenuXml string = BuildXml(MenuIface, MenuProps,
      "GetLayout|i,i,as|u,(ia{sv}av);GetGroupProperties|ai,as|a(ia{sv});GetProperty|i,s|v;"
        + "Event|i,s,v,u|;EventGroup|a(isvu)|ai;AboutToShow|i|b;AboutToShowGroup|ai|ai,ai",
      "LayoutUpdated|u,i;ItemsPropertiesUpdated|a(ia{sv}),a(ias);ItemActivationRequested|i,u", "")

    private func BuildXml(iface string, props []string, methods string, signals string, tail string) string {
      let sb = StringBuilder(2048).Append("<node><interface name='org.freedesktop.DBus.Introspectable'>"
        + "<method name='Introspect'><arg type='s' direction='out'/></method></interface>"
        + "<interface name='org.freedesktop.DBus.Peer'><method name='Ping'/></interface>"
        + "<interface name='org.freedesktop.DBus.Properties'>"
        + "<method name='Get'><arg type='s' direction='in'/><arg type='s' direction='in'/>"
        + "<arg type='v' direction='out'/></method><method name='GetAll'>"
        + "<arg type='s' direction='in'/><arg type='a{sv}' direction='out'/></method>"
        + "</interface><interface name='").Append(iface).Append("'>")
      for spec in props {
        let p = spec.Split(':')
        sb.Append("<property name='").Append(p[0]).Append("' type='").Append(p[1]).Append("' access='read'/>")
      }
      for spec in methods.Split(';') {
        let p = spec.Split('|')
        sb.Append("<method name='").Append(p[0]).Append("'>")
        AppendArgs(sb, p[1], "in")
        AppendArgs(sb, p[2], "out")
        sb.Append("</method>")
      }
      for spec in signals.Split(';') {
        let p = spec.Split('|')
        sb.Append("<signal name='").Append(p[0]).Append("'>")
        AppendArgs(sb, p[1], "")
        sb.Append("</signal>")
      }
      return sb.Append("</interface>").Append(tail).Append("</node>").ToString()
    }

    private func AppendArgs(sb StringBuilder, types string, dir string) {
      if types.Length == 0 { return }
      for t in types.Split(',') {
        sb.Append("<arg type='").Append(t).Append('\'')
        if dir.Length != 0 { sb.Append(" direction='").Append(dir).Append('\'') }
        sb.Append("/>")
      }
    }

    internal func Create(icon TrayIcon, content TrayContent, out status TrayStatus) TrayBackend? {
      status = TrayStatus.Failed
      let addr = DBusAddress.Session
      if string.IsNullOrEmpty(addr) { return nil }
      let res = LinuxTrayBackend(icon, content, addr)
      res.run = Task.Run(res.RunAsync)
      try { status = res.ready.Task.WaitAsync(Timeout).GetAwaiter().GetResult() }
      catch (_ TimeoutException) { }
      if status != TrayStatus.Registered && status != TrayStatus.NoHost {
        res.Dispose()
        return nil
      }
      return res
    }

    private func WritePixmap(w DBusWriter, st LinuxTrayState, inc bool) DBusWriter -> w.Arr(8, () -> {
      if inc { w.A(8).I(st.Content.Width).I(st.Content.Height).Bytes(st.Argb) }
    })

    private func WriteLayout(w DBusWriter, n LinuxTrayNode, depth int32, names []string) {
      WriteGroupNode(w, n, names)
      w.Arr(1, () -> {
        if depth != 0 {
          for c in n.Children {
            w.Sig("(ia{sv}av)")
            WriteLayout(w, c, depth < 0 ? -1 : depth - 1, names)
          }
        }
      })
    }

    private func WriteGroupNode(w DBusWriter, n LinuxTrayNode, names []string) {
      w.A(8).I(n.Id).Arr(8, () -> {
        for name in NodeProps {
          if names.Length != 0 && Array.IndexOf(names, name) < 0 { continue }
          w.A(8).S(name)
          WriteNodeProp(w, n, name)
        }
      })
    }

    private func WriteNodeProp(w DBusWriter, n LinuxTrayNode, name string) bool {
      let it = n.Item
      switch name {
        case "type" { w.VS(it?.Separator == true ? "separator" : "standard") }
        case "label" { w.VS(n.Label) }
        case "enabled" { w.VB(n.Enabled) }
        case "visible" { w.VB(true) }
        case "icon-name" { w.VS("") }
        case "icon-data" { w.Sig("ay").Bytes(Array.Empty[uint8]()) }
        case "children-display" { w.VS(n.Children.Length > 0 ? "submenu" : "") }
        case "toggle-type" { w.VS(it?.Checked == true ? "checkmark" : "") }
        case "toggle-state" { w.VI(it?.Checked == true ? 1 : -1) }
        case "disposition" { w.VS("normal") }
        case "shortcut" {
          w.Sig("aas").Arr(4, () -> {
            if let v = it?.Shortcut {
              w.Arr(4, () -> {
                if v.Modifiers.HasCtrl { w.S("Control") }
                if v.Modifiers.HasAlt { w.S("Alt") }
                if v.Modifiers.HasShift { w.S("Shift") }
                if v.Modifiers.HasSuper { w.S("Super") }
                w.S(v.Key)
              })
            }
          })
        }
        default { return false }
      }
      return true
    }
  }
}
