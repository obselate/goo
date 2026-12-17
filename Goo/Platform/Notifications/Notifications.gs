package Goo

import Microsoft.Win32
import System
import System.Collections.Generic
import System.IO
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Security
import System.Security.Cryptography
import System.Text
import System.Threading
import System.Threading.Tasks

internal enum NotificationPermission { NotDetermined; Granted; Denied; Disabled; Unknown; Unsupported }
internal enum NotificationDelivery { Unknown; Accepted; PresentInCenter; Removed; Failed }
internal enum NotificationActivationSupport { None; WarmOnly; WarmAndCold }
internal enum NotificationStatus {
  Success; Accepted; PermissionRequired; Denied; Disabled; MissingIdentity; Unsupported; Failed
}

/// Configures the platform's notification identity and channel without requesting permission.
public class NotificationOptions {
  private var activationScheme string = ""
  private var channelId string = ""
  private var channelName string = ""
  private var smallIconResource string = ""

  /// Gets the installer-registered private Windows protocol used with --goo-notification.
  public prop ActivationScheme string { get -> activationScheme init -> activationScheme = value ?? "" }
  /// Gets the stable Android notification channel ID. Other platforms ignore this value.
  public prop ChannelId string { get -> channelId init -> channelId = value ?? "" }
  /// Gets the user-visible Android channel name. Other platforms ignore this value.
  public prop ChannelName string { get -> channelName init -> channelName = value ?? "" }
  /// Gets an Android drawable resource name for the required small icon. Other platforms ignore it.
  public prop SmallIconResource string { get -> smallIconResource init -> smallIconResource = value ?? "" }

  /// Creates empty options. Set the fields required by the target platform.
  public init() { }

  /// Creates notification options with explicit platform values.
  public init(activationScheme string = "", channelId string = "",
    channelName string = "", smallIconResource string = "") {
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
  /// Requests a notification without sound. Defaults to false. On Linux, the server must support the hint.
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
  public override func Equals(obj object?) bool -> obj is Notification other ? Equals(other) : false
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Id, Title, Body, Payload, silent)

  internal func Validate() {
    ValidateId(Id)
    ValidateText(Title, "Title")
    ValidateText(Body, "Body")
    ValidateText(Payload, "Payload")
  }

  shared {
    internal func ValidateId(value string) {
      ArgumentNullException.ThrowIfNull(value)
      if value.Length == 0 || value.Length > 64 || value.Contains(char(0)) {
        throw ArgumentException("Notification Id must be 1..64 UTF-16 units with no NUL", "value")
      }
    }

    private func ValidateText(value string, name string) {
      ArgumentNullException.ThrowIfNull(value)
      if value.Contains(char(0)) || value.Length > 65536 || Encoding.UTF8.GetByteCount(value) > 65536 {
        throw ArgumentException("Notification text must fit 64 KiB UTF-8 with no NUL", name)
      }
    }
  }
}

/// Reports whether two notifications are equal.
public func (left Notification) operator == (right Notification) bool -> left.Equals(right)
/// Reports whether two notifications differ.
public func (left Notification) operator != (right Notification) bool -> !left.Equals(right)

internal data struct NotificationResult(
  status NotificationStatus,
  permission NotificationPermission = NotificationPermission.Unknown,
  delivery NotificationDelivery = NotificationDelivery.Unknown,
  activationSupport NotificationActivationSupport = NotificationActivationSupport.None,
  id string = "",
  error string = ""
) {
  public prop Status NotificationStatus { get -> status }
  public prop IsSuccess bool {
    get -> status == NotificationStatus.Success || status == NotificationStatus.Accepted
  }
  public prop Permission NotificationPermission { get -> permission }
  public prop Delivery NotificationDelivery { get -> delivery }
  public prop ActivationSupport NotificationActivationSupport { get -> activationSupport }
  public prop Id string { get -> id ?? "" }
  public prop Error string { get -> Notifications.Clip(error) }
}

internal interface NotificationService : IDisposable {
  func GetPermissionAsync() Task[NotificationResult];
  func RequestPermissionAsync() Task[NotificationResult];
  func ShowAsync(message Notification) Task[NotificationResult];
  func GetStatusAsync(id string) Task[NotificationResult];
  func RemoveAsync(id string) Task[NotificationResult];
}

internal data struct NotificationServiceResult(
  status NotificationStatus, service NotificationService? = nil, error string = ""
) {
  public prop Status NotificationStatus { get -> status }
  public prop IsSuccess bool { get -> status == NotificationStatus.Success }
  public prop Service NotificationService? { get -> service }
  public prop Error string { get -> Notifications.Clip(error) }
}

