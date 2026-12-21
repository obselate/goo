package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Numerics
import System.Threading

internal unsafe partial class VulkanImageResources : IDisposable {
  private func RecordRefused(ref size VkDeviceSize, ref gen uint64, bytes VkDeviceSize, heap uint32) {
    let relGen = allocator.ReleaseGeneration(heap)
    size = gen == relGen && size > 0uL ? Math.Min(size, bytes) : bytes
    gen = relGen
  }

  private func NoteGenFence(fence uint64) { if fence > genLastUseFence { genLastUseFence = fence } }

  private func ResolveEntry(id ResourceId, expGen uint64) int32 {
    EnsureOpen()
    ValidateGeneration(expGen)
    return FindExactIndex(id)
  }

  private func RequireEntry(id ResourceId, expGen uint64) int32 {
    let idx = ResolveEntry(id, expGen)
    if idx < 0 { throw InvalidOperationException("Vulkan image is not registered") }
    return idx
  }

  internal func RegisterImage(id ResourceId, width uint32, height uint32, source VulkanResourceSource,
    cacheable bool, samplerId ResourceId, samplerMode VulkanImageSamplerMode) VulkanImageResourceLookup {
    EnsureOpen()
    ValidateImageId(id)
    ValidateSamplerId(samplerId)
    let bytes = ImageBytes(width, height)
    if bytes > VkDeviceSize(Int32.MaxValue) { throw ArgumentOutOfRangeException("width") }
    if !source.IsValid || source.Bytes != bytes || source.Version != id.Version {
      throw ArgumentException("Vulkan image source does not match image extent", "source")
    }
    if HasNewerSourceVersion(source) { return VulkanImageResourceLookup{} }
    RetireOlderVersions(source, true)
    let exIdx = FindExactIndex(id)
    if exIdx >= 0 {
      var ex = entries[exIdx]
      if ex.State == ImgState.Resident || ex.State == ImgState.UploadPending {
        if ex.PendingRetire { throw InvalidOperationException("Vulkan image is pending retirement") }
        if ex.Id.Version == id.Version {
          EnsureExactMetadata(ex, id, width, height, source, cacheable, samplerId)
          ex.SamplerMode = samplerMode
          ex.LastTouch = TouchValue()
          entries[exIdx] = ex
          return Lookup(exIdx, samplerId, samplerMode)
        }
      }
      if ex.State == ImgState.Retiring {
        throw InvalidOperationException("Vulkan image version is retiring")
      }
    }
    let heap = allocator.DeviceLocalHeap
    let credited = demotedChainBytes >= bytes
    if !credited && refusedBytes > 0uL && bytes >= refusedBytes
      && allocator.ReleaseGeneration(heap) == refusedRelGen {
      DemoteChains(bytes)
      return VulkanImageResourceLookup{}
    }
    let idx = exIdx >= 0 ? exIdx : EnsureEmptyIndex()
    let mips = uint32(BitOperations.Log2(Math.Max(width, height))) + 1u
    let chainBytes = ResidentImageBytes(width, height, mips)
    var refused = false
    if !credited { allocator.BeginCacheGrowth() }
    try {
      if !credited && mips > 1u && refusedDemand == 0uL && priorRefusedDemand == 0uL
        && (refusedChainBytes == 0uL || chainBytes < refusedChainBytes
          || allocator.ReleaseGeneration(heap) != refusedChainRelGen) {
        try {
          CreateImage(idx, id, width, height, bytes, source, cacheable, samplerId, samplerMode, mips)
          demotedChainBytes = 0uL
          return Lookup(idx, samplerId, samplerMode)
        } catch (_ VulkanMemoryPressureException) {
          RecordRefused(ref refusedChainBytes, ref refusedChainRelGen, chainBytes, heap)
        }
      }
      CreateImage(idx, id, width, height, bytes, source, cacheable, samplerId, samplerMode, 1u)
      if credited { demotedChainBytes -= bytes }
    } catch (_ VulkanMemoryPressureException) {
      RecordRefused(ref refusedBytes, ref refusedRelGen, bytes, heap)
      if let d = diagnostics {
        d.AddCounter(VulkanCounterId.ImagePressureFailureCount)
        d.Record(0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL,
          VulkanDiagnosticEventIds.ImagePressure, VulkanDiagnosticCategories.Resource,
          1uL, 0, uint64(bytes), uint64(allocator.Headroom(heap)))
      }
      refused = true
    } finally { if !credited { allocator.EndCacheGrowth() } }
    if refused {
      DemoteChains(bytes)
      return VulkanImageResourceLookup{}
    }
    return Lookup(idx, samplerId, samplerMode)
  }

  internal func EnsureOpenForBatch() -> EnsureOpen()
  internal func ValidateBatchGeneration(expectedGeneration uint64) -> ValidateGeneration(expectedGeneration)

  private func ProfileUpload(e ImgEntry, name string, bytes uint64,
    w int32 = 0, h int32 = 0, dec DecodedImage? = nil, sub uint64 = 0uL) {
    guard let rec = FrameRecorder.Current, let alloc = e.Allocation else { return }
    let tid = rec.ManagedResource(alloc, out var first)
    if first {
      allocator.ProfileAllocation(rec, alloc, FrameTraceKind.ResourceBaseline,
        VulkanDiagnosticEventIds.ResourceCreate)
    }
    rec.Resource(FrameResourceKind.Image, tid, VulkanDiagnosticEventIds.ResourceUpload, name,
      bytes: bytes, width: w, height: h, device: uint64(device),
      deviceGeneration: sub != 0uL ? generation : 0uL, submission: sub, parent: dec?.Profile(rec, true) ?? 0uL)
  }

