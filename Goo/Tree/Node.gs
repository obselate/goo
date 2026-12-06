package Goo

import System
import System.Collections.Generic

internal enum NodeKind { Container; Button; Text; Entry; Editor; Shape; Image; Spacer }

internal data struct Rect {
  internal var X float32
  internal var Y float32
  internal var W float32
  internal var H float32

  internal func Contains(x float32, y float32) bool -> x >= X && y >= Y && x < X + W && y < Y + H
}

internal class Node {
  shared {
    private let emptyNodeList IList[Node] = Array.Empty[Node]()
  }
  private var transitionMs float32
  private var transitionDelayMs float32
  private var nodeState int32
  private var lifecycleState uint16
  private var styleFlags uint16
  private var layoutFlags uint32
  private var scenePaintVersion uint64
  private var mountGeneration uint64 = 1uL
  private var rect Rect
  private var scrollX float32
  private var scrollY float32
  private var parent Node?
  private var focused bool
  private var textTrimming uint8
  private var hasOverflowFade bool
  private var editingState NodeEditingState?
  private var shapeState NodeShapeState?
  private var pointerState NodePointerState?
  private var portalState NodePortalState?
  private var hitContained bool
  private var paintContained bool
  private var subtreeCullable bool
  internal var SubtreeBounds Rect
  internal var SubtreeChildBlocks []?Rect
  internal var SubtreeHitBlocksValid bool
  private var boxShadows []?BoxShadow
  internal var fontWeight float32 = 400.0F
  internal var lineHeight float32 = 1.2F

  internal var Kind NodeKind
  internal var DeclaredBlobKind BlobKind
  internal var Key string?
  internal var ClassName string?
  internal var DefaultStyle Style?
  internal var HasThemeScope bool
  internal var DeclaredTheme Theme?
  internal var ThemeTransition ((float64, float64, float64) -> Simulation)?
  internal var InlineInteraction StyleInteractionData?
  internal var PortalScrimColor Color?
  internal var StyleThemeCut bool
  internal var PendingThemeDriver ThemeSimulationDriver?
  internal var HasExplicitHitTestSelf bool
  internal var InlineHitTestSelf bool = true
  private var childList List[Node]?
  internal prop Children IList[Node] { get -> childList ?? Node.emptyNodeList }
  internal prop ChildrenCapacity int32 { get -> childList?.Capacity ?? 0 }
  internal func EnsureChildren(capacity int32 = 0) List[Node] {
    if let existing = childList {
      if capacity > existing.Capacity { existing.EnsureCapacity(capacity) }
      return existing
    }
    let created = capacity > 0 ? List[Node](capacity) : List[Node]()
    childList = created
    return created
  }
  internal func AddChild(child Node) { EnsureChildren().Add(child) }
  internal func ClearChildren() { childList?.Clear() }
  internal func RemoveChildrenRange(index int32, count int32) { childList?.RemoveRange(index, count) }
  internal var zIndexValue int32
  internal var Content string = ""
  internal var IsPortal bool
  internal var IsScrollbarPart bool
  internal var PortalPlacementHidden bool
  internal var RareStyle NodeRareStyle?
  internal var AttachedHandle ElementHandle?
  internal var LayoutTraitValues object?
  internal var RelativeLengths LengthNode?
  internal var LengthRevision int64
  internal var DiagnosticIdentity DiagnosticNodeIdentityValue?
  internal var ScrollActivityState ScrollNodeActivity?
  internal var ScrollbarPartState ScrollbarPartState?
  internal var RetainedLayoutTransition LayoutTransitionState?
  internal var RetainedLayoutState object?
  internal var InputCallbacksState InputCallbackSet?
  internal var AccessibilityDeclaration Accessibility?
  internal var AccessibilityAttachmentSource AttachmentSource?
  internal var AccessibilityNodeState RetainedAccessibilityNode?
  internal var RetainedBlob Blob?
  internal var HasDynamicDescendant bool
  internal var HasContextDependentSubtree bool
  internal var TextAnalysis TextAnalysis?
  internal var PassiveTextPresentation PassiveTextPresentation?
  internal var FocusScopeStack FocusScopeStack?
  internal var VulkanCacheOwner object?
  internal var VulkanCacheSlotIndex int32 = -1
  internal var VulkanTextCacheOwner object?
  internal var VulkanTextSegmentCache object?
  internal var Context ContextFrame?
  internal var ContextVersion uint64
  internal var ScrollTopologyVersion int64
  internal var LogicalLayout LayoutResult
  internal var FlexMeasures FlexCache
  internal var Width NodeLength
  internal var Height NodeLength
  internal var MinWidth NodeLength
  internal var MinHeight NodeLength
  internal var MaxWidth NodeLength
  internal var MaxHeight NodeLength
  internal var AspectRatio float32
  internal var PaddingLeft NodeLength
  internal var PaddingTop NodeLength
  internal var PaddingRight NodeLength
  internal var PaddingBottom NodeLength
  internal var MarginLeft NodeLength
  internal var MarginTop NodeLength
  internal var MarginRight NodeLength
  internal var MarginBottom NodeLength
  internal var Gap NodeLength
  internal var RowGap NodeLength
  internal var ColumnGap NodeLength
  internal var FlexGrow float32
  internal var FlexShrink float32 = 1.0F
  internal var FlexBasis NodeLength
  internal var Left NodeLength
  internal var Top NodeLength
  internal var Right NodeLength
  internal var Bottom NodeLength
  internal var BackgroundColor Color
  internal var BackgroundGradient Gradient?
  internal var BorderRadius NodeLength
  internal var BorderTopLeftRadius NodeLength
  internal var BorderTopRightRadius NodeLength
  internal var BorderBottomLeftRadius NodeLength
  internal var BorderBottomRightRadius NodeLength
  internal var BorderLeftWidth NodeLength
  internal var BorderTopWidth NodeLength
  internal var BorderRightWidth NodeLength
  internal var BorderBottomWidth NodeLength
  internal var BorderLeftColor Color
  internal var BorderTopColor Color
  internal var BorderRightColor Color
  internal var BorderBottomColor Color
  internal var Opacity float32 = 1.0F
  internal var BackdropBlur float32
  internal var FontSize NodeLength = NodeLength{ Unit: LengthUnit.Px, Value: 16.0F }
  internal var Color Color
  internal var LetterSpacing NodeLength = NodeLength{ Unit: LengthUnit.Px, Value: 0.0F }
  internal var FontFamily string = ""
  internal var Language string = ""
  internal var TextScaleFactor float32 = 1.0F
  internal var TextMaxLines int32
  internal var TextLayout TextLayout?
  internal var Selectable bool
  internal var PriorTextLayout TextLayout?
  internal var TextLayoutCache List[TextLayout]?
  private var baseStyle StyleEntries?
  private var hoverStyle StyleEntries?
  private var focusStyle StyleEntries?
  private var activeStyle StyleEntries?
  private var disabledStyle StyleEntries?
  private func setStyleLayer(ref slot StyleEntries?, v StyleEntries?) {
    slot = v
    StyleDeclarationsDirty = true
  }
  internal prop BaseStyle StyleEntries? { get -> baseStyle set -> setStyleLayer(ref baseStyle, value) }
  internal prop HoverStyle StyleEntries? { get -> hoverStyle set -> setStyleLayer(ref hoverStyle, value) }
  internal prop FocusStyle StyleEntries? { get -> focusStyle set -> setStyleLayer(ref focusStyle, value) }
  internal prop ActiveStyle StyleEntries? { get -> activeStyle set -> setStyleLayer(ref activeStyle, value) }
  internal prop DisabledStyle StyleEntries? { get -> disabledStyle set -> setStyleLayer(ref disabledStyle, value) }
  internal var StyleDeclarationsDirty bool = true
  internal var ResolvedPseudoState uint8
  internal var TransitionSelection StyleMask = allTransitionSelection()
  internal var Hovered bool
  internal var Pressed bool
  internal var PointerPressCount int32
  internal var KeyboardPressed bool
  internal var FocusVisible bool
  internal var LocalMask StyleMask
  internal var AppliedMask StyleMask
  internal var Transitions List[Transition]?
  internal var PaintBindings List[PaintBinding]?
  internal var PaintBindingResolver Resolver?
  internal var StyleQueuedPass int64
  internal var StyleResolvedPass int64
  internal var StylePendingSelf bool
  internal var StylePendingInitial bool
  internal var TransitionQueued bool
  internal var StylePendingInheritedMask StyleMask
  internal var Fiber Cell?
  internal var CallbackOwner Cell?
  internal var PlacedScrollX float32
  internal var PlacedScrollY float32
  internal var ScrollTargetX float32
  internal var ScrollTargetY float32
  internal var ContentW float32
  internal var ContentH float32
  internal var DragsWindow bool
  internal var MaximizesWindow bool
  internal var HitTestSelf bool = true
  internal var DecodedImage DecodedImage?
  internal var ImageIntrinsicWidth float32
  internal var ImageIntrinsicHeight float32

