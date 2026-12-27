package Goo

import System
import System.Collections.Generic
import System.ComponentModel
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Text
import System.Threading.Tasks

internal enum NativeMenuStatus { Success; Cancelled; Unsupported; Busy; OwnerClosed; Failed }

/// Describes one logical printable key and its exact modifiers.
public struct MenuShortcut : IEquatable[MenuShortcut] {
  /// Gets the single printable Unicode scalar used as the native key equivalent.
  public prop Key string { get; init; }
  /// Gets the modifiers. Super means Command on macOS.
  public prop Modifiers KeyModifiers { get; init; }

  /// Creates an empty shortcut with an empty key and no modifiers.
  public init() {
    Key = ""
    Modifiers = default(KeyModifiers)
  }

  /// Creates a shortcut with a printable key equivalent and optional modifiers.
  /// @param key The single printable Unicode scalar used as the native key equivalent.
  /// @param modifiers The modifier keys. The default is none.
  public init(key string, modifiers KeyModifiers = default(KeyModifiers)) {
    Key = key
    Modifiers = modifiers
  }

  /// Reports whether this shortcut equals another.
  public func Equals(other MenuShortcut) bool ->
    String.Equals(Key ?? "", other.Key ?? "", StringComparison.Ordinal) && Modifiers == other.Modifiers
  /// Reports whether this shortcut equals another object.
  public override func Equals(obj object?) bool -> obj is MenuShortcut other ? Equals(other) : false
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Key ?? "", Modifiers)

  shared {
    /// Creates a shortcut using Super on macOS or Ctrl on other platforms, evaluated when called.
    /// @param key The single printable Unicode scalar used as the native key equivalent.
    /// @param shift Whether Shift is also required.
    /// @param alt Whether Alt is also required.
    /// @returns The platform primary shortcut.
    public func Primary(key string, shift bool = false, alt bool = false) MenuShortcut ->
      MenuShortcut{
        Key: key,
        Modifiers: KeyModifiers.Primary | (shift ? KeyModifiers.Shift : default(KeyModifiers))
          | (alt ? KeyModifiers.Alt : default(KeyModifiers)),
      }
  }
}

/// Reports whether two native menu shortcuts are equal.
public func (left MenuShortcut) operator == (right MenuShortcut) bool -> left.Equals(right)
/// Reports whether two native menu shortcuts differ.
public func (left MenuShortcut) operator != (right MenuShortcut) bool -> !left.Equals(right)

/// Describes one immutable native menu row. Publishing copies the complete model.
public class MenuItem {
  private var id string = ""
  private var text string = ""
  private var items IReadOnlyList[MenuItem] = Array.Empty[MenuItem]()

  /// Gets the unique action identifier. Separators have an empty identifier.
  public prop Id string { get -> id init -> id = value ?? "" }
  /// Gets the native row title.
  public prop Text string { get -> text init -> text = value ?? "" }
  /// Gets whether the row can be selected. The default is true.
  public prop Enabled bool { get; init; }
  /// Gets whether the native checked indicator is present.
  public prop Checked bool { get; init; }
  /// Gets whether this row is a separator with no action or children.
  public prop Separator bool { get; init; }
  /// Gets the executable native accelerator, or no accelerator.
  public prop Shortcut MenuShortcut? { get; init; }
  /// Gets the child rows. The default is empty.
  public prop Items IReadOnlyList[MenuItem] { get -> items init -> items = value ?? Array.Empty[MenuItem]() }

  /// Creates an enabled row with empty text, identifier and children.
  public init() { Enabled = true }

  /// Creates a leaf native menu item.
  /// @param id The unique action identifier.
  /// @param text The native row title.
  /// @param shortcut The optional native accelerator.
  /// @param enabled Whether the row can be selected. The default is true.
  /// @param isChecked Whether the native checked indicator is present. The default is false.
  public init(id string, text string, shortcut MenuShortcut? = nil,
    enabled bool = true, isChecked bool = false) {
    Id = id
    Text = text
    Shortcut = shortcut
    Enabled = enabled
    Checked = isChecked
  }

  shared {
    /// Creates an immutable separator row.
    /// @returns A separator menu item.
    public func CreateSeparator() MenuItem -> MenuItem{ Separator: true }

    /// Creates a submenu row with copied child items.
    /// @param id The unique submenu identifier.
    /// @param text The submenu title.
    /// @param items The ordered child menu items.
    /// @returns A submenu item.
    public func Submenu(id string, text string, items ...MenuItem) MenuItem ->
      Submenu(id, text, Object.ReferenceEquals(items, nil) ? ReadOnlySpan[MenuItem].Empty : items.AsSpan())

    /// Creates a submenu row with copied child items from a span.
    /// @param id The unique submenu identifier.
    /// @param text The submenu title.
    /// @param items The ordered child menu items.
    /// @returns A submenu item.
    @OverloadResolutionPriority(1)
    public func Submenu(id string, text string, @ParamCollection items ReadOnlySpan[MenuItem]) MenuItem ->
      MenuItem{
        Id: id, Text: text,
        Items: items.Length == 0 ? Array.Empty[MenuItem]() : Array.AsReadOnly[MenuItem](items.ToArray()),
      }
  }
}

internal data struct NativeMenuResult(status NativeMenuStatus, itemId string = "", error string = "") {
  internal prop Status NativeMenuStatus { get -> status }
  internal prop IsSuccess bool { get -> status == NativeMenuStatus.Success }
  internal prop ItemId string { get -> itemId ?? "" }
  internal prop Error string { get -> error ?? "" }
}

