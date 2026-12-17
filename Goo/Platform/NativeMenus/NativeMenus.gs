package Goo

import System
import System.Collections.Generic
import System.Runtime.CompilerServices
import System.Text
import System.Threading.Tasks

/// Reports the outcome of a native menu operation.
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
    public override func Equals(obj object?) bool -> if obj is MenuShortcut other { Equals(other) } else { false }

    /// Returns a hash code consistent with value equality.
    public override func GetHashCode() int32 -> HashCode.Combine(Key ?? "", Modifiers)

    shared {
        /// Creates a shortcut using Super on macOS or Ctrl on other platforms, evaluated when called.
        /// @param key The single printable Unicode scalar used as the native key equivalent.
        /// @param shift Whether Shift is also required.
        /// @param alt Whether Alt is also required.
        /// @returns The platform primary shortcut.
        public func Primary(key string, shift bool = false, alt bool = false) MenuShortcut {
            var mods = KeyModifiers.Primary
            if shift { mods = mods | KeyModifiers.Shift }
            if alt { mods = mods | KeyModifiers.Alt }
            return MenuShortcut{ Key: key, Modifiers: mods }
        }
    }
}

/// Reports whether two native menu shortcuts are equal.
public func (left MenuShortcut) operator == (right MenuShortcut) bool -> left.Equals(right)

/// Reports whether two native menu shortcuts differ.
public func (left MenuShortcut) operator != (right MenuShortcut) bool -> !left.Equals(right)

/// Describes one immutable native menu row. Publishing copies the complete model.
public class MenuItem {
    /// Gets the unique action identifier. Separators have an empty identifier.
    public prop Id string { get; init; }
    /// Gets the native row title.
    public prop Text string { get; init; }
    /// Gets whether the row can be selected. The default is true.
    public prop Enabled bool { get; init; }
    /// Gets whether the native checked indicator is present.
    public prop Checked bool { get; init; }
    /// Gets whether this row is a separator with no action or children.
    public prop Separator bool { get; init; }
    /// Gets the executable native accelerator, or no accelerator.
    public prop Shortcut MenuShortcut? { get; init; }
    /// Gets the child rows. The default is empty.
    public prop Items IReadOnlyList[MenuItem] { get; init; }
    /// Creates an enabled row with empty text, identifier and children.
    public init() {
        Id = ""
        Text = ""
        Enabled = true
        Items = Array.Empty[MenuItem]()
    }

    /// Creates a leaf native menu item.
    /// @param id The unique action identifier.
    /// @param text The native row title.
    /// @param shortcut The optional native accelerator.
    /// @param enabled Whether the row can be selected. The default is true.
    /// @param isChecked Whether the native checked indicator is present. The default is false.
    public init(id string, text string, shortcut MenuShortcut? = nil, enabled bool = true, isChecked bool = false) {
        Id = id
        Text = text
        Shortcut = shortcut
        Enabled = enabled
        Checked = isChecked
        Items = Array.Empty[MenuItem]()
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
        public func Submenu(id string, text string, items ...MenuItem) MenuItem {
            let copied IReadOnlyList[MenuItem] = if Object.ReferenceEquals(items, nil) || items.Length == 0 {
                Array.Empty[MenuItem]()
            } else {
                let clone = [items.Length]MenuItem
                Array.Copy(items, clone, items.Length)
                Array.AsReadOnly[MenuItem](clone)
            }
            return MenuItem{ Id: id, Text: text, Items: copied }
        }

        /// Creates a submenu row with copied child items from a span.
        /// @param id The unique submenu identifier.
        /// @param text The submenu title.
        /// @param items The ordered child menu items.
        /// @returns A submenu item.
        @OverloadResolutionPriority(1)
        public func Submenu(id string, text string, @ParamCollection items ReadOnlySpan[MenuItem]) MenuItem {
            let copied IReadOnlyList[MenuItem] = if items.Length == 0 {
                Array.Empty[MenuItem]()
            } else {
                let clone = [items.Length]MenuItem
                items.CopyTo(clone.AsSpan())
                Array.AsReadOnly[MenuItem](clone)
            }
            return MenuItem{ Id: id, Text: text, Items: copied }
        }
    }
}

/// Contains an explicit native menu outcome.
internal data struct NativeMenuResult {
    private let status NativeMenuStatus
    private let itemId string?
    private let error string?

    internal prop Status NativeMenuStatus { get -> status }
    internal prop IsSuccess bool { get -> status == NativeMenuStatus.Success }
    internal prop ItemId string { get -> itemId ?? "" }
    internal prop Error string { get -> error ?? "" }

    internal init(status NativeMenuStatus, itemId string = "", error string = "") {
        this.status = status
        this.itemId = itemId
        this.error = error
    }
}

/// Hosts native menu bars and context menus on a Window.
public partial class Window {
    private var menuBarItems IReadOnlyList[MenuItem] = Array.Empty[MenuItem]()
    private var menuBarSnapshot NativeMenuSnapshot?
    private var macMenuBinding NativeMenuBinding?
    private var windowsMenuBinding WindowsMenuBinding?

