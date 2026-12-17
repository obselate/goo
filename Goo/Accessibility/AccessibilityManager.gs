package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Text

internal struct AccessibilityClipState {
  internal var HasTransform bool
  internal var HasClipPath bool
  internal var ScrollDx float32
  internal var ScrollDy float32
  internal var ClipLeft float64
  internal var ClipTop float64
  internal var ClipRight float64
  internal var ClipBottom float64
  internal var ClipEmpty bool
}

internal class AccessibilityManager {
  private let owner Window
  private var adapter AccessibilityAdapter?
  private let tree RetainedAccessibilityTree = RetainedAccessibilityTree()
  private let nodes Dictionary[int64, NodeMount] = Dictionary[int64, NodeMount]()
  private let linkTargets Dictionary[int64, ValueTuple[NodeMount, int32]] = Dictionary[int64, ValueTuple[NodeMount, int32]]()
  private let linkStates Dictionary[Node, List[RetainedAccessibilityNode]] = Dictionary[Node, List[RetainedAccessibilityNode]]()
  private let semanticNodes List[Node] = List[Node]()
  private let forced HashSet[Node] = HashSet[Node]()
  private let childLists List[List[AccessibilityNode]] = List[List[AccessibilityNode]]()
  private let noChildren List[AccessibilityNode] = List[AccessibilityNode]()
  private let syntheticRoot RetainedAccessibilityNode = RetainedAccessibilityNode(AccessibilityId(0))
  private let relationshipScratch [][]AccessibilityId = [AccessibilityRelationships.SlotCount][]AccessibilityId
  private var childListDepth int32
  private var nextId int64 = 1
  private var publishEpoch int64 = 1
  private var semanticDirty bool
  private var deliveryPending bool
  private var retryUsed bool
  private var rebuildingChanged bool
  private var appliedRelationships bool
  private var visibleScopes FocusScopeStack?
  private var windowWidth float64
  private var windowHeight float64

  internal init(owner Window) {
    this.owner = owner
  }

  internal prop Adapter AccessibilityAdapter? { get -> adapter }
  internal prop LastError Exception? { get; private set; }
  internal prop HasDemand bool {
    get {
      if let nativeHost = adapter as NativeAccessibilityAdapter? && !nativeHost.NeedsPublish { return false }
      return semanticDirty || deliveryPending
    }
  }

  internal func SetAdapter(value AccessibilityAdapter?) {
    if adapter == value { return }
    adapter = value
    LastError = nil
    retryUsed = false
    semanticDirty = value != nil
    deliveryPending = value != nil
    if value == nil {
      publishEpoch++
      nodes.Clear()
      linkTargets.Clear()
      linkStates.Clear()
      semanticNodes.Clear()
      forced.Clear()
    }
  }

  internal func RequestDelivery() {
    deliveryPending = adapter != nil
    retryUsed = false
  }

  internal func ReportError(error Exception) { LastError = error }

  internal func MarkDirty() {
    if adapter != nil {
      semanticDirty = true
      if adapter is NativeAccessibilityAdapter { deliveryPending = true }
      retryUsed = false
    }
  }

  internal func CaptureForDiagnostics(root Node?) {
    semanticDirty = false
    if rebuild(root) {
      tree.MarkChanged()
      if adapter != nil { deliveryPending = true }
    }
  }

  internal func EnsureBuilt(root Node?) {
    if !semanticDirty { return }
    semanticDirty = false
    if rebuild(root) {
      tree.MarkChanged()
      if adapter != nil { deliveryPending = true }
    }
  }

  internal func EnsureCurrent(root Node?) AccessibilityTree? {
    if adapter == nil { return nil }
    if semanticDirty {
      semanticDirty = false
      if rebuild(root) { tree.MarkChanged() }
    }
    deliveryPending = false
    return tree
  }

  internal func DiagnosticNodeFor(n Node) AccessibilityNode? {
    if n.Retired { return nil }
    guard let view = AccessibilityNodeStates.Get(n) else { return nil }
    return view.PublishedEpoch == publishEpoch ? view : nil
  }

