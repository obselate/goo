package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Numerics
import System.Threading

internal data struct VulkanMemoryPolicy(
  Required VkMemoryPropertyFlags, Preferred VkMemoryPropertyFlags) {
  shared {
    internal let DeviceLocalRequired VulkanMemoryPolicy = VulkanMemoryPolicy(
      uint32(VkConstants.VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT), 0u)
    internal let HostVisibleCoherentCached VulkanMemoryPolicy = VulkanMemoryPolicy(
      uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT),
      uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_COHERENT_BIT)
      | uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_CACHED_BIT))
    internal let DeviceLocalHostVisiblePreferred VulkanMemoryPolicy = VulkanMemoryPolicy(
      uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT),
      uint32(VkConstants.VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT)
      | uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_COHERENT_BIT)
      | uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_CACHED_BIT))
  }
}

internal enum VulkanMemoryResourceClass { Buffer; Image }
internal enum VulkanMemoryAllocationState { Empty; Live; Retired }
internal enum VulkanMemoryOwnerKind { Unknown; LayerTarget; GlyphAtlas; ClipAtlas; Staging; Image; Buffer }
internal enum FrameResourceKind {
  MemoryBlock; Buffer; Image; Font; FontFace; ImageSource; Shader; Pipeline; PipelineCache; Swapchain
}

internal unsafe class VulkanMemoryBlock : IProfiledManagedResource {
  public prop ProfileIdentity FrameResourceIdentity? { get; set }
  var memory VkDeviceMemory
  var size VkDeviceSize
  var memoryTypeIndex uint32
  var heapIndex uint32
  var propertyFlags VkMemoryPropertyFlags
  var hostVisible bool
  var hostCoherent bool
  var resourceClass VulkanMemoryResourceClass
  var dedicated bool
  var mapped *void
  var allocationCount uint32
}

internal struct VulkanMemoryMeta {
  var placementSpan VkDeviceSize
  var offset VkDeviceSize
  var activeIndex int32
  var blockFresh bool
  var pendingBind bool
  var state VulkanMemoryAllocationState
  var ownerId uint64
  var cacheHandle int32
}

internal unsafe class VulkanMemoryAllocation : IProfiledManagedResource {
  public prop ProfileIdentity FrameResourceIdentity? { get; set }
  var size VkDeviceSize
  var mapped *void
  var ownerKind VulkanMemoryOwnerKind
  var block VulkanMemoryBlock?
  var cache VulkanGpuCache?
  var m VulkanMemoryMeta
}

internal interface VulkanGpuCache {
  func EvictionSerial(handle int32) uint64?;
  func Evict(handle int32);
}

internal sealed class VulkanMemoryPressureException(heapIndex uint32, bytes VkDeviceSize)
  : InvalidOperationException("Vulkan memory heap $heapIndex cannot hold $bytes bytes") {
  internal let HeapIndex uint32 = heapIndex
}

internal data struct VulkanMemoryPlacement(
  Block VulkanMemoryBlock, Offset VkDeviceSize, Span VkDeviceSize, NewBlock bool)
internal data struct VulkanMemoryTypeSelection(
  memoryTypeIndex uint32, heapIndex uint32, propertyFlags VkMemoryPropertyFlags)

internal data struct VulkanMemoryCounters {
  var allocationEvents uint64
  var liveBytes VkDeviceSize
  var liveAllocations uint64
  var retiredBytes VkDeviceSize
  var retiredAllocations uint64
  var residentBytes VkDeviceSize
  var residentAllocations uint64
  var evictionCount uint64
  var allocationRetryCount uint64
  var pressureCount uint64
}

internal data struct VulkanOwnerMemorySnapshot {
  var OwnerId uint64
  var DeviceLocalRequestedBytes VkDeviceSize
  var DeviceLocalAttributedBytes VkDeviceSize
  var HostStagingRequestedBytes VkDeviceSize
  var HostStagingAttributedBytes VkDeviceSize
  var AllocationCount uint64
}

internal data struct VulkanProfileAccount {
  var liveReq uint64
  var retReq uint64
  var livePlace uint64
  var retPlace uint64
  var liveN uint64
  var retN uint64
}

private unsafe func memTypeAt(p VkPhysicalDeviceMemoryProperties, idx uint32) VkMemoryType {
  vkRng(idx < VkConstants.VK_MAX_MEMORY_TYPES, "index")
  var loc = p
  return (*VkMemoryType(&loc.memoryTypes_0))[idx]
}

private unsafe func memHeapAt(p VkPhysicalDeviceMemoryProperties, idx uint32) VkMemoryHeap {
  vkRng(idx < VkConstants.VK_MAX_MEMORY_HEAPS, "index")
  var loc = p
  return (*VkMemoryHeap(&loc.memoryHeaps_0))[idx]
}

private func isNonCoherent(flags VkMemoryPropertyFlags) bool ->
  (flags & uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT)) != 0u
    && (flags & uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_COHERENT_BIT)) == 0u

private func alignUpSize(v VkDeviceSize, align VkDeviceSize) VkDeviceSize {
  vkRng(align != 0uL, "alignment")
  let rem = v % align
  if rem == 0uL { return v }
  let pad = align - rem
  if v > uint64.MaxValue - pad { throw OverflowException("Vulkan memory alignment overflow") }
  return v + pad
}

private func isOlder(s uint64, k VulkanMemoryOwnerKind, bestS uint64, bestK VulkanMemoryOwnerKind) bool ->
  s < bestS || (s == bestS && int32(k) < int32(bestK))

private func imgPayloadBytes(w int32, h int32, fmt VkFormat, layers uint32) uint64? {
  let bpp uint64 = switch fmt {
    case VkConstants.VK_FORMAT_R8_UNORM: 1uL
    case VkConstants.VK_FORMAT_R8G8B8A8_UNORM, VkConstants.VK_FORMAT_R8G8B8A8_SRGB,
      VkConstants.VK_FORMAT_B8G8R8A8_UNORM, VkConstants.VK_FORMAT_B8G8R8A8_SRGB: 4uL
    case VkConstants.VK_FORMAT_R16G16B16A16_SFLOAT: 8uL
    default: 0uL
  }
  if w <= 0 || h <= 0 || bpp == 0uL || layers == 0u { return nil }
  let px = uint64(w) * uint64(h)
  return px > uint64.MaxValue / bpp / uint64(layers) ? nil : px * bpp * uint64(layers)
}

internal unsafe sealed class VulkanMemoryBudgetState {
  private const MaxHeaps int32 = 16
  private let phys VkPhysicalDevice
  private let inst VkInstanceDispatch
  private let heapCount uint32
  private let hasExt bool
  private let budgets []VkDeviceSize = [MaxHeaps]VkDeviceSize
  private let usages []VkDeviceSize = [MaxHeaps]VkDeviceSize
  private var available bool

