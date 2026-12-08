package Goo

import System
import System.Collections.Generic

/// Binds GPU/paint-only animations directly to element style slots without triggering Cell rebuilds or layout.
public class AnimatedStyle {
  private var frozenOwner Type?

  internal func Freeze(owner Type) {
    if frozenOwner != nil { return }
    frozenOwner = owner
  }

  private func CheckMutable() {
    if let owner = frozenOwner {
      throw InvalidOperationException(owner.Name + " modified after it was returned to Goo")
    }
  }

  private var opacity Anim[float64]?
  private var backdropBlur Anim[float64]?
  private var translate Anim[Point]?
  private var rotate Anim[float64]?
  private var scale Anim[float64]?
  private var scaleX Anim[float64]?
  private var scaleY Anim[float64]?
  private var backgroundColor Anim[Color]?
  private var color Anim[Color]?
  private var borderColor Anim[Color]?
  private var borderLeftColor Anim[Color]?
  private var borderTopColor Anim[Color]?
  private var borderRightColor Anim[Color]?
  private var borderBottomColor Anim[Color]?
  private var borderStartColor Anim[Color]?
  private var borderEndColor Anim[Color]?
  private var borderRadius Anim[Length]?
  private var outlineColor Anim[Color]?
  private var outlineWidth Anim[Length]?
  private var outlineOffset Anim[Length]?
  private var textStrokeColor Anim[Color]?
  private var textStrokeWidth Anim[Length]?
  private var fill Anim[Color]?
  private var stroke Anim[Color]?
  private var strokeStart Anim[float64]?
  private var strokeEnd Anim[float64]?
  private var dashOffset Anim[float64]?

  /// Creates an empty animated style binding set.
  public init() { }

