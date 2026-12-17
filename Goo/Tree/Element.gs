package Goo

import System
import System.Collections.Generic
import System.Threading.Tasks

/// Base class for all styled, interactive UI elements in the Goo tree.
public abstract class Element : Blob {
  internal var styleStorage StyleStorage
  private var children IList[Blob]?
  internal var Interaction BlobInteractionData?

  internal init(kind BlobKind = BlobKind.Other) : base(kind) { }

  internal init(kind BlobKind, callbackOwner Cell?) : base(kind, callbackOwner) { }

  internal prop StyleInteraction StyleInteractionData? { get -> styleStorage.StyleInteraction }
  internal prop TransitionSelection StyleMask { get -> styleStorage.StyleInteraction?.TransitionSelection ?? allTransitionSelection() }
  internal func Entries() StyleEntries? -> styleStorage.Entries()
  internal func initSharedEntries(sharedBase StyleEntries) { styleStorage.InitSharedEntries(sharedBase) }
  internal func addEntry(value StyleEntry) {
    styleStorage.AddEntry(value)
    onEntriesMutated()
  }
  internal open func onEntriesMutated() { }

  internal func EnsureInteraction() BlobInteractionData {
    if let existing = Interaction { return existing }
    let created = BlobInteractionData()
    Interaction = created
    return created
  }

  internal prop inputCallbacks InputCallbackSet? {
    get -> Interaction?.InputCallbacks
    set { if Interaction != nil || value != nil { EnsureInteraction().InputCallbacks = value } }
  }

  internal prop accessibilityDeclaration Accessibility? {
    get -> Interaction?.AccessibilityDeclaration
    set { if Interaction != nil || value != nil { EnsureInteraction().AccessibilityDeclaration = value } }
  }

  internal func GetChildren() IList[Blob] {
    children ??= OwnedChildren(this)
    return children!!
  }

  internal func SetChildren(value IList[Blob]) {
    CheckMutable()
    children = value.IsReadOnly ? OwnedChildren(this, GetType(), value) : value
  }

  internal func SetChildrenSpan(source ReadOnlySpan[Blob]) {
    if source.Length > 0 {
      children = OwnedChildren(this, GetType(), source)
    }
  }

  internal func FreezeChildren() IList[Blob] {
    if let owned = children as OwnedChildren {
      if owned.Owner == this { return owned }
    }
    children = (children?.Count ?? 0) == 0 ? Blob.emptyChildren : OwnedChildren(nil, GetType(), children!!)
    return children!!
  }

  internal func ChildCount() int32 -> children?.Count ?? 0

  internal func ChildAt(index int32) Blob -> children!![index]

  internal func GetChildEnumerator() ArraySegment[Blob].Enumerator {
    guard let list = children else { return ArraySegment[Blob].Empty.GetEnumerator() }
    if let owned = list as OwnedChildren { return owned.GetSegmentEnumerator() }
    let copy = [list.Count]Blob
    for i in 0 ... list.Count { copy[i] = list[i] }
    return ArraySegment[Blob](copy).GetEnumerator()
  }

  internal prop AuthoredHitTestSelf bool {
    get -> (blobState & int32(1024)) != 0
    set {
      CheckMutable()
      blobState = (value ? blobState | int32(1024) : blobState & ~int32(1024)) | int32(32768)
    }
  }
  internal prop HasAuthoredHitTestSelf bool { get -> (blobState & int32(32768)) != 0 }

  internal override func Freeze(descendants bool = false, depth int32 = 0) {
    if IsFrozen { return }
    if descendants { Reconciler.CheckTreeDepth(depth) }
    blobState = blobState | int32(4096)
    let owner = GetType()
    styleStorage.FreezeStyle(owner, depth)
    if let rare = Rare { rare.DefaultStyle?.FreezeStyle(owner, depth) }
    if let inter = Interaction {
      if HasAccessibility { inter.AccessibilityDeclaration?.Freeze(owner) }
    }
    var frozenChildren IList[Blob]?
    switch Kind {
      case BlobKind.Container, BlobKind.Button, BlobKind.Portal {
        frozenChildren = FreezeChildren()
      }
      case BlobKind.Image {
        let image = cast[Image](this)
        image.Placeholder?.Freeze(true, depth + 1)
        image.Fallback?.Freeze(true, depth + 1)
      }
      case BlobKind.GpuSurface {
        cast[GpuSurface](this).Fallback?.Freeze(true, depth + 1)
      }
      case BlobKind.Text {
        if let ranges = cast[Text](this).StyleRangeValues {
          for entry in ranges { entry.Style.FreezeStyle(owner, depth) }
        }
      }
      case _ { }
    }
    if descendants {
      if let list = frozenChildren {
        for i in 0 ... list.Count { list[i].Freeze(true, depth + 1) }
      }
    }
  }

  /// Gets or sets the consumer-owned handle attached while this element is mounted.
  public prop Handle ElementHandle? {
    get -> Rare?.Handle
    set {
      CheckMutable()
      if let next = value {
        EnsureRare().Handle = next
        blobState = blobState | int32(64)
      } else {
        if let rare = Rare { rare.Handle = nil }
        blobState = blobState & ~int32(64)
      }
    }
  }
  internal prop HasElementHandle bool { get -> (blobState & int32(64)) != 0 }

