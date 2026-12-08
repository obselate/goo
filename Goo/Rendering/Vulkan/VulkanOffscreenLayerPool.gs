package Goo

import System
import System.Collections.Generic
import System.Diagnostics

private struct LayerPoolSlot {
  internal var Target VulkanOffscreenLayerTarget?
  internal var DescriptorSet VkDescriptorSet
  internal var Leased bool
  internal var InFrame bool
  internal var Reserved bool
}

private struct PyramidPoolSlot {
  internal var Pyramid VulkanBackdropMipPyramid?
  internal var Leased bool
  internal var InFrame bool
  internal var Reserved bool
}

internal unsafe sealed class VulkanOffscreenLayerPool : IVulkanFrameResource, VulkanGpuCache {
  private const IdleRetirementSerials uint64 = 2uL
  private const PyramidHandleOffset int32 = 0x100000
  private const SteadyBucketAlignment uint32 = 64u
  private const ResizeBucketAlignment uint32 = 128u
  private const OversizeReuseAllowance uint32 = 128u
  private const IdleRetainedTargetCount int32 = 2
  private const IdleRetainedMaxBytes VkDeviceSize = 16_777_216uL
  private const HoistMaxBytes VkDeviceSize = 67_108_864uL
  private const MaxLayerDepth int32 = 32
  private const StackDescriptorThreshold int32 = 64

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let objectAccounting VulkanObjectAccounting?
  private let diagnostics VulkanDiagnostics?
  private let ownerId uint64
  private let targetFormat VkFormat
  private let descriptorLayout VkDescriptorSetLayout
  private let mipSampledLayout VkDescriptorSetLayout
  private let mipStorageLayout VkDescriptorSetLayout
  private var targetSlots []LayerPoolSlot
  private var pyramidSlots []PyramidPoolSlot
  private let descriptorPools List[VkDescriptorPool]
  private var sampler VkSampler = VkSampler.Null
  private let maximumDimension uint32
  private var requestedWidth uint32
  private var requestedHeight uint32
  private var profileResidentBytes uint64 = uint64.MaxValue
  private var lastResizeTicks int64
  private var bucketAllocationActive bool
  private var layerResolutionShift int32
  private var layerExtents []VkExtent2D = [0]VkExtent2D
  private var layerReservations []int32 = [0]int32
  private var effectScratchReservations []int32 = [0]int32
  private var layerHoisted []bool = [0]bool
  private var hoistedLayerCount int32
  private var lastFailedRequestBytes VkDeviceSize
  private var fullResolutionRequiredBytes VkDeviceSize
  private var pressureLayerOperations (List[ValueTuple[uint32, uint32, bool, bool]])? = nil
  private var pressureBackdropBlurCount int32
  private var residentBytes VkDeviceSize
  private var descriptorPoolCount int32
  private var samplerAccounted bool
  private var descriptorSetsAccounted int32
  private var lastCollectedSerial uint64
  private var disposed bool

  internal prop ResidentBytes VkDeviceSize { get -> residentBytes }
  internal prop LayerResolutionShift int32 { get -> layerResolutionShift }
  internal prop HasHoistedLayers bool { get -> hoistedLayerCount > 0 }
  internal func IsLayerHoisted(layerIndex int32) bool ->
    layerIndex >= 0 && layerIndex < layerHoisted.Length && layerHoisted[layerIndex]
  internal prop LiveTargetCount int32 {
    get {
      var result int32 = 0
      for i in 0 ... targetSlots.Length { if targetSlots[i].Target != nil { result++ } }
      for i in 0 ... pyramidSlots.Length { if pyramidSlots[i].Pyramid != nil { result++ } }
      return result
    }
  }
  internal prop LeasedTargetCount int32 {
    get {
      var result int32 = 0
      for i in 0 ... targetSlots.Length { if targetSlots[i].Leased { result++ } }
      for i in 0 ... pyramidSlots.Length { if pyramidSlots[i].Leased { result++ } }
      return result
    }
  }

  internal init(nativeDevice VkDevice, nativeDispatch VkDeviceDispatch,
    nativeAllocator VulkanMemoryAllocator, nativeDescriptorLayout VkDescriptorSetLayout,
    nativeMipSampledLayout VkDescriptorSetLayout, nativeMipStorageLayout VkDescriptorSetLayout,
    colorFormat VkFormat, nativeObjectAccounting VulkanObjectAccounting?,
    initialTargetCapacity int32, maximumImageDimension uint32, nativeDiagnostics VulkanDiagnostics?,
    memoryOwnerId uint64 = 0uL) {
      if nativeDevice == VkDevice.Null { throw ArgumentException("Vulkan layer pool device is invalid") }
      if nativeDescriptorLayout == VkDescriptorSetLayout.Null || nativeMipSampledLayout == VkDescriptorSetLayout.Null
        || nativeMipStorageLayout == VkDescriptorSetLayout.Null {
        throw ArgumentException("Vulkan layer pool descriptor layout is invalid")
      }
      if initialTargetCapacity <= 0 { throw ArgumentOutOfRangeException("initialTargetCapacity") }
      device = nativeDevice
      dispatch = nativeDispatch
      allocator = nativeAllocator
      descriptorLayout = nativeDescriptorLayout
      mipSampledLayout = nativeMipSampledLayout
      mipStorageLayout = nativeMipStorageLayout
      targetFormat = colorFormat
      objectAccounting = nativeObjectAccounting
      diagnostics = nativeDiagnostics
      ownerId = memoryOwnerId
      maximumDimension = maximumImageDimension
      targetSlots = [initialTargetCapacity]LayerPoolSlot
      pyramidSlots = [4]PyramidPoolSlot
      descriptorPools = List[VkDescriptorPool]()
      PublishStats()
      try {
        CreateDescriptorResources(initialTargetCapacity, 0)
        sampler = CreateSampler()
      } catch (_ Exception) {
        try { Dispose() } catch (_ Exception) { }
        rethrow
      }
    }

