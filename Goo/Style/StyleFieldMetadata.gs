package Goo

import System
import System.Collections.Generic

internal enum FieldKind {
  KLength; KColor; KScalar; KEnum; KString; KGradient; KBoxShadows; KPath;
  KImageSource; KShaderEffect; KScrollbar; KDashes; KFloat64
}

@Flags
internal enum StyleFieldFlags {
  None = 0;
  Inheritable = 1;
  Logical = 2;
  ShapeExcluded = 4;
  Lerpable = 8;
  Initialize = 16;
  Shaping = 32;
}

internal data struct StyleFieldInfo {
  internal var Field StyleField
  internal var Kind FieldKind
  internal var Effects ReconcileEffects
  internal var Flags StyleFieldFlags
  internal var Default StyleEntry
}

internal class StyleFields {
  shared {
    internal const CanonicalCount int32 = 124
    internal const FirstAuthoring int32 = 128
    private let canonical []StyleFieldInfo = createCanonicalStyleFieldInfo()
    private let authoring []StyleFieldInfo = createAuthoringStyleFieldInfo()
    internal let InheritableFields []StyleField = selectStyleFields(canonical, StyleFieldFlags.Inheritable)
    internal let InitialFields []StyleField = selectStyleFields(canonical, StyleFieldFlags.Initialize)
    internal let InheritableMask StyleMask = buildStyleFlagMask(canonical, StyleFieldFlags.Inheritable)

    internal prop Count int32 { get -> canonical.Length }

    internal func Info(field StyleField) StyleFieldInfo {
      let ord = int32(field)
      if ord >= 0 && ord < canonical.Length { return canonical[ord] }
      let auth = ord - FirstAuthoring
      if auth >= 0 && auth < authoring.Length { return authoring[auth] }
      throw ArgumentOutOfRangeException("field")
    }

    internal func Kind(field StyleField) FieldKind -> Info(field).Kind

    internal func Effects(field StyleField) ReconcileEffects -> Info(field).Effects

    internal func Default(field StyleField) StyleEntry {
      let info = Info(field)
      if hasStyleFieldFlag(info.Flags, StyleFieldFlags.Logical) {
        throw NotSupportedException("StyleFields.Default: logical StyleField")
      }
      return info.Default
    }

    internal func Has(field StyleField, flag StyleFieldFlags) bool ->
      hasStyleFieldFlag(Info(field).Flags, flag)
  }
}

