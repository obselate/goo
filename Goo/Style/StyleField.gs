package Goo

// Members stay in field-table order. Each ordinal is a StyleMask bit.
internal enum StyleField {
  Width; Height; MinWidth; MinHeight; MaxWidth; MaxHeight; AspectRatio;
  Padding; PaddingLeft; PaddingTop; PaddingRight; PaddingBottom;
  Margin; MarginLeft; MarginTop; MarginRight; MarginBottom;
  Gap; RowGap; ColumnGap;
  FlexDirection; FlexWrap; JustifyContent; AlignItems; AlignSelf; AlignContent;
  FlexGrow; FlexShrink; FlexBasis;
  Position; Left; Top; Right; Bottom;
  Display; OverflowX; OverflowY;
  BackgroundColor; BorderRadius; BorderTopLeftRadius; BorderTopRightRadius;
  BorderBottomLeftRadius; BorderBottomRightRadius;
  BorderLeftWidth; BorderTopWidth; BorderRightWidth; BorderBottomWidth;
  BorderLeftColor; BorderTopColor; BorderRightColor; BorderBottomColor;
  Opacity;
  BoxShadows;
  Color; FontFamily; FontSize; FontStyle; FontWeight; LetterSpacing; LineHeight; TextAlign;
  BackgroundGradient;
  Cursor;
  ZIndex;
  TextWrap; TextTrimming; TextTransform;
  OutlineWidth; OutlineColor; OutlineOffset;
  Visibility;
  TextDecoration;
  TransformTranslateX; TransformTranslateY; TransformRotate; TransformScale;
  TransformOriginX; TransformOriginY;
  TextShadows;
  ShapeStrokeWidth; ShapeStrokeColor;
  TextMaxLines;
  TextStrokeWidth; TextStrokeColor;
  Direction;
  MarginStart; MarginEnd;
  PaddingStart; PaddingEnd;
  Start; End;
  BorderStartWidth; BorderEndWidth;
  BorderStartColor; BorderEndColor;
  BackgroundImageFit;
  ClipPath; ClipPathFit;
  BorderStyle; BlendMode;
  TransformScaleX; TransformScaleY; TransformSkewX; TransformSkewY;
  BackgroundImageSource;
  ClipPathFillRule;
  ShaderEffect;
  ScrollbarVisibilityX; ScrollbarVisibilityY; ScrollbarX; ScrollbarY; Language;
  BackdropBlur;
  ShapeCornerRadius; StrokeStart; StrokeEnd; MiterLimit;
  DashOffset; DashIntervals; SelectionColor; CaretColor;
  ShapeFillColor; ShapeFillGradient
}

internal data struct StyleMask {
  internal var Low uint64
  internal var High uint64
}

private func styleMaskOrdinal(field StyleField) int32 {
  let ordinal = int32(field)
  let styleMaskCapacity int32 = 128
  if ordinal < 0 || ordinal >= styleMaskCapacity {
    throw ArgumentOutOfRangeException("field")
  }
  return ordinal
}

internal func styleMaskWith(mask StyleMask, field StyleField) StyleMask {
  let ordinal = styleMaskOrdinal(field)
  if ordinal < 64 {
    return StyleMask{ Low: mask.Low | (uint64(1) << ordinal), High: mask.High }
  }
  return StyleMask{ Low: mask.Low, High: mask.High | (uint64(1) << (ordinal - 64)) }
}

internal func styleMaskWithout(mask StyleMask, field StyleField) StyleMask {
  let ordinal = styleMaskOrdinal(field)
  if ordinal < 64 {
    return StyleMask{ Low: mask.Low & ~(uint64(1) << ordinal), High: mask.High }
  }
  return StyleMask{ Low: mask.Low, High: mask.High & ~(uint64(1) << (ordinal - 64)) }
}

internal func styleMaskHas(mask StyleMask, field StyleField) bool {
  let ordinal = styleMaskOrdinal(field)
  return if ordinal < 64 { (mask.Low & (uint64(1) << ordinal)) != uint64(0) } else { (mask.High & (uint64(1) << (ordinal - 64))) != uint64(0) }
}

internal func styleMaskUnion(left StyleMask, right StyleMask) StyleMask -> StyleMask { Low: left.Low | right.Low, High: left.High | right.High }

internal func styleMaskExcept(left StyleMask, right StyleMask) StyleMask -> StyleMask { Low: left.Low & ~right.Low, High: left.High & ~right.High }

internal func styleMaskEmpty(mask StyleMask) bool -> mask.Low == uint64(0) && mask.High == uint64(0)

internal data struct StyleEntry {
  internal var Field StyleField
  internal var A float32
  internal var B float32
  internal var C float32
  internal var D float32
  internal var Payload object?
}

internal class StyleEntryBlock {
  private var first StyleEntry
  private var second StyleEntry
  private var third StyleEntry
  private var fourth StyleEntry
  internal var Next StyleEntryBlock?

  internal func Add(index int32, value StyleEntry) {
    switch index {
      case 0 { first = value }
      case 1 { second = value }
      case 2 { third = value }
      case 3 { fourth = value }
      default { throw ArgumentOutOfRangeException("index") }
    }
  }

  internal func At(index int32) StyleEntry -> switch index {
    case 0: first
    case 1: second
    case 2: third
    case 3: fourth
    default: throw ArgumentOutOfRangeException("index")
  }
}

internal data struct StyleEntryCursor {
  internal var Entries StyleEntries
  internal var Block StyleEntryBlock?
  internal var Count int32
  private var index int32
  internal var Current StyleEntry

