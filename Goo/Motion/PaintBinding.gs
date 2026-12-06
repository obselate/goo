package Goo

import System
import System.Collections.Generic

/// Identifies one paint-only style target bound directly to an Anim without rebuilding or changing layout.
/// @typeparam T The animated value type accepted by this paint slot.
public sealed class PaintSlot[T] {
  internal let Fields []StyleField
  internal let Pack (StyleField, T) -> StyleEntry

  internal init(fields []StyleField, pack (StyleField, T) -> StyleEntry) {
    Fields = fields
    Pack = pack
  }
}

/// Provides built-in paint-only animation slots for Style.BindPaint and Blob.WithPaint.
public class PaintSlot {
  private init() { }

  shared {
    /// Binds element opacity from 0 through 1 without rebuilding or changing layout.
    public prop Opacity PaintSlot[float64] { get -> opacity }
    /// Binds backdrop blur radius from 0 through 64 pixels without rebuilding or changing layout.
    public prop BackdropBlur PaintSlot[float64] { get -> backdropBlur }
    /// Binds 2D transform rotation in degrees without rebuilding or changing layout.
    public prop Rotate PaintSlot[float64] { get -> rotate }
    /// Binds uniform 2D transform scale without rebuilding or changing layout.
    public prop Scale PaintSlot[float64] { get -> scale }
    /// Binds horizontal 2D transform scale without rebuilding or changing layout.
    public prop ScaleX PaintSlot[float64] { get -> scaleX }
    /// Binds vertical 2D transform scale without rebuilding or changing layout.
    public prop ScaleY PaintSlot[float64] { get -> scaleY }
    /// Binds 2D transform translation in pixels without rebuilding or changing layout.
    public prop Translate PaintSlot[Point] { get -> translate }
    /// Binds background color without rebuilding or changing layout.
    public prop BackgroundColor PaintSlot[Color] { get -> backgroundColor }
    /// Binds inherited text color without rebuilding or changing layout.
    public prop Color PaintSlot[Color] { get -> color }
    /// Binds all four physical box border colors without rebuilding or changing layout.
    public prop BorderColor PaintSlot[Color] { get -> borderColor }
    /// Binds the left box border color without rebuilding or changing layout.
    public prop BorderLeftColor PaintSlot[Color] { get -> borderLeftColor }
    /// Binds the top box border color without rebuilding or changing layout.
    public prop BorderTopColor PaintSlot[Color] { get -> borderTopColor }
    /// Binds the right box border color without rebuilding or changing layout.
    public prop BorderRightColor PaintSlot[Color] { get -> borderRightColor }
    /// Binds the bottom box border color without rebuilding or changing layout.
    public prop BorderBottomColor PaintSlot[Color] { get -> borderBottomColor }
    /// Binds the inline-start box border color without rebuilding or changing layout.
    public prop BorderStartColor PaintSlot[Color] { get -> borderStartColor }
    /// Binds the inline-end box border color without rebuilding or changing layout.
    public prop BorderEndColor PaintSlot[Color] { get -> borderEndColor }
    /// Binds box outline color without rebuilding or changing layout.
    public prop OutlineColor PaintSlot[Color] { get -> outlineColor }
    /// Binds inherited text glyph stroke color without rebuilding or changing layout.
    public prop TextStrokeColor PaintSlot[Color] { get -> textStrokeColor }
    /// Binds uniform box border radius in pixels without rebuilding or changing layout.
    public prop BorderRadius PaintSlot[Length] { get -> borderRadius }
    /// Binds non-negative box outline thickness in pixels without rebuilding or changing layout.
    public prop OutlineWidth PaintSlot[Length] { get -> outlineWidth }
    /// Binds signed box outline offset in pixels without rebuilding or changing layout.
    public prop OutlineOffset PaintSlot[Length] { get -> outlineOffset }
    /// Binds inherited non-negative text glyph stroke width in pixels without rebuilding or changing layout.
    public prop TextStrokeWidth PaintSlot[Length] { get -> textStrokeWidth }

    private let packScalar (StyleField, float64) -> StyleEntry = (field, value) ->
      StyleEntry{ Field: field, A: float32(value) }
    private let packColor (StyleField, Color) -> StyleEntry = (field, value) ->
      StyleEntry{ Field: field, A: value.R, B: value.G, C: value.B, D: value.A }
    private let packNonNegPx (StyleField, Length) -> StyleEntry = (field, value) -> {
      let px = if value.Unit == LengthUnit.Px && value.Value > 0.0F { value.Value } else { 0.0F }
      return StyleEntry{ Field: field, A: px, B: float32(int32(LengthUnit.Px)) }
    }
    private let packSignedPx (StyleField, Length) -> StyleEntry = (field, value) -> {
      let px = if value.Unit == LengthUnit.Px { value.Value } else { 0.0F }
      return StyleEntry{ Field: field, A: px, B: float32(int32(LengthUnit.Px)) }
    }

    private let opacity PaintSlot[float64] = PaintSlot[float64]([]StyleField{ StyleField.Opacity },
      (field, value) -> StyleEntry{ Field: field, A: float32(Math.Clamp(value, 0.0, 1.0)) })
    private let backdropBlur PaintSlot[float64] = PaintSlot[float64]([]StyleField{ StyleField.BackdropBlur },
      (field, value) -> StyleEntry{ Field: field, A: float32(Math.Clamp(value, 0.0, 64.0)) })
    private let rotate PaintSlot[float64] = PaintSlot[float64]([]StyleField{ StyleField.TransformRotate }, packScalar)
    private let scale PaintSlot[float64] = PaintSlot[float64]([]StyleField{ StyleField.TransformScale }, packScalar)
    private let scaleX PaintSlot[float64] = PaintSlot[float64]([]StyleField{ StyleField.TransformScaleX }, packScalar)
    private let scaleY PaintSlot[float64] = PaintSlot[float64]([]StyleField{ StyleField.TransformScaleY }, packScalar)
    private let translate PaintSlot[Point] = PaintSlot[Point](
      []StyleField{ StyleField.TransformTranslateX, StyleField.TransformTranslateY },
      (field, value) -> StyleEntry{
        Field: field,
        A: float32(if field == StyleField.TransformTranslateX { value.X } else { value.Y }),
        B: float32(int32(LengthUnit.Px)),
      })
    private let backgroundColor PaintSlot[Color] = PaintSlot[Color]([]StyleField{ StyleField.BackgroundColor }, packColor)
    private let color PaintSlot[Color] = PaintSlot[Color]([]StyleField{ StyleField.Color }, packColor)
    private let borderColor PaintSlot[Color] = PaintSlot[Color](
      []StyleField{ StyleField.BorderLeftColor, StyleField.BorderTopColor, StyleField.BorderRightColor, StyleField.BorderBottomColor },
      packColor)
    private let borderLeftColor PaintSlot[Color] = PaintSlot[Color]([]StyleField{ StyleField.BorderLeftColor }, packColor)
    private let borderTopColor PaintSlot[Color] = PaintSlot[Color]([]StyleField{ StyleField.BorderTopColor }, packColor)
    private let borderRightColor PaintSlot[Color] = PaintSlot[Color]([]StyleField{ StyleField.BorderRightColor }, packColor)
    private let borderBottomColor PaintSlot[Color] = PaintSlot[Color]([]StyleField{ StyleField.BorderBottomColor }, packColor)
    private let borderStartColor PaintSlot[Color] = PaintSlot[Color]([]StyleField{ StyleField.BorderStartColor }, packColor)
    private let borderEndColor PaintSlot[Color] = PaintSlot[Color]([]StyleField{ StyleField.BorderEndColor }, packColor)
    private let outlineColor PaintSlot[Color] = PaintSlot[Color]([]StyleField{ StyleField.OutlineColor }, packColor)
    private let textStrokeColor PaintSlot[Color] = PaintSlot[Color]([]StyleField{ StyleField.TextStrokeColor }, packColor)
    private let borderRadius PaintSlot[Length] = PaintSlot[Length]([]StyleField{ StyleField.BorderRadius }, packNonNegPx)
    private let outlineWidth PaintSlot[Length] = PaintSlot[Length]([]StyleField{ StyleField.OutlineWidth }, packNonNegPx)
    private let outlineOffset PaintSlot[Length] = PaintSlot[Length]([]StyleField{ StyleField.OutlineOffset }, packSignedPx)
    private let textStrokeWidth PaintSlot[Length] = PaintSlot[Length]([]StyleField{ StyleField.TextStrokeWidth }, packNonNegPx)
  }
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

  internal override func Read(field StyleField) StyleEntry -> pack(field, source.Value)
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
