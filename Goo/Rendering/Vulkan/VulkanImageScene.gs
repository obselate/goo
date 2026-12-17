package Goo

import System
import System.Collections.Generic

internal data struct VulkanContentFitResult {
  internal var Bounds ConservativeBounds
  internal var SourceX float32
  internal var SourceY float32
  internal var SourceWidth float32
  internal var SourceHeight float32
}

private data struct PendingUpload(ImageId ResourceId, Decoded DecodedImage?, ByteCount VkDeviceSize) { }

internal unsafe sealed class VulkanImageScene : IDisposable, ImageScene {
  private const ImgFmt VkFormat = VkConstants.VK_FORMAT_R8G8B8A8_UNORM
  private const FnvOff uint64 = 14695981039346656037uL
  private const FnvPrime uint64 = 1099511628211uL

  private let ids VulkanImageIdentityRegistry
  private let res VulkanImageResources
  private let gen uint64
  private var curRefs HashSet[ResourceId] = HashSet[ResourceId](256)
  private var pendRefs HashSet[ResourceId] = HashSet[ResourceId](256)
  private let pendUps List[PendingUpload] = List[PendingUpload](16)
  private var cachedProv ImageSource? = nil
  private var cachedVer uint64
  private var cachedLk VulkanImageResourceLookup
  private var cachedSt int32
  private var refsCommitted bool
  private var redrawReq bool
  private var disposed bool

  public prop RedrawRequired bool {
    get {
      CommitRefs()
      return redrawReq || res.DemotionPending
    }
  }

  internal prop PendingImages bool { get; private set }

  internal init(nativeIdentities VulkanImageIdentityRegistry,
    nativeImageResources VulkanImageResources, nativeGeneration uint64) {
    if nativeIdentities == nil { throw ArgumentNullException("nativeIdentities") }
    if nativeImageResources == nil { throw ArgumentNullException("nativeImageResources") }
    if nativeGeneration == 0uL || nativeImageResources.Generation != nativeGeneration {
      throw ArgumentOutOfRangeException("nativeGeneration")
    }
    ids = nativeIdentities
    res = nativeImageResources
    gen = nativeGeneration
  }

  public func BeginCompile() {
    if disposed { return }
    ReleaseUncommitted()
    pendRefs.Clear()
    pendUps.Clear()
    res.BeginCompile()
    Cache(nil, 0uL, VulkanImageResourceLookup{}, 0)
    refsCommitted = false
    redrawReq = false
    PendingImages = false
  }

  private func IsRenderable(id ResourceId) bool ->
    id.IsValid && res.Lookup(id, ids.LinearSamplerId, VulkanImageSamplerMode.Linear, gen).Renderable

  private func Mix(k uint64, v uint64) uint64 -> (k ^ v) * FnvPrime

  private func MixImg(k uint64, id ResourceId) uint64 {
    let m = Mix(Mix(k, id.LogicalId), id.Version)
    return id.IsValid ? Mix(m, IsRenderable(id) ? 1uL : 0uL) : m
  }

  public func IsBindingSettled(source ImageSourceBinding?) bool {
    if disposed { return true }
    guard let b = source, let t = b.CurrentToken() && t.Version != 0uL else { return true }
    return !t.Lease.IsComplete ? false : t.Lease.IsFailed || IsRenderable(ids.FindImage(t.Source, t.Version))
  }

  public func IsGpuSurfaceSettled(surface GpuSurfaceBinding?) bool {
    if disposed { return true }
    guard let b = surface, let f = b.Frame else { return true }
    if f.Terminal || f.Session.IsClosed || f.Texture.Native.Runtime.Runtime.Generation != gen { return true }
    return f.Ready && IsRenderable(ids.FindGpuSurface(f.Session, f.FrameVersion))
  }

  public func GpuSurfaceStateKey(surface GpuSurfaceBinding?) uint64 {
    if disposed { return 0uL }
    guard let b = surface, let f = b.Frame else { return 0uL }
    var k = Mix(Mix(Mix(Mix(Mix(FnvOff, f.FrameVersion), f.Ready ? 1uL : 0uL), f.Terminal ? 1uL : 0uL),
      f.Session.IsClosed ? 1uL : 0uL), f.Texture.Native.Runtime.Runtime.Generation)
    return MixImg(k, ids.FindGpuSurface(f.Session, f.FrameVersion))
  }

