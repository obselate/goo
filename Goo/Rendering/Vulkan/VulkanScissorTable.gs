package Goo

import System
import System.Collections.Generic

internal data struct VulkanScissorTableStats {
  var SlotIndex int32
  var DrawCount int32
  var MaskCount int32
  var ClipChainCount int32
  var RecordCount int32
  var ByteCount VkDeviceSize
  var Capacity VkDeviceSize
  var BufferGeneration uint64
  var LastUseSerial uint64
  var RetentionEligible bool
  var Retained bool
  var RetentionValid bool
}

internal data struct VulkanScissorTableTotals {
  var WrittenBytes uint64
  var SkippedBytes uint64
  var MappedWrites uint64
  var Flushes uint64
  var RetainedReuse uint64
}

private struct VulkanScissorChainKey : IEquatable[VulkanScissorChainKey] {
  internal let RectClipIndex int32
  internal let PathClipChainId int32
  internal let ScaleXBits uint32
  internal let ScaleYBits uint32
  internal let OriginXBits uint32
  internal let OriginYBits uint32

  internal init(
    rectClipIndex int32, pathClipChainId int32,
    scaleXBits uint32, scaleYBits uint32, originXBits uint32, originYBits uint32
  ) {
    RectClipIndex = rectClipIndex
    PathClipChainId = pathClipChainId
    ScaleXBits = scaleXBits
    ScaleYBits = scaleYBits
    OriginXBits = originXBits
    OriginYBits = originYBits
  }

  public func Equals(other VulkanScissorChainKey) bool ->
    RectClipIndex == other.RectClipIndex
      && PathClipChainId == other.PathClipChainId
      && ScaleXBits == other.ScaleXBits
      && ScaleYBits == other.ScaleYBits
      && OriginXBits == other.OriginXBits
      && OriginYBits == other.OriginYBits

  public override func Equals(obj object?) bool ->
    if let other = obj as VulkanScissorChainKey? { Equals(other) } else { false }

  public override func GetHashCode() int32 ->
    HashCode.Combine(RectClipIndex, PathClipChainId, ScaleXBits, ScaleYBits, OriginXBits, OriginYBits)
}

private data struct VulkanMergedRectRecord(RecordIndex int32, Bounds ConservativeBounds) { }

internal sealed class VulkanScissorEncoder {
  private const HeaderWords int32 = 4
  private const ChainWords int32 = VulkanShaderAbi.GooScissorChainWords
  private const RecordWords int32 = VulkanShaderAbi.GooScissorRecordWords
  private const MaxDepth int32 = VulkanShaderAbi.GooScissorMaxDepth
  private const PathMinPixelsPerUnit float32 = 0.0000152587890625F

  private var stagingWords []uint32 = [1024]uint32
  private var chains []uint32 = [256 * ChainWords]uint32
  private var chainHasPathBand []bool = [256]bool
  private var chainCount int32
  private var recordCount int32
  private var maskRecordIndices []int32 = [64]int32
  private var rectRecordIndices []int32 = [64]int32
  private var tempRecordIndices []int32 = [MaxDepth * 2]int32
  private var textClipChainOverrides []int32 = [64]int32
  private var textLayerStack []int32 = [32]int32
  private let mergedRects List[VulkanMergedRectRecord] = List[VulkanMergedRectRecord](16)
  private let chainMap Dictionary[VulkanScissorChainKey, uint32] = Dictionary[VulkanScissorChainKey, uint32](16)
  private var hasLastChain bool
  private var lastChainKey VulkanScissorChainKey
  private var lastChainId uint32
  private var activeFrame SceneFrame?
  private var activePathWordCapacity uint64

  internal prop ChainCount int32 { get -> chainCount }
  internal prop RecordCount int32 { get -> recordCount }
  internal prop ActiveFrame SceneFrame? { get -> activeFrame }

  internal func BeginBuild(frame SceneFrame, pathWordCapacity uint64) {
    if frame.ClipMaskCount < 0 || frame.ClipMaskCount > frame.ClipMasks.Length
      || frame.ClipChainCount < 0 || frame.ClipChainCount > frame.ClipChains.Length
      || frame.RectClipCount < 0 || frame.RectClipCount > frame.RectClips.Length {
      throw ArgumentOutOfRangeException("clip table frame counts")
    }
    activeFrame = frame
    activePathWordCapacity = pathWordCapacity
    chainCount = 0
    recordCount = frame.ClipMaskCount
    chainMap.Clear()
    mergedRects.Clear()
    hasLastChain = false
    maskRecordIndices = GrowArray(maskRecordIndices, maskRecordIndices.Length, frame.ClipMaskCount, 64)
    rectRecordIndices = GrowArray(rectRecordIndices, rectRecordIndices.Length, frame.RectClipCount, 64)
    for i in 0 ... frame.ClipMaskCount { maskRecordIndices[i] = i }
    Array.Fill(rectRecordIndices, -1, 0, frame.RectClipCount)
    let rootChainCount = Math.Max(frame.ClipChainCount, 1)
    let oneBits = FloatBits(1.0F)
    let zeroBits = FloatBits(0.0F)
    for pathChainId in 0 ... rootChainCount {
      if AppendChain(frame, -1, pathChainId, oneBits, oneBits, zeroBits, zeroBits) != uint32(pathChainId) {
        throw InvalidOperationException("Vulkan scissor root chain order mismatch")
      }
    }
  }

  internal func ChainHasPathBand(chainId uint32) bool ->
    chainId < uint32(chainCount) && chainHasPathBand[int32(chainId)]

  internal func MaskRecordIndex(maskIndex int32) uint32 {
    guard let frame = activeFrame else { throw InvalidOperationException("Vulkan scissor table is not building") }
    if maskIndex < 0 || maskIndex >= frame.ClipMaskCount { throw ArgumentOutOfRangeException("maskIndex") }
    return uint32(maskRecordIndices[maskIndex])
  }

