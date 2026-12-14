package Goo

import System
import System.Collections.Generic

internal sealed class StyleInteractionData {
  internal var HoverStyle Style?
  internal var ActiveStyle Style?
  internal var FocusStyle Style?
  internal var DisabledStyle Style?
  internal var Animated AnimatedStyle?
  internal var TransitionMs float32
  internal var TransitionDelayMs float32
  internal var TransitionEasing Easing
  internal var TransitionSelection StyleMask = allTransitionSelection()
  internal var LayoutTransition LayoutTransition?
  internal var HasHoverStyle bool
  internal var HasActiveStyle bool
  internal var HasFocusStyle bool
  internal var HasDisabledStyle bool
  internal var HasTransitionMs bool
  internal var HasTransitionDelayMs bool
  internal var HasTransitionEasing bool
  internal var HasTransitionSelection bool
  internal var HasLayoutTransition bool
  internal var HasOwnAnimated bool

  internal func Clone(frozenSource bool) StyleInteractionData {
    let copy = StyleInteractionData()
    copy.HoverStyle = cloneStateStyle(HoverStyle, frozenSource)
    copy.ActiveStyle = cloneStateStyle(ActiveStyle, frozenSource)
    copy.FocusStyle = cloneStateStyle(FocusStyle, frozenSource)
    copy.DisabledStyle = cloneStateStyle(DisabledStyle, frozenSource)
    copy.Animated = Animated
    copy.TransitionMs = TransitionMs
    copy.TransitionDelayMs = TransitionDelayMs
    copy.TransitionEasing = TransitionEasing
    copy.TransitionSelection = TransitionSelection
    copy.LayoutTransition = LayoutTransition
    copy.HasHoverStyle = HasHoverStyle
    copy.HasActiveStyle = HasActiveStyle
    copy.HasFocusStyle = HasFocusStyle
    copy.HasDisabledStyle = HasDisabledStyle
    copy.HasTransitionMs = HasTransitionMs
    copy.HasTransitionDelayMs = HasTransitionDelayMs
    copy.HasTransitionEasing = HasTransitionEasing
    copy.HasTransitionSelection = HasTransitionSelection
    copy.HasLayoutTransition = HasLayoutTransition
    copy.HasOwnAnimated = HasOwnAnimated
    return copy
  }

  internal func OverlayFrom(source StyleInteractionData) {
    if source.HasHoverStyle {
      HoverStyle = if let incoming = source.HoverStyle { mergeStateStyle(HoverStyle, incoming) } else { nil }
      HasHoverStyle = true
    } else if let hover = source.HoverStyle {
      HoverStyle = mergeStateStyle(HoverStyle, hover)
    }
    if source.HasActiveStyle {
      ActiveStyle = if let incoming = source.ActiveStyle { mergeStateStyle(ActiveStyle, incoming) } else { nil }
      HasActiveStyle = true
    } else if let active = source.ActiveStyle {
      ActiveStyle = mergeStateStyle(ActiveStyle, active)
    }
    if source.HasFocusStyle {
      FocusStyle = if let incoming = source.FocusStyle { mergeStateStyle(FocusStyle, incoming) } else { nil }
      HasFocusStyle = true
    } else if let focus = source.FocusStyle {
      FocusStyle = mergeStateStyle(FocusStyle, focus)
    }
    if source.HasDisabledStyle {
      DisabledStyle = if let incoming = source.DisabledStyle { mergeStateStyle(DisabledStyle, incoming) } else { nil }
      HasDisabledStyle = true
    } else if let disabled = source.DisabledStyle {
      DisabledStyle = mergeStateStyle(DisabledStyle, disabled)
    }
    if source.HasOwnAnimated {
      Animated = source.Animated
      HasOwnAnimated = source.Animated != nil
    } else if let anim = source.Animated {
      Animated = anim
    }
    if source.HasTransitionMs {
      TransitionMs = source.TransitionMs
      HasTransitionMs = true
    }
    if source.HasTransitionDelayMs {
      TransitionDelayMs = source.TransitionDelayMs
      HasTransitionDelayMs = true
    }
    if source.HasTransitionEasing {
      TransitionEasing = source.TransitionEasing
      HasTransitionEasing = true
    }
    if source.HasTransitionSelection {
      TransitionSelection = source.TransitionSelection
      HasTransitionSelection = true
    }
    if source.HasLayoutTransition {
      LayoutTransition = source.LayoutTransition
      HasLayoutTransition = true
    }
  }
}

private func cloneStateStyle(style Style?, frozenSource bool) Style? {
  guard let s = style else { return nil }
  return frozenSource || s.IsStyleFrozen ? s : Style(s)
}

internal struct StyleStorage {
  internal var ownEntries StyleEntries?
  internal var baseEntries StyleEntries?
  internal var composedEntries StyleEntries?
  internal var basedOn Style?
  internal var ownInteraction StyleInteractionData?
  internal var baseInteraction StyleInteractionData?
  internal var composedInteraction StyleInteractionData?
  internal var frozenOwner Type?
  internal var ownSharedEntries bool

  internal prop IsStyleFrozen bool { get -> frozenOwner != nil }
  internal prop BasedOn Style? { get -> basedOn }

  internal prop StyleInteraction StyleInteractionData? {
    get {
      if baseInteraction == nil { return ownInteraction }
      if ownInteraction == nil { return baseInteraction }
      if let cached = composedInteraction { return cached }
      let merged = baseInteraction!!.Clone(true)
      merged.OverlayFrom(ownInteraction!!)
      composedInteraction = merged
      return merged
    }
  }

  internal func Entries() StyleEntries? {
    if baseEntries == nil { return ownEntries }
    if ownEntries == nil { return baseEntries }
    if let cached = composedEntries { return cached }
    let baseList = baseEntries!!
    let merged = if baseList.Base == nil { StyleEntries(baseList) } else {
      let flat = StyleEntries()
      flat.AddRange(baseList)
      flat
    }
    merged.AddRange(ownEntries!!)
    composedEntries = merged
    return merged
  }

  internal func EnsureOwnInteraction() StyleInteractionData {
    composedInteraction = nil
    if let existing = ownInteraction { return existing }
    let created = StyleInteractionData()
    ownInteraction = created
    return created
  }

  internal func FreezeStyle(owner Type, depth int32 = 0) {
    if frozenOwner != nil { return }
    frozenOwner = owner
    if let inter = StyleInteraction {
      inter.HoverStyle?.FreezeStyle(owner, depth)
      inter.ActiveStyle?.FreezeStyle(owner, depth)
      inter.FocusStyle?.FreezeStyle(owner, depth)
      inter.DisabledStyle?.FreezeStyle(owner, depth)
      inter.Animated?.Freeze(owner)
    }
    if let entries = Entries() {
      if !entries.HasScrollbar { return }
      var cursor = entries.Cursor()
      while cursor.MoveNext() {
        if cursor.Current.Payload is Scrollbar scrollbar { scrollbar.Freeze(owner, depth) }
      }
    }
  }

  internal func CheckMutable() {
    if let owner = frozenOwner {
      throw InvalidOperationException(owner.Name + " modified after it was returned to Goo")
    }
  }

  internal func InitSharedEntries(sharedBase StyleEntries) {
    ownEntries = sharedBase
    ownSharedEntries = true
    composedEntries = nil
  }

  internal func EnsureOwnEntries() StyleEntries {
    composedEntries = nil
    if let current = ownEntries {
      if !ownSharedEntries { return current }
      let next = if current.Base == nil { StyleEntries(current) } else {
        let flat = StyleEntries()
        flat.AddRange(current)
        flat
      }
      ownEntries = next
      ownSharedEntries = false
      return next
    }
    let next = StyleEntries()
    ownEntries = next
    return next
  }

  internal func AddEntry(value StyleEntry) { EnsureOwnEntries().Add(value) }

  internal func RemoveField(field StyleField) {
    if ownEntries == nil { return }
    EnsureOwnEntries().RemoveField(field)
  }

  internal func SetBasedOn(style Style?) {
    CheckMutable()
    basedOn = style
    composedEntries = nil
    composedInteraction = nil
    guard let src = style else {
      baseEntries = nil
      baseInteraction = nil
      return
    }
    if let source = src.Entries() {
      if src.IsStyleFrozen {
        baseEntries = source
      } else {
        let snap = StyleEntries()
        snap.AddRange(source)
        baseEntries = snap
      }
    } else {
      baseEntries = nil
    }
    baseInteraction = if let inter = src.StyleInteraction { inter.Clone(src.IsStyleFrozen) } else { nil }
  }

  internal func AppendEntriesFrom(src Style) {
    CheckMutable()
    if let source = src.Entries() {
      EnsureOwnEntries().AddRange(source)
    }
    if let inter = src.StyleInteraction {
      EnsureOwnInteraction().OverlayFrom(inter)
    }
  }

  internal func TryGetLastEntry(field StyleField, out entry StyleEntry) bool {
    if let own = ownEntries && tryGetLastFromList(own, field, out entry) { return true }
    if let baseList = baseEntries && tryGetLastFromList(baseList, field, out entry) { return true }
    entry = StyleEntry{}
    return false
  }

  internal func GetLength(field StyleField) Length? {
    if TryGetLastEntry(field, out var entry) && !(entry.Payload is PaintBinding) {
      return entryLength(entry)
    }
    return nil
  }

  internal func GetColor(field StyleField) Color? {
    if TryGetLastEntry(field, out var entry) && !(entry.Payload is PaintBinding) {
      if entry.A < 0.0F { return nil }
      return Color.FromNormalized(entry.A, entry.B, entry.C, entry.D)
    }
    return nil
  }

  internal func GetScalar(field StyleField) float64? {
    if TryGetLastEntry(field, out var entry) && !(entry.Payload is PaintBinding) {
      return float64(entry.A)
    }
    return nil
  }

  internal func GetFloat64(field StyleField) float64? {
    if TryGetLastEntry(field, out var entry) && !(entry.Payload is PaintBinding) {
      return entryFloat64(entry)
    }
    return nil
  }

