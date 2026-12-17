package Goo

import System
import System.Buffers.Binary
import System.Collections.Generic
import System.Globalization
import System.IO
import System.Linq
import System.Net.Sockets
import System.Runtime.InteropServices
import System.Text
import System.Threading
import System.Threading.Channels
import System.Threading.Tasks

internal open class DBusException : Exception {
  internal init(m string): base(m) { }
  internal init(m string, i Exception): base(m, i) { }
}
internal class DBusConnectionException : DBusException {
  internal init(m string): base(m) { }
  internal init(m string, i Exception): base(m, i) { }
}
internal class DBusMessageException(m string) : DBusException(m) { }
internal class DBusErrorReplyException(name string, msg string, seq int64 = 0L)
  : DBusException(string.IsNullOrEmpty(msg) ? name : name + ": " + msg) {
  internal let ErrorName string = name
  internal let ErrorMessage string = msg
  internal let WireSeq int64 = seq
}

internal data struct DBusMessage(
  MessageType uint8, Flags uint8, Serial uint32, ReplySerial uint32,
  Path string, Interface string, Member string, ErrorName string, Destination string,
  Sender string, Signature string, Body []uint8, LittleEndian bool, WireSeq int64
) {
  internal func Reader() DBusReader -> DBusReader(Body, Body.Length, LittleEndian)
}

internal sealed class DBusWriter(capacity int32 = 256) {
  private var buf []uint8 = [Math.Max(capacity, 16)]uint8
  private var pos int32

  private func Ensure(extra int32) {
    if pos + extra > buf.Length { Array.Resize(ref buf, Math.Max(buf.Length * 2, pos + extra)) }
  }

  internal func A(a int32) DBusWriter {
    let pad = a > 1 ? DBusWire.AlignUp(pos, a) - pos : 0
    if pad > 0 {
      Ensure(pad)
      Array.Clear(buf, pos, pad)
      pos += pad
    }
    return this
  }

  internal func B(v uint8) DBusWriter {
    Ensure(1)
    buf[pos++] = v
    return this
  }

  internal func Bool(v bool) DBusWriter -> U(v ? 1u : 0u)
  internal func I(v int32) DBusWriter -> U(unchecked(uint32(v)))

  internal func U(v uint32) DBusWriter {
    A(4)
    Ensure(4)
    BinaryPrimitives.WriteUInt32LittleEndian(buf.AsSpan(pos, 4), v)
    pos += 4
    return this
  }

  internal func S(v string) DBusWriter -> WriteZ(v, Encoding.UTF8, false)
  internal func Sig(v string) DBusWriter -> WriteZ(v, Encoding.ASCII, true)
  internal func VS(v string) DBusWriter -> Sig("s").S(v)
  internal func VU(v uint32) DBusWriter -> Sig("u").U(v)
  internal func VI(v int32) DBusWriter -> Sig("i").I(v)
  internal func VB(v bool) DBusWriter -> Sig("b").Bool(v)
  internal func Dict(k string, sig string) DBusWriter -> A(8).S(k).Sig(sig)
  internal func DS(k string, v string) DBusWriter -> Dict(k, "s").S(v)
  internal func DB(k string, v bool) DBusWriter -> Dict(k, "b").Bool(v)

  private func WriteZ(v string, enc Encoding, isSig bool) DBusWriter {
    let n = enc.GetByteCount(v)
    if n > (isSig ? 255 : DBusWire.MaxArrayLength) { throw DBusMessageException("D-Bus text too long") }
    if isSig { B(uint8(n)) } else { U(uint32(n)) }
    Ensure(n + 1)
    if n > 0 { pos += enc.GetBytes(v.AsSpan(), buf.AsSpan(pos, n)) }
    buf[pos++] = uint8(0)
    return this
  }

  internal func Arr(align int32, body Action) DBusWriter {
    A(4)
    let off = pos
    U(0u).A(align)
    let start = pos
    body()
    let n = pos - start
    if n < 0 || n > DBusWire.MaxArrayLength { throw DBusMessageException("D-Bus array too long") }
    BinaryPrimitives.WriteUInt32LittleEndian(buf.AsSpan(off, 4), uint32(n))
    return this
  }

  internal func Bytes(v []uint8) DBusWriter {
    if v.Length > DBusWire.MaxArrayLength { throw DBusMessageException("D-Bus byte array too long") }
    return U(uint32(v.Length)).Raw(v)
  }

  internal func IArr(v []int32) DBusWriter -> Arr(4, () -> { for x in v { I(x) } })
  internal func SArr(v []string) DBusWriter -> Arr(4, () -> { for x in v { S(x) } })

  internal func Raw(bytes []uint8) DBusWriter {
    if bytes.Length == 0 { return this }
    Ensure(bytes.Length)
    Array.Copy(bytes, 0, buf, pos, bytes.Length)
    pos += bytes.Length
    return this
  }

