package Goo

import System
import System.Buffers
import System.Collections.Generic

internal partial class Reconciler {
  shared {
    internal let MaximumTreeDepth int32 = 64
    internal func CheckTreeDepth(depth int32) {
      if depth >= MaximumTreeDepth {
        throw InvalidOperationException("Node tree depth exceeds the limit of " + MaximumTreeDepth.ToString() + ".")
      }
    }
  }
  private var treeDepth int32

  private func enterTree(parent Node?) int32 {
    let previous = treeDepth
    var depth = previous
    if depth == 0 {
      var ancestor = parent
      while let node = ancestor {
        depth++
        ancestor = node.Parent
      }
    }
    CheckTreeDepth(depth)
    treeDepth = depth + 1
    return previous
  }

  internal prop Owner Window? {
    get;
    init;
  }
  internal prop CellInvalidated Action[Cell]? { get; init; }
  internal prop ImageCompleted((Node, object) -> void)? { get; init; }
  internal prop RetainedInvalidated Action[ReconcileEffects]? { get; init; }
  internal prop Res Resolver{ get; init; }
  internal prop ChildScratch ChildDiffScratch? { get; init; }
  internal prop Profiler FrameProfiler? { get; init; }
  internal prop DeferStyleFlush bool{ get; init; }
  internal prop Pump MotionPump? { get; init; }
  internal var Effects ReconcileEffects
  internal var CauseFilter LayoutCause
  internal var ProfileBuildTicks int64
  internal var ProfileBuildBytes int64
  internal var ProfileBuildCalls int64
  internal var ProfileResolveTicks int64
  internal var ProfileResolveBytes int64
  internal var ProfileResolveCalls int64
  private var fallbackChildScratch ChildDiffScratch?
  private var styleRetryRoot Node?
  private var deferredRetirement Node?
  private var pendingHandleMoves Dictionary[Node, ElementHandle]?
  internal var Context ContextFrame?
  private var contextCommits ContextReader?
  private var expandingCell Cell?
  private var lastError Exception?
  private var lastErrorSource Cell?

  private func trackContext(cell Cell, preserve bool = false) {
    guard let reader = cell.contextReader else { return }
    reader.Preserve = preserve
    if reader.Queued { return }
    reader.Queued = true
    reader.NextCommit = contextCommits
    contextCommits = reader
  }

  private func commitContexts() {
    while let reader = contextCommits {
      reader.Commit(reader.Preserve)
      contextCommits = reader.NextCommit
      reader.NextCommit = nil
      reader.Queued = false
    }
  }

  private func configureCell(cell Cell, declaration Blob) {
    cell.BindContext(Context, Owner)
    cell.contextReader?.Begin()
    let previous = ContextEnvironment.Enter(ContextEnvironment{Window: Owner, Frame: cell.incomingContext,
      Cell: cell, Reader: cell.contextReader, CallbackCell: declaration.CallbackOwner})
    try {
      declaration.ApplyCellInput(cell)
    } catch (error Exception) {
      if !Object.ReferenceEquals(lastError, error) {
        lastError = error
        lastErrorSource = cell
      }
      cell.contextReader?.Cancel()
      cell.SetRebuildSubmission(CellInvalidated)
      rethrow
    } finally { ContextEnvironment.Current = previous }
  }

  private func renderCell(cell Cell) Blob {
    cell.contextReader?.Begin()
    let previous = ContextEnvironment.Enter(ContextEnvironment{Window: Owner,
      Frame: cell.incomingContext, Cell: cell, Reader: cell.contextReader})
    try {
      guard let profiler = Profiler else {
        let result = if let attachment = cell as AccessibilityAttachmentCell { attachment.RenderAttachment() } else { cell.Render() }
        result.Freeze()
        return result
      }
      let start = profiler.Start()
      var completed = false
      try {
        let result = if let attachment = cell as AccessibilityAttachmentCell { attachment.RenderAttachment() } else { cell.Render() }
        result.Freeze()
        completed = true
        return result
      } finally {
        if profiler.Active {
          let end = profiler.Start()
          ProfileBuildTicks = ProfileBuildTicks + end.Ticks - start.Ticks
          ProfileBuildBytes = ProfileBuildBytes + end.Bytes - start.Bytes
          ProfileBuildCalls++
          profiler.RecordTrace(FrameProfileStage.Build, start, end, if completed { 0 } else { -1 },
            cellType: FrameRecorder.Current != nil ? cell.GetType() : nil)
        }
      }
    } finally { ContextEnvironment.Current = previous }
  }

  private func invalidateStyle(n Node, initial bool) {
    Res.Invalidate(n, initial)
  }

  internal func MarkEffects(e ReconcileEffects) {
    Effects = ReconcileEffects(int32(Effects) | int32(e))
  }

  private func markMounted() {
    MarkEffects(ReconcileEffects.Structure | ReconcileEffects.Style | ReconcileEffects.Content
      | ReconcileEffects.Layout | ReconcileEffects.Paint | ReconcileEffects.Input)
  }

  private func markStructure() {
    MarkEffects(ReconcileEffects.Structure | ReconcileEffects.Layout
      | ReconcileEffects.Paint | ReconcileEffects.Input)
  }

  internal func FlushStyles() {
    let profiler = Profiler
    guard let value = profiler else {
      flushStylesCore()
      commitContexts()
      styleRetryRoot = nil
      return
    }
    let start = value.Start()
    var completed = false
    try {
      let nodes = flushStylesCore()
      commitContexts()
      if nodes > 0 {
        ProfileResolveCalls++
        value.RecordStyleResolveNodes(nodes)
      }
      styleRetryRoot = nil
      completed = true
    } finally {
      if value.Active {
        let end = value.Start()
        ProfileResolveTicks = ProfileResolveTicks + end.Ticks - start.Ticks
        ProfileResolveBytes = ProfileResolveBytes + end.Bytes - start.Bytes
        value.RecordTrace(FrameProfileStage.StyleResolve, start, end, if completed { 0 } else { -1 })
      }
    }
  }

  private func flushStylesCore() int64 {
    let nodes = Res.Flush()
    MarkEffects(Res.FlushEffects())
    flushHandleMoves()
    applySemanticAttachments()
    return nodes
  }

  internal func DiscardStyles() {
    Res.DiscardPending()
    pendingHandleMoves?.Clear()
    while let reader = contextCommits {
      contextCommits = reader.NextCommit
      reader.NextCommit = nil
      reader.Queued = false
      reader.Cancel()
      reader.Invalidate()
    }
    if let root = styleRetryRoot {
      retryStyles(root)
    }
  }

  internal func Mount(b Blob, parent Node? = nil) Node {
    let previousDepth = enterTree(parent)
    let outer = operationDepth == 0
    operationDepth++
    var completed = false
    try {
      let result = mountCore(b)
      if outer && !DeferStyleFlush {
        FlushStyles()
      }
      completed = true
      return result
    } finally {
      operationDepth--
      treeDepth = previousDepth
      if outer && !completed {
        DiscardStyles()
      }
    }
  }

  private var operationDepth int32

  private func mountCore(b Blob) Node {
    b.Freeze()
    let result = switch b.Kind {
      case BlobKind.Virtual: mountVirtual(cast[Virtual](b))
      case BlobKind.VirtualRetained: throw InvalidOperationException("Retained virtual item cannot be mounted")
      case BlobKind.Portal: mountPortal(cast[Portal](b))
      case BlobKind.Button: mountBox(cast[Element](b), cast[Button](b).Children, NodeKind.Button)
      case BlobKind.Container: mountBox(cast[Element](b), cast[Element](b).GetChildren(), NodeKind.Container)
      case BlobKind.Text: mountLeaf(cast[Element](b), NodeKind.Text)
      case BlobKind.TextEntry: mountLeaf(cast[Element](b), NodeKind.Entry)
      case BlobKind.TextEditor: mountEditor(cast[TextEditor](b))
      case BlobKind.Shape: mountLeaf(cast[Element](b), NodeKind.Shape)
      case BlobKind.Image: mountLeaf(cast[Element](b), NodeKind.Image)
      case BlobKind.GpuSurface: mountLeaf(cast[Element](b), NodeKind.Image)
      case BlobKind.Svg: mountSvg(cast[Svg](b))
      case BlobKind.Cell: expandCellAt(nil, b, nil, nil)
      case _: throw NotSupportedException("Reconciler.Mount: unhandled Blob kind " + b.GetType().Name)
    }
    try {
      if b.Kind != BlobKind.Cell {
        reconcileSparseState(result, b)
      }
      recordRetainedBlob(result, b)
    } catch (_ Exception) {
      NodeLifecycle.DisposeTree(result)
      rethrow
    }
    markMounted()
    return result
  }

  internal func MountRoot(cell Cell) Node {
    cell.ClaimMount(cell.GetType())
    cell.BindContext(Context, Owner)
    try {
      if let pump = Pump {
        cell.BindPump(pump)
      }
      cell.SetRetainedMotionInvalidation(RetainedInvalidated)
      cell.SetRebuildSubmission(CellInvalidated)
      cell.mountKey = nil
      return rebuildMounted(nil, cell, nil)
    } catch (error Exception) {
      cell.ReleaseMountClaim(error)
      rethrow
    }
  }

  private func mountBox(b Element, children IList[Blob]?, kind NodeKind) Node {
    let n = Node{ Kind: kind, Key: b.Key }
    if b.Kind == BlobKind.Container {
      applyContainer(n, b, true)
    } else {
      let button = cast[Button](b)
      if CustomLayouts.Configure(n, button.Layout) { MarkEffects(ReconcileEffects.Layout) }
      applyStyle(n, button, button.Focusable, true)
      n.MaximizesWindow = button.MaximizesWindow
    }
    if let values = children { mountChildren(n, values) }
    return n
  }

