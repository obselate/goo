package Goo

import System
import System.Collections.Generic
import System.Threading.Tasks

/// Base class for all styled, interactive UI elements in the Goo tree.
public abstract class Element : Blob {
  internal var styleStorage StyleStorage
  private var children IList[Blob]?
  internal var className string?
  internal var Interaction BlobInteractionData?

  internal init(kind BlobKind = BlobKind.Other) : base(kind) { styleStorage.ownerObj = this }
  internal init(kind BlobKind, callbackOwner Cell?) : base(kind, callbackOwner) { styleStorage.ownerObj = this }

  internal prop StyleInteraction StyleInteractionData? { get -> styleStorage.StyleInteraction }
  internal prop TransitionSelection StyleMask {
    get -> styleStorage.StyleInteraction?.TransitionSelection ?? allTransitionSelection()
  }
  internal func Entries() StyleEntries? -> styleStorage.Entries()
  internal func initSharedEntries(sharedBase StyleEntries) { styleStorage.InitSharedEntries(sharedBase) }
  internal func addEntry(value StyleEntry) {
    styleStorage.AddEntry(value)
    onEntriesMutated()
  }
  internal open func onEntriesMutated() { }

  internal func EnsureInteraction() BlobInteractionData -> Interaction ??= BlobInteractionData()
  internal func mutInter(any bool) BlobInteractionData? {
    CheckMutable()
    return Interaction != nil || any ? EnsureInteraction() : nil
  }
  internal func mutRare(any bool) BlobRareData? {
    CheckMutable()
    return Rare != nil || any ? EnsureRare() : nil
  }
  private func mutateStyle(apply Action) {
    CheckMutable()
    apply()
    updateSparseInputState()
  }

  internal func getLength(f StyleField) Length? -> styleStorage.GetLength(f)
  internal func setLength(f StyleField, v Length?, m int32 = 2) { styleStorage.SetLength(f, v, m) }
  internal func getColor(f StyleField) Color? -> styleStorage.GetColor(f)
  internal func setColor(f StyleField, v Color?) { styleStorage.SetColor(f, v) }
  internal func getFloat(f StyleField) float64? -> styleStorage.GetScalar(f)
  internal func setFloat(f StyleField, v float64?) { styleStorage.SetNonNegScalar(f, v) }
  internal func getEnum[T struct](f StyleField) T? -> styleStorage.GetEnum[T](f)
  internal func setEnum[T struct](f StyleField, v T?, max int32) { styleStorage.SetEnum(f, v, max) }
  private func getPayload[T class](f StyleField) T? -> styleStorage.GetObj[T](f)
  private func setPayload(f StyleField, v object?, txt bool = false) { styleStorage.SetPayload(f, v, txt) }
  private func getEdges(g StyleField, l StyleField) Edges? -> styleStorage.GetEdges(g, l)
  private func setEdges(v Edges?, g StyleField, l StyleField, n string, neg bool, pct bool, ins bool = false) {
    styleStorage.SetEdgeGroup(v, g, l, n, neg, pct, ins)
  }
  private prop styleInteraction StyleInteractionData? { get -> styleStorage.StyleInteraction }

  internal prop elLayout LayoutAlgorithm? {
    get -> CustomLayouts.BlobValue(this)
    set {
      CheckMutable()
      CustomLayouts.SetBlobValue(this, value)
    }
  }
  internal prop elDrags bool {
    get -> Rare?.ContainerDragsWindow ?? false
    set { if let d = mutRare(value) { d.ContainerDragsWindow = value } }
  }
  internal prop elFocusScope FocusScopeOptions? {
    get -> Rare?.ContainerFocusScope
    set { if let d = mutRare(value != nil) { d.ContainerFocusScope = value } }
  }
  internal prop elGap Length? { get -> getLength(StyleField.Gap) set -> setLength(StyleField.Gap, value) }
  internal prop elRowGap Length? { get -> getLength(StyleField.RowGap) set -> setLength(StyleField.RowGap, value) }
  internal prop elColGap Length? { get -> getLength(StyleField.ColumnGap) set -> setLength(StyleField.ColumnGap, value) }
  internal prop elFlexDir FlexDirection? {
    get -> getEnum[FlexDirection](StyleField.FlexDirection) set -> setEnum(StyleField.FlexDirection, value, 3) }
  internal prop elFlexWrap FlexWrap? {
    get -> getEnum[FlexWrap](StyleField.FlexWrap) set -> setEnum(StyleField.FlexWrap, value, 2) }
  internal prop elJustify JustifyContent? {
    get -> getEnum[JustifyContent](StyleField.JustifyContent) set -> setEnum(StyleField.JustifyContent, value, 5) }
  internal prop elAlignItems AlignItems? {
    get -> getEnum[AlignItems](StyleField.AlignItems) set -> setEnum(StyleField.AlignItems, value, 4) }
  internal prop elAlignContent AlignContent? {
    get -> getEnum[AlignContent](StyleField.AlignContent) set -> setEnum(StyleField.AlignContent, value, 5) }
  internal prop elScroll Scrollbar? {
    get -> styleStorage.GetScrollbarPair() set -> styleStorage.SetScrollbarPair(value) }
  internal prop elScrollX Scrollbar? {
    get -> getPayload[Scrollbar](StyleField.ScrollbarX) set -> styleStorage.SetScrollbar(StyleField.ScrollbarX, value) }
  internal prop elScrollY Scrollbar? {
    get -> getPayload[Scrollbar](StyleField.ScrollbarY) set -> styleStorage.SetScrollbar(StyleField.ScrollbarY, value) }