  internal func ToArray() []uint8 -> buf.AsSpan(0, pos).ToArray()
}

internal sealed class DBusReader(buffer []uint8, length int32, littleEndian bool = true) {
  private var pos int32
  internal prop Position int32 { get -> pos }

  private func Bad(m string) Exception -> DBusMessageException(m)

  private func Take(n int32) ReadOnlySpan[uint8] {
    A(n)
    if n < 0 || n > length - pos { throw Bad("Unexpected end of D-Bus message") }
    let s = buffer.AsSpan(pos, n)
    pos += n
    return s
  }

  internal func A(a int32) {
    if a <= 1 { return }
    let aligned = DBusWire.AlignUp(pos, a)
    if aligned > length { throw Bad("Unexpected end during alignment") }
    pos = aligned
  }

  internal func B() uint8 -> Take(1)[0]
  internal func I() int32 -> unchecked(int32(U()))
  internal func S() string -> Encoding.UTF8.GetString(Span())
  internal func Sig() string -> Encoding.ASCII.GetString(ReadZ(int32(B())))
  internal func HasNext(end int32) bool -> pos < end
  internal func SkipVar() -> Skip(Sig(), 1)
  internal func Dict(onEntry Action[string]) {
    let end = Arr(8)
    while HasNext(end) {
      A(8)
      onEntry(S())
    }
  }

  internal func Bool() bool {
    let v = U()
    return v <= 1u ? v != 0u : throw Bad("Invalid D-Bus boolean")
  }

  internal func U() uint32 {
    let s = Take(4)
    return littleEndian
      ? BinaryPrimitives.ReadUInt32LittleEndian(s) : BinaryPrimitives.ReadUInt32BigEndian(s)
  }

  internal func D() float64 {
    let s = Take(8)
    return BitConverter.Int64BitsToDouble(littleEndian
      ? BinaryPrimitives.ReadInt64LittleEndian(s) : BinaryPrimitives.ReadInt64BigEndian(s))
  }

  internal func Span() ReadOnlySpan[uint8] {
    let n = U()
    if n > uint32(DBusWire.MaxArrayLength) { throw Bad("D-Bus string too long") }
    return ReadZ(int32(n))
  }

  internal func UnwrapSig() string {
    var sig = Sig()
    var d = 0
    while sig == "v" && d++ < 8 { sig = Sig() }
    return sig
  }

  private func ReadZ(n int32) ReadOnlySpan[uint8] {
    if length - pos < 1 || n > length - pos - 1 || buffer[pos + n] != uint8(0) {
      throw Bad("Invalid D-Bus NUL string")
    }
    let s = ReadOnlySpan[uint8](buffer, pos, n)
    pos += n + 1
    return s
  }

  internal func Arr(align int32) int32 {
    let n = U()
    if n > uint32(DBusWire.MaxArrayLength) { throw Bad("D-Bus array too long") }
    A(align)
    if int32(n) > length - pos { throw Bad("Truncated D-Bus array") }
    return pos + int32(n)
  }

  internal func IArr() []int32 {
    let end = Arr(4)
    if ((end - pos) & 3) != 0 { throw Bad("Invalid int32 array length") }
    let res = [(end - pos) >> 2]int32
    for i in 0 ... res.Length { res[i] = I() }
    return res
  }

  internal func SArr() []string {
    let end = Arr(4)
    if pos == end { return Array.Empty[string]() }
    let list = List[string]()
    while pos < end { list.Add(S()) }
    if pos != end { throw Bad("Invalid string array framing") }
    return list.ToArray()
  }

  internal func Skip(sig string, depth int32 = 0) {
    if depth > 64 { throw Bad("D-Bus variant nesting limit") }
    var i = 0
    Walk(sig, ref i, depth, true)
    if i != sig.Length { throw Bad("Trailing signature chars") }
  }

  private func Walk(sig string, ref i int32, depth int32, read bool) {
    if depth > 64 || i >= sig.Length { throw Bad("Invalid D-Bus signature") }
    let ch = sig[i++]
    switch ch {
      case 'y' or 'n' or 'q' or 'i' or 'u' or 'h' or 'x' or 't' or 'd' {
        if read { Take(DBusWire.ElemAlign(ch)) }
      }
      case 'b' { if read { Bool() } }
      case 's' or 'o' { if read { Span() } }
      case 'g' { if read { Sig() } }
      case 'v' { if read { Skip(Sig(), depth + 1) } }
      case 'a' {
        if i >= sig.Length { throw Bad("Incomplete array signature") }
        let end = read ? Arr(DBusWire.ElemAlign(sig[i])) : pos
        Walk(sig, ref i, depth + 1, false)
        pos = end
      }
      case '(' {
        if read { A(8) }
        var c = 0
        while i < sig.Length && sig[i] != ')' {
          Walk(sig, ref i, depth + 1, read)
          c++
        }
        if c == 0 || i >= sig.Length { throw Bad("Invalid struct signature") }
        i++
      }
      case '{' {
        if read { A(8) }
        if !read && (i >= sig.Length || "ybnqiuxtdhsog".IndexOf(sig[i]) < 0) {
          throw Bad("Dict key not basic")
        }
        Walk(sig, ref i, depth + 1, read)
        Walk(sig, ref i, depth + 1, read)
        if i >= sig.Length || sig[i] != '}' { throw Bad("Invalid dict signature") }
        i++
      }
      default { throw Bad("Unsupported signature type") }
    }
  }
}