  internal func NodeFor(id AccessibilityId) Node? ->
    if nodes.TryGetValue(id.Value, out var mount) { mount.Current } else { nil }

  internal func Supports(id AccessibilityId, action AccessibilityAction) bool {
    if linkTargets.TryGetValue(id.Value, out var link) {
      if link.Item1.Current != nil {
        return action == AccessibilityAction.Activate || action == AccessibilityAction.Focus
      }
      return false
    }
    guard let node = NodeFor(id), let view = AccessibilityNodeStates.Get(node) else { return false }
    return view.Supports(action)
  }

  internal func TryPerformLinkAction(id AccessibilityId, action AccessibilityAction, resolver Resolver) bool? {
    if !linkTargets.TryGetValue(id.Value, out var link) { return nil }
    guard let target = link.Item1.Current else { return false }
    if !canReceiveInput(target) { return false }
    if action == AccessibilityAction.Activate {
      return TextLinks.Activate(target, link.Item2)
    }
    if action == AccessibilityAction.Focus {
      owner.FocusElement(target)
      target.FocusedTextLink = link.Item2
      target.FocusVisible = true
      target.BumpScenePaintVersion()
      resolver.Invalidate(target, false)
      return true
    }
    return false
  }

  internal func InvokeDeclared(target Node, request AccessibilityActionRequest) bool? {
    guard let declaration = AccessibilityMetadata.Value(target),
      let handler = declaration.OnAction else { return nil }
    if !containsAction(declaration.RawActions, request.Action) { return nil }
    let owner = CellOwnership.ForCallback(target)
    let previous = owner?.BeginCallbackScope()
    var handled = false
    try {
      handled = handler(request)
      return handled
    } finally {
      owner?.EndCallbackScope(previous, handled)
    }
  }

  // Returns true only when a failed delivery needs the next rendered UI update.
  internal func Publish(root Node?) bool {
    guard let host = adapter else { return false }
    if let nativeHost = host as NativeAccessibilityAdapter? && !nativeHost.NeedsPublish { return false }
    if semanticDirty {
      semanticDirty = false
      if rebuild(root) {
        tree.MarkChanged()
        deliveryPending = true
      }
    }
    if !deliveryPending { return false }
    try {
      host.Update(tree)
      if adapter == host {
        deliveryPending = false
        LastError = nil
      }
      return false
    } catch (error Exception) {
      if adapter != host { return false }
      LastError = error
      if retryUsed {
        deliveryPending = false
        return false
      }
      retryUsed = true
      return true
    }
  }

  private func windowClipState(hasTransform bool, hasClipPath bool) AccessibilityClipState ->
    AccessibilityClipState{
      HasTransform: hasTransform,
      HasClipPath: hasClipPath,
      ClipRight: windowWidth,
      ClipBottom: windowHeight,
      ClipEmpty: windowWidth <= 0.0 || windowHeight <= 0.0,
    }

  private func rebuild(root Node?) bool {
    rebuildingChanged = false
    publishEpoch++
    let size = owner.Size
    windowWidth = size.Width
    windowHeight = size.Height
    visibleScopes = root == nil ? nil : FocusScopes.ModalStack(root)
    forced.Clear()
    if AccessibilityMetadata.HasRelationships {
      if let treeRoot = root { collectForced(treeRoot, false) }
    }
    nodes.Clear()
    linkTargets.Clear()
    semanticNodes.Clear()
    let top = rentChildren()
    try {
      if let treeRoot = root {
        appendNode(treeRoot, top, false, owner.IsInputBlocked, false, windowClipState(false, false))
      }
      var rootChanged = false
      if top.Count == 0 {
        if syntheticRoot.SetChildren(noChildren) { rebuildingChanged = true }
        rootChanged = tree.SetRoot(nil)
      } else if top.Count == 1 {
        if syntheticRoot.SetChildren(noChildren) { rebuildingChanged = true }
        rootChanged = tree.SetRoot(top[0])
      } else {
        var rootData = AccessibilityNodeData{
          Role: AccessibilityRole.Generic, CustomRole: "", Name: "", Description: "", Value: "", ValueText: "",
          Checked: AccessibilityChecked.Unspecified, Disabled: owner.IsInputBlocked,
          Orientation: AccessibilityOrientation.Unspecified, Live: AccessibilityLive.Off,
        }
        if syntheticRoot.Apply(ref rootData, nil, 0) { rebuildingChanged = true }
        if syntheticRoot.SetChildren(top) { rebuildingChanged = true }
        rootChanged = tree.SetRoot(syntheticRoot)
      }
      applyRelationships()
      return rebuildingChanged || rootChanged
    } finally {
      returnChildren()
      semanticNodes.Clear()
      forced.Clear()
      visibleScopes = nil
    }
  }

