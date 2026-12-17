package Goo

internal class StrokeBoxValue {
  internal var Width Length
  internal var Color Color
  internal var Offset Length
}

internal func rareStrokeGet(n Node, outline bool) StrokeBoxValue? ->
  outline ? (n.HasOutlineState ? n.RareStyle?.Outline : nil)
    : (n.HasTextStrokeState ? n.RareStyle?.TextStroke : nil)

internal func rareStrokeRemove(n Node, outline bool) {
  if let rare = n.RareStyle {
    if outline { rare.Outline = nil } else { rare.TextStroke = nil }
    NodeRareStyle.Prune(n)
  }
  if outline {
    n.HasOutlineState = false
    n.SubtreeCullable = false
  } else { n.HasTextStrokeState = false }
}

private func rareStrokeSet(n Node, outline bool, v StrokeBoxValue) {
  let rare = NodeRareStyle.Ensure(n)
  if outline {
    rare.Outline = v
    n.HasOutlineState = true
    n.PaintContained = false
    n.SubtreeCullable = false
  } else {
    rare.TextStroke = v
    n.HasTextStrokeState = true
  }
}

private func rareStrokePrune(n Node, outline bool, v StrokeBoxValue) {
  if v.Width.Unit == LengthUnit.Unset && transparent(v.Color)
    && (!outline || v.Offset.Unit == LengthUnit.Unset) { rareStrokeRemove(n, outline) }
}

internal func rareStrokeSetLen(n Node, outline bool, isOffset bool, raw Length) {
  let norm = raw.Unit == LengthUnit.Px && raw.Value == 0.0F ? Length{} : raw
  if let v = rareStrokeGet(n, outline) {
    if isOffset { v.Offset = norm } else { v.Width = norm }
    n.SubtreeCullable = false
    rareStrokePrune(n, outline, v)
  } else if norm.Unit != LengthUnit.Unset {
    rareStrokeSet(n, outline, isOffset ? StrokeBoxValue{ Offset: norm } : StrokeBoxValue{ Width: norm })
  }
}

internal func rareStrokeSetColor(n Node, outline bool, c Color) {
  if let v = rareStrokeGet(n, outline) {
    v.Color = c
    rareStrokePrune(n, outline, v)
  } else if !transparent(c) { rareStrokeSet(n, outline, StrokeBoxValue{ Color: c }) }
}

internal func rareStrokeVisit(n Node, outline bool, w bool, ref e StyleEntry) bool {
  let f = e.Field
  let isCol = f == (outline ? StyleField.OutlineColor : StyleField.TextStrokeColor)
  let isOff = outline && f == StyleField.OutlineOffset
  let cur = rareStrokeGet(n, outline)
  if !w {
    if isCol {
      let c = cur != nil ? cur.Color : Color.Transparent
      e = StyleEntry{ Field: f, A: c.R01, B: c.G01, C: c.B01, D: c.A01 }
    } else {
      let l = cur != nil ? (isOff ? cur.Offset : cur.Width) : Length{}
      e = StyleEntry{ Field: f, A: l.Value, B: float32(int32(LengthUnit.Px)) }
    }
    return false
  }
  if isCol {
    let v = Color.FromNormalized(e.A, e.B, e.C, e.D)
    if (cur != nil ? cur.Color : Color.Transparent).ContentEquals(v) { return false }
    rareStrokeSetColor(n, outline, v)
    return true
  }
  let prev = cur != nil ? (isOff ? cur.Offset : cur.Width) : Length{}
  if prev.Value == e.A { return false }
  rareStrokeSetLen(n, outline, isOff, Length{ Unit: LengthUnit(int32(e.B)), Value: e.A })
  return true
}

internal class Outlining {
  shared {
    internal func GetWidth(n Node) Length -> if let v = rareStrokeGet(n, true) { v.Width } else { Length{} }
    internal func GetColor(n Node) Color ->
      if let v = rareStrokeGet(n, true) { v.Color } else { Color.Transparent }
    internal func GetOffset(n Node) Length -> if let v = rareStrokeGet(n, true) { v.Offset } else { Length{} }
    internal func PrepareTransition(n Node) {
      if rareStrokeGet(n, true) == nil { rareStrokeSet(n, true, StrokeBoxValue{}) }
    }
    internal func SetWidth(n Node, width Length) { rareStrokeSetLen(n, true, false, width) }
    internal func SetColor(n Node, color Color) { rareStrokeSetColor(n, true, color) }
    internal func SetOffset(n Node, offset Length) { rareStrokeSetLen(n, true, true, offset) }
    internal func Visit(n Node, w bool, ref e StyleEntry) bool -> rareStrokeVisit(n, true, w, ref e)
  }
}
