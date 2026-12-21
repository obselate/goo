package Goo

import System
import System.Collections.Generic
import System.Runtime.InteropServices

internal data struct VulkanFrameSlotLifecycle {
  internal const FlagPrepared uint8 = 1u
  internal const FlagRecorded uint8 = 2u
  internal const FlagSubmitted uint8 = 4u
  internal const FlagFlushed uint8 = 8u

  internal var LastUseSerial uint64
  internal var Flags uint8
  internal var RecordedCommandBuffer VkCommandBuffer

  internal prop Prepared bool { get -> (Flags & FlagPrepared) != 0u }
  internal prop Recorded bool { get -> (Flags & FlagRecorded) != 0u }
  internal prop Submitted bool { get -> (Flags & FlagSubmitted) != 0u }
  internal prop FlushPrepared bool { get -> (Flags & FlagFlushed) != 0u }

  internal func Begin() {
    Flags = FlagPrepared
    RecordedCommandBuffer = VkCommandBuffer.Null
  }

  internal func Record(cmd VkCommandBuffer) {
    Flags |= FlagRecorded
    RecordedCommandBuffer = cmd
  }

  internal func MarkFlushed() { Flags |= FlagFlushed }

  internal func AcceptSubmission(serial uint64) {
    Flags = FlagSubmitted
    RecordedCommandBuffer = VkCommandBuffer.Null
    LastUseSerial = serial
  }

  internal func Collect(completed uint64) bool {
    if !Submitted || LastUseSerial == 0uL || LastUseSerial > completed { return false }
    Flags &= ~FlagSubmitted
    LastUseSerial = 0uL
    return true
  }

  internal func Abort() {
    Flags &= FlagSubmitted
    RecordedCommandBuffer = VkCommandBuffer.Null
  }

  internal func Reset() {
    Flags = 0u
    RecordedCommandBuffer = VkCommandBuffer.Null
    LastUseSerial = 0uL
  }
}

internal unsafe data struct VulkanFrameDescriptorOwner {
  internal let Device VkDevice
  internal let Dispatch VkDeviceDispatch
  internal let ObjectAccounting VulkanObjectAccounting?
  internal let Sets []VkDescriptorSet
  internal var Pool VkDescriptorPool
  internal var Accounted int32

  internal func InitStoragePool(layout VkDescriptorSetLayout, descriptorsPerSet int32 = 1) ->
    InitStorageLayouts([]VkDescriptorSetLayout{ layout }, descriptorsPerSet * Sets.Length)

  internal func InitStorageLayouts(perSlot []VkDescriptorSetLayout, totalDescriptors int32) {
    let n = Sets.Length
    let k = perSlot.Length
    let layouts *VkDescriptorSetLayout = stackalloc[6]VkDescriptorSetLayout
    for i in 0 ... n { layouts[i] = perSlot[i % k] }
    var size = VkDescriptorPoolSize{
      _type: VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, descriptorCount: uint32(totalDescriptors),
    }
    fixed ptr *VkDescriptorSet = Sets {
      let alloc = VulkanDescriptorFactory.CreatePoolAndAllocate(
        Device, Dispatch, ObjectAccounting, &size, 1u, layouts, uint32(n), ptr)
      Pool = alloc.Pool
      if ObjectAccounting != nil { Accounted = int32(alloc.SetCount) + 1 }
    }
  }

  internal func WriteStorage(slot int32, binding uint32, buffer VkBuffer) ->
    VulkanDescriptorFactory.WriteStorageBuffer(
      Device, Dispatch, Sets[slot], binding, buffer, 0uL, VkDeviceSize(VkConstants.VK_WHOLE_SIZE))

  internal func Bind(index int32, cmd VkCommandBuffer, layout VkPipelineLayout, setIndex uint32) {
    var set = Sets[index]
    Dispatch.vkCmdBindDescriptorSets(
      cmd, VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS, layout, setIndex, 1u, &set, 0u, nil)
  }

  internal func CheckedBind(
    index int32, cmd VkCommandBuffer, layout VkPipelineLayout, setIndex uint32, label string) {
    if cmd == VkCommandBuffer.Null || layout == VkPipelineLayout.Null {
      throw ArgumentException("Invalid $label bind args")
    }
    Bind(index, cmd, layout, setIndex)
  }

  internal func Destroy() {
    if Pool != VkDescriptorPool.Null {
      let stale = Pool
      Pool = VkDescriptorPool.Null
      vkIgnore(() -> Dispatch.vkDestroyDescriptorPool(Device, stale, nil))
      VulkanImageFactory.ReleaseAccounting(ObjectAccounting, Accounted, true)
      Accounted = 0
    }
    Array.Clear(Sets, 0, Sets.Length)
  }
}

