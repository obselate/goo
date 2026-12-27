package Goo

import System
import System.Collections.Generic

/// Binds GPU/paint-only animations directly to element style slots without triggering Cell rebuilds or layout.
public class AnimatedStyle {
  private var frozenOwner Type?
  private let slots []MotionParticle? = [27]MotionParticle?

  shared {
    private let slotFields []StyleField = []StyleField{
      StyleField.Opacity, StyleField.BackdropBlur, StyleField.TransformRotate, StyleField.TransformScale,
      StyleField.TransformScaleX, StyleField.TransformScaleY, StyleField.StrokeStart, StyleField.StrokeEnd,
      StyleField.DashOffset, StyleField.TransformTranslateX, StyleField.BorderLeftColor,
      StyleField.BackgroundColor, StyleField.Color, StyleField.BorderLeftColor, StyleField.BorderTopColor,
      StyleField.BorderRightColor, StyleField.BorderBottomColor, StyleField.BorderStartColor,
      StyleField.BorderEndColor, StyleField.OutlineColor, StyleField.TextStrokeColor,
      StyleField.ShapeFillColor, StyleField.ShapeStrokeColor, StyleField.BorderRadius,
      StyleField.OutlineWidth, StyleField.TextStrokeWidth, StyleField.OutlineOffset,
    }
  }

  internal func Freeze(owner Type) { if frozenOwner == nil { frozenOwner = owner } }
  private func at[T](i int32) Anim[T]? -> slots[i]?.PaintSource as Anim[T]?

  private func put[T](i int32, v Anim[T]?) {
    if let o = frozenOwner { throw InvalidOperationException(o.Name + " modified after it was returned to Goo") }
    slots[i] = v?.Handle
  }

  private func putWidth(i int32, v Anim[Length]?) {
    if v?.RawValue.Unit == LengthUnit.Percent {
      throw ArgumentOutOfRangeException("value", "This value has no percent: animate pixels or another unit.")
    }
    put(i, v)
  }

  /// Creates an empty animated style binding set.
  public init() { }

  /// Gets or sets animated opacity from 0 through 1.
  public prop Opacity Anim[float64]? { get -> at[float64](0) set -> put(0, value) }
  /// Gets or sets animated backdrop blur radius from 0 through 64 pixels.
  public prop BackdropBlur Anim[float64]? { get -> at[float64](1) set -> put(1, value) }
  /// Gets or sets animated 2D translation in logical pixels.
  public prop Translate Anim[Point]? { get -> at[Point](9) set -> put(9, value) }
  /// Gets or sets animated clockwise rotation in degrees.
  public prop Rotate Anim[float64]? { get -> at[float64](2) set -> put(2, value) }
  /// Gets or sets animated uniform 2D scale.
  public prop Scale Anim[float64]? { get -> at[float64](3) set -> put(3, value) }
  /// Gets or sets animated horizontal 2D scale.
  public prop ScaleX Anim[float64]? { get -> at[float64](4) set -> put(4, value) }
  /// Gets or sets animated vertical 2D scale.
  public prop ScaleY Anim[float64]? { get -> at[float64](5) set -> put(5, value) }
  /// Gets or sets animated background color.
  public prop BackgroundColor Anim[Color]? { get -> at[Color](11) set -> put(11, value) }
  /// Gets or sets animated inherited text color.
  public prop Color Anim[Color]? { get -> at[Color](12) set -> put(12, value) }
  /// Gets or sets animated border color for all four physical sides.
  public prop BorderColor Anim[Color]? { get -> at[Color](10) set -> put(10, value) }
  /// Gets or sets animated left border color.
  public prop BorderLeftColor Anim[Color]? { get -> at[Color](13) set -> put(13, value) }
  /// Gets or sets animated top border color.
  public prop BorderTopColor Anim[Color]? { get -> at[Color](14) set -> put(14, value) }
  /// Gets or sets animated right border color.
  public prop BorderRightColor Anim[Color]? { get -> at[Color](15) set -> put(15, value) }
  /// Gets or sets animated bottom border color.
  public prop BorderBottomColor Anim[Color]? { get -> at[Color](16) set -> put(16, value) }
  /// Gets or sets animated inline-start border color.
  public prop BorderStartColor Anim[Color]? { get -> at[Color](17) set -> put(17, value) }
  /// Gets or sets animated inline-end border color.
  public prop BorderEndColor Anim[Color]? { get -> at[Color](18) set -> put(18, value) }
  /// Gets or sets animated uniform border radius in pixels.
  public prop BorderRadius Anim[Length]? { get -> at[Length](23) set -> put(23, value) }
  /// Gets or sets animated box outline color.
  public prop OutlineColor Anim[Color]? { get -> at[Color](19) set -> put(19, value) }
  /// Gets or sets animated non-negative box outline width in pixels.
  public prop OutlineWidth Anim[Length]? { get -> at[Length](24) set -> putWidth(24, value) }
  /// Gets or sets animated signed box outline offset in pixels.
  public prop OutlineOffset Anim[Length]? { get -> at[Length](26) set -> putWidth(26, value) }
  /// Gets or sets animated inherited glyph stroke color.
  public prop TextStrokeColor Anim[Color]? { get -> at[Color](20) set -> put(20, value) }
  /// Gets or sets animated inherited non-negative glyph stroke width in pixels.
  public prop TextStrokeWidth Anim[Length]? { get -> at[Length](25) set -> putWidth(25, value) }
  /// Gets or sets animated Shape solid fill color.
  public prop Fill Anim[Color]? { get -> at[Color](21) set -> put(21, value) }
  /// Gets or sets animated Shape solid stroke color.
  public prop Stroke Anim[Color]? { get -> at[Color](22) set -> put(22, value) }
  /// Gets or sets animated Shape stroke start trim from 0 through 1.
  public prop StrokeStart Anim[float64]? { get -> at[float64](6) set -> put(6, value) }
  /// Gets or sets animated Shape stroke end trim from 0 through 1.
  public prop StrokeEnd Anim[float64]? { get -> at[float64](7) set -> put(7, value) }
  /// Gets or sets animated Shape stroke dash phase offset.
  public prop DashOffset Anim[float64]? { get -> at[float64](8) set -> put(8, value) }