internal sealed class MenuBinding : IDisposable {
  internal let Owner Window
  internal let Activate Action[string]
  internal let IsMac bool
  internal var Snapshot NativeMenuSnapshot?
  internal var Handle nint
  internal var Menu nint
  internal var Target nint
  internal var Previous nint
  internal var Accelerators nint
  internal var Lease NativeModalLease?
  internal var Selected string = ""
  internal var Error string = ""
  internal var Tracking bool
  internal var Closed bool
  private let closing Action

  internal init(owner Window, activate Action[string], isMac bool) {
    Owner = owner
    Activate = activate
    IsMac = isMac
    closing = Dispose
    owner.NativeWindowClosing += closing
  }

  internal func SetItems(s NativeMenuSnapshot) NativeMenuResult ->
    IsMac ? MacMenuBridge.Install(this, s) : WindowsMenuBridge.Install(this, s)

  internal func PostActivate(id string) ->
    Owner.Post(() -> { if !Closed && !Owner.NativeOwnerClosing && !Owner.IsInputBlocked { Activate(id) } })

  public func Dispose() {
    Owner.RequireNativeServiceThread()
    if Closed { return }
    Closed = true
    Owner.NativeWindowClosing -= closing
    if IsMac { MacMenuBridge.Remove(this) } else { WindowsMenuBridge.Remove(this) }
  }
}

/// Hosts a Goo tree on one process-wide UI thread.
/// After Open or Attach, only RequestClose is safe from another thread. Use Application.Post or Application.InvokeAsync to marshal work to the UI thread.
/// Each instance has one lifetime. Create a new Window after closing.
/// A Cell or retained builder that reads a property in Build rebuilds when that property changes.
/// Event handlers and timers rebuild the Cell that adds them, except MetricsChanged and FramePresented handlers.
public partial class Window {
  private var menuBarItems IReadOnlyList[MenuItem] = Array.Empty[MenuItem]()
  private var menuBarSnapshot NativeMenuSnapshot?
  private var nativeMenuBinding MenuBinding?

  /// Occurs on the window UI thread when a native menu bar item is activated.
  public event MenuActivated Action[string] {
    add { wire("Window.MenuActivated", ref menuActivated, value, true) }
    remove { wire("Window.MenuActivated", ref menuActivated, value, false) }
  }
  private var menuActivated CellHandlers[Action[string]]

  /// Gets or sets the native menu bar items for this window.
  /// Unsupported hosts validate and store the items as a safe no-op.
  public prop MenuBar IReadOnlyList[MenuItem] {
    get -> Follow(menuBarItems)
    set(value) {
      requireUiThread("Window.MenuBar")
      let snap = NativeMenuSnapshot(value ?? Array.Empty[MenuItem]())
      menuBarItems = snap.Items
      menuBarSnapshot = snap
      SettingChanged()
      if IsOpen { applyNativeMenuBar(snap) }
    }
  }

  internal func syncMenuBarOnOpen() {
    if let s = menuBarSnapshot && s.Items.Count > 0 { applyNativeMenuBar(s) }
  }

  internal func disposeMenuBar() {
    nativeMenuBinding?.Dispose()
    nativeMenuBinding = nil
  }

  internal func TryActivateMenuBarShortcut(key Key, mods KeyModifiers) bool {
    if IsInputBlocked || nativeModalClosePending || host?.IsClosing == true { return false }
    guard let snap = menuBarSnapshot else { return false }
    for item in snap.Actions {
      if !item.Enabled || item.Items.Count != 0 { continue }
      guard let s = item.Shortcut else { continue }
      if s.Modifiers == mods && NativeMenus.ShortcutKey(s.Key) == key {
        menuActivated.Raise(item.Id, (h, v) -> h(v))
        return true
      }
    }
    return false
  }

  private func applyNativeMenuBar(snap NativeMenuSnapshot) {
    if !PlatOs.Win && !PlatOs.Mac { return }
    nativeMenuBinding ??= MenuBinding(this, id -> menuActivated.Raise(id, (h, v) -> h(v)), PlatOs.Mac)
    let _ = nativeMenuBinding!!.SetItems(snap)
  }

  /// Shows a native context menu anchored at a window layout coordinate.
  /// @param point The anchor in window-content Goo layout coordinates.
  /// @param items The menu model, copied before native launch.
  /// @returns The selected item identifier, or nil when cancelled, unsupported, busy, or closed.
  public func ShowContextMenuAsync(point Point, items IReadOnlyList[MenuItem]) Task[string?] {
    let pending = NativeMenus.ShowContextMenuAsync(this, point, items)
    return pending.IsCompletedSuccessfully
      ? Task.FromResult[string?](pending.Result.IsSuccess ? pending.Result.ItemId : nil)
      : unwrapContextMenuAsync(pending)
  }

  private async func unwrapContextMenuAsync(pending Task[NativeMenuResult]) Task[string?] {
    let r = await pending.ConfigureAwait(false)
    return r.IsSuccess ? r.ItemId : nil
  }
}