  internal func GetInt32(field StyleField) int32? {
    if TryGetLastEntry(field, out var entry) && !(entry.Payload is PaintBinding) {
      return (int32(entry.A) << 16) | (int32(entry.B) & int32(65535))
    }
    return nil
  }

  internal func GetEnumOrdinal(field StyleField) int32? {
    if TryGetLastEntry(field, out var entry) && !(entry.Payload is PaintBinding) {
      return int32(entry.A)
    }
    return nil
  }

  internal func GetText(field StyleField) string? {
    if TryGetLastEntry(field, out var entry) { return entryText(entry) }
    return nil
  }

  internal func GetGradient(field StyleField) Gradient? {
    if TryGetLastEntry(field, out var entry) { return entryGradient(entry) }
    return nil
  }

  internal func GetImageSource(field StyleField) ImageSourceProvider? {
    if TryGetLastEntry(field, out var entry) { return entryImageSource(entry) }
    return nil
  }

  internal func GetShader(field StyleField) Shader? {
    if TryGetLastEntry(field, out var entry) { return entryShader(entry) }
    return nil
  }

  internal func GetScrollbar(field StyleField) Scrollbar? {
    if TryGetLastEntry(field, out var entry) { return entryScrollbar(entry) }
    return nil
  }

  internal func GetPath(field StyleField) VectorPath? {
    if TryGetLastEntry(field, out var entry) { return entryPath(entry) }
    return nil
  }

  internal func GetEdges(shorthand StyleField, top StyleField, right StyleField, bottom StyleField, left StyleField) Edges? {
    let sh = shorthand != StyleField.Width ? GetLength(shorthand) : nil
    let t = GetLength(top)
    let r = GetLength(right)
    let b = GetLength(bottom)
    let l = GetLength(left)
    if sh == nil && t == nil && r == nil && b == nil && l == nil { return nil }
    if let all = sh && t == nil && r == nil && b == nil && l == nil { return Edges(all) }
    return Edges.Only(t ?? sh, r ?? sh, b ?? sh, l ?? sh)
  }

  internal func GetBorderColors() Edges[Color]? {
    let t = GetColor(StyleField.BorderTopColor)
    let r = GetColor(StyleField.BorderRightColor)
    let b = GetColor(StyleField.BorderBottomColor)
    let l = GetColor(StyleField.BorderLeftColor)
    if t == nil && r == nil && b == nil && l == nil { return nil }
    var res = Edges[Color]{}
    if let v = t { res = res.WithTop(v) }
    if let v = r { res = res.WithRight(v) }
    if let v = b { res = res.WithBottom(v) }
    if let v = l { res = res.WithLeft(v) }
    return res
  }

  internal func GetTransform() Transform? {
    let tx = GetLength(StyleField.TransformTranslateX)
    let ty = GetLength(StyleField.TransformTranslateY)
    let rot = GetScalar(StyleField.TransformRotate)
    let sc = GetScalar(StyleField.TransformScale)
    let sx = GetScalar(StyleField.TransformScaleX)
    let sy = GetScalar(StyleField.TransformScaleY)
    let kx = GetScalar(StyleField.TransformSkewX)
    let ky = GetScalar(StyleField.TransformSkewY)
    if tx == nil && ty == nil && rot == nil && sc == nil && sx == nil && sy == nil && kx == nil && ky == nil {
      return nil
    }
    return Transform(tx ?? default(Length), ty ?? default(Length), rot ?? 0.0,
      sc ?? 1.0, sx ?? 1.0, sy ?? 1.0, kx ?? 0.0, ky ?? 0.0)
  }

  internal func GetBoxShadows() IReadOnlyList[BoxShadow]? {
    if TryGetLastEntry(StyleField.BoxShadows, out var entry) {
      if let arr = entryShadows(entry) { return Array.AsReadOnly(arr) }
    }
    return nil
  }

  internal func GetTextShadows() IReadOnlyList[TextShadow]? {
    if TryGetLastEntry(StyleField.TextShadows, out var entry) {
      if let arr = entryShadows(entry) {
        let items = [arr.Length]TextShadow
        for i in 0 ... arr.Length { items[i] = textShadowAt(arr, i) }
        return Array.AsReadOnly(items)
      }
    }
    return nil
  }

  internal func GetShapeFill() Paint? {
    let hasColor = TryGetLastEntry(StyleField.ShapeFillColor, out var colorEntry) && !(colorEntry.Payload is PaintBinding)
    let hasGrad = TryGetLastEntry(StyleField.ShapeFillGradient, out var gradEntry)
    if !hasColor && !hasGrad { return nil }
    if hasGrad {
      if gradEntry.A > 0.5F {
        return Paint.CurrentColor.WithOpacity(float64(gradEntry.B))
      }
      if let grad = entryGradient(gradEntry) { return Paint(grad) }
    }
    if hasColor { return Paint(Color.FromNormalized(colorEntry.A, colorEntry.B, colorEntry.C, colorEntry.D)) }
    return nil
  }

  internal func GetShapeStroke() Stroke? {
    let hasWidth = TryGetLastEntry(StyleField.ShapeStrokeWidth, out var widthEntry)
    let hasColor = TryGetLastEntry(StyleField.ShapeStrokeColor, out var colorEntry) && !(colorEntry.Payload is PaintBinding)
    let hasMeta = TryGetLastEntry(StyleField.ShapeStrokeMeta, out var metaEntry)
    if !hasWidth && !hasColor && !hasMeta { return nil }
    let width = hasWidth ? float64(entryLength(widthEntry).Value) : 0.0
    let bits = hasMeta ? int32(metaEntry.A) : 0
    let cap = StrokeCap(bits & 3)
    let join = StrokeJoin((bits >> 2) & 3)
    let effect = VectorEffect((bits >> 4) & 1)
    let isCurrent = (bits & 32) != 0
    let paint = if isCurrent {
      Paint.CurrentColor.WithOpacity(hasMeta ? float64(metaEntry.B) : 1.0)
    } else if hasColor {
      Paint(Color.FromNormalized(colorEntry.A, colorEntry.B, colorEntry.C, colorEntry.D))
    } else {
      Paint(Color.Transparent)
    }
    let miter = GetFloat64(StyleField.MiterLimit) ?? 4.0
    let dashes = if TryGetLastEntry(StyleField.DashIntervals, out var dEntry) { entryDashes(dEntry) } else { nil }
    let offset = GetFloat64(StyleField.DashOffset) ?? (dashes?.Offset ?? 0.0)
    return Stroke(paint, width, cap, join, miter, effect, dashes?.Intervals, offset)
  }

  internal func Push(f StyleField, a float32, b float32, c float32, d float32) {
    AddEntry(StyleEntry{ Field: f, A: a, B: b, C: c, D: d })
  }

  internal func PushLength(f StyleField, v Length) { AddEntry(packLengthEntry(f, v)) }
  internal func PushColor(f StyleField, v Color) { Push(f, v.R01, v.G01, v.B01, v.A01) }
  internal func PushScalar(f StyleField, v float64) {
    let packed = float32(v)
    if Single.IsNaN(packed) || Single.IsInfinity(packed) { throw ArgumentOutOfRangeException(f.ToString()) }
    Push(f, packed, 0.0F, 0.0F, 0.0F)
  }
  internal func PushEnumOrdinal(f StyleField, ordinal int32) { Push(f, float32(ordinal), 0.0F, 0.0F, 0.0F) }
  internal func PushInt32(f StyleField, value int32) { Push(f, float32(value >> 16), float32(value & int32(65535)), 0.0F, 0.0F) }
  internal func PushFloat64(f StyleField, v float64) { AddEntry(float64StyleEntry(f, v)) }

  internal func SetLength(f StyleField, v Length?, name string, neg bool, pct bool, auto bool) {
    CheckMutable()
    if let actual = v {
      PushCheckedLength(f, actual, name, neg, pct, auto)
    } else {
      RemoveField(f)
    }
  }

  internal func SetEnum(f StyleField, ordinal int32?, max int32, name string) {
    CheckMutable()
    if let actual = ordinal {
      if actual < 0 || actual > max { throw ArgumentOutOfRangeException(name) }
      PushEnumOrdinal(f, actual)
    } else {
      RemoveField(f)
    }
  }

  internal func SetColor(f StyleField, v Color?) {
    CheckMutable()
    if let actual = v { PushColor(f, actual) } else { RemoveField(f) }
  }

  internal func SetNonNegScalar(f StyleField, v float64?, name string) {
    CheckMutable()
    if let actual = v { PushScalar(f, checkedStyleNonNegative(actual, name)) } else { RemoveField(f) }
  }

  internal func SetInt32(f StyleField, value int32?) {
    CheckMutable()
    if let actual = value { PushInt32(f, actual) } else { RemoveField(f) }
  }

  internal func SetEdges(value Edges?, padding bool) {
    CheckMutable()
    if let actual = value {
      let name = padding ? "Padding" : "Margin"
      let allowNegative = !padding
      let allowAuto = false
      if actual.Uniform {
        PushCheckedLength(padding ? StyleField.Padding : StyleField.Margin, actual.UniformValue, name, allowNegative, true, allowAuto)
      } else {
        if actual.HasTop { PushCheckedLength(padding ? StyleField.PaddingTop : StyleField.MarginTop, actual.Top, name + ".Top", allowNegative, true, allowAuto) }
        if actual.HasRight { PushCheckedLength(padding ? StyleField.PaddingRight : StyleField.MarginRight, actual.Right, name + ".Right", allowNegative, true, allowAuto) }
        if actual.HasBottom { PushCheckedLength(padding ? StyleField.PaddingBottom : StyleField.MarginBottom, actual.Bottom, name + ".Bottom", allowNegative, true, allowAuto) }
        if actual.HasLeft { PushCheckedLength(padding ? StyleField.PaddingLeft : StyleField.MarginLeft, actual.Left, name + ".Left", allowNegative, true, allowAuto) }
      }
    } else {
      RemoveField(padding ? StyleField.Padding : StyleField.Margin)
      RemoveField(padding ? StyleField.PaddingTop : StyleField.MarginTop)
      RemoveField(padding ? StyleField.PaddingRight : StyleField.MarginRight)
      RemoveField(padding ? StyleField.PaddingBottom : StyleField.MarginBottom)
      RemoveField(padding ? StyleField.PaddingLeft : StyleField.MarginLeft)
    }
  }

