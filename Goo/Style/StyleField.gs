package Goo

import System
import System.Collections.Generic

// Canonical fields occupy 0..123 (< 128) so every stored Node field fits in a 128-bit StyleMask.
// Width..MaxHeight stay at 0..5 to preserve intrinsic-length eligibility checks.
// Authoring-only shorthands and logical RTL/LTR opcodes occupy 128..139 and are remapped before Node masks.
internal enum StyleField {
  Width = 0; Height = 1; MinWidth = 2; MinHeight = 3; MaxWidth = 4; MaxHeight = 5; AspectRatio = 6;
  PaddingLeft = 7; PaddingTop = 8; PaddingRight = 9; PaddingBottom = 10;
  MarginLeft = 11; MarginTop = 12; MarginRight = 13; MarginBottom = 14;
  Gap = 15; RowGap = 16; ColumnGap = 17;
  FlexDirection = 18; FlexWrap = 19; JustifyContent = 20; AlignItems = 21; AlignSelf = 22; AlignContent = 23;
  FlexGrow = 24; FlexShrink = 25; FlexBasis = 26;
  Position = 27; Left = 28; Top = 29; Right = 30; Bottom = 31;
  Display = 32; OverflowX = 33; OverflowY = 34;
  BackgroundColor = 35; BorderRadius = 36; BorderTopLeftRadius = 37; BorderTopRightRadius = 38;
  BorderBottomLeftRadius = 39; BorderBottomRightRadius = 40;
  BorderLeftWidth = 41; BorderTopWidth = 42; BorderRightWidth = 43; BorderBottomWidth = 44;
  BorderLeftColor = 45; BorderTopColor = 46; BorderRightColor = 47; BorderBottomColor = 48;
  Opacity = 49; BoxShadows = 50;
  Color = 51; FontFamily = 52; FontSize = 53; FontStyle = 54; FontWeight = 55; LetterSpacing = 56; LineHeight = 57; TextAlign = 58;
  BackgroundGradient = 59; Cursor = 60; ZIndex = 61;
  TextWrap = 62; TextTrimming = 63; TextTransform = 64;
  OutlineWidth = 65; OutlineColor = 66; OutlineOffset = 67;
  Visibility = 68; TextDecoration = 69;
  TransformTranslateX = 70; TransformTranslateY = 71; TransformRotate = 72; TransformScale = 73;
  TransformOriginX = 74; TransformOriginY = 75;
  TextShadows = 76; ShapeStrokeWidth = 77; ShapeStrokeColor = 78;
  TextMaxLines = 79; TextStrokeWidth = 80; TextStrokeColor = 81; Direction = 82;
  BackgroundImageFit = 83; ClipPath = 84; ClipPathFit = 85;
  BorderStyle = 86; BlendMode = 87;
  TransformScaleX = 88; TransformScaleY = 89; TransformSkewX = 90; TransformSkewY = 91;
  BackgroundImageSource = 92; ClipPathFillRule = 93; ShaderEffect = 94;
  Reserved95 = 95; Reserved96 = 96; ScrollbarX = 97; ScrollbarY = 98; Language = 99;
  BackdropBlur = 100; ShapeCornerRadius = 101; StrokeStart = 102; StrokeEnd = 103; MiterLimit = 104;
  DashOffset = 105; DashIntervals = 106; SelectionColor = 107; CaretColor = 108;
  ShapeFillColor = 109; ShapeFillGradient = 110;
  OverflowFadeLeft = 111; OverflowFadeTop = 112; OverflowFadeRight = 113; OverflowFadeBottom = 114;
  PlaceholderColor = 115; LineNumberColor = 116; CurrentLineColor = 117; Scrim = 118;
  ShapeFit = 119; ShapeFillRule = 120; ShapeUseCurrentColor = 121; ShapeStrokeMeta = 122;
  ImageFit = 123;
  // Authoring-only opcodes (>= 128, never stored directly in StyleMask)
  Padding = 128; Margin = 129;
  MarginStart = 130; MarginEnd = 131;
  PaddingStart = 132; PaddingEnd = 133;
  Start = 134; End = 135;
  BorderStartWidth = 136; BorderEndWidth = 137;
  BorderStartColor = 138; BorderEndColor = 139
}

internal data struct StyleMask {
  internal var Low uint64
  internal var High uint64
}

private func styleMaskOrdinal(field StyleField) int32 {
  let ordinal = int32(field)
  if ordinal < 0 || ordinal >= 128 { throw ArgumentOutOfRangeException("field") }
  return ordinal
}

internal func styleMaskWith(mask StyleMask, field StyleField) StyleMask {
  let ordinal = styleMaskOrdinal(field)
  return if ordinal < 64 {
    StyleMask{ Low: mask.Low | (uint64(1) << ordinal), High: mask.High }
  } else {
    StyleMask{ Low: mask.Low, High: mask.High | (uint64(1) << (ordinal - 64)) }
  }
}