  /// Gets or sets animated opacity from 0 through 1.
  public prop Opacity Anim[float64]? { get -> opacity; set {
      CheckMutable()
      opacity = value
    } }
  /// Gets or sets animated backdrop blur radius from 0 through 64 pixels.
  public prop BackdropBlur Anim[float64]? { get -> backdropBlur; set {
      CheckMutable()
      backdropBlur = value
    } }
  /// Gets or sets animated 2D translation in logical pixels.
  public prop Translate Anim[Point]? { get -> translate; set {
      CheckMutable()
      translate = value
    } }
  /// Gets or sets animated clockwise rotation in degrees.
  public prop Rotate Anim[float64]? { get -> rotate; set {
      CheckMutable()
      rotate = value
    } }
  /// Gets or sets animated uniform 2D scale.
  public prop Scale Anim[float64]? { get -> scale; set {
      CheckMutable()
      scale = value
    } }
  /// Gets or sets animated horizontal 2D scale.
  public prop ScaleX Anim[float64]? { get -> scaleX; set {
      CheckMutable()
      scaleX = value
    } }
  /// Gets or sets animated vertical 2D scale.
  public prop ScaleY Anim[float64]? { get -> scaleY; set {
      CheckMutable()
      scaleY = value
    } }
  /// Gets or sets animated background color.
  public prop BackgroundColor Anim[Color]? { get -> backgroundColor; set {
      CheckMutable()
      backgroundColor = value
    } }
  /// Gets or sets animated inherited text color.
  public prop Color Anim[Color]? { get -> color; set {
      CheckMutable()
      color = value
    } }
  /// Gets or sets animated border color for all four physical sides.
  public prop BorderColor Anim[Color]? { get -> borderColor; set {
      CheckMutable()
      borderColor = value
    } }
  /// Gets or sets animated left border color.
  public prop BorderLeftColor Anim[Color]? { get -> borderLeftColor; set {
      CheckMutable()
      borderLeftColor = value
    } }
  /// Gets or sets animated top border color.
  public prop BorderTopColor Anim[Color]? { get -> borderTopColor; set {
      CheckMutable()
      borderTopColor = value
    } }
  /// Gets or sets animated right border color.
  public prop BorderRightColor Anim[Color]? { get -> borderRightColor; set {
      CheckMutable()
      borderRightColor = value
    } }
  /// Gets or sets animated bottom border color.
  public prop BorderBottomColor Anim[Color]? { get -> borderBottomColor; set {
      CheckMutable()
      borderBottomColor = value
    } }
  /// Gets or sets animated inline-start border color.
  public prop BorderStartColor Anim[Color]? { get -> borderStartColor; set {
      CheckMutable()
      borderStartColor = value
    } }
  /// Gets or sets animated inline-end border color.
  public prop BorderEndColor Anim[Color]? { get -> borderEndColor; set {
      CheckMutable()
      borderEndColor = value
    } }
  /// Gets or sets animated uniform border radius in pixels.
  public prop BorderRadius Anim[Length]? { get -> borderRadius; set {
      CheckMutable()
      borderRadius = value
    } }
  /// Gets or sets animated box outline color.
  public prop OutlineColor Anim[Color]? { get -> outlineColor; set {
      CheckMutable()
      outlineColor = value
    } }
  /// Gets or sets animated non-negative box outline width in pixels.
  public prop OutlineWidth Anim[Length]? { get -> outlineWidth; set {
      CheckMutable()
      outlineWidth = value
    } }
  /// Gets or sets animated signed box outline offset in pixels.
  public prop OutlineOffset Anim[Length]? { get -> outlineOffset; set {
      CheckMutable()
      outlineOffset = value
    } }
  /// Gets or sets animated inherited glyph stroke color.
  public prop TextStrokeColor Anim[Color]? { get -> textStrokeColor; set {
      CheckMutable()
      textStrokeColor = value
    } }
  /// Gets or sets animated inherited non-negative glyph stroke width in pixels.
  public prop TextStrokeWidth Anim[Length]? { get -> textStrokeWidth; set {
      CheckMutable()
      textStrokeWidth = value
    } }
  /// Gets or sets animated Shape solid fill color.
  public prop Fill Anim[Color]? { get -> fill; set {
      CheckMutable()
      fill = value
    } }
  /// Gets or sets animated Shape solid stroke color.
  public prop Stroke Anim[Color]? { get -> stroke; set {
      CheckMutable()
      stroke = value
    } }
  /// Gets or sets animated Shape stroke start trim from 0 through 1.
  public prop StrokeStart Anim[float64]? { get -> strokeStart; set {
      CheckMutable()
      strokeStart = value
    } }
  /// Gets or sets animated Shape stroke end trim from 0 through 1.
  public prop StrokeEnd Anim[float64]? { get -> strokeEnd; set {
      CheckMutable()
      strokeEnd = value
    } }
  /// Gets or sets animated Shape stroke dash phase offset.
  public prop DashOffset Anim[float64]? { get -> dashOffset; set {
      CheckMutable()
      dashOffset = value
    } }

