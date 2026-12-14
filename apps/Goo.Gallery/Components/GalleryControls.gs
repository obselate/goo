package GooGallery

import Goo
import System

internal sealed class GalleryRange : Component[GalleryRangeCell], IEquatable[GalleryRange] {
    internal var Label string
    internal var MinValue float64
    internal var MaxValue float64
    internal var Value float64
    internal var Step float64
    internal var OnChange Action[float64]?

    public func Equals(other GalleryRange?) bool ->
        other != nil && String.Equals(Label, other.Label, StringComparison.Ordinal)
            && MinValue.Equals(other.MinValue) && MaxValue.Equals(other.MaxValue)
            && Value.Equals(other.Value) && Step.Equals(other.Step)
            && Object.Equals(OnChange, other.OnChange)

    public override func Equals(obj object?) bool -> Equals(obj as GalleryRange?)

    public override func GetHashCode() int32 -> HashCode.Combine(Label, MinValue, MaxValue, Value, Step, OnChange)
}

class GalleryRangeCell : Cell[GalleryRange] {
    protected override func PropsChanged(previous GalleryRange) {
        label = Props.Label
        minValue = Props.MinValue
        maxValue = Props.MaxValue
        currentValue = Props.Value
        step = Props.Step
        onChange = Props.OnChange
    }

    private var label string = ""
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
    private var minValue float64 = 0.0
    /// Gets or sets the minimum value for this slider.
    public prop MinValue float64 {
        get -> minValue
        set {
            if minValue != value {
                minValue = value
                Rebuild()
            }
        }
    }
    private var maxValue float64 = 1.0
    /// Gets or sets the maximum value for this slider.
    public prop MaxValue float64 {
        get -> maxValue
        set {
            if maxValue != value {
                maxValue = value
                Rebuild()
            }
        }
    }
    private var currentValue float64 = 0.5
    /// Gets or sets the current value for this slider.
    public prop Value float64 {
        get -> currentValue
        set {
            if currentValue != value {
                currentValue = value
                Rebuild()
            }
        }
    }
    private var step float64 = 0.0
    /// Gets or sets the quantization step size for this slider.
    public prop Step float64 {
        get -> step
        set {
            if step != value {
                step = value
                Rebuild()
            }
        }
    }
    private var onChange Action[float64]?
    /// Gets or sets the callback invoked when the slider value changes.
    public prop OnChange Action[float64]? {
        get -> onChange
        set {
            onChange = value
            Rebuild()
        }
    }
    private var dragging bool
    private let Track ElementHandle

    public init() {
        label = ""
        minValue = 0.0
        maxValue = 1.0
        currentValue = 0.5
        step = 0.0
        onChange = nil
        dragging = false
        Track = ElementHandle{}
    }

    /// Sets the current value clamped to the valid range and quantized by step size.
    public func SetValue(value float64) {
        let bounded = Math.Clamp(quantized(value), MinValue, MaxValue)
        if bounded != Value {
            Value = bounded
            if let callback = OnChange {
                callback(bounded)
            }
        }
    }

    private func quantized(value float64) float64 {
        if Step <= 0.0 {
            return value
        }
        let steps = Math.Floor((value - MinValue) / Step + 0.5)
        return MinValue + steps * Step
    }

    private func fraction() float64 {
        if MaxValue <= MinValue {
            return 0.0
        }
        return Math.Clamp((Value - MinValue) / (MaxValue - MinValue), 0.0, 1.0)
    }

    private func valueFromFraction(part float64) float64 -> MinValue + Math.Clamp(part, 0.0, 1.0) * (
        MaxValue - MinValue
    )

    private func stride() float64 {
        if Step > 0.0 {
            return Step
        }
        return (MaxValue - MinValue) / 50.0
    }

    private func valueText() string {
        let scale = 1.0 / Math.Max(Step, 0.000001)
        let digits = if scale >= 100.0 {
            2
        } else {
            if scale >= 10.0 {
                1
            } else {
                0
            }
        }
        let power = Math.Pow(10.0, float64(digits))
        let rounded = Math.Round(Value * power) / power
        let format = if digits == 2 {
            "F2"
        } else {
            if digits == 1 {
                "F1"
            } else {
                "F0"
            }
        }
        return rounded.ToString(format)
    }

