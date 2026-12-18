package Goo

import System

internal data struct VectorViewport {
  internal var NativeWidth float64
  internal var NativeHeight float64
  internal var Fit ContentFit
}

internal class Transforming {
  shared {
    private func clearRectSyncedUp(n Node) {
      var curr Node? = n
      while let item = curr {
        item.LogicalLayout.RectSynced = false
        curr = item.Parent
      }
    }

    internal func Remove(n Node) {
      if let rare = n.RareStyle {
        rare.Transform = nil
        NodeRareStyle.Prune(n)
      }
      n.HasTransformState = false
      if n.HasVisualTransform {
        n.HasVisualTransform = false
        n.SubtreeCullable = false
        clearRectSyncedUp(n)
      }
    }

    internal func Get(n Node) TransformValue? -> n.HasTransformState ? n.RareStyle?.Transform : nil
    internal func TranslateX(n Node) Length -> if let v = Get(n) { v.TranslateX } else { Length.Px(0) }
    internal func TranslateY(n Node) Length -> if let v = Get(n) { v.TranslateY } else { Length.Px(0) }
    internal func Rotate(n Node) float32 -> if let v = Get(n) { v.Rotate } else { 0.0F }
    internal func Scale(n Node) float32 -> if let v = Get(n) { v.Scale } else { 1.0F }
    internal func ScaleX(n Node) float32 -> if let v = Get(n) { v.ScaleX } else { 1.0F }
    internal func ScaleY(n Node) float32 -> if let v = Get(n) { v.ScaleY } else { 1.0F }
    internal func SkewX(n Node) float32 -> if let v = Get(n) { v.SkewX } else { 0.0F }
    internal func SkewY(n Node) float32 -> if let v = Get(n) { v.SkewY } else { 0.0F }
    internal func OriginX(n Node) Length -> if let v = Get(n) { v.OriginX } else { Length.Percent(50.0) }
    internal func OriginY(n Node) Length -> if let v = Get(n) { v.OriginY } else { Length.Percent(50.0) }
    internal func GetVectorViewport(n Node) VectorViewport? -> Get(n)?.Viewport

    internal func SameVectorViewport(l VectorViewport?, r VectorViewport?) bool ->
      if let a = l, let b = r {
        a.NativeWidth == b.NativeWidth && a.NativeHeight == b.NativeHeight && a.Fit == b.Fit
      } else { l == nil && r == nil }

    internal func SetVectorViewport(n Node, next VectorViewport?) {
      if let vp = next {
        if !Double.IsFinite(vp.NativeWidth) || vp.NativeWidth <= 0.0 {
          throw ArgumentOutOfRangeException("VectorViewport.NativeWidth")
        }
        if !Double.IsFinite(vp.NativeHeight) || vp.NativeHeight <= 0.0 {
          throw ArgumentOutOfRangeException("VectorViewport.NativeHeight")
        }
        if int32(vp.Fit) < int32(ContentFit.Contain) || int32(vp.Fit) > int32(ContentFit.None) {
          throw ArgumentOutOfRangeException("VectorViewport.Fit")
        }
      }
      if let v = getOrAdd(n, next == nil) {
        v.Viewport = next
        update(n, v)
      }
    }

    internal func SetTranslateX(n Node, next Length) {
      if let v = getOrAdd(n, isDefTrans(next)) {
        v.TranslateX = next
        update(n, v)
      }
    }
    internal func SetScale(n Node, next float32) {
      if let v = getOrAdd(n, next == 1.0F) {
        v.Scale = next
        update(n, v)
      }
    }
    internal func SetScaleX(n Node, next float32) {
      if let v = getOrAdd(n, next == 1.0F) {
        v.ScaleX = next
        update(n, v)
      }
    }
    internal func SetScaleY(n Node, next float32) {
      if let v = getOrAdd(n, next == 1.0F) {
        v.ScaleY = next
        update(n, v)
      }
    }

    internal func Visit(n Node, w bool, ref e StyleEntry) bool {
      let f = e.Field
      let cur = readField(n, f)
      if !w {
        e = cur
        return false
      }
      if cur.A == e.A && cur.B == e.B { return false }
      let len = entryLength(e)
      let a = e.A
      let def = switch f {
        case StyleField.TransformTranslateX, StyleField.TransformTranslateY: isDefTrans(len)
        case StyleField.TransformOriginX, StyleField.TransformOriginY: isDefOrigin(len)
        case StyleField.TransformScale, StyleField.TransformScaleX, StyleField.TransformScaleY: a == 1.0F
        case _: a == 0.0F
      }
      if let v = getOrAdd(n, def) {
        let rad = (a % 360.0F) * MathF.PI / 180.0F
        switch f {
          case StyleField.TransformTranslateX { v.TranslateX = len }
          case StyleField.TransformTranslateY { v.TranslateY = len }
          case StyleField.TransformOriginX { v.OriginX = len }
          case StyleField.TransformOriginY { v.OriginY = len }
          case StyleField.TransformScale { v.Scale = a }
          case StyleField.TransformScaleX { v.ScaleX = a }
          case StyleField.TransformScaleY { v.ScaleY = a }
          case StyleField.TransformRotate {
            v.Rotate = a
            v.Cos = MathF.Cos(rad)
            v.Sin = MathF.Sin(rad)
          }
          case StyleField.TransformSkewX {
            v.SkewX = a
            v.TanX = MathF.Tan(rad)
          }
          default {
            v.SkewY = a
            v.TanY = MathF.Tan(rad)
          }
        }
        update(n, v)
      }
      return true
    }

    private func readField(n Node, f StyleField) StyleEntry -> switch f {
      case StyleField.TransformTranslateX: packLengthEntry(f, TranslateX(n))
      case StyleField.TransformTranslateY: packLengthEntry(f, TranslateY(n))
      case StyleField.TransformOriginX: packLengthEntry(f, OriginX(n))
      case StyleField.TransformOriginY: packLengthEntry(f, OriginY(n))
      case StyleField.TransformRotate: StyleEntry{ Field: f, A: Rotate(n) }
      case StyleField.TransformScale: StyleEntry{ Field: f, A: Scale(n) }
      case StyleField.TransformScaleX: StyleEntry{ Field: f, A: ScaleX(n) }
      case StyleField.TransformScaleY: StyleEntry{ Field: f, A: ScaleY(n) }
      case StyleField.TransformSkewX: StyleEntry{ Field: f, A: SkewX(n) }
      default: StyleEntry{ Field: f, A: SkewY(n) }
    }

    private func getOrAdd(n Node, settingDefault bool) TransformValue? {
      if let value = Get(n) { return value }
      if settingDefault { return nil }
      let value = TransformValue()
      NodeRareStyle.Ensure(n).Transform = value
      n.HasTransformState = true
      return value
    }

    private func update(n Node, state TransformValue) {
      let visual = state.TranslateX.Value != 0.0F || state.TranslateY.Value != 0.0F
        || state.Rotate != 0.0F || state.Scale != 1.0F || state.ScaleX != 1.0F
        || state.ScaleY != 1.0F || state.SkewX != 0.0F || state.SkewY != 0.0F || state.Viewport != nil
      if n.HasVisualTransform != visual {
        n.HasVisualTransform = visual
        if visual {
          n.HitContained = false
          n.PaintContained = false
        }
        n.SubtreeCullable = false
        clearRectSyncedUp(n)
      }
      if visual || !isDefTrans(state.TranslateX) || !isDefTrans(state.TranslateY)
        || !isDefOrigin(state.OriginX) || !isDefOrigin(state.OriginY) { return }
      if let rare = n.RareStyle {
        rare.Transform = nil
        NodeRareStyle.Prune(n)
      }
      n.HasTransformState = false
    }

    private func isDefTrans(v Length) bool -> v.Unit == LengthUnit.Px && v.Value == 0.0F
    private func isDefOrigin(v Length) bool -> v.Unit == LengthUnit.Percent && v.Value == 50.0F
  }
}

internal class TransformValue {
  internal var TranslateX Length = Length{ Unit: LengthUnit.Px }
  internal var TranslateY Length = Length{ Unit: LengthUnit.Px }
  internal var Rotate float32
  internal var Scale float32 = 1.0F
  internal var ScaleX float32 = 1.0F
  internal var ScaleY float32 = 1.0F
  internal var SkewX float32
  internal var SkewY float32
  internal var OriginX Length = Length.Percent(50.0)
  internal var OriginY Length = Length.Percent(50.0)
  internal var Cos float32 = 1.0F
  internal var Sin float32
  internal var TanX float32
  internal var TanY float32
  internal var Viewport VectorViewport?
}