  internal func PrepareLayerBudget(frame SceneFrame, completedSerial uint64) {
    bucketAllocationActive = lastResizeTicks > 0L
      && Stopwatch.GetTimestamp() - lastResizeTicks < Stopwatch.Frequency / 5L
    if layerExtents.Length < frame.LayerCount {
      layerExtents = [frame.LayerCount]VkExtent2D
      layerReservations = [frame.LayerCount * 2]int32
      effectScratchReservations = [frame.LayerCount * 2]int32
      layerHoisted = [frame.LayerCount]bool
    }
    for i in 0 ... frame.LayerCount * 2 { effectScratchReservations[i] = -1 }
    let reservations * int32 = stackalloc[MaxLayerDepth * 2]int32
    let beginIndices * int32 = stackalloc[MaxLayerDepth]int32
    let targetSlot * int32 = stackalloc[1]int32
    let sameShape = layerResolutionShift > 0 && LayerShapeMatches(frame)
    if !sameShape { fullResolutionRequiredBytes = 0uL }
    if layerResolutionShift > 0 {
      let capacity = residentBytes + allocator.Headroom(allocator.DeviceLocalHeap)
      var recoveryShift int32 = 0
      while recoveryShift < layerResolutionShift
        && (fullResolutionRequiredBytes >> (recoveryShift * 2)) > capacity { recoveryShift++ }
      layerResolutionShift = recoveryShift
    }
    let exactRequiredBytes = fullResolutionRequiredBytes
    var hoistEnabled = layerResolutionShift == 0 && CanHoistTopLevelLayers(frame)
    while true {
      var depth int32 = 0
      var rectClipDepth int32 = 0
      var available = true
      hoistedLayerCount = 0
      for i in 0 ... frame.LayerCount { layerHoisted[i] = false }
      let divisor = 1u << layerResolutionShift
      // Simulate the two-pass execution order when hoisting is enabled: RecordPreRootLayers acquires
      // every hoisted top-level target (and runs nested layers inside them) before RecordInsideRendering
      // composites hoisted layers (including their clipped effect scratch) and non-hoisted root work.
      if hoistEnabled {
        var inHoisted = false
        for drawIndex in 0 ... frame.DrawRefCount {
          let reference = frame.DrawRefs[drawIndex]
          if reference.Kind == SceneDrawKind.RectClipBegin {
            rectClipDepth++
          } else if reference.Kind == SceneDrawKind.RectClipEnd {
            if rectClipDepth > 0 { rectClipDepth-- }
          } else if reference.Kind == SceneDrawKind.LayerBegin {
            if depth >= MaxLayerDepth { throw InvalidOperationException("Vulkan layer depth exceeded") }
            let layer = frame.Layer(reference.Index)
            let reserveHere = if depth == 0 { !NeedsBackdrop(layer) } else { inHoisted }
            if depth == 0 { inHoisted = reserveHere }
            if reserveHere {
              let capacityEligible = layer.EffectIndex < 0
                || frame.ShaderEffects[layer.EffectIndex].Program == BackdropBlurEffect.Shared
              let width = Math.Max(1u, (layer.ExtentWidth + divisor - 1u) / divisor)
              let height = Math.Max(1u, (layer.ExtentHeight + divisor - 1u) / divisor)
              layerExtents[reference.Index] = VkExtent2D{ width: width, height: height }
              targetSlot[0] = -1
              if Acquire(width, height, completedSerial, targetSlot, width == 1u && height == 1u,
                capacityEligible) == nil {
                available = false
                break
              }
              let targetIndex = targetSlot[0]
              layerReservations[reference.Index * 2] = targetIndex
              layerReservations[reference.Index * 2 + 1] = -1
              reservations[depth * 2] = targetIndex
              reservations[depth * 2 + 1] = -1
              if depth == 0 {
                layerHoisted[reference.Index] = true
                hoistedLayerCount++
              } else if NeedsBackdrop(layer) {
                let backdropEligible = capacityEligible && !HasBorrowedEffectChild(frame, drawIndex)
                targetSlot[0] = -1
                if Acquire(width, height, completedSerial, targetSlot, width == 1u && height == 1u,
                  backdropEligible) == nil {
                  available = false
                  break
                }
                layerReservations[reference.Index * 2 + 1] = targetSlot[0]
                reservations[depth * 2 + 1] = targetSlot[0]
              }
              beginIndices[depth] = reference.Index
            }
            depth++
          } else if reference.Kind == SceneDrawKind.LayerEnd {
            if depth <= 0 { throw InvalidOperationException("Vulkan layer stack underflow") }
            if inHoisted {
              let layer = frame.Layer(reference.Index)
              let beginIndex = beginIndices[depth - 1]
              let extent = layerExtents[beginIndex]
              layerExtents[reference.Index] = extent
              if depth == 1 {
                layerHoisted[reference.Index] = true
                depth = 0
                inHoisted = false
              } else {
                if !ReserveEffectScratch(frame, layer, reference.Index, extent,
                  reference.ClipChainId > 0 || rectClipDepth > 0, completedSerial) {
                  available = false
                  break
                }
                depth--
                targetSlots[reservations[depth * 2]].Leased = false
                let backdropIndex = reservations[depth * 2 + 1]
                if backdropIndex >= 0 { targetSlots[backdropIndex].Leased = false }
              }
            } else {
              depth--
            }
          } else if reference.Kind == SceneDrawKind.GeneratorEffect && inHoisted {
            let layer = frame.Layer(reference.Index)
            let width = Math.Max(1u, (layer.ExtentWidth + divisor - 1u) / divisor)
            let height = Math.Max(1u, (layer.ExtentHeight + divisor - 1u) / divisor)
            let extent = VkExtent2D{ width: width, height: height }
            layerExtents[reference.Index] = extent
            if !ReserveEffectScratch(frame, layer, reference.Index, extent,
              reference.ClipChainId > 0 || rectClipDepth > 0, completedSerial) {
              available = false
              break
            }
          }
        }
      }
      if available {
        depth = 0
        rectClipDepth = 0
        var skippedHoistedDepth int32 = 0
        var hoistedBeginIndex int32 = -1
        for drawIndex in 0 ... frame.DrawRefCount {
          let reference = frame.DrawRefs[drawIndex]
          if reference.Kind == SceneDrawKind.RectClipBegin {
            rectClipDepth++
          } else if reference.Kind == SceneDrawKind.RectClipEnd {
            if rectClipDepth > 0 { rectClipDepth-- }
          } else if skippedHoistedDepth > 0 {
            if reference.Kind == SceneDrawKind.LayerBegin {
              skippedHoistedDepth++
            } else if reference.Kind == SceneDrawKind.LayerEnd {
              skippedHoistedDepth--
              if skippedHoistedDepth == 0 {
                let layer = frame.Layer(reference.Index)
                let extent = layerExtents[reference.Index]
                if !ReserveEffectScratch(frame, layer, reference.Index, extent,
                  reference.ClipChainId > 0 || rectClipDepth > 0, completedSerial) {
                  available = false
                  break
                }
                targetSlots[layerReservations[hoistedBeginIndex * 2]].Leased = false
                hoistedBeginIndex = -1
              }
            }
          } else if reference.Kind == SceneDrawKind.LayerBegin && depth == 0 && layerHoisted[reference.Index] {
            hoistedBeginIndex = reference.Index
            skippedHoistedDepth = 1
          } else if reference.Kind == SceneDrawKind.LayerBegin {
            if depth >= MaxLayerDepth { throw InvalidOperationException("Vulkan layer depth exceeded") }
            let layer = frame.Layer(reference.Index)
            let capacityEligible = layer.EffectIndex < 0
              || frame.ShaderEffects[layer.EffectIndex].Program == BackdropBlurEffect.Shared
            let width = Math.Max(1u, (layer.ExtentWidth + divisor - 1u) / divisor)
            let height = Math.Max(1u, (layer.ExtentHeight + divisor - 1u) / divisor)
            layerExtents[reference.Index] = VkExtent2D{ width: width, height: height }
            targetSlot[0] = -1
            if Acquire(width, height, completedSerial, targetSlot, width == 1u && height == 1u,
              capacityEligible) == nil {
              available = false
              break
            }
            let targetIndex = targetSlot[0]
            layerReservations[reference.Index * 2] = targetIndex
            layerReservations[reference.Index * 2 + 1] = -1
            reservations[depth * 2] = targetIndex
            reservations[depth * 2 + 1] = -1
            if NeedsBackdrop(layer) {
              let backdropEligible = capacityEligible && !HasBorrowedEffectChild(frame, drawIndex)
              targetSlot[0] = -1
              if Acquire(width, height, completedSerial, targetSlot, width == 1u && height == 1u,
                backdropEligible) == nil {
                available = false
                break
              }
              layerReservations[reference.Index * 2 + 1] = targetSlot[0]
              reservations[depth * 2 + 1] = targetSlot[0]
            }
            beginIndices[depth] = reference.Index
            depth++
          } else if reference.Kind == SceneDrawKind.LayerEnd {
            if depth <= 0 { throw InvalidOperationException("Vulkan layer stack underflow") }
            let layer = frame.Layer(reference.Index)
            let beginIndex = beginIndices[depth - 1]
            let extent = layerExtents[beginIndex]
            layerExtents[reference.Index] = extent
            if !ReserveEffectScratch(frame, layer, reference.Index, extent,
              reference.ClipChainId > 0 || rectClipDepth > 0, completedSerial) {
              available = false
              break
            }
            depth--
            targetSlots[reservations[depth * 2]].Leased = false
            let backdropIndex = reservations[depth * 2 + 1]
            if backdropIndex >= 0 { targetSlots[backdropIndex].Leased = false }
          } else if reference.Kind == SceneDrawKind.GeneratorEffect {
            let layer = frame.Layer(reference.Index)
            let width = Math.Max(1u, (layer.ExtentWidth + divisor - 1u) / divisor)
            let height = Math.Max(1u, (layer.ExtentHeight + divisor - 1u) / divisor)
            let extent = VkExtent2D{ width: width, height: height }
            layerExtents[reference.Index] = extent
            if !ReserveEffectScratch(frame, layer, reference.Index, extent,
              reference.ClipChainId > 0 || rectClipDepth > 0, completedSerial) {
              available = false
              break
            }
          }
        }
      }
      if available && frame.BackdropBlurCount > 0 {
        if !ReserveBackdropPyramid(frame, divisor, completedSerial) { available = false }
      }
      if !available {
        RecordBudgetShortfall()
      }
      for i in 0 ... targetSlots.Length {
        if targetSlots[i].InFrame {
          targetSlots[i].Leased = false
          if !available {
            targetSlots[i].Target?.RestoreLeaseLayout()
            targetSlots[i].InFrame = false
          }
        }
        targetSlots[i].Reserved = available && targetSlots[i].InFrame
      }
      for i in 0 ... pyramidSlots.Length {
        if pyramidSlots[i].InFrame {
          pyramidSlots[i].Leased = false
          if !available {
            pyramidSlots[i].Pyramid?.RestoreLeaseLayout()
            pyramidSlots[i].InFrame = false
          }
        }
        pyramidSlots[i].Reserved = available && pyramidSlots[i].InFrame
      }
      if available { break }
      if hoistEnabled {
        hoistEnabled = false
        fullResolutionRequiredBytes = exactRequiredBytes
        continue
      }
      if bucketAllocationActive {
        bucketAllocationActive = false
        fullResolutionRequiredBytes = exactRequiredBytes
        continue
      }
      layerResolutionShift++
    }
    if layerResolutionShift > 0 && !sameShape { RememberLayerShape(frame) }
    PublishStats()
  }