    private func valueFromPointer(e PointerEvent) float64 {
        let width = Track.BorderBox.Width
        if width <= 0.0 {
            return Value
        }
        return valueFromFraction(e.Position.X / width)
    }

    private func applyKeys(e KeyEvent) bool {
        if e.Key == Key.Left {
            e.PreventDefault()
            e.StopPropagation()
            SetValue(Value - stride())
            return true
        }
        if e.Key == Key.Right {
            e.PreventDefault()
            e.StopPropagation()
            SetValue(Value + stride())
            return true
        }
        if e.Key == Key.Home {
            e.PreventDefault()
            e.StopPropagation()
            SetValue(MinValue)
            return true
        }
        if e.Key == Key.End {
            e.PreventDefault()
            e.StopPropagation()
            SetValue(MaxValue)
            return true
        }
        return false
    }

    private func handleAction(request AccessibilityActionRequest) bool {
        if request.Action == AccessibilityAction.Increment {
            SetValue(Value + stride())
            return true
        }
        if request.Action == AccessibilityAction.Decrement {
            SetValue(Value - stride())
            return true
        }
        if request.Action == AccessibilityAction.SetValue {
            if Double.TryParse(request.Value, out var parsed) {
                SetValue(parsed)
                return true
            }
            return false
        }
        return false
    }

    protected override func Build() Blob {
        let percent = fraction() * 100.0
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
                Text{Key: "value", Content: valueText(), FontSize: 12, Color: GalleryTheme.InkMuted,},
            },
            Row{
                Key: "track",
                Handle: Track,
                Focusable: true,
                Cursor: Cursor.Pointer,
                Height: 24,
                MinWidth: 120,
                AlignItems: AlignItems.Center,
                TransitionDuration: TimeSpan.FromMilliseconds(100.0),
                HoverStyle: Style{Opacity: 0.9},
                FocusStyle: Style{OutlineWidth: 1, OutlineColor: GalleryTheme.BorderStrong, OutlineOffset: 2,},
                Accessibility: Accessibility{
                    Role: AccessibilityRole.Slider,
                    Name: Label,
                    Orientation: AccessibilityOrientation.Horizontal,
                    Range: AccessibilityValue{Minimum: MinValue, Maximum: MaxValue, Now: Value, Text: valueText(),},
                    Actions: []AccessibilityAction{
                        AccessibilityAction.Increment,
                        AccessibilityAction.Decrement,
                        AccessibilityAction.SetValue,
                    },
                    OnAction: (request AccessibilityActionRequest) -> handleAction(request),
                },
                OnKeyDown: (e KeyEvent) -> applyKeys(e),
                OnPointerDown: func (e PointerEvent) {
                    e.Capture()
                    e.PreventDefault()
                    dragging = true
                    SetValue(valueFromPointer(e))
                },
                OnPointerMove: func (e PointerEvent) {
                    if dragging {
                        SetValue(valueFromPointer(e))
                    }
                },
                OnPointerUp: func (e PointerEvent) {
                    e.ReleaseCapture()
                    dragging = false
                },
                OnPointerCancel: func (e PointerEvent) {
                    e.ReleaseCapture()
                    dragging = false
                },
                OnWheel: func (e WheelEvent) {
                    e.PreventDefault()
                    SetValue(Value - stride() * float64(Math.Sign(e.Delta.Y)))
                },
                Container{
                    Key: "bar",
                    FlexGrow: 1.0,
                    FlexShrink: 1.0,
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
                        Width: Length.Percent(percent),
                        Height: 4,
                        BorderRadius: 2,
                        BackgroundColor: GalleryTheme.InkMuted,
                    },
                    Container{
                        Key: "thumb",
                        Position: PositionType.Absolute,
                        Left: Length.Percent(percent),
                        Top: -4,
                        Width: 12,
                        Height: 12,
                        BorderRadius: 6,
                        BackgroundColor: GalleryTheme.Ink,
                        Transform: Transform{TranslateX: -6.0},
                    },
                },
            },
        }
    }
}