  private func emit(e StyleEntries, f StyleField, i int32, h MotionParticle, add bool) {
    if add { e.Add(StyleEntry{ Field: f, Payload: PaintBinding(f, i, h) }) } else { e.RemovePaintBinding(f) }
  }

  private func apply(e StyleEntries, add bool) {
    for i in 0 ... 27 {
      guard let h = slots[i] else { continue }
      if i == 9 {
        emit(e, StyleField.TransformTranslateX, i, h, add)
        emit(e, StyleField.TransformTranslateY, i, h, add)
      } else if i == 10 {
        for j in 13 ... 17 { emit(e, slotFields[j], i, h, add) }
      } else { emit(e, slotFields[i], i, h, add) }
    }
  }

  internal func EmitInto(entries StyleEntries) -> apply(entries, true)
  internal func RemoveFieldsFrom(entries StyleEntries) -> apply(entries, false)
}

internal sealed class PaintBinding(field StyleField, slot int32, handle MotionParticle) {
  internal let Field StyleField = field
  internal let Handle MotionParticle = handle

  internal func Same(other PaintBinding?) bool -> other != nil && Object.ReferenceEquals(Handle, other.Handle)

  internal func Read(f StyleField) StyleEntry {
    let src = Handle.PaintSource!!
    if slot <= 8 {
      let v = cast[Anim[float64]](src).RawValue
      return switch slot {
        case 0: StyleEntry{ Field: f, A: float32(Math.Clamp(v, 0.0, 1.0)) }
        case 1: StyleEntry{ Field: f, A: float32(Math.Clamp(v, 0.0, 64.0)) }
        case 6, 7: float64StyleEntry(f, Math.Clamp(Double.IsNaN(v) ? 0.0 : v, 0.0, 1.0))
        case 8: float64StyleEntry(f, Double.IsFinite(v) ? v : 0.0)
        case _: StyleEntry{ Field: f, A: float32(v) }
      }
    }
    if slot <= 22 && slot != 9 {
      let c = cast[Anim[Color]](src).RawValue
      return StyleEntry{ Field: f, A: c.R01, B: c.G01, C: c.B01, D: c.A01 }
    }
    if slot == 9 {
      let p = cast[Anim[Point]](src).RawValue
      return StyleEntry{ Field: f, A: float32(f == StyleField.TransformTranslateX ? p.X : p.Y), B: float32(int32(LengthUnit.Px)) }
    }
    let l = cast[Anim[Length]](src).RawValue
    let takes = l.HasMagnitude && !l.IsIntrinsic && (l.Unit != LengthUnit.Percent || slot == 23) && (l.Value > 0.0F || slot == 26)
    return packLengthEntry(f, takes ? l : Length.Px(0))
  }
}