  private func diffBox(n Node, b Element, children IList[Blob]?) Node {
    if !canReuseNode(n, b) { return replace(n, b) }
    if b.Kind == BlobKind.Container {
      applyContainer(n, b, false)
    } else {
      let button = cast[Button](b)
      if CustomLayouts.Configure(n, button.Layout) { MarkEffects(ReconcileEffects.Layout) }
      applyStyle(n, button, button.Focusable, false)
      if n.MaximizesWindow != button.MaximizesWindow {
        n.MaximizesWindow = button.MaximizesWindow
        MarkEffects(ReconcileEffects.Input)
      }
    }
    if let values = children { diffChildren(n, values) }
    return n
  }

  internal func mountPortal(p Portal, hitTestSelf bool = false) Node {
    let n = Node{ Kind: NodeKind.Container, Key: p.Key, IsPortal: true }
    applyPortal(n, p, true, hitTestSelf)
    mountChildren(n, p.Children)
    return n
  }

  internal func mountVirtual(b Virtual) Node {
    let n = Node{ Kind: NodeKind.Container, Key: b.Key }
    let state = applyVirtual(n, b, true)
    try {
      let children = state.Prepare(n, b.Source, b.Accessibility?.Role == AccessibilityRole.List)
      mountChildren(n, children)
      state.Commit()
      return n
    } catch (_ Exception) {
      state.Cancel()
      rethrow
    }
  }

  internal func applyVirtual(n Node, b Virtual, initial bool) VirtualNodeState {
    applyStyle(n, b, b.Focusable, initial)
    let state = Virtualization.Configure(n)
    state.BindContext(Context, Owner, b.CallbackOwner)
    if let cell = expandingCell { state.DeclaringCell = cell }
    return state
  }

  internal func diffVirtual(n Node, b Virtual) Node {
    if !canReuseNode(n, b) {
      return replace(n, b)
    }
    let state = applyVirtual(n, b, false)
    let extent = state.Extent()
    let count = state.ItemCount()
    try {
      let children = state.Prepare(n, b.Source, b.Accessibility?.Role == AccessibilityRole.List)
      diffChildren(n, children)
      state.Commit()
      if state.LastGeometryChanged {
        MarkEffects(ReconcileEffects.Layout | ReconcileEffects.Paint)
      }
      // Items added or removed out of view leave the children unchanged, but the scroll extent and the
      // announced item count still change, so re-read the rects and refresh accessibility.
      let next = state.Extent()
      if next?.Width != extent?.Width || next?.Height != extent?.Height {
        MarkEffects(ReconcileEffects.Rect | ReconcileEffects.Paint)
      }
      if state.LastAccessibilityChanged || state.ItemCount() != count {
        MarkEffects(ReconcileEffects.Accessibility)
      }
      return n
    } catch (_ Exception) {
      state.Cancel()
      rethrow
    }
  }

  internal func mountChildren(n Node, children IList[Blob]) {
    let count = children.Count
    if count == 0 { return }
    if count == 1 && (FrameRecorder.Current == nil || Virtualization.State(n) == nil) {
      let child = children[0]
      if let el = child as Element && el.HasElementHandle && el.Handle == nil {
        throw InvalidOperationException("Element has no ElementHandle")
      }
      try {
        let mounted = Mount(child)
        mounted.Parent = n
        n.AddChild(mounted)
      } catch (_ Exception) {
        NodeLifecycle.DisposeTree(n)
        rethrow
      }
      return
    }
    try {
      let virtualRows = FrameRecorder.Current != nil && Virtualization.State(n) != nil
      validateChildren(children, keyedScratch(), expandingCell)
      let dest = n.EnsureChildren(count)
      for i in 0 ... count {
        let mounted = Mount(children[i])
        mounted.Parent = n
        dest.Add(mounted)
        if virtualRows { FrameWorkCounters.VirtualMounts++ }
      }
    } catch (_ Exception) {
      NodeLifecycle.DisposeTree(n)
      rethrow
    }
  }

  private func applyLeaf(n Node, b Element, initial bool) {
    switch b.Kind {
      case BlobKind.Text { applyText(n, cast[Text](b), initial) }
      case BlobKind.TextEntry { applyEntry(n, cast[TextEntry](b), initial) }
      case BlobKind.Shape { applyShape(n, cast[Shape](b), initial) }
      case BlobKind.Image { applyImage(n, cast[Image](b), initial) }
      case BlobKind.GpuSurface { applyGpuSurface(n, cast[GpuSurface](b), initial) }
      default { }
    }
  }

  private func mountLeaf(b Element, kind NodeKind) Node {
    let n = Node{ Kind: kind, Key: b.Key }
    applyLeaf(n, b, true)
    return n
  }

  private func diffLeaf(n Node, b Element) Node {
    if !canReuseNode(n, b) { return replace(n, b) }
    applyLeaf(n, b, false)
    return n
  }

  private func validateFlexDirection(entries StyleEntries?, allowed int32) {
    guard let values = entries else { return }
    if !styleMaskHas(values.FieldMask, StyleField.FlexDirection) { return }
    if allowed == 1 && !values.HasDuplicates { return }
    var remaining = allowed
    var cursor = values.Cursor()
    while cursor.MoveNext() {
      if cursor.Current.Field == StyleField.FlexDirection {
        if remaining == 0 { throw InvalidOperationException("Row and Column have a fixed FlexDirection.") }
        remaining--
      }
    }
  }

  internal func applyStyle(n Node, b Element, focusable bool, initial bool,
    hitTestSelf bool? = nil, tabStop bool? = nil) {
    applyStyleEntries(n, b, b.Entries(), focusable, initial, hitTestSelf, tabStop)
  }

  internal func applyStyleEntries(n Node, b Element, entries StyleEntries?, focusable bool, initial bool,
    hitTestSelf bool? = nil, tabStop bool? = nil) {
    n.Context = Context
    n.ContextVersion = Context?.LineageVersion ?? 0uL
    n.CallbackOwner = b.CallbackOwner
    let kindChanged = !initial && n.DeclaredBlobKind != b.Kind
    n.DeclaredBlobKind = b.Kind
    let styleInter = b.StyleInteraction
    var hover = styleInter?.HoverStyle?.Entries()
    var active = styleInter?.ActiveStyle?.Entries()
    var focus = styleInter?.FocusStyle?.Entries()
    var disabled = styleInter?.DisabledStyle?.Entries()
    if b.Kind == BlobKind.Shape && styleInter != nil {
      let shape = cast[Shape](b)
      hover = shape.FilterPaintEntries(hover)
      active = shape.FilterPaintEntries(active)
      focus = shape.FilterPaintEntries(focus)
      disabled = shape.FilterPaintEntries(disabled)
    }
    if b is Row || b is Column {
      validateFlexDirection(entries, 1)
      if styleInter != nil {
        validateFlexDirection(hover, 0)
        validateFlexDirection(active, 0)
        validateFlexDirection(focus, 0)
        validateFlexDirection(disabled, 0)
      }
    }
    let rare = b.Rare
    let nextClass = rare?.Class
    let nextDefault = rare?.DefaultStyle
    let classChanged = !initial && n.ClassName != nextClass
    let defaultChanged = !initial && !Object.ReferenceEquals(n.DefaultStyle, nextDefault)
    let inlineInterChanged = !initial && !Object.ReferenceEquals(n.InlineInteraction, styleInter)
    n.ClassName = nextClass
    n.DefaultStyle = nextDefault
    n.InlineInteraction = styleInter
    let nextDisabled = b.Disabled
    let nextFocusable = focusable && !nextDisabled
    let baseChanged = initial || !sameStyleEntries(n.BaseStyle, entries)
    var hoverChanged = initial
    var activeChanged = initial
    var focusChanged = initial
    var disabledStyleChanged = initial
    var transitionChanged = false
    if styleInter != nil || n.HoverStyle != nil || n.ActiveStyle != nil || n.FocusStyle != nil
      || n.DisabledStyle != nil || n.TransitionMs != 0.0 || n.TransitionDelayMs != 0.0
      || n.TransitionEasing != b.TransitionEasing {
      if !initial {
        hoverChanged = !sameStyleEntries(n.HoverStyle, hover)
        activeChanged = !sameStyleEntries(n.ActiveStyle, active)
        focusChanged = !sameStyleEntries(n.FocusStyle, focus)
        disabledStyleChanged = !sameStyleEntries(n.DisabledStyle, disabled)
      }
      transitionChanged = n.TransitionMs != (b.TransitionDuration?.TotalMilliseconds ?? 0.0)
        || n.TransitionDelayMs != (b.TransitionDelay?.TotalMilliseconds ?? 0.0)
        || n.TransitionEasing != b.TransitionEasing
        || !sameTransitionSelection(n.TransitionSelection, b.TransitionSelection)
    } else if !sameTransitionSelection(n.TransitionSelection, allTransitionSelection()) {
      transitionChanged = true
    }
    let layoutTransitionChanged = if initial {
      b.LayoutTransition != nil
    } else {
      !sameLayoutTransition(LayoutTransitions.Value(n), b.LayoutTransition)
    }
    let disabledChanged = n.Disabled != nextDisabled
    if initial || kindChanged || classChanged || defaultChanged || inlineInterChanged
      || baseChanged || hoverChanged || activeChanged || focusChanged
      || disabledStyleChanged || transitionChanged || layoutTransitionChanged || disabledChanged {
      if baseChanged { n.BaseStyle = entries }
      if hoverChanged { n.HoverStyle = hover }
      if activeChanged { n.ActiveStyle = active }
      if focusChanged { n.FocusStyle = focus }
      if disabledStyleChanged { n.DisabledStyle = disabled }
      if transitionChanged {
        n.TransitionMs = b.TransitionDuration?.TotalMilliseconds ?? 0.0
        n.TransitionDelayMs = b.TransitionDelay?.TotalMilliseconds ?? 0.0
        n.TransitionEasing = b.TransitionEasing ?? Easing.Linear
        n.TransitionSelection = b.TransitionSelection
      }
      if layoutTransitionChanged {
        LayoutTransitions.Configure(n, b.LayoutTransition, Pump, RetainedInvalidated)
      }
      if disabledChanged { n.Disabled = nextDisabled }
      n.StyleDeclarationsDirty = true
      invalidateStyle(n, initial)
      MarkEffects(ReconcileEffects.Style)
    }
    if !initial && expandingCell == nil && n.HasThemeScope {
      n.HasThemeScope = false
      n.DeclaredTheme = nil
      n.ThemeTransition = nil
      Res.ApplySubtreeThemeChange(n, nil)
      MarkEffects(ReconcileEffects.Style)
    }
    var inputChanged = disabledChanged
    let nextTabStop = tabStop ?? b.TabStop
    if n.TabStop != nextTabStop {
      n.TabStop = nextTabStop
      inputChanged = true
    }
    if n.Focusable != nextFocusable {
      n.Focusable = nextFocusable
      inputChanged = true
    }
    let nextAutoFocus = b.AutoFocus && nextFocusable
    if n.AutoFocus != nextAutoFocus {
      n.AutoFocus = nextAutoFocus
      inputChanged = true
    }
    if n.SyncPointerCallbacks(b) { inputChanged = true }
    n.HasExplicitHitTestSelf = hitTestSelf != nil || b.HasAuthoredHitTestSelf
    let nextHitTestSelf = hitTestSelf ?? resolvedHitTestSelf(b, focusable, entries, hover, active)
    n.InlineHitTestSelf = nextHitTestSelf
    if n.HitTestSelf != nextHitTestSelf {
      n.HitTestSelf = nextHitTestSelf
      inputChanged = true
    }
    if inputChanged { MarkEffects(ReconcileEffects.Input) }
  }

