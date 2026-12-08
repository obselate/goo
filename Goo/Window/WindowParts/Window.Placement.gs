package Goo

import System
import System.Collections.Generic

/// Captures supported desktop placement and applies explicit geometry requests.
public partial class Window {
    /// Matches display hints and clamps normal geometry to current usable bounds and size constraints.
    /// Open the window hidden first. RestorePlacement does not read or write application settings.
    /// Saved Minimized becomes Normal. Native capture already retains the last non-minimized state.
    /// Wayland does not apply position. Fullscreen, focus and final geometry remain OS decisions.
    /// @param saved App-owned saved geometry, state and display hints.
    /// @returns Accepted with the applied mask, Closed, Unsupported, or Failed for invalid data or host failure.
    /// @exception InvalidOperationException when called off the window's bound owner thread.
    public func RestorePlacement(saved WindowPlacement) WindowPlacementResult {
        requireUiThread("Window.RestorePlacement")
        if !saved.IsValid() {
            return WindowPlacementResult(WindowOperationResult.Failed, error: "Placement data is invalid")
        }
        if !IsOpen { return WindowPlacementResult(WindowOperationResult.Closed) }
        let displays = GetDisplays()
        if displays.Count == 0 { return WindowPlacementResult(WindowOperationResult.Unsupported) }
        let display = matchPlacementDisplay(displays, saved)
        let area = display.UsableBounds ?? display.Bounds
        if area.Width <= 0.0 || area.Height <= 0.0 {
            return WindowPlacementResult(WindowOperationResult.Failed, error: "The current display has no usable bounds")
        }
        let size = (saved.Fields & WindowPlacementFields.NormalSize) != WindowPlacementFields.None
        let position = (saved.Fields & WindowPlacementFields.Position) != WindowPlacementFields.None
        var bounds = saved.NormalBounds
        if position && !size {
            let captured = CapturePlacement()
            if captured.Status != WindowOperationResult.Accepted { return captured }
            let normal = captured.Placement!!.NormalBounds
            bounds = ElementRect{ X: bounds.X, Y: bounds.Y, Width: normal.Width, Height: normal.Height }
        }
        var w = bounds.Width
        var h = bounds.Height
        if size {
            let scale = NativeScale
            w = clampPlacementSize(w, MinSize.Width, MaxSize.Width, area.Width, scale)
            h = clampPlacementSize(h, MinSize.Height, MaxSize.Height, area.Height, scale)
        }
        var px = bounds.X
        var py = bounds.Y
        if position {
            if saved.DisplayBounds.Width > 0.0 && saved.DisplayBounds.Height > 0.0 {
                px += display.Bounds.X - saved.DisplayBounds.X
                py += display.Bounds.Y - saved.DisplayBounds.Y
            }
            px = Math.Clamp(px, area.X, Math.Max(area.X, area.X + area.Width - w))
            py = Math.Clamp(py, area.Y, Math.Max(area.Y, area.Y + area.Height - h))
        }
        return ApplyPlacement(WindowPlacement{
            Fields: saved.Fields,
            NormalBounds: ElementRect{ X: px, Y: py, Width: w, Height: h },
            State: if saved.State == WindowState.Minimized { WindowState.Normal } else { saved.State },
            DisplayName: display.Name, DisplayBounds: display.Bounds, DisplayScale: display.ContentScale,
        })
    }

    private func clampPlacementSize(value float64, minimum float64, maximum float64, available float64, scale float64) float64 {
        let lower = Math.Min(available, Math.Max(1.0, Math.Ceiling(float64(minimum) * scale)))
        let upper = if maximum == 0 { available } else { Math.Min(available, Math.Ceiling(float64(maximum) * scale)) }
        return Math.Clamp(value, Math.Min(lower, upper), upper)
    }