  private func ReserveEffectScratch(
    frame SceneFrame, layer LayerRecord, layerIndex int32, extent VkExtent2D,
    clipped bool, completedSerial uint64) bool {
      effectScratchReservations[layerIndex * 2] = -1
      effectScratchReservations[layerIndex * 2 + 1] = -1
      if !clipped || layer.EffectIndex < 0 { return true }
      let mandatory = extent.width == 1u && extent.height == 1u
      var scratchIndex int32 = -1
      if Acquire(extent.width, extent.height, completedSerial, &scratchIndex, mandatory, true) == nil {
        return false
      }
      effectScratchReservations[layerIndex * 2] = scratchIndex
      let effectProgram = frame.ShaderEffects[layer.EffectIndex].Program
      var scratchBackdropIndex int32 = -1
      if effectProgram != nil && effectProgram.Program.ReplacesBackdrop {
        if Acquire(extent.width, extent.height, completedSerial, &scratchBackdropIndex, mandatory, true) == nil {
          targetSlots[scratchIndex].Leased = false
          return false
        }
        effectScratchReservations[layerIndex * 2 + 1] = scratchBackdropIndex
      }
      targetSlots[scratchIndex].Leased = false
      if scratchBackdropIndex >= 0 { targetSlots[scratchBackdropIndex].Leased = false }
      return true
    }

  private func ReserveBackdropPyramid(frame SceneFrame, divisor uint32, completedSerial uint64) bool {
    let vpW = Math.Max(1.0F, MathF.Ceiling(frame.ViewportBounds.Width))
    let vpH = Math.Max(1.0F, MathF.Ceiling(frame.ViewportBounds.Height))
    var unionLeft = vpW
    var unionTop = vpH
    var unionRight = 0.0F
    var unionBottom = 0.0F
    var maxCardW = 1u
    var maxCardH = 1u
    var sumArea = 0uL
    for blurIndex in 0 ... frame.BackdropBlurCount {
      let blur = frame.BackdropBlurs[blurIndex]
      let bLeft = Math.Clamp(MathF.Floor(blur.OriginX), 0.0F, vpW)
      let bTop = Math.Clamp(MathF.Floor(blur.OriginY), 0.0F, vpH)
      let bRight = Math.Clamp(MathF.Ceiling(blur.OriginX + float32(blur.ExtentWidth)), bLeft + 1.0F, vpW)
      let bBottom = Math.Clamp(MathF.Ceiling(blur.OriginY + float32(blur.ExtentHeight)), bTop + 1.0F, vpH)
      let cw = Math.Max(1u, uint32(bRight - bLeft))
      let ch = Math.Max(1u, uint32(bBottom - bTop))
      if cw > maxCardW { maxCardW = cw }
      if ch > maxCardH { maxCardH = ch }
      sumArea += uint64(cw) * uint64(ch)
      if bLeft < unionLeft { unionLeft = bLeft }
      if bTop < unionTop { unionTop = bTop }
      if bRight > unionRight { unionRight = bRight }
      if bBottom > unionBottom { unionBottom = bBottom }
    }
    let unionW = Math.Max(1u, uint32(Math.Max(1.0F, unionRight - unionLeft)))
    let unionH = Math.Max(1u, uint32(Math.Max(1.0F, unionBottom - unionTop)))
    let useCardMax = layerResolutionShift > 0 || uint64(unionW) * uint64(unionH) > sumArea * 2uL + 4096uL
    let reqW = Math.Max(1u, ((useCardMax ? maxCardW : unionW) + divisor - 1u) / divisor)
    let reqH = Math.Max(1u, ((useCardMax ? maxCardH : unionH) + divisor - 1u) / divisor)
    return AcquirePyramid(reqW, reqH, completedSerial, reserveOnly: true,
      mandatory: reqW == 1u && reqH == 1u) != nil
  }

  private func RecordBudgetShortfall() {
    var required = lastFailedRequestBytes
    for i in 0 ... targetSlots.Length {
      if targetSlots[i].InFrame { if let target = targetSlots[i].Target { required += target.Bytes } }
    }
    for i in 0 ... pyramidSlots.Length {
      if pyramidSlots[i].InFrame { if let pyramid = pyramidSlots[i].Pyramid { required += pyramid.Bytes } }
    }
    if required > residentBytes + allocator.Headroom(allocator.DeviceLocalHeap) {
      let shift = layerResolutionShift * 2
      let fullBytes = if required > (uint64.MaxValue >> shift) { uint64.MaxValue } else { required << shift }
      fullResolutionRequiredBytes = Math.Max(fullResolutionRequiredBytes, fullBytes)
    }
  }

