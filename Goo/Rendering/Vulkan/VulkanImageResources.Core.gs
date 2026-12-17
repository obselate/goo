package Goo

import System
import System.Collections.Generic
import System.Numerics

internal enum VulkanImageSamplerMode {
  Nearest;
  Linear;
}

internal enum ImgState {
  Empty;
  Resident;
  UploadPending;
  Retiring;
}

internal data struct DescKey(
  LogicalId uint64, Version uint64, SamplerMode VulkanImageSamplerMode) { }

private data struct DescBinding(
  SamplerId ResourceId, Generation uint64, Slot int32, Token uint64) { }

private data struct DescRetirement(ImageId ResourceId, Slot int32, RetireFence uint64) { }

internal data struct VulkanImageSourceRelease(
  Retired bool, Remaining bool, AwaitsFence bool) { }

internal data struct ImgLogical(
  Id ResourceId, ProviderId uint64, SourceId uint64,
  Bytes VkDeviceSize, PhysicalSlot int32, Cacheable bool) { }

internal data struct ImgEntry {
  var Id ResourceId
  var ProviderId uint64
  var SourceId uint64
  var Width uint32
  var Height uint32
  var Bytes VkDeviceSize
  var ResidentBytes VkDeviceSize
  var MipLevels uint32
  var DemotionSource int32
  var DemotionTarget int32
  var SamplerId ResourceId
  var SamplerMode VulkanImageSamplerMode
  var Cacheable bool
  var State ImgState
  var GpuPublished bool
  var AtlasOwned bool
  var Image VkImage
  var ImageView VkImageView
  var Allocation VulkanMemoryAllocation?
  var External GpuSurfaceFrameLease?
  var ImageLayout VkImageLayout
  var UploadedVersion uint64
  var UploadCompletedRows uint32
  var UploadRowOffset uint32
  var UploadRowCount uint32
  var Upload VulkanUploadReservation
  var UploadRecorded bool
  var UploadSubmitted bool
  var UploadCommandBuffer VkCommandBuffer
  var UploadFence uint64
  var PendingRetire bool
  var DropLogicalOnRetire bool
  var RecordingUseCount int32
  var LastUseFence uint64
  var RetireFence uint64
  var LastTouch uint64
}

internal struct VulkanImageResourceStats {
  internal var Generation uint64
  internal var Capacity int32
  internal var LiveCount int32
  internal var ResidentBytes VkDeviceSize
  internal var DemotionCount uint64
  internal var LiveObjectCount uint64
  internal var DescriptorCapacity int32
  internal var BoundDescriptorCount int32
  internal var RetiringDescriptorCount int32
  internal var HighestCompletedFence uint64
  internal var Upload VulkanUploadRingStats
  internal var Registry VulkanResourceRegistryStats
}

internal data struct VulkanImageResourceLookup {
  var Found bool
  var Renderable bool
  var Id ResourceId
  var Image VkImage
  var ImageView VkImageView
  var DescriptorSet VkDescriptorSet
  var Width uint32
  var Height uint32
  var SamplerId ResourceId
  var SamplerMode VulkanImageSamplerMode
  var UploadedVersion uint64
  var External GpuSurfaceFrameLease?
}

internal data struct VulkanResourceSource {
  var ProviderId uint64
  var SourceId uint64
  var Version uint64
  var Bytes VkDeviceSize

  internal prop IsValid bool {
    get -> ProviderId != 0uL && SourceId != 0uL && Version != 0uL && Bytes != 0uL
  }
}

internal data struct VulkanLogicalResource {
  var Id ResourceId
  var Source VulkanResourceSource
  var Bytes VkDeviceSize
  var Cacheable bool
}

internal data struct VulkanResourceRegistryStats {
  var EntryCount int32
  var LogicalCount int32
  var ResidentCount int32
  var RetiringCount int32
  var LogicalBytes VkDeviceSize
  var ResidentBytes VkDeviceSize
  var RetiredBytes VkDeviceSize
  var LogicalSourceBytes VkDeviceSize
}

