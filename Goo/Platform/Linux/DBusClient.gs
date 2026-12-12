package Goo

import System
import System.Collections.Generic
import System.Globalization
import System.IO
import System.Net.Sockets
import System.Runtime.InteropServices
import System.Text
import System.Threading
import System.Threading.Channels
import System.Threading.Tasks

internal sealed class DBusAddress {
    shared {
        internal prop Session string? { get -> ResolveSession() }

        private func ResolveSession() string? {
            let env = Environment.GetEnvironmentVariable("DBUS_SESSION_BUS_ADDRESS")
            if !string.IsNullOrEmpty(env) { return env }
            if let runtimePath = ResolveRuntimeBusPath() {
                if System.IO.Path.Exists(runtimePath) { return "unix:path=" + runtimePath }
            }
            return nil
        }

        private func ResolveRuntimeBusPath() string? {
            let runtimeDir = Environment.GetEnvironmentVariable("XDG_RUNTIME_DIR")
            if !string.IsNullOrEmpty(runtimeDir) {
                return System.IO.Path.Combine(runtimeDir, "bus")
            }
            if OperatingSystem.IsLinux() {
                return "/run/user/" + GetEffectiveUid().ToString(CultureInfo.InvariantCulture) + "/bus"
            }
            return nil
        }

        internal func ParseEndpoints(address string) []UnixDomainSocketEndPoint {
            let endpoints = List[UnixDomainSocketEndPoint]()
            let entries = address.Split(';')
            for rawEntry in entries {
                let entry = rawEntry.Trim()
                if entry.Length == 0 { continue }
                let colon = entry.IndexOf(':')
                if colon <= 0 { continue }
                if entry.Substring(0, colon) != "unix" { continue }
                var path string? = nil
                var abstractName string? = nil
                var runtime = false
                let pairs = entry.Substring(colon + 1).Split(',')
                for pair in pairs {
                    let eq = pair.IndexOf('=')
                    if eq <= 0 { continue }
                    let key = pair.Substring(0, eq)
                    let value = Unescape(pair.Substring(eq + 1))
                    if key == "path" { path = value }
                    else if key == "abstract" { abstractName = value }
                    else if key == "runtime" && value == "yes" { runtime = true }
                }
                if let p = path {
                    if p.Length > 0 { endpoints.Add(UnixDomainSocketEndPoint(p)) }
                } else if let a = abstractName {
                    if a.Length > 0 { endpoints.Add(UnixDomainSocketEndPoint("\0" + a)) }
                } else if runtime {
                    if let busPath = ResolveRuntimeBusPath() {
                        endpoints.Add(UnixDomainSocketEndPoint(busPath))
                    }
                }
            }
            return endpoints.ToArray()
        }

        private func Unescape(value string) string {
            if value.IndexOf('%') < 0 { return value }
            let bytes = List[uint8](value.Length)
            var index = 0
            while index < value.Length {
                if value[index] == '%' && index + 2 < value.Length {
                    let hi = HexDigit(value[index + 1])
                    let lo = HexDigit(value[index + 2])
                    if hi >= 0 && lo >= 0 {
                        bytes.Add(uint8((hi << 4) | lo))
                        index += 3
                        continue
                    }
                }
                let ch = value[index]
                if int32(ch) < 128 { bytes.Add(uint8(ch)) }
                else {
                    let encoded = Encoding.UTF8.GetBytes(value.Substring(index, 1))
                    for b in encoded { bytes.Add(b) }
                }
                index++
            }
            return Encoding.UTF8.GetString(bytes.ToArray())
        }

        private func HexDigit(ch char) int32 {
            if ch >= '0' && ch <= '9' { return int32(ch) - int32('0') }
            if ch >= 'a' && ch <= 'f' { return int32(ch) - int32('a') + 10 }
            return if ch >= 'A' && ch <= 'F' { int32(ch) - int32('A') + 10 } else { -1 }
        }

        @DllImport("libc", EntryPoint: "geteuid")
        internal func GetEffectiveUid() uint32;
    }
}

internal data struct DBusMatchRule {
    internal prop Sender string? { get; init; }
    internal prop Path string? { get; init; }
    internal prop Interface string? { get; init; }
    internal prop Member string? { get; init; }
    internal prop Arg0 string? { get; init; }

    internal func ToRuleString() string {
        let builder = StringBuilder(128)
        builder.Append("type='signal'")
        AppendField(builder, "sender", Sender)
        AppendField(builder, "interface", Interface)
        AppendField(builder, "member", Member)
        AppendField(builder, "path", Path)
        AppendField(builder, "arg0", Arg0)
        return builder.ToString()
    }

