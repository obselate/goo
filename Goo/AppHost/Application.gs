package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.ComponentModel
import System.Diagnostics
import System.IO
import System.Reflection
import System.Threading
import System.Threading.Tasks

/// Reports that a window has no usable Vulkan device, surface or required graphics feature.
public class GraphicsUnavailableException : Exception {
    /// Creates a graphics startup failure with its native detail.
    /// @param message The graphics failure detail.
    public init(message string) : base(message) { }

    /// Creates a graphics startup failure that retains the underlying error.
    /// @param message The graphics failure detail.
    /// @param innerException The underlying renderer initialization error.
    public init(message string, innerException Exception) : base(message, innerException) { }
}

/// Selects the renderer for windows and offscreen sessions Goo creates.
/// A window attached to an EmbeddedWindowHost uses the graphics device of its host. An Android window falls back like a desktop one.
public enum RendererPreference {
    /// Tries the platform hardware GPU renderer first (Metal on macOS, Vulkan on Windows, Linux and Android), then the built-in software renderer.
    Automatic;
    /// Uses the platform hardware GPU renderer only (Metal on macOS, Vulkan on Windows, Linux and Android). The built-in software renderer is not used.
    Gpu;
    /// Uses the built-in software renderer only. Custom shader effects are not drawn.
    Software;
}

/// Owns the primary single-instance lock and activation pipe until disposed.
public class SingleInstanceGuard : IDisposable {
    internal let Lease IDisposable
    internal init(lease IDisposable) { Lease = lease }
    /// Releases primary single-instance ownership.
    public func Dispose() { Lease.Dispose() }
}

/// Describes a terminal graphics failure and the renderer available after it.
public class GraphicsUnavailableEventArgs {
    internal init(reason string, affectedWindows IReadOnlyList[Window],
        newWindowsUseSoftwareRenderer bool, affectedWindowsUseSoftwareRenderer bool) {
        Reason = reason
        AffectedWindows = affectedWindows
        NewWindowsUseSoftwareRenderer = newWindowsUseSoftwareRenderer
        AffectedWindowsUseSoftwareRenderer = affectedWindowsUseSoftwareRenderer
    }

    /// Gets the reason graphics could not continue.
    public prop Reason string { get; }
    /// Gets the open windows affected by the failure, as a snapshot taken before notification.
    public prop AffectedWindows IReadOnlyList[Window] { get; }
    /// Indicates whether newly opened windows will use the built-in software renderer.
    public prop NewWindowsUseSoftwareRenderer bool { get; }
    /// Indicates whether all affected windows kept their native window and now use the built-in software renderer.
    public prop AffectedWindowsUseSoftwareRenderer bool { get; }
}