internal unsafe struct VulkanDeltaStagingSlot {
  internal var Buffer VkBuffer
  internal var Allocation VulkanMemoryAllocation?
  internal var Capacity VkDeviceSize
  internal var UsedBytes VkDeviceSize
  internal var Copies []VkBufferCopy
  internal var CopyCount int32
  internal var MinDst VkDeviceSize
  internal var MaxEnd VkDeviceSize
  internal var Lifecycle VulkanFrameSlotLifecycle
  internal var IdleBurstFrames int32
  internal var UmaBuffer VkBuffer
  internal var UmaAllocation VulkanMemoryAllocation?
  internal var UmaCapacity VkDeviceSize
  internal var UmaGen uint64
  internal var UmaNeedsFullSync bool
  internal var CommittedCopies []VkBufferCopy
  internal var CommittedCopyCount int32
}

internal unsafe struct VulkanWordHistory {
  internal var Words ([]uint32)?
  internal var WordCount int32
  internal var Generation uint64

  internal func Reset() {
    WordCount = 0
    Generation = 0uL
  }

  internal func Invalidate() { Generation = 0uL }

  internal func Stage(
    buffer VulkanResidentGpuBuffer, slot int32, source []uint32, count int32) VkDeviceSize {
    var arr = Words ?? Array.Empty[uint32]()
    var staged = 0uL
    fixed srcPtr *uint32 = source {
      staged = buffer.StageChangedBlocks(slot, srcPtr, count, ref arr, ref WordCount, ref Generation)
    }
    Words = arr
    return staged
  }
}

