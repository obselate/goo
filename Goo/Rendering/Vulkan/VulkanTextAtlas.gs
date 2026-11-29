package Goo

import System

internal data struct VulkanTextAtlasStats {
  var ByteSize VkDeviceSize
  var TexelCount VkDeviceSize
  var Buffer VkBuffer
  var BufferView VkBufferView
  var DescriptorSetLayout VkDescriptorSetLayout
  var DescriptorSet VkDescriptorSet
  var LiveObjectCount uint64
  var UploadPending bool
  var UploadRecorded bool
  var UploadSubmitted bool
  var Uploaded bool
  var UploadByteOffset VkDeviceSize
  var UploadByteCount VkDeviceSize
  var UploadFence uint64
  var UploadCommandBuffer VkCommandBuffer
}

internal unsafe partial class VulkanTextAtlas : IDisposable {
  private const AtlasTexelBytes VkDeviceSize = 8uL
  private const MaxAtlasBytes VkDeviceSize = 2147483647uL

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let objectAccounting VulkanObjectAccounting?
  private let byteSize VkDeviceSize
  private var atlasBuffer VkBuffer = VkBuffer.Null
  private var atlasAllocation VulkanMemoryAllocation? = nil
  private var atlasBufferView VkBufferView = VkBufferView.Null
  private var stagingBuffer VkBuffer = VkBuffer.Null
  private var stagingAllocation VulkanMemoryAllocation? = nil
  private var testStagingMapped nint = nint(0)
  private var descriptorSetLayout VkDescriptorSetLayout = VkDescriptorSetLayout.Null
  private var descriptorPool VkDescriptorPool = VkDescriptorPool.Null
  private var descriptorSet VkDescriptorSet = VkDescriptorSet.Null
  private var uploadCommandBuffer VkCommandBuffer = VkCommandBuffer.Null
  private var uploadFence uint64 = 0uL
  private var uploadPending bool
  private var uploadRecorded bool
  private var uploadSubmitted bool
  private var uploaded bool
  private var uploadByteOffset VkDeviceSize
  private var uploadByteCount VkDeviceSize
  private var uploadSequence uint64
  private var completedUploadSequence uint64
  private var flushPrepared bool
  private var disposed bool

  internal prop ByteSize VkDeviceSize{ get -> byteSize }
  internal prop TexelCount VkDeviceSize{ get -> byteSize / AtlasTexelBytes }
  internal prop Buffer VkBuffer{ get -> atlasBuffer }
  internal prop BufferView VkBufferView{ get -> atlasBufferView }
  internal prop DescriptorSetLayout VkDescriptorSetLayout{ get -> descriptorSetLayout }
  internal prop DescriptorSet VkDescriptorSet{ get -> descriptorSet }
  internal prop UploadPending bool{ get -> uploadPending }
  internal prop UploadSubmitted bool{ get -> uploadSubmitted }
  internal prop IsUploaded bool{ get -> uploaded }
  internal prop UploadByteOffset VkDeviceSize{ get -> uploadByteOffset }
  internal prop UploadByteCount VkDeviceSize{ get -> uploadByteCount }
  internal prop UploadSequence uint64{ get -> uploadSequence }
  internal prop CompletedUploadSequence uint64{ get -> completedUploadSequence }
  internal prop Stats VulkanTextAtlasStats{
    get {
      return VulkanTextAtlasStats{
        ByteSize: byteSize,
        TexelCount: byteSize / AtlasTexelBytes,
        Buffer: atlasBuffer,
        BufferView: atlasBufferView,
        DescriptorSetLayout: descriptorSetLayout,
        DescriptorSet: descriptorSet,
        LiveObjectCount: LiveObjectCount(),
        UploadPending: uploadPending,
        UploadRecorded: uploadRecorded,
        UploadSubmitted: uploadSubmitted,
        Uploaded: uploaded,
        UploadByteOffset: uploadByteOffset,
        UploadByteCount: uploadByteCount,
        UploadFence: uploadFence,
        UploadCommandBuffer: uploadCommandBuffer,
      }
    }
  }

