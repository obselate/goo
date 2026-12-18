package Goo

import Goo.Embedding
import System
import System.Collections.Generic

private enum ProviderRecKind {
  Empty;
  Decoded;
  Runtime;
  Session;
  Custom;
}

private data struct ImgLookupKey(ProviderId uint64, ContentVersion uint64) { }

private sealed class ProviderIdRec(providerId uint64, sourceId uint64) {
  internal let ProviderId uint64 = providerId
  internal let SourceId uint64 = sourceId
  internal var LatestVer uint64
  internal var LatestSlot int32 = -1
  internal var ActiveCount int32
}

private data struct ProviderRec(
  Kind ProviderRecKind, Key uint64, Ref WeakReference?, Id ProviderIdRec?) { }

internal data struct VulkanImageResourceIdentity(
  ProviderId uint64, SourceId uint64, ContentVersion uint64,
  Generation uint64, Format VkFormat, ImageId ResourceId) {
  internal prop IsValid bool {
    get -> ProviderId != 0uL && SourceId != 0uL && ContentVersion != 0uL
      && Generation != 0uL && ImageId.IsValid && ImageId.Kind == SceneResourceKind.Image
  }
}

internal data struct VulkanImageIdentityRegistryStats(
  Capacity int32, LiveCount int32, ProviderRecordCapacity int32, ProviderRecordCount int32,
  NextProviderId uint64, NextSourceId uint64, NextLogicalId uint64, Disposed bool) { }

internal unsafe sealed class VulkanImageIdentityRegistry : IDisposable {
  private const MaxCapacity int32 = 1048576

  private let decodedMap Dictionary[uint64, ProviderIdRec]
  private let runtimeMap Dictionary[uint64, ProviderIdRec] = Dictionary[uint64, ProviderIdRec]()
  private let sessionMap Dictionary[uint64, ProviderIdRec] = Dictionary[uint64, ProviderIdRec]()
  private let customSlots List[int32] = List[int32]()
  private let imageIndex Dictionary[ImgLookupKey, int32]
  private var provRecs []ProviderRec
  private var imgIds []VulkanImageResourceIdentity
  private let freeImg List[int32]
  private let freeProv List[int32]
  private var nextImgSlot int32
  private var nextProvSlot int32
  private var nextProvId uint64 = 1uL
  private var nextSrcId uint64 = 1uL
  private var nextLogId uint64 = 2uL
  private var liveCount int32
  private var provCount int32
  private var relEpoch int64
  private var relDeferred bool
  private var disposed bool
  private var profTrace string?
  private var profBase int64 = -1L

  internal prop LinearSamplerId ResourceId { get; private set }

  internal prop Stats VulkanImageIdentityRegistryStats {
    get -> VulkanImageIdentityRegistryStats(imgIds.Length, liveCount, provRecs.Length, provCount,
      nextProvId, nextSrcId, nextLogId, disposed)
  }

  internal init(initialCapacity int32) {
    if initialCapacity <= 0 || initialCapacity > MaxCapacity {
      throw ArgumentOutOfRangeException("initialCapacity")
    }
    decodedMap = Dictionary[uint64, ProviderIdRec](initialCapacity)
    imageIndex = Dictionary[ImgLookupKey, int32](initialCapacity)
    provRecs = [initialCapacity]ProviderRec
    imgIds = [initialCapacity]VulkanImageResourceIdentity
    freeImg = List[int32](initialCapacity)
    freeProv = List[int32](initialCapacity)
    LinearSamplerId = ResourceId{ Kind: SceneResourceKind.Sampler, LogicalId: 1uL, Version: 1uL }
  }

  internal func ProfileResources(recorder FrameRecorder) {
    if profTrace == recorder.TraceId && profBase == recorder.BaselineVersion { return }
    profTrace = recorder.TraceId
    profBase = recorder.BaselineVersion
    for i in 0 ... nextProvSlot {
      let r = provRecs[i]
      if r.Kind == ProviderRecKind.Decoded {
        if let d = r.Ref?.Target as DecodedImage? { d.Profile(recorder, true) }
      } else if r.Kind == ProviderRecKind.Custom {
        if let s = r.Ref?.Target as ImageSource? { s.ProfileIdentity(recorder) }
      }
    }
  }

  internal func ResolveImage(provider ImageSource, contentVersion uint64, generation uint64,
    format VkFormat, decoded DecodedImage? = nil) VulkanImageResourceIdentity {
    EnsureOpen()
    if provider == nil { throw ArgumentNullException("provider") }
    if contentVersion == 0uL { throw ArgumentOutOfRangeException("contentVersion") }
    if generation == 0uL { throw ArgumentOutOfRangeException("generation") }
    return ResolveForId(ProviderIdentity(provider, decoded), contentVersion, generation, format)
  }

  internal func ResolveGpuSurface(session GpuSurfaceSession, frameVersion uint64,
    generation uint64, format VkFormat) VulkanImageResourceIdentity {
    EnsureOpen()
    if session == nil { throw ArgumentNullException("session") }
    if frameVersion == 0uL { throw ArgumentOutOfRangeException("frameVersion") }
    if generation == 0uL { throw ArgumentOutOfRangeException("generation") }
    return ResolveForId(GetOrReg(sessionMap, ProviderRecKind.Session, session.SessionId, session),
      frameVersion, generation, format)
  }