  internal prop Available bool { get -> available }
  internal func HeapBudget(idx uint32) uint64? ->
    available && idx < heapCount && (budgets[int32(idx)] != 0uL || usages[int32(idx)] != 0uL)
      ? budgets[int32(idx)] : nil
  internal func HeapUsage(idx uint32) uint64? ->
    available && idx < heapCount ? usages[int32(idx)] : nil

  internal init(
    nativePhysicalDevice VkPhysicalDevice, nativeInstanceDispatch VkInstanceDispatch,
    nativeHeapCount uint32, nativeExtensionAvailable bool) {
    if nativePhysicalDevice == VkPhysicalDevice.Null { throw ArgumentException("nativePhysicalDevice") }
    vkRng(nativeHeapCount != 0u && nativeHeapCount <= uint32(MaxHeaps), "nativeHeapCount")
    phys = nativePhysicalDevice
    inst = nativeInstanceDispatch
    heapCount = nativeHeapCount
    hasExt = nativeExtensionAvailable
  }

  internal func Refresh() {
    Array.Clear(budgets, 0, MaxHeaps)
    Array.Clear(usages, 0, MaxHeaps)
    available = hasExt
    if !hasExt { return }
    var bgt = VkPhysicalDeviceMemoryBudgetPropertiesEXT{
      sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_MEMORY_BUDGET_PROPERTIES_EXT,
    }
    var props = VkPhysicalDeviceMemoryProperties2{
      sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_MEMORY_PROPERTIES_2, pNext: *void(&bgt),
    }
    inst.vkGetPhysicalDeviceMemoryProperties2(phys, &props)
    let bPtr = *VkDeviceSize(bgt.heapBudget)
    let uPtr = *VkDeviceSize(bgt.heapUsage)
    for i in 0 ... int32(heapCount) {
      budgets[i] = bPtr[i]
      usages[i] = uPtr[i]
    }
  }
}

internal unsafe partial class VulkanMemoryAllocator : IDisposable {
  shared {
    private var nextOwnerId int64 = 0L
    internal func NextOwnerId() uint64 -> uint64(Interlocked.Increment(ref nextOwnerId))
  }

  private const MaxTracked uint64 = 1048576uL
  private const BufBlockSize VkDeviceSize = 1048576uL
  private const ImgInitBlockSize VkDeviceSize = 262144uL
  private const ImgBlockSize VkDeviceSize = 4194304uL
  private const BufDedThreshold VkDeviceSize = 524288uL
  private const ImgDedThreshold VkDeviceSize = 2097152uL
  private const MaxHeaps int32 = int32(VkConstants.VK_MAX_MEMORY_HEAPS)

  private let dev VkDevice
  private let vk VkDeviceDispatch
  private let memProps VkPhysicalDeviceMemoryProperties
  private let maxAllocs uint64
  private let atomSize VkDeviceSize
  private let budget VulkanMemoryBudgetState
  private let acc VulkanObjectAccounting?
  private let heapRes []VkDeviceSize = [MaxHeaps]VkDeviceSize
  private let sampledRes []VkDeviceSize = [MaxHeaps]VkDeviceSize
  private let sampledHead []VkDeviceSize = [MaxHeaps]VkDeviceSize
  private let heapRelGens []uint64 = [MaxHeaps]uint64
  private let heapRefused []bool = [MaxHeaps]bool
  private let devLocalHeap uint32
  private let hasDeviceLocalHostVisible bool
  private let active List[VulkanMemoryAllocation] = List[VulkanMemoryAllocation](32)
  private let blocks List[VulkanMemoryBlock] = List[VulkanMemoryBlock](4)
  private var counts VulkanMemoryCounters
  private var lastResult VkResult = VkConstants.VK_SUCCESS
  private var disposed bool
  private var opLimitOn bool
  private var opBytesLeft VkDeviceSize
  private var testBudgets []VkDeviceSize = [0]VkDeviceSize
  private var failCount int32
  private var lastPolled uint64 = uint64.MaxValue
  private var pressDeficit VkDeviceSize
  private var cacheGrowth int32
  private var budgetBypass bool
  private var traceId string?
  private var traceBase int64 = -1L
  private var nextSample int64

  internal var ProfileGeneration uint64
  internal prop Counters VulkanMemoryCounters { get -> counts }
  internal prop RetiredBytes VkDeviceSize { get -> counts.retiredBytes }
  internal prop ResidentBytes VkDeviceSize { get -> counts.residentBytes }
  internal prop BudgetSampleAvailable bool { get -> budget.Available }
  internal prop BudgetSampleCurrent bool { get -> !disposed && budget.Available }
  internal prop LastResult VkResult { get -> lastResult }
  internal prop DeviceLocalHeap uint32 { get -> devLocalHeap }
  internal prop HasDeviceLocalHostVisible bool { get -> hasDeviceLocalHostVisible }
  internal func ReleaseGeneration(heap uint32) uint64 -> heapRelGens[int32(heap)]
  internal func BeginCacheGrowth() { cacheGrowth++ }
  internal func EndCacheGrowth() { cacheGrowth-- }
  internal func FailAllocationsForTest(count int32) { failCount = count }

  internal func TryBeginOperationLimit(bytes VkDeviceSize) bool {
    if opLimitOn { return false }
    opLimitOn = true
    opBytesLeft = bytes
    return true
  }