  internal func applyContainer(n Node, c Element, initial bool) {
    if CustomLayouts.Configure(n, CustomLayouts.BlobValue(c)) { MarkEffects(ReconcileEffects.Layout) }
    let focusScope = c.Rare?.ContainerFocusScope
    let hasScope = focusScope != nil
    let scopeTabStop bool? = hasScope && !c.Focusable ? false : nil
    applyStyle(n, c, c.Focusable || hasScope, initial, tabStop: scopeTabStop)
    if ContainerFocusScopes.Configure(Owner?.ContainerFocusNodes, n, focusScope) {
      MarkEffects(ReconcileEffects.Input | ReconcileEffects.Accessibility)
    }
    let vectorViewport = c.Rare?.VectorViewport
    if !Transforming.SameVectorViewport(Transforming.GetVectorViewport(n), vectorViewport) {
      Transforming.SetVectorViewport(n, vectorViewport)
      n.BumpScenePaintVersion()
      MarkEffects(ReconcileEffects.Paint | ReconcileEffects.Input)
    }
    let dragsWindow = c.Rare?.ContainerDragsWindow ?? false
    if n.DragsWindow != dragsWindow {
      n.DragsWindow = dragsWindow
      MarkEffects(ReconcileEffects.Input)
    }
  }

  internal func applyText(n Node, t Text, initial bool) {
    let links = t.LinkSpans
    let hasLinks = if let arr = links { arr.Length > 0 } else { false }
    applyStyle(n, t, t.Focusable || t.Selectable || hasLinks, initial)
    let hadLinks = if let prev = n.TextLinks { prev.Length > 0 } else { false }
    n.TextLinks = links
    if let arr = links && arr.Length > 0 {
      if n.FocusedTextLink >= arr.Length {
        n.FocusedTextLink = arr.Length - 1
        n.BumpScenePaintVersion()
        MarkEffects(ReconcileEffects.Paint)
      }
    } else if n.FocusedTextLink != -1 {
      n.FocusedTextLink = -1
      n.BumpScenePaintVersion()
      MarkEffects(ReconcileEffects.Paint)
    }
    if hadLinks != hasLinks {
      MarkEffects(ReconcileEffects.Input | ReconcileEffects.Accessibility)
    }
    let svgLayout = t.SvgTextMode != 0
    let svgBaseline = t.SvgTextMode == 2
    if n.SvgTextLayout != svgLayout || n.SvgAlphabeticBaseline != svgBaseline {
      n.SvgTextLayout = svgLayout
      n.SvgAlphabeticBaseline = svgBaseline
      TextLayouts.Invalidate(n)
      n.BumpScenePaintVersion()
      MarkEffects(ReconcileEffects.Layout | ReconcileEffects.Paint)
    }
    if n.Selectable != t.Selectable {
      n.Selectable = t.Selectable
      if n.Anchor != 0 { n.Anchor = 0 }
      if n.Caret != 0 { n.Caret = 0 }
      n.BumpScenePaintVersion()
      MarkEffects(ReconcileEffects.Input)
      MarkEffects(ReconcileEffects.Paint)
    }
    let rangeChange = PassiveTextPresentations.Apply(n, t.Content, t.StyleRangeValues)
    let contentChanged = n.Content != t.Content
    if contentChanged || rangeChange.Changed {
      n.BumpScenePaintVersion()
    }
    if contentChanged {
      if n.Selectable && !t.Content.StartsWith(n.Content, StringComparison.Ordinal) {
        n.Anchor = 0
        n.Caret = 0
      }
      n.Content = t.Content
      TextLayouts.Invalidate(n, retainContentCache: !rangeChange.Changed)
      MarkEffects(ReconcileEffects.Content)
      MarkEffects(ReconcileEffects.Layout)
      MarkEffects(ReconcileEffects.Paint)
    } else if rangeChange.Changed {
      if rangeChange.FlowChanged {
        TextLayouts.Invalidate(n)
        MarkEffects(ReconcileEffects.Layout)
      } else {
        TextLayouts.RefreshRich(n)
      }
      MarkEffects(ReconcileEffects.Paint)
    }
  }

  internal func mountEditor(t TextEditor) Node {
    let n = Node{ Kind: NodeKind.Editor, Key: t.Key }
    reconcileEditor(n, t, true)
    return n
  }

  internal func diffEditor(n Node, t TextEditor) Node {
    if !canReuseNode(n, t) { return replace(n, t) }
    reconcileEditor(n, t, false)
    return n
  }

  private func reconcileEditor(n Node, t TextEditor, initial bool) {
    let layers = t.LayerValues
    applyEditor(n, t, layers, initial)
    let blobs = editorSlotBlobs(layers)
    if initial { mountChildren(n, blobs) } else { diffChildren(n, blobs) }
    applyEditorSlotMetadata(n, layers)
  }

  internal func applyEditor(n Node, t TextEditor, layers []TextPresentationLayer,
    initial bool) {
      applyStyle(n, t, t.Focusable, initial)
      var contentChanged = false
      var paintChanged = false
      var inputChanged = false
      if n.EditorState == nil {
        validateEditorLayerOverlaps(layers)
        n.EditorBinding = TextEditorBinding(n, t.Controller, layers, t.ReadOnly,
          RetainedInvalidated, Owner, t.RichTextLayer)
        contentChanged = true
        paintChanged = true
        inputChanged = true
      } else if let state = n.EditorState {
        if !state.MatchesLayers(layers) { validateEditorLayerOverlaps(layers) }
        state.Apply(layers, t.ReadOnly)
        n.EditorBinding?.SyncRichTextLayer(Owner, t.RichTextLayer, t.ReadOnly)
      }
      if n.EditorReadOnly != t.ReadOnly {
        n.EditorReadOnly = t.ReadOnly
        inputChanged = true
      }
      if n.EditorAcceptsTab != t.AcceptsTab {
        n.EditorAcceptsTab = t.AcceptsTab
        inputChanged = true
      }
      if n.InputOptions != t.InputOptions {
        n.InputOptions = t.InputOptions
        inputChanged = true
      }
      if n.Placeholder != t.Placeholder {
        n.Placeholder = t.Placeholder
        paintChanged = true
      }
      if n.EditorShowLineNumbers != t.ShowLineNumbers {
        n.EditorShowLineNumbers = t.ShowLineNumbers
        contentChanged = true
        paintChanged = true
        inputChanged = true
      }
      if n.EditorOverscanLines != t.OverscanLines {
        n.EditorOverscanLines = t.OverscanLines
        TextEditorLayouts.Invalidate(n)
        contentChanged = true
        paintChanged = true
      }
      n.EditorOnChange = t.OnChange
      n.EditorOnSubmit = t.OnSubmit
      if contentChanged {
        TextEditorLayouts.Invalidate(n)
        MarkEffects(ReconcileEffects.Content)
        MarkEffects(ReconcileEffects.Layout)
      }
      if paintChanged {
        n.BumpScenePaintVersion()
        MarkEffects(ReconcileEffects.Paint)
      }
      if inputChanged { MarkEffects(ReconcileEffects.Input) }
    }

  private func isEditorSlot(projection TextPresentationProjection) bool ->
    (projection.Kind == TextProjectionKind.InlineSlot || projection.Kind == TextProjectionKind.BlockSlot)
      && projection.Content != nil

  private func editorSlotBlobs(layers []TextPresentationLayer) IList[Blob] {
    let result = List[Blob]()
    for layer in layers {
      for projection in layer.ReadProjections() {
        if !isEditorSlot(projection) { continue }
        result.Add(Container() {
          .Key: textEditorSlotKey(layer, projection),
          .Position: PositionType.Absolute,
          projection.Content!!,
        })
      }
    }
    return result
  }

  private func applyEditorSlotMetadata(n Node, layers []TextPresentationLayer) {
    var childIndex int32 = 0
    for layer in layers {
      for projection in layer.ReadProjections() {
        if !isEditorSlot(projection) { continue }
        if childIndex >= n.Children.Count { return }
        let child = n.Children[childIndex]
        child.EditorSlotRange = projection.Range
        child.EditorSlotKey = textEditorSlotKey(layer, projection)
        child.EditorSlotBlock = projection.Kind == TextProjectionKind.BlockSlot
        childIndex++
      }
    }
  }