internal unsafe partial class VulkanImageResources : IDisposable, VulkanGpuCache {
  private const MaxCapacity int32 = 1048576
  private const MaxStagingBytes VkDeviceSize = 4294967295uL
  private const LayoutUndef VkImageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
  private const LayoutRead VkImageLayout = VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL
  private const LayoutXDst VkImageLayout = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL
  private const LayoutXSrc VkImageLayout = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL
  private const ColorMask uint32 = uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT)

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let diagnostics VulkanDiagnostics?
  private let objectAccounting VulkanObjectAccounting?
  private let uploadRing VulkanUploadRing
  private let exactIndex Dictionary[uint64, int32]
  private let logicalIndexMap Dictionary[uint64, int32]
  private let boundDescriptors Dictionary[DescKey, DescBinding]
  private let retiringDescriptors List[DescRetirement] = List[DescRetirement]()
  private let descriptorPools List[VkDescriptorPool] = List[VkDescriptorPool]()
  private let stagingGate object = Object()
  private let stagingMaxBytes VkDeviceSize
  private var stagingCapBytes VkDeviceSize
  private var stagingBuffer VkBuffer
  private var stagingAllocation VulkanMemoryAllocation? = nil
  private var capacity int32
  private var descriptorCapacity int32
  private var logicalStats VulkanResourceRegistryStats
  private var entries []ImgEntry
  private var entryLimit int32
  private var logicalRecords []ImgLogical
  private var descriptorSets []VkDescriptorSet
  private var freeDescriptorSlots []int32
  private var freeDescriptorCount int32
  private var curRefCounts []int32
  private var descSetLayout VkDescriptorSetLayout
  private var trackedDescSets int32
  private var nearSampler VkSampler
  private var linSampler VkSampler
  private var generation uint64
  private var genLastUseFence uint64
  private var highestCompletedFence uint64
  private var nextTouch uint64 = 1uL
  private var compileTouch uint64 = uint64.MaxValue
  private var liveCount int32
  private var residentBytes VkDeviceSize
  private var refusedRelGen uint64
  private var refusedBytes VkDeviceSize
  private var refusedChainRelGen uint64
  private var refusedChainBytes VkDeviceSize
  private var refusedDemand VkDeviceSize
  private var priorRefusedDemand VkDeviceSize
  private var demotedChainBytes VkDeviceSize
  private var demotionCount uint64
  private var extFrameCount int32
  private var extSlots List[int32]?
  private var disposed bool

  internal prop Generation uint64 { get -> generation }
  internal prop DescriptorSetLayout VkDescriptorSetLayout { get -> descSetLayout }

  internal prop DemotionPending bool {
    get {
      for i in 0 ... entryLimit {
        if entries[i].DemotionSource != 0 || entries[i].DemotionTarget != 0 { return true }
      }
      return false
    }
  }

  internal prop Stats VulkanImageResourceStats {
    get -> VulkanImageResourceStats{
      Generation: generation, Capacity: capacity, LiveCount: liveCount, ResidentBytes: residentBytes,
      DemotionCount: demotionCount, LiveObjectCount: LiveHandleCount(), DescriptorCapacity: descriptorCapacity,
      BoundDescriptorCount: boundDescriptors.Count, RetiringDescriptorCount: retiringDescriptors.Count,
      HighestCompletedFence: highestCompletedFence, Upload: uploadRing.Stats, Registry: logicalStats,
    }
  }

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, nativeAllocator VulkanMemoryAllocator,
    imageCapacity int32, logicalResourceCapacity int32,
    stagingInitialBytes VkDeviceSize, maximumStagingBytes VkDeviceSize,
    uploadRangeCapacity int32, nativeDiagnostics VulkanDiagnostics?,
    initialGeneration uint64, nativeObjectAccounting VulkanObjectAccounting?) {
    if nativeDevice == VkDevice.Null { throw ArgumentException("Vulkan device is null", "nativeDevice") }
    if imageCapacity <= 0 || imageCapacity > MaxCapacity {
      throw ArgumentOutOfRangeException("imageCapacity")
    }
    if logicalResourceCapacity < imageCapacity || logicalResourceCapacity > MaxCapacity {
      throw ArgumentOutOfRangeException("logicalResourceCapacity")
    }
    if stagingInitialBytes == 0uL || stagingInitialBytes > MaxStagingBytes
      || maximumStagingBytes < stagingInitialBytes || maximumStagingBytes > MaxStagingBytes {
      throw ArgumentOutOfRangeException("stagingInitialBytes")
    }
    if uploadRangeCapacity <= 0 || uploadRangeCapacity > MaxCapacity {
      throw ArgumentOutOfRangeException("uploadRangeCapacity")
    }
    if initialGeneration == 0uL { throw ArgumentOutOfRangeException("initialGeneration") }
    device = nativeDevice
    dispatch = nativeDispatch
    allocator = nativeAllocator
    diagnostics = nativeDiagnostics
    objectAccounting = nativeObjectAccounting
    capacity = imageCapacity
    stagingCapBytes = stagingInitialBytes
    stagingMaxBytes = maximumStagingBytes
    entries = [imageCapacity]ImgEntry
    logicalRecords = [logicalResourceCapacity]ImgLogical
    exactIndex = Dictionary[uint64, int32](imageCapacity)
    logicalIndexMap = Dictionary[uint64, int32](logicalResourceCapacity)
    descriptorCapacity = imageCapacity * 2
    descriptorSets = [descriptorCapacity]VkDescriptorSet
    freeDescriptorSlots = [descriptorCapacity]int32
    boundDescriptors = Dictionary[DescKey, DescBinding](descriptorCapacity)
    curRefCounts = [imageCapacity]int32
    generation = initialGeneration
    uploadRing = VulkanUploadRing(stagingInitialBytes, uploadRangeCapacity, initialGeneration)
    try { CreateGen() } catch (_ Exception) {
      DestroyGen()
      DestroyStaging()
      uploadRing.Dispose()
      rethrow
    }
  }

  internal func SetGeneration(nextGeneration uint64, completedFence uint64) {
    EnsureOpen()
    if nextGeneration == 0uL || nextGeneration <= generation {
      throw ArgumentOutOfRangeException("nextGeneration")
    }
    Collect(completedFence)
    if highestCompletedFence < genLastUseFence {
      throw InvalidOperationException("Vulkan image generation is still in use")
    }
    for e in entries {
      if e.State == ImgState.Retiring && e.RetireFence > highestCompletedFence {
        throw InvalidOperationException("Vulkan image retirement is still in flight")
      }
      if e.RecordingUseCount != 0 || e.PendingRetire {
        throw InvalidOperationException("Vulkan image recording reservation is still active")
      }
    }
    for r in retiringDescriptors {
      if r.RetireFence > highestCompletedFence {
        throw InvalidOperationException("Vulkan image descriptor retirement is still in flight")
      }
    }
    let up = uploadRing.Stats
    if up.ActiveRanges != 0 || up.SubmittedRanges != 0 {
      throw InvalidOperationException("Vulkan image uploads are still in flight")
    }
    try {
      ValidateLogicalAttachments()
      DestroyGpu()
      DetachLogical()
      Array.Clear(curRefCounts, 0, curRefCounts.Length)
      uploadRing.SetGeneration(nextGeneration)
      generation = nextGeneration
      genLastUseFence = 0uL
      highestCompletedFence = 0uL
      CreateGen()
    } catch (_ Exception) {
      Array.Clear(curRefCounts, 0, curRefCounts.Length)
      DestroyGen()
      DestroyStaging()
      uploadRing.Dispose()
      ClearLogical()
      disposed = true
      rethrow
    }
  }

  internal func DisposeAfterDeviceLoss() {
    if disposed { return }
    disposed = true
    try { DestroyGpu() } catch (_ Exception) { }
    try { DestroyStaging() } catch (_ Exception) { }
    try { uploadRing.Dispose() } catch (_ Exception) { }
    ResetDisposed(true)
  }

  public func Dispose() {
    if disposed { return }
    Collect(highestCompletedFence)
    let err = "Vulkan image resources still have in-flight work"
    if highestCompletedFence < genLastUseFence { throw InvalidOperationException(err) }
    for e in entries {
      if e.State == ImgState.UploadPending || e.State == ImgState.Retiring
        || e.RecordingUseCount != 0 || e.PendingRetire
        || e.LastUseFence > highestCompletedFence || e.RetireFence > highestCompletedFence
        || (e.UploadSubmitted && e.UploadFence > highestCompletedFence) {
        throw InvalidOperationException(err)
      }
    }
    for r in retiringDescriptors {
      if r.RetireFence > highestCompletedFence { throw InvalidOperationException(err) }
    }
    disposed = true
    DestroyGpu()
    DestroyStaging()
    uploadRing.Dispose()
    ResetDisposed(false)
  }

  private func ResetDisposed(clearGen bool) {
    ClearLogical()
    Array.Clear(curRefCounts, 0, curRefCounts.Length)
    Array.Clear(entries, 0, entries.Length)
    exactIndex.Clear()
    liveCount = 0
    residentBytes = 0uL
    if let d = diagnostics {
      d.SetCounter(VulkanCounterId.ImageResidentBytes, 0uL)
      d.SetCounter(VulkanCounterId.ImageLiveObjectCount, 0uL)
    }
    if clearGen {
      entryLimit = 0
      generation = 0uL
      genLastUseFence = 0uL
      highestCompletedFence = 0uL
      nextTouch = 0uL
    }
  }

  private func CreateGen() {
    descSetLayout = VulkanDescriptorFactory.CreateSingleBindingLayout(device, dispatch,
      objectAccounting, VkConstants.VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER,
      uint32(VkConstants.VK_SHADER_STAGE_FRAGMENT_BIT))
    try {
      CreateDescBlock(descriptorCapacity, 0)
      PushFreeRange(descriptorCapacity - 1, 0)
    } catch (_ Exception) {
      DestroyGen()
      rethrow
    }
    nearSampler = VulkanImageFactory.CreateSampler(device, dispatch, objectAccounting,
      VkConstants.VK_FILTER_NEAREST, VkConstants.VK_SAMPLER_MIPMAP_MODE_NEAREST,
      0.0F, "vkCreateSampler failed")
    linSampler = VulkanImageFactory.CreateSampler(device, dispatch, objectAccounting,
      VkConstants.VK_FILTER_LINEAR, VkConstants.VK_SAMPLER_MIPMAP_MODE_LINEAR,
      VkConstants.VK_LOD_CLAMP_NONE, "vkCreateSampler failed")
  }

  private func CreateDescBlock(count int32, off int32) {
    if count <= 0 || off < 0 || off > descriptorCapacity - count {
      throw ArgumentOutOfRangeException("setCount")
    }
    let sets = [count]VkDescriptorSet
    var alloc VulkanDescriptorAllocation
    fixed sp * VkDescriptorSet = sets {
      alloc = VulkanImageFactory.AllocateCombinedSamplers(
        device, dispatch, objectAccounting, descSetLayout, count, sp)
    }
    descriptorPools.Add(alloc.Pool)
    Array.Copy(sets, 0, descriptorSets, off, count)
    if objectAccounting != nil { trackedDescSets += int32(alloc.SetCount) }
  }

  private func EnsureStaging(reqBytes VkDeviceSize) {
    let demand = Math.Min(reqBytes, stagingMaxBytes)
    if stagingBuffer != VkBuffer.Null && stagingAllocation != nil && stagingCapBytes >= demand { return }
    lock (stagingGate) {
      if stagingBuffer != VkBuffer.Null && stagingAllocation != nil && stagingCapBytes >= demand { return }
      if (stagingBuffer != VkBuffer.Null) != (stagingAllocation != nil) {
        throw InvalidOperationException("Vulkan image staging state is incomplete")
      }
      if uploadRing.Stats.ActiveRanges == 0 && stagingCapBytes < demand {
        var grown = stagingCapBytes
        while grown < demand { grown = grown > stagingMaxBytes / 2uL ? stagingMaxBytes : grown * 2uL }
        let cr = AllocStaging(grown)
        try { uploadRing.GrowCapacity(grown) } catch (_ Exception) {
          ReleaseStaging(cr.Buffer, cr.Allocation)
          rethrow
        }
        let (oldB, oldA) = (stagingBuffer, stagingAllocation)
        stagingBuffer = cr.Buffer
        stagingAllocation = cr.Allocation
        stagingCapBytes = grown
        if let a = oldA { ReleaseStaging(oldB, a) }
      } else if stagingBuffer == VkBuffer.Null {
        try {
          let cr = AllocStaging(stagingCapBytes)
          stagingBuffer = cr.Buffer
          stagingAllocation = cr.Allocation
        } catch (_ Exception) {
          DestroyStaging()
          rethrow
        }
      }
    }
  }

  private func AllocStaging(bytes VkDeviceSize) VulkanBufferCreation ->
    VulkanBufferFactory.CreateMapped(device, dispatch, allocator, objectAccounting, bytes,
      uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_SRC_BIT), VulkanMemoryPolicy.HostVisibleCoherentCached)

  private func AllocDeviceImage(idx int32, w uint32, h uint32, mips uint32,
    usage VkImageUsageFlags) VulkanImageCreation {
    let c = VulkanImageFactory.Create2D(device, dispatch, allocator, objectAccounting,
      VkExtent2D{ width: w, height: h }, VkConstants.VK_FORMAT_R8G8B8A8_UNORM, usage,
      ColorMask, VulkanMemoryPolicy.DeviceLocalRequired, VulkanMemoryOwnerKind.Image, mips)
    allocator.Track(c.Allocation, this, idx)
    return c
  }

  private func AttachEntry(idx int32, logIdx int32, e ImgEntry,
    src VulkanResourceSource, cacheable bool) {
    CommitLogical(logIdx, idx, e.Id, e.Bytes, src, cacheable)
    entries[idx] = e
    IndexSlot(exactIndex, e.Id, idx)
    if idx >= entryLimit { entryLimit = idx + 1 }
    liveCount++
    residentBytes += e.ResidentBytes
  }

  private func CreateImage(idx int32, id ResourceId, w uint32, h uint32, bytes VkDeviceSize,
    src VulkanResourceSource, cacheable bool, smpId ResourceId, mode VulkanImageSamplerMode, mips uint32) {
    let logIdx = PrepLogical(id, src)
    let usage = uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT)
      | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT) | uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT)
    let c = AllocDeviceImage(idx, w, h, mips, usage)
    AttachEntry(idx, logIdx, ImgEntry{
      Id: id, ProviderId: src.ProviderId, SourceId: src.SourceId, Width: w, Height: h, Bytes: bytes,
      ResidentBytes: ResidentImageBytes(w, h, mips), MipLevels: mips, SamplerId: smpId, SamplerMode: mode,
      Cacheable: cacheable, State: ImgState.Resident, Image: c.Image, ImageView: c.ImageView,
      Allocation: c.Allocation, ImageLayout: LayoutUndef, LastTouch: TouchValue(),
    }, src, cacheable)
  }

  private func DemoteChains(bytes VkDeviceSize) {
    refusedDemand += bytes
    var covered = 0uL
    for p in 0 ... entryLimit {
      if entries[p].DemotionTarget != 0 { covered += entries[p].ResidentBytes - entries[p].Bytes }
    }
    var i = 0
    while covered < refusedDemand && i < entryLimit {
      let c = entries[i]
      if c.MipLevels > 1u && c.DemotionTarget == 0 && c.State == ImgState.Resident
        && c.GpuPublished && !c.PendingRetire && curRefCounts[i] > 0 {
        if !DemoteChain(i) { return }
        covered += c.ResidentBytes - c.Bytes
      }
      i++
    }
  }

  private func DemoteChain(source int32) bool {
    let idx = EnsureEmptyIndex()
    let c = entries[source]
    try {
      let cr = AllocDeviceImage(idx, c.Width, c.Height, 1u,
        uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT) | uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT))
      entries[idx] = ImgEntry{
        Width: c.Width, Height: c.Height, Bytes: c.Bytes, ResidentBytes: c.Bytes, MipLevels: 1u,
        DemotionSource: source + 1, State: ImgState.Resident, Image: cr.Image,
        ImageView: cr.ImageView, Allocation: cr.Allocation, ImageLayout: LayoutUndef,
      }
    } catch (_ VulkanMemoryPressureException) { return false }
    entries[source].DemotionTarget = idx + 1
    if idx >= entryLimit { entryLimit = idx + 1 }
    liveCount++
    residentBytes += c.Bytes
    demotionCount++
    return true
  }

  private func LayoutStage(l VkImageLayout, src bool, out stage VkPipelineStageFlags2,
    out acc VkAccessFlags2) {
    if l == LayoutUndef {
      stage = VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT
      acc = VkConstants.VK_ACCESS_2_NONE
    } else if l == LayoutRead {
      stage = VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT
      acc = src ? VkConstants.VK_ACCESS_2_NONE : VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT
    } else if l == LayoutXSrc {
      stage = VkConstants.VK_PIPELINE_STAGE_2_ALL_TRANSFER_BIT
      acc = src ? VkConstants.VK_ACCESS_2_NONE : VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT
    } else if l == LayoutXDst {
      stage = VkConstants.VK_PIPELINE_STAGE_2_ALL_TRANSFER_BIT
      acc = VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT
    } else { throw InvalidOperationException("Vulkan image has an unsupported layout") }
  }

  private func Barrier(cmd VkCommandBuffer, img VkImage, sub VkImageSubresourceRange,
    oldL VkImageLayout, newL VkImageLayout, srcRead bool = false) {
    LayoutStage(oldL, true, out var sS, out var sA)
    if srcRead && oldL == LayoutRead { sA = VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT }
    LayoutStage(newL, false, out var dS, out var dA)
    VulkanTransitions.RecordImage(cmd, dispatch.vkCmdPipelineBarrier2, img, sub, oldL, newL, sS, sA, dS, dA)
  }

  internal func RecordDemotionsForBatch(commandBuffer VkCommandBuffer,
    ref targets []int32, out count int32) int32 {
    let baseLvl = VulkanTransitions.ColorSubresourceRange()
    var barriers = 0
    count = 0
    for idx in 0 ... entryLimit {
      var target = entries[idx]
      if target.DemotionSource == 0 || target.State != ImgState.Resident
        || target.UploadRecorded { continue }
      let chain = entries[target.DemotionSource - 1]
      if chain.DemotionTarget != idx + 1 || chain.State != ImgState.Resident
        || chain.PendingRetire { continue }
      ReserveRecording(chain.Id, generation)
      Barrier(commandBuffer, chain.Image, baseLvl, LayoutRead, LayoutXSrc)
      Barrier(commandBuffer, target.Image, baseLvl, LayoutUndef, LayoutXDst)
      let sub = VkImageSubresourceLayers{ aspectMask: ColorMask, layerCount: 1u }
      var reg = VkImageCopy{
        srcSubresource: sub, dstSubresource: sub,
        extent: VkExtent3D{ width: target.Width, height: target.Height, depth: 1u },
      }
      dispatch.vkCmdCopyImage(commandBuffer, chain.Image, LayoutXSrc, target.Image, LayoutXDst, 1u, &reg)
      Barrier(commandBuffer, chain.Image, baseLvl, LayoutXSrc, LayoutRead)
      Barrier(commandBuffer, target.Image, baseLvl, LayoutXDst, LayoutRead)
      barriers += 4
      target.UploadRecorded = true
      target.UploadCommandBuffer = commandBuffer
      entries[idx] = target
      if count == targets.Length { targets = GrowArray(targets, targets.Length, count + 1, 8) }
      targets[count] = idx
      count++
    }
    return barriers
  }

  internal func SubmitDemotionsForBatch(targets []int32, count int32, fence uint64) {
    for i in 0 ... count {
      let idx = targets[i]
      if idx < 0 || idx >= entryLimit { continue }
      var t = entries[idx]
      if t.DemotionSource == 0 || !t.UploadRecorded || t.UploadSubmitted { continue }
      let chain = entries[t.DemotionSource - 1].Id
      if fence == 0uL {
        ReleaseRecording(chain, generation)
        t.UploadRecorded = false
        t.UploadCommandBuffer = VkCommandBuffer.Null
      } else {
        MarkUsed(chain, generation, fence)
        t.UploadSubmitted = true
        t.UploadFence = fence
      }
      entries[idx] = t
    }
  }

  private func CompleteDemotions() {
    for idx in 0 ... entryLimit {
      let t = entries[idx]
      if t.DemotionSource == 0 || t.State != ImgState.Resident
        || (t.UploadRecorded && !t.UploadSubmitted) { continue }
      let src = t.DemotionSource - 1
      let chain = entries[src]
      if chain.DemotionTarget != idx + 1 || chain.State != ImgState.Resident
        || chain.PendingRetire {
        if chain.DemotionTarget == idx + 1 { entries[src].DemotionTarget = 0 }
        var orphan = t
        orphan.State = ImgState.Retiring
        orphan.RetireFence = t.UploadFence
        if let alloc = t.Allocation { allocator.Retire(alloc) }
        entries[idx] = orphan
      } else if t.UploadSubmitted && t.UploadFence <= highestCompletedFence && chain.RecordingUseCount == 0 {
        let logIdx = LogicalIndexForPhysical(src, chain)
        var demoted = chain
        demoted.Image = t.Image
        demoted.ImageView = t.ImageView
        demoted.Allocation = t.Allocation
        demoted.MipLevels = 1u
        demoted.ResidentBytes = chain.Bytes
        demoted.DemotionTarget = 0
        demotedChainBytes += chain.Allocation!!.size - t.Allocation!!.size
        ReserveDescPair(chain.SamplerId, t.ImageView, out var nearB, out var linB)
        let rFence = RetireFence(chain, highestCompletedFence)
        RetireDescs(chain, rFence)
        SetBoundDescs(chain.Id, nearB, linB)
        var retired = chain
        retired.State = ImgState.Retiring
        retired.RetireFence = rFence
        retired.Id = ResourceId{}
        entries[idx] = demoted
        entries[src] = retired
        RemoveSlot(exactIndex, chain.Id, src)
        IndexSlot(exactIndex, demoted.Id, idx)
        curRefCounts[idx] = curRefCounts[src]
        curRefCounts[src] = 0
        logicalRecords[logIdx] = logicalRecords[logIdx] with { PhysicalSlot = idx }
      }
    }
  }

  internal func Collect(completedFence uint64) int32 {
    EnsureOpen()
    if completedFence > highestCompletedFence { highestCompletedFence = completedFence }
    let done = highestCompletedFence
    if uploadRing.Stats.ActiveRanges == 0 && logicalStats.RetiringCount == 0
      && liveCount == logicalStats.ResidentCount && retiringDescriptors.Count == 0 { return 0 }
    var completed = 0
    for i in 0 ... entries.Length {
      var e = entries[i]
      if e.State != ImgState.UploadPending || !e.UploadSubmitted || e.UploadFence > done { continue }
      let rowsDone = e.UploadRowOffset + e.UploadRowCount
      if e.UploadRowCount == 0u || e.UploadRowOffset != e.UploadCompletedRows || rowsDone > e.Height {
        throw InvalidOperationException("Vulkan image upload completion range is invalid")
      }
      let final = rowsDone == e.Height
      e.LastUseFence = Math.Max(e.LastUseFence, e.UploadFence)
      if final { diagnostics?.AddCounter(VulkanCounterId.ImageUploadCompletedCount) }
      if e.PendingRetire && !e.GpuPublished {
        if final { e.UploadedVersion = e.Id.Version }
        e.PendingRetire = false
        e.State = ImgState.Retiring
        if let alloc = e.Allocation { allocator.Retire(alloc) }
      } else if !final { e.State = ImgState.Resident }
      else if e.PendingRetire {
        let logIdx = LogicalIndexForPhysical(i, e)
        RetireDescs(e, e.RetireFence)
        RetireLogical(logIdx)
        e.PendingRetire = false
        e.State = ImgState.Retiring
      } else if !e.GpuPublished { e = PublishCompleted(i, e) }
      else {
        LogicalIndexForPhysical(i, e)
        e.UploadedVersion = e.Id.Version
        e.State = ImgState.Resident
      }
      e.UploadCompletedRows = rowsDone
      ResetUploadAttempt(ref e)
      e.LastTouch = TouchValue()
      entries[i] = e
      completed++
    }
    uploadRing.Collect(done)
    CompleteDemotions()
    var retired = 0
    for i in 0 ... entries.Length {
      let e = entries[i]
      if e.State != ImgState.Retiring || e.RetireFence > done { continue }
      ClearSlot(i, e, e.Id.IsValid ? LogicalIndexForPhysical(i, e) : -1, true)
      diagnostics?.AddCounter(VulkanCounterId.ImageRetirementCount)
      retired++
    }
    CollectRetiringDescs(done)
    return completed + retired
  }

  private func ClearSlot(idx int32, e ImgEntry, logIdx int32, destroy bool) {
    if destroy { DestroyImage(idx, e) }
    if logIdx >= 0 { CompleteLogicalRetirement(logIdx, e) }
    curRefCounts[idx] = 0
    RemoveSlot(exactIndex, e.Id, idx)
    entries[idx] = ImgEntry{}
    liveCount--
    residentBytes -= e.ResidentBytes
  }

  private func PublishCompleted(idx int32, e ImgEntry) ImgEntry {
    let logIdx = LogicalIndexForPhysical(idx, e)
    boundDescriptors.EnsureCapacity(boundDescriptors.Count + 2)
    ReserveDescPair(e.SamplerId, e.ImageView, out var nearB, out var linB)
    SetBoundDescs(e.Id, nearB, linB)
    PublishLogical(logIdx)
    var updated = e
    updated.GpuPublished = true
    updated.UploadedVersion = e.Id.Version
    updated.State = ImgState.Resident
    return updated
  }

  internal func BeginCompile() {
    compileTouch = nextTouch
    priorRefusedDemand = refusedDemand
    refusedDemand = 0uL
  }

  public func EvictionSerial(handle int32) uint64? {
    let e = entries[handle]
    return e.State == ImgState.Resident && e.Cacheable && !e.PendingRetire
      && e.RecordingUseCount == 0 && curRefCounts[handle] == 0
      && e.LastUseFence <= highestCompletedFence && e.LastTouch < compileTouch ? e.LastUseFence : nil
  }

  public func Evict(handle int32) {
    if !Retire(entries[handle].Id, generation, highestCompletedFence) {
      throw InvalidOperationException("Vulkan image eviction candidate did not retire")
    }
    Collect(highestCompletedFence)
    diagnostics?.AddCounter(VulkanCounterId.ImageEvictionCount)
  }

  internal func ReleaseSource(providerId uint64, sourceId uint64) VulkanImageSourceRelease {
    EnsureOpen()
    var (ret, rem, waits) = (false, false, false)
    for i in 0 ... entries.Length {
      let e = entries[i]
      if e.State == ImgState.Empty || e.ProviderId != providerId || e.SourceId != sourceId { continue }
      if e.State == ImgState.Resident && !e.PendingRetire && e.RecordingUseCount == 0
        && curRefCounts[i] == 0 && e.LastUseFence <= highestCompletedFence
        && Retire(e.Id, generation, highestCompletedFence) { ret = true }
      else {
        rem = true
        if curRefCounts[i] == 0 && e.RecordingUseCount == 0 && e.LastUseFence > highestCompletedFence {
          waits = true
        }
      }
    }
    if ret { Collect(highestCompletedFence) }
    return VulkanImageSourceRelease(ret, rem, waits)
  }

  private func ValidIdx(id ResourceId, expGen uint64) int32 ->
    disposed || expGen == 0uL || expGen != generation || !id.IsValid || id.Kind != SceneResourceKind.Image
      ? -1 : FindExactIndex(id)

  internal func AddCurrentReference(id ResourceId, expectedGeneration uint64) bool {
    let idx = ValidIdx(id, expectedGeneration)
    if idx < 0 { return false }
    if curRefCounts[idx] == Int32.MaxValue {
      throw InvalidOperationException("Vulkan image current reference capacity reached")
    }
    curRefCounts[idx]++
    return true
  }

  internal func ReleaseCurrentReference(id ResourceId, expectedGeneration uint64) bool {
    let idx = ValidIdx(id, expectedGeneration)
    if idx < 0 || curRefCounts[idx] == 0 { return false }
    curRefCounts[idx]--
    if curRefCounts[idx] == 0 && entries[idx].PendingRetire && entries[idx].RecordingUseCount == 0 {
      entries[idx].PendingRetire = false
      if !Retire(id, generation, highestCompletedFence) {
        throw InvalidOperationException("Vulkan image retirement failed")
      }
    }
    return true
  }

  internal func PriorRenderableSourceVersion(source VulkanResourceSource, samplerId ResourceId,
    samplerMode VulkanImageSamplerMode) VulkanImageResourceLookup {
    var (best, bestVer) = (-1, 0uL)
    for i in 0 ... entries.Length {
      let e = entries[i]
      if e.State == ImgState.Resident && e.GpuPublished && !e.PendingRetire
        && e.ProviderId == source.ProviderId && e.SourceId == source.SourceId
        && e.Id.Version < source.Version && e.Id.Version > bestVer {
        best = i
        bestVer = e.Id.Version
      }
    }
    return best < 0 ? VulkanImageResourceLookup{} : Lookup(best, samplerId, samplerMode)
  }

  internal func Lookup(id ResourceId, expectedGeneration uint64) VulkanImageResourceLookup {
    let idx = ValidIdx(id, expectedGeneration)
    return idx < 0 ? VulkanImageResourceLookup{} : Lookup(idx, entries[idx].SamplerId, entries[idx].SamplerMode)
  }

  internal func Lookup(id ResourceId, samplerId ResourceId, samplerMode VulkanImageSamplerMode,
    expectedGeneration uint64) VulkanImageResourceLookup {
    if !samplerId.IsValid || samplerId.Kind != SceneResourceKind.Sampler { return VulkanImageResourceLookup{} }
    let idx = ValidIdx(id, expectedGeneration)
    return idx < 0 ? VulkanImageResourceLookup{} : Lookup(idx, samplerId, samplerMode)
  }

  private func Lookup(idx int32, smpId ResourceId, mode VulkanImageSamplerMode) VulkanImageResourceLookup {
    var e = entries[idx]
    let d = DescFor(e, smpId, mode)
    let set = d.Generation == generation && d.Slot >= 0 && d.Slot < descriptorCapacity
      ? descriptorSets[d.Slot] : VkDescriptorSet.Null
    let ok = e.GpuPublished && e.State == ImgState.Resident && e.Image != VkImage.Null
      && e.ImageView != VkImageView.Null && e.UploadedVersion == e.Id.Version && set != VkDescriptorSet.Null
    e.LastTouch = TouchValue()
    entries[idx] = e
    return VulkanImageResourceLookup{
      Found: e.State != ImgState.Empty, Renderable: ok, Id: e.Id, Image: e.Image,
      ImageView: e.ImageView, DescriptorSet: set, Width: e.Width, Height: e.Height, SamplerId: smpId,
      SamplerMode: mode, UploadedVersion: e.UploadedVersion, External: e.External,
    }
  }

  internal func BindDescriptor(commandBuffer VkCommandBuffer, pipelineLayout VkPipelineLayout,
    id ResourceId, expectedGeneration uint64) {
    let idx = RequireEntry(id, expectedGeneration)
    let e = entries[idx]
    BindDescriptor(commandBuffer, pipelineLayout, id, e.SamplerId, e.SamplerMode, expectedGeneration)
  }

  internal func BindDescriptor(commandBuffer VkCommandBuffer, pipelineLayout VkPipelineLayout,
    id ResourceId, samplerId ResourceId, samplerMode VulkanImageSamplerMode, expectedGeneration uint64) {
    let idx = RequireEntry(id, expectedGeneration)
    ValidateSamplerId(samplerId)
    let l = Lookup(idx, samplerId, samplerMode)
    if !l.Renderable { throw InvalidOperationException("Vulkan image upload is not complete") }
    if l.DescriptorSet == VkDescriptorSet.Null {
      throw InvalidOperationException("Vulkan image descriptor is stale")
    }
    var set = l.DescriptorSet
    dispatch.vkCmdBindDescriptorSets(commandBuffer, VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS,
      pipelineLayout, 0u, 1u, &set, 0u, nil)
  }

  private func DestroyImage(idx int32, e ImgEntry) {
    if e.AtlasOwned { return }
    if let f = e.External {
      extSlots?.Remove(idx)
      f.Release()
      return
    }
    var (view, img) = (e.ImageView, e.Image)
    VulkanImageFactory.DestroyImageView(device, dispatch, ref view, objectAccounting, true)
    if img != VkImage.Null {
      VulkanSharedRuntime.EnsureMacCommandBuffersRetired(device,
        Math.Max(e.RetireFence, Math.Max(e.LastUseFence, e.UploadFence)))
      VulkanImageFactory.DestroyImage(device, dispatch, ref img, objectAccounting, true)
    }
    if let alloc = e.Allocation { VulkanImageFactory.ReleaseAllocation(allocator, alloc, true) }
  }

  private func DestroyGpu() {
    for i in 0 ... entries.Length {
      let e = entries[i]
      if e.State != ImgState.Empty || e.ImageView != VkImageView.Null
        || e.Image != VkImage.Null || e.Allocation != nil {
        DestroyImage(i, e)
        entries[i] = ImgEntry{}
      }
    }
    exactIndex.Clear()
    liveCount = 0
    residentBytes = 0uL
    DestroyGen()
  }

  private func DestroyGen() {
    VulkanImageFactory.DestroySampler(device, dispatch, ref nearSampler, objectAccounting, true)
    VulkanImageFactory.DestroySampler(device, dispatch, ref linSampler, objectAccounting, true)
    for pool in descriptorPools {
      var p = pool
      VulkanImageFactory.DestroyDescriptorPool(device, dispatch, ref p, objectAccounting, true)
    }
    descriptorPools.Clear()
    VulkanImageFactory.ReleaseAccounting(objectAccounting, trackedDescSets, true)
    trackedDescSets = 0
    if descSetLayout != VkDescriptorSetLayout.Null {
      let stale = descSetLayout
      descSetLayout = VkDescriptorSetLayout.Null
      try { dispatch.vkDestroyDescriptorSetLayout(device, stale, nil) } catch (_ Exception) { }
      VulkanImageFactory.ReleaseAccounting(objectAccounting, 1, true)
    }
    boundDescriptors.Clear()
    retiringDescriptors.Clear()
    freeDescriptorCount = 0
    Array.Clear(descriptorSets, 0, descriptorSets.Length)
  }

  private func DestroyStaging() {
    let (oldB, oldA) = (stagingBuffer, stagingAllocation)
    stagingBuffer = VkBuffer.Null
    stagingAllocation = nil
    if let a = oldA { ReleaseStaging(oldB, a) }
  }

  private func ReleaseStaging(buf VkBuffer, alloc VulkanMemoryAllocation) {
    var stale = buf
    VulkanImageFactory.DestroyBuffer(device, dispatch, ref stale, objectAccounting, true)
    VulkanImageFactory.ReleaseAllocation(allocator, alloc, true)
  }
}
