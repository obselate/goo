package Goo

import System
import System.Collections.Generic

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

    /// Gets one or more icon sizes (1 to 512 pixels per side). The first entry is the primary icon.
    public prop Icons IReadOnlyList[ImageSource] { get; init; }

    /// Gets the tooltip, with at most 127 UTF-16 units and no NUL characters. Hosts may hide it.
    public prop Tooltip string { get -> tooltip; init -> tooltip = value ?? "" }

    /// Gets the native menu. Include an Open command because some hosts consume primary clicks.
    public prop Menu IReadOnlyList[MenuItem] { get -> menu; init -> menu = value ?? Array.Empty[MenuItem]() }

    /// Creates empty options. Set Icons before use.
    public init() {
        Icons = Array.Empty[ImageSource]()
    }

    /// Creates tray options from a single ImageSource.
    public init(icon ImageSource, tooltip string = "", menu IReadOnlyList[MenuItem]? = nil) {
        if Object.ReferenceEquals(icon, nil) { throw ArgumentNullException("icon") }
        Icons = []ImageSource{ icon }
        Tooltip = tooltip
        Menu = menu ?? Array.Empty[MenuItem]()
    }

    /// Creates tray options from multi-size ImageSource entries.
    public init(icons IReadOnlyList[ImageSource], tooltip string = "", menu IReadOnlyList[MenuItem]? = nil) {
        if Object.ReferenceEquals(icons, nil) { throw ArgumentNullException("icons") }
        Icons = icons
        Tooltip = tooltip
        Menu = menu ?? Array.Empty[MenuItem]()
    }
}

/// Owns a native tray icon on the application's UI thread.
public class TrayIcon : IDisposable {
    private let ownerThreadId int32
    private let id string
    private var backend TrayBackend?
    private var status TrayStatus

    /// Gets the stable icon identity supplied when opened.
    public prop Id string { get -> id }

    /// Gets the current registration status on the UI thread.
    public prop Status TrayStatus { get -> status }

    /// Occurs on the UI thread when registration changes.
    public event StatusChanged Action[TrayStatus]

    /// Occurs on the UI thread after native primary activation. A menu can consume this gesture.
    public event Activated Action

    /// Occurs on the UI thread after a native menu selects a stable item ID.
    public event CommandActivated Action[string]

    private init(identity string) {
        ownerThreadId = Environment.CurrentManagedThreadId
        id = identity
    }

    private func requireUiThread(operation string) {
        if Environment.CurrentManagedThreadId != ownerThreadId {
            throw InvalidOperationException(operation + " must run on the UI thread that opened the tray icon")
        }
    }

    /// Replaces icon images, tooltip, and menu while keeping the immutable Id.
    /// @param options The replacement icon images, tooltip, and menu.
    /// @returns True when the icon remains registered or observing host availability.
    public func Update(options TrayOptions) bool {
        requireUiThread("TrayIcon.Update")
        if status == TrayStatus.Closed { return false }
        let content = TrayContent(id, options)
        let result = backend!!.Update(content, content.PrimaryPixels)
        if result != TrayStatus.Failed && result != TrayStatus.Unsupported { SetStatus(result) }
        return result == TrayStatus.Registered || result == TrayStatus.NoHost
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
        StatusChanged?.Invoke(value)
    }

    internal func PostStatus(value TrayStatus) {
        let _ = Application.Post(() -> { if status != TrayStatus.Closed { SetStatus(value) } })
    }

    internal func PostActivation(nativeToken string? = nil) {
        let _ = Application.Post(() -> {
            if status == TrayStatus.Closed { return }
            let previous = Application.CurrentActivationToken
            Application.CurrentActivationToken = nativeToken
            try { Activated?.Invoke() }
            finally { Application.CurrentActivationToken = previous }
        })
    }

    internal func PostCommand(itemId string, nativeToken string? = nil) {
        let _ = Application.Post(() -> {
            if status == TrayStatus.Closed { return }
            let previous = Application.CurrentActivationToken
            Application.CurrentActivationToken = nativeToken
            try { CommandActivated?.Invoke(itemId) }
            finally { Application.CurrentActivationToken = previous }
        })
    }