  private func nodeBit(mask int32) bool -> (nodeState & mask) != 0
  internal func SetNodeBit(mask int32, v bool) bool {
    let next = v ? nodeState | mask : nodeState & ~mask
    if next == nodeState { return false }
    nodeState = next
    return true
  }
  private func nodeField(shift int32, mask int32) int32 -> (nodeState >> shift) & mask
  internal func SetNodeField(shift int32, mask int32, v int32) bool {
    let next = (nodeState & ~(mask << shift)) | ((v & mask) << shift)
    if next == nodeState { return false }
    nodeState = next
    return true
  }
  private func lifeBit(mask uint16) bool -> (lifecycleState & mask) != uint16(0)
  private func setLifeBit(mask uint16, v bool) {
    lifecycleState = v ? lifecycleState | mask : lifecycleState & ~mask
  }
  private func layoutField(shift int32, mask uint32) int32 -> int32((layoutFlags >> shift) & mask)
  internal func SetLayoutField(shift int32, mask uint32, v int32) bool {
    let next = (layoutFlags & ~(mask << shift)) | ((uint32(v) & mask) << shift)
    if next == layoutFlags { return false }
    layoutFlags = next
    return true
  }
  private func styleField(shift int32, mask int32) int32 -> (int32(styleFlags) >> shift) & mask
  internal func SetStyleField(shift int32, mask int32, v int32) bool {
    let next = uint16((int32(styleFlags) & ~(mask << shift)) | ((v & mask) << shift))
    if next == styleFlags { return false }
    styleFlags = next
    return true
  }
  private func setSolverState(value object?, mode LayoutSolverMode) {
    if let state = value {
      RetainedLayoutState = state
      SolverMode = mode
    } else if SolverMode == mode {
      RetainedLayoutState = nil
      SolverMode = LayoutSolverMode.Flex
    }
  }

  private func EnsureEditingState() NodeEditingState {
    if let state = editingState { return state }
    let state = NodeEditingState()
    editingState = state
    return state
  }

  private func EnsureShapeState() NodeShapeState {
    if let state = shapeState { return state }
    let state = NodeShapeState()
    shapeState = state
    return state
  }

  private func EnsurePointerState() NodePointerState {
    if let state = pointerState { return state }
    let state = NodePointerState()
    pointerState = state
    return state
  }

  private func EnsurePortalState() NodePortalState {
    if let state = portalState { return state }
    let state = NodePortalState()
    portalState = state
    return state
  }

  internal prop HitContained bool {
    get -> hitContained
    set {
      hitContained = value
      if !value {
        var ancestor = Parent
        while let node = ancestor {
          if !node.hitContained { break }
          node.hitContained = false
          ancestor = node.Parent
        }
      }
    }
  }

  internal prop PaintContained bool {
    get -> paintContained
    set {
      paintContained = value
      if !value {
        var ancestor = Parent
        while let node = ancestor {
          if !node.paintContained { break }
          node.paintContained = false
          ancestor = node.Parent
        }
      }
    }
  }

  internal prop SubtreeCullable bool {
    get -> subtreeCullable
    set {
      subtreeCullable = value
      if !value {
        SubtreeHitBlocksValid = false
        var ancestor = Parent
        while let node = ancestor {
          if !node.subtreeCullable { break }
          node.subtreeCullable = false
          node.SubtreeHitBlocksValid = false
          ancestor = node.Parent
        }
      }
    }
  }

  internal prop ScenePaintVersion uint64 { get -> scenePaintVersion }
  internal prop MountGeneration uint64 { get -> mountGeneration }

