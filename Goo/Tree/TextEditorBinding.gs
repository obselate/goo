package Goo

import System
import System.Collections.Generic

internal sealed class TextEditorBinding : IDisposable {
  private let node Node
  private let document TextDocument
  private let controller TextEditorController
  internal let OwnsController bool
  private let retainedInvalidated Action[ReconcileEffects]?
  private var composition TextComposition?
  private var scrollTargetX float64
  private var scrollTargetY float64
  private var tabWidth int32
  private var richClipboard RichTextClipboard?
  private var richLayer TextPresentationLayer?
  private var disposed bool
  internal let RenderState TextEditorRenderState
  internal prop Controller TextEditorController { get -> controller }

  internal init(node Node, given TextEditorController?, editor TextEditor, layers []TextPresentationLayer,
    readOnly bool, retainedInvalidated Action[ReconcileEffects]?, owner Window? = nil, richTextLayer TextPresentationLayer? = nil) {
    let controller = given ?? editor.OwnController()
    controller.Attach(node)
    this.node = node
    this.controller = controller
    OwnsController = given == nil
    document = controller.Document
    this.retainedInvalidated = retainedInvalidated
    RenderState = TextEditorRenderState(node, document, controller, layers, readOnly)
    composition = controller.Composition
    scrollTargetX = controller.ScrollTargetX
    scrollTargetY = controller.ScrollTargetY
    tabWidth = controller.TabWidth
    document.Committed += onDocumentCommitted
    document.Changed += onDocumentChanged
    controller.Changed = onControllerChanged
    controller.Submitted = onSubmitted
    controller.Intercept = onCommand
    if let window = owner { controller.Run = command -> window.ExecuteEditor(node, command) }
    TextEditorLayerBindings.Register(this)
    SyncRichTextLayer(owner, richTextLayer, readOnly)
  }

  internal func SyncRichTextLayer(owner Window?, layer TextPresentationLayer?, readOnly bool) {
    if disposed { return }
    if Object.ReferenceEquals(richLayer, layer) && (richClipboard != nil) == (owner != nil && layer != nil) {
      if let active = richClipboard { active.ReadOnly = readOnly }
      return
    }
    richClipboard?.Dispose()
    richClipboard = nil
    richLayer = layer
    if let win = owner, let active = layer {
      let created = RichTextClipboard(win, controller, active, elementHandles)
      created.ReadOnly = readOnly
      richClipboard = created
    }
  }

  internal func ApplyPresentation(owner Window) {
    if CellOwnership.Nearest(node)?.contextWindow != owner
      || !LayoutOrigin.IsApplication(RenderState.PresentationCause) { return }
    RenderState.ClearParagraphs()
    TextEditorLayouts.Invalidate(node)
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    richClipboard?.Dispose()
    richClipboard = nil
    richLayer = nil
    document.Committed -= onDocumentCommitted
    document.Changed -= onDocumentChanged
    controller.Changed = nil
    controller.Submitted = nil
    controller.Intercept = nil
    controller.Run = nil
    TextEditorLayerBindings.Unregister(this)
    RenderState.Dispose()
    controller.Detach(node)
    if OwnsController { controller.Dispose() }
  }

  private func onDocumentCommitted(change TextDocumentChange) {
    RenderState.DocumentChanged(change)
    requestIntrinsicInvalidation()
  }
  private func onDocumentChanged(change TextDocumentChange) {
    if let cb = node.ed?.OnChange { CallbackDispatch.Invoke(cb, change, CellOwnership.ForCallback(node)) }
  }
  private func onSubmitted() {
    if let cb = node.ed?.OnSubmit { CallbackDispatch.Invoke(cb, CellOwnership.ForCallback(node)) }
  }
  private func onCommand(command TextCommand) bool ->
    if let clipboard = richClipboard { clipboard.Intercept(command) } else { elementHandles(command) }
  private func elementHandles(command TextCommand) bool {
    guard let cb = node.ed?.OnCommand else { return false }
    return CallbackDispatch.Ask(CallbackDispatch.ResolveOwner(cb, CellOwnership.ForCallback(node)), command, cb)
  }

  internal func LayerChanged(change TextPresentationLayerChange) {
    if change.All { RenderState.ClearParagraphs() } else { RenderState.InvalidateParagraphs(change.Range) }
    for c in node.Children {
      if c.EditorSlotKey != "" && !refreshSlotMetadata(c) { c.Visibility = Visibility.Hidden }
    }
    RenderState.Invalidate(true)
    if change.SlotChildrenChanged { CellOwnership.Nearest(node)?.RequestRebuild() }
    requestIntrinsicInvalidation()
  }

