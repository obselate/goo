package Goo

import System

internal func SameResourceId(a ResourceId, b ResourceId) bool ->
  a.Kind == b.Kind && a.LogicalId == b.LogicalId && a.Version == b.Version

internal unsafe func DestroyVkBuffer(
  device VkDevice, dispatch VkDeviceDispatch, allocator VulkanMemoryAllocator,
  accounting VulkanObjectAccounting?, ref buffer VkBuffer, ref allocation VulkanMemoryAllocation?) {
  VulkanImageFactory.DestroyBuffer(device, dispatch, ref buffer, accounting, true)
  if let mem = allocation {
    allocation = nil
    VulkanImageFactory.ReleaseAllocation(allocator, mem, true)
  }
}

internal unsafe partial class VulkanTextAtlas : IDisposable {
  private const TexelBytes VkDeviceSize = 8uL
  private const MaxBytes VkDeviceSize = 2147483647uL

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let acc VulkanObjectAccounting?
  private var atlasBuffer VkBuffer = VkBuffer.Null
  private var atlasAlloc VulkanMemoryAllocation?
  private var atlasView VkBufferView = VkBufferView.Null
  private var stagingBuffer VkBuffer = VkBuffer.Null
  private var stagingAlloc VulkanMemoryAllocation?
  private var testStaging nint
  private var descLayout VkDescriptorSetLayout = VkDescriptorSetLayout.Null
  private var descPool VkDescriptorPool = VkDescriptorPool.Null
  private var descSet VkDescriptorSet = VkDescriptorSet.Null
  private var uploadState int32
  private var uploadFence uint64
  private var uploadOffset VkDeviceSize
  private var flushPrepared bool
  private var disposed bool

  internal prop ByteSize VkDeviceSize { get; private set }
  internal prop TexelCount VkDeviceSize { get -> ByteSize / TexelBytes }
  internal prop UploadPending bool { get -> uploadState >= 1 }
  internal prop UploadRecorded bool { get -> uploadState >= 2 }
  internal prop UploadSubmitted bool { get -> uploadState == 3 }
  internal prop IsUploaded bool { get; private set }
  internal prop IsUploadIdle bool { get -> uploadState == 0 }
  internal prop UploadByteCount VkDeviceSize { get; private set }
  internal prop UploadCommandBuffer VkCommandBuffer { get; private set }
  internal prop UploadSequence uint64 { get; private set }
  internal prop CompletedUploadSequence uint64 { get; private set }

