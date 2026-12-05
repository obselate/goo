package Goo

import System

internal unsafe partial class VulkanImageResources : IDisposable {
  internal func RegisterImage(
    id ResourceId,
    width uint32,
    height uint32,
    source VulkanResourceSource,
    cacheable bool,
    samplerId ResourceId,
    samplerMode VulkanImageSamplerMode) VulkanImageResourceLookup{
      EnsureOpen()
      ValidateImageId(id)
      ValidateSamplerId(samplerId)
      let bytes = ImageBytes(width, height)
      if bytes > VkDeviceSize(Int32.MaxValue) {
        throw ArgumentOutOfRangeException("width")
      }
      if !source.IsValid || source.Bytes != bytes || source.Version != id.Version {
        throw ArgumentException("Vulkan image source does not match image extent", "source")
      }
      if HasNewerSourceVersion(source) {
        return VulkanImageResourceLookup{ Found: false }
      }
      DiscardUnpublishedOlderSourceVersions(source)
      let existingIndex = FindExactIndex(id)
      if existingIndex >= 0 {
        var existing = entries[existingIndex]
        if existing.State == VulkanImageResourceState.Resident
          || existing.State == VulkanImageResourceState.UploadPending{
            if existing.PendingRetire {
              throw InvalidOperationException("Vulkan image is pending retirement")
            }
            if existing.Id.Version == id.Version {
              EnsureExactMetadata(existing, id, width, height, source, cacheable, samplerId, samplerMode)
              existing.SamplerMode = samplerMode
              existing.LastTouch = TouchValue()
              entries[existingIndex] = existing
              return Lookup(existingIndex, samplerId, samplerMode)
            }
          }
        if existing.State == VulkanImageResourceState.Retiring {
          throw InvalidOperationException("Vulkan image version is retiring")
        }
      }
      let heap = allocator.DeviceLocalHeap
      let credited = demotedChainBytes >= bytes
      if !credited && refusedBytes > 0uL && bytes >= refusedBytes && allocator.ReleaseGeneration(heap) == refusedReleaseGeneration {
        DemoteChains(bytes)
        return VulkanImageResourceLookup{ Found: false }
      }
      let index = if existingIndex >= 0 { existingIndex } else { EnsureEmptyIndex() }
      let chainLevels = MipLevelCount(width, height)
      let chainBytes = ResidentImageBytes(width, height, chainLevels)
      var refused = false
      if !credited { allocator.BeginCacheGrowth() }
      try {
        if !credited && chainLevels > 1u && refusedDemand == 0uL && priorRefusedDemand == 0uL
          && (refusedChainBytes == 0uL || chainBytes < refusedChainBytes
          || allocator.ReleaseGeneration(heap) != refusedChainReleaseGeneration) {
            try {
              CreateImage(index, id, width, height, bytes, source, cacheable, samplerId, samplerMode, chainLevels)
              demotedChainBytes = 0uL
              return Lookup(index, samplerId, samplerMode)
            } catch (pressure VulkanMemoryPressureException) {
              let releaseGeneration = allocator.ReleaseGeneration(heap)
              refusedChainBytes = if refusedChainReleaseGeneration == releaseGeneration && refusedChainBytes > 0uL {
                Math.Min(refusedChainBytes, chainBytes)
              } else {
                chainBytes
              }
              refusedChainReleaseGeneration = releaseGeneration
            }
          }
        CreateImage(index, id, width, height, bytes, source, cacheable, samplerId, samplerMode, 1u)
        if credited { demotedChainBytes -= bytes }
      } catch (pressure VulkanMemoryPressureException) {
        let releaseGeneration = allocator.ReleaseGeneration(heap)
        refusedBytes = if refusedReleaseGeneration == releaseGeneration && refusedBytes > 0uL {
          Math.Min(refusedBytes, bytes)
        } else {
          bytes
        }
        refusedReleaseGeneration = releaseGeneration
        if let currentDiagnostics = diagnostics {
          currentDiagnostics.AddCounter(VulkanCounterId.ImagePressureFailureCount)
          currentDiagnostics.Record(0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL,
            VulkanDiagnosticEventIds.ImagePressure, VulkanDiagnosticCategories.Resource,
            1uL, 0, uint64(bytes), uint64(allocator.Headroom(heap)))
        }
        refused = true
      } finally {
        if !credited { allocator.EndCacheGrowth() }
      }
      if refused {
        DemoteChains(bytes)
        return VulkanImageResourceLookup{ Found: false }
      }
      return Lookup(index, samplerId, samplerMode)
    }

