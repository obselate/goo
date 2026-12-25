package Goo

import System
import System.Collections.Generic
import System.Runtime.InteropServices
import System.Threading
import System.Threading.Tasks

/// Selects the native message severity.
public enum MessageBoxIcon { Information; Warning; Error }

internal enum MessageBoxStatus { Success; Cancelled; Unsupported; Busy; OwnerClosed; Failed }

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
  public override func Equals(obj object?) bool -> obj is MessageBoxButton other ? Equals(other) : false
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(id, Text, isDefault, isCancel)
}

/// Reports whether two message-box buttons are equal.
public func (left MessageBoxButton) operator == (right MessageBoxButton) bool -> left.Equals(right)
/// Reports whether two message-box buttons differ.
public func (left MessageBoxButton) operator != (right MessageBoxButton) bool -> !left.Equals(right)

/// Supplies native message-box content, copied when accepted.
public class MessageBoxOptions {
  private var title string = ""
  private var message string = ""
  private var buttons IReadOnlyList[MessageBoxButton] = Array.Empty[MessageBoxButton]()

  /// Gets the native title.
  public prop Title string { get -> title init -> title = value ?? "" }
  /// Gets the plain-text message.
  public prop Message string { get -> message init -> message = value ?? "" }
  /// Gets the native severity.
  public prop Icon MessageBoxIcon { get; init; }
  /// Gets up to eight buttons with unique nonnegative identifiers. An empty list shows one OK button with identifier 0.
  public prop Buttons IReadOnlyList[MessageBoxButton] {
    get -> buttons init -> buttons = value ?? Array.Empty[MessageBoxButton]() }

  /// Creates options with empty content and one OK button.
  public init() { }

  /// Creates options with explicit title, message, icon, and buttons.
  public init(title string, message string, icon MessageBoxIcon = MessageBoxIcon.Information,
    buttons IReadOnlyList[MessageBoxButton]? = nil) {
    this.title = title ?? ""
    this.message = message ?? ""
    Icon = icon
    this.buttons = buttons ?? Array.Empty[MessageBoxButton]()
  }
}

internal data struct MessageBoxResult(status MessageBoxStatus, buttonId int32 = -1, error string = "") {
  internal prop Status MessageBoxStatus { get -> status }
  internal prop IsSuccess bool { get -> status == MessageBoxStatus.Success }
  internal prop ButtonId int32 { get -> buttonId }
  internal prop Error string { get -> error ?? "" }
}

@StructLayout(LayoutKind.Sequential)
internal data struct SdlMessageBoxData(Flags uint32 = 0u, Window nint = default(nint),
  Title nint = default(nint), Message nint = default(nint), Count int32 = 0,
  Buttons nint = default(nint), Colors nint = default(nint)) { }

@StructLayout(LayoutKind.Sequential)
internal data struct SdlMessageBoxButton(Flags uint32 = 0u, Id int32 = 0, Text nint = default(nint)) { }

/// Hosts a Goo tree on one process-wide UI thread.
/// After Open or Attach, only RequestClose is safe from another thread. Use Application.Post or Application.InvokeAsync to marshal work to the UI thread.
/// Each instance has one lifetime. Create a new Window after closing.
/// A Cell or retained builder that reads a property in Build rebuilds when that property changes.
/// Event handlers and timers rebuild the Cell that adds them, except MetricsChanged and FramePresented handlers.
public partial class Window {
  /// Queues an owned native message box from this open window's UI thread.
  /// @param options The message box title, message, icon, and buttons.
  /// @param cancellationToken Cancels the message box where supported.
  /// @returns The selected button identifier, or nil when cancelled, dismissed, unsupported, busy, or closed.
  public func ShowMessageBoxAsync(options MessageBoxOptions,
    cancellationToken CancellationToken = default(CancellationToken)) Task[int?] {
    let pending = NativeDialogs.ShowMessageBoxAsync(this, options, cancellationToken)
    return pending.IsCompletedSuccessfully
      ? Task.FromResult[int?](pending.Result.IsSuccess ? pending.Result.ButtonId : nil)
      : unwrapMessageBoxAsync(pending)
  }

  private async func unwrapMessageBoxAsync(pending Task[MessageBoxResult]) Task[int?] {
    let r = await pending.ConfigureAwait(false)
    return r.IsSuccess ? r.ButtonId : nil
  }
}

