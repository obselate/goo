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
  private var verifyingCell Cell?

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

  private func configureCell(cell Cell, declaration CellElement) {
    cell.BindContext(Context, Owner)
    cell.contextReader?.Begin()
    cell.ancestorVerification = verifyingCell != nil && (!cell.IsDirty() || cell.verifyPending)
    let previous = ContextEnvironment.Enter(ContextEnvironment{Window: Owner, Frame: cell.incomingContext,
      Cell: cell, Reader: cell.contextReader, CallbackCell: declaration.CallbackOwner})
    try {
      declaration.ApplyInput(cell)
    } catch (_ Exception) {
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
    if e != ReconcileEffects.None {
      if let verifying = verifyingCell { verifying.verificationChanged = true }
    }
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
    var nodes int64
    while true {
      nodes = nodes + Res.Flush()
      MarkEffects(Res.FlushEffects())
      operationDepth++
      let previousDepth = treeDepth
      treeDepth = 0
      var parts bool
      try {
        parts = Res.Scrollbars.Flush(this)
      } finally {
        operationDepth--
        treeDepth = previousDepth
      }
      if !parts {
        flushHandleMoves()
        applySemanticAttachments()
        return nodes
      }
    }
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
      case BlobKind.Sized: mountSized(cast[SizedBlob](b))
      case BlobKind.Virtual: mountVirtual(cast[Virtual](b))
      case BlobKind.VirtualRetained: throw InvalidOperationException("Retained virtual item cannot be mounted")
      case BlobKind.Portal: mountPortal(cast[Portal](b))
      case BlobKind.Button: mountBox(b, cast[Button](b).Children, NodeKind.Button)
      case BlobKind.Container: mountBox(b, cast[Container](b).Children, NodeKind.Container)
      case BlobKind.Row: mountBox(b, cast[Row](b).Children, NodeKind.Container)
      case BlobKind.Column: mountBox(b, cast[Column](b).Children, NodeKind.Container)
      case BlobKind.Spacer: mountBox(b, nil, NodeKind.Spacer)
      case BlobKind.Text: mountText(cast[Text](b))
      case BlobKind.TextEntry: mountEntry(cast[TextEntry](b))
      case BlobKind.TextEditor: mountEditor(cast[TextEditor](b))
      case BlobKind.Shape: mountShape(cast[Shape](b))
      case BlobKind.Image: mountImage(cast[Image](b))
      case BlobKind.Cell: expandCell(nil, cast[CellElement](b))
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

  private func mountBox(b Blob, children IList[Blob]?, kind NodeKind) Node {
    let n = Node{ Kind: kind, Key: b.Key }
    if b.Kind == BlobKind.Container {
      applyContainer(n, cast[Container](b), true)
    } else {
      applyStyle(n, b, b.Focusable, true)
      if b.Kind == BlobKind.Button { n.MaximizesWindow = cast[Button](b).MaximizesWindow }
    }
    if let values = children { mountChildren(n, values) }
    return n
  }

  private func diffBox(n Node, b Blob, children IList[Blob]?) Node {
    if !canReuseNode(n, b) { return replace(n, b) }
    if b.Kind == BlobKind.Container {
      applyContainer(n, cast[Container](b), false)
    } else if b.Kind == BlobKind.Button {
      applyStyle(n, b, b.Focusable, false)
      let button = cast[Button](b)
      if n.MaximizesWindow != button.MaximizesWindow {
        n.MaximizesWindow = button.MaximizesWindow
        MarkEffects(ReconcileEffects.Input)
      }
    } else {
      if CustomLayouts.Configure(n, nil) { MarkEffects(ReconcileEffects.Layout) }
      if Transforming.GetVectorViewport(n) != nil {
        Transforming.SetVectorViewport(n, nil)
        n.BumpScenePaintVersion()
        MarkEffects(ReconcileEffects.Paint | ReconcileEffects.Input)
      }
      if n.DragsWindow {
        n.DragsWindow = false
        MarkEffects(ReconcileEffects.Input)
      }
      applyStyle(n, b, b.Focusable, false)
    }
    if let values = children { diffChildren(n, values) }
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
    let previousVerifier = verifyingCell
    try {
      let children = state.Prepare(n, b.Source, b.Accessibility?.Role == AccessibilityRole.List)
      if verifyingCell != nil && state.HasStateChanges { verifyingCell = nil }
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
    } finally {
      verifyingCell = previousVerifier
    }
  }

  internal func mountChildren(n Node, children IList[Blob]) {
    let count = children.Count
    if count == 0 { return }
    if count == 1 && (FrameRecorder.Current == nil || Virtualization.State(n) == nil) {
      let child = children[0]
      if child.HasElementHandle && child.Handle == nil {
        throw InvalidOperationException("Blob has no ElementHandle")
      }
      try {
        let mounted = Mount(child)
        mounted.Parent = n
        n.Children.Add(mounted)
      } catch (_ Exception) {
        NodeLifecycle.DisposeTree(n)
        rethrow
      }
      return
    }
    try {
      let virtualRows = FrameRecorder.Current != nil && Virtualization.State(n) != nil
      validateChildren(children, keyedScratch(), expandingCell)
      for i in 0 ... count {
        let mounted = Mount(children[i])
        mounted.Parent = n
        n.Children.Add(mounted)
        if virtualRows { FrameWorkCounters.VirtualMounts++ }
      }
    } catch (_ Exception) {
      NodeLifecycle.DisposeTree(n)
      rethrow
    }
  }

  internal func mountText(t Text) Node {
    let n = Node{ Kind: NodeKind.Text, Key: t.Key }
    applyText(n, t, true)
    return n
  }

  internal func applyStyle(n Node, b Blob, focusable bool, initial bool,
    hitTestSelf bool? = nil, tabStop bool? = nil) {
    applyStyleEntries(n, b, b.Entries(), focusable, initial, hitTestSelf, tabStop)
  }

  internal func applyStyleEntries(n Node, b Blob, entries StyleEntries?, focusable bool, initial bool,
    hitTestSelf bool? = nil, tabStop bool? = nil) {
    n.Context = Context
    n.ContextVersion = Context?.LineageVersion ?? 0uL
    n.CallbackOwner = b.CallbackOwner
    var hover = b.HoverStyle?.Entries()
    var active = b.ActiveStyle?.Entries()
    var focus = b.FocusStyle?.Entries()
    var disabled = b.DisabledStyle?.Entries()
    if b.Kind == BlobKind.Shape {
      let shape = cast[Shape](b)
      hover = shape.FilterPaintEntries(hover)
      active = shape.FilterPaintEntries(active)
      focus = shape.FilterPaintEntries(focus)
      disabled = shape.FilterPaintEntries(disabled)
    }
    if b.Kind == BlobKind.Row || b.Kind == BlobKind.Column {
      validateFlexDirection(entries, 1)
      validateFlexDirection(hover, 0)
      validateFlexDirection(active, 0)
      validateFlexDirection(focus, 0)
      validateFlexDirection(disabled, 0)
    }
    let nextDisabled = b.Disabled
    let spacer = n.Kind == NodeKind.Spacer
    let nextFocusable = focusable && !nextDisabled && !spacer
    var disabledChanged = false
    if initial {
      n.BaseStyle = entries
      n.HoverStyle = hover
      n.ActiveStyle = active
      n.FocusStyle = focus
      n.DisabledStyle = disabled
      if b.TransitionMs != 0.0 || b.TransitionDelayMs != 0.0
        || b.TransitionEasing != Easing.Linear
        || !sameTransitionSelection(n.TransitionSelection, b.TransitionSelection) {
        n.TransitionMs = b.TransitionMs
        n.TransitionDelayMs = b.TransitionDelayMs
        n.TransitionEasing = b.TransitionEasing
        n.TransitionSelection = b.TransitionSelection
      }
      if b.LayoutTransition != nil {
        LayoutTransitions.Configure(n, b.LayoutTransition, Pump, RetainedInvalidated)
      }
      if nextDisabled {
        n.Disabled = true
        disabledChanged = true
      }
      invalidateStyle(n, true)
      MarkEffects(ReconcileEffects.Style)
    } else {
      let baseChanged = !sameStyleEntries(n.BaseStyle, entries)
      let hoverChanged = !sameStyleEntries(n.HoverStyle, hover)
      let activeChanged = !sameStyleEntries(n.ActiveStyle, active)
      let focusChanged = !sameStyleEntries(n.FocusStyle, focus)
      let disabledStyleChanged = !sameStyleEntries(n.DisabledStyle, disabled)
      let transitionChanged = n.TransitionMs != b.TransitionMs
        || n.TransitionDelayMs != b.TransitionDelayMs
        || n.TransitionEasing != b.TransitionEasing
        || !sameTransitionSelection(n.TransitionSelection, b.TransitionSelection)
      let layoutTransitionChanged = !sameLayoutTransition(LayoutTransitions.Value(n), b.LayoutTransition)
      disabledChanged = n.Disabled != nextDisabled
      if baseChanged
        || hoverChanged
        || activeChanged
        || focusChanged
        || disabledStyleChanged
        || transitionChanged
        || layoutTransitionChanged
        || disabledChanged {
        if baseChanged { n.BaseStyle = entries }
        if hoverChanged { n.HoverStyle = hover }
        if activeChanged { n.ActiveStyle = active }
        if focusChanged { n.FocusStyle = focus }
        if disabledStyleChanged { n.DisabledStyle = disabled }
        if transitionChanged {
          n.TransitionMs = b.TransitionMs
          n.TransitionDelayMs = b.TransitionDelayMs
          n.TransitionEasing = b.TransitionEasing
          n.TransitionSelection = b.TransitionSelection
        }
        if layoutTransitionChanged {
          LayoutTransitions.Configure(n, b.LayoutTransition, Pump, RetainedInvalidated)
        }
        if disabledChanged { n.Disabled = nextDisabled }
        invalidateStyle(n, false)
        MarkEffects(ReconcileEffects.Style)
      }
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
    let nextHitTestSelf = hitTestSelf ?? (!spacer && resolvedHitTestSelf(b, focusable, entries, hover, active))
    if n.HitTestSelf != nextHitTestSelf {
      n.HitTestSelf = nextHitTestSelf
      inputChanged = true
    }
    if inputChanged {
      MarkEffects(ReconcileEffects.Input)
    }
  }

  internal func applyContainer(n Node, c Container, initial bool) {
    if CustomLayouts.Configure(n, c.Layout) { MarkEffects(ReconcileEffects.Layout) }
    applyStyle(n, c, c.Focusable, initial)
    if !Transforming.SameVectorViewport(Transforming.GetVectorViewport(n), c.VectorViewport) {
      Transforming.SetVectorViewport(n, c.VectorViewport)
      n.BumpScenePaintVersion()
      MarkEffects(ReconcileEffects.Paint | ReconcileEffects.Input)
    }
    if n.DragsWindow != c.DragsWindow {
      n.DragsWindow = c.DragsWindow
      MarkEffects(ReconcileEffects.Input)
    }
  }

  internal func applyText(n Node, t Text, initial bool) {
    applyStyle(n, t, t.Focusable || t.Selectable, initial)
    if n.Selectable != t.Selectable {
      n.Selectable = t.Selectable
      if n.Anchor != 0 { n.Anchor = 0 }
      if n.Caret != 0 { n.Caret = 0 }
      n.BumpScenePaintVersion()
      MarkEffects(ReconcileEffects.Input)
      MarkEffects(ReconcileEffects.Paint)
    }
    if t.Selectable {
      Res.writeField(n, StyleEntry{Field: StyleField.SelectionColor,
        A: t.SelectionColor.R, B: t.SelectionColor.G, C: t.SelectionColor.B, D: t.SelectionColor.A}, initial)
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

  internal func mountEntry(t TextEntry) Node {
    let n = Node{ Kind: NodeKind.Entry, Key: t.Key }
    applyEntry(n, t, true)
    return n
  }

  internal func diffEntry(n Node, t TextEntry) Node {
    if !canReuseNode(n, t) {
      return replace(n, t)
    }
    applyEntry(n, t, false)
    return n
  }

  internal func mountEditor(t TextEditor) Node {
    let n = Node{ Kind: NodeKind.Editor, Key: t.Key }
    let layers = t.LayerValues
    applyEditor(n, t, layers, true)
    mountChildren(n, editorSlotBlobs(layers))
    applyEditorSlotMetadata(n, layers)
    return n
  }

  internal func diffEditor(n Node, t TextEditor) Node {
    if !canReuseNode(n, t) {
      return replace(n, t)
    }
    let layers = t.LayerValues
    applyEditor(n, t, layers, false)
    diffChildren(n, editorSlotBlobs(layers))
    applyEditorSlotMetadata(n, layers)
    return n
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
          RetainedInvalidated)
        contentChanged = true
        paintChanged = true
        inputChanged = true
      } else if let state = n.EditorState {
        if !state.MatchesLayers(layers) { validateEditorLayerOverlaps(layers) }
        state.Apply(layers, t.ReadOnly)
      }
      if n.EditorReadOnly != t.ReadOnly {
        n.EditorReadOnly = t.ReadOnly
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
      if n.PlaceholderColor != t.PlaceholderColor {
        n.PlaceholderColor = t.PlaceholderColor
        paintChanged = true
      }
      Res.writeField(n, StyleEntry{Field: StyleField.SelectionColor,
        A: t.SelectionColor.R, B: t.SelectionColor.G, C: t.SelectionColor.B, D: t.SelectionColor.A}, initial)
      Res.writeField(n, StyleEntry{Field: StyleField.CaretColor,
        A: t.CaretColor.R, B: t.CaretColor.G, C: t.CaretColor.B, D: t.CaretColor.A}, initial)
      if !n.EditorCurrentLineColor.ContentEquals(t.CurrentLineColor) {
        n.EditorCurrentLineColor = t.CurrentLineColor
        paintChanged = true
      }
      if n.EditorShowLineNumbers != t.ShowLineNumbers {
        n.EditorShowLineNumbers = t.ShowLineNumbers
        contentChanged = true
        paintChanged = true
        inputChanged = true
      }
      if !n.EditorLineNumberColor.ContentEquals(t.LineNumberColor) {
        n.EditorLineNumberColor = t.LineNumberColor
        paintChanged = true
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

  private func editorSlotBlobs(layers []TextPresentationLayer) IList[Blob] {
    let result = List[Blob]()
    for layerIndex in 0 ... layers.Length {
      let layer = layers[layerIndex]
      for projection in layer.ReadProjections() {
        if projection.Kind != TextProjectionKind.InlineSlot
          && projection.Kind != TextProjectionKind.BlockSlot{
            continue
          }
        guard let content = projection.Content else { continue }
        result.Add(Container() {.Key: textEditorSlotKey(layer, projection),.Position: PositionType.Absolute, content,
        })
      }
    }
    return result
  }

  private func applyEditorSlotMetadata(n Node, layers []TextPresentationLayer) {
    var childIndex int32 = 0
    for layer in layers {
      for projection in layer.ReadProjections() {
        if (projection.Kind != TextProjectionKind.InlineSlot
            && projection.Kind != TextProjectionKind.BlockSlot) || projection.Content == nil {
              continue
            }
        if childIndex >= n.Children.Count {
          return
        }
        let child = n.Children[childIndex]
        child.EditorSlotRange = projection.Range
        child.EditorSlotKey = textEditorSlotKey(layer, projection)
        child.EditorSlotBlock = projection.Kind == TextProjectionKind.BlockSlot
        childIndex++
      }
    }
  }

  // The default remains focus-wins; controlled entries explicitly accept host replacements.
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
    if n.PlaceholderColor != t.PlaceholderColor {
      n.PlaceholderColor = t.PlaceholderColor
      paintChanged = true
    }
    Res.writeField(n, StyleEntry{Field: StyleField.SelectionColor,
      A: t.SelectionColor.R, B: t.SelectionColor.G, C: t.SelectionColor.B, D: t.SelectionColor.A}, initial)
    n.OnChange = t.OnChange
    n.OnSubmit = t.OnSubmit
    if t.Controlled && n.Focused {
      let changed = if let owner = Owner {
        owner.SyncControlledEntry(n, t.Value)
      } else {
        TextInput.ReplaceEntryValue(n, t.Value)
      }
      if changed {
        MarkEffects(ReconcileEffects.Content)
        paintChanged = true
      }
    } else if !n.Focused {
      if n.Buffer != t.Value {
        n.EntryHistory = nil
        n.Buffer = t.Value
        if n.Caret > n.Buffer.Length { n.Caret = n.Buffer.Length }
        if n.Anchor > n.Buffer.Length { n.Anchor = n.Buffer.Length }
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
      if ScrollbarParts.Children(n).Count > 0 { Res.Scrollbars.Queue(n) }
      Virtualization.State(n)?.BindContext(Context, Owner, n.CallbackOwner)
      if let sized = n.RetainedSizedState {
        let nextVersion = Context?.LineageVersion ?? 0uL
        if sized.Context != Context || sized.ContextVersion != nextVersion {
          sized.Context = Context
          sized.ContextVersion = nextVersion
          sized.ContextReads.Frame = Context
          sized.ContextReads.Refresh()
          sized.Invalidate()
        }
      }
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
      && n.Context == Context && n.ContextVersion == (Context?.LineageVersion ?? 0uL)
      && pendingHandleMoves?.ContainsKey(n) != true {
      if !n.HasDynamicDescendant {
        return n
      }
      if let children = staticBlobChildren(b) && children.Count == n.Children.Count {
        var hasDynamic = false
        var childrenChanged = false
        for i in 0 ... n.Children.Count {
          let prior = n.Children[i]
          if !prior.HasDynamicDescendant { continue }
          let child = Diff(prior, children[i])
          if child != prior {
            markStructure()
            childrenChanged = true
          }
          child.Parent = n
          n.Children[i] = child
          if child.HasDynamicDescendant { hasDynamic = true }
        }
        if childrenChanged {
          if n.RetainedSizedState == nil { FlexLayoutEngine.Invalidate(n) }
          Stacking.InvalidateStructure(n)
        }
        n.HasDynamicDescendant = hasDynamic
        return n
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
      case BlobKind.Sized: diffSized(n, cast[SizedBlob](b))
      case BlobKind.Virtual: diffVirtual(n, cast[Virtual](b))
      case BlobKind.Portal: diffPortal(n, cast[Portal](b))
      case BlobKind.Button: diffBox(n, b, cast[Button](b).Children)
      case BlobKind.Container: diffBox(n, b, cast[Container](b).Children)
      case BlobKind.Row: diffBox(n, b, cast[Row](b).Children)
      case BlobKind.Column: diffBox(n, b, cast[Column](b).Children)
      case BlobKind.Spacer: diffBox(n, b, nil)
      case BlobKind.Text: diffText(n, cast[Text](b))
      case BlobKind.TextEntry: diffEntry(n, cast[TextEntry](b))
      case BlobKind.TextEditor: diffEditor(n, cast[TextEditor](b))
      case BlobKind.Shape: diffShape(n, cast[Shape](b))
      case BlobKind.Image: diffImage(n, cast[Image](b))
      case BlobKind.Cell: expandCell(n, cast[CellElement](b))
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
    if b.HasElementHandle { return false }
    return switch b.Kind {
      case BlobKind.Container, BlobKind.Row, BlobKind.Column, BlobKind.Spacer, BlobKind.Button, BlobKind.Text: true
      case BlobKind.Shape: cast[Shape](b).Stroke?.Dashes == nil
      case _: false
    }
  }

  private func staticBlobChildren(b Blob) IList[Blob]? -> switch b.Kind {
    case BlobKind.Container, BlobKind.Row, BlobKind.Column, BlobKind.Button: b.FreezeChildren()
    case _: nil
  }

  private func recordRetainedBlob(n Node, b Blob) {
    if b.Kind == BlobKind.Cell {
      n.HasDynamicDescendant = true
      return
    }
    if !isStaticRetainableBlob(b) {
      n.RetainedBlob = nil
      n.HasDynamicDescendant = true
      return
    }
    var hasDynamic = false
    for i in 0 ... n.Children.Count {
      if n.Children[i].HasDynamicDescendant {
        hasDynamic = true
        break
      }
    }
    n.RetainedBlob = b
    n.HasDynamicDescendant = hasDynamic
  }

  private func reconcileSparseState(n Node, b Blob) {
    if b.HasElementHandle || n.HasElementHandle || pendingHandleMoves?.ContainsKey(n) == true {
      syncElementHandle(n, b.Handle)
    }
    if b.HasSparseInputState || n.HasSparseInputState {
      if InputMetadata.Sync(n, b) {
        MarkEffects(ReconcileEffects.Input)
      }
    }
    if b.HasAccessibility || n.HasAccessibilityDeclaration {
      if AccessibilityMetadata.Sync(n, b) {
        MarkEffects(ReconcileEffects.Accessibility)
      }
    }
    if b.HasLayoutTraits || n.HasLayoutTraits {
      if LayoutTraits.Sync(n, b) {
        if let parent = n.Parent {
          if let custom = parent.RetainedCustomLayout { custom.ChildInvalidated() }
          if parent.RetainedSizedState == nil { FlexLayoutEngine.Invalidate(parent) }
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

  internal func expandCell(existing Node?, e CellElement) Node ->
  expandCellAt(existing, e, existing?.Fiber, nil)

  internal func createCell(e CellElement) Cell {
    var environment = ContextEnvironment.Current
    environment.CallbackCell = e.CallbackOwner
    let previous = ContextEnvironment.Enter(environment)
    try {
      let cell = e.CreateCell()
      if Object.ReferenceEquals(cell, nil) {
        throw InvalidOperationException("Cell.Mount factory for ${e.CellType.Name} returned nil: return a fresh Cell instance from the factory.")
      }
      cell.ClaimMount(e.CellType)
      return cell
    } finally { ContextEnvironment.Current = previous }
  }

  private func mountType(cell Cell) Type -> cell.mountType ?? cell.GetType()

  internal func expandCellAt(existing Node?, e CellElement, prior Cell?, owner Cell?) Node {
    let reused Cell? = if let old = prior && mountType(old) == e.CellType && old.mountKey == e.Key && !old.disposed { old } else { nil }
    if reused == nil && existing != nil {
      if let verifying = verifyingCell { verifying.verificationChanged = true }
    }

    if let cell = reused {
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
            return rebuildMounted(existing, child, cell)
          }
        }
        let retained = if frameChanged { rebindRetainedContext(existing, cell) } else { existing }
        if let parent = owner {
          parent.directChild = cell
        } else {
          retained.Fiber = cell
        }
        return retained
      }
      return rebuildMounted(existing, cell, owner)
    }

    let fresh = createCell(e)
    fresh.mountKey = e.Key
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

  internal func rebuildMounted(existing Node?, cell Cell, owner Cell?) Node {
    let previousDepth = enterTree(existing?.Parent)
    let slotKey = existing?.Key
    let top = existing?.Fiber
    let previousContext = Context
    let previousCell = expandingCell
    expandingCell = cell
    let previousVerifier = verifyingCell
    let previousOrigin = LayoutOrigin.Current
    let cause = cell.DirtyCause
    if cause != LayoutCause.None { LayoutOrigin.Current = cause }
    let verify = cell.TakeStateVerification()
    let verificationActive = verify || previousVerifier != nil
    if verificationActive {
      verifyingCell = verify ? cell : cell.ancestorVerification && !cell.stateChanged ? previousVerifier : nil
    }

    cell.ClearDirty()
    var completed = false
    var detached Node? = nil
    try {
      let inner = renderCell(cell)
      trackContext(cell)
      Context = cell.outgoingContext
      var result Node
      if inner is CellElement {
        result = expandCellAt(existing, inner, cell.directChild, cell)
      } else {
        if let direct = cell.directChild {
          cell.directChild = nil
          direct.DisposeMounted()
        }
        if let n = existing {
          n.Fiber = nil
          detached = n
          n.Key = recyclingRow ? inner.Key : cell.outputKey
          result = Diff(n, inner)
        } else {
          result = Mount(inner)
        }
        cell.outputKey = inner.Key
      }

      if let parent = owner {
        parent.directChild = cell
        result.Fiber = top
        result.Key = slotKey
      } else {
        result.Fiber = cell
        result.Key = cell.mountKey
      }
      result.HasDynamicDescendant = true
      cell.AttachMount(result, owner)
      if let attachment = cell as AccessibilityAttachmentCell { attachment.Register(attachmentRegistry()) }
      if let retained = result.Fiber {
        retained.RefreshDirectMounts(result)
      }
      if verify && !cell.stateChanged && cell.verificationChanged {
        throw InvalidOperationException("${cell.GetType().Name}.Build changed its tree without a tracked State write.")
      }
      completed = true
      return result
    } finally {
      if verificationActive {
        verifyingCell = previousVerifier
      }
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
        return rebuildDirty(n, child, cell)
      }
    }
    return n
  }

  internal func mountShape(s Shape) Node {
    let n = Node{ Kind: NodeKind.Shape, Key: s.Key }
    applyShape(n, s, true)
    return n
  }

  internal func applyShape(n Node, s Shape, initial bool) {
    if s.StrokeStart > s.StrokeEnd {
      throw ArgumentOutOfRangeException("StrokeStart")
    }
    if s.Stroke?.Paint.Gradient != nil {
      throw NotSupportedException("Gradient Shape strokes are not supported")
    }
    applyStyleEntries(n, s, s.PaintEntries(), s.Focusable, initial)
    Res.writeField(n, float64StyleEntry(StyleField.ShapeCornerRadius, s.CornerRadius), initial)
    Res.writeField(n, float64StyleEntry(StyleField.StrokeStart, s.StrokeStart), initial)
    Res.writeField(n, float64StyleEntry(StyleField.StrokeEnd, s.StrokeEnd), initial)
    Res.writeField(n, float64StyleEntry(StyleField.MiterLimit, s.Stroke?.MiterLimit ?? 4.0), initial)
    Res.writeField(n, StyleEntry{Field: StyleField.DashIntervals, Payload: s.Stroke?.Dashes}, initial)
    Res.writeField(n, float64StyleEntry(StyleField.DashOffset, s.Stroke?.Dashes?.Offset ?? 0.0), initial)
    let cap = s.Stroke?.Cap ?? StrokeCap.Butt
    let join = s.Stroke?.Join ?? StrokeJoin.Miter
    let effect = s.Stroke?.VectorEffect ?? VectorEffect.None
    var contentChanged = false
    var layoutChanged = false
    var paintChanged = false
    var hitGeometryChanged = false
    if !n.ShapePath.Equals(s.Path) {
      n.ShapePath = s.Path
      FlexLayoutEngine.Invalidate(n)
      contentChanged = true
      layoutChanged = true
      paintChanged = true
      hitGeometryChanged = true
    }
    if n.ShapeFit != s.Fit {
      n.ShapeFit = s.Fit
      paintChanged = true
      hitGeometryChanged = true
    }
    if n.ShapeFillRule != s.FillRule {
      n.ShapeFillRule = s.FillRule
      paintChanged = true
      hitGeometryChanged = true
    }
    if n.ShapeUseCurrentColor != s.UseCurrentColor {
      n.ShapeUseCurrentColor = s.UseCurrentColor
      paintChanged = true
    }
    if n.ShapeStrokeCap != cap {
      n.ShapeStrokeCap = cap
      paintChanged = true
      hitGeometryChanged = true
    }
    if n.ShapeStrokeJoin != join {
      n.ShapeStrokeJoin = join
      paintChanged = true
      hitGeometryChanged = true
    }
    if n.ShapeVectorEffect != effect {
      n.ShapeVectorEffect = effect
      paintChanged = true
      hitGeometryChanged = true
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

  internal func diffShape(n Node, s Shape) Node {
    if !canReuseNode(n, s) {
      return replace(n, s)
    }
    applyShape(n, s, false)
    return n
  }

  internal func mountImage(i Image) Node {
    let n = Node{ Kind: NodeKind.Image, Key: i.Key }
    applyImage(n, i, true)
    return n
  }

  internal func applyImage(n Node, i Image, initial bool) {
    applyStyle(n, i, i.Focusable, initial)
    let sourceChanged = initial || n.ImageSource != i.Source
    let fitChanged = n.ImageFit != i.Fit
    if !sourceChanged {
      if let binding = ImageLayouts.Binding(n) {
        if binding.PixelsPerUnit != i.PixelsPerUnit {
          ImageLayouts.ApplySource(n, i.Source!!, i.Fit, ImageCompleted, Owner, i.PixelsPerUnit)
          MarkEffects(ReconcileEffects.Layout | ReconcileEffects.Paint)
        }
      }
    }
    if sourceChanged {
      if let source = i.Source {
        ImageLayouts.ApplySource(n, source, i.Fit, ImageCompleted, Owner, i.PixelsPerUnit, i.KeepPreviousWhilePending)
      } else {
        ImageLayouts.Dispose(n)
      }
      n.BumpScenePaintVersion()
      MarkEffects(ReconcileEffects.Content)
      MarkEffects(ReconcileEffects.Layout)
      MarkEffects(ReconcileEffects.Paint)
    } else if fitChanged {
      n.ImageFit = i.Fit
      n.BumpScenePaintVersion()
      MarkEffects(ReconcileEffects.Paint)
    }
    let binding = ImageLayouts.Binding(n)
    if let current = binding { current.Declaration = i }
    let content = if binding?.AcceptedFailed == true { i.Fallback }
      else if binding?.AcceptedComplete == false && binding?.RetainedFallback == nil { i.Placeholder } else { nil }
    if let child = content {
      diffChildren(n, []Blob{Container{Width: Percent(100), Height: Percent(100),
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

  internal func diffImage(n Node, i Image) Node {
    if !canReuseNode(n, i) {
      return replace(n, i)
    }
    applyImage(n, i, false)
    return n
  }

  internal func diffPortal(n Node, p Portal) Node {
    if !canReuseNode(n, p) {
      return replace(n, p)
    }
    applyPortal(n, p, false)
    diffChildren(n, p.Children)
    return n
  }

  private func configurePortalScrim(current Node?, color Color, zIndex int32) Node {
    if let scrim = current {
      scrim.Context = Context
      if scrim.BackgroundColor != color {
        scrim.BackgroundColor = color
        scrim.BumpScenePaintVersion()
        MarkEffects(ReconcileEffects.Paint)
      }
      if scrim.ZIndex != zIndex {
        scrim.ZIndex = zIndex
        MarkEffects(ReconcileEffects.Layout | ReconcileEffects.Paint | ReconcileEffects.Input)
      }
      return scrim
    }
    let created = Node{ Kind: NodeKind.Container, IsPortal: true, HitTestSelf: true, Focusable: false, TabStop: false }
    created.Width = NodeLength{ Unit: LengthUnit.Percent, Value: 100.0F }
    created.Height = NodeLength{ Unit: LengthUnit.Percent, Value: 100.0F }
    created.BackgroundColor = color
    created.ZIndex = zIndex
    created.Context = Context
    markMounted()
    return created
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
    let options = p.FocusScope ?? (p.OnDismiss != nil ? Portals.DefaultScopeOptions : nil)
    let previous = Portals.State(n)
    let scopeChanged = (previous?.Options == nil) != (options == nil)
      || previous?.Options?.Modal != options?.Modal
      || previous?.Options?.RestoreFocus != options?.RestoreFocus
      || previous?.Options?.InitialFocus != options?.InitialFocus
      || (previous?.Dismiss != nil) != (p.OnDismiss != nil)
    applyStyle(n, p, p.Focusable || options != nil, initial, hitTestSelf, options == nil && p.TabStop)
    let needsScrim = p.Scrim != nil || options?.Modal == true
    var scrim = Portals.State(n)?.Scrim
    if needsScrim {
      scrim = configurePortalScrim(scrim, p.Scrim ?? Color.Transparent, n.ZIndex)
    } else if scrim != nil {
      scrim = nil
      MarkEffects(ReconcileEffects.Structure)
    }
    Portals.Configure(n, options, p.OnDismiss, scrim)
    if !initial && scopeChanged {
      MarkEffects(ReconcileEffects.Input | ReconcileEffects.Accessibility)
    }
    if n.PortalAnchor != p.Anchor || n.PortalPlacement != p.Placement
      || n.PortalBounds?.AnchorRect != p.AnchorRect
      || n.PortalBounds?.CollisionBounds != p.CollisionBounds
      || (n.PortalBounds?.HideWhenAnchorClipped ?? false) != p.HideWhenAnchorClipped {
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

  internal func diffText(n Node, t Text) Node {
    if !canReuseNode(n, t) {
      return replace(n, t)
    }
    applyText(n, t, false)
    return n
  }

  internal func diffChildren(n Node, blobs IList[Blob]) {
    if styleRetryRoot == nil { rememberStyleRetryRoot(n) }
    if n.Children.Count == 0 && blobs.Count == 0 { return }
    if !recyclingRow && n.Children.Count == 1 && blobs.Count == 1 {
      let b0 = blobs[0]
      let c0 = n.Children[0]
      if b0.HasElementHandle && b0.Handle == nil {
        throw InvalidOperationException("Blob has no ElementHandle")
      }
      if b0.Key == c0.Key {
        let child = Diff(c0, b0)
        child.Parent = n
        n.Children[0] = child
        if child != c0 {
          markStructure()
          if n.RetainedSizedState == nil { FlexLayoutEngine.Invalidate(n) }
          Stacking.InvalidateStructure(n)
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
      diffKeyedChildren(n, blobs, scratch)
    }
  }

  private func diffUnkeyedChildren(n Node, blobs IList[Blob]) {
    let oldCount = n.Children.Count
    var childrenChanged = false
    for i in 0 ... blobs.Count {
      let blob = blobs[i]
      if i < oldCount {
        let prior = n.Children[i]
        let child = Diff(prior, blob)
        if child != prior {
          markStructure()
          childrenChanged = true
        }
        child.Parent = n
        n.Children[i] = child
      } else {
        let child = Mount(blob)
        markStructure()
        childrenChanged = true
        child.Parent = n
        n.Children.Add(child)
      }
    }

    var retireBuf []?Node
    var retireCount int32
    if blobs.Count < oldCount {
      childrenChanged = true
      retireCount = oldCount - blobs.Count
      let buf = ArrayPool[Node].Shared.Rent(retireCount)
      retireBuf = buf
      for i in 0 ... retireCount {
        buf[i] = n.Children[blobs.Count + i]
      }
      n.Children.RemoveRange(blobs.Count, retireCount)
      markStructure()
    }
    if childrenChanged {
      if n.RetainedSizedState == nil { FlexLayoutEngine.Invalidate(n) }
      Stacking.InvalidateStructure(n)
    }
    if let buf = retireBuf {
      var error Exception?
      try { error = disposeTrees(buf, retireCount) }
      finally { ArrayPool[Node].Shared.Return(buf, true) }
      if let err = error {
        System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(err).Throw()
      }
    }
  }

  private func canReuseNode(n Node, b Blob) bool -> switch b.Kind {
    case BlobKind.Sized: n.Fiber == nil && n.RetainedSizedState != nil && n.Key == b.Key
    case BlobKind.VirtualRetained: !n.Retired && n.Key == b.Key
    case BlobKind.Virtual: n.Fiber == nil && n.Kind == NodeKind.Container && !n.IsPortal && n.Key == b.Key
      && (recyclingRow || Virtualization.State(n) != nil)
    case BlobKind.Cell: if recyclingRow && n.Fiber == nil { true }
      else if let cell = n.Fiber {
        let e = cast[CellElement](b)
        mountType(cell) == e.CellType && cell.mountKey == e.Key && !cell.disposed
      } else { false }
    case BlobKind.Button: n.Fiber == nil && n.Kind == NodeKind.Button && n.Key == b.Key
    case BlobKind.Portal: n.Fiber == nil && n.Kind == NodeKind.Container && n.IsPortal && n.Key == b.Key
    case BlobKind.Container, BlobKind.Row, BlobKind.Column:
      n.Fiber == nil && n.Kind == NodeKind.Container && !n.IsPortal && n.Key == b.Key
        && Virtualization.State(n) == nil && n.RetainedSizedState == nil
    case BlobKind.Spacer: n.Fiber == nil && n.Kind == NodeKind.Spacer && n.Key == b.Key
    case BlobKind.Text: n.Fiber == nil && n.Kind == NodeKind.Text && n.Key == b.Key
    case BlobKind.TextEntry: n.Fiber == nil && n.Kind == NodeKind.Entry && n.Key == b.Key
    case BlobKind.TextEditor: n.Fiber == nil && n.Kind == NodeKind.Editor && n.Key == b.Key
      && n.EditorController == cast[TextEditor](b).Controller
    case BlobKind.Shape: n.Fiber == nil && n.Kind == NodeKind.Shape && n.Key == b.Key
    case BlobKind.Image: n.Fiber == nil && n.Kind == NodeKind.Image && n.Key == b.Key
    case _: false
  }

  private func diffKeyedChildren(n Node, blobs IList[Blob], scratch ChildDiffScratch) {
    let virtualState = Virtualization.State(n)
    let virtualRows = FrameRecorder.Current != nil && virtualState != nil
    let count = blobs.Count
    let oldCount = n.Children.Count
    let orderChanged = childOrderChanged(n.Children, blobs)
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
        let keyed = scratch.Keyed
        keyed.Clear()
        try {
          for i in 0 ... oldCount {
            let child = n.Children[i]
            if let key = child.Key { keyed.Add(key, child) }
          }
          if count > 0 {
            let matchedArr = ArrayPool[Node?].Shared.Rent(count)
            matched = matchedArr
            nextBuf = ArrayPool[Node].Shared.Rent(count)
            for i in 0 ... count {
              let b = blobs[i]
              if let key = b.Key {
                if keyed.TryGetValue(key, out var hit) {
                  keyed.Remove(key)
                  matchedArr[i] = hit
                } else {
                  matchedArr[i] = nil
                }
              } else if i < oldCount && n.Children[i].Key == nil {
                matchedArr[i] = n.Children[i]
              } else {
                matchedArr[i] = nil
              }
            }
          }
          if oldCount > 0 {
            for i in 0 ... oldCount {
              let child = n.Children[i]
              let unmatched = if let key = child.Key { keyed.ContainsKey(key) }
                else { i >= count || blobs[i].Key != nil }
              if unmatched {
                let buf = retireBuf ?? ArrayPool[Node].Shared.Rent(oldCount)
                retireBuf = buf
                buf[retireCount] = child
                retireCount++
              }
            }
          }
        } finally {
          keyed.Clear()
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
        n.Children.Clear()
        for i in 0 ... count {
          let child = nextBuf!![i]
          n.Children.Add(child)
          child.Parent = n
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
        if n.RetainedSizedState == nil { FlexLayoutEngine.Invalidate(n) }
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
          let childType = if blob.Kind == BlobKind.Cell { cast[CellElement](blob).CellType } else { blob.GetType() }
          throw NotSupportedException("Duplicate key '$key' in ${parent?.GetType().Name ?? "<no Cell>"}.Build child $i (${childType.Name}): assign a stable unique key to each sibling.")
        }
      }
      if blob.HasElementHandle {
        guard let handle = blob.Handle else {
          throw InvalidOperationException("Blob has no ElementHandle")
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
  if left.Count != right.Count {
    return false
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