  private func NeedsBackdrop(layer LayerRecord) bool ->
    (layer.Flags & uint32(LayerRecordFlags.BorrowsParentBackdrop)) == 0u
      && (layer.BlendMode != 0u
        || (layer.Flags & (uint32(LayerRecordFlags.PreservesBackdrop) | uint32(LayerRecordFlags.SamplesBackdrop))) != 0u)

  private func CanHoistTopLevelLayers(frame SceneFrame) bool {
    if frame.LayerCount <= 0 { return false }
    let budgetCapacity = residentBytes + allocator.Headroom(allocator.DeviceLocalHeap)
    let hoistLimit = Math.Min(HoistMaxBytes, (budgetCapacity * 3uL) / 4uL)
    if hoistLimit == 0uL { return false }
    let align = bucketAllocationActive ? ResizeBucketAlignment : SteadyBucketAlignment
    var depth int32 = 0
    var candidateCount int32 = 0
    var totalHoistBytes uint64 = 0uL
    var currentNestedBytes uint64 = 0uL
    var maxNestedBytes uint64 = 0uL
    for drawIndex in 0 ... frame.DrawRefCount {
      let reference = frame.DrawRefs[drawIndex]
      if reference.Kind == SceneDrawKind.LayerBegin {
        let layer = frame.Layer(reference.Index)
        let w = Math.Min(maximumDimension, (Math.Max(1u, layer.ExtentWidth) + align - 1u) / align * align)
        let h = Math.Min(maximumDimension, (Math.Max(1u, layer.ExtentHeight) + align - 1u) / align * align)
        if uint64(w) > uint64.MaxValue / 4uL || uint64(h) > uint64.MaxValue / (uint64(w) * 4uL) { return false }
        let bytes = uint64(w) * uint64(h) * 4uL
        if depth == 0 {
          if !NeedsBackdrop(layer) {
            candidateCount++
            if totalHoistBytes > hoistLimit - bytes { return false }
            totalHoistBytes += bytes
          }
          currentNestedBytes = 0uL
        } else {
          let nested = NeedsBackdrop(layer) ? bytes * 2uL : bytes
          if currentNestedBytes > hoistLimit - nested { return false }
          currentNestedBytes += nested
          if currentNestedBytes > maxNestedBytes { maxNestedBytes = currentNestedBytes }
        }
        depth++
      } else if reference.Kind == SceneDrawKind.LayerEnd {
        if depth > 0 { depth-- }
      }
    }
    return candidateCount > 0 && totalHoistBytes <= hoistLimit && maxNestedBytes <= hoistLimit - totalHoistBytes
  }

  private func HasBorrowedEffectChild(frame SceneFrame, beginDrawIndex int32) bool {
    var nested int32 = 1
    var i = beginDrawIndex + 1
    while i < frame.DrawRefCount && nested > 0 {
      let r = frame.DrawRefs[i]
      if r.Kind == SceneDrawKind.LayerBegin {
        if nested == 1 {
          let child = frame.Layer(r.Index)
          if (child.Flags & uint32(LayerRecordFlags.BorrowsParentBackdrop)) != 0u && child.EffectIndex >= 0
            && frame.ShaderEffects[child.EffectIndex].Program != BackdropBlurEffect.Shared { return true }
        }
        nested++
      } else if r.Kind == SceneDrawKind.LayerEnd { nested-- }
      i++
    }
    return false
  }

  private func MatchesBackdropRecord(a LayerRecord, b LayerRecord) bool ->
    a.BackdropVersion == b.BackdropVersion && a.OffscreenTargetId.LogicalId == b.OffscreenTargetId.LogicalId
      && a.OriginX == b.OriginX && a.OriginY == b.OriginY
      && a.ExtentWidth == b.ExtentWidth && a.ExtentHeight == b.ExtentHeight

  private func IsBetterReuseCandidate(currentIndex int32, sameCommand bool, area uint64, lastUse uint64,
    bestSameCommand bool, bestArea uint64, bestLastUse uint64) bool ->
    currentIndex < 0 || sameCommand && !bestSameCommand
      || sameCommand == bestSameCommand && (area < bestArea || area == bestArea && lastUse < bestLastUse)

  private func LayerShapeMatches(frame SceneFrame) bool {
    if pressureBackdropBlurCount != frame.BackdropBlurCount { return false }
    guard let operations = pressureLayerOperations else { return frame.LayerCount == 0 && frame.BackdropBlurCount > 0 }
    var index int32 = 0
    for drawIndex in 0 ... frame.DrawRefCount {
      let reference = frame.DrawRefs[drawIndex]
      if reference.Kind != SceneDrawKind.LayerBegin && reference.Kind != SceneDrawKind.LayerEnd { continue }
      if index >= operations.Count { return false }
      var shape = ValueTuple[uint32, uint32, bool, bool](0u, 0u, false, false)
      if reference.Kind == SceneDrawKind.LayerBegin {
        let layer = frame.Layer(reference.Index)
        shape = ValueTuple[uint32, uint32, bool, bool](layer.ExtentWidth, layer.ExtentHeight, NeedsBackdrop(layer), true)
      }
      if !shape.Equals(operations[index]) { return false }
      index++
    }
    return index == operations.Count
  }

  private func RememberLayerShape(frame SceneFrame) {
    pressureBackdropBlurCount = frame.BackdropBlurCount
    let operations = pressureLayerOperations ?? List[ValueTuple[uint32, uint32, bool, bool]]()
    pressureLayerOperations = operations
    operations.Clear()
    for drawIndex in 0 ... frame.DrawRefCount {
      let reference = frame.DrawRefs[drawIndex]
      if reference.Kind == SceneDrawKind.LayerBegin {
        let layer = frame.Layer(reference.Index)
        operations.Add(ValueTuple[uint32, uint32, bool, bool](layer.ExtentWidth, layer.ExtentHeight, NeedsBackdrop(layer), true))
      } else if reference.Kind == SceneDrawKind.LayerEnd {
        operations.Add(ValueTuple[uint32, uint32, bool, bool](0u, 0u, false, false))
      }
    }
  }

  internal func LayerExtent(layerIndex int32) VkExtent2D -> layerExtents[layerIndex]

  internal func PreparedLayer(layerIndex int32, backdrop bool = false) VulkanOffscreenLayerTarget? ->
    PreparedFrom(layerReservations, layerIndex, backdrop)

  internal func AcquireLayer(layerIndex int32, backdrop bool = false) VulkanOffscreenLayerTarget ->
    AcquireFrom(layerReservations, layerIndex, backdrop, "layer")

  internal func PreparedEffectScratch(layerIndex int32, backdrop bool = false) VulkanOffscreenLayerTarget? ->
    PreparedFrom(effectScratchReservations, layerIndex, backdrop)

  internal func AcquireEffectScratch(layerIndex int32, backdrop bool = false) VulkanOffscreenLayerTarget ->
    AcquireFrom(effectScratchReservations, layerIndex, backdrop, "effect scratch")

  private func PreparedFrom(table []int32, layerIndex int32, backdrop bool) VulkanOffscreenLayerTarget? {
    let index = table[layerIndex * 2 + (backdrop ? 1 : 0)]
    if index < 0 { return nil }
    let target = targetSlots[index].Target
    if let prepared = target { prepared.ContentExtent = layerExtents[layerIndex] }
    return target
  }

