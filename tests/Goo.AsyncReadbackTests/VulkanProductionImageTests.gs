package Goo.VulkanTests

import Goo
import System
import System.Threading

internal class VulkanImageE2EContract {
  const Width uint32 = 64u
  const Height uint32 = 64u
  const ImageLogicalId uint64 = 7771uL
  const SamplerLogicalId uint64 = 7772uL
  const OpaqueBackdropColor uint32 = 0x204080FFu
}

internal func VulkanImageResourceId() ResourceId -> ResourceId {
  Kind: SceneResourceKind.Image, LogicalId: VulkanImageE2EContract.ImageLogicalId, Version: 2uL,
}

internal func VulkanImageSamplerId() ResourceId -> ResourceId {
  Kind: SceneResourceKind.Sampler, LogicalId: VulkanImageE2EContract.SamplerLogicalId, Version: 1uL,
}

private func BuildVulkanImageScene(frame SceneFrame, sampling uint32) {
  frame.ResetForReuse()
  frame.BeginChunk(0x494D414745454E44uL, 1uL, ConservativeBounds{
    X: 0.0F, Y: 0.0F, Width: float32(VulkanImageE2EContract.Width), Height: float32(VulkanImageE2EContract.Height),
  }, true)
  frame.AddSolidBox(SolidBoxRecord{
    Bounds: ConservativeBounds{ X: 40.0F, Y: 16.0F, Width: 4.0F, Height: 16.0F },
    Color: VulkanImageE2EContract.OpaqueBackdropColor, Opacity: 1.0F, TransformIndex: -1,
  })
  frame.AddCachedImage(CachedImageRefRecord{
    Bounds: ConservativeBounds{ X: 16.0F, Y: 16.0F, Width: 32.0F, Height: 32.0F },
    ImageId: VulkanImageResourceId(), SamplerId: VulkanImageSamplerId(),
    SourceX: 0.0F, SourceY: 0.0F, SourceWidth: 1.0F, SourceHeight: 1.0F,
    Opacity: 1.0F, Sampling: sampling, TransformIndex: -1,
  })
  frame.EndChunk()
}

private func VulkanImageNearRegion(pixels []uint8, width uint32, x int32, y int32,
  regionWidth int32, regionHeight int32, r int32, g int32, b int32, a int32, tolerance int32) bool {
  for cy in y ... y + regionHeight {
    for cx in x ... x + regionWidth {
      let off = (cy * int32(width) + cx) * 4
      if Math.Abs(int32(pixels[off]) - r) > tolerance
        || Math.Abs(int32(pixels[off + 1]) - g) > tolerance
        || Math.Abs(int32(pixels[off + 2]) - b) > tolerance
        || Math.Abs(int32(pixels[off + 3]) - a) > tolerance {
        return false
      }
    }
  }
  return true
}

private func VerifyVulkanImageReadback(pixels []uint8, width uint32, height uint32, linear bool) bool {
  if width < VulkanImageE2EContract.Width || height < VulkanImageE2EContract.Height { return false }
  if !VulkanImageNearRegion(pixels, width, 0, 0, 16, 64, 0, 0, 0, 0, 0)
    || !VulkanImageNearRegion(pixels, width, 48, 0, 16, 64, 0, 0, 0, 0, 0)
    || !VulkanImageNearRegion(pixels, width, 16, 0, 32, 16, 0, 0, 0, 0, 0)
    || !VulkanImageNearRegion(pixels, width, 16, 48, 32, 16, 0, 0, 0, 0, 0) {
    return false
  }
  if linear {
    return VulkanImageNearRegion(pixels, width, 16, 16, 8, 8, 0, 0, 255, 255, 4)
      && VulkanImageNearRegion(pixels, width, 16, 40, 8, 8, 0, 255, 0, 255, 4)
      && VulkanImageNearRegion(pixels, width, 40, 40, 8, 8, 0, 0, 0, 0, 0)
      && VulkanImageNearRegion(pixels, width, 44, 16, 4, 8, 128, 64, 0, 128, 4)
      && VulkanImageNearRegion(pixels, width, 40, 16, 4, 8, 144, 96, 64, 255, 4)
  }
  return VulkanImageNearRegion(pixels, width, 16, 16, 15, 15, 0, 0, 255, 255, 4)
    && VulkanImageNearRegion(pixels, width, 16, 33, 15, 15, 0, 255, 0, 255, 4)
    && VulkanImageNearRegion(pixels, width, 33, 33, 15, 15, 0, 0, 0, 0, 0)
    && VulkanImageNearRegion(pixels, width, 33, 16, 7, 15, 128, 64, 0, 128, 4)
    && VulkanImageNearRegion(pixels, width, 44, 16, 4, 15, 128, 64, 0, 128, 4)
    && VulkanImageNearRegion(pixels, width, 40, 16, 4, 15, 144, 96, 64, 255, 4)
}

