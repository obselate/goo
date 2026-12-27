package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Numerics
import System.Runtime.ExceptionServices
import System.Threading

/// Selects how the window surface composites behind rendered Goo content.
public enum WindowBackdrop {
  /// Renders an opaque window surface.
  Opaque;
  /// Requests per-pixel transparency without native compositor blur.
  Transparent;
  /// Requests per-pixel transparency with native compositor blur behind the window.
  Blurred;
  /// Requests per-pixel transparency with native wallpaper-tinted material behind the window.
  Mica;
}

internal enum WindowsBackdropMaterial { Acrylic; Automatic; Mica; MicaAlt }
internal data struct WindowsBackdropOptions { internal prop Material WindowsBackdropMaterial { get; init; } }

internal enum MacOSBackdropMaterial {
  UnderWindowBackground; Titlebar = 3; Selection = 4; Menu = 5; Popover = 6; Sidebar = 7;
  HeaderView = 10; Sheet = 11; WindowBackground = 12; HudWindow = 13; FullScreenUI = 15;
  ToolTip = 17; ContentBackground = 18; UnderPageBackground = 22
}
internal enum MacOSBackdropState { FollowWindow; Active; Inactive }
internal data struct MacOSBackdropOptions {
  internal prop Material MacOSBackdropMaterial { get; init; }
  internal prop State MacOSBackdropState { get; init; }
  internal prop Emphasized bool { get; init; }
}
internal data struct WaylandBackdropOptions {
  internal prop CornerRadius float64 { get; init; }
  internal prop Region ElementRect? { get; init; }
}

internal enum WindowOperationResult { Accepted; Closed; Unsupported; Failed }

/// Reports native lifecycle operations supported by the current host.
@Flags
public enum WindowCapabilities {
  None = 0; Visibility = 1; ShowWithoutActivation = 2; Focusability = 4; Topmost = 8
}

/// Selects the client axes measured from the root before the first map.
public enum SizeToContent { None; Width; Height; Both }

@Flags
internal enum WindowResizeConstraints { None = 0; Left = 1; Right = 2; Top = 4; Bottom = 8 }

/// Identifies the window edge or corner that Window.BeginResize moves.
public enum WindowEdge { TopLeft; Top; TopRight; Right; BottomRight; Bottom; BottomLeft; Left }

/// Identifies the placement fields retained or accepted by a desktop host.
@Flags
public enum WindowPlacementFields { None = 0; NormalSize = 1; Position = 2; State = 4; FullscreenDisplay = 8 }

/// Owns restorable desktop geometry and display matching hints, without process-local display IDs.
public struct WindowPlacement : IEquatable[WindowPlacement] {
  private var displayName string?
  /// Gets the fields present in this saved placement.
  public prop Fields WindowPlacementFields { get; init; }
  /// Gets normal client geometry in SDL integer screen units, not framebuffer pixels.
  public prop NormalBounds ElementRect { get; init; }
  /// Gets the restorable state.
  public prop State WindowState { get; init; }
  /// Gets a display name hint, not a unique or permanent monitor identity.
  public prop DisplayName string { get -> displayName ?? "" init -> displayName = value }
  /// Gets the display bounds used to match a current display after topology changes.
  public prop DisplayBounds ElementRect { get; init; }
  /// Gets the display's expected content scale, or zero when unavailable.
  public prop DisplayScale float64 { get; init; }

  internal func IsValid() bool {
    let f = Fields
    let has = (m WindowPlacementFields) -> (f & m) != WindowPlacementFields.None
    let validInt = (v float64, min float64) ->
      Double.IsFinite(v) && v >= min && v <= float64(Int32.MaxValue)
    let lo = float64(Int32.MinValue)
    return f != WindowPlacementFields.None && (int32(f) & ~15) == 0
      && Double.IsFinite(DisplayScale) && DisplayScale >= 0.0
      && (!has(WindowPlacementFields.NormalSize)
        || (validInt(NormalBounds.Width, 1.0) && validInt(NormalBounds.Height, 1.0)))
      && (!has(WindowPlacementFields.Position)
        || (validInt(NormalBounds.X, lo) && validInt(NormalBounds.Y, lo)))
      && (!has(WindowPlacementFields.State) || Enum.IsDefined[WindowState](State))
      && (!has(WindowPlacementFields.FullscreenDisplay)
        || (has(WindowPlacementFields.State) && State == WindowState.Fullscreen
          && validInt(DisplayBounds.X, lo) && validInt(DisplayBounds.Y, lo)
          && Double.IsFinite(DisplayBounds.Width) && Double.IsFinite(DisplayBounds.Height)
          && DisplayBounds.Width >= 0.0 && DisplayBounds.Height >= 0.0))
  }

  /// Reports whether this window placement equals another.
  public func Equals(other WindowPlacement) bool ->
    Fields == other.Fields && NormalBounds == other.NormalBounds && State == other.State
      && String.Equals(DisplayName, other.DisplayName, StringComparison.Ordinal)
      && DisplayBounds == other.DisplayBounds && DisplayScale.Equals(other.DisplayScale)
  /// Reports whether this window placement equals another object.
  public override func Equals(obj object?) bool -> obj is WindowPlacement o && Equals(o)
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(int32(Fields), NormalBounds, int32(State), DisplayName, DisplayBounds, DisplayScale)
}

/// Reports whether two window placements are equal.
public func (left WindowPlacement) operator == (right WindowPlacement) bool -> left.Equals(right)
/// Reports whether two window placements differ.
public func (left WindowPlacement) operator != (right WindowPlacement) bool -> !left.Equals(right)

internal data struct WindowPlacementResult(status WindowOperationResult,
  placement WindowPlacement? = nil, appliedFields WindowPlacementFields = WindowPlacementFields.None,
  error string = "") {
  internal prop Status WindowOperationResult { get -> status }
  internal prop IsSuccess bool { get -> status == WindowOperationResult.Accepted }
  internal prop Placement WindowPlacement? { get -> placement }
  internal prop AppliedFields WindowPlacementFields { get -> appliedFields }
  internal prop Error string { get -> WinSubCapStr(error, 512) }
}

/// Identifies one SDL display in the current process.
public struct WindowDisplayId : IEquatable[WindowDisplayId] {
  internal prop NativeValue uint32 { get; init; }
  /// Reports whether this display ID equals another.
  public func Equals(other WindowDisplayId) bool -> NativeValue == other.NativeValue
  /// Reports whether this display ID equals another object.
  public override func Equals(obj object?) bool -> obj is WindowDisplayId o && NativeValue == o.NativeValue
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> NativeValue.GetHashCode()
}

/// Reports whether two window display IDs are equal.
public func (left WindowDisplayId) operator == (right WindowDisplayId) bool -> left.Equals(right)
/// Reports whether two window display IDs differ.
public func (left WindowDisplayId) operator != (right WindowDisplayId) bool -> !left.Equals(right)

