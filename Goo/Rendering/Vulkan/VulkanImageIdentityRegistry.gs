package Goo

import Goo.Embedding
import System
import System.Collections.Generic

internal enum VulkanProviderRecordKind {
  Empty;
  Decoded;
  RuntimeProvider;
  Session;
  Custom;
}

internal struct VulkanImageLookupKey : IEquatable[VulkanImageLookupKey] {
  internal let ProviderId uint64
  internal let ContentVersion uint64

  internal init(providerId uint64, contentVersion uint64) {
    ProviderId = providerId
    ContentVersion = contentVersion
  }

  public func Equals(other VulkanImageLookupKey) bool ->
    ProviderId == other.ProviderId && ContentVersion == other.ContentVersion

  public override func Equals(value object?) bool -> switch value {
    case other is VulkanImageLookupKey: Equals(other)
    case _: false
  }

  public override func GetHashCode() int32 -> HashCode.Combine(ProviderId, ContentVersion)
}

internal sealed class VulkanImageProviderIdentity {
  internal let ProviderId uint64
  internal let SourceId uint64
  internal var LatestContentVersion uint64
  internal var LatestSlot int32 = -1
  internal var ActiveCount int32

  internal init(providerId uint64, sourceId uint64) {
    ProviderId = providerId
    SourceId = sourceId
  }
}

internal data struct VulkanImageProviderRecord {
  internal var Kind VulkanProviderRecordKind
  internal var Key uint64
  internal var Reference WeakReference?
  internal var Identity VulkanImageProviderIdentity?
}

internal data struct VulkanImageResourceIdentity {
  internal var ProviderId uint64
  internal var SourceId uint64
  internal var ContentVersion uint64
  internal var Generation uint64
  internal var Format VkFormat
  internal var ImageId ResourceId

  internal prop IsValid bool {
    get {
      return ProviderId != 0uL && SourceId != 0uL && ContentVersion != 0uL
        && Generation != 0uL && ImageId.IsValid && ImageId.Kind == SceneResourceKind.Image
    }
  }
}

internal data struct VulkanImageIdentityRegistryStats {
  internal var Capacity int32
  internal var LiveCount int32
  internal var ProviderRecordCapacity int32
  internal var ProviderRecordCount int32
  internal var NextProviderId uint64
  internal var NextSourceId uint64
  internal var NextLogicalId uint64
  internal var Disposed bool
}

internal unsafe sealed class VulkanImageIdentityRegistry : IDisposable {
  private const MaxCapacity int32 = 1048576

  private let decodedIdentities Dictionary[uint64, VulkanImageProviderIdentity]
  private let runtimeProviderIdentities Dictionary[uint64, VulkanImageProviderIdentity]
  private let sessionIdentities Dictionary[uint64, VulkanImageProviderIdentity]
  private let customRecordIndices List[int32]
  private let imageIndex Dictionary[VulkanImageLookupKey, int32]
  private var providerRecords []VulkanImageProviderRecord
  private var imageIdentities []VulkanImageResourceIdentity
  private var freeImageSlots []int32
  private var freeImageCount int32
  private var nextImageSlot int32
  private var freeProviderSlots []int32
  private var freeProviderCount int32
  private var nextProviderSlot int32
  private let linearSamplerId ResourceId
  private var nextProviderId uint64
  private var nextSourceId uint64
  private var nextLogicalId uint64
  private var liveCount int32
  private var providerRecordCount int32
  private var releasedEpoch int64
  private var releaseDeferred bool
  private var disposed bool
  private var profileTraceId string?
  private var profileBaseline int64 = -1L

