package Goo

import System

/// Selects an interactive native popup or an input-transparent tooltip.
public enum PopupKind {
  /// Receives input and joins the owner's native popup grab chain.
  Menu;
  /// Does not receive keyboard or pointer input.
  Tooltip
}

/// Identifies why a complete native popup chain was dismissed.
public enum PopupDismissReason {
  /// The application requested dismissal.
  Programmatic;
  /// Escape dismissed the popup.
  Escape;
  /// Input outside the popup chain dismissed it.
  OutsideInteraction;
  /// Keyboard focus left the owner and popup chain.
  FocusLost;
  /// The owner became hidden.
  OwnerHidden;
  /// The owner closed.
  OwnerClosed;
  /// The compositor dismissed the popup without a more specific reason.
  PlatformDismissed
}

/// Hosts one new Goo root in a transient native surface outside its owner's bounds.
/// Create a new root and PopupWindow for each opening. Portal ownership is unchanged.
public partial class PopupWindow : IDisposable {
  private let owner Window
  private let window Window
  private let kind PopupKind
  private var disposed bool
  private var started bool
  private var announced bool
  private var closing bool
  private var reason PopupDismissReason
  private var previousFocus WeakReference?
  private var embeddedSurface EmbeddedPopupSurface?
  private var requestedSize LayoutSize?
  private var requestedMaximum LayoutSize?
  private var requestedPlacement PortalPlacement
  internal var NativeTimestamp uint64

  /// Creates a popup with an independent root and a desktop or Android owner.
  /// @param owner The open native owner on the same UI thread.
  /// @param root A root Cell not mounted in another window.
  /// @param kind Interactive menu or input-transparent tooltip.
  public init(owner Window, root Cell, kind PopupKind = PopupKind.Menu) {
    ArgumentNullException.ThrowIfNull(owner, "owner")
    checkArgs(root, kind)
    owner.RequireElementHandleThread("PopupWindow")
    this.owner = owner
    this.kind = kind
    window = makeHosted(owner, root)
  }

  /// Creates a submenu whose native parent is another open popup.
  /// @param owner The open parent popup on the same UI thread.
  /// @param root A root Cell not mounted in another window.
  /// @param kind Interactive menu or input-transparent tooltip.
  public init(owner PopupWindow, root Cell, kind PopupKind = PopupKind.Menu) {
    ArgumentNullException.ThrowIfNull(owner, "owner")
    checkArgs(root, kind)
    owner.requireUsable()
    this.owner = owner.window
    this.kind = kind
    window = makeHosted(owner.window, root)
  }

  private func checkArgs(root Cell, kind PopupKind) {
    ArgumentNullException.ThrowIfNull(root, "root")
    WinSubRange(kind == PopupKind.Menu || kind == PopupKind.Tooltip, "kind")
  }

  private func makeHosted(parent Window, root Cell) Window {
    let w = Window{
      Root: root, Owner: parent, InitiallyVisible: false,
      Background: Color.Transparent, Backdrop: WindowBackdrop.Transparent
    }
    w.ConfigurePopup(this)
    return w
  }

  private func onUi[T any](op string, val T) T {
    owner.RequireElementHandleThread(op)
    return val
  }

  private var dismissed CellHandlers[Action[PopupDismissReason]]

  /// Reports whether the surface is open, including deferred GPU retirement during close.
  public prop IsOpen bool { get -> window.IsOpen }
  /// Reports whether the popup surface currently holds native keyboard focus.
  public prop IsFocused bool { get -> onUi("PopupWindow.IsFocused", window.IsFocused) }
  /// Gets the current logical and framebuffer metrics on the owner thread.
  public prop Metrics WindowMetrics { get -> onUi("PopupWindow.Metrics", window.Metrics) }

  /// Runs once after the popup and all descendants release their native resources.
  public event Dismissed Action[PopupDismissReason] {
    add { dismissed.Add(value) }
    remove { dismissed.Remove(value) }
  }

  /// Opens a native popup relative to its parent's content rectangle in layout units.
  public func Open(anchor ElementRect, size LayoutSize? = nil, maximum LayoutSize? = nil,
    placement PortalPlacement = PortalPlacement.BottomStart) bool {
    requireUsable()
    ValidatePlacement(anchor, size, maximum, placement)
    WinSubCheck(!started, "Create a new PopupWindow and root for each opening")
    if !owner.CanOpenPopup() { return false }
    NativeTimestamp = PopupInputContext.Timestamp
    closing = false
    reason = PopupDismissReason.Programmatic
    requestedSize = size
    requestedMaximum = maximum
    requestedPlacement = placement
    window.SetPopupPlacement(anchor, resolveSize(size, maximum), placement)
    if let focused = owner.PopupFocusedNode { previousFocus = WeakReference(focused) }
    started = true
    try {
      if let factory = owner.EmbeddedPopupFactory {
        let s = factory(window, kind, Dismiss)
        embeddedSurface = s
        if !s.Open(anchor, window.NativeLogicalWidth, window.NativeLogicalHeight,
          window.NativePopupPlacement) {
          s.Dispose()
          embeddedSurface = nil
          return false
        }
      } else {
        window.Open()
        window.ShowNativePopup()
      }
      owner.SuspendPopupInput(kind)
      announced = true
      return true
    } catch (e Exception) when (e is PopupActivationException
      || e is EntryPointNotFoundException || e is InvalidOperationException) {
      window.Close()
      return false
    }
  }