  internal init(atlasByteSize VkDeviceSize) {
    if atlasByteSize == 0uL || atlasByteSize > MaxAtlasBytes
      || (atlasByteSize % AtlasTexelBytes) != 0uL {
      throw ArgumentOutOfRangeException("atlasByteSize")
    }
    byteSize = atlasByteSize
  }

  internal init(atlasByteSize VkDeviceSize, nativeTestStaging nint) {
    if atlasByteSize == 0uL || atlasByteSize > MaxAtlasBytes
      || (atlasByteSize % AtlasTexelBytes) != 0uL {
      throw ArgumentOutOfRangeException("atlasByteSize")
    }
    if nativeTestStaging == nint(0) {
      throw ArgumentException("Test staging pointer is null", "nativeTestStaging")
    }
    byteSize = atlasByteSize
    testStagingMapped = nativeTestStaging
  }

  internal init(
    nativeDevice VkDevice,
    nativeDispatch VkDeviceDispatch,
    nativeAllocator VulkanMemoryAllocator,
    atlasByteSize VkDeviceSize,
    nativeMaxTexelBufferElements uint32,
    nativeDescriptorSetLayout VkDescriptorSetLayout,
    nativeObjectAccounting VulkanObjectAccounting?) {
      if nativeDevice == VkDevice.Null {
        throw ArgumentException("Vulkan device is null", "nativeDevice")
      }
      if nativeDescriptorSetLayout == VkDescriptorSetLayout.Null {
        throw ArgumentException("Vulkan text atlas descriptor layout is null", "nativeDescriptorSetLayout")
      }
      if atlasByteSize == 0uL || atlasByteSize > MaxAtlasBytes
        || (atlasByteSize % AtlasTexelBytes) != 0uL
        || nativeMaxTexelBufferElements == 0u
        || (atlasByteSize / AtlasTexelBytes) > uint64(nativeMaxTexelBufferElements) {
          throw ArgumentOutOfRangeException("atlasByteSize")
        }
      device = nativeDevice
      dispatch = nativeDispatch
      allocator = nativeAllocator
      objectAccounting = nativeObjectAccounting
      byteSize = atlasByteSize
      descriptorSetLayout = nativeDescriptorSetLayout
      try {
        CreateAtlasBuffer()
        CreateBufferView()
        CreateDescriptorResources()
        CreateStagingBuffer()
      } catch (error Exception) {
        DestroyStagingBuffer()
        DestroyDescriptorResources()
        DestroyBufferView()
        DestroyAtlasBuffer()
        rethrow
      }
    }

  internal func QueueUpload(source * uint8, sourceByteOffset VkDeviceSize,
    sourceByteCount VkDeviceSize) bool{
      EnsureOpen()
      if source == nil {
        throw ArgumentNullException("source")
      }
      if sourceByteCount == 0uL || sourceByteOffset > byteSize
        || sourceByteCount > byteSize - sourceByteOffset
        || (sourceByteOffset % AtlasTexelBytes) != 0uL
        || (sourceByteCount % AtlasTexelBytes) != 0uL {
          throw ArgumentException("Text atlas upload range is invalid", "sourceByteCount")
        }
      if uploadPending {
        throw InvalidOperationException("Vulkan text atlas upload is already pending")
      }
      if uploadSequence == uint64.MaxValue {
        throw OverflowException("Vulkan text atlas upload sequence overflow")
      }
      let destination = if let allocation = stagingAllocation {
        *uint8(nint(allocation.mapped))
      } else if testStagingMapped != nint(0) {
        *uint8(testStagingMapped)
      } else {
        throw InvalidOperationException("Vulkan text atlas staging memory is unavailable")
      }
      uploadSequence = uploadSequence + 1uL
      Buffer.MemoryCopy(
        *void(*uint8(nint(source) + nint(sourceByteOffset))),
        *void(*uint8(nint(destination) + nint(sourceByteOffset))),
        int64(byteSize - sourceByteOffset),
        int64(sourceByteCount))
      uploadPending = true
      uploadRecorded = false
      uploadSubmitted = false
      uploadByteOffset = sourceByteOffset
      uploadByteCount = sourceByteCount
      uploadCommandBuffer = VkCommandBuffer.Null
      uploadFence = 0uL
      flushPrepared = false
      return true
    }