  internal func ResolveChainId(
    rectClipIndex int32, pathClipChainId int32,
    layerOriginX float32, layerOriginY float32,
    logicalExtent SceneExtent2D, physicalExtent SceneExtent2D
  ) uint32 -> ResolveChainId(
    rectClipIndex, pathClipChainId, layerOriginX, layerOriginY,
    VkExtent2D{ width: logicalExtent.Width, height: logicalExtent.Height },
    VkExtent2D{ width: physicalExtent.Width, height: physicalExtent.Height }
  )

  internal func ResolveChainId(
    rectClipIndex int32, pathClipChainId int32,
    layerOriginX float32, layerOriginY float32,
    logicalExtent VkExtent2D, physicalExtent VkExtent2D
  ) uint32 {
    guard let frame = activeFrame else { throw InvalidOperationException("Vulkan scissor table is not building") }
    if rectClipIndex < -1 || rectClipIndex >= frame.RectClipCount { throw ArgumentOutOfRangeException("rectClipIndex") }
    if pathClipChainId < 0 || (pathClipChainId > 0 && pathClipChainId >= frame.ClipChainCount) {
      throw ArgumentOutOfRangeException("pathClipChainId")
    }
    if rectClipIndex < 0 && pathClipChainId == 0 { return 0u }
    if rectClipIndex < 0 && layerOriginX == 0.0F && layerOriginY == 0.0F
      && (physicalExtent.width == logicalExtent.width || physicalExtent.width == 0u || logicalExtent.width == 0u)
      && (physicalExtent.height == logicalExtent.height || physicalExtent.height == 0u || logicalExtent.height == 0u) {
      return uint32(pathClipChainId)
    }
    let scaleX = physicalExtent.width > 0u && logicalExtent.width > 0u
      ? float32(logicalExtent.width) / float32(physicalExtent.width) : 1.0F
    let scaleY = physicalExtent.height > 0u && logicalExtent.height > 0u
      ? float32(logicalExtent.height) / float32(physicalExtent.height) : 1.0F
    let key = VulkanScissorChainKey(
      rectClipIndex, pathClipChainId, FloatBits(scaleX), FloatBits(scaleY), FloatBits(layerOriginX), FloatBits(layerOriginY)
    )
    if hasLastChain && lastChainKey.Equals(key) { return lastChainId }
    if chainMap.TryGetValue(key, out var existing) {
      hasLastChain = true
      lastChainKey = key
      lastChainId = existing
      return existing
    }
    let created = AppendChain(frame, rectClipIndex, pathClipChainId, key.ScaleXBits, key.ScaleYBits, key.OriginXBits, key.OriginYBits)
    hasLastChain = true
    lastChainKey = key
    lastChainId = created
    return created
  }

  internal func ResolveTextClipChains(frame SceneFrame, layerPool VulkanOffscreenLayerPool?) ([]int32)? {
    if frame.CachedTextSegmentCount <= 0 || frame.LayerCount <= 0 { return nil }
    textClipChainOverrides = GrowArray(textClipChainOverrides, textClipChainOverrides.Length, frame.CachedTextSegmentCount, 64)
    let overrides = textClipChainOverrides
    Array.Clear(overrides, 0, frame.CachedTextSegmentCount)
    var stackDepth = 0
    for drawIndex in 0 ... frame.DrawRefCount {
      let drawRef = frame.DrawRefs[drawIndex]
      if drawRef.Kind == SceneDrawKind.LayerBegin {
        if stackDepth >= textLayerStack.Length {
          textLayerStack = GrowArray(textLayerStack, textLayerStack.Length, stackDepth + 1, 32)
        }
        textLayerStack[stackDepth] = drawRef.Index
        stackDepth++
      } else if drawRef.Kind == SceneDrawKind.LayerEnd {
        if stackDepth > 0 { stackDepth-- }
      } else if drawRef.Kind == SceneDrawKind.CachedTextSegment {
        if drawRef.ClipChainId <= 0 || stackDepth <= 0 {
          overrides[drawRef.Index] = drawRef.ClipChainId
        } else {
          let layerIndex = textLayerStack[stackDepth - 1]
          let layer = frame.Layer(layerIndex)
          let logical = VkExtent2D{ width: layer.ExtentWidth, height: layer.ExtentHeight }
          let phys = layerPool?.LayerExtent(layerIndex) ?? logical
          overrides[drawRef.Index] = int32(ResolveChainId(-1, drawRef.ClipChainId, layer.OriginX, layer.OriginY, logical, phys))
        }
      }
    }
    return overrides
  }

  internal func FinishBuild(
    strokeData VulkanPathStrokeFrameData?, textScaleX float32, textScaleY float32, out totalWords int32
  ) []uint32 -> FinishBuild(strokeData?.Encoder, textScaleX, textScaleY, out totalWords)

  internal func FinishBuild(
    strokeData VulkanPathStrokeEncoder?, textScaleX float32, textScaleY float32, out totalWords int32
  ) []uint32 {
    guard let frame = activeFrame else { throw InvalidOperationException("Vulkan scissor table build has not started") }
    totalWords = HeaderWords + chainCount * ChainWords + recordCount * RecordWords
    stagingWords = GrowArray(stagingWords, stagingWords.Length, totalWords, 512)
    Array.Clear(stagingWords, 0, totalWords)

    let chainBase = HeaderWords
    let recordBase = HeaderWords + chainCount * ChainWords
    stagingWords[0] = uint32(chainCount)
    stagingWords[1] = uint32(chainBase)
    stagingWords[2] = uint32(recordCount)
    stagingWords[3] = uint32(recordBase)
    if chainCount > 0 { Array.Copy(chains, 0, stagingWords, chainBase, chainCount * ChainWords) }

    for maskIndex in 0 ... frame.ClipMaskCount {
      WriteClipMaskRecord(frame, maskIndex, recordBase + maskIndex * RecordWords, activePathWordCapacity, strokeData, textScaleX, textScaleY)
    }
    for rectIndex in 0 ... frame.RectClipCount {
      let assigned = rectRecordIndices[rectIndex]
      if assigned >= 0 { WriteRectClipRecord(frame, rectIndex, recordBase + assigned * RecordWords) }
    }
    let identity = PrimitiveTransform{ A: 1.0F, D: 1.0F }
    for m in 0 ... mergedRects.Count {
      let merged = mergedRects[m]
      WriteRoundedBoxRecord(recordBase + merged.RecordIndex * RecordWords, merged.Bounds, 0.0F, 0.0F, 0.0F, 0.0F, identity)
    }
    return stagingWords
  }