private func VulkanImageReadbackDigest(pixels []uint8, width uint32, height uint32) uint64 {
  var hash uint64 = 14695981039346656037uL
  for y in 0 ... int32(VulkanImageE2EContract.Height) {
    for x in 0 ... int32(VulkanImageE2EContract.Width) {
      let off = (y * int32(width) + x) * 4
      for c in 0 ... 4 { hash = (hash ^ uint64(pixels[off + c])) * 1099511628211uL }
    }
  }
  return hash
}

internal data struct VulkanProductionImageTestResult {
  var Logical VulkanLogicalResource
  var Generation uint64
  var NearestDigest uint64
  var LinearDigest uint64
  var PlateauHandles uint64
  var PlateauResidentAllocations uint64
  var PlateauResidentBytes VkDeviceSize
  var RetainedHandles uint64
  var ReleasedHandles uint64
  var RetainedLiveAllocations uint64
  var ReleasedLiveAllocations uint64
  var PreflightHandles uint64
  var PreflightReleasedHandles uint64
  var PreflightLiveAllocations uint64
  var PreflightReleasedLiveAllocations uint64
  var PreflightLiveBytes VkDeviceSize
  var PreflightReleasedLiveBytes VkDeviceSize
}

private func VulkanProductionImagePixels() []uint8 -> []uint8 {
  uint8(0), uint8(0), uint8(255), uint8(255),
  uint8(128), uint8(64), uint8(0), uint8(128),
  uint8(0), uint8(255), uint8(0), uint8(255),
  uint8(0), uint8(0), uint8(0), uint8(0),
}

private func VulkanProductionImageSource() VulkanResourceSource -> VulkanResourceSource {
  ProviderId: 9911uL,
  SourceId: VulkanImageE2EContract.ImageLogicalId,
  Version: 2uL,
  Bytes: 16uL,
}

private func VulkanProductionImageUploadStatsEqual(
  first VulkanUploadRingStats,
  second VulkanUploadRingStats) bool -> first.Capacity == second.Capacity
  && first.UsedBytes == second.UsedBytes
  && first.FreeBytes == second.FreeBytes
  && first.ActiveRanges == second.ActiveRanges
  && first.SubmittedRanges == second.SubmittedRanges

private func VulkanProductionImageAwaitAcceptedSubmit(
  window Window,
  baseline VulkanFrameSubmissionTestSnapshot) {
    let deadline = Environment.TickCount64 + 5000L
    var current = WindowReadbackTestFixture.FrameSubmissions(window)
    while current.Slot0Serial == baseline.Slot0Serial
      && current.Slot1Serial == baseline.Slot1Serial
      && Environment.TickCount64 < deadline{
        VulkanProductionReadbackFixture.PollQueueCompletion(window)
        Thread.Yield()
        current = WindowReadbackTestFixture.FrameSubmissions(window)
      }
    if current.Slot0Serial == baseline.Slot0Serial
      && current.Slot1Serial == baseline.Slot1Serial{
        throw InvalidOperationException("Vulkan production image upload submission was not accepted")
      }
  }

private func VulkanProductionImageSubmitWithoutCollection(window Window) uint64 {
  let baseline = WindowReadbackTestFixture.FrameSubmissions(window)
  let acceptedBefore = VulkanProductionReadbackFixture.AcceptedSubmissionSerial(window)
  WindowReadbackTestFixture.RuntimeHoldNextQueueSubmit(window)
  var released bool
  try {
    WindowReadbackTestFixture.ForceRenderNonblocking(window, 0.0)
    if !WindowReadbackTestFixture.RuntimeWaitForHeldQueueCall(window, 2000) {
      throw InvalidOperationException("Vulkan production image upload did not reach the held submit")
    }
    WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
    released = true
    VulkanProductionImageAwaitAcceptedSubmit(window, baseline)
    let accepted = VulkanProductionReadbackFixture.AcceptedSubmissionSerial(window)
    if accepted <= acceptedBefore {
      throw InvalidOperationException("Vulkan production image global submission serial did not advance")
    }
    return accepted
  } finally {
    if !released {
      WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
    }
  }
}

private unsafe func VulkanProductionImageQueueUpload(
  batch VulkanUploadBatch,
  id ResourceId,
  pixels []uint8,
  generation uint64) {
    fixed source * uint8 = pixels{
      if !batch.Stage(id, source, uint64(pixels.Length), generation) {
        throw InvalidOperationException("Vulkan production image upload did not queue")
      }
    }
  }