  /// Updates requested size and parent-local placement without changing the root.
  /// An omitted size, maximum or placement keeps its last value. A popup without a size measures its root again.
  public func UpdatePlacement(anchor ElementRect, size LayoutSize? = nil, maximum LayoutSize? = nil,
    placement PortalPlacement? = nil) bool {
    requireUsable()
    let nextSize = size ?? requestedSize
    let nextMaximum = maximum ?? requestedMaximum
    let nextPlacement = placement ?? requestedPlacement
    ValidatePlacement(anchor, nextSize, nextMaximum, nextPlacement)
    requestedSize = nextSize
    requestedMaximum = nextMaximum
    requestedPlacement = nextPlacement
    return IsOpen && !closing
      && window.UpdateNativePopup(anchor, resolveSize(nextSize, nextMaximum), nextPlacement, embeddedSurface)
        == WindowOperationResult.Accepted
  }

  /// Requests descendant-first dismissal. GPU retirement can defer native destruction.
  public func Close() -> Dismiss(PopupDismissReason.Programmatic)

  /// Requests dismissal and prevents this instance from reopening.
  public func Dispose() {
    owner.RequireElementHandleThread("PopupWindow.Dispose")
    if disposed { return }
    disposed = true
    Dismiss(PopupDismissReason.Programmatic)
  }

  private func requireUsable() {
    owner.RequireElementHandleThread("PopupWindow")
    ObjectDisposedException.ThrowIf(disposed, "PopupWindow")
  }

  private func resolveSize(size LayoutSize?, maximum LayoutSize?) LayoutSize {
    if let explicit = size {
      window.ClearPopupMeasurement()
      return explicit
    }
    let area = owner.PopupMaximum
    let bounds = LayoutSize(Math.Min(maximum?.Width ?? area.Width, area.Width),
      Math.Min(maximum?.Height ?? area.Height, area.Height))
    let m = window.MeasureContentSize(bounds, percentageSize: bounds)
    let minDim = 1.0 / float64(window.UiScale)
    return LayoutSize(Math.Max(minDim, Math.Min(m.Width, bounds.Width)),
      Math.Max(minDim, Math.Min(m.Height, bounds.Height)))
  }

  internal prop Kind PopupKind { get -> kind }

  internal func Dismiss(value PopupDismissReason) {
    owner.RequireElementHandleThread("PopupWindow.Close")
    if !IsOpen || closing { return }
    closing = true
    reason = value
    window.RequestClose()
    window.DismissChildPopups(value)
    embeddedSurface?.RequestClose()
  }

  internal func CompleteDismissal() {
    let focus = previousFocus?.Target as Node?
    previousFocus = nil
    let surface = embeddedSurface
    embeddedSurface = nil
    surface?.Dispose()
    if !announced { return }
    announced = false
    if kind == PopupKind.Menu { owner.RestorePopupInput(focus) }
    dismissed.Raise(reason, (h, v) -> h(v))
  }

  shared {
    internal func PopupCoordinate(value float64, scale float32) int32 {
      let r = Math.Round(value * float64(scale))
      WinSubRange(r >= float64(Int32.MinValue) && r <= float64(Int32.MaxValue),
        "anchor", "Scaled popup coordinates exceed the native range")
      return int32(r)
    }

    internal func PopupPosition(anchor ElementRect, width int32, height int32,
      placement PortalPlacement, scale float32) Point {
    let (l, t) = (float64(PopupCoordinate(anchor.X, scale)), float64(PopupCoordinate(anchor.Y, scale)))
    let (aw, ah) = (float64(PopupCoordinate(anchor.Width, scale)),
      float64(PopupCoordinate(anchor.Height, scale)))
      let x = switch placement {
        case PortalPlacement.Bottom or PortalPlacement.Top: l + (aw - width) / 2.0
        case PortalPlacement.BottomEnd or PortalPlacement.TopEnd: l + aw - width
        case PortalPlacement.RightStart or PortalPlacement.Right or PortalPlacement.RightEnd: l + aw
        case PortalPlacement.LeftStart or PortalPlacement.Left or PortalPlacement.LeftEnd: l - width
        case _: l
      }
      let y = switch placement {
        case PortalPlacement.TopStart or PortalPlacement.Top or PortalPlacement.TopEnd: t - height
        case PortalPlacement.Right or PortalPlacement.Left: t + (ah - height) / 2.0
        case PortalPlacement.RightEnd or PortalPlacement.LeftEnd: t + ah - height
        case PortalPlacement.RightStart or PortalPlacement.LeftStart: t
        case _: t + ah
      }
      return Point{ X: PopupCoordinate(x, 1.0F), Y: PopupCoordinate(y, 1.0F) }
    }

    internal func ValidatePlacement(anchor ElementRect, size LayoutSize?, maximum LayoutSize?,
      placement PortalPlacement) {
      WinSubRange(Double.IsFinite(anchor.X) && Double.IsFinite(anchor.Y) && Double.IsFinite(anchor.Width)
        && Double.IsFinite(anchor.Height) && anchor.Width >= 0.0 && anchor.Height >= 0.0, "anchor")
      let check = (v LayoutSize, n string) -> WinSubRange(
        Double.IsFinite(v.Width) && Double.IsFinite(v.Height) && v.Width > 0.0 && v.Height > 0.0, n)
      if let v = size { check(v, "size") }
      if let v = maximum { check(v, "maximum") }
      WinSubRange(validPortalPlacement(placement), "placement")
    }
  }
}

internal class PopupActivationException(message string) : InvalidOperationException(message) { }
