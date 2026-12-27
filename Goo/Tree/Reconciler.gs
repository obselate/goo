package Goo

import System
import System.Buffers
import System.Collections.Generic

internal partial class Reconciler {
  shared {
    internal let MaximumTreeDepth int32 = 64
    private let flowMask StyleMask = StyleMask{}.With(StyleField.FlexDirection).With(StyleField.FlexWrap)
    internal func CheckTreeDepth(depth int32) {
      if depth >= MaximumTreeDepth {
        throw InvalidOperationException(
          "Node tree depth exceeds the limit of ${MaximumTreeDepth}.")
      }
    }
  }

  private const EN ReconcileEffects = ReconcileEffects.None
  private const ES ReconcileEffects = ReconcileEffects.Structure
  private const EY ReconcileEffects = ReconcileEffects.Style
  private const EC ReconcileEffects = ReconcileEffects.Content
  private const EL ReconcileEffects = ReconcileEffects.Layout
  private const EP ReconcileEffects = ReconcileEffects.Paint
  private const EI ReconcileEffects = ReconcileEffects.Input
  private const ER ReconcileEffects = ReconcileEffects.Rect
  private const EA ReconcileEffects = ReconcileEffects.Accessibility
  private const EStruct ReconcileEffects = ReconcileEffects.Structure | ReconcileEffects.Layout | ReconcileEffects.Paint | ReconcileEffects.Input

  private var treeDepth int32
  private var operationDepth int32
  internal prop Owner Window? { get; init }
  internal prop CellInvalidated Action[Cell]? { get; init }
  internal prop ImageCompleted ((Node, object) -> void)? { get; init }
  internal prop RetainedInvalidated Action[ReconcileEffects]? { get; init }
  internal prop Res Resolver { get; init }
  internal prop ChildScratch ChildDiffScratch? { get; init }
  internal prop Profiler FrameProfiler? { get; init }
  internal prop DeferStyleFlush bool { get; init }
  internal prop Pump MotionPump? { get; init }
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

  private func refEq(a object?, b object?) bool -> Object.ReferenceEquals(a, b)
  private func push[T](ref list List[T]?, item T) { (list ??= List[T]()).Add(item) }
  private func ch[T](cur T, next T, add ReconcileEffects, ref eff ReconcileEffects) bool {
    if EqualityComparer[T].Default.Equals(cur, next) { return false }
    eff = eff | add
    return true
  }
  private func commitEffects(n Node, eff ReconcileEffects) {
    if (eff & EP) != EN { n.BumpScenePaintVersion() }
    if eff != EN { MarkEffects(eff) }
  }
  private func invalidateChildStructure(n Node) {
    FlexLayoutEngine.Invalidate(n)
    Stacking.InvalidateStructure(n)
  }
  private func syncChildren(n Node, blobs IList[Blob], initial bool) {
    if initial { mountChildren(n, blobs) } else { diffChildren(n, blobs) }
  }
  private func bindCell(cell Cell) {
    if let p = Pump { cell.BindPump(p) }
    cell.SetRetainedMotionInvalidation(RetainedInvalidated)
  }
  private func enterTree(parent Node?) int32 {
    let prev = treeDepth
    var depth = prev
    if depth == 0 {
      var anc = parent
      while let node = anc {
        depth++
        anc = node.Parent
      }
    }
    CheckTreeDepth(depth)
    treeDepth = depth + 1
    return prev
  }
  private func trackContext(cell Cell, preserve bool = false) {
    guard let r = cell.contextReader else { return }
    r.Preserve = preserve
    if r.Queued { return }
    r.Queued = true
    r.NextCommit = contextCommits
    contextCommits = r
  }
  private func drainContexts(commit bool) {
    while let r = contextCommits {
      contextCommits = r.NextCommit
      r.NextCommit = nil
      r.Queued = false
      if commit { r.Commit(r.Preserve) }
      else {
        r.Cancel()
        r.Invalidate()
      }
    }
  }
  private func recordError(error Exception, cell Cell) {
    if !refEq(lastError, error) {
      lastError = error
      lastErrorSource = cell
    }
  }
  private func takeError(cell Cell, error Exception) bool {
    recordError(error, cell)
    if cell.ShowsFallback { return false }
    try { return cell.TakeError(error, lastErrorSource!!) }
    catch (failure Exception) {
      recordError(failure, cell)
      rethrow
    }
  }

  /// Offers an error of content that Goo builds between two rebuilds. The builder belongs to `writer`.
  internal func CatchContentError(n Node, writer Cell?, error Exception) bool {
    let failed = refEq(lastError, error) ? lastErrorSource : nil
    let first = failed == nil ? writer : CellOwnership.Nearest(n)
    return first?.CatchError(error, failed ?? first!!) != nil
  }

  private func configureCell(cell Cell, decl Blob) {
    cell.BindContext(Context, Owner)
    cell.contextReader?.Begin()
    let owner = decl.CallbackOwner
    let prev = ContextEnvironment.Enter(ContextEnvironment{ Window: Owner, Frame: cell.incomingContext,
      Cell: cell, Reader: cell.contextReader, CallbackCell: owner })
    if !refEq(cell.PropsOwner, owner) { cell.PropsOwner = owner }
    try { decl.ApplyCellInput(cell) }
    catch (error Exception) {
      recordError(error, cell)
      cell.contextReader?.Cancel()
      cell.SetRebuildSubmission(CellInvalidated)
      rethrow
    } finally { ContextEnvironment.Current = prev }
  }
  private func profStart() FrameProfilePoint -> if let p = Profiler { p.Start() } else { FrameProfilePoint{} }
  private func endTrace(stage FrameProfileStage, start FrameProfilePoint, ok bool,
    ref ticks int64, ref bytes int64, cellType Type? = nil) {
    guard let p = Profiler && p.Active else { return }
    let end = p.Start()
    ticks += end.Ticks - start.Ticks
    bytes += end.Bytes - start.Bytes
    p.RecordTrace(stage, start, end, ok ? 0 : -1, cellType: cellType)
  }
  private func renderCell(cell Cell) Blob {
    cell.contextReader?.Begin()
    let prev = ContextEnvironment.Enter(ContextEnvironment{
      Window: Owner, Frame: cell.incomingContext, Cell: cell, Reader: cell.contextReader })
    let start = profStart()
    var ok = false
    try {
      let res = if let a = cell as AccessibilityAttachmentCell { a.BuildOutput() } else { cell.Render() }
      res.Freeze()
      ok = true
      return res
    } finally {
      if let p = Profiler && p.Active { ProfileBuildCalls++ }
      endTrace(FrameProfileStage.Build, start, ok, ref ProfileBuildTicks, ref ProfileBuildBytes,
        FrameRecorder.Current != nil ? cell.GetType() : nil)
      ContextEnvironment.Current = prev
    }
  }

  internal func MarkEffects(e ReconcileEffects) { Effects = ReconcileEffects(int32(Effects) | int32(e)) }

  internal func FlushStyles() {
    let start = profStart()
    var ok = false
    try {
      let nodes = Res.Flush()
      MarkEffects(Res.FlushEffects())
      flushHandleMoves()
      applySemanticAttachments()
      drainContexts(true)
      if let p = Profiler && nodes > 0 {
        ProfileResolveCalls++
        p.RecordStyleResolveNodes(nodes)
      }
      styleRetryRoot = nil
      ok = true
    } finally {
      endTrace(FrameProfileStage.StyleResolve, start, ok, ref ProfileResolveTicks, ref ProfileResolveBytes)
    }
  }

  internal func DiscardStyles() {
    Res.DiscardPending()
    pendingHandleMoves?.Clear()
    drainContexts(false)
    if let root = styleRetryRoot { retryStyles(root) }
  }