  private func refreshSlotMetadata(child Node) bool {
    for i in 0 ... RenderState.LayerCount {
      let layer = RenderState.Layer(i)
      for p in layer.ReadProjections() {
        if (p.Kind != TextProjectionKind.InlineSlot && p.Kind != TextProjectionKind.BlockSlot)
          || child.EditorSlotKey != textEditorSlotKey(layer, p) { continue }
        child.ensureEditorState().SlotRange = p.Range
        child.EditorSlotBlock = p.Kind == TextProjectionKind.BlockSlot
        return true
      }
    }
    return false
  }

  private func onControllerChanged() {
    let cur = controller.Composition
    let compCh = !sameEditorComposition(composition, cur)
    let tabCh = tabWidth != controller.TabWidth
    let scrollCh = scrollTargetX != controller.ScrollTargetX || scrollTargetY != controller.ScrollTargetY
    if compCh {
      if let prev = composition { RenderState.InvalidateParagraphs(prev.Range) }
      if let next = cur { RenderState.InvalidateParagraphs(next.Range) }
    }
    if tabCh { RenderState.ClearParagraphs() }
    composition = cur
    tabWidth = controller.TabWidth
    scrollTargetX = controller.ScrollTargetX
    scrollTargetY = controller.ScrollTargetY
    node.BlinkT = 0.0
    if compCh || tabCh {
      RenderState.Invalidate(true)
      requestIntrinsicInvalidation()
    } else if scrollCh {
      if TextEditorLayouts.ScrollViewportChanged(node) {
        RenderState.Invalidate(false)
        node.MarkSceneDirty()
      }
      requestInvalidation(ReconcileEffects.Paint | ReconcileEffects.ScrollPlacement | ReconcileEffects.Accessibility, false)
    } else { requestInvalidation(ReconcileEffects.Paint | ReconcileEffects.Input) }
  }

  private func requestIntrinsicInvalidation() {
    RenderState.PresentationCause =
      LayoutOrigin.Combine(RenderState.PresentationCause, LayoutOrigin.Current)
    var eff = ReconcileEffects.Content | ReconcileEffects.Paint | ReconcileEffects.Input | ReconcileEffects.Rect
    if !(node.Width.HasMagnitude && node.Height.HasMagnitude) { eff = eff | ReconcileEffects.Layout }
    requestInvalidation(eff)
  }

  private func requestInvalidation(e ReconcileEffects, content bool = true) {
    if content && (e & ReconcileEffects.Paint) != ReconcileEffects.None { node.BumpScenePaintVersion() }
    if !content { node.MarkSceneChromeDirty() }
    if let cb = retainedInvalidated { cb(e) }
    else { CellOwnership.Nearest(node)?.RequestRebuild() }
  }
}

internal func sameEditorComposition(l TextComposition?, r TextComposition?) bool ->
  if let lv = l, let rv = r {
    lv.Range == rv.Range && lv.Text == rv.Text
      && lv.SelectionStart == rv.SelectionStart && lv.SelectionLength == rv.SelectionLength
  } else { l == nil && r == nil }

internal class TextEditorLayerBindings {
  shared {
    private let states List[TextEditorBinding] = List[TextEditorBinding]()

    internal func ApplyPresentation(owner Window) { for s in states { s.ApplyPresentation(owner) } }
    internal func Register(state TextEditorBinding) { if !states.Contains(state) { states.Add(state) } }
    internal func Unregister(state TextEditorBinding) { states.Remove(state) }

    private func containsLayer(s TextEditorBinding, layer TextPresentationLayer) bool {
      for i in 0 ... s.RenderState.LayerCount { if s.RenderState.Layer(i) == layer { return true } }
      return false
    }

    internal func Changed(layer TextPresentationLayer, change TextPresentationLayerChange) {
      for s in states { if containsLayer(s, layer) { s.LayerChanged(change) } }
    }

    private func hasLayerOverlap(layer TextPresentationLayer, textRange TextRange) bool {
      for s in states {
        if !containsLayer(s, layer) { continue }
        for i in 0 ... s.RenderState.LayerCount {
          let cand = s.RenderState.Layer(i)
          if cand == layer { continue }
          for p in cand.ReadProjections() { if rangesEditorOverlap(textRange, p.Range) { return true } }
        }
      }
      return false
    }

    internal func EnsureNonOverlapping(layer TextPresentationLayer, textRange TextRange) {
      if hasLayerOverlap(layer, textRange) {
        throw ArgumentException("Layout-affecting projections cannot overlap", "range")
      }
    }

    internal func CanRestoreNonOverlapping(layer TextPresentationLayer, textRange TextRange) bool ->
      !hasLayerOverlap(layer, textRange)
  }
}