  private func collectForced(n Node, inheritedHidden bool) {
    let declaration = AccessibilityMetadata.Value(n)
    let nowHidden = computeHidden(n, declaration, inheritedHidden)
    if nowHidden { return }
    if !declaredRoleIsNone(declaration) {
      if let relationships = declaration?.Relationships {
        for i in 0 ... AccessibilityRelationships.SlotCount { collectHandles(relationships.RawSlot(i)) }
        if let active = relationships.ActiveDescendant { force(active) }
      }
    }
    for i in 0 ... n.Children.Count { collectForced(n.Children[i], nowHidden) }
  }

  private func collectHandles(handles []ElementHandle) {
    for handle in handles { force(handle) }
  }

  private func force(handle ElementHandle) {
    guard let target = handle.AttachedNodeFor(owner) else { return }
    if target.Retired { return }
    if let declaration = AccessibilityMetadata.Value(target) {
      if declaration.Hidden || declaration.Role == AccessibilityRole.None { return }
    }
    forced.Add(target)
  }

  private func narrowChildClip(n Node, state AccessibilityClipState, isScrollbar bool) AccessibilityClipState {
    if state.HasTransform || state.HasClipPath || state.ClipEmpty { return state }
    let clipX = n.OverflowX != Overflow.Visible
    let clipY = n.OverflowY != Overflow.Visible
    let editor = !isScrollbar && n.Kind == NodeKind.Editor
    let gutterRight = !isScrollbar && (editor || verticalScrollbarGutter(n) > 0.0F)
    let gutterBottom = !isScrollbar && (editor || horizontalScrollbarGutter(n) > 0.0F)
    if !clipX && !clipY && !gutterRight && !gutterBottom { return state }

    var next = state
    if clipX {
      next.ClipLeft = Math.Max(next.ClipLeft, float64(n.Rect.X - state.ScrollDx))
      next.ClipRight = Math.Min(next.ClipRight, float64(n.Rect.X + n.Rect.W - state.ScrollDx))
    }
    if clipY {
      next.ClipTop = Math.Max(next.ClipTop, float64(n.Rect.Y - state.ScrollDy))
      next.ClipBottom = Math.Min(next.ClipBottom, float64(n.Rect.Y + n.Rect.H - state.ScrollDy))
    }
    if gutterRight {
      let right = BoxGeometry.ContentLeft(n) + scrollViewportWidth(n)
      next.ClipRight = Math.Min(next.ClipRight, float64(right - state.ScrollDx))
    }
    if gutterBottom {
      let bottom = BoxGeometry.ContentTop(n) + scrollViewportHeight(n)
      next.ClipBottom = Math.Min(next.ClipBottom, float64(bottom - state.ScrollDy))
    }
    if editor {
      next.ClipLeft = Math.Max(next.ClipLeft, float64(BoxGeometry.ContentLeft(n) - state.ScrollDx))
      next.ClipTop = Math.Max(next.ClipTop, float64(BoxGeometry.ContentTop(n) - state.ScrollDy))
    }
    if next.ClipRight <= next.ClipLeft || next.ClipBottom <= next.ClipTop { next.ClipEmpty = true }
    return next
  }