  private func AcquireFrom(table []int32, layerIndex int32, backdrop bool, label string) VulkanOffscreenLayerTarget {
    let index = table[layerIndex * 2 + (backdrop ? 1 : 0)]
    if index < 0 || index >= targetSlots.Length || !targetSlots[index].InFrame { throw InvalidOperationException("Vulkan $label reservation is unavailable") }
    guard let target = targetSlots[index].Target else { throw InvalidOperationException("Vulkan $label target is unavailable") }
    if targetSlots[index].Leased { throw InvalidOperationException("Vulkan $label reservation is already leased") }
    target.RetainedBackdrop = LayerRecord{}
    target.ContentExtent = layerExtents[layerIndex]
    targetSlots[index].Leased = true
    return target
  }

  internal func Acquire(contentWidth uint32, contentHeight uint32, completedSerial uint64,
    reservationIndex * int32 = nil, mandatory bool = false, allowBucketAllocation bool = false) VulkanOffscreenLayerTarget? {
    EnsureOpen()
    if contentWidth == 0u || contentHeight == 0u { throw ArgumentOutOfRangeException("extent") }
    var width = contentWidth
    var height = contentHeight
    let contentExtent = VkExtent2D{ width: contentWidth, height: contentHeight }
    if allowBucketAllocation && !mandatory && width <= maximumDimension && height <= maximumDimension {
      let align = bucketAllocationActive ? ResizeBucketAlignment : SteadyBucketAlignment
      if width <= uint32.MaxValue - (align - 1u) && height <= uint32.MaxValue - (align - 1u) {
        width = Math.Min(maximumDimension, (width + align - 1u) / align * align)
        height = Math.Min(maximumDimension, (height + align - 1u) / align * align)
      }
    }
    requestedWidth = width
    requestedHeight = height
    Collect(completedSerial)
    var reusableIndex int32 = -1
    var reusableArea uint64 = uint64.MaxValue
    var reusableLastUse uint64 = uint64.MaxValue
    var reusableSameCommand bool
    let allowOversizeReuse = allowBucketAllocation && !mandatory
    for i in 0 ... targetSlots.Length {
      let slot = targetSlots[i]
      if slot.Leased || (reservationIndex == nil && slot.Reserved && slot.InFrame) { continue }
      guard let target = slot.Target else { continue }
      if target.RetainedBackdrop.BackdropVersion != 0uL { continue }
      let extent = target.Extent
      let sameCommand = slot.InFrame
      let sizeMatches = if allowOversizeReuse {
        extent.width >= contentWidth && extent.height >= contentHeight
          && extent.width <= contentWidth + OversizeReuseAllowance
          && extent.height <= contentHeight + OversizeReuseAllowance
      } else {
        extent.width == width && extent.height == height
      }
      if sizeMatches && (sameCommand || target.LastUseSerial <= completedSerial) {
        let area = uint64(extent.width) * uint64(extent.height)
        if IsBetterReuseCandidate(reusableIndex, sameCommand, area, target.LastUseSerial,
          reusableSameCommand, reusableArea, reusableLastUse) {
          reusableIndex = i
          reusableArea = area
          reusableLastUse = target.LastUseSerial
          reusableSameCommand = sameCommand
        }
      }
    }
    if reusableIndex >= 0 {
      let target = targetSlots[reusableIndex].Target!!
      let sameCommand = targetSlots[reusableIndex].InFrame
      target.ContentExtent = contentExtent
      targetSlots[reusableIndex].Leased = true
      if reservationIndex != nil { reservationIndex[0] = reusableIndex }
      if !sameCommand {
        targetSlots[reusableIndex].InFrame = true
        target.BeginLease()
      }
      RecordReuse(target.Extent, sameCommand)
      PublishStats()
      return target
    }
    if uint64(width) > uint64.MaxValue / 4uL || uint64(height) > uint64.MaxValue / (uint64(width) * 4uL) {
      RecordFailure(uint64(width), uint64(height))
      throw OverflowException("Vulkan layer target byte size overflow")
    }
    let estimatedBytes = uint64(width) * uint64(height) * 4uL
    var index = FindEmptySlot()
    if index < 0 {
      EnsureTargetCapacity(targetSlots.Length + 1)
      index = FindEmptySlot()
    }
    if index < 0 { throw InvalidOperationException("Vulkan layer pool metadata growth failed") }
    var target VulkanOffscreenLayerTarget? = nil
    if !mandatory { allocator.BeginCacheGrowth() }
    try {
      target = VulkanOffscreenLayerTarget(device, dispatch, allocator,
        VkExtent2D{ width: width, height: height }, targetFormat,
        targetSlots[index].DescriptorSet, sampler, objectAccounting, ownerId)
    } catch (_ VulkanMemoryPressureException) {
      RecordPressure(estimatedBytes, completedSerial)
      if mandatory { rethrow }
      if width != contentWidth || height != contentHeight {
        return Acquire(contentWidth, contentHeight, completedSerial, reservationIndex, mandatory, false)
      }
      RecordPressureFailure(estimatedBytes, allocator.Headroom(allocator.DeviceLocalHeap))
      RecordFailure(estimatedBytes, residentBytes)
      return nil
    } catch (_ Exception) {
      RecordFailure(estimatedBytes, uint64(index))
      rethrow
    } finally {
      if !mandatory { allocator.EndCacheGrowth() }
    }
    let created = target
    allocator.Track(created.Allocation!!, this, index)
    targetSlots[index].Target = created
    targetSlots[index].Leased = true
    targetSlots[index].InFrame = true
    if reservationIndex != nil { reservationIndex[0] = index }
    residentBytes += created.Bytes
    created.BeginLease()
    created.ContentExtent = contentExtent
    RecordCreate(created.Extent)
    PublishStats()
    return created
  }

  internal func FindBackdrop(record LayerRecord, source bool = false, acquire bool = false) VulkanOffscreenLayerTarget? {
    for i in 0 ... targetSlots.Length {
      guard let target = targetSlots[i].Target else { continue }
      if target.RetainedBackdropSource != source || target.RetainedBackdrop.BackdropVersion == 0uL
        || !MatchesBackdropRecord(target.RetainedBackdrop, record) { continue }
      if acquire {
        targetSlots[i].Leased = true
        targetSlots[i].InFrame = true
        target.BeginLease()
      }
      return target
    }
    return nil
  }