    shared {
        private let activeIcons List[TrayIcon] = List[TrayIcon]()
        internal prop ActiveCount int32 { get -> activeIcons.Count }

        internal func DisposeAll() {
            while activeIcons.Count > 0 {
                let last = activeIcons[activeIcons.Count - 1]
                last.Dispose()
            }
        }

        internal func Open(id string, options TrayOptions) TrayIcon? {
            let content = TrayContent(id, options)
            if OperatingSystem.IsAndroid() || OperatingSystem.IsBrowser()
                || (!OperatingSystem.IsWindows() && !OperatingSystem.IsMacOS() && !OperatingSystem.IsLinux()) {
                return nil
            }
            let icon = TrayIcon(content.Id)
            var result = TrayStatus.Unsupported
            var error = ""
            if OperatingSystem.IsWindows() {
                icon.backend = WindowsTrayBackend.Create(icon, content, content.PrimaryPixels, out result, out error)
            } else if OperatingSystem.IsMacOS() {
                icon.backend = MacTrayBackend.Create(icon, content, content.PrimaryPixels, out result, out error)
            } else if OperatingSystem.IsLinux() {
                icon.backend = LinuxTrayBackend.Create(icon, content, content.PrimaryPixels, out result, out error)
            }
            icon.status = result
            if icon.backend == nil { return nil }
            activeIcons.Add(icon)
            return icon
        }
    }
}

internal interface TrayBackend : IDisposable {
    func Update(content TrayContent, pixels IReadOnlyList[uint8]) TrayStatus;
}

internal data struct TrayIconVariant(Width int32, Height int32, Pixels []uint8) { }

internal class TrayContent {
    internal let Id string
    internal let Width int32
    internal let Height int32
    internal let PrimaryPixels []uint8
    internal let Variants []TrayIconVariant
    internal let Tooltip string
    internal let Menu NativeMenuSnapshot

    internal init(id string, options TrayOptions) {
        ArgumentNullException.ThrowIfNull(id)
        ArgumentNullException.ThrowIfNull(options)
        ArgumentNullException.ThrowIfNull(options.Icons)
        ArgumentNullException.ThrowIfNull(options.Tooltip)
        if id.Length == 0 || id.Length > MaxIdUnits || id.Contains(char(0)) {
            throw ArgumentException("Id must contain 1 to 255 UTF-16 units and no NUL", "id")
        }
        if options.Icons.Count == 0 {
            throw ArgumentException("TrayOptions.Icons must contain at least one ImageSource", "options")
        }
        if options.Tooltip.Length > MaxTooltipUnits || options.Tooltip.Contains(char(0)) {
            throw ArgumentException("Tooltip must contain at most 127 UTF-16 units and no NUL", "options")
        }
        let variants = [options.Icons.Count]TrayIconVariant
        for i in 0 ... options.Icons.Count {
            let source = options.Icons[i]
            if Object.ReferenceEquals(source, nil) { throw ArgumentNullException("options") }
            if source.IsDisposed { throw ObjectDisposedException("ImageSource") }
            if source.Width <= 0 || source.Width > MaxIconDimension || source.Height <= 0 || source.Height > MaxIconDimension {
                throw ArgumentOutOfRangeException("options", "Tray icon dimensions must be from 1 to 512 pixels per side")
            }
            let rgba = [source.Width * source.Height * 4]uint8
            source.CopyStraightPixels(rgba)
            variants[i] = TrayIconVariant(source.Width, source.Height, rgba)
        }
        Id = id
        Width = variants[0].Width
        Height = variants[0].Height
        PrimaryPixels = variants[0].Pixels
        Variants = variants
        Tooltip = options.Tooltip
        Menu = NativeMenuSnapshot(options.Menu)
    }

    shared {
        private const MaxIdUnits int32 = 255
        private const MaxTooltipUnits int32 = 127
        private const MaxIconDimension int32 = 512
    }
}