  private func appendChildren(n Node, target List[AccessibilityNode], disabled bool,
    suppressAutoText bool, nodeState AccessibilityClipState) {
    let normalClip = narrowChildClip(n, nodeState, false)
    let hasScroll = !nodeState.HasTransform && (n.PlacedScrollX != 0.0F || n.PlacedScrollY != 0.0F)
    let identity = Affine2D{ A: 1.0F, D: 1.0F }
    let normalStep = hasScroll ? TransformGeometry.ScrollOffset(n, identity, n.PlacedScrollX, n.PlacedScrollY) : ScrollTranslation{}
    var normalChildState = normalClip
    normalChildState.ScrollDx = normalClip.ScrollDx + normalStep.X
    normalChildState.ScrollDy = normalClip.ScrollDy + normalStep.Y
    let isEditor = n.Kind == NodeKind.Editor
    for i in 0 ... n.Children.Count {
      let child = n.Children[i]
      if hasScroll && isEditor && child.EditorSlotBlock {
        let slotStep = TransformGeometry.ScrollOffset(n, identity, 0.0F, n.PlacedScrollY)
        var slotState = normalClip
        slotState.ScrollDy = normalClip.ScrollDy + slotStep.Y
        appendNode(child, target, false, disabled, suppressAutoText, slotState)
      } else {
        appendNode(child, target, false, disabled, suppressAutoText, normalChildState)
      }
    }
  }

  private func appendNode(n Node, target List[AccessibilityNode], inheritedHidden bool,
    inheritedDisabled bool, suppressAutoText bool, inherited AccessibilityClipState) {
    let declaration = AccessibilityMetadata.Value(n)
    if computeHidden(n, declaration, inheritedHidden) { return }
    var state = if n.IsPortal {
      windowClipState(n.HasVisualTransform, n.HasClipPath)
    } else {
      var s = inherited
      if n.HasVisualTransform { s.HasTransform = true }
      if n.HasClipPath { s.HasClipPath = true }
      s
    }
    let disabled = inheritedDisabled || n.Disabled
    if declaredRoleIsNone(declaration) {
      appendChildren(n, target, disabled, suppressAutoText, state)
      return
    }
    if suppressAutoText && n.Kind == NodeKind.Text && declaration == nil { return }
    let role = resolvedRole(n, declaration)
    if role == AccessibilityRole.Auto {
      appendChildren(n, target, disabled, suppressAutoText, state)
      return
    }
    let hasExplicitName = declaration != nil && declaration.Name != ""
    let childValues = rentChildren()
    try {
      appendChildren(n, childValues, disabled, role == AccessibilityRole.Button && !hasExplicitName, state)
      if n.Kind == NodeKind.Text {
        if let links = n.TextLinks && links.Length > 0 {
          appendTextLinks(n, links, childValues, disabled, state)
        }
      }
      let view = stateFor(n)
      let valueRange = declaration?.Range
      let textState = textStateFor(n)
      let bounds = if !state.HasTransform && n.Rect.W >= 0.0F && n.Rect.H >= 0.0F {
        ElementRect{
          X: float64(n.Rect.X - state.ScrollDx), Y: float64(n.Rect.Y - state.ScrollDy),
          Width: float64(n.Rect.W), Height: float64(n.Rect.H),
        }
      } else { ElementHandles.BorderBox(n) }
      let visible = if !state.HasTransform && !state.HasClipPath {
        clipBounds(bounds, state)
      } else { visibleBounds(n, bounds) }
      var nextData = AccessibilityNodeData{
        Role: role,
        CustomRole: declaration?.CustomRole ?? "",
        Name: resolvedName(n, declaration, role, view),
        Description: declaration?.Description ?? "",
        Value: resolvedValue(n, declaration),
        ValueText: valueRange?.Text ?? "",
        ValueNow: valueRange?.Now,
        ValueMinimum: valueRange?.Minimum,
        ValueMaximum: valueRange?.Maximum,
        Checked: declaration?.Checked ?? AccessibilityChecked.Unspecified,
        Selected: declaration?.Selected,
        Expanded: declaration?.Expanded,
        Disabled: disabled,
        ReadOnly: resolvedReadOnly(n, declaration),
        Required: declaration?.Required,
        Invalid: declaration?.Invalid,
        Busy: declaration?.Busy,
        Level: declaration?.Level,
        PositionInSet: declaration?.PositionInSet ?? Virtualization.Position(n),
        SizeOfSet: declaration?.SizeOfSet ?? Virtualization.ItemCount(n),
        RowIndex: declaration?.RowIndex,
        ColumnIndex: declaration?.ColumnIndex,
        RowCount: declaration?.RowCount,
        ColumnCount: declaration?.ColumnCount,
        Orientation: declaration?.Orientation ?? AccessibilityOrientation.Unspecified,
        Modal: n.IsPortal && Portals.State(n)?.Options?.Modal == true ? true : declaration?.Modal,
        Multiline: resolvedMultiline(n, declaration),
        MultiSelectable: declaration?.MultiSelectable,
        HasPopup: declaration?.HasPopup,
        Live: declaration?.Live ?? AccessibilityLive.Off,
        Atomic: declaration?.Atomic,
        Focused: n.Focused,
        Bounds: bounds,
        VisibleBounds: visible,
        IsPassword: n.Kind == NodeKind.Entry && n.Password,
        ScrollInfo: scrollInfo(n, !state.HasTransform),
        SelectionStart: textState.Start,
        SelectionLength: textState.Length,
        Caret: textState.Caret,
      }
      if view.Apply(ref nextData, textState.Document, resolvedActionMask(n, role, disabled, declaration)) {
        rebuildingChanged = true
      }
      if view.SetChildren(childValues) { rebuildingChanged = true }
      view.PublishedEpoch = publishEpoch
      nodes[view.Id.Value] = NodeMount(n)
      semanticNodes.Add(n)
      target.Add(view)
    } finally {
      returnChildren()
    }
  }