  /// Gets or sets the descendant that also resolves FocusStyle while this owner has visible focus.
  public prop FocusTarget ElementHandle? {
    get -> InputCallbacks.BlobFocusTarget(this)
    set {
      CheckMutable()
      InputCallbacks.SetBlobFocusTarget(this, value)
      updateSparseInputState()
    }
  }

  /// Gets or sets the platform-neutral accessibility declaration for this element.
  public prop Accessibility Accessibility? {
    get -> AccessibilityMetadata.BlobValue(this)
    set {
      CheckMutable()
      AccessibilityMetadata.SetBlobValue(this, value)
      blobState = value != nil ? blobState | int32(128) : blobState & ~int32(128)
    }
  }

  /// Gets or sets the accessible name without replacing other accessibility fields.
  public prop AccessibilityName string {
    get -> Accessibility?.Name ?? ""
    set {
      CheckMutable()
      if let declaration = Accessibility {
        Accessibility = declaration.CloneWithName(value)
      } else if value != "" {
        Accessibility = Goo.Accessibility{ Name: value }
      }
    }
  }

  /// Gets or sets the accessible role without replacing other accessibility fields.
  public prop AccessibilityRole Goo.AccessibilityRole {
    get -> Accessibility?.Role ?? Goo.AccessibilityRole.Auto
    set {
      CheckMutable()
      if let declaration = Accessibility {
        Accessibility = declaration.CloneWithRole(value)
      } else if value != Goo.AccessibilityRole.Auto {
        Accessibility = Goo.Accessibility{ Role: value }
      }
    }
  }

  internal prop HasAccessibility bool { get -> (blobState & int32(128)) != 0 }
  internal prop HasPassiveTextRanges bool {
    get -> (blobState & int32(256)) != 0
    set -> blobState = value ? blobState | int32(256) : blobState & ~int32(256)
  }
  internal prop HasSparseInputState bool { get -> (blobState & int32(32)) != 0 }

  /// Gets or sets space-separated class tokens matched against Theme.Classes in declaration order.
  public prop Class string? {
    get -> Rare?.Class
    set {
      CheckMutable()
      if Rare != nil || value != nil { EnsureRare().Class = value }
    }
  }

  /// Gets or sets a low-priority fallback style applied below any active Theme and inline declarations.
  public prop DefaultStyle Style? {
    get -> Rare?.DefaultStyle
    set {
      CheckMutable()
      if Rare != nil || value != nil { EnsureRare().DefaultStyle = value }
    }
  }

  /// Gets or sets whether this element can receive keyboard focus.
  public prop Focusable bool {
    get -> (blobState & int32(4)) != 0
    set {
      CheckMutable()
      blobState = value ? blobState | int32(4) : blobState & ~int32(4)
    }
  }

  /// Gets or sets whether a focusable element participates in sequential Tab navigation. Defaults to true.
  public prop TabStop bool {
    get -> (blobState & int32(512)) == 0
    set {
      CheckMutable()
      blobState = value ? blobState & ~int32(512) : blobState | int32(512)
    }
  }

  /// Gets or sets whether this element and its descendants reject input.
  public prop Disabled bool {
    get -> (blobState & int32(8)) != 0
    set {
      CheckMutable()
      blobState = value ? blobState | int32(8) : blobState & ~int32(8)
    }
  }

  /// Gets or sets whether keyboard focus is requested after mounting while nothing else holds focus.
  public prop AutoFocus bool {
    get -> (blobState & int32(16)) != 0
    set {
      CheckMutable()
      blobState = value ? blobState | int32(16) : blobState & ~int32(16)
    }
  }

  internal func updateSparseInputState() {
    blobState = InputMetadata.HasState(this) ? blobState | int32(32) : blobState & ~int32(32)
  }

  /// Gets or sets the callback that runs when this element is clicked.
  public prop OnClick Action? {
    get -> Interaction?.OnClick
    set {
      CheckMutable()
      if Interaction != nil || value != nil { EnsureInteraction().OnClick = value }
    }
  }

  /// Gets or sets the asynchronous callback that runs when this element is clicked or activated.
  public prop OnClickAsync Func[Task]? {
    get -> Interaction?.OnClickAsync
    set {
      CheckMutable()
      if Interaction != nil || value != nil { EnsureInteraction().OnClickAsync = value }
    }
  }

  /// Gets or sets the callback that receives each pointer button press.
  public prop OnPointerDown Action[PointerEvent]? {
    get -> Interaction?.OnPointerDown
    set {
      CheckMutable()
      if Interaction != nil || value != nil { EnsureInteraction().OnPointerDown = value }
    }
  }

  /// Gets or sets the callback that receives each pointer movement.
  public prop OnPointerMove Action[PointerEvent]? {
    get -> Interaction?.OnPointerMove
    set {
      CheckMutable()
      if Interaction != nil || value != nil { EnsureInteraction().OnPointerMove = value }
    }
  }

