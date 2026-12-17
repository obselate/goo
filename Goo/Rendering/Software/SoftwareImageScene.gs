package Goo

import System
import System.Collections.Generic
import System.Numerics

internal sealed class SoftwareImage {
  internal let Id ResourceId
  internal let Levels []SoftwareImageLevel
  internal let Identity SoftwareImageIdentity?
  internal let Width int32
  internal let Height int32
  internal let BaseMip int32
  internal prop MipCount int32 { get; private set; }
  internal prop Bytes int64 { get; private set; }
  internal let Opaque bool
  internal var CompileStamp uint64

  internal init(id ResourceId, width int32, height int32) {
    Id = id
    Width = width
    Height = height
    MipCount = 1
    Bytes = int64(width) * height * 4L
    Levels = []SoftwareImageLevel{SoftwareImageLevel{Width: width, Height: height, Pixels: [width * height]uint32}}
  }

  internal init(id ResourceId, identity SoftwareImageIdentity, width int32, height int32, rgba []uint8,
    baseMip int32, mipCount int32, bytes int64) {
    Id = id
    Identity = identity
    Width = width
    Height = height
    BaseMip = baseMip
    MipCount = mipCount
    Bytes = bytes
    let bw = Math.Max(width >> baseMip, 1)
    let bh = Math.Max(height >> baseMip, 1)
    Levels = [LevelCount(bw, bh)]SoftwareImageLevel
    let px = [bw * bh]uint32
    var opaque = true
    for y in 0 ... bh {
      let y0 = int32(int64(y) * height / bh)
      let y1 = int32(int64(y + 1) * height / bh)
      for x in 0 ... bw {
        let x0 = int32(int64(x) * width / bw)
        let x1 = int32(int64(x + 1) * width / bw)
        let n = int64(x1 - x0) * (y1 - y0)
        var r = n / 2L
        var g = r
        var b = r
        var a = r
        for row in y0 ... y1 {
          for col in x0 ... x1 {
            let i = (row * width + col) * 4
            r += rgba[i]
            g += rgba[i + 1]
            b += rgba[i + 2]
            a += rgba[i + 3]
          }
        }
        let al = uint32(a / n)
        if al != 255u { opaque = false }
        px[y * bw + x] = (al << 24) | (uint32(r / n) << 16) | (uint32(g / n) << 8) | uint32(b / n)
      }
    }
    Opaque = opaque
    Levels[0] = SoftwareImageLevel{Width: bw, Height: bh, Pixels: px}
    if mipCount > 1 { BuildMipTail(bw, bh, mipCount) }
  }

  internal func TryRestoreMipTail(avail int64) int64 {
    if MipCount != 1 || Levels.Length <= 1 { return 0L }
    let l0 = Levels[0]
    let tail = StorageBytes(l0.Width, l0.Height) - int64(l0.Width) * l0.Height * 4L
    if tail <= 0L || tail > avail { return 0L }
    MipCount = Levels.Length
    let added = BuildMipTail(l0.Width, l0.Height, Levels.Length)
    Bytes += added
    return added
  }

  private func BuildMipTail(bw int32, bh int32, target int32) int64 {
    var added = 0L
    for i in 1 ... target {
      let prev = Levels[i - 1]
      let w = Math.Max(bw >> i, 1)
      let h = Math.Max(bh >> i, 1)
      let mip = [w * h]uint32
      for y in 0 ... h {
        let v = (float32(y) + 0.5F) / float32(h)
        for x in 0 ... w { mip[y * w + x] = SwEncode(prev.Sample((float32(x) + 0.5F) / float32(w), v, false)) }
      }
      Levels[i] = SoftwareImageLevel{Width: w, Height: h, Pixels: mip}
      added += int64(w) * h * 4L
    }
    return added
  }

  internal func DropMipTail() int64 {
    let rel = Bytes - int64(Levels[0].Pixels.Length) * 4L
    if MipCount > 1 { Array.Clear(Levels, 1, MipCount - 1) }
    MipCount = 1
    Bytes -= rel
    return rel
  }