  private func appendTextLinks(
    n Node,
    links []TextLinkSpan,
    target List[AccessibilityNode],
    disabled bool,
    state AccessibilityClipState) {
    if !linkStates.TryGetValue(n, out var states) {
      states = List[RetainedAccessibilityNode](links.Length)
      linkStates[n] = states
    }
    while states.Count < links.Length {
      states.Add(RetainedAccessibilityNode(AccessibilityId(nextId)))
      nextId++
    }
    let actions = disabled || owner.IsInputBlocked
      ? 0
      : actionBit(AccessibilityAction.Activate) | actionBit(AccessibilityAction.Focus)
    for i in 0 ... links.Length {
      let link = links[i]
      let linkView = states[i]
      let start = Math.Clamp(link.Range.Start, 0, n.Content.Length)
      let len = Math.Clamp(link.Range.Length, 0, n.Content.Length - start)
      let label = len > 0 ? n.Content.Substring(start, len) : ""
      let linkBounds = TextLinks.Bounds(n, link.Range, float64(state.ScrollDx), float64(state.ScrollDy))
      let linkVisible = if !state.HasTransform && !state.HasClipPath {
        clipBounds(linkBounds, state)
      } else { visibleBounds(n, linkBounds) }
      var linkData = AccessibilityNodeData{
        Role: AccessibilityRole.Link,
        Name: label,
        Disabled: disabled,
        Focused: n.Focused && n.FocusedTextLink == i,
        Bounds: linkBounds,
        VisibleBounds: linkVisible,
      }
      if linkView.Apply(ref linkData, nil, actions) {
        rebuildingChanged = true
      }
      if linkView.SetChildren(noChildren) { rebuildingChanged = true }
      linkView.PublishedEpoch = publishEpoch
      linkTargets[linkView.Id.Value] = ValueTuple[NodeMount, int32](NodeMount(n), i)
      target.Add(linkView)
    }
  }

  private func stateFor(n Node) RetainedAccessibilityNode {
    if let current = AccessibilityNodeStates.Get(n) { return current }
    let value = AccessibilityNodeStates.GetOrAdd(n, AccessibilityId(nextId))
    nextId++
    return value
  }

