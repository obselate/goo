package Goo

import System
import System.Collections.Generic

/// Collects ordered layout, paint, and text declarations.
/// Use BasedOn to copy reusable declarations. G# object spread does not copy them.
public open class Style {
  internal var entries StyleEntries?
  private var frozenOwner Type?

  internal func FreezeStyle(owner Type, depth int32 = 0) {
    if frozenOwner != nil { return }
    frozenOwner = owner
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

  /// Creates an empty write-only style declaration sink.
  public init() {
  }

  internal func Entries() StyleEntries ? -> entries

  internal open func onEntriesMutated() {
  }

  internal func addEntry(value StyleEntry) {
    if entries == nil { entries = StyleEntries{} }
    entries?.Add(value)
    onEntriesMutated()
  }

  /// Copies another style's ordered declarations at this declaration position.
  /// The copy does not retain the source Style. Declarations written later take precedence.
  public prop BasedOn Style? {
    set {
      CheckMutable()
      guard let style = value else { return }
      guard let source = style.Entries() else { return }
      if entries == nil { entries = StyleEntries{} }
      entries?.AddRange(source)
      onEntriesMutated()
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

  internal func pushLength(f StyleField, v Length) {
    if v.Unit >= LengthUnit.Relative {
      addEntry(StyleEntry{Field: f, B: float32(int32(v.Unit)), Payload: LengthDeclaration{Value: v}})
    } else { push(f, v.Value, float32(int32(v.Unit)), 0.0F, 0.0F) }
  }
  internal func pushColor(f StyleField, v Color) { push(f, v.R, v.G, v.B, v.A) }
  internal func pushScalar(f StyleField, v float64) {
    let packed = float32(v)
    if Single.IsNaN(packed) || Single.IsInfinity(packed) {
      throw ArgumentOutOfRangeException(f.ToString())
    }
    push(f, packed, 0.0F, 0.0F, 0.0F)
  }
  internal func pushEnumOrdinal(f StyleField, ordinal int32) { push(f, float32(ordinal), 0.0F, 0.0F, 0.0F) }
  internal func pushInt32(f StyleField, value int32) {
    push(f, float32(value >> 16), float32(value & int32(65535)), 0.0F, 0.0F)
  }
  internal func pushText(f StyleField, value string) {
    addEntry(StyleEntry{ Field: f, Payload: value })
  }
  internal func pushGradient(f StyleField, value Gradient?) {
    addEntry(StyleEntry{ Field: f, Payload: value })
  }
  internal func pushBoxShadowStack(value BoxShadowStack) {
    addEntry(StyleEntry{ Field: StyleField.BoxShadows, Payload: value })
  }

  internal func pushTextShadowStack(value BoxShadowStack) {
    addEntry(StyleEntry{ Field: StyleField.TextShadows, Payload: value })
  }

  internal func pushPath(f StyleField, value VectorPath) {
    addEntry(StyleEntry{ Field: f, Payload: value.payload })
  }
  internal func pushImageSource(f StyleField, value ImageSourceProvider?) {
    addEntry(StyleEntry{ Field: f, Payload: value })
  }
  internal func pushShaderEffect(f StyleField, value ShaderEffect?) {
    addEntry(StyleEntry{ Field: f, Payload: value })
  }
  internal func pushScrollbar(f StyleField, value Scrollbar?) {
    addEntry(StyleEntry{ Field: f, Payload: value })
    if value != nil { entries?.MarkScrollbar() }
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

  /// Sets the preferred width.
  public prop Width Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.Width, value, "Width", false, true, true)
    }
  }
  /// Sets the preferred height.
  public prop Height Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.Height, value, "Height", false, true, true)
    }
  }
  /// Sets the minimum width. When unset, a shrinking flex item stops at 0 if its overflow is Scroll or Hidden, else at its Width, else at its content width. Set 0 to let any item shrink further.
  public prop MinWidth Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.MinWidth, value, "MinWidth", false, true, false)
    }
  }
  /// Sets the minimum height. When unset, a shrinking flex item stops at 0 if its overflow is Scroll or Hidden, else at its Height, else at its content height. Set 0 to let any item shrink further.
  public prop MinHeight Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.MinHeight, value, "MinHeight", false, true, false)
    }
  }
  /// Sets the maximum width.
  public prop MaxWidth Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.MaxWidth, value, "MaxWidth", false, true, false)
    }
  }
  /// Sets the maximum height.
  public prop MaxHeight Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.MaxHeight, value, "MaxHeight", false, true, false)
    }
  }
  /// Sets the preferred width-to-height ratio.
  public prop AspectRatio float64 {
    set {
      CheckMutable()
      pushScalar(StyleField.AspectRatio, checkedNonNegative(value, "AspectRatio"))
    }
  }
  /// Sets padding in CSS top, right, bottom, left order.
  public prop Padding Edges {
    set {
      CheckMutable()
      pushEdges(value, true)
    }
  }
  /// Sets padding at the inline start edge.
  public prop PaddingStart Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.PaddingStart, value, "PaddingStart", false, true, false)
    }
  }
  /// Sets padding at the inline end edge.
  public prop PaddingEnd Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.PaddingEnd, value, "PaddingEnd", false, true, false)
    }
  }
  /// Sets margins in CSS top, right, bottom, left order.
  public prop Margin Edges {
    set {
      CheckMutable()
      pushEdges(value, false)
    }
  }
  /// Sets the margin at the inline start edge.
  public prop MarginStart Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.MarginStart, value, "MarginStart", true, true, false)
    }
  }
  /// Sets the margin at the inline end edge.
  public prop MarginEnd Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.MarginEnd, value, "MarginEnd", true, true, false)
    }
  }
  /// Sets the gap between rows and columns.
  public prop Gap Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.Gap, value, "Gap", false, true, false)
    }
  }
  /// Sets the gap between rows.
  public prop RowGap Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.RowGap, value, "RowGap", false, true, false)
    }
  }
  /// Sets the gap between columns.
  public prop ColumnGap Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.ColumnGap, value, "ColumnGap", false, true, false)
    }
  }
  /// Sets the main-axis direction.
  public prop FlexDirection FlexDirection {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.FlexDirection, int32(value))
    }
  }
  /// Sets whether items wrap onto multiple lines.
  public prop FlexWrap FlexWrap {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.FlexWrap, int32(value))
    }
  }
  /// Sets main-axis item distribution.
  public prop JustifyContent JustifyContent {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.JustifyContent, int32(value))
    }
  }
  /// Sets cross-axis alignment for child items.
  public prop AlignItems AlignItems {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.AlignItems, int32(value))
    }
  }
  /// Sets this item's cross-axis alignment.
  public prop AlignSelf AlignSelf {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.AlignSelf, int32(value))
    }
  }
  /// Sets cross-axis line distribution.
  public prop AlignContent AlignContent {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.AlignContent, int32(value))
    }
  }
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
  public prop FlexGrow float64 {
    set {
      CheckMutable()
      pushScalar(StyleField.FlexGrow, checkedNonNegative(value, "FlexGrow"))
    }
  }
  /// Sets the flex shrink factor. The default is 1. Set 0 to keep an item at its base size when its container is too small.
  public prop FlexShrink float64 {
    set {
      CheckMutable()
      pushScalar(StyleField.FlexShrink, checkedNonNegative(value, "FlexShrink"))
    }
  }
  /// Sets the initial main-axis size.
  public prop FlexBasis Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.FlexBasis, value, "FlexBasis", false, true, true)
    }
  }
  /// Sets relative, absolute, or static positioning.
  public prop Position PositionType {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.Position, int32(value))
    }
  }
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
  public prop Left Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.Left, value, "Left", true, true, false)
    }
  }
  /// Sets the inline start position offset.
  public prop Start Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.Start, value, "Start", true, true, false)
    }
  }
  /// Sets the top position offset.
  public prop Top Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.Top, value, "Top", true, true, false)
    }
  }
  /// Sets the right position offset.
  public prop Right Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.Right, value, "Right", true, true, false)
    }
  }
  /// Sets the inline end position offset.
  public prop End Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.End, value, "End", true, true, false)
    }
  }
  /// Sets the bottom position offset.
  public prop Bottom Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.Bottom, value, "Bottom", true, true, false)
    }
  }
  /// Sets whether the element participates in layout.
  public prop Display Display {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.Display, int32(value))
    }
  }
  /// Sets the inherited inline direction used by layout and logical edges.
  public prop Direction Direction {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.Direction, int32(value))
    }
  }
  /// Sets whether this element and its descendants paint and receive input.
  /// Hidden elements remain in layout and retain their state.
  public prop Visibility Visibility {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.Visibility, int32(value))
    }
  }
  /// Sets this element's stacking order among direct siblings.
  public prop ZIndex int32 {
    set {
      CheckMutable()
      pushInt32(StyleField.ZIndex, value)
    }
  }
  /// Sets overflow handling on both axes.
  public prop Overflow Overflow{
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.OverflowX, int32(value))
      pushEnumOrdinal(StyleField.OverflowY, int32(value))
    }
  }
  /// Sets horizontal overflow handling.
  public prop OverflowX Overflow {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.OverflowX, int32(value))
    }
  }
  /// Sets vertical overflow handling.
  public prop OverflowY Overflow {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.OverflowY, int32(value))
    }
  }
  /// Sets scrollbar visibility on both axes.
  public prop ScrollbarVisibility ScrollbarVisibility{
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.ScrollbarVisibilityX, int32(value))
      pushEnumOrdinal(StyleField.ScrollbarVisibilityY, int32(value))
    }
  }
  /// Sets horizontal scrollbar visibility.
  public prop ScrollbarVisibilityX ScrollbarVisibility{
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.ScrollbarVisibilityX, int32(value))
    }
  }
  /// Sets vertical scrollbar visibility.
  public prop ScrollbarVisibilityY ScrollbarVisibility{
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.ScrollbarVisibilityY, int32(value))
    }
  }
  /// Sets scrollbar presentation on both axes.
  public prop Scrollbar Scrollbar?{
    set {
      CheckMutable()
      pushScrollbar(StyleField.ScrollbarX, value)
      pushScrollbar(StyleField.ScrollbarY, value)
    }
  }
  /// Sets horizontal scrollbar presentation.
  public prop ScrollbarX Scrollbar?{
    set {
      CheckMutable()
      pushScrollbar(StyleField.ScrollbarX, value)
    }
  }
  /// Sets vertical scrollbar presentation.
  public prop ScrollbarY Scrollbar?{
    set {
      CheckMutable()
      pushScrollbar(StyleField.ScrollbarY, value)
    }
  }
  /// Sets the inherited system pointer cursor.
  public prop Cursor Cursor {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.Cursor, int32(value))
    }
  }
  /// Sets the background color.
  public prop BackgroundColor Color {
    set {
      CheckMutable()
      pushColor(StyleField.BackgroundColor, value)
    }
  }
  /// Binds the background color without rebuilding or changing layout.
  public prop BackgroundColorAnim Anim[Color]? {
    set {
      CheckMutable()
      pushPaintColor(StyleField.BackgroundColor, value)
    }
  }
  /// Sets or explicitly clears the background gradient.
  /// A non-nil gradient wins over BackgroundColor when both apply.
  /// Matching gradient types and stop counts interpolate through TransitionProperty.BackgroundGradient.
  public prop BackgroundGradient Gradient? {
    set {
      CheckMutable()
      pushGradient(StyleField.BackgroundGradient, value)
    }
  }
  /// Sets the owned or provider-backed background source.
  public prop BackgroundImageSource ImageSourceProvider? {
    set {
      CheckMutable()
      pushImageSource(StyleField.BackgroundImageSource, value)
    }
  }
  /// Sets how the background image fits its border box. The default is Cover.
  public prop BackgroundImageFit ImageFit {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.BackgroundImageFit, int32(value))
    }
  }
  /// Sets a vector path with a contour that clips this element and its descendants.
  public prop ClipPath VectorPath{
    set {
      CheckMutable()
      if value.CommandCount != 0 && !PathGeometry.For(value).HasFillContour {
        throw ArgumentException("ClipPath must contain a non-empty contour", "ClipPath")
      }
      pushPath(StyleField.ClipPath, value)
    }
  }
  /// Sets how ClipPath maps into the element border box. The default is Fill.
  public prop ClipPathFit ShapeFit {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.ClipPathFit, int32(value))
    }
  }
  /// Sets the fill rule used by ClipPath.
  public prop ClipPathFillRule FillRule{
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.ClipPathFillRule, int32(value))
    }
  }
  /// Sets the radius of all border corners.
  public prop BorderRadius Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.BorderRadius, value, "BorderRadius", false, false, false)
    }
  }
  /// Sets the top-left border radius.
  public prop BorderTopLeftRadius Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.BorderTopLeftRadius, value, "BorderTopLeftRadius", false, false, false)
    }
  }
  /// Sets the top-right border radius.
  public prop BorderTopRightRadius Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.BorderTopRightRadius, value, "BorderTopRightRadius", false, false, false)
    }
  }
  /// Sets the bottom-left border radius.
  public prop BorderBottomLeftRadius Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.BorderBottomLeftRadius, value, "BorderBottomLeftRadius", false, false, false)
    }
  }
  /// Sets the bottom-right border radius.
  public prop BorderBottomRightRadius Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.BorderBottomRightRadius, value, "BorderBottomRightRadius", false, false, false)
    }
  }
  /// Sets box border widths in CSS top, right, bottom, left order.
  public prop BorderWidth Edges {
    set {
      CheckMutable()
      pushBorderWidths(value)
    }
  }
  /// Sets the box border width at the inline start edge.
  public prop BorderStartWidth Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.BorderStartWidth, value, "BorderStartWidth", false, false, false)
    }
  }
  /// Sets the box border width at the inline end edge.
  public prop BorderEndWidth Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.BorderEndWidth, value, "BorderEndWidth", false, false, false)
    }
  }
  /// Sets box border colors in CSS top, right, bottom, left order.
  public prop BorderColor Edges[Color] {
    set {
      CheckMutable()
      pushBorderColors(value)
    }
  }
  /// Binds all box border colors.
  public prop BorderColorAnim Anim[Color]? {
    set {
      CheckMutable()
      pushPaintColor(StyleField.BorderLeftColor, value)
      pushPaintColor(StyleField.BorderTopColor, value)
      pushPaintColor(StyleField.BorderRightColor, value)
      pushPaintColor(StyleField.BorderBottomColor, value)
    }
  }
  /// Sets the box border color at the inline start edge.
  public prop BorderStartColor Color {
    set {
      CheckMutable()
      pushColor(StyleField.BorderStartColor, value)
    }
  }
  /// Binds the border color at the inline start edge.
  public prop BorderStartColorAnim Anim[Color]? {
    set {
      CheckMutable()
      pushPaintColor(StyleField.BorderStartColor, value)
    }
  }
  /// Sets the box border color at the inline end edge.
  public prop BorderEndColor Color {
    set {
      CheckMutable()
      pushColor(StyleField.BorderEndColor, value)
    }
  }
  /// Binds the border color at the inline end edge.
  public prop BorderEndColorAnim Anim[Color]? {
    set {
      CheckMutable()
      pushPaintColor(StyleField.BorderEndColor, value)
    }
  }
  /// Sets how box border edges paint. Dashed and Dotted stroke one ring
  /// using the top border width and color. Shape strokes are unchanged.
  public prop BorderStyle BorderStyle {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.BorderStyle, int32(value))
    }
  }
  /// Sets the non-negative pixel thickness of the box outline.
  /// Shape does not paint box outlines.
  public prop OutlineWidth Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.OutlineWidth, value, "OutlineWidth", false, false, false)
    }
  }
  /// Sets the color of the box outline.
  public prop OutlineColor Color {
    set {
      CheckMutable()
      pushColor(StyleField.OutlineColor, value)
    }
  }
  /// Binds the outline color without rebuilding or changing layout.
  public prop OutlineColorAnim Anim[Color]? {
    set {
      CheckMutable()
      pushPaintColor(StyleField.OutlineColor, value)
    }
  }
  /// Sets the signed pixel offset from the border edge. Positive values move the outline outward.
  /// Within non-scrolling clipping ancestors, a clipped outward outline moves inward onto the control.
  /// Where it meets a rounded clip corner, it takes that clip's padding-edge radius.
  /// Fitting stops at the nearest portal or visual transform. Axes with a scroll range or offset are not fitted.
  public prop OutlineOffset Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.OutlineOffset, value, "OutlineOffset", true, false, false)
    }
  }
  /// Sets opacity from 0 through 1.
  public prop Opacity float64 {
    set {
      CheckMutable()
      pushScalar(StyleField.Opacity, normalizeOpacity(value))
    }
  }
  /// Binds opacity. The animation wins over Opacity and TransitionMs until removed.
  public prop OpacityAnim Anim[float64]? {
    set {
      CheckMutable()
      pushPaintNumber(StyleField.Opacity, value)
    }
  }
  /// Sets the Gaussian blur radius, from 0 through 64 pixels, applied to the window
  /// content behind the border box. BorderRadius, clips and Opacity apply to the blur.
  public prop BackdropBlur float64 {
    set {
      CheckMutable()
      pushScalar(StyleField.BackdropBlur, normalizeBackdropBlur(value))
    }
  }
  /// Sets how this element and its descendants composite with the backdrop.
  public prop BlendMode BlendMode {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.BlendMode, int32(value))
    }
  }
  /// Sets a layout-neutral fragment effect over the element and its retained subtree.
  public prop ShaderEffect ShaderEffect? {
    set {
      CheckMutable()
      pushShaderEffect(StyleField.ShaderEffect, value)
    }
  }
  /// Sets a layout-neutral 2D transform for this element and its descendants.
  /// Components interpolate only when their length units match.
  public prop Transform PanelTransform {
    set {
      CheckMutable()
      pushTransform(value)
    }
  }
  /// Binds translation in pixels without changing layout. Other Transform components remain declared.
  public prop TranslateAnim Anim[Point]? {
    set {
      CheckMutable()
      if let source = value {
        addEntry(StyleEntry{ Field: StyleField.TransformTranslateX,
          Payload: PaintBinding(StyleField.TransformTranslateX, translation: source) })
        addEntry(StyleEntry{ Field: StyleField.TransformTranslateY,
          Payload: PaintBinding(StyleField.TransformTranslateY, translation: source) })
      }
    }
  }
  /// Binds the uniform scale factor without changing layout.
  public prop ScaleAnim Anim[float64]? {
    set {
      CheckMutable()
      pushPaintNumber(StyleField.TransformScale, value)
    }
  }
  /// Sets the horizontal transform origin. The default is 50 percent.
  public prop TransformOriginX Length{
    set {
      CheckMutable()
      pushLength(StyleField.TransformOriginX, normalizeTransformOrigin(value, "TransformOriginX"))
    }
  }
  /// Sets the vertical transform origin. The default is 50 percent.
  public prop TransformOriginY Length{
    set {
      CheckMutable()
      pushLength(StyleField.TransformOriginY, normalizeTransformOrigin(value, "TransformOriginY"))
    }
  }
  /// Sets one outer or inset shadow as a one-item shadow stack.
  /// Shapes shadow their painted fill and stroke geometry.
  public prop BoxShadow BoxShadow{
    set {
      CheckMutable()
      pushBoxShadowStack(singleBoxShadow(value))
    }
  }
  /// Sets the defensively copied front-to-back shadow stack. An empty array clears state-layer shadows.
  /// Shape shadows follow painted fill and stroke geometry.
  public prop BoxShadows []BoxShadow {
    set {
      CheckMutable()
      pushBoxShadowStack(copyBoxShadows(value))
    }
  }
  /// Sets one inherited text shadow as a one-item shadow stack.
  public prop TextShadow TextShadow {
    set {
      CheckMutable()
      pushTextShadowStack(singleTextShadow(value))
    }
  }
  /// Sets the defensively copied inherited front-to-back text shadow stack.
  /// An empty array clears inherited text shadows.
  /// TransitionProperty.TextShadow interpolates matching counts, including transparent shadows.
  public prop TextShadows []TextShadow {
    set {
      CheckMutable()
      pushTextShadowStack(copyTextShadows(value))
    }
  }
  /// Sets preferred font family names, never file paths. Register files with FontSource.FromPath.
  public prop FontFamily string {
    set {
      CheckMutable()
      pushText(StyleField.FontFamily, value)
    }
  }

  /// Sets the inherited BCP 47 language used for text shaping. Empty uses the shaper default.
  public prop Language string{
    set {
      CheckMutable()
      if value == nil { throw ArgumentNullException("Language") }
      if value.Length > 64 || value.IndexOf('\0') >= 0 { throw ArgumentException("Language must fit a 64-character language tag", "Language") }
      pushText(StyleField.Language, value)
    }
  }
  /// Sets the font size.
  public prop FontSize Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.FontSize, value, "FontSize", false, false, false)
    }
  }
  /// Sets the text color.
  public prop Color Color {
    set {
      CheckMutable()
      pushColor(StyleField.Color, value)
    }
  }
  /// Binds the inherited text color without rebuilding or changing layout.
  public prop ColorAnim Anim[Color]? {
    set {
      CheckMutable()
      pushPaintColor(StyleField.Color, value)
    }
  }
  /// Sets the inherited non-negative pixel width of the glyph stroke.
  /// The stroke is paint-only and outlines glyphs only.
  public prop TextStrokeWidth Length{
    set {
      CheckMutable()
      let normalized = value.Unit == LengthUnit.Unset ? Length.Pixels(0) : value
      pushCheckedLength(StyleField.TextStrokeWidth, normalized, "TextStrokeWidth", false, false, false)
    }
  }
  /// Sets the inherited glyph stroke color without changing text layout.
  public prop TextStrokeColor Color {
    set {
      CheckMutable()
      pushColor(StyleField.TextStrokeColor, value)
    }
  }
  /// Binds the inherited glyph stroke color without changing text layout.
  public prop TextStrokeColorAnim Anim[Color]? {
    set {
      CheckMutable()
      pushPaintColor(StyleField.TextStrokeColor, value)
    }
  }
  /// Sets the font weight.
  public prop FontWeight float64 {
    set {
      CheckMutable()
      pushScalar(StyleField.FontWeight, checkedNonNegative(value, "FontWeight"))
    }
  }
  /// Sets the font style.
  public prop FontStyle FontStyle {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.FontStyle, int32(value))
    }
  }
  /// Sets added spacing between letters.
  public prop LetterSpacing Length {
    set {
      CheckMutable()
      pushCheckedLength(StyleField.LetterSpacing, value, "LetterSpacing", true, false, false)
    }
  }
  /// Sets line height to FontSize times LineHeight for Text and TextEditor.
  /// Font overflow remains above the first editor line and below the last. Inline slots may increase line height.
  public prop LineHeight float64 {
    set {
      CheckMutable()
      pushScalar(StyleField.LineHeight, checkedNonNegative(value, "LineHeight"))
    }
  }
  /// Sets horizontal text alignment.
  public prop TextAlign TextAlign {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.TextAlign, int32(value))
    }
  }
  /// Sets the inherited lines painted with text. Values can be combined.
  public prop TextDecoration TextDecoration{
    set {
      CheckMutable()
      let bits = int32(value)
      if (bits & ~int32(3)) != 0 {
        throw ArgumentOutOfRangeException("TextDecoration")
      }
      pushEnumOrdinal(StyleField.TextDecoration, bits)
    }
  }
  /// Sets whether static text wraps at soft-wrap opportunities.
  public prop TextWrap TextWrap {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.TextWrap, int32(value))
    }
  }
  /// Sets how overflowing static text is trimmed.
  public prop TextTrimming TextTrimming {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.TextTrimming, int32(value))
    }
  }
  /// Caps visual lines in static Text. Zero keeps all lines; negative values throw ArgumentOutOfRangeException.
  /// It does not inherit, change TextEntry, or interpolate through transitions.
  public prop TextMaxLines int32{
    set {
      CheckMutable()
      if value < 0 { throw ArgumentOutOfRangeException("TextMaxLines") }
      pushInt32(StyleField.TextMaxLines, value)
    }
  }
  /// Sets inherited invariant casing for static Text. TextEntry is unchanged.
  public prop TextTransform TextTransform {
    set {
      CheckMutable()
      pushEnumOrdinal(StyleField.TextTransform, int32(value))
    }
  }

  internal func pushPaintNumber(field StyleField, value Anim[float64]?) {
    if let source = value {
      addEntry(StyleEntry{ Field: field, Payload: PaintBinding(field, number: source) })
    }
  }

  internal func pushPaintColor(field StyleField, value Anim[Color]?) {
    if let source = value {
      addEntry(StyleEntry{ Field: field, Payload: PaintBinding(field, colour: source) })
    }
  }

  internal func pushEdges(value Edges, padding bool) {
    let name = padding ? "Padding" : "Margin"
    let allowNegative = !padding
    if value.Uniform {
      pushCheckedLength(padding ? StyleField.Padding : StyleField.Margin,
        value.UniformValue, name, allowNegative, true, false)
    }
    if value.HasTop {
      pushCheckedLength(padding ? StyleField.PaddingTop : StyleField.MarginTop,
        value.Top, padding ? "Padding.Top" : "Margin.Top", allowNegative, true, false)
    }
    if value.HasRight {
      pushCheckedLength(padding ? StyleField.PaddingRight : StyleField.MarginRight,
        value.Right, padding ? "Padding.Right" : "Margin.Right", allowNegative, true, false)
    }
    if value.HasBottom {
      pushCheckedLength(padding ? StyleField.PaddingBottom : StyleField.MarginBottom,
        value.Bottom, padding ? "Padding.Bottom" : "Margin.Bottom", allowNegative, true, false)
    }
    if value.HasLeft {
      pushCheckedLength(padding ? StyleField.PaddingLeft : StyleField.MarginLeft,
        value.Left, padding ? "Padding.Left" : "Margin.Left", allowNegative, true, false)
    }
  }

  internal func pushBorderWidths(value Edges) {
    if value.Uniform {
      pushCheckedLength(StyleField.BorderLeftWidth, value.UniformValue, "BorderWidth", false, false, false)
      pushCheckedLength(StyleField.BorderTopWidth, value.UniformValue, "BorderWidth", false, false, false)
      pushCheckedLength(StyleField.BorderRightWidth, value.UniformValue, "BorderWidth", false, false, false)
      pushCheckedLength(StyleField.BorderBottomWidth, value.UniformValue, "BorderWidth", false, false, false)
    }
    if value.HasTop {
      pushCheckedLength(StyleField.BorderTopWidth, value.Top, "BorderWidth.Top", false, false, false)
    }
    if value.HasRight {
      pushCheckedLength(StyleField.BorderRightWidth, value.Right, "BorderWidth.Right", false, false, false)
    }
    if value.HasBottom {
      pushCheckedLength(StyleField.BorderBottomWidth, value.Bottom, "BorderWidth.Bottom", false, false, false)
    }
    if value.HasLeft {
      pushCheckedLength(StyleField.BorderLeftWidth, value.Left, "BorderWidth.Left", false, false, false)
    }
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
        if field > StyleField.MaxHeight && field != StyleField.FlexBasis {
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
          || value.Unit == LengthUnit.Vh && value.VhPart < 0.0F) { throw ArgumentOutOfRangeException(name) }
      } else if value.Unit == LengthUnit.Percent && !allowsPercent {
        throw ArgumentOutOfRangeException(name)
      }
      if !allowsNegative && value.Unit < LengthUnit.Relative && value.Value < 0.0F {
        throw ArgumentOutOfRangeException(name)
      }
      pushLength(field, value)
    }

  internal func checkedNonNegative(value float64, name string) float64 {
    if Double.IsNaN(value) || Double.IsInfinity(value) || value < 0.0 {
      throw ArgumentOutOfRangeException(name)
    }
    return value
  }

  internal func normalizeBackdropBlur(value float64) float64 {
    if !motionFinite(value) {
      throw ArgumentOutOfRangeException("BackdropBlur")
    }
    if value < 0.0 { return 0.0 }
    return if value > 64.0 { 64.0 } else { value }
  }

  internal func normalizeOpacity(value float64) float64 {
    if !motionFinite(value) {
      throw ArgumentOutOfRangeException("Opacity")
    }
    if value < 0.0 { return 0.0 }
    return if value > 1.0 { 1.0 } else { value }
  }
}
