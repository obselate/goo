package Goo

import System
import System.Collections.Generic
import System.Threading.Tasks

internal enum NodeKind {
  Container; Button; Text; Entry; Editor; Shape; Image;
}

internal data struct Rect {
  internal var X float32
  internal var Y float32
  internal var W float32
  internal var H float32

  internal func Contains(x float32, y float32) bool ->
    x >= X && y >= Y && x < X + W && y < Y + H
}

private struct NodePriv {
  internal var transitionMs float32
  internal var transitionDelayMs float32
  internal var rect Rect
  internal var parent Node?
  internal var focused bool
  internal var textTrimming uint8
  internal var ts NodeTextState?
  internal var sc NodeScrollState?
  internal var pt BlobInteractionData?
  internal var contain uint8
  internal var boxShadows []?BoxShadow
  internal var baseStyle StyleEntries?
  internal var hoverStyle StyleEntries?
  internal var focusStyle StyleEntries?
  internal var activeStyle StyleEntries?
  internal var disabledStyle StyleEntries?
}

internal class Node {
  shared {
    private let emptyNodeList IList[Node] = Array.Empty[Node]()
  }
  private var d NodePriv
  internal var nodeState int32 = int32(ContentFit.Cover) << 29
  private var lifecycleState uint16
  internal var styleFlags uint16 = uint16((int32(ContentFit.Contain) << 14) | (int32(TextAlign.Start) << 5))
  internal var layoutFlags uint32
  private var scenePaintVersion uint64
  private var mountGeneration uint64 = 1uL
  private var sceneId int32
  private var sceneToken uint64
  internal var en NodeEntryState?
  internal var ed NodeEditorState?
  internal var sh NodeShapeState?
  internal var po NodePortalState?
  internal var HasOverflowFade bool
  internal var SubtreeBounds Rect
  internal var SubtreeChildBlocks []?Rect
  internal var SubtreeHitBlocksValid bool
  internal var fontWeight float32 = 400.0F
  internal var lineHeight float32 = 1.2F