private func createCanonicalStyleFieldInfo() []StyleFieldInfo {
  let layoutPaint = ReconcileEffects.Layout | ReconcileEffects.Paint
  let layoutPaintInput = layoutPaint | ReconcileEffects.Input
  let paint = ReconcileEffects.Paint
  let paintInput = paint | ReconcileEffects.Input
  let lerp = StyleFieldFlags.Lerpable
  let init = StyleFieldFlags.Initialize
  let inherit = StyleFieldFlags.Inheritable
  let shapeEx = StyleFieldFlags.ShapeExcluded
  let shape = StyleFieldFlags.Shaping
  let none = StyleFieldFlags.None
  let px = float32(int32(LengthUnit.Px))
  let pct = float32(int32(LengthUnit.Percent))
  let result = []StyleFieldInfo{
    sfi(StyleField.Width, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.Height, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.MinWidth, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.MinHeight, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.MaxWidth, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.MaxHeight, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.AspectRatio, FieldKind.KScalar, layoutPaint, lerp | init),
    sfi(StyleField.PaddingLeft, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.PaddingTop, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.PaddingRight, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.PaddingBottom, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.MarginLeft, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.MarginTop, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.MarginRight, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.MarginBottom, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.Gap, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.RowGap, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.ColumnGap, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.FlexDirection, FieldKind.KEnum, layoutPaint, init),
    sfi(StyleField.FlexWrap, FieldKind.KEnum, layoutPaint, init),
    sfi(StyleField.JustifyContent, FieldKind.KEnum, layoutPaint, init),
    sfi(StyleField.AlignItems, FieldKind.KEnum, layoutPaint, init),
    sfi(StyleField.AlignSelf, FieldKind.KEnum, layoutPaint, init),
    sfi(StyleField.AlignContent, FieldKind.KEnum, layoutPaint, init),
    sfi(StyleField.FlexGrow, FieldKind.KScalar, layoutPaint, lerp | init),
    sfi(StyleField.FlexShrink, FieldKind.KScalar, layoutPaint, lerp | init, StyleEntry{ Field: StyleField.FlexShrink, A: 1.0F }),
    sfi(StyleField.FlexBasis, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.Position, FieldKind.KEnum, layoutPaint, init),
    sfi(StyleField.Left, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.Top, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.Right, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.Bottom, FieldKind.KLength, layoutPaint, lerp | init),
    sfi(StyleField.Display, FieldKind.KEnum, layoutPaintInput, init),
    sfi(StyleField.OverflowX, FieldKind.KEnum, layoutPaintInput, init),
    sfi(StyleField.OverflowY, FieldKind.KEnum, layoutPaintInput, init),
    sfi(StyleField.BackgroundColor, FieldKind.KColor, paint, lerp | init),
    sfi(StyleField.BorderRadius, FieldKind.KLength, paint, lerp | init),
    sfi(StyleField.BorderTopLeftRadius, FieldKind.KLength, paint, lerp | init),
    sfi(StyleField.BorderTopRightRadius, FieldKind.KLength, paint, lerp | init),
    sfi(StyleField.BorderBottomLeftRadius, FieldKind.KLength, paint, lerp | init),
    sfi(StyleField.BorderBottomRightRadius, FieldKind.KLength, paint, lerp | init),
    sfi(StyleField.BorderLeftWidth, FieldKind.KLength, layoutPaint, lerp | init | shapeEx),
    sfi(StyleField.BorderTopWidth, FieldKind.KLength, layoutPaint, lerp | init | shapeEx),
    sfi(StyleField.BorderRightWidth, FieldKind.KLength, layoutPaint, lerp | init | shapeEx),
    sfi(StyleField.BorderBottomWidth, FieldKind.KLength, layoutPaint, lerp | init | shapeEx),
    sfi(StyleField.BorderLeftColor, FieldKind.KColor, paint, lerp | init | shapeEx),
    sfi(StyleField.BorderTopColor, FieldKind.KColor, paint, lerp | init | shapeEx),
    sfi(StyleField.BorderRightColor, FieldKind.KColor, paint, lerp | init | shapeEx),
    sfi(StyleField.BorderBottomColor, FieldKind.KColor, paint, lerp | init | shapeEx),
    sfi(StyleField.Opacity, FieldKind.KScalar, paint, lerp | init, StyleEntry{ Field: StyleField.Opacity, A: 1.0F }),
    sfi(StyleField.BoxShadows, FieldKind.KBoxShadows, paint, lerp | init),
    sfi(StyleField.Color, FieldKind.KColor, paint, lerp | init | inherit, StyleEntry{ Field: StyleField.Color, D: 1.0F }),
    sfi(StyleField.FontFamily, FieldKind.KString, layoutPaint, init | inherit | shape, StyleEntry{ Field: StyleField.FontFamily, Payload: "" }),
    sfi(StyleField.FontSize, FieldKind.KLength, layoutPaint, lerp | init | inherit | shape, StyleEntry{ Field: StyleField.FontSize, A: 16.0F, B: px }),
    sfi(StyleField.FontStyle, FieldKind.KEnum, layoutPaint, init | inherit | shape),
    sfi(StyleField.FontWeight, FieldKind.KScalar, layoutPaint, lerp | init | inherit | shape, StyleEntry{ Field: StyleField.FontWeight, A: 400.0F }),
    sfi(StyleField.LetterSpacing, FieldKind.KLength, layoutPaint, lerp | init | inherit | shape, StyleEntry{ Field: StyleField.LetterSpacing, B: px }),
    sfi(StyleField.LineHeight, FieldKind.KScalar, layoutPaint, lerp | init | inherit | shape, StyleEntry{ Field: StyleField.LineHeight, A: 1.2F }),
    sfi(StyleField.TextAlign, FieldKind.KEnum, paint, init | inherit, StyleEntry{ Field: StyleField.TextAlign, A: float32(int32(TextAlign.Start)) }),
    sfi(StyleField.BackgroundGradient, FieldKind.KGradient, paint, lerp | init),
    sfi(StyleField.Cursor, FieldKind.KEnum, ReconcileEffects.Input, inherit),
    sfi(StyleField.ZIndex, FieldKind.KEnum, paintInput, none),
    sfi(StyleField.TextWrap, FieldKind.KEnum, layoutPaint, init | inherit | shape),
    sfi(StyleField.TextTrimming, FieldKind.KEnum, layoutPaint, init | shape),
    sfi(StyleField.TextTransform, FieldKind.KEnum, layoutPaint, init | inherit | shape),
    sfi(StyleField.OutlineWidth, FieldKind.KLength, paint, lerp, StyleEntry{ Field: StyleField.OutlineWidth, B: px }),
    sfi(StyleField.OutlineColor, FieldKind.KColor, paint, lerp),
    sfi(StyleField.OutlineOffset, FieldKind.KLength, paint, lerp, StyleEntry{ Field: StyleField.OutlineOffset, B: px }),
    sfi(StyleField.Visibility, FieldKind.KEnum, paintInput, init),
    sfi(StyleField.TextDecoration, FieldKind.KEnum, paint, init | inherit),
    sfi(StyleField.TransformTranslateX, FieldKind.KLength, paintInput, lerp, StyleEntry{ Field: StyleField.TransformTranslateX, B: px }),
    sfi(StyleField.TransformTranslateY, FieldKind.KLength, paintInput, lerp, StyleEntry{ Field: StyleField.TransformTranslateY, B: px }),
    sfi(StyleField.TransformRotate, FieldKind.KScalar, paintInput, lerp),
    sfi(StyleField.TransformScale, FieldKind.KScalar, paintInput, lerp, StyleEntry{ Field: StyleField.TransformScale, A: 1.0F }),
    sfi(StyleField.TransformOriginX, FieldKind.KLength, paintInput, lerp, StyleEntry{ Field: StyleField.TransformOriginX, A: 50.0F, B: pct }),
    sfi(StyleField.TransformOriginY, FieldKind.KLength, paintInput, lerp, StyleEntry{ Field: StyleField.TransformOriginY, A: 50.0F, B: pct }),
    sfi(StyleField.TextShadows, FieldKind.KBoxShadows, paint, lerp | inherit),
    sfi(StyleField.ShapeStrokeWidth, FieldKind.KLength, paintInput, lerp | init),
    sfi(StyleField.ShapeStrokeColor, FieldKind.KColor, paintInput, lerp | init),
    sfi(StyleField.TextMaxLines, FieldKind.KEnum, layoutPaint, init | shape),
    sfi(StyleField.TextStrokeWidth, FieldKind.KLength, paint, lerp | inherit, StyleEntry{ Field: StyleField.TextStrokeWidth, B: px }),
    sfi(StyleField.TextStrokeColor, FieldKind.KColor, paint, lerp | inherit),
    sfi(StyleField.Direction, FieldKind.KEnum, layoutPaint, init | inherit | shape),
    sfi(StyleField.BackgroundImageFit, FieldKind.KEnum, paint, none, StyleEntry{ Field: StyleField.BackgroundImageFit, A: float32(int32(ImageFit.Cover)) }),
    sfi(StyleField.ClipPath, FieldKind.KPath, paintInput, none),
    sfi(StyleField.ClipPathFit, FieldKind.KEnum, paintInput, none, StyleEntry{ Field: StyleField.ClipPathFit, A: float32(int32(ShapeFit.Fill)) }),
    sfi(StyleField.BorderStyle, FieldKind.KEnum, paint, init),
    sfi(StyleField.BlendMode, FieldKind.KEnum, paint, init),
    sfi(StyleField.TransformScaleX, FieldKind.KScalar, paintInput, lerp, StyleEntry{ Field: StyleField.TransformScaleX, A: 1.0F }),
    sfi(StyleField.TransformScaleY, FieldKind.KScalar, paintInput, lerp, StyleEntry{ Field: StyleField.TransformScaleY, A: 1.0F }),
    sfi(StyleField.TransformSkewX, FieldKind.KScalar, paintInput, lerp),
    sfi(StyleField.TransformSkewY, FieldKind.KScalar, paintInput, lerp),
    sfi(StyleField.BackgroundImageSource, FieldKind.KImageSource, paint, none),
    sfi(StyleField.ClipPathFillRule, FieldKind.KEnum, paintInput, none, StyleEntry{ Field: StyleField.ClipPathFillRule, A: float32(int32(FillRule.NonZero)) }),
    sfi(StyleField.ShaderEffect, FieldKind.KShaderEffect, paint, init),
    sfi(StyleField.ScrollbarVisibilityX, FieldKind.KEnum, layoutPaintInput, init, StyleEntry{ Field: StyleField.ScrollbarVisibilityX, A: float32(int32(ScrollbarVisibility.Auto)) }),
    sfi(StyleField.ScrollbarVisibilityY, FieldKind.KEnum, layoutPaintInput, init, StyleEntry{ Field: StyleField.ScrollbarVisibilityY, A: float32(int32(ScrollbarVisibility.Auto)) }),
    sfi(StyleField.ScrollbarX, FieldKind.KScrollbar, layoutPaintInput, init),
    sfi(StyleField.ScrollbarY, FieldKind.KScrollbar, layoutPaintInput, init),
    sfi(StyleField.Language, FieldKind.KString, layoutPaint, init | inherit | shape, StyleEntry{ Field: StyleField.Language, Payload: "" }),
    sfi(StyleField.BackdropBlur, FieldKind.KScalar, paint, lerp | init),
    sfi(StyleField.ShapeCornerRadius, FieldKind.KFloat64, paintInput, lerp),
    sfi(StyleField.StrokeStart, FieldKind.KFloat64, paintInput, lerp),
    sfi(StyleField.StrokeEnd, FieldKind.KFloat64, paintInput, lerp, float64StyleEntry(StyleField.StrokeEnd, 1.0)),
    sfi(StyleField.MiterLimit, FieldKind.KFloat64, paintInput, lerp, float64StyleEntry(StyleField.MiterLimit, 4.0)),
    sfi(StyleField.DashOffset, FieldKind.KFloat64, paintInput, lerp),
    sfi(StyleField.DashIntervals, FieldKind.KDashes, paintInput, lerp),
    sfi(StyleField.SelectionColor, FieldKind.KColor, paint, lerp, StyleEntry{ Field: StyleField.SelectionColor, A: 0.25F, B: 0.45F, C: 1.0F, D: 0.35F }),
    sfi(StyleField.CaretColor, FieldKind.KColor, paint, lerp, StyleEntry{ Field: StyleField.CaretColor, A: 1.0F, B: 1.0F, C: 1.0F, D: 1.0F }),
    sfi(StyleField.ShapeFillColor, FieldKind.KColor, paint, lerp | init),
    sfi(StyleField.ShapeFillGradient, FieldKind.KGradient, paint, lerp | init),
    sfi(StyleField.OverflowFadeLeft, FieldKind.KLength, paint, lerp | init, StyleEntry{ Field: StyleField.OverflowFadeLeft, B: px }),
    sfi(StyleField.OverflowFadeTop, FieldKind.KLength, paint, lerp | init, StyleEntry{ Field: StyleField.OverflowFadeTop, B: px }),
    sfi(StyleField.OverflowFadeRight, FieldKind.KLength, paint, lerp | init, StyleEntry{ Field: StyleField.OverflowFadeRight, B: px }),
    sfi(StyleField.OverflowFadeBottom, FieldKind.KLength, paint, lerp | init, StyleEntry{ Field: StyleField.OverflowFadeBottom, B: px }),
    sfi(StyleField.PlaceholderColor, FieldKind.KColor, paint, lerp, StyleEntry{ Field: StyleField.PlaceholderColor, A: -1.0F }),
    sfi(StyleField.LineNumberColor, FieldKind.KColor, paint, lerp, StyleEntry{ Field: StyleField.LineNumberColor, A: 128.0F / 255.0F, B: 128.0F / 255.0F, C: 128.0F / 255.0F, D: 1.0F }),
    sfi(StyleField.CurrentLineColor, FieldKind.KColor, paint, lerp),
    sfi(StyleField.Scrim, FieldKind.KColor, paint, lerp, StyleEntry{ Field: StyleField.Scrim, A: -1.0F }),
    sfi(StyleField.ShapeFit, FieldKind.KEnum, paintInput, none, StyleEntry{ Field: StyleField.ShapeFit, A: float32(int32(ShapeFit.Contain)) }),
    sfi(StyleField.ShapeFillRule, FieldKind.KEnum, paintInput, none, StyleEntry{ Field: StyleField.ShapeFillRule, A: float32(int32(FillRule.NonZero)) }),
    sfi(StyleField.ShapeUseCurrentColor, FieldKind.KEnum, paint, none),
    sfi(StyleField.ShapeStrokeMeta, FieldKind.KEnum, paintInput, none, StyleEntry{ Field: StyleField.ShapeStrokeMeta, B: 1.0F, C: 1.0F }),
    sfi(StyleField.ImageFit, FieldKind.KEnum, layoutPaint, none, StyleEntry{ Field: StyleField.ImageFit, A: float32(int32(ImageFit.Contain)) }),
  }
  if result.Length != StyleFields.CanonicalCount {
    throw InvalidOperationException("Canonical StyleField metadata count mismatch")
  }
  for i in 0 ... result.Length {
    if int32(result[i].Field) != i {
      throw InvalidOperationException("Canonical StyleField metadata order mismatch")
    }
  }
  return result
}