  internal func TryStageChunk(id ResourceId, premultipliedSourceBytes * uint8, byteCount VkDeviceSize,
    expectedGeneration uint64, decoded DecodedImage?, out item VulkanUploadBatchItem) bool {
    EnsureOpen()
    ValidateGeneration(expectedGeneration)
    ValidateImageId(id)
    item = VulkanUploadBatchItem{}
    if premultipliedSourceBytes == nil { throw ArgumentNullException("premultipliedSourceBytes") }
    let idx = FindExactIndex(id)
    if idx < 0 { throw InvalidOperationException("Vulkan image is not registered") }
    var e = entries[idx]
    if e.PendingRetire { throw InvalidOperationException("Vulkan image is pending retirement") }
    if e.State == ImgState.Retiring { throw InvalidOperationException("Vulkan image is retiring") }
    if e.State == ImgState.Empty || e.Image == VkImage.Null {
      throw InvalidOperationException("Vulkan image is not resident")
    }
    if byteCount != e.Bytes || byteCount > VkDeviceSize(Int32.MaxValue) || (byteCount % 4uL) != 0uL {
      throw ArgumentOutOfRangeException("byteCount")
    }
    if e.UploadedVersion == id.Version || e.Upload.Succeeded { return false }
    if e.UploadCompletedRows > e.Height {
      throw InvalidOperationException("Vulkan image upload progress is invalid")
    }
    if e.UploadCompletedRows == e.Height { return false }
    let rowBytes = VkDeviceSize(e.Width) * 4uL
    if rowBytes == 0uL || rowBytes > stagingMaxBytes || rowBytes > VkDeviceSize(Int32.MaxValue) {
      throw InvalidOperationException("Vulkan image row exceeds staging capacity")
    }
    let remRows = e.Height - e.UploadCompletedRows
    EnsureStaging(VkDeviceSize(remRows) * rowBytes)
    var rows = rowBytes > stagingCapBytes ? 0u
      : Math.Min(remRows, uint32(uploadRing.Stats.FreeBytes / rowBytes))
    var res = VulkanUploadReservation{}
    while rows != 0u {
      res = uploadRing.Reserve(id, id.Version, VkDeviceSize(rows) * rowBytes, 4uL)
      if res.Succeeded { break }
      rows /= 2u
    }
    if !res.Succeeded || rows == 0u {
      diagnostics?.AddCounter(VulkanCounterId.ImageUploadDeferredCount)
      return false
    }
    let chunkBytes = VkDeviceSize(rows) * rowBytes
    let srcPtr = *uint8(nint(premultipliedSourceBytes) + nint(VkDeviceSize(e.UploadCompletedRows) * rowBytes))
    let dstPtr = *uint8(nint(stagingAllocation!!.mapped) + nint(res.Offset))
    Buffer.MemoryCopy(srcPtr, dstPtr, int64(chunkBytes), int64(chunkBytes))
    e.State = ImgState.UploadPending
    e.UploadRowOffset = e.UploadCompletedRows
    e.UploadRowCount = rows
    e.Upload = res
    e.UploadRecorded = false
    e.UploadSubmitted = false
    e.UploadCommandBuffer = VkCommandBuffer.Null
    e.UploadFence = 0uL
    e.PendingRetire = false
    ProfileUpload(e, "image.upload.prepare", uint64(chunkBytes), int32(e.Width), int32(rows), decoded)
    entries[idx] = e
    diagnostics?.AddCounter(VulkanCounterId.ImageUploadChunkCount)
    item = VulkanUploadBatchItem{ ImageId: id, PhysicalIndex: idx, Reservation: res }
    return true
  }

  internal func RecordStagedUploadItem(commandBuffer VkCommandBuffer, item VulkanUploadBatchItem) int32 {
    let idx = item.PhysicalIndex
    if idx < 0 || idx >= entryLimit {
      throw InvalidOperationException("Vulkan image upload target is out of range")
    }
    var e = entries[idx]
    if e.State != ImgState.UploadPending || !e.Id.Equals(item.ImageId)
      || !e.Upload.Succeeded || e.Upload.Offset != item.Reservation.Offset
      || e.Upload.Size != item.Reservation.Size {
      throw InvalidOperationException("Vulkan image upload reservation is stale")
    }
    if e.UploadSubmitted { throw InvalidOperationException("Vulkan image upload has already been submitted") }
    if e.UploadRecorded || e.UploadCommandBuffer != VkCommandBuffer.Null {
      throw InvalidOperationException("Vulkan image upload must be aborted before recording again")
    }
    let barriers = RecordUpload(commandBuffer, e)
    e.UploadCommandBuffer = commandBuffer
    e.UploadRecorded = true
    entries[idx] = e
    return barriers
  }

  private func RecordUpload(cmd VkCommandBuffer, e ImgEntry) int32 {
    if e.UploadRowCount == 0u || e.UploadRowOffset >= e.Height || e.UploadRowCount > e.Height - e.UploadRowOffset {
      throw InvalidOperationException("Vulkan image upload row range is invalid")
    }
    var barriers = 0
    if e.ImageLayout != LayoutXDst {
      Barrier(cmd, e.Image, VulkanTransitions.ColorSubresourceRange(levelCount: e.MipLevels),
        e.ImageLayout, LayoutXDst, true)
      barriers++
    }
    var copy = VkBufferImageCopy{
      bufferOffset: e.Upload.Offset,
      imageSubresource: VkImageSubresourceLayers{ aspectMask: ColorMask, layerCount: 1u },
      imageOffset: VkOffset3D{ y: int32(e.UploadRowOffset) },
      imageExtent: VkExtent3D{ width: e.Width, height: e.UploadRowCount, depth: 1u },
    }
    dispatch.vkCmdCopyBufferToImage(cmd, stagingBuffer, e.Image, LayoutXDst, 1u, &copy)
    if e.UploadRowOffset + e.UploadRowCount == e.Height {
      for lvl in 1 ... int32(e.MipLevels) {
        let mip = uint32(lvl)
        let sr = VulkanTransitions.ColorSubresourceRange(baseMipLevel: mip - 1u)
        Barrier(cmd, e.Image, sr, LayoutXDst, LayoutXSrc)
        var blit = VkImageBlit{
          srcSubresource: VkImageSubresourceLayers{ aspectMask: ColorMask, mipLevel: mip - 1u, layerCount: 1u },
          srcOffset1: VkOffset3D{
            x: int32(Math.Max(e.Width >> (lvl - 1), 1u)),
            y: int32(Math.Max(e.Height >> (lvl - 1), 1u)), z: 1,
          },
          dstSubresource: VkImageSubresourceLayers{ aspectMask: ColorMask, mipLevel: mip, layerCount: 1u },
          dstOffset1: VkOffset3D{
            x: int32(Math.Max(e.Width >> lvl, 1u)), y: int32(Math.Max(e.Height >> lvl, 1u)), z: 1,
          },
        }
        dispatch.vkCmdBlitImage(cmd, e.Image, LayoutXSrc, e.Image, LayoutXDst, 1u, &blit,
          VkConstants.VK_FILTER_LINEAR)
        Barrier(cmd, e.Image, sr, LayoutXSrc, LayoutRead)
        barriers += 2
      }
      Barrier(cmd, e.Image, VulkanTransitions.ColorSubresourceRange(baseMipLevel: e.MipLevels - 1u),
        LayoutXDst, LayoutRead)
      barriers++
    }
    return barriers
  }