  internal func RecordUpload(commandBuffer VkCommandBuffer) {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null {
      throw ArgumentException("Command buffer is null", "commandBuffer")
    }
    if !uploadPending {
      throw InvalidOperationException("Vulkan text atlas has no pending upload")
    }
    if uploadSubmitted {
      throw InvalidOperationException("Vulkan text atlas upload has already been submitted")
    }
    if uploadRecorded {
      if uploadCommandBuffer != commandBuffer {
        throw InvalidOperationException("Vulkan text atlas upload is recorded into another command buffer")
      }
      return
    }
    var copy = VkBufferCopy{}
    copy.srcOffset = uploadByteOffset
    copy.dstOffset = uploadByteOffset
    copy.size = uploadByteCount
    let copyBuffer = dispatch.vkCmdCopyBuffer
    copyBuffer(commandBuffer, stagingBuffer, atlasBuffer, 1u, &copy)

    VulkanTransitions.RecordBuffer(
      commandBuffer,
      dispatch.vkCmdPipelineBarrier2,
      atlasBuffer,
      uploadByteOffset,
      uploadByteCount,
      VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT,
      VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT,
      VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT,
      VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT)
    uploadCommandBuffer = commandBuffer
    uploadRecorded = true
    flushPrepared = false
  }

  internal func FlushBeforeSubmit() VkResult {
    EnsureOpen()
    if !uploadPending || !uploadRecorded || uploadSubmitted || flushPrepared {
      return VkConstants.VK_SUCCESS
    }
    if stagingAllocation == nil {
      flushPrepared = true
      return VkConstants.VK_SUCCESS
    }
    let result = allocator.FlushBeforeSubmit(stagingAllocation!!,
      uploadByteOffset, uploadByteCount)
    if result == VkConstants.VK_SUCCESS {
      flushPrepared = true
    }
    return result
  }

  internal func MarkSubmitted(commandBuffer VkCommandBuffer, fence uint64) {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null || fence == 0uL {
      throw ArgumentException("Text atlas submission arguments are invalid")
    }
    if !uploadPending || !uploadRecorded || uploadCommandBuffer != commandBuffer {
      throw InvalidOperationException("Vulkan text atlas upload is not recorded for this command buffer")
    }
    if uploadSubmitted {
      if uploadFence != fence {
        throw InvalidOperationException("Vulkan text atlas upload fence changed")
      }
      return
    }
    if !flushPrepared {
      throw InvalidOperationException("Vulkan text atlas upload must be flushed before submit")
    }
    uploadSubmitted = true
    uploadFence = fence
    flushPrepared = false
  }

  internal func Collect(completedFence uint64) bool {
    EnsureOpen()
    if !uploadSubmitted || uploadFence > completedFence {
      return false
    }
    uploadPending = false
    uploadRecorded = false
    uploadSubmitted = false
    uploaded = true
    uploadByteOffset = 0uL
    uploadByteCount = 0uL
    uploadCommandBuffer = VkCommandBuffer.Null
    uploadFence = 0uL
    completedUploadSequence = uploadSequence
    flushPrepared = false
    return true
  }

  internal func AbortUpload(commandBuffer VkCommandBuffer) bool {
    EnsureOpen()
    if !uploadPending {
      return false
    }
    if uploadSubmitted {
      throw InvalidOperationException("Vulkan text atlas upload has already been submitted")
    }
    if uploadRecorded && uploadCommandBuffer != commandBuffer {
      throw InvalidOperationException("Vulkan text atlas upload belongs to another command buffer")
    }
    uploadPending = false
    uploadRecorded = false
    uploadByteOffset = 0uL
    uploadByteCount = 0uL
    uploadCommandBuffer = VkCommandBuffer.Null
    uploadFence = 0uL
    flushPrepared = false
    return true
  }

