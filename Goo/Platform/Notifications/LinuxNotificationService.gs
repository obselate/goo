package Goo

import System
import System.Collections.Generic
import System.Threading
import System.Threading.Tasks

internal class LinuxNotificationEntry {
    internal let Message NotificationMessage
    internal let NativeId uint32
    internal var Token string?
    internal var Error string = ""

    internal init(message NotificationMessage, nativeId uint32) {
        Message = message
        NativeId = nativeId
    }
}

internal class LinuxNotificationService : NotificationService {
    private let connection DBusClient
    private let identifier string
    private let gate object = Object()
    private let requests SemaphoreSlim = SemaphoreSlim(1, 1)
    private let entries Dictionary[string, LinuxNotificationEntry] = Dictionary[string, LinuxNotificationEntry](StringComparer.Ordinal)
    private let nativeEntries Dictionary[uint32, LinuxNotificationEntry] = Dictionary[uint32, LinuxNotificationEntry]()
    private let observers List[IDisposable] = List[IDisposable]()
    private var watcher DBusNameOwnerWatcher?
    private var destination string = Service
    private var actions bool
    private var markup bool
    private var disposed bool

    private init(identifier string, address string) {
        this.identifier = identifier
        connection = DBusClient(address)
    }

    private async func StartAsync() Task {
        await connection.ConnectAsync().ConfigureAwait(false)
        let capabilities = await GetCapabilitiesAsync().ConfigureAwait(false)
        actions = Array.IndexOf(capabilities, "actions") >= 0
        markup = Array.IndexOf(capabilities, "body-markup") >= 0
        let owner = await connection.WatchNameOwnerAsync(Service).ConfigureAwait(false)
        watcher = owner
        destination = owner.GetCurrentOwner() ?? throw InvalidOperationException("The notification service has no owner")
        observers.Add(await connection.AddMatchAsync(Rule("ActionInvoked"), OnAction).ConfigureAwait(false))
        observers.Add(await connection.AddMatchAsync(Rule("ActivationToken"), OnToken).ConfigureAwait(false))
        observers.Add(await connection.AddMatchAsync(Rule("NotificationClosed"), OnClosed).ConfigureAwait(false))
    }

    private func Rule(member string) DBusMatchRule -> DBusMatchRule {
        Sender: destination, Path: Path, Interface: Service, Member: member,
    }

    private async func GetCapabilitiesAsync() Task[[]string] {
        let reply = await connection.CallAsync(destination, Path, Service, "GetCapabilities").ConfigureAwait(false)
        return reply.GetBodyReader().ReadArrayOfString()
    }