  internal var Kind NodeKind
  internal var DeclaredBlobKind BlobKind
  internal var Key string?
  internal var ClassName string?
  internal var DefaultStyle Style?
  internal var StyleResetsBase bool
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
    return childList ??= capacity > 0 ? List[Node](capacity) : List[Node]()
  }
  internal func AddChild(child Node) { EnsureChildren().Add(child) }
  internal func ClearChildren() { childList?.Clear() }
  internal func RemoveChildrenRange(index int32, count int32) { childList?.RemoveRange(index, count) }
  internal var zIndexValue int32
  internal var Content string = ""
  internal var IsPortal bool
  internal var PortalPlacementHidden bool
  internal var RareStyle NodeRareStyle?
  internal var AttachedHandle ElementHandle?
  internal var LayoutTraitValues object?
  internal var SlotLayoutTraitValues object?
  internal var RelativeLengths LengthNode?
  internal var LengthRevision int64
  internal var DiagnosticIdentity DiagnosticNodeIdentityValue?
  internal var ScrollActivityState ScrollNodeActivity?
  internal var ContainerFocusScopeState NodeContainerFocusScopeState?
  internal var RetainedLayoutTransition LayoutTransitionState?
  internal var RetainedLayoutState object?
  internal var InputCallbacksState InputCallbackSet?
  internal var AccessibilityDeclaration Accessibility?
  internal var AccessibilityAttachmentSource AttachmentSource?
  internal var AccessibilityNodeState RetainedAccessibilityNode?
  internal var RetainedBlob Blob?
  internal var HasDynamicDescendant bool
  internal var HasContextDependentSubtree bool
  internal var FocusScopeStack FocusScopeStack?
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
  internal var Color Color = defaultBlack()
  internal var LetterSpacing NodeLength = NodeLength{ Unit: LengthUnit.Px, Value: 0.0F }
  internal var FontFamily string = ""
  internal var Language string = ""
  internal var TextScaleFactor float32 = 1.0F
  internal var TextMaxLines int32

  private func setLayer(ref slot StyleEntries?, v StyleEntries?) {
    slot = v
    StyleDeclarationsDirty = true
  }
  private func syncLayer(ref slot StyleEntries?, v StyleEntries?) bool {
    if sameStyleEntries(slot, v) { return false }
    setLayer(&slot, v)
    return true
  }
  internal func SyncStateStyles(h StyleEntries?, a StyleEntries?, f StyleEntries?, dr StyleEntries?) bool {
    let c1 = syncLayer(&d.hoverStyle, h)
    let c2 = syncLayer(&d.activeStyle, a)
    let c3 = syncLayer(&d.focusStyle, f)
    let c4 = syncLayer(&d.disabledStyle, dr)
    return c1 || c2 || c3 || c4
  }
  internal prop BaseStyle StyleEntries? { get -> d.baseStyle set -> setLayer(&d.baseStyle, value) }
  internal prop HoverStyle StyleEntries? { get -> d.hoverStyle set -> setLayer(&d.hoverStyle, value) }
  internal prop FocusStyle StyleEntries? { get -> d.focusStyle set -> setLayer(&d.focusStyle, value) }
  internal prop ActiveStyle StyleEntries? { get -> d.activeStyle set -> setLayer(&d.activeStyle, value) }
  internal prop DisabledStyle StyleEntries? {
    get -> d.disabledStyle set -> setLayer(&d.disabledStyle, value) }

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
  internal var DragsWindow bool
  internal var MaximizesWindow bool
  internal var HitTestSelf bool = true
  internal var DecodedImage DecodedImage?
  internal var ImageIntrinsicWidth float32
  internal var ImageIntrinsicHeight float32

  private func hasNodeBit(m int32) bool -> (nodeState & m) != 0
  internal func SetNodeBit(mask int32, v bool) bool {
    let next = v ? nodeState | mask : nodeState & ~mask
    if next == nodeState { return false }
    nodeState = next
    return true
  }
  private func setNodeBit(m int32, v bool) { let _ = SetNodeBit(m, v) }
  private func getNodeField(s int32, m int32) int32 -> (nodeState >> s) & m
  internal func SetNodeField(shift int32, mask int32, v int32) bool {
    let next = (nodeState & ~(mask << shift)) | ((v & mask) << shift)
    if next == nodeState { return false }
    nodeState = next
    return true
  }
  private func setNodeField(s int32, m int32, v int32) { let _ = SetNodeField(s, m, v) }
  private func hasLifecycleBit(m uint16) bool -> (lifecycleState & m) != uint16(0)
  private func setLifecycleBit(m uint16, v bool) { lifecycleState = v ? lifecycleState | m : lifecycleState & ~m }
  private func getLayoutField(s int32, m uint32) int32 -> int32((layoutFlags >> s) & m)
  internal func SetLayoutField(shift int32, mask uint32, v int32) bool {
    let next = (layoutFlags & ~(mask << shift)) | ((uint32(v) & mask) << shift)
    if next == layoutFlags { return false }
    layoutFlags = next
    return true
  }
  private func setLayoutField(s int32, m uint32, v int32) { let _ = SetLayoutField(s, m, v) }
  private func lBit(m uint32) bool -> (layoutFlags & m) != 0u
  private func sLBit(m uint32, v bool) { layoutFlags = v ? layoutFlags | m : layoutFlags & ~m }
  private func getStyleField(s int32, m int32) int32 -> (int32(styleFlags) >> s) & m
  internal func SetStyleField(shift int32, mask int32, v int32) bool {
    let next = uint16((int32(styleFlags) & ~(mask << shift)) | ((v & mask) << shift))
    if next == styleFlags { return false }
    styleFlags = next
    return true
  }
  private func setStyleField(s int32, m int32, v int32) { let _ = SetStyleField(s, m, v) }
  private func setSolverState(value object?, mode LayoutSolverMode) {
    if let state = value {
      RetainedLayoutState = state
      SolverMode = mode
    } else if SolverMode == mode {
      RetainedLayoutState = nil
      SolverMode = LayoutSolverMode.Flex
    }
  }
  private func setUncullable(m int32, v bool, hit bool = false) {
    setNodeBit(m, v)
    if v {
      if let p = Parent && hit { p.HitContained = false }
      PaintContained = false
      SubtreeCullable = false
    }
  }
  private func bump[T](ref slot T, v T) {
    slot = v
    BumpScenePaintVersion()
  }

  private func ensureTextState() NodeTextState -> d.ts ??= NodeTextState()
  private func ensureScrollState() NodeScrollState -> d.sc ??= NodeScrollState()
  internal func ensureEntryState() NodeEntryState -> en ??= NodeEntryState()
  internal func ensureEditorState() NodeEditorState -> ed ??= NodeEditorState()
  internal func ensureShapeState() NodeShapeState -> sh ??= NodeShapeState()
  internal func ensurePortalState() NodePortalState -> po ??= NodePortalState()
  private func optionalTextState(any bool) NodeTextState? -> d.ts != nil || any ? ensureTextState() : nil
  private func optionalScrollState(any bool) NodeScrollState? -> d.sc != nil || any ? ensureScrollState() : nil
  private func optionalEntryState(any bool) NodeEntryState? -> en != nil || any ? ensureEntryState() : nil
  private func optionalEditorState(any bool) NodeEditorState? -> ed != nil || any ? ensureEditorState() : nil
  private func optionalShapeState(any bool) NodeShapeState? -> sh != nil || any ? ensureShapeState() : nil
  private func optionalInteractionData(any bool) BlobInteractionData? -> d.pt != nil || any ? (d.pt ??= BlobInteractionData()) : nil
  private func optionalPortalState(any bool) NodePortalState? -> po != nil || any ? ensurePortalState() : nil

  private func clearUp(bit uint8) {
    var cur = Parent
    while let n = cur && (n.d.contain & bit) != 0 {
      n.d.contain = n.d.contain & ~bit
      if bit == 4 { n.SubtreeHitBlocksValid = false }
      cur = n.Parent
    }
  }
  private func setContain(bit uint8, v bool) {
    d.contain = v ? d.contain | bit : d.contain & ~bit
    if !v {
      if bit == 4 { SubtreeHitBlocksValid = false }
      clearUp(bit)
    }
  }
  internal prop HitContained bool { get -> (d.contain & 1) != 0 set -> setContain(1, value) }
  internal prop PaintContained bool { get -> (d.contain & 2) != 0 set -> setContain(2, value) }
  internal prop SubtreeCullable bool { get -> (d.contain & 4) != 0 set -> setContain(4, value) }

  internal prop ScenePaintVersion uint64 { get -> scenePaintVersion }
  internal prop MountGeneration uint64 { get -> mountGeneration }

  internal func EnsureSceneIdentity(out token uint64) int32 {
    if sceneId <= 0 { NodeSceneIds.Acquire(out sceneId, out sceneToken) }
    token = sceneToken
    return sceneId
  }
  internal func PeekSceneIdentity(out token uint64) int32 {
    token = sceneToken
    return sceneId
  }
  internal func ReleaseSceneIdentity() {
    if sceneId > 0 {
      let id = sceneId
      sceneId = 0
      sceneToken = 0uL
      NodeSceneIds.Release(id)
    }
  }

  internal func TryBeginRebind() bool {
    if !Retired { throw InvalidOperationException("Node storage must be retired before rebinding") }
    if mountGeneration == uint64.MaxValue { return false }
    MarkSceneDirty()
    mountGeneration++
    if sceneId > 0 { sceneToken = NodeSceneIds.Bump(sceneId) }
    lifecycleState = lifecycleState & ~uint16(4)
    return true
  }

  internal func ResetForReuse() {
    if !Retired { throw InvalidOperationException("Node storage must be retired before reset") }
    ReleaseSceneIdentity()
    d = NodePriv{}
    en = nil
    ed = nil
    sh = nil
    po = nil
    HasOverflowFade = false
    IsPortal = false
    PortalPlacementHidden = false
    DragsWindow = false
    MaximizesWindow = false
    AttachedHandle = nil
    LayoutTraitValues = nil
    SlotLayoutTraitValues = nil
    ContainerFocusScopeState = nil
    InputCallbacksState = nil
    AccessibilityNodeState = nil
    if HasAccessibilityDeclaration || AccessibilityAttachmentSource != nil {
      AccessibilityMetadata.Remove(this)
    }
    RetainedBlob = nil
    HasDynamicDescendant = false
    HasContextDependentSubtree = false
    zIndexValue = 0
    FocusScopeStack = nil
    nodeState = int32(ContentFit.Cover) << 29
    layoutFlags = 0u
    styleFlags = uint16((int32(ContentFit.Contain) << 14) | (int32(TextAlign.Start) << 5))
    lifecycleState = lifecycleState & uint16(4 | 8192 | 16384 | 32768)
    RetainedLayoutState = nil
    SubtreeBounds = Rect{}
    SubtreeChildBlocks = nil
    SubtreeHitBlocksValid = false
    Key = nil
    DeclaredBlobKind = BlobKind.Other
    ClassName = nil
    DefaultStyle = nil
    StyleResetsBase = false
    HasThemeScope = false
    DeclaredTheme = nil
    ThemeTransition = nil
    InlineInteraction = nil
    PortalScrimColor = nil
    StyleThemeCut = false
    PendingThemeDriver = nil
    HasExplicitHitTestSelf = false
    InlineHitTestSelf = true
    HitTestSelf = true
    Context = nil
    ContextVersion = 0uL
    ScrollTopologyVersion = 0L
    CallbackOwner = nil
    Content = ""
    LogicalLayout = LayoutResult{}
    RareStyle = nil
    FlexMeasures.Clear()
    StyleDeclarationsDirty = true
    ResolvedPseudoState = 0
    TransitionSelection = allTransitionSelection()
    Hovered = false
    FocusVisible = false
    Pressed = false
    KeyboardPressed = false
    PointerPressCount = 0
    LocalMask = StyleMask{}
    AppliedMask = StyleMask{}
    StylePendingInheritedMask = StyleMask{}
    Transitions = nil
    PaintBindings = nil
    PaintBindingResolver = nil
    Fiber = nil
    StyleQueuedPass = 0
    StyleResolvedPass = 0
    StylePendingSelf = false
    StylePendingInitial = false
    TransitionQueued = false
    TextScaleFactor = 1.0F
    DecodedImage = nil
    ImageIntrinsicWidth = 0.0F
    ImageIntrinsicHeight = 0.0F
    ApplyAllDefaults(this)
    BumpScenePaintVersion()
  }

  internal func BumpScenePaintVersion() {
    scenePaintVersion = scenePaintVersion == uint64.MaxValue ? 1uL : scenePaintVersion + 1uL
    MarkSceneDirty()
  }

  internal prop SceneSubtreeDirty bool { get -> hasLifecycleBit(uint16(16384)) set -> setLifecycleBit(uint16(16384), value) }
  internal prop SceneContentDirty bool { get -> hasLifecycleBit(uint16(8192)) set -> setLifecycleBit(uint16(8192), value) }
  internal prop SceneResourcesDirty bool { get -> hasLifecycleBit(uint16(32768)) set -> setLifecycleBit(uint16(32768), value) }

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
      let p = node.Parent
      markContent = p != nil && !p.SceneContentDirty && p.Kind == NodeKind.Editor
      current = p
    }
  }

  internal func MarkSceneChromeDirty() { MarkSceneDirty(false) }

  internal prop PortalAnchor ElementHandle? {
    get -> po?.Anchor set { if let x = optionalPortalState(value != nil) { x.Anchor = value } } }
  internal prop PortalPlacement PortalPlacement {
    get -> po?.Placement ?? PortalPlacement.BottomStart set -> ensurePortalState().Placement = value }
  internal prop PortalBounds PortalPlacementBounds? {
    get -> po?.Bounds set { if let x = optionalPortalState(value != nil) { x.Bounds = value } } }
  internal prop PortalAnchorBounds Rect {
    get -> po?.AnchorBounds ?? Rect{} set -> ensurePortalState().AnchorBounds = value }
  internal prop PortalAnchorResolved bool {
    get -> po?.Resolved ?? false set -> ensurePortalState().Resolved = value }

  internal prop PortalAnchorClipped bool { get -> hasLifecycleBit(uint16(2048)) set -> setLifecycleBit(uint16(2048), value) }
  internal prop HasRelativeLengths bool { get -> hasLifecycleBit(uint16(4096)) set -> setLifecycleBit(uint16(4096), value) }
  internal prop HasLayoutTraits bool { get -> lBit(1u << 22) set -> sLBit(1u << 22, value) }
  internal prop HasAutoFocusSubtree bool { get -> lBit(1u << 28) set -> sLBit(1u << 28, value) }
  internal func MarkAutoFocusSubtree() {
    var cur Node? = this
    while let node = cur && !node.HasAutoFocusSubtree {
      node.HasAutoFocusSubtree = true
      cur = node.Parent
    }
  }
  internal prop SolverMode LayoutSolverMode { get -> LayoutSolverMode(getLayoutField(23, 3u)) set -> setLayoutField(23, 3u, int32(value)) }
  internal prop HasFlexShrink bool { get -> lBit(1u << 26) }
  internal prop SvgAlphabeticBaseline bool { get -> lBit(1u << 25) set -> sLBit(1u << 25, value) }
  internal prop HasVectorState bool { get -> lBit(1u << 30) set -> sLBit(1u << 30, value) }
  internal prop SvgTextLayout bool { get -> lBit(1u << 31) set -> sLBit(1u << 31, value) }
  internal prop HasCustomLayout bool { get -> SolverMode == LayoutSolverMode.Custom }
  internal prop RetainedVirtualState VirtualNodeState? {
    get -> SolverMode == LayoutSolverMode.Virtual ? RetainedLayoutState as VirtualNodeState : nil
    set -> setSolverState(value, LayoutSolverMode.Virtual) }
  internal prop RetainedCustomLayout CustomLayoutState? {
    get -> SolverMode == LayoutSolverMode.Custom ? RetainedLayoutState as CustomLayoutState : nil
    set -> setSolverState(value, LayoutSolverMode.Custom) }
  internal prop RetainedSizedState SizedNodeState? {
    get -> SolverMode == LayoutSolverMode.Sized ? RetainedLayoutState as SizedNodeState : nil
    set -> setSolverState(value, LayoutSolverMode.Sized) }

  internal prop Parent Node? {
    get -> d.parent
    set {
      if d.parent == value { return }
      if let old = d.parent {
        old.SubtreeCullable = false
        old.MarkSceneDirty()
        if !Retired { FlexLayoutEngine.Invalidate(old) }
      }
      d.parent = value
      SubtreeCullable = false
      if let next = value { next.SubtreeCullable = false }
      if HasAutoFocusSubtree { value?.MarkAutoFocusSubtree() }
      FlexMeasures.MeasureEpoch = 0uL
      FlexLayoutEngine.Invalidate(this)
      MarkSceneDirty()
      value?.MarkSceneDirty()
    }
  }

  internal prop Rect Rect {
    get -> d.rect
    set {
      if BitConverter.SingleToInt32Bits(d.rect.X) == BitConverter.SingleToInt32Bits(value.X)
        && BitConverter.SingleToInt32Bits(d.rect.Y) == BitConverter.SingleToInt32Bits(value.Y)
        && BitConverter.SingleToInt32Bits(d.rect.W) == BitConverter.SingleToInt32Bits(value.W)
        && BitConverter.SingleToInt32Bits(d.rect.H) == BitConverter.SingleToInt32Bits(value.H) { return }
      d.rect = value
      SubtreeCullable = false
      BumpScenePaintVersion()
    }
  }

  internal prop FlexDirection FlexDirection { get -> FlexDirection(getLayoutField(0, 3u)) }
  internal prop FlexWrap FlexWrap { get -> FlexWrap(getLayoutField(2, 3u)) }
  internal prop JustifyContent JustifyContent { get -> JustifyContent(getLayoutField(4, 7u)) }
  internal prop AlignItems AlignItems { get -> AlignItems(getLayoutField(7, 7u)) set -> setLayoutField(7, 7u, int32(value)) }
  internal prop AlignSelf AlignSelf { get -> AlignSelf(getLayoutField(10, 7u)) }
  internal prop AlignContent AlignContent { get -> AlignContent(getLayoutField(13, 7u)) }
  internal prop Position PositionType { get -> PositionType(getLayoutField(16, 3u)) set -> setLayoutField(16, 3u, int32(value)) }
  internal prop OverflowX Overflow { get -> Overflow(getLayoutField(18, 3u)) set -> setLayoutField(18, 3u, int32(value)) }
  internal prop OverflowY Overflow { get -> Overflow(getLayoutField(20, 3u)) set -> setLayoutField(20, 3u, int32(value)) }
  internal prop Display Display { get -> hasNodeBit(1) ? Display.None : Display.Flex
    set -> setNodeBit(1, value == Display.None) }
  internal prop Visibility Visibility { get -> hasNodeBit(2) ? Visibility.Hidden : Visibility.Visible
    set -> setNodeBit(2, value == Visibility.Hidden) }
  internal prop Direction Direction { get -> Direction(getNodeField(10, 3)) set -> setNodeField(10, 3, int32(value)) }
  internal prop PaintInputState int32 { get -> nodeState & 3 }
  internal prop PaintInputHidden bool {
    get -> (nodeState & 3) != 0 || PortalPlacementHidden || PortalAnchorClipped }

  internal prop OutlineWidth Length { get -> Outlining.GetWidth(this) set -> Outlining.SetWidth(this, value) }
  internal prop OutlineColor Color { get -> Outlining.GetColor(this) set -> Outlining.SetColor(this, value) }
  internal prop OutlineOffset Length { get -> Outlining.GetOffset(this) }
  internal prop BoxShadows []?BoxShadow {
    get -> d.boxShadows
    set {
      d.boxShadows = value
      if value != nil { PaintContained = false }
      SubtreeCullable = false
    }
  }
  internal prop TextShadows []?BoxShadow {
    get -> TextShadowing.Get(this) set -> TextShadowing.Set(this, value) }
  internal prop FontWeight float64 { get -> float64(fontWeight) set -> fontWeight = float32(value) }
  internal prop LineHeight float64 { get -> float64(lineHeight) set -> lineHeight = float32(value) }
  internal prop BorderCornerMask uint8 { get -> uint8(getStyleField(0, 15)) set -> setStyleField(0, 15, int32(value)) }
  internal prop FontStyle FontStyle { get -> FontStyle(getStyleField(4, 1)) set -> setStyleField(4, 1, int32(value)) }
  internal prop TextAlign TextAlign { get -> TextAlign(getStyleField(5, 7)) set -> setStyleField(5, 7, int32(value)) }
  internal prop BorderStyle BorderStyle { get -> BorderStyle(getStyleField(8, 3)) }
  internal prop BlendMode BlendMode { get -> BlendMode(getStyleField(10, 15)) set -> setStyleField(10, 15, int32(value)) }
  internal prop ImageFit ContentFit { get -> ContentFit(getStyleField(14, 3)) set -> setStyleField(14, 3, int32(value)) }
  internal prop TextDecoration TextDecoration {
    get -> TextDecoration(getNodeField(2, 3)) set -> setNodeField(2, 3, int32(value)) }
  internal prop TextTransform TextTransform {
    get -> TextTransform(getNodeField(6, 3)) set -> setNodeField(6, 3, int32(value)) }
  internal prop HasTransformState bool { get -> hasNodeBit(16) set -> setNodeBit(16, value) }
  internal prop HasVisualTransform bool { get -> hasNodeBit(32) set -> setUncullable(32, value, true) }
  internal prop HasTextShadowState bool { get -> hasNodeBit(256) set -> setUncullable(256, value) }
  internal prop HasTextStrokeState bool { get -> hasNodeBit(512) set -> setUncullable(512, value) }
  internal prop HasOutlineState bool { get -> hasNodeBit(1 << 23) set -> setUncullable(1 << 23, value) }
  internal prop TextStrokeWidth Length {
    get -> TextStroking.GetWidth(this) set -> TextStroking.SetWidth(this, value) }
  internal prop TextStrokeColor Color {
    get -> TextStroking.GetColor(this) set -> TextStroking.SetColor(this, value) }

  internal prop TextLayout TextLayout? {
    get -> d.ts?.Layout set { if let x = optionalTextState(value != nil) { x.Layout = value } } }
  internal prop PriorTextLayout TextLayout? {
    get -> d.ts?.Prior set { if let x = optionalTextState(value != nil) { x.Prior = value } } }
  internal prop TextLayoutCache List[TextLayout]? {
    get -> d.ts?.Cache set { if let x = optionalTextState(value != nil) { x.Cache = value } } }
  internal prop TextAnalysis TextAnalysis? {
    get -> d.ts?.Analysis set { if let x = optionalTextState(value != nil) { x.Analysis = value } } }
  internal prop PassiveTextPresentation PassiveTextPresentation? {
    get -> d.ts?.Passive set { if let x = optionalTextState(value != nil) { x.Passive = value } } }
  internal prop Selectable bool {
    get -> d.ts?.Selectable ?? false set { if let x = optionalTextState(value) { x.Selectable = value } } }
  internal prop TextLinks []?TextLinkSpan {
    get -> d.ts?.Links set { if let x = optionalTextState(value != nil) { x.Links = value } } }
  internal prop FocusedTextLink int32 {
    get -> d.ts?.FocusLink ?? -1 set { if let x = optionalTextState(value != -1) { x.FocusLink = value } } }

  internal prop EntryShape EntryShapeState? {
    get -> en?.Shape set { if let x = optionalEntryState(value != nil) { x.Shape = value } } }
  internal prop EntryHistory EntryUndoHistory? {
    get -> en?.History set { if let x = optionalEntryState(value != nil) { x.History = value } } }
  internal prop EditorBinding TextEditorBinding? {
    get -> ed?.Binding set { if let x = optionalEditorState(value != nil) { x.Binding = value } } }
  internal prop EditorController TextEditorController? { get -> EditorBinding?.Controller }
  internal prop EditorState TextEditorRenderState? { get -> EditorBinding?.RenderState }
  internal prop EditorReadOnly bool { get -> ed?.ReadOnly ?? false set -> ensureEditorState().ReadOnly = value }
  internal prop EditorAcceptsTab bool { get -> ed?.AcceptsTab ?? true set -> ensureEditorState().AcceptsTab = value }
  internal prop InputOptions TextInputOptions? {
    get -> ed?.InputOpts ?? en?.InputOpts
    set {
      if Kind == NodeKind.Editor { if let x = optionalEditorState(value != nil) { x.InputOpts = value } }
      else { if let x = optionalEntryState(value != nil) { x.InputOpts = value } }
    }
  }
  internal prop CaretColor Color? {
    get -> if let x = ed, let c = x.CaretColor { c } else if let x = en { x.CaretColor } else { nil }
    set {
      if Kind == NodeKind.Editor { if let x = optionalEditorState(value != nil) { x.CaretColor = value } }
      else { if let x = optionalEntryState(value != nil) { x.CaretColor = value } }
    }
  }
  internal prop EntryCaretColor Color { get -> if let x = en, let c = x.CaretColor { c } else { Color } }
  internal prop EditorCaretColor Color { get -> if let x = ed, let c = x.CaretColor { c } else { Color.White } }
  internal prop EditorCurrentLineColor Color { get -> if let x = ed { x.CurrLine } else { Color{} } }
  internal prop EditorShowLineNumbers bool {
    get -> if let x = ed { x.LineNums } else { false } set -> ensureEditorState().LineNums = value }
  internal prop EditorLineNumberColor Color {
    get -> if let x = ed { x.LineNumColor } else { Color(uint8(128), uint8(128), uint8(128)) } }
  internal prop EditorOverscanLines int32 {
    get -> if let x = ed { x.Overscan } else { 0 } set -> ensureEditorState().Overscan = value }
  internal prop EditorSlotKey string { get -> if let x = ed { x.SlotKey } else { "" } }
  internal prop EditorSlotBlock bool {
    get -> if let x = ed { x.SlotBlock } else { false } set -> ensureEditorState().SlotBlock = value }

  internal prop TransitionMs float64 {
    get -> float64(d.transitionMs) set -> d.transitionMs = float32(value) }
  internal prop TransitionDelayMs float64 {
    get -> float64(d.transitionDelayMs) set -> d.transitionDelayMs = float32(value) }
  internal prop TransitionEasing Easing {
    get -> Easing(getNodeField(26, 3))
    set {
      let ord = int32(value)
      if ord < 0 || ord > 3 { throw ArgumentOutOfRangeException("TransitionEasing") }
      setNodeField(26, 3, ord)
    }
  }

  internal prop Focusable bool { get -> hasNodeBit(1 << 14) set -> setNodeBit(1 << 14, value) }
  internal prop Disabled bool { get -> hasNodeBit(1 << 15) set -> setNodeBit(1 << 15, value) }
  internal prop Cursor Cursor { get -> Cursor(getNodeField(16, 31)) set -> setNodeField(16, 31, int32(value)) }
  internal prop TextWrap TextWrap {
    get -> hasNodeBit(1 << 21) ? TextWrap.NoWrap : TextWrap.Wrap set -> setNodeBit(1 << 21, value == TextWrap.NoWrap) }
  internal prop TextTrimming TextTrimming {
    get -> TextTrimming(int32(d.textTrimming)) set -> d.textTrimming = uint8(int32(value)) }
  internal func SetTextTrimming(value TextTrimming) bool {
    let next = uint8(int32(value))
    if d.textTrimming == next { return false }
    d.textTrimming = next
    return true
  }
  internal prop StackingChildren bool { get -> hasNodeBit(1 << 24) set -> setNodeBit(1 << 24, value) }
  internal prop HasZIndex bool { get -> hasNodeBit(1 << 25) set -> setNodeBit(1 << 25, value) }
  internal prop HasBackgroundImageState bool { get -> hasNodeBit(1 << 28) set -> setNodeBit(1 << 28, value) }
  internal prop BackgroundImageFit ContentFit { get -> ContentFit(getNodeField(29, 3)) }
  internal prop HasClipPath bool { get -> hasNodeBit(1 << 31) set -> setNodeBit(1 << 31, value) }
  internal prop ClipPathFillRule FillRule { get -> ClipPaths.FillRule(this) }
  internal prop ZIndex int32 { get -> Stacking.GetZIndex(this) set -> Stacking.SetZIndex(this, value) }
  internal prop Shader Shader? { get -> ShaderEffectStyles.Get(this) }

  internal prop Focused bool {
    get -> d.focused set { if d.focused != value { bump(&d.focused, value) } } }
  internal prop Retired bool {
    get -> hasLifecycleBit(uint16(4))
    set {
      if Retired == value { return }
      MarkSceneDirty()
      setLifecycleBit(uint16(4), value)
    }
  }
  internal prop HasSparseInputState bool { get -> hasLifecycleBit(uint16(1)) set -> setLifecycleBit(uint16(1), value) }
  internal prop AutoFocus bool {
    get -> hasLifecycleBit(uint16(2))
    set {
      setLifecycleBit(uint16(2), value)
      if value { MarkAutoFocusSubtree() }
    }
  }
  internal prop HasGpuSurfaceState bool { get -> lBit(1u << 29) set -> sLBit(1u << 29, value) }
  internal prop HasElementHandle bool { get -> hasLifecycleBit(uint16(8)) set -> setLifecycleBit(uint16(8), value) }
  internal prop HasAccessibilityDeclaration bool { get -> hasLifecycleBit(uint16(16)) set -> setLifecycleBit(uint16(16), value) }
  internal prop HasAccessibilityNodeState bool { get -> hasLifecycleBit(uint16(32)) set -> setLifecycleBit(uint16(32), value) }
  internal prop HasDirectImageSourceState bool { get -> hasLifecycleBit(uint16(64)) set -> setLifecycleBit(uint16(64), value) }
  internal prop Password bool { get -> hasLifecycleBit(uint16(128)) set -> setLifecycleBit(uint16(128), value) }
  internal prop TabStop bool { get -> !hasLifecycleBit(uint16(256)) set -> setLifecycleBit(uint16(256), !value) }
  internal prop HasFocusScopes bool { get -> hasLifecycleBit(uint16(512)) set -> setLifecycleBit(uint16(512), value) }
  internal prop FocusScopeBoundary bool { get -> hasLifecycleBit(uint16(1024)) set -> setLifecycleBit(uint16(1024), value) }

  internal func SyncPointerCallbacks(b Element) bool {
    let next = if let i = b.Interaction && i.PointerMask != 0 { i } else { nil }
    let prevM = if let p = d.pt { p.PointerMask } else { 0 }
    let nextM = if let n = next { n.PointerMask } else { 0 }
    d.pt = next
    return prevM != nextM
  }

  internal prop OnClick Action? {
    get -> d.pt?.OnClick set { if let x = optionalInteractionData(value != nil) { x.OnClick = value } } }
  internal prop OnClickAsync Func[Task]? {
    get -> d.pt?.OnClickAsync set { if let x = optionalInteractionData(value != nil) { x.OnClickAsync = value } } }
  internal prop HasClickHandler bool { get -> d.pt?.OnClick != nil || d.pt?.OnClickAsync != nil }
  internal prop OnPointerDown Action[PointerEvent]? { get -> d.pt?.OnPointerDown }
  internal prop OnPointerMove Action[PointerEvent]? { get -> d.pt?.OnPointerMove }
  internal prop OnPointerUp Action[PointerEvent]? { get -> d.pt?.OnPointerUp }
  internal prop OnPointerCancel Action[PointerEvent]? { get -> d.pt?.OnPointerCancel }
  internal prop OnPointerDrag Action[PointerDragEvent]? { get -> d.pt?.OnPointerDrag }
  internal prop PointerDragThreshold float64 { get -> d.pt?.PointerDragThreshold ?? 0.0 }
  internal prop PointerDragAxis LayoutAxis? { get -> d.pt?.PointerDragAxis }
  internal prop OnWheel Action[WheelEvent]? { get -> d.pt?.OnWheel }

  private func setScroll(ref slot float32, v float32) {
    if slot == v { return }
    slot = v
    if v != 0.0F && (OverflowX == Overflow.Visible || OverflowY == Overflow.Visible) {
      PaintContained = false
      SubtreeCullable = false
    }
    MarkSceneChromeDirty()
  }
  internal prop ScrollX float32 {
    get -> if let x = d.sc { x.X } else { 0.0F } set { if ScrollX != value { setScroll(&ensureScrollState().X, value) } } }
  internal prop ScrollY float32 {
    get -> if let x = d.sc { x.Y } else { 0.0F } set { if ScrollY != value { setScroll(&ensureScrollState().Y, value) } } }
  internal prop PlacedScrollX float32 {
    get -> if let x = d.sc { x.PX } else { 0.0F } set { if let x = optionalScrollState(value != 0.0F) { x.PX = value } } }
  internal prop PlacedScrollY float32 {
    get -> if let x = d.sc { x.PY } else { 0.0F } set { if let x = optionalScrollState(value != 0.0F) { x.PY = value } } }
  internal prop ScrollTargetX float32 {
    get -> if let x = d.sc { x.TX } else { 0.0F } set { if let x = optionalScrollState(value != 0.0F) { x.TX = value } } }
  internal prop ScrollTargetY float32 {
    get -> if let x = d.sc { x.TY } else { 0.0F } set { if let x = optionalScrollState(value != 0.0F) { x.TY = value } } }
  internal prop ContentW float32 {
    get -> if let x = d.sc { x.W } else { 0.0F } set { if let x = optionalScrollState(value != 0.0F) { x.W = value } } }
  internal prop ContentH float32 {
    get -> if let x = d.sc { x.H } else { 0.0F } set { if let x = optionalScrollState(value != 0.0F) { x.H = value } } }
  internal prop ScrollBarAlpha float32 {
    get -> if let s = ScrollActivityStates.TryGet(this) {
      MathF.Max(s.Horizontal.Alpha, s.Vertical.Alpha)
    } else { 0.0F } }
  internal prop ScrollbarX Scrollbar? {
    get -> ScrollbarStyles.GetX(this) set(v) -> ScrollbarStyles.SetX(this, v) }
  internal prop ScrollbarY Scrollbar? {
    get -> ScrollbarStyles.GetY(this) set(v) -> ScrollbarStyles.SetY(this, v) }

  private func currentColorAlpha(alpha float32) Color ->
    alpha >= 1.0F ? Color : Color.FromNormalized(Color.R01, Color.G01, Color.B01, Color.A01 * alpha)

  internal prop ShapePath VectorPath {
    get -> if let x = sh { x.Path } else { VectorPath.Empty } set -> ensureShapeState().Path = value }
  internal prop ShapeFit ContentFit {
    get -> if let x = sh { x.Fit } else { ContentFit.Contain } set -> ensureShapeState().Fit = value }
  internal prop ShapeFillRule FillRule {
    get -> if let x = sh { x.FillRule } else { FillRule.NonZero } set -> ensureShapeState().FillRule = value }
  internal prop ShapeFillIsCurrentColor bool {
    get -> if let x = sh { x.FillCurr } else { false } set -> ensureShapeState().FillCurr = value }
  internal prop ShapeFillCurrentColorAlpha float32 {
    get -> if let x = sh { x.FillAlpha } else { 1.0F } set -> ensureShapeState().FillAlpha = value }
  internal prop ShapeFillColor Color { get -> if let x = sh { x.FillColor } else { Color{} } }
  internal prop ShapeFillGradient Gradient? {
    get -> sh?.FillGrad set { if let x = optionalShapeState(value != nil) { x.FillGrad = value } } }
  internal prop ShapeStrokeWidth Length {
    get -> if let x = sh { x.StrokeW } else { Length{} }
    set { if let x = optionalShapeState(value.Unit != LengthUnit.Unset) { x.StrokeW = value } } }
  internal prop ShapeStrokeUseCurrentColor bool {
    get -> if let x = sh { x.StrokeCurr } else { false } set -> ensureShapeState().StrokeCurr = value }
  internal prop ShapeStrokeCurrentColorAlpha float32 {
    get -> if let x = sh { x.StrokeAlpha } else { 1.0F } set -> ensureShapeState().StrokeAlpha = value }
  internal prop ShapeStrokeColor Color {
    get -> if let x = sh { x.StrokeColor } else { Color{} }
    set { if let x = optionalShapeState(!value.ContentEquals(Color{})) { x.StrokeColor = value } } }
  internal prop ShapePainterDraw Action[Painter, LayoutSize]? {
    get -> sh?.Draw set { if let x = optionalShapeState(value != nil) { x.Draw = value } } }
  internal prop ShapePainter Painter? {
    get -> sh?.Painter set { if let x = optionalShapeState(value != nil) { x.Painter = value } } }
  internal prop LastShapeBlob Shape? {
    get -> sh?.LastShapeBlob set { if let x = optionalShapeState(value != nil) { x.LastShapeBlob = value } } }
  internal func EffectiveShapeFillColor() Color ->
    ShapeFillIsCurrentColor ? currentColorAlpha(ShapeFillCurrentColorAlpha) : ShapeFillColor
  internal func EffectiveShapeStrokeColor() Color ->
    ShapeStrokeUseCurrentColor ? currentColorAlpha(ShapeStrokeCurrentColorAlpha) : ShapeStrokeColor
  internal prop ShapeStrokeCap StrokeCap {
    get -> if let x = sh { x.Cap } else { StrokeCap.Butt } set -> ensureShapeState().Cap = value }
  internal prop ShapeStrokeJoin StrokeJoin {
    get -> if let x = sh { x.Join } else { StrokeJoin.Miter } set -> ensureShapeState().Join = value }
  internal prop ShapeVectorEffect VectorEffect {
    get -> if let x = sh { x.VecEff } else { VectorEffect.None }
    set {
      ensureShapeState().VecEff = value
      if value == VectorEffect.NonScalingStroke { HitContained = false }
    }
  }
  internal prop MiterLimit float64 {
    get -> if let x = sh { x.Miter } else { 4.0 } set -> ensureShapeState().Miter = value }
  internal prop StrokeStart float64 {
    get -> if let x = sh { x.Start } else { 0.0 } set -> ensureShapeState().Start = value }
  internal prop StrokeEnd float64 {
    get -> if let x = sh { x.End } else { 1.0 } set -> ensureShapeState().End = value }
  internal prop ShapeCornerRadius float64 { get -> if let x = sh { x.Radius } else { 0.0 } }
  internal prop Dashes DashPattern? {
    get -> sh?.Dashes set { if let x = optionalShapeState(value != nil) { x.Dashes = value } } }
  internal prop ShapeStrokeInset bool {
    get -> if let x = sh { x.Inset } else { true } set -> ensureShapeState().Inset = value }

  internal prop ImageSource ImageSource? { get -> ImageLayouts.Source(this) }
  internal prop ImageLease ImageSourceLease? { get -> ImageLayouts.Lease(this) }

  internal prop Buffer string {
    get -> en?.Buffer ?? "" set { if Buffer != value { bump(&ensureEntryState().Buffer, value) } } }
  internal prop Caret int32 {
    get -> en?.Caret ?? 0 set { if Caret != value { bump(&ensureEntryState().Caret, value) } } }
  internal prop Anchor int32 {
    get -> en?.Anchor ?? 0 set { if Anchor != value { bump(&ensureEntryState().Anchor, value) } } }
  internal prop CaretAffinity TextAffinity {
    get -> TextAffinity(getNodeField(12, 1))
    set { if SetNodeField(12, 1, int32(value)) { BumpScenePaintVersion() } } }
  internal prop AnchorAffinity TextAffinity {
    get -> TextAffinity(getNodeField(13, 1))
    set { if SetNodeField(13, 1, int32(value)) { BumpScenePaintVersion() } } }
  internal prop EditScrollX float32 {
    get -> en?.ScrollX ?? 0.0F set { if EditScrollX != value { bump(&ensureEntryState().ScrollX, value) } } }
  internal prop BlinkT float64 {
    get -> Kind == NodeKind.Editor ? (ed?.BlinkT ?? 0.0) : (en?.BlinkT ?? 0.0)
    set {
      let prev = BlinkT
      if Kind == NodeKind.Editor { ensureEditorState().BlinkT = value } else { ensureEntryState().BlinkT = value }
      if (prev - Math.Floor(prev) < 0.5) != (value - Math.Floor(value) < 0.5) { BumpScenePaintVersion() }
    }
  }
  internal prop PreFocus string { get -> en?.PreFocus ?? "" set -> ensureEntryState().PreFocus = value }
  internal prop Placeholder string { get -> en?.Placeholder ?? "" set -> ensureEntryState().Placeholder = value }
  internal prop PlaceholderColor Color? { get -> en?.PhColor }
  internal prop SelectionColor Color {
    get -> Kind == NodeKind.Editor
      ? (if let x = ed { x.SelColor } else { defaultSelectionColor() })
      : (if let x = en { x.SelColor } else { defaultSelectionColor() }) }
  internal prop OnChange Action[string]? {
    get -> en?.OnChange set { if let x = optionalEntryState(value != nil) { x.OnChange = value } } }
  internal prop OnSubmit Action[string]? {
    get -> en?.OnSubmit set { if let x = optionalEntryState(value != nil) { x.OnSubmit = value } } }

  internal init() { BumpScenePaintVersion() }
}

private func defaultBlack() Color -> Color.Black
internal func canReceiveInput(n Node) bool {
  var cur = n
  while true {
    if cur.Disabled || cur.PaintInputState != 0 || cur.PortalPlacementHidden
      || cur.PortalAnchorClipped && !n.Focused { return false }
    if let p = cur.Parent { cur = p }
    else { return !cur.HasFocusScopes || FocusScopes.Allows(cur, n) }
  }
}