  /// Gets or sets the callback that receives each pointer button release.
  public prop OnPointerUp Action[PointerEvent]? {
    get -> Interaction?.OnPointerUp
    set {
      CheckMutable()
      if Interaction != nil || value != nil { EnsureInteraction().OnPointerUp = value }
    }
  }

  /// Gets or sets the callback that receives pointer cancellation.
  public prop OnPointerCancel Action[PointerEvent]? {
    get -> Interaction?.OnPointerCancel
    set {
      CheckMutable()
      if Interaction != nil || value != nil { EnsureInteraction().OnPointerCancel = value }
    }
  }

  /// Gets or sets the callback for a captured primary-pointer drag.
  public prop OnPointerDrag Action[PointerDragEvent]? {
    get -> Interaction?.OnPointerDrag
    set {
      CheckMutable()
      if Interaction != nil || value != nil { EnsureInteraction().OnPointerDrag = value }
    }
  }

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
      if let axis = value {
        if !Enum.IsDefined(axis) { throw ArgumentOutOfRangeException("PointerDragAxis") }
      }
      if Interaction != nil || value != nil { EnsureInteraction().PointerDragAxis = value }
    }
  }

  /// Gets or sets the non-bubbling callback after this element enters the mouse hover route.
  public prop OnPointerEnter Action[PointerEvent]? {
    get -> InputCallbacks.BlobPointerEnter(this)
    set {
      CheckMutable()
      InputCallbacks.SetBlobPointerEnter(this, value)
      updateSparseInputState()
    }
  }

  /// Gets or sets the non-bubbling callback after this element leaves the mouse hover route.
  public prop OnPointerLeave Action[PointerEvent]? {
    get -> InputCallbacks.BlobPointerLeave(this)
    set {
      CheckMutable()
      InputCallbacks.SetBlobPointerLeave(this, value)
      updateSparseInputState()
    }
  }

  /// Gets or sets the callback that receives pointer wheel movement.
  public prop OnWheel Action[WheelEvent]? {
    get -> Interaction?.OnWheel
    set {
      CheckMutable()
      if Interaction != nil || value != nil { EnsureInteraction().OnWheel = value }
    }
  }

  /// Gets or sets the key-down handler routed leaf-first from this focused element or a descendant.
  /// Return true to mark handled, suppress text input, stop bubbling, and rebuild the owning Cell.
  public prop OnKeyDown Func[KeyEvent, bool]? {
    get -> InputCallbacks.BlobKeyDown(this)
    set {
      CheckMutable()
      InputCallbacks.SetBlobKeyDown(this, value)
      updateSparseInputState()
    }
  }

  /// Gets or sets the key-up handler routed leaf-first from this focused element or a descendant.
  /// Return true to mark handled, stop bubbling, and rebuild the owning Cell.
  public prop OnKeyUp Func[KeyEvent, bool]? {
    get -> InputCallbacks.BlobKeyUp(this)
    set {
      CheckMutable()
      InputCallbacks.SetBlobKeyUp(this, value)
      updateSparseInputState()
    }
  }

  /// Gets or sets the callback routed after this element or a descendant gains focus.
  public prop OnFocus Action[FocusEvent]? {
    get -> InputCallbacks.BlobFocus(this)
    set {
      CheckMutable()
      InputCallbacks.SetBlobFocus(this, value)
      updateSparseInputState()
    }
  }

  /// Gets or sets the callback routed after this element or a descendant loses focus.
  public prop OnBlur Action[FocusEvent]? {
    get -> InputCallbacks.BlobBlur(this)
    set {
      CheckMutable()
      InputCallbacks.SetBlobBlur(this, value)
      updateSparseInputState()
    }
  }

  /// Gets or sets optional custom IME callbacks while this element has focus.
  public prop Ime TextIme? {
    get -> TextInputCallbacks.BlobIme(this)
    set {
      CheckMutable()
      TextInputCallbacks.SetBlobIme(this, value)
      updateSparseInputState()
    }
  }

  /// Gets or sets the optional in-app drag source descriptor.
  public prop DragSource DragSource? {
    get -> DragDropMetadata.BlobSource(this)
    set {
      CheckMutable()
      DragDropMetadata.SetBlobSource(this, value)
      updateSparseInputState()
    }
  }

  /// Gets or sets the optional in-app drop target descriptor.
  public prop DropTarget DropTarget? {
    get -> DragDropMetadata.BlobTarget(this)
    set {
      CheckMutable()
      DragDropMetadata.SetBlobTarget(this, value)
      updateSparseInputState()
    }
  }

  /// Gets or sets reusable touch recognizers in same-owner arbitration order.
  public prop Gestures IReadOnlyList[GestureRecognizer]? {
    get -> GestureMetadata.Get(this)
    set {
      CheckMutable()
      GestureMetadata.Set(this, value)
      updateSparseInputState()
    }
  }

  /// Gets or sets the base style whose declarations apply beneath this element's own declarations.
  public open prop BasedOn Style? {
    get -> styleStorage.BasedOn
    set {
      styleStorage.SetBasedOn(value)
      onEntriesMutated()
    }
  }

  /// Gets or sets the preferred width.
  public prop Width Length? { get -> styleStorage.GetLength(StyleField.Width); set {
      styleStorage.SetLength(StyleField.Width, value, "Width", false, true, true)
      onEntriesMutated()
    } }
  /// Gets or sets the preferred height.
  public prop Height Length? { get -> styleStorage.GetLength(StyleField.Height); set {
      styleStorage.SetLength(StyleField.Height, value, "Height", false, true, true)
      onEntriesMutated()
    } }
  /// Gets or sets the minimum width.
  public prop MinWidth Length? { get -> styleStorage.GetLength(StyleField.MinWidth); set {
      styleStorage.SetLength(StyleField.MinWidth, value, "MinWidth", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the minimum height.
  public prop MinHeight Length? { get -> styleStorage.GetLength(StyleField.MinHeight); set {
      styleStorage.SetLength(StyleField.MinHeight, value, "MinHeight", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the maximum width.
  public prop MaxWidth Length? { get -> styleStorage.GetLength(StyleField.MaxWidth); set {
      styleStorage.SetLength(StyleField.MaxWidth, value, "MaxWidth", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the maximum height.
  public prop MaxHeight Length? { get -> styleStorage.GetLength(StyleField.MaxHeight); set {
      styleStorage.SetLength(StyleField.MaxHeight, value, "MaxHeight", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the preferred width-to-height ratio.
  public prop AspectRatio float64? { get -> styleStorage.GetScalar(StyleField.AspectRatio); set {
      styleStorage.SetNonNegScalar(StyleField.AspectRatio, value, "AspectRatio")
      onEntriesMutated()
    } }
  /// Gets or sets padding in CSS top, right, bottom, left order.
  public prop Padding Edges? {
    get -> styleStorage.GetEdges(StyleField.Padding, StyleField.PaddingTop, StyleField.PaddingRight, StyleField.PaddingBottom, StyleField.PaddingLeft)
    set {
      styleStorage.SetEdges(value, true)
      onEntriesMutated()
    }
  }
  /// Gets or sets padding at the inline start edge.
  public prop PaddingStart Length? { get -> styleStorage.GetLength(StyleField.PaddingStart); set {
      styleStorage.SetLength(StyleField.PaddingStart, value, "PaddingStart", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets padding at the inline end edge.
  public prop PaddingEnd Length? { get -> styleStorage.GetLength(StyleField.PaddingEnd); set {
      styleStorage.SetLength(StyleField.PaddingEnd, value, "PaddingEnd", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets margins in CSS top, right, bottom, left order.
  public prop Margin Edges? {
    get -> styleStorage.GetEdges(StyleField.Margin, StyleField.MarginTop, StyleField.MarginRight, StyleField.MarginBottom, StyleField.MarginLeft)
    set {
      styleStorage.SetEdges(value, false)
      onEntriesMutated()
    }
  }
  /// Gets or sets the margin at the inline start edge.
  public prop MarginStart Length? { get -> styleStorage.GetLength(StyleField.MarginStart); set {
      styleStorage.SetLength(StyleField.MarginStart, value, "MarginStart", true, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the margin at the inline end edge.
  public prop MarginEnd Length? { get -> styleStorage.GetLength(StyleField.MarginEnd); set {
      styleStorage.SetLength(StyleField.MarginEnd, value, "MarginEnd", true, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets this item's cross-axis alignment.
  public prop AlignSelf AlignSelf? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.AlignSelf) { AlignSelf(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.AlignSelf, if let v = value { int32(v) } else { nil }, int32(AlignSelf.Baseline), "AlignSelf")
      onEntriesMutated()
    }
  }
  /// Gets or sets grow to this factor, shrink to 1, and basis to 0.
  public prop Flex float64? { get -> styleStorage.GetScalar(StyleField.FlexGrow); set {
    styleStorage.SetFlex(value)
    onEntriesMutated()
  } }
  /// Gets or sets the flex grow factor.
  public prop FlexGrow float64? { get -> styleStorage.GetScalar(StyleField.FlexGrow); set {
      styleStorage.SetNonNegScalar(StyleField.FlexGrow, value, "FlexGrow")
      onEntriesMutated()
    } }
  /// Gets or sets the flex shrink factor.
  public prop FlexShrink float64? { get -> styleStorage.GetScalar(StyleField.FlexShrink); set {
      styleStorage.SetNonNegScalar(StyleField.FlexShrink, value, "FlexShrink")
      onEntriesMutated()
    } }
  /// Gets or sets the initial main-axis size.
  public prop FlexBasis Length? { get -> styleStorage.GetLength(StyleField.FlexBasis); set {
      styleStorage.SetLength(StyleField.FlexBasis, value, "FlexBasis", false, true, true)
      onEntriesMutated()
    } }
  /// Gets or sets relative, absolute, or static positioning.
  public prop Position PositionType? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.Position) { PositionType(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.Position, if let v = value { int32(v) } else { nil }, int32(PositionType.Static), "Position")
      onEntriesMutated()
    }
  }
  /// Gets or sets position offsets in CSS top, right, bottom, left order.
  public prop Inset Edges? {
    get -> styleStorage.GetEdges(StyleField.Width, StyleField.Top, StyleField.Right, StyleField.Bottom, StyleField.Left)
    set {
      styleStorage.SetInset(value)
      onEntriesMutated()
    }
  }
  /// Gets or sets the left position offset.
  public prop Left Length? { get -> styleStorage.GetLength(StyleField.Left); set {
      styleStorage.SetLength(StyleField.Left, value, "Left", true, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the inline start position offset.
  public prop Start Length? { get -> styleStorage.GetLength(StyleField.Start); set {
      styleStorage.SetLength(StyleField.Start, value, "Start", true, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the top position offset.
  public prop Top Length? { get -> styleStorage.GetLength(StyleField.Top); set {
      styleStorage.SetLength(StyleField.Top, value, "Top", true, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the right position offset.
  public prop Right Length? { get -> styleStorage.GetLength(StyleField.Right); set {
      styleStorage.SetLength(StyleField.Right, value, "Right", true, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the inline end position offset.
  public prop End Length? { get -> styleStorage.GetLength(StyleField.End); set {
      styleStorage.SetLength(StyleField.End, value, "End", true, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the bottom position offset.
  public prop Bottom Length? { get -> styleStorage.GetLength(StyleField.Bottom); set {
      styleStorage.SetLength(StyleField.Bottom, value, "Bottom", true, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets whether the element participates in layout.
  public prop Display Display? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.Display) { Display(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.Display, if let v = value { int32(v) } else { nil }, int32(Display.None), "Display")
      onEntriesMutated()
    }
  }
  /// Gets or sets the inherited inline direction used by layout and logical edges.
  public prop Direction Direction? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.Direction) { Direction(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.Direction, if let v = value { int32(v) } else { nil }, int32(Direction.RightToLeft), "Direction")
      onEntriesMutated()
    }
  }
  /// Gets or sets whether this element and its descendants paint and receive input.
  public prop Visibility Visibility? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.Visibility) { Visibility(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.Visibility, if let v = value { int32(v) } else { nil }, int32(Visibility.Hidden), "Visibility")
      onEntriesMutated()
    }
  }
  /// Gets or sets this element's stacking order among direct siblings.
  public prop ZIndex int32? { get -> styleStorage.GetInt32(StyleField.ZIndex); set {
      styleStorage.SetInt32(StyleField.ZIndex, value)
      onEntriesMutated()
    } }
  /// Gets or sets overflow handling on both axes.
  public prop Overflow Overflow? { get -> styleStorage.GetOverflow(); set {
    styleStorage.SetOverflow(value)
    onEntriesMutated()
  } }
  /// Gets or sets horizontal overflow handling.
  public prop OverflowX Overflow? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.OverflowX) { Overflow(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.OverflowX, if let v = value { int32(v) } else { nil }, int32(Overflow.Scroll), "OverflowX")
      onEntriesMutated()
    }
  }
  /// Gets or sets vertical overflow handling.
  public prop OverflowY Overflow? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.OverflowY) { Overflow(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.OverflowY, if let v = value { int32(v) } else { nil }, int32(Overflow.Scroll), "OverflowY")
      onEntriesMutated()
    }
  }
  /// Gets or sets linear alpha-fade widths at the inner edges of clipped or scrolled content.
  public prop OverflowFade Edges? {
    get -> styleStorage.GetEdges(StyleField.Width, StyleField.OverflowFadeTop, StyleField.OverflowFadeRight, StyleField.OverflowFadeBottom, StyleField.OverflowFadeLeft)
    set {
      styleStorage.SetOverflowFade(value)
      onEntriesMutated()
    }
  }
  /// Gets or sets the inherited system pointer cursor.
  public prop Cursor Cursor? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.Cursor) { Cursor(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.Cursor, if let v = value { int32(v) } else { nil }, int32(Cursor.ResizeWest), "Cursor")
      onEntriesMutated()
    }
  }
  /// Gets or sets the background color.
  public open prop BackgroundColor Color? { get -> styleStorage.GetColor(StyleField.BackgroundColor); set {
    styleStorage.SetColor(StyleField.BackgroundColor, value)
    onEntriesMutated()
  } }
  /// Gets or sets the background gradient.
  public open prop BackgroundGradient Gradient? { get -> styleStorage.GetGradient(StyleField.BackgroundGradient); set {
    styleStorage.SetBackgroundGradient(value)
    onEntriesMutated()
  } }
  /// Gets or sets the background image source.
  public open prop BackgroundImageSource ImageSource? { get -> styleStorage.GetImageSource(StyleField.BackgroundImageSource); set {
    styleStorage.SetBackgroundImageSource(value)
    onEntriesMutated()
  } }
  /// Gets or sets how the background image fits its border box.
  public open prop BackgroundImageFit ContentFit? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.BackgroundImageFit) { ContentFit(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.BackgroundImageFit, if let v = value { int32(v) } else { nil }, int32(ContentFit.None), "BackgroundImageFit")
      onEntriesMutated()
    }
  }
  /// Gets or sets a vector path with a contour that clips this element and its descendants.
  public prop ClipPath VectorPath? { get -> styleStorage.GetPath(StyleField.ClipPath); set {
    styleStorage.SetClipPath(value)
    onEntriesMutated()
  } }
  /// Gets or sets how ClipPath maps into the element border box.
  public prop ClipPathFit ContentFit? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.ClipPathFit) { ContentFit(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.ClipPathFit, if let v = value { int32(v) } else { nil }, int32(ContentFit.None), "ClipPathFit")
      onEntriesMutated()
    }
  }
  /// Gets or sets the fill rule used by ClipPath.
  public prop ClipPathFillRule FillRule? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.ClipPathFillRule) { FillRule(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.ClipPathFillRule, if let v = value { int32(v) } else { nil }, int32(FillRule.EvenOdd), "ClipPathFillRule")
      onEntriesMutated()
    }
  }
  /// Gets or sets the radius of all border corners.
  public open prop BorderRadius Length? {
    get -> styleStorage.GetLength(StyleField.BorderRadius)
    set {
      styleStorage.SetLength(StyleField.BorderRadius, value, "BorderRadius", false, false, false)
      onEntriesMutated()
    }
  }
  /// Gets or sets the top-left border radius.
  public open prop BorderTopLeftRadius Length? {
    get -> styleStorage.GetLength(StyleField.BorderTopLeftRadius)
    set {
      styleStorage.SetLength(StyleField.BorderTopLeftRadius, value, "BorderTopLeftRadius", false, true, false)
      onEntriesMutated()
    }
  }
  /// Gets or sets the top-right border radius.
  public open prop BorderTopRightRadius Length? {
    get -> styleStorage.GetLength(StyleField.BorderTopRightRadius)
    set {
      styleStorage.SetLength(StyleField.BorderTopRightRadius, value, "BorderTopRightRadius", false, true, false)
      onEntriesMutated()
    }
  }
  /// Gets or sets the bottom-left border radius.
  public open prop BorderBottomLeftRadius Length? {
    get -> styleStorage.GetLength(StyleField.BorderBottomLeftRadius)
    set {
      styleStorage.SetLength(StyleField.BorderBottomLeftRadius, value, "BorderBottomLeftRadius", false, true, false)
      onEntriesMutated()
    }
  }
  /// Gets or sets the bottom-right border radius.
  public open prop BorderBottomRightRadius Length? {
    get -> styleStorage.GetLength(StyleField.BorderBottomRightRadius)
    set {
      styleStorage.SetLength(StyleField.BorderBottomRightRadius, value, "BorderBottomRightRadius", false, true, false)
      onEntriesMutated()
    }
  }
  /// Gets or sets box border widths in CSS top, right, bottom, left order.
  public open prop BorderWidth Edges? {
    get -> styleStorage.GetEdges(StyleField.Width, StyleField.BorderTopWidth, StyleField.BorderRightWidth, StyleField.BorderBottomWidth, StyleField.BorderLeftWidth)
    set {
      styleStorage.SetBorderWidths(value)
      onEntriesMutated()
    }
  }
  /// Gets or sets the box border width at the inline start edge.
  public open prop BorderStartWidth Length? {
    get -> styleStorage.GetLength(StyleField.BorderStartWidth)
    set {
      styleStorage.SetLength(StyleField.BorderStartWidth, value, "BorderStartWidth", false, false, false)
      onEntriesMutated()
    }
  }
  /// Gets or sets the box border width at the inline end edge.
  public open prop BorderEndWidth Length? {
    get -> styleStorage.GetLength(StyleField.BorderEndWidth)
    set {
      styleStorage.SetLength(StyleField.BorderEndWidth, value, "BorderEndWidth", false, false, false)
      onEntriesMutated()
    }
  }
  /// Gets or sets box border colors in CSS top, right, bottom, left order.
  public open prop BorderColor Edges[Color]? {
    get -> styleStorage.GetBorderColors()
    set {
      styleStorage.SetBorderColors(value)
      onEntriesMutated()
    }
  }
  /// Gets or sets the box border color at the inline start edge.
  public open prop BorderStartColor Color? {
    get -> styleStorage.GetColor(StyleField.BorderStartColor)
    set {
      styleStorage.SetColor(StyleField.BorderStartColor, value)
      onEntriesMutated()
    }
  }
  /// Gets or sets the box border color at the inline end edge.
  public open prop BorderEndColor Color? {
    get -> styleStorage.GetColor(StyleField.BorderEndColor)
    set {
      styleStorage.SetColor(StyleField.BorderEndColor, value)
      onEntriesMutated()
    }
  }
  /// Gets or sets how box border edges paint.
  public open prop BorderStyle BorderStyle? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.BorderStyle) { BorderStyle(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.BorderStyle, if let v = value { int32(v) } else { nil }, int32(BorderStyle.Dotted), "BorderStyle")
      onEntriesMutated()
    }
  }
  /// Gets or sets the non-negative thickness of the box outline.
  public open prop OutlineWidth Length? {
    get -> styleStorage.GetLength(StyleField.OutlineWidth)
    set {
      styleStorage.SetLength(StyleField.OutlineWidth, value, "OutlineWidth", false, false, false)
      onEntriesMutated()
    }
  }
  /// Gets or sets the color of the box outline.
  public open prop OutlineColor Color? {
    get -> styleStorage.GetColor(StyleField.OutlineColor)
    set {
      styleStorage.SetColor(StyleField.OutlineColor, value)
      onEntriesMutated()
    }
  }
  /// Gets or sets the signed offset of the box outline from the border edge.
  public open prop OutlineOffset Length? {
    get -> styleStorage.GetLength(StyleField.OutlineOffset)
    set {
      styleStorage.SetLength(StyleField.OutlineOffset, value, "OutlineOffset", true, false, false)
      onEntriesMutated()
    }
  }
  /// Gets or sets opacity from 0 through 1.
  public prop Opacity float64? { get -> styleStorage.GetScalar(StyleField.Opacity); set {
    styleStorage.SetOpacity(value)
    onEntriesMutated()
  } }
  /// Gets or sets the Gaussian backdrop blur radius from 0 through 64 pixels.
  public prop BackdropBlur float64? { get -> styleStorage.GetScalar(StyleField.BackdropBlur); set {
    styleStorage.SetBackdropBlur(value)
    onEntriesMutated()
  } }
  /// Gets or sets how this element and its descendants composite with the backdrop.
  public prop BlendMode BlendMode? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.BlendMode) { BlendMode(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.BlendMode, if let v = value { int32(v) } else { nil }, int32(BlendMode.Luminosity), "BlendMode")
      onEntriesMutated()
    }
  }
  /// Gets or sets a layout-neutral fragment shader over the element and its retained subtree.
  public prop Shader Shader? { get -> styleStorage.GetShader(StyleField.Shader); set {
    styleStorage.SetShader(value)
    onEntriesMutated()
  } }
  /// Gets or sets a layout-neutral 2D transform for this element and its descendants.
  public prop Transform Transform? { get -> styleStorage.GetTransform(); set {
    styleStorage.SetTransform(value)
    onEntriesMutated()
  } }
  /// Gets or sets the horizontal transform origin.
  public prop TransformOriginX Length? { get -> styleStorage.GetLength(StyleField.TransformOriginX); set {
    styleStorage.SetTransformOrigin(StyleField.TransformOriginX, value, "TransformOriginX")
    onEntriesMutated()
  } }
  /// Gets or sets the vertical transform origin.
  public prop TransformOriginY Length? { get -> styleStorage.GetLength(StyleField.TransformOriginY); set {
    styleStorage.SetTransformOrigin(StyleField.TransformOriginY, value, "TransformOriginY")
    onEntriesMutated()
  } }
  /// Gets or sets one outer or inset shadow as a one-item shadow stack.
  public prop BoxShadow BoxShadow? { get -> styleStorage.GetBoxShadow(); set {
    styleStorage.SetBoxShadow(value)
    onEntriesMutated()
  } }
  /// Gets or sets the front-to-back shadow stack.
  public prop BoxShadows IReadOnlyList[BoxShadow]? { get -> styleStorage.GetBoxShadows(); set {
    styleStorage.SetBoxShadows(value)
    onEntriesMutated()
  } }
  /// Gets or sets one inherited text shadow as a one-item shadow stack.
  public prop TextShadow TextShadow? { get -> styleStorage.GetTextShadow(); set {
    styleStorage.SetTextShadow(value)
    onEntriesMutated()
  } }
  /// Gets or sets the inherited front-to-back text shadow stack.
  public prop TextShadows IReadOnlyList[TextShadow]? { get -> styleStorage.GetTextShadows(); set {
    styleStorage.SetTextShadows(value)
    onEntriesMutated()
  } }
  /// Gets or sets preferred font family names.
  public prop FontFamily string? { get -> styleStorage.GetText(StyleField.FontFamily); set {
    styleStorage.SetFontFamily(value)
    onEntriesMutated()
  } }
  /// Gets or sets the inherited BCP 47 language used for text shaping.
  public prop Language string? { get -> styleStorage.GetText(StyleField.Language); set {
    styleStorage.SetLanguage(value)
    onEntriesMutated()
  } }
  /// Gets or sets the font size.
  public prop FontSize Length? { get -> styleStorage.GetLength(StyleField.FontSize); set {
      styleStorage.SetLength(StyleField.FontSize, value, "FontSize", false, true, false)
      onEntriesMutated()
    } }
  /// Gets or sets the text color.
  public prop Color Color? { get -> styleStorage.GetColor(StyleField.Color); set {
      styleStorage.SetColor(StyleField.Color, value)
      onEntriesMutated()
    } }
  /// Gets or sets the inherited non-negative glyph stroke width.
  public prop TextStrokeWidth Length? { get -> styleStorage.GetLength(StyleField.TextStrokeWidth); set {
    styleStorage.SetTextStrokeWidth(value)
    onEntriesMutated()
  } }
  /// Gets or sets the inherited glyph stroke color.
  public prop TextStrokeColor Color? { get -> styleStorage.GetColor(StyleField.TextStrokeColor); set {
      styleStorage.SetColor(StyleField.TextStrokeColor, value)
      onEntriesMutated()
    } }
  /// Gets or sets the font weight.
  public prop FontWeight float64? { get -> styleStorage.GetScalar(StyleField.FontWeight); set {
      styleStorage.SetNonNegScalar(StyleField.FontWeight, value, "FontWeight")
      onEntriesMutated()
    } }
  /// Gets or sets the font style.
  public prop FontStyle FontStyle? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.FontStyle) { FontStyle(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.FontStyle, if let v = value { int32(v) } else { nil }, int32(FontStyle.Italic), "FontStyle")
      onEntriesMutated()
    }
  }
  /// Gets or sets added spacing between letters.
  public prop LetterSpacing Length? { get -> styleStorage.GetLength(StyleField.LetterSpacing); set {
      styleStorage.SetLength(StyleField.LetterSpacing, value, "LetterSpacing", true, false, false)
      onEntriesMutated()
    } }
  /// Gets or sets the line height multiplier.
  public prop LineHeight float64? { get -> styleStorage.GetScalar(StyleField.LineHeight); set {
      styleStorage.SetNonNegScalar(StyleField.LineHeight, value, "LineHeight")
      onEntriesMutated()
    } }
  /// Gets or sets horizontal text alignment.
  public prop TextAlign TextAlign? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.TextAlign) { TextAlign(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.TextAlign, if let v = value { int32(v) } else { nil }, int32(TextAlign.End), "TextAlign")
      onEntriesMutated()
    }
  }
  /// Gets or sets the inherited lines painted with text.
  public prop TextDecoration TextDecoration? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.TextDecoration) { TextDecoration(o) } else { nil }
    set {
      styleStorage.SetTextDecoration(value)
      onEntriesMutated()
    }
  }
  /// Gets or sets whether static text wraps at soft-wrap opportunities.
  public prop TextWrap TextWrap? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.TextWrap) { TextWrap(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.TextWrap, if let v = value { int32(v) } else { nil }, int32(TextWrap.NoWrap), "TextWrap")
      onEntriesMutated()
    }
  }
  /// Gets or sets inherited invariant casing for static Text.
  public prop TextTransform TextTransform? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.TextTransform) { TextTransform(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.TextTransform, if let v = value { int32(v) } else { nil }, int32(TextTransform.Lowercase), "TextTransform")
      onEntriesMutated()
    }
  }
  /// Gets or sets GPU/paint-only animations bound directly to this element without rebuilding.
  public prop Animated AnimatedStyle? { get -> styleStorage.StyleInteraction?.Animated; set {
    styleStorage.SetAnimated(value)
    onEntriesMutated()
  } }
  /// Gets or sets the style that applies while the pointer hovers this element.
  public prop HoverStyle Style? { get -> styleStorage.StyleInteraction?.HoverStyle; set {
    styleStorage.SetHoverStyle(value)
    onEntriesMutated()
  } }
  /// Gets or sets the style that applies while this element is active.
  public prop ActiveStyle Style? { get -> styleStorage.StyleInteraction?.ActiveStyle; set {
    styleStorage.SetActiveStyle(value)
    onEntriesMutated()
  } }
  /// Gets or sets the style that applies while this element has focus.
  public prop FocusStyle Style? { get -> styleStorage.StyleInteraction?.FocusStyle; set {
    styleStorage.SetFocusStyle(value)
    onEntriesMutated()
  } }
  /// Gets or sets the style that applies while this element is disabled.
  public prop DisabledStyle Style? { get -> styleStorage.StyleInteraction?.DisabledStyle; set {
    styleStorage.SetDisabledStyle(value)
    onEntriesMutated()
  } }
  /// Gets or sets the transition duration.
  public prop TransitionDuration TimeSpan? { get -> styleStorage.GetTransitionDuration(); set {
    styleStorage.SetTransitionDuration(value)
    onEntriesMutated()
  } }
  /// Gets or sets the easing curve applied to transition progress.
  public prop TransitionEasing Easing? { get -> styleStorage.GetTransitionEasing(); set {
    styleStorage.SetTransitionEasing(value)
    onEntriesMutated()
  } }
  /// Gets or sets the delay before a transition starts.
  public prop TransitionDelay TimeSpan? { get -> styleStorage.GetTransitionDelay(); set {
    styleStorage.SetTransitionDelay(value)
    onEntriesMutated()
  } }
  /// Gets or sets the style properties selected for transitions.
  public prop TransitionProperties IReadOnlyList[TransitionProperty]? { get -> styleStorage.GetTransitionProperties(); set {
    styleStorage.SetTransitionProperties(value)
    onEntriesMutated()
  } }
  /// Gets or sets the opt-in transition for application changes to computed layout position and size.
  public prop LayoutTransition LayoutTransition? { get -> styleStorage.GetLayoutTransition(); set {
    styleStorage.SetLayoutTransition(value)
    onEntriesMutated()
  } }
}