  internal prop inputCallbacks InputCallbackSet? {
    get -> Interaction?.InputCallbacks
    set { if Interaction != nil || value != nil { EnsureInteraction().InputCallbacks = value } } }

  internal func GetChildren() IList[Blob] -> children ??= OwnedChildren(this)
  internal func SetChildren(value IList[Blob]) {
    CheckMutable()
    children = value.IsReadOnly ? OwnedChildren(this, GetType(), value) : value
  }
  internal func SetChildrenSpan(source ReadOnlySpan[Blob]) {
    if source.Length > 0 { children = OwnedChildren(this, GetType(), source) }
  }
  internal func FreezeChildren() IList[Blob] {
    if let owned = children as OwnedChildren && owned.Owner == this { return owned }
    children = (children?.Count ?? 0) == 0 ? Blob.emptyChildren : OwnedChildren(nil, GetType(), children!!)
    return children!!
  }
  internal func ChildCount() int32 -> children?.Count ?? 0

  internal func GetChildEnumerator() ArraySegment[Blob].Enumerator {
    guard let list = children else { return ArraySegment[Blob].Empty.GetEnumerator() }
    if let owned = list as OwnedChildren { return owned.GetSegmentEnumerator() }
    let copy = [list.Count]Blob
    for i in 0 ... list.Count { copy[i] = list[i] }
    return ArraySegment[Blob](copy).GetEnumerator()
  }

  internal prop AuthoredHitTestSelf bool {
    get -> bit(1024)
    set {
      mutBit(1024, value)
      blobState = blobState | 32768
    }
  }
  internal prop HasAuthoredHitTestSelf bool { get -> bit(32768) }

  internal override func Freeze(descendants bool = false, depth int32 = 0) {
    if IsFrozen { return }
    if descendants { Reconciler.CheckTreeDepth(depth) }
    blobState = blobState | 4096
    let owner = GetType()
    styleStorage.FreezeStyle(owner, depth)
    Rare?.DefaultStyle?.FreezeStyle(owner, depth)
    if HasAccessibility { Interaction?.Accessibility?.Freeze(owner) }
    var frozen IList[Blob]?
    switch Kind {
      case BlobKind.Container, BlobKind.Button, BlobKind.Portal { frozen = FreezeChildren() }
      case BlobKind.Image {
        let img = cast[Image](this)
        img.Placeholder?.Freeze(true, depth + 1)
        img.Fallback?.Freeze(true, depth + 1)
      }
      case BlobKind.GpuSurface { cast[GpuSurface](this).Fallback?.Freeze(true, depth + 1) }
      case BlobKind.Text {
        if let ranges = cast[Text](this).StyleRangeValues {
          for entry in ranges { entry.Style.FreezeStyle(owner, depth) }
        }
      }
      case _ { }
    }
    if let list = frozen && descendants {
      for i in 0 ... list.Count { list[i].Freeze(true, depth + 1) }
    }
  }

  /// Gets or sets the consumer-owned handle attached while this element is mounted.
  public prop Handle ElementHandle? {
    get -> Rare?.Handle
    set {
      if let d = mutRare(value != nil) { d.Handle = value }
      setBit(64, value != nil)
    }
  }
  internal prop HasElementHandle bool { get -> bit(64) }