  internal init(atlasByteSize VkDeviceSize, nativeTestStaging nint = nint(0)) {
    ValidateSize(atlasByteSize, uint32.MaxValue)
    ByteSize = atlasByteSize
    testStaging = nativeTestStaging
  }

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, nativeAllocator VulkanMemoryAllocator,
    atlasByteSize VkDeviceSize, nativeMaxTexelBufferElements uint32,
    nativeDescriptorSetLayout VkDescriptorSetLayout, nativeObjectAccounting VulkanObjectAccounting?) {
    if nativeDevice == VkDevice.Null { throw ArgumentException("Vulkan device is null", "nativeDevice") }
    if nativeDescriptorSetLayout == VkDescriptorSetLayout.Null {
      throw ArgumentException("Vulkan text atlas descriptor layout is null", "nativeDescriptorSetLayout")
    }
    ValidateSize(atlasByteSize, nativeMaxTexelBufferElements)
    device = nativeDevice
    dispatch = nativeDispatch
    allocator = nativeAllocator
    acc = nativeObjectAccounting
    ByteSize = atlasByteSize
    descLayout = nativeDescriptorSetLayout
    try { CreateResources() } catch (_ Exception) {
      DestroyResources()
      rethrow
    }
  }

  private func ValidateSize(size VkDeviceSize, maxElems uint32) {
    if size == 0uL || size > MaxBytes || (size % TexelBytes) != 0uL
      || maxElems == 0u || (size / TexelBytes) > uint64(maxElems) {
      throw ArgumentOutOfRangeException("atlasByteSize")
    }
  }

  internal func QueueUpload(source *uint8, sourceByteOffset VkDeviceSize, sourceByteCount VkDeviceSize) bool {
    EnsureOpen()
    if source == nil { throw ArgumentNullException("source") }
    if sourceByteCount == 0uL || sourceByteOffset > ByteSize || sourceByteCount > ByteSize - sourceByteOffset
      || (sourceByteOffset % TexelBytes) != 0uL || (sourceByteCount % TexelBytes) != 0uL {
      throw ArgumentException("Text atlas upload range is invalid", "sourceByteCount")
    }
    if UploadPending { throw InvalidOperationException("Vulkan text atlas upload is already pending") }
    if UploadSequence == uint64.MaxValue { throw OverflowException("Vulkan text atlas upload sequence overflow") }
    let dst = if let mem = stagingAlloc { *uint8(nint(mem.mapped)) }
      else if testStaging != nint(0) { *uint8(testStaging) }
      else { throw InvalidOperationException("Vulkan text atlas staging memory is unavailable") }
    UploadSequence++
    Buffer.MemoryCopy(*void(*uint8(nint(source) + nint(sourceByteOffset))),
      *void(*uint8(nint(dst) + nint(sourceByteOffset))),
      int64(ByteSize - sourceByteOffset), int64(sourceByteCount))
    ClearUploadState()
    uploadState = 1
    uploadOffset = sourceByteOffset
    UploadByteCount = sourceByteCount
    return true
  }

  internal func RecordUpload(commandBuffer VkCommandBuffer) {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null { throw ArgumentException("Command buffer is null", "commandBuffer") }
    if !UploadPending { throw InvalidOperationException("Vulkan text atlas has no pending upload") }
    if UploadSubmitted { throw InvalidOperationException("Vulkan text atlas upload has already been submitted") }
    if UploadRecorded {
      if UploadCommandBuffer != commandBuffer {
        throw InvalidOperationException("Vulkan text atlas upload is recorded into another command buffer")
      }
      return
    }
    var copy = VkBufferCopy{ srcOffset: uploadOffset, dstOffset: uploadOffset, size: UploadByteCount }
    dispatch.vkCmdCopyBuffer(commandBuffer, stagingBuffer, atlasBuffer, 1u, &copy)
    VulkanTransitions.RecordBuffer(commandBuffer, dispatch.vkCmdPipelineBarrier2, atlasBuffer,
      uploadOffset, UploadByteCount,
      VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT, VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT,
      VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT, VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT)
    UploadCommandBuffer = commandBuffer
    uploadState = 2
    flushPrepared = false
  }

  internal func FlushBeforeSubmit() VkResult {
    EnsureOpen()
    if uploadState != 2 || flushPrepared { return VkConstants.VK_SUCCESS }
    guard let mem = stagingAlloc else {
      flushPrepared = true
      return VkConstants.VK_SUCCESS
    }
    let res = allocator.FlushBeforeSubmit(mem, uploadOffset, UploadByteCount)
    if res == VkConstants.VK_SUCCESS { flushPrepared = true }
    return res
  }

  internal func MarkSubmitted(commandBuffer VkCommandBuffer, fence uint64) {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null || fence == 0uL {
      throw ArgumentException("Text atlas submission arguments are invalid")
    }
    if !UploadRecorded || UploadCommandBuffer != commandBuffer {
      throw InvalidOperationException("Vulkan text atlas upload is not recorded for this command buffer")
    }
    if UploadSubmitted {
      if uploadFence != fence { throw InvalidOperationException("Vulkan text atlas upload fence changed") }
      return
    }
    if !flushPrepared { throw InvalidOperationException("Vulkan text atlas upload must be flushed before submit") }
    uploadState = 3
    uploadFence = fence
    flushPrepared = false
  }

  internal func Collect(completedFence uint64) bool {
    EnsureOpen()
    if !UploadSubmitted || uploadFence > completedFence { return false }
    ClearUploadState()
    IsUploaded = true
    CompletedUploadSequence = UploadSequence
    return true
  }

  internal func AbortUpload(commandBuffer VkCommandBuffer) bool {
    EnsureOpen()
    if !UploadPending { return false }
    if UploadSubmitted { throw InvalidOperationException("Vulkan text atlas upload has already been submitted") }
    if UploadRecorded && UploadCommandBuffer != commandBuffer {
      throw InvalidOperationException("Vulkan text atlas upload belongs to another command buffer")
    }
    ClearUploadState()
    return true
  }

  internal func BindDescriptor(commandBuffer VkCommandBuffer, pipelineLayout VkPipelineLayout) {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null || pipelineLayout == VkPipelineLayout.Null {
      throw ArgumentException("Text atlas descriptor binding arguments are invalid")
    }
    let ready = UploadPending ? UploadRecorded && (UploadSubmitted || UploadCommandBuffer == commandBuffer)
      : IsUploaded
    if !ready { throw InvalidOperationException("Vulkan text atlas upload is not ready for this command buffer") }
    if descSet == VkDescriptorSet.Null {
      throw InvalidOperationException("Vulkan text atlas descriptor set is unavailable")
    }
    dispatch.vkCmdBindDescriptorSets(commandBuffer, VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS,
      pipelineLayout, 0u, 1u, &descSet, 0u, nil)
  }

  internal func Track(cache VulkanGpuCache, handle int32) {
    if device == VkDevice.Null { return }
    allocator.Track(atlasAlloc!!, cache, handle)
    allocator.Track(stagingAlloc!!, cache, handle)
  }

  internal func LiveObjectCount() uint64 ->
    (atlasBuffer != VkBuffer.Null ? 1uL : 0uL) + (atlasView != VkBufferView.Null ? 1uL : 0uL)
    + (descPool != VkDescriptorPool.Null ? 1uL : 0uL) + (descSet != VkDescriptorSet.Null ? 1uL : 0uL)
    + (stagingBuffer != VkBuffer.Null ? 1uL : 0uL)

  public func Dispose() {
    if disposed { return }
    if UploadRecorded { throw InvalidOperationException("Vulkan text atlas still has in-flight upload work") }
    disposed = true
    DestroyResources()
  }

  internal func DisposeAfterDeviceLoss() {
    if disposed { return }
    disposed = true
    DestroyResources()
    ClearUploadState()
    IsUploaded = false
    UploadSequence = 0uL
    CompletedUploadSequence = 0uL
  }

  private func ClearUploadState() {
    uploadState = 0
    uploadOffset = 0uL
    UploadByteCount = 0uL
    UploadCommandBuffer = VkCommandBuffer.Null
    uploadFence = 0uL
    flushPrepared = false
  }

  private func CreateResources() {
    let atlas = VulkanBufferFactory.Create(device, dispatch, allocator, acc, ByteSize,
      uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_DST_BIT)
        | uint32(VkConstants.VK_BUFFER_USAGE_UNIFORM_TEXEL_BUFFER_BIT),
      VulkanMemoryPolicy.DeviceLocalRequired, VulkanMemoryOwnerKind.GlyphAtlas)
    atlasBuffer = atlas.Buffer
    atlasAlloc = atlas.Allocation
    var vInfo = VkBufferViewCreateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_BUFFER_VIEW_CREATE_INFO,
      buffer: atlasBuffer, format: VkConstants.VK_FORMAT_R16G16B16A16_SINT, _range: ByteSize,
    }
    var view VkBufferView
    if dispatch.vkCreateBufferView(device, &vInfo, nil, &view) != VkConstants.VK_SUCCESS
      || view == VkBufferView.Null { throw InvalidOperationException("vkCreateBufferView failed for text atlas") }
    atlasView = view
    try { acc?.Allocate() } catch (_ Exception) {
      dispatch.vkDestroyBufferView(device, atlasView, nil)
      atlasView = VkBufferView.Null
      rethrow
    }
    var poolSize = VkDescriptorPoolSize{
      _type: VkConstants.VK_DESCRIPTOR_TYPE_UNIFORM_TEXEL_BUFFER, descriptorCount: 1u,
    }
    var layout = descLayout
    var set = VkDescriptorSet.Null
    descPool = VulkanDescriptorFactory.CreatePoolAndAllocate(
      device, dispatch, acc, &poolSize, 1u, &layout, 1u, &set).Pool
    descSet = set
    VulkanDescriptorFactory.WriteUniformTexelBuffer(device, dispatch, descSet, 0u, atlasView)
    let st = VulkanBufferFactory.CreateMapped(device, dispatch, allocator, acc, ByteSize,
      uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_SRC_BIT), VulkanMemoryPolicy.HostVisibleCoherentCached)
    stagingBuffer = st.Buffer
    stagingAlloc = st.Allocation
  }

  private func DestroyResources() {
    DestroyVkBuffer(device, dispatch, allocator, acc, ref stagingBuffer, ref stagingAlloc)
    let hadSet = descPool != VkDescriptorPool.Null && descSet != VkDescriptorSet.Null
    descSet = VkDescriptorSet.Null
    VulkanImageFactory.DestroyDescriptorPool(device, dispatch, ref descPool, acc, true)
    if hadSet { VulkanImageFactory.ReleaseAccounting(acc, 1, true) }
    descLayout = VkDescriptorSetLayout.Null
    if atlasView != VkBufferView.Null {
      let stale = atlasView
      atlasView = VkBufferView.Null
      try { dispatch.vkDestroyBufferView(device, stale, nil) } catch (_ Exception) { }
      VulkanImageFactory.ReleaseAccounting(acc, 1, true)
    }
    DestroyVkBuffer(device, dispatch, allocator, acc, ref atlasBuffer, ref atlasAlloc)
  }

  private func EnsureOpen() { ObjectDisposedException.ThrowIf(disposed, "VulkanTextAtlas") }
}