/// Configures process identity, activation delivery and the desktop event loop.
public shared class Application {
    private var appName string = ""
    private var appVersion string = ""
    private var appId string = ""
    private var nativeIdentityBound bool
    internal prop Identifier string { get -> appId }
    internal var RunHost Action[Window]?
    internal var HasOpenedWindow bool
    internal var OpenUriHost Func[Uri, CancellationToken, Task[bool]]?
    internal var NotificationHost Func[NotificationOptions, NotificationService?]?

    private func isDesktop() bool ->
        OperatingSystem.IsWindows() || OperatingSystem.IsMacOS() || OperatingSystem.IsLinux()

    private func reqOp(ok bool, msg string) { if !ok { throw InvalidOperationException(msg) } }

    /// Reports whether native platform accessibility is available in the current environment.
    public prop IsAccessibilityAvailable bool {
        get -> NativeAccessibilityAdapter.IsAvailable || OperatingSystem.IsAndroid()
    }

    /// Gets or sets the preference for windows and offscreen sessions Goo creates. The default is Automatic.
    /// Set this before the first window or offscreen session.
    /// @exception InvalidOperationException when setting the preference after renderer selection has begun.
    public prop Renderer RendererPreference {
        get -> RendererSelection.Preference
        set -> RendererSelection.Preference = value
    }

    /// Configures application identity before native initialization.
    /// @param name The human-readable product name.
    /// @param version The application version.
    /// @param identifier The stable reverse-domain application identifier.
    public func Configure(name string, version string, identifier string) {
        if String.IsNullOrWhiteSpace(name) { throw ArgumentException("name") }
        if String.IsNullOrWhiteSpace(version) { throw ArgumentException("version") }
        if String.IsNullOrWhiteSpace(identifier) { throw ArgumentException("identifier") }
        lock activationGate {
            if appId.Length != 0 {
                reqOp(appName == name && appVersion == version && appId == identifier,
                    "Application metadata already configured with different values.")
                return
            }
            reqOp(!nativeIdentityBound, "Configure metadata before native initialization.")
            appName = name
            appVersion = version
            appId = identifier
        }
    }

    internal func ApplyNativeIdentity() {
        lock activationGate {
            nativeIdentityBound = true
            if !OperatingSystem.IsBrowser() && !OperatingSystem.IsAndroid() && appId.Length != 0 {
                SdlRuntime.ApplyApplicationIdentity(appName, appVersion, appId)
            }
        }
    }

    /// Configures identity from Product, InformationalVersion and GooApplicationId metadata on the entry assembly.
    public func Configure() { Configure(Assembly.GetEntryAssembly() ?? Assembly.GetCallingAssembly()) }

    private func reqMeta(v string?, propName string) string {
        reqOp(!String.IsNullOrWhiteSpace(v), "Set the MSBuild " + propName + " property")
        return v!!
    }

    /// Configures identity from Product, InformationalVersion and GooApplicationId assembly metadata.
    /// @param assembly The application assembly.
    /// @exception InvalidOperationException when required assembly metadata is missing.
    public func Configure(assembly Assembly) {
        ArgumentNullException.ThrowIfNull(assembly)
        let name = reqMeta(assembly.GetCustomAttribute[AssemblyProductAttribute]()?.Product, "Product")
        let ver = reqMeta(
            assembly.GetCustomAttribute[AssemblyInformationalVersionAttribute]()?.InformationalVersion,
            "InformationalVersion")
        var id string?
        for m in assembly.GetCustomAttributes[AssemblyMetadataAttribute]() {
            if m.Key == "GooApplicationId" { id = m.Value }
        }
        let sep = ver.IndexOf('+')
        Configure(name, sep < 0 ? ver : ver.Substring(0, sep), reqMeta(id, "GooPackageId"))
    }

    /// Initializes activation from process command-line arguments and elects a primary instance before the first window opens.
    /// Keep the returned primary guard until shutdown. Returns nil when forwarded to an existing primary or unavailable.
    /// @param timeout Optional positive connection and acknowledgement deadline. Defaults to 3 seconds.
    /// @returns A primary guard to hold until shutdown, or nil when not primary.
    public func AcquireSingleInstance(timeout TimeSpan? = nil) SingleInstanceGuard? {
        let cmd = Environment.GetCommandLineArgs()
        return AcquireSingleInstance(cmd.Length <= 1 ? Array.Empty[string]() : cmd[1..], nil, timeout)
    }

    /// Initializes activation and elects a primary instance before the first window opens.
    /// Keep the returned primary guard until shutdown. Returns nil when forwarded to an existing primary or unavailable.
    /// @param arguments The startup arguments, without the executable name.
    /// @param timeout Optional positive connection and acknowledgement deadline. Defaults to 3 seconds.
    /// @returns A primary guard to hold until shutdown, or nil when not primary.
    public func AcquireSingleInstance(arguments []string, timeout TimeSpan? = nil) SingleInstanceGuard? ->
        AcquireSingleInstance(arguments, nil, timeout)

    /// Elects a primary instance within the given scope without changing the native application identity.
    /// @param arguments The startup arguments, without the executable name.
    /// @param instanceScope A non-empty election scope, or nil for the default election.
    /// @param timeout Optional positive connection and acknowledgement deadline. Defaults to 3 seconds.
    /// @returns A primary guard to hold until shutdown, or nil when not primary.
    public func AcquireSingleInstance(arguments []string, instanceScope string?,
        timeout TimeSpan? = nil) SingleInstanceGuard? {
        ArgumentNullException.ThrowIfNull(arguments)
        let ms = (timeout ?? TimeSpan.FromSeconds(3.0)).TotalMilliseconds
        if !Double.IsFinite(ms) || ms <= 0.0 || ms > float64(Int32.MaxValue) {
            throw ArgumentOutOfRangeException("timeout")
        }
        if instanceScope == "" { throw ArgumentException("Scope cannot be empty", "instanceScope") }
        reqOp(!HasOpenedWindow, "Acquire a single instance before opening the first window")
        reqOp(appId.Length != 0, "Call Application.Configure first")
        let initial = ActivationArguments.Read(arguments, Environment.CurrentDirectory).Activation
        if initial == nil { return nil }
        EnsureActivation(initial)
        let lease = InstancePipe.AcquireAsync(appId, initial, int32(Math.Ceiling(ms)), instanceScope)
            .GetAwaiter().GetResult()
        return lease == nil ? nil : SingleInstanceGuard(lease)
    }

    /// Runs the desktop UI event loop without opening a window, keeping the process alive while tray icons or posted work remain active.
    public func Run() {
        EnsureActivation()
        Window.RunHeadlessApplication()
    }

    /// Opens a window with the given root cell and optional title, then runs the UI event loop until all Goo windows and tray icons close.
    /// @param root The root cell to mount.
    /// @param title The optional window title.
    public func Run(root Cell, title string = "") {
        ArgumentNullException.ThrowIfNull(root)
        Run(Window{ Title: title ?? "", Root: root })
    }

    /// Opens the window and runs the UI event loop until all Goo windows and tray icons close.
    /// @param window The first window, which may already be open.
    public func Run(window Window) {
        ArgumentNullException.ThrowIfNull(window)
        if let run = RunHost { run(window) } else {
            EnsureActivation()
            window.RunApplication()
        }
    }

    private let dispatchGate object = Object()
    private let postedWork Queue[Action] = Queue[Action]()
    private var pendingPostedWork int32
    private var shuttingDown bool
    private var shutdownSource CancellationTokenSource?

    internal prop HasPendingPostedWork bool { get -> Volatile.Read(in pendingPostedWork) != 0 }

    private func shutdownToken() CancellationToken {
        lock dispatchGate {
            if shuttingDown { return CancellationToken(true) }
            return (shutdownSource ??= CancellationTokenSource()).Token
        }
    }

    internal func BeginDispatcherSession() {
        lock dispatchGate {
            shuttingDown = false
            if shutdownSource?.IsCancellationRequested == true {
                shutdownSource?.Dispose()
                shutdownSource = nil
            }
        }
    }

    private func clearDispatcher(shutDown bool, dispose bool) {
        var src CancellationTokenSource?
        lock dispatchGate {
            shuttingDown = shutDown
            postedWork.Clear()
            Volatile.Write(ref pendingPostedWork, 0)
            src = shutdownSource
            if dispose { shutdownSource = nil }
        }
        src?.Cancel()
        if dispose { src?.Dispose() }
    }

    internal func BeginDispatcherShutdown() { clearDispatcher(true, false) }
    internal func EndDispatcherSession() { clearDispatcher(true, true) }

    /// Queues an action on the application's UI thread. Rebuilds the Cell whose callback posted it.
    /// To change the fields of a Cell from a background thread, use Cell.Post, because Goo cannot see which Cell posts there.
    /// @param action The action to run on the UI thread.
    /// @returns False when the application has ended, so the action does not run.
    public func Post(action Action) bool {
        ArgumentNullException.ThrowIfNull(action)
        Cell.RejectInBuild("Application.Post")
        return PostUnowned(CallbackDispatch.Bind(action))
    }

    /// Queues work of Goo itself, which rebuilds no Cell.
    internal func PostUnowned(action Action) bool {
        var wake = false
        lock dispatchGate {
            if shuttingDown { return false }
            wake = postedWork.Count == 0 && Interlocked.Exchange(&pendingPostedWork, 1) == 0
            postedWork.Enqueue(action)
        }
        if wake { Window.WakeForApplicationWork() }
        return true
    }

    /// Queues an action on the application's UI thread and awaits completion or exception. Rebuilds like Post.
    /// @param action The action to run on the UI thread.
    /// @param cancellationToken Cancels pending dispatch.
    /// @returns A task that completes when the action finishes.
    public func InvokeAsync(action Action,
        cancellationToken CancellationToken = default(CancellationToken)) Task {
        ArgumentNullException.ThrowIfNull(action)
        return invokeAsync(CallbackDispatch.BindTask(action, () -> {
            action()
            return true
        }), cancellationToken)
    }

    /// Queues a function on the application's UI thread and awaits its result or exception. Rebuilds like Post.
    /// @typeparam T The return type.
    /// @param action The function to run on the UI thread.
    /// @param cancellationToken Cancels pending dispatch.
    /// @returns The function result.
    public func InvokeAsync[T any](action Func[T],
        cancellationToken CancellationToken = default(CancellationToken)) Task[T] {
        ArgumentNullException.ThrowIfNull(action)
        return invokeAsync(CallbackDispatch.BindTask(action, action), cancellationToken)
    }

    private func invokeAsync[T any](action Func[T], cancellationToken CancellationToken) Task[T] {
        Cell.RejectInBuild("Application.InvokeAsync")
        return dispatchAsync(action, cancellationToken)
    }

    private async func dispatchAsync[T any](action Func[T], cancellationToken CancellationToken) Task[T] {
        let tok = shutdownToken()
        let tcs = TaskCompletionSource[T](TaskCreationOptions.RunContinuationsAsynchronously)
        using let r1 = cancellationToken.Register(() -> { tcs.TrySetCanceled(cancellationToken) })
        using let r2 = tok.Register(() -> { tcs.TrySetCanceled(tok) })
        if !tcs.Task.IsCompleted && !PostUnowned(() -> {
            if tcs.Task.IsCompleted { return }
            try { tcs.TrySetResult(action()) }
            catch (_ OperationCanceledException) { tcs.TrySetCanceled() }
            catch (err Exception) { tcs.TrySetException(err) }
        }) { tcs.TrySetCanceled() }
        return await tcs.Task.ConfigureAwait(false)
    }

    /// Queues an async action on the application's UI thread and awaits its work or exception.
    /// @param action The async action to run on the UI thread.
    /// @param cancellationToken Cancels dispatch or the wait for its work.
    /// @returns A task that completes after the action's work finishes.
    public func InvokeAsync(action Func[Task],
        cancellationToken CancellationToken = default(CancellationToken)) Task {
        ArgumentNullException.ThrowIfNull(action)
        return TaskExtensions.Unwrap(InvokeAsync[Task](action, cancellationToken))
            .WaitAsync(cancellationToken).WaitAsync(shutdownToken())
    }

    /// Queues an async function on the application's UI thread and awaits its result or exception.
    /// @typeparam T The result type.
    /// @param action The async function to run on the UI thread.
    /// @param cancellationToken Cancels dispatch or the wait for its work.
    /// @returns The result after the async function completes.
    public func InvokeAsync[T any](action Func[Task[T]],
        cancellationToken CancellationToken = default(CancellationToken)) Task[T] {
        ArgumentNullException.ThrowIfNull(action)
        return TaskExtensions.Unwrap(InvokeAsync[Task[T]](action, cancellationToken))
            .WaitAsync(cancellationToken).WaitAsync(shutdownToken())
    }

    /// Requests an orderly shutdown of the application event loop, closing open windows and tray icons.
    public func Quit() { Window.RequestApplicationQuit() }

    internal func DrainPostedActions() {
        var count int32
        lock dispatchGate {
            count = postedWork.Count
            if count == 0 { Interlocked.Exchange(&pendingPostedWork, 0) }
        }
        if count == 0 { return }
        let noCtx = SynchronizationContext.Current == nil
        if noCtx { SynchronizationContext.SetSynchronizationContext(ApplicationSynchronizationContext.Instance) }
        try {
            for _ in 0 ... count {
                var work Action
                lock dispatchGate { if !postedWork.TryDequeue(out work) { return } }
                work()
            }
        } finally {
            if noCtx { SynchronizationContext.SetSynchronizationContext(nil) }
            lock dispatchGate { Interlocked.Exchange(&pendingPostedWork, postedWork.Count == 0 ? 0 : 1) }
        }
    }

    /// Opens an absolute URI or file URI with the operating system or browser default handler.
    /// Do not pass untrusted URIs. The system handler can launch executable content.
    /// @param uri The absolute URI to open.
    /// @param cancellationToken Cancels launch before the handler starts.
    /// @returns True when the system handler started, or false when unsupported or failed.
    public func OpenUriAsync(uri Uri,
        cancellationToken CancellationToken = default(CancellationToken)) Task[bool] {
        ArgumentNullException.ThrowIfNull(uri)
        if !uri.IsAbsoluteUri { throw ArgumentException("URI must be absolute", "uri") }
        if cancellationToken.IsCancellationRequested { return Task.FromCanceled[bool](cancellationToken) }
        if let openHost = OpenUriHost { return openHost(uri, cancellationToken) }
        return Task.Run(() -> openDesktopUri(uri, cancellationToken), cancellationToken)
    }

    private func openDesktopUri(uri Uri, token CancellationToken) bool {
        token.ThrowIfCancellationRequested()
        if !isDesktop() { return false }
        let target = uri.IsFile ? uri.LocalPath : uri.AbsoluteUri
        let win = OperatingSystem.IsWindows()
        let cmd = OperatingSystem.IsMacOS() ? "open" : "xdg-open"
        let start = ProcessStartInfo{ FileName: win ? target : cmd, UseShellExecute: win }
        if !win { start.ArgumentList.Add(target) }
        token.ThrowIfCancellationRequested()
        try {
            using let proc = Process.Start(start)
            return proc != nil || win
        } catch (e Exception) {
            if e is not Win32Exception && e is not IOException
                && e is not InvalidOperationException && e is not PlatformNotSupportedException { rethrow }
            return false
        }
    }

    private let notificationGate object = Object()
    private var notificationOptions NotificationOptions = NotificationOptions()
    private var notificationService NotificationService?

    /// Reports whether the current platform supports operating-system notifications.
    public prop CanShowNotifications bool { get -> NotificationHost != nil || isDesktop() }

    private func swapNotif(options NotificationOptions?) {
        var prev NotificationService?
        lock notificationGate {
            if let o = options {
                notificationOptions = NotificationOptions(
                    o.ActivationScheme, o.ChannelId, o.ChannelName, o.SmallIconResource)
            }
            prev = notificationService
            notificationService = nil
        }
        prev?.Dispose()
    }

    /// Configures platform-specific notification identity, channel, and icon options.
    /// @param options The notification platform options.
    public func ConfigureNotifications(options NotificationOptions) {
        ArgumentNullException.ThrowIfNull(options)
        swapNotif(options)
    }

    internal func ResetNotificationService() { swapNotif(nil) }

    private func ensureNotif() NotificationService? {
        lock notificationGate {
            if let ex = notificationService { return ex }
            if let host = NotificationHost { notificationService = host(notificationOptions) } else {
                let opened = Notifications.Open(notificationOptions)
                if opened.IsSuccess && opened.Service != nil { notificationService = opened.Service }
            }
            return notificationService
        }
    }

    private async func withNotif(ct CancellationToken,
        op Func[NotificationService, Task[NotificationResult]],
        ok Func[NotificationResult, bool]) Task[bool] {
        ct.ThrowIfCancellationRequested()
        guard let svc = ensureNotif() else { return false }
        return ok(await op(svc).WaitAsync(ct).ConfigureAwait(false))
    }

    /// Requests operating-system notification permission when prompted by the platform, or checks current permission.
    /// @param cancellationToken Cancels waiting for the permission request.
    /// @returns True when notification permission is granted or permitted by the platform.
    public async func RequestNotificationPermissionAsync(
        cancellationToken CancellationToken = default(CancellationToken)) Task[bool] {
        return await withNotif(cancellationToken, (s) -> s.RequestPermissionAsync(),
            (r) -> r.IsSuccess && r.Permission != NotificationPermission.Denied
                && r.Permission != NotificationPermission.Disabled).ConfigureAwait(false)
    }

    /// Submits or replaces an operating-system notification. Clicks are delivered through Application.Activated.
    /// @param notification The notification identity, text, and optional click payload.
    /// @param cancellationToken Cancels waiting for native submission.
    /// @returns True when the operating system accepted the notification.
    public async func ShowNotificationAsync(notification Notification,
        cancellationToken CancellationToken = default(CancellationToken)) Task[bool] {
        notification.Validate()
        return await withNotif(cancellationToken, (s) -> s.ShowAsync(notification),
            (r) -> r.IsSuccess).ConfigureAwait(false)
    }

    /// Requests removal of a previously submitted notification by its application identifier.
    /// @param id The notification identifier.
    /// @param cancellationToken Cancels waiting for native removal.
    /// @returns True when the operating system accepted removal.
    public async func RemoveNotificationAsync(id string,
        cancellationToken CancellationToken = default(CancellationToken)) Task[bool] {
        Notification.ValidateId(id)
        return await withNotif(cancellationToken, (s) -> s.RemoveAsync(id),
            (r) -> r.IsSuccess).ConfigureAwait(false)
    }

    /// Reports whether the current platform supports desktop system-tray icons.
    public prop CanOpenTrayIcon bool { get -> isDesktop() }

    /// Opens a native system-tray icon on the UI thread without requiring an open Window.
    /// @param id The stable tray icon identifier.
    /// @param options The tray icon images, tooltip, and optional native menu.
    /// @returns An owned TrayIcon when registered or observing host availability, or nil when unsupported or failed.
    public func TryOpenTrayIcon(id string, options TrayOptions) TrayIcon? -> TrayIcon.Open(id, options)

    private const MaxPendingActivations int32 = 1024
    private let activationGate object = Object()
    private let pendingActivations Queue[ApplicationActivation] = Queue[ApplicationActivation](1024)
    private var activationOwnerThreadId int32
    private var pendingActivationCount int32
    private var activationClosed bool
    private var activationDelivered bool
    private var deliveringActivation bool
    private var applicationActivated CellHandlers[Action[ApplicationActivation]]
    private var nativeActivationHeld bool
    internal prop CurrentActivationToken string? {
        get;
        set;
    }

    internal func PrepareNativeApplicationActivation(out initial []ApplicationActivation) WindowOperationResult {
        initial = Array.Empty[ApplicationActivation]()
        if OperatingSystem.IsBrowser() { return WindowOperationResult.Accepted }
        reqActThread()
        if activationOwnerThreadId == 0 || activationClosed { return WindowOperationResult.Accepted }
        SdlRuntime.RequireMainThread("Application.AcquireSingleInstance")
        if !nativeActivationHeld {
            try { SdlRuntime.Acquire() }
            catch (_ InvalidOperationException) { return WindowOperationResult.Failed }
            nativeActivationHeld = true
        }
        SdlRuntime.PollEvents()
        lock activationGate {
            let list = List[ApplicationActivation]()
            for v in pendingActivations {
                if v.IsInitial && v.Kind != ApplicationActivationKind.Launch { list.Add(v) }
            }
            if list.Count != 0 { initial = list.ToArray() }
        }
        return WindowOperationResult.Accepted
    }

    /// Occurs once per application activation on the process UI thread, not once per open window.
    /// Subscribe before <see cref="AcquireSingleInstance"/> or <see cref="Run"/>. Handlers own validation and window selection.
    /// The queue retains 1024 requests, with 4096 arguments or documents per request.
    /// Text is limited to 64 KiB per UTF-8 string and 1 MiB per request.
    /// Native requests outside these limits, or received before initialization or after close, are dropped.
    public event Activated Action[ApplicationActivation] {
        add {
            reqActThread()
            applicationActivated.Add(value)
            Window.WakeForApplicationActivations()
        }
        remove {
            reqActThread()
            applicationActivated.Remove(value)
        }
    }

    /// Occurs on the window's UI thread outside the failing frame. A shared renderer failure
    /// is reported once for all affected windows. Windows that switched in place do not need to be replaced.
    /// Handlers may open replacements. With automatic software fallback, windows that cannot
    /// switch close normally and remaining windows continue to run. Otherwise the failure
    /// propagates if an affected window still needs to be closed.
    public event GraphicsUnavailable Action[GraphicsUnavailableEventArgs] {
        add { graphicsUnavailable.Add(value) }
        remove { graphicsUnavailable.Remove(value) }
    }
    private var graphicsUnavailable CellHandlers[Action[GraphicsUnavailableEventArgs]]

    internal func NotifyGraphicsUnavailable(args GraphicsUnavailableEventArgs) {
        graphicsUnavailable.Raise(args, (h, v) -> h(v))
    }

    private func enqueueLocked(owned ApplicationActivation) {
        pendingActivations.Enqueue(owned)
        Volatile.Write(ref pendingActivationCount, pendingActivations.Count)
    }

    internal func InitializeActivation(initial ApplicationActivation) WindowOperationResult {
        ArgumentNullException.ThrowIfNull(initial)
        reqActThread()
        if !initial.TrySnapshot(out var owned) { return WindowOperationResult.Failed }
        lock activationGate {
            reqOp(activationOwnerThreadId == 0 || activationClosed, "Activation already initialized")
            activationOwnerThreadId = Environment.CurrentManagedThreadId
            activationClosed = false
            activationDelivered = false
            enqueueLocked(owned!!)
        }
        Window.WakeForApplicationActivations()
        return WindowOperationResult.Accepted
    }

    internal func PostActivation(value ApplicationActivation) ActivationPostStatus {
        ArgumentNullException.ThrowIfNull(value)
        lock activationGate {
            let st = queueStatus()
            if st != ActivationPostStatus.Accepted { return st }
        }
        if !value.TrySnapshot(out var owned) { return ActivationPostStatus.TooLarge }
        lock activationGate {
            let st = queueStatus()
            if st != ActivationPostStatus.Accepted { return st }
            if !activationDelivered && value.IsInitial && pendingActivations.Count == 1
                && pendingActivations.Peek().Kind == ApplicationActivationKind.Launch {
                pendingActivations.Dequeue()
            }
            enqueueLocked(owned!!)
        }
        Window.WakeForApplicationActivations()
        return ActivationPostStatus.Accepted
    }

    private func queueStatus() ActivationPostStatus ->
        activationOwnerThreadId == 0 ? ActivationPostStatus.NotInitialized
        : (activationClosed ? ActivationPostStatus.Closed
        : (pendingActivations.Count >= MaxPendingActivations ? ActivationPostStatus.QueueFull
        : ActivationPostStatus.Accepted))

    private func reqActThread() {
        let owner = Volatile.Read(in activationOwnerThreadId)
        reqOp(owner == 0 || owner == Environment.CurrentManagedThreadId,
            "Application activation belongs to the process UI thread")
    }

    internal func EnsureActivation(initial ApplicationActivation? = nil) {
        reqActThread()
        if activationOwnerThreadId != 0 && !activationClosed { return }
        let startup = initial ?? ActivationArguments.Read(
            Environment.GetCommandLineArgs()[1..], Environment.CurrentDirectory).Activation
        if startup == nil { throw ArgumentException("Invalid activation arguments") }
        InitializeActivation(startup)
    }

    internal prop HasPendingActivation bool {
        get -> !applicationActivated.IsEmpty && Volatile.Read(in pendingActivationCount) != 0
    }

    internal prop IsInitialActivation bool {
        get -> activationOwnerThreadId != 0 && !activationClosed && !activationDelivered
    }

    internal func DrainActivations() {
        if !HasPendingActivation || deliveringActivation { return }
        reqActThread()
        var count int32
        lock activationGate { count = pendingActivations.Count }
        deliveringActivation = true
        try {
            for _ in 0 ... count {
                var value ApplicationActivation
                lock activationGate {
                    if pendingActivations.Count == 0 { return }
                    value = pendingActivations.Dequeue()
                    activationDelivered = true
                    Volatile.Write(ref pendingActivationCount, pendingActivations.Count)
                }
                CurrentActivationToken = value.NativeActivationToken
                try { applicationActivated.Raise(value, (h, v) -> h(v)) }
                finally { CurrentActivationToken = nil }
            }
        } finally { deliveringActivation = false }
    }

    private func clearActivations(closed bool, resetOwner bool) {
        lock activationGate {
            if resetOwner {
                Volatile.Write(ref activationOwnerThreadId, 0)
                activationDelivered = false
            }
            activationClosed = closed
            pendingActivations.Clear()
            Volatile.Write(ref pendingActivationCount, 0)
        }
        if !OperatingSystem.IsBrowser() && nativeActivationHeld {
            nativeActivationHeld = false
            SdlRuntime.Release()
        }
    }

    internal func CloseActivations() { clearActivations(true, false) }
    internal func ResetActivationsForTest() { clearActivations(false, true) }
}

internal sealed class ApplicationSynchronizationContext : SynchronizationContext {
    shared {
        internal let Instance ApplicationSynchronizationContext = ApplicationSynchronizationContext()
    }
    private init() { }
    public override func CreateCopy() SynchronizationContext -> Instance
    public override func Post(d SendOrPostCallback, state object?) {
        ArgumentNullException.ThrowIfNull(d)
        let _ = Application.PostUnowned(() -> d(state))
    }
}
