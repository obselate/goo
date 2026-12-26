package Goo

import System
import System.Collections.Generic
import System.Runtime.CompilerServices

// Canonical fields occupy 0..123 (< 128) so every stored Node field fits in a 128-bit StyleMask.
// Width..MaxHeight stay at 0..5 to preserve intrinsic-length eligibility checks.
// Authoring-only shorthands and logical RTL/LTR opcodes occupy 128..140 and are remapped before Node masks.
internal enum StyleField {
  Width = 0; Height = 1; MinWidth = 2; MinHeight = 3; MaxWidth = 4; MaxHeight = 5; AspectRatio = 6;
  PaddingLeft = 7; PaddingTop = 8; PaddingRight = 9; PaddingBottom = 10;
  MarginLeft = 11; MarginTop = 12; MarginRight = 13; MarginBottom = 14;
  Reserved15 = 15; RowGap = 16; ColumnGap = 17;
  FlexDirection = 18; FlexWrap = 19; JustifyContent = 20; AlignItems = 21; AlignSelf = 22; AlignContent = 23;
  FlexGrow = 24; FlexShrink = 25; FlexBasis = 26;
  Position = 27; Left = 28; Top = 29; Right = 30; Bottom = 31;
  Display = 32; OverflowX = 33; OverflowY = 34;
  BackgroundColor = 35; BorderRadius = 36; BorderTopLeftRadius = 37; BorderTopRightRadius = 38;
  BorderBottomLeftRadius = 39; BorderBottomRightRadius = 40;
  BorderLeftWidth = 41; BorderTopWidth = 42; BorderRightWidth = 43; BorderBottomWidth = 44;
  BorderLeftColor = 45; BorderTopColor = 46; BorderRightColor = 47; BorderBottomColor = 48;
  Opacity = 49; BoxShadows = 50;
  Color = 51; FontFamily = 52; FontSize = 53; FontStyle = 54; FontWeight = 55;
  LetterSpacing = 56; LineHeight = 57; TextAlign = 58;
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
  BackgroundImageSource = 92; ClipPathFillRule = 93; Shader = 94;
  Reserved95 = 95; Reserved96 = 96; ScrollbarX = 97; ScrollbarY = 98; Language = 99;
  BackdropBlur = 100; ShapeCornerRadius = 101; StrokeStart = 102; StrokeEnd = 103; MiterLimit = 104;
  DashOffset = 105; DashIntervals = 106; SelectionColor = 107; CaretColor = 108;
  ShapeFillColor = 109; ShapeFillGradient = 110;
  OverflowFadeLeft = 111; OverflowFadeTop = 112; OverflowFadeRight = 113; OverflowFadeBottom = 114;
  PlaceholderColor = 115; LineNumberColor = 116; CurrentLineColor = 117; Scrim = 118;
  ShapeFit = 119; ShapeFillRule = 120; ShapeUseCurrentColor = 121; ShapeStrokeMeta = 122;
  ImageFit = 123;
  // Authoring-only opcodes (>= 128, never stored directly in StyleMask)
  Padding = 128; Margin = 129; Gap = 130;
  MarginStart = 131; MarginEnd = 132;
  PaddingStart = 133; PaddingEnd = 134;
  Start = 135; End = 136;
  BorderStartWidth = 137; BorderEndWidth = 138;
  BorderStartColor = 139; BorderEndColor = 140
}

internal data struct StyleMask {
  internal var Low uint64
  internal var High uint64

  internal prop IsEmpty bool { get -> Low == uint64(0) && High == uint64(0) }
  internal func Or(b StyleMask) StyleMask -> StyleMask{ Low: Low | b.Low, High: High | b.High }
  internal func And(b StyleMask) StyleMask -> StyleMask{ Low: Low & b.Low, High: High & b.High }
  internal func Sub(b StyleMask) StyleMask -> StyleMask{ Low: Low & ~b.Low, High: High & ~b.High }
  @MethodImpl(MethodImplOptions.AggressiveInlining)
  internal func With(field StyleField) StyleMask {
    let o = maskOrd(field)
    return o < 64
      ? StyleMask{ Low: Low | (uint64(1) << o), High: High }
      : StyleMask{ Low: Low, High: High | (uint64(1) << (o - 64)) }
  }
  @MethodImpl(MethodImplOptions.AggressiveInlining)
  internal func Has(field StyleField) bool {
    let o = maskOrd(field)
    return ((o < 64 ? Low : High) & (uint64(1) << (o & 63))) != uint64(0)
  }
}

