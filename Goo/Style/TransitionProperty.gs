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

private data struct TransitionPropertyEntry {
  internal var Property TransitionProperty
  internal var Mask StyleMask
  internal var ShorthandGroup uint8 // 0 = regular, 1..4 = shorthand, 11..14 = member of shorthand 1..4
}

private class TransitionProperties {
  shared {
    internal let Table []TransitionPropertyEntry = buildTransitionTable()
  }
}

private func maskOf(fields ... StyleField) StyleMask {
  var result = StyleMask{}
  for f in fields { result = styleMaskWith(result, f) }
  return result
}

private func tpEntry(p TransitionProperty, group uint8, fields ... StyleField) TransitionPropertyEntry ->
  TransitionPropertyEntry{ Property: p, Mask: maskOf(fields), ShorthandGroup: group }

private func buildTransitionTable() []TransitionPropertyEntry {
  let result = []TransitionPropertyEntry{
    TransitionPropertyEntry{ Property: TransitionProperty.All, Mask: allTransitionSelection() },
    tpEntry(TransitionProperty.Width, 0, StyleField.Width),
    tpEntry(TransitionProperty.Height, 0, StyleField.Height),
    tpEntry(TransitionProperty.MinWidth, 0, StyleField.MinWidth),
    tpEntry(TransitionProperty.MinHeight, 0, StyleField.MinHeight),
    tpEntry(TransitionProperty.MaxWidth, 0, StyleField.MaxWidth),
    tpEntry(TransitionProperty.MaxHeight, 0, StyleField.MaxHeight),
    tpEntry(TransitionProperty.AspectRatio, 0, StyleField.AspectRatio),
    tpEntry(TransitionProperty.Padding, 1, StyleField.PaddingLeft, StyleField.PaddingTop, StyleField.PaddingRight, StyleField.PaddingBottom),
    tpEntry(TransitionProperty.PaddingLeft, 11, StyleField.PaddingLeft),
    tpEntry(TransitionProperty.PaddingTop, 11, StyleField.PaddingTop),
    tpEntry(TransitionProperty.PaddingRight, 11, StyleField.PaddingRight),
    tpEntry(TransitionProperty.PaddingBottom, 11, StyleField.PaddingBottom),
    tpEntry(TransitionProperty.Margin, 2, StyleField.MarginLeft, StyleField.MarginTop, StyleField.MarginRight, StyleField.MarginBottom),
    tpEntry(TransitionProperty.MarginLeft, 12, StyleField.MarginLeft),
    tpEntry(TransitionProperty.MarginTop, 12, StyleField.MarginTop),
    tpEntry(TransitionProperty.MarginRight, 12, StyleField.MarginRight),
    tpEntry(TransitionProperty.MarginBottom, 12, StyleField.MarginBottom),
    tpEntry(TransitionProperty.Gap, 0, StyleField.Gap),
    tpEntry(TransitionProperty.RowGap, 0, StyleField.RowGap),
    tpEntry(TransitionProperty.ColumnGap, 0, StyleField.ColumnGap),
    tpEntry(TransitionProperty.FlexGrow, 0, StyleField.FlexGrow),
    tpEntry(TransitionProperty.FlexShrink, 0, StyleField.FlexShrink),
    tpEntry(TransitionProperty.FlexBasis, 0, StyleField.FlexBasis),
    tpEntry(TransitionProperty.Left, 0, StyleField.Left),
    tpEntry(TransitionProperty.Top, 0, StyleField.Top),
    tpEntry(TransitionProperty.Right, 0, StyleField.Right),
    tpEntry(TransitionProperty.Bottom, 0, StyleField.Bottom),
    tpEntry(TransitionProperty.BackgroundColor, 0, StyleField.BackgroundColor, StyleField.ShapeFillColor),
    tpEntry(TransitionProperty.BorderRadius, 0, StyleField.BorderRadius),
    tpEntry(TransitionProperty.BorderTopLeftRadius, 0, StyleField.BorderTopLeftRadius),
    tpEntry(TransitionProperty.BorderTopRightRadius, 0, StyleField.BorderTopRightRadius),
    tpEntry(TransitionProperty.BorderBottomLeftRadius, 0, StyleField.BorderBottomLeftRadius),
    tpEntry(TransitionProperty.BorderBottomRightRadius, 0, StyleField.BorderBottomRightRadius),
    tpEntry(TransitionProperty.BorderWidth, 3, StyleField.BorderLeftWidth, StyleField.BorderTopWidth, StyleField.BorderRightWidth, StyleField.BorderBottomWidth, StyleField.ShapeStrokeWidth),
    tpEntry(TransitionProperty.BorderLeftWidth, 13, StyleField.BorderLeftWidth),
    tpEntry(TransitionProperty.BorderTopWidth, 13, StyleField.BorderTopWidth),
    tpEntry(TransitionProperty.BorderRightWidth, 13, StyleField.BorderRightWidth),
    tpEntry(TransitionProperty.BorderBottomWidth, 13, StyleField.BorderBottomWidth),
    tpEntry(TransitionProperty.BorderColor, 4, StyleField.BorderLeftColor, StyleField.BorderTopColor, StyleField.BorderRightColor, StyleField.BorderBottomColor, StyleField.ShapeStrokeColor),
    tpEntry(TransitionProperty.BorderLeftColor, 14, StyleField.BorderLeftColor),
    tpEntry(TransitionProperty.BorderTopColor, 14, StyleField.BorderTopColor),
    tpEntry(TransitionProperty.BorderRightColor, 14, StyleField.BorderRightColor),
    tpEntry(TransitionProperty.BorderBottomColor, 14, StyleField.BorderBottomColor),
    tpEntry(TransitionProperty.Opacity, 0, StyleField.Opacity),
    tpEntry(TransitionProperty.BoxShadow, 0, StyleField.BoxShadows),
    tpEntry(TransitionProperty.Color, 0, StyleField.Color),
    tpEntry(TransitionProperty.FontSize, 0, StyleField.FontSize),
    tpEntry(TransitionProperty.FontWeight, 0, StyleField.FontWeight),
    tpEntry(TransitionProperty.LetterSpacing, 0, StyleField.LetterSpacing),
    tpEntry(TransitionProperty.LineHeight, 0, StyleField.LineHeight),
    tpEntry(TransitionProperty.Transform, 0, StyleField.TransformTranslateX, StyleField.TransformTranslateY,
      StyleField.TransformRotate, StyleField.TransformScale, StyleField.TransformScaleX, StyleField.TransformScaleY,
      StyleField.TransformSkewX, StyleField.TransformSkewY, StyleField.TransformOriginX, StyleField.TransformOriginY),
    tpEntry(TransitionProperty.OutlineWidth, 0, StyleField.OutlineWidth),
    tpEntry(TransitionProperty.OutlineColor, 0, StyleField.OutlineColor),
    tpEntry(TransitionProperty.OutlineOffset, 0, StyleField.OutlineOffset),
    tpEntry(TransitionProperty.TextStrokeWidth, 0, StyleField.TextStrokeWidth),
    tpEntry(TransitionProperty.TextStrokeColor, 0, StyleField.TextStrokeColor),
    tpEntry(TransitionProperty.TextShadow, 0, StyleField.TextShadows),
    tpEntry(TransitionProperty.BackgroundGradient, 0, StyleField.BackgroundGradient, StyleField.ShapeFillGradient),
    tpEntry(TransitionProperty.BackdropBlur, 0, StyleField.BackdropBlur),
    tpEntry(TransitionProperty.ShapeCornerRadius, 0, StyleField.ShapeCornerRadius),
    tpEntry(TransitionProperty.StrokeStart, 0, StyleField.StrokeStart),
    tpEntry(TransitionProperty.StrokeEnd, 0, StyleField.StrokeEnd),
    tpEntry(TransitionProperty.MiterLimit, 0, StyleField.MiterLimit),
    tpEntry(TransitionProperty.DashOffset, 0, StyleField.DashOffset),
    tpEntry(TransitionProperty.DashIntervals, 0, StyleField.DashIntervals),
    tpEntry(TransitionProperty.SelectionColor, 0, StyleField.SelectionColor),
    tpEntry(TransitionProperty.CaretColor, 0, StyleField.CaretColor),
    tpEntry(TransitionProperty.PlaceholderColor, 0, StyleField.PlaceholderColor),
    tpEntry(TransitionProperty.LineNumberColor, 0, StyleField.LineNumberColor),
    tpEntry(TransitionProperty.CurrentLineColor, 0, StyleField.CurrentLineColor),
    tpEntry(TransitionProperty.Scrim, 0, StyleField.Scrim),
  }
  for i in 0 ... result.Length {
    if int32(result[i].Property) != i { throw InvalidOperationException("TransitionProperty table order mismatch") }
  }
  return result
}