internal shared class NativeMenus {
  private let PunctKeys []Key = []Key{
    Key.Space, Key.Apostrophe, Key.Comma, Key.Minus, Key.Period, Key.Slash,
    Key.Semicolon, Key.Equal, Key.LeftBracket, Key.BackSlash, Key.RightBracket, Key.GraveAccent,
  }

  internal func Res(st NativeMenuStatus, id string = "", err string = "") NativeMenuResult ->
    NativeMenuResult(st, id, err)

  internal func ShortcutKey(text string) Key? {
    if text.Length != 1 { return nil }
    let ch = Char.ToUpperInvariant(text[0])
    if ch >= 'A' && ch <= 'Z' { return Key(int32(Key.A) + int32(ch) - int32('A')) }
    if ch >= '0' && ch <= '9' { return Key(int32(Key.Number0) + int32(ch) - int32('0')) }
    let idx = " ',-./;=[\\]`".IndexOf(ch)
    return idx >= 0 ? PunctKeys[idx] : nil
  }

  internal func ShowContextMenuAsync(owner Window, point Point,
    items IReadOnlyList[MenuItem]) Task[NativeMenuResult] {
    ArgumentNullException.ThrowIfNull(owner)
    owner.RequireNativeServiceThread()
    if !Double.IsFinite(point.X) || !Double.IsFinite(point.Y) { throw ArgumentOutOfRangeException("point") }
    let snap = NativeMenuSnapshot(items ?? Array.Empty[MenuItem]())
    if !owner.isOpen { return Task.FromResult(Res(NativeMenuStatus.OwnerClosed)) }
    if PlatOs.Droid {
      return owner.NativeContextMenu?.Invoke(owner, point, snap)
        ?? Task.FromResult(Res(NativeMenuStatus.Unsupported))
    }
    if !PlatOs.Mac && !PlatOs.Win { return Task.FromResult(Res(NativeMenuStatus.Unsupported)) }
    let lease = owner.BeginNativeModal(out var status)
    if lease == nil {
      return Task.FromResult(Res(status == NativeModalStatus.Busy
        ? NativeMenuStatus.Busy : NativeMenuStatus.OwnerClosed))
    }
    let tcs = TaskCompletionSource[NativeMenuResult](TaskCreationOptions.RunContinuationsAsynchronously)
    let launch Action = () -> {
      var res = Res(NativeMenuStatus.OwnerClosed)
      try {
        if !lease.IsOwnerClosing {
          res = PlatOs.Win ? WindowsMenuBridge.ShowContext(owner, point, snap, lease)
            : MacMenuBridge.ShowContext(owner, point, snap, lease)
        }
      } catch (err Exception) { res = Res(NativeMenuStatus.Failed, err: err.Message) }
      finally {
        let closed = lease.IsOwnerClosing
        lease.Dispose()
        tcs.TrySetResult(closed || !owner.isOpen ? Res(NativeMenuStatus.OwnerClosed) : res)
      }
    }
    lease.Closing = launch
    if !owner.Post(launch) {
      lease.Dispose()
      tcs.TrySetResult(Res(NativeMenuStatus.OwnerClosed))
    }
    return tcs.Task
  }
}

internal sealed class NativeMenuSnapshot {
  internal let Items IReadOnlyList[MenuItem]
  internal let Actions List[MenuItem] = List[MenuItem]()
  internal let Tags Dictionary[string, int32] = Dictionary[string, int32](StringComparer.Ordinal)
  private let ids HashSet[string] = HashSet[string](StringComparer.Ordinal)
  private let shortcuts HashSet[string] = HashSet[string](StringComparer.Ordinal)

  internal init(items IReadOnlyList[MenuItem]) {
    ArgumentNullException.ThrowIfNull(items)
    Items = Copy(items, HashSet[MenuItem]())
  }

  private func Bad(m string) Exception -> ArgumentException(m, "items")

  private func Copy(items IReadOnlyList[MenuItem], path HashSet[MenuItem],
    on bool = true) IReadOnlyList[MenuItem] {
    let copy = [items.Count]MenuItem
    for i in 0 ... items.Count {
      let it = items[i]
      if it == nil || !path.Add(it) {
        throw Bad("Menu rows must be nonnull and acyclic")
      }
      if it.Text.Contains('\0') || it.Id.Contains('\0') { throw Bad("Menu text/id cannot contain NUL") }
      if it.Separator {
        if it.Id != "" || it.Items.Count != 0 || it.Shortcut != nil {
          throw Bad("Separators have no id, children or shortcut")
        }
      } else if string.IsNullOrWhiteSpace(it.Id) || !ids.Add(it.Id) {
        throw Bad("Menu identifiers must be nonempty and unique")
      }
      if let s = it.Shortcut {
        if it.Items.Count != 0 || string.IsNullOrEmpty(s.Key) || !Rune.TryGetRuneAt(s.Key, 0, out var rune)
          || rune.Utf16SequenceLength != s.Key.Length || Rune.IsControl(rune)
          || (Rune.IsWhiteSpace(rune) && rune.Value != 32) {
          throw Bad("A shortcut requires one printable logical key on a leaf")
        }
        let m = s.Modifiers
        let bits = (m.HasShift ? 1 : 0) | (m.HasCtrl ? 2 : 0) | (m.HasAlt ? 4 : 0) | (m.HasSuper ? 8 : 0)
        if !shortcuts.Add(s.Key.ToUpperInvariant() + ":" + bits.ToString()) {
          throw Bad("Menu shortcuts must be unique")
        }
      }
      let active = on && it.Enabled
      copy[i] = MenuItem{
        Id: it.Id, Text: it.Text, Enabled: active, Checked: it.Checked,
        Separator: it.Separator, Shortcut: it.Shortcut, Items: Copy(it.Items, path, active),
      }
      if !it.Separator {
        Actions.Add(copy[i])
        Tags.Add(it.Id, Actions.Count)
      }
      path.Remove(it)
    }
    return copy
  }
}

@StructLayout(LayoutKind.Sequential)
internal data struct MenuWinMsg(Window nint, Message uint32, WParam nuint, LParam nint,
  Time uint32, Point WinPt, Private uint32) { }

@StructLayout(LayoutKind.Sequential)
internal data struct MenuWinItem(Size uint32, Mask uint32, Type uint32, State uint32, Id uint32,
  Submenu nint = default(nint), Checked nint = default(nint), Unchecked nint = default(nint),
  Data nuint = default(nuint), Text nint = default(nint), Length uint32 = 0u, Bitmap nint = default(nint)) { }

