package Goo

import System

internal sealed class OverflowFadeValue {
  internal var Left NodeLength
  internal var Top NodeLength
  internal var Right NodeLength
  internal var Bottom NodeLength

  internal prop IsZero bool {
    get -> isZeroEdge(Left) && isZeroEdge(Top) && isZeroEdge(Right) && isZeroEdge(Bottom)
  }

  shared {
    private func isZeroEdge(edge NodeLength) bool ->
      edge.Unit == LengthUnit.Unset || edge.Value <= 0.0F
  }
}

internal class OverflowFading {
  shared {
    internal func Get(n Node) OverflowFadeValue? ->
      n.HasOverflowFade ? n.RareStyle?.OverflowFade : nil

    internal func GetEdge(n Node, field StyleField) NodeLength {
      guard let value = n.RareStyle?.OverflowFade else { return NodeLength{ Unit: LengthUnit.Px, Value: 0.0F } }
      return switch field {
        case StyleField.OverflowFadeLeft: value.Left
        case StyleField.OverflowFadeTop: value.Top
        case StyleField.OverflowFadeRight: value.Right
        default: value.Bottom
      }
    }

    internal func SetEdge(n Node, field StyleField, e StyleEntry) bool {
      let unit = LengthUnit(int32(e.B))
      let val = unit == LengthUnit.Unset ? 0.0F : MathF.Max(0.0F, e.A)
      let next = NodeLength{ Unit: unit == LengthUnit.Unset ? LengthUnit.Px : unit, Value: val }
      let existing = n.RareStyle?.OverflowFade
      if existing == nil && val <= 0.0F { return false }
      let target = existing ?? EnsureValue(n)
      let changed = switch field {
        case StyleField.OverflowFadeLeft: setEdgeValue(ref target.Left, next)
        case StyleField.OverflowFadeTop: setEdgeValue(ref target.Top, next)
        case StyleField.OverflowFadeRight: setEdgeValue(ref target.Right, next)
        default: setEdgeValue(ref target.Bottom, next)
      }
      if !changed { return false }
      if target.IsZero {
        if let rare = n.RareStyle {
          rare.OverflowFade = nil
          NodeRareStyle.Prune(n)
        }
        n.HasOverflowFade = false
      } else {
        n.HasOverflowFade = true
      }
      return true
    }

    internal func ResolveEdge(edge NodeLength, axisSize float32) float32 {
      if edge.Unit == LengthUnit.Unset || edge.Value <= 0.0F { return 0.0F }
      let px = edge.Unit == LengthUnit.Percent ? axisSize * (edge.Value * 0.01F) : edge.Value
      return Single.IsFinite(px) && px > 0.0F ? px : 0.0F
    }

    internal func ResolveEdges(n Node, width float32, height float32,
      out left float32, out top float32, out right float32, out bottom float32) bool {
        left = 0.0F
        top = 0.0F
        right = 0.0F
        bottom = 0.0F
        guard let value = Get(n) else { return false }
        left = ResolveEdge(value.Left, width)
        top = ResolveEdge(value.Top, height)
        right = ResolveEdge(value.Right, width)
        bottom = ResolveEdge(value.Bottom, height)
        return left > 0.0F || top > 0.0F || right > 0.0F || bottom > 0.0F
      }

    private func EnsureValue(n Node) OverflowFadeValue {
      let rare = NodeRareStyle.Ensure(n)
      if let existing = rare.OverflowFade { return existing }
      let created = OverflowFadeValue()
      rare.OverflowFade = created
      return created
    }

    private func setEdgeValue(ref slot NodeLength, next NodeLength) bool {
      if slot.Unit == next.Unit && slot.Value == next.Value { return false }
      slot = next
      return true
    }
  }
}