  private func cfgLayout(n Node, l LayoutAlgorithm?) {
    if CustomLayouts.Configure(n, l) { MarkEffects(EL) }
  }
  private func runOp[T](parent Node?, retry Node?, flushAlways bool, body Func[T]) T {
    let prevDepth = enterTree(parent)
    let outer = operationDepth == 0
    if let r = retry && outer && !recyclingRow { rememberStyleRetryRoot(r) }
    operationDepth++
    var ok = false
    try {
      let result = body()
      if flushAlways || (outer && !DeferStyleFlush) { FlushStyles() }
      ok = true
      return result
    } finally {
      operationDepth--
      treeDepth = prevDepth
      if (flushAlways || outer) && !ok { DiscardStyles() }
    }
  }
  private func runVoid(n Node, body Action) {
    let _ = runOp(n.Parent, nil, true, () -> {
      body()
      return 0
    })
  }

  internal func Mount(b Blob, parent Node? = nil) Node {
    let prevDepth = enterTree(parent)
    let outer = operationDepth == 0
    operationDepth++
    var ok = false
    try {
      let result = mountCore(b)
      if outer && !DeferStyleFlush { FlushStyles() }
      ok = true
      return result
    } finally {
      operationDepth--
      treeDepth = prevDepth
      if outer && !ok { DiscardStyles() }
    }
  }

  internal func Diff(n Node, b Blob) Node {
    let prevDepth = enterTree(n.Parent)
    let outer = operationDepth == 0
    if outer && !recyclingRow { rememberStyleRetryRoot(n) }
    operationDepth++
    var ok = false
    try {
      let result = diffCore(n, b)
      if outer && !DeferStyleFlush { FlushStyles() }
      ok = true
      return result
    } finally {
      operationDepth--
      treeDepth = prevDepth
      if outer && !ok { DiscardStyles() }
    }
  }

  private func nodeKindFor(kind BlobKind) NodeKind? -> switch kind {
    case BlobKind.Container, BlobKind.Portal, BlobKind.Virtual, BlobKind.Svg, BlobKind.Sized: NodeKind.Container
    case BlobKind.Button: NodeKind.Button
    case BlobKind.Text: NodeKind.Text
    case BlobKind.TextEntry: NodeKind.Entry
    case BlobKind.TextEditor: NodeKind.Editor
    case BlobKind.Shape: NodeKind.Shape
    case BlobKind.Image, BlobKind.GpuSurface: NodeKind.Image
    case _: nil
  }

  private func mountCore(b Blob) Node {
    b.Freeze()
    let res = if b.Kind == BlobKind.Cell { expandCellAt(nil, b, nil, nil) }
      else if b.Kind == BlobKind.VirtualRetained {
        throw InvalidOperationException("Retained virtual item cannot be mounted")
      } else if let kind = nodeKindFor(b.Kind) {
        Node{ Kind: kind, Key: b.Key, IsPortal: b.Kind == BlobKind.Portal }
      } else { throw NotSupportedException("Reconciler.Mount: unhandled Blob kind " + b.GetType().Name) }
    try {
      if b.Kind != BlobKind.Cell {
        reconcileElement(res, cast[Element](b), true)
        reconcileSparseState(res, b)
      }
      recordRetainedBlob(res, b)
    } catch (_ Exception) {
      NodeLifecycle.DisposeTree(res)
      rethrow
    }
    MarkEffects(EStruct | EY | EC)
    return res
  }

  private func reconcileElement(n Node, el Element, initial bool) Node {
    switch el.Kind {
      case BlobKind.Container {
        applyContainer(n, el, initial)
        syncChildren(n, el.GetChildren(), initial)
      }
      case BlobKind.Button {
        let btn = cast[Button](el)
        cfgLayout(n, btn.Layout)
        applyStyle(n, btn, btn.TakesFocus, initial)
        if n.MaximizesWindow != btn.MaximizesWindow {
          n.MaximizesWindow = btn.MaximizesWindow
          if !initial { MarkEffects(EI) }
        }
        syncChildren(n, btn.Children, initial)
      }
      case BlobKind.Portal {
        let p = cast[Portal](el)
        applyPortal(n, p, initial)
        syncChildren(n, p.Children, initial)
      }
      case BlobKind.Virtual { reconcileVirtual(n, cast[Virtual](el), initial) }
      case BlobKind.Sized { reconcileSized(n, cast[Sized](el), initial) }
      case BlobKind.Text { applyText(n, cast[Text](el), initial) }
      case BlobKind.TextEntry { applyEntry(n, cast[TextEntry](el), initial) }
      case BlobKind.TextEditor { reconcileEditor(n, cast[TextEditor](el), initial) }
      case BlobKind.Shape { applyShape(n, cast[Shape](el), initial) }
      case BlobKind.Image { applyImage(n, cast[Image](el), initial) }
      case BlobKind.GpuSurface { applyGpuSurface(n, cast[GpuSurface](el), initial) }
      case BlobKind.Svg { applySvg(n, cast[Svg](el), initial) }
      default { }
    }
    return n
  }

  internal func MountRoot(cell Cell) Node {
    cell.ClaimMount(cell.GetType())
    cell.BindContext(Context, Owner)
    try {
      bindCell(cell)
      cell.SetRebuildSubmission(CellInvalidated)
      cell.mountKey = nil
      return rebuildMounted(nil, cell, nil)
    } catch (error Exception) {
      cell.ReleaseMountClaim(error)
      rethrow
    }
  }

  private func reconcileVirtual(n Node, b Virtual, initial bool) {
    applyStyle(n, b, b.TakesFocus, initial)
    let state = Virtualization.Configure(n)
    state.BindContext(Context, Owner, b.CallbackOwner)
    if let cell = expandingCell { state.DeclaringCell = cell }
    let extent VirtualExtent? = if initial { nil } else { state.Extent() }
    let count int32? = if initial { nil } else { state.ItemCount() }
    try {
      syncChildren(n, state.Prepare(n, b.Source, b.Accessibility?.Role == AccessibilityRole.List), initial)
      state.Commit()
      if !initial {
        if state.LastGeometryChanged { MarkEffects(EL | EP) }
        // Items added or removed out of view leave the children unchanged, but the scroll extent and the
        // announced item count still change, so re-read the rects and refresh accessibility.
        let next = state.Extent()
        if next?.Width != extent?.Width || next?.Height != extent?.Height { MarkEffects(ER | EP) }
        if state.LastAccessibilityChanged || state.ItemCount() != count { MarkEffects(EA) }
      }
    } catch (_ Exception) {
      state.Cancel()
      rethrow
    }
  }

  private func checkHandlePresent(b Blob) {
    if let el = b as Element && el.HasElementHandle && el.Handle == nil {
      throw InvalidOperationException("Element has no ElementHandle")
    }
  }

  private func mountChildren(n Node, children IList[Blob]) {
    let count = children.Count
    if count == 0 { return }
    let virtualRows = FrameRecorder.Current != nil && Virtualization.State(n) != nil
    if count == 1 && !virtualRows {
      checkHandlePresent(children[0])
      let m = Mount(children[0])
      m.Parent = n
      n.AddChild(m)
      return
    }
    validateChildren(children, keyedScratch(), expandingCell)
    let dest = n.EnsureChildren(count)
    for i in 0 ... count {
      let m = Mount(children[i])
      m.Parent = n
      dest.Add(m)
      if virtualRows { FrameWorkCounters.VirtualMounts++ }
    }
  }

  /// A Row or Column has one own FlexDirection. Every other one is an error.
  private func validateFlow(b Element, entries StyleEntries?, own bool) {
    guard let values = entries else { return }
    if styleMaskEmpty(values.FieldMask.And(flowMask)) { return }
    if b is Virtual list && list.IsList {
      throw InvalidOperationException("Virtual.List takes its direction from axis. It has no FlexDirection or FlexWrap.")
    }
    if !(b is Row || b is Column) || !styleMaskHas(values.FieldMask, StyleField.FlexDirection)
      || (own && !values.HasDuplicates) { return }
    var rem = own ? 1 : 0
    var cursor = values.Cursor()
    while cursor.MoveNext() {
      if cursor.Current.Field == StyleField.FlexDirection {
        if rem == 0 { throw InvalidOperationException("Row and Column have a fixed FlexDirection.") }
        rem--
      }
    }
  }