@StructLayout(LayoutKind.Sequential)
internal data struct MenuWinAccel(Flags uint8, Key uint16, Command uint16) { }

internal unsafe shared class WindowsMenuBridge {
  private const SubclassId int32 = 0x474D
  private let bindings Dictionary[nint, MenuBinding] = Dictionary[nint, MenuBinding]()
  private let contexts Dictionary[nint, MenuBinding] = Dictionary[nint, MenuBinding]()

  @DllImport("user32.dll", SetLastError: true) private func CreateMenu() nint;
  @DllImport("user32.dll", SetLastError: true) private func CreatePopupMenu() nint;
  @DllImport("user32.dll", SetLastError: true)
  private func InsertMenuItemW(m nint, pos uint32, byPos int32, item *MenuWinItem) int32;
  @DllImport("user32.dll", SetLastError: true) internal func DestroyMenu(m nint) int32;
  @DllImport("user32.dll", SetLastError: true) private func SetMenu(w nint, m nint) int32;
  @DllImport("user32.dll") private func GetMenu(w nint) nint;
  @DllImport("user32.dll", SetLastError: true) private func DrawMenuBar(w nint) int32;
  @DllImport("user32.dll", SetLastError: true)
  private func TrackPopupMenuEx(m nint, fl uint32, x int32, y int32, w nint, p nint) uint32;
  @DllImport("user32.dll") private func EndMenu() int32;
  @DllImport("user32.dll") private func GetKeyboardLayout(t uint32) nint;
  @DllImport("user32.dll") private func VkKeyScanExW(ch uint16, layout nint) int16;
  @DllImport("user32.dll", SetLastError: true)
  private func CreateAcceleratorTableW(entries *MenuWinAccel, count int32) nint;
  @DllImport("user32.dll") private func DestroyAcceleratorTable(t nint) int32;
  @DllImport("user32.dll") private func TranslateAcceleratorW(w nint, t nint, msg *MenuWinMsg) int32;
  @DllImport("user32.dll") private func GetAncestor(w nint, fl uint32) nint;
  @DllImport("kernel32.dll") private func SetLastError(err uint32);
  @DllImport("user32.dll", SetLastError: true)
  private func SetWindowsHookExW(kind int32, cb nint, mod nint, tid uint32) nint;
  @DllImport("user32.dll") private func UnhookWindowsHookEx(h nint) int32;
  @DllImport("user32.dll") private func CallNextHookEx(h nint, code int32, wp nint, lp nint) nint;
  @DllImport("kernel32.dll") private func GetCurrentThreadId() uint32;

  private func Res(st NativeMenuStatus, id string = "", err string = "") NativeMenuResult ->
    NativeMenus.Res(st, id, err)
  private func Fail() NativeMenuResult ->
    Res(NativeMenuStatus.Failed, err: Win32Exception(Marshal.GetLastPInvokeError()).Message)

  internal func Install(b MenuBinding, snap NativeMenuSnapshot) NativeMenuResult {
    if b.Closed || !b.Owner.isOpen { return Res(NativeMenuStatus.OwnerClosed) }
    if b.Tracking { return Res(NativeMenuStatus.Busy) }
    if snap.Actions.Count > int16.MaxValue { return Res(NativeMenuStatus.Unsupported) }
    let handle = WinApi.SdlWin(b.Owner.BorrowNativeWindow())
    if handle == nint(0) { return Res(NativeMenuStatus.Unsupported) }
    if bindings.TryGetValue(handle, out var ex) && ex != b {
      throw InvalidOperationException("A native menu bar is already attached to this window")
    }
    let menu = Build(snap.Items, snap, true)
    if menu == nint(0) { return Fail() }
    let needSub = b.Handle == nint(0)
    if needSub && WinApi.Sub(handle, nint(&Dispatch), nuint(SubclassId), nuint(0)) == 0 {
      let f = Fail()
      DestroyMenu(menu)
      return f
    }
    if needSub {
      b.Handle = handle
      b.Previous = GetMenu(handle)
      bindings.Add(handle, b)
    }
    if SetMenu(handle, menu) == 0 {
      let f = Fail()
      DestroyMenu(menu)
      return f
    }
    DestroyMenu(b.Menu)
    DestroyAcceleratorTable(b.Accelerators)
    b.Menu = menu
    b.Accelerators = nint(0)
    b.Snapshot = snap
    let res = DrawMenuBar(handle) == 0 ? Fail() : Res(NativeMenuStatus.Success)
    b.Owner.RefreshSchedulerMetrics()
    return res
  }

  internal func Build(items IReadOnlyList[MenuItem], snap NativeMenuSnapshot,
    bar bool, offset int32 = 0) nint {
    let menu = bar ? CreateMenu() : CreatePopupMenu()
    if menu == nint(0) { return menu }
    for it in items {
      let title = if let s = it.Shortcut { it.Text + "\t" + ShortcutText(s) } else { it.Text }
      var sub = nint(0)
      var err = 0
      if it.Items.Count != 0 {
        sub = Build(it.Items, snap, false, offset)
        if sub == nint(0) { err = Marshal.GetLastPInvokeError() }
      }
      if err == 0 {
        fixed text *char = title {
          var row = MenuWinItem(uint32(Marshal.SizeOf[MenuWinItem]()), sub != nint(0) ? 0x147u : 0x143u,
            it.Separator ? 0x800u : 0u, (it.Enabled ? 0u : 3u) | (it.Checked ? 8u : 0u),
            it.Separator ? 0u : uint32(snap.Tags[it.Id] + offset), Submenu: sub, Text: nint(text))
          if InsertMenuItemW(menu, uint32.MaxValue, 1, &row) == 0 { err = Marshal.GetLastPInvokeError() }
        }
      }
      if err != 0 {
        DestroyMenu(sub)
        DestroyMenu(menu)
        Marshal.SetLastPInvokeError(err)
        return nint(0)
      }
    }
    return menu
  }

  private func ShortcutText(s MenuShortcut) string ->
    (s.Modifiers.HasCtrl ? "Ctrl+" : "") + (s.Modifiers.HasAlt ? "Alt+" : "")
      + (s.Modifiers.HasShift ? "Shift+" : "") + s.Key.ToUpperInvariant()

  private func BuildAccels(snap NativeMenuSnapshot, out status NativeMenuStatus, offset int32 = 0) nint {
    status = NativeMenuStatus.Success
    let entries = [snap.Actions.Count]MenuWinAccel
    var count = 0
    let seen = HashSet[uint32]()
    let layout = GetKeyboardLayout(0u)
    for it in snap.Actions {
      guard let s = it.Shortcut else { continue }
      let vk = !s.Modifiers.HasSuper && s.Key.Length == 1
        ? VkKeyScanExW(uint16(Char.ToLowerInvariant(s.Key[0])), layout) : int16(-1)
      if vk == int16(-1) || (int32(vk) & 0xF800) != 0 {
        status = NativeMenuStatus.Unsupported
        return nint(0)
      }
      let m = s.Modifiers
      let mods = (int32(vk) >> 8) | (m.HasShift ? 1 : 0) | (m.HasCtrl ? 2 : 0) | (m.HasAlt ? 4 : 0)
      let flags = uint8(1 | ((mods & 7) << 2))
      let key = uint16(int32(vk) & 255)
      if !seen.Add((uint32(flags) << 16) | uint32(key)) {
        status = NativeMenuStatus.Unsupported
        return nint(0)
      }
      if it.Enabled { entries[count++] = MenuWinAccel(flags, key, uint16(snap.Tags[it.Id] + offset)) }
    }
    if count == 0 { return nint(0) }
    fixed ptr *MenuWinAccel = entries {
      let res = CreateAcceleratorTableW(ptr, count)
      if res == nint(0) { status = NativeMenuStatus.Failed }
      return res
    }
  }

  @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
  private func Translate(data nint, ptr nint) uint8 {
    var msg = Marshal.PtrToStructure[MenuWinMsg](ptr)
    try {
      if msg.Message != 0x100u && msg.Message != 0x104u { return uint8(1) }
      let root = GetAncestor(msg.Window, 2u)
      if contexts.TryGetValue(root, out var ctx) && ctx.Accelerators != nint(0)
        && TranslateAcceleratorW(root, ctx.Accelerators, &msg) != 0 { return uint8(0) }
    } catch (err Exception) {
      if bindings.TryGetValue(msg.Window, out var b) { b.Error = err.Message }
    }
    return uint8(1)
  }

  @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvStdcall)})
  private func Dispatch(window nint, msg uint32, wp nuint, lp nint, id nuint, data nuint) nint {
    try {
      if contexts.TryGetValue(window, out var ctx) {
        if msg == 0x211u { ctx.Tracking = true }
        else if msg == 0x111u && lp == nint(0) {
          let idx = int32(wp & nuint(0xFFFF)) - 0x8001
          let snap = ctx.Snapshot!!
          if idx >= 0 && idx < snap.Actions.Count && snap.Actions[idx].Enabled {
            ctx.Selected = snap.Actions[idx].Id
            EndMenu()
            return nint(0)
          }
        }
        return WinApi.DefSub(window, msg, wp, lp)
      }
      if bindings.TryGetValue(window, out var b) {
        if msg == 0x111u && lp == nint(0) {
          let idx = int32(wp & nuint(0xFFFF)) - 1
          if let snap = b.Snapshot && !b.Closed && idx >= 0 && idx < snap.Actions.Count {
            let it = snap.Actions[idx]
            if it.Enabled && it.Items.Count == 0 && (b.Tracking || !b.Owner.IsInputBlocked) {
              if b.Tracking { b.Selected = it.Id } else { b.PostActivate(it.Id) }
            }
            return nint(0)
          }
        } else if msg == 0x211u && !b.Tracking {
          b.Lease = b.Owner.BeginNativeModal(out var _)
          if b.Lease == nil { EndMenu() }
          else {
            b.Tracking = true
            b.Selected = ""
            b.Lease!!.Closing = () -> EndMenu()
          }
        } else if msg == 0x212u && b.Tracking {
          b.Tracking = false
          let lease = b.Lease
          b.Lease = nil
          let sel = b.Selected
          b.Selected = ""
          lease!!.PostCompletion(() -> {
            lease?.Dispose()
            if b.Closed { Remove(b) } else if sel.Length != 0 { b.PostActivate(sel) }
          })
        } else if msg == 0x82u { b.Dispose() }
      }
    } catch (err Exception) {
      if contexts.TryGetValue(window, out var ctx) { ctx.Error = err.Message }
      else if bindings.TryGetValue(window, out var b) { b.Error = err.Message }
    }
    return WinApi.DefSub(window, msg, wp, lp)
  }

  internal func Remove(b MenuBinding) {
    if b.Handle == nint(0) { return }
    if b.Tracking {
      EndMenu()
      return
    }
    if GetMenu(b.Handle) == b.Menu {
      SetMenu(b.Handle, b.Previous)
      DrawMenuBar(b.Handle)
      b.Owner.RefreshSchedulerMetrics()
    }
    WinApi.Unsub(b.Handle, nint(&Dispatch), nuint(SubclassId))
    bindings.Remove(b.Handle)
    DestroyMenu(b.Menu)
    DestroyAcceleratorTable(b.Accelerators)
    b.Handle = nint(0)
    b.Menu = nint(0)
    b.Accelerators = nint(0)
    if contexts.Count == 0 { SDL.SDL_SetWindowsMessageHook(nint(0), nint(0)) }
  }

  @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvStdcall)})
  private func FilterMenuMessage(code int32, wp nint, lp nint) nint {
    if code == 2 {
      try {
        var msg = Marshal.PtrToStructure[MenuWinMsg](lp)
        if msg.Message == 0x100u || msg.Message == 0x104u {
          for e in contexts {
            if e.Value.Accelerators != nint(0)
              && TranslateAcceleratorW(e.Key, e.Value.Accelerators, &msg) != 0 { return nint(1) }
          }
        }
      } catch (err Exception) {
        for ctx in contexts.Values { ctx.Error = err.Message }
        EndMenu()
      }
    }
    return CallNextHookEx(nint(0), code, wp, lp)
  }

  internal func ShowContext(owner Window, pt Point, snap NativeMenuSnapshot,
    lease NativeModalLease) NativeMenuResult {
    if snap.Actions.Count > int16.MaxValue { return Res(NativeMenuStatus.Unsupported) }
    let table = BuildAccels(snap, out var status, 0x8000)
    if status != NativeMenuStatus.Success {
      return status == NativeMenuStatus.Failed ? Fail() : Res(status)
    }
    let handle = WinApi.SdlWin(lease.SDLWindow)
    let menu = handle != nint(0) ? Build(snap.Items, snap, false, 0x8000) : nint(0)
    if handle == nint(0) || menu == nint(0) {
      DestroyAcceleratorTable(table)
      return handle == nint(0) ? Res(NativeMenuStatus.Unsupported) : Fail()
    }
    let ctx = MenuBinding(owner, (_) -> { }, false)
    ctx.Snapshot = snap
    ctx.Accelerators = table
    let owns = !bindings.ContainsKey(handle)
    var filter = nint(0)
    try {
      if owns && WinApi.Sub(handle, nint(&Dispatch), nuint(SubclassId), nuint(0)) == 0 { return Fail() }
      contexts.Add(handle, ctx)
      SDL.SDL_SetWindowsMessageHook(nint(&Translate), nint(0))
      filter = SetWindowsHookExW(-1, nint(&FilterMenuMessage), nint(0), GetCurrentThreadId())
      if filter == nint(0) { return Fail() }
      var loc = WinPt(int32(Math.Round(pt.X * owner.NativeScale)),
        int32(Math.Round(pt.Y * owner.NativeScale)))
      if WinApi.ClientToScreen(handle, ref loc) == 0 { return Fail() }
      lease.Closing = () -> EndMenu()
      return TrackMenu(menu, loc.X, loc.Y, handle, snap, ctx)
    } finally {
      if filter != nint(0) { UnhookWindowsHookEx(filter) }
      lease.Closing = nil
      contexts.Remove(handle)
      if owns { WinApi.Unsub(handle, nint(&Dispatch), nuint(SubclassId)) }
      if contexts.Count == 0 { SDL.SDL_SetWindowsMessageHook(nint(0), nint(0)) }
      ctx.Dispose()
      DestroyAcceleratorTable(table)
      DestroyMenu(menu)
    }
  }

  internal func ShowTrayContext(handle nint, x int32, y int32, snap NativeMenuSnapshot) NativeMenuResult {
    if snap.Actions.Count > int16.MaxValue { return Res(NativeMenuStatus.Unsupported) }
    let menu = Build(snap.Items, snap, false, 0x8000)
    if menu == nint(0) { return Fail() }
    try { return TrackMenu(menu, x, y, handle, snap, nil) }
    finally { DestroyMenu(menu) }
  }

  private func TrackMenu(menu nint, x int32, y int32, handle nint, snap NativeMenuSnapshot,
    ctx MenuBinding?) NativeMenuResult {
    SetLastError(0u)
    let cmd = TrackPopupMenuEx(menu, 0x102u, x, y, handle, nint(0))
    if let c = ctx {
      if c.Selected != "" { return Res(NativeMenuStatus.Success, c.Selected) }
      if c.Error != "" { return Res(NativeMenuStatus.Failed, err: c.Error) }
    }
    if cmd == 0u {
      return (ctx != nil && ctx.Tracking) || Marshal.GetLastPInvokeError() == 0
        ? Res(NativeMenuStatus.Cancelled) : Fail()
    }
    let idx = int32(cmd & 0x7FFFu) - 1
    return idx < 0 || idx >= snap.Actions.Count ? Res(NativeMenuStatus.Cancelled)
      : Res(NativeMenuStatus.Success, snap.Actions[idx].Id)
  }
}

