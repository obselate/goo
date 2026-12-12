package Goo

import System
import System.Collections.Generic
import System.Threading
import System.Threading.Channels
import System.Threading.Tasks

internal partial class LinuxTrayBackend : TrayBackend, IDBusPathHandler {
    private let icon TrayIcon
    private let connection DBusClient
    private let stop CancellationTokenSource
    private let changes Channel[uint8]
    private let ready TaskCompletionSource[TrayStatus]
    private let subscriptions List[IDisposable]
    private let service string
    private var current LinuxTrayState
    private var run Task?
    private var nextMenuId int32
    private var closed int32
    private var connected int32
    private var registration int32
    private var token string?
    private var tokenSender string?

    public prop Path string { get -> ItemPath }

    public prop HandlesChildPaths bool { get -> true }

    private init(owner TrayIcon, content TrayContent, pixels IReadOnlyList[uint8], address string) {
        icon = owner
        stop = CancellationTokenSource()
        let options = BoundedChannelOptions(1)
        options.FullMode = BoundedChannelFullMode.DropWrite
        options.SingleReader = true
        changes = Channel.CreateBounded[uint8](options)
        ready = TaskCompletionSource[TrayStatus](TaskCreationOptions.RunContinuationsAsynchronously)
        subscriptions = List[IDisposable](2)
        service = "org.kde.StatusNotifierItem-" + Environment.ProcessId.ToString() + "-"
            + Interlocked.Increment(ref nextService).ToString()
        current = LinuxTrayState(content, pixels, nil, ref nextMenuId)
        connection = DBusClient(address, OnBusDisconnected)
    }

    public func Update(content TrayContent, pixels IReadOnlyList[uint8]) TrayStatus {
        if Volatile.Read(in closed) != 0 { return TrayStatus.Closed }
        if Volatile.Read(in connected) == 0 { return TrayStatus.Failed }
        var next LinuxTrayState
        try { next = LinuxTrayState(content, pixels, Volatile.Read(in current), ref nextMenuId) }
        catch (_ OverflowException) { return TrayStatus.Unsupported }
        Volatile.Write(ref current, next)
        try {
            if !Signal(ItemPath, ItemInterface, "NewIcon") || !Signal(ItemPath, ItemInterface, "NewToolTip")
                || !Signal(ItemPath, ItemInterface, "NewTitle") || !Signal(ItemPath, ItemInterface, "NewMenu")
                || !LayoutUpdated(next.Revision) {
                return TrayStatus.Failed
            }
            return TrayStatus(Volatile.Read(in registration))
        } catch (_ DBusConnectionException) {
            return TrayStatus.Failed
        } catch (_ ObjectDisposedException) {
            return TrayStatus.Failed
        }
    }

    public func Dispose() {
        if Interlocked.Exchange(ref closed, 1) != 0 { return }
        stop.Cancel()
        connection.Dispose()
        run?.GetAwaiter().GetResult()
        stop.Dispose()
    }

    private func OnBusDisconnected(_ Exception) {
        changes.Writer.TryWrite(uint8(0))
    }

    private func OnHostSignal(_ DBusMessage) {
        changes.Writer.TryWrite(uint8(0))
    }

    private func WatchHost(member string) Task[IDisposable] {
        let rule = DBusMatchRule {
            Sender: WatcherName, Path: WatcherPath, Interface: WatcherInterface, Member: member,
        }
        return connection.AddMatchAsync(rule, OnHostSignal)
    }