  public func BindingStateKey(source ImageSourceBinding?) uint64 {
    if disposed { return 0uL }
    guard let b = source else { return 0uL }
    let k = Mix(FnvOff, uint64(BitConverter.DoubleToInt64Bits(b.PixelsPerUnit)))
    return Mix(Mix(Mix(k, TokenKey(b.CurrentToken())), TokenKey(b.RetainedFallback)),
      b.Fallback?.Version ?? 0uL)
  }

  private func TokenKey(tok ImageSourceBindingToken?) uint64 {
    guard let t = tok else { return 0uL }
    let (ok, fail) = (t.Lease.IsComplete, t.Lease.IsFailed)
    let k = Mix(Mix(Mix(FnvOff, t.Version), ok ? 1uL : 0uL), fail ? 1uL : 0uL)
    return ok && !fail ? MixImg(k, ids.FindImage(t.Source, t.Version)) : k
  }

  public func TryRetain(value CachedImageRefRecord) bool {
    if disposed { return false }
    let l = res.Lookup(value.ImageId, value.SamplerId, VulkanImageSamplerMode.Linear, gen)
    if !l.Renderable || !l.Id.Equals(value.ImageId) { return false }
    AddPendingRef(value.ImageId)
    return true
  }

  public func Emit(frame SceneFrame, bounds ConservativeBounds, source ImageSourceBinding?, fit ContentFit,
    opacity float32, transformIndex int32, sourceRect ConservativeBounds? = nil) {
    if disposed || opacity <= 0.0F || bounds.IsEmpty { return }
    guard let b = source else { return }
    let tok = b.CurrentToken()
    if EmitCur(frame, bounds, tok, fit, opacity, transformIndex, b.PixelsPerUnit, sourceRect)
      || (tok?.Lease.IsFailed ?? true) {
      b.Fallback = nil
      return
    }
    if let ret = b.RetainedFallback {
      EmitCur(frame, bounds, ret, fit, opacity, transformIndex, ret.Binding.PixelsPerUnit, sourceRect)
      return
    }
    guard let prior = b.Fallback else { return }
    let l = res.Lookup(ids.FindImage(prior.Source, prior.Version),
      ids.LinearSamplerId, VulkanImageSamplerMode.Linear, gen)
    if l.Renderable {
      EmitLk(frame, bounds, l, fit, opacity, transformIndex, prior.Binding.PixelsPerUnit, 1u, sourceRect)
    }
  }

  private func EmitCur(frame SceneFrame, bounds ConservativeBounds, tok ImageSourceBindingToken?,
    fit ContentFit, opacity float32, xform int32, ppu float64, srcRect ConservativeBounds? = nil) bool {
    guard let b = tok && b.Version != 0uL else { return false }
    if !b.Lease.IsComplete {
      PendingImages = true
      return false
    }
    if b.Lease.IsFailed { return false }
    guard let dec = b.Lease.Result() && dec.IsValid && dec.Width > 0 && dec.Height > 0 else { return false }
    guard let px = dec.Pixels() else { return false }
    let (w, h) = (uint32(dec.Width), uint32(dec.Height))
    let bytes = uint64(w) * uint64(h) * 4uL
    if px.Length == 0 || bytes == 0uL || bytes != uint64(px.Length) { return false }
    if cachedSt != 0 && cachedVer == b.Version && Object.ReferenceEquals(cachedProv, b.Source) {
      return cachedSt == 1 ? false : EmitLk(frame, bounds, cachedLk, fit, opacity, xform, ppu, 1u, srcRect)
    }
    let id = ids.ResolveImage(b.Source, b.Version, gen, ImgFmt, dec)
    let src = VulkanResourceSource{
      ProviderId: id.ProviderId, SourceId: id.SourceId, Version: b.Version, Bytes: VkDeviceSize(bytes),
    }
    let l = res.RegisterImage(id.ImageId, w, h, src, true, ids.LinearSamplerId, VulkanImageSamplerMode.Linear)
    if !l.Renderable {
      PendingImages = true
      if l.Found {
        AddPendingUp(id.ImageId, dec, VkDeviceSize(bytes))
        redrawReq = true
      }
      let prior = res.PriorRenderableSourceVersion(src, ids.LinearSamplerId, VulkanImageSamplerMode.Linear)
      if prior.Renderable {
        Cache(b.Source, b.Version, prior, 2)
        return EmitLk(frame, bounds, prior, fit, opacity, xform, ppu, 1u, srcRect)
      }
      Cache(b.Source, b.Version, VulkanImageResourceLookup{}, 1)
      return false
    }
    Cache(b.Source, b.Version, l, 2)
    let ok = EmitLk(frame, bounds, l, fit, opacity, xform, ppu, 1u, srcRect)
    if ok { res.PromoteSourceVersion(src) }
    return ok
  }