    internal func Matches(message DBusMessage) bool {
        if message.MessageType != DBusWire.Signal { return false }
        if let path = Path { if path.Length != 0 && message.Path != path { return false } }
        if let iface = Interface { if iface.Length != 0 && message.Interface != iface { return false } }
        if let member = Member { if member.Length != 0 && message.Member != member { return false } }
        if let sender = Sender {
            if sender.Length != 0 && (sender.StartsWith(":", StringComparison.Ordinal) || sender == "org.freedesktop.DBus") {
                if message.Sender != sender { return false }
            }
        }
        if let arg0 = Arg0 {
            if arg0.Length != 0 {
                if message.Signature.Length == 0 || (message.Signature[0] != 's' && message.Signature[0] != 'o') {
                    return false
                }
                try {
                    let reader = message.GetBodyReader()
                    if reader.ReadString() != arg0 { return false }
                } catch (_ DBusMessageException) {
                    return false
                }
            }
        }
        return true
    }

    shared {
        private func AppendField(builder StringBuilder, key string, value string?) {
            if let text = value {
                if text.Length == 0 { return }
                builder.Append(',')
                builder.Append(key)
                builder.Append("='")
                for i in 0 ... text.Length {
                    let ch = text[i]
                    if ch == '\'' { builder.Append("'\\''") }
                    else { builder.Append(ch) }
                }
                builder.Append('\'')
            }
        }
    }
}

internal interface IDBusPathHandler {
    prop Path string { get; }
    prop HandlesChildPaths bool { get; }
    func HandleMethod(context DBusMethodContext);
}

internal sealed class DBusMethodContext {
    private let client DBusClient
    internal let Request DBusMessage
    private var replied bool

    internal prop Replied bool { get -> replied }

    internal init(client DBusClient, request DBusMessage) {
        this.client = client
        Request = request
    }

    internal func Reply(signature string, body []uint8) {
        if replied { return }
        replied = true
        if (Request.Flags & DBusWire.FlagNoReplyExpected) != uint8(0) { return }
        client.SendReply(Request.Serial, Request.Sender, signature, body)
    }

    internal func Reply(signature string, writer DBusWriter) {
        Reply(signature, writer.ToArray())
    }

    internal func ReplyEmpty() {
        Reply("", Array.Empty[uint8]())
    }

    internal func ReplyError(errorName string, errorMessage string = "") {
        if replied { return }
        replied = true
        if (Request.Flags & DBusWire.FlagNoReplyExpected) != uint8(0) { return }
        client.SendErrorReply(Request.Serial, Request.Sender, errorName, errorMessage)
    }

    internal func ReplyUnknownMethodError() {
        ReplyError("org.freedesktop.DBus.Error.UnknownMethod",
            "Unknown method: " + Request.Interface + "." + Request.Member)
    }
}

internal sealed class DBusSubscription : IDisposable {
    private let client DBusClient
    internal let Rule DBusMatchRule
    internal let RuleString string
    internal let Handler Action[DBusMessage]
    private var disposed int32

    internal init(client DBusClient, rule DBusMatchRule, ruleString string, handler Action[DBusMessage]) {
        this.client = client
        Rule = rule
        RuleString = ruleString
        Handler = handler
    }

    public func Dispose() {
        if Interlocked.Exchange(ref disposed, 1) != 0 { return }
        client.RemoveSubscription(this)
    }
}

internal sealed class DBusNameOwnerWatcher : IDisposable {
    private let gate object = Object()
    private let client DBusClient
    private let name string
    private var subscription IDisposable?
    private var currentOwner string?
    private var lastSeq int64 = -1L
    private var ownerCts CancellationTokenSource = CancellationTokenSource()
    private var waiter TaskCompletionSource[string]?
    private var failure Exception?
    private var disposed bool

    internal init(client DBusClient, name string) {
        this.client = client
        this.name = name
    }

    internal func AttachSubscription(value IDisposable) {
        lock gate {
            if disposed {
                value.Dispose()
                return
            }
            subscription = value
        }
    }

    internal func Initialize(owner string?, wireSeq int64) {
        var toComplete TaskCompletionSource[string]? = nil
        lock gate {
            if disposed || wireSeq <= lastSeq { return }
            lastSeq = wireSeq
            currentOwner = owner
            if owner != nil {
                toComplete = waiter
                waiter = nil
            }
        }
        if let active = owner { toComplete?.TrySetResult(active) }
    }

