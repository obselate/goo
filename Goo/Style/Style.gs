package Goo

import System
import System.Collections.Generic
import System.Runtime.CompilerServices

internal sealed class StyleInteractionData {
  shared {
    internal const FlagHoverStyle uint16 = 1u
    internal const FlagActiveStyle uint16 = 2u
    internal const FlagFocusStyle uint16 = 4u
    internal const FlagDisabledStyle uint16 = 8u
    internal const FlagTransitionMs uint16 = 16u
    internal const FlagTransitionDelayMs uint16 = 32u
    internal const FlagTransitionEasing uint16 = 64u
    internal const FlagTransitionSelection uint16 = 128u
    internal const FlagLayoutTransition uint16 = 256u
    internal const FlagOwnAnimated uint16 = 512u
  }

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
  internal var Flags uint16

  internal func Has(bit uint16) bool -> (Flags & bit) != uint16(0)
  internal func SetFlag(bit uint16, on bool) { Flags = on ? (Flags | bit) : (Flags & ~bit) }

  internal func Clone(frozen bool, clones Dictionary[Style, Style]? = nil) StyleInteractionData -> StyleInteractionData{
    HoverStyle: cloneStateStyle(HoverStyle, frozen, clones), ActiveStyle: cloneStateStyle(ActiveStyle, frozen, clones),
    FocusStyle: cloneStateStyle(FocusStyle, frozen, clones), DisabledStyle: cloneStateStyle(DisabledStyle, frozen, clones),
    Animated: Animated, TransitionMs: TransitionMs, TransitionDelayMs: TransitionDelayMs,
    TransitionEasing: TransitionEasing, TransitionSelection: TransitionSelection,
    LayoutTransition: LayoutTransition, Flags: Flags,
  }

  private func overlayState(ref dst Style?, src Style?, bit uint16, sf uint16, clones Dictionary[Style, Style]? = nil) {
    if (sf & bit) != uint16(0) {
      dst = if let s = src { mergeStateStyle(dst, s, clones) } else { nil }
      Flags = Flags | bit
    } else if let s = src { dst = mergeStateStyle(dst, s, clones) }
  }

  private func overlayVal[T any](ref dst T, src T, bit uint16, sf uint16) {
    if (sf & bit) != uint16(0) {
      dst = src
      Flags = Flags | bit
    }
  }

  internal func OverlayFrom(src StyleInteractionData, clones Dictionary[Style, Style]? = nil) {
    overlayState(ref HoverStyle, src.HoverStyle, StyleInteractionData.FlagHoverStyle, src.Flags, clones)
    overlayState(ref ActiveStyle, src.ActiveStyle, StyleInteractionData.FlagActiveStyle, src.Flags, clones)
    overlayState(ref FocusStyle, src.FocusStyle, StyleInteractionData.FlagFocusStyle, src.Flags, clones)
    overlayState(ref DisabledStyle, src.DisabledStyle, StyleInteractionData.FlagDisabledStyle, src.Flags, clones)
    if src.Has(StyleInteractionData.FlagOwnAnimated) {
      Animated = src.Animated
      SetFlag(StyleInteractionData.FlagOwnAnimated, src.Animated != nil)
    } else if let anim = src.Animated { Animated = anim }
    overlayVal(ref TransitionMs, src.TransitionMs, StyleInteractionData.FlagTransitionMs, src.Flags)
    overlayVal(ref TransitionDelayMs, src.TransitionDelayMs, StyleInteractionData.FlagTransitionDelayMs, src.Flags)
    overlayVal(ref TransitionEasing, src.TransitionEasing, StyleInteractionData.FlagTransitionEasing, src.Flags)
    overlayVal(ref TransitionSelection, src.TransitionSelection, StyleInteractionData.FlagTransitionSelection, src.Flags)
    overlayVal(ref LayoutTransition, src.LayoutTransition, StyleInteractionData.FlagLayoutTransition, src.Flags)
  }
}

private func cloneStateStyle(style Style?, frozen bool, clones Dictionary[Style, Style]? = nil) Style? {
  guard let s = style else { return nil }
  if frozen || s.IsStyleFrozen { return s }
  if let seenMap = clones && seenMap.TryGetValue(s, out var existing) { return existing }
  let activeClones = clones ?? Dictionary[Style, Style](ReferenceEqualityComparer.Instance)
  return Style(s, activeClones)
}

private func cloneFlatEntries(src StyleEntries) StyleEntries {
  if src.Base == nil { return StyleEntries(src) }
  let flat = StyleEntries()
  flat.AddRange(src)
  return flat
}

internal sealed class StyleBaseData {
  internal var BasedOn Style?
  internal var BaseEntries StyleEntries?
  internal var ComposedEntries StyleEntries?
  internal var BaseInteraction StyleInteractionData?
  internal var ComposedInteraction StyleInteractionData?
}

internal struct StyleStorage {
  internal var ownEntries StyleEntries?
  internal var ownInteraction StyleInteractionData?
  internal var baseData StyleBaseData?
  internal var frozenOwner Type?
  internal var ownerObj object?
  internal var ownSharedEntries bool
  internal var ResetsBase bool

  internal prop IsStyleFrozen bool { get -> frozenOwner != nil }
  internal prop BasedOn Style? { get -> baseData?.BasedOn }

  internal prop StyleInteraction StyleInteractionData? {
    get {
      guard let bd = baseData, let baseInter = bd.BaseInteraction else { return ownInteraction }
      if ownInteraction == nil { return baseInter }
      if let c = bd.ComposedInteraction { return c }
      let m = baseInter.Clone(true)
      m.OverlayFrom(ownInteraction!!)
      bd.ComposedInteraction = m
      return m
    }
  }

  internal func Entries() StyleEntries? {
    guard let bd = baseData, let baseList = bd.BaseEntries else { return ownEntries }
    if ownEntries == nil { return baseList }
    if let c = bd.ComposedEntries { return c }
    let m = cloneFlatEntries(baseList)
    m.AddRange(ownEntries!!)
    bd.ComposedEntries = m
    return m
  }

  private func ensureOwnInter() StyleInteractionData {
    if let bd = baseData { bd.ComposedInteraction = nil }
    return ownInteraction ??= StyleInteractionData()
  }

  private func optInter(bit uint16, on bool) StyleInteractionData? {
    if !on && ownInteraction == nil { return nil }
    let i = ensureOwnInter()
    i.SetFlag(bit, on)
    return i
  }

  internal func FreezeStyle(owner Type, depth int32 = 0) {
    if frozenOwner != nil { return }
    frozenOwner = owner
    if let i = StyleInteraction {
      i.HoverStyle?.FreezeStyle(owner, depth)
      i.ActiveStyle?.FreezeStyle(owner, depth)
      i.FocusStyle?.FreezeStyle(owner, depth)
      i.DisabledStyle?.FreezeStyle(owner, depth)
      i.Animated?.Freeze(owner)
    }
    if let entries = Entries() && entries.HasScrollbar {
      var c = entries.Cursor()
      while c.MoveNext() { if c.Current.Payload is Scrollbar sb { sb.Freeze(owner, depth) } }
    }
  }

  internal func CheckMutable() {
    if let frozen = frozenOwner {
      throw InvalidOperationException(frozen.Name + " modified after it was returned to Goo")
    }
    if let s = ownerObj as Style? { s.onEntriesMutated() }
    else if let el = ownerObj as Element? {
      el.CheckMutable()
      el.onEntriesMutated()
    }
  }

  internal func InitSharedEntries(sharedBase StyleEntries) {
    ownEntries = sharedBase
    ownSharedEntries = true
    if let bd = baseData { bd.ComposedEntries = nil }
  }

  private func ensureOwnEntries() StyleEntries {
    if let bd = baseData { bd.ComposedEntries = nil }
    if let cur = ownEntries {
      if !ownSharedEntries { return cur }
      let next = cloneFlatEntries(cur)
      ownEntries = next
      ownSharedEntries = false
      return next
    }
    return ownEntries ??= StyleEntries()
  }

  internal func AddEntry(v StyleEntry) { ensureOwnEntries().Add(v) }
  internal func RemoveField(f StyleField) { if ownEntries != nil { ensureOwnEntries().RemoveField(f) } }