  private func applyStyle(n Node, b Element, focusable bool, initial bool,
    hitTestSelf bool? = nil, tabStop bool? = nil) {
    applyStyleEntries(n, b, b.Entries(), focusable, initial, hitTestSelf, tabStop)
  }

  private func stateEntries(b Element, s Style?, isShape bool) StyleEntries? ->
    if let style = s { checkedEntries(b, style, isShape) } else { nil }

  private func checkedEntries(b Element, s Style, isShape bool) StyleEntries? {
    let e = s.Entries()
    if isShape { cast[Shape](b).FilterPaintEntries(e) }
    validateFlow(b, e, false)
    return e
  }

  private func clearThemeScope(n Node) {
    n.HasThemeScope = false
    n.DeclaredTheme = nil
    n.ThemeTransition = nil
    Res.ApplySubtreeThemeChange(n, nil)
    MarkEffects(EY)
  }

  private func applyStyleEntries(n Node, b Element, entries StyleEntries?, focusable bool,
    initial bool, hitTestSelf bool? = nil, tabStop bool? = nil) {
    n.Context = Context
    n.ContextVersion = Context?.LineageVersion ?? 0uL
    n.CallbackOwner = b.CallbackOwner
    let kindCh = !initial && n.DeclaredBlobKind != b.Kind
    n.DeclaredBlobKind = b.Kind
    let si = b.StyleInteraction
    let isShape = b.Kind == BlobKind.Shape
    validateFlow(b, entries, true)
    let hover = stateEntries(b, si?.HoverStyle, isShape)
    let active = stateEntries(b, si?.ActiveStyle, isShape)
    let focus = stateEntries(b, si?.FocusStyle, isShape)
    let disabled = stateEntries(b, si?.DisabledStyle, isShape)
    let (nextClass, nextDef, nextResets) = (b.className, b.Rare?.DefaultStyle, b.styleStorage.resets)
    var dirty = initial || kindCh || n.ClassName != nextClass
      || !refEq(n.DefaultStyle, nextDef) || !refEq(n.InlineInteraction, si)
      || n.StyleResetsBase != nextResets
    n.ClassName = nextClass
    n.DefaultStyle = nextDef
    n.StyleResetsBase = nextResets
    n.InlineInteraction = si
    let nextDis = b.Disabled
    let nextFoc = focusable && !nextDis
    if initial || !sameStyleEntries(n.BaseStyle, entries) {
      n.BaseStyle = entries
      dirty = true
    }
    let nextEasing = b.TransitionEasing ?? Easing.Linear
    let hasInter = si != nil || n.HoverStyle != nil || n.ActiveStyle != nil || n.FocusStyle != nil
      || n.DisabledStyle != nil || n.TransitionMs != 0.0 || n.TransitionDelayMs != 0.0
      || n.TransitionEasing != nextEasing
    if hasInter && n.SyncStateStyles(hover, active, focus, disabled) { dirty = true }
    if hasInter || !sameTransitionSelection(n.TransitionSelection, allTransitionSelection()) {
      let ms = b.TransitionDuration?.TotalMilliseconds ?? 0.0
      let dl = b.TransitionDelay?.TotalMilliseconds ?? 0.0
      if n.TransitionMs != ms || n.TransitionDelayMs != dl || n.TransitionEasing != nextEasing
        || !sameTransitionSelection(n.TransitionSelection, b.TransitionSelection) {
        n.TransitionMs = ms
        n.TransitionDelayMs = dl
        n.TransitionEasing = nextEasing
        n.TransitionSelection = b.TransitionSelection
        dirty = true
      }
    }
    if initial ? b.LayoutTransition != nil
      : !sameLayoutTransition(LayoutTransitions.Value(n), b.LayoutTransition) {
      LayoutTransitions.Configure(n, b.LayoutTransition, Pump, RetainedInvalidated)
      dirty = true
    }
    let disCh = n.Disabled != nextDis
    if disCh {
      n.Disabled = nextDis
      dirty = true
    }
    if dirty {
      n.StyleDeclarationsDirty = true
      Res.Invalidate(n, initial)
      MarkEffects(EY)
    }
    if !initial && expandingCell == nil && n.HasThemeScope { clearThemeScope(n) }
    let (nextTab, nextAuto) = (tabStop ?? b.TabStop, b.AutoFocus && nextFoc)
    n.HasExplicitHitTestSelf = hitTestSelf != nil || b.HasAuthoredHitTestSelf
    let nextHit = hitTestSelf ?? resolvedHitTestSelf(b, focusable, entries, hover, active)
    n.InlineHitTestSelf = nextHit
    let ptrCh = n.SyncPointerCallbacks(b)
    if disCh || ptrCh || n.TabStop != nextTab || n.Focusable != nextFoc
      || n.AutoFocus != nextAuto || n.HitTestSelf != nextHit {
      n.TabStop = nextTab
      n.Focusable = nextFoc
      n.AutoFocus = nextAuto
      n.HitTestSelf = nextHit
      MarkEffects(EI)
    }
    if initial && nextAuto { Owner?.RequestAutoFocus(n) }
  }

  private func applyContainer(n Node, c Element, initial bool) {
    cfgLayout(n, CustomLayouts.BlobValue(c))
    let focusScope = c.Rare?.ContainerFocusScope
    let scopeTab bool? = focusScope != nil && !c.TakesFocus ? false : nil
    applyStyle(n, c, c.TakesFocus || focusScope != nil, initial, tabStop: scopeTab)
    if ContainerFocusScopes.Configure(Owner?.ContainerFocusNodes, n, focusScope) { MarkEffects(EI | EA) }
    let vp = c.Rare?.VectorViewport
    if !Transforming.SameVectorViewport(Transforming.GetVectorViewport(n), vp) {
      Transforming.SetVectorViewport(n, vp)
      commitEffects(n, EP | EI)
    }
    let drags = c.Rare?.ContainerDragsWindow ?? false
    if n.DragsWindow != drags {
      n.DragsWindow = drags
      MarkEffects(EI)
    }
  }

  private func applyText(n Node, t Text, initial bool) {
    let links = t.LinkSpans
    let hasLinks = (links?.Length ?? 0) > 0
    applyStyle(n, t, t.TakesFocus || !t.HasAuthoredFocusable && (t.Selectable || hasLinks), initial)
    var eff = ((n.TextLinks?.Length ?? 0) > 0) != hasLinks ? (EI | EA) : EN
    n.TextLinks = links
    let nextLink = if let l = links && l.Length > 0 { Math.Min(n.FocusedTextLink, l.Length - 1) } else { -1 }
    if ch(n.FocusedTextLink, nextLink, EP, &eff) { n.FocusedTextLink = nextLink }
    let (svgLayout, svgBase) = (t.SvgTextMode != 0, t.SvgTextMode == 2)
    if n.SvgTextLayout != svgLayout || n.SvgAlphabeticBaseline != svgBase {
      n.SvgTextLayout = svgLayout
      n.SvgAlphabeticBaseline = svgBase
      TextLayouts.Invalidate(n)
      eff = eff | EL | EP
    }
    if ch(n.Selectable, t.Selectable, EI | EP, &eff) {
      n.Selectable = t.Selectable
      n.Anchor = 0
      n.Caret = 0
    }
    let rangeCh = PassiveTextPresentations.Apply(n, t.Content, t.StyleRangeValues)
    if n.Content != t.Content {
      if n.Selectable && !t.Content.StartsWith(n.Content, StringComparison.Ordinal) {
        n.Anchor = 0
        n.Caret = 0
      }
      n.Content = t.Content
      TextLayouts.Invalidate(n, retainContentCache: !rangeCh.Changed)
      eff = eff | EC | EL | EP
    } else if rangeCh.Changed {
      if rangeCh.FlowChanged { TextLayouts.Invalidate(n) } else { TextLayouts.RefreshRich(n) }
      eff = eff | (rangeCh.FlowChanged ? (EL | EP) : EP)
    }
    commitEffects(n, eff)
  }

