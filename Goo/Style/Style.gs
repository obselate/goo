package Goo

import System
import System.Collections.Generic

internal sealed class StyleInteractionData {
  internal var HoverStyle Style?
  internal var ActiveStyle Style?
  internal var FocusStyle Style?
  internal var DisabledStyle Style?
  internal var TransitionMs float32
  internal var TransitionDelayMs float32
  internal var TransitionEasing Easing
  internal var TransitionSelection StyleMask = allTransitionSelection()
  internal var LayoutTransition LayoutTransition?
  internal var HasTransitionMs bool
  internal var HasTransitionDelayMs bool
  internal var HasTransitionEasing bool
  internal var HasTransitionSelection bool
  internal var HasLayoutTransition bool
}

/// Collects ordered layout, paint, and text declarations.
/// Use BasedOn to copy reusable declarations. G# object spread does not copy them.
public open class Style {
  internal var entries StyleEntries?
  internal var StyleInteraction StyleInteractionData?
  private var frozenOwner Type?
  private var sharedEntries bool

  internal prop IsStyleFrozen bool { get -> frozenOwner != nil }

  internal func EnsureStyleInteraction() StyleInteractionData {
    if let existing = StyleInteraction { return existing }
    let created = StyleInteractionData()
    StyleInteraction = created
    return created
  }

