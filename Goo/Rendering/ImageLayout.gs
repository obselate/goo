package Goo

import Goo.Embedding
import System
import System.Numerics

internal func RenderSubDispatchToOwner(ownerPost ((Action) -> void)?, ownerThreadId int32,
  action Action) {
  if let q = ownerPost && Environment.CurrentManagedThreadId != ownerThreadId {
    try { q(action) } catch (_ Exception) { }
    return
  }
  let prev = LayoutOrigin.Current
  LayoutOrigin.Current = LayoutCause.Environment
  try { action() } finally { LayoutOrigin.Current = prev }
}

private func setImageDims(n Node, w float32, h float32, setDec bool, dec DecodedImage?) bool {
  if (!setDec || n.DecodedImage == dec) && n.ImageIntrinsicWidth == w && n.ImageIntrinsicHeight == h {
    return false
  }
  if setDec { n.DecodedImage = dec }
  n.ImageIntrinsicWidth = w
  n.ImageIntrinsicHeight = h
  n.BumpScenePaintVersion()
  FlexLayoutEngine.Invalidate(n)
  return true
}

internal interface ImageScene {
  prop RedrawRequired bool { get; }
  func BeginCompile();
  func IsBindingSettled(source ImageSourceBinding?) bool;
  func BindingStateKey(source ImageSourceBinding?) uint64;
  func IsGpuSurfaceSettled(surface GpuSurfaceBinding?) bool;
  func GpuSurfaceStateKey(surface GpuSurfaceBinding?) uint64;
  func TryRetain(value CachedImageRefRecord) bool;
  func Emit(frame SceneFrame, bounds ConservativeBounds, source ImageSourceBinding?,
    fit ContentFit, opacity float32, transformIndex int32, sourceRect ConservativeBounds? = nil);
  func EmitGpuSurface(frame SceneFrame, bounds ConservativeBounds, surface GpuSurfaceBinding?,
    fit ContentFit, opacity float32, transformIndex int32);
}

internal class SceneImage {
  shared {
    internal func ComputeFit(dest ConservativeBounds, width uint32, height uint32, fit ContentFit,
      pixelsPerUnit float64, sourceRect ConservativeBounds? = nil) VulkanContentFitResult {
      if width == 0u || height == 0u || dest.IsEmpty { return VulkanContentFitResult{} }
      var (uv0, uvS, eff) = (Vector2.Zero, Vector2.One, Vector2(float32(width), float32(height)))
      if let crop = sourceRect {
        let s0 = Vector2.Clamp(Vector2(crop.X, crop.Y), Vector2.Zero, eff)
        let c = Vector2.Clamp(Vector2(crop.X + crop.Width, crop.Y + crop.Height), s0, eff) - s0
        if c.X <= 0.0F || c.Y <= 0.0F { return VulkanContentFitResult{} }
        uv0 = s0 / eff
        uvS = c / eff
        eff = c
      }
      let (img, dsz) = (eff / float32(pixelsPerUnit), Vector2(dest.Width, dest.Height))
      var b = dest
      var (src0, srcS) = (Vector2.Zero, Vector2.One)
      if fit == ContentFit.None {
        let sz = Vector2.Min(img, dsz)
        b = ConservativeBounds{ X: dest.X + (dsz.X - sz.X) * 0.5F, Y: dest.Y + (dsz.Y - sz.Y) * 0.5F, Width: sz.X, Height: sz.Y }
        srcS = sz / img
        src0 = (Vector2.One - srcS) * 0.5F
      } else if fit == ContentFit.Contain {
        let f = img * MathF.Min(dsz.X / img.X, dsz.Y / img.Y)
        b = ConservativeBounds{ X: dest.X + (dsz.X - f.X) * 0.5F, Y: dest.Y + (dsz.Y - f.Y) * 0.5F,
          Width: f.X, Height: f.Y }
      } else if fit == ContentFit.Cover {
        srcS = Vector2.Min(dsz / (img * MathF.Max(dsz.X / img.X, dsz.Y / img.Y)), Vector2.One)
        src0 = (Vector2.One - srcS) * 0.5F
      }
      let (u, s) = (uv0 + src0 * uvS, srcS * uvS)
      return VulkanContentFitResult{ Bounds: b, SourceX: u.X, SourceY: u.Y, SourceWidth: s.X, SourceHeight: s.Y }
    }

    internal func Emit(frame SceneFrame, bounds ConservativeBounds, width uint32, height uint32,
      fit ContentFit, pixelsPerUnit float64, image ResourceId, sampler ResourceId,
      opacity float32, transformIndex int32, sampling uint32 = 1u,
      sourceRect ConservativeBounds? = nil) {
      let f = ComputeFit(bounds, width, height, fit, pixelsPerUnit, sourceRect)
      if f.Bounds.IsEmpty { return }
      frame.AddCachedImage(CachedImageRefRecord{
        Bounds: f.Bounds, ImageId: image, SamplerId: sampler, SourceX: f.SourceX, SourceY: f.SourceY,
        SourceWidth: f.SourceWidth, SourceHeight: f.SourceHeight, Opacity: opacity,
        Sampling: sampling, TransformIndex: transformIndex })
    }
  }
}