  internal func applyEntry(n Node, t TextEntry, initial bool) {
    applyStyle(n, t, t.Focusable, initial)
    var paintChanged = false
    if n.EditorReadOnly != t.ReadOnly {
      n.EditorReadOnly = t.ReadOnly
      paintChanged = true
      MarkEffects(ReconcileEffects.Input | ReconcileEffects.Accessibility)
    }
    if n.InputOptions != t.InputOptions {
      n.InputOptions = t.InputOptions
      MarkEffects(ReconcileEffects.Input)
    }
    let password = t.Password || t.InputOptions?.Purpose == InputPurpose.Password
    if n.Password != password {
      n.Password = password
      MarkEffects(ReconcileEffects.Accessibility)
      paintChanged = true
    }
    if n.Placeholder != t.Placeholder {
      n.Placeholder = t.Placeholder
      paintChanged = true
    }
    n.OnChange = t.OnChange
    n.OnSubmit = t.OnSubmit
    if let controlled = t.Value {
      if n.Focused {
        let changed = if let owner = Owner {
          owner.SyncControlledEntry(n, controlled)
        } else {
          TextInput.ReplaceEntryValue(n, controlled)
        }
        if changed {
          MarkEffects(ReconcileEffects.Content)
          paintChanged = true
        }
      } else if n.Buffer != controlled {
        n.EntryHistory = nil
        n.Buffer = controlled
        if n.Caret > n.Buffer.Length { n.Caret = n.Buffer.Length }
        if n.Anchor > n.Buffer.Length { n.Anchor = n.Buffer.Length }
        MarkEffects(ReconcileEffects.Content)
        paintChanged = true
      }
    } else if initial {
      let initialText = t.DefaultValue ?? ""
      if n.Buffer != initialText {
        n.EntryHistory = nil
        n.Buffer = initialText
        n.Caret = initialText.Length
        n.Anchor = initialText.Length
        MarkEffects(ReconcileEffects.Content)
        paintChanged = true
      }
    }
    if paintChanged {
      n.BumpScenePaintVersion()
      MarkEffects(ReconcileEffects.Paint)
    }
  }

  internal func Diff(n Node, b Blob) Node {
    let previousDepth = enterTree(n.Parent)
    let outer = operationDepth == 0
    if outer && !recyclingRow {
      rememberStyleRetryRoot(n)
    }
    operationDepth++
    var completed = false
    try {
      let result = diffCore(n, b)
      if outer && !DeferStyleFlush {
        FlushStyles()
      }
      completed = true
      return result
    } finally {
      operationDepth--
      treeDepth = previousDepth
      if outer && !completed {
        DiscardStyles()
      }
    }
  }

  private func rememberStyleRetryRoot(n Node) {
    var root = n
    while let parent = root.Parent {
      root = parent
    }
    if let current = styleRetryRoot {
      if current == root {
        return
      }
    }
    styleRetryRoot = root
  }

  private func diffKeyedHit(n Node, b Blob) Node {
    let prior = deferredRetirement
    deferredRetirement = n
    try {
      return Diff(n, b)
    } finally {
      deferredRetirement = prior
    }
  }

  private func rebindRetainedContext(n Node, binding Cell? = nil) Node {
    let contextVersion = Context?.LineageVersion ?? 0uL
    if binding == nil && n.Context == Context && n.ContextVersion == contextVersion { return n }
    let previous = Context
    try {
      if let cell = binding ?? n.Fiber {
        if binding == nil { cell.BindContext(Context, Owner) }
        if cell.HasDirtyFor(LayoutCause.None) { return RebuildFiber(n, cell) }
        var producer = cell
        while let child = producer.directChild { producer = child }
        Context = producer.outgoingContext
      }
      n.Context = Context
      n.ContextVersion = Context?.LineageVersion ?? 0uL
      if binding == nil && n.Fiber == nil && !n.HasContextDependentSubtree { return n }
      Virtualization.State(n)?.BindContext(Context, Owner, n.CallbackOwner)
      for index in 0 ... n.Children.Count {
        let old = n.Children[index]
        let child = rebindRetainedContext(old)
        if child != old {
          child.Parent = n
          n.Children[index] = child
          markStructure()
        }
      }
      return n
    } finally { Context = previous }
  }

  private func diffCore(n Node, b Blob) Node {
    b.Freeze()
    if recyclingRow { n.Key = b.Key }
    if !recyclingRow && n.Fiber == nil && Object.ReferenceEquals(n.RetainedBlob, b)
      && pendingHandleMoves?.ContainsKey(n) != true {
      if !n.HasDynamicDescendant && !n.HasContextDependentSubtree {
        n.Context = Context
        n.ContextVersion = Context?.LineageVersion ?? 0uL
        return n
      }
      if n.Context == Context && n.ContextVersion == (Context?.LineageVersion ?? 0uL) {
        if !n.HasDynamicDescendant {
          return n
        }
        if let children = staticBlobChildren(b) && children.Count == n.Children.Count {
          var hasDynamic = false
          var hasContextDep = n.Kind == NodeKind.Image
          var childrenChanged = false
          for i in 0 ... n.Children.Count {
            let prior = n.Children[i]
            if !prior.HasDynamicDescendant {
              if prior.HasContextDependentSubtree { hasContextDep = true }
              continue
            }
            let child = Diff(prior, children[i])
            if child != prior {
              markStructure()
              childrenChanged = true
            }
            child.Parent = n
            n.Children[i] = child
            if child.HasDynamicDescendant { hasDynamic = true }
            if child.HasContextDependentSubtree { hasContextDep = true }
          }
          if childrenChanged {
            FlexLayoutEngine.Invalidate(n)
            Stacking.InvalidateStructure(n)
          }
          n.HasDynamicDescendant = hasDynamic
          n.HasContextDependentSubtree = hasDynamic || hasContextDep
          return n
        }
      }
    }
    if b.Kind == BlobKind.VirtualRetained {
      if n.Retired || n.Key != b.Key {
        throw InvalidOperationException("Retained virtual item does not match the mounted node")
      }
      return rebindRetainedContext(n)
    }
    if n.Fiber != nil && b.Kind != BlobKind.Cell {
      let replacement = replace(n, b)
      NodeLifecycle.DisposeTree(n)
      markStructure()
      return replacement
    }
    let result = switch b.Kind {
      case BlobKind.Virtual: diffVirtual(n, cast[Virtual](b))
      case BlobKind.Portal: diffPortal(n, cast[Portal](b))
      case BlobKind.Button: diffBox(n, cast[Element](b), cast[Button](b).Children)
      case BlobKind.Container: diffBox(n, cast[Element](b), cast[Element](b).GetChildren())
      case BlobKind.Text, BlobKind.TextEntry, BlobKind.Shape, BlobKind.Image, BlobKind.GpuSurface: diffLeaf(n, cast[Element](b))
      case BlobKind.Svg: diffSvg(n, cast[Svg](b))
      case BlobKind.TextEditor: diffEditor(n, cast[TextEditor](b))
      case BlobKind.Cell: expandCellAt(n, b, n.Fiber, nil)
      case _: throw NotSupportedException("Reconciler.Diff: unhandled Blob kind " + b.GetType().Name)
    }
    if b.Kind != BlobKind.Cell {
      reconcileSparseState(result, b)
    }
    recordRetainedBlob(result, b)
    if result != n {
      if deferredRetirement != n {
        NodeLifecycle.DisposeTree(n)
      }
      markStructure()
    }
    return result
  }

  private func isStaticRetainableBlob(b Blob) bool {
    if let el = b as Element && el.HasElementHandle { return false }
    return switch b.Kind {
      case BlobKind.Container, BlobKind.Button, BlobKind.Text: true
      case BlobKind.Shape: cast[Shape](b).Draw == nil && cast[Shape](b).Stroke?.Dashes == nil
      case BlobKind.Svg: cast[Svg](b).Source?.HasPlaybackTracks != true
      case _: false
    }
  }

  private func staticBlobChildren(b Blob) IList[Blob]? -> switch b.Kind {
    case BlobKind.Container, BlobKind.Button: cast[Element](b).FreezeChildren()
    case _: nil
  }

  private func recordRetainedBlob(n Node, b Blob) {
    if b.Kind == BlobKind.Cell {
      n.HasDynamicDescendant = true
      n.HasContextDependentSubtree = true
      return
    }
    if !isStaticRetainableBlob(b) {
      n.RetainedBlob = nil
      n.HasDynamicDescendant = true
      n.HasContextDependentSubtree = true
      return
    }
    var hasDynamic = false
    var hasContextDep = n.Kind == NodeKind.Image
    for i in 0 ... n.Children.Count {
      let child = n.Children[i]
      if child.HasDynamicDescendant { hasDynamic = true }
      if child.HasContextDependentSubtree { hasContextDep = true }
      if hasDynamic && hasContextDep { break }
    }
    n.RetainedBlob = b
    n.HasDynamicDescendant = hasDynamic
    n.HasContextDependentSubtree = hasDynamic || hasContextDep
  }

  private func reconcileSparseState(n Node, b Blob) {
    if let el = b as Element {
      if el.HasElementHandle || n.HasElementHandle || pendingHandleMoves?.ContainsKey(n) == true {
        syncElementHandle(n, el.Handle)
      }
      if el.HasSparseInputState || n.HasSparseInputState {
        if InputMetadata.Sync(n, el) {
          MarkEffects(ReconcileEffects.Input)
        }
      }
      if el.HasAccessibility || n.HasAccessibilityDeclaration {
        if AccessibilityMetadata.Sync(n, el) {
          MarkEffects(ReconcileEffects.Accessibility)
        }
      }
    }
    if b.HasLayoutTraits || n.HasLayoutTraits {
      if LayoutTraits.Sync(n, b) {
        if let parent = n.Parent {
          if let custom = parent.RetainedCustomLayout { custom.ChildInvalidated() }
          FlexLayoutEngine.Invalidate(parent)
        }
        MarkEffects(ReconcileEffects.Layout | ReconcileEffects.Paint)
      }
    }
  }

  private func collectCellSlotTraits(cell Cell) object? {
    var merged = cell.slotLayoutTraits
    var child = cell.directChild
    while let current = child {
      merged = LayoutTraits.Merge(merged, current.slotLayoutTraits)
      child = current.directChild
    }
    return merged
  }