private func VulkanProductionImageCompleteUpload(
  window Window,
  resources VulkanImageResources,
  generation uint64,
  descriptorRetry bool = false) {
    let acceptedBefore = VulkanProductionReadbackFixture.AcceptedSubmissionSerial(window)
    WindowReadbackTestFixture.ForceRender(window, 0.0)
    WindowReadbackTestFixture.DrainWindowQueue(window, 2000)
    let accepted = VulkanProductionReadbackFixture.AcceptedSubmissionSerial(window)
    if accepted <= acceptedBefore {
      throw InvalidOperationException("Vulkan production image upload submission serial did not advance")
    }
    let completed = AwaitVulkanProductionSubmission(window, accepted)
    if completed == 0uL {
      throw InvalidOperationException("Vulkan production image upload did not complete")
    }
    let collected = if descriptorRetry {
      resources.CollectAfterDescriptorRetryForTest(VulkanImageResourceId(), completed)
    } else {
      resources.Collect(completed)
    }
    if collected <= 0 {
      throw InvalidOperationException("Vulkan production image upload did not complete")
    }
    let lookup = resources.Lookup(VulkanImageResourceId(), generation)
    if !lookup.Found || !lookup.Renderable {
      throw InvalidOperationException("Vulkan production image is not renderable")
    }
  }

private func VulkanProductionImageVerify(result VulkanReadbackResult, linear bool) uint64 {
  if !VerifyVulkanImageReadback(result.Pixels, result.Width, result.Height, linear) {
    throw InvalidOperationException("Vulkan production sampled image pixels are invalid")
  }
  return VulkanImageReadbackDigest(result.Pixels, result.Width, result.Height)
}

private func VulkanProductionImageVerifyEmpty(result VulkanReadbackResult) {
  let byteCount = int32(result.RowBytes) * int32(result.Height)
  for index in 0 ... byteCount {
    if result.Pixels[index] != uint8(0) {
      throw InvalidOperationException("Vulkan production empty image frame is not transparent")
    }
  }
}

private func VulkanProductionImageLogicalResource(
  resources VulkanImageResources) VulkanLogicalResource{
    let count = resources.Stats.Registry.LogicalCount
    if count <= 0 {
      throw InvalidOperationException("Vulkan production logical image source is unavailable")
    }
    let logical = [count]VulkanLogicalResource
    let copied = resources.CopyLogicalResourcesForTest(logical)
    var index int32 = 0
    while index < copied {
      let candidate = logical[index]
      if candidate.Id.Kind == SceneResourceKind.Image
        && candidate.Id.LogicalId == VulkanImageE2EContract.ImageLogicalId
        && candidate.Id.Version == 2uL {
          return candidate
        }
      index++
    }
    throw InvalidOperationException("Vulkan production logical image source copy failed")
  }

private func VulkanProductionImageRegister(
  resources VulkanImageResources,
  logical VulkanLogicalResource,
  samplerMode VulkanImageSamplerMode) {
    let registration = resources.RegisterImage(
      logical.Id,
      2u,
      2u,
      logical.Source,
      logical.Cacheable,
      VulkanImageSamplerId(),
      samplerMode)
    if !registration.Found {
      throw InvalidOperationException("Vulkan production image registration failed")
    }
  }

private func VulkanProductionTinyLogical(
  logicalId uint64,
  cacheable bool) VulkanLogicalResource{
    let id = ResourceId{
      Kind: SceneResourceKind.Image,
      LogicalId: logicalId,
      Version: 1uL,
    }
    return VulkanLogicalResource{
      Id: id,
      Source: VulkanResourceSource{
        ProviderId: 9921uL,
        SourceId: logicalId,
        Version: 1uL,
        Bytes: 16uL,
      },
      Bytes: 16uL,
      Cacheable: cacheable,
    }
  }