  public func EmitGpuSurface(frame SceneFrame, bounds ConservativeBounds, surface GpuSurfaceBinding?,
    fit ContentFit, opacity float32, transformIndex int32) {
    if disposed || opacity <= 0.0F || bounds.IsEmpty { return }
    guard let b = surface, let ext = b.Frame else { return }
    if ext.Terminal || ext.Session.IsClosed || ext.Texture.Native.Runtime.Runtime.Generation != gen { return }
    if !ext.Ready {
      PendingImages = true
      return
    }
    let id = ids.ResolveGpuSurface(ext.Session, ext.FrameVersion, gen, ext.Texture.Native.Format)
    let src = VulkanResourceSource{
      ProviderId: id.ProviderId, SourceId: id.SourceId, Version: ext.FrameVersion,
      Bytes: uint64(ext.Texture.Width) * uint64(ext.Texture.Height) * 4uL,
    }
    let l = res.RegisterExternal(id.ImageId, src, ids.LinearSamplerId, ext)
    if !l.Renderable {
      PendingImages = true
      return
    }
    if EmitLk(frame, bounds, l, fit, opacity, transformIndex, b.PixelsPerUnit, b.Nearest ? 0u : 1u) {
      res.PromoteSourceVersion(src)
    }
  }

  private func Cache(p ImageSource?, ver uint64, l VulkanImageResourceLookup, s int32) {
    cachedProv = p
    cachedVer = ver
    cachedLk = l
    cachedSt = s
  }

  private func EmitLk(frame SceneFrame, bounds ConservativeBounds, l VulkanImageResourceLookup,
    fit ContentFit, opacity float32, xform int32, ppu float64, sampling uint32 = 1u,
    srcRect ConservativeBounds? = nil) bool {
    AddPendingRef(l.Id)
    let r = SceneImage.ComputeFit(bounds, l.Width, l.Height, fit, ppu, srcRect)
    if !r.Bounds.IsEmpty {
      frame.AddCachedImage(CachedImageRefRecord{
        Bounds: r.Bounds, ImageId: l.Id, SamplerId: l.SamplerId, SourceX: r.SourceX, SourceY: r.SourceY,
        SourceWidth: r.SourceWidth, SourceHeight: r.SourceHeight, Opacity: opacity,
        Sampling: sampling, TransformIndex: xform,
      })
    }
    return true
  }

  private func ClearRefs(committed bool) {
    pendUps.Clear()
    ReleaseUncommitted()
    for id in curRefs { res.ReleaseCurrentReference(id, gen) }
    curRefs.Clear()
    pendRefs.Clear()
    refsCommitted = committed
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    ClearRefs(true)
  }

  internal func ResetReferences() { if !disposed { ClearRefs(false) } }

  internal func StageUploads(batch VulkanUploadBatch) {
    if disposed || pendUps.Count == 0 { return }
    for item in pendUps {
      guard let dec = item.Decoded && dec.IsValid else { continue }
      guard let px = dec.Pixels() else { continue }
      if uint64(px.Length) != item.ByteCount { continue }
      fixed sp * uint8 = px { let _ = batch.Stage(item.ImageId, sp, item.ByteCount, gen, dec) }
    }
  }

  private func AddPendingUp(id ResourceId, dec DecodedImage, bytes VkDeviceSize) {
    for item in pendUps { if item.ImageId.Equals(id) { return } }
    pendUps.Add(PendingUpload(id, dec, bytes))
  }

  private func AddPendingRef(id ResourceId) {
    if pendRefs.Add(id) && !curRefs.Contains(id) && !res.AddCurrentReference(id, gen) {
      throw InvalidOperationException("Vulkan image current reference is not registered")
    }
  }

  private func ReleaseUncommitted() {
    if refsCommitted { return }
    for id in pendRefs { if !curRefs.Contains(id) { res.ReleaseCurrentReference(id, gen) } }
  }

  private func CommitRefs() {
    if disposed || refsCommitted { return }
    for id in curRefs { if !pendRefs.Contains(id) { res.ReleaseCurrentReference(id, gen) } }
    let prev = curRefs
    curRefs = pendRefs
    pendRefs = prev
    pendRefs.Clear()
    refsCommitted = true
    if ids.ReleaseDisposedProviders(res) { redrawReq = true }
  }
}