  internal func ProfileResources(recorder FrameRecorder) {
    if profileTraceId == recorder.TraceId && profileBaseline == recorder.BaselineVersion { return }
    profileTraceId = recorder.TraceId
    profileBaseline = recorder.BaselineVersion
    for index in 0 ... nextProviderSlot {
      let record = providerRecords[index]
      if record.Kind == VulkanProviderRecordKind.Decoded {
        if let decoded = record.Reference?.Target as DecodedImage? { decoded.Profile(recorder, true) }
      } else if record.Kind == VulkanProviderRecordKind.Custom {
        if let source = record.Reference?.Target as ImageSource? { source.ProfileIdentity(recorder) }
      }
    }
  }

  internal prop LinearSamplerId ResourceId { get -> linearSamplerId }
  internal prop Stats VulkanImageIdentityRegistryStats {
    get {
      return VulkanImageIdentityRegistryStats{
        Capacity: imageIdentities.Length,
        LiveCount: liveCount,
        ProviderRecordCapacity: providerRecords.Length,
        ProviderRecordCount: providerRecordCount,
        NextProviderId: nextProviderId,
        NextSourceId: nextSourceId,
        NextLogicalId: nextLogicalId,
        Disposed: disposed,
      }
    }
  }

  internal init(initialCapacity int32) {
    if initialCapacity <= 0 || initialCapacity > MaxCapacity {
      throw ArgumentOutOfRangeException("initialCapacity")
    }
    decodedIdentities = Dictionary[uint64, VulkanImageProviderIdentity](initialCapacity)
    runtimeProviderIdentities = Dictionary[uint64, VulkanImageProviderIdentity]()
    sessionIdentities = Dictionary[uint64, VulkanImageProviderIdentity]()
    customRecordIndices = List[int32]()
    imageIndex = Dictionary[VulkanImageLookupKey, int32](initialCapacity)
    providerRecords = [initialCapacity]VulkanImageProviderRecord
    imageIdentities = [initialCapacity]VulkanImageResourceIdentity
    freeImageSlots = [initialCapacity]int32
    freeProviderSlots = [initialCapacity]int32
    linearSamplerId = ResourceId{
      Kind: SceneResourceKind.Sampler,
      LogicalId: 1uL,
      Version: 1uL,
    }
    nextProviderId = 1uL
    nextSourceId = 1uL
    nextLogicalId = 2uL
  }

  internal func ResolveImage(
    provider ImageSourceProvider,
    contentVersion uint64,
    generation uint64,
    format VkFormat,
    decoded DecodedImage? = nil) VulkanImageResourceIdentity {
    EnsureOpen()
    if provider == nil { throw ArgumentNullException("provider") }
    if contentVersion == 0uL { throw ArgumentOutOfRangeException("contentVersion") }
    if generation == 0uL { throw ArgumentOutOfRangeException("generation") }
    let providerIdentity = ProviderIdentity(provider, decoded)
    return ResolveForIdentity(providerIdentity, contentVersion, generation, format)
  }

  internal func ResolveGpuSurface(
    session GpuSurfaceSession,
    frameVersion uint64,
    generation uint64,
    format VkFormat) VulkanImageResourceIdentity {
    EnsureOpen()
    if session == nil { throw ArgumentNullException("session") }
    if frameVersion == 0uL { throw ArgumentOutOfRangeException("frameVersion") }
    if generation == 0uL { throw ArgumentOutOfRangeException("generation") }
    let providerIdentity = SessionIdentity(session)
    return ResolveForIdentity(providerIdentity, frameVersion, generation, format)
  }