internal sealed data class ImageSourceBindingToken(Binding ImageSourceBinding, Source ImageSource,
  Lease ImageSourceLease, Version uint64)

internal open class RenderSubOwnerBinding {
  internal prop Mount NodeMount { get; init; }
  internal var PixelsPerUnit float64 = 1.0
  protected var ownerPost ((Action) -> void)?
  protected var ownerThread int32

  protected func initOwner(w Window?) {
    ownerThread = Environment.CurrentManagedThreadId
    ownerPost = if let win = w { (a Action) -> { win.PostEnvironment(a) } } else { nil }
  }

  protected func dispatchOwner(a Action) -> RenderSubDispatchToOwner(ownerPost, ownerThread, a)
}

internal open class ImageSourceBinding : RenderSubOwnerBinding {
  internal var Source ImageSource?
  internal var Lease ImageSourceLease?
  internal var SourceCompletion ImageSourceCompletion?
  internal var Fallback ImageSourceBindingToken?
  internal var RetainedFallback ImageSourceBindingToken?
  internal var AcceptedSize Vector2
  internal var AcceptedComplete bool
  internal var AcceptedFailed bool
  internal var Declaration Image?
  private var changedReg Action?
  private var changedHandler Action?
  private var verSnap int64
  private var currentToken ImageSourceBindingToken?

  internal func SetSourceChanged(cb Action) { changedHandler = cb }

  internal func BindSource(source ImageSource, owner Window?) {
    initOwner(owner)
    bindSource(source, 0L)
  }

  private func readVer(s ImageSource) int64 {
    try { return s.ContentVersion } catch (_ Exception) { return 0L }
  }

  private func bindSource(source ImageSource, minVer int64) {
    if source.SubscribesContentChanged {
      changedReg = () -> { dispatchOwner(() -> {
        let v = Object.ReferenceEquals(Source, source) ? readVer(source) : 0L
        if v > 0L && v > verSnap {
          RebindSource(source)
          changedHandler?.Invoke()
        }
      }) }
      try { source.ContentChanged += changedReg!! } catch (_ Exception) { }
    }
    var lease ImageSourceLease?
    var (acceptedVer, observedVer) = (0L, minVer)
    for _ in 0 ... 2 {
      let before = readVer(source)
      observedVer = Math.Max(observedVer, before)
      if before <= 0L || (minVer > 0L && before < minVer) { break }
      var cand ImageSourceLease?
      try { cand = source.Acquire() } catch (_ Exception) { }
      if cand?.IsDisposed != false {
        cand?.Dispose()
        break
      }
      let c = cand
      c.BindOwner(ownerPost, ownerThread)
      if !c.BindContentVersion(before, source) {
        c.Dispose()
        continue
      }
      let after = readVer(source)
      observedVer = Math.Max(observedVer, after)
      if after == before {
        lease = c
        acceptedVer = before
        break
      }
      c.Dispose()
      if after <= 0L || after < before { break }
    }
    if lease == nil {
      let failed = ImageSourceLease()
      failed.BindOwner(ownerPost, ownerThread)
      failed.Fail()
      if observedVer > 0L { failed.BindContentVersion(observedVer, source) }
      acceptedVer = Math.Max(0L, observedVer)
      lease = failed
    }
    Source = source
    Lease = lease
    verSnap = acceptedVer
    currentToken = acceptedVer > 0L ? ImageSourceBindingToken(this, source, lease, uint64(acceptedVer)) : nil
  }