  internal func FlushBatchItems(items []VulkanUploadBatchItem, count int32) VkResult {
    EnsureOpen()
    guard let alloc = stagingAllocation else { return VkConstants.VK_SUCCESS }
    for i in 0 ... count {
      let r = items[i].Reservation
      let res = allocator.FlushBeforeSubmit(alloc, r.Offset, r.Size)
      if res != VkConstants.VK_SUCCESS { return res }
    }
    return VkConstants.VK_SUCCESS
  }

  private func ValidateSubmitted(e ImgEntry, cmd VkCommandBuffer, fence uint64) {
    if e.UploadCommandBuffer != cmd || !e.UploadRecorded
      || e.UploadFence != fence || !uploadRing.IsSubmitted(e.Upload, fence) {
      throw InvalidOperationException("Vulkan image upload submission identity is invalid")
    }
  }

  internal func ValidateSubmittedBatchForCommandBuffer(commandBuffer VkCommandBuffer, fence uint64) int32 {
    if uploadRing.Stats.ActiveRanges == 0 { return 0 }
    var n = 0
    for i in 0 ... entryLimit {
      let e = entries[i]
      if e.State == ImgState.UploadPending && e.Upload.Succeeded
        && e.UploadSubmitted && e.UploadCommandBuffer == commandBuffer {
        ValidateSubmitted(e, commandBuffer, fence)
        n++
      }
    }
    return n
  }

  internal func ValidateBatchItemsForSubmit(items []VulkanUploadBatchItem, count int32,
    commandBuffer VkCommandBuffer, fence uint64) int32 {
    for i in 0 ... count {
      let item = items[i]
      let e = entries[item.PhysicalIndex]
      if e.State != ImgState.UploadPending || !e.Upload.Succeeded || !e.Id.Equals(item.ImageId) {
        throw InvalidOperationException("Vulkan image upload reservation is stale")
      }
      if e.UploadSubmitted { ValidateSubmitted(e, commandBuffer, fence) }
      else {
        if e.UploadCommandBuffer != commandBuffer {
          throw InvalidOperationException("Vulkan image upload belongs to another command buffer")
        }
        if !e.UploadRecorded { throw InvalidOperationException("Vulkan image upload is not recorded") }
        if e.UploadFence != 0uL {
          throw InvalidOperationException("Vulkan image upload fence is assigned before submit")
        }
        if !uploadRing.CanMarkSubmitted(e.Upload, fence) {
          throw InvalidOperationException("Vulkan image upload range is not submit-ready")
        }
      }
    }
    return count
  }

  internal func CommitBatchSubmitted(items []VulkanUploadBatchItem, count int32,
    demotionTargets []int32, demotionCount int32, commandBuffer VkCommandBuffer, fence uint64) int32 {
    SubmitDemotionsForBatch(demotionTargets, demotionCount, fence)
    var committed = 0
    for i in 0 ... count {
      let idx = items[i].PhysicalIndex
      var e = entries[idx]
      if e.State != ImgState.UploadPending || !e.Upload.Succeeded
        || e.UploadSubmitted || !e.UploadRecorded || e.UploadCommandBuffer != commandBuffer { continue }
      if !uploadRing.MarkSubmitted(e.Upload, fence) {
        throw InvalidOperationException("Vulkan upload reservation is stale")
      }
      e.UploadSubmitted = true
      e.UploadFence = fence
      ProfileUpload(e, "image.upload.submit", uint64(e.UploadRowCount) * uint64(e.Width) * 4uL, sub: fence)
      if e.PendingRetire {
        e.RetireFence = RetireFence(e, fence)
        NoteGenFence(e.RetireFence)
      }
      e.ImageLayout = e.UploadRowOffset + e.UploadRowCount == e.Height ? LayoutRead : LayoutXDst
      entries[idx] = e
      committed++
    }
    return committed
  }

  internal func AbortBatchItems(items []VulkanUploadBatchItem, count int32,
    demotionTargets []int32, demotionCount int32, commandBuffer VkCommandBuffer) int32 {
    EnsureOpen()
    SubmitDemotionsForBatch(demotionTargets, demotionCount, 0uL)
    var aborted = 0
    for i in 0 ... count {
      let item = items[i]
      let idx = item.PhysicalIndex
      if idx < 0 || idx >= entryLimit { continue }
      var e = entries[idx]
      if e.State == ImgState.UploadPending && e.Upload.Succeeded && !e.UploadSubmitted
        && e.Id.Equals(item.ImageId) && e.Upload.Offset == item.Reservation.Offset {
        if e.UploadCommandBuffer != VkCommandBuffer.Null && commandBuffer != VkCommandBuffer.Null
          && e.UploadCommandBuffer != commandBuffer {
          throw InvalidOperationException("Vulkan image upload belongs to another command buffer")
        }
        CancelUpload(ref e)
        e.State = ImgState.Resident
        let shouldRetire = e.PendingRetire || e.DropLogicalOnRetire
        e.PendingRetire = false
        entries[idx] = e
        if shouldRetire && !Retire(e.Id, generation, highestCompletedFence) {
          throw InvalidOperationException("Vulkan image retirement failed")
        }
        aborted++
      }
    }
    uploadRing.Collect(highestCompletedFence)
    return aborted
  }

  private func CancelUpload(ref e ImgEntry) {
    if !uploadRing.Cancel(e.Upload) {
      throw InvalidOperationException("Vulkan image upload reservation is stale")
    }
    ResetUploadAttempt(ref e)
  }