  private func syncCellSlotTraits(n Node, cell Cell) {
    let merged = collectCellSlotTraits(cell)
    if merged != nil || n.SlotLayoutTraitValues != nil {
      if LayoutTraits.SyncSlot(n, merged) {
        if let parent = n.Parent {
          if let custom = parent.RetainedCustomLayout { custom.ChildInvalidated() }
          FlexLayoutEngine.Invalidate(parent)
        }
        MarkEffects(ReconcileEffects.Layout | ReconcileEffects.Paint)
      }
    }
  }

  private func replace(n Node, b Blob) Node {
    let previous = ElementHandles.Detach(n)
    try {
      return mountCore(b)
    } catch (_ Exception) {
      if let handle = previous {
        ElementHandles.Bind(n, handle, Owner)
      }
      rethrow
    }
  }

  internal func createCell(e Blob) Cell {
    var environment = ContextEnvironment.Current
    environment.CallbackCell = e.CallbackOwner
    let previous = ContextEnvironment.Enter(environment)
    try {
      let cell = e.CreateCell()
      if Object.ReferenceEquals(cell, nil) {
        throw InvalidOperationException("Cell.Mount factory for ${e.DeclaredCellType.Name} returned nil: return a fresh Cell instance from the factory.")
      }
      cell.ClaimMount(cell.GetType())
      return cell
    } finally { ContextEnvironment.Current = previous }
  }

  private func cellMatches(old Cell, e Blob) bool -> e.MatchesCell(old)

  internal func expandCellAt(existing Node?, e Blob, prior Cell?, owner Cell?) Node {
    let reused Cell? = if let old = prior && cellMatches(old, e) { old } else { nil }

    if let cell = reused {
      cell.slotLayoutTraits = LayoutTraits.SnapshotOrNil(e.Rare?.LayoutTraits)
      if let pump = Pump {
        cell.BindPump(pump)
      }
      cell.SetRetainedMotionInvalidation(RetainedInvalidated)
      cell.SetRebuildSubmission(nil)
      let frameChanged = cell.incomingContext != Context || cell.incomingContextVersion != (Context?.LineageVersion ?? 0uL)
      configureCell(cell, e)
      cell.SetRebuildSubmission(CellInvalidated)

      if existing != nil && (!cell.IsDirty() || !cell.IsDirtyFor(CauseFilter)) {
        trackContext(cell, true)
        if let child = cell.directChild {
          if child.HasDirtyFor(CauseFilter) {
            let rebuilt = rebuildMounted(existing, child, cell)
            if owner == nil { syncCellSlotTraits(rebuilt, cell) }
            return rebuilt
          }
        }
        let retained = if frameChanged { rebindRetainedContext(existing, cell) } else { existing }
        if let parent = owner {
          parent.directChild = cell
        } else {
          retained.Fiber = cell
          syncCellSlotTraits(retained, cell)
        }
        return retained
      }
      return rebuildMounted(existing, cell, owner)
    }

    let fresh = createCell(e)
    fresh.mountKey = e.Key
    fresh.slotLayoutTraits = LayoutTraits.SnapshotOrNil(e.Rare?.LayoutTraits)
    if let pump = Pump {
      fresh.BindPump(pump)
    }
    fresh.SetRetainedMotionInvalidation(RetainedInvalidated)
    try {
      fresh.SetRebuildSubmission(nil)
      configureCell(fresh, e)
      fresh.SetRebuildSubmission(CellInvalidated)

      let result = rebuildMounted(existing, fresh, owner)
      if let old = prior {
        old.DisposeMounted()
      }
      return result
    } catch (_ Exception) {
      fresh.DisposeMounted()
      rethrow
    }
  }

  private func mountOrDiffCellInner(existing Node?, cell Cell, inner Blob, ref detached Node?) Node {
    if inner.Kind == BlobKind.Cell {
      return expandCellAt(existing, inner, cell.directChild, cell)
    }
    if let direct = cell.directChild {
      cell.directChild = nil
      direct.DisposeMounted()
    }
    var result Node
    if let n = existing {
      n.Fiber = nil
      detached = n
      n.Key = recyclingRow ? inner.Key : cell.outputKey
      result = Diff(n, inner)
    } else {
      result = Mount(inner)
    }
    cell.outputKey = inner.Key
    return result
  }

  internal func rebuildMounted(existing Node?, cell Cell, owner Cell?) Node {
    let previousDepth = enterTree(existing?.Parent)
    let slotKey = existing?.Key
    let top = existing?.Fiber
    let previousContext = Context
    let previousCell = expandingCell
    expandingCell = cell
    let previousOrigin = LayoutOrigin.Current
    let cause = cell.DirtyCause
    if cause != LayoutCause.None { LayoutOrigin.Current = cause }

    cell.ClearDirty()
    var completed = false
    var detached Node? = nil
    try {
      var result Node
      try {
        let inner = renderCell(cell)
        trackContext(cell)
        Context = cell.outgoingContext
        result = mountOrDiffCellInner(existing, cell, inner, ref detached)
      } catch (error Exception) {
        if !Object.ReferenceEquals(lastError, error) {
          lastError = error
          lastErrorSource = cell
        }
        if !cell.OverridesOnError || cell.inErrorFallback || cell.caughtError != nil {
          rethrow
        }
        let source = Object.ReferenceEquals(lastError, error) && lastErrorSource != nil ? lastErrorSource!! : cell
        cell.caughtError = error
        cell.caughtSource = source
        cell.inErrorFallback = true
        try {
          let fallback = renderCell(cell)
          trackContext(cell)
          Context = cell.outgoingContext
          let fallbackTarget = if let d = detached && !d.Retired { d }
            else if let ex = existing && !ex.Retired { ex }
            else { nil }
          result = mountOrDiffCellInner(fallbackTarget, cell, fallback, ref detached)
        } finally {
          cell.inErrorFallback = false
        }
      }

      if let parent = owner {
        parent.directChild = cell
        result.Fiber = top
        result.Key = slotKey
      } else {
        result.Fiber = cell
        result.Key = cell.mountKey
        syncCellSlotTraits(result, cell)
      }
      result.HasDynamicDescendant = true
      result.HasContextDependentSubtree = true
      cell.AttachMount(result, owner)
      if let retained = result.Fiber {
        retained.RefreshDirectMounts(result)
      }
      if let attachment = cell as AccessibilityAttachmentCell { attachment.Register(attachmentRegistry()) }
      if owner == nil {
        syncNodeThemeScope(result, existing == nil)
      }
      completed = true
      return result
    } finally {
      Context = previousContext
      expandingCell = previousCell
      LayoutOrigin.Current = previousOrigin
      treeDepth = previousDepth
      if !completed {
        cell.contextReader?.Cancel()
        if let prior = detached {
          if !prior.Retired {
            if prior.Fiber == nil {
              prior.Fiber = top
            }
            prior.Key = slotKey
          }
        }
        cell.DirtyCause = LayoutOrigin.Combine(cell.DirtyCause, cause)
        cell.RestoreDirtyAndSubmit()
      }
    }
  }

  private func syncNodeThemeScope(n Node, initial bool) {
    var deepestScope ThemeScopeProvider? = nil
    var cursor = n.Fiber
    while let current = cursor {
      if let provider = current as ThemeScopeProvider {
        provider.AttachResolver(Res)
        deepestScope = provider
      }
      cursor = current.directChild
    }
    if let provider = deepestScope {
      let wasScoped = n.HasThemeScope
      let prevTheme = n.DeclaredTheme
      n.HasThemeScope = true
      n.DeclaredTheme = provider.DeclaredTheme
      n.ThemeTransition = provider.Transition
      if !wasScoped {
        if initial {
          n.StyleDeclarationsDirty = true
          invalidateStyle(n, true)
        } else {
          Res.ApplySubtreeThemeChange(n, provider.Transition)
        }
        MarkEffects(ReconcileEffects.Style)
      } else if !Object.ReferenceEquals(prevTheme, provider.DeclaredTheme) {
        Res.ApplySubtreeThemeChange(n, provider.Transition)
        MarkEffects(ReconcileEffects.Style)
      }
    } else if n.HasThemeScope {
      n.HasThemeScope = false
      n.DeclaredTheme = nil
      n.ThemeTransition = nil
      Res.ApplySubtreeThemeChange(n, nil)
      MarkEffects(ReconcileEffects.Style)
    }
  }

  private func retryStyles(n Node) {
    if n.Retired {
      return
    }
    Res.Invalidate(n, false)
    for child in n.Children {
      retryStyles(child)
    }
  }

  internal func RebuildFiber(n Node, cell Cell) Node {
    let outer = operationDepth == 0
    if outer {
      rememberStyleRetryRoot(n)
    }
    operationDepth++
    let previousDepth = treeDepth
    treeDepth = 0
    try {
      return rebuildDirty(n, cell, nil)
    } finally {
      operationDepth--
      treeDepth = previousDepth
    }
  }

  internal func rebuildDirty(n Node, cell Cell, owner Cell?) Node {
    if cell.IsDirtyFor(CauseFilter) {
      return rebuildMounted(n, cell, owner)
    }
    if let child = cell.directChild {
      if child.HasDirtyFor(CauseFilter) {
        let rebuilt = rebuildDirty(n, child, cell)
        if owner == nil { syncCellSlotTraits(rebuilt, cell) }
        return rebuilt
      }
    }
    return n
  }