private func createAuthoringStyleFieldInfo() []StyleFieldInfo {
  let layoutPaint = ReconcileEffects.Layout | ReconcileEffects.Paint
  let paint = ReconcileEffects.Paint
  let lerp = StyleFieldFlags.Lerpable
  let logical = StyleFieldFlags.Logical
  let shapeEx = StyleFieldFlags.ShapeExcluded
  let result = []StyleFieldInfo{
    sfi(StyleField.Padding, FieldKind.KLength, layoutPaint, lerp),
    sfi(StyleField.Margin, FieldKind.KLength, layoutPaint, lerp),
    sfi(StyleField.MarginStart, FieldKind.KLength, layoutPaint, logical | lerp),
    sfi(StyleField.MarginEnd, FieldKind.KLength, layoutPaint, logical | lerp),
    sfi(StyleField.PaddingStart, FieldKind.KLength, layoutPaint, logical | lerp),
    sfi(StyleField.PaddingEnd, FieldKind.KLength, layoutPaint, logical | lerp),
    sfi(StyleField.Start, FieldKind.KLength, layoutPaint, logical | lerp),
    sfi(StyleField.End, FieldKind.KLength, layoutPaint, logical | lerp),
    sfi(StyleField.BorderStartWidth, FieldKind.KLength, layoutPaint, logical | lerp | shapeEx),
    sfi(StyleField.BorderEndWidth, FieldKind.KLength, layoutPaint, logical | lerp | shapeEx),
    sfi(StyleField.BorderStartColor, FieldKind.KColor, paint, logical | lerp | shapeEx),
    sfi(StyleField.BorderEndColor, FieldKind.KColor, paint, logical | lerp | shapeEx),
  }
  for i in 0 ... result.Length {
    if int32(result[i].Field) != StyleFields.FirstAuthoring + i {
      throw InvalidOperationException("Authoring StyleField metadata order mismatch")
    }
  }
  return result
}