  internal func AcquirePyramid(contentWidth uint32, contentHeight uint32, completedSerial uint64,
    reserveOnly bool = false, mandatory bool = false) VulkanBackdropMipPyramid? {
      EnsureOpen()
      if contentWidth == 0u || contentHeight == 0u { throw ArgumentOutOfRangeException("extent") }
      let alignW = if contentWidth >= 16u { Math.Min(maximumDimension, ((contentWidth + 15u) / 16u) * 16u) } else { contentWidth }
      let alignH = if contentHeight >= 16u { Math.Min(maximumDimension, ((contentHeight + 15u) / 16u) * 16u) } else { contentHeight }
      let contentExtent = VkExtent2D{ width: contentWidth, height: contentHeight }
      requestedWidth = alignW
      requestedHeight = alignH
      Collect(completedSerial)
      var reusableIndex int32 = -1
      var reusableArea uint64 = uint64.MaxValue
      var reusableLastUse uint64 = uint64.MaxValue
      var reusableSameCommand bool
      for i in 0 ... pyramidSlots.Length {
        let slot = pyramidSlots[i]
        if slot.Leased || (reserveOnly && slot.Reserved && slot.InFrame) { continue }
        guard let target = slot.Pyramid else { continue }
        let sameCommand = slot.InFrame
        if target.RetainedBlurCount > 0 && !sameCommand { continue }
        if target.Extent.width >= alignW && target.Extent.height >= alignH
          && (sameCommand || target.LastUseSerial <= completedSerial) {
          let area = uint64(target.Extent.width) * uint64(target.Extent.height)
          if IsBetterReuseCandidate(reusableIndex, sameCommand, area, target.LastUseSerial,
            reusableSameCommand, reusableArea, reusableLastUse) {
            reusableIndex = i
            reusableArea = area
            reusableLastUse = target.LastUseSerial
            reusableSameCommand = sameCommand
          }
        }
      }
      if reusableIndex >= 0 {
        let target = pyramidSlots[reusableIndex].Pyramid!!
        let sameCommand = pyramidSlots[reusableIndex].InFrame
        target.ClearRetainedBlurs()
        target.ContentExtent = contentExtent
        pyramidSlots[reusableIndex].Leased = true
        if !sameCommand {
          pyramidSlots[reusableIndex].InFrame = true
          target.BeginLease()
        }
        RecordReuse(target.Extent, sameCommand)
        PublishStats()
        return target
      }
      let estimatedBytes = uint64(alignW) * uint64(alignH) * 6uL
      var emptyIndex = -1
      for i in 0 ... pyramidSlots.Length {
        if pyramidSlots[i].Pyramid == nil {
          emptyIndex = i
          break
        }
      }
      if emptyIndex < 0 {
        let oldLen = pyramidSlots.Length
        let next = [oldLen * 2]PyramidPoolSlot
        Array.Copy(pyramidSlots, next, oldLen)
        pyramidSlots = next
        emptyIndex = oldLen
      }
      var created VulkanBackdropMipPyramid? = nil
      if !mandatory { allocator.BeginCacheGrowth() }
      try {
        created = VulkanBackdropMipPyramid(device, dispatch, allocator, descriptorLayout,
          mipSampledLayout, mipStorageLayout, sampler, VkExtent2D{ width: alignW, height: alignH }, objectAccounting, ownerId)
      } catch (_ VulkanMemoryPressureException) {
        RecordPressure(estimatedBytes, completedSerial)
        if mandatory { rethrow }
        RecordPressureFailure(estimatedBytes, allocator.Headroom(allocator.DeviceLocalHeap))
        if !reserveOnly { RecordFailure(estimatedBytes, residentBytes) }
        return nil
      } catch (_ Exception) {
        RecordFailure(estimatedBytes, uint64(emptyIndex))
        rethrow
      } finally {
        if !mandatory { allocator.EndCacheGrowth() }
      }
      let target = created
      allocator.Track(target.Allocation!!, this, PyramidHandleOffset + emptyIndex)
      pyramidSlots[emptyIndex].Pyramid = target
      pyramidSlots[emptyIndex].Leased = true
      pyramidSlots[emptyIndex].InFrame = true
      residentBytes += target.Bytes
      target.BeginLease()
      target.ContentExtent = contentExtent
      RecordCreate(target.Extent)
      PublishStats()
      return target
    }

  internal func ReleasePyramidForReuse(pyramid VulkanBackdropMipPyramid?) {
    if pyramid == nil { return }
    EnsureOpen()
    for i in 0 ... pyramidSlots.Length {
      if pyramidSlots[i].Pyramid == pyramid {
        if !pyramidSlots[i].InFrame || !pyramidSlots[i].Leased { return }
        pyramidSlots[i].Leased = false
        PublishStats()
        return
      }
    }
  }

  internal func FindRetainedBackdropPyramid(blur BackdropBlurRecord, acquire bool = false) VulkanBackdropMipPyramid? {
    for i in 0 ... pyramidSlots.Length {
      guard let pyramid = pyramidSlots[i].Pyramid else { continue }
      if !pyramid.MatchesRetainedBlur(blur) { continue }
      if acquire {
        if !pyramidSlots[i].InFrame {
          pyramidSlots[i].InFrame = true
          pyramid.BeginLease()
        }
        pyramidSlots[i].Leased = true
      }
      return pyramid
    }
    return nil
  }

  internal func DiscardBackdrops(frame SceneFrame, discardAll bool) {
    for i in 0 ... targetSlots.Length {
      guard let target = targetSlots[i].Target else { continue }
      if target.RetainedBackdrop.BackdropVersion == 0uL { continue }
      var retained = false
      for index in 0 ... (discardAll ? 0 : frame.LayerCount) {
        let layer = frame.Layer(index)
        if layer.BackdropVersion != 0uL && MatchesBackdropRecord(layer, target.RetainedBackdrop) {
          retained = true
          break
        }
      }
      if !retained { target.RetainedBackdrop = LayerRecord{} }
    }
    for i in 0 ... pyramidSlots.Length {
      guard let pyramid = pyramidSlots[i].Pyramid else { continue }
      if pyramid.RetainedBlurCount == 0 { continue }
      if discardAll || frame.BackdropBlurCount == 0 || layerResolutionShift > 0 {
        pyramid.ClearRetainedBlurs()
        continue
      }
      var anyRetained = false
      for index in 0 ... frame.BackdropBlurCount {
        if pyramid.MatchesRetainedBlur(frame.BackdropBlurs[index]) {
          anyRetained = true
          break
        }
      }
      if !anyRetained { pyramid.ClearRetainedBlurs() }
    }
  }

  internal func ReleaseForReuse(target VulkanOffscreenLayerTarget) {
    EnsureOpen()
    if target == nil { throw ArgumentNullException("target") }
    for i in 0 ... targetSlots.Length {
      if targetSlots[i].Target == target {
        if !targetSlots[i].InFrame || !targetSlots[i].Leased { throw InvalidOperationException("Vulkan layer target is not actively leased") }
        targetSlots[i].Leased = false
        PublishStats()
        return
      }
    }
    throw ArgumentException("target", "target")
  }

  internal func Collect(completedSerial uint64, resizing bool = false) {
    using let profile = FrameProfileScope(FrameProfileStage.LayerCollect, resizing)
    EnsureOpen()
    if resizing { lastResizeTicks = Stopwatch.GetTimestamp() }
    let selectedSerial = completedSerial < lastCollectedSerial ? lastCollectedSerial : completedSerial
    lastCollectedSerial = selectedSerial

    var keepA = -1
    var keepB = -1
    if !resizing {
      for i in 0 ... targetSlots.Length {
        if targetSlots[i].Leased || targetSlots[i].InFrame { continue }
        guard let target = targetSlots[i].Target else { continue }
        if target.RetainedBackdrop.BackdropVersion != 0uL || target.LastUseSerial == 0uL || target.Bytes > IdleRetainedMaxBytes { continue }
        if keepA < 0 || target.LastUseSerial > targetSlots[keepA].Target!!.LastUseSerial {
          keepB = keepA
          keepA = i
        } else if keepB < 0 || target.LastUseSerial > targetSlots[keepB].Target!!.LastUseSerial {
          keepB = i
        }
      }
      if keepB >= 0 && (keepA < 0 || IdleRetainedTargetCount < 2
        || targetSlots[keepA].Target!!.Bytes + targetSlots[keepB].Target!!.Bytes > IdleRetainedMaxBytes) {
        keepB = -1
      }
    }
    for i in 0 ... targetSlots.Length {
      if targetSlots[i].Leased || targetSlots[i].InFrame { continue }
      guard let target = targetSlots[i].Target else { continue }
      if resizing { target.RetainedBackdrop = LayerRecord{} }
      if target.RetainedBackdrop.BackdropVersion != 0uL { continue }
      let lastUse = target.LastUseSerial
      if i != keepA && i != keepB && (lastUse == 0uL || (selectedSerial >= lastUse && selectedSerial - lastUse >= IdleRetirementSerials)) {
        RetireTarget(i, target)
      }
    }
    for i in 0 ... pyramidSlots.Length {
      if pyramidSlots[i].Leased || pyramidSlots[i].InFrame { continue }
      guard let pyramid = pyramidSlots[i].Pyramid else { continue }
      if resizing { pyramid.ClearRetainedBlurs() }
      if pyramid.RetainedBlurCount > 0 { continue }
      let lastUse = pyramid.LastUseSerial
      if lastUse == 0uL || (selectedSerial >= lastUse && selectedSerial - lastUse >= IdleRetirementSerials) {
        RetirePyramid(i, pyramid)
      }
    }
    PublishStats()
  }