  internal open func FreezeStyle(owner Type, depth int32 = 0) {
    if frozenOwner != nil { return }
    frozenOwner = owner
    if let inter = StyleInteraction {
      inter.HoverStyle?.FreezeStyle(owner, depth)
      inter.ActiveStyle?.FreezeStyle(owner, depth)
      inter.FocusStyle?.FreezeStyle(owner, depth)
      inter.DisabledStyle?.FreezeStyle(owner, depth)
    }
    if let entries = entries {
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

  /// Creates an empty style declaration sink.
  public init() { }

  /// Creates a style initialized with copies of another style's declarations.
  /// @param basedOn The base style to copy declarations from.
  public init(basedOn Style) {
    if Object.ReferenceEquals(basedOn, nil) { throw ArgumentNullException("basedOn") }
    BasedOn = basedOn
  }

  internal func initSharedEntries(sharedBase StyleEntries) {
    entries = sharedBase
    sharedEntries = true
  }

  internal func Entries() StyleEntries? -> entries

  internal open func onEntriesMutated() { }

  private func ensureOwnEntries() StyleEntries {
    if let current = entries {
      if !sharedEntries { return current }
      let next = if current.Base == nil { StyleEntries(current) } else {
        let flat = StyleEntries()
        flat.AddRange(current)
        flat
      }
      entries = next
      sharedEntries = false
      return next
    }
    let next = StyleEntries()
    entries = next
    return next
  }

  internal func addEntry(value StyleEntry) {
    ensureOwnEntries().Add(value)
    onEntriesMutated()
  }

  /// Copies another style's ordered declarations at this declaration position.
  /// The copy does not retain the source Style. Declarations written later take precedence.
  public open prop BasedOn Style? {
    set {
      CheckMutable()
      guard let style = value else { return }
      if let source = style.Entries() {
        if entries == nil && style.IsStyleFrozen {
          entries = source
          sharedEntries = true
        } else {
          ensureOwnEntries().AddRange(source)
        }
        onEntriesMutated()
      }
      if let inter = style.StyleInteraction {
        copyStyleInteraction(inter)
      }
    }
  }

  private func copyStyleInteraction(source StyleInteractionData) {
    let dst = EnsureStyleInteraction()
    if let hover = source.HoverStyle { dst.HoverStyle = mergeStateStyle(dst.HoverStyle, hover) }
    if let active = source.ActiveStyle { dst.ActiveStyle = mergeStateStyle(dst.ActiveStyle, active) }
    if let focus = source.FocusStyle { dst.FocusStyle = mergeStateStyle(dst.FocusStyle, focus) }
    if let disabled = source.DisabledStyle { dst.DisabledStyle = mergeStateStyle(dst.DisabledStyle, disabled) }
    if source.HasTransitionMs {
      dst.TransitionMs = source.TransitionMs
      dst.HasTransitionMs = true
    }
    if source.HasTransitionDelayMs {
      dst.TransitionDelayMs = source.TransitionDelayMs
      dst.HasTransitionDelayMs = true
    }
    if source.HasTransitionEasing {
      dst.TransitionEasing = source.TransitionEasing
      dst.HasTransitionEasing = true
    }
    if source.HasTransitionSelection {
      dst.TransitionSelection = source.TransitionSelection
      dst.HasTransitionSelection = true
    }
    if source.HasLayoutTransition {
      dst.LayoutTransition = source.LayoutTransition
      dst.HasLayoutTransition = true
    }
  }

  internal func mergeStateStyle(existing Style?, incoming Style) Style {
    if let prior = existing {
      let merged = Style(prior)
      merged.BasedOn = incoming
      return merged
    }
    return incoming.IsStyleFrozen ? incoming : Style(incoming)
  }

  /// Tries to read the last explicit inline BackgroundColor declaration without resolving inherited values.
  /// Returns false when omitted or bound to a PaintSlot animation.
  /// @param color Receives the declared background color, or default on failure.
  /// @returns True when a static background color declaration is present.
  public func TryGetBackgroundColor(out color Color) bool {
    if tryGetLastEntry(StyleField.BackgroundColor, out var entry) && !(entry.Payload is PaintBinding) {
      color = Color.FromNormalized(entry.A, entry.B, entry.C, entry.D)
      return true
    }
    color = Color{}
    return false
  }

  /// Tries to read the last explicit inline Color declaration without resolving inherited values.
  /// Returns false when omitted or bound to a PaintSlot animation.
  /// @param color Receives the declared text color, or default on failure.
  /// @returns True when a static text color declaration is present.
  public func TryGetTextColor(out color Color) bool {
    if tryGetLastEntry(StyleField.Color, out var entry) && !(entry.Payload is PaintBinding) {
      color = Color.FromNormalized(entry.A, entry.B, entry.C, entry.D)
      return true
    }
    color = Color{}
    return false
  }

  internal func tryGetLastEntry(field StyleField, out entry StyleEntry) bool {
    guard let list = entries else {
      entry = StyleEntry{}
      return false
    }
    if !styleMaskHas(list.FieldMask, field) {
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

  internal func tryGetLastColor(field StyleField, fallback Color) Color {
    if tryGetLastEntry(field, out var entry) && !(entry.Payload is PaintBinding) {
      return Color.FromNormalized(entry.A, entry.B, entry.C, entry.D)
    }
    return fallback
  }

  internal func tryGetLastNullableColor(field StyleField) Color? {
    if tryGetLastEntry(field, out var entry) && !(entry.Payload is PaintBinding) {
      return entry.A < 0.0F ? nil : Color.FromNormalized(entry.A, entry.B, entry.C, entry.D)
    }
    return nil
  }

  internal func tryGetLastFloat64(field StyleField, fallback float64) float64 {
    if tryGetLastEntry(field, out var entry) && !(entry.Payload is PaintBinding) {
      return entryFloat64(entry)
    }
    return fallback
  }

  internal func tryGetLastEnumOrdinal(field StyleField, fallback int32) int32 {
    if tryGetLastEntry(field, out var entry) && !(entry.Payload is PaintBinding) {
      return int32(entry.A)
    }
    return fallback
  }

  /// Binds a paint-only animation to a style slot without rebuilding or changing layout.
  /// Passing nil leaves existing declarations unchanged.
  /// @typeparam T The animated value type for the slot.
  /// @param slot The target paint slot.
  /// @param animation The animation to bind, or nil to leave unbound.
  public func BindPaint[T](slot PaintSlot[T], animation Anim[T]?) {
    CheckMutable()
    if slot == nil { throw ArgumentNullException("slot") }
    guard let source = animation else { return }
    for field in slot.Fields {
      addEntry(StyleEntry{ Field: field, Payload: PaintBinding[T](field, source, slot.Pack) })
    }
  }

  /// Reads explicit inline declarations without resolving inherited values.
  /// Returns false for paint slots, other fields, or a non-pixel font size.
  /// @param properties The supported declarations, or an empty value on failure.
  /// @returns True when every declaration can be represented.
  public func TryGetTextStyle(out properties TextStyleProperties) bool {
    properties = TextStyleProperties{}
    var family string?
    var size float64?
    var weight float64?
    var fontStyle FontStyle?
    var color Color?
    var decoration TextDecoration?
    if let values = entries {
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
          case _ { return false }
        }
      }
    }
    properties = TextStyleProperties{ FontFamily: family, FontSize: size, FontWeight: weight,
      FontStyle: fontStyle, Color: color, TextDecoration: decoration }
    return true
  }

  internal func push(f StyleField, a float32, b float32, c float32, d float32) {
    addEntry(StyleEntry{ Field: f, A: a, B: b, C: c, D: d })
  }

  internal func pushLength(f StyleField, v Length) { addEntry(packLengthEntry(f, v)) }
  internal func pushColor(f StyleField, v Color) { push(f, v.R, v.G, v.B, v.A) }
  internal func pushScalar(f StyleField, v float64) {
    let packed = float32(v)
    if Single.IsNaN(packed) || Single.IsInfinity(packed) { throw ArgumentOutOfRangeException(f.ToString()) }
    push(f, packed, 0.0F, 0.0F, 0.0F)
  }
  internal func pushEnumOrdinal(f StyleField, ordinal int32) { push(f, float32(ordinal), 0.0F, 0.0F, 0.0F) }
  internal func pushInt32(f StyleField, value int32) { push(f, float32(value >> 16), float32(value & int32(65535)), 0.0F, 0.0F) }
  internal func pushText(f StyleField, value string) { addEntry(StyleEntry{ Field: f, Payload: value }) }
  internal func pushGradient(f StyleField, value Gradient?) { addEntry(StyleEntry{ Field: f, Payload: value }) }
  internal func pushBoxShadows(value []BoxShadow) { addEntry(StyleEntry{ Field: StyleField.BoxShadows, Payload: value }) }
  internal func pushTextShadows(value []BoxShadow) { addEntry(StyleEntry{ Field: StyleField.TextShadows, Payload: value }) }
  internal func pushPath(f StyleField, value VectorPath) { addEntry(StyleEntry{ Field: f, Payload: value.payload }) }
  internal func pushImageSource(f StyleField, value ImageSourceProvider?) { addEntry(StyleEntry{ Field: f, Payload: value }) }
  internal func pushShaderEffect(f StyleField, value ShaderEffect?) { addEntry(StyleEntry{ Field: f, Payload: value }) }
  internal func pushNullableColor(f StyleField, v Color?) {
    if let c = v {
      push(f, c.R, c.G, c.B, c.A)
    } else {
      push(f, -1.0F, 0.0F, 0.0F, 0.0F)
    }
  }
  internal func pushFloat64(f StyleField, v float64) { addEntry(float64StyleEntry(f, v)) }
  internal func pushShapeFill(value VectorPaint?) {
    let isCurrent = value?.IsCurrentColor == true
    let fill = if isCurrent { Color.Transparent } else { value?.Color ?? Color.Transparent }
    pushColor(StyleField.ShapeFillColor, fill)
    addEntry(StyleEntry{
      Field: StyleField.ShapeFillGradient,
      A: isCurrent ? 1.0F : 0.0F,
      B: isCurrent ? value!!.Color.A : 0.0F,
      Payload: value?.Gradient,
    })
  }
  internal func pushShapeStroke(value VectorStroke?) {
    if let stroke = value {
      let isCurrent = stroke.Paint.IsCurrentColor
      let hasGrad = stroke.Paint.Gradient != nil
      let strokeColor = isCurrent ? Color.Transparent : stroke.Paint.Color
      pushLength(StyleField.ShapeStrokeWidth, Length.Pixels(stroke.Width))
      pushColor(StyleField.ShapeStrokeColor, strokeColor)
      pushFloat64(StyleField.MiterLimit, stroke.MiterLimit)
      addEntry(StyleEntry{ Field: StyleField.DashIntervals, Payload: stroke.Dashes })
      pushFloat64(StyleField.DashOffset, stroke.Dashes?.Offset ?? 0.0)
      let bits = int32(stroke.Cap)
        | (int32(stroke.Join) << 2)
        | (int32(stroke.VectorEffect) << 4)
        | (isCurrent ? 32 : 0)
        | (hasGrad ? 64 : 0)
      push(StyleField.ShapeStrokeMeta, float32(bits), isCurrent ? stroke.Paint.Color.A : 1.0F, 1.0F, 0.0F)
    } else {
      pushLength(StyleField.ShapeStrokeWidth, Length.Pixels(0.0))
      pushColor(StyleField.ShapeStrokeColor, Color.Transparent)
      pushFloat64(StyleField.MiterLimit, 4.0)
      addEntry(StyleEntry{ Field: StyleField.DashIntervals, Payload: nil })
      pushFloat64(StyleField.DashOffset, 0.0)
      push(StyleField.ShapeStrokeMeta, 0.0F, 1.0F, 1.0F, 0.0F)
    }
  }
  internal func pushScrollbar(f StyleField, value Scrollbar?) {
    addEntry(StyleEntry{ Field: f, Payload: value })
    if value != nil { entries?.MarkScrollbar() }
  }

  private func setLength(f StyleField, v Length, name string, neg bool, pct bool, auto bool) {
    CheckMutable()
    pushCheckedLength(f, v, name, neg, pct, auto)
  }
  private func setEnum(f StyleField, ordinal int32, max int32, name string) {
    CheckMutable()
    if ordinal < 0 || ordinal > max { throw ArgumentOutOfRangeException(name) }
    pushEnumOrdinal(f, ordinal)
  }
  private func setColor(f StyleField, v Color) {
    CheckMutable()
    pushColor(f, v)
  }
  private func setNonNegScalar(f StyleField, v float64, name string) {
    CheckMutable()
    pushScalar(f, checkedNonNegative(v, name))
  }
  private func setEdges(value Edges, padding bool) {
    CheckMutable()
    pushEdges(value, padding)
  }
  private func setInt32(f StyleField, value int32) {
    CheckMutable()
    pushInt32(f, value)
  }
  private func setScrollbar(f StyleField, value Scrollbar?) {
    CheckMutable()
    pushScrollbar(f, value)
  }
  private func setGradient(f StyleField, value Gradient?) {
    CheckMutable()
    pushGradient(f, value)
  }
  private func setImageSource(f StyleField, value ImageSourceProvider?) {
    CheckMutable()
    pushImageSource(f, value)
  }
  private func setShaderEffect(f StyleField, value ShaderEffect?) {
    CheckMutable()
    pushShaderEffect(f, value)
  }
  private func setTransform(value PanelTransform) {
    CheckMutable()
    pushTransform(value)
  }
  private func setTransformOrigin(f StyleField, value Length, name string) {
    CheckMutable()
    pushLength(f, normalizeTransformOrigin(value, name))
  }
  private func setBorderWidths(value Edges) {
    CheckMutable()
    pushBorderWidths(value)
  }
  private func setBorderColors(value Edges[Color]) {
    CheckMutable()
    pushBorderColors(value)
  }
  private func setOpacity(value float64) {
    CheckMutable()
    pushScalar(StyleField.Opacity, normalizeOpacity(value))
  }
  private func setBackdropBlur(value float64) {
    CheckMutable()
    pushScalar(StyleField.BackdropBlur, normalizeBackdropBlur(value))
  }
  private func setBoxShadows(value []BoxShadow) {
    CheckMutable()
    pushBoxShadows(value)
  }
  private func setTextShadows(value []BoxShadow) {
    CheckMutable()
    pushTextShadows(value)
  }

  /// Sets the preferred width.
  public prop Width Length { set -> setLength(StyleField.Width, value, "Width", false, true, true) }
  /// Sets the preferred height.
  public prop Height Length { set -> setLength(StyleField.Height, value, "Height", false, true, true) }
  /// Sets the minimum width. When unset, a shrinking flex item stops at 0 if its overflow is Scroll or Hidden, else at its Width, else at its content width. Set 0 to let any item shrink further.
  public prop MinWidth Length { set -> setLength(StyleField.MinWidth, value, "MinWidth", false, true, false) }
  /// Sets the minimum height. When unset, a shrinking flex item stops at 0 if its overflow is Scroll or Hidden, else at its Height, else at its content height. Set 0 to let any item shrink further.
  public prop MinHeight Length { set -> setLength(StyleField.MinHeight, value, "MinHeight", false, true, false) }
  /// Sets the maximum width.
  public prop MaxWidth Length { set -> setLength(StyleField.MaxWidth, value, "MaxWidth", false, true, false) }
  /// Sets the maximum height.
  public prop MaxHeight Length { set -> setLength(StyleField.MaxHeight, value, "MaxHeight", false, true, false) }
  /// Sets the preferred width-to-height ratio.
  public prop AspectRatio float64 { set -> setNonNegScalar(StyleField.AspectRatio, value, "AspectRatio") }
  /// Sets padding in CSS top, right, bottom, left order.
  public prop Padding Edges { set -> setEdges(value, true) }
  /// Sets padding at the inline start edge.
  public prop PaddingStart Length { set -> setLength(StyleField.PaddingStart, value, "PaddingStart", false, true, false) }
  /// Sets padding at the inline end edge.
  public prop PaddingEnd Length { set -> setLength(StyleField.PaddingEnd, value, "PaddingEnd", false, true, false) }
  /// Sets margins in CSS top, right, bottom, left order.
  public prop Margin Edges { set -> setEdges(value, false) }
  /// Sets the margin at the inline start edge.
  public prop MarginStart Length { set -> setLength(StyleField.MarginStart, value, "MarginStart", true, true, false) }
  /// Sets the margin at the inline end edge.
  public prop MarginEnd Length { set -> setLength(StyleField.MarginEnd, value, "MarginEnd", true, true, false) }
  /// Sets the gap between rows and columns.
  public prop Gap Length { set -> setLength(StyleField.Gap, value, "Gap", false, true, false) }
  /// Sets the gap between rows.
  public prop RowGap Length { set -> setLength(StyleField.RowGap, value, "RowGap", false, true, false) }
  /// Sets the gap between columns.
  public prop ColumnGap Length { set -> setLength(StyleField.ColumnGap, value, "ColumnGap", false, true, false) }
  /// Sets the main-axis direction.
  public prop FlexDirection FlexDirection { set -> setEnum(StyleField.FlexDirection, int32(value), int32(FlexDirection.RowReverse), "FlexDirection") }
  /// Sets whether items wrap onto multiple lines.
  public prop FlexWrap FlexWrap { set -> setEnum(StyleField.FlexWrap, int32(value), int32(FlexWrap.WrapReverse), "FlexWrap") }
  /// Sets main-axis item distribution.
  public prop JustifyContent JustifyContent { set -> setEnum(StyleField.JustifyContent, int32(value), int32(JustifyContent.SpaceEvenly), "JustifyContent") }
  /// Sets cross-axis alignment for child items.
  public prop AlignItems AlignItems { set -> setEnum(StyleField.AlignItems, int32(value), int32(AlignItems.Baseline), "AlignItems") }
  /// Sets this item's cross-axis alignment.
  public prop AlignSelf AlignSelf { set -> setEnum(StyleField.AlignSelf, int32(value), int32(AlignSelf.Baseline), "AlignSelf") }
  /// Sets cross-axis line distribution.
  public prop AlignContent AlignContent { set -> setEnum(StyleField.AlignContent, int32(value), int32(AlignContent.SpaceAround), "AlignContent") }
  /// Sets grow to this factor, shrink to 1, and basis to 0. Later declarations override each part.
  public prop Flex float64 {
    set {
      CheckMutable()
      pushScalar(StyleField.FlexGrow, checkedNonNegative(value, "Flex"))
      pushScalar(StyleField.FlexShrink, 1.0)
      pushLength(StyleField.FlexBasis, 0)
    }
  }
  /// Sets the flex grow factor.
  public prop FlexGrow float64 { set -> setNonNegScalar(StyleField.FlexGrow, value, "FlexGrow") }
  /// Sets the flex shrink factor. The default is 1. Set 0 to keep an item at its base size when its container is too small.
  public prop FlexShrink float64 { set -> setNonNegScalar(StyleField.FlexShrink, value, "FlexShrink") }
  /// Sets the initial main-axis size.
  public prop FlexBasis Length { set -> setLength(StyleField.FlexBasis, value, "FlexBasis", false, true, true) }
  /// Sets relative, absolute, or static positioning.
  public prop Position PositionType { set -> setEnum(StyleField.Position, int32(value), int32(PositionType.Static), "Position") }
  /// Sets position offsets in CSS top, right, bottom, left order. Later offsets override individual edges.
  public prop Inset Edges {
    set {
      CheckMutable()
      if value.Uniform || value.HasTop { pushCheckedLength(StyleField.Top, value.Top, "Inset.Top", true, true, false) }
      if value.Uniform || value.HasRight { pushCheckedLength(StyleField.Right, value.Right, "Inset.Right", true, true, false) }
      if value.Uniform || value.HasBottom { pushCheckedLength(StyleField.Bottom, value.Bottom, "Inset.Bottom", true, true, false) }
      if value.Uniform || value.HasLeft { pushCheckedLength(StyleField.Left, value.Left, "Inset.Left", true, true, false) }
    }
  }
  /// Sets the left position offset.
  public prop Left Length { set -> setLength(StyleField.Left, value, "Left", true, true, false) }
  /// Sets the inline start position offset.
  public prop Start Length { set -> setLength(StyleField.Start, value, "Start", true, true, false) }
  /// Sets the top position offset.
  public prop Top Length { set -> setLength(StyleField.Top, value, "Top", true, true, false) }
  /// Sets the right position offset.
  public prop Right Length { set -> setLength(StyleField.Right, value, "Right", true, true, false) }
  /// Sets the inline end position offset.
  public prop End Length { set -> setLength(StyleField.End, value, "End", true, true, false) }
  /// Sets the bottom position offset.
  public prop Bottom Length { set -> setLength(StyleField.Bottom, value, "Bottom", true, true, false) }
  /// Sets whether the element participates in layout.
  public prop Display Display { set -> setEnum(StyleField.Display, int32(value), int32(Display.None), "Display") }
  /// Sets the inherited inline direction used by layout and logical edges.
  public prop Direction Direction { set -> setEnum(StyleField.Direction, int32(value), int32(Direction.RightToLeft), "Direction") }
  /// Sets whether this element and its descendants paint and receive input.
  /// Hidden elements remain in layout and retain their state.
  public prop Visibility Visibility { set -> setEnum(StyleField.Visibility, int32(value), int32(Visibility.Hidden), "Visibility") }
  /// Sets this element's stacking order among direct siblings.
  public prop ZIndex int32 { set -> setInt32(StyleField.ZIndex, value) }
  /// Sets overflow handling on both axes.
  public prop Overflow Overflow {
    set {
      CheckMutable()
      let ord = int32(value)
      if ord < 0 || ord > int32(Overflow.Scroll) { throw ArgumentOutOfRangeException("Overflow") }
      pushEnumOrdinal(StyleField.OverflowX, ord)
      pushEnumOrdinal(StyleField.OverflowY, ord)
    }
  }
  /// Sets horizontal overflow handling.
  public prop OverflowX Overflow { set -> setEnum(StyleField.OverflowX, int32(value), int32(Overflow.Scroll), "OverflowX") }
  /// Sets vertical overflow handling.
  public prop OverflowY Overflow { set -> setEnum(StyleField.OverflowY, int32(value), int32(Overflow.Scroll), "OverflowY") }
  /// Sets linear alpha-fade widths at the inner edges of clipped or scrolled content in CSS top, right, bottom, left order.
  public prop OverflowFade Edges {
    set {
      CheckMutable()
      pushOverflowFade(value)
    }
  }
  /// Sets scrollbar visibility on both axes.
  public prop ScrollbarVisibility ScrollbarVisibility {
    set {
      CheckMutable()
      let ord = int32(value)
      if ord < 0 || ord > int32(ScrollbarVisibility.Hidden) { throw ArgumentOutOfRangeException("ScrollbarVisibility") }
      pushEnumOrdinal(StyleField.ScrollbarVisibilityX, ord)
      pushEnumOrdinal(StyleField.ScrollbarVisibilityY, ord)
    }
  }
  /// Sets horizontal scrollbar visibility.
  public prop ScrollbarVisibilityX ScrollbarVisibility { set -> setEnum(StyleField.ScrollbarVisibilityX, int32(value), int32(ScrollbarVisibility.Hidden), "ScrollbarVisibilityX") }
  /// Sets vertical scrollbar visibility.
  public prop ScrollbarVisibilityY ScrollbarVisibility { set -> setEnum(StyleField.ScrollbarVisibilityY, int32(value), int32(ScrollbarVisibility.Hidden), "ScrollbarVisibilityY") }
  /// Sets scrollbar presentation on both axes.
  public prop Scrollbar Scrollbar? {
    set {
      CheckMutable()
      pushScrollbar(StyleField.ScrollbarX, value)
      pushScrollbar(StyleField.ScrollbarY, value)
    }
  }
  /// Sets horizontal scrollbar presentation.
  public prop ScrollbarX Scrollbar? { set -> setScrollbar(StyleField.ScrollbarX, value) }
  /// Sets vertical scrollbar presentation.
  public prop ScrollbarY Scrollbar? { set -> setScrollbar(StyleField.ScrollbarY, value) }
  /// Sets the inherited system pointer cursor.
  public prop Cursor Cursor { set -> setEnum(StyleField.Cursor, int32(value), int32(Cursor.ResizeWest), "Cursor") }
  /// Sets the background color.
  public prop BackgroundColor Color { set -> setColor(StyleField.BackgroundColor, value) }
  /// Sets or explicitly clears the background gradient.
  /// A non-nil gradient wins over BackgroundColor when both apply.
  /// Matching gradient types and stop counts interpolate through TransitionProperty.BackgroundGradient.
  public prop BackgroundGradient Gradient? { set -> setGradient(StyleField.BackgroundGradient, value) }
  /// Sets the owned or provider-backed background source.
  public prop BackgroundImageSource ImageSourceProvider? { set -> setImageSource(StyleField.BackgroundImageSource, value) }
  /// Sets how the background image fits its border box. The default is Cover.
  public prop BackgroundImageFit ImageFit { set -> setEnum(StyleField.BackgroundImageFit, int32(value), int32(ImageFit.None), "BackgroundImageFit") }
  /// Sets a vector path with a contour that clips this element and its descendants.
  public prop ClipPath VectorPath {
    set {
      CheckMutable()
      if value.CommandCount != 0 && !PathGeometry.For(value).HasFillContour {
        throw ArgumentException("ClipPath must contain a non-empty contour", "ClipPath")
      }
      pushPath(StyleField.ClipPath, value)
    }
  }
  /// Sets how ClipPath maps into the element border box. The default is Fill.
  public prop ClipPathFit ShapeFit { set -> setEnum(StyleField.ClipPathFit, int32(value), int32(ShapeFit.None), "ClipPathFit") }
  /// Sets the fill rule used by ClipPath.
  public prop ClipPathFillRule FillRule { set -> setEnum(StyleField.ClipPathFillRule, int32(value), int32(FillRule.EvenOdd), "ClipPathFillRule") }
  /// Sets the radius of all border corners.
  public prop BorderRadius Length { set -> setLength(StyleField.BorderRadius, value, "BorderRadius", false, false, false) }
  /// Sets the top-left border radius.
  public prop BorderTopLeftRadius Length { set -> setLength(StyleField.BorderTopLeftRadius, value, "BorderTopLeftRadius", false, false, false) }
  /// Sets the top-right border radius.
  public prop BorderTopRightRadius Length { set -> setLength(StyleField.BorderTopRightRadius, value, "BorderTopRightRadius", false, false, false) }
  /// Sets the bottom-left border radius.
  public prop BorderBottomLeftRadius Length { set -> setLength(StyleField.BorderBottomLeftRadius, value, "BorderBottomLeftRadius", false, false, false) }
  /// Sets the bottom-right border radius.
  public prop BorderBottomRightRadius Length { set -> setLength(StyleField.BorderBottomRightRadius, value, "BorderBottomRightRadius", false, false, false) }
  /// Sets box border widths in CSS top, right, bottom, left order.
  public prop BorderWidth Edges { set -> setBorderWidths(value) }
  /// Sets the box border width at the inline start edge.
  public prop BorderStartWidth Length { set -> setLength(StyleField.BorderStartWidth, value, "BorderStartWidth", false, false, false) }
  /// Sets the box border width at the inline end edge.
  public prop BorderEndWidth Length { set -> setLength(StyleField.BorderEndWidth, value, "BorderEndWidth", false, false, false) }
  /// Sets box border colors in CSS top, right, bottom, left order.
  public prop BorderColor Edges[Color] { set -> setBorderColors(value) }
  /// Sets the box border color at the inline start edge.
  public prop BorderStartColor Color { set -> setColor(StyleField.BorderStartColor, value) }
  /// Sets the box border color at the inline end edge.
  public prop BorderEndColor Color { set -> setColor(StyleField.BorderEndColor, value) }
  /// Sets how box border edges paint. Dashed and Dotted stroke one ring
  /// using the top border width and color. Shape strokes are unchanged.
  public prop BorderStyle BorderStyle { set -> setEnum(StyleField.BorderStyle, int32(value), int32(BorderStyle.Dotted), "BorderStyle") }
  /// Sets the non-negative pixel thickness of the box outline.
  /// Shape does not paint box outlines.
  public prop OutlineWidth Length { set -> setLength(StyleField.OutlineWidth, value, "OutlineWidth", false, false, false) }
  /// Sets the color of the box outline.
  public prop OutlineColor Color { set -> setColor(StyleField.OutlineColor, value) }
  /// Sets the signed pixel offset from the border edge. Positive values move the outline outward.
  /// Within non-scrolling clipping ancestors, a clipped outward outline moves inward onto the control.
  /// Where it meets a rounded clip corner, it takes that clip's padding-edge radius.
  /// Fitting stops at the nearest portal or visual transform. Axes with a scroll range or offset are not fitted.
  public prop OutlineOffset Length { set -> setLength(StyleField.OutlineOffset, value, "OutlineOffset", true, false, false) }
  /// Sets opacity from 0 through 1.
  public prop Opacity float64 { set -> setOpacity(value) }
  /// Sets the Gaussian blur radius, from 0 through 64 pixels, applied to the window
  /// content behind the border box. BorderRadius, clips and Opacity apply to the blur.
  public prop BackdropBlur float64 { set -> setBackdropBlur(value) }
  /// Sets how this element and its descendants composite with the backdrop.
  public prop BlendMode BlendMode { set -> setEnum(StyleField.BlendMode, int32(value), int32(BlendMode.Luminosity), "BlendMode") }
  /// Sets a layout-neutral fragment effect over the element and its retained subtree.
  public prop ShaderEffect ShaderEffect? { set -> setShaderEffect(StyleField.ShaderEffect, value) }
  /// Sets a layout-neutral 2D transform for this element and its descendants.
  /// Components interpolate only when their length units match.
  public prop Transform PanelTransform { set -> setTransform(value) }
  /// Sets the horizontal transform origin. The default is 50 percent.
  public prop TransformOriginX Length { set -> setTransformOrigin(StyleField.TransformOriginX, value, "TransformOriginX") }
  /// Sets the vertical transform origin. The default is 50 percent.
  public prop TransformOriginY Length { set -> setTransformOrigin(StyleField.TransformOriginY, value, "TransformOriginY") }
  /// Sets one outer or inset shadow as a one-item shadow stack.
  /// Shapes shadow their painted fill and stroke geometry.
  public prop BoxShadow BoxShadow { set -> setBoxShadows(singleBoxShadow(value)) }
  /// Sets the defensively copied front-to-back shadow stack. An empty array clears state-layer shadows.
  /// Shape shadows follow painted fill and stroke geometry.
  public prop BoxShadows []BoxShadow { set -> setBoxShadows(copyBoxShadows(value)) }
  /// Sets one inherited text shadow as a one-item shadow stack.
  public prop TextShadow TextShadow { set -> setTextShadows(singleTextShadow(value)) }
  /// Sets the defensively copied inherited front-to-back text shadow stack.
  /// An empty array clears inherited text shadows.
  /// TransitionProperty.TextShadow interpolates matching counts, including transparent shadows.
  public prop TextShadows []TextShadow { set -> setTextShadows(copyTextShadows(value)) }
  /// Sets preferred font family names, never file paths. Register files with FontSource.FromPath.
  public prop FontFamily string {
    set {
      CheckMutable()
      if value == nil { throw ArgumentNullException("FontFamily") }
      pushText(StyleField.FontFamily, value)
    }
  }
  /// Sets the inherited BCP 47 language used for text shaping. Empty uses the shaper default.
  public prop Language string {
    set {
      CheckMutable()
      if value == nil { throw ArgumentNullException("Language") }
      if value.Length > 64 || value.IndexOf('\0') >= 0 { throw ArgumentException("Language must fit a 64-character language tag", "Language") }
      pushText(StyleField.Language, value)
    }
  }
  /// Sets the font size.
  public prop FontSize Length { set -> setLength(StyleField.FontSize, value, "FontSize", false, false, false) }
  /// Sets the text color.
  public prop Color Color { set -> setColor(StyleField.Color, value) }
  /// Sets the inherited non-negative pixel width of the glyph stroke.
  /// The stroke is paint-only and outlines glyphs only.
  public prop TextStrokeWidth Length {
    set {
      CheckMutable()
      let normalized = value.Unit == LengthUnit.Unset ? Length.Pixels(0) : value
      pushCheckedLength(StyleField.TextStrokeWidth, normalized, "TextStrokeWidth", false, false, false)
    }
  }
  /// Sets the inherited glyph stroke color without changing text layout.
  public prop TextStrokeColor Color { set -> setColor(StyleField.TextStrokeColor, value) }
  /// Sets the font weight.
  public prop FontWeight float64 { set -> setNonNegScalar(StyleField.FontWeight, value, "FontWeight") }
  /// Sets the font style.
  public prop FontStyle FontStyle { set -> setEnum(StyleField.FontStyle, int32(value), int32(FontStyle.Italic), "FontStyle") }
  /// Sets added spacing between letters.
  public prop LetterSpacing Length { set -> setLength(StyleField.LetterSpacing, value, "LetterSpacing", true, false, false) }
  /// Sets line height to FontSize times LineHeight for Text and TextEditor.
  /// Font overflow remains above the first editor line and below the last. Inline slots may increase line height.
  public prop LineHeight float64 { set -> setNonNegScalar(StyleField.LineHeight, value, "LineHeight") }
  /// Sets horizontal text alignment.
  public prop TextAlign TextAlign { set -> setEnum(StyleField.TextAlign, int32(value), int32(TextAlign.End), "TextAlign") }
  /// Sets the inherited lines painted with text. Values can be combined.
  public prop TextDecoration TextDecoration {
    set {
      CheckMutable()
      let bits = int32(value)
      if (bits & ~int32(3)) != 0 { throw ArgumentOutOfRangeException("TextDecoration") }
      pushEnumOrdinal(StyleField.TextDecoration, bits)
    }
  }
  /// Sets whether static text wraps at soft-wrap opportunities.
  public prop TextWrap TextWrap { set -> setEnum(StyleField.TextWrap, int32(value), int32(TextWrap.NoWrap), "TextWrap") }
  /// Sets how overflowing static text is trimmed.
  public prop TextTrimming TextTrimming { set -> setEnum(StyleField.TextTrimming, int32(value), int32(TextTrimming.Fade), "TextTrimming") }
  /// Caps visual lines in static Text. Zero keeps all lines; negative values throw ArgumentOutOfRangeException.
  /// It does not inherit, change TextEntry, or interpolate through transitions.
  public prop TextMaxLines int32 {
    set {
      CheckMutable()
      if value < 0 { throw ArgumentOutOfRangeException("TextMaxLines") }
      pushInt32(StyleField.TextMaxLines, value)
    }
  }
  /// Sets inherited invariant casing for static Text. TextEntry is unchanged.
  public prop TextTransform TextTransform { set -> setEnum(StyleField.TextTransform, int32(value), int32(TextTransform.Lowercase), "TextTransform") }

  /// Gets or sets the selection highlight color for text elements.
  /// Select TransitionProperty.SelectionColor to interpolate changes.
  public prop SelectionColor Color {
    get -> tryGetLastColor(StyleField.SelectionColor, defaultSelectionColor())
    set -> setColor(StyleField.SelectionColor, value)
  }
  /// Gets or sets the placeholder text color. Nil draws Color at 45% opacity.
  public prop PlaceholderColor Color? {
    get -> tryGetLastNullableColor(StyleField.PlaceholderColor)
    set {
      CheckMutable()
      pushNullableColor(StyleField.PlaceholderColor, value)
    }
  }
  /// Gets or sets the editor caret color.
  /// Select TransitionProperty.CaretColor to interpolate changes.
  public prop CaretColor Color {
    get -> tryGetLastColor(StyleField.CaretColor, Color.White)
    set -> setColor(StyleField.CaretColor, value)
  }
  /// Gets or sets the line-number gutter color for TextEditor.
  public prop LineNumberColor Color {
    get -> tryGetLastColor(StyleField.LineNumberColor, Color.Rgb(128, 128, 128))
    set -> setColor(StyleField.LineNumberColor, value)
  }
  /// Gets or sets the current-line highlight color for TextEditor.
  public prop CurrentLineColor Color {
    get -> tryGetLastColor(StyleField.CurrentLineColor, Color.Transparent)
    set -> setColor(StyleField.CurrentLineColor, value)
  }
  /// Gets or sets the full-window scrim color for Portal. Modal scopes use a transparent scrim when nil.
  public prop Scrim Color? {
    get -> tryGetLastNullableColor(StyleField.Scrim)
    set {
      CheckMutable()
      pushNullableColor(StyleField.Scrim, value)
    }
  }
  /// Sets the path fill paint for Shape elements.
  public prop ShapeFill VectorPaint? {
    set {
      CheckMutable()
      pushShapeFill(value)
    }
  }
  /// Sets the path stroke paint and options for Shape elements.
  public prop ShapeStroke VectorStroke? {
    set {
      CheckMutable()
      pushShapeStroke(value)
    }
  }
  /// Sets how Shape geometry maps into padded layout bounds.
  public prop ShapeFit ShapeFit {
    set -> setEnum(StyleField.ShapeFit, int32(value), int32(ShapeFit.None), "ShapeFit")
  }
  /// Sets the fill rule for Shape elements.
  public prop ShapeFillRule FillRule {
    set -> setEnum(StyleField.ShapeFillRule, int32(value), int32(FillRule.EvenOdd), "ShapeFillRule")
  }
  /// Sets whether Shape solid fill resolves from inherited Color.
  public prop ShapeUseCurrentColor bool {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.ShapeUseCurrentColor, value ? 1 : 0)
    }
  }
  /// Sets the non-negative finite corner radius in logical pixels for Shape elements.
  public prop ShapeCornerRadius float64 {
    set {
      CheckMutable()
      if !motionFiniteFloat32(value) || value < 0.0 { throw ArgumentOutOfRangeException("ShapeCornerRadius") }
      pushFloat64(StyleField.ShapeCornerRadius, value)
    }
  }
  /// Gets or sets the stroke start in [0, 1], summed across contours in path order.
  /// None measures flattened geometry after fit mapping.
  /// NonScalingStroke measures geometry after the full transform.
  /// On mount, StrokeStart must not exceed StrokeEnd.
  /// Select TransitionProperty.StrokeStart to interpolate changes.
  public prop StrokeStart float64 {
    get -> tryGetLastFloat64(StyleField.StrokeStart, 0.0)
    set {
      CheckMutable()
      if !motionFiniteFloat32(value) || value < 0.0 || value > 1.0 {
        throw ArgumentOutOfRangeException("StrokeStart")
      }
      pushFloat64(StyleField.StrokeStart, value)
    }
  }
  /// Gets or sets the stroke end in [0, 1]. Equal bounds omit the stroke while fill remains unchanged.
  /// Select TransitionProperty.StrokeEnd to interpolate changes.
  public prop StrokeEnd float64 {
    get -> tryGetLastFloat64(StyleField.StrokeEnd, 1.0)
    set {
      CheckMutable()
      if !motionFiniteFloat32(value) || value < 0.0 || value > 1.0 {
        throw ArgumentOutOfRangeException("StrokeEnd")
      }
      pushFloat64(StyleField.StrokeEnd, value)
    }
  }
  /// Sets the non-negative finite miter limit for stroked Shape elements.
  public prop MiterLimit float64 {
    set {
      CheckMutable()
      if !Double.IsFinite(value) || value < 0.0 { throw ArgumentOutOfRangeException("MiterLimit") }
      pushFloat64(StyleField.MiterLimit, value)
    }
  }
  /// Sets how Image content fits its destination box.
  public prop ImageFit ImageFit {
    set -> setEnum(StyleField.ImageFit, int32(value), int32(ImageFit.None), "ImageFit")
  }