internal shared class Notifications {
  internal func Clip(s string?) string -> s == nil ? "" : s.Length > 512 ? s.Substring(0, 512) : s
  internal func Svc(st NotificationStatus, svc NotificationService? = nil,
    err string = "") NotificationServiceResult -> NotificationServiceResult(st, svc, err)

  internal func Open(options NotificationOptions) NotificationServiceResult {
    ArgumentNullException.ThrowIfNull(options)
    if !PlatOs.Desktop { return Svc(NotificationStatus.Unsupported) }
    let id = Application.Identifier
    if string.IsNullOrEmpty(id) {
      return Svc(NotificationStatus.MissingIdentity,
        err: "Call Application.Configure with the installed application identifier first")
    }
    try {
      return PlatOs.Win ? WinNotifSvc.Open(id, options)
        : PlatOs.Mac ? MacNotifSvc.Open(id, options) : LinNotifSvc.Open(id, options)
    } catch (err Exception) when (err is DllNotFoundException || err is EntryPointNotFoundException) {
      return Svc(NotificationStatus.Unsupported, err: err.Message)
    }
  }
}

@StructLayout(LayoutKind.Sequential)
internal data struct MacNotifBlk(Isa nint, Flags int32, Reserved int32,
  Invoke nint, Descriptor nint, Context nint) { }

@StructLayout(LayoutKind.Sequential)
internal data struct MacNotifDesc(Reserved nuint, Size nuint, Copy nint, Dispose nint) { }

internal data struct MacNotifReply(Value nint = default(nint), Error nint = default(nint)) { }

internal unsafe sealed class MacNotifLease : IDisposable {
  private var block nint
  internal let Mode int32
  internal let Completion TaskCompletionSource[MacNotifReply] =
    TaskCompletionSource[MacNotifReply](TaskCreationOptions.RunContinuationsAsynchronously)
  internal prop Pointer nint { get -> block }

  internal init(mode int32) {
    Mode = mode
    let h = GCHandle.Alloc(this)
    try {
      block = Marshal.AllocHGlobal(Marshal.SizeOf[MacNotifBlk]())
      Marshal.StructureToPtr[MacNotifBlk](MacNotifBlk(StackBlock, 1 << 25, 0,
        mode == 2 ? nint(&CompleteAuth) : nint(&CompleteObj), Descriptor, GCHandle.ToIntPtr(h)), block, false)
    } catch (_ Exception) {
      h.Free()
      WinApi.FreeHG(ref block)
      rethrow
    }
  }

  public func Dispose() {
    if block == nint(0) { return }
    FreeCtx(block)
    WinApi.FreeHG(ref block)
  }

  shared {
    private let SysLib nint = NativeLibrary.Load("/usr/lib/libSystem.B.dylib")
    private let StackBlock nint = NativeLibrary.GetExport(SysLib, "_NSConcreteStackBlock")
    private let Descriptor nint = MakeDesc()

    private func MakeDesc() nint {
      let p = Marshal.AllocHGlobal(Marshal.SizeOf[MacNotifDesc]())
      Marshal.StructureToPtr[MacNotifDesc](MacNotifDesc(
        nuint(0), nuint(Marshal.SizeOf[MacNotifBlk]()), nint(&CopyBlock), nint(&DisposeBlock)), p, false)
      return p
    }

    private func State(b nint) MacNotifLease ->
      (GCHandle.FromIntPtr(Marshal.PtrToStructure[MacNotifBlk](b).Context).Target as MacNotifLease)!!

    private func FreeCtx(b nint) {
      let ctx = Marshal.PtrToStructure[MacNotifBlk](b).Context
      if ctx != nint(0) { GCHandle.FromIntPtr(ctx).Free() }
    }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func CopyBlock(dst nint, src nint) {
      try {
        Marshal.WriteIntPtr(dst, Marshal.OffsetOf[MacNotifBlk]("Context").ToInt32(),
          GCHandle.ToIntPtr(GCHandle.Alloc(State(src))))
      } catch (_ Exception) { }
    }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func DisposeBlock(b nint) { try { FreeCtx(b) } catch (_ Exception) { } }

    private func Finish(b nint, ret nint, reply MacNotifReply) {
      let _ = ObjC.Retain(ret)
      if !State(b).Completion.TrySetResult(reply) { ObjC.Rel(ret) }
    }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func CompleteObj(b nint, v nint) {
      try {
        Finish(b, v, State(b).Mode == 1 ? MacNotifReply(nint(0), v) : MacNotifReply(v, nint(0)))
      } catch (_ Exception) { }
    }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func CompleteAuth(b nint, g uint8, err nint) {
      try { Finish(b, err, MacNotifReply(nint(g), err)) } catch (_ Exception) { }
    }

    internal func Complete(b nint) ->
      cast[unmanaged[Cdecl](nint) -> void](Marshal.PtrToStructure[MacNotifBlk](b).Invoke)(b)
    internal func Present(b nint) ->
      cast[unmanaged[Cdecl](nint, nuint) -> void](Marshal.PtrToStructure[MacNotifBlk](b).Invoke)(b, nuint(24))
  }
}

internal unsafe sealed class MacNotifSvc : NotificationService {
  private let center nint
  private let target nint
  private var perm NotificationPermission = NotificationPermission.Unknown
  private var disposed bool

  private init(center nint) {
    this.center = ObjC.Retain(center)
    target = ObjC.M(TargetClass, "new")
    if target == nint(0) {
      ObjC.Rel(this.center)
      throw InvalidOperationException("Could not create notification delegate")
    }
    lock Targets { Targets.Add(target, this) }
    ObjC.M(center, "setDelegate:", target)
  }