  private func scrollInfo(n Node, untransformed bool) AccessibilityScrollInfo? {
    if n.Kind != NodeKind.Editor && n.OverflowX != Overflow.Scroll && n.OverflowY != Overflow.Scroll {
      return nil
    }
    let maximum = scrollRange(n)
    var scrollX float64
    var scrollY float64
    if untransformed {
      let step = TransformGeometry.ScrollOffset(n, Affine2D{ A: 1.0F, D: 1.0F }, n.PlacedScrollX, n.PlacedScrollY)
      scrollX = float64(step.X)
      scrollY = float64(step.Y)
    } else {
      let scroll = TransformGeometry.ContentPoint(n, 0.0F, 0.0F)
      scrollX = float64(scroll.X)
      scrollY = float64(scroll.Y)
    }
    return AccessibilityScrollInfo{
      X: scrollX, Y: scrollY,
      TargetX: n.EditorController?.ScrollTargetX ?? float64(n.ScrollTargetX),
      TargetY: n.EditorController?.ScrollTargetY ?? float64(n.ScrollTargetY),
      MaximumX: maximum.X, MaximumY: maximum.Y,
      ViewportWidth: float64(scrollViewportWidth(n)), ViewportHeight: float64(scrollViewportHeight(n)),
    }
  }

  private func clipBounds(bounds ElementRect, state AccessibilityClipState) ElementRect? {
    if state.ClipEmpty { return nil }
    let left = Math.Max(state.ClipLeft, bounds.X)
    let top = Math.Max(state.ClipTop, bounds.Y)
    let right = Math.Min(state.ClipRight, bounds.X + bounds.Width)
    let bottom = Math.Min(state.ClipBottom, bounds.Y + bounds.Height)
    if right <= left || bottom <= top { return nil }
    return ElementRect{ X: left, Y: top, Width: right - left, Height: bottom - top }
  }

  private func visibleBounds(n Node, bounds ElementRect) ElementRect? ->
    TransformGeometry.VisibleBoundsToWindow(n, bounds, windowWidth, windowHeight)

  private func resolvedRole(n Node, declaration Accessibility?) AccessibilityRole {
    if let metadata = declaration && metadata.Role != AccessibilityRole.Auto { return metadata.Role }
    return switch n.Kind {
      case NodeKind.Button: AccessibilityRole.Button
      case NodeKind.Text: AccessibilityRole.Text
      case NodeKind.Entry: AccessibilityRole.TextInput
      case NodeKind.Editor: AccessibilityRole.TextEditor
      case NodeKind.Image: AccessibilityRole.Image
      case NodeKind.Container: n.DeclaredBlobKind == BlobKind.Virtual ? AccessibilityRole.List
        : n.Focusable || n.HasClickHandler || declaration != nil || forced.Contains(n)
          || n.OverflowX == Overflow.Scroll || n.OverflowY == Overflow.Scroll
          ? AccessibilityRole.Generic : AccessibilityRole.Auto
      default: declaration != nil || forced.Contains(n) ? AccessibilityRole.Generic : AccessibilityRole.Auto
    }
  }

  private func computeHidden(n Node, declaration Accessibility?, inherited bool) bool ->
    inherited || n.PaintInputHidden || declaration?.Hidden == true
      || (visibleScopes != nil && !visibleScopes!!.Visible(n))

  private func declaredRoleIsNone(declaration Accessibility?) bool ->
    declaration != nil && declaration.Role == AccessibilityRole.None

  private func resolvedName(n Node, declaration Accessibility?, role AccessibilityRole, view RetainedAccessibilityNode) string {
    if let metadata = declaration && metadata.Name != "" { return metadata.Name }
    return if role == AccessibilityRole.Button { buttonName(n, view) } else { "" }
  }

  private func buttonName(n Node, view RetainedAccessibilityNode) string {
    let fingerprint = buttonNameFingerprint(n, uint64(1469598103934665603), false)
    if view.HasCachedButtonName && view.CachedButtonNameGeneration == n.MountGeneration
      && view.CachedButtonNameHash == fingerprint {
      return view.CachedButtonName
    }
    let value = descendantText(n, false)
    view.CachedButtonName = value
    view.CachedButtonNameHash = fingerprint
    view.CachedButtonNameGeneration = n.MountGeneration
    view.HasCachedButtonName = true
    return value
  }

