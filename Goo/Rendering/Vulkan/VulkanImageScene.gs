package Goo

import System

internal data struct VulkanContentFitResult {
  internal var Bounds ConservativeBounds
  internal var SourceX float32
  internal var SourceY float32
  internal var SourceWidth float32
  internal var SourceHeight float32
}

internal data struct VulkanPendingImageUpload {
  var ImageId ResourceId
  var Decoded DecodedImage?
  var ByteCount VkDeviceSize
}

internal unsafe sealed class VulkanImageScene : IDisposable, ImageScene {
  private const ImageFormat VkFormat = VkConstants.VK_FORMAT_R8G8B8A8_UNORM
  private const CurrentReferenceCapacity int32 = 256

  private let identities VulkanImageIdentityRegistry
  private let imageResources VulkanImageResources
  private let generation uint64
  private let currentReferences VulkanCurrentResourceSet
  private var pendingUploads []VulkanPendingImageUpload = [16]VulkanPendingImageUpload
  private var pendingUploadCount int32
  private var cachedProvider ImageSourceProvider? = nil
  private var cachedVersion uint64
  private var cachedLookup VulkanImageResourceLookup
  private var cachedLookupState int32
  private var referencesCommitted bool
  private var redrawRequired bool
  private var pendingImages bool
  private var disposed bool

  public prop RedrawRequired bool{
    get {
      CommitCurrentReferences()
      return redrawRequired || imageResources.DemotionPending
    }
  }

  internal prop PendingImages bool { get -> pendingImages }

  internal init(
    nativeIdentities VulkanImageIdentityRegistry,
    nativeImageResources VulkanImageResources,
    nativeGeneration uint64) {
      if nativeIdentities == nil {
        throw ArgumentNullException("nativeIdentities")
      }
      if nativeImageResources == nil {
        throw ArgumentNullException("nativeImageResources")
      }
      if nativeGeneration == 0uL || nativeImageResources.Generation != nativeGeneration {
        throw ArgumentOutOfRangeException("nativeGeneration")
      }
      identities = nativeIdentities
      imageResources = nativeImageResources
      generation = nativeGeneration
      currentReferences = VulkanCurrentResourceSet(
        CurrentReferenceCapacity, 0)
    }

  public func BeginCompile() {
    if disposed {
      return
    }
    ReleaseUncommittedReferences()
    currentReferences.Begin()
    ClearPendingUploads()
    imageResources.BeginCompile()
    cachedProvider = nil
    cachedVersion = 0uL
    cachedLookup = VulkanImageResourceLookup{}
    cachedLookupState = 0
    referencesCommitted = false
    redrawRequired = false
    pendingImages = false
  }

  public func IsBindingSettled(source ImageSourceBinding?) bool {
    if disposed { return true }
    guard let binding = source else { return true }
    guard let token = binding.CurrentToken() else { return true }
    if token.Version == 0uL { return true }
    let lease = token.Lease
    if !lease.IsComplete { return false }
    if lease.IsFailed { return true }
    let id = identities.FindImage(token.Source, token.Version)
    if !id.IsValid { return false }
    return imageResources.Lookup(id, identities.LinearSamplerId,
      VulkanImageSamplerMode.Linear, generation).Renderable
  }

  public func IsGpuSurfaceSettled(surface GpuSurfaceBinding?) bool {
    if disposed { return true }
    guard let binding = surface else { return true }
    guard let frame = binding.Frame else { return true }
    if frame.Terminal || frame.Session.IsClosed
      || frame.Texture.Native.Runtime.Runtime.Generation != generation {
      return true
    }
    if !frame.Ready { return false }
    let id = identities.FindGpuSurface(frame.Session, frame.FrameVersion)
    if !id.IsValid { return false }
    return imageResources.Lookup(id, identities.LinearSamplerId,
      VulkanImageSamplerMode.Linear, generation).Renderable
  }

  private const FnvHashOffset uint64 = 14695981039346656037uL
  private const FnvHashPrime uint64 = 1099511628211uL