  internal func applyShape(n Node, s Shape, initial bool) {
    if let strokeStart = s.StrokeStart, let strokeEnd = s.StrokeEnd {
      if strokeStart > strokeEnd { throw ArgumentOutOfRangeException("StrokeStart") }
    } else if let strokeStart = s.StrokeStart {
      if strokeStart > 1.0 { throw ArgumentOutOfRangeException("StrokeStart") }
    }
    if s.Stroke?.Paint.Gradient != nil {
      throw NotSupportedException("Gradient Shape strokes are not supported")
    }
    applyStyleEntries(n, s, s.PaintEntries(), s.Focusable, initial)
    var contentChanged = false
    var layoutChanged = false
    var paintChanged = false
    var hitGeometryChanged = false
    if let draw = s.Draw {
      let drawChanged = initial || !Object.Equals(n.ShapePainterDraw, draw)
      n.ShapePainterDraw = draw
      let painter = n.ShapePainter ?? Painter()
      n.ShapePainter = painter
      painter.BindOwner(Owner, RetainedInvalidated)
      if !n.ShapePath.Equals(VectorPath.Empty) {
        n.ShapePath = VectorPath.Empty
        FlexLayoutEngine.Invalidate(n)
        layoutChanged = true
      }
      if drawChanged {
        contentChanged = true
        paintChanged = true
        hitGeometryChanged = true
      }
    } else {
      if n.ShapePainterDraw != nil {
        n.ShapePainterDraw = nil
        n.ShapePainter?.Dispose()
        n.ShapePainter = nil
        contentChanged = true
        paintChanged = true
        hitGeometryChanged = true
      }
      if !n.ShapePath.Equals(s.Path) {
        n.ShapePath = s.Path
        FlexLayoutEngine.Invalidate(n)
        contentChanged = true
        layoutChanged = true
        paintChanged = true
        hitGeometryChanged = true
      }
    }
    if n.ShapeStrokeInset != s.StrokeInset {
      n.ShapeStrokeInset = s.StrokeInset
      paintChanged = true
      hitGeometryChanged = true
    }
    if contentChanged {
      MarkEffects(ReconcileEffects.Content)
    }
    if layoutChanged {
      MarkEffects(ReconcileEffects.Layout)
    }
    if paintChanged {
      n.BumpScenePaintVersion()
      MarkEffects(ReconcileEffects.Paint)
    }
    if hitGeometryChanged {
      MarkEffects(ReconcileEffects.Input)
    }
  }

  internal func applyImage(n Node, i Image, initial bool) {
    applyStyle(n, i, i.Focusable, initial)
    let sourceChanged = initial || n.ImageSource != i.Source
    if !sourceChanged {
      if let binding = ImageLayouts.Binding(n) {
        if binding.PixelsPerUnit != i.PixelsPerUnit {
          ImageLayouts.ApplySource(n, i.Source!!, n.ImageFit, ImageCompleted, Owner, i.PixelsPerUnit)
          MarkEffects(ReconcileEffects.Layout | ReconcileEffects.Paint)
        }
      }
    }
    if sourceChanged {
      if let source = i.Source {
        ImageLayouts.ApplySource(n, source, n.ImageFit, ImageCompleted, Owner, i.PixelsPerUnit, i.KeepPreviousWhilePending)
      } else {
        ImageLayouts.Dispose(n)
      }
      n.BumpScenePaintVersion()
      MarkEffects(ReconcileEffects.Content)
      MarkEffects(ReconcileEffects.Layout)
      MarkEffects(ReconcileEffects.Paint)
    }
    let binding = ImageLayouts.Binding(n)
    if let current = binding { current.Declaration = i }
    let content = if binding?.AcceptedFailed == true { i.Fallback }
      else if binding?.AcceptedComplete == false && binding?.RetainedFallback == nil { i.Placeholder } else { nil }
    if let child = content {
      diffChildren(n, []Blob{Container{Width: Length.Percent(100.0), Height: Length.Percent(100.0),
        OverflowX: Overflow.Hidden, OverflowY: Overflow.Hidden, child}})
    } else if n.Children.Count > 0 {
      diffChildren(n, Array.Empty[Blob]())
    }
  }

  internal func RefreshImageContent(n Node, image Image) {
    let previousDepth = enterTree(n.Parent)
    operationDepth++
    var completed = false
    try {
      applyImage(n, image, false)
      FlushStyles()
      completed = true
    } finally {
      operationDepth--
      treeDepth = previousDepth
      if !completed { DiscardStyles() }
    }
  }

  internal func mountSvg(v Svg) Node {
    let n = Node{ Kind: NodeKind.Container, Key: v.Key }
    applySvg(n, v, true)
    return n
  }

  internal func diffSvg(n Node, v Svg) Node {
    if !canReuseNode(n, v) { return replace(n, v) }
    applySvg(n, v, false)
    return n
  }

  internal func applySvg(n Node, v Svg, initial bool) {
    applyStyle(n, v, v.Focusable, initial)
    let state = VectorLayouts.Ensure(n)
    let source = v.Source?.Asset
    let nextW = source != nil ? float32(source.ViewBoxWidth) : 0.0F
    let nextH = source != nil ? float32(source.ViewBoxHeight) : 0.0F
    if n.ImageIntrinsicWidth != nextW || n.ImageIntrinsicHeight != nextH {
      n.ImageIntrinsicWidth = nextW
      n.ImageIntrinsicHeight = nextH
      FlexLayoutEngine.Invalidate(n)
      MarkEffects(ReconcileEffects.Layout | ReconcileEffects.Paint)
    }
    let contentChanged = initial || !Object.ReferenceEquals(state.Source, source) || state.Fit != v.Fit
    if contentChanged {
      state.DisposePlayer()
      state.DisposeTextNodes()
      state.Source = source
      state.Fit = v.Fit
      state.Playing = v.Playing
      if let asset = source && asset.HasPlaybackTracks {
        let player = VectorAnimationPlayer(n, asset, RetainedInvalidated)
        state.Player = player
        player.Configure(Pump, v.Playing)
      }
      if n.Children.Count > 0 {
        diffChildren(n, Array.Empty[Blob]())
      }
      n.BumpScenePaintVersion()
      MarkEffects(ReconcileEffects.Content | ReconcileEffects.Paint)
    } else if state.Playing != v.Playing {
      state.Playing = v.Playing
      state.Player?.Configure(Pump, v.Playing)
    } else if let player = state.Player {
      player.Configure(Pump, v.Playing)
    }
  }

  internal func applyGpuSurface(n Node, s GpuSurface, initial bool) {
    applyStyle(n, s, s.Focusable, initial)
    let sessionChanged = initial || !Object.ReferenceEquals(GpuSurfaceLayouts.Session(n), s.Session)
    let fitChanged = n.ImageFit != s.Fit
    if sessionChanged {
      if let session = s.Session {
        GpuSurfaceLayouts.ApplySession(n, session, s.Fit, ImageCompleted, Owner)
      } else {
        GpuSurfaceLayouts.Dispose(n)
      }
      n.BumpScenePaintVersion()
      MarkEffects(ReconcileEffects.Content)
      MarkEffects(ReconcileEffects.Layout)
      MarkEffects(ReconcileEffects.Paint)
    } else if fitChanged {
      n.ImageFit = s.Fit
      n.BumpScenePaintVersion()
      MarkEffects(ReconcileEffects.Paint)
    }
    let binding = GpuSurfaceLayouts.Binding(n)
    if let current = binding {
      current.Declaration = s
      MarkEffects(GpuSurfaceLayouts.ApplyScaling(n, current, s.PixelsPerUnit,
        s.Sampling == GpuSurfaceSampling.Nearest))
    }
    let content = if binding?.Frame == nil { s.Fallback } else { nil }
    if let child = content {
      diffChildren(n, []Blob{Container{Width: Length.Percent(100.0), Height: Length.Percent(100.0),
        OverflowX: Overflow.Hidden, OverflowY: Overflow.Hidden, child}})
    } else if n.Children.Count > 0 {
      diffChildren(n, Array.Empty[Blob]())
    }
  }

  internal func RefreshGpuSurfaceContent(n Node, surface GpuSurface) {
    let previousDepth = enterTree(n.Parent)
    operationDepth++
    var completed = false
    try {
      applyGpuSurface(n, surface, false)
      FlushStyles()
      completed = true
    } finally {
      operationDepth--
      treeDepth = previousDepth
      if !completed { DiscardStyles() }
    }
  }

  internal func diffPortal(n Node, p Portal) Node {
    if !canReuseNode(n, p) { return replace(n, p) }
    applyPortal(n, p, false)
    diffChildren(n, p.Children)
    return n
  }

  private func applyPortal(n Node, p Portal, initial bool, hitTestSelf bool = false) {
    if !validPortalPlacement(p.Placement) {
      throw ArgumentOutOfRangeException("Placement")
    }
    if let rect = p.AnchorRect {
      if !validPortalRect(rect) { throw ArgumentOutOfRangeException("AnchorRect") }
    }
    if let rect = p.CollisionBounds {
      if !validPortalRect(rect) { throw ArgumentOutOfRangeException("CollisionBounds") }
    }
    if CustomLayouts.Configure(n, p.Layout) { MarkEffects(ReconcileEffects.Layout) }
    let hasDismiss = p.OnDismiss != nil
    let options FocusScopeOptions? = if let explicitScope = p.FocusScope {
      explicitScope
    } else if hasDismiss {
      Portals.DefaultScopeOptions
    } else {
      nil
    }
    let previous = Portals.State(n)
    let scopeChanged = (previous?.Options == nil) != (options == nil)
      || previous?.Options?.Modal != options?.Modal
      || previous?.Options?.RestoreFocus != options?.RestoreFocus
      || previous?.Options?.InitialFocus != options?.InitialFocus
      || (previous?.Dismiss != nil) != hasDismiss
    let portalHitTestSelf = p.HasAuthoredHitTestSelf ? p.AuthoredHitTestSelf : hitTestSelf
    applyStyle(n, p, p.Focusable || options != nil, initial, portalHitTestSelf, options == nil && p.TabStop)
    Portals.Configure(n, options, p.OnDismiss, Portals.State(n)?.Scrim)
    let portalScrim = if let explicitScrim = p.Scrim { explicitScrim } else { n.PortalScrimColor }
    let scrimEff = Portals.SyncScrim(n, portalScrim, options?.Modal == true, Context)
    if scrimEff != ReconcileEffects.None { MarkEffects(scrimEff) }
    if !initial && scopeChanged {
      MarkEffects(ReconcileEffects.Input | ReconcileEffects.Accessibility)
    }
    let prevHideClipped = n.PortalBounds?.HideWhenAnchorClipped == true
    if n.PortalAnchor != p.Anchor || n.PortalPlacement != p.Placement
      || n.PortalBounds?.AnchorRect != p.AnchorRect
      || n.PortalBounds?.CollisionBounds != p.CollisionBounds
      || prevHideClipped != p.HideWhenAnchorClipped {
      n.PortalAnchor = p.Anchor
      n.PortalPlacement = p.Placement
      if p.AnchorRect != nil || p.CollisionBounds != nil || p.HideWhenAnchorClipped {
        let bounds = n.PortalBounds ?? PortalPlacementBounds{}
        bounds.AnchorRect = p.AnchorRect
        bounds.CollisionBounds = p.CollisionBounds
        bounds.HideWhenAnchorClipped = p.HideWhenAnchorClipped
        n.PortalBounds = bounds
      } else {
        n.PortalBounds = nil
      }
      n.PortalAnchorResolved = false
      n.PortalPlacementHidden = p.Anchor != nil
      n.PortalAnchorClipped = false
      if !initial {
        MarkEffects(ReconcileEffects.Layout | ReconcileEffects.Paint
          | ReconcileEffects.Input | ReconcileEffects.Accessibility)
      }
    }
  }