  private func buttonNameFingerprint(n Node, hash uint64, inheritedHidden bool) uint64 {
    let declaration = AccessibilityMetadata.Value(n)
    let nowHidden = computeHidden(n, declaration, inheritedHidden)
    var value = accessibilityHash(hash, uint64(int32(n.Kind)))
    value = accessibilityHash(value, nowHidden ? uint64(1) : uint64(0))
    if nowHidden { return value }
    let role = declaration?.Role ?? AccessibilityRole.Auto
    value = accessibilityHash(value, uint64(int32(role)))
    if n.Kind == NodeKind.Text && n.Content != "" {
      value = accessibilityHash(value, uint64(n.Content.Length))
      for i in 0 ... n.Content.Length { value = accessibilityHash(value, uint64(n.Content[i])) }
    }
    for i in 0 ... n.Children.Count { value = buttonNameFingerprint(n.Children[i], value, nowHidden) }
    return value
  }

  private func descendantText(n Node, hidden bool) string {
    let nowHidden = hidden || n.PaintInputHidden
    if nowHidden { return "" }
    let builder = StringBuilder()
    appendNodeText(n, builder, nowHidden)
    return builder.ToString().Trim()
  }

  private func appendNodeText(n Node, builder StringBuilder, hidden bool) {
    let declaration = AccessibilityMetadata.Value(n)
    let nowHidden = computeHidden(n, declaration, hidden)
    if nowHidden { return }
    if declaredRoleIsNone(declaration) {
      for i in 0 ... n.Children.Count { appendNodeText(n.Children[i], builder, nowHidden) }
      return
    }
    if n.Kind == NodeKind.Text && n.Content != "" {
      if builder.Length > 0 { builder.Append(" ") }
      builder.Append(n.Content)
    }
    for i in 0 ... n.Children.Count { appendNodeText(n.Children[i], builder, nowHidden) }
  }

  private func resolvedValue(n Node, declaration Accessibility?) string {
    if n.Kind == NodeKind.Entry && n.Password { return protectedTextMask(n.Buffer) }
    if let metadata = declaration && metadata.Value != "" { return metadata.Value }
    return if n.Kind == NodeKind.Text { n.Content } else if n.Kind == NodeKind.Entry { n.Buffer } else { "" }
  }

  private func resolvedReadOnly(n Node, declaration Accessibility?) bool? {
    if n.Selectable { return true }
    if (n.Kind == NodeKind.Entry || n.Kind == NodeKind.Editor) && n.EditorReadOnly { return true }
    if let metadata = declaration && metadata.ReadOnly != nil { return metadata.ReadOnly }
    return n.Kind == NodeKind.Editor || n.Kind == NodeKind.Entry ? n.EditorReadOnly : nil
  }

  private func resolvedMultiline(n Node, declaration Accessibility?) bool? {
    if let metadata = declaration && metadata.Multiline != nil { return metadata.Multiline }
    if n.Kind == NodeKind.Entry { return false }
    return if n.Kind == NodeKind.Editor { true } else { nil }
  }

  private func resolvedActionMask(n Node, role AccessibilityRole, disabled bool, declaration Accessibility?) int32 {
    var result = owner.IsInputBlocked ? 0 : actionBit(AccessibilityAction.ScrollIntoView)
    if disabled { return result }
    if n.Focusable && canReceiveInput(n) { result = result | actionBit(AccessibilityAction.Focus) }
    if n.Focused { result = result | actionBit(AccessibilityAction.Blur) }
    if role == AccessibilityRole.Button || n.HasClickHandler { result = result | actionBit(AccessibilityAction.Activate) }
    if n.Kind == NodeKind.Entry || n.Kind == NodeKind.Editor || n.Selectable {
      result = result | actionBit(AccessibilityAction.SetSelection)
      if resolvedReadOnly(n, declaration) != true { result = result | actionBit(AccessibilityAction.SetValue) }
    }
    if n.Kind == NodeKind.Editor || n.OverflowX == Overflow.Scroll || n.OverflowY == Overflow.Scroll {
      result = result | actionBit(AccessibilityAction.Scroll)
    }
    if let metadata = declaration {
      for action in metadata.RawActions { result = result | actionBit(action) }
    }
    return result
  }

