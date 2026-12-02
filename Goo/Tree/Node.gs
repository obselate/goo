package Goo

import System
import System.Collections.Generic

internal enum NodeKind { Container; Button; Text; Entry; Editor; Shape; Image; Spacer;
}

internal data struct Rect {
  internal var X float32
  internal var Y float32
  internal var W float32
  internal var H float32

  internal func Contains(x float32, y float32) bool -> x >= X && y >= Y && x < X + W && y < Y + H
}

internal class Node {
  private var transitionMs float32
  private var transitionDelayMs float32
  private var transitionSelection StyleMask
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
  private var editingState NodeEditingState?
  private var shapeState NodeShapeState?
  private var pointerState NodePointerState?
  private var portalState NodePortalState?
  private var hitContained bool
  private var paintContained bool
  internal var RareStyle NodeRareStyle?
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
  internal var TextAnalysis TextAnalysis?
  internal var PassiveTextPresentation PassiveTextPresentation?
  internal var FocusScopeStack FocusScopeStack?

  internal prop HitContained bool{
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

  internal prop PaintContained bool{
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

  internal prop ScenePaintVersion uint64{ get -> scenePaintVersion }
  internal prop MountGeneration uint64{ get -> mountGeneration }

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
    InputCallbacksState = nil
    if HasAccessibilityDeclaration || AccessibilityAttachmentSource != nil {
      AccessibilityMetadata.Remove(this)
    }
    AccessibilityNodeState = nil
    RetainedBlob = nil
    HasDynamicDescendant = false
    TextAnalysis = nil
    PassiveTextPresentation = nil
    FocusScopeStack = nil
    nodeState = 0
    AutoFocus = false
    HasFocusScopes = false
    FocusScopeBoundary = false
    TabStop = true
    HasElementHandle = false
    HasAccessibilityDeclaration = false
    HasAccessibilityNodeState = false
    HasSparseInputState = false
    HasDirectImageSourceState = false
    Password = false
    PortalAnchorClipped = false
    HasCustomLayout = false
    RetainedLayoutState = nil
    HitContained = false
    PaintContained = false
    Key = nil
    Parent = nil
    Context = nil
    CallbackOwner = nil
    Content = ""
    Rect = Rect{}
    LogicalLayout = LayoutResult{}
    FlexMeasures.Clear()
    layoutFlags = 0u
    styleFlags = 0
    RareStyle = nil
    HasRelativeLengths = false
    BaseStyle = nil
    HoverStyle = nil
    FocusStyle = nil
    ActiveStyle = nil
    DisabledStyle = nil
    transitionMs = 0.0F
    transitionDelayMs = 0.0F
    transitionSelection = allTransitionSelection()
    Hovered = false
    Focused = false
    FocusVisible = false
    Pressed = false
    KeyboardPressed = false
    PointerPressCount = 0
    LocalMask = StyleMask{}
    BorderCornerMask = 0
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

  internal var PaintBindings List[PaintBinding]?
  internal var PaintBindingResolver Resolver?

  internal func BumpScenePaintVersion() {
    scenePaintVersion = scenePaintVersion == uint64.MaxValue
    ? 1uL : scenePaintVersion + 1uL
    MarkSceneDirty()
  }

  internal prop SceneSubtreeDirty bool {
    get -> (lifecycleState & uint16(16384)) != uint16(0)
    set -> lifecycleState = value ? lifecycleState | uint16(16384) : lifecycleState & ~uint16(16384)
  }

  internal prop SceneContentDirty bool {
    get -> (lifecycleState & uint16(8192)) != uint16(0)
    set -> lifecycleState = value ? lifecycleState | uint16(8192) : lifecycleState & ~uint16(8192)
  }

  internal prop SceneResourcesDirty bool {
    get -> (lifecycleState & uint16(32768)) != uint16(0)
    set -> lifecycleState = value ? lifecycleState | uint16(32768) : lifecycleState & ~uint16(32768)
  }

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
      markContent = true
      if let owner = parent {
        if !owner.SceneContentDirty
          && (owner.Kind == NodeKind.Editor || owner.OverflowX == Overflow.Scroll || owner.OverflowY == Overflow.Scroll) {
          markContent = !ScrollbarParts.Children(owner).Contains(node)
        }
      }
      current = parent
    }
  }

  internal func MarkSceneChromeDirty() {
    MarkSceneDirty(false)
  }