  internal func TryBeginRebind() bool {
    if !Retired { throw InvalidOperationException("Node storage must be retired before rebinding") }
    if mountGeneration == uint64.MaxValue { return false }
    MarkSceneDirty()
    mountGeneration++
    lifecycleState = lifecycleState & ~uint16(4)
    return true
  }

  internal func ResetForReuse() {
    if !Retired { throw InvalidOperationException("Node storage must be retired before reset") }
    editingState = nil
    shapeState = nil
    pointerState = nil
    portalState = nil
    AttachedHandle = nil
    LayoutTraitValues = nil
    InputCallbacksState = nil
    if HasAccessibilityDeclaration || AccessibilityAttachmentSource != nil {
      AccessibilityMetadata.Remove(this)
    }
    AccessibilityNodeState = nil
    RetainedBlob = nil
    HasDynamicDescendant = false
    HasContextDependentSubtree = false
    zIndexValue = 0
    TextAnalysis = nil
    PassiveTextPresentation = nil
    FocusScopeStack = nil
    nodeState = 0
    lifecycleState = lifecycleState & uint16(4 | 8192 | 16384 | 32768)
    layoutFlags = 0u
    styleFlags = 0
    RetainedLayoutState = nil
    HitContained = false
    PaintContained = false
    SubtreeCullable = false
    SubtreeBounds = Rect{}
    SubtreeChildBlocks = nil
    SubtreeHitBlocksValid = false
    Key = nil
    DeclaredBlobKind = BlobKind.Other
    ClassName = nil
    DefaultStyle = nil
    HasThemeScope = false
    DeclaredTheme = nil
    ThemeTransition = nil
    IsScrollbarPart = false
    InlineInteraction = nil
    PortalScrimColor = nil
    StyleThemeCut = false
    PendingThemeDriver = nil
    HasExplicitHitTestSelf = false
    InlineHitTestSelf = true
    Parent = nil
    Context = nil
    ContextVersion = 0uL
    ScrollTopologyVersion = 0L
    CallbackOwner = nil
    Content = ""
    Rect = Rect{}
    LogicalLayout = LayoutResult{}
    FlexMeasures.Clear()
    RareStyle = nil
    BaseStyle = nil
    HoverStyle = nil
    FocusStyle = nil
    ActiveStyle = nil
    DisabledStyle = nil
    StyleDeclarationsDirty = true
    ResolvedPseudoState = 0
    transitionMs = 0.0F
    transitionDelayMs = 0.0F
    TransitionSelection = allTransitionSelection()
    Hovered = false
    Focused = false
    FocusVisible = false
    Pressed = false
    KeyboardPressed = false
    PointerPressCount = 0
    LocalMask = StyleMask{}
    AppliedMask = StyleMask{}
    Transitions = nil
    PaintBindings = nil
    PaintBindingResolver = nil
    TextLayout = nil
    PriorTextLayout = nil
    TextLayoutCache = nil
    Selectable = false
    StyleQueuedPass = 0
    StyleResolvedPass = 0
    StylePendingSelf = false
    StylePendingInitial = false
    TransitionQueued = false
    VulkanCacheOwner = nil
    VulkanCacheSlotIndex = -1
    VulkanTextCacheOwner = nil
    VulkanTextSegmentCache = nil
    StylePendingInheritedMask = StyleMask{}
    Fiber = nil
    ScrollX = 0.0F
    ScrollY = 0.0F
    PlacedScrollX = 0.0F
    PlacedScrollY = 0.0F
    ScrollTargetX = 0.0F
    ScrollTargetY = 0.0F
    ContentW = 0.0F
    ContentH = 0.0F
    TextScaleFactor = 1.0F
    DecodedImage = nil
    ImageIntrinsicWidth = 0.0F
    ImageIntrinsicHeight = 0.0F
    ImageFit = ImageFit.Contain
    BackgroundImageFit = ImageFit.Cover
    PortalPlacementHidden = false
    DragsWindow = false
    MaximizesWindow = false
    HitTestSelf = true
    ApplyAllDefaults(this)
    BumpScenePaintVersion()
  }

  internal func BumpScenePaintVersion() {
    scenePaintVersion = scenePaintVersion == uint64.MaxValue ? 1uL : scenePaintVersion + 1uL
    MarkSceneDirty()
  }

  internal prop SceneSubtreeDirty bool { get -> lifeBit(uint16(16384)) set -> setLifeBit(uint16(16384), value) }
  internal prop SceneContentDirty bool { get -> lifeBit(uint16(8192)) set -> setLifeBit(uint16(8192), value) }
  internal prop SceneResourcesDirty bool { get -> lifeBit(uint16(32768)) set -> setLifeBit(uint16(32768), value) }

  internal func MarkSceneResourcesDirty() {
    SceneResourcesDirty = true
    MarkSceneDirty()
  }

  internal func MarkSceneDirty(content bool = true) {
    var current Node? = this
    var markContent = content
    while let node = current {
      if node.SceneSubtreeDirty && (!markContent || node.SceneContentDirty) { return }
      node.SceneSubtreeDirty = true
      if markContent { node.SceneContentDirty = true }
      let parent = node.Parent
      markContent = false
      if let owner = parent {
        if !owner.SceneContentDirty && owner.Kind == NodeKind.Editor {
          markContent = !ScrollbarParts.Children(owner).Contains(node)
        }
      }
      current = parent
    }
  }

  internal func MarkSceneChromeDirty() { MarkSceneDirty(false) }

  internal prop HasPortalState bool { get -> portalState != nil }
  internal prop PortalAnchor ElementHandle? {
    get -> portalState?.PortalAnchor
    set { if portalState != nil || value != nil { EnsurePortalState().PortalAnchor = value } }
  }
  internal prop PortalPlacement PortalPlacement {
    get -> portalState?.PortalPlacement ?? PortalPlacement.BottomStart
    set -> EnsurePortalState().PortalPlacement = value
  }
  internal prop PortalBounds PortalPlacementBounds? {
    get -> portalState?.PortalBounds
    set { if portalState != nil || value != nil { EnsurePortalState().PortalBounds = value } }
  }
  internal prop PortalAnchorBounds Rect {
    get -> portalState?.PortalAnchorBounds ?? Rect{}
    set -> EnsurePortalState().PortalAnchorBounds = value
  }
  internal prop PortalAnchorResolved bool {
    get -> portalState?.PortalAnchorResolved ?? false
    set -> EnsurePortalState().PortalAnchorResolved = value
  }
  internal prop PortalRuntimeState PortalState? {
    get -> portalState?.RuntimeState
    set { if portalState != nil || value != nil { EnsurePortalState().RuntimeState = value } }
  }
  internal prop PortalOverlayRoot Node? {
    get -> portalState?.OverlayRoot
    set { if portalState != nil || value != nil { EnsurePortalState().OverlayRoot = value } }
  }
  internal prop PortalOverlay Node? {
    get -> portalState?.Overlay
    set { if portalState != nil || value != nil { EnsurePortalState().Overlay = value } }
  }
  internal prop PortalSourceRoot Node? {
    get -> portalState?.SourceRoot
    set { if portalState != nil || value != nil { EnsurePortalState().SourceRoot = value } }
  }

