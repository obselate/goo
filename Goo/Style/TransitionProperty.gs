package Goo

import System
import System.Collections.Generic

/// Selects a style property that can interpolate during a transition.
public enum TransitionProperty {
  All;
  Width; Height; MinWidth; MinHeight; MaxWidth; MaxHeight; AspectRatio;
  Padding; PaddingLeft; PaddingTop; PaddingRight; PaddingBottom;
  Margin; MarginLeft; MarginTop; MarginRight; MarginBottom;
  Gap; RowGap; ColumnGap;
  FlexGrow; FlexShrink; FlexBasis;
  Left; Top; Right; Bottom;
  BackgroundColor;
  BorderRadius; BorderTopLeftRadius; BorderTopRightRadius;
  BorderBottomLeftRadius; BorderBottomRightRadius;
  BorderWidth; BorderLeftWidth; BorderTopWidth; BorderRightWidth; BorderBottomWidth;
  BorderColor; BorderLeftColor; BorderTopColor; BorderRightColor; BorderBottomColor;
  Opacity; BoxShadow;
  Color; FontSize; FontWeight; LetterSpacing; LineHeight;
  Transform;
  OutlineWidth; OutlineColor; OutlineOffset;
  TextStrokeWidth; TextStrokeColor; TextShadow;
  BackgroundGradient; BackdropBlur;
  ShapeCornerRadius; StrokeStart; StrokeEnd; MiterLimit;
  DashOffset; DashIntervals; SelectionColor; CaretColor;
  PlaceholderColor; LineNumberColor; CurrentLineColor; Scrim
}

private data struct TPEntry(Property TransitionProperty, Mask StyleMask, ShorthandGroup uint8) { }

private class TransitionProperties {
  shared { internal let Table []TPEntry = buildTransitionTable() }
}

private func maskRange(first StyleField, last StyleField) StyleMask {
  var m = StyleMask{}
  for ord in int32(first) ... (int32(last) + 1) { m = m.With(StyleField(ord)) }
  return m
}