  private func ResolveForIdentity(
    providerIdentity VulkanImageProviderIdentity,
    contentVersion uint64,
    generation uint64,
    format VkFormat) VulkanImageResourceIdentity {
    if providerIdentity.LatestContentVersion != 0uL
      && contentVersion < providerIdentity.LatestContentVersion {
      throw InvalidOperationException("Vulkan image content version rolled back")
    }
    if contentVersion > providerIdentity.LatestContentVersion {
      ReclaimOlder(providerIdentity, contentVersion)
      providerIdentity.LatestContentVersion = contentVersion
    }
    let key = VulkanImageLookupKey(providerIdentity.ProviderId, contentVersion)
    if imageIndex.TryGetValue(key, out var slot) {
      var existing = imageIdentities[slot]
      if existing.IsValid && existing.ProviderId == providerIdentity.ProviderId
        && existing.SourceId == providerIdentity.SourceId
        && existing.ContentVersion == contentVersion && existing.Format == format {
        if existing.Generation != generation {
          existing.Generation = generation
          imageIdentities[slot] = existing
        }
        return existing
      }
      var index int32 = 0
      while index < nextImageSlot {
        var candidate = imageIdentities[index]
        if candidate.IsValid && candidate.ProviderId == providerIdentity.ProviderId
          && candidate.SourceId == providerIdentity.SourceId
          && candidate.ContentVersion == contentVersion && candidate.Format == format {
          if candidate.Generation != generation {
            candidate.Generation = generation
            imageIdentities[index] = candidate
          }
          return candidate
        }
        index++
      }
    }
    let freeIndex = AllocateImageSlot()
    let logicalId = NextLogicalId()
    let created = VulkanImageResourceIdentity{
      ProviderId: providerIdentity.ProviderId,
      SourceId: providerIdentity.SourceId,
      ContentVersion: contentVersion,
      Generation: generation,
      Format: format,
      ImageId: ResourceId{
        Kind: SceneResourceKind.Image,
        LogicalId: logicalId,
        Version: contentVersion,
      },
    }
    imageIdentities[freeIndex] = created
    if !imageIndex.ContainsKey(key) { imageIndex[key] = freeIndex }
    providerIdentity.LatestSlot = freeIndex
    providerIdentity.ActiveCount++
    liveCount++
    return created
  }

  internal func FindImage(provider ImageSourceProvider, contentVersion uint64) ResourceId {
    if disposed || provider == nil || contentVersion == 0uL { return ResourceId{} }
    guard let identity = TryFindProviderIdentity(provider) else { return ResourceId{} }
    return FindForIdentity(identity, contentVersion)
  }

  internal func FindGpuSurface(session GpuSurfaceSession, frameVersion uint64) ResourceId {
    if disposed || session == nil || frameVersion == 0uL { return ResourceId{} }
    if !sessionIdentities.TryGetValue(session.SessionId, out var identity) { return ResourceId{} }
    return FindForIdentity(identity, frameVersion)
  }

  private func FindForIdentity(identity VulkanImageProviderIdentity, contentVersion uint64) ResourceId {
    let key = VulkanImageLookupKey(identity.ProviderId, contentVersion)
    if imageIndex.TryGetValue(key, out var slot) {
      let existing = imageIdentities[slot]
      if existing.IsValid && existing.ProviderId == identity.ProviderId
        && existing.SourceId == identity.SourceId
        && existing.ContentVersion == contentVersion {
        return existing.ImageId
      }
    }
    return ResourceId{}
  }

  internal func ReleaseDisposedProviders(resources VulkanImageResources) bool {
    let epoch = ImageSource.DisposeEpoch
    if disposed || (epoch == releasedEpoch && !releaseDeferred) {
      return false
    }
    releasedEpoch = epoch
    releaseDeferred = false
    var awaitsFence = false
    var index int32 = 0
    while index < nextProviderSlot {
      let record = providerRecords[index]
      if record.Kind != VulkanProviderRecordKind.Empty {
        if let identity = record.Identity {
          let target = record.Reference?.Target
          var dead = target == nil
          if !dead {
            switch record.Kind {
              case VulkanProviderRecordKind.Decoded {
                if let decoded = target as DecodedImage? { dead = !decoded.IsValid }
              }
              case VulkanProviderRecordKind.RuntimeProvider {
                if let asyncSource = target as AsyncImageSource? { dead = asyncSource.IsProviderDisposed }
                else if let dynamicSource = target as DynamicImageSource? { dead = dynamicSource.IsProviderDisposed }
              }
              case VulkanProviderRecordKind.Session {
                if let session = target as GpuSurfaceSession? { dead = session.IsClosed }
              }
              case VulkanProviderRecordKind.Custom {
                if let source = target as ImageSource? { dead = source.IsDisposed }
              }
              default { }
            }
          }
          if dead {
            let release = resources.ReleaseSource(identity.ProviderId, identity.SourceId)
            if release.Remaining {
              releaseDeferred = true
              awaitsFence = awaitsFence || release.AwaitsFence
            } else {
              ReclaimProvider(identity)
              RemoveRecordMapping(record, index)
              providerRecords[index] = VulkanImageProviderRecord{}
              ReleaseProviderSlot(index)
              providerRecordCount--
            }
          }
        }
      }
      index++
    }
    return awaitsFence
  }