    internal func GetCurrentOwner() string? {
        lock gate { return currentOwner }
    }

    internal func GetOwnerChangedCancellationToken(expectedOwner string) CancellationToken {
        lock gate {
            if disposed || failure != nil || currentOwner != expectedOwner {
                return CancellationToken(true)
            }
            return ownerCts.Token
        }
    }

    internal func WaitForOwnerAsync(token CancellationToken) Task[string] {
        lock gate {
            if disposed { return Task.FromException[string](ObjectDisposedException("DBusNameOwnerWatcher")) }
            if let error = failure { return Task.FromException[string](error) }
            if let owner = currentOwner { return Task.FromResult(owner) }
            if waiter == nil {
                waiter = TaskCompletionSource[string](TaskCreationOptions.RunContinuationsAsynchronously)
            }
            return waiter!!.Task.WaitAsync(token)
        }
    }

    internal func OnSignal(message DBusMessage) {
        var signalName = ""
        var newOwner = ""
        try {
            let reader = message.GetBodyReader()
            signalName = reader.ReadString()
            reader.ReadString()
            newOwner = reader.ReadString()
        } catch (_ DBusMessageException) {
            return
        }
        if signalName != name { return }
        let next string? = if newOwner.Length == 0 { nil } else { newOwner }
        var toCancel CancellationTokenSource? = nil
        var toComplete TaskCompletionSource[string]? = nil
        lock gate {
            if disposed || message.WireSeq <= lastSeq { return }
            lastSeq = message.WireSeq
            if next != currentOwner {
                currentOwner = next
                toCancel = ownerCts
                ownerCts = CancellationTokenSource()
                if next != nil {
                    toComplete = waiter
                    waiter = nil
                }
            }
        }
        toCancel?.Cancel()
        if let active = next { toComplete?.TrySetResult(active) }
    }

    internal func OnDisconnected(error Exception) {
        var toCancel CancellationTokenSource? = nil
        var toFail TaskCompletionSource[string]? = nil
        lock gate {
            if disposed || failure != nil { return }
            failure = error
            toCancel = ownerCts
            toFail = waiter
            waiter = nil
        }
        toCancel?.Cancel()
        toFail?.TrySetException(error)
    }

    public func Dispose() {
        var sub IDisposable? = nil
        var toCancel CancellationTokenSource? = nil
        var toFail TaskCompletionSource[string]? = nil
        lock gate {
            if disposed { return }
            disposed = true
            sub = subscription
            subscription = nil
            toCancel = ownerCts
            toFail = waiter
            waiter = nil
        }
        client.RemoveWatcher(this)
        sub?.Dispose()
        toCancel?.Cancel()
        toFail?.TrySetException(ObjectDisposedException("DBusNameOwnerWatcher"))
    }
}

internal sealed class DBusClient : IDisposable, IAsyncDisposable {
    private let address string
    private let onDisconnected Action[Exception]?
    private let gate object = Object()
    private let stop CancellationTokenSource = CancellationTokenSource()
    private let outbound Channel[[]uint8]
    private let dispatch Channel[DBusMessage]
    private let pending Dictionary[uint32, TaskCompletionSource[DBusMessage]] = Dictionary[uint32, TaskCompletionSource[DBusMessage]]()
    private let handlers List[IDBusPathHandler] = List[IDBusPathHandler]()
    private let subscriptions List[DBusSubscription] = List[DBusSubscription]()
    private let watchers List[DBusNameOwnerWatcher] = List[DBusNameOwnerWatcher]()
    private var socket Socket?
    private var readLoop Task?
    private var writeLoop Task?
    private var dispatchLoop Task?
    private var uniqueName string = ""
    private var nextSerial int32
    private var wireSeq int64
    private var connected int32
    private var failed int32
    private var disposed int32

    internal prop UniqueName string { get -> uniqueName }

    internal prop IsConnected bool {
        get -> Volatile.Read(in connected) != 0 && Volatile.Read(in failed) == 0 && Volatile.Read(in disposed) == 0
    }

    internal init(address string, onDisconnected Action[Exception]? = nil) {
        this.address = address
        this.onDisconnected = onDisconnected
        let outboundOptions = UnboundedChannelOptions()
        outboundOptions.SingleReader = true
        outbound = Channel.CreateUnbounded[[]uint8](outboundOptions)
        let dispatchOptions = UnboundedChannelOptions()
        dispatchOptions.SingleReader = true
        dispatchOptions.SingleWriter = true
        dispatch = Channel.CreateUnbounded[DBusMessage](dispatchOptions)
    }