  private func ResetUploadAttempt(ref e ImgEntry) {
    e.Upload = VulkanUploadReservation{}
    e.UploadRowOffset = 0u
    e.UploadRowCount = 0u
    e.UploadRecorded = false
    e.UploadSubmitted = false
    e.UploadCommandBuffer = VkCommandBuffer.Null
    e.UploadFence = 0uL
  }

  internal func ReserveRecording(id ResourceId, expectedGeneration uint64) {
    let idx = RequireEntry(id, expectedGeneration)
    var e = entries[idx]
    if e.State != ImgState.Resident || !e.GpuPublished || (e.PendingRetire && curRefCounts[idx] == 0) {
      throw InvalidOperationException("Vulkan image is not available for recording")
    }
    if e.RecordingUseCount == Int32.MaxValue {
      throw InvalidOperationException("Vulkan image recording reservation capacity reached")
    }
    e.RecordingUseCount++
    e.LastTouch = TouchValue()
    entries[idx] = e
  }

  private func FinishRecordingUse(idx int32, ref e ImgEntry, id ResourceId, fence uint64) {
    let retire = e.PendingRetire && e.RecordingUseCount == 0 && curRefCounts[idx] == 0
    if retire { e.PendingRetire = false }
    e.LastTouch = TouchValue()
    entries[idx] = e
    if retire && !Retire(id, generation, fence) {
      throw InvalidOperationException("Vulkan image retirement failed")
    }
  }

  internal func ReleaseRecording(id ResourceId, expectedGeneration uint64) bool {
    let idx = ResolveEntry(id, expectedGeneration)
    if idx < 0 || entries[idx].RecordingUseCount == 0 { return false }
    var e = entries[idx]
    e.RecordingUseCount--
    if let f = e.External && !f.Acquired { f.AcquireCommand = VkCommandBuffer.Null }
    FinishRecordingUse(idx, ref e, id, highestCompletedFence)
    return true
  }

  internal func MarkUsed(id ResourceId, expectedGeneration uint64, fence uint64) {
    EnsureOpen()
    ValidateGeneration(expectedGeneration)
    if fence == 0uL { throw ArgumentOutOfRangeException("fence") }
    let idx = FindExactIndex(id)
    if idx < 0 || entries[idx].RecordingUseCount == 0 { return }
    if entries[idx].State != ImgState.Resident || !entries[idx].GpuPublished {
      throw InvalidOperationException("Vulkan image upload is not complete")
    }
    var e = entries[idx]
    if let f = e.External {
      f.Acquired = true
      if !f.Sampled {
        f.Sampled = true
        f.Session.MarkSampled()
      }
      f.LastUse = Math.Max(f.LastUse, fence)
    }
    e.LastUseFence = Math.Max(e.LastUseFence, fence)
    NoteGenFence(fence)
    if e.RecordingUseCount > 0 { e.RecordingUseCount-- }
    FinishRecordingUse(idx, ref e, id, fence)
  }

  internal func Retire(id ResourceId, expectedGeneration uint64, fence uint64) bool {
    let idx = ResolveEntry(id, expectedGeneration)
    if idx < 0 { return false }
    var e = entries[idx]
    let safeFence = RetireFence(e, fence)
    if e.RecordingUseCount != 0 || curRefCounts[idx] != 0
      || (e.State == ImgState.UploadPending && e.UploadSubmitted) {
      e.PendingRetire = true
      e.RetireFence = Math.Max(e.RetireFence, safeFence)
      entries[idx] = e
      NoteGenFence(e.RetireFence)
      return true
    }
    if e.PendingRetire { throw InvalidOperationException("Vulkan image is pending retirement") }
    if e.State == ImgState.Retiring {
      if safeFence > e.RetireFence {
        if e.GpuPublished { RetireDescs(e, safeFence) }
        e.RetireFence = safeFence
        entries[idx] = e
        NoteGenFence(safeFence)
      }
      return true
    }
    if e.Upload.Succeeded && e.UploadRecorded && !e.UploadSubmitted {
      throw InvalidOperationException("Vulkan image upload commands are recorded")
    }
    let cancelUp = e.Upload.Succeeded && !e.UploadSubmitted
    let logIdx = e.GpuPublished ? LogicalIndexForPhysical(idx, e) : -1
    if e.GpuPublished { RetireDescs(e, safeFence) }
    if cancelUp { CancelUpload(ref e) }
    e.RetireFence = safeFence
    e.State = ImgState.Retiring
    if !e.GpuPublished { if let alloc = e.Allocation { allocator.Retire(alloc) } }
    entries[idx] = e
    if logIdx >= 0 { RetireLogical(logIdx) }
    NoteGenFence(e.RetireFence)
    return true
  }

  internal func PromoteSourceVersion(source VulkanResourceSource) -> RetireOlderVersions(source, false)

  private func RetireOlderVersions(src VulkanResourceSource, unpublishedOnly bool) {
    var any = false
    for i in 0 ... entryLimit {
      let e = entries[i]
      if e.State == ImgState.Empty || (unpublishedOnly && e.GpuPublished)
        || e.ProviderId != src.ProviderId || e.SourceId != src.SourceId || e.Id.Version >= src.Version {
        continue
      }
      var m = e
      m.DropLogicalOnRetire = true
      if m.PendingRetire { entries[i] = m }
      else if e.State == ImgState.UploadPending && e.Upload.Succeeded && !e.UploadSubmitted {
        m.PendingRetire = true
        entries[i] = m
      } else {
        entries[i] = m
        if !Retire(e.Id, generation, highestCompletedFence) {
          throw InvalidOperationException("Vulkan image retirement failed")
        }
      }
      any = true
    }
    if any { Collect(highestCompletedFence) }
  }

  private func HasNewerSourceVersion(src VulkanResourceSource) bool {
    for i in 0 ... entryLimit {
      let e = entries[i]
      if e.State != ImgState.Empty && e.ProviderId == src.ProviderId
        && e.SourceId == src.SourceId && e.Id.Version > src.Version { return true }
    }
    return false
  }