internal partial class Resolver {
  private let paintNodes List[Node] = List[Node]()
  private let paintWinners []PaintBinding? = [StyleFields.Count]PaintBinding?

  private func collectPaint(n Node, entries StyleEntries?) {
    guard let values = entries else { return }
    var cur = values.Cursor()
    while cur.MoveNext() {
      let e = cur.Current
      if let b = e.Payload as PaintBinding? && !b.Handle.PaintDisposed && styleFieldApplies(n, e.Field) {
        paintWinners[int32(styleFieldForNode(n, e.Field))] = b
      }
    }
  }

  private func collectState(n Node, on bool, casc bool, layers List[StyleEntries],
    style StyleEntries?, ref active bool) {
    if !on || (style?.HasPaintBindings != true && (!casc || !cascadeHasPaintBindings(layers))) { return }
    if !active {
      Array.Clear(paintWinners, 0, paintWinners.Length)
      active = true
    }
    if casc {
      for i in 0 ... layers.Count { if layers[i].HasPaintBindings { collectPaint(n, layers[i]) } }
    }
    collectPaint(n, style)
  }

  private func updatePaintBindings(n Node, cascaded bool) StyleMask {
    let en = !n.Disabled
    var active = false
    collectState(n, true, cascaded, layers[0], n.BaseStyle, ref active)
    collectState(n, en && n.Hovered, cascaded, layers[1], n.HoverStyle, ref active)
    collectState(n, en && n.FocusVisible, cascaded, layers[2], n.FocusStyle, ref active)
    collectState(n, en && n.Pressed, cascaded, layers[3], n.ActiveStyle, ref active)
    collectState(n, n.Disabled, cascaded, layers[4], n.DisabledStyle, ref active)
    guard let owner = Owner else { return StyleMask{} }
    if !active {
      ForgetPaintBindings(n)
      return StyleMask{}
    }
    for b in paintWinners {
      if let item = b && item.Handle.PaintPump != owner.PaintMotionPump {
        throw InvalidOperationException("A paint animation must belong to the element's window")
      }
    }
    var mask = StyleMask{}
    if let list = n.PaintBindings {
      var i = list.Count
      while i > 0 {
        i--
        let cur = list[i]
        let f = styleFieldForNode(n, cur.Field)
        if !cur.Handle.PaintDisposed && cur.Same(paintWinners[int32(f)]) {
          paintWinners[int32(f)] = nil
          mask = styleMaskWith(mask, f)
        } else {
          cur.Handle.UnbindPaint(n)
          list.RemoveAt(i)
        }
      }
    }
    for i in 0 ... paintWinners.Length {
      guard let b = paintWinners[i] else { continue }
      paintWinners[i] = nil
      if n.PaintBindings == nil {
        n.PaintBindingResolver = this
        paintNodes.Add(n)
      }
      b.Handle.BindPaint(owner.PaintMotionPump, n)
      (n.PaintBindings ??= List[PaintBinding]()).Add(b)
      mask = styleMaskWith(mask, StyleField(i))
    }
    if let list = n.PaintBindings && list.Count == 0 { ForgetPaintBindings(n) }
    return mask
  }

  internal func ForgetPaintBindings(n Node) {
    guard let list = n.PaintBindings else { return }
    for b in list { b.Handle.UnbindPaint(n) }
    n.PaintBindings = nil
    n.PaintBindingResolver = nil
    paintNodes.Remove(n)
  }

  private func hasPaintBinding(n Node, field StyleField) bool {
    guard let list = n.PaintBindings else { return false }
    for i in 0 ... list.Count {
      let b = list[i]
      if !b.Handle.PaintDisposed && styleFieldForNode(n, b.Field) == field { return true }
    }
    return false
  }

  private func samplePaintBindings(n Node) {
    guard let list = n.PaintBindings else { return }
    for i in 0 ... list.Count {
      let b = list[i]
      if b.Handle.PaintDisposed { Invalidate(n, false) }
      else if b.Handle.RequestsFrame() {
        let f = styleFieldForNode(n, b.Field)
        finishTransition(n, f)
        let value = b.Read(f)
        if !declareLength(n, value) && writeDirectWithInvalidation(n, value, PaintResourceInvalidated, Owner) {
          recordResolvedChange(f)
          if inheritable(f) { propagateInherited(n, f) }
        }
      }
    }
  }

  private func advancePaintBindings() {
    var i = paintNodes.Count - 1
    while i >= 0 {
      let n = paintNodes[i]
      if n.Retired { ForgetPaintBindings(n) } else { samplePaintBindings(n) }
      i--
    }
    Flush()
  }
}