    /// Occurs on the window UI thread when a native menu bar item is activated.
    public event MenuActivated Action[string]

    /// Gets or sets the native menu bar items for this window.
    /// Unsupported hosts validate and store the items as a safe no-op.
    public prop MenuBar IReadOnlyList[MenuItem] {
        get -> menuBarItems
        set(value) {
            requireUiThread("Window.MenuBar")
            let items = value ?? Array.Empty[MenuItem]()
            let snapshot = NativeMenuSnapshot(items)
            menuBarItems = snapshot.Items
            menuBarSnapshot = snapshot
            if IsOpen { applyNativeMenuBar(snapshot) }
        }
    }

    internal func syncMenuBarOnOpen() {
        if let snapshot = menuBarSnapshot && snapshot.Items.Count > 0 {
            applyNativeMenuBar(snapshot)
        }
    }

    internal func disposeMenuBar() {
        macMenuBinding?.Dispose()
        macMenuBinding = nil
        windowsMenuBinding?.Dispose()
        windowsMenuBinding = nil
    }

    internal func TryActivateMenuBarShortcut(key Key, modifiers KeyModifiers) bool {
        if IsInputBlocked || nativeModalClosePending || host?.IsClosing == true { return false }
        guard let snapshot = menuBarSnapshot else { return false }
        for item in snapshot.Actions {
            if !item.Enabled || item.Items.Count != 0 { continue }
            guard let shortcut = item.Shortcut else { continue }
            if matchesMenuShortcut(shortcut, key, modifiers) {
                MenuActivated?.Invoke(item.Id)
                return true
            }
        }
        return false
    }

    private func matchesMenuShortcut(shortcut MenuShortcut, key Key, modifiers KeyModifiers) bool {
        let s = shortcut.Modifiers
        if s.HasShift != modifiers.HasShift || s.HasCtrl != modifiers.HasCtrl
            || s.HasAlt != modifiers.HasAlt || s.HasSuper != modifiers.HasSuper {
            return false
        }
        guard let expected = menuShortcutKey(shortcut.Key) else { return false }
        return expected == key
    }

    private func menuShortcutKey(text string) Key? {
        if text.Length != 1 { return nil }
        let ch = Char.ToUpperInvariant(text[0])
        if ch >= 'A' && ch <= 'Z' { return Key(int32(Key.A) + int32(ch) - int32('A')) }
        if ch >= '0' && ch <= '9' { return Key(int32(Key.Number0) + int32(ch) - int32('0')) }
        return switch ch {
            case ' ': Key.Space
            case '\'': Key.Apostrophe
            case ',': Key.Comma
            case '-': Key.Minus
            case '.': Key.Period
            case '/': Key.Slash
            case ';': Key.Semicolon
            case '=': Key.Equal
            case '[': Key.LeftBracket
            case '\\': Key.BackSlash
            case ']': Key.RightBracket
            case '`': Key.GraveAccent
            case _: default(Key?)
        }
    }

    private func applyNativeMenuBar(snapshot NativeMenuSnapshot) {
        if OperatingSystem.IsWindows() {
            windowsMenuBinding ??= WindowsMenuBinding(this, id -> MenuActivated?.Invoke(id))
            let _ = windowsMenuBinding!!.SetItems(snapshot)
        } else if OperatingSystem.IsMacOS() {
            macMenuBinding ??= NativeMenuBinding(this, id -> MenuActivated?.Invoke(id))
            let _ = macMenuBinding!!.SetItems(snapshot)
        }
    }

    /// Shows a native context menu anchored at a window layout coordinate.
    /// @param point The anchor in window-content Goo layout coordinates.
    /// @param items The menu model, copied before native launch.
    /// @returns The selected item identifier, or nil when cancelled, unsupported, busy, or closed.
    public func ShowContextMenuAsync(point Point, items IReadOnlyList[MenuItem]) Task[string?] {
        let pending = NativeMenus.ShowContextMenuAsync(this, point, items)
        if pending.IsCompletedSuccessfully {
            let result = pending.Result
            return Task.FromResult[string?](if result.IsSuccess { result.ItemId } else { nil })
        }
        return unwrapContextMenuAsync(pending)
    }

    private async func unwrapContextMenuAsync(pending Task[NativeMenuResult]) Task[string?] {
        let result = await pending.ConfigureAwait(false)
        return if result.IsSuccess { result.ItemId } else { nil }
    }
}