  /// Gets or sets the style that applies while the pointer hovers this element.
  public prop HoverStyle Style? {
    get -> StyleInteraction?.HoverStyle
    set {
      CheckMutable()
      if StyleInteraction != nil || value != nil { EnsureStyleInteraction().HoverStyle = value }
    }
  }
  /// Gets or sets the style that applies while this element is active.
  public prop ActiveStyle Style? {
    get -> StyleInteraction?.ActiveStyle
    set {
      CheckMutable()
      if StyleInteraction != nil || value != nil { EnsureStyleInteraction().ActiveStyle = value }
    }
  }
  /// Gets or sets the style that applies while this element has focus.
  public prop FocusStyle Style? {
    get -> StyleInteraction?.FocusStyle
    set {
      CheckMutable()
      if StyleInteraction != nil || value != nil { EnsureStyleInteraction().FocusStyle = value }
    }
  }
  /// Gets or sets the style that applies while this element is disabled.
  public prop DisabledStyle Style? {
    get -> StyleInteraction?.DisabledStyle
    set {
      CheckMutable()
      if StyleInteraction != nil || value != nil { EnsureStyleInteraction().DisabledStyle = value }
    }
  }
  /// Gets or sets the transition duration in milliseconds.
  public prop TransitionMs float64 {
    get -> float64(StyleInteraction?.TransitionMs ?? 0.0F)
    set {
      CheckMutable()
      if !motionFinite(value) { throw ArgumentOutOfRangeException("TransitionMs") }
      let packed = float32(value < 0.0 ? 0.0 : value)
      let clamped = Single.IsInfinity(packed) ? Single.MaxValue : packed
      let inter = EnsureStyleInteraction()
      inter.TransitionMs = clamped
      inter.HasTransitionMs = true
    }
  }
  /// Gets or sets the easing curve applied to transition progress.
  public prop TransitionEasing Easing {
    get -> StyleInteraction?.TransitionEasing ?? Easing.Linear
    set {
      CheckMutable()
      let ordinal = int32(value)
      if ordinal < 0 || ordinal > 3 { throw ArgumentOutOfRangeException("TransitionEasing") }
      let inter = EnsureStyleInteraction()
      inter.TransitionEasing = value
      inter.HasTransitionEasing = true
    }
  }
  /// Gets or sets the delay before a transition starts, in milliseconds.
  public prop TransitionDelayMs float64 {
    get -> float64(StyleInteraction?.TransitionDelayMs ?? 0.0F)
    set {
      CheckMutable()
      if !motionFinite(value) { throw ArgumentOutOfRangeException("TransitionDelayMs") }
      let packed = float32(value < 0.0 ? 0.0 : value)
      let clamped = Single.IsInfinity(packed) ? Single.MaxValue : packed
      let inter = EnsureStyleInteraction()
      inter.TransitionDelayMs = clamped
      inter.HasTransitionDelayMs = true
    }
  }
  /// Gets or sets a defensive copy of the style properties selected for transitions.
  /// All interpolable properties are selected when this property is omitted.
  public prop TransitionProperties []TransitionProperty {
    get -> transitionSelectionProperties(TransitionSelection)
    set {
      CheckMutable()
      let inter = EnsureStyleInteraction()
      inter.TransitionSelection = makeTransitionSelection(value)
      inter.HasTransitionSelection = true
    }
  }
  internal prop TransitionSelection StyleMask { get -> StyleInteraction?.TransitionSelection ?? allTransitionSelection() }
  internal prop HasLayoutTransition bool { get -> StyleInteraction?.LayoutTransition != nil }
  /// Gets or sets the opt-in transition for application changes to computed layout position and size.
  /// Resize, scale, resources and placement do not start or restart it.
  public prop LayoutTransition LayoutTransition? {
    get -> StyleInteraction?.LayoutTransition
    set {
      CheckMutable()
      if let next = value {
        if !validLayoutTransition(next) { throw ArgumentOutOfRangeException("LayoutTransition") }
      }
      let inter = EnsureStyleInteraction()
      inter.LayoutTransition = value
      inter.HasLayoutTransition = true
    }
  }