private struct AtlasSlot {
  internal var Atlas VulkanTextAtlas?
  internal var Id ResourceId
  internal var LastUse uint64
  internal var LastTouch uint64
  internal var Active bool
}

internal unsafe sealed partial class VulkanTextAtlasSet : IVulkanFrameResource {
  internal const InitialAtlasSlotCount int32 = 32
  internal const MaxGrowableAtlasByteSize VkDeviceSize = 16777216uL
  shared { internal var FixedPageBytesForTest uint64 }

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private var atlasByteSize VkDeviceSize
  private var maxAtlasByteSize VkDeviceSize
  private var allowGrowth bool
  private var nextPageBytes VkDeviceSize
  private let maxTexels uint32
  private let testStaging nint
  private let acc VulkanObjectAccounting?
  private let diagnostics VulkanDiagnostics?
  private var slots []AtlasSlot = [InitialAtlasSlotCount]AtlasSlot
  private var nextLogicalId uint64 = 1uL
  private var nextVersion uint64 = 1uL
  private var nextTouch uint64 = 1uL
  private var disposed bool
  private var cache VulkanGpuCache?

  internal prop HardwareMaxByteSize VkDeviceSize {
    get -> IsOffline ? 2147483640uL : VkDeviceSize(maxTexels) * 8uL
  }
  internal prop AtlasSlotCapacity int32 { get -> slots.Length }
  internal prop AtlasCount int32 { get; private set }
  internal prop CurrentAtlasIndex int32 { get; private set }
  internal prop ResidentByteSize VkDeviceSize { get; private set }
  internal prop Generation uint64 { get; private set }
  internal prop IsOffline bool { get -> device == VkDevice.Null }
  internal prop DescriptorSetLayout VkDescriptorSetLayout { get; private set }