  internal prop PortalAnchorClipped bool { get -> lifeBit(uint16(2048)) set -> setLifeBit(uint16(2048), value) }
  internal prop HasRelativeLengths bool { get -> lifeBit(uint16(4096)) set -> setLifeBit(uint16(4096), value) }
  internal prop HasLayoutTraits bool {
    get -> (layoutFlags & (1u << 22)) != 0u
    set -> layoutFlags = value ? layoutFlags | (1u << 22) : layoutFlags & ~(1u << 22)
  }
  internal prop HasVulkanSceneState bool {
    get -> (layoutFlags & (1u << 27)) != 0u
    set -> layoutFlags = value ? layoutFlags | (1u << 27) : layoutFlags & ~(1u << 27)
  }
  internal prop HasAutoFocusSubtree bool {
    get -> (layoutFlags & (1u << 28)) != 0u
    set -> layoutFlags = value ? layoutFlags | (1u << 28) : layoutFlags & ~(1u << 28)
  }
  internal func MarkAutoFocusSubtree() {
    var current Node? = this
    while let node = current {
      if node.HasAutoFocusSubtree { break }
      node.HasAutoFocusSubtree = true
      current = node.Parent
    }
  }
  internal prop SolverMode LayoutSolverMode {
    get -> LayoutSolverMode(layoutField(23, 3u))
    set { let _ = SetLayoutField(23, 3u, int32(value)) }
  }
  internal prop SvgAlphabeticBaseline bool {
    get -> (layoutFlags & (1u << 25)) != 0u
    set -> layoutFlags = value ? layoutFlags | (1u << 25) : layoutFlags & ~(1u << 25)
  }
  internal prop HasVectorState bool {
    get -> (layoutFlags & (1u << 30)) != 0u
    set -> layoutFlags = value ? layoutFlags | (1u << 30) : layoutFlags & ~(1u << 30)
  }
  internal prop SvgTextLayout bool {
    get -> (layoutFlags & (1u << 31)) != 0u
    set -> layoutFlags = value ? layoutFlags | (1u << 31) : layoutFlags & ~(1u << 31)
  }
  internal prop HasCustomLayout bool {
    get -> SolverMode == LayoutSolverMode.Custom
    set { if !value { setSolverState(nil, LayoutSolverMode.Custom) } }
  }
  internal prop RetainedVirtualState VirtualNodeState? {
    get -> SolverMode == LayoutSolverMode.Virtual ? RetainedLayoutState as VirtualNodeState : nil
    set -> setSolverState(value, LayoutSolverMode.Virtual)
  }
  internal prop RetainedSizedState SizedNodeState? {
    get -> SolverMode == LayoutSolverMode.Sized ? RetainedLayoutState as SizedNodeState : nil
    set -> setSolverState(value, LayoutSolverMode.Sized)
  }
  internal prop RetainedCustomLayout CustomLayoutState? {
    get -> SolverMode == LayoutSolverMode.Custom ? RetainedLayoutState as CustomLayoutState : nil
    set -> setSolverState(value, LayoutSolverMode.Custom)
  }

  internal prop Parent Node? {
    get -> parent
    set {
      if parent == value { return }
      if let old = parent {
        old.SubtreeCullable = false
        old.MarkSceneDirty()
        if !Retired && old.RetainedSizedState == nil { FlexLayoutEngine.Invalidate(old) }
      }
      parent = value
      SubtreeCullable = false
      if let next = value { next.SubtreeCullable = false }
      if HasAutoFocusSubtree { value?.MarkAutoFocusSubtree() }
      FlexMeasures.ProbeEpoch = 0uL
      FlexLayoutEngine.Invalidate(this)
      MarkSceneDirty()
      value?.MarkSceneDirty()
    }
  }

  internal prop Rect Rect {
    get -> rect
    set {
      if BitConverter.SingleToInt32Bits(rect.X) == BitConverter.SingleToInt32Bits(value.X)
        && BitConverter.SingleToInt32Bits(rect.Y) == BitConverter.SingleToInt32Bits(value.Y)
        && BitConverter.SingleToInt32Bits(rect.W) == BitConverter.SingleToInt32Bits(value.W)
        && BitConverter.SingleToInt32Bits(rect.H) == BitConverter.SingleToInt32Bits(value.H) { return }
      rect = value
      SubtreeCullable = false
      BumpScenePaintVersion()
    }
  }

  internal prop FlexDirection FlexDirection { get -> FlexDirection(layoutField(0, 3u)) set { let _ = SetLayoutField(0, 3u, int32(value)) } }
  internal prop FlexWrap FlexWrap { get -> FlexWrap(layoutField(2, 3u)) set { let _ = SetLayoutField(2, 3u, int32(value)) } }
  internal prop JustifyContent JustifyContent { get -> JustifyContent(layoutField(4, 7u)) set { let _ = SetLayoutField(4, 7u, int32(value)) } }
  internal prop AlignItems AlignItems { get -> AlignItems(layoutField(7, 7u)) set { let _ = SetLayoutField(7, 7u, int32(value)) } }
  internal prop AlignSelf AlignSelf { get -> AlignSelf(layoutField(10, 7u)) set { let _ = SetLayoutField(10, 7u, int32(value)) } }
  internal prop AlignContent AlignContent { get -> AlignContent(layoutField(13, 7u)) set { let _ = SetLayoutField(13, 7u, int32(value)) } }
  internal prop Position PositionType { get -> PositionType(layoutField(16, 3u)) set { let _ = SetLayoutField(16, 3u, int32(value)) } }
  internal prop OverflowX Overflow { get -> Overflow(layoutField(18, 3u)) set { let _ = SetLayoutField(18, 3u, int32(value)) } }
  internal prop OverflowY Overflow { get -> Overflow(layoutField(20, 3u)) set { let _ = SetLayoutField(20, 3u, int32(value)) } }