  internal func ClearActiveBuild() {
    activeFrame = nil
    activePathWordCapacity = 0uL
    hasLastChain = false
  }

  private func AppendChain(
    frame SceneFrame, rectClipIndex int32, pathClipChainId int32,
    scaleXBits uint32, scaleYBits uint32, originXBits uint32, originYBits uint32
  ) uint32 {
    let index = chainCount
    chains = GrowArray(chains, chainCount * ChainWords, (index + 1) * ChainWords, 64 * ChainWords)
    chainHasPathBand = GrowArray(chainHasPathBand, chainCount, index + 1, 64)
    let baseOffset = index * ChainWords
    Array.Clear(chains, baseOffset, ChainWords)
    var forceZero = false
    var hasPathBand = false
    var depth = 0

    // Collect path/rounded clip chain records outer-to-inner.
    var pathDepth = 0
    var chainCursor = pathClipChainId
    var chainSteps = 0
    while chainCursor > 0 {
      if chainCursor >= frame.ClipChainCount || chainSteps >= frame.ClipChainCount {
        throw ArgumentOutOfRangeException("clip chain parent index")
      }
      let record = frame.ClipChains[chainCursor]
      if (record.Flags & uint32(SceneClipChainFlags.Zero)) != 0u || record.MaskIndex < 0 {
        forceZero = true
      } else {
        if pathDepth >= tempRecordIndices.Length {
          tempRecordIndices = GrowArray(tempRecordIndices, tempRecordIndices.Length, pathDepth + 1, MaxDepth * 2)
        }
        tempRecordIndices[pathDepth] = record.MaskIndex
        pathDepth++
      }
      chainCursor = record.ParentIndex
      chainSteps++
    }
    if !forceZero {
      var p = pathDepth - 1
      while p >= 0 && depth < MaxDepth {
        let maskIdx = tempRecordIndices[p]
        if !frame.ClipMasks[maskIdx].IsAnalytic { hasPathBand = true }
        chains[baseOffset + 1 + depth] = uint32(maskRecordIndices[maskIdx])
        depth++
        p--
      }
      if p >= 0 { forceZero = true }
    }

    // Collect rect clip records, collapsing axis-aligned rects into one intersected screen AABB.
    var rectDepth = 0
    var rectCursor = rectClipIndex
    var rectSteps = 0
    var aaCount = 0
    var singleAaRectIndex = -1
    var aaMinX = Single.NegativeInfinity
    var aaMinY = Single.NegativeInfinity
    var aaMaxX = Single.PositiveInfinity
    var aaMaxY = Single.PositiveInfinity
    while rectCursor >= 0 && !forceZero {
      if rectCursor >= frame.RectClipCount || rectSteps >= frame.RectClipCount {
        throw ArgumentOutOfRangeException("rect clip parent index")
      }
      let rectClip = frame.RectClips[rectCursor]
      if rectClip.Bounds.IsEmpty {
        forceZero = true
      } else {
        let transform = ResolveFrameTransform(frame, rectClip.TransformIndex)
        if transform.B == 0.0F && transform.C == 0.0F && transform.A != 0.0F && transform.D != 0.0F {
          TransformScreenAabb(rectClip.Bounds, transform, 0.0F, out var sMinX, out var sMinY, out var sMaxX, out var sMaxY)
          aaMinX = MathF.Max(aaMinX, sMinX)
          aaMinY = MathF.Max(aaMinY, sMinY)
          aaMaxX = MathF.Min(aaMaxX, sMaxX)
          aaMaxY = MathF.Min(aaMaxY, sMaxY)
          if aaMaxX <= aaMinX || aaMaxY <= aaMinY {
            forceZero = true
          } else {
            aaCount++
            singleAaRectIndex = rectCursor
          }
        } else {
          if rectDepth >= tempRecordIndices.Length {
            tempRecordIndices = GrowArray(tempRecordIndices, tempRecordIndices.Length, rectDepth + 1, MaxDepth * 2)
          }
          tempRecordIndices[rectDepth] = EnsureRectRecordIndex(rectCursor)
          rectDepth++
        }
      }
      rectCursor = rectClip.ParentIndex
      rectSteps++
    }
    if !forceZero {
      if aaCount > 0 {
        if depth >= MaxDepth {
          forceZero = true
        } else {
          var recIdx = -1
          if aaCount > 1 {
            recIdx = recordCount
            recordCount++
            mergedRects.Add(VulkanMergedRectRecord(
              recIdx, ConservativeBounds{ X: aaMinX, Y: aaMinY, Width: aaMaxX - aaMinX, Height: aaMaxY - aaMinY }
            ))
          } else if singleAaRectIndex >= 0 {
            recIdx = EnsureRectRecordIndex(singleAaRectIndex)
          }
          chains[baseOffset + 1 + depth] = uint32(recIdx)
          depth++
        }
      }
      var r = rectDepth - 1
      while !forceZero && r >= 0 && depth < MaxDepth {
        chains[baseOffset + 1 + depth] = uint32(tempRecordIndices[r])
        depth++
        r--
      }
      if r >= 0 { forceZero = true }
    }

    chains[baseOffset + 0] = forceZero ? 0u : uint32(depth)
    chains[baseOffset + 11] = forceZero ? VulkanShaderAbi.GooScissorChainFlagForceZero : 0u
    chains[baseOffset + 12] = scaleXBits
    chains[baseOffset + 13] = scaleYBits
    chains[baseOffset + 14] = originXBits
    chains[baseOffset + 15] = originYBits
    chainHasPathBand[index] = !forceZero && hasPathBand
    chainCount++
    let key = VulkanScissorChainKey(rectClipIndex, pathClipChainId, scaleXBits, scaleYBits, originXBits, originYBits)
    if !chainMap.ContainsKey(key) { chainMap.Add(key, uint32(index)) }
    return uint32(index)
  }