internal shared class DBusWire {
  internal const ErrPfx string = "org.freedesktop.DBus.Error."
  internal const MethodCall uint8 = 1
  internal const MethodReturn uint8 = 2
  internal const Error uint8 = 3
  internal const Signal uint8 = 4
  internal const FlagNone uint8 = 0
  internal const FlagNoReplyExpected uint8 = 1
  internal const FlagNoAutoStart uint8 = 2
  internal const MaxArrayLength int32 = 67108864
  internal const MaxMessageLength int32 = 134217728

  internal func AlignUp(off int32, align int32) int32 -> (off + align - 1) & ~(align - 1)

  internal func IsUnsupported(n string) bool -> switch n {
    case ErrPfx + "UnknownMethod" or ErrPfx + "UnknownInterface" or ErrPfx + "NotSupported"
      or ErrPfx + "ServiceUnknown" or ErrPfx + "NameHasNoOwner": true
    default: false
  }

  internal func ElemAlign(ch char) int32 -> switch ch {
    case '(' or '{' or 'x' or 't' or 'd': 8
    case 'b' or 'i' or 'u' or 'h' or 's' or 'o' or 'a': 4
    case 'n' or 'q': 2
    case 'y' or 'g' or 'v': 1
    default: throw DBusMessageException("Unsupported element type")
  }

  internal func EncodeMessage(kind uint8, flags uint8, serial uint32, path string, iface string,
    member string, err string, reply uint32, dest string, sig string, body []uint8) []uint8 {
    let w = DBusWriter(160 + body.Length)
      .Raw([]uint8{ uint8('l'), kind, flags, uint8(1) }).U(uint32(body.Length)).U(serial)
    w.Arr(8, () -> {
      for h in [](uint8, string, string){
        (uint8(1), "o", path), (uint8(2), "s", iface), (uint8(3), "s", member),
        (uint8(4), "s", err), (uint8(6), "s", dest), (uint8(8), "g", sig),
      } {
        if h.Item3.Length == 0 { continue }
        w.A(8).B(h.Item1).Sig(h.Item2)
        if h.Item2 == "g" { w.Sig(h.Item3) } else { w.S(h.Item3) }
      }
      if reply != 0u { w.A(8).B(uint8(5)).VU(reply) }
    })
    return w.A(8).Raw(body).ToArray()
  }

  internal func DecodeHeader(pfx []uint8, fields []uint8, len int32, body []uint8, seq int64,
    le bool) DBusMessage {
    if pfx[3] != uint8(1) { throw DBusMessageException("Unsupported D-Bus protocol version") }
    let strs = []string{ "", "", "", "", "", "", "", "", "" }
    var reply = 0u
    let r = DBusReader(fields, len, le)
    while r.Position < len {
      r.A(8)
      let c = int32(r.B())
      let fs = r.Sig()
      if c == 5 && fs == "u" { reply = r.U() }
      else if c == 8 && fs == "g" { strs[8] = r.Sig() }
      else if (c == 1 && fs == "o") || ((c == 2 || c == 3 || c == 4 || c == 6 || c == 7) && fs == "s") {
        strs[c] = r.S()
      } else { r.Skip(fs) }
    }
    return DBusMessage(pfx[1], pfx[2], ReadU32(pfx, 8, le), reply,
      strs[1], strs[2], strs[3], strs[4], strs[6], strs[7], strs[8], body, le, seq)
  }

  internal func ReadU32(b []uint8, off int32, le bool) uint32 ->
    le ? BinaryPrimitives.ReadUInt32LittleEndian(b.AsSpan(off, 4))
       : BinaryPrimitives.ReadUInt32BigEndian(b.AsSpan(off, 4))
}