@MethodImpl(MethodImplOptions.AggressiveInlining)
private func maskOrd(field StyleField) int32 {
  if uint32(field) >= uint32(128) { throwNotStored() }
  return int32(field)
}

private func throwNotStored() { throw ArgumentOutOfRangeException("field") }

/// Gets the fields that a shorthand opcode sets.
internal func shorthandBits(field StyleField) uint64 -> switch field {
  case StyleField.Padding: uint64(15) << int32(StyleField.PaddingLeft)
  case StyleField.Margin: uint64(15) << int32(StyleField.MarginLeft)
  case _: uint64(3) << int32(StyleField.RowGap)
}

internal func styleMaskWith(m StyleMask, field StyleField) StyleMask -> m.With(field)
internal func styleMaskHas(m StyleMask, field StyleField) bool -> m.Has(field)
internal func styleMaskEmpty(m StyleMask) bool -> m.IsEmpty

internal data struct StyleEntry {
  internal var Field StyleField
  internal var A float32
  internal var B float32
  internal var C float32
  internal var D float32
  internal var Payload object?
  /// Reports whether a shorthand such as Inset or Flex wrote this value.
  internal var Shorthand bool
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
    Current = index < baseCount ? baseEntries!!.LocalAt(index) : entries.LocalAt(index - baseCount)
    index++
    return true
  }
}

internal class StyleEntries {
  private var s0 StyleEntry
  private var s1 StyleEntry
  private var s2 StyleEntry
  private var s3 StyleEntry
  private var spill []?StyleEntry
  internal var Base StyleEntries?
  private var fieldMask StyleMask
  private var localCount int32
  private var flags uint16

  private func flag(bit uint16) bool -> (flags & bit) != uint16(0)
  internal prop LocalCount int32 { get -> localCount }
  internal prop Count int32 { get -> (Base?.localCount ?? 0) + localCount }
  internal prop FieldMask StyleMask { get -> fieldMask }
  internal prop HasScrollbar bool { get -> flag(uint16(1)) }
  internal prop HasDirection bool { get -> flag(uint16(2)) }
  internal prop HasPaintBindings bool { get -> flag(uint16(4)) }
  internal prop HasLogical bool { get -> flag(uint16(8)) }
  internal prop HasDuplicates bool { get -> flag(uint16(16)) }
  internal prop HasShorthand bool { get -> flag(uint16(32)) }
  internal prop HasBackgroundColor bool { get -> fieldMask.Has(StyleField.BackgroundColor) || flag(uint16(64)) }
  /// Reports whether the background color of this list replaces a gradient from below it.
  internal prop HidesGradient bool { get -> HasBackgroundColor && !fieldMask.Has(StyleField.BackgroundGradient) }

  internal init() { }

  shared {
    internal func Single(field StyleField, a float32) StyleEntries {
      let e = StyleEntries()
      e.Add(StyleEntry{ Field: field, A: a })
      return e
    }
  }

  internal init(frozenBase StyleEntries) {
    Base = frozenBase
    fieldMask = frozenBase.fieldMask
    flags = frozenBase.flags
  }

  /// Gets the flag of a logical pair, such as PaddingStart and PaddingEnd.
  private func logicalBit(field StyleField) uint16 ->
    uint16(128 << ((int32(field) - int32(StyleField.MarginStart)) >> 1))

  /// Reports whether a field from first to last can have a value.
  @MethodImpl(MethodImplOptions.AggressiveInlining)
  internal func HasAny(first StyleField, last StyleField) bool {
    if first >= StyleField.MarginStart { return flag(logicalBit(first)) }
    let bits = (uint64(2) << (int32(last) - int32(first))) - uint64(1)
    let mask = int32(first) < 64 ? fieldMask.Low : fieldMask.High
    return ((mask >> (int32(first) & 63)) & bits) != uint64(0)
  }

