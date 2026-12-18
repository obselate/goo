package Goo

import Microsoft.Win32.SafeHandles
import System
import System.Buffers
import System.Buffers.Binary
import System.Collections.Generic
import System.ComponentModel
import System.Diagnostics
import System.IO
import System.IO.Pipes
import System.Net.Sockets
import System.Runtime.InteropServices
import System.Security.Cryptography
import System.Security.Principal
import System.Text
import System.Threading
import System.Threading.Tasks

internal enum ActivationReadStatus { Accepted; Rejected }

internal data struct ActivationReadResult(
    Status ActivationReadStatus, Activation ApplicationActivation?, Error string = "")

internal shared class ActivationArguments {
    private func rejected() ActivationReadResult -> ActivationReadResult(
        ActivationReadStatus.Rejected, nil, "Activation arguments are invalid or exceed limits")

    internal func Read(arguments IReadOnlyList[string], workingDirectory string) ActivationReadResult {
        ArgumentNullException.ThrowIfNull(arguments)
        ArgumentNullException.ThrowIfNull(workingDirectory)
        try {
            if arguments.Count > ApplicationActivation.MaxItems + 1 { return rejected() }
            let value = parse(arguments, workingDirectory)
            if value == nil || !value.TrySnapshot(out var owned) { return rejected() }
            return ActivationReadResult(ActivationReadStatus.Accepted, owned)
        } catch (err Exception) {
            if err is not ArgumentException && err is not UriFormatException && err is not IOException { rethrow }
            return rejected()
        }
    }

    private func parse(args IReadOnlyList[string], dir string) ApplicationActivation? {
        let k = args.Count == 0 ? "" : args[0]
        return switch k {
            case "--goo-open-uri": args.Count != 2 ? nil : ApplicationActivation{
                Kind: ApplicationActivationKind.OpenUri, IsInitial: true,
                Target: absUri(args[1]), WorkingDirectory: dir }
            case "--goo-open-documents": readDocs(args, dir)
            case "--goo-notification": args.Count != 2 ? nil : notifUri(absUri(args[1]), dir)
            case _: ApplicationActivation{ IsInitial: true, Arguments: args, WorkingDirectory: dir }
        }
    }

    private func readDocs(args IReadOnlyList[string], dir string) ApplicationActivation? {
        if args.Count < 2 || args.Count - 1 > ApplicationActivation.MaxItems { return nil }
        let docs = [args.Count - 1]Uri
        for i in 0 ... docs.Length {
            let raw = args[i + 1]
            docs[i] = Uri.TryCreate(raw, UriKind.Absolute, out var u) && u != nil
                ? u : Uri(Path.GetFullPath(raw, dir))
        }
        return ApplicationActivation{
            Kind: ApplicationActivationKind.OpenDocuments, IsInitial: true,
            Documents: docs, WorkingDirectory: dir }
    }

    private func absUri(v string) Uri ->
        if Uri.TryCreate(v, UriKind.Absolute, out var t) && t != nil { t }
        else { throw ArgumentException("Absolute activation URI required") }

    private func notifUri(value Uri, dir string) ApplicationActivation {
        if !value.Host.Equals("goo-notification", StringComparison.OrdinalIgnoreCase)
            || value.AbsolutePath != "/activate" || value.Fragment.Length != 0 {
            throw ArgumentException("Unknown notification URI")
        }
        let f = [3]string
        let seen = [3]bool
        for part in value.Query.TrimStart('?').Split('&') {
            let eq = part.IndexOf('=')
            if eq < 0 { throw ArgumentException("Incomplete notification") }
            let idx = switch part.Substring(0, eq) {
                case "id": 0
                case "action": 1
                case "data": 2
                case _: -1
            }
            if idx < 0 || seen[idx] { throw ArgumentException("Unknown or repeated field") }
            seen[idx] = true
            f[idx] = Uri.UnescapeDataString(part.Substring(eq + 1))
        }
        if !seen[0] || !seen[1] || !seen[2] { throw ArgumentException("Incomplete notification") }
        return ApplicationActivation{
            Kind: ApplicationActivationKind.Notification, IsInitial: true,
            NotificationId: f[0], ActionId: f[1], Payload: f[2], WorkingDirectory: dir }
    }
}