  internal func pushTransform(value PanelTransform) {
    pushLength(StyleField.TransformTranslateX, value.TranslateX)
    pushLength(StyleField.TransformTranslateY, value.TranslateY)
    pushScalar(StyleField.TransformRotate, value.Rotate)
    pushScalar(StyleField.TransformScale, value.Scale)
    pushScalar(StyleField.TransformScaleX, value.ScaleX)
    pushScalar(StyleField.TransformScaleY, value.ScaleY)
    pushScalar(StyleField.TransformSkewX, value.SkewX)
    pushScalar(StyleField.TransformSkewY, value.SkewY)
  }

  internal func pushEdges(value Edges, padding bool) {
    let name = padding ? "Padding" : "Margin"
    let allowNegative = !padding
    if value.Uniform { pushCheckedLength(padding ? StyleField.Padding : StyleField.Margin, value.UniformValue, name, allowNegative, true, false) }
    if value.HasTop { pushCheckedLength(padding ? StyleField.PaddingTop : StyleField.MarginTop, value.Top, name + ".Top", allowNegative, true, false) }
    if value.HasRight { pushCheckedLength(padding ? StyleField.PaddingRight : StyleField.MarginRight, value.Right, name + ".Right", allowNegative, true, false) }
    if value.HasBottom { pushCheckedLength(padding ? StyleField.PaddingBottom : StyleField.MarginBottom, value.Bottom, name + ".Bottom", allowNegative, true, false) }
    if value.HasLeft { pushCheckedLength(padding ? StyleField.PaddingLeft : StyleField.MarginLeft, value.Left, name + ".Left", allowNegative, true, false) }
  }