  internal prop Display Display { get -> nodeBit(1) ? Display.None : Display.Flex set { let _ = SetNodeBit(1, value == Display.None) } }
  internal prop Visibility Visibility { get -> nodeBit(2) ? Visibility.Hidden : Visibility.Visible set { let _ = SetNodeBit(2, value == Visibility.Hidden) } }
  internal prop Direction Direction { get -> Direction(nodeField(10, 3)) set { let _ = SetNodeField(10, 3, int32(value)) } }
  internal prop PaintInputState int32 { get -> nodeState & 3 }
  internal prop PaintInputHidden bool { get -> Kind == NodeKind.Spacer || (nodeState & 3) != 0 || PortalPlacementHidden || PortalAnchorClipped }

  internal prop OutlineWidth Length { get -> Outlining.GetWidth(this) set -> Outlining.SetWidth(this, value) }
  internal prop OutlineColor Color { get -> Outlining.GetColor(this) set -> Outlining.SetColor(this, value) }
  internal prop OutlineOffset Length { get -> Outlining.GetOffset(this) set -> Outlining.SetOffset(this, value) }

  internal prop BoxShadows []?BoxShadow {
    get -> boxShadows
    set {
      boxShadows = value
      if value != nil { PaintContained = false }
      SubtreeCullable = false
    }
  }
  internal prop TextShadows []?BoxShadow { get -> TextShadowing.Get(this) set -> TextShadowing.Set(this, value) }
  internal prop FontWeight float64 { get -> float64(fontWeight) set -> fontWeight = float32(value) }
  internal prop LineHeight float64 { get -> float64(lineHeight) set -> lineHeight = float32(value) }
  internal prop BorderCornerMask uint8 { get -> uint8(styleField(0, 15)) set { let _ = SetStyleField(0, 15, int32(value)) } }
  internal prop FontStyle FontStyle { get -> FontStyle(styleField(4, 1)) set { let _ = SetStyleField(4, 1, int32(value)) } }
  internal prop TextAlign TextAlign { get -> TextAlign(styleField(5, 7)) set { let _ = SetStyleField(5, 7, int32(value)) } }
  internal prop BorderStyle BorderStyle { get -> BorderStyle(styleField(8, 3)) set { let _ = SetStyleField(8, 3, int32(value)) } }
  internal prop BlendMode BlendMode { get -> BlendMode(styleField(10, 15)) set { let _ = SetStyleField(10, 15, int32(value)) } }
  internal prop ImageFit ImageFit { get -> ImageFit(styleField(14, 3)) set { let _ = SetStyleField(14, 3, int32(value)) } }
  internal prop TextDecoration TextDecoration { get -> TextDecoration(nodeField(2, 3)) set { let _ = SetNodeField(2, 3, int32(value)) } }
  internal prop TextTransform TextTransform { get -> TextTransform(nodeField(6, 3)) set { let _ = SetNodeField(6, 3, int32(value)) } }
  internal prop HasTransformState bool { get -> nodeBit(16) set { let _ = SetNodeBit(16, value) } }
  internal prop HasVisualTransform bool {
    get -> nodeBit(32)
    set {
      let _ = SetNodeBit(32, value)
      if value {
        if let parent = Parent { parent.HitContained = false }
        PaintContained = false
        SubtreeCullable = false
      }
    }
  }
  internal prop HasTextShadowState bool {
    get -> nodeBit(256)
    set {
      let _ = SetNodeBit(256, value)
      if value {
        PaintContained = false
        SubtreeCullable = false
      }
    }
  }
  internal prop HasTextStrokeState bool {
    get -> nodeBit(512)
    set {
      let _ = SetNodeBit(512, value)
      if value {
        PaintContained = false
        SubtreeCullable = false
      }
    }
  }
  internal prop HasOutlineState bool {
    get -> nodeBit(1 << 23)
    set {
      let _ = SetNodeBit(1 << 23, value)
      if value {
        PaintContained = false
        SubtreeCullable = false
      }
    }
  }
  internal prop TextStrokeWidth Length { get -> TextStroking.GetWidth(this) set -> TextStroking.SetWidth(this, value) }
  internal prop TextStrokeColor Color { get -> TextStroking.GetColor(this) set -> TextStroking.SetColor(this, value) }

  internal prop EntryShape EntryShapeState? {
    get -> editingState?.EntryShape
    set { if editingState != nil || value != nil { EnsureEditingState().EntryShape = value } }
  }
  internal prop EntryHistory EntryUndoHistory? {
    get -> editingState?.EntryHistory
    set { if editingState != nil || value != nil { EnsureEditingState().EntryHistory = value } }
  }
  internal prop EditorBinding TextEditorBinding? {
    get -> editingState?.EditorBinding
    set { if editingState != nil || value != nil { EnsureEditingState().EditorBinding = value } }
  }
  internal prop EditorController TextEditorController? { get -> EditorBinding?.Controller }
  internal prop EditorState TextEditorRenderState? { get -> EditorBinding?.RenderState }
  internal prop EditorReadOnly bool { get -> editingState?.EditorReadOnly ?? false set -> EnsureEditingState().EditorReadOnly = value }
  internal prop EditorAcceptsTab bool { get -> editingState?.EditorAcceptsTab ?? true set -> EnsureEditingState().EditorAcceptsTab = value }
  internal prop InputOptions TextInputOptions? {
    get -> editingState?.InputOptions
    set { if editingState != nil || value != nil { EnsureEditingState().InputOptions = value } }
  }
  internal prop EditorCaretColor Color { get -> editingState?.EditorCaretColor ?? Color.White set -> EnsureEditingState().EditorCaretColor = value }
  internal prop EditorCurrentLineColor Color { get -> editingState?.EditorCurrentLineColor ?? Color{} set -> EnsureEditingState().EditorCurrentLineColor = value }
  internal prop EditorShowLineNumbers bool { get -> editingState?.EditorShowLineNumbers ?? false set -> EnsureEditingState().EditorShowLineNumbers = value }
  internal prop EditorLineNumberColor Color { get -> editingState?.EditorLineNumberColor ?? Color.Rgb(128, 128, 128) set -> EnsureEditingState().EditorLineNumberColor = value }
  internal prop EditorOverscanLines int32 { get -> editingState?.EditorOverscanLines ?? 0 set -> EnsureEditingState().EditorOverscanLines = value }
  internal prop EditorOnChange Action[TextDocumentChange]? {
    get -> editingState?.EditorOnChange
    set { if editingState != nil || value != nil { EnsureEditingState().EditorOnChange = value } }
  }
  internal prop EditorOnSubmit Action? {
    get -> editingState?.EditorOnSubmit
    set { if editingState != nil || value != nil { EnsureEditingState().EditorOnSubmit = value } }
  }
  internal prop EditorSlotRange TextRange { get -> editingState?.EditorSlotRange ?? TextRange{} set -> EnsureEditingState().EditorSlotRange = value }
  internal prop EditorSlotKey string { get -> editingState?.EditorSlotKey ?? "" set -> EnsureEditingState().EditorSlotKey = value }
  internal prop EditorSlotBlock bool { get -> editingState?.EditorSlotBlock ?? false set -> EnsureEditingState().EditorSlotBlock = value }