  internal func EmitInto(entries StyleEntries) {
    if let v = opacity { entries.Add(StyleEntry{ Field: StyleField.Opacity, Payload: PaintBinding[float64](StyleField.Opacity, v, PaintPackers.Opacity) }) }
    if let v = backdropBlur { entries.Add(StyleEntry{ Field: StyleField.BackdropBlur, Payload: PaintBinding[float64](StyleField.BackdropBlur, v, PaintPackers.BackdropBlur) }) }
    if let v = translate {
      entries.Add(StyleEntry{ Field: StyleField.TransformTranslateX, Payload: PaintBinding[Point](StyleField.TransformTranslateX, v, PaintPackers.Translate) })
      entries.Add(StyleEntry{ Field: StyleField.TransformTranslateY, Payload: PaintBinding[Point](StyleField.TransformTranslateY, v, PaintPackers.Translate) })
    }
    if let v = rotate { entries.Add(StyleEntry{ Field: StyleField.TransformRotate, Payload: PaintBinding[float64](StyleField.TransformRotate, v, PaintPackers.Scalar) }) }
    if let v = scale { entries.Add(StyleEntry{ Field: StyleField.TransformScale, Payload: PaintBinding[float64](StyleField.TransformScale, v, PaintPackers.Scalar) }) }
    if let v = scaleX { entries.Add(StyleEntry{ Field: StyleField.TransformScaleX, Payload: PaintBinding[float64](StyleField.TransformScaleX, v, PaintPackers.Scalar) }) }
    if let v = scaleY { entries.Add(StyleEntry{ Field: StyleField.TransformScaleY, Payload: PaintBinding[float64](StyleField.TransformScaleY, v, PaintPackers.Scalar) }) }
    if let v = backgroundColor { entries.Add(StyleEntry{ Field: StyleField.BackgroundColor, Payload: PaintBinding[Color](StyleField.BackgroundColor, v, PaintPackers.Color) }) }
    if let v = color { entries.Add(StyleEntry{ Field: StyleField.Color, Payload: PaintBinding[Color](StyleField.Color, v, PaintPackers.Color) }) }
    if let v = borderColor {
      entries.Add(StyleEntry{ Field: StyleField.BorderLeftColor, Payload: PaintBinding[Color](StyleField.BorderLeftColor, v, PaintPackers.Color) })
      entries.Add(StyleEntry{ Field: StyleField.BorderTopColor, Payload: PaintBinding[Color](StyleField.BorderTopColor, v, PaintPackers.Color) })
      entries.Add(StyleEntry{ Field: StyleField.BorderRightColor, Payload: PaintBinding[Color](StyleField.BorderRightColor, v, PaintPackers.Color) })
      entries.Add(StyleEntry{ Field: StyleField.BorderBottomColor, Payload: PaintBinding[Color](StyleField.BorderBottomColor, v, PaintPackers.Color) })
    }
    if let v = borderLeftColor { entries.Add(StyleEntry{ Field: StyleField.BorderLeftColor, Payload: PaintBinding[Color](StyleField.BorderLeftColor, v, PaintPackers.Color) }) }
    if let v = borderTopColor { entries.Add(StyleEntry{ Field: StyleField.BorderTopColor, Payload: PaintBinding[Color](StyleField.BorderTopColor, v, PaintPackers.Color) }) }
    if let v = borderRightColor { entries.Add(StyleEntry{ Field: StyleField.BorderRightColor, Payload: PaintBinding[Color](StyleField.BorderRightColor, v, PaintPackers.Color) }) }
    if let v = borderBottomColor { entries.Add(StyleEntry{ Field: StyleField.BorderBottomColor, Payload: PaintBinding[Color](StyleField.BorderBottomColor, v, PaintPackers.Color) }) }
    if let v = borderStartColor { entries.Add(StyleEntry{ Field: StyleField.BorderStartColor, Payload: PaintBinding[Color](StyleField.BorderStartColor, v, PaintPackers.Color) }) }
    if let v = borderEndColor { entries.Add(StyleEntry{ Field: StyleField.BorderEndColor, Payload: PaintBinding[Color](StyleField.BorderEndColor, v, PaintPackers.Color) }) }
    if let v = borderRadius { entries.Add(StyleEntry{ Field: StyleField.BorderRadius, Payload: PaintBinding[Length](StyleField.BorderRadius, v, PaintPackers.NonNegPx) }) }
    if let v = outlineColor { entries.Add(StyleEntry{ Field: StyleField.OutlineColor, Payload: PaintBinding[Color](StyleField.OutlineColor, v, PaintPackers.Color) }) }
    if let v = outlineWidth { entries.Add(StyleEntry{ Field: StyleField.OutlineWidth, Payload: PaintBinding[Length](StyleField.OutlineWidth, v, PaintPackers.NonNegPx) }) }
    if let v = outlineOffset { entries.Add(StyleEntry{ Field: StyleField.OutlineOffset, Payload: PaintBinding[Length](StyleField.OutlineOffset, v, PaintPackers.SignedPx) }) }
    if let v = textStrokeColor { entries.Add(StyleEntry{ Field: StyleField.TextStrokeColor, Payload: PaintBinding[Color](StyleField.TextStrokeColor, v, PaintPackers.Color) }) }
    if let v = textStrokeWidth { entries.Add(StyleEntry{ Field: StyleField.TextStrokeWidth, Payload: PaintBinding[Length](StyleField.TextStrokeWidth, v, PaintPackers.NonNegPx) }) }
    if let v = fill { entries.Add(StyleEntry{ Field: StyleField.ShapeFillColor, Payload: PaintBinding[Color](StyleField.ShapeFillColor, v, PaintPackers.Color) }) }
    if let v = stroke { entries.Add(StyleEntry{ Field: StyleField.ShapeStrokeColor, Payload: PaintBinding[Color](StyleField.ShapeStrokeColor, v, PaintPackers.Color) }) }
    if let v = strokeStart { entries.Add(StyleEntry{ Field: StyleField.StrokeStart, Payload: PaintBinding[float64](StyleField.StrokeStart, v, PaintPackers.UnitFloat64) }) }
    if let v = strokeEnd { entries.Add(StyleEntry{ Field: StyleField.StrokeEnd, Payload: PaintBinding[float64](StyleField.StrokeEnd, v, PaintPackers.UnitFloat64) }) }
    if let v = dashOffset { entries.Add(StyleEntry{ Field: StyleField.DashOffset, Payload: PaintBinding[float64](StyleField.DashOffset, v, PaintPackers.FiniteFloat64) }) }
  }

