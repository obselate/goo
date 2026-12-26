package Goo

import System
import System.Collections.Generic

internal enum FieldKind {
  KLength; KColor; KScalar; KEnum; KString; KGradient; KBoxShadows; KPath;
  KImageSource; KShaderEffect; KScrollbar; KDashes; KFloat64
}

@Flags
internal enum StyleFieldFlags {
  None = 0; Inheritable = 1; Logical = 2; ShapeExcluded = 4; Lerpable = 8; Initialize = 16; Shaping = 32
}

internal data struct StyleFieldInfo(
  Field StyleField, Kind FieldKind, Effects ReconcileEffects, Flags StyleFieldFlags, Default StyleEntry) { }

internal class StyleFields {
  shared {
    internal const CanonicalCount int32 = 124
    internal const FirstAuthoring int32 = 128
    private let canonical []StyleFieldInfo = createCanonical()
    private let authoring []StyleFieldInfo = decodeMeta(
      "L48L48L48L4AL4AL4AL4AL4AL4AL4EL4EC2EC2E", FirstAuthoring)
    internal let InheritableFields []StyleField = selectFields(canonical, StyleFieldFlags.Inheritable)
    internal let InitialFields []StyleField = selectFields(canonical, StyleFieldFlags.Initialize)
    internal let InheritableMask StyleMask = buildFlagMask(canonical, StyleFieldFlags.Inheritable)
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
      if hasFlag(info.Flags, StyleFieldFlags.Logical) {
        throw NotSupportedException("StyleFields.Default: logical StyleField")
      }
      return info.Default
    }
    internal func Has(field StyleField, flag StyleFieldFlags) bool -> hasFlag(Info(field).Flags, flag)
  }
}

private func decodeMeta(spec string, baseOrd int32) []StyleFieldInfo {
  let (lp, p) = (ReconcileEffects.Layout | ReconcileEffects.Paint, ReconcileEffects.Paint)
  let n = spec.Length / 3
  let r = [n]StyleFieldInfo
  for i in 0 ... n {
    let f = StyleField(baseOrd + i)
    let k = switch spec[i * 3] {
      case 'L': FieldKind.KLength
      case 'C': FieldKind.KColor
      case 'S': FieldKind.KScalar
      case 'E': FieldKind.KEnum
      case 'T': FieldKind.KString
      case 'G': FieldKind.KGradient
      case 'B': FieldKind.KBoxShadows
      case 'P': FieldKind.KPath
      case 'I': FieldKind.KImageSource
      case 'H': FieldKind.KShaderEffect
      case 'R': FieldKind.KScrollbar
      case 'D': FieldKind.KDashes
      case _: FieldKind.KFloat64
    }
    let eff = switch spec[i * 3 + 1] {
      case '1': ReconcileEffects.Input
      case '2': p
      case '3': p | ReconcileEffects.Input
      case '4': lp
      case '5': lp | ReconcileEffects.Input
      case _: ReconcileEffects.None
    }
    let fc = spec[i * 3 + 2]
    let fv = fc <= '9' ? int32(fc) - 48 : (fc <= 'Z' ? int32(fc) - 55 : int32(fc) - 61)
    r[i] = StyleFieldInfo(f, k, eff, StyleFieldFlags(fv), StyleEntry{ Field: f })
  }
  return r
}

private func setDef(r []StyleFieldInfo, f StyleField, def StyleEntry) {
  r[int32(f)] = r[int32(f)] with { Default = def }
}
private func setVal(r []StyleFieldInfo, f StyleField, a float32, b float32 = 0.0F,
  c float32 = 0.0F, d float32 = 0.0F) { setDef(r, f, StyleEntry{ Field: f, A: a, B: b, C: c, D: d }) }