  private func addBits(ref slot uint64, bits uint64) {
    if (slot & bits) != uint64(0) { flags = flags | uint16(16) }
    slot = slot | bits
  }

  internal func Add(value StyleEntry) {
    let ord = int32(value.Field)
    if value.Payload is PaintBinding { flags = flags | uint16(value.Field == StyleField.BackgroundColor ? 68 : 4) }
    else if ord < 64 { addBits(ref fieldMask.Low, uint64(1) << ord) }
    else if ord < 128 {
      addBits(ref fieldMask.High, uint64(1) << (ord - 64))
      if value.Field == StyleField.Direction { flags = flags | uint16(2) }
      else if value.Payload is Scrollbar { flags = flags | uint16(1) }
    } else if ord >= int32(StyleField.MarginStart) { flags = flags | uint16(8) | logicalBit(value.Field) }
    else {
      flags = flags | uint16(32)
      addBits(ref fieldMask.Low, shorthandBits(value.Field))
    }
    switch localCount {
      case 0 { s0 = value }
      case 1 { s1 = value }
      case 2 { s2 = value }
      case 3 { s3 = value }
      default {
        let slot = localCount - 4
        if spill == nil { spill = [8]StyleEntry }
        else if slot >= spill!!.Length {
          let next = [spill!!.Length * 2]StyleEntry
          Array.Copy(spill!!, next, spill!!.Length)
          spill = next
        }
        spill!![slot] = value
      }
    }
    localCount++
  }

  internal func AddStroke(v Stroke) {
    let cur = v.Paint.IsCurrentColor
    let c = cur ? Color.Transparent : v.Paint.Color
    let bits = int32(v.Cap) | (int32(v.Join) << 2) | (int32(v.VectorEffect) << 4) | (cur ? 32 : 0)
    Add(packLengthEntry(StyleField.ShapeStrokeWidth, Length.Px(v.Width)))
    Add(StyleEntry{ Field: StyleField.ShapeStrokeColor, A: c.R01, B: c.G01, C: c.B01, D: c.A01 })
    Add(float64StyleEntry(StyleField.MiterLimit, v.MiterLimit))
    Add(StyleEntry{ Field: StyleField.DashIntervals, Payload: v.InternalDashes })
    Add(float64StyleEntry(StyleField.DashOffset, v.DashOffset))
    Add(StyleEntry{ Field: StyleField.ShapeStrokeMeta, A: float32(bits), B: cur ? v.Paint.Color.A01 : 1.0F, C: 1.0F })
  }

  internal func AddRange(values StyleEntries) {
    if values.HidesGradient && fieldMask.Has(StyleField.BackgroundGradient) { RemoveField(StyleField.BackgroundGradient) }
    var c = values.Cursor()
    while c.MoveNext() { Add(c.Current) }
  }

  internal func Cursor() StyleEntryCursor {
    let bc = Base?.localCount ?? 0
    return StyleEntryCursor{ baseEntries: Base, entries: this, baseCount: bc, totalCount: bc + localCount }
  }

  internal func LocalAt(index int32) StyleEntry -> switch index {
    case 0: s0
    case 1: s1
    case 2: s2
    case 3: s3
    default: spill!![index - 4]
  }

  internal func At(index int32) StyleEntry {
    let bc = Base?.localCount ?? 0
    if index < 0 || index >= bc + localCount { throw ArgumentOutOfRangeException("index") }
    return index < bc ? Base!!.LocalAt(index) : LocalAt(index - bc)
  }

  private func keepIf(keep Func[StyleEntry, bool]) {
    let total = Count
    if total == 0 { return }
    let kept = List[StyleEntry](total)
    var c = Cursor()
    while c.MoveNext() { if keep(c.Current) { kept.Add(c.Current) } }
    if kept.Count == total { return }
    Base = nil
    localCount = 0
    fieldMask = StyleMask{}
    flags = uint16(0)
    for i in 0 ... kept.Count { Add(kept[i]) }
  }

  /// Removes a value that was set by its own name. A value from a shorthand stays.
  internal func RemoveField(field StyleField) {
    keepIf(e -> e.Field != field || e.Shorthand || e.Payload is PaintBinding)
  }
  /// Removes what a shorthand wrote to a range of fields. Parts that were set by their own name stay.
  internal func RemoveShorthand(first StyleField, last StyleField) {
    keepIf(e -> !e.Shorthand || e.Field < first || e.Field > last)
  }