  private func OpenCheck() -> ObjectDisposedException.ThrowIf(disposed, "NotificationService")

  private func Res(st NotificationStatus = NotificationStatus.Success,
    del NotificationDelivery = NotificationDelivery.Unknown, id string = "",
    err string = "") NotificationResult ->
    NotificationResult(st, perm, del, NotificationActivationSupport.WarmAndCold, id, err)

  public async func GetPermissionAsync() Task[NotificationResult] {
    OpenCheck()
    let r = await QueryAsync("getNotificationSettingsWithCompletionHandler:").ConfigureAwait(false)
    try {
      let s = int64(ObjC.M(r.Value, "authorizationStatus"))
      perm = s == 0 ? NotificationPermission.NotDetermined : s == 1 ? NotificationPermission.Denied
        : s >= 2 && s <= 4 ? NotificationPermission.Granted : NotificationPermission.Unknown
      return Res(perm == NotificationPermission.Denied
        ? NotificationStatus.Denied : NotificationStatus.Success)
    } finally { ObjC.Rel(r.Value) }
  }

  public async func RequestPermissionAsync() Task[NotificationResult] {
    OpenCheck()
    let cur = await GetPermissionAsync().ConfigureAwait(false)
    if cur.Permission != NotificationPermission.NotDetermined { return cur }
    using let blk = MacNotifLease(2)
    ObjC.M(center, "requestAuthorizationWithOptions:completionHandler:", nint(7), blk.Pointer)
    let r = await blk.Completion.Task.ConfigureAwait(false)
    try {
      if r.Error != nint(0) {
        return Res(NotificationStatus.Failed, err: ObjC.ReadStr(r.Error, "localizedDescription"))
      }
      perm = r.Value != nint(0) ? NotificationPermission.Granted : NotificationPermission.Denied
      return Res(perm == NotificationPermission.Granted
        ? NotificationStatus.Success : NotificationStatus.Denied)
    } finally { ObjC.Rel(r.Error) }
  }

  public async func ShowAsync(message Notification) Task[NotificationResult] {
    ArgumentNullException.ThrowIfNull(message)
    message.Validate()
    OpenCheck()
    let cur = await GetPermissionAsync().ConfigureAwait(false)
    if cur.Permission != NotificationPermission.Granted {
      let st = cur.Permission == NotificationPermission.NotDetermined ? NotificationStatus.PermissionRequired
        : cur.Permission == NotificationPermission.Unknown ? NotificationStatus.Unsupported : cur.Status
      return Res(st, id: message.Id)
    }
    let r = await SubmitAsync(message).ConfigureAwait(false)
    try {
      return r.Error == nint(0) ? Res(NotificationStatus.Accepted, NotificationDelivery.Accepted, message.Id)
        : Res(NotificationStatus.Failed, NotificationDelivery.Failed, message.Id,
          ObjC.ReadStr(r.Error, "localizedDescription"))
    } finally { ObjC.Rel(r.Error) }
  }

  public async func GetStatusAsync(id string) Task[NotificationResult] {
    Notification.ValidateId(id)
    OpenCheck()
    let r = await QueryAsync("getDeliveredNotificationsWithCompletionHandler:").ConfigureAwait(false)
    try {
      for i in 0 ... int32(int64(ObjC.M(r.Value, "count"))) {
        let req = ObjC.M(ObjC.M(r.Value, "objectAtIndex:", nint(i)), "request")
        if ObjC.ReadStr(req, "identifier") == id {
          return Res(del: NotificationDelivery.PresentInCenter, id: id)
        }
      }
      return Res(id: id)
    } finally { ObjC.Rel(r.Value) }
  }

  public func RemoveAsync(id string) Task[NotificationResult] {
    Notification.ValidateId(id)
    OpenCheck()
    return ObjC.WithPool(() -> {
      let ids = ObjC.CMS("NSArray", "arrayWithObject:", id)
      ObjC.M(center, "removePendingNotificationRequestsWithIdentifiers:", ids)
      ObjC.M(center, "removeDeliveredNotificationsWithIdentifiers:", ids)
      return Task.FromResult(Res(NotificationStatus.Accepted, NotificationDelivery.Removed, id))
    })
  }

  private func QueryAsync(sel string) Task[MacNotifReply] {
    using let blk = MacNotifLease(0)
    ObjC.M(center, sel, blk.Pointer)
    return blk.Completion.Task
  }

  private func SubmitAsync(msg Notification) Task[MacNotifReply] -> ObjC.WithPool(() -> {
    let c = ObjC.New("UNMutableNotificationContent")
    try {
      ObjC.MS(c, "setTitle:", msg.Title)
      ObjC.MS(c, "setBody:", msg.Body)
      if !msg.Silent { ObjC.M(c, "setSound:", ObjC.CM("UNNotificationSound", "defaultSound")) }
      let d = ObjC.CM("NSMutableDictionary", "dictionary")
      ObjC.M(d, "setObject:forKey:", ObjC.Str(msg.Id), ObjC.Str("Goo.NotificationId"))
      ObjC.M(d, "setObject:forKey:", ObjC.Str(msg.Payload), ObjC.Str("Goo.Payload"))
      ObjC.M(c, "setUserInfo:", d)
      let req = ObjC.CM("UNNotificationRequest",
        "requestWithIdentifier:content:trigger:", ObjC.Str(msg.Id), c, nint(0))
      using let blk = MacNotifLease(1)
      ObjC.M(center, "addNotificationRequest:withCompletionHandler:", req, blk.Pointer)
      return blk.Completion.Task
    } finally { ObjC.Rel(c) }
  })