  internal prop TransitionMs float64 { get -> float64(transitionMs) set -> transitionMs = float32(value) }
  internal prop TransitionDelayMs float64 { get -> float64(transitionDelayMs) set -> transitionDelayMs = float32(value) }
  internal prop TransitionEasing Easing {
    get -> Easing(nodeField(26, 3))
    set {
      let ordinal = int32(value)
      if ordinal < 0 || ordinal > 3 { throw ArgumentOutOfRangeException("TransitionEasing") }
      let _ = SetNodeField(26, 3, ordinal)
    }
  }

  internal prop Focusable bool { get -> nodeBit(1 << 14) set { let _ = SetNodeBit(1 << 14, value) } }
  internal prop Disabled bool { get -> nodeBit(1 << 15) set { let _ = SetNodeBit(1 << 15, value) } }
  internal prop Cursor Cursor { get -> Cursor(nodeField(16, 31)) set { let _ = SetNodeField(16, 31, int32(value)) } }
  internal prop TextWrap TextWrap { get -> nodeBit(1 << 21) ? TextWrap.NoWrap : TextWrap.Wrap set { let _ = SetNodeBit(1 << 21, value == TextWrap.NoWrap) } }
  internal prop TextTrimming TextTrimming { get -> TextTrimming(int32(textTrimming)) set { textTrimming = uint8(int32(value)) } }
  internal func SetTextTrimming(value TextTrimming) bool {
    let next = uint8(int32(value))
    if textTrimming == next { return false }
    textTrimming = next
    return true
  }
  internal prop HasOverflowFade bool { get -> hasOverflowFade set { hasOverflowFade = value } }
  internal prop StackingChildren bool { get -> nodeBit(1 << 24) set { let _ = SetNodeBit(1 << 24, value) } }
  internal prop HasZIndex bool { get -> nodeBit(1 << 25) set { let _ = SetNodeBit(1 << 25, value) } }
  internal prop HasBackgroundImageState bool { get -> nodeBit(1 << 28) set { let _ = SetNodeBit(1 << 28, value) } }
  internal prop BackgroundImageFit ImageFit { get -> ImageFit(nodeField(29, 3)) set { let _ = SetNodeField(29, 3, int32(value)) } }
  internal prop HasClipPath bool { get -> nodeBit(1 << 31) set { let _ = SetNodeBit(1 << 31, value) } }
  internal prop ClipPathFillRule FillRule { get -> ClipPaths.FillRule(this) set -> ClipPaths.SetFillRule(this, value) }
  internal prop ZIndex int32 { get -> Stacking.GetZIndex(this) set -> Stacking.SetZIndex(this, value) }
  internal prop ShaderEffect ShaderEffect? { get -> ShaderEffectStyles.Get(this) }

  internal prop Focused bool {
    get -> focused
    set {
      if focused == value { return }
      focused = value
      BumpScenePaintVersion()
    }
  }

  internal prop Retired bool {
    get -> lifeBit(uint16(4))
    set {
      if Retired == value { return }
      MarkSceneDirty()
      setLifeBit(uint16(4), value)
    }
  }
  internal prop HasSparseInputState bool { get -> lifeBit(uint16(1)) set -> setLifeBit(uint16(1), value) }
  internal prop AutoFocus bool {
    get -> lifeBit(uint16(2))
    set {
      setLifeBit(uint16(2), value)
      if value { MarkAutoFocusSubtree() }
    }
  }
  internal prop HasGpuSurfaceState bool {
    get -> (layoutFlags & (1u << 29)) != 0u
    set -> layoutFlags = value ? layoutFlags | (1u << 29) : layoutFlags & ~(1u << 29)
  }
  internal prop HasElementHandle bool { get -> lifeBit(uint16(8)) set -> setLifeBit(uint16(8), value) }
  internal prop HasAccessibilityDeclaration bool { get -> lifeBit(uint16(16)) set -> setLifeBit(uint16(16), value) }
  internal prop HasAccessibilityNodeState bool { get -> lifeBit(uint16(32)) set -> setLifeBit(uint16(32), value) }
  internal prop HasDirectImageSourceState bool { get -> lifeBit(uint16(64)) set -> setLifeBit(uint16(64), value) }
  internal prop Password bool { get -> lifeBit(uint16(128)) set -> setLifeBit(uint16(128), value) }
  internal prop TabStop bool { get -> !lifeBit(uint16(256)) set -> setLifeBit(uint16(256), !value) }
  internal prop HasFocusScopes bool { get -> lifeBit(uint16(512)) set -> setLifeBit(uint16(512), value) }
  internal prop FocusScopeBoundary bool { get -> lifeBit(uint16(1024)) set -> setLifeBit(uint16(1024), value) }