private func VulkanProductionImageGrowthAndFailure(
  resources VulkanImageResources,
  allocator VulkanMemoryAllocator) {
    let allocatorBefore = allocator.Counters
    let tiny = resources.CreateTinyForTest()
    try {
      let initialStats = tiny.Stats
      let initialAllocator = allocator.Counters
      let invalid = VulkanProductionTinyLogical(9920uL, false)
      var invalidRejected bool
      try {
        var source = invalid.Source
        source.ProviderId = 0uL
        tiny.RegisterImage(invalid.Id, 2u, 2u, source, false,
          VulkanImageSamplerId(), VulkanImageSamplerMode.Nearest)
      } catch (error ArgumentException) {
        invalidRejected = true
      }
      if !invalidRejected || !initialStats.Equals(tiny.Stats)
        || !initialAllocator.Equals(allocator.Counters) {
          throw InvalidOperationException("Vulkan production invalid image registration changed state")
        }

      let first = VulkanProductionTinyLogical(9922uL, false)
      let second = VulkanProductionTinyLogical(9923uL, true)
      let replacement = VulkanProductionTinyLogical(9924uL, true)
      VulkanProductionImageRegister(tiny, first, VulkanImageSamplerMode.Nearest)
      VulkanProductionImageRegister(tiny, second, VulkanImageSamplerMode.Nearest)
      if tiny.Stats.Capacity != 2 || tiny.LogicalCapacityForTest != 2 {
        throw InvalidOperationException("Vulkan production image capacity did not grow")
      }
      if !tiny.Retire(first.Id, tiny.Generation, 0uL) || tiny.Collect(0uL) <= 0 {
        throw InvalidOperationException("Vulkan production image hole did not retire")
      }
      VulkanProductionImageRegister(tiny, replacement, VulkanImageSamplerMode.Nearest)
      let stats = tiny.Stats
      let logical = [2]VulkanLogicalResource
      if tiny.CopyLogicalResourcesForTest(logical) != 2
        || stats.Capacity != 2 || tiny.LogicalCapacityForTest != 2
        || logical[0].Id.LogicalId != replacement.Id.LogicalId
        || logical[1].Id.LogicalId != second.Id.LogicalId
        || stats.LiveCount != 2 || stats.ResidentBytes != 40uL
        || stats.Registry.EntryCount != 2 || stats.Registry.LogicalCount != 2
        || stats.Registry.ResidentCount != 0 || stats.Registry.RetiringCount != 0
        || stats.Registry.LogicalBytes != 32uL
        || stats.Registry.LogicalSourceBytes != 32uL {
          throw InvalidOperationException("Vulkan production image holes were not reused")
        }
      let column = VulkanProductionTinyLogical(9925uL, true)
      let row = VulkanProductionTinyLogical(9926uL, true)
      var columnSource = column.Source
      var rowSource = row.Source
      columnSource.Bytes = 32uL
      rowSource.Bytes = 32uL
      if !tiny.RegisterImage(column.Id, 1u, 8u, columnSource, true,
          VulkanImageSamplerId(), VulkanImageSamplerMode.Linear).Found
        || !tiny.RegisterImage(row.Id, 8u, 1u, rowSource, true,
          VulkanImageSamplerId(), VulkanImageSamplerMode.Linear).Found
        || tiny.Stats.ResidentBytes != 160uL {
          throw InvalidOperationException("Vulkan production thin image mip chains were not counted")
        }
    } finally {
      tiny.Dispose()
    }
    let allocatorAfter = allocator.Counters
    if tiny.Stats.LiveObjectCount != 0uL
      || allocatorAfter.liveAllocations != allocatorBefore.liveAllocations
      || allocatorAfter.liveBytes != allocatorBefore.liveBytes
      || allocatorAfter.retiredAllocations != allocatorBefore.retiredAllocations
      || allocatorAfter.retiredBytes != allocatorBefore.retiredBytes{
        throw InvalidOperationException("Vulkan production image growth leaked memory")
      }
  }

private func VulkanProductionImageLogicalBudget(
  resources VulkanImageResources,
  allocator VulkanMemoryAllocator) {
    let allocatorBefore = allocator.Counters
    let tiny = resources.CreateTinyForTest()
    try {
      let images = [8]VulkanLogicalResource
      for index in 0 ... images.Length {
        let image = VulkanProductionTinyLogical(9930uL + uint64(index), true)
        images[index] = image
        VulkanProductionImageRegister(tiny, image, VulkanImageSamplerMode.Nearest)
      }
      if tiny.Stats.Registry.LogicalSourceBytes != 128uL || tiny.LogicalCapacityForTest != 8 {
        throw InvalidOperationException("Vulkan logical image registry was not filled")
      }
      if !tiny.Retire(images[0].Id, tiny.Generation, 0uL) || tiny.Collect(0uL) <= 0 {
        throw InvalidOperationException("Vulkan cacheable image did not detach")
      }
      VulkanProductionImageRegister(tiny, images[0], VulkanImageSamplerMode.Nearest)
      if !tiny.Retire(images[1].Id, tiny.Generation, 0uL) || tiny.Collect(0uL) <= 0 {
        throw InvalidOperationException("Vulkan cacheable image did not detach for replacement")
      }
      let replacement = VulkanProductionTinyLogical(9938uL, true)
      let beforeInvalid = tiny.Stats
      var invalidSource = replacement.Source
      invalidSource.ProviderId = 0uL
      var invalidRejected bool
      try {
        tiny.RegisterImage(replacement.Id, 2u, 2u, invalidSource, true,
          VulkanImageSamplerId(), VulkanImageSamplerMode.Nearest)
      } catch (error ArgumentException) {
        invalidRejected = true
      }
      if !invalidRejected || !beforeInvalid.Equals(tiny.Stats) {
        throw InvalidOperationException("Vulkan invalid image changed saturated registry state")
      }
      VulkanProductionImageRegister(tiny, replacement, VulkanImageSamplerMode.Nearest)
      let logical = [8]VulkanLogicalResource
      let copied = tiny.CopyLogicalResourcesForTest(logical)
      if copied != 8 || tiny.LogicalCapacityForTest != 8 || tiny.Stats.Registry.LogicalSourceBytes != 128uL {
        throw InvalidOperationException("Vulkan detached image metadata was not reclaimed")
      }
      for index in 0 ... copied {
        if logical[index].Id.LogicalId == images[1].Id.LogicalId {
          throw InvalidOperationException("Vulkan replaced image still holds a logical record")
        }
      }
      if !tiny.Retire(images[2].Id, tiny.Generation, 0uL) || tiny.Collect(0uL) <= 0 {
        throw InvalidOperationException("Vulkan cacheable image did not detach for reload")
      }
      VulkanProductionImageRegister(tiny, images[1], VulkanImageSamplerMode.Nearest)
      if tiny.LogicalCapacityForTest != 8 || tiny.Stats.Registry.LogicalSourceBytes != 128uL {
        throw InvalidOperationException("Vulkan discarded image did not reload into a detached record")
      }
    } finally {
      tiny.Dispose()
    }
    let allocatorAfter = allocator.Counters
    if allocatorAfter.liveAllocations != allocatorBefore.liveAllocations
      || allocatorAfter.liveBytes != allocatorBefore.liveBytes
      || allocatorAfter.retiredAllocations != allocatorBefore.retiredAllocations
      || allocatorAfter.retiredBytes != allocatorBefore.retiredBytes{
        throw InvalidOperationException("Vulkan logical image budget firstPass leaked memory")
      }
  }