  private func TryMatch(slot int32, id ProviderIdRec, ver uint64, gen uint64,
    fmt VkFormat, out matched VulkanImageResourceIdentity) bool {
    var c = imgIds[slot]
    if !c.IsValid || c.ProviderId != id.ProviderId || c.SourceId != id.SourceId
      || c.ContentVersion != ver || c.Format != fmt {
      matched = VulkanImageResourceIdentity{}
      return false
    }
    if c.Generation != gen {
      c = c with { Generation = gen }
      imgIds[slot] = c
    }
    matched = c
    return true
  }

  private func ResolveForId(id ProviderIdRec, ver uint64, gen uint64,
    fmt VkFormat) VulkanImageResourceIdentity {
    if id.LatestVer != 0uL && ver < id.LatestVer {
      throw InvalidOperationException("Vulkan image content version rolled back")
    }
    if ver > id.LatestVer {
      ReclaimSlots(id, ver, false)
      id.LatestVer = ver
    }
    let key = ImgLookupKey(id.ProviderId, ver)
    if imageIndex.TryGetValue(key, out var slot) {
      if TryMatch(slot, id, ver, gen, fmt, out var found) { return found }
      for i in 0 ... nextImgSlot { if TryMatch(i, id, ver, gen, fmt, out var cand) { return cand } }
    }
    let freeIdx = AllocSlot(freeImg, ref nextImgSlot, ref imgIds, "Vulkan image identity capacity reached")
    let logId = NextId(ref nextLogId, "Vulkan image logical identity overflow")
    let created = VulkanImageResourceIdentity(id.ProviderId, id.SourceId, ver, gen, fmt,
      ResourceId{ Kind: SceneResourceKind.Image, LogicalId: logId, Version: ver })
    imgIds[freeIdx] = created
    if !imageIndex.ContainsKey(key) { imageIndex[key] = freeIdx }
    id.LatestSlot = freeIdx
    id.ActiveCount++
    liveCount++
    return created
  }

  internal func FindImage(provider ImageSource, contentVersion uint64) ResourceId {
    if disposed || provider == nil || contentVersion == 0uL { return ResourceId{} }
    guard let id = TryFindProvId(provider) else { return ResourceId{} }
    return FindForId(id, contentVersion)
  }

  internal func FindGpuSurface(session GpuSurfaceSession, frameVersion uint64) ResourceId ->
    !disposed && session != nil && frameVersion != 0uL
      && sessionMap.TryGetValue(session.SessionId, out var id) ? FindForId(id, frameVersion) : ResourceId{}

  private func FindForId(id ProviderIdRec, ver uint64) ResourceId {
    if imageIndex.TryGetValue(ImgLookupKey(id.ProviderId, ver), out var slot) {
      let ex = imgIds[slot]
      if ex.IsValid && ex.ProviderId == id.ProviderId && ex.SourceId == id.SourceId
        && ex.ContentVersion == ver { return ex.ImageId }
    }
    return ResourceId{}
  }

  private func IsDead(r ProviderRec) bool {
    guard let t = r.Ref?.Target else { return true }
    return switch r.Kind {
      case ProviderRecKind.Decoded: t is DecodedImage d && !d.IsValid
      case ProviderRecKind.Runtime:
        if t is AsyncImageSource a { a.IsProviderDisposed }
        else if t is DynamicImageSource d { d.IsProviderDisposed } else { false }
      case ProviderRecKind.Session: t is GpuSurfaceSession s && s.IsClosed
      case ProviderRecKind.Custom: t is ImageSource s && s.IsDisposed
      default: false
    }
  }

  internal func ReleaseDisposedProviders(resources VulkanImageResources) bool {
    let ep = ImageSource.DisposeEpoch
    if disposed || (ep == relEpoch && !relDeferred) { return false }
    relEpoch = ep
    relDeferred = false
    var awaitsFence = false
    for i in 0 ... nextProvSlot {
      let r = provRecs[i]
      if r.Kind == ProviderRecKind.Empty { continue }
      guard let id = r.Id && IsDead(r) else { continue }
      let rel = resources.ReleaseSource(id.ProviderId, id.SourceId)
      if rel.Remaining {
        relDeferred = true
        awaitsFence = awaitsFence || rel.AwaitsFence
      } else {
        ReclaimSlots(id, 0uL, true)
        switch r.Kind {
          case ProviderRecKind.Decoded { decodedMap.Remove(r.Key) }
          case ProviderRecKind.Runtime { runtimeMap.Remove(r.Key) }
          case ProviderRecKind.Session { sessionMap.Remove(r.Key) }
          case ProviderRecKind.Custom { customSlots.Remove(i) }
          default { }
        }
        provRecs[i] = ProviderRec{}
        freeProv.Add(i)
        provCount--
      }
    }
    return awaitsFence
  }