  public func GpuSurfaceStateKey(surface GpuSurfaceBinding?) uint64 {
    if disposed { return 0uL }
    guard let binding = surface, let frame = binding.Frame else { return 0uL }
    var key = FnvHashOffset
    key = (key ^ frame.FrameVersion) * FnvHashPrime
    key = (key ^ (frame.Ready ? 1uL : 0uL)) * FnvHashPrime
    key = (key ^ (frame.Terminal ? 1uL : 0uL)) * FnvHashPrime
    key = (key ^ (frame.Session.IsClosed ? 1uL : 0uL)) * FnvHashPrime
    key = (key ^ frame.Texture.Native.Runtime.Runtime.Generation) * FnvHashPrime
    let id = identities.FindGpuSurface(frame.Session, frame.FrameVersion)
    key = (key ^ id.LogicalId) * FnvHashPrime
    key = (key ^ id.Version) * FnvHashPrime
    if id.IsValid {
      let renderable = imageResources.Lookup(id, identities.LinearSamplerId,
        VulkanImageSamplerMode.Linear, generation).Renderable
      key = (key ^ (renderable ? 1uL : 0uL)) * FnvHashPrime
    }
    return key
  }

  public func BindingStateKey(source ImageSourceBinding?) uint64 {
    if disposed { return 0uL }
    guard let binding = source else { return 0uL }
    var key = FnvHashOffset
    key = (key ^ uint64(BitConverter.DoubleToInt64Bits(binding.PixelsPerUnit))) * FnvHashPrime
    key = (key ^ TokenStateKey(binding.CurrentToken())) * FnvHashPrime
    key = (key ^ TokenStateKey(binding.RetainedFallback)) * FnvHashPrime
    key = (key ^ (binding.Fallback?.Version ?? 0uL)) * FnvHashPrime
    return key
  }

  private func TokenStateKey(token ImageSourceBindingToken?) uint64 {
    guard let current = token else { return 0uL }
    var key = FnvHashOffset
    key = (key ^ current.Version) * FnvHashPrime
    let lease = current.Lease
    let complete = lease.IsComplete
    let failed = lease.IsFailed
    key = (key ^ (complete ? 1uL : 0uL)) * FnvHashPrime
    key = (key ^ (failed ? 1uL : 0uL)) * FnvHashPrime
    if complete && !failed {
      let id = identities.FindImage(current.Source, current.Version)
      key = (key ^ id.LogicalId) * FnvHashPrime
      key = (key ^ id.Version) * FnvHashPrime
      if id.IsValid {
        let renderable = imageResources.Lookup(id, identities.LinearSamplerId,
          VulkanImageSamplerMode.Linear, generation).Renderable
        key = (key ^ (renderable ? 1uL : 0uL)) * FnvHashPrime
      }
    }
    return key
  }

  public func TryRetain(value CachedImageRefRecord) bool {
    if disposed { return false }
    let lookup = imageResources.Lookup(value.ImageId, value.SamplerId,
      VulkanImageSamplerMode.Linear, generation)
    if !lookup.Renderable || lookup.Id.LogicalId != value.ImageId.LogicalId
      || lookup.Id.Version != value.ImageId.Version { return false }
    EnsurePendingReferenceCapacity(value.ImageId)
    AddPendingReference(value.ImageId)
    return true
  }

  public func Emit(
    frame SceneFrame,
    bounds ConservativeBounds,
    source ImageSourceBinding?,
    fit ContentFit,
    opacity float32,
    transformIndex int32) {
      if disposed || opacity <= 0.0F || bounds.IsEmpty {
        return
      }
      guard let binding = source else {
        return
      }
      let token = binding.CurrentToken()
      if EmitCurrent(frame, bounds, token, fit, opacity, transformIndex, binding.PixelsPerUnit)
        || (token?.Lease.IsFailed ?? true) {
          binding.Fallback = nil
          return
        }
      if let retained = binding.RetainedFallback {
        EmitCurrent(frame, bounds, retained, fit, opacity, transformIndex, retained.Binding.PixelsPerUnit)
        return
      }
      guard let prior = binding.Fallback else {
        return
      }
      let lookup = imageResources.Lookup(
        identities.FindImage(prior.Source, prior.Version),
        identities.LinearSamplerId,
        VulkanImageSamplerMode.Linear,
        generation)
      if lookup.Renderable {
        EmitLookup(frame, bounds, lookup, fit, opacity, transformIndex, prior.Binding.PixelsPerUnit)
      }
    }