  internal func pushOverflowFade(value Edges) {
    if value.Uniform {
      pushCheckedLength(StyleField.OverflowFadeLeft, value.UniformValue, "OverflowFade", false, true, false)
      pushCheckedLength(StyleField.OverflowFadeTop, value.UniformValue, "OverflowFade", false, true, false)
      pushCheckedLength(StyleField.OverflowFadeRight, value.UniformValue, "OverflowFade", false, true, false)
      pushCheckedLength(StyleField.OverflowFadeBottom, value.UniformValue, "OverflowFade", false, true, false)
    }
    if value.HasTop { pushCheckedLength(StyleField.OverflowFadeTop, value.Top, "OverflowFade.Top", false, true, false) }
    if value.HasRight { pushCheckedLength(StyleField.OverflowFadeRight, value.Right, "OverflowFade.Right", false, true, false) }
    if value.HasBottom { pushCheckedLength(StyleField.OverflowFadeBottom, value.Bottom, "OverflowFade.Bottom", false, true, false) }
    if value.HasLeft { pushCheckedLength(StyleField.OverflowFadeLeft, value.Left, "OverflowFade.Left", false, true, false) }
  }

  internal func pushBorderWidths(value Edges) {
    if value.Uniform {
      pushCheckedLength(StyleField.BorderLeftWidth, value.UniformValue, "BorderWidth", false, false, false)
      pushCheckedLength(StyleField.BorderTopWidth, value.UniformValue, "BorderWidth", false, false, false)
      pushCheckedLength(StyleField.BorderRightWidth, value.UniformValue, "BorderWidth", false, false, false)
      pushCheckedLength(StyleField.BorderBottomWidth, value.UniformValue, "BorderWidth", false, false, false)
    }
    if value.HasTop { pushCheckedLength(StyleField.BorderTopWidth, value.Top, "BorderWidth.Top", false, false, false) }
    if value.HasRight { pushCheckedLength(StyleField.BorderRightWidth, value.Right, "BorderWidth.Right", false, false, false) }
    if value.HasBottom { pushCheckedLength(StyleField.BorderBottomWidth, value.Bottom, "BorderWidth.Bottom", false, false, false) }
    if value.HasLeft { pushCheckedLength(StyleField.BorderLeftWidth, value.Left, "BorderWidth.Left", false, false, false) }
  }

