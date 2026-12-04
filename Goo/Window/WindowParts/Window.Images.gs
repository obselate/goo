package Goo

import System
import System.Collections.Generic
import System.Threading

internal data struct ImageCompletionWork {
  internal var Mount NodeMount
  internal var Token object
}

/// Hosts a Goo tree in a native window.
public partial class Window {
  private func acceptImageCompletions() {
    lock imageCompletionGate {
      acceptingImageCompletions = true
    }
  }

  private func stopImageCompletions() {
    lock imageCompletionGate {
      acceptingImageCompletions = false
      pendingImageCompletions.Clear()
      Interlocked.Exchange(&pendingImageCompletion, 0)
    }
  }

  private func enqueueImageCompletion(n Node, token object) {
    var mount NodeMount
    if let source = token as ImageSourceBindingToken {
      if source.Binding.Mount.Captured != n { return }
      mount = source.Binding.Mount
    } else if let surface = token as GpuSurfaceBinding {
      if surface.Mount.Captured != n { return }
      mount = surface.Mount
    } else {
      return
    }
    var wake = false
    lock imageCompletionGate {
      if !acceptingImageCompletions {
        return
      }
      pendingImageCompletions.Add(ImageCompletionWork{ Mount: mount, Token: token })
      wake = Interlocked.Exchange(&pendingImageCompletion, 1) == 0
    }
    if wake {
      host?.Wake()
    }
  }

  private func drainImageCompletions() ReconcileEffects {
    imageCompletionBatch.Clear()
    lock imageCompletionGate {
      if !acceptingImageCompletions {
        pendingImageCompletions.Clear()
        Interlocked.Exchange(&pendingImageCompletion, 0)
        return ReconcileEffects.None
      }
      if pendingImageCompletions.Count == 0 {
        Interlocked.Exchange(&pendingImageCompletion, 0)
        return ReconcileEffects.None
      }
      imageCompletionBatch.AddRange(pendingImageCompletions)
      pendingImageCompletions.Clear()
      Interlocked.Exchange(&pendingImageCompletion, 0)
    }

    var effects = ReconcileEffects.None
    var next int32 = 0
    try {
      while next < imageCompletionBatch.Count {
        let work = imageCompletionBatch[next]
        next++
        guard let n = work.Mount.Current else { continue }
        if n.Kind != NodeKind.Image { continue }
        if n.HasGpuSurfaceState {
          if !GpuSurfaceLayouts.IsCurrent(n, work.Token) { continue }
          if GpuSurfaceLayouts.Refresh(n) {
            effects = combineEffects(effects, ReconcileEffects.Content)
            effects = combineEffects(effects, ReconcileEffects.Layout)
            effects = combineEffects(effects, ReconcileEffects.Paint)
          }
          if let declaration = gpuSurfaceDeclaration(n) {
            let rec = Reconciler{Owner: this, CellInvalidated: cellHook,
              ImageCompleted: imageCompletionHook, RetainedInvalidated: retainedInvalidationHook,
              Res: resolver, ChildScratch: childDiffScratch, Pump: motionPump, Context: n.Context}
            rec.RefreshGpuSurfaceContent(n, declaration)
            effects = combineEffects(effects, rec.Effects)
            if hasEffect(rec.Effects, ReconcileEffects.Structure) { layout.MarkStructureDirty() }
          }
          continue
        }
        if !ImageLayouts.IsCurrent(n, work.Token) {
          continue
        }
        if ImageLayouts.Refresh(n) {
          effects = combineEffects(effects, ReconcileEffects.Content)
          effects = combineEffects(effects, ReconcileEffects.Layout)
          effects = combineEffects(effects, ReconcileEffects.Paint)
        }
        if let declaration = sourceDeclaration(n) {
          let rec = Reconciler{Owner: this, CellInvalidated: cellHook,
            ImageCompleted: imageCompletionHook, RetainedInvalidated: retainedInvalidationHook,
            Res: resolver, ChildScratch: childDiffScratch, Pump: motionPump, Context: n.Context}
          rec.RefreshImageContent(n, declaration)
          effects = combineEffects(effects, rec.Effects)
          if hasEffect(rec.Effects, ReconcileEffects.Structure) { layout.MarkStructureDirty() }
        }
      }
    } catch (error Exception) {
      var wake = false
      lock imageCompletionGate {
        if acceptingImageCompletions {
          var i = next - 1
          while i < imageCompletionBatch.Count {
            pendingImageCompletions.Add(imageCompletionBatch[i])
            i++
          }
          wake = Interlocked.Exchange(&pendingImageCompletion, 1) == 0
        }
      }
      pendingReconcileEffects = combineEffects(pendingReconcileEffects, effects)
      if wake {
        if let native = host {
          native.Wake()
        }
      }
      rethrow
    } finally {
      imageCompletionBatch.Clear()
    }
    return effects
  }

  private func sourceDeclaration(n Node) Image? {
    let declaration = ImageLayouts.Binding(n)?.Declaration
    return if declaration?.Placeholder != nil || declaration?.Fallback != nil { declaration } else { nil }
  }

  private func gpuSurfaceDeclaration(n Node) GpuSurface? {
    let declaration = GpuSurfaceLayouts.Binding(n)?.Declaration
    return if declaration?.Fallback != nil { declaration } else { nil }
  }
}