  internal prop Kind NodeKind{ get; set; }
  internal var IsPortal bool
  internal prop PortalAnchor ElementHandle?{
    get -> portalState?.PortalAnchor
    set {
      if portalState == nil && value == nil { return }
      EnsurePortalState().PortalAnchor = value
    }
  }
  internal prop PortalPlacement PortalPlacement{
    get -> portalState?.PortalPlacement ?? PortalPlacement.BottomStart
    set -> EnsurePortalState().PortalPlacement = value
  }
  internal prop PortalBounds PortalPlacementBounds?{
    get -> portalState?.PortalBounds
    set {
      if portalState == nil && value == nil { return }
      EnsurePortalState().PortalBounds = value
    }
  }
  internal prop PortalAnchorBounds Rect{
    get -> portalState?.PortalAnchorBounds ?? Rect{}
    set -> EnsurePortalState().PortalAnchorBounds = value
  }
  internal prop PortalAnchorResolved bool{
    get -> portalState?.PortalAnchorResolved ?? false
    set -> EnsurePortalState().PortalAnchorResolved = value
  }
  internal prop HasPortalState bool { get -> portalState != nil }
  internal prop PortalRuntimeState PortalState? {
    get -> portalState?.RuntimeState
    set {
      if portalState == nil && value == nil { return }
      EnsurePortalState().RuntimeState = value
    }
  }
  internal prop PortalOverlayRoot Node? {
    get -> portalState?.OverlayRoot
    set {
      if portalState == nil && value == nil { return }
      EnsurePortalState().OverlayRoot = value
    }
  }
  internal prop PortalOverlay Node? {
    get -> portalState?.Overlay
    set {
      if portalState == nil && value == nil { return }
      EnsurePortalState().Overlay = value
    }
  }
  internal prop PortalSourceRoot Node? {
    get -> portalState?.SourceRoot
    set {
      if portalState == nil && value == nil { return }
      EnsurePortalState().SourceRoot = value
    }
  }
  internal var PortalPlacementHidden bool
  internal prop PortalAnchorClipped bool {
    get -> (lifecycleState & uint16(2048)) != uint16(0)
    set -> lifecycleState = value ? lifecycleState | uint16(2048) : lifecycleState & ~uint16(2048)
  }
  internal prop HasRelativeLengths bool {
    get -> (lifecycleState & uint16(4096)) != uint16(0)
    set -> lifecycleState = value ? lifecycleState | uint16(4096) : lifecycleState & ~uint16(4096)
  }
  internal prop HasLayoutTraits bool {
    get -> (layoutFlags & (1u << 22)) != 0u
    set -> layoutFlags = value ? layoutFlags | (1u << 22) : layoutFlags & ~(1u << 22)
  }
  internal prop HasVulkanSceneState bool {
    get -> (layoutFlags & (1u << 27)) != 0u
    set -> layoutFlags = value ? layoutFlags | (1u << 27) : layoutFlags & ~(1u << 27)
  }
  internal var VulkanCacheOwner object?
  internal var VulkanCacheSlotIndex int32 = -1
  internal var VulkanTextCacheOwner object?
  internal var VulkanTextSegmentCache object?
  internal prop SolverMode LayoutSolverMode {
    get -> LayoutSolverMode(int32((layoutFlags >> 23) & 15u))
    set -> layoutFlags = (layoutFlags & ~(15u << 23)) | ((uint32(int32(value)) & 15u) << 23)
  }
  internal prop HasCustomLayout bool {
    get -> SolverMode == LayoutSolverMode.Custom
    set {
      if !value && SolverMode == LayoutSolverMode.Custom {
        RetainedLayoutState = nil
        SolverMode = LayoutSolverMode.Flex
      }
    }
  }
  internal prop RetainedVirtualState VirtualNodeState? {
    get -> SolverMode == LayoutSolverMode.Virtual ? RetainedLayoutState as VirtualNodeState : nil
    set {
      if let state = value {
        RetainedLayoutState = state
        SolverMode = LayoutSolverMode.Virtual
      } else if SolverMode == LayoutSolverMode.Virtual {
        RetainedLayoutState = nil
        SolverMode = LayoutSolverMode.Flex
      }
    }
  }
  internal prop RetainedSizedState SizedNodeState? {
    get -> SolverMode == LayoutSolverMode.Sized ? RetainedLayoutState as SizedNodeState : nil
    set {
      if let state = value {
        RetainedLayoutState = state
        SolverMode = LayoutSolverMode.Sized
      } else if SolverMode == LayoutSolverMode.Sized {
        RetainedLayoutState = nil
        SolverMode = LayoutSolverMode.Flex
      }
    }
  }
  internal prop RetainedCustomLayout CustomLayoutState? {
    get -> SolverMode == LayoutSolverMode.Custom ? RetainedLayoutState as CustomLayoutState : nil
    set {
      if let state = value {
        RetainedLayoutState = state
        SolverMode = LayoutSolverMode.Custom
      } else if SolverMode == LayoutSolverMode.Custom {
        RetainedLayoutState = nil
        SolverMode = LayoutSolverMode.Flex
      }
    }
  }
  internal prop Key string? { get; set; }
  internal prop Parent Node? {
    get -> parent
    set {
      if parent == value { return }
      if let old = parent {
        old.MarkSceneDirty()
        if !Retired && old.RetainedSizedState == nil { FlexLayoutEngine.Invalidate(old) }
      }
      parent = value
      FlexMeasures.ProbeEpoch = 0uL
      FlexLayoutEngine.Invalidate(this)
      MarkSceneDirty()
      value?.MarkSceneDirty()
    }
  }
  internal var Context ContextFrame?
  internal prop Children List[Node]{ get; init; }
  internal prop Content string{ get; set; }
  internal prop Rect Rect {
    get -> rect
    set {
      if BitConverter.SingleToInt32Bits(rect.X) == BitConverter.SingleToInt32Bits(value.X)
        && BitConverter.SingleToInt32Bits(rect.Y) == BitConverter.SingleToInt32Bits(value.Y)
        && BitConverter.SingleToInt32Bits(rect.W) == BitConverter.SingleToInt32Bits(value.W)
        && BitConverter.SingleToInt32Bits(rect.H) == BitConverter.SingleToInt32Bits(value.H) { return }
      rect = value
      BumpScenePaintVersion()
    }
  }
  internal var LogicalLayout LayoutResult
  internal var FlexMeasures FlexCache
  internal prop Width NodeLength{ get; set; }
  internal prop Height NodeLength{ get; set; }
  internal prop MinWidth NodeLength{ get; set; }
  internal prop MinHeight NodeLength{ get; set; }
  internal prop MaxWidth NodeLength{ get; set; }
  internal prop MaxHeight NodeLength{ get; set; }
  internal prop AspectRatio float32{ get; set; }
  internal prop PaddingLeft NodeLength{ get; set; }
  internal prop PaddingTop NodeLength{ get; set; }
  internal prop PaddingRight NodeLength{ get; set; }
  internal prop PaddingBottom NodeLength{ get; set; }
  internal prop MarginLeft NodeLength{ get; set; }
  internal prop MarginTop NodeLength{ get; set; }
  internal prop MarginRight NodeLength{ get; set; }
  internal prop MarginBottom NodeLength{ get; set; }
  internal prop Gap NodeLength{ get; set; }
  internal prop RowGap NodeLength{ get; set; }
  internal prop ColumnGap NodeLength{ get; set; }
  internal prop FlexDirection FlexDirection{
    get -> FlexDirection(int32(layoutFlags & 3u))
    set -> layoutFlags = (layoutFlags & ~3u) | (uint32(int32(value)) & 3u)
  }
  internal prop FlexWrap FlexWrap{
    get -> FlexWrap(int32((layoutFlags >> 2) & 3u))
    set -> layoutFlags = (layoutFlags & ~(3u << 2)) | ((uint32(int32(value)) & 3u) << 2)
  }
  internal prop JustifyContent JustifyContent{
    get -> JustifyContent(int32((layoutFlags >> 4) & 7u))
    set -> layoutFlags = (layoutFlags & ~(7u << 4)) | ((uint32(int32(value)) & 7u) << 4)
  }
  internal prop AlignItems AlignItems{
    get -> AlignItems(int32((layoutFlags >> 7) & 7u))
    set -> layoutFlags = (layoutFlags & ~(7u << 7)) | ((uint32(int32(value)) & 7u) << 7)
  }
  internal prop AlignSelf AlignSelf{
    get -> AlignSelf(int32((layoutFlags >> 10) & 7u))
    set -> layoutFlags = (layoutFlags & ~(7u << 10)) | ((uint32(int32(value)) & 7u) << 10)
  }
  internal prop AlignContent AlignContent{
    get -> AlignContent(int32((layoutFlags >> 13) & 7u))
    set -> layoutFlags = (layoutFlags & ~(7u << 13)) | ((uint32(int32(value)) & 7u) << 13)
  }
  internal prop FlexGrow float32{ get; set; }
  internal prop FlexShrink float32{ get; set; }
  internal prop FlexBasis NodeLength{ get; set; }
  internal prop Position PositionType{
    get -> PositionType(int32((layoutFlags >> 16) & 3u))
    set -> layoutFlags = (layoutFlags & ~(3u << 16)) | ((uint32(int32(value)) & 3u) << 16)
  }
  internal prop Left NodeLength{ get; set; }
  internal prop Top NodeLength{ get; set; }
  internal prop Right NodeLength{ get; set; }
  internal prop Bottom NodeLength{ get; set; }
  internal prop Display Display{
    get -> (nodeState & int32(1)) != 0 ? Display.None : Display.Flex
    set {
      nodeState = value == Display.None
      ? nodeState | int32(1) : nodeState & ~int32(1)
    }
  }
  internal prop Direction Direction{
    get -> Direction((nodeState >> 10) & int32(3))
    set {
      nodeState = (nodeState & ~int32(3072)) | ((int32(value) & int32(3)) << 10)
    }
  }
  internal prop OverflowX Overflow{
    get -> Overflow(int32((layoutFlags >> 18) & 3u))
    set -> layoutFlags = (layoutFlags & ~(3u << 18)) | ((uint32(int32(value)) & 3u) << 18)
  }
  internal prop OverflowY Overflow{
    get -> Overflow(int32((layoutFlags >> 20) & 3u))
    set -> layoutFlags = (layoutFlags & ~(3u << 20)) | ((uint32(int32(value)) & 3u) << 20)
  }
  internal prop BackgroundColor Color{ get; set; }
  internal prop BackgroundGradient Gradient? { get; set; }
  internal prop BorderRadius NodeLength{ get; set; }
  internal prop BorderTopLeftRadius NodeLength{ get; set; }
  internal prop BorderTopRightRadius NodeLength{ get; set; }
  internal prop BorderBottomLeftRadius NodeLength{ get; set; }
  internal prop BorderBottomRightRadius NodeLength{ get; set; }
  internal prop BorderLeftWidth NodeLength{ get; set; }
  internal prop BorderTopWidth NodeLength{ get; set; }
  internal prop BorderRightWidth NodeLength{ get; set; }
  internal prop BorderBottomWidth NodeLength{ get; set; }
  internal prop BorderLeftColor Color{ get; set; }
  internal prop BorderTopColor Color{ get; set; }
  internal prop BorderRightColor Color{ get; set; }
  internal prop BorderBottomColor Color{ get; set; }
  internal prop OutlineWidth Length{
    get -> Outlining.GetWidth(this)
    set -> Outlining.SetWidth(this, value)
  }
  internal prop OutlineColor Color{
    get -> Outlining.GetColor(this)
    set -> Outlining.SetColor(this, value)
  }
  internal prop OutlineOffset Length{
    get -> Outlining.GetOffset(this)
    set -> Outlining.SetOffset(this, value)
  }
  private var opacity float32
  private var fontWeight float32
  private var lineHeight float32
  internal prop Opacity float32 {
    get -> opacity
    set -> opacity = value
  }
  internal prop BackdropBlur float32 { get; set; }
  private var boxShadows []?BoxShadow
  internal prop BoxShadows []?BoxShadow {
    get -> boxShadows
    set {
      boxShadows = value
      if value != nil { PaintContained = false }
    }
  }
  internal prop TextShadows []?BoxShadow {
    get -> TextShadowing.Get(this)
    set -> TextShadowing.Set(this, value)
  }
  internal prop FontSize NodeLength { get; set; }
  internal prop Color Color { get; set; }
  internal prop FontWeight float64 {
    get -> float64(fontWeight)
    set -> fontWeight = float32(value)
  }
  internal prop FontStyle FontStyle {
    get -> FontStyle(int32((styleFlags >> 4) & uint16(1)))
    set -> styleFlags = uint16((int32(styleFlags) & ~(1 << 4)) | ((int32(value) & 1) << 4))
  }
  internal prop LetterSpacing NodeLength { get; set; }
  internal prop LineHeight float64 {
    get -> float64(lineHeight)
    set -> lineHeight = float32(value)
  }
  internal prop TextAlign TextAlign {
    get -> TextAlign(int32((styleFlags >> 5) & uint16(7)))
    set -> styleFlags = uint16((int32(styleFlags) & ~(7 << 5)) | ((int32(value) & 7) << 5))
  }
  internal prop TextDecoration TextDecoration{
    get -> TextDecoration((nodeState >> 2) & int32(3))
    set {
      nodeState = (nodeState & ~int32(12)) | ((int32(value) & int32(3)) << 2)
    }
  }
  internal prop TextTransform TextTransform{
    get -> TextTransform((nodeState >> 6) & int32(3))
    set {
      nodeState = (nodeState & ~int32(192)) | ((int32(value) & int32(3)) << 6)
    }
  }
  internal prop HasTransformState bool{
    get -> (nodeState & int32(16)) != 0
    set {
      nodeState = value ? nodeState | int32(16) : nodeState & ~int32(16)
    }
  }
  internal prop HasVisualTransform bool{
    get -> (nodeState & int32(32)) != 0
    set {
      nodeState = value ? nodeState | int32(32) : nodeState & ~int32(32)
      if value {
        if let parent = Parent { parent.HitContained = false }
        PaintContained = false
      }
    }
  }
  internal prop HasTextShadowState bool{
    get -> (nodeState & int32(256)) != 0
    set {
      nodeState = value ? nodeState | int32(256) : nodeState & ~int32(256)
      if value { PaintContained = false }
    }
  }
  internal prop HasTextStrokeState bool{
    get -> (nodeState & int32(512)) != 0
    set {
      nodeState = value ? nodeState | int32(512) : nodeState & ~int32(512)
      if value { PaintContained = false }
    }
  }
  internal prop TextStrokeWidth Length{
    get -> TextStroking.GetWidth(this)
    set -> TextStroking.SetWidth(this, value)
  }
  internal prop TextStrokeColor Color{
    get -> TextStroking.GetColor(this)
    set -> TextStroking.SetColor(this, value)
  }
  internal prop FontFamily string{ get; set; }
  internal prop Language string{ get; set; }
  internal var TextScaleFactor float32 = 1.0F
  internal prop TextMaxLines int32{ get; set; }
  internal prop TextLayout TextLayout? { get; set; }
  internal var Selectable bool
  internal var PriorTextLayout TextLayout?
  internal prop TextLayoutCache List[TextLayout]? { get; set; }
  internal prop EntryShape EntryShapeState?{
    get -> editingState?.EntryShape
    set {
      if editingState == nil && value == nil { return }
      EnsureEditingState().EntryShape = value
    }
  }
  internal prop EntryHistory EntryUndoHistory?{
    get -> editingState?.EntryHistory
    set {
      if editingState == nil && value == nil { return }
      EnsureEditingState().EntryHistory = value
    }
  }
  internal prop EditorBinding TextEditorBinding?{
    get -> editingState?.EditorBinding
    set {
      if editingState == nil && value == nil { return }
      EnsureEditingState().EditorBinding = value
    }
  }
  internal prop EditorController TextEditorController? {
    get -> EditorBinding?.Controller
  }
  internal prop EditorState TextEditorRenderState? { get -> EditorBinding?.RenderState
  }
  internal prop EditorReadOnly bool{
    get -> editingState?.EditorReadOnly ?? false
    set -> EnsureEditingState().EditorReadOnly = value
  }
  internal prop InputOptions TextInputOptions?{
    get -> editingState?.InputOptions
    set {
      if editingState == nil && value == nil { return }
      EnsureEditingState().InputOptions = value
    }
  }
  internal prop EditorCaretColor Color{
    get -> editingState?.EditorCaretColor ?? Color{}
    set -> EnsureEditingState().EditorCaretColor = value
  }
  internal prop EditorCurrentLineColor Color{
    get -> editingState?.EditorCurrentLineColor ?? Color{}
    set -> EnsureEditingState().EditorCurrentLineColor = value
  }
  internal prop EditorShowLineNumbers bool{
    get -> editingState?.EditorShowLineNumbers ?? false
    set -> EnsureEditingState().EditorShowLineNumbers = value
  }
  internal prop EditorLineNumberColor Color{
    get -> editingState?.EditorLineNumberColor ?? Color{}
    set -> EnsureEditingState().EditorLineNumberColor = value
  }
  internal prop EditorOverscanLines int32{
    get -> editingState?.EditorOverscanLines ?? 0
    set -> EnsureEditingState().EditorOverscanLines = value
  }
  internal prop EditorOnChange Action[TextDocumentChange]?{
    get -> editingState?.EditorOnChange
    set {
      if editingState == nil && value == nil { return }
      EnsureEditingState().EditorOnChange = value
    }
  }
  internal prop EditorOnSubmit Action?{
    get -> editingState?.EditorOnSubmit
    set {
      if editingState == nil && value == nil { return }
      EnsureEditingState().EditorOnSubmit = value
    }
  }
  internal prop EditorSlotRange TextRange{
    get -> editingState?.EditorSlotRange ?? TextRange{}
    set -> EnsureEditingState().EditorSlotRange = value
  }
  internal prop EditorSlotKey string{
    get -> editingState?.EditorSlotKey ?? ""
    set -> EnsureEditingState().EditorSlotKey = value
  }
  internal prop EditorSlotBlock bool{
    get -> editingState?.EditorSlotBlock ?? false
    set -> EnsureEditingState().EditorSlotBlock = value
  }