private func createCanonical() []StyleFieldInfo {
  let r = decodeMeta(
    "L4OL4OL4OL4OL4OL4OS4OL4OL4OL4OL4OL4OL4OL4OL4OE00L4OL4OE4GE4G"
    + "E4GE4GE4GE4GS4OS4OL4OE4GL4OL4OL4OL4OE5GE5GE5GC2OL2SL2SL2SL2S"
    + "L2SL4SL4SL4SL4SC2SC2SC2SC2SS2OB2OC2PT4nL4vE4nS4vL4vS4vE2HG2O"
    + "E11E30E4nE4mE4nL28C28L28E3GE2HL38L38S38S38L38L38B29L3OC3OE4m"
    + "L29C29E4nE24P30E30E2KE2GS38S38S38S38I20E30H2GE00E00R5GR5GT4n"
    + "S2OF38F38F38F38F38D38C29C29C2OG2OL2OL2OL2OL2OC29C29C29C28E30"
    + "E30E20E30E40", 0)
  let (px, pct) = (float32(int32(LengthUnit.Px)), float32(int32(LengthUnit.Percent)))
  for f in []StyleField{
    StyleField.LetterSpacing, StyleField.OutlineWidth, StyleField.OutlineOffset, StyleField.TransformTranslateX, StyleField.TransformTranslateY,
    StyleField.TextStrokeWidth, StyleField.OverflowFadeLeft, StyleField.OverflowFadeTop,
    StyleField.OverflowFadeRight, StyleField.OverflowFadeBottom,
  } { setVal(r, f, 0.0F, px) }
  for f in []StyleField{
    StyleField.Opacity, StyleField.TransformScale, StyleField.TransformScaleX, StyleField.TransformScaleY,
  } { setVal(r, f, 1.0F) }
  for f in []StyleField{ StyleField.CaretColor, StyleField.PlaceholderColor, StyleField.Scrim } { setVal(r, f, -1.0F) }
  // B: 1 marks a shrink factor that nobody set.
  setVal(r, StyleField.FlexShrink, 1.0F, 1.0F)
  setVal(r, StyleField.Color, 0.0F, 0.0F, 0.0F, 1.0F)
  setDef(r, StyleField.FontFamily, StyleEntry{ Field: StyleField.FontFamily, Payload: "" })
  setDef(r, StyleField.Language, StyleEntry{ Field: StyleField.Language, Payload: "" })
  setVal(r, StyleField.FontSize, 16.0F, px)
  setVal(r, StyleField.FontWeight, 400.0F)
  setVal(r, StyleField.LineHeight, 1.2F)
  setVal(r, StyleField.TextAlign, float32(int32(TextAlign.Start)))
  setVal(r, StyleField.TransformOriginX, 50.0F, pct)
  setVal(r, StyleField.TransformOriginY, 50.0F, pct)
  setVal(r, StyleField.BackgroundImageFit, float32(int32(ContentFit.Cover)))
  setVal(r, StyleField.ClipPathFit, float32(int32(ContentFit.Fill)))
  setDef(r, StyleField.StrokeEnd, float64StyleEntry(StyleField.StrokeEnd, 1.0))
  setDef(r, StyleField.MiterLimit, float64StyleEntry(StyleField.MiterLimit, 4.0))
  setVal(r, StyleField.SelectionColor, 0.25F, 0.45F, 1.0F, 0.35F)
  let g = 128.0F / 255.0F
  setVal(r, StyleField.LineNumberColor, g, g, g, 1.0F)
  setVal(r, StyleField.ShapeStrokeMeta, 0.0F, 1.0F, 1.0F)
  return r
}

private func selectFields(values []StyleFieldInfo, flag StyleFieldFlags) []StyleField {
  let result = List[StyleField]()
  for v in values { if hasFlag(v.Flags, flag) { result.Add(v.Field) } }
  return result.ToArray()
}

private func buildFlagMask(values []StyleFieldInfo, flag StyleFieldFlags) StyleMask {
  var r = StyleMask{}
  for v in values { if hasFlag(v.Flags, flag) { r = r.With(v.Field) } }
  return r
}

private func hasFlag(flags StyleFieldFlags, flag StyleFieldFlags) bool ->
  (int32(flags) & int32(flag)) != 0