  internal prop Index int32{ get -> index - 1 }
  internal func MoveNext() bool {
    if index >= Count { return false }
    if index < 4 {
      Current = Entries.At(index)
    } else {
      if index > 4 && index % 4 == 0 { Block = Block?.Next }
      guard let block = Block else { throw InvalidOperationException("missing style spill") }
      Current = block.At(index % 4)
    }
    index++
    return true
  }
}

internal class StyleEntries {
  private var first StyleEntry
  private var second StyleEntry
  private var third StyleEntry
  private var fourth StyleEntry
  private var spillLast StyleEntryBlock?
  private var fieldMask StyleMask
  private var count int32
  private var flags uint8

  internal prop Count int32{ get -> count }
  internal prop FieldMask StyleMask { get -> fieldMask }
  internal prop HasScrollbar bool { get -> (flags & uint8(1)) != uint8(0) }
  internal prop HasDirection bool { get -> (flags & uint8(2)) != uint8(0) }
  internal prop HasPaintBindings bool { get -> (flags & uint8(4)) != uint8(0) }
  internal prop HasLogical bool { get -> (flags & uint8(8)) != uint8(0) }
  internal prop HasDuplicates bool { get -> (flags & uint8(16)) != uint8(0) }
  internal func MarkScrollbar() { flags = flags | uint8(1) }

  internal func Add(value StyleEntry) {
    let index = count
    let ord = int32(value.Field)
    if value.Field == StyleField.Direction { flags = flags | uint8(2) }
    if value.Payload is PaintBinding {
      flags = flags | uint8(4)
    } else if ord >= int32(StyleField.MarginStart) && ord <= int32(StyleField.BorderEndColor) {
      flags = flags | uint8(8)
    } else if value.Field == StyleField.Margin {
      let bits = (uint64(15) << int32(StyleField.MarginLeft))
      if (fieldMask.Low & bits) != uint64(0) { flags = flags | uint8(16) }
      fieldMask.Low = fieldMask.Low | bits
    } else if value.Field == StyleField.Padding {
      let bits = (uint64(15) << int32(StyleField.PaddingLeft))
      if (fieldMask.Low & bits) != uint64(0) { flags = flags | uint8(16) }
      fieldMask.Low = fieldMask.Low | bits
    } else if ord < 64 {
      let bit = uint64(1) << ord
      if (fieldMask.Low & bit) != uint64(0) { flags = flags | uint8(16) }
      else { fieldMask.Low = fieldMask.Low | bit }
    } else {
      let bit = uint64(1) << (ord - 64)
      if (fieldMask.High & bit) != uint64(0) { flags = flags | uint8(16) }
      else { fieldMask.High = fieldMask.High | bit }
    }
    switch index {
      case 0 { first = value }
      case 1 { second = value }
      case 2 { third = value }
      case 3 { fourth = value }
      default {
        let slot = (index - 4) % 4
        if slot == 0 {
          let block = StyleEntryBlock{}
          if spillLast == nil {
            block.Next = block
          } else {
            block.Next = spillLast!!.Next
            spillLast!!.Next = block
          }
          spillLast = block
        }
        guard let block = spillLast else { throw InvalidOperationException("missing style spill") }
        block.Add(slot, value)
      }
    }
    count++
  }

  internal func AddRange(values StyleEntries) {
    if values.HasScrollbar { MarkScrollbar() }
    var cursor = values.Cursor()
    while cursor.MoveNext() { Add(cursor.Current) }
  }

  internal func Cursor() StyleEntryCursor -> StyleEntryCursor{
    Entries: this, Block: spillLast?.Next, Count: Count,
  }

  internal func At(index int32) StyleEntry {
    if index < 0 || index >= Count { throw ArgumentOutOfRangeException("index") }
    switch index {
      case 0 { return first }
      case 1 { return second }
      case 2 { return third }
      case 3 { return fourth }
      default {
        var blockIndex = (index - 4) / 4
        guard let tail = spillLast else { throw InvalidOperationException("missing style spill") }
        var block = tail.Next
        while blockIndex > 0 {
          guard let current = block else { throw InvalidOperationException("missing style spill") }
          block = current.Next
          blockIndex--
        }
        guard let current = block else { throw InvalidOperationException("missing style spill") }
        return current.At((index - 4) % 4)
      }
    }
  }
}

internal func entryText(entry StyleEntry) string ? -> entry.Payload as string?

internal func entryGradient(entry StyleEntry) Gradient ? -> switch entry.Payload {
  case value is Gradient: value
  case _: nil
}

internal func entryShadows(entry StyleEntry) BoxShadowStack ? -> switch entry.Payload {
  case value is BoxShadowStack: value
  case _: nil
}

internal func entryPath(entry StyleEntry) VectorPath -> switch entry.Payload {
  case value is VectorPathData: VectorPath { payload: value }
  case _: VectorPath.Empty
}

internal func entryImageSource(entry StyleEntry) ImageSourceProvider ? -> entry.Payload as ImageSourceProvider?

internal func entryShaderEffect(entry StyleEntry) ShaderEffect ? -> entry.Payload as ShaderEffect?

internal func entryScrollbar(entry StyleEntry) Scrollbar ? -> entry.Payload as Scrollbar?

internal func entryDashes(entry StyleEntry) DashPattern? -> entry.Payload as DashPattern?

internal func float64StyleEntry(field StyleField, value float64) StyleEntry {
  let bits = BitConverter.DoubleToInt64Bits(value)
  return StyleEntry{Field: field,
    A: float32((bits >> 48) & 65535L), B: float32((bits >> 32) & 65535L),
    C: float32((bits >> 16) & 65535L), D: float32(bits & 65535L)}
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
    return left.Payload is LengthDeclaration && right.Payload is LengthDeclaration
      && sameLength((left.Payload as LengthDeclaration)!!.Value, (right.Payload as LengthDeclaration)!!.Value)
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