  public func Dispose() {
    if disposed { return }
    SdlRuntime.RequireMainThread("NotificationService.Dispose")
    disposed = true
    if ObjC.M(center, "delegate") == target { ObjC.M(center, "setDelegate:", nint(0)) }
    lock Targets { Targets.Remove(target) }
    ObjC.Rel(target)
    ObjC.Rel(center)
  }

  shared {
    private let Fw nint =
      NativeLibrary.Load("/System/Library/Frameworks/UserNotifications.framework/UserNotifications")
    private let Targets Dictionary[nint, MacNotifSvc] = Dictionary[nint, MacNotifSvc]()
    private let RespSel nint =
      ObjC.Sel("userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:")
    private let TargetClass nint = CreateClass()

    private func CreateClass() nint {
      let cls = ObjC.RegClass("GooNotificationCenterDelegate", []string{
        "userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:",
        "userNotificationCenter:willPresentNotification:withCompletionHandler:",
      }, nint(&Receive), "v@:@@@?", "UNUserNotificationCenterDelegate")
      return cls != nint(0) ? cls : throw InvalidOperationException("Could not register delegate")
    }

    internal func Open(id string, opts NotificationOptions) NotificationServiceResult {
      SdlRuntime.RequireMainThread("Notifications.Open")
      return ObjC.WithPool(() -> {
        if ObjC.ReadStr(ObjC.CM("NSBundle", "mainBundle"), "bundleIdentifier") != id {
          return Notifications.Svc(NotificationStatus.MissingIdentity,
            err: "Notifications require an app bundle matching the configured application identifier")
        }
        let c = ObjC.CM("UNUserNotificationCenter", "currentNotificationCenter")
        if c == nint(0) { return Notifications.Svc(NotificationStatus.Unsupported) }
        if ObjC.M(c, "delegate") != nint(0) {
          return Notifications.Svc(NotificationStatus.Unsupported,
            err: "The native notification center delegate is already owned")
        }
        return Notifications.Svc(NotificationStatus.Success, MacNotifSvc(c))
      })
    }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func Receive(receiver nint, sel nint, center nint, value nint, comp nint) {
      if sel != RespSel {
        try { MacNotifLease.Present(comp) } catch (_ Exception) { }
        return
      }
      try {
        lock Targets {
          if !Targets.TryGetValue(receiver, out let svc) || svc.disposed { return }
          if ObjC.ReadStr(value, "actionIdentifier")
            == "com.apple.UNNotificationDismissActionIdentifier" { return }
          let d = ObjC.M(ObjC.M(ObjC.M(ObjC.M(value, "notification"), "request"), "content"), "userInfo")
          Application.PostActivation(ApplicationActivation{
            Kind: ApplicationActivationKind.Notification, IsInitial: Application.IsInitialActivation,
            NotificationId: ObjC.ReadStr(ObjC.MS(d, "objectForKey:", "Goo.NotificationId")),
            Payload: ObjC.ReadStr(ObjC.MS(d, "objectForKey:", "Goo.Payload")),
          })
        }
      } catch (_ Exception) { }
      finally { try { MacNotifLease.Complete(comp) } catch (_ Exception) { } }
    }
  }
}

@StructLayout(LayoutKind.Sequential)
internal data struct ToastPropKey(Format Guid, Id uint32) { }

@StructLayout(LayoutKind.Explicit, Size: 24)
internal struct ToastPropVal {
  @FieldOffset(0) internal var Kind uint16
  @FieldOffset(8) internal var Data nint
}

internal struct WinHStr : IDisposable {
  internal let Ptr nint
  internal init(ptr nint) { Ptr = ptr }
  internal init(v string) { Ptr = WinNotifSvc.MakeStr(v) }
  public func Dispose() { if Ptr != nint(0) { WinNotifSvc.WindowsDeleteString(Ptr) } }
}

internal unsafe sealed class WinNotifSvc(identifier string, scheme string) : NotificationService {
  private var disposed bool

  public func Dispose() { disposed = true }
  public func GetPermissionAsync() Task[NotificationResult] -> Perform(0, "", nil)
  public func RequestPermissionAsync() Task[NotificationResult] -> Perform(0, "", nil)

  public func ShowAsync(message Notification) Task[NotificationResult] {
    ArgumentNullException.ThrowIfNull(message)
    message.Validate()
    return Perform(1, message.Id, message)
  }

  public func GetStatusAsync(id string) Task[NotificationResult] {
    Notification.ValidateId(id)
    return Perform(2, id, nil)
  }