  private func EnsureRectRecordIndex(rectClipIndex int32) int32 {
    let existing = rectRecordIndices[rectClipIndex]
    if existing >= 0 { return existing }
    let assigned = recordCount
    recordCount++
    rectRecordIndices[rectClipIndex] = assigned
    return assigned
  }

  private func WriteRectClipRecord(frame SceneFrame, rectClipIndex int32, entryBase int32) {
    let value = frame.RectClips[rectClipIndex]
    WriteRoundedBoxRecord(entryBase, value.Bounds, 0.0F, 0.0F, 0.0F, 0.0F, ResolveFrameTransform(frame, value.TransformIndex))
  }

  private func WriteClipMaskRecord(
    frame SceneFrame, maskIndex int32, entryBase int32, pathWordCapacity uint64,
    strokeData VulkanPathStrokeEncoder?, textScaleX float32, textScaleY float32
  ) {
    let mask = frame.ClipMasks[maskIndex]
    let transform = ResolveFrameTransform(frame, mask.TransformIndex)
    if mask.AnalyticBox {
      WriteRoundedBoxRecord(entryBase, mask.Bounds, mask.RadiusTopLeft, mask.RadiusTopRight,
        mask.RadiusBottomRight, mask.RadiusBottomLeft, transform)
      return
    }
    if mask.LinearMask {
      WriteLinearMaskRecord(entryBase, mask.Bounds, mask.RadiusTopLeft, mask.RadiusTopRight,
        mask.RadiusBottomRight, mask.RadiusBottomLeft, transform)
      return
    }
    if mask.ScaleX == 0.0F || mask.ScaleY == 0.0F || mask.Bounds.IsEmpty {
      stagingWords[entryBase + 20] = VulkanShaderAbi.GooScissorKindZero
      return
    }
    let atlasOffset = uint64(mask.AtlasWordOffset)
    let atlasCount = uint64(mask.AtlasWordCount)
    if mask.Encoding == nil || atlasCount == 0uL || atlasOffset >= pathWordCapacity || atlasCount > pathWordCapacity - atlasOffset {
      throw ArgumentOutOfRangeException("clip mask path atlas range")
    }
    let pathTransform = PrimitiveTransform{
      A: transform.A * mask.ScaleX, B: transform.B * mask.ScaleX,
      C: transform.C * mask.ScaleY, D: transform.D * mask.ScaleY,
      TX: transform.A * mask.TranslateX + transform.C * mask.TranslateY + transform.TX,
      TY: transform.B * mask.TranslateX + transform.D * mask.TranslateY + transform.TY,
    }
    let pixelsPerPathX = MathF.Max(MathF.Sqrt(pathTransform.A * pathTransform.A + pathTransform.B * pathTransform.B), PathMinPixelsPerUnit)
    let pixelsPerPathY = MathF.Max(MathF.Sqrt(pathTransform.C * pathTransform.C + pathTransform.D * pathTransform.D), PathMinPixelsPerUnit)
    if !TryWriteInverseRows(entryBase + 4, pathTransform, 0.0F, 0.0F, pixelsPerPathX, pixelsPerPathY) {
      stagingWords[entryBase + 20] = VulkanShaderAbi.GooScissorKindZero
      return
    }
    let strokePadding = mask.Stroke.Width > 0.0F
      ? resolveShapeStrokeExtent(mask.Stroke.Width, mask.Stroke.Join, mask.Stroke.MiterLimit, mask.Stroke.Cap) * MathF.Max(textScaleX, textScaleY) + 2.0F
      : 2.0F
    if !WriteIntersectedScreenBounds(entryBase, mask.Bounds, mask.PathBounds, transform, 2.0F, strokePadding) {
      stagingWords[entryBase + 20] = VulkanShaderAbi.GooScissorKindZero
      return
    }
    let _ = TryWriteInverseRows(entryBase + 12, transform, mask.Bounds.X, mask.Bounds.Y, mask.Bounds.Width, mask.Bounds.Height)
    stagingWords[entryBase + 20] = VulkanShaderAbi.GooScissorKindPathBand
    stagingWords[entryBase + 21] = mask.AtlasWordOffset
    stagingWords[entryBase + 22] = mask.FillRule == 1u ? 1u : 0u
    stagingWords[entryBase + 23] = mask.Stroke.Width > 0.0F ? (strokeData?.StyleOffset(maskIndex, true) ?? 0u) : 0u
  }

  private func WriteRoundedBoxRecord(
    entryBase int32, bounds ConservativeBounds,
    topLeft float32, topRight float32, bottomRight float32, bottomLeft float32,
    transform PrimitiveTransform
  ) {
    if bounds.IsEmpty || !TryWriteInverseRows(entryBase + 4, transform, bounds.X, bounds.Y, bounds.Width, bounds.Height) {
      stagingWords[entryBase + 20] = VulkanShaderAbi.GooScissorKindZero
      return
    }
    TransformScreenAabb(bounds, transform, 2.0F, out var minX, out var minY, out var maxX, out var maxY)
    WriteFloat4(entryBase, minX, minY, maxX, maxY)
    var inMinX = 1.0e30F
    var inMinY = 1.0e30F
    var inMaxX = -1.0e30F
    var inMaxY = -1.0e30F
    if transform.B == 0.0F && transform.C == 0.0F && transform.A != 0.0F && transform.D != 0.0F {
      TransformScreenAabb(bounds, transform, 0.0F, out var sMinX, out var sMinY, out var sMaxX, out var sMaxY)
      let maxR = MathF.Max(0.0F, MathF.Max(MathF.Max(topLeft, topRight), MathF.Max(bottomRight, bottomLeft)))
      let inX = maxR * MathF.Abs(transform.A) + 1.5F
      let inY = maxR * MathF.Abs(transform.D) + 1.5F
      if sMinX + inX <= sMaxX - inX && sMinY + inY <= sMaxY - inY {
        inMinX = sMinX + inX
        inMinY = sMinY + inY
        inMaxX = sMaxX - inX
        inMaxY = sMaxY - inY
      }
    }
    WriteFloat4(entryBase + 12, topLeft, topRight, bottomRight, bottomLeft)
    WriteFloat4(entryBase + 16, inMinX, inMinY, inMaxX, inMaxY)
    stagingWords[entryBase + 20] = VulkanShaderAbi.GooScissorKindRoundedBox
  }