  internal func EndOperationLimit() VkDeviceSize {
    opLimitOn = false
    return opBytesLeft
  }

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch,
    physicalProperties VkPhysicalDeviceMemoryProperties, allocationLimit uint32,
    physicalNonCoherentAtomSize VkDeviceSize, physicalBufferImageGranularity VkDeviceSize,
    nativeBudget VulkanMemoryBudgetState, nativeObjectAccounting VulkanObjectAccounting?) {
    vkRng(physicalProperties.memoryTypeCount != 0u
      && physicalProperties.memoryTypeCount <= VkConstants.VK_MAX_MEMORY_TYPES, "memoryTypeCount")
    vkRng(physicalProperties.memoryHeapCount != 0u
      && physicalProperties.memoryHeapCount <= VkConstants.VK_MAX_MEMORY_HEAPS, "memoryHeapCount")
    vkRng(allocationLimit != 0u && physicalNonCoherentAtomSize != 0uL
      && physicalBufferImageGranularity != 0uL, "allocatorLimits")
    vkNotNull(nativeBudget != nil, "nativeBudget")
    dev = nativeDevice
    vk = nativeDispatch
    memProps = physicalProperties
    atomSize = physicalNonCoherentAtomSize
    budget = nativeBudget
    acc = nativeObjectAccounting
    maxAllocs = Math.Min(uint64(allocationLimit), MaxTracked)
    devLocalHeap = SelectMemoryType(uint32.MaxValue, VulkanMemoryPolicy.DeviceLocalRequired).heapIndex
    let umaBits = uint32(VkConstants.VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT)
      | uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT)
    var foundUma = false
    for i in 0 ... int32(memProps.memoryTypeCount) {
      let mt = memTypeAt(memProps, uint32(i))
      if (mt.propertyFlags & umaBits) == umaBits {
        foundUma = true
        break
      }
    }
    hasDeviceLocalHostVisible = foundUma
  }

  internal func SelectMemoryType(
    typeBits uint32, policy VulkanMemoryPolicy) VulkanMemoryTypeSelection {
    EnsureOpen()
    let lazyBit = uint32(VkConstants.VK_MEMORY_PROPERTY_LAZILY_ALLOCATED_BIT)
    let hostBit = uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT)
    let (allowLazy, prefBig) = ((policy.Required & lazyBit) != 0u, (policy.Required & hostBit) == 0u)
    var (bestIdx, bestScore, bestHeap, bestPure) = (-1, -1, 0uL, false)
    for i in 0 ... int32(memProps.memoryTypeCount) {
      if (typeBits & (1u << i)) == 0u { continue }
      let mt = memTypeAt(memProps, uint32(i))
      if (!allowLazy && (mt.propertyFlags & lazyBit) != 0u)
        || (mt.propertyFlags & policy.Required) != policy.Required { continue }
      let score = BitOperations.PopCount(mt.propertyFlags & policy.Preferred)
      let hSize = mt.heapIndex < memProps.memoryHeapCount
        ? memHeapAt(memProps, mt.heapIndex).size : 0uL
      let pure = (mt.propertyFlags & hostBit) == 0u
      if bestIdx < 0 || score > bestScore || (score == bestScore && prefBig
        && (hSize > bestHeap || (hSize == bestHeap && pure && !bestPure))) {
        bestIdx = i
        bestScore = score
        bestHeap = hSize
        bestPure = pure
      }
    }
    vkCheck(bestIdx >= 0, "No compatible Vulkan memory type")
    let sel = memTypeAt(memProps, uint32(bestIdx))
    vkCheck(sel.heapIndex < memProps.memoryHeapCount, "Vulkan memory type references invalid heap")
    return VulkanMemoryTypeSelection(uint32(bestIdx), sel.heapIndex, sel.propertyFlags)
  }

  internal func AllocateImage(
    image VkImage, memoryPolicy VulkanMemoryPolicy, forceDedicated bool = false,
    ownerId uint64 = 0uL) VulkanMemoryAllocation {
    vkRng(image != VkImage.Null, "image")
    return AllocResource(VulkanMemoryResourceClass.Image, image, VkBuffer.Null, memoryPolicy, forceDedicated, ownerId)
  }

  internal func AllocateBuffer(
    buffer VkBuffer, memoryPolicy VulkanMemoryPolicy, ownerId uint64 = 0uL) VulkanMemoryAllocation {
    vkRng(buffer != VkBuffer.Null, "buffer")
    return AllocResource(VulkanMemoryResourceClass.Buffer, VkImage.Null, buffer, memoryPolicy, false, ownerId)
  }

  private func AllocResource(
    cls VulkanMemoryResourceClass, img VkImage, buf VkBuffer,
    pol VulkanMemoryPolicy, forceDed bool, ownerId uint64) VulkanMemoryAllocation {
    EnsureOpen()
    lastResult = VkConstants.VK_SUCCESS
    var dedReq = VkMemoryDedicatedRequirements{
      sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_DEDICATED_REQUIREMENTS,
    }
    var reqs = VkMemoryRequirements2{
      sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_REQUIREMENTS_2, pNext: *void(&dedReq),
    }
    let isImg = cls == VulkanMemoryResourceClass.Image
    if isImg {
      var info = VkImageMemoryRequirementsInfo2{
        sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_REQUIREMENTS_INFO_2, image: img,
      }
      vk.vkGetImageMemoryRequirements2(dev, &info, &reqs)
    } else {
      var info = VkBufferMemoryRequirementsInfo2{
        sType: VkConstants.VK_STRUCTURE_TYPE_BUFFER_MEMORY_REQUIREMENTS_INFO_2, buffer: buf,
      }
      vk.vkGetBufferMemoryRequirements2(dev, &info, &reqs)
    }
    let req = reqs.memoryRequirements
    vkCheck(req.size != 0uL && req.alignment != 0uL && req.memoryTypeBits != 0u,
      "Vulkan memory requirements are invalid")
    let sel = SelectMemoryType(req.memoryTypeBits, pol)
    let ded = forceDed || dedReq.requiresDedicatedAllocation != 0u
      || dedReq.prefersDedicatedAllocation != 0u
      || req.size >= (isImg ? ImgDedThreshold : BufDedThreshold)
    if req.size > uint64.MaxValue - counts.liveBytes
      || req.size > uint64.MaxValue - counts.retiredBytes {
      throw OverflowException("Vulkan memory counter overflow")
    }
    vkCheck(active.Count < int32(MaxTracked), "Vulkan tracked allocation limit reached")
    let place = AcquirePlacement(req, sel, cls, ded, img, buf)
    let blk = place.Block
    let a = VulkanMemoryAllocation{
      size: req.size, block: blk,
      m: VulkanMemoryMeta{
        placementSpan: place.Span, offset: place.Offset, activeIndex: active.Count,
        blockFresh: place.NewBlock, pendingBind: true, state: VulkanMemoryAllocationState.Live, ownerId: ownerId,
      },
    }
    blk.allocationCount++
    active.Add(a)
    counts.liveBytes += a.size
    counts.liveAllocations++
    let bindR = if isImg {
      var info = VkBindImageMemoryInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_BIND_IMAGE_MEMORY_INFO,
        image: img, memory: blk.memory, memoryOffset: a.m.offset,
      }
      vk.vkBindImageMemory2(dev, 1u, &info)
    } else {
      var info = VkBindBufferMemoryInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_BIND_BUFFER_MEMORY_INFO,
        buffer: buf, memory: blk.memory, memoryOffset: a.m.offset,
      }
      vk.vkBindBufferMemory2(dev, 1u, &info)
    }
    lastResult = bindR
    if bindR != VkConstants.VK_SUCCESS {
      Release(a)
      throw InvalidOperationException(isImg ? "vkBindImageMemory2 failed" : "vkBindBufferMemory2 failed")
    }
    a.m.pendingBind = false
    return a
  }

  internal func SnapshotOwnerMemory(ownerId uint64) VulkanOwnerMemorySnapshot {
    var snap = VulkanOwnerMemorySnapshot{ OwnerId: ownerId }
    if ownerId == 0uL || disposed { return snap }
    let devBit = uint32(VkConstants.VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT)
    for a in active {
      if a.m.state == VulkanMemoryAllocationState.Empty || a.m.pendingBind || a.m.ownerId != ownerId { continue }
      guard let b = a.block else { continue }
      let attr = b.dedicated ? b.size : a.m.placementSpan
      if a.ownerKind == VulkanMemoryOwnerKind.Staging || a.mapped != nil
        || (b.hostVisible && (b.propertyFlags & devBit) == 0u) {
        snap.HostStagingRequestedBytes += a.size
        snap.HostStagingAttributedBytes += attr
      } else {
        snap.DeviceLocalRequestedBytes += a.size
        snap.DeviceLocalAttributedBytes += attr
      }
      snap.AllocationCount++
    }
    return snap
  }

  internal func Map(a VulkanMemoryAllocation) VkResult {
    lastResult = VkConstants.VK_SUCCESS
    let blk = EnsureUsable(a)
    vkCheck(blk.hostVisible, "Vulkan memory is not host visible")
    if a.mapped != nil { return VkConstants.VK_SUCCESS }
    if blk.mapped == nil {
      lastResult = VkConstants.VK_ERROR_MEMORY_MAP_FAILED
      return lastResult
    }
    a.mapped = *void(nint(blk.mapped) + nint(a.m.offset))
    if a.mapped == nil { lastResult = VkConstants.VK_ERROR_MEMORY_MAP_FAILED }
    return lastResult
  }

  internal func Unmap(a VulkanMemoryAllocation) {
    let _ = EnsureUsable(a)
    a.mapped = nil
  }

  private func SyncRange(
    a VulkanMemoryAllocation, off VkDeviceSize, len VkDeviceSize,
    flush bool, out nativeCall bool) VkResult {
    nativeCall = false
    lastResult = VkConstants.VK_SUCCESS
    let blk = EnsureUsable(a)
    vkRng(len != 0uL && off <= a.size && len <= a.size - off, "mapped range")
    vkCheck(a.m.offset <= blk.size && a.m.placementSpan != 0uL
      && a.m.placementSpan <= blk.size - a.m.offset, "Vulkan memory allocation placement is invalid")
    if a.m.offset > uint64.MaxValue - off || a.m.offset + off > uint64.MaxValue - len {
      throw OverflowException("Vulkan mapped range overflow")
    }
    if blk.hostCoherent { return VkConstants.VK_SUCCESS }
    vkCheck(blk.hostVisible, "Vulkan memory is not host visible")
    vkCheck(a.mapped != nil, "Vulkan memory must be mapped before sync")
    let abs = a.m.offset + off
    let start = abs - (abs % atomSize)
    let end = Math.Min(alignUpSize(abs + len, atomSize), Math.Min(a.m.offset + a.m.placementSpan, blk.size))
    vkCheck(end > start, "Vulkan mapped range is empty")
    var rng = VkMappedMemoryRange{
      sType: VkConstants.VK_STRUCTURE_TYPE_MAPPED_MEMORY_RANGE, memory: blk.memory,
      offset: start, size: end - start,
    }
    nativeCall = flush
    lastResult = flush
      ? vk.vkFlushMappedMemoryRanges(dev, 1u, &rng)
      : vk.vkInvalidateMappedMemoryRanges(dev, 1u, &rng)
    return lastResult
  }

  internal func InvalidateAfterFence(
    a VulkanMemoryAllocation, off VkDeviceSize, len VkDeviceSize) VkResult ->
    SyncRange(a, off, len, false, out _)
  internal func FlushBeforeSubmit(
    a VulkanMemoryAllocation, off VkDeviceSize, len VkDeviceSize) VkResult ->
    SyncRange(a, off, len, true, out _)
  internal func FlushBeforeSubmit(
    a VulkanMemoryAllocation, off VkDeviceSize, len VkDeviceSize, out nativeCall bool) VkResult ->
    SyncRange(a, off, len, true, out nativeCall)

  internal func Retire(a VulkanMemoryAllocation) {
    if a.m.state != VulkanMemoryAllocationState.Live { return }
    if a.size > uint64.MaxValue - counts.retiredBytes {
      throw OverflowException("Vulkan retired memory counter overflow")
    }
    counts.liveBytes -= a.size
    counts.liveAllocations--
    counts.retiredBytes += a.size
    counts.retiredAllocations++
    a.m.state = VulkanMemoryAllocationState.Retired
    if let rec = FrameRecorder.Current {
      ProfileAllocation(rec, a, FrameTraceKind.ResourceLifecycle, VulkanDiagnosticEventIds.ResourceRetire)
    }
  }

  internal func Release(a VulkanMemoryAllocation) {
    if a.m.state == VulkanMemoryAllocationState.Empty { return }
    let blk = a.block
    let dropBlk = blk != nil && (blk.dedicated || (a.m.pendingBind && a.m.blockFresh))
    if let b = blk {
      vkCheck(b.allocationCount != 0u, "Vulkan memory block allocation count underflow")
      b.allocationCount--
      heapRelGens[int32(b.heapIndex)]++
    }
    if a.m.state == VulkanMemoryAllocationState.Live {
      counts.liveBytes -= a.size
      counts.liveAllocations--
    } else if a.m.state == VulkanMemoryAllocationState.Retired {
      counts.retiredBytes -= a.size
      counts.retiredAllocations--
    }
    RemoveActive(a)
    if !a.m.pendingBind {
      if let rec = FrameRecorder.Current {
        ProfileAllocation(rec, a, FrameTraceKind.ResourceLifecycle, VulkanDiagnosticEventIds.ResourceEvict)
      }
    }
    ResetAlloc(a)
    if let b = blk {
      if dropBlk { RemoveBlock(b) }
      else if b.allocationCount == 0u {
        PruneEmptyBlocks(keep: b, matchType: int32(b.memoryTypeIndex), matchClass: b.resourceClass)
      }
    }
  }

  private func TryAcquirePlacement(
    req VkMemoryRequirements, sel VulkanMemoryTypeSelection, cls VulkanMemoryResourceClass,
    ded bool, dedImg VkImage, dedBuf VkBuffer,
    span VkDeviceSize, align VkDeviceSize) VulkanMemoryPlacement? {
    if ded {
      guard let b = CreateBlock(req.size, sel, cls, true, dedImg, dedBuf) else { return nil }
      return VulkanMemoryPlacement(b, 0uL, span, true)
    }
    var off = 0uL
    if let b = FindPooledBlock(sel, cls, span, align, ref off) {
      return VulkanMemoryPlacement(b, off, span, false)
    }
    guard let nb = CreateBlock(BlockSize(req, cls, sel), sel, cls, false, dedImg, dedBuf) else {
      return nil
    }
    if !TryFindOffset(nb, span, align, ref off) {
      RemoveBlock(nb)
      throw InvalidOperationException("Vulkan memory block cannot satisfy requirements")
    }
    return VulkanMemoryPlacement(nb, off, span, true)
  }

  private func FindPooledBlock(
    sel VulkanMemoryTypeSelection, cls VulkanMemoryResourceClass,
    span VkDeviceSize, align VkDeviceSize, ref off VkDeviceSize) VulkanMemoryBlock? {
    for b in blocks {
      if CanShare(b, sel, cls) && TryFindOffset(b, span, align, ref off) { return b }
    }
    return nil
  }

  private func CanShare(b VulkanMemoryBlock, sel VulkanMemoryTypeSelection, cls VulkanMemoryResourceClass) bool ->
    !b.dedicated && b.memoryTypeIndex == sel.memoryTypeIndex && b.resourceClass == cls

  private func BlockSize(
    req VkMemoryRequirements, cls VulkanMemoryResourceClass, sel VulkanMemoryTypeSelection) VkDeviceSize {
    var sz = BufBlockSize
    if cls == VulkanMemoryResourceClass.Image {
      sz = ImgInitBlockSize
      for b in blocks {
        if CanShare(b, sel, cls) && b.size >= sz {
          sz = b.size < ImgBlockSize / 2uL ? b.size * 2uL : ImgBlockSize
        }
      }
      while sz < req.size && sz < ImgBlockSize { sz *= 2uL }
    }
    let (align, span) = (PlaceAlign(req.alignment, sel.propertyFlags), PlaceSpan(req.size, sel.propertyFlags))
    let aligned = alignUpSize(sz, align)
    if span > uint64.MaxValue - (align - 1uL) { throw OverflowException("Block size overflow") }
    let (minSz, rem) = (span + (align - 1uL), Headroom(sel.heapIndex))
    return minSz > rem || rem < aligned ? minSz : aligned
  }

  private func CreateBlock(
    sz VkDeviceSize, sel VulkanMemoryTypeSelection, cls VulkanMemoryResourceClass,
    ded bool, dedImg VkImage, dedBuf VkBuffer) VulkanMemoryBlock? {
    if opLimitOn && sz > opBytesLeft { throw VulkanOperationBudgetException() }
    vkCheck(counts.residentAllocations < maxAllocs && blocks.Count < int32(maxAllocs),
      "Vulkan memory allocation count limit reached")
    vkCheck(sel.heapIndex < memProps.memoryHeapCount, "Vulkan memory allocation invalid heap")
    if counts.residentBytes > uint64.MaxValue - sz {
      throw OverflowException("Vulkan resident memory counter overflow")
    }
    let head = Headroom(sel.heapIndex)
    if sz > head && !budgetBypass {
      pressDeficit = sz - head
      return nil
    }
    var dedInfo = VkMemoryDedicatedAllocateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_DEDICATED_ALLOCATE_INFO, image: dedImg, buffer: dedBuf,
    }
    var info = VkMemoryAllocateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO, pNext: ded ? *void(&dedInfo) : nil,
      allocationSize: sz, memoryTypeIndex: sel.memoryTypeIndex,
    }
    var mem = VkDeviceMemory.Null
    var r = VkConstants.VK_ERROR_OUT_OF_DEVICE_MEMORY
    if failCount > 0 { failCount-- } else { r = vk.vkAllocateMemory(dev, &info, nil, &mem) }
    lastResult = r
    if r == VkConstants.VK_ERROR_OUT_OF_DEVICE_MEMORY || r == VkConstants.VK_ERROR_OUT_OF_HOST_MEMORY {
      pressDeficit = sz
      return nil
    }
    vkCheck(r == VkConstants.VK_SUCCESS && mem != VkDeviceMemory.Null,
      "vkAllocateMemory failed: $r bytes=$sz type=${sel.memoryTypeIndex} heap=${sel.heapIndex}")
    try { acc?.Allocate() } catch (_ Exception) {
      vk.vkFreeMemory(dev, mem, nil)
      rethrow
    }
    counts.allocationEvents++
    if opLimitOn { opBytesLeft -= sz }
    let vis = (sel.propertyFlags & uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT)) != 0u
    let coh = (sel.propertyFlags & uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_COHERENT_BIT)) != 0u
    var mapped *void = nil
    if vis {
      let mr = vk.vkMapMemory(dev, mem, 0uL, VkConstants.VK_WHOLE_SIZE, 0u, *void(&mapped))
      lastResult = mr
      if mr != VkConstants.VK_SUCCESS || mapped == nil {
        vk.vkFreeMemory(dev, mem, nil)
        acc?.Release()
        throw InvalidOperationException("vkMapMemory failed")
      }
    }
    let blk = VulkanMemoryBlock{
      memory: mem, size: sz, memoryTypeIndex: sel.memoryTypeIndex, heapIndex: sel.heapIndex,
      propertyFlags: sel.propertyFlags, hostVisible: vis, hostCoherent: coh,
      resourceClass: cls, dedicated: ded, mapped: mapped,
    }
    blocks.Add(blk)
    counts.residentBytes += sz
    counts.residentAllocations++
    heapRes[int32(sel.heapIndex)] += sz
    if let rec = FrameRecorder.Current {
      ProfileBlock(rec, blk, FrameTraceKind.ResourceLifecycle, VulkanDiagnosticEventIds.ResourceCreate)
    }
    return blk
  }

  private func TryFindOffset(
    blk VulkanMemoryBlock, sz VkDeviceSize, align VkDeviceSize, ref off VkDeviceSize) bool {
    var cur = 0uL
    while true {
      let rem = cur % align
      let pad = rem == 0uL ? 0uL : align - rem
      if cur > uint64.MaxValue - pad { return false }
      let aligned = cur + pad
      if aligned > blk.size { return false }
      var (overlap, overlapEnd) = (false, aligned)
      var (nextStart, nextEnd) = (uint64.MaxValue, uint64.MaxValue)
      for a in active {
        if a.m.state == VulkanMemoryAllocationState.Empty || a.block != blk { continue }
        if a.m.offset > uint64.MaxValue - a.m.placementSpan {
          throw OverflowException("Vulkan memory allocation placement overflow")
        }
        let end = a.m.offset + a.m.placementSpan
        if a.m.offset < aligned && end > aligned {
          overlap = true
          if end > overlapEnd { overlapEnd = end }
        } else if a.m.offset >= aligned && a.m.offset < nextStart {
          nextStart = a.m.offset
          nextEnd = end
        }
      }
      if overlap { cur = overlapEnd }
      else if nextStart == uint64.MaxValue {
        if sz > blk.size - aligned { return false }
        off = aligned
        return true
      } else if sz <= nextStart - aligned {
        off = aligned
        return true
      } else { cur = nextEnd }
    }
  }

  private func PlaceAlign(req VkDeviceSize, flags VkMemoryPropertyFlags) VkDeviceSize ->
    isNonCoherent(flags) && req < atomSize ? atomSize : req
  private func PlaceSpan(sz VkDeviceSize, flags VkMemoryPropertyFlags) VkDeviceSize ->
    isNonCoherent(flags) ? alignUpSize(sz, atomSize) : sz

  private func RemoveActive(a VulkanMemoryAllocation) {
    let i = a.m.activeIndex
    if i < 0 || i >= active.Count { return }
    let last = active.Count - 1
    if i != last {
      let moved = active[last]
      active[i] = moved
      moved.m.activeIndex = i
    }
    active.RemoveAt(last)
    a.m.activeIndex = -1
  }

  private func FreeBlockNative(b VulkanMemoryBlock) {
    if b.mapped != nil {
      vk.vkUnmapMemory(dev, b.memory)
      b.mapped = nil
    }
    if b.memory != VkDeviceMemory.Null {
      vk.vkFreeMemory(dev, b.memory, nil)
      if let rec = FrameRecorder.Current {
        ProfileBlock(rec, b, FrameTraceKind.ResourceLifecycle, VulkanDiagnosticEventIds.ResourceEvict)
      }
      acc?.Release()
      b.memory = VkDeviceMemory.Null
    }
  }

  private func RemoveBlock(b VulkanMemoryBlock) {
    for i in 0 ... blocks.Count {
      if blocks[i] != b { continue }
      FreeBlockNative(b)
      b.allocationCount = 0u
      heapRes[int32(b.heapIndex)] -= b.size
      counts.residentBytes -= b.size
      counts.residentAllocations--
      let last = blocks.Count - 1
      if i != last { blocks[i] = blocks[last] }
      blocks.RemoveAt(last)
      return
    }
  }

  private func PruneEmptyBlocks(
    heapFilter int32 = -1, keep VulkanMemoryBlock? = nil,
    matchType int32 = -1, matchClass VulkanMemoryResourceClass? = nil) {
    var i = 0
    while i < blocks.Count {
      let c = blocks[i]
      if !c.dedicated && c.allocationCount == 0u && (keep == nil || c != keep)
        && (heapFilter < 0 || int32(c.heapIndex) == heapFilter)
        && (matchType < 0 || int32(c.memoryTypeIndex) == matchType)
        && (matchClass == nil || c.resourceClass == matchClass) {
        RemoveBlock(c)
        continue
      }
      i++
    }
  }

  private func EnsureUsable(a VulkanMemoryAllocation) VulkanMemoryBlock {
    guard let b = a.block else { throw InvalidOperationException("Vulkan memory allocation is not live") }
    vkCheck(a.m.state == VulkanMemoryAllocationState.Live && b.memory != VkDeviceMemory.Null, "Vulkan memory allocation is not live")
    return b
  }
  private func EnsureOpen() -> ObjectDisposedException.ThrowIf(disposed, "VulkanMemoryAllocator")

  private func ResetAlloc(a VulkanMemoryAllocation) {
    a.size = 0uL
    a.mapped = nil
    a.block = nil
    a.cache = nil
    a.m = VulkanMemoryMeta{ activeIndex: -1 }
  }

  internal func HeapBudget(heap uint32) VkDeviceSize {
    if testBudgets.Length > 0 { return testBudgets[int32(heap)] }
    let sz = memHeapAt(memProps, heap).size
    if let s = budget.HeapBudget(heap) { return Math.Min(s, sz) }
    return sz / 2uL
  }

  internal func HeapUsage(heap uint32) VkDeviceSize {
    let res = heapRes[int32(heap)]
    if testBudgets.Length > 0 || budget.HeapBudget(heap) == nil { return res }
    let (u, s) = ((budget.HeapUsage(heap) ?? 0uL) + res, sampledRes[int32(heap)])
    return u > s ? u - s : 0uL
  }

  internal func Headroom(heap uint32) VkDeviceSize {
    let (b, u) = (HeapBudget(heap), HeapUsage(heap))
    return u >= b ? 0uL : b - u
  }

  internal func Track(a VulkanMemoryAllocation, cache VulkanGpuCache, handle int32) {
    a.cache = cache
    a.m.cacheHandle = handle
  }

  internal func RefreshBudget() {
    if disposed { return }
    let n = int32(memProps.memoryHeapCount)
    for h in 0 ... n { sampledHead[h] = Headroom(uint32(h)) }
    budget.Refresh()
    Array.Copy(heapRes, sampledRes, heapRes.Length)
    for h in 0 ... n { if Headroom(uint32(h)) > sampledHead[h] { heapRelGens[h]++ } }
  }

  internal func BeginFrame(doneSerial uint64) {
    if disposed || doneSerial == lastPolled { return }
    lastPolled = doneSerial
    RefreshBudget()
    for h in 0 ... int32(memProps.memoryHeapCount) {
      let idx = uint32(h)
      let (b, u) = (HeapBudget(idx), HeapUsage(idx))
      if u > b {
        EvictFor(VulkanMemoryTypeSelection(0u, idx, 0u), VulkanMemoryResourceClass.Image, 0uL, 1uL, u - b, true)
      }
      if heapRefused[h] && HasEvictable(idx) {
        heapRefused[h] = false
        heapRelGens[h]++
      }
    }
  }

  internal func SetHeadroomForTest(bytes int64?) {
    testBudgets = [0]VkDeviceSize
    for h in 0 ... heapRelGens.Length { heapRelGens[h]++ }
    PruneEmptyBlocks()
    if let head = bytes {
      let tb = [heapRes.Length]VkDeviceSize
      for h in 0 ... tb.Length { tb[h] = uint64(Math.Max(0L, int64(heapRes[h]) + head)) }
      testBudgets = tb
    }
  }

  private func AcquirePlacement(
    req VkMemoryRequirements, sel VulkanMemoryTypeSelection, cls VulkanMemoryResourceClass,
    ded bool, dedImg VkImage, dedBuf VkBuffer) VulkanMemoryPlacement {
    let align = PlaceAlign(req.alignment, sel.propertyFlags)
    let span = ded ? req.size : PlaceSpan(req.size, sel.propertyFlags)
    if let p = TryAcquirePlacement(req, sel, cls, ded, dedImg, dedBuf, span, align) { return p }
    counts.allocationRetryCount++
    EvictFor(sel, cls, ded ? 0uL : span, align, pressDeficit, ded)
    budgetBypass = cacheGrowth == 0
    var retried VulkanMemoryPlacement?
    try { retried = TryAcquirePlacement(req, sel, cls, ded, dedImg, dedBuf, span, align) }
    finally { budgetBypass = false }
    if let p = retried { return p }
    counts.pressureCount++
    heapRefused[int32(sel.heapIndex)] = true
    throw VulkanMemoryPressureException(sel.heapIndex, req.size)
  }

  private func EvictFor(
    sel VulkanMemoryTypeSelection, cls VulkanMemoryResourceClass,
    span VkDeviceSize, align VkDeviceSize, deficit VkDeviceSize, blockOnly bool) {
    let (h, start) = (int32(sel.heapIndex), heapRes[int32(sel.heapIndex)])
    var off = 0uL
    while span == 0uL || FindPooledBlock(sel, cls, span, align, ref off) == nil {
      PruneEmptyBlocks(heapFilter: h)
      if start >= deficit && heapRes[h] <= start - deficit { return }
      if !blockOnly && span != 0uL {
        if let v = OldestAlloc(sel, cls, span, align, nil) {
          v.cache!!.Evict(v.m.cacheHandle)
          counts.evictionCount++
          continue
        }
      }
      guard let vb = OldestEvictableBlock(sel.heapIndex) else { return }
      while vb.allocationCount != 0u {
        guard let v = OldestAlloc(sel, cls, 0uL, 0uL, vb) else { break }
        v.cache!!.Evict(v.m.cacheHandle)
        counts.evictionCount++
      }
      if !vb.dedicated && vb.allocationCount == 0u { RemoveBlock(vb) }
    }
  }

  private func IsEvictable(a VulkanMemoryAllocation, out serial uint64) bool {
    serial = 0uL
    if a.m.state != VulkanMemoryAllocationState.Live || a.m.pendingBind { return false }
    guard let c = a.cache, let s = c.EvictionSerial(a.m.cacheHandle) else { return false }
    serial = s
    return true
  }

  private func HasEvictable(heap uint32) bool {
    for a in active { if a.block?.heapIndex == heap && IsEvictable(a, out _) { return true } }
    return false
  }

  private func CanWindowFit(
    blk VulkanMemoryBlock, cand VulkanMemoryAllocation,
    sz VkDeviceSize, align VkDeviceSize) bool {
    var (win0, win1) = (0uL, blk.size)
    let cEnd = cand.m.offset + cand.m.placementSpan
    for o in active {
      if o.m.state == VulkanMemoryAllocationState.Empty || o.block != blk || IsEvictable(o, out _) { continue }
      let oEnd = o.m.offset + o.m.placementSpan
      if oEnd <= cand.m.offset && oEnd > win0 { win0 = oEnd }
      else if o.m.offset >= cEnd && o.m.offset < win1 { win1 = o.m.offset }
      else if o.m.offset < cEnd && oEnd > cand.m.offset { return false }
    }
    let aligned = alignUpSize(win0, align)
    return aligned <= win1 && sz <= win1 - aligned
  }

  private func BlockEvictionSerial(blk VulkanMemoryBlock, out kind VulkanMemoryOwnerKind) uint64? {
    kind = VulkanMemoryOwnerKind.Image
    if blk.allocationCount == 0u { return nil }
    var (found, maxS, first) = (0u, 0uL, true)
    for a in active {
      if a.block != blk { continue }
      if !IsEvictable(a, out var s) { return nil }
      if first || s > maxS {
        maxS = s
        kind = a.ownerKind
        first = false
      } else if s == maxS && int32(a.ownerKind) < int32(kind) { kind = a.ownerKind }
      found++
    }
    return found == blk.allocationCount && !first ? maxS : nil
  }

  private func OldestAlloc(
    sel VulkanMemoryTypeSelection, cls VulkanMemoryResourceClass,
    span VkDeviceSize, align VkDeviceSize, onlyBlk VulkanMemoryBlock?) VulkanMemoryAllocation? {
    var v VulkanMemoryAllocation?
    var vS = 0uL
    for a in active {
      if onlyBlk != nil {
        if a.block != onlyBlk { continue }
      } else {
        guard let b = a.block else { continue }
        if b.heapIndex != sel.heapIndex || !CanShare(b, sel, cls)
          || !CanWindowFit(b, a, span, align) { continue }
      }
      if !IsEvictable(a, out var s) { continue }
      if v == nil || isOlder(s, a.ownerKind, vS, v.ownerKind) {
        v = a
        vS = s
      }
    }
    return v
  }

  private func OldestEvictableBlock(heap uint32) VulkanMemoryBlock? {
    var v VulkanMemoryBlock?
    var vS = 0uL
    var vK = VulkanMemoryOwnerKind.Image
    for b in blocks {
      if b.heapIndex != heap { continue }
      guard let s = BlockEvictionSerial(b, out var k) else { continue }
      if v == nil || isOlder(s, k, vS, vK) {
        v = b
        vS = s
        vK = k
      }
    }
    return v
  }

  internal func ProfileSnapshot(rec FrameRecorder, force bool = false) {
    let now = Stopwatch.GetTimestamp()
    let baseline = traceId != rec.TraceId || traceBase != rec.BaselineVersion
    if !force && !baseline && now < nextSample { return }
    traceId = rec.TraceId
    traceBase = rec.BaselineVersion
    nextSample = now + Stopwatch.Frequency / 2L
    if baseline {
      for b in blocks { ProfileBlock(rec, b, FrameTraceKind.ResourceBaseline, VulkanDiagnosticEventIds.ResourceCreate) }
      for a in active {
        if !a.m.pendingBind { ProfileAllocation(rec, a, FrameTraceKind.ResourceBaseline, VulkanDiagnosticEventIds.ResourceCreate) }
      }
    }
    let accs *VulkanProfileAccount = stackalloc[7]VulkanProfileAccount
    for i in 0 ... 7 { accs[i] = VulkanProfileAccount{} }
    for a in active {
      if a.m.pendingBind { continue }
      let o = int32(a.ownerKind)
      var item = accs[o]
      if a.m.state == VulkanMemoryAllocationState.Live {
        item.liveReq += a.size
        item.livePlace += a.m.placementSpan
        item.liveN++
      } else if a.m.state == VulkanMemoryAllocationState.Retired {
        item.retReq += a.size
        item.retPlace += a.m.placementSpan
        item.retN++
      }
      accs[o] = item
    }
    for o in 0 ... 7 {
      let item = accs[o]
      ProfileCounter(rec, now, "vulkan.live.requirements", item.liveReq, item.liveN, o)
      ProfileCounter(rec, now, "vulkan.retired.requirements", item.retReq, item.retN, o)
      ProfileCounter(rec, now, "vulkan.live.placement", item.livePlace, nil, o)
      ProfileCounter(rec, now, "vulkan.retired.placement", item.retPlace, nil, o)
    }
    ProfileCounter(rec, now, "vulkan.blocks", counts.residentBytes, counts.residentAllocations)
    let valid = budget.Available ? "available" : "unavailable"
    for h in 0 ... int32(memProps.memoryHeapCount) {
      let idx = uint32(h)
      let flags = uint64(memHeapAt(memProps, idx).flags)
      ProfileCounter(rec, now, "driver.heap.usage.estimate", budget.HeapUsage(idx),
        heap: h, flags: flags, validity: valid)
      ProfileCounter(rec, now, "driver.heap.budget", budget.HeapBudget(idx),
        heap: h, flags: flags, validity: valid)
      ProfileCounter(rec, now, "driver.heap.headroom", Headroom(idx), heap: h, flags: flags)
    }
  }

  private func ProfileCtx() FrameTraceContext ->
    FrameTraceContext{ DeviceId: uint64(dev), DeviceGeneration: ProfileGeneration }

  private func ProfileCounter(
    rec FrameRecorder, now int64, name string, val uint64?, count uint64? = nil,
    owner int32? = nil, heap int32? = nil, flags uint64? = nil, validity string = "available") {
    let dt = now - rec.Origin
    rec.Publish(FrameTraceRecord{
      Kind: FrameTraceKind.Counter, Ticks: dt, SampleTicks: dt,
      ThreadId: Environment.CurrentManagedThreadId, Context: ProfileCtx(),
      EventId: VulkanDiagnosticEventIds.LiveMemory, Category: VulkanDiagnosticCategories.Allocator, Name: name,
      Source: heap != nil ? "VK_EXT_memory_budget" : "vulkan.allocator",
      Value0: val, Value1: count, OwnerKind: owner, HeapIndex: heap, HeapFlags: flags,
      Validity: validity, Unit: "bytes",
    })
  }

  internal func ProfileBlock(rec FrameRecorder, blk VulkanMemoryBlock, kind FrameTraceKind, eventId uint64) {
    let id = rec.ManagedResource(blk)
    if id == 0uL || (kind == FrameTraceKind.ResourceBaseline && !rec.NeedsResourceBaseline(id)) { return }
    rec.Publish(FrameTraceRecord{
      Kind: kind, Ticks: Stopwatch.GetTimestamp() - rec.Origin,
      ThreadId: Environment.CurrentManagedThreadId, Context: ProfileCtx(),
      EventId: eventId, Category: VulkanDiagnosticCategories.Allocator, ResourceId: id, ResourceGeneration: 1uL,
      ResourceKind: int32(FrameResourceKind.MemoryBlock), BlockBytes: blk.size,
      MemoryType: int32(blk.memoryTypeIndex), HeapIndex: int32(blk.heapIndex),
      HeapFlags: uint64(memHeapAt(memProps, blk.heapIndex).flags), Dedicated: blk.dedicated,
      Source: "vulkan.block", Validity: kind == FrameTraceKind.ResourceBaseline ? "already-live" : "available",
    })
    if kind == FrameTraceKind.ResourceLifecycle && eventId == VulkanDiagnosticEventIds.ResourceEvict {
      rec.ReleaseManagedResource(blk)
    }
  }

  internal func ProfileAllocation(
    rec FrameRecorder, a VulkanMemoryAllocation, kind FrameTraceKind, eventId uint64,
    payloadBytes uint64? = nil, width int32? = nil, height int32? = nil,
    format VkFormat = 0, layers uint32 = 1u) {
    guard let blk = a.block, let parent = rec.ManagedIdentity(blk, out var isNew) else { return }
    if isNew { ProfileBlock(rec, blk, FrameTraceKind.ResourceBaseline, VulkanDiagnosticEventIds.ResourceCreate) }
    guard let ident = rec.ManagedIdentity(a, out var first) else { return }
    if kind == FrameTraceKind.ResourceBaseline && !rec.NeedsResourceBaseline(ident.Value) { return }
    if width != nil && height != nil {
      ident.Width = width
      ident.Height = height
      ident.PayloadBytes = imgPayloadBytes(width, height, format, layers)
    }
    if payloadBytes != nil { ident.PayloadBytes = payloadBytes }
    if first && eventId != VulkanDiagnosticEventIds.ResourceCreate {
      ProfileAllocation(rec, a, FrameTraceKind.ResourceBaseline, VulkanDiagnosticEventIds.ResourceCreate)
    }
    let resKind = blk.resourceClass == VulkanMemoryResourceClass.Image ? FrameResourceKind.Image : FrameResourceKind.Buffer
    let ret = a.m.state == VulkanMemoryAllocationState.Retired
    rec.Publish(FrameTraceRecord{
      Kind: kind, Ticks: Stopwatch.GetTimestamp() - rec.Origin,
      ThreadId: Environment.CurrentManagedThreadId, Context: ProfileCtx(),
      EventId: eventId, Category: VulkanDiagnosticCategories.Allocator, ResourceId: ident.Value, ParentId: parent.Value,
      ResourceGeneration: 1uL, ResourceKind: int32(resKind), OwnerKind: int32(a.ownerKind),
      PayloadBytes: ident.PayloadBytes, RequirementBytes: a.size, PlacementBytes: a.m.placementSpan,
      MemoryType: int32(blk.memoryTypeIndex), HeapIndex: int32(blk.heapIndex),
      HeapFlags: uint64(memHeapAt(memProps, blk.heapIndex).flags), Dedicated: blk.dedicated,
      Width: ident.Width, Height: ident.Height, Source: ret ? "vulkan.retired" : "vulkan.allocation",
      Validity: kind == FrameTraceKind.ResourceBaseline ? (ret ? "already-retired" : "already-live") : "available",
    })
    if kind == FrameTraceKind.ResourceLifecycle && eventId == VulkanDiagnosticEventIds.ResourceEvict { rec.ReleaseManagedResource(a) }
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    for a in active {
      if !a.m.pendingBind {
        if let rec = FrameRecorder.Current {
          ProfileAllocation(rec, a, FrameTraceKind.ResourceLifecycle, VulkanDiagnosticEventIds.ResourceEvict)
        }
      }
      ResetAlloc(a)
    }
    active.Clear()
    for b in blocks { FreeBlockNative(b) }
    blocks.Clear()
    Array.Clear(heapRes, 0, heapRes.Length)
    counts = VulkanMemoryCounters{
      allocationEvents: counts.allocationEvents, evictionCount: counts.evictionCount,
      allocationRetryCount: counts.allocationRetryCount, pressureCount: counts.pressureCount,
    }
  }
}