    private async func NotifyAsync(message NotificationMessage, previous uint32) Task[uint32] {
        let writer = DBusWriter()
        writer.WriteString(identifier)
        writer.WriteUInt32(previous)
        writer.WriteString("")
        writer.WriteString(message.Title)
        writer.WriteString(if markup { message.Body.Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;") }
            else { message.Body })
        writer.WriteStringArray(if actions { []string{"default", "Open"} } else { Array.Empty[string]() })
        let hints = writer.WriteDictionaryStart()
        writer.WriteDictEntryStart()
        writer.WriteString("desktop-entry")
        writer.WriteVariantString(identifier)
        if message.Silent {
            writer.WriteDictEntryStart()
            writer.WriteString("suppress-sound")
            writer.WriteVariantBool(true)
        }
        writer.WriteDictionaryEnd(hints)
        writer.WriteInt32(-1)
        let reply = await connection.CallAsync(destination, Path, Service, "Notify", "susssasa{sv}i",
            writer.ToArray()).ConfigureAwait(false)
        return reply.GetBodyReader().ReadUInt32()
    }

    private async func CloseAsync(id uint32) Task {
        let writer = DBusWriter(16)
        writer.WriteUInt32(id)
        await connection.CallAsync(destination, Path, Service, "CloseNotification", "u",
            writer.ToArray()).ConfigureAwait(false)
    }

    private func Result(status NotificationStatus = NotificationStatus.Success,
        delivery NotificationDelivery = NotificationDelivery.Unknown, id string = "", error string = "") NotificationResult ->
        NotificationResult(status, NotificationPermission.Unknown, delivery,
            if actions { NotificationActivationSupport.WarmOnly } else { NotificationActivationSupport.None }, id, error)

    private func RequireOpen() {
        lock gate {
            if disposed { throw ObjectDisposedException("NotificationService") }
        }
    }

    public func GetPermissionAsync() Task[NotificationResult] {
        RequireOpen()
        return Task.FromResult(Result())
    }

    public func RequestPermissionAsync() Task[NotificationResult] -> GetPermissionAsync()

    public async func ShowAsync(message NotificationMessage) Task[NotificationResult] {
        ArgumentNullException.ThrowIfNull(message)
        message.Validate()
        RequireOpen()
        await requests.WaitAsync().ConfigureAwait(false)
        try {
            RequireOpen()
            var previous uint32 = 0
            lock gate {
                if entries.TryGetValue(message.Id, out let entry) { previous = entry.NativeId }
            }
            let id = await NotifyAsync(message, previous).ConfigureAwait(false)
            if id == 0 { return Result(NotificationStatus.Failed, error: "The notification service returned an invalid ID") }
            lock gate {
                if disposed { throw ObjectDisposedException("NotificationService") }
                if entries.TryGetValue(message.Id, out let old) { nativeEntries.Remove(old.NativeId) }
                let entry = LinuxNotificationEntry(message, id)
                entries[message.Id] = entry
                nativeEntries[id] = entry
            }
            return Result(NotificationStatus.Accepted, NotificationDelivery.Accepted, message.Id)
        } catch (error DBusException) {
            return Result(NotificationStatus.Failed, NotificationDelivery.Failed, message.Id, error.Message)
        } finally {
            requests.Release()
        }
    }

    public func GetStatusAsync(id string) Task[NotificationResult] {
        NotificationMessage.ValidateId(id)
        RequireOpen()
        lock gate {
            if watcher!!.GetOwnerChangedCancellationToken(destination).IsCancellationRequested {
                return Task.FromResult(Result(NotificationStatus.Failed, id: id,
                    error: "The notification service owner changed. Reopen the service"))
            }
            if entries.TryGetValue(id, out let entry) && entry.Error.Length != 0 {
                return Task.FromResult(Result(NotificationStatus.Failed, id: id, error: entry.Error))
            }
        }
        return Task.FromResult(Result(id: id))
    }

    public async func RemoveAsync(id string) Task[NotificationResult] {
        NotificationMessage.ValidateId(id)
        RequireOpen()
        await requests.WaitAsync().ConfigureAwait(false)
        try {
            RequireOpen()
            var nativeId uint32 = 0
            lock gate {
                if entries.TryGetValue(id, out let entry) { nativeId = entry.NativeId }
            }
            if nativeId == 0 { return Result(id: id) }
            await CloseAsync(nativeId).ConfigureAwait(false)
            Forget(nativeId)
            return Result(NotificationStatus.Accepted, NotificationDelivery.Removed, id)
        } catch (error DBusException) {
            return Result(NotificationStatus.Failed, id: id, error: error.Message)
        } finally {
            requests.Release()
        }
    }

    private func OnToken(message DBusMessage) {
        var id uint32 = 0
        var text = ""
        try {
            let reader = message.GetBodyReader()
            id = reader.ReadUInt32()
            text = reader.ReadString()
        } catch (_ DBusMessageException) { return }
        if text.Length > ApplicationActivation.MaxNativeTokenBytes { return }
        lock gate {
            if !disposed && nativeEntries.TryGetValue(id, out let entry) { entry.Token = text }
        }
    }

    private func OnAction(message DBusMessage) {
        var id uint32 = 0
        var text = ""
        try {
            let reader = message.GetBodyReader()
            id = reader.ReadUInt32()
            text = reader.ReadString()
        } catch (_ DBusMessageException) { return }
        if text != "default" { return }
        lock gate {
            if disposed || !nativeEntries.TryGetValue(id, out let entry) { return }
            let posted = Application.PostActivation(ApplicationActivation {
                Kind: ApplicationActivationKind.Notification, NotificationId: entry.Message.Id,
                Payload: entry.Message.Payload, NativeActivationToken: entry.Token,
            })
            entry.Token = nil
            if posted != ActivationPostStatus.Accepted { entry.Error = "Notification activation was not queued: " + posted.ToString() }
        }
    }

    private func OnClosed(message DBusMessage) {
        var id uint32 = 0
        try {
            id = message.GetBodyReader().ReadUInt32()
        } catch (_ DBusMessageException) { return }
        Forget(id)
    }

    private func Forget(nativeId uint32) {
        lock gate {
            if nativeEntries.Remove(nativeId, out let entry) { entries.Remove(entry.Message.Id) }
        }
    }

    public func Dispose() {
        lock gate {
            if disposed { return }
            disposed = true
            nativeEntries.Clear()
            entries.Clear()
        }
        for observer in observers { observer.Dispose() }
        watcher?.Dispose()
        connection.Dispose()
    }

    shared {
        private const Service string = "org.freedesktop.Notifications"
        private const Path string = "/org/freedesktop/Notifications"

        internal func Open(identifier string, options NotificationOptions) NotificationServiceResult {
            let address = DBusAddress.Session
            if string.IsNullOrEmpty(address) { return NotificationServiceResult(NotificationStatus.Unsupported) }
            let service = LinuxNotificationService(identifier, address)
            try {
                service.StartAsync().GetAwaiter().GetResult()
                return NotificationServiceResult(NotificationStatus.Success, service)
            } catch (error DBusErrorReplyException) {
                service.Dispose()
                let status = if error.ErrorName == "org.freedesktop.DBus.Error.AccessDenied" { NotificationStatus.Denied }
                    else if error.ErrorName == "org.freedesktop.DBus.Error.ServiceUnknown"
                        || error.ErrorName == "org.freedesktop.DBus.Error.NameHasNoOwner"
                        || error.ErrorName == "org.freedesktop.DBus.Error.UnknownMethod" { NotificationStatus.Unsupported }
                    else { NotificationStatus.Failed }
                return NotificationServiceResult(status, error: error.Message)
            } catch (error DBusException) {
                service.Dispose()
                return NotificationServiceResult(NotificationStatus.Failed, error: error.Message)
            } catch (error InvalidOperationException) {
                service.Dispose()
                return NotificationServiceResult(NotificationStatus.Failed, error: error.Message)
            }
        }
    }
}