  internal prop BaseStyle StyleEntries? { get; set; }
  internal prop HoverStyle StyleEntries? { get; set; }
  internal prop FocusStyle StyleEntries? { get; set; }
  internal prop ActiveStyle StyleEntries? { get; set; }
  internal prop DisabledStyle StyleEntries? { get; set; }
  internal prop TransitionMs float64{
    get -> float64(transitionMs)
    set -> transitionMs = float32(value)
  }
  internal prop TransitionEasing Easing{
    get -> Easing((nodeState >> 26) & int32(3))
    set {
      let ordinal = int32(value)
      if ordinal < 0 || ordinal > 3 {
        throw ArgumentOutOfRangeException("TransitionEasing")
      }
      nodeState = (nodeState & ~(int32(3) << 26)) | (ordinal << 26)
    }
  }
  internal prop TransitionDelayMs float64{
    get -> float64(transitionDelayMs)
    set -> transitionDelayMs = float32(value)
  }
  internal prop TransitionSelection StyleMask{
    get -> transitionSelection
    set -> transitionSelection = value
  }
  internal prop Focusable bool{
    get -> (nodeState & (int32(1) << 14)) != 0
    set {
      nodeState = value ? nodeState | (int32(1) << 14) : nodeState & ~(int32(1) << 14)
    }
  }
  internal prop AutoFocus bool{
    get -> (lifecycleState & uint16(2)) != uint16(0)
    set {
      lifecycleState = value ? lifecycleState | uint16(2) : lifecycleState & ~uint16(2)
    }
  }
  internal prop HasFocusScopes bool{
    get -> (lifecycleState & uint16(512)) != uint16(0)
    set -> lifecycleState = value ? lifecycleState | uint16(512) : lifecycleState & ~uint16(512)
  }
  internal prop FocusScopeBoundary bool{
    get -> (lifecycleState & uint16(1024)) != uint16(0)
    set -> lifecycleState = value ? lifecycleState | uint16(1024) : lifecycleState & ~uint16(1024)
  }
  internal prop TabStop bool{
    get -> (lifecycleState & uint16(256)) == uint16(0)
    set -> lifecycleState = value ? lifecycleState & ~uint16(256) : lifecycleState | uint16(256)
  }
  internal prop Disabled bool{
    get -> (nodeState & (int32(1) << 15)) != 0
    set {
      nodeState = value ? nodeState | (int32(1) << 15) : nodeState & ~(int32(1) << 15)
    }
  }
  internal prop Cursor Cursor{
    get -> Cursor((nodeState >> 16) & int32(31))
    set {
      nodeState = (nodeState & ~(int32(31) << 16))
      | ((int32(value) & int32(31)) << 16)
    }
  }
  internal prop TextWrap TextWrap{
    get -> (nodeState & (int32(1) << 21)) != 0 ? TextWrap.NoWrap : TextWrap.Wrap
    set {
      nodeState = value == TextWrap.NoWrap ? nodeState | (int32(1) << 21) : nodeState & ~(int32(1) << 21)
    }
  }
  internal prop TextTrimming TextTrimming{
    get -> (nodeState & (int32(1) << 22)) != 0 ? TextTrimming.Ellipsis : TextTrimming.None
    set {
      nodeState = value == TextTrimming.Ellipsis ? nodeState | (int32(1) << 22) : nodeState & ~(int32(1) << 22)
    }
  }
  internal prop HasOutlineState bool{
    get -> (nodeState & (int32(1) << 23)) != 0
    set {
      nodeState = value ? nodeState | (int32(1) << 23) : nodeState & ~(int32(1) << 23)
      if value { PaintContained = false }
    }
  }
  internal prop Visibility Visibility{
    get -> (nodeState & int32(2)) != 0 ? Visibility.Hidden : Visibility.Visible
    set {
      nodeState = value == Visibility.Hidden
      ? nodeState | int32(2) : nodeState & ~int32(2)
    }
  }
  internal prop PaintInputState int32{ get -> nodeState & int32(3) }
  internal prop PaintInputHidden bool{ get -> Kind == NodeKind.Spacer || (nodeState & int32(3)) != 0 || PortalPlacementHidden || PortalAnchorClipped }
  internal prop StackingChildren bool{
    get -> (nodeState & (int32(1) << 24)) != 0
    set {
      nodeState = value ? nodeState | (int32(1) << 24) : nodeState & ~(int32(1) << 24)
    }
  }
  internal prop HasZIndex bool{
    get -> (nodeState & (int32(1) << 25)) != 0
    set {
      nodeState = value ? nodeState | (int32(1) << 25) : nodeState & ~(int32(1) << 25)
    }
  }
  internal prop HasBackgroundImageState bool{
    get -> (nodeState & (int32(1) << 28)) != 0
    set {
      nodeState = value ? nodeState | (int32(1) << 28) : nodeState & ~(int32(1) << 28)
    }
  }
  internal prop BackgroundImageFit ImageFit{
    get -> ImageFit((nodeState >> 29) & int32(3))
    set {
      nodeState = (nodeState & ~(int32(3) << 29)) | ((int32(value) & int32(3)) << 29)
    }
  }
  internal prop HasClipPath bool{
    get -> (nodeState & (int32(1) << 31)) != 0
    set {
      nodeState = value ? nodeState | (int32(1) << 31) : nodeState & ~(int32(1) << 31)
    }
  }
  internal prop ClipPathFillRule FillRule {
    get -> ClipPaths.FillRule(this)
    set -> ClipPaths.SetFillRule(this, value)
  }
  internal prop ZIndex int32 {
    get -> Stacking.GetZIndex(this)
    set -> Stacking.SetZIndex(this, value)
  }
  internal prop BorderStyle BorderStyle {
    get -> BorderStyle(int32((styleFlags >> 8) & uint16(3)))
    set -> styleFlags = uint16((int32(styleFlags) & ~(3 << 8)) | ((int32(value) & 3) << 8))
  }
  internal prop BlendMode BlendMode {
    get -> BlendMode(int32((styleFlags >> 10) & uint16(15)))
    set -> styleFlags = uint16((int32(styleFlags) & ~(15 << 10)) | ((int32(value) & 15) << 10))
  }
  internal prop ShaderEffect ShaderEffect? { get -> ShaderEffectStyles.Get(this) }
  internal prop Hovered bool { get; set; }
  internal prop Pressed bool { get; set; }
  internal prop PointerPressCount int32 { get; set; }
  internal prop KeyboardPressed bool { get; set; }
  internal prop Focused bool {
    get -> focused
    set {
      if focused == value { return }
      focused = value
      BumpScenePaintVersion()
    }
  }
  internal prop FocusVisible bool { get; set; }
  internal prop LocalMask StyleMask { get; set; }
  internal prop BorderCornerMask uint8 {
    get -> uint8(styleFlags & uint16(15))
    set -> styleFlags = uint16((int32(styleFlags) & ~15) | (int32(value) & 15))
  }
  internal prop AppliedMask StyleMask{ get; set; }
  internal prop Transitions List[Transition]? { get; set; }
  internal prop StyleQueuedPass int64{ get; set; }
  internal prop StyleResolvedPass int64{ get; set; }
  internal prop StylePendingSelf bool{ get; set; }
  internal prop StylePendingInitial bool{ get; set; }
  internal prop TransitionQueued bool{ get; set; }
  internal prop StylePendingInheritedMask StyleMask{ get; set; }
  internal prop Retired bool{
    get -> (lifecycleState & uint16(4)) != uint16(0)
    set {
      if Retired == value { return }
      MarkSceneDirty()
      lifecycleState = value ? lifecycleState | uint16(4) : lifecycleState & ~uint16(4)
    }
  }
  internal prop HasElementHandle bool{
    get -> (lifecycleState & uint16(8)) != uint16(0)
    set {
      lifecycleState = value ? lifecycleState | uint16(8) : lifecycleState & ~uint16(8)
    }
  }
  internal prop HasAccessibilityDeclaration bool{
    get -> (lifecycleState & uint16(16)) != uint16(0)
    set {
      lifecycleState = value ? lifecycleState | uint16(16) : lifecycleState & ~uint16(16)
    }
  }
  internal prop HasAccessibilityNodeState bool{
    get -> (lifecycleState & uint16(32)) != uint16(0)
    set {
      lifecycleState = value ? lifecycleState | uint16(32) : lifecycleState & ~uint16(32)
    }
  }
  internal prop HasSparseInputState bool{
    get -> (lifecycleState & uint16(1)) != uint16(0)
    set {
      lifecycleState = value ? lifecycleState | uint16(1) : lifecycleState & ~uint16(1)
    }
  }
  internal prop HasDirectImageSourceState bool{
    get -> (lifecycleState & uint16(64)) != uint16(0)
    set {
      lifecycleState = value ? lifecycleState | uint16(64) : lifecycleState & ~uint16(64)
    }
  }
  internal prop Password bool{
    get -> (lifecycleState & uint16(128)) != uint16(0)
    set {
      lifecycleState = value ? lifecycleState | uint16(128) : lifecycleState & ~uint16(128)
    }
  }