  public func RemoveAsync(id string) Task[NotificationResult] {
    Notification.ValidateId(id)
    return Perform(3, id, nil)
  }

  private func Perform(op int32, id string, msg Notification?) Task[NotificationResult] {
    ObjectDisposedException.ThrowIf(disposed, this)
    let init = RoInitialize(1u)
    if init < 0 && init != -2147417850 { return Task.FromResult(Failure(init, id, op == 1)) }
    try {
      using let mgr = ComApi(Factory(MgrClass, MgrId))
      using let app = WinHStr(identifier)
      using let notifier = ComApi(GetPtr(mgr.Ptr, 7, app.Ptr))
      Check(ComApi.GetU32(notifier.Ptr, 8, out var set))
      if set != 0u && op <= 1 {
        return Task.FromResult(Res(NotificationStatus.Disabled, id, perm: NotificationPermission.Disabled))
      }
      if op == 1 { Show(notifier.Ptr, msg!!) }
      let del = op == 1 ? NotificationDelivery.Accepted
        : op >= 2 ? History(app.Ptr, id, op == 3) : NotificationDelivery.Unknown
      let st = op == 1 || op == 3 ? NotificationStatus.Accepted : NotificationStatus.Success
      let perm = set == 0u ? NotificationPermission.Granted : NotificationPermission.Disabled
      return Task.FromResult(Res(st, id, del, perm))
    } catch (err COMException) { return Task.FromResult(Failure(err.HResult, id, op == 1)) }
    finally { if init >= 0 { RoUninitialize() } }
  }

  private func Show(notifier nint, msg Notification) {
    using let doc = ComApi(Activate("Windows.Data.Xml.Dom.XmlDocument", XmlDocId))
    using let io = ComApi(Query(doc.Ptr, XmlIoId))
    using let text = WinHStr(Content(scheme, msg))
    Check(ComApi.CallPtr(io.Ptr, 6, text.Ptr))
    using let fac = ComApi(Factory("Windows.UI.Notifications.ToastNotification", ToastFacId))
    using let toast = ComApi(GetPtr(fac.Ptr, 6, doc.Ptr))
    using let ident = ComApi(Query(toast.Ptr, ToastId))
    using let tag = WinHStr(Tag(msg.Id))
    Check(ComApi.CallPtr(ident.Ptr, 6, tag.Ptr))
    Check(ComApi.CallPtr(notifier, 6, toast.Ptr))
  }

  private func History(app nint, id string, remove bool) NotificationDelivery {
    using let mgr = ComApi(Factory(MgrClass, MgrHistId))
    using let hist = ComApi(GetPtr(mgr.Ptr, 6))
    let tagText = Tag(id)
    if remove {
      using let tag = WinHStr(tagText)
      Check(cast[unmanaged[Stdcall](nint, nint, nint, nint) -> int32](
        ComApi.Method(hist.Ptr, 8))(hist.Ptr, tag.Ptr, nint(0), app))
      return NotificationDelivery.Removed
    }
    using let query = ComApi(Query(hist.Ptr, HistId))
    using let items = ComApi(GetPtr(query.Ptr, 7, app))
    Check(ComApi.GetU32(items.Ptr, 7, out var cnt))
    for i in 0 ... int32(cnt) {
      Check(ComApi.GetPtrU32(items.Ptr, 6, uint32(i), out var tPtr))
      using let toast = ComApi(tPtr)
      using let ident = ComApi(Query(toast.Ptr, ToastId))
      using let s = WinHStr(GetPtr(ident.Ptr, 7))
      if ReadStr(s.Ptr) == tagText { return NotificationDelivery.PresentInCenter }
    }
    return NotificationDelivery.Unknown
  }

  private func Res(st NotificationStatus, id string, del NotificationDelivery = NotificationDelivery.Unknown,
    perm NotificationPermission = NotificationPermission.Granted) NotificationResult ->
    NotificationResult(st, perm, del, NotificationActivationSupport.WarmAndCold, id)