  internal func BindDescriptor(commandBuffer VkCommandBuffer, pipelineLayout VkPipelineLayout) {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null || pipelineLayout == VkPipelineLayout.Null {
      throw ArgumentException("Text atlas descriptor binding arguments are invalid")
    }
    if uploadPending {
      if !uploadRecorded || (!uploadSubmitted && uploadCommandBuffer != commandBuffer) {
        throw InvalidOperationException("Vulkan text atlas upload is not ready for this command buffer")
      }
    } else if !uploaded {
      throw InvalidOperationException("Vulkan text atlas upload is not ready for this command buffer")
    }
    if descriptorSet == VkDescriptorSet.Null {
      throw InvalidOperationException("Vulkan text atlas descriptor set is unavailable")
    }
    let bindDescriptorSets = dispatch.vkCmdBindDescriptorSets
    bindDescriptorSets(commandBuffer, VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS,
      pipelineLayout, 0u, 1u, &descriptorSet, 0u, nil)
  }

  internal func Track(cache VulkanGpuCache, handle int32) {
    if device == VkDevice.Null { return }
    allocator.Track(atlasAllocation!!, cache, handle)
    allocator.Track(stagingAllocation!!, cache, handle)
  }

  private func LiveObjectCount() uint64 {
    var count uint64 = 0uL
    if atlasBuffer != VkBuffer.Null { count = count + 1uL }
    if atlasBufferView != VkBufferView.Null { count = count + 1uL }
    if descriptorPool != VkDescriptorPool.Null { count = count + 1uL }
    if descriptorSet != VkDescriptorSet.Null { count = count + 1uL }
    if stagingBuffer != VkBuffer.Null { count = count + 1uL }
    return count
  }

  public func Dispose() {
    if disposed {
      return
    }
    if uploadSubmitted || (uploadPending && uploadRecorded) {
      throw InvalidOperationException("Vulkan text atlas still has in-flight upload work")
    }
    disposed = true
    DestroyStagingBuffer()
    DestroyDescriptorResources()
    DestroyBufferView()
    DestroyAtlasBuffer()
  }

  deinit{
    try {
      Dispose()
    } catch (error Exception) {
    }
  }