  shared {
    internal func LevelCount(w int32, h int32) int32 -> BitOperations.Log2(uint32(Math.Max(w, h))) + 1

    internal func StorageBytes(w int32, h int32) int64 {
      var bytes = 0L
      for l in 0 ... LevelCount(w, h) { bytes += int64(Math.Max(w >> l, 1)) * Math.Max(h >> l, 1) * 4L }
      return bytes
    }
  }
}

internal struct SoftwareImageLevel {
  internal var Width int32
  internal var Height int32
  internal var Pixels []uint32 = Array.Empty[uint32]()

  internal func Sample(u float32, v float32, near bool) Vector4 -> near
    ? SwDecode(Pixels[Math.Clamp(int32(v * float32(Height)), 0, Height - 1) * Width
        + Math.Clamp(int32(u * float32(Width)), 0, Width - 1)])
    : SwBilinear(Pixels, 0, Width, Height, u * float32(Width) - 0.5F, v * float32(Height) - 0.5F)
}

internal sealed class SoftwareImageScene : ImageScene {
  private let keyedIds Dictionary[(int32, uint64), SoftwareImageIdentity] =
    Dictionary[(int32, uint64), SoftwareImageIdentity]()
  private let customIds List[SoftwareImageIdentity] = List[SoftwareImageIdentity]()
  private let images Dictionary[(uint64, uint64), SoftwareImage] = Dictionary[(uint64, uint64), SoftwareImage]()
  private var nextId uint64
  private var compileStamp uint64
  private var collectStamp uint64
  private var disposeEpoch int64
  private var collectDeferred bool
  private var redrawRequired bool
  internal var ReadOnlyCompile bool

  internal prop ByteBudget int64 { get; }
  internal prop ResidentBytes int64 { get; private set; }
  internal prop Evictions int32 { get; private set; }
  internal prop Demotions int32 { get; private set; }
  internal prop Count int32 { get -> images.Count }
  public prop RedrawRequired bool { get -> !ReadOnlyCompile && redrawRequired }

  internal init(byteBudget int64 = 64 * 1024 * 1024) {
    if byteBudget < 4L { throw ArgumentOutOfRangeException("byteBudget") }
    ByteBudget = byteBudget
  }

  public func BeginCompile() {
    if ReadOnlyCompile { return }
    compileStamp++
    redrawRequired = false
  }

  public func IsBindingSettled(source ImageSourceBinding?) bool ->
    if let t = source?.CurrentToken() { t.Lease.IsComplete && (t.Lease.Result() == nil || Find(t) != nil) }
    else { true }

  public func IsGpuSurfaceSettled(surface GpuSurfaceBinding?) bool -> true
  public func GpuSurfaceStateKey(surface GpuSurfaceBinding?) uint64 -> 0uL

  public func BindingStateKey(source ImageSourceBinding?) uint64 {
    guard let b = source else { return 0uL }
    let p = 1099511628211uL
    var k = (14695981039346656037uL ^ uint64(BitConverter.DoubleToInt64Bits(b.PixelsPerUnit))) * p
    if let t = b.CurrentToken() {
      k = (((k ^ t.Version) * p ^ (t.Lease.IsComplete ? 1uL : 0uL)) * p
        ^ (t.Lease.IsFailed ? 1uL : 0uL)) * p
    }
    return (k ^ (b.RetainedFallback?.Version ?? b.Fallback?.Version ?? 0uL)) * p
  }

  public func TryRetain(value CachedImageRefRecord) bool {
    if value.ImageId.Kind == SceneResourceKind.None { return true }
    guard let img = Lookup(value.ImageId) else { return false }
    if !ReadOnlyCompile {
      img.CompileStamp = compileStamp
      ResidentBytes += img.TryRestoreMipTail(ByteBudget - ResidentBytes)
    }
    return true
  }