    private func matchPlacementDisplay(displays IReadOnlyList[WindowDisplay], saved WindowPlacement) WindowDisplay {
        var selected = displays[0]
        var matchedName = false
        var bestDistance = Double.PositiveInfinity
        var bestScale = Double.PositiveInfinity
        for display in displays {
            let sameName = saved.DisplayName.Length != 0
                && String.Equals(display.Name, saved.DisplayName, StringComparison.Ordinal)
            let dx = display.Bounds.X + display.Bounds.Width / 2.0 - saved.DisplayBounds.X - saved.DisplayBounds.Width / 2.0
            let dy = display.Bounds.Y + display.Bounds.Height / 2.0 - saved.DisplayBounds.Y - saved.DisplayBounds.Height / 2.0
            let distance = if saved.DisplayBounds.Width > 0.0 && saved.DisplayBounds.Height > 0.0 { dx * dx + dy * dy }
                else { 0.0 }
            let scale = if saved.DisplayScale > 0.0 { Math.Abs(display.ContentScale - saved.DisplayScale) }
                else { 0.0 }
            if (sameName && !matchedName) || (sameName == matchedName
                && (distance < bestDistance || (distance == bestDistance && scale < bestScale))) {
                selected = display
                matchedName = sameName
                bestDistance = distance
                bestScale = scale
            }
        }
        return selected
    }
    /// Captures normal client bounds and restorable state from the open native window.
    /// Maximized, fullscreen and minimized sizes do not replace normal bounds.
    /// Display hints are not permanent monitor IDs. Android and embedded hosts return Unsupported.
    /// @returns Accepted with owned placement, Closed without an open window, or an explicit host failure.
    /// @exception InvalidOperationException when called off the bound owner thread.
    public func CapturePlacement() WindowPlacementResult {
        requireUiThread("Window.CapturePlacement")
        if embeddedHost != nil || OperatingSystem.IsAndroid() {
            return WindowPlacementResult(WindowOperationResult.Unsupported)
        }
        guard let native = host else { return WindowPlacementResult(WindowOperationResult.Closed) }
        if !IsOpen || native.IsClosing { return WindowPlacementResult(WindowOperationResult.Closed) }
        return native.CapturePlacement()
    }

    /// Applies supported fields on the owner thread, or stages normal size, position and state before Open.
    /// Geometry rounds to SDL integer screen units. Wayland never applies global position.
    /// Fullscreen display selection requires an open window. Unsupported fields remain absent from AppliedFields.
    /// Accepted means the request was accepted, not that the compositor granted its final geometry or state.
    /// Applying normal geometry can wait for a finite native window transition.
    /// Capture again after native configure to observe the result. Android and embedded hosts return Unsupported.
    /// @param value Saved normal geometry, state and display matching hints.
    /// @returns Applied fields with Accepted, Unsupported, Closed, or Failed for invalid data or native failure.
    /// @exception ArgumentNullException when value is nil.
    /// @exception InvalidOperationException when called off the bound owner thread.
    public func ApplyPlacement(value WindowPlacement) WindowPlacementResult {
        requireUiThread("Window.ApplyPlacement")
        if !value.IsValid() {
            return WindowPlacementResult(WindowOperationResult.Failed, error: "Placement data is invalid")
        }
        if embeddedHost != nil || OperatingSystem.IsAndroid() {
            return WindowPlacementResult(WindowOperationResult.Unsupported)
        }
        if let native = host {
            if !IsOpen || native.IsClosing { return WindowPlacementResult(WindowOperationResult.Closed) }
            return native.ApplyPlacement(value)
        }
        if !OperatingSystem.IsWindows() && !OperatingSystem.IsMacOS() && !OperatingSystem.IsLinux() {
            return WindowPlacementResult(WindowOperationResult.Unsupported)
        }
        var applied = WindowPlacementFields.None
        if (value.Fields & WindowPlacementFields.NormalSize) != WindowPlacementFields.None {
            requestedSize = nil
            width = int32(Math.Round(value.NormalBounds.Width))
            height = int32(Math.Round(value.NormalBounds.Height))
            constrainSize()
            MetricSubscriptions.MarkWindowDirty(this)
            requestRender()
            applied |= WindowPlacementFields.NormalSize
        }
        if (value.Fields & WindowPlacementFields.Position) != WindowPlacementFields.None && !OperatingSystem.IsLinux() {
            x = int32(Math.Round(value.NormalBounds.X))
            y = int32(Math.Round(value.NormalBounds.Y))
            positionSet = true
            applied |= WindowPlacementFields.Position
        }
        if (value.Fields & WindowPlacementFields.State) != WindowPlacementFields.None {
            state = value.State
            applied |= WindowPlacementFields.State
        }
        return WindowPlacementResult(if applied == WindowPlacementFields.None { WindowOperationResult.Unsupported }
            else { WindowOperationResult.Accepted }, appliedFields: applied)
    }
}