/// Describes one display from an immutable SDL inventory snapshot.
public struct WindowDisplay : IEquatable[WindowDisplay] {
  private let name string?
  /// Gets the opaque process-local display ID.
  public prop Id WindowDisplayId { get; }
  /// Gets the SDL display name.
  public prop Name string { get -> name ?? "" }
  /// Gets the display bounds in SDL screen coordinates.
  public prop Bounds ElementRect { get; }
  /// Gets usable non-fullscreen bounds, or nil if SDL could not provide them.
  public prop UsableBounds ElementRect? { get; }
  /// Gets SDL's expected content scale for the display, or zero if unavailable.
  public prop ContentScale float64 { get; }

  internal init(id WindowDisplayId, name string, bounds ElementRect,
    usableBounds ElementRect?, contentScale float64) {
    Id = id
    this.name = name ?? ""
    Bounds = bounds
    UsableBounds = usableBounds
    ContentScale = contentScale
  }

  /// Reports whether this display snapshot equals another.
  public func Equals(other WindowDisplay) bool ->
    Id == other.Id && String.Equals(Name, other.Name, StringComparison.Ordinal)
      && Bounds == other.Bounds
      && EqualityComparer[ElementRect?].Default.Equals(UsableBounds, other.UsableBounds)
      && ContentScale.Equals(other.ContentScale)
  /// Reports whether this display snapshot equals another object.
  public override func Equals(obj object?) bool -> obj is WindowDisplay o && Equals(o)
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Id, Name, Bounds, UsableBounds, ContentScale)
}

/// Reports whether two window display snapshots are equal.
public func (left WindowDisplay) operator == (right WindowDisplay) bool -> left.Equals(right)
/// Reports whether two window display snapshots differ.
public func (left WindowDisplay) operator != (right WindowDisplay) bool -> !left.Equals(right)

internal shared class DisplayScale {
  private func validF(s float32) bool -> s > 0.0F && Single.IsFinite(s)

  internal func ResolveContentScale(w int32, h int32, fbw int32, fbh int32,
    displayScale float32, pixelDensity float32 = 0.0F) float64 {
    if !validF(displayScale) { return 1.0 }
    let d = validF(pixelDensity) ? float64(pixelDensity)
      : (w > 0 && fbw > 0 ? float64(fbw) / float64(w) : 1.0)
    if !(d > 0.0) || !Double.IsFinite(d) { return 1.0 }
    let ratio = float64(displayScale) / d
    return Math.Abs(ratio - 1.0) < 0.01 ? 1.0 : Math.Clamp(ratio, 0.5, 4.0)
  }

  internal func ResolveInitialContentScale(displayContentScale float32) float64 ->
    ResolveContentScale(1, 1, 1, 1, displayContentScale, 1.0F)

  private func matchesScale(w int32, h int32, fbw int32, fbh int32, s float32) bool ->
    validF(s) && Math.Abs(float64(fbw) - float64(w) * float64(s)) < 1.0
      && Math.Abs(float64(fbh) - float64(h) * float64(s)) < 1.0

  internal func DpiScale(w int32, h int32, fbw int32, fbh int32, displayScale float32 = 0.0F) Vector2 ->
    w <= 0 || h <= 0 || fbw <= 0 || fbh <= 0 ? Vector2(1.0F, 1.0F)
      : matchesScale(w, h, fbw, fbh, displayScale) ? Vector2(displayScale, displayScale)
      : Vector2(float32(float64(fbw) / float64(w)), float32(float64(fbh) / float64(h)))

  internal func UnscaledLogicalSize(size int32, contentScale float64) int32 ->
    size <= 0 || !(contentScale > 0.0) || !Double.IsFinite(contentScale)
      || Math.Abs(contentScale - 1.0) < 0.01
      ? size : Math.Max(1, int32(Math.Round(float64(size) / contentScale)))

  internal func ResolveWindowMetrics(w int32, h int32, fbw int32, fbh int32,
    displayScale float32, pixelDensity float32 = 0.0F) WindowMetrics {
    var (lw, lh) = (w, h)
    var sx = w > 0 && fbw > 0 ? float64(fbw) / float64(w) : 0.0
    var sy = h > 0 && fbh > 0 ? float64(fbh) / float64(h) : 0.0
    if sx > 0.0 && sy > 0.0 && validF(displayScale) {
      if matchesScale(w, h, fbw, fbh, displayScale) {
        sx = float64(displayScale)
        sy = float64(displayScale)
      } else {
        let c = ResolveContentScale(w, h, fbw, fbh, displayScale, pixelDensity)
        if c != 1.0 {
          sx *= c
          sy *= c
          lw = UnscaledLogicalSize(w, c)
          lh = UnscaledLogicalSize(h, c)
        }
      }
    }
    return WindowMetrics{ NativeWidth: lw, NativeHeight: lh, FramebufferWidth: fbw,
      FramebufferHeight: fbh, DisplayScaleX: sx, DisplayScaleY: sy }
  }
}

internal func DpiScale(w int32, h int32, fbw int32, fbh int32, displayScale float32 = 0.0F) Vector2 ->
  DisplayScale.DpiScale(w, h, fbw, fbh, displayScale)

internal sealed class WindowFamily {
  internal var Owner Window?
  internal var Modal bool
  internal var Children List[Window]?
  internal var BlockingChild Window?
  internal var PreviousFocus WeakReference?
  internal var Registered bool
  internal var Closing bool
  internal var CloseError Exception?
  internal var Dialog NativeFileDialog?
  internal var NativeDrop NativeDropState?
}

/// Hosts a Goo tree on one process-wide UI thread.
/// After Open or Attach, only RequestClose is safe from another thread. Use Application.Post or Application.InvokeAsync to marshal work to the UI thread.
/// Each instance has one lifetime. Create a new Window after closing.
/// A Cell or retained builder that reads a property in Build rebuilds when that property changes.
/// Event handlers and timers rebuild the Cell that adds them, except MetricsChanged and FramePresented handlers.
public partial class Window {
  private const OpOk = WindowOperationResult.Accepted
  private const PfNone = WindowPlacementFields.None
  private const PfSize = WindowPlacementFields.NormalSize
  private const PfPos = WindowPlacementFields.Position
  private const PfState = WindowPlacementFields.State
  private var backdrop WindowBackdrop
  private var backdropFallbackColor Color?
  private var contentUnderTitlebar bool
  private var initiallyVisible bool = true
  private var focusable bool = true
  private var topmost bool
  private var observedOcclusion WindowOcclusion
  private var nativeFocused bool
  private var family WindowFamily?
  private var minSize LayoutSize
  private var maxSize LayoutSize
  private var nativeMinWidth int32
  private var nativeMinHeight int32
  private var requestedSize LayoutSize?
  private var restoring WindowPlacement?
  private var titlebarDoubleClicked CellHandlers[Func[Point, bool]]
  private var uiScale float64 = 1.0
  private var uiScaleSet bool
  private var contentScale float64 = 1.0
  internal var preferences PlatformPreferences