internal data struct InstanceScope(LeasePath string, PipeName string) {
    shared {
        private const DarwinUserTmp int32 = 65537

        private func unsup(m string) Exception -> PlatformNotSupportedException(m)

        internal func Create(applicationId string, instanceScope string? = nil) InstanceScope {
            let win = OperatingSystem.IsWindows()
            var root = ""
            var identity = ""
            if win {
                using let user = WindowsIdentity.GetCurrent()
                guard let sid = user.User else { throw unsup("User identity required") }
                using let proc = Process.GetCurrentProcess()
                root = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
                identity = sid.Value + ":" + proc.SessionId.ToString()
            } else if OperatingSystem.IsMacOS() {
                let st = SessionGetInfo(uint32.MaxValue, out var session, out var _)
                if st != 0 { throw unsup("Login session unavailable: " + st.ToString()) }
                root = macTempDir()
                identity = session.ToString()
            } else { root = Environment.GetEnvironmentVariable("XDG_RUNTIME_DIR") ?? "" }
            if !Path.IsPathFullyQualified(root) { throw unsup("Private user runtime dir required") }
            if !win && (File.GetUnixFileMode(root) & UnixFileMode(63)) != UnixFileMode.None {
                throw unsup("User runtime dir must be mode 0700")
            }
            let dir = Path.Combine(root, "goo")
            if win { Directory.CreateDirectory(dir) } else { Directory.CreateDirectory(dir, UnixFileMode(448)) }
            let instScope = instanceScope == nil ? "" : "\n" + instanceScope
            let hash = SHA256.HashData(Encoding.UTF8.GetBytes(applicationId + "\n" + identity + instScope))
            let key = Convert.ToHexString(hash.AsSpan(0, 16))
            return InstanceScope(Path.Combine(dir, key + ".lock"),
                win ? "Goo-" + key : Path.Combine(dir, key + ".pipe"))
        }

        private func macTempDir() string {
            let nLen = Confstr(DarwinUserTmp, nint(0), nuint(0))
            if nLen == nuint(0) || nLen > nuint(4096) { throw unsup("User temp dir unavailable") }
            let buf = Marshal.AllocHGlobal(int32(nLen))
            try {
                if Confstr(DarwinUserTmp, buf, nLen) != nLen { throw unsup("User temp dir changed") }
                return Marshal.PtrToStringUTF8(buf) ?? ""
            } finally { Marshal.FreeHGlobal(buf) }
        }

        @DllImport("/usr/lib/libSystem.B.dylib", EntryPoint: "confstr", SetLastError: true)
        private func Confstr(name int32, buffer nint, length nuint) nuint;
        @DllImport("/System/Library/Frameworks/Security.framework/Security", EntryPoint: "SessionGetInfo")
        private func SessionGetInfo(request uint32, out session uint32, out attributes uint32) int32;
    }
}

internal class InstanceLock : IDisposable {
    private let handle SafeFileHandle
    private let mac bool
    private var disposed bool

    private init(handle SafeFileHandle, mac bool) {
        this.handle = handle
        this.mac = mac
    }

    public func Dispose() {
        if disposed { return }
        disposed = true
        let fd = int32(handle.DangerousGetHandle())
        if mac { MacFlock(fd, 8) } else { LinuxFlock(fd, 8) }
        handle.Dispose()
    }

    shared {
        internal func Acquire(path string) IDisposable? {
            let win = OperatingSystem.IsWindows()
            let mac = OperatingSystem.IsMacOS()
            let wb = mac ? 35 : 11
            var h SafeFileHandle
            try { h = File.OpenHandle(path, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None) }
            catch (err IOException) {
                if (err.HResult & 65535) == (win ? 32 : wb) { return nil }
                rethrow
            }
            if win { return h }
            let fd = int32(h.DangerousGetHandle())
            if (mac ? MacFlock(fd, 6) : LinuxFlock(fd, 6)) == 0 { return InstanceLock(h, mac) }
            let err = Marshal.GetLastPInvokeError()
            h.Dispose()
            if err == wb { return nil }
            throw Win32Exception(err)
        }

        @DllImport("libc.so.6", EntryPoint: "flock", SetLastError: true)
        private func LinuxFlock(descriptor int32, operation int32) int32;
        @DllImport("/usr/lib/libSystem.B.dylib", EntryPoint: "flock", SetLastError: true)
        private func MacFlock(descriptor int32, operation int32) int32;
    }
}

internal class InstancePipe : IDisposable {
    private let pipe NamedPipeServerStream
    private let election IDisposable
    private let lifetime CancellationTokenSource = CancellationTokenSource()
    private let service Task
    private var disposed int32