internal unsafe sealed class VulkanResidentGpuBuffer : IDisposable {
  internal const InitialStagingBytes VkDeviceSize = 16384uL
  internal const SteadyStagingCapBytes VkDeviceSize = 131072uL
  private const StagingTrimIdleFrames int32 = 16

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let accounting VulkanObjectAccounting?
  private let maxRange VkDeviceSize
  private let initialBytes VkDeviceSize
  private let ownerId uint64
  private let umaDirect bool
  private let slots []VulkanDeltaStagingSlot
  private let retired List[(VkBuffer, VulkanMemoryAllocation?, uint64)] =
    List[(VkBuffer, VulkanMemoryAllocation?, uint64)](4)
  private var devBuf VkBuffer
  private var devAlloc VulkanMemoryAllocation?
  private var deviceCap VkDeviceSize
  private var deviceGen uint64
  private var growthBuf VkBuffer
  private var growthAlloc VulkanMemoryAllocation?
  private var growthBytes VkDeviceSize
  private var mirror *uint8
  private var mirrorCap VkDeviceSize
  private var mirrorValidBytes VkDeviceSize
  private var umaStageBuf *uint8
  private var umaStageCap VkDeviceSize
  private var lastCommittedSlot int32 = -1
  private var lastSubmit uint64
  private var lastComplete uint64
  private var preparedSlot int32 = -1
  private var disposed bool

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, nativeAllocator VulkanMemoryAllocator,
    nativeMaxBufferRange VkDeviceSize, nativeSlotCount int32,
    nativeObjectAccounting VulkanObjectAccounting?, initialBytes VkDeviceSize = 4096uL,
    memoryOwnerId uint64 = 0uL) {
    vkArg(nativeDevice != VkDevice.Null, "Vulkan device is null")
    ArgumentNullException.ThrowIfNull(nativeAllocator, "nativeAllocator")
    vkRange(nativeSlotCount >= 1 && nativeSlotCount <= 2 && nativeMaxBufferRange != 0uL, "nativeSlotCount")
    device = nativeDevice
    dispatch = nativeDispatch
    allocator = nativeAllocator
    accounting = nativeObjectAccounting
    maxRange = nativeMaxBufferRange
    this.initialBytes = initialBytes == 0uL ? 4096uL : initialBytes
    ownerId = memoryOwnerId
    umaDirect = nativeAllocator.HasDeviceLocalHostVisible && nativeSlotCount == 2
    slots = [nativeSlotCount]VulkanDeltaStagingSlot
    for i in 0 ... nativeSlotCount {
      slots[i].Copies = [8]VkBufferCopy
      slots[i].CommittedCopies = [8]VkBufferCopy
      slots[i].MinDst = uint64.MaxValue
    }
  }

  internal prop Buffer VkBuffer {
    get -> umaDirect ? (preparedSlot >= 0 ? slots[preparedSlot].UmaBuffer : slots[0].UmaBuffer) : devBuf
  }
  internal prop Capacity VkDeviceSize { get -> deviceCap }
  internal prop Generation uint64 { get -> deviceGen }
  internal prop PreparedSlot int32 { get -> preparedSlot }
  internal prop SlotCount int32 { get -> slots.Length }
  internal func BufferForSlot(slot int32) VkBuffer ->
    umaDirect ? slots[CheckSlot(slot)].UmaBuffer : devBuf
  internal func GenerationForSlot(slot int32) uint64 ->
    umaDirect ? slots[CheckSlot(slot)].UmaGen : deviceGen

  internal func SlotLifecycle(slot int32) VulkanFrameSlotLifecycle -> slots[CheckSlot(slot)].Lifecycle
  internal func SlotCopyCount(slot int32) int32 -> slots[CheckSlot(slot)].CopyCount
  internal func SlotUsedBytes(slot int32) VkDeviceSize -> slots[CheckSlot(slot)].UsedBytes

  private func ResetSlotRanges(i int32) {
    slots[i].UsedBytes = 0uL
    slots[i].CopyCount = 0
    slots[i].MinDst = uint64.MaxValue
    slots[i].MaxEnd = 0uL
  }

  private func GrowCap(cur VkDeviceSize, req VkDeviceSize, lim VkDeviceSize) VkDeviceSize {
    var next = cur
    while next < req && next <= lim / 2uL { next *= 2uL }
    return Math.Min(Math.Max(next, req), lim)
  }

  internal func EnsureSlotIdle(slot int32, completedSerial uint64, label string) {
    let lc = slots[CheckSlot(slot)].Lifecycle
    if lc.LastUseSerial > completedSerial || lc.Prepared || lc.Recorded {
      throw InvalidOperationException("$label slot busy")
    }
  }

  internal func BeginPrepare(
    slot int32, reqBytes VkDeviceSize, completedSerial uint64, preserveBytes VkDeviceSize = 0uL) bool {
    EnsureOpen()
    let i = CheckSlot(slot)
    Collect(completedSerial)
    EnsureSlotIdle(i, completedSerial, "resident buffer staging")
    let grew = EnsureCapacity(reqBytes, preserveBytes)
    if umaDirect { EnsureUmaSlotBuffer(i) }
    ResetSlotRanges(i)
    slots[i].Lifecycle.Begin()
    preparedSlot = i
    return grew
  }

  private func EnsureUmaSlotBuffer(i int32) {
    if slots[i].UmaCapacity >= deviceCap && slots[i].UmaBuffer != VkBuffer.Null
      && slots[i].UmaAllocation != nil { return }
    let next = deviceCap == 0uL ? initialBytes : deviceCap
    let c = VulkanBufferFactory.CreateMapped(
      device, dispatch, allocator, accounting, next,
      uint32(VkConstants.VK_BUFFER_USAGE_STORAGE_BUFFER_BIT),
      VulkanMemoryPolicy.DeviceLocalHostVisiblePreferred, VulkanMemoryOwnerKind.Buffer, ownerId)
    let oldBuf = slots[i].UmaBuffer
    let oldAlloc = slots[i].UmaAllocation
    let oldSerial = slots[i].Lifecycle.LastUseSerial
    slots[i].UmaBuffer = c.Buffer
    slots[i].UmaAllocation = c.Allocation
    slots[i].UmaCapacity = next
    slots[i].UmaGen++
    slots[i].UmaNeedsFullSync = true
    if oldBuf != VkBuffer.Null {
      if oldSerial > lastComplete { retired.Add((oldBuf, oldAlloc, oldSerial)) }
      else { RetireAndDestroy(oldBuf, oldAlloc, oldSerial) }
    }
  }

  private func EnsureMirror(next VkDeviceSize, preserveBytes VkDeviceSize) {
    if next <= mirrorCap && mirror != nil { return }
    let fresh = *uint8(NativeMemory.AllocZeroed(nuint(next)))
    if mirror != nil {
      let keep = Math.Min(Math.Min(preserveBytes, mirrorCap), next)
      if keep > 0uL { Buffer.MemoryCopy(*void(mirror), *void(fresh), int64(next), int64(keep)) }
      NativeMemory.Free(*void(mirror))
    }
    mirror = fresh
    mirrorCap = next
    if mirrorValidBytes > next { mirrorValidBytes = next }
  }

  private func EnsureUmaStage(req VkDeviceSize, used VkDeviceSize) {
    if req <= umaStageCap && umaStageBuf != nil { return }
    let baseCap = Math.Max(Math.Min(initialBytes, InitialStagingBytes), 256uL)
    let next = GrowCap(umaStageCap == 0uL ? baseCap : umaStageCap, req, uint64.MaxValue)
    let fresh = *uint8(NativeMemory.Alloc(nuint(next)))
    if umaStageBuf != nil {
      if used > 0uL { Buffer.MemoryCopy(*void(umaStageBuf), *void(fresh), int64(next), int64(used)) }
      NativeMemory.Free(*void(umaStageBuf))
    }
    umaStageBuf = fresh
    umaStageCap = next
  }

  internal func EnsureCapacity(reqBytes VkDeviceSize, preserveBytes VkDeviceSize) bool {
    EnsureOpen()
    let target = reqBytes == 0uL ? initialBytes : reqBytes
    vkRange(target <= maxRange, "requiredDeviceBytes")
    if umaDirect {
      if target <= deviceCap && deviceGen != 0uL && mirror != nil { return false }
      if deviceGen == uint64.MaxValue { throw OverflowException("Resident buffer generation overflow") }
      let next = GrowCap(deviceCap == 0uL ? initialBytes : deviceCap, target, maxRange)
      EnsureMirror(next, preserveBytes)
      deviceCap = next
      deviceGen++
      return true
    }
    if target <= deviceCap && devBuf != VkBuffer.Null && devAlloc != nil { return false }
    if deviceGen == uint64.MaxValue { throw OverflowException("Resident buffer generation overflow") }
    let next = GrowCap(deviceCap == 0uL ? initialBytes : deviceCap, target, maxRange)
    let usage = uint32(VkConstants.VK_BUFFER_USAGE_STORAGE_BUFFER_BIT)
      | uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_DST_BIT)
      | uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_SRC_BIT)
    let c = VulkanBufferFactory.Create(device, dispatch, allocator, accounting, next, usage,
      VulkanMemoryPolicy.DeviceLocalRequired, VulkanMemoryOwnerKind.Buffer, ownerId)
    let oldBuf = devBuf
    let oldAlloc = devAlloc
    let oldCap = deviceCap
    devBuf = c.Buffer
    devAlloc = c.Allocation
    deviceCap = next
    deviceGen++
    if oldBuf != VkBuffer.Null {
      if growthBuf == VkBuffer.Null && preserveBytes > 0uL && lastSubmit > 0uL {
        growthBuf = oldBuf
        growthAlloc = oldAlloc
        growthBytes = Math.Min(preserveBytes, oldCap)
      } else if growthBuf == VkBuffer.Null && lastSubmit > lastComplete {
        retired.Add((oldBuf, oldAlloc, lastSubmit))
      } else { RetireAndDestroy(oldBuf, oldAlloc, lastSubmit) }
    }
    return true
  }

  internal func Stage(slot int32, dstOffset VkDeviceSize, byteCount VkDeviceSize) *void {
    EnsureOpen()
    let i = CheckSlot(slot)
    vkRange(byteCount != 0uL && dstOffset <= deviceCap && byteCount <= deviceCap - dstOffset, "dstOffset")
    let srcOff = slots[i].UsedBytes
    if srcOff > uint64.MaxValue - byteCount { throw OverflowException("Staging offset overflow") }
    let req = srcOff + byteCount
    var dstPtr *void
    if umaDirect {
      EnsureUmaStage(req, srcOff)
      dstPtr = *void(umaStageBuf + nint(srcOff))
    } else {
      if req > slots[i].Capacity || slots[i].Buffer == VkBuffer.Null || slots[i].Allocation == nil {
        let wasEmpty = slots[i].Buffer == VkBuffer.Null
        AllocStaging(i, req)
        if wasEmpty {
          let sib = Math.Min(initialBytes, InitialStagingBytes)
          for o in 0 ... slots.Length {
            if o != i && slots[o].Buffer == VkBuffer.Null { AllocStaging(o, sib) }
          }
        }
      }
      dstPtr = *void(nint(slots[i].Allocation!!.mapped) + nint(srcOff))
    }
    slots[i].UsedBytes = req
    let n = slots[i].CopyCount
    if n > 0 && slots[i].Copies[n - 1].srcOffset + slots[i].Copies[n - 1].size == srcOff
      && slots[i].Copies[n - 1].dstOffset + slots[i].Copies[n - 1].size == dstOffset {
      slots[i].Copies[n - 1].size += byteCount
    } else {
      if n >= slots[i].Copies.Length { slots[i].Copies = GrowArray(slots[i].Copies, n, n + 1, 8) }
      slots[i].Copies[n] = VkBufferCopy{ srcOffset: srcOff, dstOffset: dstOffset, size: byteCount }
      slots[i].CopyCount = n + 1
    }
    slots[i].MinDst = Math.Min(slots[i].MinDst, dstOffset)
    slots[i].MaxEnd = Math.Max(slots[i].MaxEnd, dstOffset + byteCount)
    return dstPtr
  }

  private func IsDirty(src *uint32, hist *uint32, start int32, end int32, histCount int32) bool {
    if end > histCount { return true }
    for i in start ... end { if src[i] != hist[i] { return true } }
    return false
  }

  internal func StageChangedBlocks(
    slot int32, source *uint32, wordCount int32,
    ref histWords []uint32, ref histCount int32, ref histGen uint64, blockWords int32 = 16) VkDeviceSize {
    if wordCount <= 0 {
      histCount = 0
      histGen = deviceGen
      return 0uL
    }
    if histWords.Length < wordCount { histWords = GrowArray(histWords, histWords.Length, wordCount, 256) }
    var staged = 0uL
    fixed hp *uint32 = histWords {
      let full = histGen != deviceGen || histCount == 0
      var w = 0
      while w < wordCount {
        var runEnd = wordCount
        if !full {
          let end = Math.Min(w + blockWords, wordCount)
          if !IsDirty(source, hp, w, end, histCount) {
            w = end
            continue
          }
          runEnd = end
          while runEnd < wordCount {
            let next = Math.Min(runEnd + blockWords, wordCount)
            if !IsDirty(source, hp, runEnd, next, histCount) { break }
            runEnd = next
          }
        }
        let bytes = VkDeviceSize(runEnd - w) * 4uL
        let dst = Stage(slot, VkDeviceSize(w) * 4uL, bytes)
        Buffer.MemoryCopy(*void(source + w), dst, int64(bytes), int64(bytes))
        Buffer.MemoryCopy(*void(source + w), *void(hp + w), int64(bytes), int64(bytes))
        staged += bytes
        w = runEnd
      }
    }
    histCount = wordCount
    histGen = deviceGen
    return staged
  }

  internal func RecordSlotIfNeeded(
    cmd VkCommandBuffer, slot int32, stages VkPipelineStageFlags2, label string) {
    vkArg(cmd != VkCommandBuffer.Null, "Command buffer is null")
    if slot < 0 || !SlotLifecycle(slot).Prepared {
      throw InvalidOperationException("Vulkan $label slot is not prepared")
    }
    let lc = SlotLifecycle(slot)
    if lc.Recorded {
      if lc.RecordedCommandBuffer != cmd {
        throw InvalidOperationException("Vulkan $label belongs to another command buffer")
      }
      return
    }
    let _ = RecordUpload(cmd, slot, stages)
  }

  internal func RecordUpload(
    cmd VkCommandBuffer, slot int32, dstStages VkPipelineStageFlags2) VkDeviceSize {
    EnsureOpen()
    vkArg(cmd != VkCommandBuffer.Null, "Command buffer is null")
    let i = CheckSlot(slot)
    vkCheck(slots[i].Lifecycle.Prepared, "Resident buffer slot is not prepared")
    if umaDirect {
      slots[i].Lifecycle.Record(cmd)
      return 0uL
    }
    var transferred = 0uL
    var bStart = uint64.MaxValue
    var bEnd = 0uL
    let copyStage = VkConstants.VK_PIPELINE_STAGE_2_COPY_BIT
    let copyWrite = VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT
    let hasGrowth = growthBuf != VkBuffer.Null && growthBytes > 0uL
    if hasGrowth {
      var copy = VkBufferCopy{ size: growthBytes }
      dispatch.vkCmdCopyBuffer(cmd, growthBuf, devBuf, 1u, &copy)
      transferred += growthBytes
      bStart = 0uL
      bEnd = growthBytes
      if slots[i].CopyCount > 0 { Barrier(cmd, 0uL, growthBytes, copyStage, copyWrite, copyStage, copyWrite) }
    }
    let count = slots[i].CopyCount
    if count > 0 {
      let minD = slots[i].MinDst
      let maxE = slots[i].MaxEnd
      if !hasGrowth && lastSubmit > lastComplete {
        Barrier(cmd, minD, maxE - minD, dstStages, VkConstants.VK_ACCESS_2_NONE, copyStage, copyWrite)
      }
      fixed cp *VkBufferCopy = slots[i].Copies {
        dispatch.vkCmdCopyBuffer(cmd, slots[i].Buffer, devBuf, uint32(count), cp)
      }
      transferred += slots[i].UsedBytes
      bStart = Math.Min(bStart, minD)
      bEnd = Math.Max(bEnd, maxE)
    }
    if bEnd > bStart {
      Barrier(cmd, bStart, bEnd - bStart, copyStage, copyWrite,
        dstStages, VkConstants.VK_ACCESS_2_SHADER_STORAGE_READ_BIT)
    }
    slots[i].Lifecycle.Record(cmd)
    return transferred
  }

  private func Barrier(
    cmd VkCommandBuffer, off VkDeviceSize, sz VkDeviceSize, sStage VkPipelineStageFlags2,
    sAcc VkAccessFlags2, dStage VkPipelineStageFlags2, dAcc VkAccessFlags2) ->
    VulkanTransitions.RecordBuffer(
      cmd, dispatch.vkCmdPipelineBarrier2, devBuf, off, sz, sStage, sAcc, dStage, dAcc)

  internal func FlushOrThrow(slot int32, label string) {
    EnsureOpen()
    let i = CheckSlot(slot)
    vkCheck(slots[i].Lifecycle.Prepared, "Resident buffer slot is not prepared")
    if umaDirect {
      EnsureUmaSlotBuffer(i)
      let dstBase = *uint8(slots[i].UmaAllocation!!.mapped)
      let copyCount = slots[i].CopyCount
      for c in 0 ... copyCount {
        let cp = slots[i].Copies[c]
        Buffer.MemoryCopy(*void(umaStageBuf + nint(cp.srcOffset)),
          *void(mirror + nint(cp.dstOffset)), int64(cp.size), int64(cp.size))
      }
      if copyCount > 0 && slots[i].MaxEnd > mirrorValidBytes { mirrorValidBytes = slots[i].MaxEnd }
      if slots[i].UmaNeedsFullSync {
        let syncLen = Math.Min(mirrorValidBytes, slots[i].UmaCapacity)
        if syncLen > 0uL { Buffer.MemoryCopy(*void(mirror), *void(dstBase), int64(syncLen), int64(syncLen)) }
        slots[i].UmaNeedsFullSync = false
      } else {
        if lastCommittedSlot >= 0 && lastCommittedSlot != i {
          let prev = slots[lastCommittedSlot]
          for c in 0 ... prev.CommittedCopyCount {
            let cp = prev.CommittedCopies[c]
            let end = cp.dstOffset + cp.size
            if end <= slots[i].UmaCapacity {
              Buffer.MemoryCopy(*void(mirror + nint(cp.dstOffset)),
                *void(dstBase + nint(cp.dstOffset)), int64(cp.size), int64(cp.size))
            }
          }
        }
        for c in 0 ... copyCount {
          let cp = slots[i].Copies[c]
          Buffer.MemoryCopy(*void(umaStageBuf + nint(cp.srcOffset)),
            *void(dstBase + nint(cp.dstOffset)), int64(cp.size), int64(cp.size))
        }
      }
      if allocator.FlushBeforeSubmit(slots[i].UmaAllocation!!, 0uL, slots[i].UmaCapacity, out _) != VkConstants.VK_SUCCESS {
        throw InvalidOperationException("vkFlushMappedMemoryRanges failed for $label")
      }
      slots[i].Lifecycle.MarkFlushed()
      return
    }
    if slots[i].UsedBytes > 0uL {
      guard let staging = slots[i].Allocation else {
        throw InvalidOperationException("Delta staging allocation unavailable")
      }
      if allocator.FlushBeforeSubmit(staging, 0uL, slots[i].UsedBytes, out _) != VkConstants.VK_SUCCESS {
        throw InvalidOperationException("vkFlushMappedMemoryRanges failed for $label")
      }
    }
    slots[i].Lifecycle.MarkFlushed()
  }

  internal func ValidateSubmission(slot int32, serial uint64) {
    let lc = slots[CheckSlot(slot)].Lifecycle
    vkCheck(lc.Prepared && lc.FlushPrepared && lc.Recorded, "Resident buffer submission incomplete")
    vkRange(serial != 0uL, "submissionSerial")
  }

  internal func MarkSubmitted(slot int32, serial uint64) {
    ValidateSubmission(slot, serial)
    CommitSubmission(CheckSlot(slot), serial)
  }

  internal func ReconcileSubmitted(slot int32, serial uint64) {
    vkRange(serial != 0uL, "submissionSerial")
    CommitSubmission(CheckSlot(slot), serial)
  }

  internal func EnsureIdleForDispose(label string, includePrepared bool = false) {
    for s in slots {
      let lc = s.Lifecycle
      vkCheck(!((includePrepared && lc.Prepared) || lc.Submitted || lc.LastUseSerial != 0uL),
        "Vulkan $label is still in flight")
    }
  }

  internal func Collect(completedSerial uint64) {
    lastComplete = Math.Max(lastComplete, completedSerial)
    for i in 0 ... slots.Length {
      let lastUse = slots[i].Lifecycle.LastUseSerial
      if !slots[i].Lifecycle.Collect(lastComplete) { continue }
      if slots[i].Capacity > SteadyStagingCapBytes && slots[i].UsedBytes <= InitialStagingBytes {
        if ++slots[i].IdleBurstFrames >= StagingTrimIdleFrames {
          DestroyStagingSlot(i, lastUse)
          slots[i].IdleBurstFrames = 0
        }
      } else { slots[i].IdleBurstFrames = 0 }
    }
    var i = 0
    while i < retired.Count {
      let (buf, alloc, serial) = retired[i]
      if serial <= lastComplete {
        RetireAndDestroy(buf, alloc, serial)
        retired.RemoveAt(i)
      } else { i++ }
    }
  }

  internal func Abort(slot int32) {
    if slot < 0 || slot >= slots.Length { return }
    if umaDirect && slots[slot].Lifecycle.FlushPrepared {
      for j in 0 ... slots.Length { slots[j].UmaNeedsFullSync = true }
      lastCommittedSlot = -1
    }
    ResetSlotRanges(slot)
    slots[slot].Lifecycle.Abort()
    if preparedSlot == slot { preparedSlot = -1 }
  }

  private func ClearAll(retireOnMac bool, clearSerials bool) {
    for i in 0 ... slots.Length {
      let s = retireOnMac ? Math.Max(slots[i].Lifecycle.LastUseSerial, lastSubmit) : 0uL
      slots[i].Lifecycle.Reset()
      DestroyStagingSlot(i, s)
      RetireAndDestroy(slots[i].UmaBuffer, slots[i].UmaAllocation, s)
      slots[i].UmaBuffer = VkBuffer.Null
      slots[i].UmaAllocation = nil
      slots[i].UmaCapacity = 0uL
      slots[i].UmaGen = 0uL
      slots[i].UmaNeedsFullSync = false
      slots[i].CommittedCopyCount = 0
      if clearSerials {
        ResetSlotRanges(i)
        slots[i].IdleBurstFrames = 0
      }
    }
    if mirror != nil {
      NativeMemory.Free(*void(mirror))
      mirror = nil
      mirrorCap = 0uL
      mirrorValidBytes = 0uL
    }
    if umaStageBuf != nil {
      NativeMemory.Free(*void(umaStageBuf))
      umaStageBuf = nil
      umaStageCap = 0uL
    }
    lastCommittedSlot = -1
    let devSerial = retireOnMac ? lastSubmit : 0uL
    RetireAndDestroy(growthBuf, growthAlloc, devSerial)
    growthBuf = VkBuffer.Null
    growthAlloc = nil
    growthBytes = 0uL
    for (buf, alloc, serial) in retired { RetireAndDestroy(buf, alloc, retireOnMac ? serial : 0uL) }
    retired.Clear()
    RetireAndDestroy(devBuf, devAlloc, devSerial)
    devBuf = VkBuffer.Null
    devAlloc = nil
    deviceCap = 0uL
    if clearSerials {
      lastSubmit = 0uL
      lastComplete = 0uL
    }
    preparedSlot = -1
  }

  internal func ResetAfterDeviceLoss() -> ClearAll(false, true)

  public func Dispose() {
    if disposed { return }
    disposed = true
    ClearAll(true, false)
  }

  private func CommitSubmission(i int32, serial uint64) {
    if umaDirect {
      if lastCommittedSlot == i {
        for o in 0 ... slots.Length {
          if o != i { slots[o].UmaNeedsFullSync = true }
        }
      }
      let cnt = slots[i].CopyCount
      if cnt > slots[i].CommittedCopies.Length {
        slots[i].CommittedCopies = GrowArray(slots[i].CommittedCopies, 0, cnt, 8)
      }
      if cnt > 0 { Array.Copy(slots[i].Copies, 0, slots[i].CommittedCopies, 0, cnt) }
      slots[i].CommittedCopyCount = cnt
      lastCommittedSlot = i
    }
    if growthBuf != VkBuffer.Null {
      if serial <= lastComplete { RetireAndDestroy(growthBuf, growthAlloc, serial) }
      else { retired.Add((growthBuf, growthAlloc, serial)) }
      growthBuf = VkBuffer.Null
      growthAlloc = nil
      growthBytes = 0uL
    }
    lastSubmit = Math.Max(lastSubmit, serial)
    slots[i].Lifecycle.AcceptSubmission(serial)
    if preparedSlot == i { preparedSlot = -1 }
  }

  private func AllocStaging(i int32, reqBytes VkDeviceSize) {
    let baseCap = Math.Max(Math.Min(initialBytes, InitialStagingBytes), 256uL)
    let next = GrowCap(slots[i].Capacity == 0uL ? baseCap : slots[i].Capacity, reqBytes, uint64.MaxValue)
    let c = VulkanBufferFactory.CreateMapped(
      device, dispatch, allocator, accounting, next, uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_SRC_BIT),
      VulkanMemoryPolicy.HostVisibleCoherentCached, VulkanMemoryOwnerKind.Staging, ownerId)
    let used = slots[i].UsedBytes
    if used > 0uL && slots[i].Allocation != nil {
      Buffer.MemoryCopy(slots[i].Allocation!!.mapped, c.Allocation.mapped, int64(next), int64(used))
    }
    DestroyStagingSlot(i, slots[i].Lifecycle.LastUseSerial)
    slots[i].Buffer = c.Buffer
    slots[i].Allocation = c.Allocation
    slots[i].Capacity = next
  }

  private func DestroyStagingSlot(i int32, serial uint64 = 0uL) {
    RetireAndDestroy(slots[i].Buffer, slots[i].Allocation, serial)
    slots[i].Buffer = VkBuffer.Null
    slots[i].Allocation = nil
    slots[i].Capacity = 0uL
  }

  private func RetireAndDestroy(buf VkBuffer, alloc VulkanMemoryAllocation?, serial uint64) {
    if buf != VkBuffer.Null && serial > 0uL {
      VulkanSharedRuntime.EnsureMacCommandBuffersRetired(device, serial)
    }
    var b = buf
    var a = alloc
    VulkanBufferFactory.Destroy(device, dispatch, allocator, accounting, ref b, ref a, accounting != nil)
  }

  private func CheckSlot(slot int32) int32 {
    vkRange(slot >= 0 && slot < slots.Length, "slotIndex")
    return slot
  }

  private func EnsureOpen() -> ObjectDisposedException.ThrowIf(disposed, "VulkanResidentGpuBuffer")
}