  internal func EnsureOpenForBatch() { EnsureOpen() }

  internal func ValidateBatchGeneration(expectedGeneration uint64) { ValidateGeneration(expectedGeneration) }

  internal func TryStageChunk(id ResourceId, premultipliedSourceBytes * uint8,
    byteCount VkDeviceSize, expectedGeneration uint64, decoded DecodedImage?,
    out item VulkanUploadBatchItem) bool {
      EnsureOpen()
      ValidateGeneration(expectedGeneration)
      ValidateImageId(id)
      item = VulkanUploadBatchItem{}
      if premultipliedSourceBytes == nil {
        throw ArgumentNullException("premultipliedSourceBytes")
      }
      let index = FindExactIndex(id)
      if index < 0 {
        throw InvalidOperationException("Vulkan image is not registered")
      }
      var entry = entries[index]
      if entry.PendingRetire {
        throw InvalidOperationException("Vulkan image is pending retirement")
      }
      if entry.State == VulkanImageResourceState.Retiring {
        throw InvalidOperationException("Vulkan image is retiring")
      }
      if entry.State == VulkanImageResourceState.Empty || entry.Image == VkImage.Null {
        throw InvalidOperationException("Vulkan image is not resident")
      }
      if byteCount != entry.Bytes || byteCount > VkDeviceSize(Int32.MaxValue) {
        throw ArgumentOutOfRangeException("byteCount")
      }
      if (byteCount % 4uL) != 0uL {
        throw ArgumentOutOfRangeException("byteCount")
      }
      if entry.UploadedVersion == id.Version || entry.Upload.Succeeded {
        return false
      }
      if entry.UploadCompletedRows > entry.Height {
        throw InvalidOperationException("Vulkan image upload progress is invalid")
      }
      if entry.UploadCompletedRows == entry.Height {
        return false
      }
      let rowBytes = VkDeviceSize(entry.Width) * 4uL
      if rowBytes == 0uL || rowBytes > stagingMaximumByteCapacity
        || rowBytes > VkDeviceSize(Int32.MaxValue) {
          throw InvalidOperationException("Vulkan image row exceeds staging capacity")
        }
      let remainingBytes = VkDeviceSize(entry.Height - entry.UploadCompletedRows) * rowBytes
      EnsureStagingBuffer(remainingBytes)
      if rowBytes > stagingByteCapacity {
        if let currentDiagnostics = diagnostics {
          currentDiagnostics.AddCounter(VulkanCounterId.ImageUploadDeferredCount)
        }
        return false
      }
      let remainingRows = entry.Height - entry.UploadCompletedRows
      let freeBytes = uploadRing.Stats.FreeBytes
      var rowCount = uint32(freeBytes / rowBytes)
      if rowCount > remainingRows {
        rowCount = remainingRows
      }
      if rowCount == 0u {
        if let currentDiagnostics = diagnostics {
          currentDiagnostics.AddCounter(VulkanCounterId.ImageUploadDeferredCount)
        }
        return false
      }
      var reservation = VulkanUploadReservation{}
      while rowCount != 0u {
        let chunkBytes = VkDeviceSize(rowCount) * rowBytes
        reservation = uploadRing.Reserve(id, id.Version, chunkBytes, 4uL)
        if reservation.Succeeded {
          break
        }
        rowCount = rowCount / 2u
      }
      if !reservation.Succeeded || rowCount == 0u {
        if let currentDiagnostics = diagnostics {
          currentDiagnostics.AddCounter(VulkanCounterId.ImageUploadDeferredCount)
        }
        return false
      }
      let sourceByteOffset = VkDeviceSize(entry.UploadCompletedRows) * rowBytes
      let chunkByteCount = VkDeviceSize(rowCount) * rowBytes
      Buffer.MemoryCopy(*uint8(nint(premultipliedSourceBytes) + nint(sourceByteOffset)),
        *uint8(nint(stagingAllocation!!.mapped) + nint(reservation.Offset)),
        int64(chunkByteCount), int64(chunkByteCount))
      entry.State = VulkanImageResourceState.UploadPending
      entry.UploadRowOffset = entry.UploadCompletedRows
      entry.UploadRowCount = rowCount
      entry.Upload = reservation
      entry.UploadRecorded = false
      entry.UploadSubmitted = false
      entry.UploadCommandBuffer = VkCommandBuffer.Null
      entry.UploadFence = 0uL
      entry.PendingRetire = false
      if let recorder = FrameRecorder.Current {
        if let allocation = entry.Allocation {
          let traceId = recorder.ManagedResource(allocation, out var first)
          if first {
            allocator.ProfileAllocation(recorder, allocation, FrameTraceKind.ResourceBaseline, VulkanDiagnosticEventIds.ResourceCreate)
          }
          recorder.Resource(FrameResourceKind.Image, traceId, VulkanDiagnosticEventIds.ResourceUpload,
            "image.upload.prepare", bytes: uint64(chunkByteCount), width: int32(entry.Width), height: int32(rowCount),
            device: uint64(device), parent: decoded?.Profile(recorder, true) ?? 0uL)
        }
      }
      entries[index] = entry
      if let currentDiagnostics = diagnostics {
        currentDiagnostics.AddCounter(VulkanCounterId.ImageUploadChunkCount)
      }
      item = VulkanUploadBatchItem{
        ImageId: id,
        PhysicalIndex: index,
        RowOffset: entry.UploadRowOffset,
        RowCount: rowCount,
        Reservation: reservation,
      }
      return true
    }