  internal func ReserveExternalFrame() bool {
    if Interlocked.Increment(ref extFrameCount) <= GpuSurfaceSession.FrameCapacity { return true }
    Interlocked.Decrement(ref extFrameCount)
    return false
  }

  internal func ReleaseExternalFrame() { Interlocked.Decrement(ref extFrameCount) }

  private func RegisterPrebuilt(id ResourceId, src VulkanResourceSource, smpId ResourceId, w uint32, h uint32,
    bytes VkDeviceSize, img VkImage, view VkImageView, atlasOwned bool,
    frame GpuSurfaceFrameLease?) VulkanImageResourceLookup {
    let ex = FindExactIndex(id)
    if ex >= 0 {
      if !entries[ex].GpuPublished { entries[ex] = PublishCompleted(ex, entries[ex]) }
      return Lookup(ex, smpId, VulkanImageSamplerMode.Linear)
    }
    let idx = EnsureEmptyIndex()
    let logIdx = PrepLogical(id, src)
    frame?.Retain()
    let e = ImgEntry{
      Id: id, ProviderId: src.ProviderId, SourceId: src.SourceId, Width: w, Height: h, Bytes: bytes,
      ResidentBytes: bytes, SamplerId: smpId, SamplerMode: VulkanImageSamplerMode.Linear,
      State: ImgState.Resident, AtlasOwned: atlasOwned, Image: img, ImageView: view,
      External: frame, ImageLayout: LayoutRead, LastTouch: TouchValue(),
    }
    AttachEntry(idx, logIdx, e, src, false)
    if frame != nil { (extSlots ??= List[int32](GpuSurfaceSession.FrameCapacity)).Add(idx) }
    entries[idx] = PublishCompleted(idx, e)
    return Lookup(idx, smpId, VulkanImageSamplerMode.Linear)
  }

  internal func RegisterExternal(id ResourceId, source VulkanResourceSource, samplerId ResourceId,
    frame GpuSurfaceFrameLease) VulkanImageResourceLookup {
    EnsureOpen()
    ValidateImageId(id)
    ValidateSamplerId(samplerId)
    if frame.Terminal || frame.Session.IsClosed
      || frame.Texture.Native.Runtime.Runtime.Generation != generation { return VulkanImageResourceLookup{} }
    let bytes = uint64(frame.Texture.Width) * uint64(frame.Texture.Height) * 4uL
    let view = frame.Description.AlphaMode == GpuSurfaceAlphaMode.Opaque
      ? frame.Texture.Native.OpaqueView : frame.Texture.Native.View
    return RegisterPrebuilt(id, source, samplerId, uint32(frame.Width), uint32(frame.Height),
      bytes, frame.Texture.Native.Image, view, false, frame)
  }

  internal func RecordExternalAcquires(command VkCommandBuffer) {
    guard let slots = extSlots else { return }
    for slot in slots {
      guard let f = entries[slot].External else { continue }
      if entries[slot].RecordingUseCount != 0 && !f.Acquired && f.AcquireCommand != command {
        GpuSurfaceSession.RecordOwnership(command, dispatch, f,
          f.Texture.Native.Runtime.Runtime.GraphicsFamilyIndex, true)
        f.AcquireCommand = command
      }
    }
  }

  internal func AppendExternalWaits(mailbox VulkanQueueMailbox, command VkCommandBuffer) {
    guard let slots = extSlots else { return }
    for slot in slots {
      guard let f = entries[slot].External else { continue }
      if f.AcquireCommand == command && !f.Acquired && f.ReadySemaphore != VkSemaphore.Null {
        mailbox.AddExternalWait(f.ReadySemaphore, unchecked(uint64(f.Sync.Value)), f)
      }
    }
  }

  internal func AcceptExternalAcquires(command VkCommandBuffer, serial uint64) {
    guard let slots = extSlots else { return }
    for slot in slots {
      guard let f = entries[slot].External else { continue }
      if f.AcquireCommand == command && !f.Acquired {
        f.Acquired = true
        f.LastUse = serial
      }
    }
  }

  internal func CollectCompletedExternal() {
    guard let slots = extSlots else { return }
    var rt VulkanSharedLease? = nil
    for slot in slots {
      guard let f = entries[slot].External else { continue }
      rt = f.Texture.Native.Runtime
      let e = entries[slot]
      if f.Retiring && !e.PendingRetire && e.State != ImgState.Retiring {
        Retire(e.Id, generation, highestCompletedFence)
      }
    }
    if let cur = rt && cur.Runtime.GetCompletedGraphicsSubmissionSerial(out var done) == VkConstants.VK_SUCCESS {
      Collect(done)
    }
  }

  private func TearDownSlot(idx int32, e ImgEntry, safeFence uint64,
    immediate bool, lost bool, dropLogical bool) {
    let logIdx = LogicalIndexForPhysical(idx, e)
    if e.State != ImgState.Retiring {
      if e.GpuPublished { RetireDescs(e, safeFence, lost) }
      else if let alloc = e.Allocation { allocator.Retire(alloc) }
      RetireLogical(logIdx)
    } else if lost && e.GpuPublished { RetireDescs(e, safeFence, true) }
    var u = e
    u.State = ImgState.Retiring
    u.RetireFence = safeFence
    if dropLogical { u.DropLogicalOnRetire = true }
    if immediate { ClearSlot(idx, u, logIdx, false) } else { entries[idx] = u }
  }

  internal func RemoveExternalSession(session GpuSurfaceSession, lost bool) {
    for i in 0 ... entries.Length {
      let e = entries[i]
      guard let f = e.External && Object.ReferenceEquals(f.Session, session) else { continue }
      if e.RecordingUseCount != 0 && !lost {
        throw InvalidOperationException("GPU surface still has an unsubmitted recording")
      }
      TearDownSlot(i, e, RetireFence(e, e.LastUseFence), true, lost, false)
      f.Release()
      extSlots?.Remove(i)
    }
  }