  internal func RemoveFieldsFrom(entries StyleEntries) {
    if opacity != nil { entries.RemoveField(StyleField.Opacity) }
    if backdropBlur != nil { entries.RemoveField(StyleField.BackdropBlur) }
    if translate != nil {
      entries.RemoveField(StyleField.TransformTranslateX)
      entries.RemoveField(StyleField.TransformTranslateY)
    }
    if rotate != nil { entries.RemoveField(StyleField.TransformRotate) }
    if scale != nil { entries.RemoveField(StyleField.TransformScale) }
    if scaleX != nil { entries.RemoveField(StyleField.TransformScaleX) }
    if scaleY != nil { entries.RemoveField(StyleField.TransformScaleY) }
    if backgroundColor != nil { entries.RemoveField(StyleField.BackgroundColor) }
    if color != nil { entries.RemoveField(StyleField.Color) }
    if borderColor != nil {
      entries.RemoveField(StyleField.BorderLeftColor)
      entries.RemoveField(StyleField.BorderTopColor)
      entries.RemoveField(StyleField.BorderRightColor)
      entries.RemoveField(StyleField.BorderBottomColor)
    }
    if borderLeftColor != nil { entries.RemoveField(StyleField.BorderLeftColor) }
    if borderTopColor != nil { entries.RemoveField(StyleField.BorderTopColor) }
    if borderRightColor != nil { entries.RemoveField(StyleField.BorderRightColor) }
    if borderBottomColor != nil { entries.RemoveField(StyleField.BorderBottomColor) }
    if borderStartColor != nil { entries.RemoveField(StyleField.BorderStartColor) }
    if borderEndColor != nil { entries.RemoveField(StyleField.BorderEndColor) }
    if borderRadius != nil { entries.RemoveField(StyleField.BorderRadius) }
    if outlineColor != nil { entries.RemoveField(StyleField.OutlineColor) }
    if outlineWidth != nil { entries.RemoveField(StyleField.OutlineWidth) }
    if outlineOffset != nil { entries.RemoveField(StyleField.OutlineOffset) }
    if textStrokeColor != nil { entries.RemoveField(StyleField.TextStrokeColor) }
    if textStrokeWidth != nil { entries.RemoveField(StyleField.TextStrokeWidth) }
    if fill != nil { entries.RemoveField(StyleField.ShapeFillColor) }
    if stroke != nil { entries.RemoveField(StyleField.ShapeStrokeColor) }
    if strokeStart != nil { entries.RemoveField(StyleField.StrokeStart) }
    if strokeEnd != nil { entries.RemoveField(StyleField.StrokeEnd) }
    if dashOffset != nil { entries.RemoveField(StyleField.DashOffset) }
  }
}