  private func CreateAtlasBuffer() {
    let creation = VulkanBufferFactory.Create(
      device,
      dispatch,
      allocator,
      objectAccounting,
      byteSize,
      uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_DST_BIT)
      | uint32(VkConstants.VK_BUFFER_USAGE_UNIFORM_TEXEL_BUFFER_BIT),
      VulkanMemoryPolicy.DeviceLocalRequired, VulkanMemoryOwnerKind.GlyphAtlas)
    atlasBuffer = creation.Buffer
    atlasAllocation = creation.Allocation
  }

  private func CreateBufferView() {
    var viewInfo = VkBufferViewCreateInfo{}
    viewInfo.sType = VkConstants.VK_STRUCTURE_TYPE_BUFFER_VIEW_CREATE_INFO
    viewInfo.buffer = atlasBuffer
    viewInfo.format = VkConstants.VK_FORMAT_R16G16B16A16_SINT
    viewInfo.offset = 0uL
    viewInfo._range = byteSize
    let createBufferView = dispatch.vkCreateBufferView
    var createdView VkBufferView
    let result = createBufferView(device, &viewInfo, nil, &createdView)
    atlasBufferView = createdView
    if result != VkConstants.VK_SUCCESS || atlasBufferView == VkBufferView.Null {
      throw InvalidOperationException("vkCreateBufferView failed for text atlas")
    }
    try {
      if let accounting = objectAccounting {
        accounting.Allocate()
      }
    } catch (error Exception) {
      let destroyBufferView = dispatch.vkDestroyBufferView
      destroyBufferView(device, atlasBufferView, nil)
      atlasBufferView = VkBufferView.Null
      rethrow
    }
  }

  private func CreateDescriptorResources() {
    if descriptorSetLayout == VkDescriptorSetLayout.Null {
      throw InvalidOperationException("Vulkan text atlas descriptor layout is unavailable")
    }
    var poolSize = VkDescriptorPoolSize{}
    poolSize._type = VkConstants.VK_DESCRIPTOR_TYPE_UNIFORM_TEXEL_BUFFER
    poolSize.descriptorCount = 1u
    var layout = descriptorSetLayout
    var createdSet VkDescriptorSet = VkDescriptorSet.Null
    let creation = VulkanDescriptorFactory.CreatePoolAndAllocate(
      device,
      dispatch,
      objectAccounting,
      &poolSize,
      1u,
      &layout,
      1u,
      &createdSet)
    descriptorPool = creation.Pool
    descriptorSet = createdSet
    VulkanDescriptorFactory.WriteUniformTexelBuffer(
      device,
      dispatch,
      descriptorSet,
      0u,
      atlasBufferView)
  }

  private func CreateStagingBuffer() {
    let creation = VulkanBufferFactory.CreateMapped(
      device,
      dispatch,
      allocator,
      objectAccounting,
      byteSize,
      uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_SRC_BIT),
      VulkanMemoryPolicy.HostVisibleCoherentCached)
    stagingBuffer = creation.Buffer
    stagingAllocation = creation.Allocation
  }

  private func DestroyStagingBuffer() {
    if stagingBuffer != VkBuffer.Null {
      let staleBuffer = stagingBuffer
      stagingBuffer = VkBuffer.Null
      let destroyBuffer = dispatch.vkDestroyBuffer
      try { destroyBuffer(device, staleBuffer, nil) } catch (cleanup Exception) { }
      if let accounting = objectAccounting {
        try { accounting.Release() } catch (cleanup Exception) { }
      }
    }
    if let allocation = stagingAllocation {
      stagingAllocation = nil
      try { allocator.Release(allocation) } catch (cleanup Exception) { }
    }
  }

  private func DestroyDescriptorResources() {
    if descriptorPool != VkDescriptorPool.Null {
      let stalePool = descriptorPool
      let staleSet = descriptorSet
      descriptorPool = VkDescriptorPool.Null
      descriptorSet = VkDescriptorSet.Null
      descriptorSetLayout = VkDescriptorSetLayout.Null
      let destroyPool = dispatch.vkDestroyDescriptorPool
      try { destroyPool(device, stalePool, nil) } catch (cleanup Exception) { }
      if staleSet != VkDescriptorSet.Null {
        if let accounting = objectAccounting {
          try { accounting.Release() } catch (cleanup Exception) { }
        }
      }
      if let accounting = objectAccounting {
        try { accounting.Release() } catch (cleanup Exception) { }
      }
    }
    descriptorSet = VkDescriptorSet.Null
    descriptorSetLayout = VkDescriptorSetLayout.Null
  }

  private func DestroyBufferView() {
    if atlasBufferView != VkBufferView.Null {
      let staleBufferView = atlasBufferView
      atlasBufferView = VkBufferView.Null
      let destroyBufferView = dispatch.vkDestroyBufferView
      try { destroyBufferView(device, staleBufferView, nil) } catch (cleanup Exception) { }
      if let accounting = objectAccounting {
        try { accounting.Release() } catch (cleanup Exception) { }
      }
    }
  }

  private func DestroyAtlasBuffer() {
    if atlasBuffer != VkBuffer.Null {
      let staleBuffer = atlasBuffer
      atlasBuffer = VkBuffer.Null
      let destroyBuffer = dispatch.vkDestroyBuffer
      try { destroyBuffer(device, staleBuffer, nil) } catch (cleanup Exception) { }
      if let accounting = objectAccounting {
        try { accounting.Release() } catch (cleanup Exception) { }
      }
    }
    if let allocation = atlasAllocation {
      atlasAllocation = nil
      try { allocator.Release(allocation) } catch (cleanup Exception) { }
    }
  }

  private func EnsureOpen() {
    if disposed {
      throw ObjectDisposedException("VulkanTextAtlas")
    }
  }
}