  internal func RebindSource(source ImageSource) {
    let prior = Object.ReferenceEquals(Source, source) ? verSnap : 0L
    ReleaseSource()
    bindSource(source, prior)
  }

  internal func WatchSource(cb Action[ImageSourceBindingToken]) {
    SourceCompletion?.Dispose()
    if let tok = currentToken {
      SourceCompletion = tok.Lease.OnCompleted(() -> { if IsCurrentToken(tok) { cb(tok) } })
    }
  }

  internal func WatchNode(isCurrent Func[Node, bool], cb Action[Node, ImageSourceBindingToken]) ->
    WatchSource(tok -> { if let cur = Mount.Current && !cur.Retired && isCurrent(cur) { cb(cur, tok) } })

  internal func IsCurrentToken(tok ImageSourceBindingToken) bool -> Object.ReferenceEquals(currentToken, tok)
  internal func CurrentToken() ImageSourceBindingToken? -> currentToken

  internal func CompletedResult() DecodedImage? {
    SourceCompletion?.Dispose()
    SourceCompletion = nil
    return Lease?.Result()
  }

  internal func ReleaseRetainedFallback() {
    let prior = RetainedFallback
    RetainedFallback = nil
    prior?.Lease.Dispose()
  }

  internal func ReleaseSource() {
    if let s = Source, let reg = changedReg { try { s.ContentChanged -= reg } catch (_ Exception) { } }
    changedReg = nil
    SourceCompletion?.Dispose()
    Lease?.Dispose()
    Source = nil
    Lease = nil
    SourceCompletion = nil
    verSnap = 0L
    currentToken = nil
    Fallback = nil
  }
}

internal class ImageLayouts {
  shared {
    internal func Source(n Node) ImageSource? -> state(n)?.Source
    internal func Lease(n Node) ImageSourceLease? -> state(n)?.Lease
    internal func SourceCompletion(n Node) ImageSourceCompletion? -> state(n)?.SourceCompletion
    internal func Binding(n Node) ImageSourceBinding? -> state(n)
    internal func IsCurrent(n Node, token object) bool ->
      if token is ImageSourceBindingToken v { state(n)?.IsCurrentToken(v) ?? false } else { false }

    internal func ApplySource(n Node, source ImageSource, fit ContentFit,
      completed ((Node, object) -> void)?, owner Window?, pixelsPerUnit float64 = 1.0,
      keepPreviousWhilePending bool = false) {
      n.ImageFit = fit
      let prior = state(n)
      if let prev = prior && prev.Source == source {
        if prev.PixelsPerUnit != pixelsPerUnit {
          prev.PixelsPerUnit = pixelsPerUnit
          if prev.AcceptedComplete {
            let sz = prev.AcceptedSize / float32(pixelsPerUnit)
            let _ = setImageDims(n, sz.X, sz.Y, true, n.DecodedImage)
          }
        }
        return
      }
      let fallback = prior?.CurrentToken() ?? prior?.Fallback
      let val = ImageSourceBinding{ Mount: NodeMount(n), PixelsPerUnit: pixelsPerUnit }
      if let prev = prior && keepPreviousWhilePending {
        if let tok = prev.CurrentToken() && prev.AcceptedComplete
          && tok.Lease.IsComplete && !tok.Lease.IsFailed {
          val.RetainedFallback = tok
          prev.Lease = nil
        } else {
          val.RetainedFallback = prev.RetainedFallback
          prev.RetainedFallback = nil
        }
      }
      remove(n, prior)
      n.DecodedImage = nil
      val.SetSourceChanged(() -> { if let cur = val.Mount.Current { onChanged(cur, val, completed) } })
      val.BindSource(source, owner)
      if val.Lease?.IsComplete == true { val.Fallback = fallback }
      NodeRareStyle.Ensure(n).ImageSource = val
      n.HasDirectImageSourceState = true
      if !Refresh(n, val) { watch(val, completed) }
    }

    private func watch(v ImageSourceBinding, completed ((Node, object) -> void)?) ->
      v.WatchNode(cur -> state(cur) == v, (cur, tok) -> { completed?(cur, tok) })

    internal func Refresh(n Node, known ImageSourceBinding? = nil) bool {
      guard let v = known ?? state(n), let lease = v.Lease && lease.IsComplete else { return false }
      let decoded = v.CompletedResult()
      v.AcceptedComplete = true
      v.AcceptedFailed = lease.IsFailed
      let ret = v.RetainedFallback
      if let prev = ret {
        if !v.AcceptedFailed { v.Fallback = prev }
        v.ReleaseRetainedFallback()
      }
      v.AcceptedSize = decoded?.IsValid == true
        ? Vector2(float32(decoded.Width), float32(decoded.Height)) : Vector2.Zero
      let sz = v.AcceptedSize / float32(v.PixelsPerUnit)
      if setImageDims(n, sz.X, sz.Y, true, decoded) { return true }
      if ret != nil { n.BumpScenePaintVersion() }
      return ret != nil
    }

    internal func Dispose(n Node) {
      remove(n)
      let _ = setImageDims(n, 0.0F, 0.0F, true, nil)
    }

    private func state(n Node) ImageSourceBinding? ->
      n.HasDirectImageSourceState ? n.RareStyle?.ImageSource : nil

    private func remove(n Node, known ImageSourceBinding? = nil) {
      guard let v = known ?? state(n) else { return }
      if let rare = n.RareStyle {
        rare.ImageSource = nil
        NodeRareStyle.Prune(n)
      }
      n.HasDirectImageSourceState = false
      v.ReleaseSource()
      v.ReleaseRetainedFallback()
    }

    private func onChanged(n Node, v ImageSourceBinding, completed ((Node, object) -> void)?) {
      guard let lease = v.Lease && !n.Retired && state(n) == v else { return }
      if !lease.IsComplete { watch(v, completed) }
      else if let cb = completed, let tok = v.CurrentToken() { cb(n, tok) }
      else { let _ = Refresh(n, v) }
    }
  }
}