  internal func resolvedFrameTheme() SystemTheme? ->
    switch ThemeModeInternal {
      case ThemeMode.Light: SystemTheme.Light
      case ThemeMode.Dark: SystemTheme.Dark
      case _: nil
    }

  /// Gets or sets whether macOS content extends under the transparent titlebar. Defaults to false.
  /// Keeps native window controls. Other platforms ignore it. A value set here stays when the Theme changes.
  public prop ContentUnderTitlebar bool {
    get -> Follow(contentUnderTitlebar)
    set(v) {
      requireUiThread("Window.ContentUnderTitlebar")
      ownContentUnderTitlebar = true
      applyContentUnderTitlebar(v)
    }
  }
  private func applyContentUnderTitlebar(v bool) {
    if !setUi("Window.ContentUnderTitlebar", ref contentUnderTitlebar, v) { return }
    sdl?.SetContentUnderTitlebar(v)
    requestRender()
  }

  /// Gets the macOS window controls' bounds in top-left window logical pixels, including titlebar height.
  /// Returns nil without overlapping native controls, including fullscreen and other platforms.
  public prop TitlebarControlsRect ElementRect? {
    get -> track(&tracked.TitlebarControlsRect, sdl?.TitlebarControlsRect)
  }
  /// Gets the reactive safe-area insets (system bars, notches, cutouts) in layout pixels.
  /// Reading this property in Build subscribes the owning Cell to changes.
  public prop SafeAreaInsets Edges { get -> track(&tracked.SafeAreaInsets, currentSafeAreaInsets()) }
  /// Gets the reactive software-keyboard (IME) insets in layout pixels.
  /// Reading this property in Build subscribes the owning Cell to changes.
  public prop KeyboardInsets Edges { get -> track(&tracked.KeyboardInsets, currentKeyboardInsets()) }

  private func currentSafeAreaInsets() Edges ->
    if let e = embeddedHost { scaleHostEdges(e.SafeAreaInsets, EffectiveUiScale) }
    else if let s = sdl { scaleHostEdges(s.SafeAreaInsets, NativeScale) }
    else { Edges(0) }

  private func currentKeyboardInsets() Edges ->
    if let e = embeddedHost { scaleHostEdges(e.KeyboardInsets, EffectiveUiScale) } else { Edges(0) }

  private func scaleHostEdges(raw Edges, scale float64) Edges {
    let d = Double.IsFinite(scale) && scale > 0.0 ? scale : 1.0
    let e = (has bool, len Length) ->
      !has ? Length.Px(0) : (len.Unit == LengthUnit.Px ? Length.Px(float64(len.Value) / d) : len)
    return Edges(e(raw.HasTop, raw.Top), e(raw.HasRight, raw.Right),
      e(raw.HasBottom, raw.Bottom), e(raw.HasLeft, raw.Left))
  }

  internal func SyncEmbeddedInsets() {
    tracked.SafeAreaInsets?.Sync(currentSafeAreaInsets())
    tracked.KeyboardInsets?.Sync(currentKeyboardInsets())
    requestRender()
  }

  internal func applyHostBackdrop(target SdlHost, mode WindowBackdrop) {
    let active = (mode is WindowBackdrop.Blurred or WindowBackdrop.Mica) && target.Transparent
    let winMat = mode == WindowBackdrop.Mica ? WindowsBackdropMaterial.Mica : WindowsBackdropMaterial.Acrylic
    let macMat = mode == WindowBackdrop.Mica
      ? MacOSBackdropMaterial.WindowBackground : MacOSBackdropMaterial.UnderWindowBackground
    target.SetBackdrop(active, WindowsBackdropOptions{ Material: winMat },
      MacOSBackdropOptions{ Material: macMat, State: MacOSBackdropState.Active }, WaylandBackdropOptions{})
  }

  /// Gets or sets the window surface compositing mode. Transparent, Blurred, and Mica request per-pixel alpha at Open.
  /// Native policy controls blur appearance. Unsupported hosts or opaque surfaces fall back to BackdropFallbackColor.
  /// A mode set here stays when the Theme changes.
  public prop Backdrop WindowBackdrop {
    get -> Follow(backdrop)
    set(v) {
      requireUiThread("Window.Backdrop")
      WinSubRange(Enum.IsDefined[WindowBackdrop](v), "value")
      ownBackdrop = true
      applyBackdrop(v)
    }
  }
  private func applyBackdrop(v WindowBackdrop) {
    if backdrop == v { return }
    if let s = sdl { applyHostBackdrop(s, v) }
    backdrop = v
    SettingChanged()
    requestRender()
  }

  /// Reports whether the open native host accepts blur and advertises support.
  /// The compositor can still vary or suppress its material according to system policy.
  public prop BackdropAvailable bool {
    get -> track(&tracked.Backdrop, IsTransparent
      && (backdrop is WindowBackdrop.Blurred or WindowBackdrop.Mica) && sdl?.BackdropAvailable == true)
  }

  /// Gets or sets the opaque window background used when requested blur is unavailable.
  /// Defaults to Background without its transparency. Foreground content is rendered over this color normally.
  /// A color set here stays when the Theme changes.
  public prop BackdropFallbackColor Color {
    get -> Follow(backdropFallbackColor ?? Background.WithOpacity(1.0))
    set(v) {
      requireUiThread("Window.BackdropFallbackColor")
      WinSubArg(v.A == uint8(255), "value", "Backdrop fallback must be opaque")
      ownBackdropFallback = true
      applyBackdropFallback(v)
    }
  }
  private func applyBackdropFallback(v Color?) {
    if backdropFallbackColor == v { return }
    backdropFallbackColor = v
    SettingChanged()
    requestRender()
  }

  private prop RenderBackground Color {
    get -> (backdrop is WindowBackdrop.Blurred or WindowBackdrop.Mica) && !BackdropAvailable
      ? BackdropFallbackColor
      : (backdrop == WindowBackdrop.Opaque && IsTransparent && Background.A < uint8(255)
        ? Background.WithOpacity(1.0) : Background)
  }

  /// Gets or initializes whether Open shows the desktop window. Configure before Open.
  public prop InitiallyVisible bool {
    get -> initiallyVisible
    init -> setInit("Window.InitiallyVisible", ref initiallyVisible, value,
      "Initial visibility must be configured before Open")
  }
  /// Gets whether the host reports a visible viewport and no accepted Hide is pending.
  public prop IsVisible bool {
    get -> track(&tracked.Visible, Showing)
  }
  internal prop Showing bool { get -> isOpen && !hostState.HidePending && host?.IsVisible == true }
  internal prop NativeInputSuppressed bool { get -> hostState.HidePending }
  /// Gets observed window occlusion.
  public prop Occlusion WindowOcclusion {
    get -> Follow(isOpen ? observedOcclusion : WindowOcclusion.Unknown)
  }
  /// Reports observed occlusion changes on the UI thread.
  public event OcclusionChanged Action[WindowOcclusion] {
    add { wire("Window.OcclusionChanged", ref notifications.OcclusionChanged, value, true) }
    remove { wire("Window.OcclusionChanged", ref notifications.OcclusionChanged, value, false) }
  }
  /// Gets supported native lifecycle operations, or None before Open or Attach.
  public prop Capabilities WindowCapabilities { get -> host?.Capabilities ?? WindowCapabilities.None }