  internal func SetBasedOn(style Style?, clones Dictionary[Style, Style]? = nil) {
    CheckMutable()
    ResetsBase = style?.ResetsBase == true
    guard let src = style else {
      baseData = nil
      return
    }
    let bd = baseData ??= StyleBaseData()
    bd.BasedOn = src
    bd.ComposedEntries = nil
    bd.ComposedInteraction = nil
    bd.BaseEntries = if let s = src.Entries() {
      if src.IsStyleFrozen { s } else {
        let snap = StyleEntries()
        snap.AddRange(s)
        snap
      }
    } else { nil }
    if let inter = src.StyleInteraction {
      var activeClones = clones
      if !src.IsStyleFrozen {
        let resolvedClones = activeClones ?? Dictionary[Style, Style](ReferenceEqualityComparer.Instance)
        activeClones = resolvedClones
        if let selfStyle = ownerObj as Style? && !resolvedClones.ContainsKey(src) {
          resolvedClones[src] = selfStyle
        }
      }
      bd.BaseInteraction = inter.Clone(src.IsStyleFrozen, activeClones)
    } else {
      bd.BaseInteraction = nil
    }
  }

  internal func AppendEntriesFrom(src Style, clones Dictionary[Style, Style]? = nil) {
    CheckMutable()
    if let s = src.Entries() { ensureOwnEntries().AddRange(s) }
    if let i = src.StyleInteraction { ensureOwnInter().OverlayFrom(i, clones) }
  }

  internal func TryGetLastEntry(field StyleField, out entry StyleEntry) bool {
    if let own = ownEntries && tryGetLastFromList(own, field, out entry) { return true }
    if let bd = baseData, let b = bd.BaseEntries && tryGetLastFromList(b, field, out entry) { return true }
    entry = StyleEntry{}
    return false
  }

  private func tryVal(f StyleField, out e StyleEntry) bool -> TryGetLastEntry(f, out e) && !(e.Payload is PaintBinding)
  private func payloadOf(f StyleField) object? -> TryGetLastEntry(f, out var e) ? e.Payload : nil

  internal func GetLength(f StyleField) Length? -> tryVal(f, out var e) ? entryLength(e) : nil
  internal func GetColor(f StyleField) Color? ->
    tryVal(f, out var e) && e.A >= 0.0F ? Color.FromNormalized(e.A, e.B, e.C, e.D) : nil
  internal func GetScalar(f StyleField) float64? -> tryVal(f, out var e) ? float64(e.A) : nil
  internal func GetFloat64(f StyleField) float64? -> tryVal(f, out var e) ? entryFloat64(e) : nil
  internal func GetInt32(f StyleField) int32? ->
    tryVal(f, out var e) ? ((int32(e.A) << 16) | (int32(e.B) & int32(65535))) : nil
  internal func GetEnum[T struct](f StyleField) T? {
    if !tryVal(f, out var e) { return nil }
    var o = int32(e.A)
    return Unsafe.As[int32, T](ref o)
  }
  internal func GetObj[T class](f StyleField) T? -> payloadOf(f) as T?
  internal func GetText(f StyleField) string? -> payloadOf(f) as string?
  internal func GetPath(f StyleField) VectorPath? -> TryGetLastEntry(f, out var e) ? entryPath(e) : nil

  internal func GetEdges(sh StyleField, l StyleField) Edges? {
    let sv = sh != StyleField.Width ? GetLength(sh) : nil
    let (tv, rv, bv, lv) = (GetLength(StyleField(int32(l) + 1)), GetLength(StyleField(int32(l) + 2)),
      GetLength(StyleField(int32(l) + 3)), GetLength(l))
    if sv == nil && tv == nil && rv == nil && bv == nil && lv == nil { return nil }
    if let all = sv && tv == nil && rv == nil && bv == nil && lv == nil { return Edges(all) }
    return Edges.Only(tv ?? sv, rv ?? sv, bv ?? sv, lv ?? sv)
  }

  internal func GetBorderColors() Edges[Color]? {
    let (t, r, b, l) = (GetColor(StyleField.BorderTopColor), GetColor(StyleField.BorderRightColor),
      GetColor(StyleField.BorderBottomColor), GetColor(StyleField.BorderLeftColor))
    if t == nil && r == nil && b == nil && l == nil { return nil }
    var res = Edges[Color]{}
    if let v = t { res = res.withEdge(0, v) }
    if let v = r { res = res.withEdge(1, v) }
    if let v = b { res = res.withEdge(2, v) }
    if let v = l { res = res.withEdge(3, v) }
    return res
  }

  internal func GetTransform() Transform? {
    let (tx, ty) = (GetLength(StyleField.TransformTranslateX), GetLength(StyleField.TransformTranslateY))
    let (rot, sc) = (GetScalar(StyleField.TransformRotate), GetScalar(StyleField.TransformScale))
    let (sx, sy) = (GetScalar(StyleField.TransformScaleX), GetScalar(StyleField.TransformScaleY))
    let (kx, ky) = (GetScalar(StyleField.TransformSkewX), GetScalar(StyleField.TransformSkewY))
    if tx == nil && ty == nil && rot == nil && sc == nil
      && sx == nil && sy == nil && kx == nil && ky == nil { return nil }
    return Transform(tx ?? default(Length), ty ?? default(Length), rot ?? 0.0,
      sc ?? 1.0, sx ?? 1.0, sy ?? 1.0, kx ?? 0.0, ky ?? 0.0)
  }

  internal func GetBoxShadows() IReadOnlyList[BoxShadow]? ->
    payloadOf(StyleField.BoxShadows) is []BoxShadow arr ? Array.AsReadOnly(arr) : nil

  internal func GetTextShadows() IReadOnlyList[TextShadow]? {
    guard let arr = payloadOf(StyleField.TextShadows) as []?BoxShadow else { return nil }
    let items = [arr.Length]TextShadow
    for i in 0 ... arr.Length { items[i] = textShadowAt(arr, i) }
    return Array.AsReadOnly(items)
  }

  internal func GetShapeFill() Paint? {
    let hasC = tryVal(StyleField.ShapeFillColor, out var c)
    if TryGetLastEntry(StyleField.ShapeFillGradient, out var g) {
      if g.A > 0.5F { return Paint.CurrentColor.WithOpacity(float64(g.B)) }
      if let grad = g.Payload as Gradient? { return Paint(grad) }
    }
    return hasC ? Paint(Color.FromNormalized(c.A, c.B, c.C, c.D)) : nil
  }

  internal func GetShapeStroke() Stroke? {
    let hasW = TryGetLastEntry(StyleField.ShapeStrokeWidth, out var w)
    let hasC = tryVal(StyleField.ShapeStrokeColor, out var c)
    let hasM = TryGetLastEntry(StyleField.ShapeStrokeMeta, out var m)
    if !hasW && !hasC && !hasM { return nil }
    let bits = hasM ? int32(m.A) : 0
    let paint = (bits & 32) != 0 ? Paint.CurrentColor.WithOpacity(hasM ? float64(m.B) : 1.0)
      : (hasC ? Paint(Color.FromNormalized(c.A, c.B, c.C, c.D)) : Paint(Color.Transparent))
    let dashes = payloadOf(StyleField.DashIntervals) as DashPattern?
    return Stroke(paint, hasW ? float64(entryLength(w).Value) : 0.0, StrokeCap(bits & 3),
      StrokeJoin((bits >> 2) & 3), GetFloat64(StyleField.MiterLimit) ?? 4.0,
      VectorEffect((bits >> 4) & 1), dashes?.Intervals,
      GetFloat64(StyleField.DashOffset) ?? (dashes?.Offset ?? 0.0))
  }

  internal func Push(f StyleField, a float32, b float32 = 0.0F, c float32 = 0.0F, d float32 = 0.0F) {
    AddEntry(StyleEntry{ Field: f, A: a, B: b, C: c, D: d })
  }
  internal func PushLength(f StyleField, v Length, shorthand bool = false) { AddEntry(packLengthEntry(f, v, shorthand)) }
  internal func PushFloat64(f StyleField, v float64) { AddEntry(float64StyleEntry(f, v)) }
  private func pushColor(f StyleField, v Color) { Push(f, v.R01, v.G01, v.B01, v.A01) }
  private func checkedScalar(f StyleField, v float64) float32 {
    let packed = float32(v)
    if !Single.IsFinite(packed) { throw ArgumentOutOfRangeException(f.ToString()) }
    return packed
  }
  private func pushScalar(f StyleField, v float64) { Push(f, checkedScalar(f, v)) }