internal shared class DBusAddress {
  internal prop Session string? {
    get {
      let env = Environment.GetEnvironmentVariable("DBUS_SESSION_BUS_ADDRESS")
      if !string.IsNullOrEmpty(env) { return env }
      return RuntimePath() is string p && Path.Exists(p) ? "unix:path=" + p : nil
    }
  }

  private func RuntimePath() string? {
    let dir = Environment.GetEnvironmentVariable("XDG_RUNTIME_DIR")
    if !string.IsNullOrEmpty(dir) { return Path.Combine(dir, "bus") }
    return PlatOs.Lin ? "/run/user/" + GetEffectiveUid().ToString(CultureInfo.InvariantCulture) + "/bus" : nil
  }

  internal func ParseEndpoints(address string) []UnixDomainSocketEndPoint {
    let list = List[UnixDomainSocketEndPoint]()
    for raw in address.Split(';') {
      let entry = raw.Trim()
      if !entry.StartsWith("unix:", StringComparison.Ordinal) { continue }
      var path = ""
      var abs = ""
      var runtime = false
      for pair in entry.Substring(5).Split(',') {
        let eq = pair.IndexOf('=')
        if eq <= 0 { continue }
        let k = pair.Substring(0, eq)
        let v = Uri.UnescapeDataString(pair.Substring(eq + 1))
        if k == "path" { path = v }
        else if k == "abstract" { abs = v }
        else if k == "runtime" && v == "yes" { runtime = true }
      }
      let target = path.Length > 0 ? path : abs.Length > 0 ? "\0" + abs : runtime ? RuntimePath() : nil
      if let t = target { list.Add(UnixDomainSocketEndPoint(t)) }
    }
    return list.ToArray()
  }

  @DllImport("libc", EntryPoint: "geteuid") internal func GetEffectiveUid() uint32;
}

internal data struct DBusMatchRule(
  Sender string? = nil, Path string? = nil, Interface string? = nil,
  Member string? = nil, Arg0 string? = nil
) {
  internal func ToRuleString() string {
    let sb = StringBuilder(128).Append("type='signal'")
    for p in [](string, string?){
      ("sender", Sender), ("interface", Interface), ("member", Member), ("path", Path), ("arg0", Arg0),
    } {
      if let v = p.Item2 && v.Length != 0 {
        sb.Append(',').Append(p.Item1).Append("='").Append(v.Replace("'", "'\\''")).Append('\'')
      }
    }
    return sb.ToString()
  }

  internal func Matches(msg DBusMessage) bool {
    if msg.MessageType != DBusWire.Signal
      || (!string.IsNullOrEmpty(Path) && msg.Path != Path)
      || (!string.IsNullOrEmpty(Interface) && msg.Interface != Interface)
      || (!string.IsNullOrEmpty(Member) && msg.Member != Member) { return false }
    if let s = Sender && s.Length != 0 && (s[0] == ':' || s == "org.freedesktop.DBus") && msg.Sender != s {
      return false
    }
    if let a0 = Arg0 && a0.Length != 0 {
      if msg.Signature.Length == 0 || (msg.Signature[0] != 's' && msg.Signature[0] != 'o') { return false }
      try { return msg.Reader().S() == a0 } catch (_ DBusMessageException) { return false }
    }
    return true
  }
}

internal interface IDBusPathHandler {
  prop Path string { get; }
  prop HandlesChildPaths bool { get; }
  func HandleMethod(context DBusMethodContext);
}

internal sealed class DBusMethodContext(client DBusClient, request DBusMessage) {
  internal let Request DBusMessage = request
  private var replied bool
  internal prop Replied bool { get -> replied }

  private func Begin() bool {
    if replied { return false }
    replied = true
    return (Request.Flags & DBusWire.FlagNoReplyExpected) == uint8(0)
  }

  internal func Reply(sig string, body []uint8) {
    if Begin() { client.SendReply(Request.Serial, Request.Sender, sig, body) }
  }
  internal func Reply(sig string, w DBusWriter) -> Reply(sig, w.ToArray())
  internal func ReplyEmpty() -> Reply("", Array.Empty[uint8]())
  internal func ReplyError(name string, msg string = "") {
    if Begin() { client.SendErrorReply(Request.Serial, Request.Sender, name, msg) }
  }
  internal func ReplyUnknownMethodError() ->
    ReplyError(DBusWire.ErrPfx + "UnknownMethod",
      "Unknown method: " + Request.Interface + "." + Request.Member)
}

internal sealed class DBusSubscription(client DBusClient, rule DBusMatchRule,
  ruleStr string, handler Action[DBusMessage]) : IDisposable {
  internal let Rule DBusMatchRule = rule
  internal let RuleString string = ruleStr
  internal let Handler Action[DBusMessage] = handler
  private var disposed int32
  public func Dispose() {
    if Interlocked.Exchange(ref disposed, 1) == 0 { client.RemoveSubscription(this) }
  }
}

internal sealed class DBusNameOwnerWatcher(client DBusClient, name string) : IDisposable {
  private let gate object = Object()
  private var sub IDisposable?
  private var curOwner string?
  private var lastSeq int64 = -1L
  private var cts CancellationTokenSource = CancellationTokenSource()
  private var waiter TaskCompletionSource[string]?
  private var failure Exception?
  private var disposed bool

  internal func Attach(v IDisposable) { lock gate { if disposed { v.Dispose() } else { sub = v } } }
  internal func GetCurrentOwner() string? { lock gate { return curOwner } }
  internal func GetOwnerChangedCancellationToken(expected string) CancellationToken {
    lock gate {
      return disposed || failure != nil || curOwner != expected ? CancellationToken(true) : cts.Token
    }
  }