  /// Gets or sets whether the desktop window may receive keyboard focus.
  /// Unsupported hosts treat changes as a safe no-op. Modal windows must remain focusable.
  public prop Focusable bool {
    get -> Follow(focusable)
    set(v) {
      requireUiThread("Window.Focusable")
      if focusable == v { return }
      WinSubCheck(v || (!Modal && !IsInputBlocked),
        "A modal window or its blocked owner must remain focusable")
      if let n = host && hasCap(n, WindowCapabilities.Focusability) { n.SetFocusable(v) }
      focusable = v
      SettingChanged()
      if !v && isOpen { handleFocusChanged(false) }
    }
  }

  /// Gets or sets the desktop topmost stacking preference.
  /// Unsupported hosts treat changes as a safe no-op. Desktop policy controls the final stacking order.
  public prop Topmost bool {
    get -> Follow(topmost)
    set(v) {
      if !setUi("Window.Topmost", ref topmost, v) { return }
      applyTopmost()
    }
  }

  // Windows removes the topmost style from an owner when a window it owns loses the style.
  private prop EffectiveTopmost bool {
    get -> topmost || (OperatingSystem.IsWindows() && Owner?.EffectiveTopmost == true)
  }

  private func applyTopmost() {
    guard let n = openHost && hasCap(n, WindowCapabilities.Topmost) else { return }
    let value = EffectiveTopmost
    let apply = () -> {
      if popup != nil { sdl?.StackPopupWithOwner() }
      else { try { n.SetTopmost(value) } catch (_ Exception) { } }
    }
    // Owned windows gain the style before this window and lose it after.
    if !value { apply() }
    if let children = family?.Children && OperatingSystem.IsWindows() {
      for child in children { child.applyTopmost() }
    }
    if value { apply() }
  }

  /// Reports changes to IsVisible on the owner thread.
  public event VisibilityChanged Action[bool] {
    add { wire("Window.VisibilityChanged", ref notifications.VisibilityChanged, value, true) }
    remove { wire("Window.VisibilityChanged", ref notifications.VisibilityChanged, value, false) }
  }

  private func finishShow(res WindowOperationResult) bool {
    let ok = res == OpOk
    if ok && hostState.HidePending {
      hostState.HidePending = false
      windowTarget?.SetHidden(false)
      handleFocusChanged(nativeFocused)
    }
    observeVisibility()
    return ok
  }

  /// Shows an open desktop window, optionally requesting activation. The mounted tree survives Hide.
  /// Activation follows RequestActivation, including modal child routing. Nonfocusable windows show passively.
  /// Embedded hosts return false.
  /// @param activate Whether to also request window activation.
  /// @returns True when the host accepted the request.
  public func Show(activate bool = true) bool {
    requireUiThread("Window.Show")
    if activate && focusable { return RequestActivation() }
    guard let n = openHost else { return false }
    return finishShow(n.ShowWithoutActivation())
  }

  /// Hides an open desktop window and cancels transient input without destroying its tree.
  /// Releases the swapchain and clip atlas after pending GPU work completes. Show recreates them.
  /// Modal windows and owners blocked by a modal child or chooser cannot be hidden.
  /// Visibility and input change immediately. Regular desktop unmapping can be deferred until pending queue calls complete.
  /// @returns True when the host accepted the hide request.
  public func Hide() bool {
    requireUiThread("Window.Hide")
    guard let n = openHost && !Modal && !IsInputBlocked else { return false }
    if !hasCap(n, WindowCapabilities.Visibility) { return n.Hide() == OpOk }
    if let target = windowTarget {
      target.SetHidden(true)
      if target.QueueWorkPending {
        hostState.HidePending = true
        observeVisibility()
        n.Wake()
        return true
      }
    }
    return hideNative(n) == OpOk
  }

  private func hideNative(n WindowHost) WindowOperationResult {
    let res = n.Hide()
    hostState.HidePending = false
    if res != OpOk { windowTarget?.SetHidden(false) }
    observeVisibility()
    return res
  }

  private func observeVisibility() {
    let visible = Showing
    if hostState.ObservedVisible == visible { return }
    hostState.ObservedVisible = visible
    tracked.Visible?.Sync(visible)
    if visible {
      host?.RefreshMetricsIfChanged()
      consumeNativeMetrics()
      windowTarget?.SetHidden(false)
      vkTarget?.RepeatFrameAfterShow()
      if nativeFocused { handleFocusChanged(true) }
      requestRender()
    } else { handleFocusChanged(false) }
    if let mgr = accessibility && mgr.Adapter is NativeAccessibilityAdapter {
      mgr.RequestDelivery()
      mgr.Publish(node)
    }
    notifications.VisibilityChanged.Raise(visible, (h, v) -> h(v))
  }

  /// Requests restoration of a minimized window, raising, and keyboard activation.
  /// Call on the owning UI thread in response to a user action. Desktop policy
  /// controls the outcome; observe IsFocused and FocusChanged for actual focus.
  /// Maximized/fullscreen state and the focused Goo element are preserved.
  /// Redirects to the active modal child. Wayland requests use SDL's xdg-activation token and recent input serial.
  /// @returns True when the host accepted the activation request.
  public func RequestActivation() bool {
    requireUiThread("Window.RequestActivation")
    if !isOpen || !focusable || family?.Dialog != nil { return false }
    if let child = family?.BlockingChild { return child.RequestActivation() }
    guard let n = openHost else { return false }
    return finishShow(n.RequestActivation())
  }

  /// Gets or initializes the native owner before Open. The owner must be an open desktop window on the same UI thread.
  /// Ownership cannot change while open. Self-ownership and ancestor cycles are rejected.
  public prop Owner Window? {
    get -> family?.Owner
    init(v) {
      requireBeforeOpen("Window.Owner", "Window ownership must be configured before Open")
      var anc = v
      while let cur = anc {
        WinSubArg(!Object.ReferenceEquals(cur, this), "value", "Window ownership must not contain a cycle")
        anc = cur.Owner
      }
      if family == nil && v == nil { return }
      (family ??= WindowFamily()).Owner = v
      if !uiScaleSet { invalidateUiScale() }
    }
  }