  internal func SyncPointerCallbacks(b Blob) bool {
    let inter = b.Interaction
    if pointerState == nil && inter?.HasPointerCallbacks != true { return false }
    let state = EnsurePointerState()
    let onClick = inter?.OnClick
    let onDown = inter?.OnPointerDown
    let onMove = inter?.OnPointerMove
    let onUp = inter?.OnPointerUp
    let onCancel = inter?.OnPointerCancel
    let onDrag = inter?.OnPointerDrag
    let onWheel = inter?.OnWheel
    let changed = (state.OnClick != nil) != (onClick != nil)
      || (state.OnPointerDown != nil) != (onDown != nil)
      || (state.OnPointerMove != nil) != (onMove != nil)
      || (state.OnPointerUp != nil) != (onUp != nil)
      || (state.OnPointerCancel != nil) != (onCancel != nil)
      || (state.OnPointerDrag != nil) != (onDrag != nil)
      || (state.OnWheel != nil) != (onWheel != nil)
    state.OnClick = onClick
    state.OnPointerDown = onDown
    state.OnPointerMove = onMove
    state.OnPointerUp = onUp
    state.OnPointerCancel = onCancel
    state.OnPointerDrag = onDrag
    state.PointerDragThreshold = inter?.PointerDragThreshold ?? 0.0
    state.PointerDragAxis = inter?.PointerDragAxis
    state.OnWheel = onWheel
    return changed
  }

  internal prop OnClick Action? {
    get -> pointerState?.OnClick
    set { if pointerState != nil || value != nil { EnsurePointerState().OnClick = value } }
  }
  internal prop OnPointerDown ((PointerEvent) -> void)? { get -> pointerState?.OnPointerDown }
  internal prop OnPointerMove ((PointerEvent) -> void)? { get -> pointerState?.OnPointerMove }
  internal prop OnPointerUp ((PointerEvent) -> void)? { get -> pointerState?.OnPointerUp }
  internal prop OnPointerCancel ((PointerEvent) -> void)? { get -> pointerState?.OnPointerCancel }
  internal prop OnPointerDrag ((PointerDragEvent) -> void)? { get -> pointerState?.OnPointerDrag }
  internal prop PointerDragThreshold float64 { get -> pointerState?.PointerDragThreshold ?? 0.0 }
  internal prop PointerDragAxis LayoutAxis? { get -> pointerState?.PointerDragAxis }
  internal prop OnWheel ((WheelEvent) -> void)? { get -> pointerState?.OnWheel }

  internal prop ScrollX float32 {
    get -> scrollX
    set {
      if scrollX == value { return }
      scrollX = value
      if value != 0.0F && (OverflowX == Overflow.Visible || OverflowY == Overflow.Visible) {
        PaintContained = false
        SubtreeCullable = false
      }
      MarkSceneChromeDirty()
    }
  }
  internal prop ScrollY float32 {
    get -> scrollY
    set {
      if scrollY == value { return }
      scrollY = value
      if value != 0.0F && (OverflowX == Overflow.Visible || OverflowY == Overflow.Visible) {
        PaintContained = false
        SubtreeCullable = false
      }
      MarkSceneChromeDirty()
    }
  }

  internal prop ScrollBarAlpha float32 {
    get -> if let state = ScrollActivityStates.TryGet(this) {
      MathF.Max(state.Horizontal.Alpha, state.Vertical.Alpha)
    } else { 0.0F }
  }
  internal prop ScrollbarVisibilityX ScrollbarVisibility { get -> ScrollbarStyles.GetVisibilityX(this) set(v) -> ScrollbarStyles.SetVisibilityX(this, v) }
  internal prop ScrollbarVisibilityY ScrollbarVisibility { get -> ScrollbarStyles.GetVisibilityY(this) set(v) -> ScrollbarStyles.SetVisibilityY(this, v) }
  internal prop ScrollbarX Scrollbar? { get -> ScrollbarStyles.GetX(this) set(v) -> ScrollbarStyles.SetX(this, v) }
  internal prop ScrollbarY Scrollbar? { get -> ScrollbarStyles.GetY(this) set(v) -> ScrollbarStyles.SetY(this, v) }

  internal prop ShapePath VectorPath { get -> shapeState?.ShapePath ?? VectorPath.Empty set -> EnsureShapeState().ShapePath = value }
  internal prop ShapeFit ShapeFit { get -> shapeState?.ShapeFit ?? ShapeFit.Contain set -> EnsureShapeState().ShapeFit = value }
  internal prop ShapeFillRule FillRule { get -> shapeState?.ShapeFillRule ?? FillRule.NonZero set -> EnsureShapeState().ShapeFillRule = value }
  internal prop ShapeUseCurrentColorFlag bool { get -> shapeState?.ShapeUseCurrentColor ?? false set -> EnsureShapeState().ShapeUseCurrentColor = value }
  internal prop ShapeUseCurrentColor bool {
    get -> shapeState?.ShapeFillIsCurrentColor == true
      || (shapeState?.ShapeUseCurrentColor == true && shapeState?.ShapeFillGradient == nil)
    set -> EnsureShapeState().ShapeUseCurrentColor = value
  }
  internal prop ShapeFillIsCurrentColor bool { get -> shapeState?.ShapeFillIsCurrentColor ?? false set -> EnsureShapeState().ShapeFillIsCurrentColor = value }
  internal prop ShapeFillCurrentColorAlpha float32 { get -> shapeState?.ShapeFillCurrentColorAlpha ?? 1.0F set -> EnsureShapeState().ShapeFillCurrentColorAlpha = value }
  internal prop ShapeFillColor Color {
    get -> shapeState?.ShapeFillColor ?? Color{}
    set { if shapeState != nil || value.A != 0.0F || value.R != 0.0F || value.G != 0.0F || value.B != 0.0F { EnsureShapeState().ShapeFillColor = value } }
  }
  internal prop ShapeFillGradient Gradient? {
    get -> shapeState?.ShapeFillGradient
    set { if shapeState != nil || value != nil { EnsureShapeState().ShapeFillGradient = value } }
  }
  internal prop ShapeStrokeWidth Length {
    get -> shapeState?.ShapeStrokeWidth ?? Length{}
    set { if shapeState != nil || value.Unit != LengthUnit.Unset { EnsureShapeState().ShapeStrokeWidth = value } }
  }
  internal prop ShapeStrokeUseCurrentColor bool { get -> shapeState?.ShapeStrokeUseCurrentColor ?? false set -> EnsureShapeState().ShapeStrokeUseCurrentColor = value }
  internal prop ShapeStrokeCurrentColorAlpha float32 { get -> shapeState?.ShapeStrokeCurrentColorAlpha ?? 1.0F set -> EnsureShapeState().ShapeStrokeCurrentColorAlpha = value }
  internal prop ShapeStrokeColor Color {
    get -> shapeState?.ShapeStrokeColor ?? Color{}
    set { if shapeState != nil || value.A != 0.0F || value.R != 0.0F || value.G != 0.0F || value.B != 0.0F { EnsureShapeState().ShapeStrokeColor = value } }
  }

