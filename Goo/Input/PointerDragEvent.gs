package Goo

/// Describes a primary-pointer drag in element-local and window coordinates.
public struct PointerDragEvent {
    internal prop Control PointerDispatchControl? { get; init; }
    internal prop Generation int64 { get; init; }
    internal prop Identity PointerContact? { get; init; }
    internal prop HitInput PointerInput? { get; init; }
    internal prop HitRoot NodeMount { get; init; }
    internal prop HitTarget NodeMount { get; init; }

    /// Reports whether normal hit testing at the sample position includes this element.
    /// Evaluated when read. Canceled events report false.
    public prop IsOverTarget bool {
        get -> Phase != GesturePhase.Canceled && HitInput?.PointerDragHits(
            HitRoot.Current,
            HitTarget.Current,
            WindowPosition
        ) == true
    }

    /// Gets the drag transition.
    public prop Phase GesturePhase { get; internal init; }

    /// Gets why the drag was canceled, or None for other transitions.
    public prop Reason GestureCancelReason { get; internal init; }

    /// Gets the current sample position relative to the receiving element.
    public prop Position Point { get; internal init; }

    /// Gets the position in logical window units.
    public prop WindowPosition Point { get; internal init; }

    /// Gets the displacement from the press position in element-local units.
    public prop Translation Point { get; internal init; }

    /// Gets movement from the previous sample in element-local units.
    public prop Delta Point { get; internal init; }

    /// Gets the keyboard modifiers at this sample.
    public prop Modifiers KeyModifiers { get; internal init; }

    /// Gets the pointer device.
    public prop Device PointerDevice { get -> Identity?.Device ?? PointerDevice.Mouse }

    /// Gets the stable pointer identifier.
    public prop PointerId int64 { get -> Identity?.Id ?? 0L }

    /// Stops further routing of this input sample.
    public func StopPropagation() { Control?.Stop(Generation) }

    /// Prevents the default behavior for this input sample.
    public func PreventDefault() { Control?.Prevent(Generation) }
}