  internal func SetInset(value Edges?) {
    CheckMutable()
    if let actual = value {
      if actual.Uniform || actual.HasTop { PushCheckedLength(StyleField.Top, actual.Top, "Inset.Top", true, true, false) }
      if actual.Uniform || actual.HasRight { PushCheckedLength(StyleField.Right, actual.Right, "Inset.Right", true, true, false) }
      if actual.Uniform || actual.HasBottom { PushCheckedLength(StyleField.Bottom, actual.Bottom, "Inset.Bottom", true, true, false) }
      if actual.Uniform || actual.HasLeft { PushCheckedLength(StyleField.Left, actual.Left, "Inset.Left", true, true, false) }
    } else {
      RemoveField(StyleField.Top)
      RemoveField(StyleField.Right)
      RemoveField(StyleField.Bottom)
      RemoveField(StyleField.Left)
    }
  }

  internal func SetOverflowFade(value Edges?) {
    CheckMutable()
    if let actual = value {
      if actual.Uniform {
        PushCheckedLength(StyleField.OverflowFadeLeft, actual.UniformValue, "OverflowFade", false, true, false)
        PushCheckedLength(StyleField.OverflowFadeTop, actual.UniformValue, "OverflowFade", false, true, false)
        PushCheckedLength(StyleField.OverflowFadeRight, actual.UniformValue, "OverflowFade", false, true, false)
        PushCheckedLength(StyleField.OverflowFadeBottom, actual.UniformValue, "OverflowFade", false, true, false)
      } else {
        if actual.HasTop { PushCheckedLength(StyleField.OverflowFadeTop, actual.Top, "OverflowFade.Top", false, true, false) }
        if actual.HasRight { PushCheckedLength(StyleField.OverflowFadeRight, actual.Right, "OverflowFade.Right", false, true, false) }
        if actual.HasBottom { PushCheckedLength(StyleField.OverflowFadeBottom, actual.Bottom, "OverflowFade.Bottom", false, true, false) }
        if actual.HasLeft { PushCheckedLength(StyleField.OverflowFadeLeft, actual.Left, "OverflowFade.Left", false, true, false) }
      }
    } else {
      RemoveField(StyleField.OverflowFadeTop)
      RemoveField(StyleField.OverflowFadeRight)
      RemoveField(StyleField.OverflowFadeBottom)
      RemoveField(StyleField.OverflowFadeLeft)
    }
  }

  internal func SetBorderWidths(value Edges?) {
    CheckMutable()
    if let actual = value {
      if actual.Uniform {
        PushCheckedLength(StyleField.BorderLeftWidth, actual.UniformValue, "BorderWidth", false, false, false)
        PushCheckedLength(StyleField.BorderTopWidth, actual.UniformValue, "BorderWidth", false, false, false)
        PushCheckedLength(StyleField.BorderRightWidth, actual.UniformValue, "BorderWidth", false, false, false)
        PushCheckedLength(StyleField.BorderBottomWidth, actual.UniformValue, "BorderWidth", false, false, false)
      } else {
        if actual.HasTop { PushCheckedLength(StyleField.BorderTopWidth, actual.Top, "BorderWidth.Top", false, false, false) }
        if actual.HasRight { PushCheckedLength(StyleField.BorderRightWidth, actual.Right, "BorderWidth.Right", false, false, false) }
        if actual.HasBottom { PushCheckedLength(StyleField.BorderBottomWidth, actual.Bottom, "BorderWidth.Bottom", false, false, false) }
        if actual.HasLeft { PushCheckedLength(StyleField.BorderLeftWidth, actual.Left, "BorderWidth.Left", false, false, false) }
      }
    } else {
      RemoveField(StyleField.BorderLeftWidth)
      RemoveField(StyleField.BorderTopWidth)
      RemoveField(StyleField.BorderRightWidth)
      RemoveField(StyleField.BorderBottomWidth)
    }
  }

  internal func SetBorderColors(value Edges[Color]?) {
    CheckMutable()
    if let actual = value {
      if actual.Uniform {
        PushColor(StyleField.BorderLeftColor, actual.UniformValue)
        PushColor(StyleField.BorderTopColor, actual.UniformValue)
        PushColor(StyleField.BorderRightColor, actual.UniformValue)
        PushColor(StyleField.BorderBottomColor, actual.UniformValue)
      } else {
        if actual.HasTop { PushColor(StyleField.BorderTopColor, actual.Top) }
        if actual.HasRight { PushColor(StyleField.BorderRightColor, actual.Right) }
        if actual.HasBottom { PushColor(StyleField.BorderBottomColor, actual.Bottom) }
        if actual.HasLeft { PushColor(StyleField.BorderLeftColor, actual.Left) }
      }
    } else {
      RemoveField(StyleField.BorderLeftColor)
      RemoveField(StyleField.BorderTopColor)
      RemoveField(StyleField.BorderRightColor)
      RemoveField(StyleField.BorderBottomColor)
    }
  }

  internal func SetTransform(value Transform?) {
    CheckMutable()
    if let actual = value {
      PushLength(StyleField.TransformTranslateX, actual.TranslateX)
      PushLength(StyleField.TransformTranslateY, actual.TranslateY)
      PushScalar(StyleField.TransformRotate, actual.Rotate)
      PushScalar(StyleField.TransformScale, actual.Scale)
      PushScalar(StyleField.TransformScaleX, actual.ScaleX)
      PushScalar(StyleField.TransformScaleY, actual.ScaleY)
      PushScalar(StyleField.TransformSkewX, actual.SkewX)
      PushScalar(StyleField.TransformSkewY, actual.SkewY)
    } else {
      RemoveField(StyleField.TransformTranslateX)
      RemoveField(StyleField.TransformTranslateY)
      RemoveField(StyleField.TransformRotate)
      RemoveField(StyleField.TransformScale)
      RemoveField(StyleField.TransformScaleX)
      RemoveField(StyleField.TransformScaleY)
      RemoveField(StyleField.TransformSkewX)
      RemoveField(StyleField.TransformSkewY)
    }
  }

  internal func SetShapeFill(value Paint?) {
    CheckMutable()
    if let actual = value {
      let isCurrent = actual.IsCurrentColor
      let fill = if isCurrent { Color.Transparent } else { actual.Color }
      PushColor(StyleField.ShapeFillColor, fill)
      AddEntry(StyleEntry{
        Field: StyleField.ShapeFillGradient,
        A: isCurrent ? 1.0F : 0.0F,
        B: isCurrent ? actual.Color.A01 : 0.0F,
        Payload: actual.Gradient,
      })
    } else {
      PushColor(StyleField.ShapeFillColor, Color.Transparent)
      AddEntry(StyleEntry{ Field: StyleField.ShapeFillGradient, A: 0.0F, B: 0.0F, Payload: nil })
    }
  }

  internal func SetShapeStroke(value Stroke?) {
    CheckMutable()
    if let stroke = value {
      let isCurrent = stroke.Paint.IsCurrentColor
      let hasGrad = stroke.Paint.Gradient != nil
      let strokeColor = isCurrent ? Color.Transparent : stroke.Paint.Color
      PushLength(StyleField.ShapeStrokeWidth, Length.Px(stroke.Width))
      PushColor(StyleField.ShapeStrokeColor, strokeColor)
      PushFloat64(StyleField.MiterLimit, stroke.MiterLimit)
      AddEntry(StyleEntry{ Field: StyleField.DashIntervals, Payload: stroke.InternalDashes })
      PushFloat64(StyleField.DashOffset, stroke.DashOffset)
      let bits = int32(stroke.Cap)
        | (int32(stroke.Join) << 2)
        | (int32(stroke.VectorEffect) << 4)
        | (isCurrent ? 32 : 0)
        | (hasGrad ? 64 : 0)
      Push(StyleField.ShapeStrokeMeta, float32(bits), isCurrent ? stroke.Paint.Color.A01 : 1.0F, 1.0F, 0.0F)
    } else {
      PushLength(StyleField.ShapeStrokeWidth, Length.Px(0.0))
      PushColor(StyleField.ShapeStrokeColor, Color.Transparent)
      PushFloat64(StyleField.MiterLimit, 4.0)
      AddEntry(StyleEntry{ Field: StyleField.DashIntervals, Payload: nil })
      PushFloat64(StyleField.DashOffset, 0.0)
      Push(StyleField.ShapeStrokeMeta, 0.0F, 1.0F, 1.0F, 0.0F)
    }
  }

  internal func SetAnimated(value AnimatedStyle?) {
    CheckMutable()
    if let inter = ownInteraction && inter.HasOwnAnimated {
      if ownEntries != nil {
        if let prev = inter.Animated { prev.RemoveFieldsFrom(EnsureOwnEntries()) }
        else { EnsureOwnEntries().RemovePaintBindings() }
      }
    } else if value == nil && ownEntries != nil {
      EnsureOwnEntries().RemovePaintBindings()
    }
    if ownInteraction != nil || value != nil {
      let inter = EnsureOwnInteraction()
      inter.Animated = value
      inter.HasOwnAnimated = value != nil
    }
    if let anim = value { anim.EmitInto(EnsureOwnEntries()) }
  }

  internal func SetScrollbar(f StyleField, value Scrollbar?) {
    CheckMutable()
    if let s = value {
      let list = EnsureOwnEntries()
      list.Add(StyleEntry{ Field: f, Payload: s })
      list.MarkScrollbar()
    } else {
      RemoveField(f)
    }
  }

  internal func SetScrollbarPair(value Scrollbar?) {
    CheckMutable()
    SetScrollbar(StyleField.ScrollbarX, value)
    SetScrollbar(StyleField.ScrollbarY, value)
  }

  internal func GetScrollbarPair() Scrollbar? -> GetScrollbar(StyleField.ScrollbarY) ?? GetScrollbar(StyleField.ScrollbarX)