  /// Gets or initializes whether this window is modal to Owner. Configure before Open.
  /// One direct modal child may be open per owner. Nested dialogs use the active modal child as their owner.
  public prop Modal bool {
    get -> family?.Modal == true
    init(v) {
      requireBeforeOpen("Window.Modal", "Window modality must be configured before Open")
      if family != nil || v { (family ??= WindowFamily()).Modal = v }
    }
  }

  internal prop IsInputBlocked bool {
    get -> family?.BlockingChild?.isOpen == true || family?.Dialog != nil || nativeModal != nil
  }

  private func validateOwnership() {
    WinSubCheck(!Modal || Owner != nil, "A modal window requires an Owner")
    WinSubCheck(!Modal || (initiallyVisible && focusable), "Modal windows must open visible and focusable")
    if let p = Owner {
      p.requireUiThread("Owned Window.Open")
      WinSubCheck(p.openHost != nil && p.family?.Closing != true, "The owner must be open and not closing")
      if p.embeddedHost != nil {
        throw NotSupportedException("Embedded viewports cannot own native Goo windows")
      }
      WinSubCheck(!p.IsInputBlocked, "Use the active modal window as the owner of a nested window")
      WinSubCheck(!Modal || p.Showing, "A modal window requires a visible owner")
    }
    if let st = family { st.Closing = false }
  }

  private func registerOwnership() {
    guard let own = family, let p = own.Owner else { return }
    let pf = p.family ??= WindowFamily()
    (pf.Children ??= List[Window]()).Add(this)
    own.Registered = true
    if !own.Modal { return }
    if let focused = p.input.FocusedNode() { pf.PreviousFocus = WeakReference(focused) }
    pf.BlockingChild = this
    p.input.FocusLost(p.node, p.resolver)
    p.RefreshPlatformInput()
    p.markDirtyAndRender()
  }

  private func closeOwnedWindows() bool {
    guard let st = family, let children = st.Children else { return true }
    st.Closing = true
    let pending = children.ToArray()
    var done = true
    for i in 0 ... pending.Length {
      let child = pending[pending.Length - 1 - i]
      runCleanup(ref st.CloseError, () -> {
        child.popup?.Dismiss(PopupDismissReason.OwnerClosed)
        if child.isOpen { child.Close() }
      })
      if child.isOpen {
        done = false
        if child.popup != nil { break }
      }
    }
    if !done { host?.Wake() }
    return done
  }

  private func unregisterOwnership() {
    guard let own = family, let p = own.Owner, let pf = p.family && own.Registered else { return }
    own.Registered = false
    pf.Children?.Remove(this)
    if pf.BlockingChild != this { return }
    pf.BlockingChild = nil
    p.accessibility?.MarkDirty()
    let prev = pf.PreviousFocus
    pf.PreviousFocus = nil
    if p.openHost == nil || pf.Closing { return }
    p.RequestActivation()
    if let focused = prev?.Target as Node? && !focused.Retired { p.FocusElement(focused) }
    p.requestRender()
  }

  internal prop ResizeConstraints WindowResizeConstraints {
    get -> sdl?.ResizeConstraints ?? WindowResizeConstraints.None
  }

  private func setSizeLimit(op string, v LayoutSize, isMin bool) {
    requireUiThread(op)
    WinSubRange(validSizeLimit(v.Width) && validSizeLimit(v.Height), "value", "Size limits must be finite and nonnegative")
    if (isMin ? minSize : maxSize) == v { return }
    if isMin { applySizeLimits(v, maxSize) } else { applyMaximumSize(minSize, v) }
    if isMin { minSize = v } else { maxSize = v }
    SettingChanged()
  }

  private func validSizeLimit(v float64) bool -> Double.IsFinite(v) && v >= 0.0

  /// Gets or sets the client minimum size in layout units. Zero removes an axis limit.
  /// Each axis must be finite and nonnegative. A minimum wins over a smaller maximum. Embedded hosts are unsupported.
  public prop MinSize LayoutSize { get -> Follow(minSize) set(v) -> setSizeLimit("Window.MinSize", v, true) }
  /// Gets or sets the client maximum size in layout units. Zero removes an axis limit.
  /// Each axis must be finite and nonnegative. A larger minimum wins over a maximum. Embedded hosts are unsupported.
  public prop MaxSize LayoutSize { get -> Follow(maxSize) set(v) -> setSizeLimit("Window.MaxSize", v, false) }
  /// Measures the selected root axes once before the first map, within MaxSize and the display work area and at least MinSize.
  /// A root axis with a percentage or viewport-relative part keeps Size on that axis.
  /// Descendant viewport units use the declared Size during this measure. Later resizing belongs to the user.
  /// Ignored on embedded and Android hosts, which control the client size.
  public prop SizeToContent SizeToContent { get; init; }

  // The minimum wins over a smaller maximum. Zero means no maximum.
  private func maximumSize(min LayoutSize, max LayoutSize) LayoutSize -> LayoutSize(
    max.Width == 0.0 ? 0.0 : Math.Max(max.Width, min.Width), max.Height == 0.0 ? 0.0 : Math.Max(max.Height, min.Height))

  private func applyMaximumSize(min LayoutSize, max LayoutSize) {
    let limit = maximumSize(min, max)
    host?.SetMaximumSize(scaledSize(limit.Width), scaledSize(limit.Height))
  }

  private func applySizeLimits(min LayoutSize, max LayoutSize) {
    if max == default(LayoutSize) {
      applyMinimumSize(min)
      return
    }
    // The new minimum can exceed the old maximum.
    host?.SetMaximumSize(0, 0)
    applyMinimumSize(min)
    applyMaximumSize(min, max)
  }

  private func applyMinimumSize(s LayoutSize) {
    nativeMinWidth = scaledSize(s.Width)
    nativeMinHeight = scaledSize(s.Height)
    host?.SetMinimumSize(nativeMinWidth, nativeMinHeight)
  }

  private func constrainSize() {
    if embeddedHost == nil { applyMinimumSize(minSize) }
    width = Math.Max(width, nativeMinWidth)
    height = Math.Max(height, nativeMinHeight)
    let limit = maximumSize(minSize, maxSize)
    if limit.Width != 0.0 { width = Math.Min(width, scaledSize(limit.Width)) }
    if limit.Height != 0.0 { height = Math.Min(height, scaledSize(limit.Height)) }
  }

  private func measureInitialContent() {
    if SizeToContent == SizeToContent.None { return }
    guard let native = host else { return }
    let d = native.GetCurrentDisplay()
    let area = d?.UsableBounds ?? d?.Bounds
    let limit = maximumSize(minSize, maxSize)
    let cap = (lim float64, av float64?) ->
      Math.Min(lim != 0.0 ? lim : Double.PositiveInfinity, (av ?? Double.PositiveInfinity) / NativeScale)
    Size = MeasureContentSize(LayoutSize(cap(limit.Width, area?.Width), cap(limit.Height, area?.Height)),
      SizeToContent == SizeToContent.Width || SizeToContent == SizeToContent.Both,
      SizeToContent == SizeToContent.Height || SizeToContent == SizeToContent.Both)
    native.RefreshMetricsIfChanged()
    consumeNativeMetrics()
  }