internal abstract unsafe class VulkanResidentFrameBase : IDisposable {
  protected let maxRange VkDeviceSize
  protected let slotCount int32
  protected let buffer VulkanResidentGpuBuffer
  protected var descriptors VulkanFrameDescriptorOwner
  protected var boundSingleGens []uint64 = [2]uint64
  protected var history VulkanWordHistory
  protected var activeSlot int32 = -1
  protected var disposed bool
  private let typeName string
  private let label string

  protected init(
    device VkDevice, dispatch VkDeviceDispatch, allocator VulkanMemoryAllocator,
    maxRange VkDeviceSize, slotCount int32, accounting VulkanObjectAccounting?,
    initialBytes VkDeviceSize, ownerId uint64, typeName string, label string,
    minRange VkDeviceSize = 16uL, descriptorCount int32 = 0) {
    vkRange(maxRange >= minRange, "nativeMaxStorageBufferRange")
    this.maxRange = maxRange
    this.slotCount = slotCount
    this.typeName = typeName
    this.label = label
    buffer = VulkanResidentGpuBuffer(
      device, dispatch, allocator, maxRange, slotCount, accounting, initialBytes, ownerId)
    if descriptorCount > 0 {
      descriptors = VulkanFrameDescriptorOwner{
        Device: device, Dispatch: dispatch, ObjectAccounting: accounting,
        Sets: [descriptorCount]VkDescriptorSet,
      }
    }
  }

