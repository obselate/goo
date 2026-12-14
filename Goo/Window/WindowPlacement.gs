package Goo

import System

/// Identifies the placement fields retained or accepted by a desktop host.
@Flags
public enum WindowPlacementFields {
    /// No placement fields are present.
    None = 0;
    /// Normal client width and height are present.
    NormalSize = 1;
    /// Global desktop position is present. Wayland does not support this field.
    Position = 2;
    /// Restorable window state is present.
    State = 4;
    /// A fullscreen display matching hint is present.
    FullscreenDisplay = 8;
}

/// Owns restorable desktop geometry and display matching hints, without process-local display IDs.
public struct WindowPlacement : IEquatable[WindowPlacement] {
    private var fields WindowPlacementFields
    private var normalBounds ElementRect
    private var state WindowState
    private var displayName string?
    private var displayBounds ElementRect
    private var displayScale float64

    /// Gets the fields present in this saved placement.
    public prop Fields WindowPlacementFields { get -> fields init -> fields = value }
    /// Gets normal client geometry in SDL integer screen units, not framebuffer pixels.
    public prop NormalBounds ElementRect { get -> normalBounds init -> normalBounds = value }
    /// Gets the restorable state. Capture records the last non-minimized state for a minimized window.
    public prop State WindowState { get -> state init -> state = value }
    /// Gets a display name hint, not a unique or permanent monitor identity.
    public prop DisplayName string { get -> displayName ?? "" init -> displayName = value }
    /// Gets the display bounds used to match a current display after topology changes.
    public prop DisplayBounds ElementRect { get -> displayBounds init -> displayBounds = value }
    /// Gets the display's expected content scale, or zero when unavailable.
    public prop DisplayScale float64 { get -> displayScale init -> displayScale = value }

    internal func IsValid() bool {
        if Fields == WindowPlacementFields.None || (int32(Fields) & ~AllFieldsMask) != 0 { return false }
        if !Double.IsFinite(DisplayScale) || DisplayScale < 0.0 { return false }
        if (Fields & WindowPlacementFields.NormalSize) != WindowPlacementFields.None {
            if !ValidSize(NormalBounds.Width) || !ValidSize(NormalBounds.Height) { return false }
        }
        if (Fields & WindowPlacementFields.Position) != WindowPlacementFields.None {
            if !ValidCoordinate(NormalBounds.X) || !ValidCoordinate(NormalBounds.Y) { return false }
        }
        if (Fields & WindowPlacementFields.State) != WindowPlacementFields.None {
            if State != WindowState.Normal && State != WindowState.Minimized
                && State != WindowState.Maximized && State != WindowState.Fullscreen { return false }
        }
        if (Fields & WindowPlacementFields.FullscreenDisplay) != WindowPlacementFields.None {
            if (Fields & WindowPlacementFields.State) == WindowPlacementFields.None
                || State != WindowState.Fullscreen { return false }
            if !ValidCoordinate(DisplayBounds.X) || !ValidCoordinate(DisplayBounds.Y)
                || !Double.IsFinite(DisplayBounds.Width) || !Double.IsFinite(DisplayBounds.Height)
                || DisplayBounds.Width < 0.0 || DisplayBounds.Height < 0.0 { return false }
        }
        return true
    }

    shared {
        private const AllFieldsMask int32 = 15

        private func ValidCoordinate(value float64) bool ->
            Double.IsFinite(value) && value >= float64(Int32.MinValue) && value <= float64(Int32.MaxValue)

        private func ValidSize(value float64) bool ->
            Double.IsFinite(value) && value >= 1.0 && value <= float64(Int32.MaxValue)
    }

    /// Reports whether this window placement equals another.
    public func Equals(other WindowPlacement) bool ->
        fields == other.fields && normalBounds == other.normalBounds && state == other.state
            && String.Equals(DisplayName, other.DisplayName, StringComparison.Ordinal)
            && displayBounds == other.displayBounds && displayScale.Equals(other.displayScale)

    /// Reports whether this window placement equals another object.
    public override func Equals(obj object?) bool -> if obj is WindowPlacement other { Equals(other) } else { false }

    /// Returns a hash code consistent with value equality.
    public override func GetHashCode() int32 ->
        HashCode.Combine(int32(fields), normalBounds, int32(state), DisplayName, displayBounds, displayScale)
}

/// Reports whether two window placements are equal.
public func (left WindowPlacement) operator == (right WindowPlacement) bool -> left.Equals(right)

/// Reports whether two window placements differ.
public func (left WindowPlacement) operator != (right WindowPlacement) bool -> !left.Equals(right)

/// Reports captured placement or the fields accepted by an apply request.
public data struct WindowPlacementResult {
    private let status WindowOperationResult
    private let placement WindowPlacement?
    private let appliedFields WindowPlacementFields
    private let error string?

    /// Gets Accepted, Closed, Unsupported or Failed for this placement operation.
    public prop Status WindowOperationResult { get -> status }
    /// Gets whether the placement operation was accepted.
    public prop IsSuccess bool { get -> status == WindowOperationResult.Accepted }
    /// Gets captured placement, or nil for an apply request or a failed capture.
    public prop Placement WindowPlacement? { get -> placement }
    /// Gets fields accepted for application. Capture results use None.
    public prop AppliedFields WindowPlacementFields { get -> appliedFields }
    /// Gets bounded failure detail, or an empty string.
    public prop Error string { get -> error ?? "" }

    internal init(status WindowOperationResult, placement WindowPlacement? = nil,
        appliedFields WindowPlacementFields = WindowPlacementFields.None, error string = "") {
        this.status = status
        this.placement = placement
        this.appliedFields = appliedFields
        this.error = if error.Length > MaxErrorCharacters { error.Substring(0, MaxErrorCharacters) } else { error }
    }

    shared { private const MaxErrorCharacters int32 = 512 }
}
