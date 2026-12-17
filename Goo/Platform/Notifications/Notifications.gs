package Goo

import System
import System.Text
import System.Threading.Tasks

/// Reports the operating system's notification permission or setting.
internal enum NotificationPermission {
    /// The user has not made a permission choice.
    NotDetermined;
    /// The operating system allows notification submission. Banner presentation is not guaranteed.
    Granted;
    /// The user denied notification permission.
    Denied;
    /// Application, channel or system settings disable notifications.
    Disabled;
    /// The platform cannot report a reliable permission state.
    Unknown;
    /// The platform does not support this notification service.
    Unsupported;
}

/// Reports submission or current native notification state, not whether the user read it.
internal enum NotificationDelivery {
    /// The platform cannot report the notification's current presence.
    Unknown;
    /// The native service accepted submission. It may suppress or defer presentation.
    Accepted;
    /// A native query found the notification in the current notification center.
    PresentInCenter;
    /// The native service accepted removal or reported that the notification closed.
    Removed;
    /// The native service rejected submission or reported a delivery failure.
    Failed;
}

/// Reports the configured default-click route, not a guarantee that the user will activate it.
internal enum NotificationActivationSupport {
    /// No supported activation route is available.
    None;
    /// The click can reach the running process only.
    WarmOnly;
    /// The click can reach a running process or start the installed application.
    WarmAndCold;
}

/// Reports a notification operation without throwing for expected platform failures.
internal enum NotificationStatus {
    /// The query or configuration operation succeeded.
    Success;
    /// The native service accepted the request.
    Accepted;
    /// The application must request permission before it can submit.
    PermissionRequired;
    /// The user denied permission.
    Denied;
    /// Native application, channel or system settings disable submission.
    Disabled;
    /// The required installed application identity or activation registration is missing.
    MissingIdentity;
    /// The platform or requested native operation is not supported.
    Unsupported;
    /// The native operation failed.
    Failed;
}

/// Configures the platform's notification identity and channel without requesting permission.
public class NotificationOptions {
    private var activationScheme string = ""
    private var channelId string = ""
    private var channelName string = ""
    private var smallIconResource string = ""

    /// Gets the installer-registered private Windows protocol used with --goo-notification.
    public prop ActivationScheme string { get -> activationScheme; init -> activationScheme = value ?? "" }

    /// Gets the stable Android notification channel ID. Other platforms ignore this value.
    public prop ChannelId string { get -> channelId; init -> channelId = value ?? "" }

    /// Gets the user-visible Android channel name. Other platforms ignore this value.
    public prop ChannelName string { get -> channelName; init -> channelName = value ?? "" }

    /// Gets an Android drawable resource name for the required small icon. Other platforms ignore it.
    public prop SmallIconResource string { get -> smallIconResource; init -> smallIconResource = value ?? "" }

    /// Creates empty options. Set the fields required by the target platform.
    public init() { }

    /// Creates notification options with explicit platform values.
    public init(activationScheme string = "", channelId string = "", channelName string = "", smallIconResource string = "") {
        ActivationScheme = activationScheme
        ChannelId = channelId
        ChannelName = channelName
        SmallIconResource = smallIconResource
    }
}

/// Describes plain notification text and opaque application data for its default click.
public struct Notification : IEquatable[Notification] {
    private var id string?
    private var title string?
    private var body string?
    private var payload string?
    private var silent bool

    /// Gets the stable replacement identity, containing 1 to 64 UTF-16 units and no NUL.
    public prop Id string { get -> id ?? "" init -> id = value }

    /// Gets the plain title. The operating system controls wrapping and truncation.
    public prop Title string { get -> title ?? "" init -> title = value }

    /// Gets the plain body. The operating system controls wrapping and truncation.
    public prop Body string { get -> body ?? "" init -> body = value }

    /// Gets opaque data delivered through ApplicationActivation.Payload after a default click.
    public prop Payload string { get -> payload ?? "" init -> payload = value }

    /// Requests a notification without sound. Defaults to false. On Linux, the notification server must support the hint.
    public prop Silent bool { get -> silent init -> silent = value }

    /// Creates a notification message.
    public init(id string, title string = "", body string = "", payload string = "", silent bool = false) {
        this.id = id
        this.title = title
        this.body = body
        this.payload = payload
        this.silent = silent
    }

    /// Reports whether this notification equals another.
    public func Equals(other Notification) bool ->
        String.Equals(Id, other.Id, StringComparison.Ordinal)
            && String.Equals(Title, other.Title, StringComparison.Ordinal)
            && String.Equals(Body, other.Body, StringComparison.Ordinal)
            && String.Equals(Payload, other.Payload, StringComparison.Ordinal)
            && silent == other.silent

    /// Reports whether this notification equals another object.
    public override func Equals(obj object?) bool -> if obj is Notification other { Equals(other) } else { false }

    /// Returns a hash code consistent with value equality.
    public override func GetHashCode() int32 -> HashCode.Combine(Id, Title, Body, Payload, silent)

    internal func Validate() {
        ValidateId(Id)
        ValidateText(Title, "Title")
        ValidateText(Body, "Body")
        ValidateText(Payload, "Payload")
    }

