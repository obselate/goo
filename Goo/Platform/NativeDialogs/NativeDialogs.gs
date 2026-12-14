package Goo

import System
import System.Collections.Generic
import System.Threading
import System.Threading.Tasks

/// Selects the native message severity.
public enum MessageBoxIcon { Information; Warning; Error }

/// Distinguishes selection, dismissal, platform limits, owner conflicts and native failure.
public enum MessageBoxStatus { Success; Cancelled; Unsupported; Busy; OwnerClosed; Failed }

/// Describes one native message-box button.
public struct MessageBoxButton : IEquatable[MessageBoxButton] {
    private var id int32
    private var text string?
    private var isDefault bool
    private var isCancel bool

    /// Gets the unique nonnegative application identifier.
    public prop Id int32 { get -> id init -> id = value }
    /// Gets the native button label.
    public prop Text string { get -> text ?? "" init -> text = value }
    /// Gets whether Return selects this button on desktop.
    public prop Default bool { get -> isDefault init -> isDefault = value }
    /// Gets whether Escape selects this button on desktop. Selection is still Success.
    public prop Cancel bool { get -> isCancel init -> isCancel = value }

    /// Creates a native message-box button.
    public init(id int32, text string, isDefault bool = false, isCancel bool = false) {
        this.id = id
        this.text = text
        this.isDefault = isDefault
        this.isCancel = isCancel
    }

    /// Reports whether this button equals another.
    public func Equals(other MessageBoxButton) bool ->
        id == other.id && String.Equals(Text, other.Text, StringComparison.Ordinal)
            && isDefault == other.isDefault && isCancel == other.isCancel

    /// Reports whether this button equals another object.
    public override func Equals(obj object?) bool -> if obj is MessageBoxButton other { Equals(other) } else { false }

    /// Returns a hash code consistent with value equality.
    public override func GetHashCode() int32 -> HashCode.Combine(id, Text, isDefault, isCancel)
}

/// Reports whether two message-box buttons are equal.
public func (left MessageBoxButton) operator == (right MessageBoxButton) bool -> left.Equals(right)

/// Reports whether two message-box buttons differ.
public func (left MessageBoxButton) operator != (right MessageBoxButton) bool -> !left.Equals(right)

/// Supplies native message-box content, copied when accepted.
public class MessageBoxOptions {
    /// Gets the native title.
    public prop Title string { get; init; }
    /// Gets the plain-text message.
    public prop Message string { get; init; }
    /// Gets the native severity.
    public prop Icon MessageBoxIcon { get; init; }
    /// Gets one to eight buttons with unique nonnegative identifiers.
    public prop Buttons IReadOnlyList[MessageBoxButton] { get; init; }

    /// Creates options with empty content and no buttons.
    public init() {
        Title = ""
        Message = ""
        Buttons = Array.Empty[MessageBoxButton]()
    }

    /// Creates options with explicit title, message, icon, and buttons.
    public init(title string, message string, icon MessageBoxIcon = MessageBoxIcon.Information,
        buttons IReadOnlyList[MessageBoxButton]? = nil) {
        Title = title ?? ""
        Message = message ?? ""
        Icon = icon
        Buttons = buttons ?? Array.Empty[MessageBoxButton]()
    }
}

/// Contains a native message-box outcome.
public data struct MessageBoxResult {
    private let status MessageBoxStatus
    private let buttonId int32
    private let error string?

    /// Gets the explicit outcome.
    public prop Status MessageBoxStatus { get -> status }
    /// Gets whether the message box succeeded.
    public prop IsSuccess bool { get -> status == MessageBoxStatus.Success }
    /// Gets the selected application button identifier, or -1 when no application button was selected.
    public prop ButtonId int32 { get -> buttonId }
    /// Gets copied failure detail, or an empty string.
    public prop Error string { get -> error ?? "" }

    internal init(status MessageBoxStatus, buttonId int32 = -1, error string = "") {
        this.status = status
        this.buttonId = buttonId
        this.error = error
    }
}

/// Shows owned native message boxes on a Window.
public partial class Window {
    /// Queues an owned native message box from this open window's UI thread.
    public func ShowMessageBoxAsync(options MessageBoxOptions,
        cancellationToken CancellationToken = default(CancellationToken)) Task[MessageBoxResult] ->
        NativeDialogs.ShowMessageBoxAsync(this, options, cancellationToken)
}