private func buildTransitionTable() []TPEntry {
  let t = [int32(TransitionProperty.Scrim) + 1]TPEntry
  t[0] = TPEntry(TransitionProperty.All, allTransitionSelection(), uint8(0))
  for (tp, sf, n, g) in [](TransitionProperty, StyleField, int32, int32){
    (TransitionProperty.Width, StyleField.Width, 7, 0), (TransitionProperty.PaddingLeft, StyleField.PaddingLeft, 4, 11),
    (TransitionProperty.MarginLeft, StyleField.MarginLeft, 4, 12), (TransitionProperty.RowGap, StyleField.RowGap, 2, 0),
    (TransitionProperty.FlexGrow, StyleField.FlexGrow, 3, 0), (TransitionProperty.Left, StyleField.Left, 4, 0),
    (TransitionProperty.BorderRadius, StyleField.BorderRadius, 5, 0), (TransitionProperty.BorderLeftWidth, StyleField.BorderLeftWidth, 4, 13),
    (TransitionProperty.BorderLeftColor, StyleField.BorderLeftColor, 4, 14), (TransitionProperty.Opacity, StyleField.Opacity, 2, 0),
    (TransitionProperty.Color, StyleField.Color, 1, 0), (TransitionProperty.FontSize, StyleField.FontSize, 1, 0),
    (TransitionProperty.FontWeight, StyleField.FontWeight, 3, 0), (TransitionProperty.OutlineWidth, StyleField.OutlineWidth, 3, 0),
    (TransitionProperty.TextStrokeWidth, StyleField.TextStrokeWidth, 2, 0), (TransitionProperty.TextShadow, StyleField.TextShadows, 1, 0),
    (TransitionProperty.BackdropBlur, StyleField.BackdropBlur, 1, 0), (TransitionProperty.ShapeCornerRadius, StyleField.ShapeCornerRadius, 8, 0),
    (TransitionProperty.PlaceholderColor, StyleField.PlaceholderColor, 4, 0),
  } {
    for i in 0 ... n {
      let p = TransitionProperty(int32(tp) + i)
      t[int32(p)] = TPEntry(p, StyleMask{}.With(StyleField(int32(sf) + i)), uint8(g))
    }
  }
  t[int32(TransitionProperty.Padding)] = TPEntry(TransitionProperty.Padding, maskRange(StyleField.PaddingLeft, StyleField.PaddingBottom), uint8(1))
  t[int32(TransitionProperty.Margin)] = TPEntry(TransitionProperty.Margin, maskRange(StyleField.MarginLeft, StyleField.MarginBottom), uint8(2))
  t[int32(TransitionProperty.Gap)] = TPEntry(TransitionProperty.Gap, maskRange(StyleField.RowGap, StyleField.ColumnGap), uint8(0))
  t[int32(TransitionProperty.BackgroundColor)] = TPEntry(
    TransitionProperty.BackgroundColor, StyleMask{}.With(StyleField.BackgroundColor).With(StyleField.ShapeFillColor), uint8(0))
  t[int32(TransitionProperty.BorderWidth)] = TPEntry(
    TransitionProperty.BorderWidth, maskRange(StyleField.BorderLeftWidth, StyleField.BorderBottomWidth).With(StyleField.ShapeStrokeWidth), uint8(3))
  t[int32(TransitionProperty.BorderColor)] = TPEntry(
    TransitionProperty.BorderColor, maskRange(StyleField.BorderLeftColor, StyleField.BorderBottomColor).With(StyleField.ShapeStrokeColor), uint8(4))
  t[int32(TransitionProperty.Transform)] = TPEntry(TransitionProperty.Transform,
    maskRange(StyleField.TransformTranslateX, StyleField.TransformOriginY)
      .Or(maskRange(StyleField.TransformScaleX, StyleField.TransformSkewY)), uint8(0))
  t[int32(TransitionProperty.BackgroundGradient)] = TPEntry(
    TransitionProperty.BackgroundGradient, StyleMask{}.With(StyleField.BackgroundGradient).With(StyleField.ShapeFillGradient), uint8(0))
  return t
}

internal func allTransitionSelection() StyleMask -> StyleMask{ Low: UInt64.MaxValue, High: UInt64.MaxValue }
internal func sameTransitionSelection(l StyleMask, r StyleMask) bool -> l.Low == r.Low && l.High == r.High
internal func makeTransitionSelection(values []TransitionProperty) StyleMask -> makeTransitionSelectionList(values)
internal func transitionSelected(selection StyleMask, field StyleField) bool -> selection.Has(field)

internal func makeTransitionSelectionList(values IReadOnlyList[TransitionProperty]) StyleMask {
  ArgumentNullException.ThrowIfNull(values, "TransitionProperties")
  let table = TransitionProperties.Table
  var r = StyleMask{}
  for i in 0 ... values.Count {
    let ord = int32(values[i])
    if ord < 0 || ord >= table.Length { throw ArgumentOutOfRangeException("TransitionProperties") }
    if ord == 0 { return allTransitionSelection() }
    r = r.Or(table[ord].Mask)
  }
  return r
}

internal func transitionSelectionProperties(sel StyleMask) []TransitionProperty {
  if sel.Low == UInt64.MaxValue && sel.High == UInt64.MaxValue { return []TransitionProperty{ TransitionProperty.All } }
  let table = TransitionProperties.Table
  let result = List[TransitionProperty]()
  var matched uint8 = 0
  for i in 1 ... table.Length {
    let e = table[i]
    let g = e.ShorthandGroup
    if g >= uint8(11) && (matched & (uint8(1) << int32(g - uint8(11)))) != uint8(0) { continue }
    if (sel.Low & e.Mask.Low) == e.Mask.Low && (sel.High & e.Mask.High) == e.Mask.High {
      result.Add(e.Property)
      if g >= uint8(1) && g <= uint8(4) { matched = matched | (uint8(1) << int32(g - uint8(1))) }
    }
  }
  return result.ToArray()
}