  /// Gets or sets the descendant that also resolves FocusStyle while this owner has visible focus.
  public prop FocusTarget ElementHandle? {
    get -> InputCallbacks.BlobFocusTarget(this)
    set -> mutateStyle(() -> InputCallbacks.SetBlobFocusTarget(this, value)) }

  /// Gets or sets directional focus opt-in and explicit neighbor overrides for this element or subtree.
  public prop FocusNavigation FocusNavigation? {
    get -> InputCallbacks.BlobFocusNavigation(this)
    set -> mutateStyle(() -> InputCallbacks.SetBlobFocusNavigation(this, value)) }

  /// Gets or sets the platform-neutral accessibility declaration for this element.
  public prop Accessibility Accessibility? {
    get -> Interaction?.MergedAccessibility()
    set {
      if let d = mutInter(value != nil) {
        d.Accessibility = value
        setBit(128, d.HasAccessibility)
      }
    }
  }

  /// Gets or sets the accessible name. It wins over the name in Accessibility. Empty means not set.
  public prop AccessibilityName string {
    get -> Accessibility?.Name ?? ""
    set {
      let name = value ?? ""
      if let d = mutInter(name != "") {
        d.EnsureAccessibilityParts().Name = name
        setBit(128, d.HasAccessibility)
      }
    }
  }

  /// Gets or sets the accessible role. It wins over the role in Accessibility. Auto means not set.
  public prop AccessibilityRole Goo.AccessibilityRole {
    get -> Accessibility?.Role ?? Goo.AccessibilityRole.Auto
    set {
      if let d = mutInter(value != Goo.AccessibilityRole.Auto) {
        d.EnsureAccessibilityParts().Role = value
        setBit(128, d.HasAccessibility)
      }
    }
  }

  internal prop HasAccessibility bool { get -> bit(128) }
  internal prop HasPassiveTextRanges bool { get -> bit(256) set -> setBit(256, value) }
  internal prop HasSparseInputState bool { get -> bit(32) }

  /// Gets or sets space-separated class tokens matched against Theme.Classes in declaration order.
  public prop Class string? {
    get -> className set -> setMut(&className, value) }
  /// Gets or sets a low-priority fallback style applied below any active Theme and inline declarations.
  public prop DefaultStyle Style? {
    get -> Rare?.DefaultStyle set { if let d = mutRare(value != nil) { d.DefaultStyle = value } } }
  /// Gets or sets whether this element can receive keyboard focus.
  public prop Focusable bool {
    get -> bit(4)
    set {
      mutBit(4, value)
      blobState = blobState | 2048
    }
  }
  internal prop HasAuthoredFocusable bool { get -> bit(2048) }
  internal prop TakesFocus bool { get -> bit(4 | 16) && (bit(4) || !bit(2048)) }
  /// Gets or sets whether a focusable element participates in sequential Tab navigation. Defaults to true.
  public prop TabStop bool { get -> !bit(512) set -> mutBit(512, !value) }
  /// Gets or sets whether this element and its descendants reject input.
  /// A parent still gets hover, pointer events, the wheel and drops over them, but no click.
  public prop Disabled bool { get -> bit(8) set -> mutBit(8, value) }
  /// Gets or sets whether this element takes the keyboard focus once, when it mounts and nothing else has it.
  /// Makes the element focusable unless Focusable is false.
  public prop AutoFocus bool { get -> bit(16) set -> mutBit(16, value) }
  internal func updateSparseInputState() { setBit(32, InputMetadata.HasState(this)) }