  internal func MeasureContentSize(maximum LayoutSize, widthAxis bool = true, heightAxis bool = true,
    percentageSize LayoutSize? = nil) LayoutSize {
    UpdateTree()
    guard let tree = node else { return CurrentSize }
    var (depW, depH) = (tree.Width.Unit == LengthUnit.Percent, tree.Height.Unit == LengthUnit.Percent)
    if let decls = LengthDeclarations.Get(tree) {
      for e in decls.Values {
        if e.Field == StyleField.Width { depW = e.Value.DependsOnContainer }
        if e.Field == StyleField.Height { depH = e.Value.DependsOnContainer }
      }
    }
    let (mW, mH) = (widthAxis && (percentageSize != nil || !depW),
      heightAxis && (percentageSize != nil || !depH))
    if !mW && !mH { return CurrentSize }
    let basis = percentageSize ?? LayoutSize(float64(LayoutWidth), float64(LayoutHeight))
    let eng = layout.Engine
    var req = eng.RootRequest(float32(basis.Width), float32(basis.Height), layout.Density, tree.Direction)
    let mg = eng.ResolveMargins(tree, in req)
    let (mw, mh) = (mg.Sum(true), mg.Sum(false))
    req.Override = FlexOverride.Capped
    req.Width = mW ? FlexConstraint.Cap(float32(maximum.Width) - mw)
      : FlexConstraint.Exact(float32(basis.Width) - mw)
    req.Height = mH ? FlexConstraint.Cap(float32(maximum.Height) - mh)
      : FlexConstraint.Exact(float32(basis.Height) - mh)
    let m = eng.MeasureSubtree(tree, req)
    let cw = mW ? Math.Max(minSize.Width,
      Math.Min(FlexLayoutEngine.PixelRound(m.Width, layout.Density) + mw, maximum.Width)) : CurrentSize.Width
    let ch = mH ? Math.Max(minSize.Height,
      Math.Min(FlexLayoutEngine.PixelRound(m.Height, layout.Density) + mh, maximum.Height)) : CurrentSize.Height
    if percentageSize != nil {
      layout.PopupMeasuredWidth = tree.Width.Unit == LengthUnit.Percent ? float32(cw - mw) : nil
      layout.PopupMeasuredHeight = tree.Height.Unit == LengthUnit.Percent ? float32(ch - mh) : nil
      layout.laidOut = false
    }
    return LayoutSize(cw, ch)
  }

  internal func ClearPopupMeasurement() {
    layout.PopupMeasuredWidth = nil
    layout.PopupMeasuredHeight = nil
    layout.laidOut = false
  }

  private func hasField(f WindowPlacementFields, m WindowPlacementFields) bool -> (f & m) != PfNone

  // A value that is set later wins over a placement that waits for Open.
  private func dropRestored(fields WindowPlacementFields) {
    guard let saved = host == nil ? restoring : nil else { return }
    restoring = WindowPlacement{
      Fields: saved.Fields & ~fields, NormalBounds: saved.NormalBounds, State: saved.State,
      DisplayName: saved.DisplayName, DisplayBounds: saved.DisplayBounds, DisplayScale: saved.DisplayScale }
  }

  /// Matches display hints and clamps normal geometry to current usable bounds and size constraints.
  /// Before Open, the placement waits until the window opens. RestorePlacement does not read or write application settings.
  /// Saved Minimized becomes Normal. Native capture already retains the last non-minimized state.
  /// Wayland does not apply position. Fullscreen, focus and final geometry remain OS decisions.
  /// @param saved App-owned saved geometry, state and display hints.
  /// @returns True when at least one placement field was accepted by the host, or waits for Open.
  /// @exception InvalidOperationException when called off the window's bound owner thread.
  public func RestorePlacement(saved WindowPlacement) bool {
    requireUiThread("Window.RestorePlacement")
    if !saved.IsValid() { return false }
    if host == nil && isDesktopOs && !callbackClosing {
      restoring = saved
      return true
    }
    if !isOpen { return false }
    let displays = GetDisplays()
    if displays.Count == 0 { return false }
    let disp = matchPlacementDisplay(displays, saved)
    let area = disp.UsableBounds ?? disp.Bounds
    if area.Width <= 0.0 || area.Height <= 0.0 { return false }
    let (hasSz, hasPos) = (hasField(saved.Fields, PfSize), hasField(saved.Fields, PfPos))
    var b = saved.NormalBounds
    if hasPos && !hasSz {
      guard let cap = CapturePlacement() else { return false }
      b = ElementRect{ X: b.X, Y: b.Y, Width: cap.NormalBounds.Width, Height: cap.NormalBounds.Height }
    }
    let sc = NativeScale
    let limit = maximumSize(minSize, maxSize)
    let w = hasSz ? clampPlacementSize(b.Width, minSize.Width, limit.Width, area.Width, sc) : b.Width
    let h = hasSz ? clampPlacementSize(b.Height, minSize.Height, limit.Height, area.Height, sc) : b.Height
    var (px, py) = (b.X, b.Y)
    if hasPos {
      if saved.DisplayBounds.Width > 0.0 && saved.DisplayBounds.Height > 0.0 {
        px += disp.Bounds.X - saved.DisplayBounds.X
        py += disp.Bounds.Y - saved.DisplayBounds.Y
      }
      px = Math.Clamp(px, area.X, Math.Max(area.X, area.X + area.Width - w))
      py = Math.Clamp(py, area.Y, Math.Max(area.Y, area.Y + area.Height - h))
    }
    return ApplyPlacement(WindowPlacement{
      Fields: saved.Fields, NormalBounds: ElementRect{ X: px, Y: py, Width: w, Height: h },
      State: saved.State == WindowState.Minimized ? WindowState.Normal : saved.State,
      DisplayName: disp.Name, DisplayBounds: disp.Bounds, DisplayScale: disp.ContentScale }) != PfNone
  }

  private func clampPlacementSize(v float64, min float64, max float64, avail float64, scale float64) float64 {
    let lo = Math.Min(avail, Math.Max(1.0, Math.Ceiling(min * scale)))
    let hi = max == 0 ? avail : Math.Min(avail, Math.Ceiling(max * scale))
    return Math.Clamp(v, Math.Min(lo, hi), hi)
  }