  private func WriteLinearMaskRecord(
    entryBase int32, bounds ConservativeBounds,
    fadeTop float32, fadeRight float32, fadeBottom float32, fadeLeft float32,
    transform PrimitiveTransform
  ) {
    if bounds.IsEmpty || !TryWriteInverseRows(entryBase + 4, transform, bounds.X, bounds.Y, bounds.Width, bounds.Height) {
      stagingWords[entryBase + 20] = VulkanShaderAbi.GooScissorKindZero
      return
    }
    let far = 1.0e30F
    var minX = -far
    var minY = -far
    var maxX = far
    var maxY = far
    var inMinX = far
    var inMinY = far
    var inMaxX = -far
    var inMaxY = -far
    if transform.B == 0.0F && transform.C == 0.0F && transform.A > 0.0F && transform.D > 0.0F {
      TransformScreenAabb(bounds, transform, 0.0F, out var sMinX, out var sMinY, out var sMaxX, out var sMaxY)
      if fadeLeft > 0.0F { minX = sMinX - 2.0F }
      if fadeTop > 0.0F { minY = sMinY - 2.0F }
      if fadeRight > 0.0F { maxX = sMaxX + 2.0F }
      if fadeBottom > 0.0F { maxY = sMaxY + 2.0F }
      let candMinX = fadeLeft > 0.0F ? sMinX + fadeLeft * transform.A + 1.5F : -far
      let candMinY = fadeTop > 0.0F ? sMinY + fadeTop * transform.D + 1.5F : -far
      let candMaxX = fadeRight > 0.0F ? sMaxX - fadeRight * transform.A - 1.5F : far
      let candMaxY = fadeBottom > 0.0F ? sMaxY - fadeBottom * transform.D - 1.5F : far
      if candMinX <= candMaxX && candMinY <= candMaxY {
        inMinX = candMinX
        inMinY = candMinY
        inMaxX = candMaxX
        inMaxY = candMaxY
      }
    }
    WriteFloat4(entryBase, minX, minY, maxX, maxY)
    WriteFloat4(entryBase + 12, fadeTop, fadeRight, fadeBottom, fadeLeft)
    WriteFloat4(entryBase + 16, inMinX, inMinY, inMaxX, inMaxY)
    stagingWords[entryBase + 20] = VulkanShaderAbi.GooScissorKindLinearMask
  }

  private func WriteFloat4(wordOffset int32, x float32, y float32, z float32, w float32) {
    stagingWords[wordOffset + 0] = FloatBits(x)
    stagingWords[wordOffset + 1] = FloatBits(y)
    stagingWords[wordOffset + 2] = FloatBits(z)
    stagingWords[wordOffset + 3] = FloatBits(w)
  }

  private func TryWriteInverseRows(
    wordOffset int32, transform PrimitiveTransform,
    originX float32, originY float32, extra0 float32, extra1 float32
  ) bool {
    let det = transform.A * transform.D - transform.B * transform.C
    if MathF.Abs(det) <= 1e-7F { return false }
    let invDet = 1.0F / det
    let inv00 = transform.D * invDet
    let inv01 = -transform.C * invDet
    let inv10 = -transform.B * invDet
    let inv11 = transform.A * invDet
    WriteFloat4(wordOffset + 0, inv00, inv01, -(inv00 * transform.TX + inv01 * transform.TY) - originX, extra0)
    WriteFloat4(wordOffset + 4, inv10, inv11, -(inv10 * transform.TX + inv11 * transform.TY) - originY, extra1)
    return true
  }

  private func WriteIntersectedScreenBounds(
    entryBase int32, bounds ConservativeBounds, pathBounds ConservativeBounds,
    transform PrimitiveTransform, boundsInflation float32, pathInflation float32
  ) bool {
    TransformScreenAabb(bounds, transform, boundsInflation, out var minX, out var minY, out var maxX, out var maxY)
    if !pathBounds.IsEmpty {
      TransformScreenAabb(pathBounds, transform, pathInflation, out var pMinX, out var pMinY, out var pMaxX, out var pMaxY)
      minX = MathF.Max(minX, pMinX)
      minY = MathF.Max(minY, pMinY)
      maxX = MathF.Min(maxX, pMaxX)
      maxY = MathF.Min(maxY, pMaxY)
      if maxX <= minX || maxY <= minY { return false }
    }
    WriteFloat4(entryBase, minX, minY, maxX, maxY)
    return true
  }

  private func TransformScreenAabb(
    bounds ConservativeBounds, transform PrimitiveTransform, inflation float32,
    out minX float32, out minY float32, out maxX float32, out maxY float32
  ) {
    let x0 = bounds.X
    let y0 = bounds.Y
    let x1 = bounds.Right
    let y1 = bounds.Bottom
    let ax0 = transform.A * x0
    let ax1 = transform.A * x1
    let cx0 = transform.C * y0 + transform.TX
    let cx1 = transform.C * y1 + transform.TX
    let bx0 = transform.B * x0
    let bx1 = transform.B * x1
    let dy0 = transform.D * y0 + transform.TY
    let dy1 = transform.D * y1 + transform.TY
    minX = MathF.Min(MathF.Min(ax0 + cx0, ax1 + cx0), MathF.Min(ax1 + cx1, ax0 + cx1)) - inflation
    minY = MathF.Min(MathF.Min(bx0 + dy0, bx1 + dy0), MathF.Min(bx1 + dy1, bx0 + dy1)) - inflation
    maxX = MathF.Max(MathF.Max(ax0 + cx0, ax1 + cx0), MathF.Max(ax1 + cx1, ax0 + cx1)) + inflation
    maxY = MathF.Max(MathF.Max(bx0 + dy0, bx1 + dy0), MathF.Max(bx1 + dy1, bx0 + dy1)) + inflation
  }