    shared {
        private const MaxIdUnits int32 = 64
        private const MaxTextBytes int32 = 65536

        internal func ValidateId(value string) {
            ArgumentNullException.ThrowIfNull(value)
            if value.Length == 0 || value.Length > MaxIdUnits || value.Contains(char(0)) {
                throw ArgumentException("Notification Id must contain 1 to 64 UTF-16 units and no NUL", "value")
            }
        }

        private func ValidateText(value string, name string) {
            ArgumentNullException.ThrowIfNull(value)
            if value.Contains(char(0)) || value.Length > MaxTextBytes || Encoding.UTF8.GetByteCount(value) > MaxTextBytes {
                throw ArgumentException("Notification text must fit 64 KiB of UTF-8 and contain no NUL", name)
            }
        }
    }
}

/// Reports whether two notifications are equal.
public func (left Notification) operator == (right Notification) bool -> left.Equals(right)

/// Reports whether two notifications differ.
public func (left Notification) operator != (right Notification) bool -> !left.Equals(right)

/// Reports native permission, delivery and activation support for one operation.
internal data struct NotificationResult {
    private let status NotificationStatus
    private let permission NotificationPermission
    private let delivery NotificationDelivery
    private let activationSupport NotificationActivationSupport
    private let id string?
    private let error string?

    /// Gets the operation status.
    public prop Status NotificationStatus { get -> status }

    /// Gets whether the operation succeeded or was accepted.
    public prop IsSuccess bool { get -> status == NotificationStatus.Success || status == NotificationStatus.Accepted }

    /// Gets the current permission or Unknown when the OS cannot report it.
    public prop Permission NotificationPermission { get -> permission }

    /// Gets submission or native presence state. Accepted does not mean displayed.
    public prop Delivery NotificationDelivery { get -> delivery }

    /// Gets the configured default-click route.
    public prop ActivationSupport NotificationActivationSupport { get -> activationSupport }

    /// Gets the original application notification ID, or an empty string for permission queries.
    public prop Id string { get -> id ?? "" }

    /// Gets bounded native failure detail, or an empty string.
    public prop Error string { get -> error ?? "" }

    internal init(status NotificationStatus, permission NotificationPermission = NotificationPermission.Unknown,
        delivery NotificationDelivery = NotificationDelivery.Unknown,
        activationSupport NotificationActivationSupport = NotificationActivationSupport.None,
        id string = "", error string = "") {
        this.status = status
        this.permission = permission
        this.delivery = delivery
        this.activationSupport = activationSupport
        this.id = id
        this.error = if error.Length > 512 { error.Substring(0, 512) } else { error }
    }
}

/// Owns a native notification service. Clicks use Application.Activated with Kind Notification.
internal interface NotificationService : IDisposable {
    func GetPermissionAsync() Task[NotificationResult];
    func RequestPermissionAsync() Task[NotificationResult];
    func ShowAsync(message Notification) Task[NotificationResult];
    func GetStatusAsync(id string) Task[NotificationResult];
    func RemoveAsync(id string) Task[NotificationResult];
}

internal data struct NotificationServiceResult {
    private let status NotificationStatus
    private let service NotificationService?
    private let error string?

    /// Gets service creation status.
    public prop Status NotificationStatus { get -> status }

    /// Gets whether the notification service opened successfully.
    public prop IsSuccess bool { get -> status == NotificationStatus.Success }

    /// Gets the owned native service on Success, otherwise nil.
    public prop Service NotificationService? { get -> service }

    /// Gets bounded native failure detail, or an empty string.
    public prop Error string { get -> error ?? "" }

    internal init(status NotificationStatus, service NotificationService? = nil, error string = "") {
        this.status = status
        this.service = service
        this.error = if error.Length > 512 { error.Substring(0, 512) } else { error }
    }
}

/// Opens optional desktop notifications without changing application lifetime or requesting permission.
internal shared class Notifications {
        internal func Open(options NotificationOptions) NotificationServiceResult {
            ArgumentNullException.ThrowIfNull(options)
            if OperatingSystem.IsAndroid() || (!OperatingSystem.IsWindows() && !OperatingSystem.IsMacOS()
                && !OperatingSystem.IsLinux()) { return NotificationServiceResult(NotificationStatus.Unsupported) }
            let identifier = Application.Identifier
            if string.IsNullOrEmpty(identifier) {
                return NotificationServiceResult(NotificationStatus.MissingIdentity,
                    error: "Call Application.Configure with the installed application identifier first")
            }
            try {
                if OperatingSystem.IsWindows() { return WindowsNotificationService.Open(identifier, options) }
                if OperatingSystem.IsMacOS() { return MacNotificationService.Open(identifier, options) }
                return LinuxNotificationService.Open(identifier, options)
            } catch (error DllNotFoundException) {
                return NotificationServiceResult(NotificationStatus.Unsupported, error: error.Message)
            } catch (error EntryPointNotFoundException) {
                return NotificationServiceResult(NotificationStatus.Unsupported, error: error.Message)
            }
        }
}