    private init(pipe NamedPipeServerStream, election IDisposable) {
        this.pipe = pipe
        this.election = election
        service = serveAsync()
    }

    public func Dispose() {
        if Interlocked.Exchange(ref disposed, 1) != 0 { return }
        lifetime.Cancel()
        pipe.Dispose()
        try { service.GetAwaiter().GetResult() }
        finally {
            election.Dispose()
            lifetime.Dispose()
        }
    }

    private async func serveAsync() {
        let tok = lifetime.Token
        try {
            while !tok.IsCancellationRequested {
                await pipe.WaitForConnectionAsync(tok).ConfigureAwait(false)
                try { await serveClientAsync(tok).ConfigureAwait(false) }
                catch (e Exception) {
                    if e is not IOException && e is not ArgumentException
                        && e is not OperationCanceledException { rethrow }
                } finally { if !tok.IsCancellationRequested { pipe.Disconnect() } }
            }
        } catch (e Exception) {
            if e is not OperationCanceledException && e is not ObjectDisposedException
                && e is not IOException && e is not SocketException { rethrow }
        }
    }

    private async func serveClientAsync(token CancellationToken) {
        using let dl = CancellationTokenSource.CreateLinkedTokenSource(token)
        dl.CancelAfter(3000)
        let hdr = [4]uint8
        await pipe.ReadExactlyAsync(hdr.AsMemory(), dl.Token).ConfigureAwait(false)
        let len = BinaryPrimitives.ReadInt32LittleEndian(hdr.AsSpan())
        hdr[0] = 255
        if len > 0 && len <= MaxWireBytes {
            let buf = ArrayPool[uint8].Shared.Rent(len)
            try {
                await pipe.ReadExactlyAsync(buf.AsMemory(0, len), dl.Token).ConfigureAwait(false)
                try { hdr[0] = uint8(Application.PostActivation(decodeWire(buf, len))) }
                catch (e Exception) {
                    if e is not ArgumentException && e is not IOException && e is not FormatException
                        && e is not DecoderFallbackException { rethrow }
                }
            } finally { ArrayPool[uint8].Shared.Return(buf) }
        }
        await pipe.WriteAsync(hdr.AsMemory(0, 1), dl.Token).ConfigureAwait(false)
    }

