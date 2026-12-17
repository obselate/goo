package GooGallery

import Goo
import System

internal data struct GalleryRange(
    Label string,
    MinValue float64,
    MaxValue float64,
    Value float64,
    Step float64,
    OnChange Action[float64]?
) { }

class GalleryRangeCell : Cell[GalleryRange] {
    private var label string = ""
    private var minValue float64
    private var maxValue float64 = 1.0
    private var currentValue float64 = 0.5
    private var step float64
    private var onChange Action[float64]?
    private var dragging bool
    private let Track ElementHandle = ElementHandle{}

    protected override func PropsChanged(previous GalleryRange) {
        label = Props.Label
        minValue = Props.MinValue
        maxValue = Props.MaxValue
        currentValue = Props.Value
        step = Props.Step
        onChange = Props.OnChange
    }

    private func setF(ref target float64, value float64) {
        if target != value {
            target = value
            Rebuild()
        }
    }

    /// Gets or sets the descriptive label for this slider.
    public prop Label string {
        get -> label
        set {
            if label != value {
                label = value
                Rebuild()
            }
        }
    }
    /// Gets or sets the minimum value for this slider.
    public prop MinValue float64 {
        get -> minValue;
        set -> setF(ref minValue, value)
    }
    /// Gets or sets the maximum value for this slider.
    public prop MaxValue float64 {
        get -> maxValue;
        set -> setF(ref maxValue, value)
    }
    /// Gets or sets the current value for this slider.
    public prop Value float64 {
        get -> currentValue;
        set -> setF(ref currentValue, value)
    }
    /// Gets or sets the quantization step size for this slider.
    public prop Step float64 {
        get -> step;
        set -> setF(ref step, value)
    }
    /// Gets or sets the callback invoked when the slider value changes.
    public prop OnChange Action[float64]? {
        get -> onChange
        set {
            onChange = value
            Rebuild()
        }
    }

    /// Sets the current value clamped to the valid range and quantized by step size.
    public func SetValue(value float64) {
        let q = Step <= 0.0 ? value : MinValue + Math.Floor((value - MinValue) / Step + 0.5) * Step
        let bounded = Math.Clamp(q, MinValue, MaxValue)
        if bounded != Value {
            Value = bounded
            OnChange?.Invoke(bounded)
        }
    }

    private func stride() float64 -> Step > 0.0 ? Step : (MaxValue - MinValue) / 50.0

    private func valueText() string {
        let scale = 1.0 / Math.Max(Step, 0.000001)
        let d = scale >= 100.0 ? 2 : (scale >= 10.0 ? 1 : 0)
        let p = Math.Pow(10.0, float64(d))
        return (Math.Round(Value * p) / p).ToString(d == 2 ? "F2" : (d == 1 ? "F1" : "F0"))
    }

    private func valueAt(e PointerEvent) float64 {
        let w = Track.BorderBox.Width
        return w <= 0.0 ? Value : MinValue + Math.Clamp(e.Position.X / w, 0.0, 1.0) * (MaxValue - MinValue)
    }

    protected override func Build() Blob {
        let frac = MaxValue <= MinValue ? 0.0 : Math.Clamp((Value - MinValue) / (MaxValue - MinValue), 0.0, 1.0)
        let fillW = pct(frac * 100.0)
        let endDrag = (e PointerEvent) -> {
            e.ReleaseCapture()
            dragging = false
        }
        return Column{
            Gap: 8,
            Row{
                Key: "head",
                JustifyContent: JustifyContent.SpaceBetween,
                Text{
                    Key: "label",
                    Content: Label,
                    FontSize: 12,
                    FontWeight: 600,
                    LetterSpacing: 0.3,
                    TextTransform: TextTransform.Uppercase,
                    Color: GalleryTheme.InkSubtle,
                },
                Text{Key: "value", Content: valueText(), FontSize: 12, Color: GalleryTheme.InkMuted},
            },
            Row{
                Key: "track",
                Handle: Track,
                Focusable: true,
                Cursor: Cursor.Pointer,
                Height: 24,
                MinWidth: 120,
                AlignItems: AlignItems.Center,
                TransitionDuration: GalleryTheme.FastTransition,
                HoverStyle: Style{Opacity: 0.9},
                FocusStyle: Style{OutlineWidth: 1, OutlineColor: GalleryTheme.BorderStrong, OutlineOffset: 2},
                Accessibility: Accessibility{
                    Role: AccessibilityRole.Slider,
                    Name: Label,
                    Orientation: AccessibilityOrientation.Horizontal,
                    Range: AccessibilityValue{Minimum: MinValue, Maximum: MaxValue, Now: Value, Text: valueText()},
                    Actions: []AccessibilityAction{
                        AccessibilityAction.Increment,
                        AccessibilityAction.Decrement,
                        AccessibilityAction.SetValue,
                    },
                    OnAction: (req AccessibilityActionRequest) -> {
                        let next = switch req.Action {
                            case AccessibilityAction.Increment: Value + stride()
                            case AccessibilityAction.Decrement: Value - stride()
                            case AccessibilityAction.SetValue: Double.TryParse(req.Value, out var p) ? p : Double.NaN
                            default: Double.NaN
                        }
                        if Double.IsNaN(next) {
                            return false
                        }
                        SetValue(next)
                        return true
                    },
                },
                OnKeyDown: (e KeyEvent) -> {
                    let next = switch e.Key {
                        case Key.Left: Value - stride()
                        case Key.Right: Value + stride()
                        case Key.Home: MinValue
                        case Key.End: MaxValue
                        default: Double.NaN
                    }
                    if Double.IsNaN(next) {
                        return false
                    }
                    e.PreventDefault()
                    e.StopPropagation()
                    SetValue(next)
                    return true
                },
                OnPointerDown: (e PointerEvent) -> {
                    e.Capture()
                    e.PreventDefault()
                    dragging = true
                    SetValue(valueAt(e))
                },
                OnPointerMove: (e PointerEvent) -> {
                    if dragging {
                        SetValue(valueAt(e))
                    }
                },
                OnPointerUp: endDrag,
                OnPointerCancel: endDrag,
                OnWheel: (e WheelEvent) -> {
                    e.PreventDefault()
                    SetValue(Value - stride() * float64(Math.Sign(e.Delta.Y)))
                },
                Container{
                    Key: "bar",
                    FlexGrow: 1,
                    FlexShrink: 1,
                    MinWidth: 0,
                    Height: 4,
                    BorderRadius: 2,
                    BackgroundColor: GalleryTheme.Border,
                    Position: PositionType.Relative,
                    Container{
                        Key: "fill",
                        Position: PositionType.Absolute,
                        Left: 0,
                        Top: 0,
                        Width: fillW,
                        Height: 4,
                        BorderRadius: 2,
                        BackgroundColor: GalleryTheme.InkMuted,
                    },
                    Container{
                        Key: "thumb",
                        Position: PositionType.Absolute,
                        Left: fillW,
                        Top: -4,
                        Width: 12,
                        Height: 12,
                        BorderRadius: 6,
                        BackgroundColor: GalleryTheme.Ink,
                        Transform: Transform{TranslateX: -6},
                    },
                },
            },
        }
    }
}
