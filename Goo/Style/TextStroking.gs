package Goo

internal class TextStroking {
  shared {
    internal func GetWidth(n Node) Length -> if let v = rareStrokeGet(n, false) { v.Width } else { Length{} }
    internal func GetColor(n Node) Color ->
      if let v = rareStrokeGet(n, false) { v.Color } else { Color.Transparent }
    internal func Visible(n Node) StrokeBoxValue? ->
      if let v = rareStrokeGet(n, false) && v.Width.Unit == LengthUnit.Px
        && v.Width.Value > 0.0F && v.Color.A > uint8(0) { v } else { nil }
    internal func PrepareTransition(n Node) {
      if rareStrokeGet(n, false) == nil { rareStrokeSet(n, false, StrokeBoxValue{}) }
    }
    internal func SetWidth(n Node, width Length) { rareStrokeSetLen(n, false, false, width) }
    internal func SetColor(n Node, color Color) { rareStrokeSetColor(n, false, color) }
    internal func Visit(n Node, w bool, ref e StyleEntry) bool -> rareStrokeVisit(n, false, w, ref e)
  }
}