  internal func RegisterColorAtlasPage(id ResourceId, providerId uint64, sourceId uint64,
    samplerId ResourceId, image VkImage, view VkImageView, width uint32,
    height uint32) VulkanImageResourceLookup {
    EnsureOpen()
    ValidateImageId(id)
    ValidateSamplerId(samplerId)
    if image == VkImage.Null || view == VkImageView.Null || width == 0u || height == 0u {
      return VulkanImageResourceLookup{}
    }
    let bytes = uint64(width) * uint64(height) * 4uL
    let src = VulkanResourceSource{ ProviderId: providerId, SourceId: sourceId, Version: id.Version, Bytes: bytes }
    return RegisterPrebuilt(id, src, samplerId, width, height, bytes, image, view, true, nil)
  }

  internal func RemoveColorAtlasPage(id ResourceId, retireFence uint64, lost bool = false) {
    if disposed || !id.IsValid { return }
    let idx = FindExactIndex(id)
    if idx < 0 { return }
    let e = entries[idx]
    if !e.AtlasOwned || (e.RecordingUseCount != 0 && !lost) { return }
    TearDownSlot(idx, e, RetireFence(e, retireFence), lost, lost, true)
  }

  private func EnsureEmptyIndex() int32 {
    for i in 0 ... entries.Length { if entries[i].State == ImgState.Empty { return i } }
    let req = entries.Length + 1
    if req > MaxCapacity { throw InvalidOperationException("Vulkan image metadata hard limit exceeded") }
    let next = NextCap(capacity, req, MaxCapacity)
    capacity = next
    let prev = entries.Length
    entries = GrowArray(entries, prev, next, next)
    curRefCounts = GrowArray(curRefCounts, prev, next, next)
    return prev
  }

  private func EnsureExactMetadata(e ImgEntry, id ResourceId, w uint32, h uint32,
    src VulkanResourceSource, cacheable bool, smpId ResourceId) {
    if e.Id.Version != id.Version || e.Width != w || e.Height != h || e.Bytes != src.Bytes
      || !e.SamplerId.Equals(smpId) || e.Cacheable != cacheable || !e.Id.Equals(id)
      || e.ProviderId != src.ProviderId || e.SourceId != src.SourceId {
      throw InvalidOperationException("Vulkan image metadata changed for an unchanged version")
    }
  }

  private func NextCap(cur int32, req int32, lim int32) int32 {
    var next = cur
    while next < req { next = next > lim / 2 ? lim : next * 2 }
    return next
  }

  private func PushFreeRange(hi int32, lo int32) {
    var s = hi
    while s >= lo {
      PushFreeDescSlot(s)
      s--
    }
  }

  private func PushFreeDescSlot(slot int32) {
    if freeDescriptorCount >= freeDescriptorSlots.Length {
      throw InvalidOperationException("Vulkan image descriptor free list overflow")
    }
    freeDescriptorSlots[freeDescriptorCount] = slot
    freeDescriptorCount++
  }

  private func PopFreeDescSlot() int32 {
    if freeDescriptorCount <= 0 { throw InvalidOperationException("Vulkan image descriptor capacity reached") }
    freeDescriptorCount--
    let slot = freeDescriptorSlots[freeDescriptorCount]
    freeDescriptorSlots[freeDescriptorCount] = -1
    return slot
  }

  private func EnsureFreeDescriptorSlots(required int32) {
    if freeDescriptorCount < required { CollectRetiringDescs(highestCompletedFence) }
    if freeDescriptorCount >= required { return }
    let missing = required - freeDescriptorCount
    let maxCap = MaxCapacity * 2
    if descriptorCapacity >= maxCap || missing > maxCap - descriptorCapacity {
      throw InvalidOperationException("Vulkan image descriptor capacity reached")
    }
    let nextCap = NextCap(descriptorCapacity, descriptorCapacity + missing, maxCap)
    let (prevCap, prevSets, prevFree) = (descriptorCapacity, descriptorSets, freeDescriptorSlots)
    descriptorCapacity = nextCap
    descriptorSets = GrowArray(prevSets, prevSets.Length, nextCap, nextCap)
    freeDescriptorSlots = GrowArray(prevFree, freeDescriptorCount, nextCap, nextCap)
    try { CreateDescBlock(nextCap - prevCap, prevCap) } catch (_ Exception) {
      descriptorCapacity = prevCap
      descriptorSets = prevSets
      freeDescriptorSlots = prevFree
      rethrow
    }
    PushFreeRange(nextCap - 1, prevCap)
  }

  private func IsBindValid(b DescBinding, smpId ResourceId, view VkImageView) bool ->
    b.Generation == generation && b.SamplerId.Equals(smpId) && b.Token == uint64(view)
      && b.Slot >= 0 && b.Slot < descriptorCapacity && descriptorSets[b.Slot] != VkDescriptorSet.Null

  private func DescFor(e ImgEntry, smpId ResourceId, mode VulkanImageSamplerMode) DescBinding ->
    e.GpuPublished && boundDescriptors.TryGetValue(DescKey(e.Id.LogicalId, e.Id.Version, mode),
      out var b) && IsBindValid(b, smpId, e.ImageView) ? b : DescBinding{}

  private func ReserveDescPair(smpId ResourceId, view VkImageView, out nearB DescBinding, out linB DescBinding) {
    EnsureFreeDescriptorSlots(2)
    let (nSlot, lSlot) = (PopFreeDescSlot(), PopFreeDescSlot())
    if nSlot < 0 || nSlot >= descriptorCapacity || lSlot < 0 || lSlot >= descriptorCapacity
      || descriptorSets[nSlot] == VkDescriptorSet.Null || descriptorSets[lSlot] == VkDescriptorSet.Null {
      PushFreeDescSlot(lSlot)
      PushFreeDescSlot(nSlot)
      throw InvalidOperationException("Vulkan image descriptor capacity reached")
    }
    VulkanDescriptorFactory.WriteCombinedImageSampler(device, dispatch,
      descriptorSets[nSlot], 0u, nearSampler, view, LayoutRead)
    VulkanDescriptorFactory.WriteCombinedImageSampler(device, dispatch,
      descriptorSets[lSlot], 0u, linSampler, view, LayoutRead)
    nearB = DescBinding(smpId, generation, nSlot, uint64(view))
    linB = DescBinding(smpId, generation, lSlot, uint64(view))
  }