  /// Moves the parts from first to last behind the values set after them.
  /// The last entry of a field wins, so a part beats its shorthand in any order.
  internal func PartsLast(first StyleField, last StyleField) {
    var c = Cursor()
    while c.MoveNext() {
      if isPart(c.Current, first, last) {
        moveToEnd(first, last)
        return
      }
    }
  }
  private func isPart(e StyleEntry, first StyleField, last StyleField) bool ->
    !e.Shorthand && e.Field >= first && e.Field <= last
  private func moveToEnd(first StyleField, last StyleField) {
    let moved = List[StyleEntry]()
    var c = Cursor()
    while c.MoveNext() { if isPart(c.Current, first, last) { moved.Add(c.Current) } }
    keepIf(e -> !isPart(e, first, last))
    for e in moved { Add(e) }
  }
  internal func RemovePaintBinding(field StyleField) {
    if HasPaintBindings { keepIf(e -> e.Field != field || !(e.Payload is PaintBinding)) }
  }
  internal func RemovePaintBindings() {
    if HasPaintBindings { keepIf(e -> !(e.Payload is PaintBinding)) }
  }
}

internal func isRelativeStyleLength(e StyleEntry) bool ->
  StyleFields.Kind(e.Field) == FieldKind.KLength && int32(e.B) >= int32(LengthUnit.Em)
internal func entryLength(e StyleEntry) Length -> Length{ Unit: LengthUnit(int32(e.B)), Value: e.A }
internal func packLengthEntry(f StyleField, v Length, shorthand bool = false) StyleEntry ->
  StyleEntry{ Field: f, A: v.Value, B: float32(int32(v.Unit)), Shorthand: shorthand }
internal func entryText(e StyleEntry) string? -> e.Payload as string?
internal func entryShadows(e StyleEntry) []?BoxShadow -> e.Payload as []?BoxShadow
internal func entryPath(e StyleEntry) VectorPath ->
  if let data = e.Payload as VectorPathData? { VectorPath{ payload: data } } else { VectorPath.Empty }

internal func float64StyleEntry(field StyleField, value float64) StyleEntry {
  let bits = BitConverter.DoubleToInt64Bits(value)
  return StyleEntry{
    Field: field,
    A: float32((bits >> 48) & 65535L), B: float32((bits >> 32) & 65535L),
    C: float32((bits >> 16) & 65535L), D: float32(bits & 65535L),
  }
}

internal func entryFloat64(e StyleEntry) float64 ->
  BitConverter.Int64BitsToDouble((int64(e.A) << 48) | (int64(e.B) << 32)
    | (int64(e.C) << 16) | int64(e.D))

internal func sameStyleEntry(l StyleEntry, r StyleEntry) bool {
  if let b = l.Payload as PaintBinding? { return b.Same(r.Payload as PaintBinding?) }
  if r.Payload is PaintBinding { return false }
  if l.Payload is LengthDeclaration || r.Payload is LengthDeclaration {
    return sameLength(entryLength(l), entryLength(r))
  }
  if l.Field == StyleField.DashIntervals {
    return sameDashIntervals(l.Payload as DashPattern?, r.Payload as DashPattern?)
  }
  if l.A != r.A || l.B != r.B || l.C != r.C || l.D != r.D { return false }
  if Object.ReferenceEquals(l.Payload, r.Payload) { return true }
  return (l.Payload as string?) == (r.Payload as string?)
    && sameGradient(l.Payload as Gradient?, r.Payload as Gradient?)
    && sameBoxShadows(entryShadows(l), entryShadows(r))
    && samePath(entryPath(l), entryPath(r))
    && (l.Payload as ImageSource?) == (r.Payload as ImageSource?)
    && (l.Payload as Shader?) == (r.Payload as Shader?)
    && sameScrollbar(l.Payload as Scrollbar?, r.Payload as Scrollbar?)
}

internal func samePath(left VectorPath, right VectorPath) bool ->
  left.payload == right.payload || left.payload?.Equals(right.payload) == true