internal shared class PaintPackers {
  internal let Scalar (StyleField, float64) -> StyleEntry = (field, value) ->
    StyleEntry{ Field: field, A: float32(value) }
  internal let Opacity (StyleField, float64) -> StyleEntry = (field, value) ->
    StyleEntry{ Field: field, A: float32(Math.Clamp(value, 0.0, 1.0)) }
  internal let BackdropBlur (StyleField, float64) -> StyleEntry = (field, value) ->
    StyleEntry{ Field: field, A: float32(Math.Clamp(value, 0.0, 64.0)) }
  internal let Color (StyleField, Color) -> StyleEntry = (field, value) ->
    StyleEntry{ Field: field, A: value.R01, B: value.G01, C: value.B01, D: value.A01 }
  internal let NonNegPx (StyleField, Length) -> StyleEntry = (field, value) -> {
    let px = if value.Unit == LengthUnit.Px && value.Value > 0.0F { value.Value } else { 0.0F }
    return StyleEntry{ Field: field, A: px, B: float32(int32(LengthUnit.Px)) }
  }
  internal let SignedPx (StyleField, Length) -> StyleEntry = (field, value) -> {
    let px = if value.Unit == LengthUnit.Px { value.Value } else { 0.0F }
    return StyleEntry{ Field: field, A: px, B: float32(int32(LengthUnit.Px)) }
  }
  internal let Translate (StyleField, Point) -> StyleEntry = (field, value) ->
    StyleEntry{
      Field: field,
      A: float32(if field == StyleField.TransformTranslateX { value.X } else { value.Y }),
      B: float32(int32(LengthUnit.Px)),
    }
  internal let UnitFloat64 (StyleField, float64) -> StyleEntry = (field, value) ->
    float64StyleEntry(field, Math.Clamp(Double.IsNaN(value) ? 0.0 : value, 0.0, 1.0))
  internal let FiniteFloat64 (StyleField, float64) -> StyleEntry = (field, value) ->
    float64StyleEntry(field, Double.IsFinite(value) ? value : 0.0)
}

internal open class PaintBinding {
  internal let Field StyleField

  internal init(field StyleField) { Field = field }

  internal open prop Disposed bool { get -> true }
  internal open prop RequestsFrame bool { get -> false }
  internal open func Same(other PaintBinding?) bool -> false
  internal open func Validate(pump MotionPump) { }
  internal open func Bind(pump MotionPump, node Node) { }
  internal open func Unbind(node Node) { }
  internal open func Read(field StyleField) StyleEntry -> StyleEntry{ Field: field }
}

internal sealed class PaintBinding[T] : PaintBinding {
  private let source Anim[T]
  private let pack (StyleField, T) -> StyleEntry

  internal init(field StyleField, source Anim[T], pack (StyleField, T) -> StyleEntry) : base(field) {
    this.source = source
    this.pack = pack
  }

  internal override prop Disposed bool { get -> source.IsDisposed }
  internal override prop RequestsFrame bool { get -> source.Handle.RequestsFrame() }

  internal override func Same(other PaintBinding?) bool ->
    if other is PaintBinding[T] typed { Object.ReferenceEquals(source, typed.source) } else { false }

  internal override func Validate(pump MotionPump) {
    if source.PaintPump != pump {
      throw InvalidOperationException("A paint animation must belong to the element's window")
    }
  }

  internal override func Bind(pump MotionPump, node Node) { source.BindPaint(pump, node) }

  internal override func Unbind(node Node) { source.UnbindPaint(node) }

  internal override func Read(field StyleField) StyleEntry -> pack(field, source.RawValue)
}

internal partial class Resolver {
  private let paintNodes List[Node] = List[Node]()
  private let paintWinners []PaintBinding? = [StyleFields.Count]PaintBinding?

  private func collectPaintBindings(n Node, entries StyleEntries?) {
    guard let values = entries else { return }
    var cursor = values.Cursor()
    while cursor.MoveNext() {
      let entry = cursor.Current
      if let binding = entry.Payload as PaintBinding? {
        if !binding.Disposed && styleFieldApplies(n, entry.Field) {
          paintWinners[int32(styleFieldForNode(n, entry.Field))] = binding
        }
      }
    }
  }

  private func collectPaintBindingsLayers(n Node, layers List[StyleEntries]) {
    for i in 0 ... layers.Count {
      if layers[i].HasPaintBindings { collectPaintBindings(n, layers[i]) }
    }
  }