  internal func pushBorderColors(value Edges[Color]) {
    if value.Uniform {
      pushColor(StyleField.BorderLeftColor, value.UniformValue)
      pushColor(StyleField.BorderTopColor, value.UniformValue)
      pushColor(StyleField.BorderRightColor, value.UniformValue)
      pushColor(StyleField.BorderBottomColor, value.UniformValue)
    }
    if value.HasTop { pushColor(StyleField.BorderTopColor, value.Top) }
    if value.HasRight { pushColor(StyleField.BorderRightColor, value.Right) }
    if value.HasBottom { pushColor(StyleField.BorderBottomColor, value.Bottom) }
    if value.HasLeft { pushColor(StyleField.BorderLeftColor, value.Left) }
  }

  internal func pushCheckedLength(field StyleField, value Length, name string,
    allowsNegative bool, allowsPercent bool, allowsAuto bool) {
    if value.Unit == LengthUnit.Unset {
      pushLength(field, value)
      return
    }
    if !(value.Unit < LengthUnit.Relative ? Single.IsFinite(value.Value) : value.IsFinite) {
      throw ArgumentOutOfRangeException(name)
    }
    if value.IsIntrinsic {
      if field > StyleField.MaxHeight && field != StyleField.FlexBasis { throw ArgumentOutOfRangeException(name) }
      if value.Unit == LengthUnit.FitContent && !allowsNegative && allPartsNegativeOrNonPositiveInvalid(value) {
        throw ArgumentOutOfRangeException(name)
      }
    } else if value.Unit == LengthUnit.Auto && !allowsAuto {
      throw ArgumentOutOfRangeException(name)
    } else if value.Unit >= LengthUnit.Relative {
      if !allowsPercent && (field != StyleField.FontSize || value.PercentPart != 0.0F
        || value.Unit == LengthUnit.Vw || value.Unit == LengthUnit.Vh
        || value.VwPart != 0.0F || value.VhPart != 0.0F) { throw ArgumentOutOfRangeException(name) }
      if !allowsNegative && (value.Unit == LengthUnit.Em && value.EmPart < 0.0F
        || value.Unit == LengthUnit.Rem && value.RemPart < 0.0F
        || value.Unit == LengthUnit.Vw && value.VwPart < 0.0F
        || value.Unit == LengthUnit.Vh && value.VhPart < 0.0F
        || (value.Unit == LengthUnit.Relative && allPartsNegativeOrNonPositiveInvalid(value))) {
        throw ArgumentOutOfRangeException(name)
      }
    } else if value.Unit == LengthUnit.Percent && !allowsPercent {
      throw ArgumentOutOfRangeException(name)
    }
    if !allowsNegative && value.Unit < LengthUnit.Relative && value.Value < 0.0F {
      throw ArgumentOutOfRangeException(name)
    }
    pushLength(field, value)
  }

  private func allPartsNegativeOrNonPositiveInvalid(v Length) bool {
    let anyNeg = v.Value < 0.0F || v.PercentPart < 0.0F || v.EmPart < 0.0F || v.RemPart < 0.0F || v.VwPart < 0.0F || v.VhPart < 0.0F
    let anyPos = v.Value > 0.0F || v.PercentPart > 0.0F || v.EmPart > 0.0F || v.RemPart > 0.0F || v.VwPart > 0.0F || v.VhPart > 0.0F
    return anyNeg && !anyPos
  }

  internal func checkedNonNegative(value float64, name string) float64 {
    if Double.IsNaN(value) || Double.IsInfinity(value) || value < 0.0 { throw ArgumentOutOfRangeException(name) }
    return value
  }

  internal func normalizeBackdropBlur(value float64) float64 {
    if !motionFinite(value) { throw ArgumentOutOfRangeException("BackdropBlur") }
    return Math.Clamp(value, 0.0, 64.0)
  }

  internal func normalizeOpacity(value float64) float64 {
    if !motionFinite(value) { throw ArgumentOutOfRangeException("Opacity") }
    return Math.Clamp(value, 0.0, 1.0)
  }
}