  internal func SyncPointerCallbacks(b Blob) bool {
    if pointerState == nil && b.OnClick == nil && b.OnPointerDown == nil
      && b.OnPointerMove == nil && b.OnPointerUp == nil
      && b.OnPointerCancel == nil && b.OnPointerDrag == nil && b.OnWheel == nil { return false }
    let state = EnsurePointerState()
    let changed = (state.OnClick != nil) != (b.OnClick != nil)
      || (state.OnPointerDown != nil) != (b.OnPointerDown != nil)
      || (state.OnPointerMove != nil) != (b.OnPointerMove != nil)
      || (state.OnPointerUp != nil) != (b.OnPointerUp != nil)
      || (state.OnPointerCancel != nil) != (b.OnPointerCancel != nil)
      || (state.OnPointerDrag != nil) != (b.OnPointerDrag != nil)
      || (state.OnWheel != nil) != (b.OnWheel != nil)
    state.OnClick = b.OnClick
    state.OnPointerDown = b.OnPointerDown
    state.OnPointerMove = b.OnPointerMove
    state.OnPointerUp = b.OnPointerUp
    state.OnPointerCancel = b.OnPointerCancel
    state.OnPointerDrag = b.OnPointerDrag
    state.PointerDragThreshold = b.PointerDragThreshold
    state.PointerDragAxis = b.PointerDragAxis
    state.OnWheel = b.OnWheel
    return changed
  }