  private func ResolveFrameTransform(frame SceneFrame, index int32) PrimitiveTransform {
    var result = PrimitiveTransform{ A: 1.0F, D: 1.0F }
    var current = index
    var steps = 0
    var scrollX = 0.0F
    var scrollY = 0.0F
    while current >= 0 {
      if current >= frame.TransformCount || steps >= frame.TransformCount {
        throw InvalidOperationException("Vulkan scissor transform chain is invalid")
      }
      let value = frame.Transforms[current]
      if value.IsScrollPlacement {
        scrollX += value.TX
        scrollY += value.TY
      } else {
        result = PrimitiveTransform{
          A: value.A * result.A + value.C * result.B, B: value.B * result.A + value.D * result.B,
          C: value.A * result.C + value.C * result.D, D: value.B * result.C + value.D * result.D,
          TX: value.A * result.TX + value.C * result.TY + value.TX,
          TY: value.B * result.TX + value.D * result.TY + value.TY,
        }
      }
      current = value.ParentIndex
      steps++
    }
    result.TX -= scrollX
    result.TY -= scrollY
    return result
  }

  private func FloatBits(value float32) uint32 -> uint32(BitConverter.SingleToInt32Bits(value))
}

internal unsafe sealed class VulkanScissorTable : IDisposable {
  private const MinimumSlotBytes VkDeviceSize = 4096uL
  private const FallbackPathBufferBytes VkDeviceSize = 16uL

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let descriptorSetLayout VkDescriptorSetLayout
  private let maxStorageBufferRange VkDeviceSize
  private let slotCount int32
  private let objectAccounting VulkanObjectAccounting?
  private let ownerId uint64
  private let buffer VulkanResidentGpuBuffer
  private var descriptors VulkanFrameDescriptorOwner
  private var boundBufferGenerations []uint64 = [2]uint64
  private var boundPathAtlasBuffers []VkBuffer = [2]VkBuffer
  private var boundPathAtlasGenerations []uint64 = [2]uint64
  private var lastBoundBufferGeneration uint64
  private var lastBoundPathAtlasBuffer VkBuffer = VkBuffer.Null
  private var lastBoundPathAtlasGeneration uint64
  private var historyWords []uint32 = Array.Empty[uint32]()
  private var historyWordCount int32
  private var historyGeneration uint64
  private var lastCompletedSerial uint64
  private var fallbackPathBuffer VkBuffer = VkBuffer.Null
  private var fallbackPathAllocation VulkanMemoryAllocation?
  private var fallbackPathAccounted bool
  private let encoder VulkanScissorEncoder = VulkanScissorEncoder()

  private var activePathBuffer VkBuffer = VkBuffer.Null
  private var activePathBufferGeneration uint64
  private var activeSlot int32 = -1
  private var lastStats VulkanScissorTableStats
  private var totals VulkanScissorTableTotals
  private var disposed bool