/// Opens operating-system context menus. No managed-widget fallback is implicit.
internal shared class NativeMenus {
        internal func ShowContextMenuAsync(owner Window, point Point,
            items IReadOnlyList[MenuItem]) Task[NativeMenuResult] {
            if owner == nil { throw ArgumentNullException("owner") }
            owner.RequireNativeServiceThread()
            if !Double.IsFinite(point.X) || !Double.IsFinite(point.Y) {
                throw ArgumentOutOfRangeException("point")
            }
            let snapshot = NativeMenuSnapshot(items)
            if !owner.IsOpen { return Task.FromResult(NativeMenuResult(NativeMenuStatus.OwnerClosed)) }
            if OperatingSystem.IsAndroid() {
                return owner.NativeContextMenu?.Invoke(owner, point, snapshot)
                    ?? Task.FromResult(NativeMenuResult(NativeMenuStatus.Unsupported))
            }
            if !OperatingSystem.IsMacOS() && !OperatingSystem.IsWindows() {
                return Task.FromResult(NativeMenuResult(NativeMenuStatus.Unsupported))
            }
            let lease = owner.BeginNativeModal(out var status)
            if lease == nil {
                return Task.FromResult(NativeMenuResult(if status == NativeModalStatus.Busy {
                    NativeMenuStatus.Busy
                } else { NativeMenuStatus.OwnerClosed }))
            }
            let completion = TaskCompletionSource[NativeMenuResult](TaskCreationOptions.RunContinuationsAsynchronously)
            let launch Action = () -> {
                var result = NativeMenuResult(NativeMenuStatus.OwnerClosed)
                try {
                    if !lease.IsOwnerClosing {
                        result = if OperatingSystem.IsWindows() { WindowsMenuBridge.ShowContext(owner, point, snapshot, lease) }
                            else { MacMenuBridge.ShowContext(owner, point, snapshot, lease) }
                    }
                } catch (error Exception) {
                    result = NativeMenuResult(NativeMenuStatus.Failed, error: error.Message)
                } finally {
                    let closed = lease.IsOwnerClosing
                    lease.Dispose()
                    completion.TrySetResult(if closed || !owner.IsOpen { NativeMenuResult(NativeMenuStatus.OwnerClosed) } else { result })
                }
            }
            lease.Closing = launch
            if !owner.Post(launch) {
                lease.Dispose()
                completion.TrySetResult(NativeMenuResult(NativeMenuStatus.OwnerClosed))
            }
            return completion.Task
        }
}

internal sealed class NativeMenuSnapshot {
    internal let Items IReadOnlyList[MenuItem]
    internal let Actions List[MenuItem] = List[MenuItem]()
    internal let Tags Dictionary[string, int32] = Dictionary[string, int32](StringComparer.Ordinal)
    private let ids HashSet[string] = HashSet[string](StringComparer.Ordinal)
    private let shortcuts HashSet[string] = HashSet[string](StringComparer.Ordinal)

    internal init(items IReadOnlyList[MenuItem]) {
        if items == nil { throw ArgumentNullException("items") }
        Items = Copy(items, HashSet[MenuItem]())
    }

    private func Copy(items IReadOnlyList[MenuItem], path HashSet[MenuItem], enabled bool = true) IReadOnlyList[MenuItem] {
        let copy = [items.Count]MenuItem
        for i in 0 ... items.Count {
            let item = items[i]
            if item == nil || item.Items == nil || item.Text == nil || item.Id == nil || !path.Add(item) {
                throw ArgumentException("Menu rows must be nonnull and acyclic", "items")
            }
            if item.Text.Contains('\0') || item.Id.Contains('\0') {
                throw ArgumentException("Menu identifiers and titles cannot contain NUL", "items")
            }
            if item.Separator {
                if item.Id != "" || item.Items.Count != 0 || item.Shortcut != nil {
                    throw ArgumentException("Separators have no identifier, children or shortcut", "items")
                }
            } else if string.IsNullOrWhiteSpace(item.Id) || !ids.Add(item.Id) {
                throw ArgumentException("Menu identifiers must be nonempty and unique", "items")
            }
            if let shortcut = item.Shortcut {
                if item.Items.Count != 0 || string.IsNullOrEmpty(shortcut.Key)
                    || !Rune.TryGetRuneAt(shortcut.Key, 0, out var rune)
                    || rune.Utf16SequenceLength != shortcut.Key.Length || Rune.IsControl(rune)
                    || Rune.IsWhiteSpace(rune) && rune.Value != 32 {
                    throw ArgumentException("A shortcut requires one printable logical key on a leaf", "items")
                }
                let modifiers = shortcut.Modifiers
                let bits = (if modifiers.HasShift { 1 } else { 0 }) | (if modifiers.HasCtrl { 2 } else { 0 })
                    | (if modifiers.HasAlt { 4 } else { 0 }) | (if modifiers.HasSuper { 8 } else { 0 })
                let key = shortcut.Key.ToUpperInvariant() + ":" + bits.ToString()
                if !shortcuts.Add(key) { throw ArgumentException("Menu shortcuts must be unique", "items") }
            }
            copy[i] = MenuItem{
                Id: item.Id, Text: item.Text, Enabled: item.Enabled && enabled, Checked: item.Checked,
                Separator: item.Separator, Shortcut: item.Shortcut, Items: Copy(item.Items, path, enabled && item.Enabled),
            }
            if !item.Separator {
                Actions.Add(copy[i])
                Tags.Add(item.Id, Actions.Count)
            }
            path.Remove(item)
        }
        return copy
    }
}
