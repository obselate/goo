package Goo

internal unsafe sealed class VulkanMemoryBudgetState {
  private const MaximumHeapCount int32 = 16
  private let physicalDevice VkPhysicalDevice
  private let instanceDispatch VkInstanceDispatch
  private let heapCount uint32
  private let extensionAvailable bool
  private let heapBudgets []VkDeviceSize
  private let heapUsages []VkDeviceSize
  private var available bool

  internal prop Available bool{ get -> available }

  internal func HeapBudget(index uint32) uint64? ->
    if available && index < heapCount && (heapBudgets[int32(index)] != 0uL || heapUsages[int32(index)] != 0uL) {
      heapBudgets[int32(index)]
    } else { nil }

  internal func HeapUsage(index uint32) uint64? ->
    if available && index < heapCount { heapUsages[int32(index)] } else { nil }

  internal init(nativePhysicalDevice VkPhysicalDevice, nativeInstanceDispatch VkInstanceDispatch,
    nativeHeapCount uint32, nativeExtensionAvailable bool) {
      if nativePhysicalDevice == VkPhysicalDevice.Null {
        throw ArgumentException("nativePhysicalDevice")
      }
      if nativeHeapCount == 0u || nativeHeapCount > uint32(MaximumHeapCount) {
        throw ArgumentOutOfRangeException("nativeHeapCount")
      }
      physicalDevice = nativePhysicalDevice
      instanceDispatch = nativeInstanceDispatch
      heapCount = nativeHeapCount
      extensionAvailable = nativeExtensionAvailable
      heapBudgets = [MaximumHeapCount]VkDeviceSize
      heapUsages = [MaximumHeapCount]VkDeviceSize
    }

  internal func Refresh() {
    var index int32 = 0
    while index < MaximumHeapCount {
      heapBudgets[index] = 0uL
      heapUsages[index] = 0uL
      index = index + 1
    }
    if !extensionAvailable {
      available = false
      return
    }
    var budgetProperties = VkPhysicalDeviceMemoryBudgetPropertiesEXT{
      sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_MEMORY_BUDGET_PROPERTIES_EXT,
      pNext: nil,
    }
    var properties = VkPhysicalDeviceMemoryProperties2{
      sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_MEMORY_PROPERTIES_2,
      pNext: *void(&budgetProperties),
      memoryProperties: VkPhysicalDeviceMemoryProperties{},
    }
    let getProperties = instanceDispatch.vkGetPhysicalDeviceMemoryProperties2
    getProperties(physicalDevice, &properties)
    let budgetPointer * VkDeviceSize = budgetProperties.heapBudget
    let usagePointer * VkDeviceSize = budgetProperties.heapUsage
    index = 0
    while index < int32(heapCount) {
      heapBudgets[index] = budgetPointer[index]
      heapUsages[index] = usagePointer[index]
      index = index + 1
    }
    available = true
  }
}

internal unsafe partial class VulkanMemoryAllocator : IDisposable {
  private const FallbackHeapShare VkDeviceSize = 2uL

  private let sampledHeapResidentBytes []VkDeviceSize = [int32(VkConstants.VK_MAX_MEMORY_HEAPS)]VkDeviceSize
  private let sampledHeapHeadroom []VkDeviceSize = [int32(VkConstants.VK_MAX_MEMORY_HEAPS)]VkDeviceSize
  private let heapReleaseGenerations []uint64 = [int32(VkConstants.VK_MAX_MEMORY_HEAPS)]uint64
  private let heapRefusalPending []bool = [int32(VkConstants.VK_MAX_MEMORY_HEAPS)]bool
  private var testHeapBudgets []VkDeviceSize = [0]VkDeviceSize
  private var failingAllocationCount int32
  private var lastPolledSerial uint64 = uint64.MaxValue
  private var pressureDeficit VkDeviceSize
  private var evictionCount uint64
  private var allocationRetryCount uint64
  private var pressureCount uint64
  private var cacheGrowthDepth int32
  private var budgetBypass bool

  internal prop DeviceLocalHeap uint32{ get -> deviceLocalHeap }