    internal async func ConnectAsync(cancellationToken CancellationToken = default(CancellationToken)) Task {
        if Volatile.Read(in disposed) != 0 { throw ObjectDisposedException("DBusClient") }
        let endpoints = DBusAddress.ParseEndpoints(address)
        if endpoints.Length == 0 {
            throw DBusConnectionException("No supported Unix socket endpoint in D-Bus address")
        }
        var sock Socket? = nil
        var lastError Exception? = nil
        for endpoint in endpoints {
            let candidate = Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified)
            try {
                await candidate.ConnectAsync(endpoint, cancellationToken).ConfigureAwait(false)
                sock = candidate
                break
            } catch (error OperationCanceledException) {
                candidate.Dispose()
                rethrow
            } catch (error Exception) {
                candidate.Dispose()
                lastError = error
            }
        }
        if sock == nil {
            throw DBusConnectionException("Failed to connect to D-Bus session bus",
                lastError ?? InvalidOperationException("Connection failed"))
        }
        try {
            await AuthenticateAsync(sock, cancellationToken).ConfigureAwait(false)
            socket = sock
            let token = stop.Token
            Volatile.Write(ref connected, 1)
            writeLoop = WriteLoopAsync(sock!!, token)
            readLoop = ReadLoopAsync(sock!!, token)
            dispatchLoop = DispatchLoopAsync(token)
            let reply = await CallAsync(BusService, BusPath, BusInterface, "Hello",
                cancellationToken: cancellationToken).ConfigureAwait(false)
            uniqueName = reply.GetBodyReader().ReadString()
        } catch (error Exception) {
            Dispose()
            if error is DBusException || error is OperationCanceledException { rethrow }
            throw DBusConnectionException("Failed to initialize D-Bus session", error)
        }
    }

    internal func AddMethodHandler(handler IDBusPathHandler) {
        lock gate {
            handlers.Add(handler)
        }
    }

    internal func RemoveMethodHandler(handler IDBusPathHandler) {
        lock gate {
            handlers.Remove(handler)
        }
    }

    internal async func CallAsync(destination string, path string, iface string, member string,
        signature string = "", body []?uint8 = nil, flags uint8 = DBusWire.FlagNone,
        cancellationToken CancellationToken = default(CancellationToken)) Task[DBusMessage] {
        let serial = NextSerial()
        let payload = body ?? Array.Empty[uint8]()
        let packet = DBusWire.EncodeMessage(DBusWire.MethodCall, flags, serial,
            path, iface, member, "", uint32(0), destination, signature, payload)
        let tcs = TaskCompletionSource[DBusMessage](TaskCreationOptions.RunContinuationsAsynchronously)
        lock gate {
            if Volatile.Read(in disposed) != 0 { throw ObjectDisposedException("DBusClient") }
            if Volatile.Read(in failed) != 0 || Volatile.Read(in connected) == 0 {
                throw DBusConnectionException("D-Bus connection is not open")
            }
            pending[serial] = tcs
        }
        if !outbound.Writer.TryWrite(packet) {
            lock gate { pending.Remove(serial) }
            throw DBusConnectionException("D-Bus connection is closed")
        }
        if cancellationToken.CanBeCanceled {
            using let registration = cancellationToken.Register(() -> { CancelPending(serial, cancellationToken) })
            return await tcs.Task.ConfigureAwait(false)
        }
        return await tcs.Task.ConfigureAwait(false)
    }

    internal func TrySendSignal(path string, iface string, member string,
        signature string = "", body []?uint8 = nil, destination string = "") bool {
        if !IsConnected { return false }
        let serial = NextSerial()
        let payload = body ?? Array.Empty[uint8]()
        let packet = DBusWire.EncodeMessage(DBusWire.Signal, DBusWire.FlagNone, serial,
            path, iface, member, "", uint32(0), destination, signature, payload)
        return outbound.Writer.TryWrite(packet)
    }

    internal func TrySendRaw(packet []uint8) bool {
        if !IsConnected { return false }
        return outbound.Writer.TryWrite(packet)
    }

    internal async func AddMatchAsync(rule DBusMatchRule, handler Action[DBusMessage]) Task[IDisposable] {
        let ruleString = rule.ToRuleString()
        let subscription = DBusSubscription(this, rule, ruleString, handler)
        lock gate {
            if Volatile.Read(in disposed) != 0 { throw ObjectDisposedException("DBusClient") }
            subscriptions.Add(subscription)
        }
        try {
            let writer = DBusWriter(ruleString.Length + 16)
            writer.WriteString(ruleString)
            await CallAsync(BusService, BusPath, BusInterface, "AddMatch", "s", writer.ToArray()).ConfigureAwait(false)
            return subscription
        } catch (_ Exception) {
            lock gate { subscriptions.Remove(subscription) }
            rethrow
        }
    }

    internal async func RemoveMatchAsync(ruleString string) Task {
        let writer = DBusWriter(ruleString.Length + 16)
        writer.WriteString(ruleString)
        await CallAsync(BusService, BusPath, BusInterface, "RemoveMatch", "s", writer.ToArray()).ConfigureAwait(false)
    }

    internal async func TryRequestNameAsync(name string, flags uint32 = uint32(0)) Task[bool] {
        let writer = DBusWriter(name.Length + 16)
        writer.WriteString(name)
        writer.WriteUInt32(flags)
        let reply = await CallAsync(BusService, BusPath, BusInterface, "RequestName", "su",
            writer.ToArray()).ConfigureAwait(false)
        let result = reply.GetBodyReader().ReadUInt32()
        return result == uint32(1) || result == uint32(4)
    }

    internal async func ReleaseNameAsync(name string) Task[uint32] {
        let writer = DBusWriter(name.Length + 16)
        writer.WriteString(name)
        let reply = await CallAsync(BusService, BusPath, BusInterface, "ReleaseName", "s",
            writer.ToArray()).ConfigureAwait(false)
        return reply.GetBodyReader().ReadUInt32()
    }

    internal async func GetNameOwnerAsync(name string) Task[string?] {
        let writer = DBusWriter(name.Length + 16)
        writer.WriteString(name)
        try {
            let reply = await CallAsync(BusService, BusPath, BusInterface, "GetNameOwner", "s",
                writer.ToArray()).ConfigureAwait(false)
            let owner = reply.GetBodyReader().ReadString()
            return if owner.Length == 0 { nil } else { owner }
        } catch (error DBusErrorReplyException) {
            if error.ErrorName == "org.freedesktop.DBus.Error.NameHasNoOwner" { return nil }
            rethrow
        }
    }

    internal async func WatchNameOwnerAsync(name string) Task[DBusNameOwnerWatcher] {
        let watcher = DBusNameOwnerWatcher(this, name)
        lock gate {
            if Volatile.Read(in disposed) != 0 { throw ObjectDisposedException("DBusClient") }
            watchers.Add(watcher)
        }
        try {
            let rule = DBusMatchRule {
                Sender: BusService, Path: BusPath, Interface: BusInterface,
                Member: "NameOwnerChanged", Arg0: name,
            }
            let subscription = await AddMatchAsync(rule, watcher.OnSignal).ConfigureAwait(false)
            watcher.AttachSubscription(subscription)
            let writer = DBusWriter(name.Length + 16)
            writer.WriteString(name)
            try {
                let reply = await CallAsync(BusService, BusPath, BusInterface, "GetNameOwner", "s",
                    writer.ToArray()).ConfigureAwait(false)
                let owner = reply.GetBodyReader().ReadString()
                watcher.Initialize(if owner.Length == 0 { nil } else { owner }, reply.WireSeq)
            } catch (error DBusErrorReplyException) {
                if error.ErrorName != "org.freedesktop.DBus.Error.NameHasNoOwner" { rethrow }
                watcher.Initialize(nil, error.WireSeq)
            }
            return watcher
        } catch (_ Exception) {
            watcher.Dispose()
            rethrow
        }
    }

    internal func SendReply(replySerial uint32, destination string, signature string, body []uint8) {
        if !IsConnected { return }
        let serial = NextSerial()
        let packet = DBusWire.EncodeMessage(DBusWire.MethodReturn, DBusWire.FlagNone, serial,
            "", "", "", "", replySerial, destination, signature, body)
        outbound.Writer.TryWrite(packet)
    }

    internal func SendErrorReply(replySerial uint32, destination string, errorName string, errorMessage string) {
        if !IsConnected { return }
        let serial = NextSerial()
        var signature = ""
        var body = Array.Empty[uint8]()
        if errorMessage.Length != 0 {
            signature = "s"
            let writer = DBusWriter(errorMessage.Length + 16)
            writer.WriteString(errorMessage)
            body = writer.ToArray()
        }
        let packet = DBusWire.EncodeMessage(DBusWire.Error, DBusWire.FlagNone, serial,
            "", "", "", errorName, replySerial, destination, signature, body)
        outbound.Writer.TryWrite(packet)
    }

    internal func RemoveSubscription(subscription DBusSubscription) {
        var removed = false
        lock gate { removed = subscriptions.Remove(subscription) }
        if !removed || !IsConnected { return }
        let writer = DBusWriter(subscription.RuleString.Length + 16)
        writer.WriteString(subscription.RuleString)
        let serial = NextSerial()
        let packet = DBusWire.EncodeMessage(DBusWire.MethodCall, DBusWire.FlagNoReplyExpected, serial,
            BusPath, BusInterface, "RemoveMatch", "", uint32(0), BusService, "s", writer.ToArray())
        outbound.Writer.TryWrite(packet)
    }

    internal func RemoveWatcher(watcher DBusNameOwnerWatcher) {
        lock gate { watchers.Remove(watcher) }
    }

    public func Dispose() {
        if Interlocked.Exchange(ref disposed, 1) != 0 { return }
        Interlocked.Exchange(ref failed, 1)
        outbound.Writer.TryComplete()
        dispatch.Writer.TryComplete()
        let disposedError = ObjectDisposedException("DBusClient")
        var pendingList = Array.Empty[TaskCompletionSource[DBusMessage]]()
        var watcherList = Array.Empty[DBusNameOwnerWatcher]()
        lock gate {
            if pending.Count > 0 {
                pendingList = [pending.Count]TaskCompletionSource[DBusMessage]
                var idx = 0
                for item in pending.Values {
                    pendingList[idx] = item
                    idx++
                }
                pending.Clear()
            }
            watcherList = watchers.ToArray()
            watchers.Clear()
            subscriptions.Clear()
            handlers.Clear()
        }
        try { stop.Cancel() } catch (_ ObjectDisposedException) { }
        if let sock = socket {
            try { sock.Shutdown(SocketShutdown.Both) } catch (_ Exception) { }
            try { sock.Dispose() } catch (_ Exception) { }
        }
        for item in pendingList { item.TrySetException(disposedError) }
        for watcher in watcherList { watcher.OnDisconnected(disposedError) }
    }

    public async func DisposeAsync() ValueTask {
        Dispose()
        if let loop = writeLoop { try { await loop.ConfigureAwait(false) } catch (_ Exception) { } }
        if let loop = readLoop { try { await loop.ConfigureAwait(false) } catch (_ Exception) { } }
        if let loop = dispatchLoop { try { await loop.ConfigureAwait(false) } catch (_ Exception) { } }
    }

    private func NextSerial() uint32 {
        var value = uint32(Interlocked.Increment(ref nextSerial))
        if value == uint32(0) { value = uint32(Interlocked.Increment(ref nextSerial)) }
        return value
    }

    private func CancelPending(serial uint32, token CancellationToken) {
        var target TaskCompletionSource[DBusMessage]? = nil
        lock gate {
            if pending.Remove(serial, out let item) { target = item }
        }
        target?.TrySetCanceled(token)
    }

    private func FailConnection(cause Exception) {
        if Interlocked.Exchange(ref failed, 1) != 0 { return }
        outbound.Writer.TryComplete()
        dispatch.Writer.TryComplete()
        let connError = if cause is DBusConnectionException { cause }
            else { DBusConnectionException("D-Bus connection lost", cause) }
        var pendingList = Array.Empty[TaskCompletionSource[DBusMessage]]()
        var watcherList = Array.Empty[DBusNameOwnerWatcher]()
        lock gate {
            if pending.Count > 0 {
                pendingList = [pending.Count]TaskCompletionSource[DBusMessage]
                var idx = 0
                for item in pending.Values {
                    pendingList[idx] = item
                    idx++
                }
                pending.Clear()
            }
            watcherList = watchers.ToArray()
        }
        try { stop.Cancel() } catch (_ ObjectDisposedException) { }
        if let sock = socket {
            try { sock.Dispose() } catch (_ Exception) { }
        }
        for item in pendingList { item.TrySetException(connError) }
        for watcher in watcherList { watcher.OnDisconnected(connError) }
        if Volatile.Read(in disposed) == 0 {
            try { onDisconnected?.Invoke(connError) } catch (_ Exception) { }
        }
    }

    private async func WriteLoopAsync(sock Socket, token CancellationToken) Task {
        try {
            while await outbound.Reader.WaitToReadAsync(token).ConfigureAwait(false) {
                while outbound.Reader.TryRead(out let packet) {
                    await SendAllAsync(sock, packet, token).ConfigureAwait(false)
                }
            }
        } catch (_ OperationCanceledException) {
        } catch (error Exception) {
            FailConnection(error)
        }
    }

    private async func ReadLoopAsync(sock Socket, token CancellationToken) Task {
        let prefix = [16]uint8
        try {
            while !token.IsCancellationRequested {
                await ReceiveExactAsync(sock, prefix, 16, token).ConfigureAwait(false)
                let endian = prefix[0]
                if endian != uint8('l') && endian != uint8('B') {
                    throw DBusMessageException("Invalid D-Bus message endianness")
                }
                let littleEndian = endian == uint8('l')
                let bodyLen = DBusWire.ReadHeaderUInt32(prefix, 4, littleEndian)
                let fieldsLen = DBusWire.ReadHeaderUInt32(prefix, 12, littleEndian)
                if fieldsLen > uint32(DBusWire.MaxArrayLength) || bodyLen > uint32(DBusWire.MaxMessageLength) {
                    throw DBusMessageException("D-Bus message exceeds maximum size")
                }
                let paddedFieldsLen = DBusWire.AlignUp(int32(fieldsLen), 8)
                let fields = if paddedFieldsLen == 0 { Array.Empty[uint8]() } else { [paddedFieldsLen]uint8 }
                if paddedFieldsLen > 0 {
                    await ReceiveExactAsync(sock, fields, paddedFieldsLen, token).ConfigureAwait(false)
                }
                let body = if bodyLen == uint32(0) { Array.Empty[uint8]() } else { [int32(bodyLen)]uint8 }
                if bodyLen > uint32(0) {
                    await ReceiveExactAsync(sock, body, int32(bodyLen), token).ConfigureAwait(false)
                }
                let seq = Interlocked.Increment(ref wireSeq)
                let message = DBusWire.DecodeHeader(prefix, fields, int32(fieldsLen), body, seq)
                if message.MessageType == DBusWire.MethodReturn {
                    var target TaskCompletionSource[DBusMessage]? = nil
                    lock gate {
                        if pending.Remove(message.ReplySerial, out let item) { target = item }
                    }
                    target?.TrySetResult(message)
                } else if message.MessageType == DBusWire.Error {
                    var target TaskCompletionSource[DBusMessage]? = nil
                    lock gate {
                        if pending.Remove(message.ReplySerial, out let item) { target = item }
                    }
                    if let waiter = target {
                        var errorText = ""
                        if message.Signature.Length > 0 && message.Signature[0] == 's' {
                            try { errorText = message.GetBodyReader().ReadString() }
                            catch (_ DBusMessageException) { }
                        }
                        waiter.TrySetException(DBusErrorReplyException(message.ErrorName, errorText, seq))
                    }
                } else if message.MessageType == DBusWire.Signal || message.MessageType == DBusWire.MethodCall {
                    dispatch.Writer.TryWrite(message)
                }
            }
        } catch (_ OperationCanceledException) {
        } catch (error Exception) {
            FailConnection(error)
        }
    }

    private async func DispatchLoopAsync(token CancellationToken) Task {
        try {
            while await dispatch.Reader.WaitToReadAsync(token).ConfigureAwait(false) {
                while dispatch.Reader.TryRead(out let message) {
                    if message.MessageType == DBusWire.Signal {
                        DispatchSignal(message)
                    } else if message.MessageType == DBusWire.MethodCall {
                        DispatchMethodCall(message)
                    }
                }
            }
        } catch (_ OperationCanceledException) {
        }
    }

    private func DispatchSignal(message DBusMessage) {
        var matched List[Action[DBusMessage]]? = nil
        lock gate {
            for subscription in subscriptions {
                if subscription.Rule.Matches(message) {
                    if matched == nil { matched = List[Action[DBusMessage]]() }
                    matched.Add(subscription.Handler)
                }
            }
        }
        if let handlersToRun = matched {
            for handler in handlersToRun {
                try { handler.Invoke(message) } catch (_ Exception) { }
            }
        }
    }

    private func DispatchMethodCall(message DBusMessage) {
        var target IDBusPathHandler? = nil
        lock gate {
            for handler in handlers {
                if handler.Path == message.Path {
                    target = handler
                    break
                }
            }
            if target == nil {
                for handler in handlers {
                    if !handler.HandlesChildPaths { continue }
                    if handler.Path == "/" || (message.Path.StartsWith(handler.Path, StringComparison.Ordinal)
                        && message.Path.Length > handler.Path.Length && message.Path[handler.Path.Length] == '/') {
                        target = handler
                        break
                    }
                }
            }
        }
        let context = DBusMethodContext(this, message)
        if let handler = target {
            try {
                handler.HandleMethod(context)
            } catch (_ Exception) {
                if !context.Replied {
                    context.ReplyError("org.freedesktop.DBus.Error.Failed", "Method handler failed")
                }
            }
            if !context.Replied { context.ReplyUnknownMethodError() }
            return
        }
        if message.Interface == "org.freedesktop.DBus.Peer" && message.Member == "Ping" && message.Signature == "" {
            context.ReplyEmpty()
        } else if message.Interface == "org.freedesktop.DBus.Introspectable"
            && message.Member == "Introspect" && message.Signature == "" {
            let writer = DBusWriter(64)
            writer.WriteString("<node/>")
            context.Reply("s", writer)
        } else {
            context.ReplyError("org.freedesktop.DBus.Error.UnknownObject", "Unknown object path: " + message.Path)
        }
    }

    shared {
        private const BusService string = "org.freedesktop.DBus"
        private const BusPath string = "/org/freedesktop/DBus"
        private const BusInterface string = "org.freedesktop.DBus"

        private async func AuthenticateAsync(sock Socket, token CancellationToken) Task {
            let nul = []uint8{ uint8(0) }
            await SendAllAsync(sock, nul, token).ConfigureAwait(false)
            let uidText = DBusAddress.GetEffectiveUid().ToString(CultureInfo.InvariantCulture)
            let uidHex = Convert.ToHexString(Encoding.ASCII.GetBytes(uidText)).ToLowerInvariant()
            let authLine = Encoding.ASCII.GetBytes("AUTH EXTERNAL " + uidHex + "\r\n")
            await SendAllAsync(sock, authLine, token).ConfigureAwait(false)
            var response = await ReadSaslLineAsync(sock, token).ConfigureAwait(false)
            if response == "DATA" || response.StartsWith("DATA ", StringComparison.Ordinal) {
                let dataLine = Encoding.ASCII.GetBytes("DATA " + uidHex + "\r\n")
                await SendAllAsync(sock, dataLine, token).ConfigureAwait(false)
                response = await ReadSaslLineAsync(sock, token).ConfigureAwait(false)
            }
            if response.StartsWith("REJECTED", StringComparison.Ordinal)
                && response.Contains("ANONYMOUS", StringComparison.Ordinal) {
                let anonLine = Encoding.ASCII.GetBytes("AUTH ANONYMOUS\r\n")
                await SendAllAsync(sock, anonLine, token).ConfigureAwait(false)
                response = await ReadSaslLineAsync(sock, token).ConfigureAwait(false)
            }
            if response != "OK" && !response.StartsWith("OK ", StringComparison.Ordinal) {
                throw DBusConnectionException("D-Bus SASL authentication failed: " + response)
            }
            let beginLine = Encoding.ASCII.GetBytes("BEGIN\r\n")
            await SendAllAsync(sock, beginLine, token).ConfigureAwait(false)
        }

        private async func ReadSaslLineAsync(sock Socket, token CancellationToken) Task[string] {
            let buffer = [4096]uint8
            var count = 0
            while count < buffer.Length {
                let read = await sock.ReceiveAsync(Memory[uint8](buffer, count, 1), SocketFlags.None, token)
                    .ConfigureAwait(false)
                if read <= 0 { throw DBusConnectionException("D-Bus server closed connection during SASL handshake") }
                count += read
                if count >= 2 && buffer[count - 2] == uint8(13) && buffer[count - 1] == uint8(10) {
                    return Encoding.ASCII.GetString(buffer, 0, count - 2)
                }
            }
            throw DBusConnectionException("D-Bus SASL response exceeded maximum line length")
        }

        private async func SendAllAsync(sock Socket, data []uint8, token CancellationToken) Task {
            var sent = 0
            while sent < data.Length {
                let chunk = await sock.SendAsync(ReadOnlyMemory[uint8](data, sent, data.Length - sent),
                    SocketFlags.None, token).ConfigureAwait(false)
                if chunk <= 0 { throw DBusConnectionException("D-Bus socket send returned 0 bytes") }
                sent += chunk
            }
        }

        private async func ReceiveExactAsync(sock Socket, buffer []uint8, count int32, token CancellationToken) Task {
            var offset = 0
            while offset < count {
                let read = await sock.ReceiveAsync(Memory[uint8](buffer, offset, count - offset),
                    SocketFlags.None, token).ConfigureAwait(false)
                if read <= 0 { throw EndOfStreamException("D-Bus socket closed") }
                offset += read
            }
        }
    }
}
