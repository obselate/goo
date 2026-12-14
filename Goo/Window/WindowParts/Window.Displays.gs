package Goo

import System
import System.Collections.Generic

/// Identifies one SDL display in the current process. The value can become stale after display changes.
public struct WindowDisplayId : IEquatable[WindowDisplayId] {
  private var nativeValue uint32
  internal prop NativeValue uint32{ get -> nativeValue init -> nativeValue = value }

  /// Reports whether this display ID equals another.
  public func Equals(other WindowDisplayId) bool -> nativeValue == other.nativeValue

  /// Reports whether this display ID equals another object.
  public override func Equals(obj object?) bool -> if obj is WindowDisplayId other { nativeValue == other.nativeValue } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> nativeValue.GetHashCode()
}

/// Reports whether two window display IDs are equal.
public func (left WindowDisplayId) operator == (right WindowDisplayId) bool -> left.Equals(right)

/// Reports whether two window display IDs differ.
public func (left WindowDisplayId) operator != (right WindowDisplayId) bool -> !left.Equals(right)

/// Describes one display from an immutable SDL inventory snapshot.
public struct WindowDisplay : IEquatable[WindowDisplay] {
  private let id WindowDisplayId
  private let name string?
  private let bounds ElementRect
  private let usableBounds ElementRect?
  private let contentScale float64

  /// Gets the opaque process-local display ID.
  public prop Id WindowDisplayId{ get -> id }
  /// Gets the SDL display name.
  public prop Name string{ get -> name ?? "" }
  /// Gets the display bounds in SDL screen coordinates.
  public prop Bounds ElementRect{ get -> bounds }
  /// Gets usable non-fullscreen bounds, or nil if SDL could not provide them.
  public prop UsableBounds ElementRect?{ get -> usableBounds }
  /// Gets SDL's expected content scale for the display, or zero if SDL cannot provide it. A window scale can differ.
  public prop ContentScale float64{ get -> contentScale }

  internal init(id WindowDisplayId, name string, bounds ElementRect,
    usableBounds ElementRect?, contentScale float64) {
    this.id = id
    this.name = name ?? ""
    this.bounds = bounds
    this.usableBounds = usableBounds
    this.contentScale = contentScale
  }

  /// Reports whether this display snapshot equals another.
  public func Equals(other WindowDisplay) bool ->
    id == other.id && String.Equals(Name, other.Name, StringComparison.Ordinal)
      && bounds == other.bounds && EqualityComparer[ElementRect?].Default.Equals(usableBounds, other.usableBounds)
      && contentScale.Equals(other.contentScale)

  /// Reports whether this display snapshot equals another object.
  public override func Equals(obj object?) bool -> if obj is WindowDisplay other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(id, Name, bounds, usableBounds, contentScale)
}

/// Reports whether two window display snapshots are equal.
public func (left WindowDisplay) operator == (right WindowDisplay) bool -> left.Equals(right)

/// Reports whether two window display snapshots differ.
public func (left WindowDisplay) operator != (right WindowDisplay) bool -> !left.Equals(right)

/// Provides current desktop display information and selects a native fullscreen output.
public partial class Window {
  /// Occurs on the UI thread when this window changes display or native display scale.
  public event DisplayChanged Action{
    add{
      requireUiThread("Window.DisplayChanged")
      notifications.AddDisplayChanged(value)
    }
    remove{
      requireUiThread("Window.DisplayChanged")
      notifications.RemoveDisplayChanged(value)
    }
  }

  /// Gets this window's current display, or nil for an embedded host or unavailable SDL display.
  /// Open the window first and call on its UI thread.
  /// @returns an immutable snapshot of the current display, or nil when unavailable.
  /// @exception InvalidOperationException when the window is closed or called off its UI thread.
  public func GetCurrentDisplay() WindowDisplay? {
    requireUiThread("Window.GetCurrentDisplay")
    guard let native = host else {
      throw InvalidOperationException("Open the window before querying its display")
    }
    if !IsOpen || native.IsClosing {
      throw InvalidOperationException("Open the window before querying its display")
    }
    return native.GetCurrentDisplay()
  }

  /// Gets an immutable snapshot of the current host's displays. Open the window first and call on its UI thread.
  /// IDs can become stale after hotplug or SDL restart. Embedded hosts return an empty list.
  public func GetDisplays() IReadOnlyList[WindowDisplay] {
    requireUiThread("Window.GetDisplays")
    guard let native = host else {
      throw InvalidOperationException("Open the window before querying displays")
    }
    if !IsOpen || native.IsClosing {
      throw InvalidOperationException("Open the window before querying displays")
    }
    return native.GetDisplays()
  }

  /// Requests borderless fullscreen on the selected display, including retargeting an already-fullscreen window.
  /// This must run on the window's UI thread. Returns Closed before Open or after close, Unsupported for embedded
  /// hosts, Failed for a stale ID or native failure, and Accepted when SDL accepts the request. Acceptance does not
  /// guarantee compositor placement. The compositor may keep the current display when retargeting fullscreen.
  public func SetFullscreenDisplay(display WindowDisplayId) WindowOperationResult {
    requireUiThread("Window.SetFullscreenDisplay")
    guard let native = host else { return WindowOperationResult.Closed }
    if !IsOpen || native.IsClosing { return WindowOperationResult.Closed }
    let result = native.SetFullscreenDisplay(display)
    if result == WindowOperationResult.Accepted {
      state = WindowState.Fullscreen
    }
    return result
  }
}