internal class BackgroundImageValue : ImageSourceBinding {
  internal var Image DecodedImage?
  internal var Settled bool
  internal var Invalidated Action?
}

internal class BackgroundImageLayouts {
  shared {
    internal func Source(n Node) ImageSource? -> state(n)?.Source
    internal func Binding(n Node) ImageSourceBinding? -> state(n)

    internal func Image(n Node) DecodedImage? {
      guard let v = state(n) else { return nil }
      if !v.Settled { let _ = Refresh(n) }
      return v.Image
    }

    internal func SetSource(n Node, source ImageSource?, invalidated Action?, owner Window?) bool {
      guard let src = source else {
        if let cur = state(n) { remove(n, cur) }
        return false
      }
      let active = state(n)
        ?? (NodeRareStyle.Ensure(n).BackgroundImage ??= BackgroundImageValue{ Mount: NodeMount(n) })
      n.HasBackgroundImageState = true
      active.Invalidated = invalidated
      if active.Source == src { return Refresh(n) }
      active.Image = nil
      active.Settled = false
      active.SetSourceChanged(() -> { if let node = active.Mount.Current { onChanged(node, active) } })
      let fallback = active.CurrentToken() ?? active.Fallback
      active.ReleaseSource()
      active.BindSource(src, owner)
      active.Fallback = fallback
      if Refresh(n) { return true }
      active.WatchNode(node -> state(node) == active, (_, _) -> { active.Invalidated?.Invoke() })
      return false
    }

    internal func Refresh(n Node) bool {
      guard let v = state(n), let lease = v.Lease && !v.Settled && lease.IsComplete else { return false }
      let img = v.CompletedResult()
      let changed = v.Image != img
      v.Image = img
      v.Settled = true
      return changed
    }

    internal func Dispose(n Node) { if let v = state(n) { remove(n, v) } }

    private func remove(n Node, v BackgroundImageValue) {
      if let rare = n.RareStyle {
        rare.BackgroundImage = nil
        NodeRareStyle.Prune(n)
      }
      n.HasBackgroundImageState = false
      v.ReleaseSource()
      v.Image = nil
      v.Settled = false
      v.Invalidated = nil
    }

    private func state(n Node) BackgroundImageValue? ->
      n.HasBackgroundImageState ? n.RareStyle?.BackgroundImage : nil

    private func onChanged(n Node, v BackgroundImageValue) {
      if n.Retired || state(n) != v { return }
      v.Settled = false
      if Refresh(n) { v.Invalidated?.Invoke() }
      else if v.Lease?.IsComplete == false {
        v.WatchNode(node -> state(node) == v, (_, _) -> { v.Invalidated?.Invoke() })
      }
    }
  }
}