  internal func RecordStagedUploadItem(commandBuffer VkCommandBuffer, item VulkanUploadBatchItem) int32 {
    let index = item.PhysicalIndex
    if index < 0 || index >= entryLimit {
      throw InvalidOperationException("Vulkan image upload target is out of range")
    }
    var entry = entries[index]
    if entry.State != VulkanImageResourceState.UploadPending
      || !SameSource(entry.Id, item.ImageId)
      || !entry.Upload.Succeeded
      || entry.Upload.Offset != item.Reservation.Offset
      || entry.Upload.Size != item.Reservation.Size {
        throw InvalidOperationException("Vulkan image upload reservation is stale")
      }
    if entry.UploadSubmitted {
      throw InvalidOperationException("Vulkan image upload has already been submitted")
    }
    if entry.UploadRecorded || entry.UploadCommandBuffer != VkCommandBuffer.Null {
      throw InvalidOperationException("Vulkan image upload must be aborted before recording again")
    }
    let barrierCount = RecordUpload(commandBuffer, entry)
    entry.UploadCommandBuffer = commandBuffer
    entry.UploadRecorded = true
    entries[index] = entry
    return barrierCount
  }

  internal func FlushBatchItems(items []VulkanUploadBatchItem, count int32) VkResult {
    EnsureOpen()
    if stagingAllocation == nil || count == 0 {
      return VkConstants.VK_SUCCESS
    }
    let allocation = stagingAllocation!!
    for i in 0 ... count {
      let reservation = items[i].Reservation
      let result = allocator.FlushBeforeSubmit(allocation, reservation.Offset, reservation.Size)
      if result != VkConstants.VK_SUCCESS {
        return result
      }
    }
    return VkConstants.VK_SUCCESS
  }

