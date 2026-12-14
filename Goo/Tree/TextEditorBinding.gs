package Goo

import System
import System.Collections.Generic

internal sealed class TextEditorBinding : IDisposable {
  private let node Node
  private let document TextDocument
  private let controller TextEditorController
  private let retainedInvalidated Action[ReconcileEffects]?
  private var composition TextComposition?
  private var scrollTargetX float64
  private var scrollTargetY float64
  private var tabWidth int32
  private var richClipboard RichTextClipboard?
  private var richLayer TextPresentationLayer?
  private var disposed bool
  internal let RenderState TextEditorRenderState
  internal prop Controller TextEditorController{
    get -> controller
  }

  internal init(
    node Node,
    controller TextEditorController,
    layers []TextPresentationLayer,
    readOnly bool,
    retainedInvalidated Action[ReconcileEffects]?,
    owner Window? = nil,
    richTextLayer TextPresentationLayer? = nil) {
      controller.Attach(node)
      this.node = node
      this.controller = controller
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
    if let win = owner, let activeLayer = layer {
      let created = RichTextClipboard(win, controller, activeLayer)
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
    if disposed {
      return
    }
    disposed = true
    richClipboard?.Dispose()
    richClipboard = nil
    richLayer = nil
    document.Committed -= onDocumentCommitted
    document.Changed -= onDocumentChanged
    controller.Changed = nil
    controller.Submitted = nil
    TextEditorLayerBindings.Unregister(this)
    RenderState.Dispose()
    controller.Detach(node)
  }

  private func onDocumentCommitted(change TextDocumentChange) {
    RenderState.DocumentChanged(change)
    requestIntrinsicInvalidation()
  }

  private func onDocumentChanged(change TextDocumentChange) {
    if let callback = node.EditorOnChange {
      CallbackDispatch.Invoke(callback, change, CellOwnership.ForCallback(node))
    }
  }

  private func onSubmitted() {
    if let callback = node.EditorOnSubmit {
      CallbackDispatch.Invoke(callback, CellOwnership.ForCallback(node))
    }
  }

  internal func LayerChanged(change TextPresentationLayerChange) {
    if change.All {
      RenderState.ClearParagraphs()
    } else {
      RenderState.InvalidateParagraphs(change.Range)
    }
    refreshSlotMetadata()
    RenderState.Invalidate(true)
    if change.SlotChildrenChanged {
      CellOwnership.Nearest(node)?.RequestRebuild()
    }
    requestIntrinsicInvalidation()
  }

  private func refreshSlotMetadata() {
    for child in node.Children {
      if child.EditorSlotKey == "" {
        continue
      }
      if !refreshSlotMetadata(child) {
        child.Visibility = Visibility.Hidden
      }
    }
  }

  private func refreshSlotMetadata(child Node) bool {
    for layerIndex in 0 ... RenderState.LayerCount {
      let layer = RenderState.Layer(layerIndex)
      for projection in layer.ReadProjections() {
        if projection.Kind != TextProjectionKind.InlineSlot
          && projection.Kind != TextProjectionKind.BlockSlot{
            continue
          }
        if child.EditorSlotKey != textEditorSlotKey(layer, projection) {
          continue
        }
        child.EditorSlotRange = projection.Range
        child.EditorSlotBlock = projection.Kind == TextProjectionKind.BlockSlot
        return true
      }
    }
    return false
  }

  private func onControllerChanged() {
    let current = controller.Composition
    let compositionChanged = !sameEditorComposition(composition, current)
    let tabWidthChanged = tabWidth != controller.TabWidth
    let intrinsic = compositionChanged || tabWidthChanged
    let scrollChanged = scrollTargetX != controller.ScrollTargetX
      || scrollTargetY != controller.ScrollTargetY
    if compositionChanged {
      if let previous = composition {
        RenderState.InvalidateParagraphs(previous.Range)
      }
      if let next = current {
        RenderState.InvalidateParagraphs(next.Range)
      }
    }
    if tabWidthChanged {
      RenderState.ClearParagraphs()
    }
    composition = current
    tabWidth = controller.TabWidth
    scrollTargetX = controller.ScrollTargetX
    scrollTargetY = controller.ScrollTargetY
    node.BlinkT = 0.0
    if intrinsic {
      RenderState.Invalidate(true)
      requestIntrinsicInvalidation()
    } else if scrollChanged {
      if TextEditorLayouts.ScrollViewportChanged(node) {
        RenderState.Invalidate(false)
        node.MarkSceneDirty()
      }
      requestInvalidation(ReconcileEffects.Paint | ReconcileEffects.ScrollPlacement
        | ReconcileEffects.Accessibility, false)
    } else {
      requestInvalidation(ReconcileEffects.Paint | ReconcileEffects.Input)
    }
  }

  private func requestIntrinsicInvalidation() {
    RenderState.PresentationCause = LayoutOrigin.Combine(RenderState.PresentationCause, LayoutOrigin.Current)
    var effects = ReconcileEffects.Content | ReconcileEffects.Paint
    | ReconcileEffects.Input | ReconcileEffects.Rect
    if !(node.Width.HasMagnitude && node.Height.HasMagnitude) {
      effects = ReconcileEffects(int32(effects) | int32(ReconcileEffects.Layout))
    }
    requestInvalidation(effects)
  }

  private func requestInvalidation(e ReconcileEffects, content bool = true) {
    if content && (int32(e) & int32(ReconcileEffects.Paint)) != 0 {
      node.BumpScenePaintVersion()
    }
    if !content { node.MarkSceneChromeDirty() }
    if let callback = retainedInvalidated {
      callback(e)
      return
    }
    CellOwnership.Nearest(node)?.RequestRebuild()
  }
}

internal func sameEditorComposition(left TextComposition?, right TextComposition?) bool {
  guard let leftValue = left, let rightValue = right else {
    return left == nil && right == nil
  }
  return leftValue.Range == rightValue.Range && leftValue.Text == rightValue.Text
    && leftValue.SelectionStart == rightValue.SelectionStart
    && leftValue.SelectionLength == rightValue.SelectionLength
}

internal class TextEditorLayerBindings {
  shared {
    private let states List[TextEditorBinding] = List[TextEditorBinding]()

    internal func ApplyPresentation(owner Window) {
      for state in states { state.ApplyPresentation(owner) }
    }

    internal func Register(state TextEditorBinding) {
      if !states.Contains(state) {
        states.Add(state)
      }
    }

    internal func Unregister(state TextEditorBinding) {
      states.Remove(state)
    }

    internal func Changed(layer TextPresentationLayer, change TextPresentationLayerChange) {
      for state in states {
        for index in 0 ... state.RenderState.LayerCount {
          if state.RenderState.Layer(index) == layer {
            state.LayerChanged(change)
            break
          }
        }
      }
    }

    private func hasLayerOverlap(layer TextPresentationLayer, textRange TextRange) bool {
      for state in states {
        var contains = false
        for layerIndex in 0 ... state.RenderState.LayerCount {
          if state.RenderState.Layer(layerIndex) == layer {
            contains = true
            break
          }
        }
        if !contains {
          continue
        }
        for layerIndex in 0 ... state.RenderState.LayerCount {
          let candidate = state.RenderState.Layer(layerIndex)
          if candidate == layer {
            continue
          }
          for projection in candidate.ReadProjections() {
            if rangesEditorOverlap(textRange, projection.Range) {
              return true
            }
          }
        }
      }
      return false
    }

    internal func EnsureNonOverlapping(layer TextPresentationLayer, textRange TextRange) {
      if hasLayerOverlap(layer, textRange) {
        throw ArgumentException("Layout-affecting projections cannot overlap", "range")
      }
    }

    internal func CanRestoreNonOverlapping(
      layer TextPresentationLayer,
      textRange TextRange) bool -> !hasLayerOverlap(layer, textRange)
  }
}
