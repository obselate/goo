package Goo

import System

/// Identifies the window edge or corner that Window.BeginResize moves.
public enum WindowEdge { TopLeft; Top; TopRight; Right; BottomRight; Bottom; BottomLeft; Left }

/// Hosts a Goo tree in a native window.
public partial class Window {
  private var titlebarDoubleClicked Func[Point, bool]?

  /// Occurs before a native titlebar double-click performs its default action.
  /// Uses platform click-sequence recognition; clickable/focusable content is excluded.
  /// Return true to replace the platform default action. Subscribe and handle on the window UI thread.
  public event TitlebarDoubleClicked Func[Point, bool] {
    add {
      requireUiThread("Window.TitlebarDoubleClicked")
      titlebarDoubleClicked += value
      SyncTitlebarHook()
    }
    remove {
      requireUiThread("Window.TitlebarDoubleClicked")
      titlebarDoubleClicked -= value
      SyncTitlebarHook()
    }
  }

  private func SyncTitlebarHook() {
    if let native = host as SdlHost {
      SdlTitlebarHooks.Bind(native, titlebarDoubleClicked != nil ? this : nil)
    }
  }

  /// Starts a system move of the window. Call from a pointer, touch or key press handler.
  /// With the primary button held, the window follows the pointer.
  /// From a key press, Windows starts its keyboard move and Wayland sends xdg_toplevel.move with the key serial.
  /// Returning true means the request was sent. A Wayland compositor can still ignore it.
  /// Returns false unless the window is in the normal state on Windows or Wayland.
  /// @returns True when the host accepted the move request.
  public func BeginMove() bool -> beginInteraction("Window.BeginMove", WindowHitResult.Draggable) == WindowOperationResult.Accepted

  /// Starts a system resize from an edge or corner. Call from a pointer, touch or key press handler.
  /// With the primary button held, the edge follows the pointer.
  /// From a key press, Windows starts its keyboard sizing and Wayland sends xdg_toplevel.resize with the key serial.
  /// Returning true means the request was sent. A Wayland compositor can still ignore it.
  /// Returns false unless the window is resizable and in the normal state on Windows or Wayland.
  /// On Wayland, returns false if the compositor constrains any requested edge.
  /// @param edge edge or corner to move
  /// @returns True when the host accepted the resize request.
  public func BeginResize(edge WindowEdge) bool {
    let target = switch edge {
      case WindowEdge.TopLeft: WindowHitResult.TopLeft
      case WindowEdge.Top: WindowHitResult.Top
      case WindowEdge.TopRight: WindowHitResult.TopRight
      case WindowEdge.Right: WindowHitResult.Right
      case WindowEdge.BottomRight: WindowHitResult.BottomRight
      case WindowEdge.Bottom: WindowHitResult.Bottom
      case WindowEdge.BottomLeft: WindowHitResult.BottomLeft
      case WindowEdge.Left: WindowHitResult.Left
      case _: throw ArgumentOutOfRangeException("edge")
    }
    return resizable && beginInteraction("Window.BeginResize", target) == WindowOperationResult.Accepted
  }

  /// Shows the platform window menu at a point in layout units. Wayland compositors define its items.
  /// Returns false for undecorated Windows windows, which have no system menu.
  /// @param point menu position in layout units
  /// @returns True when the host accepted the system menu request.
  public func ShowSystemMenu(point Point) bool {
    requireUiThread("Window.ShowSystemMenu")
    guard let native = host as SdlHost? else { return false }
    if native.IsClosing { return false }
    if OperatingSystem.IsWindows() && !decorated { return false }
    return native.ShowSystemMenu(int32(Math.Round(point.X * NativeScale)), int32(Math.Round(point.Y * NativeScale))) == WindowOperationResult.Accepted
  }

  private func beginInteraction(name string, edge WindowHitResult) WindowOperationResult {
    requireUiThread(name)
    guard let native = host as SdlHost? else { return IsOpen ? WindowOperationResult.Unsupported : WindowOperationResult.Closed }
    if native.IsClosing { return WindowOperationResult.Closed }
    return state == WindowState.Normal ? native.BeginInteraction(edge) : WindowOperationResult.Unsupported
  }

  internal func NativeTitlebarDoubleClick(px float64, py float64) bool {
    if !Double.IsFinite(px) || !Double.IsFinite(py) || px < 0.0 || py < 0.0
      || px >= float64(host?.LogicalWidth ?? width) || py >= float64(host?.LogicalHeight ?? height)
      || hitTest(int32(px), int32(py)) != WindowHitResult.Draggable { return false }
    guard let callback = titlebarDoubleClicked else { return false }
    let position = Point{ X: px / NativeScale, Y: py / NativeScale }
    try {
      for handler in Delegate.EnumerateInvocationList[Func[Point, bool]](callback) {
        if handler(position) { return true }
      }
      return false
    } catch (error Exception) {
      // Surface user callback failures from managed dispatch, never through a native ABI.
      Post(() -> { System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(error).Throw() })
      return true
    }
  }
}