  internal func ValidateSubmittedBatchForCommandBuffer(commandBuffer VkCommandBuffer, fence uint64) int32 {
    if uploadRing.Stats.ActiveRanges == 0 {
      return 0
    }
    var tracked int32 = 0
    var index int32 = 0
    while index < entryLimit {
      let entry = entries[index]
      if entry.State == VulkanImageResourceState.UploadPending
        && entry.Upload.Succeeded && entry.UploadSubmitted
        && entry.UploadCommandBuffer == commandBuffer {
          if !entry.UploadRecorded
            || entry.UploadFence != fence
            || !uploadRing.IsSubmitted(entry.Upload, fence) {
              throw InvalidOperationException("Vulkan image upload submission identity is invalid")
            }
          tracked++
        }
      index++
    }
    return tracked
  }

  internal func ValidateBatchItemsForSubmit(items []VulkanUploadBatchItem, count int32,
    commandBuffer VkCommandBuffer, fence uint64) int32 {
      var tracked int32 = 0
      for i in 0 ... count {
        let item = items[i]
        let entry = entries[item.PhysicalIndex]
        if entry.State != VulkanImageResourceState.UploadPending
          || !entry.Upload.Succeeded
          || !SameSource(entry.Id, item.ImageId) {
            throw InvalidOperationException("Vulkan image upload reservation is stale")
          }
        if entry.UploadSubmitted {
          if entry.UploadCommandBuffer != commandBuffer
            || !entry.UploadRecorded
            || entry.UploadFence != fence
            || !uploadRing.IsSubmitted(entry.Upload, fence) {
              throw InvalidOperationException("Vulkan image upload submission identity is invalid")
            }
        } else {
          if entry.UploadCommandBuffer != commandBuffer {
            throw InvalidOperationException("Vulkan image upload belongs to another command buffer")
          }
          if !entry.UploadRecorded {
            throw InvalidOperationException("Vulkan image upload is not recorded")
          }
          if entry.UploadFence != 0uL {
            throw InvalidOperationException("Vulkan image upload fence is assigned before submit")
          }
          if !uploadRing.CanMarkSubmitted(entry.Upload, fence) {
            throw InvalidOperationException("Vulkan image upload range is not submit-ready")
          }
        }
        tracked++
      }
      return tracked
    }

  internal func CommitBatchSubmitted(items []VulkanUploadBatchItem, count int32,
    demotionTargets []int32, demotionCount int32, commandBuffer VkCommandBuffer, fence uint64) int32 {
      SubmitDemotionsForBatch(demotionTargets, demotionCount, fence)
      var committed int32 = 0
      for i in 0 ... count {
        let index = items[i].PhysicalIndex
        var entry = entries[index]
        if entry.State == VulkanImageResourceState.UploadPending
          && entry.Upload.Succeeded && !entry.UploadSubmitted
          && entry.UploadRecorded && entry.UploadCommandBuffer == commandBuffer {
            if !uploadRing.MarkSubmitted(entry.Upload, fence) {
              throw InvalidOperationException("Vulkan upload reservation is stale")
            }
            entry.UploadSubmitted = true
            entry.UploadFence = fence
            if let recorder = FrameRecorder.Current {
              if let allocation = entry.Allocation {
                let traceId = recorder.ManagedResource(allocation, out var first)
                if first {
                  allocator.ProfileAllocation(recorder, allocation, FrameTraceKind.ResourceBaseline, VulkanDiagnosticEventIds.ResourceCreate)
                }
                recorder.Resource(FrameResourceKind.Image, traceId, VulkanDiagnosticEventIds.ResourceUpload,
                  "image.upload.submit", bytes: uint64(entry.UploadRowCount) * uint64(entry.Width) * 4uL,
                  device: uint64(device), deviceGeneration: generation, submission: fence)
              }
            }
            if entry.PendingRetire {
              let safeFence = RetireFence(entry, fence)
              entry.RetireFence = safeFence
              if safeFence > generationLastUseFence {
                generationLastUseFence = safeFence
              }
            }
            entry.ImageLayout = if entry.UploadRowOffset + entry.UploadRowCount == entry.Height {
              VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL
            } else {
              VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL
            }
            entries[index] = entry
            committed++
          }
      }
      return committed
    }