  internal prop LastStats VulkanScissorTableStats { get -> lastStats }
  internal prop Totals VulkanScissorTableTotals { get -> totals }

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, nativeAllocator VulkanMemoryAllocator,
    nativeDescriptorSetLayout VkDescriptorSetLayout, nativeMaxStorageBufferRange VkDeviceSize,
    nativeSlotCount int32, nativeObjectAccounting VulkanObjectAccounting?, memoryOwnerId uint64 = 0uL
  ) {
    if nativeDevice == VkDevice.Null { throw ArgumentException("Vulkan device is null", "nativeDevice") }
    if nativeAllocator == nil { throw ArgumentNullException("nativeAllocator") }
    if nativeDescriptorSetLayout == VkDescriptorSetLayout.Null {
      throw ArgumentException("Vulkan scissor descriptor set layout is null", "nativeDescriptorSetLayout")
    }
    if nativeMaxStorageBufferRange < 256uL { throw ArgumentOutOfRangeException("nativeMaxStorageBufferRange") }
    if nativeSlotCount < 1 || nativeSlotCount > 2 { throw ArgumentOutOfRangeException("nativeSlotCount") }
    device = nativeDevice
    dispatch = nativeDispatch
    allocator = nativeAllocator
    descriptorSetLayout = nativeDescriptorSetLayout
    maxStorageBufferRange = nativeMaxStorageBufferRange
    slotCount = nativeSlotCount
    objectAccounting = nativeObjectAccounting
    ownerId = memoryOwnerId
    buffer = VulkanResidentGpuBuffer(
      device, dispatch, allocator, maxStorageBufferRange, slotCount, objectAccounting, MinimumSlotBytes, ownerId
    )
    descriptors = VulkanFrameDescriptorOwner{
      Device: device, Dispatch: dispatch, ObjectAccounting: objectAccounting, Sets: [slotCount]VkDescriptorSet,
    }
    try {
      CreateFallbackPathBuffer()
      CreateDescriptorResources()
    } catch (_ Exception) {
      descriptors.Destroy()
      DestroyFallbackPathBuffer()
      buffer.Dispose()
      rethrow
    }
  }

  internal func InvalidateRetention() {
    historyWordCount = 0
    historyGeneration = 0uL
  }

  internal func Collect(completedSubmissionSerial uint64) {
    if disposed { return }
    if completedSubmissionSerial > lastCompletedSerial {
      lastCompletedSerial = completedSubmissionSerial
    }
    buffer.Collect(lastCompletedSerial)
  }

  internal func BeginBuild(
    frame SceneFrame, pathBuffer VkBuffer, pathWordCapacity uint64, slotIndex int32, completedSubmissionSerial uint64
  ) -> BeginBuild(frame, pathBuffer, 0uL, pathWordCapacity, slotIndex, completedSubmissionSerial)

  internal func BeginBuild(
    frame SceneFrame, pathBuffer VkBuffer, pathBufferGeneration uint64,
    pathWordCapacity uint64, slotIndex int32, completedSubmissionSerial uint64
  ) {
    EnsureOpen()
    if slotIndex < 0 || slotIndex >= slotCount { throw ArgumentOutOfRangeException("slotIndex") }
    Collect(completedSubmissionSerial)
    let lifecycle = buffer.SlotLifecycle(slotIndex)
    if lifecycle.LastUseSerial > completedSubmissionSerial { throw InvalidOperationException("Vulkan scissor table slot is still in flight") }
    if lifecycle.Prepared || lifecycle.Recorded { throw InvalidOperationException("Vulkan scissor table slot already has prepared work") }
    encoder.BeginBuild(frame, pathWordCapacity)
    activePathBuffer = pathBuffer
    activePathBufferGeneration = pathBufferGeneration
    activeSlot = slotIndex
  }

  internal func ChainHasPathBand(chainId uint32) bool -> encoder.ChainHasPathBand(chainId)

  internal func MaskRecordIndex(maskIndex int32) uint32 -> encoder.MaskRecordIndex(maskIndex)

  internal func ResolveChainId(
    rectClipIndex int32, pathClipChainId int32,
    layerOriginX float32, layerOriginY float32,
    logicalExtent VkExtent2D, physicalExtent VkExtent2D
  ) uint32 -> encoder.ResolveChainId(rectClipIndex, pathClipChainId, layerOriginX, layerOriginY, logicalExtent, physicalExtent)

  internal func ResolveTextClipChains(frame SceneFrame, layerPool VulkanOffscreenLayerPool?) ([]int32)? ->
    encoder.ResolveTextClipChains(frame, layerPool)

  internal func FinishPrepare(strokeData VulkanPathStrokeFrameData?, textScaleX float32, textScaleY float32) VulkanScissorTableStats {
    EnsureOpen()
    guard let frame = encoder.ActiveFrame else { throw InvalidOperationException("Vulkan scissor table build has not started") }
    if activeSlot < 0 { throw InvalidOperationException("Vulkan scissor table slot is invalid") }
    let stagingWords = encoder.FinishBuild(strokeData, textScaleX, textScaleY, out var totalWords)
    let chainCount = encoder.ChainCount
    let recordCount = encoder.RecordCount

    let pathBuffer = activePathBuffer != VkBuffer.Null ? activePathBuffer : fallbackPathBuffer
    let pathGeneration = activePathBuffer != VkBuffer.Null ? activePathBufferGeneration : 0uL
    let byteCount = VkDeviceSize(totalWords) * 4uL
    if byteCount > maxStorageBufferRange { throw InvalidOperationException("Vulkan scissor table exceeds maxStorageBufferRange") }
    let grew = buffer.BeginPrepare(activeSlot, byteCount, lastCompletedSerial, VkDeviceSize(historyWordCount) * 4uL)
    var stagedBytes VkDeviceSize = 0uL
    fixed source *uint32 = stagingWords {
      stagedBytes = buffer.StageChangedBlocks(
        activeSlot, source, totalWords, ref historyWords, ref historyWordCount, ref historyGeneration
      )
    }
    if buffer.FlushBeforeSubmit(activeSlot, out _) != VkConstants.VK_SUCCESS {
      throw InvalidOperationException("vkFlushMappedMemoryRanges failed for Vulkan scissor table")
    }
    let retained = !grew
      && stagedBytes == 0uL
      && lastBoundBufferGeneration == buffer.Generation
      && lastBoundPathAtlasBuffer == pathBuffer
      && lastBoundPathAtlasGeneration == pathGeneration
    if retained {
      totals.SkippedBytes += byteCount
      totals.RetainedReuse += 1uL
    } else {
      totals.WrittenBytes += stagedBytes
      totals.SkippedBytes += byteCount - stagedBytes
      totals.MappedWrites += 1uL
      totals.Flushes += 1uL
    }
    UpdateDescriptorIfNeeded(activeSlot, pathBuffer, pathGeneration)
    lastBoundBufferGeneration = buffer.Generation
    lastBoundPathAtlasBuffer = pathBuffer
    lastBoundPathAtlasGeneration = pathGeneration
    lastStats = VulkanScissorTableStats{
      SlotIndex: activeSlot, DrawCount: frame.DrawRefCount, MaskCount: frame.ClipMaskCount,
      ClipChainCount: chainCount, RecordCount: recordCount, ByteCount: byteCount,
      Capacity: buffer.Capacity, BufferGeneration: buffer.Generation,
      LastUseSerial: buffer.SlotLifecycle(activeSlot).LastUseSerial,
      RetentionEligible: true, Retained: retained, RetentionValid: historyGeneration == buffer.Generation,
    }
    return lastStats
  }

  internal func Record(commandBuffer VkCommandBuffer) {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null { throw ArgumentException("Command buffer is null", "commandBuffer") }
    if activeSlot < 0 || !buffer.SlotLifecycle(activeSlot).Prepared {
      throw InvalidOperationException("Vulkan scissor table slot is not prepared")
    }
    let lifecycle = buffer.SlotLifecycle(activeSlot)
    if lifecycle.Recorded {
      if lifecycle.RecordedCommandBuffer != commandBuffer {
        throw InvalidOperationException("Vulkan scissor table belongs to another command buffer")
      }
      return
    }
    let _ = buffer.RecordUpload(commandBuffer, activeSlot, VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT)
  }

  internal func Bind(commandBuffer VkCommandBuffer, layout VkPipelineLayout, setIndex uint32) {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null || layout == VkPipelineLayout.Null {
      throw ArgumentException("Vulkan scissor descriptor binding arguments are invalid")
    }
    if activeSlot < 0 || !buffer.SlotLifecycle(activeSlot).Prepared {
      throw InvalidOperationException("Vulkan scissor table is not prepared")
    }
    descriptors.Bind(activeSlot, commandBuffer, layout, setIndex)
  }

  internal func ValidateSubmission(slotIndex int32, submissionSerial uint64) {
    EnsureOpen()
    if slotIndex < 0 || slotIndex >= slotCount || submissionSerial == 0uL {
      throw ArgumentOutOfRangeException("submissionSerial")
    }
    if activeSlot != slotIndex {
      throw InvalidOperationException("Vulkan scissor table slot has no prepared work")
    }
    buffer.ValidateSubmission(slotIndex, submissionSerial)
  }

  internal func MarkSubmitted(slotIndex int32, submissionSerial uint64) {
    ValidateSubmission(slotIndex, submissionSerial)
    buffer.MarkSubmitted(slotIndex, submissionSerial)
    lastStats.LastUseSerial = submissionSerial
    ClearActiveBuild()
  }

  internal func ReconcileSubmitted(slotIndex int32, submissionSerial uint64) {
    EnsureOpen()
    if slotIndex < 0 || slotIndex >= slotCount || submissionSerial == 0uL { throw ArgumentOutOfRangeException("submissionSerial") }
    if activeSlot == slotIndex && buffer.SlotLifecycle(slotIndex).Prepared {
      buffer.ReconcileSubmitted(slotIndex, submissionSerial)
      lastStats.LastUseSerial = submissionSerial
      ClearActiveBuild()
    }
  }

  internal func Abort(slotIndex int32) {
    if disposed { return }
    if slotIndex >= 0 && slotIndex < slotCount && buffer.SlotLifecycle(slotIndex).Prepared {
      if buffer.SlotUsedBytes(slotIndex) > 0uL {
        historyGeneration = 0uL
      }
      buffer.Abort(slotIndex)
    }
    if activeSlot == slotIndex { ClearActiveBuild() }
  }

  internal func DisposeAfterDeviceLoss() {
    if disposed { return }
    buffer.ResetAfterDeviceLoss()
    Array.Clear(boundBufferGenerations)
    Array.Clear(boundPathAtlasBuffers)
    Array.Clear(boundPathAtlasGenerations)
    lastBoundBufferGeneration = 0uL
    lastBoundPathAtlasBuffer = VkBuffer.Null
    lastBoundPathAtlasGeneration = 0uL
    historyWordCount = 0
    historyGeneration = 0uL
    ClearActiveBuild()
    Dispose()
  }

  public func Dispose() {
    if disposed { return }
    if activeSlot >= 0 { Abort(activeSlot) }
    disposed = true
    descriptors.Destroy()
    DestroyFallbackPathBuffer()
    buffer.Dispose()
  }

  private func ClearActiveBuild() {
    activeSlot = -1
    activePathBuffer = VkBuffer.Null
    activePathBufferGeneration = 0uL
    encoder.ClearActiveBuild()
  }

  private func UpdateDescriptorIfNeeded(slotIndex int32, pathBuffer VkBuffer, pathBufferGeneration uint64) {
    if boundBufferGenerations[slotIndex] == buffer.Generation
      && boundPathAtlasBuffers[slotIndex] == pathBuffer
      && boundPathAtlasGenerations[slotIndex] == pathBufferGeneration { return }
    let descriptorSet = descriptors.Sets[slotIndex]
    VulkanDescriptorFactory.WriteStorageBuffer(device, dispatch, descriptorSet, 0u, buffer.Buffer, 0uL, VkDeviceSize(VkConstants.VK_WHOLE_SIZE))
    VulkanDescriptorFactory.WriteStorageBuffer(device, dispatch, descriptorSet, 1u, pathBuffer, 0uL, VkDeviceSize(VkConstants.VK_WHOLE_SIZE))
    boundBufferGenerations[slotIndex] = buffer.Generation
    boundPathAtlasBuffers[slotIndex] = pathBuffer
    boundPathAtlasGenerations[slotIndex] = pathBufferGeneration
  }

  private func CreateDescriptorResources() {
    var poolSize = VkDescriptorPoolSize{
      _type: VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, descriptorCount: uint32(2 * slotCount),
    }
    let layouts *VkDescriptorSetLayout = stackalloc[2]VkDescriptorSetLayout
    for slot in 0 ... slotCount {
      layouts[slot] = descriptorSetLayout
    }
    fixed descriptorPointer *VkDescriptorSet = descriptors.Sets {
      descriptors.Adopt(VulkanDescriptorFactory.CreatePoolAndAllocate(
        device, dispatch, objectAccounting, &poolSize, 1u, layouts, uint32(slotCount), descriptorPointer
      ))
    }
  }

  private func CreateFallbackPathBuffer() {
    let creation = VulkanBufferFactory.CreateMapped(
      device, dispatch, allocator, objectAccounting, FallbackPathBufferBytes,
      uint32(VkConstants.VK_BUFFER_USAGE_STORAGE_BUFFER_BIT), VulkanMemoryPolicy.HostVisibleCoherentCached,
      ownerId: ownerId
    )
    fallbackPathBuffer = creation.Buffer
    fallbackPathAllocation = creation.Allocation
    fallbackPathAccounted = objectAccounting != nil
    let pointer = *uint32(nint(creation.Allocation.mapped))
    for i in 0 ... 4 { pointer[i] = 0u }
    let _ = allocator.FlushBeforeSubmit(creation.Allocation, 0uL, FallbackPathBufferBytes)
  }

  private func DestroyFallbackPathBuffer() {
    if fallbackPathBuffer != VkBuffer.Null {
      let stale = fallbackPathBuffer
      fallbackPathBuffer = VkBuffer.Null
      try { dispatch.vkDestroyBuffer(device, stale, nil) } catch (e Exception) { let _ = e }
      if fallbackPathAccounted {
        if let accounting = objectAccounting { try { accounting.Release() } catch (e Exception) { let _ = e } }
        fallbackPathAccounted = false
      }
    }
    if let allocation = fallbackPathAllocation {
      fallbackPathAllocation = nil
      try { allocator.Release(allocation) } catch (e Exception) { let _ = e }
    }
  }

  private func EnsureOpen() { if disposed { throw ObjectDisposedException("VulkanScissorTable") } }
  deinit { try { Dispose() } catch (e Exception) { let _ = e } }
}
