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

/// Describes a terminal graphics failure and the renderer available after it.
public class GraphicsUnavailableEventArgs {
    internal init(reason string, affectedWindows IReadOnlyList[Window], newWindowsUseSoftwareRenderer bool,
        affectedWindowsUseSoftwareRenderer bool) {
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
    private var applicationName string = ""
    private var applicationVersion string = ""
    private var applicationIdentifier string = ""
    private var nativeIdentityBound bool
    internal prop Identifier string { get -> applicationIdentifier }
    internal var RunHost Action[Window]?

    internal prop HasOpenedWindow bool {
        get;
        set;
    }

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
            if applicationIdentifier.Length != 0 {
                if applicationName == name && applicationVersion == version && applicationIdentifier == identifier { return }
                throw InvalidOperationException("Goo application metadata is already configured with different values.")
            }
            if nativeIdentityBound {
                throw InvalidOperationException("Goo application metadata must be configured before native initialization.")
            }
            applicationName = name
            applicationVersion = version
            applicationIdentifier = identifier
        }
    }

    internal func ApplyNativeIdentity() {
        lock activationGate {
            nativeIdentityBound = true
            if !OperatingSystem.IsBrowser() && !OperatingSystem.IsAndroid() && applicationIdentifier.Length != 0 {
                SdlRuntime.ApplyApplicationIdentity(applicationName, applicationVersion, applicationIdentifier)
            }
        }
    }

    /// Configures identity from Product, InformationalVersion and GooApplicationId metadata on the entry assembly.
    public func Configure() {
        let assembly = Assembly.GetEntryAssembly() ?? Assembly.GetCallingAssembly()
        Configure(assembly)
    }

    /// Configures identity from Product, InformationalVersion and GooApplicationId assembly metadata.
    /// @param assembly The application assembly.
    /// @exception InvalidOperationException when required assembly metadata is missing.
    public func Configure(assembly Assembly) {
        if assembly == nil {
            throw ArgumentNullException("assembly")
        }
        let name = assembly.GetCustomAttribute[AssemblyProductAttribute]()?.Product
        let version = assembly.GetCustomAttribute[AssemblyInformationalVersionAttribute]()?.InformationalVersion
        var identifier string? = nil
        for metadata in assembly.GetCustomAttributes[AssemblyMetadataAttribute]() {
            if metadata.Key == "GooApplicationId" {
                identifier = metadata.Value
            }
        }
        if String.IsNullOrWhiteSpace(name) {
            throw InvalidOperationException("Set the MSBuild Product property")
        }
        if String.IsNullOrWhiteSpace(version) {
            throw InvalidOperationException("Set the MSBuild InformationalVersion property")
        }
        if String.IsNullOrWhiteSpace(identifier) {
            throw InvalidOperationException("Set the MSBuild GooPackageId property")
        }
        let separator = version.IndexOf('+')
        Configure(name, if separator < 0 { version } else { version.Substring(0, separator) }, identifier)
    }

    /// Initializes activation from process command-line arguments and elects a primary instance before the first window opens.
    /// Keep the returned primary guard until shutdown. Returns nil when forwarded to an existing primary or unavailable.
    /// @param timeout Optional positive connection and acknowledgement deadline. Defaults to 3 seconds.
    /// @returns A primary guard to hold until shutdown, or nil when not primary.
    public func AcquireSingleInstance(timeout TimeSpan? = nil) SingleInstanceGuard? {
        let commandLine = Environment.GetCommandLineArgs()
        let arguments = if commandLine.Length <= 1 { Array.Empty[string]() } else { commandLine[1..] }
        return AcquireSingleInstance(arguments, nil, timeout)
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
        let resolvedTimeout = timeout ?? TimeSpan.FromSeconds(3.0)
        let timeoutMs = resolvedTimeout.TotalMilliseconds
        if !Double.IsFinite(timeoutMs) || timeoutMs <= 0.0 || timeoutMs > float64(Int32.MaxValue) {
            throw ArgumentOutOfRangeException("timeout")
        }
        if instanceScope == "" { throw ArgumentException("An election scope cannot be empty", "instanceScope") }
        let identifier = Identifier
        if HasOpenedWindow {
            throw InvalidOperationException("Acquire a single instance before opening the first window")
        }
        if identifier.Length == 0 {
            throw InvalidOperationException("Call Application.Configure before acquiring a single instance")
        }
        let parsed = ActivationArguments.Read(arguments, Environment.CurrentDirectory)
        if parsed.Activation == nil {
            return nil
        }
        let initial = parsed.Activation
        EnsureActivation(initial)
        let result = InstancePipe.AcquireAsync(identifier, initial, int32(Math.Ceiling(timeoutMs)), instanceScope)
            .GetAwaiter().GetResult()
        if result.Status == SingleInstanceStatus.Primary {
            if let lease = result.Lease {
                return SingleInstanceGuard(lease)
            }
        }
        result.Dispose()
        return nil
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
        if root == nil { throw ArgumentNullException("root") }
        let window = Window{ Title: title ?? "", Root: root }
        Run(window)
    }

    /// Opens the window and runs the UI event loop until all Goo windows and tray icons close.
    /// @param window The first window, which may already be open.
    public func Run(window Window) {
        if window == nil {
            throw ArgumentNullException("window")
        }
        if let run = RunHost {
            run(window)
            return
        }
        EnsureActivation()
        window.RunApplication()
    }

    private let dispatchGate object = Object()
    private let postedWork Queue[Action] = Queue[Action]()
    private var pendingPostedWork int32
    private var shuttingDown bool
    private var shutdownSource CancellationTokenSource?

    internal prop HasPendingPostedWork bool {
        get -> Volatile.Read(in pendingPostedWork) != 0
    }

    private func shutdownToken() CancellationToken {
        lock dispatchGate {
            if shuttingDown { return CancellationToken(true) }
            shutdownSource ??= CancellationTokenSource()
            return shutdownSource!!.Token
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

    internal func BeginDispatcherShutdown() {
        var source CancellationTokenSource?
        lock dispatchGate {
            shuttingDown = true
            postedWork.Clear()
            Volatile.Write(ref pendingPostedWork, 0)
            source = shutdownSource
        }
        source?.Cancel()
    }

    internal func EndDispatcherSession() {
        var source CancellationTokenSource?
        lock dispatchGate {
            if shuttingDown {
                postedWork.Clear()
                Volatile.Write(ref pendingPostedWork, 0)
                source = shutdownSource
                shutdownSource = nil
                shuttingDown = false
            }
        }
        source?.Cancel()
        source?.Dispose()
    }

    /// Queues an action on the application's UI thread.
    /// @param action The action to run on the UI thread.
    /// @returns True when the action was accepted into the queue.
    public func Post(action Action) bool {
        if action == nil { throw ArgumentNullException("action") }
        var wake = false
        lock dispatchGate {
            if shuttingDown { return false }
            let wasEmpty = postedWork.Count == 0
            postedWork.Enqueue(action)
            wake = wasEmpty && Interlocked.Exchange(&pendingPostedWork, 1) == 0
        }
        if wake { Window.WakeForApplicationWork() }
        return true
    }

    /// Queues an action on the application's UI thread and awaits completion or exception.
    /// @param action The action to run on the UI thread.
    /// @param cancellationToken Cancels pending dispatch.
    /// @returns A task that completes when the action finishes.
    public func InvokeAsync(action Action, cancellationToken CancellationToken = default(CancellationToken)) Task {
        if action == nil { throw ArgumentNullException("action") }
        return InvokeAsync[bool](() -> {
            action()
            return true
        }, cancellationToken)
    }

    /// Queues a function on the application's UI thread and awaits its result or exception.
    /// @typeparam T The return type.
    /// @param action The function to run on the UI thread.
    /// @param cancellationToken Cancels pending dispatch.
    /// @returns The function result.
    public async func InvokeAsync[T any](action Func[T], cancellationToken CancellationToken = default(CancellationToken)) Task[T] {
        if action == nil { throw ArgumentNullException("action") }
        let token = shutdownToken()
        let completion = TaskCompletionSource[T](TaskCreationOptions.RunContinuationsAsynchronously)
        using let callerRegistration = cancellationToken.Register(() -> { completion.TrySetCanceled(cancellationToken) })
        using let closeRegistration = token.Register(() -> { completion.TrySetCanceled(token) })
        if !completion.Task.IsCompleted {
            if !Post(() -> {
                if completion.Task.IsCompleted { return }
                try { completion.TrySetResult(action()) }
                catch (error OperationCanceledException) { completion.TrySetCanceled() }
                catch (error Exception) { completion.TrySetException(error) }
            }) { completion.TrySetCanceled() }
        }
        return await completion.Task.ConfigureAwait(false)
    }

    /// Queues an async action on the application's UI thread and awaits its work or exception.
    /// @param action The async action to run on the UI thread.
    /// @param cancellationToken Cancels dispatch or the wait for its work.
    /// @returns A task that completes after the action's work finishes.
    public func InvokeAsync(action Func[Task], cancellationToken CancellationToken = default(CancellationToken)) Task {
        if action == nil { throw ArgumentNullException("action") }
        let close = shutdownToken()
        let work = TaskExtensions.Unwrap(InvokeAsync[Task](action, cancellationToken))
        return work.WaitAsync(cancellationToken).WaitAsync(close)
    }

    /// Queues an async function on the application's UI thread and awaits its result or exception.
    /// @typeparam T The result type.
    /// @param action The async function to run on the UI thread.
    /// @param cancellationToken Cancels dispatch or the wait for its work.
    /// @returns The result after the async function completes.
    public async func InvokeAsync[T any](action Func[Task[T]], cancellationToken CancellationToken = default(CancellationToken)) Task[T] {
        if action == nil { throw ArgumentNullException("action") }
        let close = shutdownToken()
        let work = await InvokeAsync[Task[T]](action, cancellationToken).ConfigureAwait(false)
        return await work.WaitAsync(cancellationToken).WaitAsync(close).ConfigureAwait(false)
    }

    /// Requests an orderly shutdown of the application event loop, closing open windows and tray icons.
    public func Quit() {
        Window.RequestApplicationQuit()
    }

    internal func DrainPostedActions() {
        var count int32
        lock dispatchGate {
            count = postedWork.Count
            if count == 0 {
                Interlocked.Exchange(&pendingPostedWork, 0)
                return
            }
        }
        let previousContext = SynchronizationContext.Current
        let installContext = previousContext == nil
        if installContext {
            SynchronizationContext.SetSynchronizationContext(ApplicationSynchronizationContext.Instance)
        }
        try {
            for _ in 0 ... count {
                var work Action
                lock dispatchGate {
                    if !postedWork.TryDequeue(out work) { return }
                }
                work()
            }
        } finally {
            if installContext {
                SynchronizationContext.SetSynchronizationContext(previousContext)
            }
            lock dispatchGate {
                Interlocked.Exchange(&pendingPostedWork, if postedWork.Count == 0 { 0 } else { 1 })
            }
        }
    }

    internal var OpenUriHost Func[Uri, CancellationToken, Task[bool]]?

    /// Opens an absolute URI or file URI with the operating system or browser default handler.
    /// Do not pass untrusted URIs. The system handler can launch executable content.
    /// @param uri The absolute URI to open.
    /// @param cancellationToken Cancels launch before the handler starts.
    /// @returns True when the system handler started, or false when unsupported or failed.
    public func OpenUriAsync(uri Uri, cancellationToken CancellationToken = default(CancellationToken)) Task[bool] {
        if uri == nil { throw ArgumentNullException("uri") }
        if !uri.IsAbsoluteUri { throw ArgumentException("URI must be absolute", "uri") }
        if cancellationToken.IsCancellationRequested { return Task.FromCanceled[bool](cancellationToken) }
        if let openHost = OpenUriHost { return openHost(uri, cancellationToken) }
        let completion = TaskCompletionSource[bool](TaskCreationOptions.RunContinuationsAsynchronously)
        Task.Run(() -> OpenDesktopUri(uri, cancellationToken, completion))
        return completion.Task
    }

    private func OpenDesktopUri(uri Uri, token CancellationToken, completion TaskCompletionSource[bool]) {
        try {
            token.ThrowIfCancellationRequested()
            if !OperatingSystem.IsWindows() && !OperatingSystem.IsMacOS() && !OperatingSystem.IsLinux() {
                completion.SetResult(false)
                return
            }
            let target = if uri.IsFile { uri.LocalPath } else { uri.AbsoluteUri }
            let start = if OperatingSystem.IsWindows() { ProcessStartInfo{ FileName: target, UseShellExecute: true } }
                else { ProcessStartInfo{ FileName: if OperatingSystem.IsMacOS() { "open" } else { "xdg-open" } } }
            if !OperatingSystem.IsWindows() { start.ArgumentList.Add(target) }
            token.ThrowIfCancellationRequested()
            using let process = Process.Start(start)
            completion.SetResult(process != nil || OperatingSystem.IsWindows())
        } catch (_ OperationCanceledException) {
            completion.SetCanceled(token)
        } catch (_ Win32Exception) {
            completion.SetResult(false)
        } catch (_ IOException) {
            completion.SetResult(false)
        } catch (_ InvalidOperationException) {
            completion.SetResult(false)
        } catch (_ PlatformNotSupportedException) {
            completion.SetResult(false)
        }
    }

    private let notificationGate object = Object()
    private var notificationOptions NotificationOptions = NotificationOptions()
    private var notificationService NotificationService?
    internal var NotificationHost Func[NotificationOptions, NotificationService?]?

    /// Reports whether the current platform supports operating-system notifications.
    public prop CanShowNotifications bool {
        get -> NotificationHost != nil || OperatingSystem.IsWindows() || OperatingSystem.IsMacOS() || OperatingSystem.IsLinux()
    }

    /// Configures platform-specific notification identity, channel, and icon options.
    /// @param options The notification platform options.
    public func ConfigureNotifications(options NotificationOptions) {
        if options == nil { throw ArgumentNullException("options") }
        var previous NotificationService?
        lock notificationGate {
            notificationOptions = NotificationOptions(options.ActivationScheme, options.ChannelId, options.ChannelName, options.SmallIconResource)
            previous = notificationService
            notificationService = nil
        }
        previous?.Dispose()
    }

    internal func ResetNotificationService() {
        var previous NotificationService?
        lock notificationGate {
            previous = notificationService
            notificationService = nil
        }
        previous?.Dispose()
    }

    private func ensureNotificationService() NotificationService? {
        lock notificationGate {
            if let existing = notificationService { return existing }
            let options = notificationOptions
            if let host = NotificationHost {
                let opened = host(options)
                notificationService = opened
                return opened
            }
            let opened = Notifications.Open(options)
            if opened.IsSuccess {
                if let service = opened.Service {
                    notificationService = service
                    return service
                }
            }
            return nil
        }
    }

    /// Requests operating-system notification permission when prompted by the platform, or checks current permission.
    /// @param cancellationToken Cancels waiting for the permission request.
    /// @returns True when notification permission is granted or permitted by the platform.
    public async func RequestNotificationPermissionAsync(cancellationToken CancellationToken = default(CancellationToken)) Task[bool] {
        cancellationToken.ThrowIfCancellationRequested()
        guard let service = ensureNotificationService() else { return false }
        let result = await service.RequestPermissionAsync().WaitAsync(cancellationToken).ConfigureAwait(false)
        return result.IsSuccess && result.Permission != NotificationPermission.Denied && result.Permission != NotificationPermission.Disabled
    }

    /// Submits or replaces an operating-system notification. Clicks are delivered through Application.Activated.
    /// @param notification The notification identity, text, and optional click payload.
    /// @param cancellationToken Cancels waiting for native submission.
    /// @returns True when the operating system accepted the notification.
    public async func ShowNotificationAsync(notification Notification, cancellationToken CancellationToken = default(CancellationToken)) Task[bool] {
        notification.Validate()
        cancellationToken.ThrowIfCancellationRequested()
        guard let service = ensureNotificationService() else { return false }
        let result = await service.ShowAsync(notification).WaitAsync(cancellationToken).ConfigureAwait(false)
        return result.IsSuccess
    }

    /// Requests removal of a previously submitted notification by its application identifier.
    /// @param id The notification identifier.
    /// @param cancellationToken Cancels waiting for native removal.
    /// @returns True when the operating system accepted removal.
    public async func RemoveNotificationAsync(id string, cancellationToken CancellationToken = default(CancellationToken)) Task[bool] {
        Notification.ValidateId(id)
        cancellationToken.ThrowIfCancellationRequested()
        guard let service = ensureNotificationService() else { return false }
        let result = await service.RemoveAsync(id).WaitAsync(cancellationToken).ConfigureAwait(false)
        return result.IsSuccess
    }

    /// Reports whether the current platform supports desktop system-tray icons.
    public prop CanOpenTrayIcon bool {
        get -> OperatingSystem.IsWindows() || OperatingSystem.IsMacOS() || OperatingSystem.IsLinux()
    }

    /// Opens a native system-tray icon on the UI thread without requiring an open Window.
    /// @param id The stable tray icon identifier.
    /// @param options The tray icon images, tooltip, and optional native menu.
    /// @returns An owned TrayIcon when registered or observing host availability, or nil when unsupported or failed.
    public func TryOpenTrayIcon(id string, options TrayOptions) TrayIcon? -> TrayIcon.Open(id, options)

    private const MaxPendingActivations int32 = 1024
    private let activationGate object = Object()
    private let pendingActivations Queue[ApplicationActivation] = Queue[ApplicationActivation](MaxPendingActivations)
    private var activationOwnerThreadId int32
    private var pendingActivationCount int32
    private var activationClosed bool
    private var activationDelivered bool
    private var deliveringActivation bool
    private var applicationActivated Action[ApplicationActivation]?
    internal prop CurrentActivationToken string? {
        get;
        set;
    }
    private var nativeActivationHeld bool

    internal func PrepareNativeApplicationActivation(out initial[]ApplicationActivation) WindowOperationResult {
        initial = Array.Empty[ApplicationActivation]()
        if OperatingSystem.IsBrowser() { return WindowOperationResult.Accepted }
        RequireActivationThread()
        if activationOwnerThreadId == 0 || activationClosed {
            return WindowOperationResult.Accepted
        }
        SdlRuntime.RequireMainThread("Application.AcquireSingleInstance")
        if !nativeActivationHeld {
            try {
                SdlRuntime.Acquire()
            } catch (_ InvalidOperationException) {
                return WindowOperationResult.Failed
            }
            nativeActivationHeld = true
        }
        SdlRuntime.PollEvents()
        lock activationGate {
            var count int32 = 0
            for value in pendingActivations {
                if value.IsInitial && value.Kind != ApplicationActivationKind.Launch {
                    count++
                }
            }
            if count == 0 {
                return WindowOperationResult.Accepted
            }
            initial = [count]ApplicationActivation
            count = 0
            for value in pendingActivations {
                if value.IsInitial && value.Kind != ApplicationActivationKind.Launch {
                    initial[count] = value
                    count++
                }
            }
        }
        return WindowOperationResult.Accepted
    }

    private func ReleaseNativeApplicationActivation() {
        if OperatingSystem.IsBrowser() || !nativeActivationHeld {
            return
        }
        nativeActivationHeld = false
        SdlRuntime.Release()
    }

    /// Occurs once per application activation on the process UI thread, not once per open window.
    /// Subscribe before <see cref="AcquireSingleInstance"/> or <see cref="Run"/>. Handlers own validation and window selection.
    /// The queue retains 1024 requests, with 4096 arguments or documents per request.
    /// Text is limited to 64 KiB per UTF-8 string and 1 MiB per request.
    /// Native requests outside these limits, or received before initialization or after close, are dropped.
    public event Activated Action[ApplicationActivation] {
        add {
            RequireActivationThread()
            applicationActivated += value
            Window.WakeForApplicationActivations()
        }
        remove {
            RequireActivationThread()
            applicationActivated -= value
        }
    }

    /// Occurs on the window's UI thread outside the failing frame. A shared renderer failure
    /// is reported once for all affected windows. Windows that switched in place do not need to be replaced.
    /// Handlers may open replacements. With automatic software fallback, windows that cannot
    /// switch close normally and remaining windows continue to run. Otherwise the failure
    /// propagates if an affected window still needs to be closed.
    public event GraphicsUnavailable Action[GraphicsUnavailableEventArgs]

    internal func NotifyGraphicsUnavailable(args GraphicsUnavailableEventArgs) {
        GraphicsUnavailable?.Invoke(args)
    }

    internal func InitializeActivation(initial ApplicationActivation) WindowOperationResult {
        if initial == nil {
            throw ArgumentNullException("initial")
        }
        RequireActivationThread()
        if !initial.TrySnapshot(out var owned) {
            return WindowOperationResult.Failed
        }
        lock activationGate {
            if activationOwnerThreadId != 0 && !activationClosed {
                throw InvalidOperationException("Application activation is already initialized")
            }
            activationOwnerThreadId = Environment.CurrentManagedThreadId
            activationClosed = false
            activationDelivered = false
            pendingActivations.Enqueue(owned!!)
            Volatile.Write(ref pendingActivationCount, pendingActivations.Count)
        }
        Window.WakeForApplicationActivations()
        return WindowOperationResult.Accepted
    }

    internal func PostActivation(value ApplicationActivation) ActivationPostStatus {
        if value == nil {
            throw ArgumentNullException("value")
        }
        lock activationGate {
            let status = ActivationQueueStatus()
            if status != ActivationPostStatus.Accepted {
                return status
            }
        }
        if !value.TrySnapshot(out var owned) {
            return ActivationPostStatus.TooLarge
        }
        lock activationGate {
            let status = ActivationQueueStatus()
            if status != ActivationPostStatus.Accepted {
                return status
            }
            if !activationDelivered && value.IsInitial && pendingActivations.Count == 1
            && pendingActivations.Peek().Kind == ApplicationActivationKind.Launch {
                pendingActivations.Dequeue()
            }
            pendingActivations.Enqueue(owned!!)
            Volatile.Write(ref pendingActivationCount, pendingActivations.Count)
        }
        Window.WakeForApplicationActivations()
        return ActivationPostStatus.Accepted
    }

    private func ActivationQueueStatus() ActivationPostStatus {
        if activationOwnerThreadId == 0 {
            return ActivationPostStatus.NotInitialized
        }
        if activationClosed {
            return ActivationPostStatus.Closed
        }
        return if pendingActivations.Count >= MaxPendingActivations {
            ActivationPostStatus.QueueFull
        } else {
            ActivationPostStatus.Accepted
        }
    }

    private func RequireActivationThread() {
        let owner = Volatile.Read(in activationOwnerThreadId)
        if owner != 0 && owner != Environment.CurrentManagedThreadId {
            throw InvalidOperationException("Application activation belongs to the process UI thread")
        }
    }

    internal func EnsureActivation(initial ApplicationActivation? = nil) {
        RequireActivationThread()
        if activationOwnerThreadId == 0 || activationClosed {
            let startup = initial ?? ActivationArguments.Read(
                Environment.GetCommandLineArgs()[1 ..],
                Environment.CurrentDirectory
            )
                .Activation
            if startup == nil {
                throw ArgumentException("Invalid application activation arguments")
            }
            InitializeActivation(startup)
        }
    }

    internal prop HasPendingActivation bool {
        get -> applicationActivated != nil && Volatile.Read(in pendingActivationCount) != 0
    }

    internal prop IsInitialActivation bool {
        get -> activationOwnerThreadId != 0 && !activationClosed && !activationDelivered
    }

    internal func DrainActivations() {
        if !HasPendingActivation || deliveringActivation {
            return
        }
        RequireActivationThread()
        var count int32
        lock activationGate {
            count = pendingActivations.Count
        }
        deliveringActivation = true
        try {
            for i in 0 ... count {
                var value ApplicationActivation
                lock activationGate {
                    if pendingActivations.Count == 0 {
                        return
                    }
                    value = pendingActivations.Dequeue()
                    activationDelivered = true
                    Volatile.Write(ref pendingActivationCount, pendingActivations.Count)
                }
                CurrentActivationToken = value.NativeActivationToken
                try {
                    applicationActivated?.Invoke(value)
                } finally {
                    CurrentActivationToken = nil
                }
            }
        } finally {
            deliveringActivation = false
        }
    }

    internal func CloseActivations() {
        lock activationGate {
            activationClosed = true
            pendingActivations.Clear()
            Volatile.Write(ref pendingActivationCount, 0)
        }
        ReleaseNativeApplicationActivation()
    }

    internal func ResetActivationsForTest() {
        lock activationGate {
            Volatile.Write(ref activationOwnerThreadId, 0)
            activationClosed = false
            activationDelivered = false
            pendingActivations.Clear()
            Volatile.Write(ref pendingActivationCount, 0)
        }
        ReleaseNativeApplicationActivation()
    }
}

internal sealed class ApplicationSynchronizationContext : SynchronizationContext {
    shared {
        internal let Instance ApplicationSynchronizationContext = ApplicationSynchronizationContext()
    }

    private init() { }

    public override func CreateCopy() SynchronizationContext -> Instance

    public override func Post(d SendOrPostCallback, state object?) {
        ArgumentNullException.ThrowIfNull(d)
        let _ = Application.Post(() -> d(state))
    }
}