  internal func AbortBatchItems(items []VulkanUploadBatchItem, count int32,
    demotionTargets []int32, demotionCount int32, commandBuffer VkCommandBuffer) int32 {
      EnsureOpen()
      SubmitDemotionsForBatch(demotionTargets, demotionCount, 0uL)
      var aborted int32 = 0
      for i in 0 ... count {
        let item = items[i]
        let index = item.PhysicalIndex
        if index < 0 || index >= entryLimit {
          continue
        }
        var entry = entries[index]
        if entry.State == VulkanImageResourceState.UploadPending
          && entry.Upload.Succeeded && !entry.UploadSubmitted
          && SameSource(entry.Id, item.ImageId)
          && entry.Upload.Offset == item.Reservation.Offset {
            if entry.UploadCommandBuffer != VkCommandBuffer.Null
              && commandBuffer != VkCommandBuffer.Null
              && entry.UploadCommandBuffer != commandBuffer {
                throw InvalidOperationException("Vulkan image upload belongs to another command buffer")
              }
            AbortUpload(index, ref entry)
            aborted++
          }
      }
      uploadRing.Collect(highestCompletedFence)
      return aborted
    }

  private func AbortUpload(index int32, ref entry VulkanImageResourceEntry) {
    if !uploadRing.Cancel(entry.Upload) {
      throw InvalidOperationException("Vulkan image upload reservation is stale")
    }
    entry.State = VulkanImageResourceState.Resident
    ResetUploadAttempt(ref entry)
    let shouldRetire = entry.PendingRetire || entry.DropLogicalOnRetire
    entry.PendingRetire = false
    entries[index] = entry
    if shouldRetire {
      if !Retire(entry.Id, generation, highestCompletedFence) {
        throw InvalidOperationException("Vulkan image retirement failed")
      }
    }
  }

  private func ResetUploadAttempt(ref entry VulkanImageResourceEntry) {
    entry.Upload = VulkanUploadReservation{}
    entry.UploadRowOffset = 0u
    entry.UploadRowCount = 0u
    entry.UploadRecorded = false
    entry.UploadSubmitted = false
    entry.UploadCommandBuffer = VkCommandBuffer.Null
    entry.UploadFence = 0uL
  }

  internal func ReserveRecording(id ResourceId, expectedGeneration uint64) {
    EnsureOpen()
    ValidateGeneration(expectedGeneration)
    let index = FindExactIndex(id)
    if index < 0 {
      throw InvalidOperationException("Vulkan image is not registered")
    }
    var entry = entries[index]
    if entry.State != VulkanImageResourceState.Resident || !entry.GpuPublished
      || (entry.PendingRetire && currentReferenceCounts[index] == 0) {
        throw InvalidOperationException("Vulkan image is not available for recording")
      }
    if entry.RecordingUseCount == Int32.MaxValue {
      throw InvalidOperationException("Vulkan image recording reservation capacity reached")
    }
    entry.RecordingUseCount++
    entry.LastTouch = TouchValue()
    entries[index] = entry
  }

  internal func ReleaseRecording(id ResourceId, expectedGeneration uint64) bool {
    EnsureOpen()
    ValidateGeneration(expectedGeneration)
    let index = FindExactIndex(id)
    if index < 0 {
      return false
    }
    var entry = entries[index]
    if entry.RecordingUseCount == 0 {
      return false
    }
    entry.RecordingUseCount--
    if let frame = entry.External {
      if !frame.Acquired { frame.AcquireCommand = VkCommandBuffer.Null }
    }
    let retire = entry.PendingRetire && entry.RecordingUseCount == 0
      && currentReferenceCounts[index] == 0
    if retire {
      entry.PendingRetire = false
    }
    entry.LastTouch = TouchValue()
    entries[index] = entry
    if retire && !Retire(id, generation, highestCompletedFence) {
      throw InvalidOperationException("Vulkan image retirement failed")
    }
    return true
  }