private func sfi(field StyleField, kind FieldKind, effects ReconcileEffects, flags StyleFieldFlags) StyleFieldInfo ->
  StyleFieldInfo{ Field: field, Kind: kind, Effects: effects, Flags: flags, Default: StyleEntry{ Field: field } }

private func sfi(field StyleField, kind FieldKind, effects ReconcileEffects, flags StyleFieldFlags,
  defaultEntry StyleEntry) StyleFieldInfo ->
  StyleFieldInfo{ Field: field, Kind: kind, Effects: effects, Flags: flags, Default: defaultEntry }

private func selectStyleFields(values []StyleFieldInfo, flag StyleFieldFlags) []StyleField {
  let result = List[StyleField]()
  for value in values {
    if hasStyleFieldFlag(value.Flags, flag) { result.Add(value.Field) }
  }
  return result.ToArray()
}

private func buildStyleFlagMask(values []StyleFieldInfo, flag StyleFieldFlags) StyleMask {
  var result = StyleMask{}
  for value in values {
    if hasStyleFieldFlag(value.Flags, flag) { result = styleMaskWith(result, value.Field) }
  }
  return result
}

private func hasStyleFieldFlag(flags StyleFieldFlags, flag StyleFieldFlags) bool ->
  (int32(flags) & int32(flag)) != 0