  private func SetBoundDescs(id ResourceId, nearB DescBinding, linB DescBinding) {
    boundDescriptors[DescKey(id.LogicalId, id.Version, VulkanImageSamplerMode.Nearest)] = nearB
    boundDescriptors[DescKey(id.LogicalId, id.Version, VulkanImageSamplerMode.Linear)] = linB
  }

  private func RemoveRetiringAt(i int32) {
    PushFreeDescSlot(retiringDescriptors[i].Slot)
    let last = retiringDescriptors.Count - 1
    if i != last { retiringDescriptors[i] = retiringDescriptors[last] }
    retiringDescriptors.RemoveAt(last)
  }

  private func RetireDescs(e ImgEntry, fence uint64, immediate bool = false) {
    let nearK = DescKey(e.Id.LogicalId, e.Id.Version, VulkanImageSamplerMode.Nearest)
    let linK = DescKey(e.Id.LogicalId, e.Id.Version, VulkanImageSamplerMode.Linear)
    if immediate {
      if boundDescriptors.Remove(nearK, out var n) { PushFreeDescSlot(n.Slot) }
      if boundDescriptors.Remove(linK, out var l) { PushFreeDescSlot(l.Slot) }
      var i = retiringDescriptors.Count - 1
      while i >= 0 {
        if retiringDescriptors[i].ImageId.Equals(e.Id) { RemoveRetiringAt(i) }
        i--
      }
    } else {
      RetireDescMode(nearK, e, fence)
      RetireDescMode(linK, e, fence)
    }
    if let alloc = e.Allocation { allocator.Retire(alloc) }
  }

  private func RetireDescMode(key DescKey, e ImgEntry, fence uint64) {
    if boundDescriptors.TryGetValue(key, out var b) {
      if !IsBindValid(b, e.SamplerId, e.ImageView) {
        throw InvalidOperationException("Vulkan image descriptor is stale")
      }
      boundDescriptors.Remove(key)
      retiringDescriptors.Add(DescRetirement(e.Id, b.Slot, fence))
      return
    }
    var updated = false
    for i in 0 ... retiringDescriptors.Count {
      let r = retiringDescriptors[i]
      if !r.ImageId.Equals(e.Id) { continue }
      if fence > r.RetireFence { retiringDescriptors[i] = r with { RetireFence = fence } }
      updated = true
    }
    if !updated { throw InvalidOperationException("Vulkan image descriptor is stale") }
  }

  private func CollectRetiringDescs(done uint64) {
    var i = retiringDescriptors.Count - 1
    while i >= 0 {
      if retiringDescriptors[i].RetireFence <= done { RemoveRetiringAt(i) }
      i--
    }
  }

  private func PrepLogical(id ResourceId, src VulkanResourceSource) int32 {
    if !src.IsValid || src.Version != id.Version {
      throw ArgumentException("Vulkan resource source is invalid", "source")
    }
    let ex = FindLogicalIndex(id)
    if ex >= 0 {
      if logicalRecords[ex].PhysicalSlot >= 0 {
        throw InvalidOperationException("Vulkan image logical resource already has a physical slot")
      }
      return ex
    }
    return FindEmptyLogicalIndex()
  }

  private func CommitLogical(logIdx int32, physIdx int32, id ResourceId, bytes VkDeviceSize,
    src VulkanResourceSource, cacheable bool) {
    let ex = logicalRecords[logIdx]
    if ex.Id.IsValid {
      logicalStats.LogicalBytes = logicalStats.LogicalBytes - ex.Bytes + bytes
      logicalStats.LogicalSourceBytes = logicalStats.LogicalSourceBytes - ex.Bytes + src.Bytes
      if ex.Id.LogicalId != id.LogicalId { RemoveSlot(logicalIndexMap, ex.Id, logIdx) }
    } else {
      logicalStats.EntryCount++
      logicalStats.LogicalCount++
      logicalStats.LogicalBytes += bytes
      logicalStats.LogicalSourceBytes += src.Bytes
    }
    logicalRecords[logIdx] = ImgLogical(id, src.ProviderId, src.SourceId, bytes, physIdx, cacheable)
    IndexSlot(logicalIndexMap, id, logIdx)
  }

  private func MatchesLogical(l ImgLogical, e ImgEntry) bool ->
    e.Bytes == l.Bytes && e.ProviderId == l.ProviderId && e.SourceId == l.SourceId && e.Cacheable == l.Cacheable

  private func LogicalIndexForPhysical(physIdx int32, e ImgEntry) int32 {
    let logIdx = FindLogicalIndex(e.Id)
    if logIdx < 0 { throw InvalidOperationException("Vulkan image logical resource is missing") }
    let l = logicalRecords[logIdx]
    if l.PhysicalSlot != physIdx || !MatchesLogical(l, e) {
      throw InvalidOperationException("Vulkan image logical resource attachment is stale")
    }
    return logIdx
  }

  private func PublishLogical(logIdx int32) {
    let b = logicalRecords[logIdx].Bytes
    logicalStats.LogicalCount--
    logicalStats.ResidentCount++
    logicalStats.LogicalBytes -= b
    logicalStats.ResidentBytes += b
  }

  private func RetireLogical(logIdx int32) {
    let b = logicalRecords[logIdx].Bytes
    logicalStats.ResidentCount--
    logicalStats.RetiringCount++
    logicalStats.ResidentBytes -= b
    logicalStats.RetiredBytes += b
  }

  private func CompleteLogicalRetirement(logIdx int32, e ImgEntry) {
    let l = logicalRecords[logIdx]
    let retain = e.Cacheable && !e.DropLogicalOnRetire
    if e.GpuPublished {
      logicalStats.RetiringCount--
      logicalStats.RetiredBytes -= l.Bytes
      if retain {
        logicalStats.LogicalCount++
        logicalStats.LogicalBytes += l.Bytes
      }
    } else if !retain {
      logicalStats.LogicalCount--
      logicalStats.LogicalBytes -= l.Bytes
    }
    if retain { logicalRecords[logIdx] = l with { PhysicalSlot = -1 } }
    else {
      logicalStats.EntryCount--
      logicalStats.LogicalSourceBytes -= l.Bytes
      RemoveSlot(logicalIndexMap, l.Id, logIdx)
      logicalRecords[logIdx] = ImgLogical{}
    }
  }