  internal func ReleaseGeneration(heapIndex uint32) uint64 -> heapReleaseGenerations[int32(heapIndex)]

  internal func BeginCacheGrowth() { cacheGrowthDepth++ }

  internal func EndCacheGrowth() { cacheGrowthDepth-- }

  internal func HeapBudget(heapIndex uint32) VkDeviceSize {
    if testHeapBudgets.Length > 0 {
      return testHeapBudgets[int32(heapIndex)]
    }
    let size = MemoryHeap(memoryProperties, heapIndex).size
    if let sampled = budget.HeapBudget(heapIndex) {
      return Math.Min(sampled, size)
    }
    return size / FallbackHeapShare
  }

  internal func HeapUsage(heapIndex uint32) VkDeviceSize {
    let resident = heapResidentBytes[int32(heapIndex)]
    if testHeapBudgets.Length > 0 || budget.HeapBudget(heapIndex) == nil {
      return resident
    }
    let usage = (budget.HeapUsage(heapIndex) ?? 0uL) + resident
    let sampledResident = sampledHeapResidentBytes[int32(heapIndex)]
    return if usage > sampledResident { usage - sampledResident } else { 0uL }
  }

  internal func Headroom(heapIndex uint32) VkDeviceSize {
    let budgetBytes = HeapBudget(heapIndex)
    let usage = HeapUsage(heapIndex)
    return if usage >= budgetBytes { 0uL } else { budgetBytes - usage }
  }

  internal func Track(allocation VulkanMemoryAllocation, cache VulkanGpuCache, handle int32) {
    allocation.cache = cache
    allocation.cacheHandle = handle
  }

  internal func RefreshBudget() {
    if !disposed {
      for heap in 0 ... int32(memoryProperties.memoryHeapCount) {
        sampledHeapHeadroom[heap] = Headroom(uint32(heap))
      }
      budget.Refresh()
      Array.Copy(heapResidentBytes, sampledHeapResidentBytes, heapResidentBytes.Length)
      for heap in 0 ... int32(memoryProperties.memoryHeapCount) {
        if Headroom(uint32(heap)) > sampledHeapHeadroom[heap] {
          heapReleaseGenerations[heap]++
        }
      }
    }
  }

  internal func BeginFrame(completedSerial uint64) {
    if disposed || completedSerial == lastPolledSerial {
      return
    }
    lastPolledSerial = completedSerial
    RefreshBudget()
    for heap in 0 ... int32(memoryProperties.memoryHeapCount) {
      let budgetBytes = HeapBudget(uint32(heap))
      let usage = HeapUsage(uint32(heap))
      if usage > budgetBytes {
        EvictFor(VulkanMemoryTypeSelection{ heapIndex: uint32(heap) }, VulkanMemoryResourceClass.Image,
          0uL, 1uL, usage - budgetBytes, true)
      }
      if heapRefusalPending[heap] && HasEvictable(uint32(heap)) {
        heapRefusalPending[heap] = false
        heapReleaseGenerations[heap]++
      }
    }
  }

  internal func SetHeadroomForTest(bytes int64?) {
    testHeapBudgets = [0]VkDeviceSize
    for heap in 0 ... heapReleaseGenerations.Length {
      heapReleaseGenerations[heap]++
    }
    var blockIndex int32 = 0
    while blockIndex < blockCount {
      let block = blocks[blockIndex]!!
      if !block.dedicated && block.allocationCount == 0u {
        RemoveBlock(block)
        continue
      }
      blockIndex++
    }
    if let headroom = bytes {
      let testBudgets = [heapResidentBytes.Length]VkDeviceSize
      for heap in 0 ... testBudgets.Length {
        testBudgets[heap] = uint64(Math.Max(0L, int64(heapResidentBytes[heap]) + headroom))
      }
      testHeapBudgets = testBudgets
    }
  }

  internal func FailAllocationsForTest(count int32) {
    failingAllocationCount = count
  }