/// Shows owned native dialogs without a managed fallback.
public shared class NativeDialogs {
        /// Shows a synchronous ownerless platform error box before or after window use.
        /// Call on the main thread. Blocks the calling thread. Do not call while Goo windows are open.
        /// Linux and Android return Unsupported. Write the message to standard error when unsupported.
        /// @param title The native title.
        /// @param message The plain-text error message.
        /// @returns Success, Unsupported when no simple message box exists, or Failed with native Error detail. ButtonId is -1.
        public func ShowError(title string, message string) MessageBoxResult {
            ValidateText(title, "title")
            ValidateText(message, "message")
            if !OperatingSystem.IsWindows() && !OperatingSystem.IsMacOS() {
                return MessageBoxResult(MessageBoxStatus.Unsupported)
            }
            try {
                SdlRuntime.EnsureLibrary()
                return if SDL.ShowSimpleMessageBox(uint32(SDLMessageBoxFlags.Error), title, message, SDLWindowPtr.Null) {
                    MessageBoxResult(MessageBoxStatus.Success)
                } else { MessageBoxResult(MessageBoxStatus.Failed, error: SDL.GetErrorS() ?? "SDL error box failed") }
            } catch (error DllNotFoundException) { return MessageBoxResult(MessageBoxStatus.Unsupported, error: error.Message) }
            catch (error EntryPointNotFoundException) { return MessageBoxResult(MessageBoxStatus.Unsupported, error: error.Message) }
            catch (error TypeInitializationException) when (error.InnerException is DllNotFoundException || error.InnerException is EntryPointNotFoundException) {
                return MessageBoxResult(MessageBoxStatus.Unsupported, error: error.InnerException!!.Message)
            }
        }

        /// Queues an owned native message box from the open owner's UI thread.
        public func ShowMessageBoxAsync(owner Window, options MessageBoxOptions,
            cancellationToken CancellationToken = default(CancellationToken)) Task[MessageBoxResult] {
            if owner == nil { throw ArgumentNullException("owner") }
            owner.RequireNativeServiceThread()
            if !owner.IsOpen { throw InvalidOperationException("A message box requires an open owner") }
            let snapshot = Copy(options)
            if cancellationToken.IsCancellationRequested {
                return Task.FromResult(MessageBoxResult(MessageBoxStatus.Cancelled))
            }
            if OperatingSystem.IsLinux() || (!OperatingSystem.IsWindows() && !OperatingSystem.IsMacOS() && !OperatingSystem.IsAndroid()) {
                return Task.FromResult(MessageBoxResult(MessageBoxStatus.Unsupported))
            }
            if OperatingSystem.IsAndroid() && (snapshot.Buttons.Count > 3 || HasDefaults(snapshot)) {
                return Task.FromResult(MessageBoxResult(MessageBoxStatus.Unsupported))
            }
            var status NativeModalStatus
            guard let lease = owner.BeginNativeModal(&status) else {
                return Task.FromResult(MessageBoxResult(if status == NativeModalStatus.Busy { MessageBoxStatus.Busy } else { MessageBoxStatus.OwnerClosed }))
            }
            let request = MessageBoxRequest(owner, lease, snapshot)
            request.Post()
            if cancellationToken.CanBeCanceled {
                let reg = cancellationToken.Register(() -> { owner.Post(() -> { request.Cancel() }) })
                let _ = request.Task.ContinueWith((_ Task) -> { reg.Dispose() }, TaskScheduler.Default)
            }
            return request.Task
        }

        private func HasDefaults(options MessageBoxOptions) bool {
            for button in options.Buttons {
                if button.Default || button.Cancel { return true }
            }
            return false
        }

        private func Copy(options MessageBoxOptions) MessageBoxOptions {
            if options == nil { throw ArgumentNullException("options") }
            if options.Icon < MessageBoxIcon.Information || options.Icon > MessageBoxIcon.Error { throw ArgumentOutOfRangeException("Icon") }
            ValidateText(options.Title, "Title")
            ValidateText(options.Message, "Message")
            if options.Buttons == nil || options.Buttons.Count < 1 || options.Buttons.Count > 8 {
                throw ArgumentException("Message boxes require one to eight buttons", "options")
            }
            let buttons = [options.Buttons.Count]MessageBoxButton
            let ids = HashSet[int32]()
            var defaults = 0
            var cancels = 0
            for i in 0 ... buttons.Length {
                let button = options.Buttons[i]
                if button.Id < 0 || !ids.Add(button.Id) { throw ArgumentException("Buttons require unique nonnegative identifiers", "options") }
                ValidateText(button.Text, "Button.Text")
                if button.Default { defaults++ }
                if button.Cancel { cancels++ }
                buttons[i] = MessageBoxButton{ Id: button.Id, Text: button.Text, Default: button.Default, Cancel: button.Cancel }
            }
            if defaults > 1 || cancels > 1 { throw ArgumentException("Only one Return and one Escape default are allowed", "options") }
            return MessageBoxOptions{ Title: options.Title, Message: options.Message, Icon: options.Icon, Buttons: Array.AsReadOnly[MessageBoxButton](buttons) }
        }

        private func ValidateText(text string, name string) {
            if text == nil || text.IndexOf('\0') >= 0 { throw ArgumentException("Native text must be non-null and contain no NUL", name) }
        }
}