  private func matchPlacementDisplay(displays IReadOnlyList[WindowDisplay],
    saved WindowPlacement) WindowDisplay {
    var (sel, matchedName, bestDist, bestScale) = (
      displays[0], false, Double.PositiveInfinity, Double.PositiveInfinity)
    let sb = saved.DisplayBounds
    let hasB = sb.Width > 0.0 && sb.Height > 0.0
    for d in displays {
      let same = saved.DisplayName.Length != 0
        && String.Equals(d.Name, saved.DisplayName, StringComparison.Ordinal)
      let b = d.Bounds
      let (dx, dy) = (b.X + b.Width / 2.0 - sb.X - sb.Width / 2.0,
        b.Y + b.Height / 2.0 - sb.Y - sb.Height / 2.0)
      let dist = hasB ? dx * dx + dy * dy : 0.0
      let sc = saved.DisplayScale > 0.0 ? Math.Abs(d.ContentScale - saved.DisplayScale) : 0.0
      if (same && !matchedName) || (same == matchedName
        && (dist < bestDist || (dist == bestDist && sc < bestScale))) {
        sel = d
        matchedName = same
        bestDist = dist
        bestScale = sc
      }
    }
    return sel
  }

  /// Captures normal client bounds and restorable state from the open native window.
  /// Maximized, fullscreen and minimized sizes do not replace normal bounds.
  /// Display hints are not permanent monitor IDs. Android and embedded hosts return nil.
  /// @returns Captured placement, or nil when closed, unsupported, or unavailable.
  /// @exception InvalidOperationException when called off the bound owner thread.
  public func CapturePlacement() WindowPlacement? {
    requireUiThread("Window.CapturePlacement")
    if embeddedHost != nil || OperatingSystem.IsAndroid() { return nil }
    guard let n = openHost else { return nil }
    let res = n.CapturePlacement()
    return res.IsSuccess ? res.Placement : nil
  }

  /// Applies supported fields on the owner thread, or stages normal size, position and state before Open.
  /// Geometry rounds to SDL integer screen units. Wayland never applies global position.
  /// Fullscreen display selection requires an open window. Unsupported fields remain absent from the returned mask.
  /// Applying normal geometry can wait for a finite native window transition.
  /// Capture again after native configure to observe the result. Android and embedded hosts return None.
  /// @param value Saved normal geometry, state and display matching hints.
  /// @returns The bitmask of fields accepted for application, or None when invalid, closed, unsupported, or failed.
  /// @exception InvalidOperationException when called off the bound owner thread.
  public func ApplyPlacement(value WindowPlacement) WindowPlacementFields {
    requireUiThread("Window.ApplyPlacement")
    if !value.IsValid() || embeddedHost != nil || OperatingSystem.IsAndroid() { return PfNone }
    if host != nil {
      guard let n = openHost else { return PfNone }
      let res = n.ApplyPlacement(value)
      return res.IsSuccess ? res.AppliedFields : PfNone
    }
    if !isDesktopOs { return PfNone }
    dropRestored(value.Fields)
    var applied = PfNone
    if hasField(value.Fields, PfSize) {
      requestedSize = nil
      width = int32(Math.Round(value.NormalBounds.Width))
      height = int32(Math.Round(value.NormalBounds.Height))
      constrainSize()
      MetricSubscriptions.MarkWindowDirty(this)
      requestRender()
      applied |= PfSize
    }
    if hasField(value.Fields, PfPos) && !OperatingSystem.IsLinux() {
      x = int32(Math.Round(value.NormalBounds.X))
      y = int32(Math.Round(value.NormalBounds.Y))
      syncPosition()
      positionSet = true
      applied |= PfPos
    }
    if hasField(value.Fields, PfState) {
      state = value.State
      applied |= PfState
    }
    return applied
  }

  /// Occurs on the UI thread when this window changes display, or when its display changes scale, position, mode or
  /// usable bounds. One change can raise it more than once.
  public event DisplayChanged Action {
    add { wire("Window.DisplayChanged", ref notifications.DisplayChanged, value, true) }
    remove { wire("Window.DisplayChanged", ref notifications.DisplayChanged, value, false) }
  }

  private func requireOpenHost(op string, msg string) WindowHost ->
    ui(op, openHost ?? throw InvalidOperationException(msg))

  /// Gets this window's current display, or nil for an embedded host or unavailable SDL display.
  /// Open the window first and call on its UI thread.
  /// @returns an immutable snapshot of the current display, or nil when unavailable.
  /// @exception InvalidOperationException when the window is closed or called off its UI thread.
  public func GetCurrentDisplay() WindowDisplay? ->
    requireOpenHost("Window.GetCurrentDisplay", "Open the window before querying its display")
      .GetCurrentDisplay()

  /// Gets an immutable snapshot of the current host's displays. Open the window first and call on its UI thread.
  /// IDs can become stale after hotplug or SDL restart. Embedded hosts return an empty list.
  public func GetDisplays() IReadOnlyList[WindowDisplay] ->
    requireOpenHost("Window.GetDisplays", "Open the window before querying displays").GetDisplays()

  /// Requests borderless fullscreen on the selected display, including retargeting an already-fullscreen window.
  /// This must run on the window's UI thread. Returns true when SDL accepts the request; acceptance does not
  /// guarantee compositor placement. The compositor may keep the current display when retargeting fullscreen.
  /// @param display The target display identifier.
  /// @returns True when the host accepted the fullscreen display request.
  public func SetFullscreenDisplay(display WindowDisplayId) bool {
    requireUiThread("Window.SetFullscreenDisplay")
    guard let n = openHost else { return false }
    let ok = n.SetFullscreenDisplay(display) == OpOk
    if ok { state = WindowState.Fullscreen }
    return ok
  }

  /// Occurs before a native titlebar double-click performs its default action.
  /// Uses platform click-sequence recognition; clickable/focusable content is excluded.
  /// Return true to replace the platform default action. Subscribe and handle on the window UI thread.
  public event TitlebarDoubleClicked Func[Point, bool] {
    add {
      wire("Window.TitlebarDoubleClicked", ref titlebarDoubleClicked, value, true)
      SyncTitlebarHook()
    }
    remove {
      wire("Window.TitlebarDoubleClicked", ref titlebarDoubleClicked, value, false)
      SyncTitlebarHook()
    }
  }

  private func SyncTitlebarHook() {
    if let n = sdl { SdlTitlebarHooks.Bind(n, titlebarDoubleClicked.IsEmpty ? nil : this) }
  }

  /// Starts a system move of the window. Call from a pointer, touch or key press handler.
  /// With the primary button held, the window follows the pointer.
  /// From a key press, Windows starts its keyboard move and Wayland sends xdg_toplevel.move with the key serial.
  /// Returning true means the request was sent. A Wayland compositor can still ignore it.
  /// Returns false unless the window is in the normal state on Windows or Wayland.
  /// @returns True when the host accepted the move request.
  public func BeginMove() bool -> beginInteraction("Window.BeginMove", WindowHitResult.Draggable) == OpOk