  private func ValidateLogicalAttachments() {
    for l in logicalRecords {
      if !l.Id.IsValid || l.PhysicalSlot < 0 { continue }
      if l.PhysicalSlot >= entries.Length || !entries[l.PhysicalSlot].Id.Equals(l.Id)
        || !MatchesLogical(l, entries[l.PhysicalSlot]) {
        throw InvalidOperationException("Vulkan image logical resource attachment is stale")
      }
    }
  }

  private func DetachLogical() {
    var total = 0uL
    for i in 0 ... logicalRecords.Length {
      if logicalRecords[i].Id.IsValid {
        logicalRecords[i] = logicalRecords[i] with { PhysicalSlot = -1 }
        total += logicalRecords[i].Bytes
      }
    }
    logicalStats.LogicalCount = logicalStats.EntryCount
    logicalStats.ResidentCount = 0
    logicalStats.RetiringCount = 0
    logicalStats.LogicalBytes = total
    logicalStats.ResidentBytes = 0uL
    logicalStats.RetiredBytes = 0uL
  }

  private func ClearLogical() {
    Array.Clear(logicalRecords, 0, logicalRecords.Length)
    logicalIndexMap.Clear()
    logicalStats = VulkanResourceRegistryStats{}
  }

  private func FindLogicalIndex(id ResourceId) int32 {
    if !id.IsValid { return -1 }
    if logicalIndexMap.TryGetValue(id.LogicalId, out var s) && s >= 0 && s < logicalRecords.Length
      && logicalRecords[s].Id.Equals(id) { return s }
    for i in 0 ... logicalRecords.Length { if logicalRecords[i].Id.Equals(id) { return i } }
    return -1
  }

  private func FindEmptyLogicalIndex() int32 {
    var detached = -1
    for i in 0 ... logicalRecords.Length {
      let l = logicalRecords[i]
      if !l.Id.IsValid { return i }
      if detached < 0 && l.PhysicalSlot < 0 { detached = i }
    }
    if detached >= 0 {
      let l = logicalRecords[detached]
      logicalStats.EntryCount--
      logicalStats.LogicalCount--
      logicalStats.LogicalBytes -= l.Bytes
      logicalStats.LogicalSourceBytes -= l.Bytes
      RemoveSlot(logicalIndexMap, l.Id, detached)
      logicalRecords[detached] = ImgLogical{}
      return detached
    }
    let len = logicalRecords.Length
    if len == MaxCapacity {
      throw InvalidOperationException("Vulkan logical resource metadata hard limit exceeded")
    }
    let cap = NextCap(len, len + 1, MaxCapacity)
    logicalRecords = GrowArray(logicalRecords, len, cap, cap)
    return len
  }

  private func RetireFence(e ImgEntry, fence uint64) uint64 {
    let s = Math.Max(fence, Math.Max(e.LastUseFence, e.RetireFence))
    return e.UploadSubmitted && e.UploadFence > s ? e.UploadFence : s
  }

  private func TouchValue() uint64 {
    let v = nextTouch
    nextTouch = nextTouch == uint64.MaxValue ? 1uL : nextTouch + 1uL
    return v
  }

  private func LiveHandleCount() uint64 ->
    uint64(liveCount) * 2uL + (stagingBuffer != VkBuffer.Null ? 1uL : 0uL)
      + (descriptorPools.Count > 0 ? uint64(descriptorPools.Count) + uint64(trackedDescSets) : 0uL)
      + (descSetLayout != VkDescriptorSetLayout.Null ? 1uL : 0uL)
      + (nearSampler != VkSampler.Null ? 1uL : 0uL) + (linSampler != VkSampler.Null ? 1uL : 0uL)

  private func IndexSlot(slotMap Dictionary[uint64, int32], id ResourceId, idx int32) {
    if id.IsValid { slotMap[id.LogicalId] = idx }
  }

  private func RemoveSlot(slotMap Dictionary[uint64, int32], id ResourceId, idx int32) {
    if id.IsValid && slotMap.TryGetValue(id.LogicalId, out var cur) && cur == idx {
      slotMap.Remove(id.LogicalId)
    }
  }

  private func FindExactIndex(id ResourceId) int32 {
    if !id.IsValid { return -1 }
    if exactIndex.TryGetValue(id.LogicalId, out var s) && s >= 0 && s < entryLimit
      && entries[s].State != ImgState.Empty && entries[s].Id.Equals(id) { return s }
    for i in 0 ... entryLimit {
      if entries[i].State != ImgState.Empty && entries[i].Id.Equals(id) { return i }
    }
    return -1
  }

  private func ImageBytes(w uint32, h uint32) VkDeviceSize {
    if w == 0u || h == 0u { throw ArgumentOutOfRangeException("width") }
    let row = uint64(w) * 4uL
    if uint64(h) > uint64.MaxValue / row { throw OverflowException("Vulkan image byte size overflow") }
    let bytes = row * uint64(h)
    if bytes > MaxStagingBytes { throw ArgumentOutOfRangeException("height") }
    return VkDeviceSize(bytes)
  }

  private func ResidentImageBytes(w uint32, h uint32, levels uint32) VkDeviceSize {
    var bytes = 0uL
    for l in 0 ... int32(levels) {
      bytes += VkDeviceSize(Math.Max(w >> l, 1u)) * VkDeviceSize(Math.Max(h >> l, 1u)) * 4uL
    }
    return bytes
  }

  private func ValidateImageId(id ResourceId) {
    if !id.IsValid || id.Kind != SceneResourceKind.Image {
      throw ArgumentException("ResourceId is not an image", "id")
    }
  }

  private func ValidateSamplerId(id ResourceId) {
    if !id.IsValid || id.Kind != SceneResourceKind.Sampler {
      throw ArgumentException("ResourceId is not a sampler", "samplerId")
    }
  }

  private func ValidateGeneration(expected uint64) {
    if expected == 0uL || expected != generation {
      throw InvalidOperationException("Vulkan image generation is stale")
    }
  }

  private func EnsureOpen() { if disposed { throw ObjectDisposedException("VulkanImageResources") } }
}