  /// Gets or sets the callback that runs when this element is clicked.
  public prop OnClick Action? {
    get -> Interaction?.OnClick set { if let d = mutInter(value != nil) { d.OnClick = value } } }
  /// Gets or sets the asynchronous callback that runs when this element is clicked or activated.
  public prop OnClickAsync Func[Task]? {
    get -> Interaction?.OnClickAsync set { if let d = mutInter(value != nil) { d.OnClickAsync = value } } }
  /// Gets or sets the callback that receives each pointer button press.
  public prop OnPointerDown Action[PointerEvent]? {
    get -> Interaction?.OnPointerDown set { if let d = mutInter(value != nil) { d.OnPointerDown = value } } }
  /// Gets or sets the callback that receives each pointer movement.
  public prop OnPointerMove Action[PointerEvent]? {
    get -> Interaction?.OnPointerMove set { if let d = mutInter(value != nil) { d.OnPointerMove = value } } }
  /// Gets or sets the callback that receives each pointer button release.
  public prop OnPointerUp Action[PointerEvent]? {
    get -> Interaction?.OnPointerUp set { if let d = mutInter(value != nil) { d.OnPointerUp = value } } }
  /// Gets or sets the callback that receives pointer cancellation.
  public prop OnPointerCancel Action[PointerEvent]? {
    get -> Interaction?.OnPointerCancel
    set { if let d = mutInter(value != nil) { d.OnPointerCancel = value } } }
  /// Gets or sets the callback for a captured primary-pointer drag.
  public prop OnPointerDrag Action[PointerDragEvent]? {
    get -> Interaction?.OnPointerDrag set { if let d = mutInter(value != nil) { d.OnPointerDrag = value } } }
  /// Gets or sets the finite, non-negative Euclidean press-to-start drag distance in layout units.
  public prop PointerDragThreshold float64 {
    get -> Interaction?.PointerDragThreshold ?? 0.0
    set {
      CheckMutable()
      if !Double.IsFinite(value) || value < 0.0 { throw ArgumentOutOfRangeException("PointerDragThreshold") }
      if Interaction != nil || value != 0.0 { EnsureInteraction().PointerDragThreshold = value }
    }
  }
  /// Gets or sets the axis measured by the drag threshold.
  public prop PointerDragAxis LayoutAxis? {
    get -> Interaction?.PointerDragAxis
    set {
      CheckMutable()
      if let axis = value && !Enum.IsDefined(axis) { throw ArgumentOutOfRangeException("PointerDragAxis") }
      if Interaction != nil || value != nil { EnsureInteraction().PointerDragAxis = value }
    }
  }
  /// Gets or sets the non-bubbling callback after this element enters the mouse hover route.
  public prop OnPointerEnter Action[PointerEvent]? {
    get -> InputCallbacks.BlobPointerEnter(this)
    set -> mutateStyle(() -> InputCallbacks.SetBlobPointerEnter(this, value)) }
  /// Gets or sets the non-bubbling callback after this element leaves the mouse hover route.
  public prop OnPointerLeave Action[PointerEvent]? {
    get -> InputCallbacks.BlobPointerLeave(this)
    set -> mutateStyle(() -> InputCallbacks.SetBlobPointerLeave(this, value)) }
  /// Gets or sets the callback that receives pointer wheel movement.
  public prop OnWheel Action[WheelEvent]? {
    get -> Interaction?.OnWheel set { if let d = mutInter(value != nil) { d.OnWheel = value } } }
  /// Gets or sets the key-down handler routed leaf-first from this focused element or a descendant.
  /// Return true to mark handled, suppress text input, and stop bubbling.
  public prop OnKeyDown Func[KeyEvent, bool]? {
    get -> InputCallbacks.BlobKeyDown(this) set -> mutateStyle(() -> InputCallbacks.SetBlobKeyDown(this, value)) }
  /// Gets or sets the key-up handler routed leaf-first from this focused element or a descendant.
  /// Return true to mark handled and stop bubbling.
  public prop OnKeyUp Func[KeyEvent, bool]? {
    get -> InputCallbacks.BlobKeyUp(this) set -> mutateStyle(() -> InputCallbacks.SetBlobKeyUp(this, value)) }
  /// Gets or sets the callback routed after this element or a descendant gains focus.
  public prop OnFocus Action[FocusEvent]? {
    get -> InputCallbacks.BlobFocus(this) set -> mutateStyle(() -> InputCallbacks.SetBlobFocus(this, value)) }
  /// Gets or sets the callback routed after this element or a descendant loses focus.
  public prop OnBlur Action[FocusEvent]? {
    get -> InputCallbacks.BlobBlur(this) set -> mutateStyle(() -> InputCallbacks.SetBlobBlur(this, value)) }
  /// Gets or sets optional custom IME callbacks while this element has focus.
  /// Throws InvalidOperationException for OnInput on a TextEntry or TextEditor, which use OnChange.
  public prop Ime TextIme? {
    get -> TextInputCallbacks.BlobIme(this) set -> mutateStyle(() -> TextInputCallbacks.SetBlobIme(this, value)) }
  /// Gets or sets the optional in-app drag source descriptor.
  public prop DragSource DragSource? {
    get -> DragDropMetadata.BlobSource(this) set -> mutateStyle(() -> DragDropMetadata.SetBlobSource(this, value)) }
  /// Gets or sets the optional in-app drop target descriptor.
  public prop DropTarget DropTarget? {
    get -> DragDropMetadata.BlobTarget(this) set -> mutateStyle(() -> DragDropMetadata.SetBlobTarget(this, value)) }
  /// Gets or sets reusable touch recognizers in same-owner arbitration order.
  public prop Gestures IReadOnlyList[GestureRecognizer]? {
    get -> GestureMetadata.Get(this) set -> mutateStyle(() -> GestureMetadata.Set(this, value)) }