  /// Starts a system resize from an edge or corner. Call from a pointer, touch or key press handler.
  /// With the primary button held, the edge follows the pointer.
  /// From a key press, Windows starts its keyboard sizing and Wayland sends xdg_toplevel.resize with the key serial.
  /// Returning true means the request was sent. A Wayland compositor can still ignore it.
  /// Returns false unless the window is resizable and in the normal state on Windows or Wayland.
  /// On Wayland, returns false if the compositor constrains any requested edge.
  /// @param edge edge or corner to move
  /// @returns True when the host accepted the resize request.
  public func BeginResize(edge WindowEdge) bool {
    WinSubRange(edge >= WindowEdge.TopLeft && edge <= WindowEdge.Left, "edge")
    return resizable && beginInteraction("Window.BeginResize",
      WindowHitResult(int32(edge) + int32(WindowHitResult.TopLeft))) == OpOk
  }

  /// Shows the platform window menu at a point in layout units. Wayland compositors define its items.
  /// Returns false for undecorated Windows windows, which have no system menu.
  /// @param point menu position in layout units
  /// @returns True when the host accepted the system menu request.
  public func ShowSystemMenu(point Point) bool {
    requireUiThread("Window.ShowSystemMenu")
    guard let n = openSdl else { return false }
    return !(OperatingSystem.IsWindows() && !decorated)
      && n.ShowSystemMenu(int32(Math.Round(point.X * NativeScale)),
        int32(Math.Round(point.Y * NativeScale))) == OpOk
  }

  private func beginInteraction(name string, edge WindowHitResult) WindowOperationResult {
    requireUiThread(name)
    guard let n = sdl else { return isOpen ? WindowOperationResult.Unsupported : WindowOperationResult.Closed }
    return n.IsClosing ? WindowOperationResult.Closed
      : (state == WindowState.Normal ? n.BeginInteraction(edge) : WindowOperationResult.Unsupported)
  }

  internal func NativeTitlebarDoubleClick(px float64, py float64) bool {
    if !Double.IsFinite(px) || !Double.IsFinite(py) || px < 0.0 || py < 0.0
      || px >= float64(host?.LogicalWidth ?? width) || py >= float64(host?.LogicalHeight ?? height)
      || hitTest(int32(px), int32(py)) != WindowHitResult.Draggable { return false }
    let pos = Point{ X: px / NativeScale, Y: py / NativeScale }
    try { return titlebarDoubleClicked.Any(pos, (h, v) -> h(v)) } catch (error Exception) {
      Post(() -> ExceptionDispatchInfo.Capture(error).Throw())
      return true
    }
  }

  internal prop EffectiveUiScale float64 { get -> uiScaleSet ? uiScale : (Owner?.EffectiveUiScale ?? 1.0) }
  internal prop EffectiveContentScale float64 {
    // SdlHost applies the display scale when it creates a window, but not when it creates a popup.
    get -> host != nil || popup == nil ? contentScale : (Owner?.EffectiveContentScale ?? contentScale)
  }
  internal prop NativeScale float64 { get -> EffectiveUiScale * EffectiveContentScale }

  /// Gets or sets the layout and rendering scale, clamped to 0.5 through 3. The default is 1, or the owner's scale when not explicitly set.
  /// Size and its limits use layout units. Metrics reports the unscaled native logical size, framebuffer size, display scale, and UiScale.
  public prop UiScale float64 {
    get -> track(&tracked.Scale, EffectiveUiScale)
    set(v) {
      requireUiThread("Window.UiScale")
      WinSubRange(Double.IsFinite(v), "value")
      let prev = EffectiveUiScale
      uiScale = Math.Clamp(v, 0.5, 3.0)
      uiScaleSet = true
      if prev != EffectiveUiScale { invalidateUiScale() }
    }
  }

  /// Gets the display scale multiplied by UiScale, the factor used to snap layout positions and translation-only transforms to device pixels on both axes.
  /// Reads in Build and retained builders track display-scale and UiScale changes.
  public prop PixelScale float64 { get -> track(&tracked.PixelScale, float64(dpi.X) * NativeScale) }
  internal prop LayoutWidth float32 {
    get -> offscreenViewport?.X ?? float32(float64(host?.LogicalWidth ?? width) / NativeScale)
  }
  internal prop LayoutHeight float32 {
    get -> offscreenViewport?.Y ?? float32(float64(host?.LogicalHeight ?? height) / NativeScale)
  }
  internal prop RenderScale Vector2 { get -> dpi * float32(NativeScale) }

  private func propagateScaleChange(push bool) {
    input.ChangeUiScale(node, resolver, float32(NativeScale))
    pendingReconcileEffects |= FullReconcileEffects
    accessibility?.MarkDirty()
    MetricSubscriptions.MarkWindowDirty(this)
    MetricSubscriptions.MarkElementsDirty(this)
    if embeddedHost == nil {
      applySizeLimits(minSize, maxSize)
      if push { pushSize() }
    }
    if let children = family?.Children {
      for child in children { if !child.uiScaleSet { child.invalidateUiScale() } }
    }
  }

  private func invalidateUiScale() {
    using let _ = WinSubOriginScope(LayoutCause.Environment)
    propagateScaleChange(true)
    tracked.SafeAreaInsets?.Sync(currentSafeAreaInsets())
    tracked.KeyboardInsets?.Sync(currentKeyboardInsets())
    wakeRender()
  }

  private func scaledSize(v float64) int32 ->
    int32(Math.Min(float64(Int32.MaxValue), Math.Round(v * NativeScale)))

  private func scaledPopupSize(v float64) int32 ->
    Math.Max(1, int32(Math.Min(float64(Int32.MaxValue), Math.Ceiling(v * NativeScale - 1e-6))))

  /// Gets the current host accessibility and appearance preferences snapshot.
  public prop Preferences PlatformPreferences { get -> track(&tracked.Preferences, preferences) }
  /// Reports preference changes after affected layout and motion policy are updated.
  public event PreferencesChanged Action[PlatformPreferences] {
    add { wire("Window.PreferencesChanged", ref notifications.PreferencesChanged, value, true) }
    remove { wire("Window.PreferencesChanged", ref notifications.PreferencesChanged, value, false) }
  }

  private func applyPreferences(value PlatformPreferences) {
    if preferences == value { return }
    using let _ = WinSubOriginScope(LayoutCause.Environment)
    let prev = preferences
    preferences = value
    tracked.Preferences?.Sync(value)
    if (prev.TextScaleFactor ?? 1.0) != (value.TextScaleFactor ?? 1.0) {
      if let root = node { resolver.ApplyTextScaleTree(root) }
      resolver.ApplyTextScaleTree(portalRoot)
      enqueueRetainedInvalidation(FullReconcileEffects)
    }
    if (prev.ReducedMotion == true) != (value.ReducedMotion == true) {
      motionPump.ReducedMotion = value.ReducedMotion == true
      requestRender()
    }
    if prev.Theme != value.Theme || (prev.HighContrast == true) != (value.HighContrast == true) {
      refreshThemeForPreferences()
    }
    notifications.PreferencesChanged.Raise(value, (h, v) -> h(v))
  }
}