  private func AcquirePlacement(requirements VkMemoryRequirements,
    selection VulkanMemoryTypeSelection, resourceClass VulkanMemoryResourceClass,
    dedicated bool, dedicatedImage VkImage, dedicatedBuffer VkBuffer) VulkanMemoryPlacement{
      let placementAlignment = PlacementAlignment(requirements.alignment, selection.propertyFlags)
      let placementSpan = if dedicated { requirements.size } else { PlacementSpan(requirements.size, selection.propertyFlags) }
      if let placement = TryAcquirePlacement(requirements, selection, resourceClass, dedicated,
        dedicatedImage, dedicatedBuffer, placementSpan, placementAlignment) {
          return placement
        }
      allocationRetryCount++
      EvictFor(selection, resourceClass, if dedicated { 0uL } else { placementSpan }, placementAlignment,
        pressureDeficit, dedicated)
      budgetBypass = cacheGrowthDepth == 0
      var retried VulkanMemoryPlacement? = nil
      try {
        retried = TryAcquirePlacement(requirements, selection, resourceClass, dedicated,
          dedicatedImage, dedicatedBuffer, placementSpan, placementAlignment)
      } finally {
        budgetBypass = false
      }
      if let placement = retried {
        return placement
      }
      pressureCount++
      heapRefusalPending[int32(selection.heapIndex)] = true
      throw VulkanMemoryPressureException(selection.heapIndex, requirements.size)
    }

  private func EvictFor(selection VulkanMemoryTypeSelection, resourceClass VulkanMemoryResourceClass,
    placementSpan VkDeviceSize, placementAlignment VkDeviceSize, deficit VkDeviceSize, blockReleaseOnly bool) {
      let heap = int32(selection.heapIndex)
      let startBytes = heapResidentBytes[heap]
      var offset VkDeviceSize = 0uL
      while placementSpan == 0uL
        || FindPooledBlock(selection, resourceClass, placementSpan, placementAlignment, ref offset) == nil {
          ReleaseEmptyBlocks(selection.heapIndex)
          if startBytes >= deficit && heapResidentBytes[heap] <= startBytes - deficit {
            return
          }
          if !blockReleaseOnly && placementSpan != 0uL {
            if let victim = OldestWindowAllocation(selection, resourceClass, placementSpan, placementAlignment) {
              victim.cache!!.Evict(victim.cacheHandle)
              evictionCount++
              continue
            }
          }
          guard let victimBlock = OldestEvictableBlock(selection.heapIndex) else {
            return
          }
          EvictBlock(victimBlock)
        }
    }

  private func IsEvictable(allocation VulkanMemoryAllocation, out serial uint64) bool {
    serial = 0uL
    if allocation.state != VulkanMemoryAllocationState.Live || allocation.pendingBind {
      return false
    }
    guard let cache = allocation.cache else { return false }
    guard let candidateSerial = cache.EvictionSerial(allocation.cacheHandle) else { return false }
    serial = candidateSerial
    return true
  }

  private func HasEvictable(heapIndex uint32) bool {
    for i in 0 ... activeCount {
      guard let allocation = activeAllocations[i] else { continue }
      if allocation.heapIndex == heapIndex && IsEvictable(allocation, out _) {
        return true
      }
    }
    return false
  }

  private func CanWindowFit(block VulkanMemoryBlock, candidate VulkanMemoryAllocation,
    size VkDeviceSize, alignment VkDeviceSize) bool {
      var windowStart VkDeviceSize = 0uL
      var windowEnd VkDeviceSize = block.size
      let candidateEnd = candidate.offset + candidate.placementSpan
      for i in 0 ... activeCount {
        guard let other = activeAllocations[i] else { continue }
        if other.state == VulkanMemoryAllocationState.Empty
          || other.block == nil || other.block!! != block {
            continue
          }
        if IsEvictable(other, out _) {
          continue
        }
        let otherEnd = other.offset + other.placementSpan
        if otherEnd <= candidate.offset && otherEnd > windowStart {
          windowStart = otherEnd
        } else if other.offset >= candidateEnd && other.offset < windowEnd {
          windowEnd = other.offset
        } else if other.offset < candidateEnd && otherEnd > candidate.offset {
          return false
        }
      }
      let aligned = AlignUp(windowStart, alignment)
      return aligned <= windowEnd && size <= windowEnd - aligned
    }