  internal func MarkSubmitted(submissionSerial uint64) {
    EnsureOpen()
    if submissionSerial == 0uL { throw ArgumentOutOfRangeException("submissionSerial") }
    for i in 0 ... targetSlots.Length {
      if targetSlots[i].InFrame { targetSlots[i].Target?.CompleteLease(submissionSerial) }
      targetSlots[i] = LayerPoolSlot{ Target: targetSlots[i].Target, DescriptorSet: targetSlots[i].DescriptorSet }
    }
    for i in 0 ... pyramidSlots.Length {
      if pyramidSlots[i].InFrame { pyramidSlots[i].Pyramid?.CompleteLease(submissionSerial) }
      pyramidSlots[i] = PyramidPoolSlot{ Pyramid: pyramidSlots[i].Pyramid }
    }
    PublishStats()
  }

  internal func Abort() {
    if disposed { return }
    for i in 0 ... targetSlots.Length {
      if targetSlots[i].InFrame {
        if let target = targetSlots[i].Target {
          target.RestoreLeaseLayout()
          target.RetainedBackdrop = LayerRecord{}
        }
      }
      targetSlots[i] = LayerPoolSlot{ Target: targetSlots[i].Target, DescriptorSet: targetSlots[i].DescriptorSet }
    }
    for i in 0 ... pyramidSlots.Length {
      if pyramidSlots[i].InFrame { pyramidSlots[i].Pyramid?.RestoreLeaseLayout() }
      pyramidSlots[i] = PyramidPoolSlot{ Pyramid: pyramidSlots[i].Pyramid }
    }
    PublishStats()
  }

  public func CollectFrameResource(completedSerial uint64) -> Collect(completedSerial)
  public func DisposeAfterDeviceLoss() -> DisposeCore(ignoreErrors: true)
  internal func AbandonAfterDeviceLoss() -> DisposeCore(ignoreErrors: true)
  public func Dispose() -> DisposeCore(ignoreErrors: false)

  private func DisposeCore(ignoreErrors bool) {
    if disposed { return }
    if !ignoreErrors { Abort() }
    for i in 0 ... targetSlots.Length {
      if let target = targetSlots[i].Target {
        if ignoreErrors { target.AbandonAfterDeviceLoss() } else { target.Dispose() }
      }
      targetSlots[i] = LayerPoolSlot{}
    }
    for i in 0 ... pyramidSlots.Length {
      if let pyramid = pyramidSlots[i].Pyramid {
        if ignoreErrors { pyramid.AbandonAfterDeviceLoss() } else { pyramid.Dispose() }
      }
      pyramidSlots[i] = PyramidPoolSlot{}
    }
    residentBytes = 0uL
    if sampler != VkSampler.Null {
      let stale = sampler
      sampler = VkSampler.Null
      let destroy = dispatch.vkDestroySampler
      if ignoreErrors { try { destroy(device, stale, nil) } catch (_ Exception) { } } else { destroy(device, stale, nil) }
      if samplerAccounted { ReleaseAccounted(1, ignoreErrors) }
      samplerAccounted = false
    }
    if descriptorPools.Count > 0 {
      let destroy = dispatch.vkDestroyDescriptorPool
      for pool in descriptorPools {
        if ignoreErrors { try { destroy(device, pool, nil) } catch (_ Exception) { } } else { destroy(device, pool, nil) }
      }
      descriptorPools.Clear()
      ReleaseAccounted(descriptorPoolCount, ignoreErrors)
      descriptorPoolCount = 0
    }
    if descriptorSetsAccounted > 0 { ReleaseAccounted(descriptorSetsAccounted, ignoreErrors) }
    descriptorSetsAccounted = 0
    PublishStats()
    disposed = true
  }

  private func ReleaseAccounted(count int32, ignoreErrors bool) {
    guard let accounting = objectAccounting else { return }
    for _ in 0 ... count {
      if ignoreErrors { try { accounting.Release() } catch (_ Exception) { } } else { accounting.Release() }
    }
  }

  private func EnsureTargetCapacity(required int32) {
    if required <= targetSlots.Length { return }
    var nextCapacity = targetSlots.Length
    while nextCapacity < required { nextCapacity = nextCapacity > Int32.MaxValue / 2 ? required : nextCapacity * 2 }
    let previous = targetSlots
    let next = [nextCapacity]LayerPoolSlot
    Array.Copy(previous, next, previous.Length)
    targetSlots = next
    try { CreateDescriptorResources(nextCapacity - previous.Length, previous.Length) } catch (_ Exception) {
      targetSlots = previous
      rethrow
    }
  }

  private func CreateDescriptorResources(count int32, destinationOffset int32) {
    if count <= 0 || destinationOffset < 0 || destinationOffset > targetSlots.Length - count { throw ArgumentOutOfRangeException("count") }
    var poolSize = VkDescriptorPoolSize{ _type: VkConstants.VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, descriptorCount: uint32(count) }
    var creation VulkanDescriptorAllocation
    if count <= StackDescriptorThreshold {
      let layouts * VkDescriptorSetLayout = stackalloc[StackDescriptorThreshold]VkDescriptorSetLayout
      let sets * VkDescriptorSet = stackalloc[StackDescriptorThreshold]VkDescriptorSet
      for i in 0 ... count { layouts[i] = descriptorLayout }
      creation = VulkanDescriptorFactory.CreatePoolAndAllocate(device, dispatch, objectAccounting, &poolSize, 1u, layouts, uint32(count), sets)
      for i in 0 ... count { targetSlots[destinationOffset + i].DescriptorSet = sets[i] }
    } else {
      let layouts = [count]VkDescriptorSetLayout
      let sets = [count]VkDescriptorSet
      for i in 0 ... count { layouts[i] = descriptorLayout }
      fixed lp * VkDescriptorSetLayout = layouts {
        fixed sp * VkDescriptorSet = sets {
          creation = VulkanDescriptorFactory.CreatePoolAndAllocate(device, dispatch, objectAccounting, &poolSize, 1u, lp, uint32(count), sp)
        }
      }
      for i in 0 ... count { targetSlots[destinationOffset + i].DescriptorSet = sets[i] }
    }
    descriptorPools.Add(creation.Pool)
    descriptorPoolCount++
    if objectAccounting != nil { descriptorSetsAccounted += int32(creation.SetCount) }
  }