  protected func EnsureOpen() -> ObjectDisposedException.ThrowIf(disposed, typeName)
  protected func CheckSlot(slot int32) {
    EnsureOpen()
    vkRange(slot >= 0 && slot < slotCount, "slotIndex")
  }
  protected func CheckSubmitArgs(slot int32, serial uint64) {
    EnsureOpen()
    vkRange(slot >= 0 && slot < slotCount && serial != 0uL, "submissionSerial")
  }

  protected func SyncSingleDescriptor(slot int32) {
    let gen = buffer.GenerationForSlot(slot)
    if boundSingleGens[slot] != gen {
      descriptors.WriteStorage(slot, 0u, buffer.BufferForSlot(slot))
      boundSingleGens[slot] = gen
    }
  }

  internal open func Collect(completedSubmissionSerial uint64) {
    if !disposed { buffer.Collect(completedSubmissionSerial) }
  }

  protected func RecordCore(cmd VkCommandBuffer, stage VkPipelineStageFlags2) {
    EnsureOpen()
    buffer.RecordSlotIfNeeded(cmd, activeSlot, stage, label)
  }

  protected func BindCore(cmd VkCommandBuffer, layout VkPipelineLayout, set uint32) {
    EnsureOpen()
    if activeSlot < 0 || !buffer.SlotLifecycle(activeSlot).Prepared {
      throw InvalidOperationException("$label is not prepared")
    }
    descriptors.CheckedBind(activeSlot, cmd, layout, set, label)
  }