  private func validPortalRect(rect ElementRect) bool ->
    Single.IsFinite(float32(rect.X)) && Single.IsFinite(float32(rect.Y))
      && Single.IsFinite(float32(rect.Width)) && Single.IsFinite(float32(rect.Height))
      && rect.Width >= 0.0 && rect.Height >= 0.0

  internal func diffChildren(n Node, blobs IList[Blob]) {
    if styleRetryRoot == nil { rememberStyleRetryRoot(n) }
    if n.Children.Count == 0 && blobs.Count == 0 { return }
    if !recyclingRow && n.Children.Count == 1 && blobs.Count == 1 {
      let b0 = blobs[0]
      let c0 = n.Children[0]
      if let el0 = b0 as Element && el0.HasElementHandle && el0.Handle == nil {
        throw InvalidOperationException("Element has no ElementHandle")
      }
      if b0.Key == c0.Key {
        let child = Diff(c0, b0)
        child.Parent = n
        n.Children[0] = child
        if child != c0 {
          markStructure()
          FlexLayoutEngine.Invalidate(n)
          Stacking.InvalidateStructure(n)
        }
        return
      }
    }
    if !recyclingRow && n.Children.Count == blobs.Count && blobs.Count > 1 {
      var sameOrder = true
      var anyKey = false
      var anyHandle = false
      for i in 0 ... blobs.Count {
        let b = blobs[i]
        let key = b.Key
        if key != nil { anyKey = true }
        if let el = b as Element && el.HasElementHandle {
          anyHandle = true
          break
        }
        if n.Children[i].Key != key {
          sameOrder = false
          break
        }
      }
      if sameOrder && !anyHandle {
        if !anyKey {
          diffUnkeyedChildren(n, blobs)
        } else {
          diffKeyedChildren(n, blobs, keyedScratch(), false)
        }
        return
      }
    }
    let scratch = keyedScratch()
    let hasKeys = validateChildren(blobs, scratch, expandingCell)
    if recyclingRow {
      for i in 0 ... Math.Min(n.Children.Count, blobs.Count) {
        n.Children[i].Key = blobs[i].Key
      }
    }
    if !hasKeys {
      diffUnkeyedChildren(n, blobs)
    } else {
      diffKeyedChildren(n, blobs, scratch, childOrderChanged(n.Children, blobs))
    }
  }

  private func diffUnkeyedChildren(n Node, blobs IList[Blob]) {
    let count = blobs.Count
    let oldCount = n.Children.Count
    var childrenChanged = count != oldCount
    var committed = false

    var nextBuf []?Node
    var retireBuf []?Node
    var retireCount int32
    var extraRetire List[Node]?
    var provisional List[Node]?
    var replacements List[ChildDiffReplacement]?
    var handleReplacements List[ChildDiffHandleReplacement]?

    try {
      if count < oldCount {
        retireCount = oldCount - count
        let buf = ArrayPool[Node].Shared.Rent(retireCount)
        retireBuf = buf
        for i in 0 ... retireCount {
          buf[i] = n.Children[count + i]
        }
      }
      if count > oldCount {
        nextBuf = ArrayPool[Node].Shared.Rent(count)
      }

      for i in 0 ... count {
        let blob = blobs[i]
        var child Node
        if i < oldCount {
          let prior = n.Children[i]
          if canReuseNode(prior, blob) {
            if let cell = prior.Fiber {
              let oldKey = prior.Key
              let oldOutputKey = cell.outputKey
              let oldMountedNode = cell.mountedNode
              let oldMountedOwner = cell.mountedOwner
              let oldRetired = prior.Retired
              let oldHandle = ElementHandles.Current(prior)
              child = diffKeyedHit(prior, blob)
              if child != prior {
                let list = replacements ?? List[ChildDiffReplacement]()
                replacements = list
                list.Add(ChildDiffReplacement{
                  Old: prior,
                  Replacement: child,
                  Cell: cell,
                  OldKey: oldKey,
                  OldOutputKey: oldOutputKey,
                  OldMountedNode: oldMountedNode,
                  OldMountedOwner: oldMountedOwner,
                  OldRetired: oldRetired,
                  OldHandle: oldHandle,
                })
                let retireList = extraRetire ?? List[Node]()
                extraRetire = retireList
                retireList.Add(prior)
              }
            } else {
              child = Diff(prior, blob)
            }
            if child != prior {
              markStructure()
              childrenChanged = true
            }
          } else {
            let oldHandle = ElementHandles.Current(prior)
            child = replace(prior, blob)
            if let handle = oldHandle {
              let list = handleReplacements ?? List[ChildDiffHandleReplacement]()
              handleReplacements = list
              list.Add(ChildDiffHandleReplacement{ Old: prior, OldHandle: handle })
            }
            let provList = provisional ?? List[Node]()
            provisional = provList
            provList.Add(child)
            let retireList = extraRetire ?? List[Node]()
            extraRetire = retireList
            retireList.Add(prior)
            markStructure()
            childrenChanged = true
          }
          if let buf = nextBuf {
            buf[i] = child
          } else if child != prior {
            let buf = ArrayPool[Node].Shared.Rent(count)
            nextBuf = buf
            for j in 0 ... i { buf[j] = n.Children[j] }
            buf[i] = child
          }
        } else {
          child = Mount(blob)
          let provList = provisional ?? List[Node]()
          provisional = provList
          provList.Add(child)
          markStructure()
          childrenChanged = true
          nextBuf!![i] = child
        }
      }

      if count < oldCount {
        n.RemoveChildrenRange(count, retireCount)
        markStructure()
      }
      if let buf = nextBuf {
        if count > oldCount {
          let dest = n.EnsureChildren(count)
          for i in 0 ... oldCount {
            let child = buf[i]
            dest[i] = child
            child.Parent = n
          }
          for i in oldCount ... count {
            let child = buf[i]
            dest.Add(child)
            child.Parent = n
          }
        } else {
          for i in 0 ... count {
            let child = buf[i]
            n.Children[i] = child
            child.Parent = n
          }
        }
      } else if recyclingRow {
        for i in 0 ... count {
          n.Children[i].Parent = n
        }
      }
      committed = true
      if childrenChanged {
        FlexLayoutEngine.Invalidate(n)
        Stacking.InvalidateStructure(n)
      }
      if retireCount != 0 || extraRetire != nil {
        let error = disposeTrees(retireBuf, retireCount, extraRetire)
        if let err = error {
          System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(err).Throw()
        }
      }
    } catch (_ Exception) {
      if !committed {
        rollbackReplacements(replacements)
        disposeTrees(nil, 0, provisional)
        rollbackHandleReplacements(handleReplacements)
      }
      rethrow
    } finally {
      if let buf = nextBuf { ArrayPool[Node].Shared.Return(buf, true) }
      if let buf = retireBuf { ArrayPool[Node].Shared.Return(buf, true) }
    }
  }

  private func canReuseNode(n Node, b Blob) bool -> switch b.Kind {
    case BlobKind.VirtualRetained: !n.Retired && n.Key == b.Key
    case BlobKind.Virtual: n.Fiber == nil && n.Kind == NodeKind.Container && !n.IsPortal && n.Key == b.Key
      && (recyclingRow || Virtualization.State(n) != nil)
    case BlobKind.Cell: if recyclingRow && n.Fiber == nil { true }
      else if let cell = n.Fiber {
        cellMatches(cell, b)
      } else { false }
    case BlobKind.Button: n.Fiber == nil && n.Kind == NodeKind.Button && n.Key == b.Key
    case BlobKind.Portal: n.Fiber == nil && n.Kind == NodeKind.Container && n.IsPortal && n.Key == b.Key
    case BlobKind.Container:
      n.Fiber == nil && n.Kind == NodeKind.Container && !n.IsPortal && !n.HasVectorState && n.Key == b.Key
        && Virtualization.State(n) == nil
    case BlobKind.Svg: n.Fiber == nil && n.Kind == NodeKind.Container && n.HasVectorState && n.Key == b.Key
    case BlobKind.Text: n.Fiber == nil && n.Kind == NodeKind.Text && n.Key == b.Key
    case BlobKind.TextEntry: n.Fiber == nil && n.Kind == NodeKind.Entry && n.Key == b.Key
    case BlobKind.TextEditor: n.Fiber == nil && n.Kind == NodeKind.Editor && n.Key == b.Key
      && n.EditorController == cast[TextEditor](b).Controller
    case BlobKind.Shape: n.Fiber == nil && n.Kind == NodeKind.Shape && n.Key == b.Key
    case BlobKind.Image: n.Fiber == nil && n.Kind == NodeKind.Image && !n.HasGpuSurfaceState && n.Key == b.Key
    case BlobKind.GpuSurface: n.Fiber == nil && n.Kind == NodeKind.Image && n.HasGpuSurfaceState && n.Key == b.Key
    case _: false
  }