internal shared class NativeDialogs {
  internal func Res(st MessageBoxStatus, id int32 = -1, err string = "") MessageBoxResult ->
    MessageBoxResult(st, id, err)

  internal func ShowMessageBoxAsync(owner Window, options MessageBoxOptions,
    cancellationToken CancellationToken = default(CancellationToken)) Task[MessageBoxResult] {
    ArgumentNullException.ThrowIfNull(owner)
    owner.RequireNativeServiceThread()
    if !owner.IsOpen { throw InvalidOperationException("A message box requires an open owner") }
    let snap = Copy(options)
    if cancellationToken.IsCancellationRequested { return Task.FromResult(Res(MessageBoxStatus.Cancelled)) }
    if PlatOs.Lin || (!PlatOs.Win && !PlatOs.Mac && !PlatOs.Droid) {
      return Task.FromResult(Res(MessageBoxStatus.Unsupported))
    }
    if PlatOs.Droid {
      var hasDef = false
      for b in snap.Buttons { if b.Default || b.Cancel { hasDef = true } }
      if snap.Buttons.Count > 3 || hasDef { return Task.FromResult(Res(MessageBoxStatus.Unsupported)) }
    }
    var status NativeModalStatus
    guard let lease = owner.BeginNativeModal(&status) else {
      return Task.FromResult(Res(status == NativeModalStatus.Busy
        ? MessageBoxStatus.Busy : MessageBoxStatus.OwnerClosed))
    }
    let req = MessageBoxRequest(owner, lease, snap)
    req.Post()
    if cancellationToken.CanBeCanceled {
      let reg = cancellationToken.Register(() -> { owner.Post(() -> { req.Cancel() }) })
      let _ = req.Task.ContinueWith((_ Task) -> { reg.Dispose() }, TaskScheduler.Default)
    }
    return req.Task
  }

  internal func Copy(opts MessageBoxOptions) MessageBoxOptions {
    ArgumentNullException.ThrowIfNull(opts)
    if opts.Icon < MessageBoxIcon.Information || opts.Icon > MessageBoxIcon.Error {
      throw ArgumentOutOfRangeException("Icon")
    }
    CheckText(opts.Title, "Title")
    CheckText(opts.Message, "Message")
    if opts.Buttons.Count > 8 { throw ArgumentException("Message boxes allow up to eight buttons", "options") }
    let source = opts.Buttons.Count > 0 ? opts.Buttons
      : []MessageBoxButton{ MessageBoxButton(0, "OK", !PlatOs.Droid) }
    let buttons = [source.Count]MessageBoxButton
    let ids = HashSet[int32]()
    var defs = 0
    var cancels = 0
    for i in 0 ... buttons.Length {
      let b = source[i]
      if b.Id < 0 || !ids.Add(b.Id) { throw ArgumentException("Buttons need unique nonnegative IDs") }
      CheckText(b.Text, "Button.Text")
      if b.Default { defs++ }
      if b.Cancel { cancels++ }
      buttons[i] = MessageBoxButton{ Id: b.Id, Text: b.Text, Default: b.Default, Cancel: b.Cancel }
    }
    if defs > 1 || cancels > 1 {
      throw ArgumentException("Only one Return and one Escape default are allowed", "options")
    }
    return MessageBoxOptions{
      Title: opts.Title, Message: opts.Message, Icon: opts.Icon,
      Buttons: Array.AsReadOnly[MessageBoxButton](buttons),
    }
  }

  private func CheckText(text string, name string) {
    if text.IndexOf('\0') >= 0 {
      throw ArgumentException("Native text must contain no NUL", name)
    }
  }
}

internal unsafe sealed class MessageBoxRequest(
  owner Window, lease NativeModalLease, options MessageBoxOptions) {
  private let tcs TaskCompletionSource[MessageBoxResult] =
    TaskCompletionSource[MessageBoxResult](TaskCreationOptions.RunContinuationsAsynchronously)
  private var started bool
  private var finished bool
  private var nativeDialog IDisposable?
  internal prop Task Task[MessageBoxResult] { get -> tcs.Task }

  internal func Post() {
    lease.Closing = () -> Dismiss(MessageBoxStatus.OwnerClosed)
    if !owner.Post(Launch) { Finish(NativeDialogs.Res(MessageBoxStatus.OwnerClosed)) }
  }

  internal func Cancel() -> Dismiss(MessageBoxStatus.Cancelled)

  private func Dismiss(st MessageBoxStatus) {
    if !finished { if !started { Finish(NativeDialogs.Res(st)) } else { nativeDialog?.Dispose() } }
  }

  private func Launch() {
    if finished { return }
    if lease.IsOwnerClosing {
      Finish(NativeDialogs.Res(MessageBoxStatus.OwnerClosed))
      return
    }
    started = true
    try { Show() }
    catch (err Exception) when (err is DllNotFoundException || err is EntryPointNotFoundException) {
      Finish(NativeDialogs.Res(MessageBoxStatus.Unsupported, err: err.Message))
    } catch (err Exception) { Finish(NativeDialogs.Res(MessageBoxStatus.Failed, err: err.Message)) }
  }

  private func Show() {
    if let show = owner.NativeMessageBox {
      nativeDialog = show(owner, options, Finish)
      if finished {
        nativeDialog?.Dispose()
        nativeDialog = nil
      }
      return
    }
    if lease.SDLWindow == nint(0) {
      Finish(NativeDialogs.Res(MessageBoxStatus.Unsupported))
      return
    }
    using let arena = Utf8Arena()
    let flags = options.Icon == MessageBoxIcon.Error ? 0x10u
      : options.Icon == MessageBoxIcon.Warning ? 0x20u : 0x40u
    let btns = [options.Buttons.Count]SdlMessageBoxButton
    for i in 0 ... btns.Length {
      let s = options.Buttons[i]
      btns[i] = SdlMessageBoxButton((s.Default ? 1u : 0u) | (s.Cancel ? 2u : 0u), s.Id, arena.Add(s.Text))
    }
    fixed bp *SdlMessageBoxButton = btns {
      var data = SdlMessageBoxData(flags, lease.SDLWindow, arena.Add(options.Title),
        arena.Add(options.Message), btns.Length, nint(bp))
      let shown = SDL.SDL_ShowMessageBox(ref data, out var selected) != 0
      Finish(!shown ? NativeDialogs.Res(MessageBoxStatus.Failed, err: SDL.GetErrorS())
        : selected == -1 ? NativeDialogs.Res(MessageBoxStatus.Cancelled)
        : NativeDialogs.Res(MessageBoxStatus.Success, selected))
    }
  }

  private func Finish(result MessageBoxResult) {
    if finished { return }
    finished = true
    let closing = lease.IsOwnerClosing
    var outcome = result
    try {
      nativeDialog?.Dispose()
      nativeDialog = nil
      lease.Dispose()
    } catch (err Exception) { outcome = NativeDialogs.Res(MessageBoxStatus.Failed, err: err.Message) }
    tcs.TrySetResult(closing || !owner.IsOpen ? NativeDialogs.Res(MessageBoxStatus.OwnerClosed) : outcome)
  }
}