  shared {
    private const MgrClass string = "Windows.UI.Notifications.ToastNotificationManager"
    private const MgrId string = "50ac103f-d235-4598-bbef-98fe4d1a3ad4"
    private const MgrHistId string = "7ab93c52-0e48-4750-ba9d-1a4113981847"
    private const HistId string = "3bc3d253-2f31-4092-9129-8ad5abf067da"
    private const ToastId string = "9dfb9fd1-143a-490e-90bf-b9fba7132de7"
    private const XmlDocId string = "f7f3a506-1e87-42d6-bcfb-b8c809fa5494"
    private const XmlIoId string = "6cd0e74e-ee65-4489-9ebf-ca43e87ba637"
    private const ToastFacId string = "04124b20-82c6-4229-b109-fd9ed4662b53"

    @DllImport("combase.dll") private func RoInitialize(kind uint32) int32;
    @DllImport("combase.dll") private func RoUninitialize();
    @DllImport("combase.dll", CharSet: CharSet.Unicode)
    private func WindowsCreateString(v string, len uint32, out r nint) int32;
    @DllImport("combase.dll") internal func WindowsDeleteString(v nint) int32;
    @DllImport("combase.dll") private func WindowsGetStringRawBuffer(v nint, out len uint32) nint;
    @DllImport("combase.dll") private func RoGetActivationFactory(n nint, ref iid Guid, out r nint) int32;
    @DllImport("combase.dll") private func RoActivateInstance(n nint, out r nint) int32;
    @DllImport("shell32.dll", CharSet: CharSet.Unicode)
    private func SHGetPropertyStoreFromParsingName(
      p string, c nint, f uint32, ref iid Guid, out s nint) int32;
    @DllImport("ole32.dll") private func PropVariantClear(ref v ToastPropVal) int32;
    @DllImport("shell32.dll", CharSet: CharSet.Unicode)
    private func SetCurrentProcessExplicitAppUserModelID(id string) int32;

    internal func MakeStr(v string) nint {
      Check(WindowsCreateString(v, uint32(v.Length), out var res))
      return res
    }

    private func ReadStr(v nint) string ->
      Marshal.PtrToStringUni(WindowsGetStringRawBuffer(v, out var len), int32(len)) ?? ""
    private func Check(r int32) { if r < 0 { throw COMException("Windows toast failed", r) } }

    private func GetPtr(o nint, slot int32) nint {
      Check(ComApi.GetPtr(o, slot, out var v))
      return v
    }
    private func GetPtr(o nint, slot int32, a nint) nint {
      Check(ComApi.GetPtr(o, slot, a, out var v))
      return v
    }
    private func Query(v nint, id string) nint {
      Check(ComApi.Query(v, id, out var res))
      return res
    }

    private func Factory(name string, id string) nint {
      using let t = WinHStr(name)
      var iid = Guid(id)
      Check(RoGetActivationFactory(t.Ptr, ref iid, out var res))
      return res
    }

    private func Activate(name string, id string) nint {
      using let t = WinHStr(name)
      Check(RoActivateInstance(t.Ptr, out var raw))
      using let inst = ComApi(raw)
      return Query(inst.Ptr, id)
    }

    private func Installed(id string, scheme string) bool {
      if !Uri.CheckSchemeName(scheme) || scheme.Equals("http", StringComparison.OrdinalIgnoreCase)
        || scheme.Equals("https", StringComparison.OrdinalIgnoreCase)
        || scheme.Equals("file", StringComparison.OrdinalIgnoreCase) { return false }
      using let proto = Registry.ClassesRoot.OpenSubKey(scheme)
      using let cmd = proto?.OpenSubKey(`shell\open\command`)
      let exe = Environment.ProcessPath
      if exe == nil || proto?.GetValue("URL Protocol") == nil { return false }
      let reg = cmd?.GetValue("") as string?
      if reg == nil || !reg.Equals(`"` + exe + `" --goo-notification "%1"`,
        StringComparison.OrdinalIgnoreCase) { return false }
      for folder in []Environment.SpecialFolder{
        Environment.SpecialFolder.StartMenu, Environment.SpecialFolder.CommonStartMenu,
      } {
        let root = Environment.GetFolderPath(folder)
        if !Directory.Exists(root) { continue }
        for lnk in Directory.EnumerateFiles(root, "*.lnk", SearchOption.AllDirectories) {
          if MatchesShortcut(lnk, id) { return true }
        }
      }
      return false
    }

    private func MatchesShortcut(path string, id string) bool {
      var iid = Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99")
      if SHGetPropertyStoreFromParsingName(path, nint(0), 0u, ref iid, out var sPtr) < 0 { return false }
      using let store = ComApi(sPtr)
      let fmt = Guid("9f4c2855-9f79-4b39-a8d0-e1d42de1d5f3")
      let get = cast[unmanaged[Stdcall](nint, *ToastPropKey, *ToastPropVal) -> int32](
        ComApi.Method(store.Ptr, 5))
      let check = (propId uint32, pred Func[ToastPropVal, bool]) -> {
        var key = ToastPropKey(fmt, propId)
        var val = ToastPropVal{}
        if get(store.Ptr, &key, &val) < 0 { return false }
        try { return pred(val) } finally { PropVariantClear(ref val) }
      }
      return check(5u, (v) -> v.Kind == uint16(31) && Marshal.PtrToStringUni(v.Data) == id)
        && check(26u, (v) -> v.Kind == uint16(72) && v.Data != nint(0)
          && Marshal.PtrToStructure[Guid](v.Data) != Guid.Empty)
    }

    internal func Content(scheme string, msg Notification) string {
      let launch = scheme + "://goo-notification/activate?id=" + Uri.EscapeDataString(msg.Id)
        + "&action=&data=" + Uri.EscapeDataString(msg.Payload)
      return `<toast activationType="protocol" launch="` + SecurityElement.Escape(launch)
        + `"><visual><binding template="ToastGeneric"><text>` + SecurityElement.Escape(msg.Title)
        + "</text><text>" + SecurityElement.Escape(msg.Body)
        + "</text></binding></visual>" + (msg.Silent ? `<audio silent="true"/>` : "") + "</toast>"
    }

    internal func Open(id string, opts NotificationOptions) NotificationServiceResult {
      if !OperatingSystem.IsWindowsVersionAtLeast(10) {
        return Notifications.Svc(NotificationStatus.Unsupported)
      }
      let init = RoInitialize(1u)
      if init < 0 && init != -2147417850 {
        return Notifications.Svc(NotificationStatus.Failed, err: "WinRT init failed")
      }
      try {
        if !Installed(id, opts.ActivationScheme) {
          return Notifications.Svc(NotificationStatus.MissingIdentity,
            err: "Install an AUMID shortcut with a stub toast CLSID and the private notification protocol")
        }
        Check(SetCurrentProcessExplicitAppUserModelID(id))
        return Notifications.Svc(NotificationStatus.Success, WinNotifSvc(id, opts.ActivationScheme))
      } catch (err COMException) { return Notifications.Svc(NotificationStatus.Failed, err: err.Message) }
      catch (err Exception) when (err is IOException || err is UnauthorizedAccessException) {
        return Notifications.Svc(NotificationStatus.MissingIdentity, err: err.Message)
      } finally { if init >= 0 { RoUninitialize() } }
    }

    private func Tag(id string) string ->
      Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(id))).Substring(0, 16)

    private func Failure(code int32, id string, sub bool) NotificationResult {
      let st = switch code {
        case -2147221164 or -2147467263 or -2147467262: NotificationStatus.Unsupported
        case -2147023728: NotificationStatus.MissingIdentity
        case -2147024891: NotificationStatus.Denied
        default: NotificationStatus.Failed
      }
      return NotificationResult(st,
        delivery: sub ? NotificationDelivery.Failed : NotificationDelivery.Unknown,
        activationSupport: NotificationActivationSupport.WarmAndCold, id: id,
        error: "Windows toast HRESULT 0x" + code.ToString("X8"))
    }
  }
}