  private func RemoveRecordMapping(record VulkanImageProviderRecord, index int32) {
    switch record.Kind {
      case VulkanProviderRecordKind.Decoded { decodedIdentities.Remove(record.Key) }
      case VulkanProviderRecordKind.RuntimeProvider { runtimeProviderIdentities.Remove(record.Key) }
      case VulkanProviderRecordKind.Session { sessionIdentities.Remove(record.Key) }
      case VulkanProviderRecordKind.Custom { customRecordIndices.Remove(index) }
      default { }
    }
  }

  private func ReclaimOlder(identity VulkanImageProviderIdentity, contentVersion uint64) {
    if identity.ActiveCount == 0 { return }
    if identity.ActiveCount == 1 && identity.LatestSlot >= 0 {
      let slot = identity.LatestSlot
      let existing = imageIdentities[slot]
      if existing.IsValid && existing.ProviderId == identity.ProviderId
        && existing.SourceId == identity.SourceId && existing.ContentVersion < contentVersion {
        ClearImageSlot(slot, existing)
        identity.LatestSlot = -1
        identity.ActiveCount = 0
        return
      }
    }
    var index int32 = 0
    while index < nextImageSlot {
      let existing = imageIdentities[index]
      if existing.IsValid && existing.ProviderId == identity.ProviderId
        && existing.SourceId == identity.SourceId && existing.ContentVersion < contentVersion {
        ClearImageSlot(index, existing)
        identity.ActiveCount--
      }
      index++
    }
    if identity.ActiveCount == 0 { identity.LatestSlot = -1 }
  }

  private func ReclaimProvider(identity VulkanImageProviderIdentity) {
    if identity.ActiveCount == 0 { return }
    if identity.ActiveCount == 1 && identity.LatestSlot >= 0 {
      let slot = identity.LatestSlot
      let existing = imageIdentities[slot]
      if existing.IsValid && existing.ProviderId == identity.ProviderId
        && existing.SourceId == identity.SourceId {
        ClearImageSlot(slot, existing)
        identity.LatestSlot = -1
        identity.ActiveCount = 0
        return
      }
    }
    var index int32 = 0
    while index < nextImageSlot {
      let existing = imageIdentities[index]
      if existing.IsValid && existing.ProviderId == identity.ProviderId
        && existing.SourceId == identity.SourceId {
        ClearImageSlot(index, existing)
        identity.ActiveCount--
      }
      index++
    }
    identity.LatestSlot = -1
    identity.ActiveCount = 0
  }

  private func ClearImageSlot(slot int32, existing VulkanImageResourceIdentity) {
    let key = VulkanImageLookupKey(existing.ProviderId, existing.ContentVersion)
    if imageIndex.TryGetValue(key, out var mapped) && mapped == slot {
      imageIndex.Remove(key)
    }
    imageIdentities[slot] = VulkanImageResourceIdentity{}
    if freeImageCount == freeImageSlots.Length {
      let expanded = [Math.Min(freeImageSlots.Length * 2, MaxCapacity)]int32
      Array.Copy(freeImageSlots, expanded, freeImageSlots.Length)
      freeImageSlots = expanded
    }
    freeImageSlots[freeImageCount] = slot
    freeImageCount++
    liveCount--
  }