  private func EmitCurrent(
    frame SceneFrame,
    bounds ConservativeBounds,
    token ImageSourceBindingToken?,
    fit ContentFit,
    opacity float32,
    transformIndex int32, pixelsPerUnit float64) bool{
      guard let binding = token else {
        return false
      }
      if binding.Version == 0uL {
        return false
      }
      let lease = binding.Lease
      if !lease.IsComplete {
        pendingImages = true
        return false
      }
      if lease.IsFailed {
        return false
      }
      guard let decoded = lease.Result() else {
        return false
      }
      if !decoded.IsValid || decoded.Width <= 0 || decoded.Height <= 0 {
        return false
      }
      guard let pixels = decoded.Pixels() else {
        return false
      }
      if pixels.Length == 0 {
        return false
      }
      let width = uint32(decoded.Width)
      let height = uint32(decoded.Height)
      let byteCount = uint64(width) * uint64(height) * 4uL
      if byteCount == 0uL || byteCount != uint64(pixels.Length) {
        return false
      }
      if cachedLookupState != 0 && cachedVersion == binding.Version
        && Object.ReferenceEquals(cachedProvider, binding.Source) {
          return if cachedLookupState == 1 { false }
            else { EmitLookup(frame, bounds, cachedLookup, fit, opacity, transformIndex, pixelsPerUnit) }
        }
      let identity = identities.ResolveImage(binding.Source, binding.Version,
        generation, ImageFormat, decoded)
      let source = VulkanResourceSource{
        ProviderId: identity.ProviderId,
        SourceId: identity.SourceId,
        Version: binding.Version,
        Bytes: VkDeviceSize(byteCount),
      }
      let lookup = imageResources.RegisterImage(
        identity.ImageId,
        width,
        height,
        source,
        true,
        identities.LinearSamplerId,
        VulkanImageSamplerMode.Linear)
      if !lookup.Renderable {
        pendingImages = true
        if lookup.Found {
          AddPendingUpload(identity.ImageId, decoded, VkDeviceSize(byteCount))
          redrawRequired = true
        }
        let prior = imageResources.PriorRenderableSourceVersion(source,
          identities.LinearSamplerId, VulkanImageSamplerMode.Linear)
        if prior.Renderable {
          Cache(binding.Source, binding.Version, prior, 2)
          return EmitLookup(frame, bounds, prior, fit, opacity, transformIndex, pixelsPerUnit)
        }
        Cache(binding.Source, binding.Version, VulkanImageResourceLookup{}, 1)
        return false
      }
      Cache(binding.Source, binding.Version, lookup, 2)
      let emitted = EmitLookup(frame, bounds, lookup, fit, opacity, transformIndex, pixelsPerUnit)
      if emitted {
        imageResources.PromoteSourceVersion(source)
      }
      return emitted
    }

  public func EmitGpuSurface(
    frame SceneFrame,
    bounds ConservativeBounds,
    surface GpuSurfaceBinding?,
    fit ContentFit,
    opacity float32,
    transformIndex int32) {
      if disposed || opacity <= 0.0F || bounds.IsEmpty { return }
      guard let binding = surface, let external = binding.Frame else { return }
      if external.Terminal || external.Session.IsClosed
        || external.Texture.Native.Runtime.Runtime.Generation != generation { return }
      if !external.Ready {
        pendingImages = true
        return
      }
      let identity = identities.ResolveGpuSurface(external.Session, external.FrameVersion,
        generation, external.Texture.Native.Format)
      let source = VulkanResourceSource{
        ProviderId: identity.ProviderId,
        SourceId: identity.SourceId,
        Version: external.FrameVersion,
        Bytes: uint64(external.Texture.Width) * uint64(external.Texture.Height) * 4uL,
      }
      let lookup = imageResources.RegisterExternal(identity.ImageId, source, identities.LinearSamplerId, external)
      if !lookup.Renderable {
        pendingImages = true
        return
      }
      if EmitLookup(frame, bounds, lookup, fit, opacity, transformIndex, binding.PixelsPerUnit,
        if binding.Nearest { 0u } else { 1u }) {
        imageResources.PromoteSourceVersion(source)
      }
    }