  internal func SetFlex(value float64?) {
    CheckMutable()
    if let v = value {
      PushScalar(StyleField.FlexGrow, checkedStyleNonNegative(v, "Flex"))
      PushScalar(StyleField.FlexShrink, 1.0)
      PushLength(StyleField.FlexBasis, 0)
    } else {
      RemoveField(StyleField.FlexGrow)
      RemoveField(StyleField.FlexShrink)
      RemoveField(StyleField.FlexBasis)
    }
  }

  internal func GetOverflow() Overflow? {
    let x = if let o = GetEnumOrdinal(StyleField.OverflowX) { Overflow(o) } else { nil }
    let y = if let o = GetEnumOrdinal(StyleField.OverflowY) { Overflow(o) } else { nil }
    return if let xv = x, let yv = y && xv == yv { xv } else { y ?? x }
  }

  internal func SetOverflow(value Overflow?) {
    CheckMutable()
    if let v = value {
      let ord = int32(v)
      if ord < 0 || ord > int32(Overflow.Scroll) { throw ArgumentOutOfRangeException("Overflow") }
      PushEnumOrdinal(StyleField.OverflowX, ord)
      PushEnumOrdinal(StyleField.OverflowY, ord)
    } else {
      RemoveField(StyleField.OverflowX)
      RemoveField(StyleField.OverflowY)
    }
  }

  internal func SetBackgroundGradient(value Gradient?) {
    CheckMutable()
    AddEntry(StyleEntry{ Field: StyleField.BackgroundGradient, Payload: value })
  }

  internal func SetBackgroundImageSource(value ImageSourceProvider?) {
    CheckMutable()
    AddEntry(StyleEntry{ Field: StyleField.BackgroundImageSource, Payload: value })
  }

  internal func SetClipPath(value VectorPath?) {
    CheckMutable()
    if let actual = value {
      if actual.CommandCount != 0 && !PathGeometry.For(actual).HasFillContour {
        throw ArgumentException("ClipPath must contain a non-empty contour", "ClipPath")
      }
      AddEntry(StyleEntry{ Field: StyleField.ClipPath, Payload: actual.payload })
    } else {
      RemoveField(StyleField.ClipPath)
    }
  }

  internal func SetOpacity(value float64?) {
    CheckMutable()
    if let v = value { PushScalar(StyleField.Opacity, normalizeStyleOpacity(v)) } else { RemoveField(StyleField.Opacity) }
  }

  internal func SetBackdropBlur(value float64?) {
    CheckMutable()
    if let v = value { PushScalar(StyleField.BackdropBlur, normalizeStyleBackdropBlur(v)) } else { RemoveField(StyleField.BackdropBlur) }
  }

  internal func SetShader(value Shader?) {
    CheckMutable()
    AddEntry(StyleEntry{ Field: StyleField.Shader, Payload: value })
  }

  internal func SetTransformOrigin(f StyleField, value Length?, name string) {
    CheckMutable()
    if let v = value { PushLength(f, normalizeTransformOrigin(v, name)) } else { RemoveField(f) }
  }

  internal func GetBoxShadow() BoxShadow? -> if let list = GetBoxShadows() && list.Count > 0 { list[0] } else { nil }

  internal func SetBoxShadow(value BoxShadow?) {
    CheckMutable()
    if let v = value { AddEntry(StyleEntry{ Field: StyleField.BoxShadows, Payload: singleBoxShadow(v) }) } else { RemoveField(StyleField.BoxShadows) }
  }

  internal func SetBoxShadows(value IReadOnlyList[BoxShadow]?) {
    CheckMutable()
    if let v = value { AddEntry(StyleEntry{ Field: StyleField.BoxShadows, Payload: copyBoxShadows(v) }) } else { RemoveField(StyleField.BoxShadows) }
  }

  internal func GetTextShadow() TextShadow? -> if let list = GetTextShadows() && list.Count > 0 { list[0] } else { nil }

  internal func SetTextShadow(value TextShadow?) {
    CheckMutable()
    if let v = value { AddEntry(StyleEntry{ Field: StyleField.TextShadows, Payload: singleTextShadow(v) }) } else { RemoveField(StyleField.TextShadows) }
  }

  internal func SetTextShadows(value IReadOnlyList[TextShadow]?) {
    CheckMutable()
    if let v = value { AddEntry(StyleEntry{ Field: StyleField.TextShadows, Payload: copyTextShadows(v) }) } else { RemoveField(StyleField.TextShadows) }
  }

  internal func SetFontFamily(value string?) {
    CheckMutable()
    if let v = value { AddEntry(StyleEntry{ Field: StyleField.FontFamily, Payload: v }) } else { RemoveField(StyleField.FontFamily) }
  }

  internal func SetLanguage(value string?) {
    CheckMutable()
    if let v = value {
      if v.Length > 64 || v.IndexOf('\0') >= 0 { throw ArgumentException("Language must fit a 64-character language tag", "Language") }
      AddEntry(StyleEntry{ Field: StyleField.Language, Payload: v })
    } else {
      RemoveField(StyleField.Language)
    }
  }

  internal func SetTextStrokeWidth(value Length?) {
    CheckMutable()
    if let v = value {
      let normalized = v.Unit == LengthUnit.Unset ? Length.Px(0) : v
      PushCheckedLength(StyleField.TextStrokeWidth, normalized, "TextStrokeWidth", false, false, false)
    } else {
      RemoveField(StyleField.TextStrokeWidth)
    }
  }

  internal func SetTextDecoration(value TextDecoration?) {
    CheckMutable()
    if let v = value {
      let bits = int32(v)
      if (bits & ~int32(3)) != 0 { throw ArgumentOutOfRangeException("TextDecoration") }
      PushEnumOrdinal(StyleField.TextDecoration, bits)
    } else {
      RemoveField(StyleField.TextDecoration)
    }
  }

  internal func SetTextMaxLines(value int32?) {
    CheckMutable()
    if let v = value {
      if v < 0 { throw ArgumentOutOfRangeException("TextMaxLines") }
      PushInt32(StyleField.TextMaxLines, v)
    } else {
      RemoveField(StyleField.TextMaxLines)
    }
  }

  internal func SetShapeCornerRadius(value float64?) {
    CheckMutable()
    if let v = value {
      if !motionFiniteFloat32(v) || v < 0.0 { throw ArgumentOutOfRangeException("ShapeCornerRadius") }
      PushFloat64(StyleField.ShapeCornerRadius, v)
    } else {
      RemoveField(StyleField.ShapeCornerRadius)
    }
  }

  internal func SetStrokeTrim(f StyleField, value float64?, name string) {
    CheckMutable()
    if let v = value {
      if !motionFiniteFloat32(v) || v < 0.0 || v > 1.0 { throw ArgumentOutOfRangeException(name) }
      PushFloat64(f, v)
    } else {
      RemoveField(f)
    }
  }

  internal func SetMiterLimit(value float64?) {
    CheckMutable()
    if let v = value {
      if !Double.IsFinite(v) || v < 0.0 { throw ArgumentOutOfRangeException("MiterLimit") }
      PushFloat64(StyleField.MiterLimit, v)
    } else {
      RemoveField(StyleField.MiterLimit)
    }
  }

  internal func SetHoverStyle(value Style?) {
    CheckMutable()
    if ownInteraction != nil || baseInteraction != nil || value != nil {
      let inter = EnsureOwnInteraction()
      inter.HoverStyle = value
      inter.HasHoverStyle = true
    }
  }

  internal func SetActiveStyle(value Style?) {
    CheckMutable()
    if ownInteraction != nil || baseInteraction != nil || value != nil {
      let inter = EnsureOwnInteraction()
      inter.ActiveStyle = value
      inter.HasActiveStyle = true
    }
  }

  internal func SetFocusStyle(value Style?) {
    CheckMutable()
    if ownInteraction != nil || baseInteraction != nil || value != nil {
      let inter = EnsureOwnInteraction()
      inter.FocusStyle = value
      inter.HasFocusStyle = true
    }
  }

  internal func SetDisabledStyle(value Style?) {
    CheckMutable()
    if ownInteraction != nil || baseInteraction != nil || value != nil {
      let inter = EnsureOwnInteraction()
      inter.DisabledStyle = value
      inter.HasDisabledStyle = true
    }
  }

  internal func GetTransitionDuration() TimeSpan? ->
    if let inter = StyleInteraction && inter.HasTransitionMs { TimeSpan.FromMilliseconds(float64(inter.TransitionMs)) } else { nil }

  internal func SetTransitionDuration(value TimeSpan?) {
    CheckMutable()
    if let v = value {
      let ms = v.TotalMilliseconds
      if !motionFinite(ms) { throw ArgumentOutOfRangeException("TransitionDuration") }
      let packed = float32(ms < 0.0 ? 0.0 : ms)
      let inter = EnsureOwnInteraction()
      inter.TransitionMs = Single.IsInfinity(packed) ? Single.MaxValue : packed
      inter.HasTransitionMs = true
    } else if ownInteraction != nil {
      let inter = EnsureOwnInteraction()
      inter.TransitionMs = 0.0F
      inter.HasTransitionMs = false
    }
  }

  internal func GetTransitionEasing() Easing? ->
    if let inter = StyleInteraction && inter.HasTransitionEasing { inter.TransitionEasing } else { nil }

  internal func SetTransitionEasing(value Easing?) {
    CheckMutable()
    if let v = value {
      let ordinal = int32(v)
      if ordinal < 0 || ordinal > 3 { throw ArgumentOutOfRangeException("TransitionEasing") }
      let inter = EnsureOwnInteraction()
      inter.TransitionEasing = v
      inter.HasTransitionEasing = true
    } else if ownInteraction != nil {
      let inter = EnsureOwnInteraction()
      inter.TransitionEasing = Easing.Linear
      inter.HasTransitionEasing = false
    }
  }

  internal func GetTransitionDelay() TimeSpan? ->
    if let inter = StyleInteraction && inter.HasTransitionDelayMs { TimeSpan.FromMilliseconds(float64(inter.TransitionDelayMs)) } else { nil }