internal func styleMaskHas(mask StyleMask, field StyleField) bool {
  let ordinal = styleMaskOrdinal(field)
  return if ordinal < 64 {
    (mask.Low & (uint64(1) << ordinal)) != uint64(0)
  } else {
    (mask.High & (uint64(1) << (ordinal - 64))) != uint64(0)
  }
}

internal func styleMaskUnion(left StyleMask, right StyleMask) StyleMask ->
  StyleMask{ Low: left.Low | right.Low, High: left.High | right.High }

internal func styleMaskExcept(left StyleMask, right StyleMask) StyleMask ->
  StyleMask{ Low: left.Low & ~right.Low, High: left.High & ~right.High }

internal func styleMaskIntersect(left StyleMask, right StyleMask) StyleMask ->
  StyleMask{ Low: left.Low & right.Low, High: left.High & right.High }

internal func styleMaskEmpty(mask StyleMask) bool -> mask.Low == uint64(0) && mask.High == uint64(0)

internal data struct StyleEntry {
  internal var Field StyleField
  internal var A float32
  internal var B float32
  internal var C float32
  internal var D float32
  internal var Payload object?
}

internal data struct StyleEntryCursor {
  internal var baseEntries StyleEntries?
  internal var entries StyleEntries
  internal var baseCount int32
  internal var totalCount int32
  private var index int32
  internal var Current StyleEntry

  internal prop Index int32 { get -> index - 1 }

  internal func MoveNext() bool {
    if index >= totalCount { return false }
    if index < baseCount {
      Current = baseEntries!!.LocalAt(index)
    } else {
      Current = entries.LocalAt(index - baseCount)
    }
    index++
    return true
  }
}

internal class StyleEntries {
  private var first StyleEntry
  private var second StyleEntry
  private var spill []?StyleEntry
  internal var Base StyleEntries?
  private var fieldMask StyleMask
  private var localCount int32
  private var flags uint8

  internal prop LocalCount int32 { get -> localCount }
  internal prop Count int32 { get -> (Base?.localCount ?? 0) + localCount }
  internal prop FieldMask StyleMask { get -> fieldMask }
  internal prop HasScrollbar bool { get -> (flags & uint8(1)) != uint8(0) }
  internal prop HasDirection bool { get -> (flags & uint8(2)) != uint8(0) }
  internal prop HasPaintBindings bool { get -> (flags & uint8(4)) != uint8(0) }
  internal prop HasLogical bool { get -> (flags & uint8(8)) != uint8(0) }
  internal prop HasDuplicates bool { get -> (flags & uint8(16)) != uint8(0) }
  internal prop HasShorthand bool { get -> (flags & uint8(32)) != uint8(0) }
  internal func MarkScrollbar() { flags = flags | uint8(1) }

  internal init() { }

  shared {
    internal func Single(field StyleField, a float32) StyleEntries {
      let entries = StyleEntries()
      entries.Add(StyleEntry{ Field: field, A: a })
      return entries
    }
  }

  // Shares a frozen flat StyleEntries without copying its entries.
  internal init(frozenBase StyleEntries) {
    Base = frozenBase
    fieldMask = frozenBase.fieldMask
    flags = frozenBase.flags
  }

  internal func Add(value StyleEntry) {
    let ord = int32(value.Field)
    if value.Field == StyleField.Direction { flags = flags | uint8(2) }
    if value.Payload is PaintBinding {
      flags = flags | uint8(4)
    } else if ord >= int32(StyleField.MarginStart) {
      flags = flags | uint8(8)
    } else if value.Field == StyleField.Margin {
      flags = flags | uint8(32)
      let bits = uint64(15) << int32(StyleField.MarginLeft)
      if (fieldMask.Low & bits) != uint64(0) { flags = flags | uint8(16) }
      fieldMask.Low = fieldMask.Low | bits
    } else if value.Field == StyleField.Padding {
      flags = flags | uint8(32)
      let bits = uint64(15) << int32(StyleField.PaddingLeft)
      if (fieldMask.Low & bits) != uint64(0) { flags = flags | uint8(16) }
      fieldMask.Low = fieldMask.Low | bits
    } else if ord < 64 {
      let bit = uint64(1) << ord
      if (fieldMask.Low & bit) != uint64(0) { flags = flags | uint8(16) }
      else { fieldMask.Low = fieldMask.Low | bit }
    } else if ord < 128 {
      let bit = uint64(1) << (ord - 64)
      if (fieldMask.High & bit) != uint64(0) { flags = flags | uint8(16) }
      else { fieldMask.High = fieldMask.High | bit }
    }
    let idx = localCount
    switch idx {
      case 0 { first = value }
      case 1 { second = value }
      default {
        let slot = idx - 2
        if spill == nil {
          spill = [4]StyleEntry
        } else if slot >= spill!!.Length {
          var next = [spill!!.Length * 2]StyleEntry
          Array.Copy(spill!!, next, spill!!.Length)
          spill = next
        }
        spill!![slot] = value
      }
    }
    localCount++
  }

  internal func AddRange(values StyleEntries) {
    if values.HasScrollbar { MarkScrollbar() }
    var cursor = values.Cursor()
    while cursor.MoveNext() { Add(cursor.Current) }
  }