  private func AllocateImageSlot() int32 {
    if freeImageCount > 0 {
      freeImageCount--
      return freeImageSlots[freeImageCount]
    }
    if nextImageSlot >= imageIdentities.Length {
      if imageIdentities.Length == MaxCapacity {
        throw InvalidOperationException("Vulkan image identity capacity reached")
      }
      let expanded = [Math.Min(imageIdentities.Length * 2, MaxCapacity)]VulkanImageResourceIdentity
      Array.Copy(imageIdentities, expanded, imageIdentities.Length)
      imageIdentities = expanded
    }
    let slot = nextImageSlot
    nextImageSlot++
    return slot
  }

  private func AllocateProviderSlot() int32 {
    if freeProviderCount > 0 {
      freeProviderCount--
      return freeProviderSlots[freeProviderCount]
    }
    if nextProviderSlot >= providerRecords.Length {
      if providerRecords.Length == MaxCapacity {
        throw InvalidOperationException("Vulkan image provider identity capacity reached")
      }
      let expanded = [Math.Min(providerRecords.Length * 2, MaxCapacity)]VulkanImageProviderRecord
      Array.Copy(providerRecords, expanded, providerRecords.Length)
      providerRecords = expanded
    }
    let slot = nextProviderSlot
    nextProviderSlot++
    return slot
  }

  private func ReleaseProviderSlot(slot int32) {
    if freeProviderCount == freeProviderSlots.Length {
      let expanded = [Math.Min(freeProviderSlots.Length * 2, MaxCapacity)]int32
      Array.Copy(freeProviderSlots, expanded, freeProviderSlots.Length)
      freeProviderSlots = expanded
    }
    freeProviderSlots[freeProviderCount] = slot
    freeProviderCount++
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    Array.Clear(imageIdentities, 0, nextImageSlot)
    Array.Clear(providerRecords, 0, nextProviderSlot)
    decodedIdentities.Clear()
    runtimeProviderIdentities.Clear()
    sessionIdentities.Clear()
    customRecordIndices.Clear()
    imageIndex.Clear()
    freeImageCount = 0
    nextImageSlot = 0
    freeProviderCount = 0
    nextProviderSlot = 0
    liveCount = 0
    providerRecordCount = 0
  }

  private func TryFindProviderIdentity(provider ImageSourceProvider) VulkanImageProviderIdentity? {
    if let source = provider as ImageSource? {
      if source.DecodedRuntimeId != 0uL
        && decodedIdentities.TryGetValue(source.DecodedRuntimeId, out var existing) {
        return existing
      }
    } else if let asyncSource = provider as AsyncImageSource? {
      if runtimeProviderIdentities.TryGetValue(asyncSource.RuntimeProviderId, out var existing) {
        return existing
      }
      return nil
    } else if let dynamicSource = provider as DynamicImageSource? {
      if runtimeProviderIdentities.TryGetValue(dynamicSource.RuntimeProviderId, out var existing) {
        return existing
      }
      return nil
    }
    for i in 0 ... customRecordIndices.Count {
      let record = providerRecords[customRecordIndices[i]]
      if Object.ReferenceEquals(record.Reference?.Target, provider) {
        return record.Identity
      }
    }
    return nil
  }