  internal func LiveObjectCount() uint64 {
    EnsureOpen()
    var total = 0uL
    for s in slots {
      if !s.Active { continue }
      let n = s.Atlas!!.LiveObjectCount()
      if n > uint64.MaxValue - total { throw OverflowException("Vulkan text atlas object count overflow") }
      total += n
    }
    return total
  }

  internal prop HasUnsubmittedUpload bool {
    get {
      for s in slots { if s.Active && s.Atlas!!.UploadPending && !s.Atlas!!.UploadSubmitted { return true } }
      return false
    }
  }

  internal init(byteSize VkDeviceSize, maxByteSize VkDeviceSize = 0uL,
    allowGrowth bool = false, nativeTestStaging nint = nint(0)) {
    if byteSize == 0uL { throw ArgumentOutOfRangeException("byteSize") }
    testStaging = nativeTestStaging
    let maxB = maxByteSize == 0uL
      ? (allowGrowth ? Math.Max(byteSize, MaxGrowableAtlasByteSize) : byteSize) : Math.Max(maxByteSize, byteSize)
    InitPages(byteSize, maxB, allowGrowth, 1uL)
  }

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, nativeAllocator VulkanMemoryAllocator,
    nativeAtlasByteSize VkDeviceSize, nativeMaxTexelBufferElements uint32,
    nativeDescriptorSetLayout VkDescriptorSetLayout, nativeObjectAccounting VulkanObjectAccounting?,
    nativeDiagnostics VulkanDiagnostics?, nativeGeneration uint64,
    nativeMaxAtlasByteSize VkDeviceSize = 0uL) {
    if nativeDevice == VkDevice.Null { throw ArgumentException("Vulkan device is null", "nativeDevice") }
    if nativeAtlasByteSize == 0uL || nativeMaxTexelBufferElements == 0u || nativeGeneration == 0uL {
      throw ArgumentOutOfRangeException("nativeAtlasByteSize")
    }
    if nativeDescriptorSetLayout == VkDescriptorSetLayout.Null {
      throw ArgumentException("Vulkan text atlas descriptor layout is null", "nativeDescriptorSetLayout")
    }
    let hw = VkDeviceSize(nativeMaxTexelBufferElements) * 8uL
    let maxB = nativeMaxAtlasByteSize == 0uL
      ? Math.Max(nativeAtlasByteSize, Math.Min(hw, MaxGrowableAtlasByteSize))
      : nativeMaxAtlasByteSize <= nativeAtlasByteSize ? nativeAtlasByteSize : Math.Min(nativeMaxAtlasByteSize, hw)
    device = nativeDevice
    dispatch = nativeDispatch
    allocator = nativeAllocator
    acc = nativeObjectAccounting
    diagnostics = nativeDiagnostics
    maxTexels = nativeMaxTexelBufferElements
    DescriptorSetLayout = nativeDescriptorSetLayout
    InitPages(nativeAtlasByteSize, maxB, true, nativeGeneration)
  }

  private func InitPages(baseSize VkDeviceSize, maxB VkDeviceSize, grow bool, gen uint64) {
    CurrentAtlasIndex = -1
    atlasByteSize = baseSize
    maxAtlasByteSize = maxB
    allowGrowth = grow && maxB > baseSize
    nextPageBytes = baseSize
    Generation = gen
    CreateAtlas()
  }

  private func CheckActive(i int32) {
    EnsureOpen()
    if i < 0 || i >= slots.Length || !slots[i].Active { throw ArgumentOutOfRangeException("index") }
  }

  internal func AtlasAt(index int32) VulkanTextAtlas {
    CheckActive(index)
    return slots[index].Atlas ?? throw InvalidOperationException("Vulkan text atlas slot is empty")
  }

  internal func IdentityAt(index int32) ResourceId {
    CheckActive(index)
    return slots[index].Id
  }

  internal func IsActive(index int32) bool {
    EnsureOpen()
    if index < 0 || index >= slots.Length { throw ArgumentOutOfRangeException("index") }
    return slots[index].Active
  }

  internal func CreateAtlas(minimumByteSize VkDeviceSize = 0uL) int32 {
    EnsureOpen()
    var i = 0
    while i < slots.Length && slots[i].Active { i++ }
    if i >= slots.Length { Array.Resize(ref slots, checked(slots.Length * 2)) }
    let touch = NextSeq(ref nextTouch, "Vulkan text atlas LRU counter overflow")
    let id = MakeId(NextSeq(ref nextLogicalId, "Vulkan text atlas identity overflow"))
    let target = Math.Max(Math.Min(Math.Max(nextPageBytes, atlasByteSize), maxAtlasByteSize),
      AlignBytes(minimumByteSize))
    if target > HardwareMaxByteSize {
      throw InvalidOperationException("Vulkan text glyph exceeds hardware texel buffer capacity")
    }
    if AtlasCount == Int32.MaxValue { throw OverflowException("Vulkan text atlas count overflow") }
    if ResidentByteSize > uint64.MaxValue - target {
      throw OverflowException("Vulkan text atlas resident byte size overflow")
    }
    let grow = AtlasCount > 0 && !IsOffline
    if grow { allocator.BeginCacheGrowth() }
    var created VulkanTextAtlas
    try { created = NewAtlas(target, testStaging) } finally { if grow { allocator.EndCacheGrowth() } }
    let bytes = created.ByteSize
    slots[i] = AtlasSlot{ Atlas: created, Id: id, LastTouch: touch, Active: true }
    if let cur = cache { created.Track(cur, i) }
    AtlasCount++
    ResidentByteSize += bytes
    CurrentAtlasIndex = i
    if allowGrowth {
      let doubled = bytes > maxAtlasByteSize / 2uL ? maxAtlasByteSize : bytes * 2uL
      nextPageBytes = Math.Min(Math.Max(doubled, atlasByteSize), maxAtlasByteSize)
    }
    return i
  }

  private func NewAtlas(bytes VkDeviceSize, staging nint) VulkanTextAtlas ->
    IsOffline ? VulkanTextAtlas(bytes, staging)
      : VulkanTextAtlas(device, dispatch, allocator, bytes, maxTexels, DescriptorSetLayout, acc)

  private func AlignBytes(req VkDeviceSize) VkDeviceSize {
    if req <= atlasByteSize { return atlasByteSize }
    let rem = req % 8uL
    if rem == 0uL { return req }
    let pad = 8uL - rem
    return req > uint64.MaxValue - pad ? HardwareMaxByteSize : req + pad
  }

  internal func FindReclaimable(completedSerial uint64, protectedSlots []bool) int32 {
    EnsureOpen()
    if protectedSlots.Length < slots.Length { throw ArgumentException("protectedSlots") }
    var (best, bestTouch) = (-1, uint64.MaxValue)
    for i in 0 ... slots.Length {
      let s = slots[i]
      if !s.Active || i == CurrentAtlasIndex || protectedSlots[i] || s.LastUse > completedSerial { continue }
      if s.Atlas!!.IsUploadIdle && s.LastTouch < bestTouch {
        best = i
        bestTouch = s.LastTouch
      }
    }
    return best
  }

  internal func RecycleAtlas(index int32, completedSerial uint64,
    minimumByteSize VkDeviceSize = 0uL) ResourceId {
    EnsureOpen()
    if index < 0 || index >= slots.Length || !slots[index].Active || index == CurrentAtlasIndex {
      throw ArgumentOutOfRangeException("index")
    }
    if slots[index].LastUse > completedSerial {
      throw InvalidOperationException("Vulkan text atlas is still in use")
    }
    let old = slots[index].Atlas!!
    let oldBytes = old.ByteSize
    if !old.IsUploadIdle { throw InvalidOperationException("Vulkan text atlas has pending work") }
    let target = AlignBytes(minimumByteSize)
    if target > HardwareMaxByteSize {
      throw InvalidOperationException("Vulkan text glyph exceeds hardware texel buffer capacity")
    }
    let touch = NextSeq(ref nextTouch, "Vulkan text atlas LRU counter overflow")
    let prevId = slots[index].Id
    if !prevId.IsValid || prevId.Kind != SceneResourceKind.Atlas { throw ArgumentException("previous") }
    let id = MakeId(prevId.LogicalId)
    old.Dispose()
    slots[index].Atlas = nil
    slots[index].Active = false
    var rep VulkanTextAtlas
    try {
      rep = NewAtlas(target, nint(0))
      slots[index].Atlas = rep
      if let cur = cache { rep.Track(cur, index) }
    } catch (_ Exception) {
      slots[index] = AtlasSlot{}
      if AtlasCount <= 0 || ResidentByteSize < oldBytes {
        throw InvalidOperationException("Vulkan text atlas accounting underflow")
      }
      AtlasCount--
      ResidentByteSize -= oldBytes
      CurrentAtlasIndex = FindCurrent()
      rethrow
    }
    if ResidentByteSize < oldBytes || ResidentByteSize - oldBytes > uint64.MaxValue - rep.ByteSize {
      throw OverflowException("Vulkan text atlas resident byte size overflow")
    }
    ResidentByteSize = ResidentByteSize - oldBytes + rep.ByteSize
    slots[index] = AtlasSlot{ Atlas: rep, Id: id, LastTouch: touch, Active: true }
    CurrentAtlasIndex = index
    RecordRetirement()
    return id
  }

  internal func TrackAtlases(nativeCache VulkanGpuCache) {
    cache = nativeCache
    for i in 0 ... slots.Length { if slots[i].Active { slots[i].Atlas!!.Track(nativeCache, i) } }
  }

  internal func LastUseSerial(index int32) uint64 -> slots[index].LastUse
  internal func RecordPressureFailure() { diagnostics?.AddCounter(VulkanCounterId.TextAtlasPressureFailureCount) }
  internal func CanRetireAtlas(index int32, completedSerial uint64) bool ->
    AtlasCount > 1 && slots[index].LastUse <= completedSerial && AtlasAt(index).IsUploadIdle

  internal func TryRetireAtlas(index int32, completedSerial uint64) bool {
    if !CanRetireAtlas(index, completedSerial) { return false }
    let a = AtlasAt(index)
    let bytes = a.ByteSize
    a.Dispose()
    slots[index] = AtlasSlot{}
    AtlasCount--
    ResidentByteSize -= bytes
    if AtlasCount <= 1 { nextPageBytes = atlasByteSize }
    if CurrentAtlasIndex == index { CurrentAtlasIndex = FindCurrent() }
    RecordRetirement()
    return true
  }

  internal func Resolve(identity ResourceId) VulkanTextAtlas {
    EnsureOpen()
    let i = FindIndex(identity)
    if i < 0 { throw InvalidOperationException("Vulkan text atlas identity is not resident") }
    return AtlasAt(i)
  }

  internal func FindIndex(identity ResourceId) int32 {
    if !identity.IsValid || identity.Kind != SceneResourceKind.Atlas { return -1 }
    for i in 0 ... slots.Length { if slots[i].Active && SameResourceId(slots[i].Id, identity) { return i } }
    return -1
  }

  internal func RecordUploads(commandBuffer VkCommandBuffer, out recordedBytes VkDeviceSize,
    out recordedBarriers int32) int32 {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null { throw ArgumentException("Command buffer is null", "commandBuffer") }
    recordedBytes = 0uL
    recordedBarriers = 0
    var recorded = 0
    for s in slots {
      if !s.Active { continue }
      let a = s.Atlas!!
      if !a.UploadPending || a.UploadRecorded { continue }
      let bytes = a.UploadByteCount
      a.RecordUpload(commandBuffer)
      if bytes > uint64.MaxValue - recordedBytes {
        throw OverflowException("Vulkan text atlas recorded byte count overflow")
      }
      if recordedBarriers == Int32.MaxValue || recorded == Int32.MaxValue {
        throw OverflowException("Vulkan text atlas upload count overflow")
      }
      recordedBytes += bytes
      diagnostics?.AddCounter(VulkanCounterId.TextAtlasRecordedUploadBytes, uint64(bytes))
      recordedBarriers++
      recorded++
    }
    return recorded
  }

  internal func FlushBeforeSubmit() VkResult {
    EnsureOpen()
    for s in slots {
      if !s.Active { continue }
      let a = s.Atlas!!
      if a.UploadRecorded && !a.UploadSubmitted {
        let r = a.FlushBeforeSubmit()
        if r != VkConstants.VK_SUCCESS { return r }
      }
    }
    return VkConstants.VK_SUCCESS
  }

  internal func MarkSubmitted(commandBuffer VkCommandBuffer, submissionSerial uint64) {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null || submissionSerial == 0uL {
      throw ArgumentException("Text atlas submission arguments are invalid")
    }
    for i in 0 ... slots.Length {
      if !slots[i].Active { continue }
      let a = slots[i].Atlas!!
      if a.UploadRecorded && a.UploadCommandBuffer == commandBuffer {
        let newly = !a.UploadSubmitted
        a.MarkSubmitted(commandBuffer, submissionSerial)
        if newly { MarkSlotUsed(i, submissionSerial) }
      }
    }
  }

  internal func MarkUsed(identity ResourceId, submissionSerial uint64) {
    EnsureOpen()
    if submissionSerial == 0uL { throw ArgumentOutOfRangeException("submissionSerial") }
    let i = FindIndex(identity)
    if i < 0 { throw InvalidOperationException("Vulkan text atlas identity is not resident") }
    MarkSlotUsed(i, submissionSerial)
  }

  internal func Collect(completedSerial uint64) bool {
    EnsureOpen()
    var any = false
    for s in slots { if s.Active && s.Atlas!!.Collect(completedSerial) { any = true } }
    return any
  }

  internal func AbortUploads() bool -> AbortUploads(VkCommandBuffer.Null)

  internal func AbortUploads(commandBuffer VkCommandBuffer) bool {
    EnsureOpen()
    var any = false
    for s in slots {
      if !s.Active { continue }
      let a = s.Atlas!!
      if a.UploadPending && !a.UploadSubmitted && (!a.UploadRecorded
        || (commandBuffer != VkCommandBuffer.Null && a.UploadCommandBuffer == commandBuffer)) {
        if a.AbortUpload(commandBuffer) { any = true }
      }
    }
    return any
  }

  internal func RetireAll(completedSerial uint64) {
    EnsureOpen()
    for i in 0 ... slots.Length {
      if !slots[i].Active { continue }
      if slots[i].LastUse > completedSerial {
        throw InvalidOperationException("Vulkan text atlas is still in use")
      }
      let a = slots[i].Atlas!!
      if a.UploadPending {
        if a.UploadSubmitted {
          if !a.Collect(completedSerial) {
            throw InvalidOperationException("Vulkan text atlas upload is still in flight")
          }
        } else { a.AbortUpload(a.UploadCommandBuffer) }
      }
      a.Dispose()
      slots[i] = AtlasSlot{}
    }
    AtlasCount = 0
    CurrentAtlasIndex = -1
    ResidentByteSize = 0uL
    nextPageBytes = atlasByteSize
  }

  public func CollectFrameResource(completedSerial uint64) { let _ = Collect(completedSerial) }
  public func DisposeAfterDeviceLoss() { DisposeCore(true) }
  public func Dispose() { DisposeCore(false) }

  private func DisposeCore(lost bool) {
    if disposed { return }
    disposed = true
    for i in 0 ... slots.Length {
      if let a = slots[i].Atlas {
        if lost { try { a.DisposeAfterDeviceLoss() } catch (_ Exception) { } }
        else {
          if a.UploadPending && !a.UploadSubmitted {
            try { a.AbortUpload(a.UploadCommandBuffer) } catch (_ Exception) { }
          }
          try { a.Collect(uint64.MaxValue) } catch (_ Exception) { }
          try { a.Dispose() } catch (_ Exception) { }
        }
      }
      slots[i] = AtlasSlot{}
    }
    AtlasCount = 0
    CurrentAtlasIndex = -1
    ResidentByteSize = 0uL
  }

  private func MarkSlotUsed(i int32, serial uint64) {
    if serial > slots[i].LastUse { slots[i].LastUse = serial }
    slots[i].LastTouch = NextSeq(ref nextTouch, "Vulkan text atlas LRU counter overflow")
  }

  private func RecordRetirement() {
    if let d = diagnostics {
      d.AddCounter(VulkanCounterId.TextAtlasEvictionCount)
      d.AddCounter(VulkanCounterId.TextAtlasRetirementCount)
    }
  }

  private func EnsureOpen() { ObjectDisposedException.ThrowIf(disposed, "VulkanTextAtlasSet") }

  private func NextSeq(ref seq uint64, msg string) uint64 {
    if seq == uint64.MaxValue { throw OverflowException(msg) }
    let v = seq
    seq++
    return v
  }

  private func MakeId(logicalId uint64) ResourceId ->
    ResourceId{ Kind: SceneResourceKind.Atlas, LogicalId: logicalId,
      Version: NextSeq(ref nextVersion, "Vulkan text atlas identity overflow") }

  private func FindCurrent() int32 {
    for i in 0 ... slots.Length { if slots[i].Active { return i } }
    return -1
  }
}
