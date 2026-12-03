package Goo

internal class TextStroking {
  shared {
    internal func Remove(n Node) {
      if let rare = n.RareStyle {
        rare.TextStroke = nil
        NodeRareStyle.Prune(n)
      }
      n.HasTextStrokeState = false
    }

    internal func Get(n Node) TextStrokeValue? ->
      if n.HasTextStrokeState { n.RareStyle?.TextStroke } else { nil }

    internal func GetWidth(n Node) Length -> if let v = Get(n) { v.Width } else { Length{} }
    internal func GetColor(n Node) Color -> if let v = Get(n) { v.Color } else { Color.Transparent }

    internal func Visible(n Node) TextStrokeValue? {
      if let value = Get(n) {
        if value.Width.Unit == LengthUnit.Px && value.Width.Value > 0.0F && value.Color.A > 0.0F {
          return value
        }
      }
      return nil
    }

    internal func PrepareTransition(n Node) {
      if Get(n) == nil { set(n, TextStrokeValue{}) }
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
      set(n, TextStrokeValue{ Width: normalized, Color: Color.Transparent })
    }

    internal func SetColor(n Node, color Color) {
      if let value = Get(n) {
        value.Color = color
        prune(n, value)
        return
      }
      if transparent(color) { return }
      set(n, TextStrokeValue{ Color: color })
    }

    private func set(n Node, value TextStrokeValue) {
      NodeRareStyle.Ensure(n).TextStroke = value
      n.HasTextStrokeState = true
    }

    private func prune(n Node, value TextStrokeValue) {
      if value.Width.Unit != LengthUnit.Unset || !transparent(value.Color) { return }
      Remove(n)
    }
  }
}

internal class TextStrokeValue {
  internal var Width Length
  internal var Color Color
}