  /// Gets or sets the base style whose declarations apply beneath this element's own declarations.
  public prop Style Style? { get -> styleStorage.BasedOn set -> styleStorage.SetBasedOn(value) }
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
  public prop AspectRatio float64? { get -> getFloat(StyleField.AspectRatio) set -> setFloat(StyleField.AspectRatio, value) }
  /// Gets or sets padding in CSS top, right, bottom, left order.
  public prop Padding Edges? {
    get -> getEdges(StyleField.Padding, StyleField.PaddingLeft)
    set -> setEdges(value, StyleField.Padding, StyleField.PaddingLeft, "Padding", false, true) }
  /// Gets or sets padding at the inline start edge.
  public prop PaddingStart Length? { get -> getLength(StyleField.PaddingStart) set -> setLength(StyleField.PaddingStart, value) }
  /// Gets or sets padding at the inline end edge.
  public prop PaddingEnd Length? { get -> getLength(StyleField.PaddingEnd) set -> setLength(StyleField.PaddingEnd, value) }
  /// Gets or sets margins in CSS top, right, bottom, left order.
  public prop Margin Edges? {
    get -> getEdges(StyleField.Margin, StyleField.MarginLeft)
    set -> setEdges(value, StyleField.Margin, StyleField.MarginLeft, "Margin", true, true) }
  /// Gets or sets the margin at the inline start edge.
  public prop MarginStart Length? { get -> getLength(StyleField.MarginStart) set -> setLength(StyleField.MarginStart, value, 3) }
  /// Gets or sets the margin at the inline end edge.
  public prop MarginEnd Length? { get -> getLength(StyleField.MarginEnd) set -> setLength(StyleField.MarginEnd, value, 3) }
  /// Gets or sets this item's cross-axis alignment.
  public prop AlignSelf AlignSelf? { get -> getEnum[AlignSelf](StyleField.AlignSelf) set -> setEnum(StyleField.AlignSelf, value, 5) }
  /// Gets or sets grow to this factor, shrink to 1, and basis to 0.
  public prop Flex float64? { get -> getFloat(StyleField.FlexGrow) set -> styleStorage.SetFlex(value) }
  /// Gets or sets the flex grow factor.
  public prop FlexGrow float64? { get -> getFloat(StyleField.FlexGrow) set -> setFloat(StyleField.FlexGrow, value) }
  /// Gets or sets the flex shrink factor.
  public prop FlexShrink float64? { get -> getFloat(StyleField.FlexShrink) set -> setFloat(StyleField.FlexShrink, value) }
  /// Gets or sets the initial main-axis size.
  public prop FlexBasis Length? { get -> getLength(StyleField.FlexBasis) set -> setLength(StyleField.FlexBasis, value, 6) }
  /// Gets or sets relative, absolute, or static positioning.
  public prop Position PositionType? {
    get -> getEnum[PositionType](StyleField.Position) set -> setEnum(StyleField.Position, value, 2) }
  /// Gets or sets position offsets in CSS top, right, bottom, left order.
  public prop Inset Edges? {
    get -> getEdges(StyleField.Width, StyleField.Left)
    set -> setEdges(value, StyleField.Width, StyleField.Left, "Inset", true, true, true) }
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
  public prop Visibility Visibility? {
    get -> getEnum[Visibility](StyleField.Visibility) set -> setEnum(StyleField.Visibility, value, 1) }
  /// Gets or sets this element's stacking order among direct siblings.
  public prop ZIndex int32? {
    get -> styleStorage.GetInt32(StyleField.ZIndex) set -> styleStorage.SetInt32(StyleField.ZIndex, value) }
  /// Gets or sets overflow handling on both axes.
  public prop Overflow Overflow? { get -> styleStorage.GetOverflow() set -> styleStorage.SetOverflow(value) }
  /// Gets or sets horizontal overflow handling.
  public prop OverflowX Overflow? { get -> getEnum[Overflow](StyleField.OverflowX) set -> setEnum(StyleField.OverflowX, value, 2) }
  /// Gets or sets vertical overflow handling.
  public prop OverflowY Overflow? { get -> getEnum[Overflow](StyleField.OverflowY) set -> setEnum(StyleField.OverflowY, value, 2) }
  /// Gets or sets linear alpha-fade widths at the inner edges of clipped or scrolled content.
  public prop OverflowFade Edges? {
    get -> getEdges(StyleField.Width, StyleField.OverflowFadeLeft)
    set -> setEdges(value, StyleField.Width, StyleField.OverflowFadeLeft, "OverflowFade", false, true) }
  /// Gets or sets the inherited system pointer cursor.
  public prop Cursor Cursor? { get -> getEnum[Cursor](StyleField.Cursor) set -> setEnum(StyleField.Cursor, value, 20) }
  /// Gets or sets the background color.
  public open prop BackgroundColor Color? {
    get -> getColor(StyleField.BackgroundColor) set -> setColor(StyleField.BackgroundColor, value) }
  /// Gets or sets the background gradient.
  public open prop BackgroundGradient Gradient? {
    get -> getPayload[Gradient](StyleField.BackgroundGradient) set -> setPayload(StyleField.BackgroundGradient, value, true) }
  /// Gets or sets the background image source.
  public open prop BackgroundImageSource ImageSource? {
    get -> getPayload[ImageSource](StyleField.BackgroundImageSource) set -> setPayload(StyleField.BackgroundImageSource, value, true) }
  /// Gets or sets how the background image fits its border box.
  public open prop BackgroundImageFit ContentFit? {
    get -> getEnum[ContentFit](StyleField.BackgroundImageFit) set -> setEnum(StyleField.BackgroundImageFit, value, 3) }
  /// Gets or sets a vector path with a contour that clips this element and its descendants.
  public prop ClipPath VectorPath? {
    get -> styleStorage.GetPath(StyleField.ClipPath) set -> styleStorage.SetClipPath(value) }
  /// Gets or sets how ClipPath maps into the element border box.
  public prop ClipPathFit ContentFit? {
    get -> getEnum[ContentFit](StyleField.ClipPathFit) set -> setEnum(StyleField.ClipPathFit, value, 3) }
  /// Gets or sets the fill rule used by ClipPath.
  public prop ClipPathFillRule FillRule? {
    get -> getEnum[FillRule](StyleField.ClipPathFillRule) set -> setEnum(StyleField.ClipPathFillRule, value, 1) }
  /// Gets or sets the radius of all border corners.
  public open prop BorderRadius Length? { get -> getLength(StyleField.BorderRadius) set -> setLength(StyleField.BorderRadius, value, 0) }
  /// Gets or sets the top-left border radius.
  public open prop BorderTopLeftRadius Length? {
    get -> getLength(StyleField.BorderTopLeftRadius) set -> setLength(StyleField.BorderTopLeftRadius, value, 0) }
  /// Gets or sets the top-right border radius.
  public open prop BorderTopRightRadius Length? {
    get -> getLength(StyleField.BorderTopRightRadius) set -> setLength(StyleField.BorderTopRightRadius, value, 0) }
  /// Gets or sets the bottom-left border radius.
  public open prop BorderBottomLeftRadius Length? {
    get -> getLength(StyleField.BorderBottomLeftRadius) set -> setLength(StyleField.BorderBottomLeftRadius, value, 0) }
  /// Gets or sets the bottom-right border radius.
  public open prop BorderBottomRightRadius Length? {
    get -> getLength(StyleField.BorderBottomRightRadius) set -> setLength(StyleField.BorderBottomRightRadius, value, 0) }
  /// Gets or sets box border widths in CSS top, right, bottom, left order.
  public open prop BorderWidth Edges? {
    get -> getEdges(StyleField.Width, StyleField.BorderLeftWidth)
    set -> setEdges(value, StyleField.Width, StyleField.BorderLeftWidth, "BorderWidth", false, false) }
  /// Gets or sets the box border width at the inline start edge.
  public open prop BorderStartWidth Length? {
    get -> getLength(StyleField.BorderStartWidth) set -> setLength(StyleField.BorderStartWidth, value, 0) }
  /// Gets or sets the box border width at the inline end edge.
  public open prop BorderEndWidth Length? {
    get -> getLength(StyleField.BorderEndWidth) set -> setLength(StyleField.BorderEndWidth, value, 0) }
  /// Gets or sets box border colors in CSS top, right, bottom, left order.
  public open prop BorderColor Edges[Color]? {
    get -> styleStorage.GetBorderColors() set -> styleStorage.SetBorderColors(value) }
  /// Gets or sets the box border color at the inline start edge.
  public open prop BorderStartColor Color? {
    get -> getColor(StyleField.BorderStartColor) set -> setColor(StyleField.BorderStartColor, value) }
  /// Gets or sets the box border color at the inline end edge.
  public open prop BorderEndColor Color? {
    get -> getColor(StyleField.BorderEndColor) set -> setColor(StyleField.BorderEndColor, value) }
  /// Gets or sets how box border edges paint.
  public open prop BorderStyle BorderStyle? {
    get -> getEnum[BorderStyle](StyleField.BorderStyle) set -> setEnum(StyleField.BorderStyle, value, 2) }
  /// Gets or sets the non-negative thickness of the box outline.
  public open prop OutlineWidth Length? {
    get -> getLength(StyleField.OutlineWidth) set -> setLength(StyleField.OutlineWidth, value, 0) }
  /// Gets or sets the color of the box outline.
  public open prop OutlineColor Color? { get -> getColor(StyleField.OutlineColor) set -> setColor(StyleField.OutlineColor, value) }
  /// Gets or sets the signed offset of the box outline from the border edge.
  public open prop OutlineOffset Length? {
    get -> getLength(StyleField.OutlineOffset) set -> setLength(StyleField.OutlineOffset, value, 1) }
  /// Gets or sets opacity from 0 through 1.
  public prop Opacity float64? {
    get -> getFloat(StyleField.Opacity) set -> styleStorage.SetClamp(StyleField.Opacity, value, 1.0) }
  /// Gets or sets the Gaussian backdrop blur radius from 0 through 64 pixels.
  public prop BackdropBlur float64? {
    get -> getFloat(StyleField.BackdropBlur) set -> styleStorage.SetClamp(StyleField.BackdropBlur, value, 64.0) }
  /// Gets or sets how this element and its descendants composite with the backdrop.
  public prop BlendMode BlendMode? { get -> getEnum[BlendMode](StyleField.BlendMode) set -> setEnum(StyleField.BlendMode, value, 15) }
  /// Gets or sets a layout-neutral fragment shader over the element and its retained subtree.
  public prop Shader Shader? { get -> getPayload[Shader](StyleField.Shader) set -> setPayload(StyleField.Shader, value, true) }
  /// Gets or sets a layout-neutral 2D transform for this element and its descendants.
  public prop Transform Transform? {
    get -> styleStorage.GetTransform() set -> styleStorage.SetTransform(value) }
  /// Gets or sets the horizontal transform origin.
  public prop TransformOriginX Length? {
    get -> getLength(StyleField.TransformOriginX) set -> styleStorage.SetTransformOrigin(StyleField.TransformOriginX, value) }
  /// Gets or sets the vertical transform origin.
  public prop TransformOriginY Length? {
    get -> getLength(StyleField.TransformOriginY) set -> styleStorage.SetTransformOrigin(StyleField.TransformOriginY, value) }
  /// Gets or sets one outer or inset shadow as a one-item shadow stack.
  public prop BoxShadow BoxShadow? {
    get -> styleStorage.GetBoxShadow() set -> styleStorage.SetBoxShadow(value) }
  /// Gets or sets the front-to-back shadow stack.
  public prop BoxShadows IReadOnlyList[BoxShadow]? {
    get -> styleStorage.GetBoxShadows() set -> styleStorage.SetBoxShadows(value) }
  /// Gets or sets one inherited text shadow as a one-item shadow stack.
  public prop TextShadow TextShadow? {
    get -> styleStorage.GetTextShadow() set -> styleStorage.SetTextShadow(value) }
  /// Gets or sets the inherited front-to-back text shadow stack.
  public prop TextShadows IReadOnlyList[TextShadow]? {
    get -> styleStorage.GetTextShadows() set -> styleStorage.SetTextShadows(value) }
  /// Gets or sets preferred font family names.
  public prop FontFamily string? {
    get -> styleStorage.GetText(StyleField.FontFamily) set -> setPayload(StyleField.FontFamily, value, true) }
  /// Gets or sets the inherited BCP 47 language used for text shaping.
  public prop Language string? {
    get -> styleStorage.GetText(StyleField.Language) set -> styleStorage.SetLanguage(value) }
  /// Gets or sets the font size.
  public prop FontSize Length? { get -> getLength(StyleField.FontSize) set -> setLength(StyleField.FontSize, value, 0) }
  /// Gets or sets the text color.
  public prop Color Color? { get -> getColor(StyleField.Color) set -> setColor(StyleField.Color, value) }
  /// Gets or sets the inherited non-negative glyph stroke width.
  public prop TextStrokeWidth Length? {
    get -> getLength(StyleField.TextStrokeWidth) set -> styleStorage.SetTextStrokeWidth(value) }
  /// Gets or sets the inherited glyph stroke color.
  public prop TextStrokeColor Color? {
    get -> getColor(StyleField.TextStrokeColor) set -> setColor(StyleField.TextStrokeColor, value) }
  /// Gets or sets the font weight.
  public prop FontWeight float64? { get -> getFloat(StyleField.FontWeight) set -> setFloat(StyleField.FontWeight, value) }
  /// Gets or sets the font style.
  public prop FontStyle FontStyle? { get -> getEnum[FontStyle](StyleField.FontStyle) set -> setEnum(StyleField.FontStyle, value, 1) }
  /// Gets or sets added spacing between letters.
  public prop LetterSpacing Length? {
    get -> getLength(StyleField.LetterSpacing) set -> setLength(StyleField.LetterSpacing, value, 1) }
  /// Gets or sets the line height multiplier.
  public prop LineHeight float64? { get -> getFloat(StyleField.LineHeight) set -> setFloat(StyleField.LineHeight, value) }
  /// Gets or sets horizontal text alignment.
  public prop TextAlign TextAlign? { get -> getEnum[TextAlign](StyleField.TextAlign) set -> setEnum(StyleField.TextAlign, value, 4) }
  /// Gets or sets the inherited lines painted with text.
  public prop TextDecoration TextDecoration? {
    get -> getEnum[TextDecoration](StyleField.TextDecoration) set -> setEnum(StyleField.TextDecoration, value, 3) }
  /// Gets or sets whether static text wraps at soft-wrap opportunities.
  public prop TextWrap TextWrap? { get -> getEnum[TextWrap](StyleField.TextWrap) set -> setEnum(StyleField.TextWrap, value, 1) }
  /// Gets or sets inherited invariant casing for static Text.
  public prop TextTransform TextTransform? {
    get -> getEnum[TextTransform](StyleField.TextTransform) set -> setEnum(StyleField.TextTransform, value, 2) }
  /// Gets or sets GPU/paint-only animations bound directly to this element without rebuilding.
  public prop Animated AnimatedStyle? { get -> styleInteraction?.Animated set -> styleStorage.SetAnimated(value) }
  /// Gets or sets the style that applies while the pointer hovers this element.
  public prop HoverStyle Style? { get -> styleInteraction?.HoverStyle set -> styleStorage.SetState(StyleInteractionData.FlagHoverStyle, value) }
  /// Gets or sets the style that applies while this element is active.
  public prop ActiveStyle Style? { get -> styleInteraction?.ActiveStyle set -> styleStorage.SetState(StyleInteractionData.FlagActiveStyle, value) }
  /// Gets or sets the style that applies while this element has focus.
  public prop FocusStyle Style? { get -> styleInteraction?.FocusStyle set -> styleStorage.SetState(StyleInteractionData.FlagFocusStyle, value) }
  /// Gets or sets the style that applies while this element is disabled.
  public prop DisabledStyle Style? { get -> styleInteraction?.DisabledStyle set -> styleStorage.SetState(StyleInteractionData.FlagDisabledStyle, value) }
  /// Gets or sets the transition duration.
  public prop TransitionDuration TimeSpan? {
    get -> styleStorage.GetTrMs(StyleInteractionData.FlagTransitionMs) set -> styleStorage.SetTrMs(false, value, "TransitionDuration") }
  /// Gets or sets the easing curve applied to transition progress.
  public prop TransitionEasing Easing? {
    get -> styleStorage.GetTransitionEasing() set -> styleStorage.SetTransitionEasing(value) }
  /// Gets or sets the delay before a transition starts.
  public prop TransitionDelay TimeSpan? {
    get -> styleStorage.GetTrMs(StyleInteractionData.FlagTransitionDelayMs) set -> styleStorage.SetTrMs(true, value, "TransitionDelay") }
  /// Gets or sets the style properties selected for transitions.
  public prop TransitionProperties IReadOnlyList[TransitionProperty]? {
    get -> styleStorage.GetTransitionProperties() set -> styleStorage.SetTransitionProperties(value) }
  /// Gets or sets the opt-in transition for application changes to computed layout position and size.
  public prop LayoutTransition LayoutTransition? {
    get -> styleStorage.GetLayoutTransition() set -> styleStorage.SetLayoutTransition(value) }
}