  private func reconcileEditor(n Node, t TextEditor, initial bool) {
    let layers = t.LayerValues
    applyStyle(n, t, t.TakesFocus, initial)
    var eff = EN
    if let state = n.EditorState {
      if !state.MatchesLayers(layers) { validateEditorLayerOverlaps(layers) }
      state.Apply(layers, t.ReadOnly)
      n.EditorBinding?.SyncRichTextLayer(Owner, t.RichTextLayer, t.ReadOnly)
    } else {
      validateEditorLayerOverlaps(layers)
      n.EditorBinding = TextEditorBinding(n, t.Controller, t, layers, t.ReadOnly,
        RetainedInvalidated, Owner, t.RichTextLayer)
      eff = EC | EL | EP | EI
    }
    if n.EditorReadOnly != t.ReadOnly || n.EditorAcceptsTab != t.AcceptsTab
      || n.InputOptions != t.InputOptions { eff = eff | EI }
    n.EditorReadOnly = t.ReadOnly
    n.EditorAcceptsTab = t.AcceptsTab
    n.InputOptions = t.InputOptions
    if ch(n.Placeholder, t.Placeholder, EP, &eff) { n.Placeholder = t.Placeholder }
    if ch(n.EditorShowLineNumbers, t.ShowLineNumbers, EC | EL | EP | EI, &eff) {
      n.EditorShowLineNumbers = t.ShowLineNumbers
    }
    if ch(n.EditorOverscanLines, t.OverscanLines, EC | EL | EP, &eff) {
      n.EditorOverscanLines = t.OverscanLines
    }
    if n.ed != nil || t.OnChange != nil { n.ensureEditorState().OnChange = t.OnChange }
    if n.ed != nil || t.OnSubmit != nil { n.ensureEditorState().OnSubmit = t.OnSubmit }
    if n.ed != nil || t.OnCommand != nil { n.ensureEditorState().OnCommand = t.OnCommand }
    if (eff & EC) != EN { TextEditorLayouts.Invalidate(n) }
    commitEffects(n, eff)
    let blobs = List[Blob]()
    let slots = List[(string, TextRange, bool)]()
    for layer in layers {
      for p in layer.ReadProjections() {
        if p.Kind != TextProjectionKind.InlineSlot && p.Kind != TextProjectionKind.BlockSlot { continue }
        guard let content = p.Content else { continue }
        let k = textEditorSlotKey(layer, p)
        blobs.Add(Container() { .Key: k, .Position: PositionType.Absolute, content })
        slots.Add((k, p.Range, p.Kind == TextProjectionKind.BlockSlot))
      }
    }
    syncChildren(n, blobs, initial)
    for i in 0 ... Math.Min(slots.Count, n.Children.Count) {
      let (k, r, blk) = slots[i]
      let ed = n.Children[i].ensureEditorState()
      ed.SlotRange = r
      ed.SlotKey = k
      ed.SlotBlock = blk
    }
  }

  private func applyEntry(n Node, t TextEntry, initial bool) {
    applyStyle(n, t, t.TakesFocus, initial)
    var eff = EN
    if ch(n.EditorReadOnly, t.ReadOnly, EP | EI | EA, &eff) { n.EditorReadOnly = t.ReadOnly }
    if ch(n.InputOptions, t.InputOptions, EI, &eff) { n.InputOptions = t.InputOptions }
    let pw = t.Password || t.InputOptions?.Purpose == InputPurpose.Password
    if ch(n.Password, pw, EP | EA, &eff) { n.Password = pw }
    if ch(n.Placeholder, t.Placeholder, EP, &eff) { n.Placeholder = t.Placeholder }
    n.OnChange = t.OnChange
    n.OnSubmit = t.OnSubmit
    let value = t.Value == n.Buffer ? t.Value : TextInput.SingleLine(t.Value)
    if let ctrl = value && n.Focused {
      let synced = if let o = Owner { o.SyncControlledEntry(n, ctrl) }
        else { TextInput.ReplaceEntryValue(n, ctrl) }
      if synced { eff = eff | EC | EP }
    } else if value != nil || initial {
      let txt = value ?? TextInput.SingleLine(t.DefaultValue) ?? ""
      if n.Buffer != txt {
        n.EntryHistory = nil
        n.Buffer = txt
        n.Caret = value != nil ? Math.Min(n.Caret, txt.Length) : txt.Length
        n.Anchor = value != nil ? Math.Min(n.Anchor, txt.Length) : txt.Length
        eff = eff | EC | EP
      }
    }
    commitEffects(n, eff)
  }

  private func rememberStyleRetryRoot(n Node) {
    var root = n
    while let parent = root.Parent { root = parent }
    if styleRetryRoot != root { styleRetryRoot = root }
  }

  private func rebindRetainedContext(n Node, binding Cell? = nil) Node {
    let ver = Context?.LineageVersion ?? 0uL
    if binding == nil && n.Context == Context && n.ContextVersion == ver { return n }
    let prev = Context
    try {
      if let cell = binding ?? n.Fiber {
        if binding == nil { cell.BindContext(Context, Owner) }
        if cell.HasDirtyFor(LayoutCause.None) { return RebuildFiber(n, cell) }
        var prod = cell
        while let child = prod.directChild { prod = child }
        Context = prod.outgoingContext
      }
      n.Context = Context
      n.ContextVersion = Context?.LineageVersion ?? 0uL
      if binding == nil && n.Fiber == nil && !n.HasContextDependentSubtree { return n }
      Virtualization.State(n)?.BindContext(Context, Owner, n.CallbackOwner)
      n.RetainedSizedState?.BindContext(Context, Owner, n.CallbackOwner)
      for i in 0 ... n.Children.Count {
        let old = n.Children[i]
        let child = rebindRetainedContext(old)
        if child != old {
          child.Parent = n
          n.Children[i] = child
          MarkEffects(EStruct)
        }
      }
      return n
    } finally { Context = prev }
  }