  internal func ValidateSubmission(slotIndex int32, submissionSerial uint64) {
    CheckSubmitArgs(slotIndex, submissionSerial)
    if activeSlot != slotIndex { throw InvalidOperationException("$label slot has no prepared work") }
    buffer.ValidateSubmission(slotIndex, submissionSerial)
  }

  internal open func MarkSubmitted(slotIndex int32, submissionSerial uint64) {
    ValidateSubmission(slotIndex, submissionSerial)
    buffer.MarkSubmitted(slotIndex, submissionSerial)
    OnAfterSubmit(submissionSerial)
  }

  internal open func ReconcileSubmitted(slotIndex int32, submissionSerial uint64) {
    CheckSubmitArgs(slotIndex, submissionSerial)
    if activeSlot == slotIndex && buffer.SlotLifecycle(slotIndex).Prepared {
      buffer.ReconcileSubmitted(slotIndex, submissionSerial)
      OnAfterSubmit(submissionSerial)
    }
  }

  internal open func Abort(slotIndex int32) {
    if disposed { return }
    if slotIndex >= 0 && slotIndex < slotCount && buffer.SlotLifecycle(slotIndex).Prepared {
      if buffer.SlotUsedBytes(slotIndex) > 0uL { OnInvalidateHistory() }
      buffer.Abort(slotIndex)
    }
    if activeSlot == slotIndex { OnClearActive() }
  }

  protected open func OnAfterSubmit(serial uint64) -> OnClearActive()
  protected open func OnInvalidateHistory() -> history.Invalidate()
  protected open func OnClearActive() { activeSlot = -1 }
  protected open func OnDeviceLoss() { }
  protected open func OnDisposeResources() { }

  internal open func DisposeAfterDeviceLoss() {
    if disposed { return }
    buffer.ResetAfterDeviceLoss()
    history.Reset()
    Array.Clear(boundSingleGens)
    OnDeviceLoss()
    OnClearActive()
    Dispose()
  }

  public open func Dispose() {
    if disposed { return }
    if activeSlot >= 0 { Abort(activeSlot) }
    disposed = true
    descriptors.Destroy()
    OnDisposeResources()
    buffer.Dispose()
  }
}
