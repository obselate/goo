package Goo

import System
import System.Collections.Generic
import System.Diagnostics

private struct PoolSlot {
  internal var Item VulkanPoolableImageBase?
  internal var DescriptorSet VkDescriptorSet
  internal var Leased bool
  internal var InFrame bool
  internal var Reserved bool
}

internal unsafe sealed class VulkanOffscreenLayerPool : IVulkanFrameResource, VulkanGpuCache {
  private const IdleRetirementSerials uint64 = 2uL
  private const PyramidHandleOffset int32 = 0x100000
  private const SteadyAlign uint32 = 64u
  private const ResizeAlign uint32 = 128u
  private const OversizeAllowance uint32 = 128u
  private const IdleRetainedMaxBytes VkDeviceSize = 16_777_216uL
  private const HoistMaxBytes VkDeviceSize = 67_108_864uL
  private const MaxLayerDepth int32 = 32
  private const FnvOffset uint64 = 14695981039346656037uL
  private const FnvPrime uint64 = 1099511628211uL

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let accounting VulkanObjectAccounting?
  private let diagnostics VulkanDiagnostics?
  private let ownerId uint64
  private let targetFormat VkFormat
  private let descriptorLayout VkDescriptorSetLayout
  private let mipSampledLayout VkDescriptorSetLayout
  private let mipStorageLayout VkDescriptorSetLayout
  private var targetSlots []PoolSlot
  private var pyramidSlots []PoolSlot = [4]PoolSlot
  private let descriptorPools List[VkDescriptorPool] = List[VkDescriptorPool]()
  private var sampler VkSampler = VkSampler.Null
  private let maxDim uint32
  private var reqWidth uint32
  private var reqHeight uint32
  private var profileBytes uint64 = uint64.MaxValue
  private var lastResizeTicks int64
  private var bucketActive bool
  private var resShift int32
  private var layerExtents []VkExtent2D = [0]VkExtent2D
  private var layerRes []int32 = [0]int32
  private var scratchRes []int32 = [0]int32
  private var layerHoisted []bool = [0]bool
  private var hoistedCount int32
  private var lastFailedBytes VkDeviceSize
  private var fullRequiredBytes VkDeviceSize
  private var pressureShapeHash uint64
  private var residentBytes VkDeviceSize
  private var setsAccounted int32
  private var lastCollected uint64
  private var disposed bool

  internal prop ResidentBytes VkDeviceSize { get -> residentBytes }
  internal prop LayerResolutionShift int32 { get -> resShift }
  internal prop HasHoistedLayers bool { get -> hoistedCount > 0 }
  internal func IsLayerHoisted(layerIndex int32) bool ->
    layerIndex >= 0 && layerIndex < layerHoisted.Length && layerHoisted[layerIndex]

  private func BudgetCap() uint64 -> residentBytes + allocator.Headroom(allocator.DeviceLocalHeap)

  private func AlignExtent(w uint32, h uint32, align uint32) VkExtent2D {
    let a = align - 1u
    if w > uint32.MaxValue - a || h > uint32.MaxValue - a { return VkExtent2D{ width: w, height: h } }
    return VkExtent2D{
      width: Math.Min(maxDim, (w + a) / align * align),
      height: Math.Min(maxDim, (h + a) / align * align),
    }
  }