  internal func SetLength(f StyleField, v Length?, m int32 = 2) {
    CheckMutable()
    guard let a = v else {
      RemoveField(f)
      return
    }
    let gaps = f == StyleField.Gap && hasPart(StyleField.RowGap, StyleField.ColumnGap)
    pushCheckedLen(f, a, nil, nil, (m & 1) != 0, (m & 2) != 0, (m & 4) != 0)
    switch f {
      case StyleField.Gap { if gaps { partsLast(StyleField.RowGap, StyleField.ColumnGap) } }
      case StyleField.BorderRadius { partsLast(StyleField.BorderTopLeftRadius, StyleField.BorderBottomRightRadius) }
      case StyleField.Left, StyleField.Right { partsLast(StyleField.Start, StyleField.End) }
      case _ { }
    }
  }
  internal func SetEnum[T struct](f StyleField, v T?, max int32) {
    CheckMutable()
    if let a = v {
      var x = a
      let ord = Unsafe.As[T, int32](ref x)
      if ord < 0 || ord > max { throw ArgumentOutOfRangeException(f.ToString()) }
      Push(f, float32(ord))
    } else { RemoveField(f) }
  }
  internal func SetColor(f StyleField, v Color?) {
    CheckMutable()
    if let a = v { pushColor(f, a) } else { RemoveField(f) }
  }
  internal func SetNonNegScalar(f StyleField, v float64?) {
    CheckMutable()
    if let a = v {
      if !Double.IsFinite(a) || a < 0.0 { throw ArgumentOutOfRangeException(f.ToString()) }
      pushScalar(f, a)
    } else { RemoveField(f) }
  }
  internal func SetInt32(f StyleField, v int32?, nonNeg bool = false) {
    CheckMutable()
    if let a = v {
      if nonNeg && a < 0 { throw ArgumentOutOfRangeException(f.ToString()) }
      Push(f, float32(a >> 16), float32(a & int32(65535)))
    } else { RemoveField(f) }
  }

  private func hasPart(first StyleField, last StyleField) bool -> ownEntries?.HasAny(first, last) == true
  private func partsLast(first StyleField, last StyleField) {
    if hasPart(first, last) { ownEntries!!.PartsLast(first, last) }
  }
  private func pushShorthand(f StyleField, a float32) { AddEntry(StyleEntry{ Field: f, A: a, Shorthand: true }) }
  private func removeShorthand(first StyleField, last StyleField) {
    if ownEntries != nil { ensureOwnEntries().RemoveShorthand(first, last) }
  }

  private func removeRange(first StyleField, last StyleField) {
    for ord in int32(first) ... (int32(last) + 1) { RemoveField(StyleField(ord)) }
  }

  internal func SetEdgeGroup(v Edges?, sh StyleField, l StyleField, name string, neg bool, pct bool, edgeNames bool = false) {
    CheckMutable()
    let (t, r, b) = (StyleField(int32(l) + 1), StyleField(int32(l) + 2), StyleField(int32(l) + 3))
    if let a = v {
      let parts = hasPart(l, b)
      if a.Uniform && sh != StyleField.Width { pushCheckedLen(sh, a.UniformValue, name, nil, neg, pct, false) }
      else if a.Uniform && !edgeNames {
        for ord in int32(l) ... (int32(l) + 4) { pushCheckedLen(StyleField(ord), a.UniformValue, name, nil, neg, pct, false) }
      } else {
        if a.Uniform || a.HasTop { pushCheckedLen(t, a.Top, name, ".Top", neg, pct, false) }
        if a.Uniform || a.HasRight { pushCheckedLen(r, a.Right, name, ".Right", neg, pct, false) }
        if a.Uniform || a.HasBottom { pushCheckedLen(b, a.Bottom, name, ".Bottom", neg, pct, false) }
        if a.Uniform || a.HasLeft { pushCheckedLen(l, a.Left, name, ".Left", neg, pct, false) }
      }
      if parts { partsLast(l, b) }
      if ownEntries?.HasLogical != true { return }
      let start = switch l {
        case StyleField.MarginLeft: StyleField.MarginStart
        case StyleField.PaddingLeft: StyleField.PaddingStart
        case StyleField.Left: StyleField.Start
        case _: StyleField.BorderStartWidth
      }
      partsLast(start, StyleField(int32(start) + 1))
    } else {
      if sh != StyleField.Width { removeShorthand(sh, sh) }
      removeShorthand(l, b)
    }
  }

  internal func SetBorderColors(v Edges[Color]?) {
    CheckMutable()
    if let a = v {
      if a.Uniform {
        for ord in int32(StyleField.BorderLeftColor) ... (int32(StyleField.BorderBottomColor) + 1) {
          pushColor(StyleField(ord), a.UniformValue)
        }
      } else {
        if a.HasTop { pushColor(StyleField.BorderTopColor, a.Top) }
        if a.HasRight { pushColor(StyleField.BorderRightColor, a.Right) }
        if a.HasBottom { pushColor(StyleField.BorderBottomColor, a.Bottom) }
        if a.HasLeft { pushColor(StyleField.BorderLeftColor, a.Left) }
      }
      partsLast(StyleField.BorderStartColor, StyleField.BorderEndColor)
    } else { removeRange(StyleField.BorderLeftColor, StyleField.BorderBottomColor) }
  }

  internal func SetTransform(v Transform?) {
    CheckMutable()
    if let a = v {
      PushLength(StyleField.TransformTranslateX, a.TranslateX)
      PushLength(StyleField.TransformTranslateY, a.TranslateY)
      pushScalar(StyleField.TransformRotate, a.Rotate)
      pushScalar(StyleField.TransformScale, a.Scale)
      pushScalar(StyleField.TransformScaleX, a.ScaleX)
      pushScalar(StyleField.TransformScaleY, a.ScaleY)
      pushScalar(StyleField.TransformSkewX, a.SkewX)
      pushScalar(StyleField.TransformSkewY, a.SkewY)
    } else {
      removeRange(StyleField.TransformTranslateX, StyleField.TransformScale)
      removeRange(StyleField.TransformScaleX, StyleField.TransformSkewY)
    }
  }

  internal func SetShapeFill(v Paint?) {
    CheckMutable()
    guard let fill = v else {
      removeRange(StyleField.ShapeFillColor, StyleField.ShapeFillGradient)
      return
    }
    let cur = fill.IsCurrentColor
    pushColor(StyleField.ShapeFillColor, cur ? Color.Transparent : fill.Color)
    AddEntry(StyleEntry{
      Field: StyleField.ShapeFillGradient, A: cur ? 1.0F : 0.0F,
      B: cur ? fill.Color.A01 : 0.0F, Payload: fill.Gradient,
    })
  }

  internal func SetShapeStroke(v Stroke?) {
    CheckMutable()
    guard let stroke = v else {
      removeRange(StyleField.ShapeStrokeWidth, StyleField.ShapeStrokeColor)
      removeRange(StyleField.MiterLimit, StyleField.DashIntervals)
      RemoveField(StyleField.ShapeStrokeMeta)
      return
    }
    ensureOwnEntries().AddStroke(stroke)
  }

  internal func SetAnimated(v AnimatedStyle?) {
    CheckMutable()
    if let i = ownInteraction && i.Has(StyleInteractionData.FlagOwnAnimated) {
      if ownEntries != nil {
        if let prev = i.Animated { prev.RemoveFieldsFrom(ensureOwnEntries()) }
        else { ensureOwnEntries().RemovePaintBindings() }
      }
    } else if v == nil && ownEntries != nil { ensureOwnEntries().RemovePaintBindings() }
    if let i = optInter(StyleInteractionData.FlagOwnAnimated, v != nil) { i.Animated = v }
    if let anim = v { anim.EmitInto(ensureOwnEntries()) }
  }