internal sealed class LinNotifEntry(msg Notification, nativeId uint32) {
  internal let Message Notification = msg
  internal let NativeId uint32 = nativeId
  internal var Token string?
  internal var Error string = ""
}

internal sealed class LinNotifSvc(id string, addr string) : NotificationService {
  private let conn DBusClient = DBusClient(addr)
  private let gate object = Object()
  private let sem SemaphoreSlim = SemaphoreSlim(1, 1)
  private let entries Dictionary[string, LinNotifEntry] =
    Dictionary[string, LinNotifEntry](StringComparer.Ordinal)
  private let byNative Dictionary[uint32, LinNotifEntry] = Dictionary[uint32, LinNotifEntry]()
  private let subs List[IDisposable] = List[IDisposable]()
  private var watcher DBusNameOwnerWatcher?
  private var dest string = Service
  private var actions bool
  private var markup bool
  private var disposed bool

  private async func StartAsync() Task {
    await conn.ConnectAsync().ConfigureAwait(false)
    let caps = (await conn.CallAsync(dest, Path, Service, "GetCapabilities").ConfigureAwait(false))
      .Reader().SArr()
    actions = Array.IndexOf(caps, "actions") >= 0
    markup = Array.IndexOf(caps, "body-markup") >= 0
    watcher = await conn.WatchNameOwnerAsync(Service).ConfigureAwait(false)
    dest = watcher!!.GetCurrentOwner() ?? throw InvalidOperationException("Notification service has no owner")
    for pair in [](string, Action[DBusMessage]){
      ("ActionInvoked", OnAction), ("ActivationToken", OnToken), ("NotificationClosed", OnClosed),
    } { subs.Add(await conn.AddMatchAsync(dest, Path, Service, pair.Item1, pair.Item2).ConfigureAwait(false)) }
  }

  private func Res(st NotificationStatus = NotificationStatus.Success,
    del NotificationDelivery = NotificationDelivery.Unknown, nid string = "",
    err string = "") NotificationResult ->
    NotificationResult(st, NotificationPermission.Unknown, del,
      actions ? NotificationActivationSupport.WarmOnly : NotificationActivationSupport.None, nid, err)

  private func OpenCheck() { lock gate { ObjectDisposedException.ThrowIf(disposed, "NotificationService") } }

  public func GetPermissionAsync() Task[NotificationResult] {
    OpenCheck()
    return Task.FromResult(Res())
  }
  public func RequestPermissionAsync() Task[NotificationResult] -> GetPermissionAsync()