internal unsafe shared class MacMenuBridge {
  private let bindings Dictionary[nint, MenuBinding] = Dictionary[nint, MenuBinding]()
  private let targets Dictionary[nint, MenuBinding] = Dictionary[nint, MenuBinding]()
  private var targetClass nint
  private var baseline nint
  private var active nint
  private var tracking int32
  private var activeBinding MenuBinding?
  private let docItems List[nint] = List[nint]()

  private func Res(st NativeMenuStatus, id string = "", err string = "") NativeMenuResult ->
    NativeMenus.Res(st, id, err)
  private func App() nint -> ObjC.CM("NSApplication", "sharedApplication")
  private func Center() nint -> ObjC.CM("NSNotificationCenter", "defaultCenter")
  private func Observe(target nint, sel string, name string, obj nint) ->
    ObjC.M(Center(), "addObserver:selector:name:object:", target, ObjC.Sel(sel), ObjC.Str(name), obj)

  private func ModMask(m KeyModifiers) nint ->
    nint((m.HasShift ? 1 << 17 : 0) | (m.HasCtrl ? 1 << 18 : 0)
      | (m.HasAlt ? 1 << 19 : 0) | (m.HasSuper ? 1 << 20 : 0))

  private func EnsureTarget(b MenuBinding) {
    if targetClass == nint(0) {
      targetClass = ObjC.RegClass("GooNativeMenuTarget",
        []string{"activate:", "becameKey:", "willClose:", "began:", "ended:"}, nint(&Dispatch), "v@:@")
      if targetClass == nint(0) { throw InvalidOperationException("Unable to create menu target") }
    }
    b.Target = ObjC.AllocInit(targetClass)
    targets.Add(b.Target, b)
    Observe(b.Target, "began:", "NSMenuDidBeginTrackingNotification", nint(0))
    Observe(b.Target, "ended:", "NSMenuDidEndTrackingNotification", nint(0))
  }

  internal func Install(b MenuBinding, snap NativeMenuSnapshot) NativeMenuResult {
    if b.Closed || !b.Owner.isOpen { return Res(NativeMenuStatus.OwnerClosed) }
    if tracking != 0 { return Res(NativeMenuStatus.Busy) }
    let handle = WinApi.SdlMac(b.Owner.BorrowNativeWindow())
    if handle == nint(0) { return Res(NativeMenuStatus.Unsupported) }
    if bindings.TryGetValue(handle, out var ex) && ex != b {
      throw InvalidOperationException("A native menu bar is already attached to this window")
    }
    if baseline == nint(0) {
      baseline = ObjC.Retain(ObjC.M(App(), "mainMenu"))
      if baseline == nint(0) { return Res(NativeMenuStatus.Failed, err: "SDL application menu unavailable") }
    }
    if b.Target == nint(0) {
      EnsureTarget(b)
      b.Handle = handle
      bindings.Add(handle, b)
      Observe(b.Target, "becameKey:", "NSWindowDidBecomeKeyNotification", nint(0))
      Observe(b.Target, "willClose:", "NSWindowWillCloseNotification", handle)
    }
    let prev = b.Menu
    b.Menu = Build(snap.Items, snap, b.Target, false)
    b.Snapshot = snap
    if KeyWindow() == handle || activeBinding == b { Select(b) }
    ObjC.Rel(prev)
    return Res(NativeMenuStatus.Success)
  }

  internal func Build(items IReadOnlyList[MenuItem], snap NativeMenuSnapshot, target nint,
    includeKeys bool = true) nint {
    let menu = ObjC.MS(ObjC.Alloc("NSMenu"), "initWithTitle:", "")
    ObjC.M(menu, "setAutoenablesItems:", nint(0))
    try {
      for it in items {
        var nat nint
        if it.Separator { nat = ObjC.Retain(ObjC.CM("NSMenuItem", "separatorItem")) }
        else {
          let key = includeKeys && it.Shortcut != nil ? it.Shortcut.Key.ToLowerInvariant() : ""
          let act = it.Items.Count == 0 ? ObjC.Sel("activate:") : nint(0)
          nat = ObjC.M(ObjC.Alloc("NSMenuItem"), "initWithTitle:action:keyEquivalent:",
            ObjC.Str(it.Text), act, ObjC.Str(key))
          ObjC.M(nat, "setTarget:", target)
          ObjC.M(nat, "setTag:", nint(snap.Tags[it.Id]))
          ObjC.SetB(nat, "setEnabled:", it.Enabled)
          ObjC.SetB(nat, "setState:", it.Checked)
          if let s = it.Shortcut && includeKeys {
            ObjC.M(nat, "setKeyEquivalentModifierMask:", ModMask(s.Modifiers))
          }
          if it.Items.Count != 0 {
            let sub = Build(it.Items, snap, target, includeKeys)
            ObjC.M(nat, "setSubmenu:", sub)
            ObjC.Rel(sub)
          }
        }
        ObjC.M(menu, "addItem:", nat)
        ObjC.Rel(nat)
      }
      return menu
    } catch (_ Exception) {
      ObjC.Rel(menu)
      rethrow
    }
  }

  private func SyncKeys(menu nint, snap NativeMenuSnapshot?, enable bool) {
    if menu == nint(0) || snap == nil { return }
    for i in 0 ... int32(ObjC.M(menu, "numberOfItems")) {
      let it = ObjC.M(menu, "itemAtIndex:", nint(i))
      let sub = ObjC.M(it, "submenu")
      if sub != nint(0) {
        SyncKeys(sub, snap, enable)
        continue
      }
      let tag = int32(ObjC.M(it, "tag")) - 1
      if tag < 0 || tag >= snap.Actions.Count { continue }
      guard let s = snap.Actions[tag].Shortcut else { continue }
      ObjC.MS(it, "setKeyEquivalent:", enable ? s.Key.ToLowerInvariant() : "")
      ObjC.M(it, "setKeyEquivalentModifierMask:", enable ? ModMask(s.Modifiers) : nint(0))
    }
  }

  private func Select(b MenuBinding) {
    if b.Closed || b.Menu == nint(0) || ObjC.M(App(), "mainMenu") != baseline { return }
    ClearDocs()
    for i in 0 ... int32(ObjC.M(b.Menu, "numberOfItems")) {
      let it = ObjC.M(ObjC.M(b.Menu, "itemAtIndex:", nint(i)), "copy")
      ObjC.M(baseline, "addItem:", it)
      docItems.Add(it)
    }
    active = baseline
    activeBinding = b
  }

  private func ClearDocs(resetActive bool = false) {
    for it in docItems {
      ObjC.M(baseline, "removeItem:", it)
      ObjC.Rel(it)
    }
    docItems.Clear()
    if resetActive {
      active = nint(0)
      activeBinding = nil
    }
  }

  private func KeyWindow() nint {
    var k = ObjC.M(App(), "keyWindow")
    while k != nint(0) && !bindings.ContainsKey(k) { k = ObjC.M(k, "parentWindow") }
    return k
  }

  private func SelectNext() {
    if active != nint(0) && ObjC.M(App(), "mainMenu") != active { return }
    if bindings.TryGetValue(KeyWindow(), out var b) && !b.Closed { Select(b) }
    else { ClearDocs(true) }
  }

  internal func Remove(b MenuBinding) {
    if b.Target == nint(0) { return }
    if b.Tracking {
      ObjC.M(activeBinding == b ? active : b.Menu, "cancelTracking")
      return
    }
    bindings.Remove(b.Handle)
    ObjC.M(Center(), "removeObserver:", b.Target)
    targets.Remove(b.Target)
    SelectNext()
    ObjC.ZeroRel(ref b.Menu)
    if bindings.Count == 0 && targets.Count == 0 {
      ClearDocs(true)
      ObjC.ZeroRel(ref baseline)
    }
    ObjC.ZeroRel(ref b.Target)
  }

  @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
  private func Dispatch(receiver nint, sel nint, arg nint) {
    try {
      if !targets.TryGetValue(receiver, out var b) { return }
      if b.Closed && sel != ObjC.Sel("ended:") { return }
      if sel == ObjC.Sel("activate:") {
        let tag = int32(ObjC.M(arg, "tag")) - 1
        guard let snap = b.Snapshot else { return }
        if tag < 0 || tag >= snap.Actions.Count { return }
        let it = snap.Actions[tag]
        if !it.Enabled || it.Items.Count != 0 { return }
        if b.Handle != nint(0) && !b.Tracking && b.Owner.IsInputBlocked { return }
        b.Selected = it.Id
        if b.Handle != nint(0) && !b.Tracking { b.PostActivate(it.Id) }
      } else if sel == ObjC.Sel("becameKey:") {
        if ObjC.M(arg, "object") == b.Handle || b == activeBinding { SelectNext() }
      } else if sel == ObjC.Sel("willClose:") { b.Dispose() }
      else if sel == ObjC.Sel("began:") {
        let menu = ObjC.M(arg, "object")
        if b.Tracking || !OwnsMenu(b, menu) { return }
        if b.Handle != nint(0) {
          b.Lease = b.Owner.BeginNativeModal(out var _)
          if b.Lease == nil {
            ObjC.M(menu, "cancelTracking")
            return
          }
          b.Lease!!.Closing = () -> { ObjC.M(menu, "cancelTracking") }
        }
        b.Tracking = true
        if b.Handle != nint(0) {
          b.Selected = ""
          SyncKeys(active, b.Snapshot, true)
        }
        tracking++
      } else if sel == ObjC.Sel("ended:") {
        let menu = ObjC.M(arg, "object")
        if !b.Tracking || !OwnsMenu(b, menu) || ObjC.M(menu, "supermenu") != nint(0) { return }
        b.Tracking = false
        if b.Handle != nint(0) { SyncKeys(active, b.Snapshot, false) }
        tracking--
        let lease = b.Lease
        b.Lease = nil
        if lease != nil {
          let chosen = b.Selected
          b.Selected = ""
          lease.PostCompletion(() -> {
            lease.Dispose()
            if b.Closed { Remove(b) } else if chosen.Length != 0 { b.PostActivate(chosen) }
          })
        } else if b.Closed { Remove(b) }
      }
    } catch (err Exception) {
      if targets.TryGetValue(receiver, out var b) { b.Error = err.Message }
    }
  }

  private func OwnsMenu(b MenuBinding, menu nint) bool {
    var cur = menu
    while cur != nint(0) {
      if cur == b.Menu || (activeBinding == b && cur == active) { return true }
      cur = ObjC.M(cur, "supermenu")
    }
    return false
  }

  internal func ShowContext(owner Window, pt Point, snap NativeMenuSnapshot,
    lease NativeModalLease) NativeMenuResult {
    let handle = WinApi.SdlMac(lease.SDLWindow)
    if handle == nint(0) { return Res(NativeMenuStatus.Unsupported) }
    let b = MenuBinding(owner, (_) -> { }, true)
    try {
      EnsureTarget(b)
      b.Snapshot = snap
      b.Menu = Build(snap.Items, snap, b.Target)
      let view = ObjC.M(handle, "contentView")
      let bounds = ObjC.Rect(view, "bounds")
      let dy = ObjC.B(view, "isFlipped") ? 0.0 : bounds.Height
      var wp = ObjC.ConvPt(view, ObjC.Sel("convertPoint:toView:"), MacPt(bounds.X, bounds.Y + dy), nint(0))
      wp = MacPt(wp.X + float64(pt.X * owner.EffectiveUiScale), wp.Y - float64(pt.Y * owner.EffectiveUiScale))
      let loc = ObjC.ConvPt(view, ObjC.Sel("convertPoint:fromView:"), wp, nint(0))
      lease.Closing = () -> { ObjC.M(b.Menu, "cancelTracking") }
      ObjC.Popup(b.Menu, ObjC.Sel("popUpMenuPositioningItem:atLocation:inView:"), nint(0), loc, view)
      if b.Error != "" { return Res(NativeMenuStatus.Failed, err: b.Error) }
      return b.Selected == "" ? Res(NativeMenuStatus.Cancelled) : Res(NativeMenuStatus.Success, b.Selected)
    } finally {
      lease.Closing = nil
      b.Dispose()
    }
  }
}