  internal func SetScrollbar(f StyleField, v Scrollbar?) { SetPayload(f, v, true) }
  internal func SetScrollbarPair(v Scrollbar?) {
    CheckMutable()
    if let s = v {
      let parts = hasPart(StyleField.ScrollbarX, StyleField.ScrollbarY)
      AddEntry(StyleEntry{ Field: StyleField.ScrollbarX, Payload: s, Shorthand: true })
      AddEntry(StyleEntry{ Field: StyleField.ScrollbarY, Payload: s, Shorthand: true })
      if parts { partsLast(StyleField.ScrollbarX, StyleField.ScrollbarY) }
    } else { removeShorthand(StyleField.ScrollbarX, StyleField.ScrollbarY) }
  }
  internal func GetScrollbarPair() Scrollbar? ->
    GetObj[Scrollbar](StyleField.ScrollbarY) ?? GetObj[Scrollbar](StyleField.ScrollbarX)

  internal func SetFlex(v float64?) {
    CheckMutable()
    if let a = v {
      if !Double.IsFinite(a) || a < 0.0 { throw ArgumentOutOfRangeException("Flex") }
      let grow = checkedScalar(StyleField.FlexGrow, a)
      let list = ensureOwnEntries()
      let parts = list.HasAny(StyleField.FlexGrow, StyleField.FlexBasis)
      list.Add(StyleEntry{ Field: StyleField.FlexGrow, A: grow, Shorthand: true })
      list.Add(StyleEntry{ Field: StyleField.FlexShrink, A: 1.0F, B: 1.0F, Shorthand: true })
      list.Add(StyleEntry{ Field: StyleField.FlexBasis, B: float32(int32(LengthUnit.Px)), Shorthand: true })
      if parts { list.PartsLast(StyleField.FlexGrow, StyleField.FlexBasis) }
    } else { removeShorthand(StyleField.FlexGrow, StyleField.FlexBasis) }
  }

  internal func GetOverflow() Overflow? {
    let (x, y) = (GetEnum[Overflow](StyleField.OverflowX), GetEnum[Overflow](StyleField.OverflowY))
    return if let xv = x, let yv = y && xv == yv { xv } else { y ?? x }
  }

  internal func SetOverflow(v Overflow?) {
    CheckMutable()
    if let a = v {
      let ord = int32(a)
      if ord < 0 || ord > int32(Overflow.Scroll) { throw ArgumentOutOfRangeException("Overflow") }
      let parts = hasPart(StyleField.OverflowX, StyleField.OverflowY)
      pushShorthand(StyleField.OverflowX, float32(ord))
      pushShorthand(StyleField.OverflowY, float32(ord))
      if parts { partsLast(StyleField.OverflowX, StyleField.OverflowY) }
    } else { removeShorthand(StyleField.OverflowX, StyleField.OverflowY) }
  }

  internal func SetPayload(f StyleField, p object?, opt bool = false) {
    CheckMutable()
    if !opt || p != nil { AddEntry(StyleEntry{ Field: f, Payload: p }) } else { RemoveField(f) }
  }

  internal func SetClamp(f StyleField, v float64?, max float64) {
    CheckMutable()
    if let a = v {
      if !motionFinite(a) { throw ArgumentOutOfRangeException(f.ToString()) }
      pushScalar(f, Math.Clamp(a, 0.0, max))
    } else { RemoveField(f) }
  }

  internal func SetF64(f StyleField, v float64?, max float64 = Double.PositiveInfinity) {
    CheckMutable()
    if let a = v {
      if !motionFiniteFloat32(a) || a < 0.0 || a > max {
        throw ArgumentOutOfRangeException(f.ToString())
      }
      PushFloat64(f, a)
    } else { RemoveField(f) }
  }

  internal func SetClipPath(v VectorPath?) {
    CheckMutable()
    if let a = v {
      if a.CommandCount != 0 && !PathGeometry.For(a).HasFillContour {
        throw ArgumentException("ClipPath must contain a non-empty contour", "ClipPath")
      }
      AddEntry(StyleEntry{ Field: StyleField.ClipPath, Payload: a.payload })
    } else { RemoveField(StyleField.ClipPath) }
  }

  internal func SetTransformOrigin(f StyleField, v Length?) {
    CheckMutable()
    if let a = v { PushLength(f, normalizeTransformOrigin(a, f.ToString())) } else { RemoveField(f) }
  }

  internal func GetBoxShadow() BoxShadow? -> if let l = GetBoxShadows() && l.Count > 0 { l[0] } else { nil }
  internal func SetBoxShadow(v BoxShadow?) {
    SetPayload(StyleField.BoxShadows, if let a = v { singleBoxShadow(a) } else { nil }, true)
  }
  internal func SetBoxShadows(v IReadOnlyList[BoxShadow]?) {
    SetPayload(StyleField.BoxShadows, if let a = v { copyBoxShadows(a) } else { nil }, true)
  }
  internal func GetTextShadow() TextShadow? -> if let l = GetTextShadows() && l.Count > 0 { l[0] } else { nil }
  internal func SetTextShadow(v TextShadow?) {
    SetPayload(StyleField.TextShadows, if let a = v { singleTextShadow(a) } else { nil }, true)
  }
  internal func SetTextShadows(v IReadOnlyList[TextShadow]?) {
    SetPayload(StyleField.TextShadows, if let a = v { copyTextShadows(a) } else { nil }, true)
  }

  internal func SetLanguage(v string?) {
    if let a = v && (a.Length > 64 || a.IndexOf('\0') >= 0) {
      CheckMutable()
      throw ArgumentException("Language must fit a 64-character language tag", "Language")
    }
    SetPayload(StyleField.Language, v, true)
  }

  internal func SetTextStrokeWidth(v Length?) {
    SetLength(StyleField.TextStrokeWidth, if let a = v { (a.Unit == LengthUnit.Unset ? Length.Px(0) : a) } else { nil }, 0)
  }

  internal func SetState(bit uint16, v Style?) {
    CheckMutable()
    guard let i = optInter(bit, v != nil) else { return }
    if bit == StyleInteractionData.FlagHoverStyle { i.HoverStyle = v }
    else if bit == StyleInteractionData.FlagActiveStyle { i.ActiveStyle = v }
    else if bit == StyleInteractionData.FlagFocusStyle { i.FocusStyle = v }
    else { i.DisabledStyle = v }
  }

  internal func SetTrMs(delay bool, v TimeSpan?, name string) {
    CheckMutable()
    var packed = 0.0F
    if let span = v {
      let ms = span.TotalMilliseconds
      if !motionFinite(ms) { throw ArgumentOutOfRangeException(name) }
      let raw = float32(ms < 0.0 ? 0.0 : ms)
      packed = Single.IsInfinity(raw) ? Single.MaxValue : raw
    }
    if let i = optInter(delay ? StyleInteractionData.FlagTransitionDelayMs : StyleInteractionData.FlagTransitionMs, v != nil) {
      if delay { i.TransitionDelayMs = packed } else { i.TransitionMs = packed }
    }
  }

  internal func GetTrMs(bit uint16) TimeSpan? ->
    if let i = StyleInteraction && i.Has(bit) {
      TimeSpan.FromMilliseconds(float64(bit == StyleInteractionData.FlagTransitionMs ? i.TransitionMs : i.TransitionDelayMs))
    } else { nil }

  internal func GetTransitionEasing() Easing? ->
    if let i = StyleInteraction && i.Has(StyleInteractionData.FlagTransitionEasing) { i.TransitionEasing } else { nil }
  internal func SetTransitionEasing(v Easing?) {
    CheckMutable()
    if let a = v && (int32(a) < 0 || int32(a) > 3) { throw ArgumentOutOfRangeException("TransitionEasing") }
    if let i = optInter(StyleInteractionData.FlagTransitionEasing, v != nil) { i.TransitionEasing = v ?? Easing.Linear }
  }

  internal func GetTransitionProperties() IReadOnlyList[TransitionProperty]? ->
    if let i = StyleInteraction && i.Has(StyleInteractionData.FlagTransitionSelection) {
      Array.AsReadOnly(transitionSelectionProperties(i.TransitionSelection))
    } else { nil }
  internal func SetTransitionProperties(v IReadOnlyList[TransitionProperty]?) {
    CheckMutable()
    let sel = if let a = v { makeTransitionSelectionList(a) } else { allTransitionSelection() }
    if let i = optInter(StyleInteractionData.FlagTransitionSelection, v != nil) { i.TransitionSelection = sel }
  }