  private func ProviderIdentity(provider ImageSourceProvider,
    decoded DecodedImage?) VulkanImageProviderIdentity {
    if let source = provider as ImageSource? {
      let key = source.DecodedRuntimeId
      if key != 0uL {
        if decodedIdentities.TryGetValue(key, out var existing) { return existing }
        let target = decoded ?? source.PeekImage()
        let created = RegisterProviderRecord(VulkanProviderRecordKind.Decoded, key, target)
        decodedIdentities[key] = created
        if let active = target {
          if !active.BindRenderer() { releaseDeferred = true }
        } else {
          releaseDeferred = true
        }
        return created
      }
    } else if let asyncSource = provider as AsyncImageSource? {
      let key = asyncSource.RuntimeProviderId
      if runtimeProviderIdentities.TryGetValue(key, out var existing) { return existing }
      let created = RegisterProviderRecord(VulkanProviderRecordKind.RuntimeProvider, key, provider)
      runtimeProviderIdentities[key] = created
      return created
    } else if let dynamicSource = provider as DynamicImageSource? {
      let key = dynamicSource.RuntimeProviderId
      if runtimeProviderIdentities.TryGetValue(key, out var existing) { return existing }
      let created = RegisterProviderRecord(VulkanProviderRecordKind.RuntimeProvider, key, provider)
      runtimeProviderIdentities[key] = created
      return created
    }
    for i in 0 ... customRecordIndices.Count {
      let record = providerRecords[customRecordIndices[i]]
      if Object.ReferenceEquals(record.Reference?.Target, provider) {
        return record.Identity!!
      }
    }
    let slot = AllocateProviderSlot()
    let created = VulkanImageProviderIdentity(NextProviderId(), NextSourceId())
    providerRecords[slot] = VulkanImageProviderRecord{
      Kind: VulkanProviderRecordKind.Custom,
      Reference: WeakReference(provider),
      Identity: created,
    }
    customRecordIndices.Add(slot)
    providerRecordCount++
    releaseDeferred = true
    return created
  }

  private func SessionIdentity(session GpuSurfaceSession) VulkanImageProviderIdentity {
    let key = session.SessionId
    if sessionIdentities.TryGetValue(key, out var existing) { return existing }
    let created = RegisterProviderRecord(VulkanProviderRecordKind.Session, key, session)
    sessionIdentities[key] = created
    return created
  }

  private func RegisterProviderRecord(kind VulkanProviderRecordKind, key uint64,
    target object?) VulkanImageProviderIdentity {
    releaseDeferred = true
    let slot = AllocateProviderSlot()
    let created = VulkanImageProviderIdentity(NextProviderId(), NextSourceId())
    providerRecords[slot] = VulkanImageProviderRecord{
      Kind: kind,
      Key: key,
      Reference: if let obj = target { WeakReference(obj) } else { nil },
      Identity: created,
    }
    providerRecordCount++
    return created
  }

  internal func AcquireColorAtlasPageId(
    out providerId uint64,
    out sourceId uint64,
    version uint64 = 1uL) ResourceId {
    EnsureOpen()
    if version == 0uL { throw ArgumentOutOfRangeException("version") }
    providerId = NextProviderId()
    sourceId = NextSourceId()
    let logicalId = NextLogicalId()
    return ResourceId{
      Kind: SceneResourceKind.Image,
      LogicalId: logicalId,
      Version: version,
    }
  }

  private func NextProviderId() uint64 {
    if nextProviderId == 0uL || nextProviderId == uint64.MaxValue {
      throw OverflowException("Vulkan provider identity overflow")
    }
    let value = nextProviderId
    nextProviderId++
    return value
  }

  private func NextSourceId() uint64 {
    if nextSourceId == 0uL || nextSourceId == uint64.MaxValue {
      throw OverflowException("Vulkan provider source identity overflow")
    }
    let value = nextSourceId
    nextSourceId++
    return value
  }

  private func NextLogicalId() uint64 {
    if nextLogicalId == 0uL || nextLogicalId == uint64.MaxValue {
      throw OverflowException("Vulkan image logical identity overflow")
    }
    let value = nextLogicalId
    nextLogicalId++
    return value
  }

  private func EnsureOpen() {
    if disposed {
      throw ObjectDisposedException("VulkanImageIdentityRegistry")
    }
  }
}