  internal func EffectiveShapeFillColor() Color {
    let useCurrent = ShapeFillIsCurrentColor || (ShapeUseCurrentColor && ShapeFillGradient == nil)
    if !useCurrent { return ShapeFillColor }
    let alpha = ShapeFillIsCurrentColor ? ShapeFillCurrentColorAlpha : 1.0F
    return alpha >= 1.0F ? Color : Color.FromNormalized(Color.R, Color.G, Color.B, Color.A * alpha)
  }

  internal func EffectiveShapeStrokeColor() Color {
    if !ShapeStrokeUseCurrentColor { return ShapeStrokeColor }
    let alpha = ShapeStrokeCurrentColorAlpha
    return alpha >= 1.0F ? Color : Color.FromNormalized(Color.R, Color.G, Color.B, Color.A * alpha)
  }
  internal prop ShapeStrokeCap StrokeCap { get -> shapeState?.ShapeStrokeCap ?? StrokeCap.Butt set -> EnsureShapeState().ShapeStrokeCap = value }
  internal prop ShapeStrokeJoin StrokeJoin { get -> shapeState?.ShapeStrokeJoin ?? StrokeJoin.Miter set -> EnsureShapeState().ShapeStrokeJoin = value }
  internal prop ShapeVectorEffect VectorEffect {
    get -> shapeState?.ShapeVectorEffect ?? VectorEffect.None
    set {
      EnsureShapeState().ShapeVectorEffect = value
      if value == VectorEffect.NonScalingStroke { HitContained = false }
    }
  }
  internal prop MiterLimit float64 { get -> shapeState?.MiterLimit ?? 4.0 set -> EnsureShapeState().MiterLimit = value }
  internal prop StrokeStart float64 { get -> shapeState?.StrokeStart ?? 0.0 set -> EnsureShapeState().StrokeStart = value }
  internal prop StrokeEnd float64 { get -> shapeState?.StrokeEnd ?? 1.0 set -> EnsureShapeState().StrokeEnd = value }
  internal prop ShapeCornerRadius float64 { get -> shapeState?.ShapeCornerRadius ?? 0.0 set -> EnsureShapeState().ShapeCornerRadius = value }
  internal prop Dashes DashPattern? {
    get -> shapeState?.Dashes
    set { if shapeState != nil || value != nil { EnsureShapeState().Dashes = value } }
  }
  internal prop ShapeStrokeInset bool { get -> shapeState?.ShapeStrokeInset ?? true set -> EnsureShapeState().ShapeStrokeInset = value }

  internal prop ImageSource ImageSourceProvider? { get -> ImageLayouts.Source(this) }
  internal prop ImageLease ImageSourceLease? { get -> ImageLayouts.Lease(this) }
  internal prop ImageSourceCompletion ImageSourceCompletion? { get -> ImageLayouts.SourceCompletion(this) }

  internal prop Buffer string {
    get -> editingState?.Buffer ?? ""
    set {
      if Buffer == value { return }
      EnsureEditingState().Buffer = value
      BumpScenePaintVersion()
    }
  }
  internal prop Caret int32 {
    get -> editingState?.Caret ?? 0
    set {
      if Caret == value { return }
      EnsureEditingState().Caret = value
      BumpScenePaintVersion()
    }
  }
  internal prop Anchor int32 {
    get -> editingState?.Anchor ?? 0
    set {
      if Anchor == value { return }
      EnsureEditingState().Anchor = value
      BumpScenePaintVersion()
    }
  }
  internal prop CaretAffinity TextAffinity {
    get -> TextAffinity(nodeField(12, 1))
    set {
      if !SetNodeField(12, 1, int32(value)) { return }
      BumpScenePaintVersion()
    }
  }
  internal prop AnchorAffinity TextAffinity {
    get -> TextAffinity(nodeField(13, 1))
    set {
      if !SetNodeField(13, 1, int32(value)) { return }
      BumpScenePaintVersion()
    }
  }
  internal prop EditScrollX float32 {
    get -> editingState?.EditScrollX ?? 0.0F
    set {
      if EditScrollX == value { return }
      EnsureEditingState().EditScrollX = value
      BumpScenePaintVersion()
    }
  }
  internal prop BlinkT float64 {
    get -> editingState?.BlinkT ?? 0.0
    set {
      let previous = BlinkT
      EnsureEditingState().BlinkT = value
      if (previous - Math.Floor(previous) < 0.5) != (value - Math.Floor(value) < 0.5) { BumpScenePaintVersion() }
    }
  }
  internal prop PreFocus string { get -> editingState?.PreFocus ?? "" set -> EnsureEditingState().PreFocus = value }
  internal prop Placeholder string { get -> editingState?.Placeholder ?? "" set -> EnsureEditingState().Placeholder = value }
  internal prop PlaceholderColor Color? { get -> editingState?.PlaceholderColor set { if editingState != nil || value != nil { EnsureEditingState().PlaceholderColor = value } } }
  internal prop SelectionColor Color { get -> editingState?.SelectionColor ?? defaultSelectionColor() set -> EnsureEditingState().SelectionColor = value }
  internal prop OnChange Action[string]? { get -> editingState?.OnChange set { if editingState != nil || value != nil { EnsureEditingState().OnChange = value } } }
  internal prop OnSubmit Action[string]? { get -> editingState?.OnSubmit set { if editingState != nil || value != nil { EnsureEditingState().OnSubmit = value } } }

  internal init() {
    Color = Color.FromNormalized(0.0F, 0.0F, 0.0F, 1.0F)
    TextAlign = TextAlign.Start
    ImageFit = ImageFit.Contain
    BackgroundImageFit = ImageFit.Cover
    BumpScenePaintVersion()
  }
}

internal func canReceiveInput(n Node) bool {
  var current = n
  while true {
    if current.Kind == NodeKind.Spacer || current.Disabled || current.PaintInputState != 0 || current.PortalPlacementHidden
      || current.PortalAnchorClipped && !n.Focused {
      return false
    }
    if let parent = current.Parent {
      current = parent
    } else {
      return !current.HasFocusScopes || FocusScopes.Allows(current, n)
    }
  }
}
