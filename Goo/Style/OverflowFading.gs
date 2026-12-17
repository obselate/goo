package Goo

import System

internal sealed class OverflowFadeValue {
  internal var Left NodeLength
  internal var Top NodeLength
  internal var Right NodeLength
  internal var Bottom NodeLength

  internal prop IsZero bool {
    get -> isZero(Left) && isZero(Top) && isZero(Right) && isZero(Bottom)
  }

  shared {
    private func isZero(e NodeLength) bool -> e.Unit == LengthUnit.Unset || e.Value <= 0.0F
  }
}

internal class OverflowFading {
  shared {
    internal func Get(n Node) OverflowFadeValue? -> n.HasOverflowFade ? n.RareStyle?.OverflowFade : nil

    internal func GetEdge(n Node, field StyleField) NodeLength {
      guard let v = n.RareStyle?.OverflowFade else { return NodeLength{ Unit: LengthUnit.Px } }
      return switch field {
        case StyleField.OverflowFadeLeft: v.Left
        case StyleField.OverflowFadeTop: v.Top
        case StyleField.OverflowFadeRight: v.Right
        default: v.Bottom
      }
    }

    internal func SetEdge(n Node, field StyleField, e StyleEntry) bool {
      let unit = LengthUnit(int32(e.B))
      let val = unit == LengthUnit.Unset ? 0.0F : MathF.Max(0.0F, e.A)
      let next = NodeLength{ Unit: unit == LengthUnit.Unset ? LengthUnit.Px : unit, Value: val }
      let ex = n.RareStyle?.OverflowFade
      if ex == nil && val <= 0.0F { return false }
      let t = ex ?? (NodeRareStyle.Ensure(n).OverflowFade ??= OverflowFadeValue())
      let changed = switch field {
        case StyleField.OverflowFadeLeft: setVal(ref t.Left, next)
        case StyleField.OverflowFadeTop: setVal(ref t.Top, next)
        case StyleField.OverflowFadeRight: setVal(ref t.Right, next)
        default: setVal(ref t.Bottom, next)
      }
      if !changed { return false }
      if t.IsZero {
        if let rare = n.RareStyle {
          rare.OverflowFade = nil
          NodeRareStyle.Prune(n)
        }
        n.HasOverflowFade = false
      } else { n.HasOverflowFade = true }
      return true
    }

    internal func ResolveEdge(edge NodeLength, axisSize float32) float32 {
      if edge.Unit == LengthUnit.Unset || edge.Value <= 0.0F { return 0.0F }
      let px = edge.Unit == LengthUnit.Percent ? axisSize * (edge.Value * 0.01F) : edge.Value
      return Single.IsFinite(px) && px > 0.0F ? px : 0.0F
    }

    internal func ResolveEdges(n Node, width float32, height float32,
      out left float32, out top float32, out right float32, out bottom float32) bool {
      guard let v = Get(n) else {
        left = 0.0F
        top = 0.0F
        right = 0.0F
        bottom = 0.0F
        return false
      }
      left = ResolveEdge(v.Left, width)
      top = ResolveEdge(v.Top, height)
      right = ResolveEdge(v.Right, width)
      bottom = ResolveEdge(v.Bottom, height)
      return left > 0.0F || top > 0.0F || right > 0.0F || bottom > 0.0F
    }

    private func setVal(ref slot NodeLength, next NodeLength) bool {
      if slot.Unit == next.Unit && slot.Value == next.Value { return false }
      slot = next
      return true
    }
  }
}