private unsafe func VulkanProductionImageFirstPass(
  pixels []uint8) VulkanProductionImageTestResult{
    let window = OpenVulkanProductionTestWindow()
    var capture VulkanProductionReadbackCapture? = nil
    try {
      guard let resources = VulkanProductionReadbackFixture.ImageResources(window),
      let allocator = VulkanProductionReadbackFixture.MemoryAllocator(window) else {
        throw InvalidOperationException("Vulkan production image resources are unavailable")
      }
      let generation = VulkanProductionReadbackFixture.ResourceGeneration(window)
      if generation == 0uL {
        throw InvalidOperationException("Vulkan production image generation is unavailable")
      }
      VulkanProductionImageGrowthAndFailure(resources, allocator)
      VulkanProductionImageLogicalBudget(resources, allocator)
      let logical = VulkanLogicalResource{
        Id: VulkanImageResourceId(),
        Source: VulkanProductionImageSource(),
        Bytes: 16uL,
        Cacheable: true,
      }
      let batch = VulkanProductionReadbackFixture.NextUploadBatch(window)!!
      VulkanProductionImageRegister(resources, logical, VulkanImageSamplerMode.Nearest)
      VulkanProductionImageQueueUpload(batch, logical.Id, pixels, generation)
      let completedBeforePreflight = VulkanProductionReadbackFixture.CompletedSubmissionSerial(window)
      let preflightSerial = VulkanProductionImageSubmitWithoutCollection(window)
      let preflightStats = resources.Stats
      let preflightAllocator = allocator.Counters
      if !resources.Retire(logical.Id, generation, preflightSerial) {
        throw InvalidOperationException("Vulkan production pending image retirement was not accepted")
      }
      if resources.Collect(completedBeforePreflight) != 0 {
        throw InvalidOperationException("Vulkan production pending image retired before its upload fence")
      }
      let pendingStats = resources.Stats
      let pendingAllocator = allocator.Counters
      if pendingStats.LiveObjectCount != preflightStats.LiveObjectCount
        || pendingAllocator.liveAllocations != preflightAllocator.liveAllocations
        || pendingAllocator.liveBytes != preflightAllocator.liveBytes
        || pendingAllocator.residentAllocations != preflightAllocator.residentAllocations
        || pendingAllocator.residentBytes != preflightAllocator.residentBytes{
          throw InvalidOperationException("Vulkan production pending image released resources early")
        }
      WindowReadbackTestFixture.DrainWindowQueue(window, 2000)
      let preflightCompleted = AwaitVulkanProductionSubmission(window, preflightSerial)
      if preflightCompleted < preflightSerial || resources.Collect(preflightCompleted) <= 0 {
        throw InvalidOperationException("Vulkan production pending image retirement did not collect")
      }
      let preflightReleasedStats = resources.Stats
      let preflightReleasedAllocator = allocator.Counters
      if preflightReleasedStats.LiveObjectCount >= pendingStats.LiveObjectCount
        || preflightReleasedAllocator.liveAllocations >= pendingAllocator.liveAllocations
        || preflightReleasedAllocator.liveBytes >= pendingAllocator.liveBytes{
          throw InvalidOperationException("Vulkan production pending image resources were not released")
        }

      VulkanProductionImageRegister(resources, logical, VulkanImageSamplerMode.Nearest)
      WindowReadbackTestFixture.ForceRenderNonblocking(window, 0.0)
      if !WindowReadbackTestFixture.RuntimeQueueWorkPending(window) {
        throw InvalidOperationException("Vulkan production frame is not in flight before the image upload")
      }
      let inFlightNextBatch = VulkanProductionReadbackFixture.NextUploadBatch(window)!!
      VulkanProductionImageQueueUpload(inFlightNextBatch, logical.Id, pixels, generation)
      let siblingBatch = VulkanUploadBatch(resources)
      let isolated = VulkanLogicalResource{
        Id: ResourceId{ Kind: SceneResourceKind.Image, LogicalId: 777uL, Version: 1uL },
        Source: VulkanResourceSource{ ProviderId: 777uL, SourceId: 1uL, Version: 1uL, Bytes: 16uL },
        Bytes: 16uL,
        Cacheable: false,
      }
      VulkanProductionImageRegister(resources, isolated, VulkanImageSamplerMode.Nearest)
      fixed isolatedSource * uint8 = pixels {
        if !siblingBatch.Stage(isolated.Id, isolatedSource, 16uL, generation) {
          throw InvalidOperationException("Vulkan sibling upload batch did not stage")
        }
      }
      if siblingBatch.Abort() != 1 || !resources.Retire(isolated.Id, generation, 0uL) {
        throw InvalidOperationException("Vulkan sibling upload batch did not abort independently")
      }
      resources.Collect(0uL)
      WindowReadbackTestFixture.DrainWindowQueue(window, 2000)
      VulkanProductionImageCompleteUpload(window, resources, generation, true)
      capture = VulkanProductionReadbackFixture.Open(window,
        VulkanImageE2EContract.Width, VulkanImageE2EContract.Height)
      let frame = SceneFrame(4)
      let clearColor = VkClearColorValue{}
      BuildVulkanImageScene(frame, 0u)
      WarmVulkanProductionReadback(capture, frame, clearColor)
      frame.ResetForReuse()
      let empty = RequestVulkanProductionReadback(capture, frame, clearColor)
      VulkanProductionImageVerifyEmpty(empty)
      BuildVulkanImageScene(frame, 0u)
      let nearest = RequestVulkanProductionReadback(capture, frame, clearColor)
      let nearestDigest = VulkanProductionImageVerify(nearest, false)
      let plateauStats = resources.Stats
      let plateauAllocator = allocator.Counters
      let plateauBatch = VulkanProductionReadbackFixture.NextUploadBatch(window)!!
      fixed unchangedSource * uint8 = pixels{
        if plateauBatch.Stage(logical.Id, unchangedSource, 16uL, generation) {
          throw InvalidOperationException("Vulkan production unchanged image upload was queued")
        }
      }
      VulkanProductionImageRegister(resources, logical, VulkanImageSamplerMode.Linear)
      BuildVulkanImageScene(frame, 1u)
      let linear = RequestVulkanProductionReadback(capture, frame, clearColor)
      let linearDigest = VulkanProductionImageVerify(linear, true)
      if linearDigest == nearestDigest {
        throw InvalidOperationException("Vulkan production nearest and linear image readbacks are identical")
      }
      let plateauAfterStats = resources.Stats
      let plateauAfterAllocator = allocator.Counters
      if !VulkanProductionImageUploadStatsEqual(plateauStats.Upload, plateauAfterStats.Upload)
        || plateauStats.LiveObjectCount != plateauAfterStats.LiveObjectCount
        || plateauAllocator.liveAllocations != plateauAfterAllocator.liveAllocations
        || plateauAllocator.liveBytes != plateauAfterAllocator.liveBytes
        || plateauAllocator.residentAllocations != plateauAfterAllocator.residentAllocations
        || plateauAllocator.residentBytes != plateauAfterAllocator.residentBytes{
          throw InvalidOperationException("Vulkan production unchanged image render changed resource plateau")
        }

      let completedBeforeRetire = VulkanProductionReadbackFixture.CompletedSubmissionSerial(window)
      let retireSubmit = capture.Request(frame, clearColor)
      if retireSubmit != VkConstants.VK_SUCCESS || capture.LastRequestAllocatedBytes != 0uL {
        throw InvalidOperationException("Vulkan production retirement request path failed or allocated managed bytes")
      }
      let retireSerial = capture.SubmissionSerial
      if !resources.Retire(logical.Id, generation, retireSerial) {
        throw InvalidOperationException("Vulkan production image retirement was not accepted")
      }
      let retainedStats = resources.Stats
      let retainedAllocator = allocator.Counters
      if resources.Collect(completedBeforeRetire) != 0 {
        throw InvalidOperationException("Vulkan production image retired before its render fence")
      }
      let retainedAfterCollect = resources.Stats
      let retainedAllocatorAfterCollect = allocator.Counters
      if retainedAfterCollect.LiveObjectCount != retainedStats.LiveObjectCount
        || retainedAllocatorAfterCollect.liveAllocations != retainedAllocator.liveAllocations
        || retainedAllocatorAfterCollect.liveBytes != retainedAllocator.liveBytes
        || retainedAllocatorAfterCollect.residentAllocations != retainedAllocator.residentAllocations
        || retainedAllocatorAfterCollect.residentBytes != retainedAllocator.residentBytes{
          throw InvalidOperationException("Vulkan production retired image released before its render fence")
        }
      let retiredFrame = AwaitVulkanProductionReadback(capture)
      if VulkanProductionImageVerify(retiredFrame, true) != linearDigest {
        throw InvalidOperationException("Vulkan production retirement frame digest changed")
      }
      frame.ResetForReuse()
      let emptyAfterRetirement = RequestVulkanProductionReadback(capture, frame, clearColor)
      VulkanProductionImageVerifyEmpty(emptyAfterRetirement)
      let releasedStats = resources.Stats
      let releasedAllocator = allocator.Counters
      if releasedStats.LiveObjectCount >= retainedAfterCollect.LiveObjectCount
        || releasedAllocator.liveAllocations >= retainedAllocatorAfterCollect.liveAllocations
        || releasedAllocator.liveBytes >= retainedAllocatorAfterCollect.liveBytes{
          throw InvalidOperationException("Vulkan production image retirement did not release resources")
        }
      let copiedLogical = VulkanProductionImageLogicalResource(resources)
      return VulkanProductionImageTestResult{
        Logical: copiedLogical,
        Generation: generation,
        NearestDigest: nearestDigest,
        LinearDigest: linearDigest,
        PlateauHandles: plateauStats.LiveObjectCount,
        PlateauResidentAllocations: plateauAllocator.residentAllocations,
        PlateauResidentBytes: plateauAllocator.residentBytes,
        RetainedHandles: retainedAfterCollect.LiveObjectCount,
        ReleasedHandles: releasedStats.LiveObjectCount,
        RetainedLiveAllocations: retainedAllocatorAfterCollect.liveAllocations,
        ReleasedLiveAllocations: releasedAllocator.liveAllocations,
        PreflightHandles: pendingStats.LiveObjectCount,
        PreflightReleasedHandles: preflightReleasedStats.LiveObjectCount,
        PreflightLiveAllocations: pendingAllocator.liveAllocations,
        PreflightReleasedLiveAllocations: preflightReleasedAllocator.liveAllocations,
        PreflightLiveBytes: pendingAllocator.liveBytes,
        PreflightReleasedLiveBytes: preflightReleasedAllocator.liveBytes,
      }
    } finally {
      if let active = capture {
        active.Dispose()
      }
      CloseVulkanProductionTestWindow(window)
    }
  }