  private func diffCore(n Node, b Blob) Node {
    b.Freeze()
    if recyclingRow { n.Key = b.Key }
    if !recyclingRow && n.Fiber == nil && refEq(n.RetainedBlob, b)
      && pendingHandleMoves?.ContainsKey(n) != true {
      let ver = Context?.LineageVersion ?? 0uL
      if !n.HasDynamicDescendant && !n.HasContextDependentSubtree {
        n.Context = Context
        n.ContextVersion = ver
        return n
      }
      if n.Context == Context && n.ContextVersion == ver {
        if !n.HasDynamicDescendant { return n }
        let staticCh IList[Blob]? = if b.Kind == BlobKind.Container || b.Kind == BlobKind.Button {
          cast[Element](b).FreezeChildren()
        } else { nil }
        if let chList = staticCh && chList.Count == n.Children.Count {
          return diffRetainedStaticChildren(n, chList)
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
      MarkEffects(EStruct)
      return replacement
    }
    let res = if b.Kind == BlobKind.Cell { expandCellAt(n, b, n.Fiber, nil) }
      else if nodeKindFor(b.Kind) != nil {
        canReuseNode(n, b) ? reconcileElement(n, cast[Element](b), false) : replace(n, b)
      } else { throw NotSupportedException("Reconciler.Diff: unhandled Blob kind " + b.GetType().Name) }
    if b.Kind != BlobKind.Cell { reconcileSparseState(res, b) }
    recordRetainedBlob(res, b)
    if res != n {
      if deferredRetirement != n { NodeLifecycle.DisposeTree(n) }
      MarkEffects(EStruct)
    }
    return res
  }

  private func diffRetainedStaticChildren(n Node, children IList[Blob]) Node {
    var hasDyn = false
    var hasCtx = n.Kind == NodeKind.Image
    var changed = false
    for i in 0 ... n.Children.Count {
      let prior = n.Children[i]
      if !prior.HasDynamicDescendant {
        if prior.HasContextDependentSubtree { hasCtx = true }
        continue
      }
      let child = Diff(prior, children[i])
      if child != prior {
        MarkEffects(EStruct)
        changed = true
      }
      child.Parent = n
      n.Children[i] = child
      if child.HasDynamicDescendant { hasDyn = true }
      if child.HasContextDependentSubtree { hasCtx = true }
    }
    if changed { invalidateChildStructure(n) }
    n.HasDynamicDescendant = hasDyn
    n.HasContextDependentSubtree = hasDyn || hasCtx
    return n
  }

  private func recordRetainedBlob(n Node, b Blob) {
    let hasHandle = if let el = b as Element { el.HasElementHandle } else { false }
    let retainable = !hasHandle && switch b.Kind {
      case BlobKind.Container, BlobKind.Button, BlobKind.Text: true
      case BlobKind.Shape: cast[Shape](b).Draw == nil && cast[Shape](b).Stroke?.Dashes == nil
      case BlobKind.Svg: cast[Svg](b).Source?.HasPlaybackTracks != true
      case _: false
    }
    if b.Kind == BlobKind.Cell || !retainable {
      if b.Kind != BlobKind.Cell { n.RetainedBlob = nil }
      n.HasDynamicDescendant = true
      n.HasContextDependentSubtree = true
      return
    }
    var hasDyn = false
    var hasCtx = n.Kind == NodeKind.Image
    for i in 0 ... n.Children.Count {
      let c = n.Children[i]
      if c.HasDynamicDescendant { hasDyn = true }
      if c.HasContextDependentSubtree { hasCtx = true }
      if hasDyn && hasCtx { break }
    }
    n.RetainedBlob = b
    n.HasDynamicDescendant = hasDyn
    n.HasContextDependentSubtree = hasDyn || hasCtx
  }

  private func invalidateParentLayout(n Node) {
    if let p = n.Parent {
      p.RetainedCustomLayout?.ChildInvalidated()
      FlexLayoutEngine.Invalidate(p)
    }
    MarkEffects(EL | EP)
  }

  private func reconcileSparseState(n Node, b Blob) {
    if let el = b as Element {
      if el.HasElementHandle || n.HasElementHandle || pendingHandleMoves?.ContainsKey(n) == true {
        syncElementHandle(n, el.Handle)
      }
      if (el.HasSparseInputState || n.HasSparseInputState) && InputMetadata.Sync(n, el) { MarkEffects(EI) }
      if (el.HasAccessibility || n.HasAccessibilityDeclaration) && AccessibilityMetadata.Sync(n, el) {
        MarkEffects(EA)
      }
    }
    if (b.HasLayoutTraits || n.HasLayoutTraits) && LayoutTraits.Sync(n, b) { invalidateParentLayout(n) }
  }

  private func syncCellSlotTraits(n Node, cell Cell) {
    var merged = cell.slotLayoutTraits
    var child = cell.directChild
    while let cur = child {
      merged = LayoutTraits.Merge(merged, cur.slotLayoutTraits)
      child = cur.directChild
    }
    if (merged != nil || n.SlotLayoutTraitValues != nil) && LayoutTraits.SyncSlot(n, merged) {
      invalidateParentLayout(n)
    }
  }

  private func replace(n Node, b Blob) Node {
    let prev = ElementHandles.Detach(n)
    try { return mountCore(b) }
    catch (_ Exception) {
      if let h = prev { ElementHandles.Bind(n, h, Owner) }
      rethrow
    }
  }

  private func prepareCellInput(cell Cell, e Blob) {
    cell.slotLayoutTraits = LayoutTraits.SnapshotOrNil(e.Rare?.LayoutTraits)
    bindCell(cell)
    cell.SetRebuildSubmission(nil)
    configureCell(cell, e)
    cell.SetRebuildSubmission(CellInvalidated)
  }

  private func expandCellAt(existing Node?, e Blob, prior Cell?, owner Cell?) Node {
    if let cell = prior && e.MatchesCell(cell) {
      let frameCh = cell.incomingContext != Context
        || cell.incomingContextVersion != (Context?.LineageVersion ?? 0uL)
      prepareCellInput(cell, e)
      if let ex = existing && (!cell.IsDirty() || !cell.IsDirtyFor(CauseFilter)) {
        trackContext(cell, true)
        if let child = cell.directChild && child.HasDirtyFor(CauseFilter) {
          let rebuilt = rebuildMounted(ex, child, cell)
          if owner == nil { syncCellSlotTraits(rebuilt, cell) }
          return rebuilt
        }
        let retained = frameCh ? rebindRetainedContext(ex, cell) : ex
        if let p = owner { p.directChild = cell }
        else {
          retained.Fiber = cell
          syncCellSlotTraits(retained, cell)
        }
        return retained
      }
      return rebuildMounted(existing, cell, owner)
    }
    var env = ContextEnvironment.Current
    env.CallbackCell = e.CallbackOwner
    let prevEnv = ContextEnvironment.Enter(env)
    var fresh Cell
    try {
      let created = e.CreateCell()
      if refEq(created, nil) {
        throw InvalidOperationException(
          "Cell.Mount factory for ${e.DeclaredCellType.Name} returned nil: " +
          "return a fresh Cell instance from the factory.")
      }
      created.ClaimMount(e.DeclaredCellType)
      fresh = created
    } finally { ContextEnvironment.Current = prevEnv }
    fresh.mountKey = e.Key
    // A new Cell gets new elements, so it does not take over the text, focus and scroll position of the old ones.
    let replaced = recyclingRow ? nil : existing
    let handle = if let n = replaced { ElementHandles.Detach(n) } else { nil }
    try {
      prepareCellInput(fresh, e)
      let res = rebuildMounted(replaced == nil ? existing : nil, fresh, owner)
      if let n = replaced && owner != nil {
        n.Fiber = nil
        NodeLifecycle.DisposeTree(n)
      }
      prior?.DisposeMounted()
      return res
    } catch (_ Exception) {
      if let h = handle { ElementHandles.Bind(replaced!!, h, Owner) }
      fresh.DisposeMounted()
      rethrow
    }
  }

  private func mountOrDiffCellInner(existing Node?, cell Cell, inner Blob, ref detached Node?) Node {
    if inner.Kind == BlobKind.Cell { return expandCellAt(existing, inner, cell.directChild, cell) }
    if let direct = cell.directChild {
      cell.directChild = nil
      direct.DisposeMounted()
    }
    var res Node
    if let n = existing {
      n.Fiber = nil
      detached = n
      n.Key = recyclingRow ? inner.Key : cell.outputKey
      res = Diff(n, inner)
    } else { res = Mount(inner) }
    cell.outputKey = inner.Key
    return res
  }

  private func renderAndMount(target Node?, cell Cell, ref detached Node?) Node {
    let inner = renderCell(cell)
    trackContext(cell)
    Context = cell.outgoingContext
    return mountOrDiffCellInner(target, cell, inner, ref detached)
  }

  internal func rebuildMounted(existing Node?, cell Cell, owner Cell?) Node {
    let prevDepth = enterTree(existing?.Parent)
    let (slotKey, top, prevCtx, prevCell, prevOrigin) =
      (existing?.Key, existing?.Fiber, Context, expandingCell, LayoutOrigin.Current)
    expandingCell = cell
    let cause = cell.DirtyCause
    if cause != LayoutCause.None { LayoutOrigin.Current = cause }
    cell.ClearDirty()
    var ok = false
    var detached Node? = nil
    try {
      var res Node
      try { res = renderAndMount(existing, cell, ref detached) }
      catch (error Exception) {
        if !takeError(cell, error) { rethrow }
        let target = if let d = detached && !d.Retired { d }
          else if let ex = existing && !ex.Retired { ex } else { nil }
        res = renderAndMount(target, cell, ref detached)
      }
      if let p = owner {
        p.directChild = cell
        res.Fiber = top
        res.Key = slotKey
      } else {
        res.Fiber = cell
        res.Key = cell.mountKey
        syncCellSlotTraits(res, cell)
      }
      res.HasDynamicDescendant = true
      res.HasContextDependentSubtree = true
      cell.AttachMount(res, owner)
      res.Fiber?.RefreshDirectMounts(res)
      if let a = cell as AccessibilityAttachmentCell { a.Register(attachmentRegistry()) }
      if owner == nil { syncNodeThemeScope(res, existing == nil) }
      ok = true
      return res
    } finally {
      Context = prevCtx
      expandingCell = prevCell
      LayoutOrigin.Current = prevOrigin
      treeDepth = prevDepth
      if !ok {
        cell.contextReader?.Cancel()
        if let prior = detached && !prior.Retired {
          prior.Fiber ??= top
          prior.Key = slotKey
        }
        cell.DirtyCause = LayoutOrigin.Combine(cell.DirtyCause, cause)
        cell.RestoreDirtyAndSubmit()
      }
    }
  }

  private func syncNodeThemeScope(n Node, initial bool) {
    var deepest ThemeScopeProvider?
    var cursor = n.Fiber
    while let cur = cursor {
      if let prov = cur as ThemeScopeProvider {
        prov.AttachResolver(Res)
        if prov.DeclaredTheme != nil { deepest = prov }
      }
      cursor = cur.directChild
    }
    if let prov = deepest {
      let (wasScoped, prevTheme) = (n.HasThemeScope, n.DeclaredTheme)
      n.HasThemeScope = true
      n.DeclaredTheme = prov.DeclaredTheme
      n.ThemeTransition = prov.Transition
      if !wasScoped && initial {
        n.StyleDeclarationsDirty = true
        Res.Invalidate(n, true)
        MarkEffects(EY)
      } else if !wasScoped || !refEq(prevTheme, prov.DeclaredTheme) {
        Res.ApplySubtreeThemeChange(n, prov.Transition)
        MarkEffects(EY)
      }
    } else if n.HasThemeScope { clearThemeScope(n) }
  }

  private func retryStyles(n Node) {
    if n.Retired { return }
    Res.Invalidate(n, false)
    for child in n.Children { retryStyles(child) }
  }

  internal func RebuildFiber(n Node, cell Cell) Node {
    if operationDepth == 0 { rememberStyleRetryRoot(n) }
    operationDepth++
    let prevDepth = treeDepth
    treeDepth = 0
    try { return rebuildDirty(n, cell, nil) }
    finally {
      operationDepth--
      treeDepth = prevDepth
    }
  }

  private func rebuildDirty(n Node, cell Cell, owner Cell?) Node {
    if cell.IsDirtyFor(CauseFilter) {
      try { return rebuildMounted(n, cell, owner) }
      catch (error Exception) {
        // The Cells above do not rebuild now, so the error would not pass them.
        guard let taker = cell.CellAbove?.CatchError(error, lastErrorSource!!) else { rethrow }
        if let window = Owner { window.errorTaker = taker }
        return n
      }
    }
    if let child = cell.directChild && child.HasDirtyFor(CauseFilter) {
      let rebuilt = rebuildDirty(n, child, cell)
      if owner == nil { syncCellSlotTraits(rebuilt, cell) }
      return rebuilt
    }
    return n
  }

  private func applyShape(n Node, s Shape, initial bool) {
    if let start = s.StrokeStart && start > (s.StrokeEnd ?? 1.0) {
      throw ArgumentOutOfRangeException("StrokeStart")
    }
    applyStyleEntries(n, s, s.PaintEntries(), s.TakesFocus, initial)
    var eff = EN
    if let draw = s.Draw {
      if initial || !Object.ReferenceEquals(n.LastShapeBlob, s) || !Object.Equals(n.ShapePainterDraw, draw) {
        eff = eff | EC | EP | EI
      }
      n.LastShapeBlob = s
      n.ShapePainterDraw = draw
      let painter = n.ShapePainter ?? Painter()
      n.ShapePainter = painter
      painter.BindOwner(Owner, RetainedInvalidated)
      if !n.ShapePath.Equals(VectorPath.None) {
        n.ShapePath = VectorPath.None
        FlexLayoutEngine.Invalidate(n)
        eff = eff | EL
      }
    } else {
      n.LastShapeBlob = nil
      if n.ShapePainterDraw != nil {
        n.ShapePainterDraw = nil
        n.ShapePainter?.Dispose()
        n.ShapePainter = nil
        eff = eff | EC | EP | EI
      }
      if !n.ShapePath.Equals(s.Path) {
        n.ShapePath = s.Path
        FlexLayoutEngine.Invalidate(n)
        eff = eff | EC | EL | EP | EI
      }
    }
    if ch(n.ShapeStrokeInset, s.StrokeInset, EP | EI, &eff) { n.ShapeStrokeInset = s.StrokeInset }
    commitEffects(n, eff)
  }

  private func syncFallbackChild(n Node, content Blob?) {
    if let child = content {
      diffChildren(n, []Blob{Container{ Width: Length.Percent(100.0), Height: Length.Percent(100.0),
        OverflowX: Overflow.Hidden, OverflowY: Overflow.Hidden, child }})
    } else if n.Children.Count > 0 { diffChildren(n, Array.Empty[Blob]()) }
  }

  private func applyImage(n Node, i Image, initial bool) {
    applyStyle(n, i, i.TakesFocus, initial)
    let source = i.Source is NoImage ? nil : i.Source
    let srcCh = initial || n.ImageSource != source
    if let b = ImageLayouts.Binding(n), let src = source && !srcCh && b.PixelsPerUnit != i.PixelsPerUnit {
      ImageLayouts.ApplySource(n, src, n.ImageFit, ImageCompleted, Owner, i.PixelsPerUnit)
      MarkEffects(EL | EP)
    }
    if srcCh {
      if let src = source {
        ImageLayouts.ApplySource(n, src, n.ImageFit, ImageCompleted, Owner,
          i.PixelsPerUnit, i.KeepPreviousWhilePending)
      } else { ImageLayouts.Dispose(n) }
      commitEffects(n, EC | EL | EP)
    }
    let binding = ImageLayouts.Binding(n)
    if let cur = binding { cur.Declaration = i }
    let content = if binding?.AcceptedFailed == true { i.Fallback }
      else if binding?.AcceptedComplete == false && binding?.RetainedFallback == nil { i.Placeholder }
      else { nil }
    syncFallbackChild(n, content)
  }

  internal func RefreshImageContent(n Node, image Image) { runVoid(n, () -> applyImage(n, image, false)) }

  private func applySvg(n Node, v Svg, initial bool) {
    applyStyle(n, v, v.TakesFocus, initial)
    let state = VectorLayouts.Ensure(n)
    let src = v.Source?.Asset
    let nextW = src != nil ? float32(src.ViewBoxWidth) : 0.0F
    let nextH = src != nil ? float32(src.ViewBoxHeight) : 0.0F
    if n.ImageIntrinsicWidth != nextW || n.ImageIntrinsicHeight != nextH {
      n.ImageIntrinsicWidth = nextW
      n.ImageIntrinsicHeight = nextH
      FlexLayoutEngine.Invalidate(n)
      MarkEffects(EL | EP)
    }
    state.Playing = v.Playing
    if initial || !refEq(state.Source, src) || state.Fit != v.Fit {
      state.DisposePlayer()
      state.DisposeTextNodes()
      state.Source = src
      state.Fit = v.Fit
      if let asset = src && asset.HasPlaybackTracks {
        state.Player = VectorAnimationPlayer(n, asset, RetainedInvalidated)
      }
      state.Player?.Configure(Pump, v.Playing)
      if n.Children.Count > 0 { diffChildren(n, Array.Empty[Blob]()) }
      commitEffects(n, EC | EP)
    } else { state.Player?.Configure(Pump, v.Playing) }
  }

  private func applyGpuSurface(n Node, s GpuSurface, initial bool) {
    applyStyle(n, s, s.TakesFocus, initial)
    if initial || !refEq(GpuSurfaceLayouts.Session(n), s.Session) {
      if let session = s.Session {
        GpuSurfaceLayouts.ApplySession(n, session, s.Fit, ImageCompleted, Owner)
      } else { GpuSurfaceLayouts.Dispose(n) }
      commitEffects(n, EC | EL | EP)
    } else if n.ImageFit != s.Fit {
      n.ImageFit = s.Fit
      commitEffects(n, EP)
    }
    let binding = GpuSurfaceLayouts.Binding(n)
    if let cur = binding {
      cur.Declaration = s
      MarkEffects(GpuSurfaceLayouts.ApplyScaling(n, cur, s.PixelsPerUnit,
        s.Sampling == GpuSurfaceSampling.Nearest))
    }
    syncFallbackChild(n, if binding?.Frame == nil { s.Fallback } else { nil })
  }

  internal func RefreshGpuSurfaceContent(n Node, surface GpuSurface) {
    runVoid(n, () -> applyGpuSurface(n, surface, false))
  }

  private func checkPortalRect(rect ElementRect?, name string) {
    guard let r = rect else { return }
    if !Single.IsFinite(float32(r.X)) || !Single.IsFinite(float32(r.Y))
      || !Single.IsFinite(float32(r.Width)) || !Single.IsFinite(float32(r.Height))
      || r.Width < 0.0 || r.Height < 0.0 { throw ArgumentOutOfRangeException(name) }
  }

  private func applyPortal(n Node, p Portal, initial bool, hitTestSelf bool = false) {
    if !validPortalPlacement(p.Placement) { throw ArgumentOutOfRangeException("Placement") }
    if p.Anchor == nil && p.NeedsAnchor {
      throw InvalidOperationException(
        "Portal.Placement, AnchorRect, CollisionBounds and HideWhenAnchorClipped need an anchor: set Portal.Anchor.")
    }
    checkPortalRect(p.AnchorRect, "AnchorRect")
    checkPortalRect(p.CollisionBounds, "CollisionBounds")
    cfgLayout(n, p.Layout)
    let hasDismiss = p.OnDismiss != nil
    let options FocusScopeOptions? = if let s = p.FocusScope { s }
      else if hasDismiss { Portals.DefaultScopeOptions } else { nil }
    let prev = Portals.State(n)
    let po = prev?.Options
    let scopeCh = (po == nil) != (options == nil) || po?.Modal != options?.Modal
      || po?.RestoreFocus != options?.RestoreFocus || po?.InitialFocus != options?.InitialFocus
      || (prev?.Dismiss != nil) != hasDismiss
    let hitSelf = p.HasAuthoredHitTestSelf ? p.AuthoredHitTestSelf : hitTestSelf
    let scopeTab bool? = options != nil && !p.TakesFocus ? false : nil
    applyStyle(n, p, p.TakesFocus || options != nil, initial, hitSelf, scopeTab)
    Portals.Configure(n, options, p.OnDismiss, Portals.State(n)?.Scrim)
    let scrimEff = Portals.SyncScrim(n, p.Scrim ?? n.PortalScrimColor, options?.Modal == true, Context)
    if scrimEff != EN { MarkEffects(scrimEff) }
    if !initial && scopeCh { MarkEffects(EI | EA) }
    let pb = n.PortalBounds
    if n.PortalAnchor != p.Anchor || n.PortalPlacement != p.Placement || pb?.AnchorRect != p.AnchorRect
      || pb?.CollisionBounds != p.CollisionBounds
      || (pb?.HideWhenAnchorClipped == true) != p.HideWhenAnchorClipped {
      n.PortalAnchor = p.Anchor
      n.PortalPlacement = p.Placement
      if p.AnchorRect != nil || p.CollisionBounds != nil || p.HideWhenAnchorClipped {
        let b = pb ?? PortalPlacementBounds{}
        b.AnchorRect = p.AnchorRect
        b.CollisionBounds = p.CollisionBounds
        b.HideWhenAnchorClipped = p.HideWhenAnchorClipped
        n.PortalBounds = b
      } else { n.PortalBounds = nil }
      n.PortalAnchorResolved = false
      n.PortalPlacementHidden = p.Anchor != nil
      n.PortalAnchorClipped = false
      if !initial { MarkEffects(EL | EP | EI | EA) }
    }
  }

  internal func diffChildren(n Node, blobs IList[Blob]) {
    if styleRetryRoot == nil { rememberStyleRetryRoot(n) }
    if n.Children.Count == 0 && blobs.Count == 0 { return }
    if !recyclingRow && n.Children.Count == 1 && blobs.Count == 1 {
      let (b0, c0) = (blobs[0], n.Children[0])
      checkHandlePresent(b0)
      if b0.Key == c0.Key {
        let child = Diff(c0, b0)
        child.Parent = n
        n.Children[0] = child
        if child != c0 {
          MarkEffects(EStruct)
          invalidateChildStructure(n)
        }
        return
      }
    }
    let scratch = keyedScratch()
    let hasKeys = validateChildren(blobs, scratch, expandingCell)
    if recyclingRow {
      for i in 0 ... Math.Min(n.Children.Count, blobs.Count) { n.Children[i].Key = blobs[i].Key }
    }
    diffChildList(n, blobs, scratch, hasKeys, hasKeys && childOrderChanged(n.Children, blobs))
  }

  private func canReuseNode(n Node, b Blob) bool {
    if b.Kind == BlobKind.VirtualRetained { return !n.Retired && n.Key == b.Key }
    if b.Kind == BlobKind.Cell { return if let f = n.Fiber { b.MatchesCell(f) } else { recyclingRow } }
    if n.Fiber != nil || n.Key != b.Key { return false }
    return switch b.Kind {
      case BlobKind.Virtual: n.Kind == NodeKind.Container && !n.IsPortal && (recyclingRow || Virtualization.State(n) != nil)
      case BlobKind.Sized: n.Kind == NodeKind.Container && !n.IsPortal && (recyclingRow || n.SolverMode == LayoutSolverMode.Sized)
      case BlobKind.Button: n.Kind == NodeKind.Button
      case BlobKind.Portal: n.Kind == NodeKind.Container && n.IsPortal
      case BlobKind.Container:
        n.Kind == NodeKind.Container && !n.IsPortal && !n.HasVectorState
          && Virtualization.State(n) == nil && n.SolverMode != LayoutSolverMode.Sized
      case BlobKind.Svg: n.Kind == NodeKind.Container && n.HasVectorState
      case BlobKind.Text: n.Kind == NodeKind.Text
      case BlobKind.TextEntry: n.Kind == NodeKind.Entry
      case BlobKind.TextEditor: n.Kind == NodeKind.Editor && cast[TextEditor](b).CanKeep(n.EditorBinding)
      case BlobKind.Shape: n.Kind == NodeKind.Shape
      case BlobKind.Image: n.Kind == NodeKind.Image && !n.HasGpuSurfaceState
      case BlobKind.GpuSurface: n.Kind == NodeKind.Image && n.HasGpuSurfaceState
      case _: false
    }
  }

  private func rentCopy(n Node, start int32, count int32) []Node {
    let r = ArrayPool[Node].Shared.Rent(count)
    for i in 0 ... count { r[i] = n.Children[start + i] }
    return r
  }

  private func matchKeyedChildren(n Node, blobs IList[Blob], scratch ChildDiffScratch,
    out matched []?Node?, out nextBuf []?Node, out retireBuf []?Node, out retireCount int32) {
    let (count, oldCount) = (blobs.Count, n.Children.Count)
    matched = nil
    nextBuf = nil
    retireBuf = nil
    retireCount = 0
    if count == 0 {
      if oldCount > 0 {
        retireBuf = rentCopy(n, 0, oldCount)
        retireCount = oldCount
      }
      return
    }
    let mBuf = ArrayPool[Node?].Shared.Rent(count)
    matched = mBuf
    nextBuf = ArrayPool[Node].Shared.Rent(count)
    var prefix = 0
    while prefix < oldCount && prefix < count && n.Children[prefix].Key == blobs[prefix].Key {
      mBuf[prefix] = n.Children[prefix]
      prefix++
    }
    var suffix = 0
    while (oldCount - 1 - suffix) >= prefix && (count - 1 - suffix) >= prefix
      && n.Children[oldCount - 1 - suffix].Key == blobs[count - 1 - suffix].Key {
      mBuf[count - 1 - suffix] = n.Children[oldCount - 1 - suffix]
      suffix++
    }
    let (oldEnd, newEnd) = (oldCount - suffix, count - suffix)
    let oldMid = oldEnd - prefix
    if oldMid == 0 {
      for i in prefix ... newEnd { mBuf[i] = nil }
    } else if prefix == newEnd {
      retireBuf = rentCopy(n, prefix, oldMid)
      retireCount = oldMid
    } else {
      let keyed = scratch.Keyed
      keyed.Clear()
      let usedOld = ArrayPool[bool].Shared.Rent(oldMid)
      Array.Clear(usedOld, 0, oldMid)
      try {
        for i in prefix ... oldEnd { if let key = n.Children[i].Key { keyed.Add(key, i) } }
        for i in prefix ... newEnd {
          var hit Node?
          if let key = blobs[i].Key {
            if keyed.TryGetValue(key, out var idx) && !usedOld[idx - prefix] {
              usedOld[idx - prefix] = true
              hit = n.Children[idx]
            }
          } else if i < oldEnd && !usedOld[i - prefix] && n.Children[i].Key == nil {
            usedOld[i - prefix] = true
            hit = n.Children[i]
          }
          mBuf[i] = hit
        }
        var rBuf []?Node
        for i in prefix ... oldEnd {
          if !usedOld[i - prefix] {
            let dst = rBuf ?? ArrayPool[Node].Shared.Rent(oldMid)
            rBuf = dst
            dst[retireCount] = n.Children[i]
            retireCount++
          }
        }
        retireBuf = rBuf
      } finally {
        keyed.Clear()
        ArrayPool[bool].Shared.Return(usedOld, false)
      }
    }
  }

  private func diffChildList(n Node, blobs IList[Blob], scratch ChildDiffScratch?,
    keyed bool, orderChanged bool) {
    let virtualState = keyed ? Virtualization.State(n) : nil
    let virtualRows = FrameRecorder.Current != nil && virtualState != nil
    let (count, oldCount) = (blobs.Count, n.Children.Count)
    var childrenChanged = orderChanged || (!keyed && count != oldCount)
    var committed = false
    var matched []?Node?
    var nextBuf []?Node
    var retireBuf []?Node
    var retireCount int32
    var extraRetire List[Node]? = nil
    var provisional List[Node]? = nil
    var replacements List[ChildDiffReplacement]? = nil
    var handleReplacements List[ChildDiffHandleReplacement]? = nil

    try {
      if orderChanged {
        matchKeyedChildren(n, blobs, scratch ?? keyedScratch(),
          out matched, out nextBuf, out retireBuf, out retireCount)
        MarkEffects(EStruct)
      } else if !keyed && count < oldCount {
        retireCount = oldCount - count
        retireBuf = rentCopy(n, count, retireCount)
      } else if !keyed && count > oldCount { nextBuf = ArrayPool[Node].Shared.Rent(count) }

      for i in 0 ... count {
        let blob = blobs[i]
        let match Node? = if let m = matched { m[i] } else if i < oldCount { n.Children[i] } else { nil }
        var child Node
        if let hit = match && canReuseNode(hit, blob) {
          if let cell = hit.Fiber {
            let (oldKey, oldOut, oldNode, oldOwner, oldRet, oldH) = (hit.Key, cell.outputKey,
              cell.mountedNode, cell.mountedOwner, hit.Retired, ElementHandles.Current(hit))
            let prevDef = deferredRetirement
            deferredRetirement = hit
            try { child = Diff(hit, blob) } finally { deferredRetirement = prevDef }
            if child != hit {
              push(&replacements, ChildDiffReplacement(hit, child, cell, oldKey, oldOut,
                oldNode, oldOwner, oldRet, oldH))
              push(&extraRetire, hit)
            }
          } else { child = Diff(hit, blob) }
          if child != hit {
            MarkEffects(EStruct)
            childrenChanged = true
          }
          if virtualRows {
            if child == hit { FrameWorkCounters.VirtualReuses++ }
            else { FrameWorkCounters.VirtualMounts++ }
          }
        } else {
          if let hit = match {
            let oldH = ElementHandles.Current(hit)
            child = replace(hit, blob)
            if let h = oldH { push(&handleReplacements, ChildDiffHandleReplacement(hit, h)) }
            push(&extraRetire, hit)
          } else {
            child = if let s = virtualState { recycleVirtualRow(s, blob) ?? Mount(blob) }
              else { Mount(blob) }
          }
          if virtualRows { FrameWorkCounters.VirtualMounts++ }
          push(&provisional, child)
          MarkEffects(EStruct)
          childrenChanged = true
        }
        if let buf = nextBuf { buf[i] = child }
        else if child != match {
          let buf = ArrayPool[Node].Shared.Rent(count)
          nextBuf = buf
          for j in 0 ... i { buf[j] = n.Children[j] }
          buf[i] = child
        }
      }

      if orderChanged { n.ClearChildren() }
      else if count < oldCount {
        n.RemoveChildrenRange(count, retireCount)
        MarkEffects(EStruct)
      }
      if let buf = nextBuf {
        let dest = n.EnsureChildren(count)
        for i in 0 ... count {
          let c = buf[i]
          if i < dest.Count { dest[i] = c } else { dest.Add(c) }
          c.Parent = n
        }
      } else if recyclingRow {
        for i in 0 ... count { n.Children[i].Parent = n }
      }
      committed = true
      if childrenChanged { invalidateChildStructure(n) }
      if retireCount != 0 || extraRetire != nil {
        if let err = retireNodes(virtualState, retireBuf, retireCount, extraRetire) {
          System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(err).Throw()
        }
      }
    } catch (_ Exception) {
      if !committed {
        rollbackReplacements(replacements)
        let _ = retireNodes(nil, nil, 0, provisional)
        rollbackHandleReplacements(handleReplacements)
      }
      rethrow
    } finally {
      if let buf = matched { ArrayPool[Node?].Shared.Return(buf, true) }
      if let buf = nextBuf { ArrayPool[Node].Shared.Return(buf, true) }
      if let buf = retireBuf { ArrayPool[Node].Shared.Return(buf, true) }
    }
  }

  private func keyedScratch() ChildDiffScratch ->
    ChildScratch ?? (fallbackChildScratch ??= ChildDiffScratch())
}

internal func validateChildren(blobs IList[Blob], scratch ChildDiffScratch, parent Cell?) bool {
  var hasKeys = false
  var hasHandles = false
  let pName = parent?.GetType().Name ?? "<no Cell>"
  try {
    for i in 0 ... blobs.Count {
      let blob = blobs[i]
      if let key = blob.Key {
        hasKeys = true
        if !scratch.IncomingKeys.Add(key) {
          let ct = blob.Kind == BlobKind.Cell ? blob.DeclaredCellType : blob.GetType()
          throw InvalidOperationException(
            "Duplicate key '$key' in ${pName}.Build child $i (${ct.Name}): " +
            "assign a stable unique key to each sibling.")
        }
      }
      if let el = blob as Element && el.HasElementHandle {
        guard let handle = el.Handle else {
          throw InvalidOperationException("Element has no ElementHandle")
        }
        hasHandles = true
        if !scratch.IncomingHandles.Add(handle) {
          throw InvalidOperationException(
            "Repeated ElementHandle in ${pName}.Build child $i (${blob.GetType().Name}): " +
            "create a separate ElementHandle for each child.")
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
  if a == b { return true }
  guard let left = a else { return b == nil }
  guard let right = b else { return false }
  if left.Count != right.Count || left.FieldMask.Low != right.FieldMask.Low
    || left.FieldMask.High != right.FieldMask.High { return false }
  if Object.ReferenceEquals(left.Base, right.Base) {
    for i in 0 ... left.LocalCount {
      let (l, r) = (left.LocalAt(i), right.LocalAt(i))
      if l.Field != r.Field || !sameStyleEntry(l, r) { return false }
    }
    return true
  }
  var lc = left.Cursor()
  var rc = right.Cursor()
  while lc.MoveNext() && rc.MoveNext() {
    if lc.Current.Field != rc.Current.Field || !sameStyleEntry(lc.Current, rc.Current) { return false }
  }
  return true
}

internal func childOrderChanged(old IList[Node], blobs IList[Blob]) bool {
  if old.Count != blobs.Count { return true }
  for i in 0 ... blobs.Count { if old[i].Key != blobs[i].Key { return true } }
  return false
}