  internal func WaitForOwnerAsync(token CancellationToken) Task[string] {
    lock gate {
      if disposed { return Task.FromException[string](ObjectDisposedException("DBusNameOwnerWatcher")) }
      if let err = failure { return Task.FromException[string](err) }
      if let owner = curOwner { return Task.FromResult(owner) }
      waiter ??= TaskCompletionSource[string](TaskCreationOptions.RunContinuationsAsynchronously)
      return waiter!!.Task.WaitAsync(token)
    }
  }

  internal func OnSignal(msg DBusMessage) {
    try {
      let r = msg.Reader()
      if r.S() != name { return }
      r.S()
      let owner = r.S()
      Apply(owner.Length == 0 ? nil : owner, msg.WireSeq, true)
    } catch (_ DBusMessageException) { }
  }

  internal func Apply(next string?, seq int64, cancelOnChange bool) {
    var oldCts CancellationTokenSource?
    var done TaskCompletionSource[string]?
    lock gate {
      if disposed || seq <= lastSeq { return }
      lastSeq = seq
      if !cancelOnChange || next != curOwner {
        curOwner = next
        if cancelOnChange {
          oldCts = cts
          cts = CancellationTokenSource()
        }
        if next != nil {
          done = waiter
          waiter = nil
        }
      }
    }
    oldCts?.Cancel()
    if let active = next { done?.TrySetResult(active) }
  }

  internal func Terminate(err Exception, isDispose bool) {
    var oldSub IDisposable?
    var oldCts CancellationTokenSource?
    var fail TaskCompletionSource[string]?
    lock gate {
      if disposed || (!isDispose && failure != nil) { return }
      if isDispose {
        disposed = true
        oldSub = sub
        sub = nil
      } else { failure = err }
      oldCts = cts
      fail = waiter
      waiter = nil
    }
    if isDispose { client.RemoveWatcher(this) }
    oldSub?.Dispose()
    oldCts?.Cancel()
    fail?.TrySetException(err)
  }

  public func Dispose() -> Terminate(ObjectDisposedException("DBusNameOwnerWatcher"), true)
}

internal sealed class DBusClient(address string, onDisconnected Action[Exception]? = nil) : IDisposable {
  private let gate object = Object()
  private let stop CancellationTokenSource = CancellationTokenSource()
  private let outbound Channel[[]uint8] =
    Channel.CreateUnbounded[[]uint8](UnboundedChannelOptions{ SingleReader: true })
  private let dispatch Channel[DBusMessage] = Channel.CreateUnbounded[DBusMessage](
    UnboundedChannelOptions{ SingleReader: true, SingleWriter: true })
  private let pending Dictionary[uint32, TaskCompletionSource[DBusMessage]] =
    Dictionary[uint32, TaskCompletionSource[DBusMessage]]()
  private let handlers List[IDBusPathHandler] = List[IDBusPathHandler]()
  private let subs List[DBusSubscription] = List[DBusSubscription]()
  private let watchers List[DBusNameOwnerWatcher] = List[DBusNameOwnerWatcher]()
  private var socket Socket?
  private var uniqueName string = ""
  private var nextSerial int32
  private var wireSeq int64
  private var connected int32
  private var failed int32
  private var disposed int32

  internal prop UniqueName string { get -> uniqueName }
  internal prop IsConnected bool {
    get -> Volatile.Read(in connected) != 0 && Volatile.Read(in failed) == 0
      && Volatile.Read(in disposed) == 0
  }