  private func Cache(provider ImageSourceProvider, version uint64,
    lookup VulkanImageResourceLookup, state int32) {
      cachedProvider = provider
      cachedVersion = version
      cachedLookup = lookup
      cachedLookupState = state
    }

  private func EmitLookup(frame SceneFrame, bounds ConservativeBounds,
    lookup VulkanImageResourceLookup, fit ContentFit, opacity float32,
    transformIndex int32, pixelsPerUnit float64, sampling uint32 = 1u) bool{
      EnsurePendingReferenceCapacity(lookup.Id)
      AddPendingReference(lookup.Id)
      let fitResult = Fit(bounds, lookup.Width, lookup.Height, fit, pixelsPerUnit)
      if fitResult.Bounds.IsEmpty {
        return true
      }
      frame.AddCachedImage(CachedImageRefRecord{
        Bounds: fitResult.Bounds,
        ImageId: lookup.Id,
        SamplerId: lookup.SamplerId,
        SourceX: fitResult.SourceX,
        SourceY: fitResult.SourceY,
        SourceWidth: fitResult.SourceWidth,
        SourceHeight: fitResult.SourceHeight,
        Opacity: opacity,
        Sampling: sampling,
        TransformIndex: transformIndex,
      })
      return true
    }

  public func Dispose() {
    if disposed {
      return
    }
    disposed = true
    ClearPendingUploads()
    ReleaseUncommittedReferences()
    var index int32 = 0
    while index < currentReferences.CurrentCount {
      imageResources.ReleaseCurrentReference(currentReferences.CurrentAt(index), generation)
      index++
    }
    currentReferences.Reset()
    referencesCommitted = true
  }

  internal func ResetReferences() {
    if disposed {
      return
    }
    ClearPendingUploads()
    ReleaseUncommittedReferences()
    var index int32 = 0
    while index < currentReferences.CurrentCount {
      imageResources.ReleaseCurrentReference(currentReferences.CurrentAt(index), generation)
      index++
    }
    currentReferences.Reset()
    referencesCommitted = false
  }

  private func EnsurePendingReferenceCapacity(id ResourceId) {
    currentReferences.EnsureCanAdd(id)
  }

  internal func StageUploads(batch VulkanUploadBatch) {
    if disposed || pendingUploadCount == 0 {
      return
    }
    var index int32 = 0
    while index < pendingUploadCount {
      let item = pendingUploads[index]
      if let decoded = item.Decoded {
        if decoded.IsValid {
          if let pixels = decoded.Pixels() {
            if uint64(pixels.Length) == item.ByteCount {
              fixed sourcePixels * uint8 = pixels {
                let _ = batch.Stage(item.ImageId, sourcePixels, item.ByteCount, generation, decoded)
              }
            }
          }
        }
      }
      index++
    }
  }

  private func AddPendingUpload(id ResourceId, decoded DecodedImage, byteCount VkDeviceSize) {
    var index int32 = 0
    while index < pendingUploadCount {
      let existing = pendingUploads[index].ImageId
      if existing.Kind == id.Kind && existing.LogicalId == id.LogicalId && existing.Version == id.Version {
        return
      }
      index++
    }
    if pendingUploadCount == pendingUploads.Length {
      let expanded = [pendingUploads.Length * 2]VulkanPendingImageUpload
      Array.Copy(pendingUploads, expanded, pendingUploads.Length)
      pendingUploads = expanded
    }
    pendingUploads[pendingUploadCount] = VulkanPendingImageUpload{
      ImageId: id,
      Decoded: decoded,
      ByteCount: byteCount,
    }
    pendingUploadCount++
  }