  private func BlockEvictionSerial(block VulkanMemoryBlock, out ownerKind VulkanMemoryOwnerKind) uint64? {
    ownerKind = VulkanMemoryOwnerKind.Image
    if block.allocationCount == 0u {
      return nil
    }
    var found uint32 = 0u
    var blockSerial uint64 = 0uL
    var first = true
    for i in 0 ... activeCount {
      guard let allocation = activeAllocations[i] else { continue }
      if allocation.block == nil || allocation.block!! != block {
        continue
      }
      if !IsEvictable(allocation, out var serial) {
        return nil
      }
      if first || serial > blockSerial {
        blockSerial = serial
        ownerKind = allocation.ownerKind
        first = false
      } else if serial == blockSerial && int32(allocation.ownerKind) < int32(ownerKind) {
        ownerKind = allocation.ownerKind
      }
      found++
    }
    return if found == block.allocationCount && !first { blockSerial } else { nil }
  }

  private func OldestWindowAllocation(selection VulkanMemoryTypeSelection,
    resourceClass VulkanMemoryResourceClass, placementSpan VkDeviceSize,
    placementAlignment VkDeviceSize) VulkanMemoryAllocation? {
      var victim VulkanMemoryAllocation? = nil
      var victimSerial uint64 = 0uL
      for i in 0 ... activeCount {
        guard let allocation = activeAllocations[i] else { continue }
        if allocation.heapIndex != selection.heapIndex { continue }
        guard let block = allocation.block else { continue }
        if !CanSharePooledBlock(block, selection, resourceClass) { continue }
        if !IsEvictable(allocation, out var serial) { continue }
        if !CanWindowFit(block, allocation, placementSpan, placementAlignment) { continue }
        if victim == nil || serial < victimSerial
          || serial == victimSerial && int32(allocation.ownerKind) < int32(victim.ownerKind) {
            victim = allocation
            victimSerial = serial
          }
      }
      return victim
    }

  private func OldestEvictableBlock(heapIndex uint32) VulkanMemoryBlock? {
    var victim VulkanMemoryBlock? = nil
    var victimSerial uint64 = 0uL
    var victimKind = VulkanMemoryOwnerKind.Image
    for i in 0 ... blockCount {
      guard let block = blocks[i] else { continue }
      if block.heapIndex != heapIndex { continue }
      guard let serial = BlockEvictionSerial(block, out var ownerKind) else { continue }
      if victim == nil || serial < victimSerial
        || serial == victimSerial && int32(ownerKind) < int32(victimKind) {
          victim = block
          victimSerial = serial
          victimKind = ownerKind
        }
    }
    return victim
  }

  private func EvictBlock(block VulkanMemoryBlock) {
    while block.allocationCount != 0u {
      var nextVictim VulkanMemoryAllocation? = nil
      var nextSerial uint64 = 0uL
      for i in 0 ... activeCount {
        guard let allocation = activeAllocations[i] else { continue }
        if allocation.block == nil || allocation.block!! != block { continue }
        if !IsEvictable(allocation, out var serial) { continue }
        if nextVictim == nil || serial < nextSerial
          || serial == nextSerial && int32(allocation.ownerKind) < int32(nextVictim.ownerKind) {
            nextVictim = allocation
            nextSerial = serial
          }
      }
      guard let victim = nextVictim else { break }
      victim.cache!!.Evict(victim.cacheHandle)
      evictionCount++
    }
    if !block.dedicated && block.allocationCount == 0u {
      RemoveBlock(block)
    }
  }

  private func ReleaseEmptyBlocks(heapIndex uint32) {
    var blockIndex int32 = 0
    while blockIndex < blockCount {
      let block = blocks[blockIndex]!!
      if !block.dedicated && block.heapIndex == heapIndex && block.allocationCount == 0u {
        RemoveBlock(block)
        continue
      }
      blockIndex++
    }
  }
}
