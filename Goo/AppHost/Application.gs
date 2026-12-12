package Goo

import System
import System.Collections.Generic
import System.Reflection
import System.Threading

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
    /// Keep the returned primary lease until shutdown. Forwarded confirms queue ownership only.
    /// @param timeoutMs The positive connection and acknowledgement deadline in milliseconds.
    /// @returns A primary lease or the explicit forwarding or failure result.
    public func AcquireSingleInstance(timeoutMs float64 = 3000.0) SingleInstanceResult {
        let commandLine = Environment.GetCommandLineArgs()
        let arguments = if commandLine.Length <= 1 { Array.Empty[string]() } else { commandLine[1..] }
        return AcquireSingleInstance(arguments, nil, timeoutMs)
    }

    /// Initializes activation and elects a primary instance before the first window opens.
    /// Keep the returned primary lease until shutdown. Forwarded confirms queue ownership only.
    /// @param arguments The startup arguments, without the executable name.
    /// @param timeoutMs The positive connection and acknowledgement deadline in milliseconds.
    /// @returns A primary lease or the explicit forwarding or failure result.
    public func AcquireSingleInstance(arguments[]string, timeoutMs float64 = 3000.0) SingleInstanceResult ->
        AcquireSingleInstance(arguments, nil, timeoutMs)

    /// Elects a primary instance within the given scope without changing the native application identity.
    /// @param arguments The startup arguments, without the executable name.
    /// @param instanceScope A non-empty election scope, or nil for the default election.
    /// @param timeoutMs The positive connection and acknowledgement deadline in milliseconds.
    /// @returns A primary lease or the explicit forwarding or failure result.
    public func AcquireSingleInstance(arguments[]string, instanceScope string?,
        timeoutMs float64 = 3000.0) SingleInstanceResult {
        if !Double.IsFinite(timeoutMs) || timeoutMs <= 0.0 || timeoutMs > float64(Int32.MaxValue) {
            throw ArgumentOutOfRangeException("timeoutMs")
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
            return SingleInstanceResult(SingleInstanceStatus.Rejected, error: parsed.Error)
        }
        let initial = parsed.Activation
        EnsureActivation(initial)
        return InstancePipe.AcquireAsync(identifier, initial, int32(Math.Ceiling(timeoutMs)), instanceScope)
            .GetAwaiter().GetResult()
    }

    /// Opens a window with the given root cell and optional title, then runs the UI event loop until all Goo windows close.
    /// @param root The root cell to mount.
    /// @param title The optional window title.
    public func Run(root Cell, title string = "") {
        if root == nil { throw ArgumentNullException("root") }
        let window = Window{ Title: title ?? "", Root: root }
        Run(window)
    }

    /// Opens the window and runs the UI event loop until all Goo windows close.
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

    /// Copies and queues a request from any thread for the process-wide activation event.
    /// Accepted confirms queue ownership, not handler completion, document access, or focus.
    /// Requests allow 4096 arguments and documents each, 64 KiB per UTF-8 string and 1 MiB total text.
    /// @param value The owned request data to copy. Relative URIs and null values are invalid arguments.
    /// @returns Accepted, NotInitialized, Closed, QueueFull at 1024 pending requests, or TooLarge.
    public func PostActivation(value ApplicationActivation) ActivationPostStatus {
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
