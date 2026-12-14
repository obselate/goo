package Goo

import System

internal class NodeLifecycle {
  shared {
    internal func DisposeTree(n Node) {
      let firstError = disposeTree(n)
      if let error = firstError {
        System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(error).Throw()
      }
    }

    internal func ResetForReuse(n Node) {
      cleanupSharedResources(n, resetReuse: true)
      n.ResetForReuse()
      for i in 0 ... n.Children.Count {
        ResetForReuse(n.Children[i])
      }
    }

    private func cleanupSharedResources(n Node, resetReuse bool) {
      n.ReleaseSceneIdentity()
      if n.HasRelativeLengths { LengthDeclarations.Remove(n) }
      if n.HasLayoutTraits { LayoutTraits.Remove(n) }
      if n.HasCustomLayout { CustomLayouts.Remove(n) }
      if n.ScrollActivityState != nil { ScrollActivityStates.Remove(n) }
      if n.InputCallbacksState != nil {
        InputCallbacks.SetFocusTarget(n, nil)
        if resetReuse { InputCallbacks.Remove(n) }
      }
      if n.HasGpuSurfaceState {
        GpuSurfaceLayouts.Dispose(n)
      } else if n.HasDirectImageSourceState || n.Kind == NodeKind.Image {
        ImageLayouts.Dispose(n)
      }
      if n.HasVectorState { VectorLayouts.Dispose(n) }
      if n.HasBackgroundImageState { BackgroundImageLayouts.Dispose(n) }
      if n.RareStyle?.ShaderEffect != nil { ShaderEffectStyles.Dispose(n) }
      if n.HasTransformState { Transforming.Remove(n) }
      if let painter = n.ShapePainter {
        painter.Dispose()
        n.ShapePainter = nil
      }
      Stacking.Remove(n)
      if n.HasPortalState { Portals.Remove(n) }
      n.IsPortal = false
      if n.ContainerFocusScopeState != nil { ContainerFocusScopes.Remove(n) }
      if resetReuse && n.RareStyle != nil {
        n.RareStyle = nil
      }
    }

    private func disposeTree(n Node) Exception? {
      var firstError Exception?
      if let cell = n.Fiber {
        n.Fiber = nil
        try {
          cell.DisposeMounted()
        } catch (error Exception) { firstError = error }
      }
      if !n.Retired && FrameRecorder.Current != nil {
        if Virtualization.State(n) != nil {
          FrameWorkCounters.VirtualDiscards += n.Children.Count
        } else if let parent = n.Parent {
          if Virtualization.State(parent) != nil { FrameWorkCounters.VirtualDiscards++ }
        }
      }
      n.Retired = true
      n.RetainedBlob = nil
      n.HasDynamicDescendant = false
      n.PaintBindingResolver?.ForgetPaintBindings(n)
      n.Context = nil
      if n.HasElementHandle { ElementHandles.Detach(n) }
      if n.HasAccessibilityDeclaration || n.AccessibilityAttachmentSource != nil {
        AccessibilityMetadata.Remove(n)
      }
      if n.HasAccessibilityNodeState {
        AccessibilityNodeStates.Remove(n)
      }
      if n.SolverMode == LayoutSolverMode.Virtual {
        try {
          Virtualization.Dispose(n)
        } catch (error Exception) {
          firstError ??= error
        }
      }
      if n.TextLayout != nil || n.PriorTextLayout != nil || n.TextLayoutCache != nil
        || n.TextAnalysis != nil || n.PassiveTextPresentation != nil || n.EntryShape != nil {
        TextLayouts.Dispose(n)
      }
      if let editor = n.EditorBinding {
        n.EditorBinding = nil
        editor.Dispose()
      }
      if n.RetainedLayoutTransition != nil { LayoutTransitions.Dispose(n) }
      cleanupSharedResources(n, resetReuse: false)
      for i in 0 ... n.Children.Count {
        if let error = disposeTree(n.Children[i]) {
          if firstError == nil {
            firstError = error
          }
        }
      }
      return firstError
    }
  }
}