  internal func SetTransitionDelay(value TimeSpan?) {
    CheckMutable()
    if let v = value {
      let ms = v.TotalMilliseconds
      if !motionFinite(ms) { throw ArgumentOutOfRangeException("TransitionDelay") }
      let packed = float32(ms < 0.0 ? 0.0 : ms)
      let inter = EnsureOwnInteraction()
      inter.TransitionDelayMs = Single.IsInfinity(packed) ? Single.MaxValue : packed
      inter.HasTransitionDelayMs = true
    } else if ownInteraction != nil {
      let inter = EnsureOwnInteraction()
      inter.TransitionDelayMs = 0.0F
      inter.HasTransitionDelayMs = false
    }
  }

  internal func GetTransitionProperties() IReadOnlyList[TransitionProperty]? ->
    if let inter = StyleInteraction && inter.HasTransitionSelection { Array.AsReadOnly(transitionSelectionProperties(inter.TransitionSelection)) } else { nil }

  internal func SetTransitionProperties(value IReadOnlyList[TransitionProperty]?) {
    CheckMutable()
    if let v = value {
      let inter = EnsureOwnInteraction()
      inter.TransitionSelection = makeTransitionSelectionList(v)
      inter.HasTransitionSelection = true
    } else if ownInteraction != nil {
      let inter = EnsureOwnInteraction()
      inter.TransitionSelection = allTransitionSelection()
      inter.HasTransitionSelection = false
    }
  }

  internal func GetLayoutTransition() LayoutTransition? ->
    if let inter = StyleInteraction && inter.HasLayoutTransition { inter.LayoutTransition } else { nil }

  internal func SetLayoutTransition(value LayoutTransition?) {
    CheckMutable()
    if let next = value {
      if !validLayoutTransition(next) { throw ArgumentOutOfRangeException("LayoutTransition") }
      let inter = EnsureOwnInteraction()
      inter.LayoutTransition = next
      inter.HasLayoutTransition = true
    } else if ownInteraction != nil {
      let inter = EnsureOwnInteraction()
      inter.LayoutTransition = nil
      inter.HasLayoutTransition = false
    }
  }

  internal func PushCheckedLength(field StyleField, value Length, name string,
    allowsNegative bool, allowsPercent bool, allowsAuto bool) {
    if value.Unit == LengthUnit.Unset {
      PushLength(field, value)
      return
    }
    if !value.IsFinite { throw ArgumentOutOfRangeException(name) }
    if value.IsIntrinsic {
      if field > StyleField.MaxHeight && field != StyleField.FlexBasis { throw ArgumentOutOfRangeException(name) }
      if value.Unit == LengthUnit.FitContent && !allowsNegative && value.Value < 0.0F {
        throw ArgumentOutOfRangeException(name)
      }
    } else if value.Unit == LengthUnit.Auto && !allowsAuto {
      throw ArgumentOutOfRangeException(name)
    } else if value.Unit == LengthUnit.Percent && !allowsPercent {
      throw ArgumentOutOfRangeException(name)
    } else if value.IsRelative && !allowsPercent
      && (field != StyleField.FontSize || (value.Unit != LengthUnit.Em && value.Unit != LengthUnit.Rem)) {
      throw ArgumentOutOfRangeException(name)
    } else if !allowsNegative && value.HasMagnitude && value.Value < 0.0F {
      throw ArgumentOutOfRangeException(name)
    }
    PushLength(field, value)
  }

  internal func TryGetTextStyle(out properties TextStyleProperties) bool {
    properties = TextStyleProperties{}
    var family string?
    var size float64?
    var weight float64?
    var fontStyle FontStyle?
    var color Color?
    var decoration TextDecoration?
    var bg Color?
    if let values = Entries() {
      var cursor = values.Cursor()
      while cursor.MoveNext() {
        let entry = cursor.Current
        if entry.Payload is PaintBinding { return false }
        switch entry.Field {
          case StyleField.FontFamily { family = entryText(entry) }
          case StyleField.FontSize {
            if int32(entry.B) != int32(LengthUnit.Px) { return false }
            size = float64(entry.A)
          }
          case StyleField.FontWeight { weight = float64(entry.A) }
          case StyleField.FontStyle { fontStyle = FontStyle(int32(entry.A)) }
          case StyleField.Color { color = Color.FromNormalized(entry.A, entry.B, entry.C, entry.D) }
          case StyleField.TextDecoration { decoration = TextDecoration(int32(entry.A)) }
          case StyleField.BackgroundColor { bg = Color.FromNormalized(entry.A, entry.B, entry.C, entry.D) }
          case _ { return false }
        }
      }
    }
    properties = TextStyleProperties(family, size, weight, fontStyle, color, decoration, bg)
    return true
  }
}

private func tryGetLastFromList(list StyleEntries, field StyleField, out entry StyleEntry) bool {
  let ord = int32(field)
  if ord < 128 {
    if !styleMaskHas(list.FieldMask, field) {
      entry = StyleEntry{}
      return false
    }
  } else if !list.HasShorthand && !list.HasLogical {
    entry = StyleEntry{}
    return false
  }
  var i = list.Count - 1
  while i >= 0 {
    let current = list.At(i)
    if current.Field == field {
      entry = current
      return true
    }
    i--
  }
  entry = StyleEntry{}
  return false
}

internal func mergeStateStyle(existing Style?, incoming Style) Style {
  if let prior = existing {
    let merged = Style(prior)
    merged.storage.AppendEntriesFrom(incoming)
    return merged
  }
  return incoming.IsStyleFrozen ? incoming : Style(incoming)
}

internal func checkedStyleNonNegative(value float64, name string) float64 {
  if Double.IsNaN(value) || Double.IsInfinity(value) || value < 0.0 { throw ArgumentOutOfRangeException(name) }
  return value
}

internal func normalizeStyleBackdropBlur(value float64) float64 {
  if !motionFinite(value) { throw ArgumentOutOfRangeException("BackdropBlur") }
  return Math.Clamp(value, 0.0, 64.0)
}

internal func normalizeStyleOpacity(value float64) float64 {
  if !motionFinite(value) { throw ArgumentOutOfRangeException("Opacity") }
  return Math.Clamp(value, 0.0, 1.0)
}

/// Collects ordered layout, paint, and text declarations.
/// Use BasedOn to copy reusable declarations.
public open class Style {
  internal var storage StyleStorage

  internal prop IsStyleFrozen bool { get -> storage.IsStyleFrozen }
  internal prop StyleInteraction StyleInteractionData? { get -> storage.StyleInteraction }
  internal prop TransitionSelection StyleMask { get -> storage.StyleInteraction?.TransitionSelection ?? allTransitionSelection() }

  internal open func FreezeStyle(owner Type, depth int32 = 0) { storage.FreezeStyle(owner, depth) }
  internal func CheckMutable() { storage.CheckMutable() }
  internal func Entries() StyleEntries? -> storage.Entries()
  internal open func onEntriesMutated() { }
  internal func initSharedEntries(sharedBase StyleEntries) { storage.InitSharedEntries(sharedBase) }
  internal func addEntry(value StyleEntry) {
    storage.AddEntry(value)
    onEntriesMutated()
  }
  internal func TryGetTextStyle(out properties TextStyleProperties) bool -> storage.TryGetTextStyle(out properties)

  /// Creates an empty style declaration sink.
  public init() { }

  /// Creates a style initialized with copies of another style's declarations.
  public init(basedOn Style) {
    if Object.ReferenceEquals(basedOn, nil) { throw ArgumentNullException("basedOn") }
    BasedOn = basedOn
  }

  /// Gets or sets the base style whose declarations apply beneath this style's own declarations.
  public open prop BasedOn Style? {
    get -> storage.BasedOn
    set {
      storage.SetBasedOn(value)
      onEntriesMutated()
    }
  }