internal func allTransitionSelection() StyleMask -> StyleMask { Low: UInt64.MaxValue, High: UInt64.MaxValue }

internal func transitionSelectionIsAll(selection StyleMask) bool ->
  selection.Low == UInt64.MaxValue && selection.High == UInt64.MaxValue

internal func sameTransitionSelection(left StyleMask, right StyleMask) bool ->
  left.Low == right.Low && left.High == right.High

internal func makeTransitionSelection(values []TransitionProperty) StyleMask {
  ArgumentNullException.ThrowIfNull(values, "TransitionProperties")
  let table = TransitionProperties.Table
  var result = StyleMask{}
  for i in 0 ... values.Length {
    let ordinal = int32(values[i])
    if ordinal < 0 || ordinal >= table.Length {
      throw ArgumentOutOfRangeException("TransitionProperties")
    }
    if ordinal == 0 { return allTransitionSelection() }
    result = styleMaskUnion(result, table[ordinal].Mask)
  }
  return result
}

internal func makeTransitionSelectionList(values IReadOnlyList[TransitionProperty]) StyleMask {
  ArgumentNullException.ThrowIfNull(values, "TransitionProperties")
  let table = TransitionProperties.Table
  var result = StyleMask{}
  for i in 0 ... values.Count {
    let ordinal = int32(values[i])
    if ordinal < 0 || ordinal >= table.Length {
      throw ArgumentOutOfRangeException("TransitionProperties")
    }
    if ordinal == 0 { return allTransitionSelection() }
    result = styleMaskUnion(result, table[ordinal].Mask)
  }
  return result
}

internal func transitionSelected(selection StyleMask, field StyleField) bool -> styleMaskHas(selection, field)

internal func transitionSelectionProperties(selection StyleMask) []TransitionProperty {
  if transitionSelectionIsAll(selection) {
    return []TransitionProperty{ TransitionProperty.All }
  }
  let table = TransitionProperties.Table
  let result = List[TransitionProperty]()
  var matchedShorthands uint8 = 0
  for i in 1 ... table.Length {
    let entry = table[i]
    let group = entry.ShorthandGroup
    if group >= uint8(11) && (matchedShorthands & (uint8(1) << int32(group - uint8(11)))) != uint8(0) {
      continue
    }
    if (selection.Low & entry.Mask.Low) == entry.Mask.Low
      && (selection.High & entry.Mask.High) == entry.Mask.High {
      result.Add(entry.Property)
      if group >= uint8(1) && group <= uint8(4) {
        matchedShorthands = matchedShorthands | (uint8(1) << int32(group - uint8(1)))
      }
    }
  }
  return result.ToArray()
}