  public func Emit(frame SceneFrame, bounds ConservativeBounds, source ImageSourceBinding?, fit ContentFit,
    opacity float32, transformIndex int32, sourceRect ConservativeBounds? = nil) {
    if bounds.IsEmpty || opacity <= 0.0F { return }
    guard let b = source, let tok = b.CurrentToken() else { return }
    var img SoftwareImage? = nil
    var ppu = b.PixelsPerUnit
    if tok.Lease.IsComplete {
      if let cur = Resolve(tok) {
        img = cur
        if !ReadOnlyCompile { b.Fallback = nil }
      }
    } else if tok.Lease.IsFailed {
      if !ReadOnlyCompile { b.Fallback = nil }
    } else if let ret = b.RetainedFallback {
      img = Resolve(ret)
      ppu = ret.Binding.PixelsPerUnit
    } else if let prior = b.Fallback {
      img = Find(prior)
      ppu = prior.Binding.PixelsPerUnit
    }
    guard let hit = img else { return }
    if !ReadOnlyCompile { hit.CompileStamp = compileStamp }
    SceneImage.Emit(frame, bounds, uint32(hit.Width), uint32(hit.Height), fit, ppu, hit.Id,
      ResourceId{Kind: SceneResourceKind.Sampler, LogicalId: 1uL, Version: 1uL},
      opacity, transformIndex, 1u, sourceRect)
  }

  public func EmitGpuSurface(frame SceneFrame, bounds ConservativeBounds, surface GpuSurfaceBinding?,
    fit ContentFit, opacity float32, transformIndex int32) {
    if bounds.IsEmpty || opacity <= 0.0F { return }
    if let ext = surface?.Frame && !ext.Terminal && !ext.Session.IsClosed {
      frame.AddCachedImage(CachedImageRefRecord{Bounds: bounds, Opacity: opacity, TransformIndex: transformIndex})
    }
  }

  internal func Lookup(id ResourceId) SoftwareImage? ->
    images.TryGetValue((id.LogicalId, id.Version), out var img) ? img : nil

  private func TryFindId(src ImageSource) SoftwareImageIdentity? {
    if KeyOf(src, out var kind, out var key) {
      return keyedIds.TryGetValue((kind, key), out var e) ? e : nil
    }
    var i = customIds.Count - 1
    while i >= 0 {
      let t = customIds[i].Target.Target
      if t == nil {
        customIds[i] = customIds[customIds.Count - 1]
        customIds.RemoveAt(customIds.Count - 1)
      } else if Object.ReferenceEquals(t, src) { return customIds[i] }
      i--
    }
    return nil
  }

  private func Find(tok ImageSourceBindingToken) SoftwareImage? ->
    if let p = TryFindId(tok.Source) && images.TryGetValue((p.Id, tok.Version), out var img) { img }
    else { nil }

  private func Resolve(tok ImageSourceBindingToken) SoftwareImage? {
    if let img = Find(tok) {
      if !ReadOnlyCompile { ResidentBytes += img.TryRestoreMipTail(ByteBudget - ResidentBytes) }
      return img
    }
    if ReadOnlyCompile { return nil }
    guard let dec = tok.Lease.Result(), let px = dec.Pixels() else { return nil }
    if !dec.BindRenderer() { collectDeferred = true }
    var mip = 0
    var w = dec.Width
    var h = dec.Height
    while int64(w) * h * 4L > ByteBudget { ShrinkMip(ref mip, ref w, ref h) }
    var req = SoftwareImage.StorageBytes(w, h)
    var mCnt = SoftwareImage.LevelCount(w, h)
    if req > ByteBudget || !Reserve(req) {
      req = int64(w) * h * 4L
      mCnt = 1
      if !Reserve(req) {
        while ResidentBytes + req > ByteBudget {
          guard let res = Oldest(true) else { break }
          ResidentBytes -= res.DropMipTail()
          Demotions++
          redrawRequired = true
        }
        if ByteBudget - ResidentBytes < 4L { return nil }
        while req > ByteBudget - ResidentBytes { req = ShrinkMip(ref mip, ref w, ref h) }
      }
    }
    var p = TryFindId(tok.Source)
    if p == nil {
      nextId++
      let keyed = KeyOf(tok.Source, out var kind, out var key)
      let target object = if kind == 0 { dec } else { tok.Source }
      p = SoftwareImageIdentity(nextId, kind, key, target)
      if keyed { keyedIds[(kind, key)] = p } else { customIds.Add(p) }
    }
    let idObj = p
    if idObj.Version != 0uL && idObj.Version < tok.Version { collectDeferred = true }
    idObj.Version = Math.Max(idObj.Version, tok.Version)
    let id = ResourceId{Kind: SceneResourceKind.Image, LogicalId: idObj.Id, Version: tok.Version}
    let img = SoftwareImage(id, idObj, dec.Width, dec.Height, px, mip, mCnt, req)
    images.Add((idObj.Id, tok.Version), img)
    ResidentBytes += req
    if mip != 0 || mCnt < SoftwareImage.LevelCount(w, h) { Demotions++ }
    return img
  }