  internal prop OnClick Action?{
    get -> pointerState?.OnClick
    set {
      if pointerState == nil && value == nil { return }
      EnsurePointerState().OnClick = value
    }
  }
  internal prop OnPointerDown ((PointerEvent) -> void)?{
    get -> pointerState?.OnPointerDown
    set {
      if pointerState == nil && value == nil { return }
      EnsurePointerState().OnPointerDown = value
    }
  }
  internal prop OnPointerMove ((PointerEvent) -> void)?{
    get -> pointerState?.OnPointerMove
    set {
      if pointerState == nil && value == nil { return }
      EnsurePointerState().OnPointerMove = value
    }
  }
  internal prop OnPointerUp ((PointerEvent) -> void)?{
    get -> pointerState?.OnPointerUp
    set {
      if pointerState == nil && value == nil { return }
      EnsurePointerState().OnPointerUp = value
    }
  }
  internal prop OnPointerCancel ((PointerEvent) -> void)?{
    get -> pointerState?.OnPointerCancel
    set {
      if pointerState == nil && value == nil { return }
      EnsurePointerState().OnPointerCancel = value
    }
  }
  internal prop OnPointerDrag ((PointerDragEvent) -> void)? {
    get -> pointerState?.OnPointerDrag
    set {
      if pointerState == nil && value == nil { return }
      EnsurePointerState().OnPointerDrag = value
    }
  }
  internal prop PointerDragThreshold float64 {
    get -> pointerState?.PointerDragThreshold ?? 0.0
    set {
      if pointerState == nil && value == 0.0 { return }
      EnsurePointerState().PointerDragThreshold = value
    }
  }
  internal prop PointerDragAxis LayoutAxis? {
    get -> pointerState?.PointerDragAxis
    set {
      if pointerState == nil && value == nil { return }
      EnsurePointerState().PointerDragAxis = value
    }
  }
  internal prop OnWheel ((WheelEvent) -> void)?{
    get -> pointerState?.OnWheel
    set {
      if pointerState == nil && value == nil { return }
      EnsurePointerState().OnWheel = value
    }
  }
  internal prop Fiber Cell? { get; set; }
  internal prop CallbackOwner Cell? { get; set; }
  internal prop ScrollX float32{
    get -> scrollX
    set {
      if scrollX == value { return }
      scrollX = value
      if value != 0.0F && (OverflowX == Overflow.Visible || OverflowY == Overflow.Visible) {
        PaintContained = false
      }
      MarkSceneChromeDirty()
    }
  }
  internal prop ScrollY float32{
    get -> scrollY
    set {
      if scrollY == value { return }
      scrollY = value
      if value != 0.0F && (OverflowX == Overflow.Visible || OverflowY == Overflow.Visible) {
        PaintContained = false
      }
      MarkSceneChromeDirty()
    }
  }
  internal prop PlacedScrollX float32{ get; set; }
  internal prop PlacedScrollY float32{ get; set; }
  internal prop ScrollTargetX float32{ get; set; }
  internal prop ScrollTargetY float32{ get; set; }
  internal prop ContentW float32{ get; set; }
  internal prop ContentH float32{ get; set; }
  internal prop ScrollBarAlpha float32{
    get -> if let state = ScrollActivityStates.TryGet(this) {
      MathF.Max(state.Horizontal.Alpha, state.Vertical.Alpha)
    } else { 0.0F }
  }
  internal prop ScrollbarVisibilityX ScrollbarVisibility{
    get -> ScrollbarStyles.GetVisibilityX(this)
    set(v) -> ScrollbarStyles.SetVisibilityX(this, v)
  }
  internal prop ScrollbarVisibilityY ScrollbarVisibility{
    get -> ScrollbarStyles.GetVisibilityY(this)
    set(v) -> ScrollbarStyles.SetVisibilityY(this, v)
  }
  internal prop ScrollbarX Scrollbar?{
    get -> ScrollbarStyles.GetX(this)
    set(v) -> ScrollbarStyles.SetX(this, v)
  }
  internal prop ScrollbarY Scrollbar?{
    get -> ScrollbarStyles.GetY(this)
    set(v) -> ScrollbarStyles.SetY(this, v)
  }
  internal prop DragsWindow bool{ get; set }
  internal prop MaximizesWindow bool{ get; set }
  internal prop HitTestSelf bool{ get; set; }
  internal prop ShapePath VectorPath{
    get -> shapeState?.ShapePath ?? VectorPath.Empty
    set -> EnsureShapeState().ShapePath = value
  }
  internal prop ShapeFit ShapeFit{
    get -> shapeState?.ShapeFit ?? ShapeFit.Contain
    set -> EnsureShapeState().ShapeFit = value
  }
  internal prop ShapeFillRule FillRule{
    get -> shapeState?.ShapeFillRule ?? FillRule.NonZero
    set -> EnsureShapeState().ShapeFillRule = value
  }
  internal prop ShapeUseCurrentColor bool{
    get -> shapeState?.ShapeUseCurrentColor ?? false
    set -> EnsureShapeState().ShapeUseCurrentColor = value
  }
  internal prop ShapeFillColor Color{
    get -> shapeState?.ShapeFillColor ?? Color{}
    set {
      if shapeState == nil && value.A == 0.0F && value.R == 0.0F
        && value.G == 0.0F && value.B == 0.0F { return }
      EnsureShapeState().ShapeFillColor = value
    }
  }
  internal prop ShapeFillGradient Gradient?{
    get -> shapeState?.ShapeFillGradient
    set {
      if shapeState == nil && value == nil { return }
      EnsureShapeState().ShapeFillGradient = value
    }
  }
  internal prop ShapeStrokeWidth Length{
    get -> shapeState?.ShapeStrokeWidth ?? Length{}
    set {
      if shapeState == nil && value.Unit == LengthUnit.Unset { return }
      EnsureShapeState().ShapeStrokeWidth = value
    }
  }
  internal prop ShapeStrokeColor Color{
    get -> shapeState?.ShapeStrokeColor ?? Color{}
    set {
      if shapeState == nil && value.A == 0.0F && value.R == 0.0F
        && value.G == 0.0F && value.B == 0.0F { return }
      EnsureShapeState().ShapeStrokeColor = value
    }
  }
  internal prop ShapeStrokeCap StrokeCap{
    get -> shapeState?.ShapeStrokeCap ?? StrokeCap.Butt
    set -> EnsureShapeState().ShapeStrokeCap = value
  }
  internal prop ShapeStrokeJoin StrokeJoin{
    get -> shapeState?.ShapeStrokeJoin ?? StrokeJoin.Miter
    set -> EnsureShapeState().ShapeStrokeJoin = value
  }
  internal prop ShapeVectorEffect VectorEffect{
    get -> shapeState?.ShapeVectorEffect ?? VectorEffect.None
    set {
      EnsureShapeState().ShapeVectorEffect = value
      if value == VectorEffect.NonScalingStroke { HitContained = false }
    }
  }
  internal prop MiterLimit float64{
    get -> shapeState?.MiterLimit ?? 4.0
    set -> EnsureShapeState().MiterLimit = value
  }
  internal prop StrokeStart float64{
    get -> shapeState?.StrokeStart ?? 0.0
    set -> EnsureShapeState().StrokeStart = value
  }
  internal prop StrokeEnd float64{
    get -> shapeState?.StrokeEnd ?? 1.0
    set -> EnsureShapeState().StrokeEnd = value
  }
  internal prop ShapeCornerRadius float64{
    get -> shapeState?.ShapeCornerRadius ?? 0.0
    set -> EnsureShapeState().ShapeCornerRadius = value
  }
  internal prop Dashes DashPattern?{
    get -> shapeState?.Dashes
    set {
      if shapeState == nil && value == nil { return }
      EnsureShapeState().Dashes = value
    }
  }
  internal prop ShapeStrokeInset bool{
    get -> shapeState?.ShapeStrokeInset ?? true
    set -> EnsureShapeState().ShapeStrokeInset = value
  }
  internal prop ImageFit ImageFit {
    get -> ImageFit(int32((styleFlags >> 14) & uint16(3)))
    set -> styleFlags = uint16((int32(styleFlags) & ~(3 << 14)) | ((int32(value) & 3) << 14))
  }
  internal prop ImageSource ImageSourceProvider? { get -> ImageLayouts.Source(this) }
  internal prop ImageLease ImageSourceLease? { get -> ImageLayouts.Lease(this) }
  internal prop ImageSourceCompletion ImageSourceCompletion? {
    get -> ImageLayouts.SourceCompletion(this)
  }
  internal prop DecodedImage DecodedImage? { get; set; }
  internal prop ImageIntrinsicWidth float32{ get; set; }
  internal prop ImageIntrinsicHeight float32{ get; set; }
  internal prop Buffer string{
    get -> editingState?.Buffer ?? ""
    set {
      if Buffer == value { return }
      EnsureEditingState().Buffer = value
      BumpScenePaintVersion()
    }
  }
  internal prop Caret int32{
    get -> editingState?.Caret ?? 0
    set {
      if Caret == value { return }
      EnsureEditingState().Caret = value
      BumpScenePaintVersion()
    }
  }
  internal prop Anchor int32{
    get -> editingState?.Anchor ?? 0
    set {
      if Anchor == value { return }
      EnsureEditingState().Anchor = value
      BumpScenePaintVersion()
    }
  }
  internal prop CaretAffinity TextAffinity{
    get -> TextAffinity((nodeState >> 12) & int32(1))
    set {
      if CaretAffinity == value { return }
      nodeState = (nodeState & ~int32(4096)) | ((int32(value) & int32(1)) << 12)
      BumpScenePaintVersion()
    }
  }
  internal prop AnchorAffinity TextAffinity{
    get -> TextAffinity((nodeState >> 13) & int32(1))
    set {
      if AnchorAffinity == value { return }
      nodeState = (nodeState & ~int32(8192)) | ((int32(value) & int32(1)) << 13)
      BumpScenePaintVersion()
    }
  }
  internal prop EditScrollX float32{
    get -> editingState?.EditScrollX ?? 0.0F
    set {
      if EditScrollX == value { return }
      EnsureEditingState().EditScrollX = value
      BumpScenePaintVersion()
    }
  }
  internal prop BlinkT float64{
    get -> editingState?.BlinkT ?? 0.0
    set {
      let previous = BlinkT
      EnsureEditingState().BlinkT = value
      if (previous - Math.Floor(previous) < 0.5) != (value - Math.Floor(value) < 0.5) {
        BumpScenePaintVersion()
      }
    }
  }
  internal prop PreFocus string{
    get -> editingState?.PreFocus ?? ""
    set -> EnsureEditingState().PreFocus = value
  }
  internal prop Placeholder string{
    get -> editingState?.Placeholder ?? ""
    set -> EnsureEditingState().Placeholder = value
  }
  internal prop PlaceholderColor Color?{
    get -> editingState?.PlaceholderColor
    set {
      if editingState == nil && value == nil { return }
      EnsureEditingState().PlaceholderColor = value
    }
  }
  internal prop SelectionColor Color{
    get -> editingState?.SelectionColor ?? Color{}
    set -> EnsureEditingState().SelectionColor = value
  }
  internal prop OnChange Action[string]?{
    get -> editingState?.OnChange
    set {
      if editingState == nil && value == nil { return }
      EnsureEditingState().OnChange = value
    }
  }
  internal prop OnSubmit Action[string]?{
    get -> editingState?.OnSubmit
    set {
      if editingState == nil && value == nil { return }
      EnsureEditingState().OnSubmit = value
    }
  }
  internal init() {
    Children = List[Node]()
    Content = ""
    FontFamily = ""
    Language = ""
    FlexShrink = 1.0F
    Opacity = 1.0F
    Color = Color.FromNormalized(0.0F, 0.0F, 0.0F, 1.0F)
    FontSize = NodeLength{ Unit: LengthUnit.Px, Value: 16.0F }
    FontWeight = 400.0
    LetterSpacing = NodeLength{ Unit: LengthUnit.Px, Value: 0.0F }
    LineHeight = 1.2
    TextAlign = TextAlign.Start
    ImageFit = ImageFit.Contain
    BackgroundImageFit = ImageFit.Cover
    HitTestSelf = true
    transitionSelection = allTransitionSelection()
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