  /// Gets or sets the preferred width.
  public prop Width Length? { get -> storage.GetLength(StyleField.Width); set {
      storage.SetLength(StyleField.Width, value, "Width", false, true, true)
      onEntriesMutated()
    } }
  /// Gets or sets the preferred height.
  public prop Height Length? { get -> storage.GetLength(StyleField.Height); set {
      storage.SetLength(StyleField.Height, value, "Height", false, true, true)
      onEntriesMutated()
    } }
  /// Gets or sets the minimum width.
  public prop MinWidth Length? { get -> storage.GetLength(StyleField.MinWidth); set {
      storage.SetLength(StyleField.MinWidth, value, "MinWidth", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the minimum height.
  public prop MinHeight Length? { get -> storage.GetLength(StyleField.MinHeight); set {
      storage.SetLength(StyleField.MinHeight, value, "MinHeight", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the maximum width.
  public prop MaxWidth Length? { get -> storage.GetLength(StyleField.MaxWidth); set {
      storage.SetLength(StyleField.MaxWidth, value, "MaxWidth", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the maximum height.
  public prop MaxHeight Length? { get -> storage.GetLength(StyleField.MaxHeight); set {
      storage.SetLength(StyleField.MaxHeight, value, "MaxHeight", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the preferred width-to-height ratio.
  public prop AspectRatio float64? { get -> storage.GetScalar(StyleField.AspectRatio); set {
      storage.SetNonNegScalar(StyleField.AspectRatio, value, "AspectRatio")
      onEntriesMutated()
    } }
  /// Gets or sets padding in CSS top, right, bottom, left order.
  public prop Padding Edges? {
    get -> storage.GetEdges(StyleField.Padding, StyleField.PaddingTop, StyleField.PaddingRight, StyleField.PaddingBottom, StyleField.PaddingLeft)
    set {
      storage.SetEdges(value, true)
      onEntriesMutated()
    }
  }
  /// Gets or sets padding at the inline start edge.
  public prop PaddingStart Length? { get -> storage.GetLength(StyleField.PaddingStart); set {
      storage.SetLength(StyleField.PaddingStart, value, "PaddingStart", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets padding at the inline end edge.
  public prop PaddingEnd Length? { get -> storage.GetLength(StyleField.PaddingEnd); set {
      storage.SetLength(StyleField.PaddingEnd, value, "PaddingEnd", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets margins in CSS top, right, bottom, left order.
  public prop Margin Edges? {
    get -> storage.GetEdges(StyleField.Margin, StyleField.MarginTop, StyleField.MarginRight, StyleField.MarginBottom, StyleField.MarginLeft)
    set {
      storage.SetEdges(value, false)
      onEntriesMutated()
    }
  }
  /// Gets or sets the margin at the inline start edge.
  public prop MarginStart Length? { get -> storage.GetLength(StyleField.MarginStart); set {
      storage.SetLength(StyleField.MarginStart, value, "MarginStart", true, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the margin at the inline end edge.
  public prop MarginEnd Length? { get -> storage.GetLength(StyleField.MarginEnd); set {
      storage.SetLength(StyleField.MarginEnd, value, "MarginEnd", true, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the gap between rows and columns.
  public prop Gap Length? { get -> storage.GetLength(StyleField.Gap); set {
      storage.SetLength(StyleField.Gap, value, "Gap", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the gap between rows.
  public prop RowGap Length? { get -> storage.GetLength(StyleField.RowGap); set {
      storage.SetLength(StyleField.RowGap, value, "RowGap", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the gap between columns.
  public prop ColumnGap Length? { get -> storage.GetLength(StyleField.ColumnGap); set {
      storage.SetLength(StyleField.ColumnGap, value, "ColumnGap", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the main-axis direction.
  public prop FlexDirection FlexDirection? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.FlexDirection) { FlexDirection(o) } else { nil }
    set {
      storage.SetEnum(StyleField.FlexDirection, if let v = value { int32(v) } else { nil }, int32(FlexDirection.RowReverse), "FlexDirection")
      onEntriesMutated()
    }
  }
  /// Gets or sets whether items wrap onto multiple lines.
  public prop FlexWrap FlexWrap? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.FlexWrap) { FlexWrap(o) } else { nil }
    set {
      storage.SetEnum(StyleField.FlexWrap, if let v = value { int32(v) } else { nil }, int32(FlexWrap.WrapReverse), "FlexWrap")
      onEntriesMutated()
    }
  }
  /// Gets or sets main-axis item distribution.
  public prop JustifyContent JustifyContent? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.JustifyContent) { JustifyContent(o) } else { nil }
    set {
      storage.SetEnum(StyleField.JustifyContent, if let v = value { int32(v) } else { nil }, int32(JustifyContent.SpaceEvenly), "JustifyContent")
      onEntriesMutated()
    }
  }
  /// Gets or sets cross-axis alignment for child items.
  public prop AlignItems AlignItems? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.AlignItems) { AlignItems(o) } else { nil }
    set {
      storage.SetEnum(StyleField.AlignItems, if let v = value { int32(v) } else { nil }, int32(AlignItems.Baseline), "AlignItems")
      onEntriesMutated()
    }
  }
  /// Gets or sets this item's cross-axis alignment.
  public prop AlignSelf AlignSelf? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.AlignSelf) { AlignSelf(o) } else { nil }
    set {
      storage.SetEnum(StyleField.AlignSelf, if let v = value { int32(v) } else { nil }, int32(AlignSelf.Baseline), "AlignSelf")
      onEntriesMutated()
    }
  }
  /// Gets or sets cross-axis line distribution.
  public prop AlignContent AlignContent? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.AlignContent) { AlignContent(o) } else { nil }
    set {
      storage.SetEnum(StyleField.AlignContent, if let v = value { int32(v) } else { nil }, int32(AlignContent.SpaceAround), "AlignContent")
      onEntriesMutated()
    }
  }
  /// Gets or sets grow to this factor, shrink to 1, and basis to 0.
  public prop Flex float64? { get -> storage.GetScalar(StyleField.FlexGrow); set {
    storage.SetFlex(value)
    onEntriesMutated()
  } }
  /// Gets or sets the flex grow factor.
  public prop FlexGrow float64? { get -> storage.GetScalar(StyleField.FlexGrow); set {
      storage.SetNonNegScalar(StyleField.FlexGrow, value, "FlexGrow")
      onEntriesMutated()
    } }
  /// Gets or sets the flex shrink factor.
  public prop FlexShrink float64? { get -> storage.GetScalar(StyleField.FlexShrink); set {
      storage.SetNonNegScalar(StyleField.FlexShrink, value, "FlexShrink")
      onEntriesMutated()
    } }
  /// Gets or sets the initial main-axis size.
  public prop FlexBasis Length? { get -> storage.GetLength(StyleField.FlexBasis); set {
      storage.SetLength(StyleField.FlexBasis, value, "FlexBasis", false, true, true)
      onEntriesMutated()
    } }
  /// Gets or sets relative, absolute, or static positioning.
  public prop Position PositionType? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.Position) { PositionType(o) } else { nil }
    set {
      storage.SetEnum(StyleField.Position, if let v = value { int32(v) } else { nil }, int32(PositionType.Static), "Position")
      onEntriesMutated()
    }
  }
  /// Gets or sets position offsets in CSS top, right, bottom, left order.
  public prop Inset Edges? {
    get -> storage.GetEdges(StyleField.Width, StyleField.Top, StyleField.Right, StyleField.Bottom, StyleField.Left)
    set {
      storage.SetInset(value)
      onEntriesMutated()
    }
  }
  /// Gets or sets the left position offset.
  public prop Left Length? { get -> storage.GetLength(StyleField.Left); set {
      storage.SetLength(StyleField.Left, value, "Left", true, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the inline start position offset.
  public prop Start Length? { get -> storage.GetLength(StyleField.Start); set {
      storage.SetLength(StyleField.Start, value, "Start", true, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the top position offset.
  public prop Top Length? { get -> storage.GetLength(StyleField.Top); set {
      storage.SetLength(StyleField.Top, value, "Top", true, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the right position offset.
  public prop Right Length? { get -> storage.GetLength(StyleField.Right); set {
      storage.SetLength(StyleField.Right, value, "Right", true, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the inline end position offset.
  public prop End Length? { get -> storage.GetLength(StyleField.End); set {
      storage.SetLength(StyleField.End, value, "End", true, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the bottom position offset.
  public prop Bottom Length? { get -> storage.GetLength(StyleField.Bottom); set {
      storage.SetLength(StyleField.Bottom, value, "Bottom", true, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets whether the element participates in layout.
  public prop Display Display? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.Display) { Display(o) } else { nil }
    set {
      storage.SetEnum(StyleField.Display, if let v = value { int32(v) } else { nil }, int32(Display.None), "Display")
      onEntriesMutated()
    }
  }
  /// Gets or sets the inherited inline direction used by layout and logical edges.
  public prop Direction Direction? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.Direction) { Direction(o) } else { nil }
    set {
      storage.SetEnum(StyleField.Direction, if let v = value { int32(v) } else { nil }, int32(Direction.RightToLeft), "Direction")
      onEntriesMutated()
    }
  }
  /// Gets or sets whether this element and its descendants paint and receive input.
  public prop Visibility Visibility? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.Visibility) { Visibility(o) } else { nil }
    set {
      storage.SetEnum(StyleField.Visibility, if let v = value { int32(v) } else { nil }, int32(Visibility.Hidden), "Visibility")
      onEntriesMutated()
    }
  }
  /// Gets or sets this element's stacking order among direct siblings.
  public prop ZIndex int32? { get -> storage.GetInt32(StyleField.ZIndex); set {
      storage.SetInt32(StyleField.ZIndex, value)
      onEntriesMutated()
    } }
  /// Gets or sets overflow handling on both axes.
  public prop Overflow Overflow? { get -> storage.GetOverflow(); set {
    storage.SetOverflow(value)
    onEntriesMutated()
  } }
  /// Gets or sets horizontal overflow handling.
  public prop OverflowX Overflow? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.OverflowX) { Overflow(o) } else { nil }
    set {
      storage.SetEnum(StyleField.OverflowX, if let v = value { int32(v) } else { nil }, int32(Overflow.Scroll), "OverflowX")
      onEntriesMutated()
    }
  }
  /// Gets or sets vertical overflow handling.
  public prop OverflowY Overflow? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.OverflowY) { Overflow(o) } else { nil }
    set {
      storage.SetEnum(StyleField.OverflowY, if let v = value { int32(v) } else { nil }, int32(Overflow.Scroll), "OverflowY")
      onEntriesMutated()
    }
  }
  /// Gets or sets linear alpha-fade widths at the inner edges of clipped or scrolled content.
  public prop OverflowFade Edges? {
    get -> storage.GetEdges(StyleField.Width, StyleField.OverflowFadeTop, StyleField.OverflowFadeRight, StyleField.OverflowFadeBottom, StyleField.OverflowFadeLeft)
    set {
      storage.SetOverflowFade(value)
      onEntriesMutated()
    }
  }
  /// Gets or sets scrollbar presentation on both axes.
  public prop Scrollbar Scrollbar? { get -> storage.GetScrollbarPair(); set {
    storage.SetScrollbarPair(value)
    onEntriesMutated()
  } }
  /// Gets or sets horizontal scrollbar presentation.
  public prop ScrollbarX Scrollbar? { get -> storage.GetScrollbar(StyleField.ScrollbarX); set {
      storage.SetScrollbar(StyleField.ScrollbarX, value)
      onEntriesMutated()
    } }
  /// Gets or sets vertical scrollbar presentation.
  public prop ScrollbarY Scrollbar? { get -> storage.GetScrollbar(StyleField.ScrollbarY); set {
      storage.SetScrollbar(StyleField.ScrollbarY, value)
      onEntriesMutated()
    } }
  /// Gets or sets the inherited system pointer cursor.
  public prop Cursor Cursor? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.Cursor) { Cursor(o) } else { nil }
    set {
      storage.SetEnum(StyleField.Cursor, if let v = value { int32(v) } else { nil }, int32(Cursor.ResizeWest), "Cursor")
      onEntriesMutated()
    }
  }
  /// Gets or sets the background color.
  public prop BackgroundColor Color? { get -> storage.GetColor(StyleField.BackgroundColor); set {
      storage.SetColor(StyleField.BackgroundColor, value)
      onEntriesMutated()
    } }
  /// Gets or sets the background gradient.
  public prop BackgroundGradient Gradient? { get -> storage.GetGradient(StyleField.BackgroundGradient); set {
    storage.SetBackgroundGradient(value)
    onEntriesMutated()
  } }
  /// Gets or sets the background image source.
  public prop BackgroundImageSource ImageSourceProvider? { get -> storage.GetImageSource(StyleField.BackgroundImageSource); set {
    storage.SetBackgroundImageSource(value)
    onEntriesMutated()
  } }
  /// Gets or sets how the background image fits its border box.
  public prop BackgroundImageFit ContentFit? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.BackgroundImageFit) { ContentFit(o) } else { nil }
    set {
      storage.SetEnum(StyleField.BackgroundImageFit, if let v = value { int32(v) } else { nil }, int32(ContentFit.None), "BackgroundImageFit")
      onEntriesMutated()
    }
  }
  /// Gets or sets a vector path with a contour that clips this element and its descendants.
  public prop ClipPath VectorPath? { get -> storage.GetPath(StyleField.ClipPath); set {
    storage.SetClipPath(value)
    onEntriesMutated()
  } }
  /// Gets or sets how ClipPath maps into the element border box.
  public prop ClipPathFit ContentFit? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.ClipPathFit) { ContentFit(o) } else { nil }
    set {
      storage.SetEnum(StyleField.ClipPathFit, if let v = value { int32(v) } else { nil }, int32(ContentFit.None), "ClipPathFit")
      onEntriesMutated()
    }
  }
  /// Gets or sets the fill rule used by ClipPath.
  public prop ClipPathFillRule FillRule? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.ClipPathFillRule) { FillRule(o) } else { nil }
    set {
      storage.SetEnum(StyleField.ClipPathFillRule, if let v = value { int32(v) } else { nil }, int32(FillRule.EvenOdd), "ClipPathFillRule")
      onEntriesMutated()
    }
  }
  /// Gets or sets the radius of all border corners.
  public prop BorderRadius Length? { get -> storage.GetLength(StyleField.BorderRadius); set {
      storage.SetLength(StyleField.BorderRadius, value, "BorderRadius", false, false, false)
      onEntriesMutated()
    } }
  /// Gets or sets the top-left border radius.
  public prop BorderTopLeftRadius Length? { get -> storage.GetLength(StyleField.BorderTopLeftRadius); set {
      storage.SetLength(StyleField.BorderTopLeftRadius, value, "BorderTopLeftRadius", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the top-right border radius.
  public prop BorderTopRightRadius Length? { get -> storage.GetLength(StyleField.BorderTopRightRadius); set {
      storage.SetLength(StyleField.BorderTopRightRadius, value, "BorderTopRightRadius", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the bottom-left border radius.
  public prop BorderBottomLeftRadius Length? { get -> storage.GetLength(StyleField.BorderBottomLeftRadius); set {
      storage.SetLength(StyleField.BorderBottomLeftRadius, value, "BorderBottomLeftRadius", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the bottom-right border radius.
  public prop BorderBottomRightRadius Length? { get -> storage.GetLength(StyleField.BorderBottomRightRadius); set {
      storage.SetLength(StyleField.BorderBottomRightRadius, value, "BorderBottomRightRadius", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets box border widths in CSS top, right, bottom, left order.
  public prop BorderWidth Edges? {
    get -> storage.GetEdges(StyleField.Width, StyleField.BorderTopWidth, StyleField.BorderRightWidth, StyleField.BorderBottomWidth, StyleField.BorderLeftWidth)
    set {
      storage.SetBorderWidths(value)
      onEntriesMutated()
    }
  }
  /// Gets or sets the box border width at the inline start edge.
  public prop BorderStartWidth Length? { get -> storage.GetLength(StyleField.BorderStartWidth); set {
      storage.SetLength(StyleField.BorderStartWidth, value, "BorderStartWidth", false, false, false)
      onEntriesMutated()
    } }
  /// Gets or sets the box border width at the inline end edge.
  public prop BorderEndWidth Length? { get -> storage.GetLength(StyleField.BorderEndWidth); set {
      storage.SetLength(StyleField.BorderEndWidth, value, "BorderEndWidth", false, false, false)
      onEntriesMutated()
    } }
  /// Gets or sets box border colors in CSS top, right, bottom, left order.
  public prop BorderColor Edges[Color]? { get -> storage.GetBorderColors(); set {
      storage.SetBorderColors(value)
      onEntriesMutated()
    } }
  /// Gets or sets the box border color at the inline start edge.
  public prop BorderStartColor Color? { get -> storage.GetColor(StyleField.BorderStartColor); set {
      storage.SetColor(StyleField.BorderStartColor, value)
      onEntriesMutated()
    } }
  /// Gets or sets the box border color at the inline end edge.
  public prop BorderEndColor Color? { get -> storage.GetColor(StyleField.BorderEndColor); set {
      storage.SetColor(StyleField.BorderEndColor, value)
      onEntriesMutated()
    } }
  /// Gets or sets how box border edges paint.
  public prop BorderStyle BorderStyle? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.BorderStyle) { BorderStyle(o) } else { nil }
    set {
      storage.SetEnum(StyleField.BorderStyle, if let v = value { int32(v) } else { nil }, int32(BorderStyle.Dotted), "BorderStyle")
      onEntriesMutated()
    }
  }
  /// Gets or sets the non-negative thickness of the box outline.
  public prop OutlineWidth Length? { get -> storage.GetLength(StyleField.OutlineWidth); set {
      storage.SetLength(StyleField.OutlineWidth, value, "OutlineWidth", false, false, false)
      onEntriesMutated()
    } }
  /// Gets or sets the color of the box outline.
  public prop OutlineColor Color? { get -> storage.GetColor(StyleField.OutlineColor); set {
      storage.SetColor(StyleField.OutlineColor, value)
      onEntriesMutated()
    } }
  /// Gets or sets the signed offset of the box outline from the border edge.
  public prop OutlineOffset Length? { get -> storage.GetLength(StyleField.OutlineOffset); set {
      storage.SetLength(StyleField.OutlineOffset, value, "OutlineOffset", true, false, false)
      onEntriesMutated()
    } }
  /// Gets or sets opacity from 0 through 1.
  public prop Opacity float64? { get -> storage.GetScalar(StyleField.Opacity); set {
    storage.SetOpacity(value)
    onEntriesMutated()
  } }
  /// Gets or sets the Gaussian backdrop blur radius from 0 through 64 pixels.
  public prop BackdropBlur float64? { get -> storage.GetScalar(StyleField.BackdropBlur); set {
    storage.SetBackdropBlur(value)
    onEntriesMutated()
  } }
  /// Gets or sets how this element and its descendants composite with the backdrop.
  public prop BlendMode BlendMode? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.BlendMode) { BlendMode(o) } else { nil }
    set {
      storage.SetEnum(StyleField.BlendMode, if let v = value { int32(v) } else { nil }, int32(BlendMode.Luminosity), "BlendMode")
      onEntriesMutated()
    }
  }
  /// Gets or sets a layout-neutral fragment shader over the element and its retained subtree.
  public prop Shader Shader? { get -> storage.GetShader(StyleField.Shader); set {
    storage.SetShader(value)
    onEntriesMutated()
  } }
  /// Gets or sets a layout-neutral 2D transform for this element and its descendants.
  public prop Transform Transform? { get -> storage.GetTransform(); set {
    storage.SetTransform(value)
    onEntriesMutated()
  } }
  /// Gets or sets the horizontal transform origin.
  public prop TransformOriginX Length? { get -> storage.GetLength(StyleField.TransformOriginX); set {
    storage.SetTransformOrigin(StyleField.TransformOriginX, value, "TransformOriginX")
    onEntriesMutated()
  } }
  /// Gets or sets the vertical transform origin.
  public prop TransformOriginY Length? { get -> storage.GetLength(StyleField.TransformOriginY); set {
    storage.SetTransformOrigin(StyleField.TransformOriginY, value, "TransformOriginY")
    onEntriesMutated()
  } }
  /// Gets or sets one outer or inset shadow as a one-item shadow stack.
  public prop BoxShadow BoxShadow? { get -> storage.GetBoxShadow(); set {
    storage.SetBoxShadow(value)
    onEntriesMutated()
  } }
  /// Gets or sets the front-to-back shadow stack.
  public prop BoxShadows IReadOnlyList[BoxShadow]? { get -> storage.GetBoxShadows(); set {
    storage.SetBoxShadows(value)
    onEntriesMutated()
  } }
  /// Gets or sets one inherited text shadow as a one-item shadow stack.
  public prop TextShadow TextShadow? { get -> storage.GetTextShadow(); set {
    storage.SetTextShadow(value)
    onEntriesMutated()
  } }
  /// Gets or sets the inherited front-to-back text shadow stack.
  public prop TextShadows IReadOnlyList[TextShadow]? { get -> storage.GetTextShadows(); set {
    storage.SetTextShadows(value)
    onEntriesMutated()
  } }
  /// Gets or sets preferred font family names.
  public prop FontFamily string? { get -> storage.GetText(StyleField.FontFamily); set {
    storage.SetFontFamily(value)
    onEntriesMutated()
  } }
  /// Gets or sets the inherited BCP 47 language used for text shaping.
  public prop Language string? { get -> storage.GetText(StyleField.Language); set {
    storage.SetLanguage(value)
    onEntriesMutated()
  } }
  /// Gets or sets the font size.
  public prop FontSize Length? { get -> storage.GetLength(StyleField.FontSize); set {
      storage.SetLength(StyleField.FontSize, value, "FontSize", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the text color.
  public prop Color Color? { get -> storage.GetColor(StyleField.Color); set {
      storage.SetColor(StyleField.Color, value)
      onEntriesMutated()
    } }
  /// Gets or sets the inherited non-negative glyph stroke width.
  public prop TextStrokeWidth Length? { get -> storage.GetLength(StyleField.TextStrokeWidth); set {
    storage.SetTextStrokeWidth(value)
    onEntriesMutated()
  } }
  /// Gets or sets the inherited glyph stroke color.
  public prop TextStrokeColor Color? { get -> storage.GetColor(StyleField.TextStrokeColor); set {
      storage.SetColor(StyleField.TextStrokeColor, value)
      onEntriesMutated()
    } }
  /// Gets or sets the font weight.
  public prop FontWeight float64? { get -> storage.GetScalar(StyleField.FontWeight); set {
      storage.SetNonNegScalar(StyleField.FontWeight, value, "FontWeight")
      onEntriesMutated()
    } }
  /// Gets or sets the font style.
  public prop FontStyle FontStyle? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.FontStyle) { FontStyle(o) } else { nil }
    set {
      storage.SetEnum(StyleField.FontStyle, if let v = value { int32(v) } else { nil }, int32(FontStyle.Italic), "FontStyle")
      onEntriesMutated()
    }
  }
  /// Gets or sets added spacing between letters.
  public prop LetterSpacing Length? { get -> storage.GetLength(StyleField.LetterSpacing); set {
      storage.SetLength(StyleField.LetterSpacing, value, "LetterSpacing", true, false, false)
      onEntriesMutated()
    } }
  /// Gets or sets the line height multiplier.
  public prop LineHeight float64? { get -> storage.GetScalar(StyleField.LineHeight); set {
      storage.SetNonNegScalar(StyleField.LineHeight, value, "LineHeight")
      onEntriesMutated()
    } }
  /// Gets or sets horizontal text alignment.
  public prop TextAlign TextAlign? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.TextAlign) { TextAlign(o) } else { nil }
    set {
      storage.SetEnum(StyleField.TextAlign, if let v = value { int32(v) } else { nil }, int32(TextAlign.End), "TextAlign")
      onEntriesMutated()
    }
  }
  /// Gets or sets the inherited lines painted with text.
  public prop TextDecoration TextDecoration? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.TextDecoration) { TextDecoration(o) } else { nil }
    set {
      storage.SetTextDecoration(value)
      onEntriesMutated()
    }
  }
  /// Gets or sets whether static text wraps at soft-wrap opportunities.
  public prop TextWrap TextWrap? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.TextWrap) { TextWrap(o) } else { nil }
    set {
      storage.SetEnum(StyleField.TextWrap, if let v = value { int32(v) } else { nil }, int32(TextWrap.NoWrap), "TextWrap")
      onEntriesMutated()
    }
  }
  /// Gets or sets how overflowing static text is trimmed.
  public prop TextTrimming TextTrimming? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.TextTrimming) { TextTrimming(o) } else { nil }
    set {
      storage.SetEnum(StyleField.TextTrimming, if let v = value { int32(v) } else { nil }, int32(TextTrimming.Fade), "TextTrimming")
      onEntriesMutated()
    }
  }
  /// Gets or sets the maximum visual lines in static Text.
  public prop TextMaxLines int32? { get -> storage.GetInt32(StyleField.TextMaxLines); set {
    storage.SetTextMaxLines(value)
    onEntriesMutated()
  } }
  /// Gets or sets inherited invariant casing for static Text.
  public prop TextTransform TextTransform? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.TextTransform) { TextTransform(o) } else { nil }
    set {
      storage.SetEnum(StyleField.TextTransform, if let v = value { int32(v) } else { nil }, int32(TextTransform.Lowercase), "TextTransform")
      onEntriesMutated()
    }
  }
  /// Gets or sets the selection highlight color for text elements.
  public prop SelectionColor Color? { get -> storage.GetColor(StyleField.SelectionColor); set {
      storage.SetColor(StyleField.SelectionColor, value)
      onEntriesMutated()
    } }
  /// Gets or sets the placeholder text color.
  public prop PlaceholderColor Color? { get -> storage.GetColor(StyleField.PlaceholderColor); set {
      storage.SetColor(StyleField.PlaceholderColor, value)
      onEntriesMutated()
    } }
  /// Gets or sets the editor caret color.
  public prop CaretColor Color? { get -> storage.GetColor(StyleField.CaretColor); set {
      storage.SetColor(StyleField.CaretColor, value)
      onEntriesMutated()
    } }
  /// Gets or sets the line-number gutter color for TextEditor.
  public prop LineNumberColor Color? { get -> storage.GetColor(StyleField.LineNumberColor); set {
      storage.SetColor(StyleField.LineNumberColor, value)
      onEntriesMutated()
    } }
  /// Gets or sets the current-line highlight color for TextEditor.
  public prop CurrentLineColor Color? { get -> storage.GetColor(StyleField.CurrentLineColor); set {
      storage.SetColor(StyleField.CurrentLineColor, value)
      onEntriesMutated()
    } }
  /// Gets or sets the full-window scrim color for Portal.
  public prop Scrim Color? { get -> storage.GetColor(StyleField.Scrim); set {
      storage.SetColor(StyleField.Scrim, value)
      onEntriesMutated()
    } }
  /// Gets or sets the path fill paint for Shape elements.
  public prop ShapeFill Paint? { get -> storage.GetShapeFill(); set {
      storage.SetShapeFill(value)
      onEntriesMutated()
    } }
  /// Gets or sets the path stroke paint and options for Shape elements.
  public prop ShapeStroke Stroke? { get -> storage.GetShapeStroke(); set {
      storage.SetShapeStroke(value)
      onEntriesMutated()
    } }
  /// Gets or sets how Shape geometry maps into padded layout bounds.
  public prop ShapeFit ContentFit? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.ShapeFit) { ContentFit(o) } else { nil }
    set {
      storage.SetEnum(StyleField.ShapeFit, if let v = value { int32(v) } else { nil }, int32(ContentFit.None), "ShapeFit")
      onEntriesMutated()
    }
  }
  /// Gets or sets the fill rule for Shape elements.
  public prop ShapeFillRule FillRule? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.ShapeFillRule) { FillRule(o) } else { nil }
    set {
      storage.SetEnum(StyleField.ShapeFillRule, if let v = value { int32(v) } else { nil }, int32(FillRule.EvenOdd), "ShapeFillRule")
      onEntriesMutated()
    }
  }
  /// Gets or sets the non-negative finite corner radius in logical pixels for Shape elements.
  public prop ShapeCornerRadius float64? { get -> storage.GetFloat64(StyleField.ShapeCornerRadius); set {
    storage.SetShapeCornerRadius(value)
    onEntriesMutated()
  } }
  /// Gets or sets the stroke start trim in [0, 1].
  public prop StrokeStart float64? { get -> storage.GetFloat64(StyleField.StrokeStart); set {
    storage.SetStrokeTrim(StyleField.StrokeStart, value, "StrokeStart")
    onEntriesMutated()
  } }
  /// Gets or sets the stroke end trim in [0, 1].
  public prop StrokeEnd float64? { get -> storage.GetFloat64(StyleField.StrokeEnd); set {
    storage.SetStrokeTrim(StyleField.StrokeEnd, value, "StrokeEnd")
    onEntriesMutated()
  } }
  /// Gets or sets the non-negative finite miter limit for stroked Shape elements.
  public prop MiterLimit float64? { get -> storage.GetFloat64(StyleField.MiterLimit); set {
    storage.SetMiterLimit(value)
    onEntriesMutated()
  } }
  /// Gets or sets how Image content fits its destination box.
  public prop ImageFit ContentFit? {
    get -> if let o = storage.GetEnumOrdinal(StyleField.ImageFit) { ContentFit(o) } else { nil }
    set {
      storage.SetEnum(StyleField.ImageFit, if let v = value { int32(v) } else { nil }, int32(ContentFit.None), "ImageFit")
      onEntriesMutated()
    }
  }
  /// Gets or sets GPU/paint-only animations bound directly to this style without rebuilding.
  public prop Animated AnimatedStyle? { get -> storage.StyleInteraction?.Animated; set {
    storage.SetAnimated(value)
    onEntriesMutated()
  } }
  /// Gets or sets the style that applies while the pointer hovers this element.
  public prop HoverStyle Style? { get -> storage.StyleInteraction?.HoverStyle; set {
    storage.SetHoverStyle(value)
    onEntriesMutated()
  } }
  /// Gets or sets the style that applies while this element is active.
  public prop ActiveStyle Style? { get -> storage.StyleInteraction?.ActiveStyle; set {
    storage.SetActiveStyle(value)
    onEntriesMutated()
  } }
  /// Gets or sets the style that applies while this element has focus.
  public prop FocusStyle Style? { get -> storage.StyleInteraction?.FocusStyle; set {
    storage.SetFocusStyle(value)
    onEntriesMutated()
  } }
  /// Gets or sets the style that applies while this element is disabled.
  public prop DisabledStyle Style? { get -> storage.StyleInteraction?.DisabledStyle; set {
    storage.SetDisabledStyle(value)
    onEntriesMutated()
  } }
  /// Gets or sets the transition duration.
  public prop TransitionDuration TimeSpan? { get -> storage.GetTransitionDuration(); set {
    storage.SetTransitionDuration(value)
    onEntriesMutated()
  } }
  /// Gets or sets the easing curve applied to transition progress.
  public prop TransitionEasing Easing? { get -> storage.GetTransitionEasing(); set {
    storage.SetTransitionEasing(value)
    onEntriesMutated()
  } }
  /// Gets or sets the delay before a transition starts.
  public prop TransitionDelay TimeSpan? { get -> storage.GetTransitionDelay(); set {
    storage.SetTransitionDelay(value)
    onEntriesMutated()
  } }
  /// Gets or sets the style properties selected for transitions.
  public prop TransitionProperties IReadOnlyList[TransitionProperty]? { get -> storage.GetTransitionProperties(); set {
    storage.SetTransitionProperties(value)
    onEntriesMutated()
  } }
  /// Gets or sets the opt-in transition for application changes to computed layout position and size.
  public prop LayoutTransition LayoutTransition? { get -> storage.GetLayoutTransition(); set {
    storage.SetLayoutTransition(value)
    onEntriesMutated()
  } }
}