  internal func MarkUsed(id ResourceId, expectedGeneration uint64, fence uint64) {
    EnsureOpen()
    ValidateGeneration(expectedGeneration)
    if fence == 0uL {
      throw ArgumentOutOfRangeException("fence")
    }
    let index = FindExactIndex(id)
    if index < 0 {
      return
    }
    if entries[index].RecordingUseCount == 0 {
      return
    }
    if entries[index].State != VulkanImageResourceState.Resident
      || !entries[index].GpuPublished{
        throw InvalidOperationException("Vulkan image upload is not complete")
      }
    var entry = entries[index]
    if let frame = entry.External {
      frame.Acquired = true
      if !frame.Sampled {
        frame.Sampled = true
        frame.Session.MarkSampled()
      }
      frame.LastUse = Math.Max(frame.LastUse, fence)
    }
    if fence > entry.LastUseFence {
      entry.LastUseFence = fence
    }
    if fence > generationLastUseFence {
      generationLastUseFence = fence
    }
    if entry.RecordingUseCount > 0 {
      entry.RecordingUseCount--
    }
    let retire = entry.PendingRetire && entry.RecordingUseCount == 0
      && currentReferenceCounts[index] == 0
    if retire {
      entry.PendingRetire = false
    }
    entry.LastTouch = TouchValue()
    entries[index] = entry
    if retire && !Retire(id, generation, fence) {
      throw InvalidOperationException("Vulkan image retirement failed")
    }
  }

  internal func Retire(id ResourceId, expectedGeneration uint64, fence uint64) bool {
    EnsureOpen()
    ValidateGeneration(expectedGeneration)
    let index = FindExactIndex(id)
    if index < 0 {
      return false
    }
    var entry = entries[index]
    if entry.RecordingUseCount != 0 || currentReferenceCounts[index] != 0 {
      let safeFence = RetireFence(entry, fence)
      entry.PendingRetire = true
      if safeFence > entry.RetireFence {
        entry.RetireFence = safeFence
      }
      entries[index] = entry
      if entry.RetireFence > generationLastUseFence {
        generationLastUseFence = entry.RetireFence
      }
      return true
    }
    if entry.PendingRetire {
      if entry.State == VulkanImageResourceState.UploadPending
        && entry.UploadSubmitted{
          let safeFence = RetireFence(entry, fence)
          if safeFence > entry.RetireFence {
            entry.RetireFence = safeFence
            entries[index] = entry
            if safeFence > generationLastUseFence {
              generationLastUseFence = safeFence
            }
          }
          return true
        }
      throw InvalidOperationException("Vulkan image is pending retirement")
    }
    if entry.State == VulkanImageResourceState.UploadPending
      && entry.UploadSubmitted{
        let safeFence = RetireFence(entry, fence)
        entry.PendingRetire = true
        entry.RetireFence = safeFence
        entries[index] = entry
        if safeFence > generationLastUseFence {
          generationLastUseFence = safeFence
        }
        return true
      }
    if entry.State == VulkanImageResourceState.Retiring {
      let safeFence = RetireFence(entry, fence)
      if safeFence > entry.RetireFence {
        if entry.GpuPublished {
          RetireDescriptors(entry, safeFence)
        }
        entry.RetireFence = safeFence
        entries[index] = entry
        if safeFence > generationLastUseFence {
          generationLastUseFence = safeFence
        }
      }
      return true
    }
    if entry.Upload.Succeeded && entry.UploadRecorded && !entry.UploadSubmitted {
      throw InvalidOperationException("Vulkan image upload commands are recorded")
    }
    let cancelUpload = entry.Upload.Succeeded && !entry.UploadSubmitted
    let safeFence = RetireFence(entry, fence)
    if !entry.GpuPublished {
      if cancelUpload {
        if !uploadRing.Cancel(entry.Upload) {
          throw InvalidOperationException("Vulkan image upload reservation is stale")
        }
        ResetUploadAttempt(ref entry)
      }
      entry.RetireFence = safeFence
      entry.State = VulkanImageResourceState.Retiring
      if let allocation = entry.Allocation { allocator.Retire(allocation) }
      entries[index] = entry
      if entry.RetireFence > generationLastUseFence {
        generationLastUseFence = entry.RetireFence
      }
      return true
    }
    let logicalIndex = LogicalIndexForPhysical(index, entry)
    RetireDescriptors(entry, safeFence)
    if cancelUpload {
      if !uploadRing.Cancel(entry.Upload) {
        throw InvalidOperationException("Vulkan image upload reservation is stale")
      }
      ResetUploadAttempt(ref entry)
    }
    entry.RetireFence = safeFence
    entry.State = VulkanImageResourceState.Retiring
    entries[index] = entry
    RetireLogical(logicalIndex)
    if entry.RetireFence > generationLastUseFence {
      generationLastUseFence = entry.RetireFence
    }
    return true
  }