  private func Reserve(req int64) bool {
    while ResidentBytes + req > ByteBudget {
      guard let v = Oldest(false) else { return false }
      Remove(v)
      Evictions++
    }
    return true
  }

  private func Oldest(demoting bool) SoftwareImage? {
    var best SoftwareImage? = nil
    for e in images.Values {
      if demoting ? (e.CompileStamp != compileStamp || e.MipCount == 1)
        : e.CompileStamp == compileStamp { continue }
      if best == nil || e.CompileStamp < best.CompileStamp || (e.CompileStamp == best.CompileStamp
        && (e.Id.LogicalId < best.Id.LogicalId
          || (e.Id.LogicalId == best.Id.LogicalId && e.Id.Version < best.Id.Version))) { best = e }
    }
    return best
  }

  private func IsDead(id SoftwareImageIdentity) bool ->
    if let t = id.Target.Target {
      switch id.Kind {
        case 0: (t as DecodedImage?)?.IsValid != true
        case 1: (t as AsyncImageSource?)?.IsProviderDisposed
          ?? (t as DynamicImageSource?)?.IsProviderDisposed ?? true
        case 2: (t as ImageSource?)?.IsDisposed == true
        default: false
      }
    } else { true }

  internal func CollectDisposed() {
    let ep = ImageSource.DisposeEpoch
    if ep == disposeEpoch && (!collectDeferred || collectStamp == compileStamp) { return }
    disposeEpoch = ep
    collectStamp = compileStamp
    collectDeferred = false
    var dead List[SoftwareImage]? = nil
    for e in images.Values {
      let id = e.Identity!!
      if !IsDead(id) && e.Id.Version == id.Version { continue }
      if e.CompileStamp == compileStamp { collectDeferred = true } else { (dead ??= List[SoftwareImage]()).Add(e) }
    }
    guard let list = dead else { return }
    for d in list {
      Remove(d)
      let id = d.Identity!!
      if !IsDead(id) { continue }
      if id.Kind == 2 { customIds.Remove(id) } else { keyedIds.Remove((id.Kind, id.Key)) }
    }
  }

  internal func Clear() {
    images.Clear()
    keyedIds.Clear()
    customIds.Clear()
    ResidentBytes = 0L
  }

  private func Remove(img SoftwareImage) {
    if images.Remove((img.Id.LogicalId, img.Id.Version)) { ResidentBytes -= img.Bytes }
  }

  private func KeyOf(src ImageSource, out kind int32, out key uint64) bool {
    kind = src.DecodedRuntimeId != 0uL ? 0 : (src.RuntimeProviderId != 0uL ? 1 : 2)
    key = kind == 0 ? src.DecodedRuntimeId : (kind == 1 ? src.RuntimeProviderId : 0uL)
    return kind != 2
  }

  private func ShrinkMip(ref mip int32, ref w int32, ref h int32) int64 {
    mip++
    w = Math.Max(w >> 1, 1)
    h = Math.Max(h >> 1, 1)
    return int64(w) * h * 4L
  }
}

internal sealed class SoftwareImageIdentity(id uint64, kind int32, key uint64, target object) {
  internal let Id uint64 = id
  internal let Kind int32 = kind
  internal let Key uint64 = key
  internal let Target WeakReference = WeakReference(target)
  internal var Version uint64
}