  public async func ShowAsync(message Notification) Task[NotificationResult] {
    ArgumentNullException.ThrowIfNull(message)
    message.Validate()
    OpenCheck()
    await sem.WaitAsync().ConfigureAwait(false)
    try {
      OpenCheck()
      var prev = 0u
      lock gate { if entries.TryGetValue(message.Id, out let e) { prev = e.NativeId } }
      let body = markup
        ? message.Body.Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;") : message.Body
      let w = DBusWriter().S(id).U(prev).S("").S(message.Title).S(body)
        .SArr(actions ? []string{"default", "Open"} : Array.Empty[string]())
      w.Arr(8, () -> {
        w.DS("desktop-entry", id)
        if message.Silent { w.DB("suppress-sound", true) }
      }).I(-1)
      let nid = (await conn.CallAsync(dest, Path, Service, "Notify", "susssasa{sv}i", w.ToArray())
        .ConfigureAwait(false)).Reader().U()
      if nid == 0u { return Res(NotificationStatus.Failed, err: "Invalid notification ID") }
      lock gate {
        ObjectDisposedException.ThrowIf(disposed, "NotificationService")
        if entries.TryGetValue(message.Id, out let old) { byNative.Remove(old.NativeId) }
        let e = LinNotifEntry(message, nid)
        entries[message.Id] = e
        byNative[nid] = e
      }
      return Res(NotificationStatus.Accepted, NotificationDelivery.Accepted, message.Id)
    } catch (err DBusException) {
      return Res(NotificationStatus.Failed, NotificationDelivery.Failed, message.Id, err.Message)
    } finally { sem.Release() }
  }

  public func GetStatusAsync(nid string) Task[NotificationResult] {
    Notification.ValidateId(nid)
    OpenCheck()
    lock gate {
      if watcher!!.GetOwnerChangedCancellationToken(dest).IsCancellationRequested {
        return Task.FromResult(Res(NotificationStatus.Failed, nid: nid,
          err: "Notification service owner changed. Reopen the service"))
      }
      if entries.TryGetValue(nid, out let e) && e.Error.Length != 0 {
        return Task.FromResult(Res(NotificationStatus.Failed, nid: nid, err: e.Error))
      }
    }
    return Task.FromResult(Res(nid: nid))
  }

  public async func RemoveAsync(nid string) Task[NotificationResult] {
    Notification.ValidateId(nid)
    OpenCheck()
    await sem.WaitAsync().ConfigureAwait(false)
    try {
      OpenCheck()
      var nativeId = 0u
      lock gate { if entries.TryGetValue(nid, out let e) { nativeId = e.NativeId } }
      if nativeId == 0u { return Res(nid: nid) }
      let _ = await conn.CallAsync(dest, Path, Service, "CloseNotification", "u",
        DBusWriter(16).U(nativeId).ToArray()).ConfigureAwait(false)
      Forget(nativeId)
      return Res(NotificationStatus.Accepted, NotificationDelivery.Removed, nid)
    } catch (err DBusException) { return Res(NotificationStatus.Failed, nid: nid, err: err.Message) }
    finally { sem.Release() }
  }

  private func TryPair(msg DBusMessage, out nid uint32, out text string) bool {
    nid = 0u
    text = ""
    try {
      let r = msg.Reader()
      nid = r.U()
      text = r.S()
      return true
    } catch (_ DBusMessageException) { return false }
  }

  private func OnToken(msg DBusMessage) {
    if !TryPair(msg, out let nid, out let t)
      || t.Length > ApplicationActivation.MaxNativeTokenBytes { return }
    lock gate { if !disposed && byNative.TryGetValue(nid, out let e) { e.Token = t } }
  }

  private func OnAction(msg DBusMessage) {
    if !TryPair(msg, out let nid, out let t) || t != "default" { return }
    lock gate {
      if disposed || !byNative.TryGetValue(nid, out let e) { return }
      let st = Application.PostActivation(ApplicationActivation{
        Kind: ApplicationActivationKind.Notification, NotificationId: e.Message.Id,
        Payload: e.Message.Payload, NativeActivationToken: e.Token,
      })
      e.Token = nil
      if st != ActivationPostStatus.Accepted { e.Error = "Activation not queued: " + st.ToString() }
    }
  }

  private func OnClosed(msg DBusMessage) {
    try { Forget(msg.Reader().U()) } catch (_ DBusMessageException) { }
  }

  private func Forget(nid uint32) {
    lock gate { if byNative.Remove(nid, out let e) { entries.Remove(e.Message.Id) } }
  }

  public func Dispose() {
    lock gate {
      if disposed { return }
      disposed = true
      byNative.Clear()
      entries.Clear()
    }
    for s in subs { s.Dispose() }
    watcher?.Dispose()
    conn.Dispose()
  }

  shared {
    private const Service string = "org.freedesktop.Notifications"
    private const Path string = "/org/freedesktop/Notifications"

    internal func Open(identifier string, options NotificationOptions) NotificationServiceResult {
      let addr = DBusAddress.Session
      if string.IsNullOrEmpty(addr) { return Notifications.Svc(NotificationStatus.Unsupported) }
      let svc = LinNotifSvc(identifier, addr)
      try {
        svc.StartAsync().GetAwaiter().GetResult()
        return Notifications.Svc(NotificationStatus.Success, svc)
      } catch (err DBusErrorReplyException) {
        svc.Dispose()
        let st = err.ErrorName == DBusWire.ErrPfx + "AccessDenied" ? NotificationStatus.Denied
          : DBusWire.IsUnsupported(err.ErrorName) ? NotificationStatus.Unsupported
          : NotificationStatus.Failed
        return Notifications.Svc(st, err: err.Message)
      } catch (err Exception) when (err is DBusException || err is InvalidOperationException) {
        svc.Dispose()
        return Notifications.Svc(NotificationStatus.Failed, err: err.Message)
      }
    }
  }
}