internal sealed class GpuSurfaceBinding : RenderSubOwnerBinding {
  internal var Session GpuSurfaceSession?
  internal var Frame GpuSurfaceFrameLease?
  internal var Declaration GpuSurface?
  internal var Nearest bool
  private var lastState int32
  private var changedReg Action?
  private var changedCb ((Node, object) -> void)?

  private func frameState(f GpuSurfaceFrameLease?) int32 ->
    (f?.Ready == true ? 1 : 0) | (f?.Terminal == true ? 2 : 0)

  internal func Bind(session GpuSurfaceSession, owner Window?, changed ((Node, object) -> void)?) {
    initOwner(owner)
    changedCb = changed
    Session = session
    changedReg = () -> { dispatchOwner(() -> {
      if let node = Mount.Current && Object.ReferenceEquals(Session, session) {
        if let cb = changedCb { cb(node, this) } else { let _ = GpuSurfaceLayouts.Refresh(node, this) }
      }
    }) }
    session.SetFrameChanged(changedReg!!, true)
    Frame = session.AcquireFrame()
    lastState = frameState(Frame)
  }

  internal func RefreshFrame() bool {
    guard let s = Session else { return false }
    let (next, prev) = (s.AcquireFrame(), Frame)
    let st = frameState(next)
    let chg = st != lastState
    lastState = st
    if Object.ReferenceEquals(prev, next) {
      next?.Release()
      return chg
    }
    Frame = next
    prev?.Release()
    return true
  }

  internal func Release() {
    if let s = Session, let reg = changedReg { s.SetFrameChanged(reg, false) }
    changedReg = nil
    changedCb = nil
    let prev = Frame
    Frame = nil
    Session = nil
    prev?.Release()
  }
}

internal class GpuSurfaceLayouts {
  shared {
    internal func Binding(n Node) GpuSurfaceBinding? ->
      n.HasGpuSurfaceState ? n.RareStyle?.GpuSurface : nil

    internal func Session(n Node) GpuSurfaceSession? -> Binding(n)?.Session
    internal func IsCurrent(n Node, token object) bool -> Object.ReferenceEquals(Binding(n), token)

    internal func ApplySession(n Node, session GpuSurfaceSession, fit ContentFit,
      completed ((Node, object) -> void)?, owner Window?) {
      n.ImageFit = fit
      let prior = Binding(n)
      if Object.ReferenceEquals(prior?.Session, session) {
        let _ = Refresh(n, prior)
        return
      }
      remove(n, prior)
      let v = GpuSurfaceBinding{ Mount: NodeMount(n) }
      v.Bind(session, owner, completed)
      NodeRareStyle.Ensure(n).GpuSurface = v
      n.HasGpuSurfaceState = true
      let _ = publishIntrinsic(n, v)
    }

    internal func Refresh(n Node, known GpuSurfaceBinding? = nil) bool {
      guard let v = known ?? Binding(n) else { return false }
      let changed = v.RefreshFrame()
      if publishIntrinsic(n, v) { return true }
      if changed { n.BumpScenePaintVersion() }
      return changed
    }

    internal func ApplyScaling(n Node, value GpuSurfaceBinding, pixelsPerUnit float64,
      nearest bool) ReconcileEffects {
      if value.PixelsPerUnit == pixelsPerUnit && value.Nearest == nearest { return ReconcileEffects.None }
      value.PixelsPerUnit = pixelsPerUnit
      value.Nearest = nearest
      n.BumpScenePaintVersion()
      return publishIntrinsic(n, value)
        ? ReconcileEffects.Layout | ReconcileEffects.Paint : ReconcileEffects.Paint
    }

    private func publishIntrinsic(n Node, v GpuSurfaceBinding) bool ->
      setImageDims(n, float32(float64(v.Frame?.Width ?? 0) / v.PixelsPerUnit),
        float32(float64(v.Frame?.Height ?? 0) / v.PixelsPerUnit), false, nil)

    internal func Dispose(n Node) {
      remove(n)
      let _ = setImageDims(n, 0.0F, 0.0F, false, nil)
    }

    private func remove(n Node, known GpuSurfaceBinding? = nil) {
      guard let v = known ?? Binding(n) else { return }
      if let rare = n.RareStyle {
        rare.GpuSurface = nil
        NodeRareStyle.Prune(n)
      }
      n.HasGpuSurfaceState = false
      v.Release()
    }
  }
}