  private func CreateSampler() VkSampler {
    var info = VkSamplerCreateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_SAMPLER_CREATE_INFO,
      magFilter: VkConstants.VK_FILTER_LINEAR, minFilter: VkConstants.VK_FILTER_LINEAR,
      mipmapMode: VkConstants.VK_SAMPLER_MIPMAP_MODE_NEAREST,
      addressModeU: VkConstants.VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE,
      addressModeV: VkConstants.VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE,
      addressModeW: VkConstants.VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE,
      maxLod: float32(VulkanBackdropMipPyramid.MaxMipLevels),
      borderColor: VkConstants.VK_BORDER_COLOR_FLOAT_TRANSPARENT_BLACK,
    }
    var result VkSampler = VkSampler.Null
    if dispatch.vkCreateSampler(device, &info, nil, &result) != VkConstants.VK_SUCCESS || result == VkSampler.Null {
      throw InvalidOperationException("vkCreateSampler failed for Vulkan layer pool")
    }
    if let accounting = objectAccounting {
      try {
        accounting.Allocate()
        samplerAccounted = true
      } catch (_ Exception) {
        dispatch.vkDestroySampler(device, result, nil)
        rethrow
      }
    }
    return result
  }

  private func FindEmptySlot() int32 {
    for i in 0 ... targetSlots.Length { if targetSlots[i].Target == nil { return i } }
    return -1
  }

  public func EvictionSerial(handle int32) uint64? {
    if handle >= PyramidHandleOffset {
      let slot = pyramidSlots[handle - PyramidHandleOffset]
      guard let pyramid = slot.Pyramid else { return nil }
      return if !slot.Leased && !slot.InFrame && !slot.Reserved && pyramid.LastUseSerial <= lastCollectedSerial { pyramid.LastUseSerial } else { nil }
    }
    let slot = targetSlots[handle]
    guard let target = slot.Target else { return nil }
    return if !slot.Leased && !slot.InFrame && !slot.Reserved && target.LastUseSerial <= lastCollectedSerial { target.LastUseSerial } else { nil }
  }

  public func Evict(handle int32) {
    if handle >= PyramidHandleOffset {
      let idx = handle - PyramidHandleOffset
      RetirePyramid(idx, pyramidSlots[idx].Pyramid!!)
    } else {
      RetireTarget(handle, targetSlots[handle].Target!!)
    }
    PublishStats()
  }

  internal func RecordLayerPass(value0 uint64, value1 uint64) ->
    EmitCounterEvent(VulkanCounterId.LayerPoolPassCount, VulkanDiagnosticEventIds.LayerPass, VulkanDiagnosticCategories.FramePlan, value0, value1)
  internal func RecordLayerComposite(value0 uint64, value1 uint64) ->
    EmitCounterEvent(VulkanCounterId.LayerPoolCompositeCount, VulkanDiagnosticEventIds.LayerComposite, VulkanDiagnosticCategories.FramePlan, value0, value1)
  private func RecordCreate(extent VkExtent2D) ->
    EmitCounterEvent(VulkanCounterId.LayerPoolCreateCount, VulkanDiagnosticEventIds.LayerCreate, VulkanDiagnosticCategories.Resource, uint64(extent.width), uint64(extent.height))
  private func RecordReuse(extent VkExtent2D, sameCommand bool) ->
    EmitCounterEvent(VulkanCounterId.LayerPoolReuseCount, sameCommand ? VulkanDiagnosticEventIds.LayerCommandReuse : VulkanDiagnosticEventIds.LayerReuse, VulkanDiagnosticCategories.Resource, uint64(extent.width), uint64(extent.height))
  private func RecordPressure(required VkDeviceSize, completedSerial uint64) ->
    EmitCounterEvent(VulkanCounterId.LayerPoolPressureEventCount, VulkanDiagnosticEventIds.LayerPressure, VulkanDiagnosticCategories.Resource, uint64(required), uint64(residentBytes), completionSerial: completedSerial)
  private func RecordPressureFailure(required VkDeviceSize, available VkDeviceSize) {
    lastFailedRequestBytes = required
    EmitCounterEvent(VulkanCounterId.LayerPoolPressureFailureCount, VulkanDiagnosticEventIds.LayerPressure, VulkanDiagnosticCategories.Resource, uint64(required), uint64(available), severity: 1uL)
  }
  private func RecordFailure(value0 uint64, value1 uint64) ->
    EmitCounterEvent(VulkanCounterId.LayerPoolFailureCount, VulkanDiagnosticEventIds.LayerFailure, VulkanDiagnosticCategories.Resource, value0, value1, severity: 1uL)

  private func EmitCounterEvent(counter VulkanCounterId, eventId uint64, category uint64,
    value0 uint64, value1 uint64, severity uint64 = 0uL, completionSerial uint64 = 0uL) {
      guard let current = diagnostics else { return }
      current.AddCounter(counter)
      try {
        current.Record(0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL, completionSerial, 0uL, 0uL,
          eventId, category, severity, 0, value0, value1, requestedWidth, requestedHeight)
      } catch (_ Exception) { }
    }

  private func RetirePyramid(index int32, pyramid VulkanBackdropMipPyramid) {
    let bytes = pyramid.Bytes
    residentBytes = residentBytes >= bytes ? residentBytes - bytes : 0uL
    VulkanSharedRuntime.EnsureMacCommandBuffersRetired(device, pyramid.LastUseSerial)
    pyramid.Dispose()
    pyramidSlots[index] = PyramidPoolSlot{}
    EmitCounterEvent(VulkanCounterId.LayerPoolEvictionCount, VulkanDiagnosticEventIds.LayerEvict,
      VulkanDiagnosticCategories.Resource, uint64(PyramidHandleOffset + index), uint64(bytes))
  }

  private func RetireTarget(index int32, target VulkanOffscreenLayerTarget) {
    let bytes = target.Bytes
    residentBytes = residentBytes >= bytes ? residentBytes - bytes : 0uL
    VulkanSharedRuntime.EnsureMacCommandBuffersRetired(device, target.LastUseSerial)
    target.Dispose()
    targetSlots[index] = LayerPoolSlot{ DescriptorSet: targetSlots[index].DescriptorSet }
    EmitCounterEvent(VulkanCounterId.LayerPoolEvictionCount, VulkanDiagnosticEventIds.LayerEvict,
      VulkanDiagnosticCategories.Resource, uint64(index), uint64(bytes))
  }

  private func PublishStats() {
    diagnostics?.SetLayerPoolStats(uint64(residentBytes), uint64(LiveTargetCount), uint64(LeasedTargetCount), uint64(layerResolutionShift))
    if let recorder = FrameRecorder.Current {
      if profileResidentBytes == residentBytes { return }
      profileResidentBytes = residentBytes
      recorder.Publish(FrameTraceRecord{
        Kind: FrameTraceKind.Counter, Ticks: Stopwatch.GetTimestamp() - recorder.Origin,
        Context: FrameProfiler.Current?.Context ?? FrameTraceContext{}, ResourceId: sampler.Raw,
        EventId: VulkanDiagnosticEventIds.LiveMemory, Category: VulkanDiagnosticCategories.Resource,
        Value0: residentBytes, Source: "layer.pool", Name: "resident", Unit: "bytes",
      })
    }
  }

  private func EnsureOpen() { if disposed { throw ObjectDisposedException("VulkanOffscreenLayerPool") } }

  deinit { Dispose() }
}