  internal func PromoteSourceVersion(source VulkanResourceSource) {
    var superseded bool = false
    var index int32 = 0
    while index < entryLimit {
      let entry = entries[index]
      if entry.State != VulkanImageResourceState.Empty
        && entry.ProviderId == source.ProviderId
        && entry.SourceId == source.SourceId
        && entry.Id.Version < source.Version{
          var marked = entry
          marked.DropLogicalOnRetire = true
          if marked.PendingRetire {
            entries[index] = marked
            superseded = true
            index++
            continue
          }
          if entry.State == VulkanImageResourceState.UploadPending
            && entry.Upload.Succeeded && !entry.UploadSubmitted{
              marked.PendingRetire = true
              entries[index] = marked
            } else {
              entries[index] = marked
              if !Retire(entry.Id, generation, highestCompletedFence) {
                throw InvalidOperationException("Vulkan image retirement failed")
              }
            }
          superseded = true
        }
      index++
    }
    if superseded {
      Collect(highestCompletedFence)
    }
  }

  private func DiscardUnpublishedOlderSourceVersions(source VulkanResourceSource) {
    var discarded bool
    var index int32 = 0
    while index < entryLimit {
      let entry = entries[index]
      if entry.State != VulkanImageResourceState.Empty
        && !entry.GpuPublished
        && entry.ProviderId == source.ProviderId
        && entry.SourceId == source.SourceId
        && entry.Id.Version < source.Version{
          var marked = entry
          marked.DropLogicalOnRetire = true
          if marked.PendingRetire {
            entries[index] = marked
            discarded = true
            index++
            continue
          }
          if entry.State == VulkanImageResourceState.UploadPending
            && entry.Upload.Succeeded && !entry.UploadSubmitted{
              marked.PendingRetire = true
              entries[index] = marked
            } else {
              entries[index] = marked
              if !Retire(marked.Id, generation, highestCompletedFence) {
                throw InvalidOperationException("Vulkan image retirement failed")
              }
            }
          discarded = true
        }
      index++
    }
    if discarded { Collect(highestCompletedFence) }
  }

  private func HasNewerSourceVersion(source VulkanResourceSource) bool {
    var index int32 = 0
    while index < entryLimit {
      let entry = entries[index]
      if entry.State != VulkanImageResourceState.Empty
        && entry.ProviderId == source.ProviderId
        && entry.SourceId == source.SourceId
        && entry.Id.Version > source.Version{
          return true
        }
      index++
    }
    return false
  }

}
