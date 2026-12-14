package Goo

import Goo.Embedding
import System

internal sealed class GpuSurfaceBinding {
  internal prop Mount NodeMount { get; init; }
  internal var Session GpuSurfaceSession?
  internal var Frame GpuSurfaceFrameLease?
  internal var Declaration GpuSurface?
  internal var PixelsPerUnit float64 = 1.0
  internal var Nearest bool
  private var lastReady bool
  private var lastTerminal bool
  private var changedRegistration Action?
  private var changedCallback ((Node, object) -> void)?
  private var ownerPost ((Action) -> void)?
  private var ownerThreadId int32

  internal func Bind(session GpuSurfaceSession, owner Window?, changed ((Node, object) -> void)?) {
    ownerThreadId = Environment.CurrentManagedThreadId
    ownerPost = nil
    if let window = owner {
      ownerPost = (action Action) -> { window.PostEnvironment(action) }
    }
    changedCallback = changed
    Session = session
    let registration = () -> {
      dispatchToOwner(() -> {
        if Object.ReferenceEquals(Session, session) {
          if let node = Mount.Current {
            if let callback = changedCallback { callback(node, this) }
            else { GpuSurfaceLayouts.Refresh(node, this) }
          }
        }
      })
    }
    changedRegistration = registration
    session.SubscribeFrameChanged(registration)
    Frame = session.AcquireFrame()
    lastReady = Frame?.Ready ?? false
    lastTerminal = Frame?.Terminal ?? false
  }

  private func dispatchToOwner(action Action) {
    if let queue = ownerPost {
      if Environment.CurrentManagedThreadId != ownerThreadId {
        try { queue(action) } catch (_ Exception) { }
        return
      }
    }
    let previous = LayoutOrigin.Current
    LayoutOrigin.Current = LayoutCause.Environment
    try { action() }
    finally { LayoutOrigin.Current = previous }
  }

  internal func RefreshFrame() bool {
    guard let session = Session else { return false }
    let next = session.AcquireFrame()
    let prev = Frame
    let ready = next?.Ready ?? false
    let terminal = next?.Terminal ?? false
    if Object.ReferenceEquals(prev, next) {
      next?.Release()
      let stateChanged = ready != lastReady || terminal != lastTerminal
      lastReady = ready
      lastTerminal = terminal
      return stateChanged
    }
    Frame = next
    lastReady = ready
    lastTerminal = terminal
    prev?.Release()
    return true
  }

  internal func Release() {
    if let session = Session {
      if let registration = changedRegistration { session.UnsubscribeFrameChanged(registration) }
    }
    changedRegistration = nil
    changedCallback = nil
    let prev = Frame
    Frame = nil
    Session = nil
    prev?.Release()
  }
}

internal class GpuSurfaceLayouts {
  shared {
    internal func Binding(n Node) GpuSurfaceBinding? {
      if !n.HasGpuSurfaceState { return nil }
      if let value = n.RareStyle?.GpuSurface { return value }
      n.HasGpuSurfaceState = false
      return nil
    }

    internal func Session(n Node) GpuSurfaceSession? -> Binding(n)?.Session

    internal func IsCurrent(n Node, token object) bool -> Object.ReferenceEquals(Binding(n), token)

    internal func ApplySession(n Node, session GpuSurfaceSession, fit ContentFit,
      completed ((Node, object) -> void)?, owner Window?) {
      n.ImageFit = fit
      let prior = Binding(n)
      if Object.ReferenceEquals(prior?.Session, session) {
        Refresh(n, prior)
        return
      }
      remove(n, prior)
      let value = GpuSurfaceBinding{ Mount: NodeMount(n) }
      value.Bind(session, owner, completed)
      NodeRareStyle.Ensure(n).GpuSurface = value
      n.HasGpuSurfaceState = true
      publishIntrinsic(n, value)
    }

    internal func Refresh(n Node, known GpuSurfaceBinding? = nil) bool {
      guard let value = known ?? Binding(n) else { return false }
      let changed = value.RefreshFrame()
      if publishIntrinsic(n, value) { return true }
      if changed {
        n.BumpScenePaintVersion()
        return true
      }
      return false
    }

    internal func ApplyScaling(n Node, value GpuSurfaceBinding, pixelsPerUnit float64,
      nearest bool) ReconcileEffects {
      if value.PixelsPerUnit == pixelsPerUnit && value.Nearest == nearest { return ReconcileEffects.None }
      value.PixelsPerUnit = pixelsPerUnit
      value.Nearest = nearest
      n.BumpScenePaintVersion()
      return if publishIntrinsic(n, value) { ReconcileEffects.Layout | ReconcileEffects.Paint }
        else { ReconcileEffects.Paint }
    }

    private func publishIntrinsic(n Node, value GpuSurfaceBinding) bool {
      let frame = value.Frame
      let width = float32(float64(frame?.Width ?? 0) / value.PixelsPerUnit)
      let height = float32(float64(frame?.Height ?? 0) / value.PixelsPerUnit)
      if n.ImageIntrinsicWidth == width && n.ImageIntrinsicHeight == height { return false }
      n.ImageIntrinsicWidth = width
      n.ImageIntrinsicHeight = height
      n.BumpScenePaintVersion()
      FlexLayoutEngine.Invalidate(n)
      return true
    }

    internal func Dispose(n Node) {
      let hadDimensions = n.ImageIntrinsicWidth > 0.0F || n.ImageIntrinsicHeight > 0.0F
      remove(n)
      n.ImageIntrinsicWidth = 0.0F
      n.ImageIntrinsicHeight = 0.0F
      if hadDimensions {
        n.BumpScenePaintVersion()
        FlexLayoutEngine.Invalidate(n)
      }
    }

    private func remove(n Node, known GpuSurfaceBinding? = nil) {
      if let value = known ?? Binding(n) {
        if let rare = n.RareStyle {
          rare.GpuSurface = nil
          NodeRareStyle.Prune(n)
        }
        n.HasGpuSurfaceState = false
        value.Release()
      }
    }
  }
}