  private func updatePaintBindings(n Node, cascaded bool) StyleMask {
    var hasBindings = (n.BaseStyle?.HasPaintBindings ?? false)
      || (!n.Disabled && n.Hovered && (n.HoverStyle?.HasPaintBindings ?? false))
      || (!n.Disabled && n.FocusVisible && (n.FocusStyle?.HasPaintBindings ?? false))
      || (!n.Disabled && n.Pressed && (n.ActiveStyle?.HasPaintBindings ?? false))
      || (n.Disabled && (n.DisabledStyle?.HasPaintBindings ?? false))
    if !hasBindings && cascaded {
      hasBindings = cascadeHasPaintBindings(baseLayers)
        || (!n.Disabled && n.Hovered && cascadeHasPaintBindings(hoverLayers))
        || (!n.Disabled && n.FocusVisible && cascadeHasPaintBindings(focusLayers))
        || (!n.Disabled && n.Pressed && cascadeHasPaintBindings(activeLayers))
        || (n.Disabled && cascadeHasPaintBindings(disabledLayers))
    }
    if n.PaintBindings == nil && !hasBindings {
      return StyleMask{}
    }
    Array.Clear(paintWinners, 0, paintWinners.Length)
    if cascaded { collectPaintBindingsLayers(n, baseLayers) }
    collectPaintBindings(n, n.BaseStyle)
    if !n.Disabled && n.Hovered {
      if cascaded { collectPaintBindingsLayers(n, hoverLayers) }
      collectPaintBindings(n, n.HoverStyle)
    }
    if !n.Disabled && n.FocusVisible {
      if cascaded { collectPaintBindingsLayers(n, focusLayers) }
      collectPaintBindings(n, n.FocusStyle)
    }
    if !n.Disabled && n.Pressed {
      if cascaded { collectPaintBindingsLayers(n, activeLayers) }
      collectPaintBindings(n, n.ActiveStyle)
    }
    if n.Disabled {
      if cascaded { collectPaintBindingsLayers(n, disabledLayers) }
      collectPaintBindings(n, n.DisabledStyle)
    }
    guard let owner = Owner else { return StyleMask{} }
    for binding in paintWinners { binding?.Validate(owner.PaintMotionPump) }
    var mask = StyleMask{}
    if let bindings = n.PaintBindings {
      for var i = bindings.Count; i > 0; i-- {
        let current = bindings[i - 1]
        let field = styleFieldForNode(n, current.Field)
        if !current.Disposed && current.Same(paintWinners[int32(field)]) {
          paintWinners[int32(field)] = nil
          mask = styleMaskWith(mask, field)
        } else {
          current.Unbind(n)
          bindings.RemoveAt(i - 1)
        }
      }
    }
    for i in 0 ... paintWinners.Length {
      guard let binding = paintWinners[i] else { continue }
      paintWinners[i] = nil
      if n.PaintBindings == nil {
        n.PaintBindings = List[PaintBinding]()
        n.PaintBindingResolver = this
        paintNodes.Add(n)
      }
      binding.Bind(owner.PaintMotionPump, n)
      n.PaintBindings?.Add(binding)
      mask = styleMaskWith(mask, StyleField(i))
    }
    if n.PaintBindings?.Count == 0 { ForgetPaintBindings(n) }
    return mask
  }

  internal func ForgetPaintBindings(n Node) {
    if let bindings = n.PaintBindings {
      for binding in bindings { binding.Unbind(n) }
    }
    n.PaintBindings = nil
    n.PaintBindingResolver = nil
    paintNodes.Remove(n)
  }

  private func hasPaintBinding(n Node, field StyleField) bool {
    guard let bindings = n.PaintBindings else { return false }
    for binding in bindings {
      if !binding.Disposed && styleFieldForNode(n, binding.Field) == field { return true }
    }
    return false
  }

  private func samplePaintBindings(n Node) {
    guard let bindings = n.PaintBindings else { return }
    for i in 0 ... bindings.Count {
      let binding = bindings[i]
      if binding.Disposed {
        Invalidate(n, false)
        continue
      }
      if !binding.RequestsFrame { continue }
      let field = styleFieldForNode(n, binding.Field)
      finishTransition(n, field)
      if writeDirectWithInvalidation(n, binding.Read(field), PaintResourceInvalidated, Owner) {
        recordResolvedChange(field)
        if inheritable(field) { propagateInherited(n, field) }
      }
    }
  }

  private func advancePaintBindings() {
    for var i = paintNodes.Count; i > 0; i-- {
      let n = paintNodes[i - 1]
      if n.Retired {
        ForgetPaintBindings(n)
        continue
      }
      samplePaintBindings(n)
    }
    Flush()
  }
}