private func VulkanProductionImageRehydrate(
  firstPass VulkanProductionImageTestResult,
  pixels []uint8) {
    let window = OpenVulkanProductionTestWindow()
    var capture VulkanProductionReadbackCapture? = nil
    try {
      guard let resources = VulkanProductionReadbackFixture.ImageResources(window) else {
        throw InvalidOperationException("Vulkan rehydrated image resources are unavailable")
      }
      let generation = VulkanProductionReadbackFixture.ResourceGeneration(window)
      if generation <= firstPass.Generation {
        throw InvalidOperationException("Vulkan production image runtime generation did not advance")
      }
      var recordedBytes VkDeviceSize
      var recordedBarriers int32
      var staleRejected bool
      let staleBatch = VulkanProductionReadbackFixture.NextUploadBatch(window)!!
      try {
        staleBatch.Record(VkCommandBuffer.Null, firstPass.Generation,
          out recordedBytes, out recordedBarriers)
      } catch (error InvalidOperationException) {
        if error.Message != "Vulkan image generation is stale" {
          throw error
        }
        staleRejected = true
      }
      if !staleRejected {
        throw InvalidOperationException("Vulkan stale image generation was accepted")
      }
      let identityRegistry = VulkanProductionReadbackFixture.ImageIdentityRegistry(window)!!
      using let deferredSource = ImageSource(2, 2, pixels)
      let deferredBinding = ImageSourceBinding{ Mount: NodeMount(nil) }
      deferredBinding.BindSource(deferredSource, nil)
      using let deferredScene = VulkanImageScene(identityRegistry, resources, generation)
      let deferredFrame = SceneFrame(4)
      deferredScene.BeginCompile()
      deferredScene.Emit(deferredFrame, ConservativeBounds{ X: 0.0F, Y: 0.0F, Width: 2.0F, Height: 2.0F },
        deferredBinding, ContentFit.Fill, 1.0F, -1)
      let compileActiveRanges = resources.Stats.Upload.ActiveRanges
      if !deferredScene.RedrawRequired || compileActiveRanges != 0 {
        throw InvalidOperationException("Vulkan image compile staged upload before acquire")
      }
      deferredScene.StageUploads(staleBatch)
      let stagedRanges = resources.Stats.Upload.ActiveRanges
      if stagedRanges <= 0 || staleBatch.Abort() <= 0 || resources.Stats.Upload.ActiveRanges != 0 {
        throw InvalidOperationException("Vulkan deferred image batch stage or abort failed")
      }
      deferredScene.BeginCompile()
      let deferredImageId = identityRegistry.ResolveImage(deferredSource, deferredBinding.CurrentToken()!!.Version,
        generation, VkConstants.VK_FORMAT_R8G8B8A8_UNORM).ImageId
      let _ = resources.Retire(deferredImageId, generation, 0uL)
      resources.Collect(0uL)
      VulkanProductionImageRegister(resources, firstPass.Logical, VulkanImageSamplerMode.Linear)
      VulkanProductionImageQueueUpload(staleBatch, firstPass.Logical.Id, pixels, generation)
      VulkanProductionImageCompleteUpload(window, resources, generation)
      capture = VulkanProductionReadbackFixture.Open(window,
        VulkanImageE2EContract.Width, VulkanImageE2EContract.Height)
      let frame = SceneFrame(4)
      let clearColor = VkClearColorValue{}
      BuildVulkanImageScene(frame, 1u)
      WarmVulkanProductionReadback(capture, frame, clearColor)
      let warmLinear = RequestVulkanProductionReadback(capture, frame, clearColor)
      if VulkanProductionImageVerify(warmLinear, true) != firstPass.LinearDigest {
        throw InvalidOperationException("Vulkan warm rehydrated image readback digest changed")
      }
      let completedBeforeRetire = VulkanProductionReadbackFixture.CompletedSubmissionSerial(window)
      let retainedStats = resources.Stats
      let submit = capture.Request(frame, clearColor)
      if submit != VkConstants.VK_SUCCESS || capture.LastRequestAllocatedBytes != 0uL {
        throw InvalidOperationException("Vulkan rehydrated image request path failed or allocated managed bytes")
      }
      let serial = capture.SubmissionSerial
      if !resources.Retire(firstPass.Logical.Id, generation, serial) {
        throw InvalidOperationException("Vulkan rehydrated image retirement was not accepted")
      }
      if resources.Collect(completedBeforeRetire) != 0 {
        throw InvalidOperationException("Vulkan rehydrated image retired before its render fence")
      }
      let result = AwaitVulkanProductionReadback(capture)
      if VulkanProductionImageVerify(result, true) != firstPass.LinearDigest {
        throw InvalidOperationException("Vulkan rehydrated image readback digest changed")
      }
      if resources.Stats.LiveObjectCount >= retainedStats.LiveObjectCount {
        throw InvalidOperationException("Vulkan rehydrated image retirement did not collect")
      }
    } finally {
      if let active = capture {
        active.Dispose()
      }
      CloseVulkanProductionTestWindow(window)
    }
  }

internal func RunProductionImageReadback() {
  let pixels = VulkanProductionImagePixels()
  let firstPass = VulkanProductionImageFirstPass(pixels)
  VulkanProductionImageRehydrate(firstPass, pixels)
  Console.WriteLine("Image E2E: nearestDigest=${firstPass.NearestDigest} linearDigest=${firstPass.LinearDigest} plateau=true handles=${firstPass.PlateauHandles} residentAllocations=${firstPass.PlateauResidentAllocations} residentBytes=${firstPass.PlateauResidentBytes} retirement=true handles=${firstPass.RetainedHandles}->${firstPass.ReleasedHandles} liveAllocations=${firstPass.RetainedLiveAllocations}->${firstPass.ReleasedLiveAllocations} preflight=true handles=${firstPass.PreflightHandles}->${firstPass.PreflightReleasedHandles} liveAllocations=${firstPass.PreflightLiveAllocations}->${firstPass.PreflightReleasedLiveAllocations} liveBytes=${firstPass.PreflightLiveBytes}->${firstPass.PreflightReleasedLiveBytes} rehydration=true logicalGrowth=true holeReuse=true registrationFailure=true descriptorRetry=true allocated=0")
}