  private func textStateFor(n Node) AccessibilityTextState {
    if n.Kind == NodeKind.Entry || n.Selectable {
      let start = n.Anchor < n.Caret ? n.Anchor : n.Caret
      let end = n.Anchor < n.Caret ? n.Caret : n.Anchor
      if n.Password {
        let displayStart = protectedTextDisplayOffset(n.Buffer, start, TextAffinity.Upstream)
        let displayEnd = protectedTextDisplayOffset(n.Buffer, end, TextAffinity.Downstream)
        let displayCaret = protectedTextDisplayOffset(n.Buffer, n.Caret, n.CaretAffinity)
        return AccessibilityTextState(nil, displayStart, displayEnd - displayStart, displayCaret)
      }
      return AccessibilityTextState(nil, start, end - start, n.Caret)
    }
    if n.Kind == NodeKind.Editor {
      if let controller = n.EditorController {
        let selection = controller.Selection
        let anchor = selection.Anchor.Offset
        let active = selection.Active.Offset
        let start = anchor < active ? anchor : active
        let length = anchor < active ? active - anchor : anchor - active
        return AccessibilityTextState(controller.Document, start, length, active)
      }
    }
    return AccessibilityTextState(nil, nil, nil, nil)
  }

  private func applyRelationships() {
    if !AccessibilityMetadata.HasRelationships && !appliedRelationships { return }
    var anyRelationships = false
    for n in semanticNodes {
      guard let view = AccessibilityNodeStates.Get(n) else { continue }
      guard let relationships = AccessibilityMetadata.Value(n)?.Relationships else {
        if view.ClearRelationships() { rebuildingChanged = true }
        continue
      }
      anyRelationships = true
      if view.RelationshipsMatch(this, relationships) { continue }
      for i in 0 ... AccessibilityRelationships.SlotCount {
        relationshipScratch[i] = idsFor(relationships.RawSlot(i))
      }
      if view.ApplyRelationships(relationshipScratch, IdFor(relationships.ActiveDescendant)) {
        rebuildingChanged = true
      }
    }
    appliedRelationships = anyRelationships
  }

  private func idsFor(handles []ElementHandle) []AccessibilityId {
    if handles.Length == 0 { return AccessibilityEmpty.Ids }
    let result = List[AccessibilityId]()
    for handle in handles {
      if let id = IdFor(handle) { result.Add(id) }
    }
    return result.Count == 0 ? AccessibilityEmpty.Ids : result.ToArray()
  }

  internal func HasResolved(handles []ElementHandle) bool {
    for handle in handles {
      if IdFor(handle) != nil { return true }
    }
    return false
  }

  internal func IdFor(handle ElementHandle?) AccessibilityId? {
    guard let value = handle, let target = value.AttachedNodeFor(owner) else { return nil }
    if target.Retired { return nil }
    guard let state = AccessibilityNodeStates.Get(target) else { return nil }
    return nodes.ContainsKey(state.Id.Value) ? state.Id : nil
  }

  private func rentChildren() List[AccessibilityNode] {
    if childListDepth == childLists.Count { childLists.Add(List[AccessibilityNode]()) }
    let result = childLists[childListDepth]
    childListDepth++
    result.Clear()
    return result
  }

  private func returnChildren() { childListDepth-- }
}

private data struct AccessibilityTextState(Document TextDocument?, Start int32?, Length int32?, Caret int32?) { }

private func containsAction(values []AccessibilityAction, action AccessibilityAction) bool {
  for value in values {
    if value == action { return true }
  }
  return false
}

private func accessibilityHash(hash uint64, value uint64) uint64 -> (hash ^ value) * uint64(1099511628211)