    shared {
        private const MaxWireBytes int32 = 2 * ApplicationActivation.MaxRequestBytes
        private const WireMagic int32 = 0x324F4F47
        private let utf8 UTF8Encoding = UTF8Encoding(false, true)

        private func isAcquireErr(e Exception) bool ->
            e is OperationCanceledException || e is TimeoutException || e is PlatformNotSupportedException
            || e is IOException || e is UnauthorizedAccessException || e is Win32Exception
            || e is DllNotFoundException || e is EntryPointNotFoundException || e is ArgumentException

        internal async func AcquireAsync(applicationId string, activation ApplicationActivation,
            timeoutMs int32, instanceScope string?) Task[IDisposable?] {
            if String.IsNullOrWhiteSpace(applicationId) || utf8.GetByteCount(applicationId) > 255 {
                throw ArgumentException("Identity must be 1..255 UTF-8 bytes", "applicationId")
            }
            ArgumentNullException.ThrowIfNull(activation)
            if timeoutMs <= 0 { throw ArgumentOutOfRangeException("timeoutMilliseconds") }
            if !OperatingSystem.IsWindows() && !OperatingSystem.IsMacOS()
                && (!OperatingSystem.IsLinux() || OperatingSystem.IsAndroid()) { return nil }
            var election IDisposable?
            try {
                var native = Array.Empty[ApplicationActivation]()
                if OperatingSystem.IsMacOS()
                    && Application.PrepareNativeApplicationActivation(out native) != WindowOperationResult.Accepted {
                    return nil
                }
                let addr = InstanceScope.Create(applicationId, instanceScope)
                let opts = PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly
                election = InstanceLock.Acquire(addr.LeasePath)
                if let owned = election {
                    let srv = NamedPipeServerStream(addr.PipeName, PipeDirection.InOut, 1,
                        PipeTransmissionMode.Byte, opts)
                    let lease = InstancePipe(srv, owned)
                    election = nil
                    return lease
                }
                await forwardAsync(addr.PipeName, opts, native, activation, timeoutMs).ConfigureAwait(false)
                return nil
            } catch (e Exception) {
                if !isAcquireErr(e) { rethrow }
                return nil
            } finally { election?.Dispose() }
        }

        private async func forwardAsync(pipeName string, opts PipeOptions,
            native []ApplicationActivation, activation ApplicationActivation, timeoutMs int32) {
            using let dl = CancellationTokenSource(timeoutMs)
            let tok = OperatingSystem.IsLinux()
                ? Environment.GetEnvironmentVariable("XDG_ACTIVATION_TOKEN") : nil
            let items = native.Length == 0 ? []ApplicationActivation{ activation } : native
            let hdr = [4]uint8
            for item in items {
                using let data = encodeWire(item, tok)
                using let cli = NamedPipeClientStream(".", pipeName, PipeDirection.InOut, opts)
                await cli.ConnectAsync(timeoutMs, dl.Token).ConfigureAwait(false)
                BinaryPrimitives.WriteInt32LittleEndian(hdr.AsSpan(), int32(data.Length))
                await cli.WriteAsync(hdr.AsMemory(), dl.Token).ConfigureAwait(false)
                let pay = data.GetBuffer().AsMemory(0, int32(data.Length))
                await cli.WriteAsync(pay, dl.Token).ConfigureAwait(false)
                await cli.ReadExactlyAsync(hdr.AsMemory(0, 1), dl.Token).ConfigureAwait(false)
                if hdr[0] != uint8(ActivationPostStatus.Accepted) { return }
            }
        }

        private func encodeWire(v ApplicationActivation, nativeToken string?) MemoryStream {
            let copy = ApplicationActivation{
                Kind: v.Kind, IsInitial: v.IsInitial, Target: v.Target, Documents: v.Documents,
                Arguments: v.Arguments, WorkingDirectory: v.WorkingDirectory,
                NotificationId: v.NotificationId, ActionId: v.ActionId, Payload: v.Payload,
                NativeActivationToken: nativeToken }
            if !copy.TrySnapshot(out var _) { throw ArgumentException("Activation exceeds limits") }
            let stream = MemoryStream()
            using let w = BinaryWriter(stream, utf8, true)
            w.Write(WireMagic)
            w.Write(int32(v.Kind))
            w.Write(v.Target?.OriginalString ?? "")
            w.Write(v.Documents.Count)
            for d in v.Documents { w.Write(d.OriginalString) }
            w.Write(v.Arguments.Count)
            for a in v.Arguments { w.Write(a) }
            for s in []string{ v.WorkingDirectory, v.NotificationId, v.ActionId, v.Payload } { w.Write(s) }
            w.Write(nativeToken != nil)
            if let tok = nativeToken { w.Write(tok) }
            w.Flush()
            return stream
        }

        private func decodeWire(data []uint8, length int32) ApplicationActivation {
            using let ms = MemoryStream(data, 0, length, false)
            using let r = BinaryReader(ms, utf8, false)
            if r.ReadInt32() != WireMagic { throw InvalidDataException("Unknown activation format") }
            let k = r.ReadInt32()
            if k < int32(ApplicationActivationKind.Launch) || k > int32(ApplicationActivationKind.Notification) {
                throw InvalidDataException("Unknown activation kind")
            }
            let t = r.ReadString()
            let docs = [readCount(r)]Uri
            for i in 0 ... docs.Length { docs[i] = readUri(r.ReadString()) }
            let args = [readCount(r)]string
            for i in 0 ... args.Length { args[i] = r.ReadString() }
            let s = []string{ r.ReadString(), r.ReadString(), r.ReadString(), r.ReadString() }
            let tok string? = r.ReadBoolean() ? r.ReadString() : nil
            if ms.Position != int64(length) { throw InvalidDataException("Unexpected activation fields") }
            let rk = k == int32(ApplicationActivationKind.Launch)
                ? ApplicationActivationKind.Arguments : ApplicationActivationKind(k)
            return ApplicationActivation{
                Kind: rk, IsInitial: false, Target: t.Length == 0 ? nil : readUri(t),
                Documents: docs, Arguments: args, WorkingDirectory: s[0], NotificationId: s[1],
                ActionId: s[2], Payload: s[3], NativeActivationToken: tok }
        }

        private func readCount(r BinaryReader) int32 {
            let n = r.ReadInt32()
            if n < 0 || n > ApplicationActivation.MaxItems { throw InvalidDataException("Too many items") }
            return n
        }

        private func readUri(v string) Uri ->
            if Uri.TryCreate(v, UriKind.Absolute, out var t) && t != nil { t }
            else { throw InvalidDataException("Activation URIs must be absolute") }
    }
}