  internal func GetLayoutTransition() LayoutTransition? ->
    if let i = StyleInteraction && i.Has(StyleInteractionData.FlagLayoutTransition) { i.LayoutTransition } else { nil }
  internal func SetLayoutTransition(v LayoutTransition?) {
    CheckMutable()
    if let next = v && !validLayoutTransition(next) { throw ArgumentOutOfRangeException("LayoutTransition") }
    if let i = optInter(StyleInteractionData.FlagLayoutTransition, v != nil) { i.LayoutTransition = v }
  }

  /// Adds a length. name is the edge shorthand that writes it, or nil for a value set by its own name.
  private func pushCheckedLen(field StyleField, v Length, name string?, suffix string?, neg bool, pct bool, auto bool) {
    // Every field takes these.
    if v.Unit == LengthUnit.Px && v.Value >= 0.0F && v.IsFinite {
      PushLength(field, v, name != nil)
      return
    }
    if v.Unit == LengthUnit.Unset {
      PushLength(field, field == StyleField.FontSize ? Length.Px(16) : v, name != nil)
      return
    }
    let bad = !v.IsFinite
      || (v.IsIntrinsic
        ? ((field > StyleField.MaxHeight && field != StyleField.FlexBasis)
          || (v.Unit == LengthUnit.FitContent && !neg && v.Value < 0.0F))
        : ((v.Unit == LengthUnit.Auto && !auto) || (v.Unit == LengthUnit.Percent && !pct)
          || (v.IsRelative && !pct && (field != StyleField.FontSize || (v.Unit != LengthUnit.Em && v.Unit != LengthUnit.Rem)))
          || (!neg && v.HasMagnitude && v.Value < 0.0F)))
    if bad {
      let param = if let baseName = name { suffix != nil ? baseName + suffix : baseName } else { field.ToString() }
      throw ArgumentOutOfRangeException(param)
    }
    PushLength(field, v, name != nil)
  }

  internal func TryGetTextStyle(out properties TextStyleProperties) bool {
    properties = TextStyleProperties{}
    guard let values = Entries() else { return true }
    var family string?
    var (size, weight) = (float64?(nil), float64?(nil))
    var (fontStyle, deco) = (FontStyle?(nil), TextDecoration?(nil))
    var (color, bg) = (Color?(nil), Color?(nil))
    var c = values.Cursor()
    while c.MoveNext() {
      let e = c.Current
      if e.Payload is PaintBinding { return false }
      switch e.Field {
        case StyleField.FontFamily { family = entryText(e) }
        case StyleField.FontSize {
          if int32(e.B) != int32(LengthUnit.Px) { return false }
          size = float64(e.A)
        }
        case StyleField.FontWeight { weight = float64(e.A) }
        case StyleField.FontStyle { fontStyle = FontStyle(int32(e.A)) }
        case StyleField.Color { color = Color.FromNormalized(e.A, e.B, e.C, e.D) }
        case StyleField.TextDecoration { deco = TextDecoration(int32(e.A)) }
        case StyleField.BackgroundColor { bg = Color.FromNormalized(e.A, e.B, e.C, e.D) }
        case _ { return false }
      }
    }
    properties = TextStyleProperties(family, size, weight, fontStyle, color, deco, bg)
    return true
  }
}

private func tryGetLastFromList(list StyleEntries, field StyleField, out entry StyleEntry) bool {
  let ord = int32(field)
  if (ord < 128 && !list.FieldMask.Has(field)) || (ord >= 128 && !list.HasShorthand && !list.HasLogical) {
    entry = StyleEntry{}
    return false
  }
  var i = list.Count - 1
  while i >= 0 {
    let cur = list.At(i)
    if cur.Field == field {
      entry = cur
      return true
    }
    i--
  }
  entry = StyleEntry{}
  return false
}

internal func mergeStateStyle(existing Style?, incoming Style, clones Dictionary[Style, Style]? = nil) Style {
  if let prior = existing && !incoming.ResetsBase {
    let activeClones = clones ?? Dictionary[Style, Style](ReferenceEqualityComparer.Instance)
    if activeClones.TryGetValue(incoming, out var seen) { return seen }
    let m = Style(prior, activeClones)
    activeClones[incoming] = m
    m.storage.AppendEntriesFrom(incoming, activeClones)
    return m
  }
  if incoming.IsStyleFrozen { return incoming }
  if let seenMap = clones && seenMap.TryGetValue(incoming, out var seen) { return seen }
  let activeClones = clones ?? Dictionary[Style, Style](ReferenceEqualityComparer.Instance)
  return Style(incoming, activeClones)
}

/// Collects ordered layout, paint, and text declarations.
/// Use BasedOn to copy reusable declarations.
public open class Style {
  internal var storage StyleStorage

  internal prop ResetsBase bool { get -> storage.ResetsBase }
  internal prop IsStyleFrozen bool { get -> storage.IsStyleFrozen }
  internal prop StyleInteraction StyleInteractionData? { get -> storage.StyleInteraction }
  internal prop TransitionSelection StyleMask {
    get -> storage.StyleInteraction?.TransitionSelection ?? allTransitionSelection()
  }

  internal open func FreezeStyle(owner Type, depth int32 = 0) { storage.FreezeStyle(owner, depth) }
  internal func CheckMutable() { storage.CheckMutable() }
  internal func Entries() StyleEntries? -> storage.Entries()
  internal open func onEntriesMutated() { }
  internal func initSharedEntries(sharedBase StyleEntries) { storage.InitSharedEntries(sharedBase) }
  internal func addEntry(value StyleEntry) {
    storage.AddEntry(value)
    onEntriesMutated()
  }
  internal func TryGetTextStyle(out props TextStyleProperties) bool -> storage.TryGetTextStyle(out props)

  private prop styleInteraction StyleInteractionData? { get -> storage.StyleInteraction }
  private func getLength(f StyleField) Length? -> storage.GetLength(f)
  private func getColor(f StyleField) Color? -> storage.GetColor(f)
  private func getScalar(f StyleField) float64? -> storage.GetScalar(f)
  private func getFloat(f StyleField) float64? -> storage.GetFloat64(f)
  private func getEnum[T struct](f StyleField) T? -> storage.GetEnum[T](f)
  private func setLength(f StyleField, v Length?, m int32 = 2) { storage.SetLength(f, v, m) }
  private func setColor(f StyleField, v Color?) { storage.SetColor(f, v) }
  private func setScalar(f StyleField, v float64?) { storage.SetNonNegScalar(f, v) }
  private func setEnum[T struct](f StyleField, v T?, max int32) { storage.SetEnum(f, v, max) }

  shared {
    private let none Style = createNone()
    /// Gets a style with no declarations that removes an inherited style.
    public prop None Style { get -> none }

    private func createNone() Style {
      let style = Style()
      style.storage.ResetsBase = true
      style.FreezeStyle(typeof(Style))
      return style
    }
  }

  /// Creates an empty style declaration sink.
  public init() { storage.ownerObj = this }

  /// Creates a style initialized with copies of another style's declarations.
  public init(basedOn Style) {
    ArgumentNullException.ThrowIfNull(basedOn, "basedOn")
    storage.ownerObj = this
    BasedOn = basedOn
  }

  internal init(basedOn Style, clones Dictionary[Style, Style]) {
    storage.ownerObj = this
    clones[basedOn] = this
    storage.SetBasedOn(basedOn, clones)
  }

  /// Returns a new style with the declarations of another style on top of the declarations of this style.
  /// Neither style changes. The new style accepts more declarations, which go on top of both.
  /// @param over The style on top. Null adds nothing and Style.None removes every declaration.
  public func With(over Style?) Style -> Style(over != nil ? mergeStateStyle(this, over) : this)