  internal func Cursor() StyleEntryCursor {
    let baseCount = Base?.localCount ?? 0
    return StyleEntryCursor{
      baseEntries: Base,
      entries: this,
      baseCount: baseCount,
      totalCount: baseCount + localCount,
    }
  }

  internal func LocalAt(index int32) StyleEntry -> switch index {
    case 0: first
    case 1: second
    default: spill!![index - 2]
  }

  internal func At(index int32) StyleEntry {
    let baseCount = Base?.localCount ?? 0
    if index < 0 || index >= baseCount + localCount { throw ArgumentOutOfRangeException("index") }
    return if index < baseCount { Base!!.LocalAt(index) } else { LocalAt(index - baseCount) }
  }

  internal func RemoveField(field StyleField) {
    let total = Count
    if total == 0 { return }
    let kept = List[StyleEntry](total)
    var cursor = Cursor()
    var removed = false
    while cursor.MoveNext() {
      let item = cursor.Current
      if item.Field == field {
        removed = true
      } else {
        kept.Add(item)
      }
    }
    if !removed { return }
    Base = nil
    localCount = 0
    fieldMask = StyleMask{}
    flags = uint8(0)
    for i in 0 ... kept.Count { Add(kept[i]) }
  }

  internal func RemovePaintBindings() {
    if !HasPaintBindings { return }
    let total = Count
    if total == 0 { return }
    let kept = List[StyleEntry](total)
    var cursor = Cursor()
    while cursor.MoveNext() {
      let item = cursor.Current
      if !(item.Payload is PaintBinding) { kept.Add(item) }
    }
    Base = nil
    localCount = 0
    fieldMask = StyleMask{}
    flags = uint8(0)
    for i in 0 ... kept.Count { Add(kept[i]) }
  }
}

internal func isRelativeStyleLength(entry StyleEntry) bool ->
  fieldKind(entry.Field) == FieldKind.KLength && int32(entry.B) >= int32(LengthUnit.Em)

internal func entryLength(entry StyleEntry) Length ->
  Length{ Unit: LengthUnit(int32(entry.B)), Value: entry.A }

internal func packLengthEntry(field StyleField, v Length) StyleEntry ->
  StyleEntry{ Field: field, A: v.Value, B: float32(int32(v.Unit)) }

internal func entryText(entry StyleEntry) string? -> entry.Payload as string?

internal func entryGradient(entry StyleEntry) Gradient? -> entry.Payload as Gradient?

internal func entryShadows(entry StyleEntry) []?BoxShadow -> entry.Payload as []?BoxShadow

internal func entryPath(entry StyleEntry) VectorPath ->
  if let data = entry.Payload as VectorPathData? { VectorPath{ payload: data } } else { VectorPath.Empty }

internal func entryImageSource(entry StyleEntry) ImageSourceProvider? -> entry.Payload as ImageSourceProvider?

internal func entryShaderEffect(entry StyleEntry) ShaderEffect? -> entry.Payload as ShaderEffect?

internal func entryScrollbar(entry StyleEntry) Scrollbar? -> entry.Payload as Scrollbar?

internal func entryDashes(entry StyleEntry) DashPattern? -> entry.Payload as DashPattern?

internal func float64StyleEntry(field StyleField, value float64) StyleEntry {
  let bits = BitConverter.DoubleToInt64Bits(value)
  return StyleEntry{
    Field: field,
    A: float32((bits >> 48) & 65535L), B: float32((bits >> 32) & 65535L),
    C: float32((bits >> 16) & 65535L), D: float32(bits & 65535L),
  }
}

internal func entryFloat64(entry StyleEntry) float64 ->
  BitConverter.Int64BitsToDouble((int64(entry.A) << 48) | (int64(entry.B) << 32)
    | (int64(entry.C) << 16) | int64(entry.D))

internal func sameStyleEntry(left StyleEntry, right StyleEntry) bool {
  if let binding = left.Payload as PaintBinding? {
    return binding.Same(right.Payload as PaintBinding?)
  }
  if right.Payload is PaintBinding { return false }
  if left.Payload is LengthDeclaration || right.Payload is LengthDeclaration {
    return sameLength(entryLength(left), entryLength(right))
  }
  if left.Field == StyleField.DashIntervals {
    return sameDashIntervals(entryDashes(left), entryDashes(right))
  }
  if left.A != right.A || left.B != right.B || left.C != right.C || left.D != right.D {
    return false
  }
  if Object.ReferenceEquals(left.Payload, right.Payload) { return true }
  return entryText(left) == entryText(right)
    && sameGradient(entryGradient(left), entryGradient(right))
    && sameBoxShadows(entryShadows(left), entryShadows(right))
    && samePath(entryPath(left), entryPath(right))
    && entryImageSource(left) == entryImageSource(right)
    && entryShaderEffect(left) == entryShaderEffect(right)
    && sameScrollbar(entryScrollbar(left), entryScrollbar(right))
}

internal func samePath(left VectorPath, right VectorPath) bool {
  if left.payload == right.payload { return true }
  guard let data = left.payload else { return false }
  return data.Equals(right.payload)
}