  private func ReclaimSlots(id ProviderIdRec, ver uint64, all bool) {
    if id.ActiveCount == 0 { return }
    let (s0, s1) = id.ActiveCount == 1 && id.LatestSlot >= 0
      ? (id.LatestSlot, id.LatestSlot + 1) : (0, nextImgSlot)
    for i in s0 ... s1 {
      let ex = imgIds[i]
      if ex.IsValid && ex.ProviderId == id.ProviderId && ex.SourceId == id.SourceId
        && (all || ex.ContentVersion < ver) {
        let key = ImgLookupKey(ex.ProviderId, ex.ContentVersion)
        if imageIndex.TryGetValue(key, out var m) && m == i { imageIndex.Remove(key) }
        imgIds[i] = VulkanImageResourceIdentity{}
        freeImg.Add(i)
        liveCount--
        id.ActiveCount--
      }
    }
    if all || id.ActiveCount == 0 {
      id.LatestSlot = -1
      if all { id.ActiveCount = 0 }
    }
  }

  private func AllocSlot[T any](free List[int32], ref next int32, ref items []T, err string) int32 {
    if free.Count > 0 {
      let slot = free[free.Count - 1]
      free.RemoveAt(free.Count - 1)
      return slot
    }
    if next >= items.Length {
      if items.Length == MaxCapacity { throw InvalidOperationException(err) }
      let cap = Math.Min(items.Length * 2, MaxCapacity)
      items = GrowArray(items, items.Length, cap, cap)
    }
    let slot = next
    next++
    return slot
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    Array.Clear(imgIds, 0, nextImgSlot)
    Array.Clear(provRecs, 0, nextProvSlot)
    decodedMap.Clear()
    runtimeMap.Clear()
    sessionMap.Clear()
    customSlots.Clear()
    imageIndex.Clear()
    freeImg.Clear()
    freeProv.Clear()
    nextImgSlot = 0
    nextProvSlot = 0
    liveCount = 0
    provCount = 0
  }

  private func FindCustom(p ImageSource) ProviderIdRec? {
    for idx in customSlots { if Object.ReferenceEquals(provRecs[idx].Ref?.Target, p) { return provRecs[idx].Id } }
    return nil
  }

  private func TryFindProvId(p ImageSource) ProviderIdRec? {
    if p.RuntimeProviderId != 0uL { return runtimeMap.TryGetValue(p.RuntimeProviderId, out var ex) ? ex : nil }
    if p.DecodedRuntimeId != 0uL && decodedMap.TryGetValue(p.DecodedRuntimeId, out var ex) { return ex }
    return FindCustom(p)
  }

  private func GetOrReg(dict Dictionary[uint64, ProviderIdRec], kind ProviderRecKind,
    key uint64, target object?) ProviderIdRec {
    if dict.TryGetValue(key, out var ex) { return ex }
    let created = RegProv(kind, key, target)
    dict[key] = created
    return created
  }

  private func ProviderIdentity(p ImageSource, dec DecodedImage?) ProviderIdRec {
    if p.RuntimeProviderId != 0uL { return GetOrReg(runtimeMap, ProviderRecKind.Runtime, p.RuntimeProviderId, p) }
    if p.DecodedRuntimeId != 0uL {
      let key = p.DecodedRuntimeId
      if decodedMap.TryGetValue(key, out var ex) { return ex }
      let target = dec ?? p.PeekImage()
      let created = RegProv(ProviderRecKind.Decoded, key, target)
      decodedMap[key] = created
      if target == nil || !target.BindRenderer() { relDeferred = true }
      return created
    }
    return FindCustom(p) ?? RegProv(ProviderRecKind.Custom, 0uL, p)
  }

  private func RegProv(kind ProviderRecKind, key uint64, target object?) ProviderIdRec {
    relDeferred = true
    let slot = AllocSlot(freeProv, ref nextProvSlot, ref provRecs,
      "Vulkan image provider identity capacity reached")
    let created = ProviderIdRec(NextId(ref nextProvId, "Vulkan provider identity overflow"),
      NextId(ref nextSrcId, "Vulkan provider source identity overflow"))
    provRecs[slot] = ProviderRec(kind, key, target != nil ? WeakReference(target) : nil, created)
    if kind == ProviderRecKind.Custom { customSlots.Add(slot) }
    provCount++
    return created
  }

  internal func AcquireColorAtlasPageId(out providerId uint64, out sourceId uint64,
    version uint64 = 1uL) ResourceId {
    EnsureOpen()
    if version == 0uL { throw ArgumentOutOfRangeException("version") }
    providerId = NextId(ref nextProvId, "Vulkan provider identity overflow")
    sourceId = NextId(ref nextSrcId, "Vulkan provider source identity overflow")
    return ResourceId{
      Kind: SceneResourceKind.Image,
      LogicalId: NextId(ref nextLogId, "Vulkan image logical identity overflow"),
      Version: version,
    }
  }

  private func NextId(ref counter uint64, msg string) uint64 {
    if counter == 0uL || counter == uint64.MaxValue { throw OverflowException(msg) }
    let v = counter
    counter++
    return v
  }

  private func EnsureOpen() { if disposed { throw ObjectDisposedException("VulkanImageIdentityRegistry") } }
}