  private func ClearPendingUploads() {
    var index int32 = 0
    while index < pendingUploadCount {
      pendingUploads[index] = VulkanPendingImageUpload{}
      index++
    }
    pendingUploadCount = 0
  }

  private func AddPendingReference(id ResourceId) {
    if currentReferences.Add(id) && !currentReferences.CurrentContains(id)
      && !imageResources.AddCurrentReference(id, generation) {
        throw InvalidOperationException("Vulkan image current reference is not registered")
      }
  }

  private func ReleaseUncommittedReferences() {
    if referencesCommitted {
      return
    }
    var index int32 = 0
    while index < currentReferences.PendingCount {
      let id = currentReferences.PendingAt(index)
      if !currentReferences.CurrentContains(id) {
        imageResources.ReleaseCurrentReference(id, generation)
      }
      index++
    }
  }

  private func CommitCurrentReferences() {
    if disposed || referencesCommitted {
      return
    }
    var index int32 = 0
    while index < currentReferences.CurrentCount {
      let id = currentReferences.CurrentAt(index)
      if !currentReferences.PendingContains(id) {
        imageResources.ReleaseCurrentReference(id, generation)
      }
      index++
    }
    currentReferences.Commit()
    referencesCommitted = true
    if identities.ReleaseDisposedProviders(imageResources) {
      redrawRequired = true
    }
  }

  private func Fit(
    destination ConservativeBounds,
    width uint32,
    height uint32,
    fit ContentFit, pixelsPerUnit float64) VulkanContentFitResult{
      let imageWidth = float32(float64(width) / pixelsPerUnit)
      let imageHeight = float32(float64(height) / pixelsPerUnit)
      var result = VulkanContentFitResult{
        Bounds: destination,
        SourceX: 0.0F,
        SourceY: 0.0F,
        SourceWidth: 1.0F,
        SourceHeight: 1.0F,
      }
      switch fit {
        case ContentFit.Fill {
          return result
        }
        case ContentFit.None {
          let fittedWidth = imageWidth < destination.Width ? imageWidth : destination.Width
          let fittedHeight = imageHeight < destination.Height ? imageHeight : destination.Height
          result.Bounds = ConservativeBounds{
            X: destination.X,
            Y: destination.Y,
            Width: fittedWidth,
            Height: fittedHeight,
          }
          result.SourceWidth = fittedWidth / imageWidth
          result.SourceHeight = fittedHeight / imageHeight
          return result
        }
        case ContentFit.Contain {
          let widthScale = destination.Width / imageWidth
          let heightScale = destination.Height / imageHeight
          let scale = widthScale < heightScale ? widthScale : heightScale
          let fittedWidth = imageWidth * scale
          let fittedHeight = imageHeight * scale
          result.Bounds = ConservativeBounds{
            X: destination.X + (destination.Width - fittedWidth) * 0.5F,
            Y: destination.Y + (destination.Height - fittedHeight) * 0.5F,
            Width: fittedWidth,
            Height: fittedHeight,
          }
          return result
        }
        case ContentFit.Cover {
          let widthScale = destination.Width / imageWidth
          let heightScale = destination.Height / imageHeight
          let scale = widthScale > heightScale ? widthScale : heightScale
          let scaledWidth = imageWidth * scale
          let scaledHeight = imageHeight * scale
          let sourceWidth = destination.Width / scaledWidth
          let sourceHeight = destination.Height / scaledHeight
          result.SourceWidth = sourceWidth < 1.0F ? sourceWidth : 1.0F
          result.SourceHeight = sourceHeight < 1.0F ? sourceHeight : 1.0F
          result.SourceX = (1.0F - result.SourceWidth) * 0.5F
          result.SourceY = (1.0F - result.SourceHeight) * 0.5F
          return result
        }
        default {
          return result
        }
      }
    }
}