  internal async func ConnectAsync(cancellationToken CancellationToken = default(CancellationToken)) Task {
    ObjectDisposedException.ThrowIf(Volatile.Read(in disposed) != 0, "DBusClient")
    let eps = DBusAddress.ParseEndpoints(address)
    if eps.Length == 0 { throw DBusConnectionException("No Unix socket endpoint in D-Bus address") }
    var sock Socket?
    var lastErr Exception?
    for ep in eps {
      let c = Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified)
      try {
        await c.ConnectAsync(ep, cancellationToken).ConfigureAwait(false)
        sock = c
        break
      } catch (err Exception) {
        c.Dispose()
        if err is OperationCanceledException { rethrow }
        lastErr = err
      }
    }
    if sock == nil {
      throw DBusConnectionException("Failed to connect to D-Bus",
        lastErr ?? InvalidOperationException("Connection failed"))
    }
    try {
      let ns = NetworkStream(sock, false)
      await AuthenticateAsync(ns, cancellationToken).ConfigureAwait(false)
      socket = sock
      let tok = stop.Token
      Volatile.Write(ref connected, 1)
      let _ = WriteLoopAsync(ns, tok)
      let _ = ReadLoopAsync(ns, tok)
      let _ = DispatchLoopAsync(tok)
      uniqueName = (await CallAsync(Bus, BusPath, Bus, "Hello",
        cancellationToken: cancellationToken).ConfigureAwait(false)).Reader().S()
    } catch (err Exception) {
      Dispose()
      if err is DBusException || err is OperationCanceledException { rethrow }
      throw DBusConnectionException("Failed to initialize D-Bus session", err)
    }
  }

  internal func AddMethodHandler(h IDBusPathHandler) { lock gate { handlers.Add(h) } }

  internal async func CallAsync(dest string, path string, iface string, member string,
    sig string = "", body []?uint8 = nil, flags uint8 = DBusWire.FlagNone,
    cancellationToken CancellationToken = default(CancellationToken)) Task[DBusMessage] {
    let serial = NextSerial()
    let pkt = DBusWire.EncodeMessage(DBusWire.MethodCall, flags, serial,
      path, iface, member, "", 0u, dest, sig, body ?? Array.Empty[uint8]())
    let tcs = TaskCompletionSource[DBusMessage](TaskCreationOptions.RunContinuationsAsynchronously)
    lock gate {
      ObjectDisposedException.ThrowIf(Volatile.Read(in disposed) != 0, "DBusClient")
      if !IsConnected { throw DBusConnectionException("D-Bus connection is not open") }
      pending[serial] = tcs
    }
    if !outbound.Writer.TryWrite(pkt) {
      lock gate { pending.Remove(serial) }
      throw DBusConnectionException("D-Bus connection is closed")
    }
    using let _ = cancellationToken.CanBeCanceled
      ? cancellationToken.Register(() -> TakePending(serial)?.TrySetCanceled(cancellationToken))
      : default(CancellationTokenRegistration)
    return await tcs.Task.ConfigureAwait(false)
  }

  internal func TrySendSignal(path string, iface string, member string,
    sig string = "", body []?uint8 = nil, dest string = "") bool ->
    Enqueue(DBusWire.Signal, DBusWire.FlagNone, path, iface, member, "", 0u,
      dest, sig, body ?? Array.Empty[uint8]())

  internal func AddMatchAsync(sender string?, path string?, iface string?, member string?,
    handler Action[DBusMessage], arg0 string? = nil) Task[IDisposable] ->
    AddMatchAsync(DBusMatchRule(sender, path, iface, member, arg0), handler)

  internal async func AddMatchAsync(rule DBusMatchRule, handler Action[DBusMessage]) Task[IDisposable] {
    let rs = rule.ToRuleString()
    let sub = DBusSubscription(this, rule, rs, handler)
    lock gate {
      ObjectDisposedException.ThrowIf(Volatile.Read(in disposed) != 0, "DBusClient")
      subs.Add(sub)
    }
    try {
      let _ = await CallAsync(Bus, BusPath, Bus, "AddMatch", "s", StrBody(rs)).ConfigureAwait(false)
      return sub
    } catch (_ Exception) {
      lock gate { subs.Remove(sub) }
      rethrow
    }
  }

  internal async func TryRequestNameAsync(name string, flags uint32 = 0u) Task[bool] {
    let r = (await CallAsync(Bus, BusPath, Bus, "RequestName", "su",
      DBusWriter(name.Length + 16).S(name).U(flags).ToArray()).ConfigureAwait(false)).Reader().U()
    return r == 1u || r == 4u
  }

  internal async func WatchNameOwnerAsync(name string) Task[DBusNameOwnerWatcher] {
    let watcher = DBusNameOwnerWatcher(this, name)
    lock gate {
      ObjectDisposedException.ThrowIf(Volatile.Read(in disposed) != 0, "DBusClient")
      watchers.Add(watcher)
    }
    try {
      watcher.Attach(await AddMatchAsync(Bus, BusPath, Bus, "NameOwnerChanged", watcher.OnSignal, name)
        .ConfigureAwait(false))
      try {
        let reply = await CallAsync(Bus, BusPath, Bus, "GetNameOwner", "s", StrBody(name))
          .ConfigureAwait(false)
        let owner = reply.Reader().S()
        watcher.Apply(owner.Length == 0 ? nil : owner, reply.WireSeq, false)
      } catch (err DBusErrorReplyException) when (err.ErrorName == DBusWire.ErrPfx + "NameHasNoOwner") {
        watcher.Apply(nil, err.WireSeq, false)
      }
      return watcher
    } catch (_ Exception) {
      watcher.Dispose()
      rethrow
    }
  }

  internal func SendReply(replySerial uint32, dest string, sig string, body []uint8) {
    Enqueue(DBusWire.MethodReturn, DBusWire.FlagNone, "", "", "", "", replySerial, dest, sig, body)
  }

  internal func SendErrorReply(replySerial uint32, dest string, errName string, errMsg string) {
    let has = errMsg.Length != 0
    Enqueue(DBusWire.Error, DBusWire.FlagNone, "", "", "", errName, replySerial, dest,
      has ? "s" : "", has ? StrBody(errMsg) : Array.Empty[uint8]())
  }

  internal func RemoveSubscription(sub DBusSubscription) {
    lock gate { if !subs.Remove(sub) { return } }
    Enqueue(DBusWire.MethodCall, DBusWire.FlagNoReplyExpected, BusPath, Bus,
      "RemoveMatch", "", 0u, Bus, "s", StrBody(sub.RuleString))
  }

  internal func RemoveWatcher(w DBusNameOwnerWatcher) { lock gate { watchers.Remove(w) } }

  public func Dispose() {
    if Interlocked.Exchange(ref disposed, 1) != 0 { return }
    Interlocked.Exchange(ref failed, 1)
    Shutdown(ObjectDisposedException("DBusClient"), true)
  }

  private func Enqueue(kind uint8, flags uint8, path string, iface string, member string,
    err string, reply uint32, dest string, sig string, body []uint8) bool ->
    IsConnected && outbound.Writer.TryWrite(
      DBusWire.EncodeMessage(kind, flags, NextSerial(), path, iface, member, err, reply, dest, sig, body))

  private func NextSerial() uint32 {
    let v = uint32(Interlocked.Increment(ref nextSerial))
    return v != 0u ? v : uint32(Interlocked.Increment(ref nextSerial))
  }

  private func TakePending(serial uint32) TaskCompletionSource[DBusMessage]? {
    lock gate { return pending.Remove(serial, out let item) ? item : nil }
  }

  private func Shutdown(err Exception, clearAll bool) {
    outbound.Writer.TryComplete()
    dispatch.Writer.TryComplete()
    var pList []TaskCompletionSource[DBusMessage]
    var wList []DBusNameOwnerWatcher
    lock gate {
      pList = pending.Values.ToArray()
      pending.Clear()
      wList = watchers.ToArray()
      if clearAll {
        watchers.Clear()
        subs.Clear()
        handlers.Clear()
      }
    }
    try { stop.Cancel() } catch (_ ObjectDisposedException) { }
    if let sock = socket {
      if clearAll { try { sock.Shutdown(SocketShutdown.Both) } catch (_ Exception) { } }
      try { sock.Dispose() } catch (_ Exception) { }
    }
    for item in pList { item.TrySetException(err) }
    for w in wList { w.Terminate(err, false) }
  }

  private func Fail(cause Exception) {
    if Interlocked.Exchange(ref failed, 1) != 0 { return }
    let err = cause is DBusConnectionException ? cause : DBusConnectionException("D-Bus lost", cause)
    Shutdown(err, false)
    if Volatile.Read(in disposed) == 0 { try { onDisconnected?.Invoke(err) } catch (_ Exception) { } }
  }

  private async func WriteLoopAsync(ns NetworkStream, tok CancellationToken) Task {
    try {
      while await outbound.Reader.WaitToReadAsync(tok).ConfigureAwait(false) {
        while outbound.Reader.TryRead(out let pkt) { await ns.WriteAsync(pkt, tok).ConfigureAwait(false) }
      }
    } catch (_ OperationCanceledException) { } catch (err Exception) { Fail(err) }
  }

  private async func ReadLoopAsync(ns NetworkStream, tok CancellationToken) Task {
    let pfx = [16]uint8
    try {
      while !tok.IsCancellationRequested {
        await ns.ReadExactlyAsync(pfx, tok).ConfigureAwait(false)
        let le = pfx[0] == uint8('l')
        if !le && pfx[0] != uint8('B') { throw DBusMessageException("Invalid D-Bus endianness") }
        let bodyLen = DBusWire.ReadU32(pfx, 4, le)
        let fieldsLen = DBusWire.ReadU32(pfx, 12, le)
        if fieldsLen > uint32(DBusWire.MaxArrayLength) || bodyLen > uint32(DBusWire.MaxMessageLength) {
          throw DBusMessageException("D-Bus message too large")
        }
        let padLen = DBusWire.AlignUp(int32(fieldsLen), 8)
        let fields = padLen == 0 ? Array.Empty[uint8]() : [padLen]uint8
        if padLen > 0 { await ns.ReadExactlyAsync(fields, tok).ConfigureAwait(false) }
        let body = bodyLen == 0u ? Array.Empty[uint8]() : [int32(bodyLen)]uint8
        if bodyLen > 0u { await ns.ReadExactlyAsync(body, tok).ConfigureAwait(false) }
        let seq = Interlocked.Increment(ref wireSeq)
        let msg = DBusWire.DecodeHeader(pfx, fields, int32(fieldsLen), body, seq, le)
        if msg.MessageType == DBusWire.MethodReturn { TakePending(msg.ReplySerial)?.TrySetResult(msg) }
        else if msg.MessageType == DBusWire.Error {
          if let w = TakePending(msg.ReplySerial) {
            var text = ""
            if msg.Signature.Length > 0 && msg.Signature[0] == 's' {
              try { text = msg.Reader().S() } catch (_ DBusMessageException) { }
            }
            w.TrySetException(DBusErrorReplyException(msg.ErrorName, text, seq))
          }
        } else if msg.MessageType == DBusWire.Signal || msg.MessageType == DBusWire.MethodCall {
          dispatch.Writer.TryWrite(msg)
        }
      }
    } catch (_ OperationCanceledException) { } catch (err Exception) { Fail(err) }
  }

  private async func DispatchLoopAsync(tok CancellationToken) Task {
    try {
      while await dispatch.Reader.WaitToReadAsync(tok).ConfigureAwait(false) {
        while dispatch.Reader.TryRead(out let msg) {
          if msg.MessageType == DBusWire.Signal { DispatchSignal(msg) }
          else if msg.MessageType == DBusWire.MethodCall { DispatchMethod(msg) }
        }
      }
    } catch (_ OperationCanceledException) { }
  }

  private func DispatchSignal(msg DBusMessage) {
    var list List[Action[DBusMessage]]?
    lock gate {
      for s in subs {
        if s.Rule.Matches(msg) {
          list ??= List[Action[DBusMessage]]()
          list.Add(s.Handler)
        }
      }
    }
    if let hs = list { for h in hs { try { h.Invoke(msg) } catch (_ Exception) { } } }
  }

  private func DispatchMethod(msg DBusMessage) {
    var exact IDBusPathHandler?
    var child IDBusPathHandler?
    lock gate {
      for h in handlers {
        if h.Path == msg.Path {
          exact = h
          break
        }
        if child == nil && h.HandlesChildPaths && (h.Path == "/"
          || (msg.Path.StartsWith(h.Path, StringComparison.Ordinal)
            && msg.Path.Length > h.Path.Length && msg.Path[h.Path.Length] == '/')) { child = h }
      }
    }
    let ctx = DBusMethodContext(this, msg)
    if let h = exact ?? child {
      try { h.HandleMethod(ctx) }
      catch (_ Exception) { if !ctx.Replied { ctx.ReplyError(DBusWire.ErrPfx + "Failed", "Handler failed") } }
      if !ctx.Replied { ctx.ReplyUnknownMethodError() }
      return
    }
    if msg.Interface == "org.freedesktop.DBus.Peer" && msg.Member == "Ping" && msg.Signature == "" {
      ctx.ReplyEmpty()
    } else if msg.Interface == "org.freedesktop.DBus.Introspectable"
      && msg.Member == "Introspect" && msg.Signature == "" { ctx.Reply("s", StrBody("<node/>")) }
    else { ctx.ReplyError(DBusWire.ErrPfx + "UnknownObject", "Unknown path: " + msg.Path) }
  }

  shared {
    internal const Bus string = "org.freedesktop.DBus"
    internal const BusPath string = "/org/freedesktop/DBus"
    internal func StrBody(v string) []uint8 -> DBusWriter(v.Length + 16).S(v).ToArray()

    private async func AuthenticateAsync(ns NetworkStream, tok CancellationToken) Task {
      await ns.WriteAsync([]uint8{ uint8(0) }, tok).ConfigureAwait(false)
      let uid = Convert.ToHexString(Encoding.ASCII.GetBytes(
        DBusAddress.GetEffectiveUid().ToString(CultureInfo.InvariantCulture))).ToLowerInvariant()
      var resp = await SaslCmdAsync(ns, "AUTH EXTERNAL " + uid, tok).ConfigureAwait(false)
      if resp == "DATA" || resp.StartsWith("DATA ", StringComparison.Ordinal) {
        resp = await SaslCmdAsync(ns, "DATA " + uid, tok).ConfigureAwait(false)
      }
      if resp.StartsWith("REJECTED", StringComparison.Ordinal)
        && resp.Contains("ANONYMOUS", StringComparison.Ordinal) {
        resp = await SaslCmdAsync(ns, "AUTH ANONYMOUS", tok).ConfigureAwait(false)
      }
      if resp != "OK" && !resp.StartsWith("OK ", StringComparison.Ordinal) {
        throw DBusConnectionException("D-Bus SASL failed: " + resp)
      }
      await ns.WriteAsync(Encoding.ASCII.GetBytes("BEGIN\r\n"), tok).ConfigureAwait(false)
    }

    private async func SaslCmdAsync(ns NetworkStream, line string, tok CancellationToken) Task[string] {
      await ns.WriteAsync(Encoding.ASCII.GetBytes(line + "\r\n"), tok).ConfigureAwait(false)
      let buf = [4096]uint8
      var n = 0
      while n < buf.Length {
        let got = await ns.ReadAsync(buf.AsMemory(n, 1), tok).ConfigureAwait(false)
        if got <= 0 { throw DBusConnectionException("D-Bus closed during SASL") }
        n += got
        if n >= 2 && buf[n - 2] == uint8(13) && buf[n - 1] == uint8(10) {
          return Encoding.ASCII.GetString(buf, 0, n - 2)
        }
      }
      throw DBusConnectionException("D-Bus SASL line too long")
    }
  }
}