  private func TryLayerBytes(w uint32, h uint32, out bytes uint64) bool {
    if uint64(w) > uint64.MaxValue / 4uL || uint64(h) > uint64.MaxValue / (uint64(w) * 4uL) {
      bytes = 0uL
      return false
    }
    bytes = uint64(w) * uint64(h) * 4uL
    return true
  }

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, nativeAllocator VulkanMemoryAllocator,
    nativeDescriptorLayout VkDescriptorSetLayout, nativeMipSampledLayout VkDescriptorSetLayout,
    nativeMipStorageLayout VkDescriptorSetLayout, colorFormat VkFormat,
    nativeObjectAccounting VulkanObjectAccounting?, initialTargetCapacity int32,
    maximumImageDimension uint32, nativeDiagnostics VulkanDiagnostics?, memoryOwnerId uint64 = 0uL) {
    vkArg(nativeDevice != VkDevice.Null && nativeDescriptorLayout != VkDescriptorSetLayout.Null
      && nativeMipSampledLayout != VkDescriptorSetLayout.Null
      && nativeMipStorageLayout != VkDescriptorSetLayout.Null, "Invalid layer pool args")
    vkRange(initialTargetCapacity > 0, "initialTargetCapacity")
    device = nativeDevice
    dispatch = nativeDispatch
    allocator = nativeAllocator
    descriptorLayout = nativeDescriptorLayout
    mipSampledLayout = nativeMipSampledLayout
    mipStorageLayout = nativeMipStorageLayout
    targetFormat = colorFormat
    accounting = nativeObjectAccounting
    diagnostics = nativeDiagnostics
    ownerId = memoryOwnerId
    maxDim = maximumImageDimension
    targetSlots = [initialTargetCapacity]PoolSlot
    PublishStats()
    try {
      CreateDescriptorResources(initialTargetCapacity, 0)
      sampler = VulkanImageFactory.CreateSampler(device, dispatch, accounting,
        VkConstants.VK_FILTER_LINEAR, VkConstants.VK_SAMPLER_MIPMAP_MODE_NEAREST,
        float32(VulkanBackdropMipPyramid.MaxMipLevels), "vkCreateSampler failed for layer pool")
    } catch (_ Exception) {
      vkIgnore(() -> Dispose())
      rethrow
    }
  }

  internal func PrepareLayerBudget(frame SceneFrame, completedSerial uint64) {
    bucketActive = lastResizeTicks > 0L
      && Stopwatch.GetTimestamp() - lastResizeTicks < Stopwatch.Frequency / 5L
    if layerExtents.Length < frame.LayerCount {
      layerExtents = [frame.LayerCount]VkExtent2D
      layerRes = [frame.LayerCount * 2]int32
      scratchRes = [frame.LayerCount * 2]int32
      layerHoisted = [frame.LayerCount]bool
    }
    Array.Fill(scratchRes, -1, 0, frame.LayerCount * 2)
    let resStack *int32 = stackalloc[MaxLayerDepth * 2]int32
    let beginIdx *int32 = stackalloc[MaxLayerDepth]int32
    let shapeHash = ComputeLayerShapeHash(frame)
    let sameShape = resShift > 0 && pressureShapeHash != 0uL && pressureShapeHash == shapeHash
    if !sameShape { fullRequiredBytes = 0uL }
    if resShift > 0 {
      let cap = BudgetCap()
      var shift = 0
      while shift < resShift && (fullRequiredBytes >> (shift * 2)) > cap { shift++ }
      resShift = shift
    }
    let exactReq = fullRequiredBytes
    var hoist = resShift == 0 && CanHoistTopLevelLayers(frame)
    while true {
      hoistedCount = 0
      Array.Clear(layerHoisted, 0, frame.LayerCount)
      let div = 1u << resShift
      var ok = !hoist || SimulatePass(frame, div, completedSerial, true, resStack, beginIdx)
      if ok { ok = SimulatePass(frame, div, completedSerial, false, resStack, beginIdx) }
      if ok && frame.BackdropBlurCount > 0 { ok = ReserveBackdropPyramid(frame, div, completedSerial) }
      if !ok { RecordBudgetShortfall() }
      FinalizeSlots(targetSlots, ok)
      FinalizeSlots(pyramidSlots, ok)
      if ok { break }
      if hoist {
        hoist = false
        fullRequiredBytes = exactReq
      } else if bucketActive {
        bucketActive = false
        fullRequiredBytes = exactReq
      } else { resShift++ }
    }
    if resShift > 0 && !sameShape { pressureShapeHash = shapeHash }
    PublishStats()
  }

  private func SimulatePass(
    frame SceneFrame, div uint32, serial uint64,
    hoistPass bool, resStack *int32, beginIdx *int32) bool {
    var depth = 0
    var clipDepth = 0
    var inHoisted = false
    var skipDepth = 0
    var hoistedBegin = -1
    for drawIdx in 0 ... frame.DrawRefCount {
      let r = frame.DrawRefs[drawIdx]
      let clipped = r.ClipChainId > 0 || clipDepth > 0
      if r.Kind == SceneDrawKind.RectClipBegin { clipDepth++ }
      else if r.Kind == SceneDrawKind.RectClipEnd { if clipDepth > 0 { clipDepth-- } }
      else if !hoistPass && skipDepth > 0 {
        if r.Kind == SceneDrawKind.LayerBegin { skipDepth++ }
        else if r.Kind == SceneDrawKind.LayerEnd && --skipDepth == 0 {
          if !ReserveScratch(frame, frame.Layer(r.Index), r.Index, layerExtents[r.Index],
            clipped, serial) { return false }
          targetSlots[layerRes[hoistedBegin * 2]].Leased = false
          hoistedBegin = -1
        }
      } else if !hoistPass && r.Kind == SceneDrawKind.LayerBegin && depth == 0 && layerHoisted[r.Index] {
        hoistedBegin = r.Index
        skipDepth = 1
      } else if r.Kind == SceneDrawKind.LayerBegin {
        vkCheck(depth < MaxLayerDepth, "Layer depth exceeded")
        let layer = frame.Layer(r.Index)
        if hoistPass && depth == 0 { inHoisted = !NeedsBackdrop(layer) }
        if (!hoistPass || inHoisted) && !ReserveLayerBegin(frame, layer, drawIdx, r.Index, depth,
          div, serial, hoistPass && depth == 0, resStack, beginIdx) { return false }
        depth++
      } else if r.Kind == SceneDrawKind.LayerEnd {
        vkCheck(depth > 0, "Layer stack underflow")
        if hoistPass && !inHoisted { depth-- }
        else {
          let ext = layerExtents[beginIdx[depth - 1]]
          layerExtents[r.Index] = ext
          if hoistPass && depth == 1 {
            layerHoisted[r.Index] = true
            depth = 0
            inHoisted = false
          } else {
            if !ReserveScratch(frame, frame.Layer(r.Index), r.Index, ext, clipped, serial) { return false }
            depth--
            targetSlots[resStack[depth * 2]].Leased = false
            if resStack[depth * 2 + 1] >= 0 { targetSlots[resStack[depth * 2 + 1]].Leased = false }
          }
        }
      } else if r.Kind == SceneDrawKind.GeneratorEffect && (!hoistPass || inHoisted) {
        let layer = frame.Layer(r.Index)
        let ext = ScaledExtent(layer.ExtentWidth, layer.ExtentHeight, div)
        layerExtents[r.Index] = ext
        if !ReserveScratch(frame, layer, r.Index, ext, clipped, serial) { return false }
      }
    }
    return true
  }

  private func ScaledExtent(w uint32, h uint32, div uint32) VkExtent2D -> VkExtent2D{
    width: Math.Max(1u, (w + div - 1u) / div), height: Math.Max(1u, (h + div - 1u) / div),
  }

  private func ReserveLayerBegin(
    frame SceneFrame, layer LayerRecord, drawIdx int32, layerIdx int32, depth int32,
    div uint32, serial uint64, hoistRoot bool, resStack *int32, beginIdx *int32) bool {
    let capOk = layer.EffectIndex < 0
      || frame.ShaderEffects[layer.EffectIndex].Program == BackdropBlurEffect.Shared
    let ext = ScaledExtent(layer.ExtentWidth, layer.ExtentHeight, div)
    layerExtents[layerIdx] = ext
    let mand = ext.width == 1u && ext.height == 1u
    var idx = -1
    if Acquire(ext.width, ext.height, serial, &idx, mand, capOk) == nil { return false }
    layerRes[layerIdx * 2] = idx
    layerRes[layerIdx * 2 + 1] = -1
    resStack[depth * 2] = idx
    resStack[depth * 2 + 1] = -1
    if hoistRoot {
      layerHoisted[layerIdx] = true
      hoistedCount++
    } else if NeedsBackdrop(layer) {
      var bgIdx = -1
      let bgOk = capOk && !HasBorrowedEffectChild(frame, drawIdx)
      if Acquire(ext.width, ext.height, serial, &bgIdx, mand, bgOk) == nil { return false }
      layerRes[layerIdx * 2 + 1] = bgIdx
      resStack[depth * 2 + 1] = bgIdx
    }
    beginIdx[depth] = layerIdx
    return true
  }

  private func FinalizeSlots(slots []PoolSlot, ok bool) {
    for i in 0 ... slots.Length {
      if slots[i].InFrame {
        slots[i].Leased = false
        if !ok {
          slots[i].Item?.RestoreLeaseLayout()
          slots[i].InFrame = false
        }
      }
      slots[i].Reserved = ok && slots[i].InFrame
    }
  }

  private func ReserveScratch(
    frame SceneFrame, layer LayerRecord, layerIdx int32,
    ext VkExtent2D, clipped bool, serial uint64) bool {
    scratchRes[layerIdx * 2] = -1
    scratchRes[layerIdx * 2 + 1] = -1
    if !clipped || layer.EffectIndex < 0 { return true }
    let mand = ext.width == 1u && ext.height == 1u
    var sIdx = -1
    if Acquire(ext.width, ext.height, serial, &sIdx, mand, true) == nil { return false }
    scratchRes[layerIdx * 2] = sIdx
    let prog = frame.ShaderEffects[layer.EffectIndex].Program
    var bgIdx = -1
    if prog != nil && prog.Program.ReplacesBackdrop {
      if Acquire(ext.width, ext.height, serial, &bgIdx, mand, true) == nil {
        targetSlots[sIdx].Leased = false
        return false
      }
      scratchRes[layerIdx * 2 + 1] = bgIdx
    }
    targetSlots[sIdx].Leased = false
    if bgIdx >= 0 { targetSlots[bgIdx].Leased = false }
    return true
  }

  private func ReserveBackdropPyramid(frame SceneFrame, div uint32, serial uint64) bool {
    let vpW = Math.Max(1.0F, MathF.Ceiling(frame.ViewportBounds.Width))
    let vpH = Math.Max(1.0F, MathF.Ceiling(frame.ViewportBounds.Height))
    var uL = vpW
    var uT = vpH
    var uR = 0.0F
    var uB = 0.0F
    var maxW = 1u
    var maxH = 1u
    var sumArea = 0uL
    for i in 0 ... frame.BackdropBlurCount {
      let b = frame.BackdropBlurs[i]
      let l = Math.Clamp(MathF.Floor(b.OriginX), 0.0F, vpW)
      let t = Math.Clamp(MathF.Floor(b.OriginY), 0.0F, vpH)
      let r = Math.Clamp(MathF.Ceiling(b.OriginX + float32(b.ExtentWidth)), l + 1.0F, vpW)
      let bot = Math.Clamp(MathF.Ceiling(b.OriginY + float32(b.ExtentHeight)), t + 1.0F, vpH)
      let cw = Math.Max(1u, uint32(r - l))
      let ch = Math.Max(1u, uint32(bot - t))
      maxW = Math.Max(maxW, cw)
      maxH = Math.Max(maxH, ch)
      sumArea += uint64(cw) * uint64(ch)
      uL = Math.Min(uL, l)
      uT = Math.Min(uT, t)
      uR = Math.Max(uR, r)
      uB = Math.Max(uB, bot)
    }
    let uW = Math.Max(1u, uint32(Math.Max(1.0F, uR - uL)))
    let uH = Math.Max(1u, uint32(Math.Max(1.0F, uB - uT)))
    let useMax = resShift > 0 || uint64(uW) * uint64(uH) > sumArea * 2uL + 4096uL
    let req = ScaledExtent(useMax ? maxW : uW, useMax ? maxH : uH, div)
    return AcquirePyramid(req.width, req.height, serial, true, req.width == 1u && req.height == 1u) != nil
  }

  private func RecordBudgetShortfall() {
    var req = lastFailedBytes
    for s in targetSlots { if s.InFrame { req += s.Item?.Bytes ?? 0uL } }
    for s in pyramidSlots { if s.InFrame { req += s.Item?.Bytes ?? 0uL } }
    if req > BudgetCap() {
      let shift = resShift * 2
      let full = req > (uint64.MaxValue >> shift) ? uint64.MaxValue : req << shift
      fullRequiredBytes = Math.Max(fullRequiredBytes, full)
    }
  }

  private func NeedsBackdrop(layer LayerRecord) bool ->
    (layer.Flags & uint32(LayerRecordFlags.BorrowsParentBackdrop)) == 0u
      && (layer.BlendMode != 0u || (layer.Flags
        & (uint32(LayerRecordFlags.PreservesBackdrop) | uint32(LayerRecordFlags.SamplesBackdrop))) != 0u)

  private func CanHoistTopLevelLayers(frame SceneFrame) bool {
    let limit = Math.Min(HoistMaxBytes, (BudgetCap() * 3uL) / 4uL)
    if frame.LayerCount <= 0 || limit == 0uL { return false }
    let align = bucketActive ? ResizeAlign : SteadyAlign
    var depth = 0
    var count = 0
    var hoistBytes = 0uL
    var curNested = 0uL
    var maxNested = 0uL
    for i in 0 ... frame.DrawRefCount {
      let r = frame.DrawRefs[i]
      if r.Kind == SceneDrawKind.LayerBegin {
        let layer = frame.Layer(r.Index)
        let ext = AlignExtent(Math.Max(1u, layer.ExtentWidth), Math.Max(1u, layer.ExtentHeight), align)
        if !TryLayerBytes(ext.width, ext.height, out var bytes) { return false }
        if depth == 0 {
          if !NeedsBackdrop(layer) {
            count++
            if hoistBytes > limit - bytes { return false }
            hoistBytes += bytes
          }
          curNested = 0uL
        } else {
          let nested = NeedsBackdrop(layer) ? bytes * 2uL : bytes
          if curNested > limit - nested { return false }
          curNested += nested
          maxNested = Math.Max(maxNested, curNested)
        }
        depth++
      } else if r.Kind == SceneDrawKind.LayerEnd && depth > 0 { depth-- }
    }
    return count > 0 && hoistBytes <= limit && maxNested <= limit - hoistBytes
  }

  private func HasBorrowedEffectChild(frame SceneFrame, beginIdx int32) bool {
    var nested = 1
    var i = beginIdx + 1
    while i < frame.DrawRefCount && nested > 0 {
      let r = frame.DrawRefs[i++]
      if r.Kind == SceneDrawKind.LayerBegin {
        if nested == 1 {
          let c = frame.Layer(r.Index)
          if (c.Flags & uint32(LayerRecordFlags.BorrowsParentBackdrop)) != 0u && c.EffectIndex >= 0
            && frame.ShaderEffects[c.EffectIndex].Program != BackdropBlurEffect.Shared { return true }
        }
        nested++
      } else if r.Kind == SceneDrawKind.LayerEnd { nested-- }
    }
    return false
  }

  private func MatchesBackdrop(a LayerRecord, b LayerRecord) bool ->
    a.BackdropVersion == b.BackdropVersion && a.OffscreenTargetId.LogicalId == b.OffscreenTargetId.LogicalId
      && a.OriginX == b.OriginX && a.OriginY == b.OriginY
      && a.ExtentWidth == b.ExtentWidth && a.ExtentHeight == b.ExtentHeight

  private func ComputeLayerShapeHash(frame SceneFrame) uint64 {
    var h = (FnvOffset ^ uint64(frame.BackdropBlurCount)) * FnvPrime
    for i in 0 ... frame.DrawRefCount {
      let r = frame.DrawRefs[i]
      if r.Kind == SceneDrawKind.LayerBegin {
        let l = frame.Layer(r.Index)
        h = (h ^ (1uL | (NeedsBackdrop(l) ? 2uL : 0uL))) * FnvPrime
        h = (h ^ ((uint64(l.ExtentWidth) << 32) | uint64(l.ExtentHeight))) * FnvPrime
      } else if r.Kind == SceneDrawKind.LayerEnd { h = (h ^ 0xFFuL) * FnvPrime }
    }
    return h == 0uL ? 1uL : h
  }

  internal func LayerExtent(layerIndex int32) VkExtent2D -> layerExtents[layerIndex]
  internal func PreparedLayer(layerIndex int32, backdrop bool = false) VulkanOffscreenLayerTarget? ->
    PreparedFrom(layerRes, layerIndex, backdrop)
  internal func AcquireLayer(layerIndex int32, backdrop bool = false) VulkanOffscreenLayerTarget ->
    AcquireFrom(layerRes, layerIndex, backdrop, "layer")
  internal func PreparedEffectScratch(layerIndex int32, backdrop bool = false) VulkanOffscreenLayerTarget? ->
    PreparedFrom(scratchRes, layerIndex, backdrop)
  internal func AcquireEffectScratch(layerIndex int32, backdrop bool = false) VulkanOffscreenLayerTarget ->
    AcquireFrom(scratchRes, layerIndex, backdrop, "effect scratch")

  private func PreparedFrom(table []int32, layerIndex int32, backdrop bool) VulkanOffscreenLayerTarget? {
    let idx = table[layerIndex * 2 + (backdrop ? 1 : 0)]
    if idx < 0 { return nil }
    let target = targetSlots[idx].Item as VulkanOffscreenLayerTarget?
    if let p = target { p.ContentExtent = layerExtents[layerIndex] }
    return target
  }

  private func AcquireFrom(table []int32, layerIndex int32, backdrop bool, label string)
    VulkanOffscreenLayerTarget {
    let idx = table[layerIndex * 2 + (backdrop ? 1 : 0)]
    vkCheck(idx >= 0 && idx < targetSlots.Length && targetSlots[idx].InFrame && !targetSlots[idx].Leased,
      "$label reservation unavailable")
    guard let target = targetSlots[idx].Item as VulkanOffscreenLayerTarget? else {
      throw InvalidOperationException("$label target unavailable")
    }
    target.RetainedBackdrop = LayerRecord{}
    target.RetainedContentId = 0uL
    target.RetainedContentKey = 0uL
    target.ContentExtent = layerExtents[layerIndex]
    targetSlots[idx].Leased = true
    return target
  }

  private func FindReusableSlot(
    slots []PoolSlot, cw uint32, ch uint32, w uint32, h uint32,
    serial uint64, skipRes bool, oversize bool, isPyramid bool) int32 {
    var bestIdx = -1
    var bestArea = uint64.MaxValue
    var bestUse = uint64.MaxValue
    var bestSame = false
    for i in 0 ... slots.Length {
      let s = slots[i]
      if s.Leased || (skipRes && s.Reserved && s.InFrame) { continue }
      guard let item = s.Item else { continue }
      let same = s.InFrame
      if item.HasRetained && (!isPyramid || !same) { continue }
      let ext = item.Extent
      let fit = if isPyramid { ext.width >= w && ext.height >= h }
        else if oversize {
          ext.width >= cw && ext.height >= ch
            && ext.width <= cw + OversizeAllowance && ext.height <= ch + OversizeAllowance
        } else { ext.width == w && ext.height == h }
      if !fit || (!same && item.LastUseSerial > serial) { continue }
      let area = uint64(ext.width) * uint64(ext.height)
      if bestIdx < 0 || (same && !bestSame)
        || (same == bestSame && (area < bestArea || (area == bestArea && item.LastUseSerial < bestUse))) {
        bestIdx = i
        bestArea = area
        bestUse = item.LastUseSerial
        bestSame = same
      }
    }
    return bestIdx
  }

  private func AcquireCore(
    isPyramid bool, contentWidth uint32, contentHeight uint32, w uint32, h uint32,
    serial uint64, skipRes bool, oversize bool, mandatory bool, estBytes VkDeviceSize,
    reservationIndex *int32, out pressured bool) VulkanPoolableImageBase? {
    pressured = false
    reqWidth = w
    reqHeight = h
    Collect(serial)
    let slots = isPyramid ? pyramidSlots : targetSlots
    let reuseIdx = FindReusableSlot(
      slots, contentWidth, contentHeight, w, h, serial, skipRes, oversize, isPyramid)
    let contentExt = VkExtent2D{ width: contentWidth, height: contentHeight }
    if reuseIdx >= 0 {
      let item = slots[reuseIdx].Item!!
      let same = slots[reuseIdx].InFrame
      slots[reuseIdx].Leased = true
      if !same {
        slots[reuseIdx].InFrame = true
        item.BeginLease()
      }
      if isPyramid { item.ClearRetained() }
      if reservationIndex != nil { reservationIndex[0] = reuseIdx }
      item.ContentExtent = contentExt
      Emit(VulkanCounterId.LayerPoolReuseCount,
        same ? VulkanDiagnosticEventIds.LayerCommandReuse : VulkanDiagnosticEventIds.LayerReuse,
        VulkanDiagnosticCategories.Resource, uint64(item.Extent.width), uint64(item.Extent.height))
      PublishStats()
      return item
    }
    var idx = -1
    for i in 0 ... slots.Length {
      if slots[i].Item == nil {
        idx = i
        break
      }
    }
    if idx < 0 {
      if isPyramid {
        idx = pyramidSlots.Length
        pyramidSlots = GrowArray(pyramidSlots, idx, idx + 1, 4)
      } else {
        EnsureTargetCapacity(targetSlots.Length + 1)
        for i in 0 ... targetSlots.Length {
          if targetSlots[i].Item == nil {
            idx = i
            break
          }
        }
        vkCheck(idx >= 0, "Layer pool metadata growth failed")
      }
    }
    let activeSlots = isPyramid ? pyramidSlots : targetSlots
    let ext = VkExtent2D{ width: w, height: h }
    if !mandatory { allocator.BeginCacheGrowth() }
    var created VulkanPoolableImageBase? = nil
    try {
      created = isPyramid
        ? cast[VulkanPoolableImageBase](VulkanBackdropMipPyramid(device, dispatch, allocator,
            descriptorLayout, mipSampledLayout, mipStorageLayout, sampler, ext, accounting, ownerId))
        : cast[VulkanPoolableImageBase](VulkanOffscreenLayerTarget(device, dispatch, allocator,
            ext, targetFormat, activeSlots[idx].DescriptorSet, sampler, accounting, ownerId))
    } catch (_ VulkanMemoryPressureException) {
      Emit(VulkanCounterId.LayerPoolPressureEventCount, VulkanDiagnosticEventIds.LayerPressure,
        VulkanDiagnosticCategories.Resource, uint64(estBytes), uint64(residentBytes),
        completionSerial: serial)
      if mandatory { rethrow }
      pressured = true
      return nil
    } catch (_ Exception) {
      EmitFailure(estBytes, uint64(idx))
      rethrow
    } finally { if !mandatory { allocator.EndCacheGrowth() } }
    let item = created!!
    if reservationIndex != nil { reservationIndex[0] = idx }
    item.ContentExtent = contentExt
    let handle = isPyramid ? PyramidHandleOffset + idx : idx
    allocator.Track(item.Allocation!!, this, handle)
    activeSlots[idx].Item = item
    activeSlots[idx].Leased = true
    activeSlots[idx].InFrame = true
    residentBytes += item.Bytes
    item.BeginLease()
    Emit(VulkanCounterId.LayerPoolCreateCount, VulkanDiagnosticEventIds.LayerCreate,
      VulkanDiagnosticCategories.Resource, uint64(item.Extent.width), uint64(item.Extent.height))
    PublishStats()
    return item
  }

  internal func Acquire(
    contentWidth uint32, contentHeight uint32, completedSerial uint64,
    reservationIndex *int32 = nil, mandatory bool = false,
    allowBucketAllocation bool = false) VulkanOffscreenLayerTarget? {
    EnsureOpen()
    vkRange(contentWidth != 0u && contentHeight != 0u, "extent")
    var ext = VkExtent2D{ width: contentWidth, height: contentHeight }
    if allowBucketAllocation && !mandatory && ext.width <= maxDim && ext.height <= maxDim {
      ext = AlignExtent(ext.width, ext.height, bucketActive ? ResizeAlign : SteadyAlign)
    }
    if !TryLayerBytes(ext.width, ext.height, out var estBytes) {
      EmitFailure(uint64(ext.width), uint64(ext.height))
      throw OverflowException("Layer target byte size overflow")
    }
    let item = AcquireCore(false, contentWidth, contentHeight, ext.width, ext.height, completedSerial,
      reservationIndex == nil, allowBucketAllocation && !mandatory, mandatory, estBytes,
      reservationIndex, out var pressured)
    if pressured {
      if ext.width != contentWidth || ext.height != contentHeight {
        return Acquire(contentWidth, contentHeight, completedSerial, reservationIndex, mandatory, false)
      }
      RecordPressureFailure(estBytes, true)
      return nil
    }
    return cast[VulkanOffscreenLayerTarget](item!!)
  }

  internal func AcquirePyramid(
    contentWidth uint32, contentHeight uint32, completedSerial uint64,
    reserveOnly bool = false, mandatory bool = false) VulkanBackdropMipPyramid? {
    EnsureOpen()
    vkRange(contentWidth != 0u && contentHeight != 0u, "extent")
    let aW = contentWidth >= 16u ? Math.Min(maxDim, ((contentWidth + 15u) / 16u) * 16u) : contentWidth
    let aH = contentHeight >= 16u ? Math.Min(maxDim, ((contentHeight + 15u) / 16u) * 16u) : contentHeight
    let estBytes = uint64(aW) * uint64(aH) * 6uL
    let item = AcquireCore(true, contentWidth, contentHeight, aW, aH, completedSerial,
      reserveOnly, false, mandatory, estBytes, nil, out var pressured)
    if pressured {
      RecordPressureFailure(estBytes, !reserveOnly)
      return nil
    }
    return cast[VulkanBackdropMipPyramid](item!!)
  }

  private func AcquireFoundSlot(slots []PoolSlot, idx int32) {
    if !slots[idx].InFrame {
      slots[idx].InFrame = true
      slots[idx].Item!!.BeginLease()
    }
    slots[idx].Leased = true
  }

  internal func FindBackdrop(record LayerRecord, source bool = false, acquire bool = false)
    VulkanOffscreenLayerTarget? {
    for i in 0 ... targetSlots.Length {
      guard let t = targetSlots[i].Item as VulkanOffscreenLayerTarget? else { continue }
      if t.RetainedBackdropSource == source && t.RetainedBackdrop.BackdropVersion != 0uL
        && MatchesBackdrop(t.RetainedBackdrop, record) {
        if acquire { AcquireFoundSlot(targetSlots, i) }
        return t
      }
    }
    return nil
  }

  internal func FindRetainedContent(
    logicalId uint64, contentKey uint64, contentWidth uint32, contentHeight uint32,
    requiredExtent VkExtent2D, acquire bool = false) VulkanOffscreenLayerTarget? {
    for i in 0 ... targetSlots.Length {
      guard let t = targetSlots[i].Item as VulkanOffscreenLayerTarget? else { continue }
      if t.RetainedContentKey == contentKey && t.RetainedContentId == logicalId
        && t.ContentExtent.width == contentWidth && t.ContentExtent.height == contentHeight
        && t.Extent.width == requiredExtent.width && t.Extent.height == requiredExtent.height {
        if acquire { AcquireFoundSlot(targetSlots, i) }
        return t
      }
    }
    return nil
  }

  internal func FindRetainedBackdropPyramid(blur BackdropBlurRecord, acquire bool = false)
    VulkanBackdropMipPyramid? {
    for i in 0 ... pyramidSlots.Length {
      guard let p = pyramidSlots[i].Item as VulkanBackdropMipPyramid? else { continue }
      if p.MatchesRetainedBlur(blur) {
        if acquire { AcquireFoundSlot(pyramidSlots, i) }
        return p
      }
    }
    return nil
  }

  private func ReleaseSlotItem(slots []PoolSlot, item object, strict bool) {
    EnsureOpen()
    for i in 0 ... slots.Length {
      if Object.ReferenceEquals(slots[i].Item, item) {
        if !slots[i].InFrame || !slots[i].Leased {
          vkCheck(!strict, "Layer target is not actively leased")
          return
        }
        slots[i].Leased = false
        PublishStats()
        return
      }
    }
    if strict { throw ArgumentException("target", "target") }
  }

  internal func ReleasePyramidForReuse(pyramid VulkanBackdropMipPyramid?) {
    if let p = pyramid { ReleaseSlotItem(pyramidSlots, p, false) }
  }

  internal func ReleaseForReuse(target VulkanOffscreenLayerTarget) {
    EnsureOpen()
    ArgumentNullException.ThrowIfNull(target, "target")
    ReleaseSlotItem(targetSlots, target, true)
  }

  internal func DiscardBackdrops(frame SceneFrame, discardAll bool) {
    for s in targetSlots {
      guard let t = s.Item as VulkanOffscreenLayerTarget? && t.HasRetained else { continue }
      var keep = false
      if t.RetainedContentKey != 0uL {
        if resShift == 0 {
          for i in 0 ... frame.LayerCount {
            let l = frame.Layer(i)
            if l.OffscreenTargetId.LogicalId == t.RetainedContentId
              && l.ExtentWidth == t.ContentExtent.width && l.ExtentHeight == t.ContentExtent.height {
              keep = true
              break
            }
          }
        }
      } else if !discardAll {
        for i in 0 ... frame.LayerCount {
          let l = frame.Layer(i)
          if l.BackdropVersion != 0uL && MatchesBackdrop(l, t.RetainedBackdrop) {
            keep = true
            break
          }
        }
      }
      if !keep { t.ClearRetained() }
    }
    for s in pyramidSlots {
      guard let p = s.Item as VulkanBackdropMipPyramid? && p.HasRetained else { continue }
      var keep = false
      if !discardAll && resShift <= 0 {
        for i in 0 ... frame.BackdropBlurCount {
          if p.MatchesRetainedBlur(frame.BackdropBlurs[i]) {
            keep = true
            break
          }
        }
      }
      if !keep { p.ClearRetained() }
    }
  }

  private func IsIdleExpired(lastUse uint64, serial uint64) bool ->
    lastUse == 0uL || (serial >= lastUse && serial - lastUse >= IdleRetirementSerials)

  private func RetireIdleSlots(
    slots []PoolSlot, serial uint64, resizing bool, keepA int32, keepB int32, offset int32) {
    for i in 0 ... slots.Length {
      if slots[i].Leased || slots[i].InFrame { continue }
      guard let item = slots[i].Item else { continue }
      if resizing { item.ClearRetained() }
      if !item.HasRetained && i != keepA && i != keepB && IsIdleExpired(item.LastUseSerial, serial) {
        RetireSlot(slots, i, offset + i)
      }
    }
  }

  internal func Collect(completedSerial uint64, resizing bool = false) {
    using let profile = FrameProfileScope(FrameProfileStage.LayerCollect, resizing)
    EnsureOpen()
    if resizing { lastResizeTicks = Stopwatch.GetTimestamp() }
    let serial = Math.Max(completedSerial, lastCollected)
    lastCollected = serial
    var keepA = -1
    var keepB = -1
    if !resizing {
      for i in 0 ... targetSlots.Length {
        if targetSlots[i].Leased || targetSlots[i].InFrame { continue }
        guard let t = targetSlots[i].Item else { continue }
        if t.HasRetained || t.LastUseSerial == 0uL || t.Bytes > IdleRetainedMaxBytes { continue }
        if keepA < 0 || t.LastUseSerial > targetSlots[keepA].Item!!.LastUseSerial {
          keepB = keepA
          keepA = i
        } else if keepB < 0 || t.LastUseSerial > targetSlots[keepB].Item!!.LastUseSerial { keepB = i }
      }
      if keepB >= 0 && (keepA < 0
        || targetSlots[keepA].Item!!.Bytes + targetSlots[keepB].Item!!.Bytes > IdleRetainedMaxBytes) {
        keepB = -1
      }
    }
    RetireIdleSlots(targetSlots, serial, resizing, keepA, keepB, 0)
    RetireIdleSlots(pyramidSlots, serial, resizing, -1, -1, PyramidHandleOffset)
    PublishStats()
  }

  private func ResetSlotsForFrame(slots []PoolSlot, serial uint64, clearRetained bool) {
    for i in 0 ... slots.Length {
      if slots[i].InFrame {
        if let item = slots[i].Item {
          if serial != 0uL { item.CompleteLease(serial) }
          else {
            item.RestoreLeaseLayout()
            if clearRetained { item.ClearRetained() }
          }
        }
      }
      slots[i] = PoolSlot{ Item: slots[i].Item, DescriptorSet: slots[i].DescriptorSet }
    }
  }

  internal func MarkSubmitted(submissionSerial uint64) {
    EnsureOpen()
    vkRange(submissionSerial != 0uL, "submissionSerial")
    ResetSlotsForFrame(targetSlots, submissionSerial, false)
    ResetSlotsForFrame(pyramidSlots, submissionSerial, false)
    PublishStats()
  }

  internal func Abort() {
    if disposed { return }
    ResetSlotsForFrame(targetSlots, 0uL, true)
    ResetSlotsForFrame(pyramidSlots, 0uL, false)
    PublishStats()
  }

  public func CollectFrameResource(completedSerial uint64) -> Collect(completedSerial)
  public func DisposeAfterDeviceLoss() -> DisposeCore(true)
  internal func AbandonAfterDeviceLoss() -> DisposeCore(true)
  public func Dispose() -> DisposeCore(false)

  private func DisposeSlots(slots []PoolSlot, ignoreErrors bool) {
    for i in 0 ... slots.Length {
      if let item = slots[i].Item {
        if ignoreErrors { item.AbandonAfterDeviceLoss() } else { item.Dispose() }
      }
      slots[i] = PoolSlot{}
    }
  }

  private func DisposeCore(ignoreErrors bool) {
    if disposed { return }
    if !ignoreErrors { Abort() }
    DisposeSlots(targetSlots, ignoreErrors)
    DisposeSlots(pyramidSlots, ignoreErrors)
    residentBytes = 0uL
    VulkanImageFactory.DestroySampler(device, dispatch, ref sampler, accounting, ignoreErrors)
    for pool in descriptorPools {
      var p = pool
      VulkanImageFactory.DestroyDescriptorPool(device, dispatch, ref p, accounting, ignoreErrors)
    }
    descriptorPools.Clear()
    VulkanImageFactory.ReleaseAccounting(accounting, setsAccounted, ignoreErrors)
    setsAccounted = 0
    PublishStats()
    disposed = true
  }

  private func EnsureTargetCapacity(required int32) {
    if required <= targetSlots.Length { return }
    let prev = targetSlots
    let next = GrowArray(prev, prev.Length, required, prev.Length)
    targetSlots = next
    try { CreateDescriptorResources(next.Length - prev.Length, prev.Length) } catch (_ Exception) {
      targetSlots = prev
      rethrow
    }
  }

  private func CreateDescriptorResources(count int32, offset int32) {
    vkRange(count > 0 && offset >= 0 && offset <= targetSlots.Length - count, "count")
    let sets = [count]VkDescriptorSet
    var creation VulkanDescriptorAllocation
    fixed sp *VkDescriptorSet = sets {
      creation = VulkanImageFactory.AllocateCombinedSamplers(
        device, dispatch, accounting, descriptorLayout, count, sp)
    }
    for i in 0 ... count { targetSlots[offset + i].DescriptorSet = sets[i] }
    descriptorPools.Add(creation.Pool)
    if accounting != nil { setsAccounted += int32(creation.SetCount) }
  }

  public func EvictionSerial(handle int32) uint64? {
    let s = handle >= PyramidHandleOffset ? pyramidSlots[handle - PyramidHandleOffset] : targetSlots[handle]
    guard let item = s.Item else { return nil }
    return !s.Leased && !s.InFrame && !s.Reserved && item.LastUseSerial <= lastCollected
      ? item.LastUseSerial : nil
  }

  public func Evict(handle int32) {
    if handle >= PyramidHandleOffset { RetireSlot(pyramidSlots, handle - PyramidHandleOffset, handle) }
    else { RetireSlot(targetSlots, handle, handle) }
    PublishStats()
  }

  internal func RecordLayerPass(v0 uint64, v1 uint64) ->
    Emit(VulkanCounterId.LayerPoolPassCount, VulkanDiagnosticEventIds.LayerPass,
      VulkanDiagnosticCategories.FramePlan, v0, v1)
  internal func RecordLayerComposite(v0 uint64, v1 uint64) ->
    Emit(VulkanCounterId.LayerPoolCompositeCount, VulkanDiagnosticEventIds.LayerComposite,
      VulkanDiagnosticCategories.FramePlan, v0, v1)

  private func RecordPressureFailure(req VkDeviceSize, emitFail bool) {
    lastFailedBytes = req
    Emit(VulkanCounterId.LayerPoolPressureFailureCount, VulkanDiagnosticEventIds.LayerPressure,
      VulkanDiagnosticCategories.Resource, uint64(req),
      uint64(allocator.Headroom(allocator.DeviceLocalHeap)), severity: 1uL)
    if emitFail { EmitFailure(req, residentBytes) }
  }

  private func EmitFailure(v0 uint64, v1 uint64) ->
    Emit(VulkanCounterId.LayerPoolFailureCount, VulkanDiagnosticEventIds.LayerFailure,
      VulkanDiagnosticCategories.Resource, v0, v1, severity: 1uL)

  private func Emit(
    counter VulkanCounterId, eventId uint64, category uint64,
    v0 uint64, v1 uint64, severity uint64 = 0uL, completionSerial uint64 = 0uL) {
    guard let cur = diagnostics else { return }
    cur.AddCounter(counter)
    try {
      cur.RecordSimple(eventId, category, severity, 0, v0, v1,
        sub: completionSerial, reqW: reqWidth, reqH: reqHeight)
    } catch (_ Exception) { }
  }

  private func RetireSlot(slots []PoolSlot, idx int32, handle int32) {
    let item = slots[idx].Item!!
    let bytes = item.Bytes
    residentBytes = residentBytes >= bytes ? residentBytes - bytes : 0uL
    VulkanSharedRuntime.EnsureMacCommandBuffersRetired(device, item.LastUseSerial)
    item.Dispose()
    slots[idx] = PoolSlot{ DescriptorSet: slots[idx].DescriptorSet }
    Emit(VulkanCounterId.LayerPoolEvictionCount, VulkanDiagnosticEventIds.LayerEvict,
      VulkanDiagnosticCategories.Resource, uint64(handle), uint64(bytes))
  }

  private func PublishStats() {
    if let cur = diagnostics {
      var live = 0uL
      var leased = 0uL
      for s in targetSlots {
        if s.Item != nil { live++ }
        if s.Leased { leased++ }
      }
      for s in pyramidSlots {
        if s.Item != nil { live++ }
        if s.Leased { leased++ }
      }
      cur.SetLayerPoolStats(uint64(residentBytes), live, leased, uint64(resShift))
    }
    if let rec = FrameRecorder.Current && profileBytes != residentBytes {
      profileBytes = residentBytes
      rec.Publish(FrameTraceRecord{
        Kind: FrameTraceKind.Counter, Ticks: Stopwatch.GetTimestamp() - rec.Origin,
        Context: FrameProfiler.Current?.Context ?? FrameTraceContext{}, ResourceId: sampler.Raw,
        EventId: VulkanDiagnosticEventIds.LiveMemory, Category: VulkanDiagnosticCategories.Resource,
        Value0: residentBytes, Source: "layer.pool", Name: "resident", Unit: "bytes",
      })
    }
  }

  private func EnsureOpen() -> ObjectDisposedException.ThrowIf(disposed, "VulkanOffscreenLayerPool")
}