  /// Gets or sets the base style whose declarations apply beneath this style's own declarations.
  public open prop BasedOn Style? { get -> storage.BasedOn set -> storage.SetBasedOn(value) }
  /// Gets or sets the preferred width.
  public prop Width Length? { get -> getLength(StyleField.Width) set -> setLength(StyleField.Width, value, 6) }
  /// Gets or sets the preferred height.
  public prop Height Length? { get -> getLength(StyleField.Height) set -> setLength(StyleField.Height, value, 6) }
  /// Gets or sets the minimum width.
  public prop MinWidth Length? { get -> getLength(StyleField.MinWidth) set -> setLength(StyleField.MinWidth, value) }
  /// Gets or sets the minimum height.
  public prop MinHeight Length? { get -> getLength(StyleField.MinHeight) set -> setLength(StyleField.MinHeight, value) }
  /// Gets or sets the maximum width.
  public prop MaxWidth Length? { get -> getLength(StyleField.MaxWidth) set -> setLength(StyleField.MaxWidth, value) }
  /// Gets or sets the maximum height.
  public prop MaxHeight Length? { get -> getLength(StyleField.MaxHeight) set -> setLength(StyleField.MaxHeight, value) }
  /// Gets or sets the preferred width-to-height ratio.
  public prop AspectRatio float64? { get -> getScalar(StyleField.AspectRatio) set -> setScalar(StyleField.AspectRatio, value) }
  /// Gets or sets padding in CSS top, right, bottom, left order.
  public prop Padding Edges? {
    get -> storage.GetEdges(StyleField.Padding, StyleField.PaddingLeft)
    set -> storage.SetEdgeGroup(value, StyleField.Padding, StyleField.PaddingLeft, "Padding", false, true) }
  /// Gets or sets padding at the inline start edge.
  public prop PaddingStart Length? { get -> getLength(StyleField.PaddingStart) set -> setLength(StyleField.PaddingStart, value) }
  /// Gets or sets padding at the inline end edge.
  public prop PaddingEnd Length? { get -> getLength(StyleField.PaddingEnd) set -> setLength(StyleField.PaddingEnd, value) }
  /// Gets or sets margins in CSS top, right, bottom, left order.
  public prop Margin Edges? {
    get -> storage.GetEdges(StyleField.Margin, StyleField.MarginLeft)
    set -> storage.SetEdgeGroup(value, StyleField.Margin, StyleField.MarginLeft, "Margin", true, true) }
  /// Gets or sets the margin at the inline start edge.
  public prop MarginStart Length? { get -> getLength(StyleField.MarginStart) set -> setLength(StyleField.MarginStart, value, 3) }
  /// Gets or sets the margin at the inline end edge.
  public prop MarginEnd Length? { get -> getLength(StyleField.MarginEnd) set -> setLength(StyleField.MarginEnd, value, 3) }
  /// Gets or sets the gap between rows and columns.
  public prop Gap Length? { get -> getLength(StyleField.Gap) set -> setLength(StyleField.Gap, value) }
  /// Gets or sets the gap between rows.
  public prop RowGap Length? { get -> getLength(StyleField.RowGap) set -> setLength(StyleField.RowGap, value) }
  /// Gets or sets the gap between columns.
  public prop ColumnGap Length? { get -> getLength(StyleField.ColumnGap) set -> setLength(StyleField.ColumnGap, value) }
  /// Gets or sets the main-axis direction.
  public prop FlexDirection FlexDirection? {
    get -> getEnum[FlexDirection](StyleField.FlexDirection) set -> setEnum(StyleField.FlexDirection, value, 3) }
  /// Gets or sets whether items wrap onto multiple lines.
  public prop FlexWrap FlexWrap? { get -> getEnum[FlexWrap](StyleField.FlexWrap) set -> setEnum(StyleField.FlexWrap, value, 2) }
  /// Gets or sets main-axis item distribution.
  public prop JustifyContent JustifyContent? {
    get -> getEnum[JustifyContent](StyleField.JustifyContent) set -> setEnum(StyleField.JustifyContent, value, 5) }
  /// Gets or sets cross-axis alignment for child items.
  public prop AlignItems AlignItems? { get -> getEnum[AlignItems](StyleField.AlignItems) set -> setEnum(StyleField.AlignItems, value, 4) }
  /// Gets or sets this item's cross-axis alignment.
  public prop AlignSelf AlignSelf? { get -> getEnum[AlignSelf](StyleField.AlignSelf) set -> setEnum(StyleField.AlignSelf, value, 5) }
  /// Gets or sets cross-axis line distribution.
  public prop AlignContent AlignContent? {
    get -> getEnum[AlignContent](StyleField.AlignContent) set -> setEnum(StyleField.AlignContent, value, 5) }
  /// Gets or sets grow to this factor, shrink to 1, and basis to 0.
  public prop Flex float64? { get -> getScalar(StyleField.FlexGrow) set -> storage.SetFlex(value) }
  /// Gets or sets the flex grow factor.
  public prop FlexGrow float64? { get -> getScalar(StyleField.FlexGrow) set -> setScalar(StyleField.FlexGrow, value) }
  /// Gets or sets the flex shrink factor.
  public prop FlexShrink float64? { get -> getScalar(StyleField.FlexShrink) set -> setScalar(StyleField.FlexShrink, value) }
  /// Gets or sets the initial main-axis size.
  public prop FlexBasis Length? { get -> getLength(StyleField.FlexBasis) set -> setLength(StyleField.FlexBasis, value, 6) }
  /// Gets or sets relative, absolute, or static positioning.
  public prop Position PositionType? { get -> getEnum[PositionType](StyleField.Position) set -> setEnum(StyleField.Position, value, 2) }
  /// Gets or sets position offsets in CSS top, right, bottom, left order.
  public prop Inset Edges? {
    get -> storage.GetEdges(StyleField.Width, StyleField.Left)
    set -> storage.SetEdgeGroup(value, StyleField.Width, StyleField.Left, "Inset", true, true, true) }
  /// Gets or sets the left position offset.
  public prop Left Length? { get -> getLength(StyleField.Left) set -> setLength(StyleField.Left, value, 3) }
  /// Gets or sets the inline start position offset.
  public prop Start Length? { get -> getLength(StyleField.Start) set -> setLength(StyleField.Start, value, 3) }
  /// Gets or sets the top position offset.
  public prop Top Length? { get -> getLength(StyleField.Top) set -> setLength(StyleField.Top, value, 3) }
  /// Gets or sets the right position offset.
  public prop Right Length? { get -> getLength(StyleField.Right) set -> setLength(StyleField.Right, value, 3) }
  /// Gets or sets the inline end position offset.
  public prop End Length? { get -> getLength(StyleField.End) set -> setLength(StyleField.End, value, 3) }
  /// Gets or sets the bottom position offset.
  public prop Bottom Length? { get -> getLength(StyleField.Bottom) set -> setLength(StyleField.Bottom, value, 3) }
  /// Gets or sets whether the element participates in layout.
  public prop Display Display? { get -> getEnum[Display](StyleField.Display) set -> setEnum(StyleField.Display, value, 1) }
  /// Gets or sets the inherited inline direction used by layout and logical edges.
  public prop Direction Direction? { get -> getEnum[Direction](StyleField.Direction) set -> setEnum(StyleField.Direction, value, 2) }
  /// Gets or sets whether this element and its descendants paint and receive input.
  public prop Visibility Visibility? { get -> getEnum[Visibility](StyleField.Visibility) set -> setEnum(StyleField.Visibility, value, 1) }
  /// Gets or sets this element's stacking order among direct siblings.
  public prop ZIndex int32? { get -> storage.GetInt32(StyleField.ZIndex) set -> storage.SetInt32(StyleField.ZIndex, value) }
  /// Gets or sets overflow handling on both axes.
  public prop Overflow Overflow? { get -> storage.GetOverflow() set -> storage.SetOverflow(value) }
  /// Gets or sets horizontal overflow handling.
  public prop OverflowX Overflow? { get -> getEnum[Overflow](StyleField.OverflowX) set -> setEnum(StyleField.OverflowX, value, 2) }
  /// Gets or sets vertical overflow handling.
  public prop OverflowY Overflow? { get -> getEnum[Overflow](StyleField.OverflowY) set -> setEnum(StyleField.OverflowY, value, 2) }
  /// Gets or sets linear alpha-fade widths at the inner edges of clipped or scrolled content.
  public prop OverflowFade Edges? {
    get -> storage.GetEdges(StyleField.Width, StyleField.OverflowFadeLeft)
    set -> storage.SetEdgeGroup(value, StyleField.Width, StyleField.OverflowFadeLeft, "OverflowFade", false, true) }
  /// Gets or sets scrollbar presentation on both axes.
  public prop Scrollbar Scrollbar? { get -> storage.GetScrollbarPair() set -> storage.SetScrollbarPair(value) }
  /// Gets or sets horizontal scrollbar presentation.
  public prop ScrollbarX Scrollbar? {
    get -> storage.GetObj[Scrollbar](StyleField.ScrollbarX) set -> storage.SetScrollbar(StyleField.ScrollbarX, value) }
  /// Gets or sets vertical scrollbar presentation.
  public prop ScrollbarY Scrollbar? {
    get -> storage.GetObj[Scrollbar](StyleField.ScrollbarY) set -> storage.SetScrollbar(StyleField.ScrollbarY, value) }
  /// Gets or sets the inherited system pointer cursor.
  public prop Cursor Cursor? { get -> getEnum[Cursor](StyleField.Cursor) set -> setEnum(StyleField.Cursor, value, 20) }
  /// Gets or sets the background color.
  public prop BackgroundColor Color? { get -> getColor(StyleField.BackgroundColor) set -> setColor(StyleField.BackgroundColor, value) }
  /// Gets or sets the background gradient.
  public prop BackgroundGradient Gradient? {
    get -> storage.GetObj[Gradient](StyleField.BackgroundGradient)
    set -> storage.SetPayload(StyleField.BackgroundGradient, value, true) }
  /// Gets or sets the background image source.
  public prop BackgroundImageSource ImageSource? {
    get -> storage.GetObj[ImageSource](StyleField.BackgroundImageSource)
    set -> storage.SetPayload(StyleField.BackgroundImageSource, value, true) }
  /// Gets or sets how the background image fits its border box.
  public prop BackgroundImageFit ContentFit? {
    get -> getEnum[ContentFit](StyleField.BackgroundImageFit) set -> setEnum(StyleField.BackgroundImageFit, value, 3) }
  /// Gets or sets a vector path with a contour that clips this element and its descendants.
  public prop ClipPath VectorPath? { get -> storage.GetPath(StyleField.ClipPath) set -> storage.SetClipPath(value) }
  /// Gets or sets how ClipPath maps into the element border box.
  public prop ClipPathFit ContentFit? {
    get -> getEnum[ContentFit](StyleField.ClipPathFit) set -> setEnum(StyleField.ClipPathFit, value, 3) }
  /// Gets or sets the fill rule used by ClipPath.
  public prop ClipPathFillRule FillRule? {
    get -> getEnum[FillRule](StyleField.ClipPathFillRule) set -> setEnum(StyleField.ClipPathFillRule, value, 1) }
  /// Gets or sets the radius of all border corners.
  public prop BorderRadius Length? { get -> getLength(StyleField.BorderRadius) set -> setLength(StyleField.BorderRadius, value, 0) }
  /// Gets or sets the top-left border radius.
  public prop BorderTopLeftRadius Length? {
    get -> getLength(StyleField.BorderTopLeftRadius) set -> setLength(StyleField.BorderTopLeftRadius, value, 0) }
  /// Gets or sets the top-right border radius.
  public prop BorderTopRightRadius Length? {
    get -> getLength(StyleField.BorderTopRightRadius) set -> setLength(StyleField.BorderTopRightRadius, value, 0) }
  /// Gets or sets the bottom-left border radius.
  public prop BorderBottomLeftRadius Length? {
    get -> getLength(StyleField.BorderBottomLeftRadius) set -> setLength(StyleField.BorderBottomLeftRadius, value, 0) }
  /// Gets or sets the bottom-right border radius.
  public prop BorderBottomRightRadius Length? {
    get -> getLength(StyleField.BorderBottomRightRadius) set -> setLength(StyleField.BorderBottomRightRadius, value, 0) }
  /// Gets or sets box border widths in CSS top, right, bottom, left order.
  public prop BorderWidth Edges? {
    get -> storage.GetEdges(StyleField.Width, StyleField.BorderLeftWidth)
    set -> storage.SetEdgeGroup(value, StyleField.Width, StyleField.BorderLeftWidth, "BorderWidth", false, false) }
  /// Gets or sets the box border width at the inline start edge.
  public prop BorderStartWidth Length? {
    get -> getLength(StyleField.BorderStartWidth) set -> setLength(StyleField.BorderStartWidth, value, 0) }
  /// Gets or sets the box border width at the inline end edge.
  public prop BorderEndWidth Length? { get -> getLength(StyleField.BorderEndWidth) set -> setLength(StyleField.BorderEndWidth, value, 0) }
  /// Gets or sets box border colors in CSS top, right, bottom, left order.
  public prop BorderColor Edges[Color]? {
    get -> storage.GetBorderColors() set -> storage.SetBorderColors(value) }
  /// Gets or sets the box border color at the inline start edge.
  public prop BorderStartColor Color? { get -> getColor(StyleField.BorderStartColor) set -> setColor(StyleField.BorderStartColor, value) }
  /// Gets or sets the box border color at the inline end edge.
  public prop BorderEndColor Color? { get -> getColor(StyleField.BorderEndColor) set -> setColor(StyleField.BorderEndColor, value) }
  /// Gets or sets how box border edges paint.
  public prop BorderStyle BorderStyle? {
    get -> getEnum[BorderStyle](StyleField.BorderStyle) set -> setEnum(StyleField.BorderStyle, value, 2) }
  /// Gets or sets the non-negative thickness of the box outline.
  public prop OutlineWidth Length? { get -> getLength(StyleField.OutlineWidth) set -> setLength(StyleField.OutlineWidth, value, 0) }
  /// Gets or sets the color of the box outline.
  public prop OutlineColor Color? { get -> getColor(StyleField.OutlineColor) set -> setColor(StyleField.OutlineColor, value) }
  /// Gets or sets the signed offset of the box outline from the border edge.
  public prop OutlineOffset Length? { get -> getLength(StyleField.OutlineOffset) set -> setLength(StyleField.OutlineOffset, value, 1) }
  /// Gets or sets opacity from 0 through 1.
  public prop Opacity float64? { get -> getScalar(StyleField.Opacity) set -> storage.SetClamp(StyleField.Opacity, value, 1.0) }
  /// Gets or sets the Gaussian backdrop blur radius from 0 through 64 pixels.
  public prop BackdropBlur float64? {
    get -> getScalar(StyleField.BackdropBlur) set -> storage.SetClamp(StyleField.BackdropBlur, value, 64.0) }
  /// Gets or sets how this element and its descendants composite with the backdrop.
  public prop BlendMode BlendMode? { get -> getEnum[BlendMode](StyleField.BlendMode) set -> setEnum(StyleField.BlendMode, value, 15) }
  /// Gets or sets a layout-neutral fragment shader over the element and its retained subtree.
  public prop Shader Shader? {
    get -> storage.GetObj[Shader](StyleField.Shader) set -> storage.SetPayload(StyleField.Shader, value, true) }
  /// Gets or sets a layout-neutral 2D transform for this element and its descendants.
  public prop Transform Transform? { get -> storage.GetTransform() set -> storage.SetTransform(value) }
  /// Gets or sets the horizontal transform origin.
  public prop TransformOriginX Length? {
    get -> getLength(StyleField.TransformOriginX) set -> storage.SetTransformOrigin(StyleField.TransformOriginX, value) }
  /// Gets or sets the vertical transform origin.
  public prop TransformOriginY Length? {
    get -> getLength(StyleField.TransformOriginY) set -> storage.SetTransformOrigin(StyleField.TransformOriginY, value) }
  /// Gets or sets one outer or inset shadow as a one-item shadow stack.
  public prop BoxShadow BoxShadow? { get -> storage.GetBoxShadow() set -> storage.SetBoxShadow(value) }
  /// Gets or sets the front-to-back shadow stack.
  public prop BoxShadows IReadOnlyList[BoxShadow]? {
    get -> storage.GetBoxShadows() set -> storage.SetBoxShadows(value) }
  /// Gets or sets one inherited text shadow as a one-item shadow stack.
  public prop TextShadow TextShadow? { get -> storage.GetTextShadow() set -> storage.SetTextShadow(value) }
  /// Gets or sets the inherited front-to-back text shadow stack.
  public prop TextShadows IReadOnlyList[TextShadow]? {
    get -> storage.GetTextShadows() set -> storage.SetTextShadows(value) }
  /// Gets or sets preferred font family names.
  public prop FontFamily string? {
    get -> storage.GetText(StyleField.FontFamily) set -> storage.SetPayload(StyleField.FontFamily, value, true) }
  /// Gets or sets the inherited BCP 47 language used for text shaping.
  public prop Language string? { get -> storage.GetText(StyleField.Language) set -> storage.SetLanguage(value) }
  /// Gets or sets the font size.
  public prop FontSize Length? { get -> getLength(StyleField.FontSize) set -> setLength(StyleField.FontSize, value, 0) }
  /// Gets or sets the text color.
  public prop Color Color? { get -> getColor(StyleField.Color) set -> setColor(StyleField.Color, value) }
  /// Gets or sets the inherited non-negative glyph stroke width.
  public prop TextStrokeWidth Length? {
    get -> getLength(StyleField.TextStrokeWidth) set -> storage.SetTextStrokeWidth(value) }
  /// Gets or sets the inherited glyph stroke color.
  public prop TextStrokeColor Color? { get -> getColor(StyleField.TextStrokeColor) set -> setColor(StyleField.TextStrokeColor, value) }
  /// Gets or sets the font weight.
  public prop FontWeight float64? { get -> getScalar(StyleField.FontWeight) set -> setScalar(StyleField.FontWeight, value) }
  /// Gets or sets the font style.
  public prop FontStyle FontStyle? { get -> getEnum[FontStyle](StyleField.FontStyle) set -> setEnum(StyleField.FontStyle, value, 1) }
  /// Gets or sets added spacing between letters.
  public prop LetterSpacing Length? { get -> getLength(StyleField.LetterSpacing) set -> setLength(StyleField.LetterSpacing, value, 1) }
  /// Gets or sets the line height multiplier.
  public prop LineHeight float64? { get -> getScalar(StyleField.LineHeight) set -> setScalar(StyleField.LineHeight, value) }
  /// Gets or sets horizontal text alignment.
  public prop TextAlign TextAlign? { get -> getEnum[TextAlign](StyleField.TextAlign) set -> setEnum(StyleField.TextAlign, value, 4) }
  /// Gets or sets the inherited lines painted with text.
  public prop TextDecoration TextDecoration? {
    get -> getEnum[TextDecoration](StyleField.TextDecoration) set -> setEnum(StyleField.TextDecoration, value, 3) }
  /// Gets or sets whether static text wraps at soft-wrap opportunities.
  public prop TextWrap TextWrap? { get -> getEnum[TextWrap](StyleField.TextWrap) set -> setEnum(StyleField.TextWrap, value, 1) }
  /// Gets or sets how overflowing static text is trimmed.
  public prop TextTrimming TextTrimming? {
    get -> getEnum[TextTrimming](StyleField.TextTrimming) set -> setEnum(StyleField.TextTrimming, value, 2) }
  /// Gets or sets the maximum visual lines in static Text.
  public prop TextMaxLines int32? {
    get -> storage.GetInt32(StyleField.TextMaxLines) set -> storage.SetInt32(StyleField.TextMaxLines, value, true) }
  /// Gets or sets inherited invariant casing for static Text.
  public prop TextTransform TextTransform? {
    get -> getEnum[TextTransform](StyleField.TextTransform) set -> setEnum(StyleField.TextTransform, value, 2) }
  /// Gets or sets the selection highlight color for text elements.
  public prop SelectionColor Color? { get -> getColor(StyleField.SelectionColor) set -> setColor(StyleField.SelectionColor, value) }
  /// Gets or sets the placeholder text color.
  public prop PlaceholderColor Color? { get -> getColor(StyleField.PlaceholderColor) set -> setColor(StyleField.PlaceholderColor, value) }
  /// Gets or sets the editor caret color.
  public prop CaretColor Color? { get -> getColor(StyleField.CaretColor) set -> setColor(StyleField.CaretColor, value) }
  /// Gets or sets the line-number gutter color for TextEditor.
  public prop LineNumberColor Color? { get -> getColor(StyleField.LineNumberColor) set -> setColor(StyleField.LineNumberColor, value) }
  /// Gets or sets the current-line highlight color for TextEditor.
  public prop CurrentLineColor Color? { get -> getColor(StyleField.CurrentLineColor) set -> setColor(StyleField.CurrentLineColor, value) }
  /// Gets or sets the full-window scrim color for Portal.
  public prop Scrim Color? { get -> getColor(StyleField.Scrim) set -> setColor(StyleField.Scrim, value) }
  /// Gets or sets the path fill paint for Shape elements.
  public prop ShapeFill Paint? { get -> storage.GetShapeFill() set -> storage.SetShapeFill(value) }
  /// Gets or sets the path stroke paint and options for Shape elements.
  public prop ShapeStroke Stroke? { get -> storage.GetShapeStroke() set -> storage.SetShapeStroke(value) }
  /// Gets or sets how Shape geometry maps into padded layout bounds.
  public prop ShapeFit ContentFit? { get -> getEnum[ContentFit](StyleField.ShapeFit) set -> setEnum(StyleField.ShapeFit, value, 3) }
  /// Gets or sets the fill rule for Shape elements.
  public prop ShapeFillRule FillRule? {
    get -> getEnum[FillRule](StyleField.ShapeFillRule) set -> setEnum(StyleField.ShapeFillRule, value, 1) }
  /// Gets or sets the non-negative finite corner radius in logical pixels for Shape elements.
  public prop ShapeCornerRadius float64? {
    get -> getFloat(StyleField.ShapeCornerRadius) set -> storage.SetF64(StyleField.ShapeCornerRadius, value) }
  /// Gets or sets the stroke start trim in [0, 1].
  public prop StrokeStart float64? {
    get -> getFloat(StyleField.StrokeStart) set -> storage.SetF64(StyleField.StrokeStart, value, 1.0) }
  /// Gets or sets the stroke end trim in [0, 1].
  public prop StrokeEnd float64? { get -> getFloat(StyleField.StrokeEnd) set -> storage.SetF64(StyleField.StrokeEnd, value, 1.0) }
  /// Gets or sets how Image content fits its destination box.
  public prop ImageFit ContentFit? { get -> getEnum[ContentFit](StyleField.ImageFit) set -> setEnum(StyleField.ImageFit, value, 3) }
  /// Gets or sets GPU/paint-only animations bound directly to this style without rebuilding.
  public prop Animated AnimatedStyle? { get -> styleInteraction?.Animated set -> storage.SetAnimated(value) }
  /// Gets or sets the style that applies while the pointer hovers this element.
  public prop HoverStyle Style? { get -> styleInteraction?.HoverStyle set -> storage.SetState(StyleInteractionData.FlagHoverStyle, value) }
  /// Gets or sets the style that applies while this element is active.
  public prop ActiveStyle Style? { get -> styleInteraction?.ActiveStyle set -> storage.SetState(StyleInteractionData.FlagActiveStyle, value) }
  /// Gets or sets the style that applies while this element has focus.
  public prop FocusStyle Style? { get -> styleInteraction?.FocusStyle set -> storage.SetState(StyleInteractionData.FlagFocusStyle, value) }
  /// Gets or sets the style that applies while this element is disabled.
  public prop DisabledStyle Style? { get -> styleInteraction?.DisabledStyle set -> storage.SetState(StyleInteractionData.FlagDisabledStyle, value) }
  /// Gets or sets the transition duration.
  public prop TransitionDuration TimeSpan? {
    get -> storage.GetTrMs(StyleInteractionData.FlagTransitionMs) set -> storage.SetTrMs(false, value, "TransitionDuration") }
  /// Gets or sets the easing curve applied to transition progress.
  public prop TransitionEasing Easing? {
    get -> storage.GetTransitionEasing() set -> storage.SetTransitionEasing(value) }
  /// Gets or sets the delay before a transition starts.
  public prop TransitionDelay TimeSpan? {
    get -> storage.GetTrMs(StyleInteractionData.FlagTransitionDelayMs) set -> storage.SetTrMs(true, value, "TransitionDelay") }
  /// Gets or sets the style properties selected for transitions.
  public prop TransitionProperties IReadOnlyList[TransitionProperty]? {
    get -> storage.GetTransitionProperties() set -> storage.SetTransitionProperties(value) }
  /// Gets or sets the opt-in transition for application changes to computed layout position and size.
  public prop LayoutTransition LayoutTransition? {
    get -> storage.GetLayoutTransition() set -> storage.SetLayoutTransition(value) }
}