  private func diffKeyedChildren(n Node, blobs IList[Blob], scratch ChildDiffScratch, orderChanged bool) {
    let virtualState = Virtualization.State(n)
    let virtualRows = FrameRecorder.Current != nil && virtualState != nil
    let count = blobs.Count
    let oldCount = n.Children.Count
    var childrenChanged = orderChanged
    var committed = false

    var matched []?Node?
    var nextBuf []?Node
    var retireBuf []?Node
    var retireCount int32
    var extraRetire List[Node]?
    var provisional List[Node]?
    var replacements List[ChildDiffReplacement]?
    var handleReplacements List[ChildDiffHandleReplacement]?

    try {
      if orderChanged {
        var matchedArr []?Node?
        if count > 0 {
          matchedArr = ArrayPool[Node?].Shared.Rent(count)
          matched = matchedArr
          nextBuf = ArrayPool[Node].Shared.Rent(count)
        }
        var prefix int32 = 0
        while prefix < oldCount && prefix < count && n.Children[prefix].Key == blobs[prefix].Key {
          matchedArr!![prefix] = n.Children[prefix]
          prefix++
        }
        var suffix int32 = 0
        while (oldCount - 1 - suffix) >= prefix && (count - 1 - suffix) >= prefix
          && n.Children[oldCount - 1 - suffix].Key == blobs[count - 1 - suffix].Key {
          matchedArr!![count - 1 - suffix] = n.Children[oldCount - 1 - suffix]
          suffix++
        }
        let oldEnd = oldCount - suffix
        let newEnd = count - suffix
        let oldMid = oldEnd - prefix
        if oldMid == 0 {
          for i in prefix ... newEnd { matchedArr!![i] = nil }
        } else if prefix == newEnd {
          let buf = ArrayPool[Node].Shared.Rent(oldMid)
          retireBuf = buf
          for i in prefix ... oldEnd {
            buf[retireCount] = n.Children[i]
            retireCount++
          }
        } else {
          let keyed = scratch.Keyed
          keyed.Clear()
          let usedOld = ArrayPool[bool].Shared.Rent(oldMid)
          Array.Clear(usedOld, 0, oldMid)
          try {
            for i in prefix ... oldEnd {
              let child = n.Children[i]
              if let key = child.Key { keyed.Add(key, i) }
            }
            for i in prefix ... newEnd {
              let b = blobs[i]
              if let key = b.Key {
                if keyed.TryGetValue(key, out var oldIdx) && !usedOld[oldIdx - prefix] {
                  usedOld[oldIdx - prefix] = true
                  matchedArr!![i] = n.Children[oldIdx]
                } else {
                  matchedArr!![i] = nil
                }
              } else if i < oldEnd && !usedOld[i - prefix] && n.Children[i].Key == nil {
                usedOld[i - prefix] = true
                matchedArr!![i] = n.Children[i]
              } else {
                matchedArr!![i] = nil
              }
            }
            for i in prefix ... oldEnd {
              if !usedOld[i - prefix] {
                let buf = retireBuf ?? ArrayPool[Node].Shared.Rent(oldMid)
                retireBuf = buf
                buf[retireCount] = n.Children[i]
                retireCount++
              }
            }
          } finally {
            keyed.Clear()
            ArrayPool[bool].Shared.Return(usedOld, false)
          }
        }
        markStructure()
      }

      for i in 0 ... count {
        let blob = blobs[i]
        let match Node? = orderChanged ? matched!![i] : n.Children[i]
        var child Node
        if let hit = match {
          if canReuseNode(hit, blob) {
            if let cell = hit.Fiber {
              let oldKey = hit.Key
              let oldOutputKey = cell.outputKey
              let oldMountedNode = cell.mountedNode
              let oldMountedOwner = cell.mountedOwner
              let oldRetired = hit.Retired
              let oldHandle = ElementHandles.Current(hit)
              child = diffKeyedHit(hit, blob)
              if child != hit {
                let list = replacements ?? List[ChildDiffReplacement]()
                replacements = list
                list.Add(ChildDiffReplacement{
                  Old: hit,
                  Replacement: child,
                  Cell: cell,
                  OldKey: oldKey,
                  OldOutputKey: oldOutputKey,
                  OldMountedNode: oldMountedNode,
                  OldMountedOwner: oldMountedOwner,
                  OldRetired: oldRetired,
                  OldHandle: oldHandle,
                })
                let retireList = extraRetire ?? List[Node]()
                extraRetire = retireList
                retireList.Add(hit)
              }
            } else {
              child = Diff(hit, blob)
            }
            if child != hit {
              markStructure()
              childrenChanged = true
            }
            if virtualRows {
              if child == hit { FrameWorkCounters.VirtualReuses++ }
              else { FrameWorkCounters.VirtualMounts++ }
            }
          } else {
            let oldHandle = ElementHandles.Current(hit)
            child = replace(hit, blob)
            if virtualRows { FrameWorkCounters.VirtualMounts++ }
            if let handle = oldHandle {
              let list = handleReplacements ?? List[ChildDiffHandleReplacement]()
              handleReplacements = list
              list.Add(ChildDiffHandleReplacement{ Old: hit, OldHandle: handle })
            }
            let provList = provisional ?? List[Node]()
            provisional = provList
            provList.Add(child)
            let retireList = extraRetire ?? List[Node]()
            extraRetire = retireList
            retireList.Add(hit)
            markStructure()
            childrenChanged = true
          }
        } else {
          child = if let state = virtualState { recycleVirtualRow(state, blob) ?? Mount(blob) } else { Mount(blob) }
          if virtualRows { FrameWorkCounters.VirtualMounts++ }
          let provList = provisional ?? List[Node]()
          provisional = provList
          provList.Add(child)
          markStructure()
          childrenChanged = true
        }

        if orderChanged {
          nextBuf!![i] = child
        } else if let buf = nextBuf {
          buf[i] = child
        } else if child != match {
          let buf = ArrayPool[Node].Shared.Rent(count)
          nextBuf = buf
          for j in 0 ... i { buf[j] = n.Children[j] }
          buf[i] = child
        }
      }

      if orderChanged {
        n.ClearChildren()
        if count > 0 {
          let dest = n.EnsureChildren(count)
          for i in 0 ... count {
            let child = nextBuf!![i]
            dest.Add(child)
            child.Parent = n
          }
        }
      } else if let buf = nextBuf {
        for i in 0 ... count {
          let child = buf[i]
          n.Children[i] = child
          child.Parent = n
        }
      } else if recyclingRow {
        for i in 0 ... count {
          n.Children[i].Parent = n
        }
      }
      committed = true
      if childrenChanged {
        FlexLayoutEngine.Invalidate(n)
        Stacking.InvalidateStructure(n)
      }

      if retireCount != 0 || extraRetire != nil {
        let error = if let state = virtualState {
          retireVirtualRows(state, retireBuf, retireCount, extraRetire)
        } else {
          disposeTrees(retireBuf, retireCount, extraRetire)
        }
        if let err = error {
          System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(err).Throw()
        }
      }
    } catch (_ Exception) {
      if !committed {
        rollbackReplacements(replacements)
        disposeTrees(nil, 0, provisional)
        rollbackHandleReplacements(handleReplacements)
      }
      rethrow
    } finally {
      if let buf = matched { ArrayPool[Node?].Shared.Return(buf, true) }
      if let buf = nextBuf { ArrayPool[Node].Shared.Return(buf, true) }
      if let buf = retireBuf { ArrayPool[Node].Shared.Return(buf, true) }
    }
  }

  private func keyedScratch() ChildDiffScratch {
    if let shared = ChildScratch { return shared }
    fallbackChildScratch ??= ChildDiffScratch()
    return fallbackChildScratch!!
  }
}

internal func validateChildren(blobs IList[Blob], scratch ChildDiffScratch, parent Cell?) bool {
  var hasKeys = false
  var hasHandles = false
  try {
    for i in 0 ... blobs.Count {
      let blob = blobs[i]
      if let key = blob.Key {
        hasKeys = true
        if !scratch.IncomingKeys.Add(key) {
          let childType = if blob.Kind == BlobKind.Cell { blob.DeclaredCellType } else { blob.GetType() }
          throw NotSupportedException("Duplicate key '$key' in ${parent?.GetType().Name ?? "<no Cell>"}.Build child $i (${childType.Name}): assign a stable unique key to each sibling.")
        }
      }
      if let el = blob as Element && el.HasElementHandle {
        guard let handle = el.Handle else {
          throw InvalidOperationException("Element has no ElementHandle")
        }
        hasHandles = true
        if !scratch.IncomingHandles.Add(handle) {
          throw InvalidOperationException("Repeated ElementHandle in ${parent?.GetType().Name ?? "<no Cell>"}.Build child $i (${blob.GetType().Name}): create a separate ElementHandle for each child.")
        }
      }
    }
  } finally {
    if hasKeys { scratch.IncomingKeys.Clear() }
    if hasHandles { scratch.IncomingHandles.Clear() }
  }
  return hasKeys
}

internal func sameStyleEntries(a StyleEntries?, b StyleEntries?) bool {
  if a == b {
    return true
  }
  guard let left = a else {
    return b == nil
  }
  guard let right = b else {
    return false
  }
  if left.Count != right.Count
    || left.FieldMask.Low != right.FieldMask.Low
    || left.FieldMask.High != right.FieldMask.High {
    return false
  }
  if Object.ReferenceEquals(left.Base, right.Base) {
    for i in 0 ... left.LocalCount {
      let leftEntry = left.LocalAt(i)
      let rightEntry = right.LocalAt(i)
      if leftEntry.Field != rightEntry.Field || !sameStyleEntry(leftEntry, rightEntry) {
        return false
      }
    }
    return true
  }
  var leftCursor = left.Cursor()
  var rightCursor = right.Cursor()
  while leftCursor.MoveNext() && rightCursor.MoveNext() {
    let leftEntry = leftCursor.Current
    let rightEntry = rightCursor.Current
    if leftEntry.Field != rightEntry.Field || !sameStyleEntry(leftEntry, rightEntry) {
      return false
    }
  }
  return true
}

internal func childOrderChanged(old IList[Node], blobs IList[Blob]) bool {
  if old.Count != blobs.Count {
    return true
  }
  var i int32
  while i < blobs.Count {
    if old[i].Key != blobs[i].Key {
      return true
    }
    i++
  }
  return false
}
