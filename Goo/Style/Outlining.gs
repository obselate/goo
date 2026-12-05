package Goo

internal class Outlining {
  shared {
    internal func Remove(n Node) {
      if let rare = n.RareStyle {
        rare.Outline = nil
        NodeRareStyle.Prune(n)
      }
      n.HasOutlineState = false
      n.SubtreeCullable = false
    }

    internal func Get(n Node) OutlineValue? ->
      if n.HasOutlineState { n.RareStyle?.Outline } else { nil }

    internal func GetWidth(n Node) Length -> if let v = Get(n) { v.Width } else { Length{} }
    internal func GetColor(n Node) Color -> if let v = Get(n) { v.Color } else { Color.Transparent }
    internal func GetOffset(n Node) Length -> if let v = Get(n) { v.Offset } else { Length{} }

    internal func PrepareTransition(n Node) {
      if Get(n) == nil { set(n, OutlineValue{}) }
    }

    internal func SetWidth(n Node, width Length) {
      let normalized = width.Unit == LengthUnit.Px && width.Value == 0.0F ? Length{} : width
      if let value = Get(n) {
        value.Width = normalized
        n.SubtreeCullable = false
        prune(n, value)
        return
      }
      if normalized.Unit == LengthUnit.Unset { return }
      set(n, OutlineValue{ Width: normalized, Color: Color.Transparent })
    }

    internal func SetColor(n Node, color Color) {
      if let value = Get(n) {
        value.Color = color
        prune(n, value)
        return
      }
      if transparent(color) { return }
      set(n, OutlineValue{ Color: color })
    }

    internal func SetOffset(n Node, offset Length) {
      let normalized = offset.Unit == LengthUnit.Px && offset.Value == 0.0F ? Length{} : offset
      if let value = Get(n) {
        value.Offset = normalized
        n.SubtreeCullable = false
        prune(n, value)
        return
      }
      if normalized.Unit == LengthUnit.Unset { return }
      set(n, OutlineValue{ Offset: normalized, Color: Color.Transparent })
    }

    private func set(n Node, value OutlineValue) {
      NodeRareStyle.Ensure(n).Outline = value
      n.HasOutlineState = true
      n.PaintContained = false
      n.SubtreeCullable = false
    }

    private func prune(n Node, value OutlineValue) {
      if value.Width.Unit != LengthUnit.Unset || !transparent(value.Color) || value.Offset.Unit != LengthUnit.Unset { return }
      Remove(n)
    }
  }
}

internal class OutlineValue {
  internal var Width Length
  internal var Color Color
  internal var Offset Length
}