    private async func RunAsync() Task {
        try {
            await connection.ConnectAsync().ConfigureAwait(false)
            connection.AddMethodHandler(this)
            if !await connection.TryRequestNameAsync(service).ConfigureAwait(false) {
                ready.TrySetResult(TrayStatus.Failed)
                return
            }
            using let watcher = await connection.WatchNameOwnerAsync(WatcherName).ConfigureAwait(false)
            subscriptions.Add(await WatchHost("StatusNotifierHostRegistered").ConfigureAwait(false))
            subscriptions.Add(await WatchHost("StatusNotifierHostUnregistered").ConfigureAwait(false))
            Volatile.Write(ref connected, 1)
            var registeredOwner string? = nil
            while !stop.IsCancellationRequested {
                if !connection.IsConnected { throw DBusConnectionException("The session D-Bus connection closed") }
                var owner = watcher.GetCurrentOwner()
                if owner == nil {
                    ReportRegistration(TrayStatus.NoHost)
                    owner = await watcher.WaitForOwnerAsync(stop.Token).ConfigureAwait(false)
                }
                let ownerChanged = watcher.GetOwnerChangedCancellationToken(owner)
                using let changed = ownerChanged.Register(() -> { changes.Writer.TryWrite(uint8(0)) })
                try {
                    if owner != registeredOwner {
                        await RegisterItem(owner).WaitAsync(CallTimeout, stop.Token).ConfigureAwait(false)
                        registeredOwner = owner
                    }
                    let hasHost = await ReadHost(owner).WaitAsync(CallTimeout, stop.Token).ConfigureAwait(false)
                    ReportRegistration(if hasHost { TrayStatus.Registered } else { TrayStatus.NoHost })
                    await changes.Reader.ReadAsync(stop.Token).ConfigureAwait(false)
                } catch (error DBusErrorReplyException) {
                    if !ownerChanged.IsCancellationRequested
                        && error.ErrorName != "org.freedesktop.DBus.Error.ServiceUnknown"
                        && error.ErrorName != "org.freedesktop.DBus.Error.NameHasNoOwner" {
                        rethrow
                    }
                }
            }
        } catch (_ OperationCanceledException) {
            if Volatile.Read(in closed) == 0 { ReportRegistration(TrayStatus.Failed) }
        } catch (_ DBusException) { ReportRegistration(TrayStatus.Failed) }
        catch (_ TimeoutException) { ReportRegistration(TrayStatus.Failed) }
        catch (_ ObjectDisposedException) {
            if Volatile.Read(in closed) == 0 { ReportRegistration(TrayStatus.Failed) }
        } finally {
            Volatile.Write(ref connected, 0)
            ready.TrySetResult(TrayStatus.Failed)
            for subscription in subscriptions { subscription.Dispose() }
            connection.Dispose()
        }
    }

    private func ReportRegistration(value TrayStatus) {
        Volatile.Write(ref registration, int32(value))
        if !ready.TrySetResult(value) && Volatile.Read(in closed) == 0 { icon.PostStatus(value) }
    }

    private func RegisterItem(owner string) Task {
        let writer = DBusWriter(service.Length + 16)
        writer.WriteString(service)
        return connection.CallAsync(owner, WatcherPath, WatcherInterface, "RegisterStatusNotifierItem", "s",
            writer.ToArray(), DBusWire.FlagNoAutoStart)
    }

    private async func ReadHost(owner string) Task[bool] {
        let writer = DBusWriter(96)
        writer.WriteString(WatcherInterface)
        writer.WriteString("IsStatusNotifierHostRegistered")
        let reply = await connection.CallAsync(owner, WatcherPath, PropertiesInterface, "Get", "ss",
            writer.ToArray(), DBusWire.FlagNoAutoStart).ConfigureAwait(false)
        let reader = reply.GetBodyReader()
        reader.ReadSignature("b")
        return reader.ReadBool()
    }

    private func Signal(path string, iface string, member string) bool ->
        connection.TrySendSignal(path, iface, member)

    private func LayoutUpdated(revision uint32) bool {
        let writer = DBusWriter(16)
        writer.WriteUInt32(revision)
        writer.WriteInt32(0)
        return connection.TrySendSignal(MenuPath, MenuInterface, "LayoutUpdated", "ui", writer.ToArray())
    }

    shared {
        private const ItemPath string = "/StatusNotifierItem"
        private const MenuPath string = "/StatusNotifierItem/Menu"
        private const ItemInterface string = "org.kde.StatusNotifierItem"
        private const MenuInterface string = "com.canonical.dbusmenu"
        private const PropertiesInterface string = "org.freedesktop.DBus.Properties"
        private const WatcherName string = "org.kde.StatusNotifierWatcher"
        private const WatcherPath string = "/StatusNotifierWatcher"
        private const WatcherInterface string = "org.kde.StatusNotifierWatcher"
        private let CallTimeout TimeSpan = TimeSpan.FromSeconds(3)
        private var nextService int32

        internal func Create(icon TrayIcon, content TrayContent, pixels IReadOnlyList[uint8],
            out status TrayStatus, out error string) TrayBackend? {
            status = TrayStatus.Failed
            error = ""
            let address = DBusAddress.Session
            if string.IsNullOrEmpty(address) {
                error = "The user session D-Bus address is unavailable"
                return nil
            }
            let result = LinuxTrayBackend(icon, content, pixels, address)
            result.run = Task.Run(result.RunAsync)
            try { status = result.ready.Task.WaitAsync(CallTimeout).GetAwaiter().GetResult() }
            catch (_ TimeoutException) { error = "The session D-Bus tray startup timed out" }
            if status != TrayStatus.Registered && status != TrayStatus.NoHost {
                result.Dispose()
                if error == "" { error = "The session D-Bus tray registration failed" }
                return nil
            }
            return result
        }
    }
}
