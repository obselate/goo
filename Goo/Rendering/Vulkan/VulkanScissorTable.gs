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

private data struct ScissorChainKey(
  RectIdx int32, PathChain int32, SX uint32, SY uint32, OX uint32, OY uint32, PreTransform uint32) { }
private data struct MergedRectRecord(RecordIndex int32, Bounds ConservativeBounds) { }
private data struct ScissorBinding(Gen uint64, PathBuf VkBuffer, PathGen uint64) { }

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
  private var maskRecs []int32 = [64]int32
  private var rectRecs []int32 = [64]int32
  private var tempRecs []int32 = [MaxDepth * 2]int32
  private var textOverrides []int32 = [64]int32
  private var textLayers []int32 = [32]int32
  private let mergedRects List[MergedRectRecord] = List[MergedRectRecord](16)
  private let chainMap Dictionary[ScissorChainKey, uint32] = Dictionary[ScissorChainKey, uint32](16)
  private var hasLastChain bool
  private var lastKey ScissorChainKey
  private var lastChainId uint32
  private var activeFrame SceneFrame?
  private var activePathCap uint64
  private var rootPreTransform uint32

  internal prop ChainCount int32 { get -> chainCount }
  internal prop RecordCount int32 { get -> recordCount }
  internal prop ActiveFrame SceneFrame? { get -> activeFrame }

  internal func BeginBuild(frame SceneFrame, pathWordCapacity uint64) ->
    BeginBuild(frame, pathWordCapacity, VkExtent2D{}, 0u)

  internal func BeginBuild(
    frame SceneFrame, pathWordCapacity uint64,
    rootExtent VkExtent2D, preTransform uint32) {
    activeFrame = frame
    activePathCap = pathWordCapacity
    rootPreTransform = preTransform & 3u
    chainCount = 0
    recordCount = frame.ClipMaskCount
    chainMap.Clear()
    mergedRects.Clear()
    hasLastChain = false
    maskRecs = GrowArray(maskRecs, maskRecs.Length, frame.ClipMaskCount, 64)
    rectRecs = GrowArray(rectRecs, rectRecs.Length, frame.RectClipCount, 64)
    for i in 0 ... frame.ClipMaskCount { maskRecs[i] = i }
    Array.Fill(rectRecs, -1, 0, frame.RectClipCount)
    let one = FloatBits(1.0F)
    let (rox, roy) = OriginBits(rootExtent, rootPreTransform)
    for id in 0 ... Math.Max(frame.ClipChainCount, 1) {
      vkCheck(AppendChain(frame, -1, id, one, one, rox, roy, rootPreTransform) == uint32(id), "Root chain order mismatch")
    }
  }

  internal func ChainHasPathBand(chainId uint32) bool ->
    chainId < uint32(chainCount) && chainHasPathBand[int32(chainId)]

  internal func MaskRecordIndex(maskIndex int32) uint32 {
    guard let frame = activeFrame else { throw InvalidOperationException("Scissor table not building") }
    vkRange(maskIndex >= 0 && maskIndex < frame.ClipMaskCount, "maskIndex")
    return uint32(maskRecs[maskIndex])
  }

  internal func ResolveChainId(
    rectClipIndex int32, pathClipChainId int32, layerOriginX float32, layerOriginY float32,
    logicalExtent SceneExtent2D, physicalExtent SceneExtent2D) uint32 -> ResolveChainId(
    rectClipIndex, pathClipChainId, layerOriginX, layerOriginY,
    VkExtent2D{ width: logicalExtent.Width, height: logicalExtent.Height },
    VkExtent2D{ width: physicalExtent.Width, height: physicalExtent.Height })

  internal func ResolveChainId(
    rectClipIndex int32, pathClipChainId int32, layerOriginX float32, layerOriginY float32,
    logicalExtent VkExtent2D, physicalExtent VkExtent2D, preTransform uint32 = 0u) uint32 {
    guard let frame = activeFrame else { throw InvalidOperationException("Scissor table not building") }
    vkRange(rectClipIndex >= -1 && rectClipIndex < frame.RectClipCount
      && pathClipChainId >= 0 && (pathClipChainId == 0 || pathClipChainId < frame.ClipChainCount),
      "clipChain")
    let pt = preTransform & 3u
    if rectClipIndex < 0 && pathClipChainId == 0 && pt == rootPreTransform
      && (rootPreTransform == 0u || (layerOriginX == 0.0F && layerOriginY == 0.0F)) {
      return 0u
    }
    let sameX = physicalExtent.width == logicalExtent.width
      || physicalExtent.width == 0u || logicalExtent.width == 0u
    let sameY = physicalExtent.height == logicalExtent.height
      || physicalExtent.height == 0u || logicalExtent.height == 0u
    if rectClipIndex < 0 && layerOriginX == 0.0F && layerOriginY == 0.0F && sameX && sameY
      && pt == rootPreTransform {
      return uint32(pathClipChainId)
    }
    let sx = !sameX ? float32(logicalExtent.width) / float32(physicalExtent.width) : 1.0F
    let sy = !sameY ? float32(logicalExtent.height) / float32(physicalExtent.height) : 1.0F
    let (oxBits, oyBits) = pt != 0u
      ? OriginBits(logicalExtent, pt)
      : (FloatBits(layerOriginX), FloatBits(layerOriginY))
    let key = ScissorChainKey(rectClipIndex, pathClipChainId, FloatBits(sx), FloatBits(sy), oxBits, oyBits, pt)
    if hasLastChain && lastKey.Equals(key) { return lastChainId }
    let id = if chainMap.TryGetValue(key, out var existing) { existing }
      else { AppendChain(frame, rectClipIndex, pathClipChainId, key.SX, key.SY, key.OX, key.OY, pt) }
    hasLastChain = true
    lastKey = key
    lastChainId = id
    return id
  }

  internal func ResolveTextClipChains(frame SceneFrame, layerPool VulkanOffscreenLayerPool?) ([]int32)? {
    if frame.CachedTextSegmentCount <= 0 || frame.LayerCount <= 0 { return nil }
    textOverrides = GrowArray(textOverrides, textOverrides.Length, frame.CachedTextSegmentCount, 64)
    Array.Clear(textOverrides, 0, frame.CachedTextSegmentCount)
    var depth = 0
    for i in 0 ... frame.DrawRefCount {
      let r = frame.DrawRefs[i]
      if r.Kind == SceneDrawKind.LayerBegin {
        if depth >= textLayers.Length { textLayers = GrowArray(textLayers, textLayers.Length, depth + 1, 32) }
        textLayers[depth++] = r.Index
      } else if r.Kind == SceneDrawKind.LayerEnd { if depth > 0 { depth-- } }
      else if r.Kind == SceneDrawKind.CachedTextSegment {
        if r.ClipChainId <= 0 || depth <= 0 { textOverrides[r.Index] = r.ClipChainId }
        else {
          let layerIdx = textLayers[depth - 1]
          let layer = frame.Layer(layerIdx)
          let logical = VkExtent2D{ width: layer.ExtentWidth, height: layer.ExtentHeight }
          textOverrides[r.Index] = int32(ResolveChainId(
            -1, r.ClipChainId, layer.OriginX, layer.OriginY, logical, layerPool?.LayerExtent(layerIdx) ?? logical))
        }
      }
    }
    return textOverrides
  }

  internal func FinishBuild(
    strokeData VulkanPathStrokeFrameData?, textScaleX float32, textScaleY float32,
    out totalWords int32) []uint32 -> FinishBuild(strokeData?.Encoder, textScaleX, textScaleY, out totalWords)

  internal func FinishBuild(
    strokeData VulkanPathStrokeEncoder?, textScaleX float32, textScaleY float32,
    out totalWords int32) []uint32 {
    guard let frame = activeFrame else { throw InvalidOperationException("Scissor build not started") }
    let recBase = HeaderWords + chainCount * ChainWords
    totalWords = recBase + recordCount * RecordWords
    stagingWords = GrowArray(stagingWords, stagingWords.Length, totalWords, 512)
    Array.Clear(stagingWords, 0, totalWords)
    stagingWords[0] = uint32(chainCount)
    stagingWords[1] = uint32(HeaderWords)
    stagingWords[2] = uint32(recordCount)
    stagingWords[3] = uint32(recBase)
    if chainCount > 0 { Array.Copy(chains, 0, stagingWords, HeaderWords, chainCount * ChainWords) }
    for m in 0 ... frame.ClipMaskCount {
      WriteClipMaskRecord(frame, m, recBase + m * RecordWords, strokeData, textScaleX, textScaleY)
    }
    for r in 0 ... frame.RectClipCount {
      let assigned = rectRecs[r]
      if assigned >= 0 {
        let v = frame.RectClips[r]
        WriteAnalyticRecord(recBase + assigned * RecordWords, v.Bounds,
          0.0F, 0.0F, 0.0F, 0.0F, ResolveTransform(frame, v.TransformIndex), false)
      }
    }
    let id = PrimitiveTransform{ A: 1.0F, D: 1.0F }
    for merged in mergedRects {
      WriteAnalyticRecord(
        recBase + merged.RecordIndex * RecordWords, merged.Bounds, 0.0F, 0.0F, 0.0F, 0.0F, id, false)
    }
    return stagingWords
  }

  internal func ClearActiveBuild() {
    activeFrame = nil
    activePathCap = 0uL
    hasLastChain = false
  }

  private func PushTemp(ref count int32, value int32) {
    if count >= tempRecs.Length { tempRecs = GrowArray(tempRecs, tempRecs.Length, count + 1, MaxDepth * 2) }
    tempRecs[count++] = value
  }

  private func OriginBits(ext VkExtent2D, pt uint32) (uint32, uint32) -> switch pt {
    case 1u: (FloatBits(float32(ext.width)), FloatBits(0.0F))
    case 2u: (FloatBits(float32(ext.width)), FloatBits(float32(ext.height)))
    case 3u: (FloatBits(0.0F), FloatBits(float32(ext.height)))
    default: (FloatBits(0.0F), FloatBits(0.0F))
  }

  private func AppendChain(
    frame SceneFrame, rectIdx int32, pathChain int32,
    sx uint32, sy uint32, ox uint32, oy uint32, preTransform uint32 = 0u) uint32 {
    let idx = chainCount
    chains = GrowArray(chains, chainCount * ChainWords, (idx + 1) * ChainWords, 64 * ChainWords)
    chainHasPathBand = GrowArray(chainHasPathBand, chainCount, idx + 1, 64)
    let off = idx * ChainWords
    Array.Clear(chains, off, ChainWords)
    var zero = false
    var hasBand = false
    var depth = 0
    var pathDepth = 0
    var cur = pathChain
    var steps = 0
    while cur > 0 {
      vkRange(cur < frame.ClipChainCount && steps++ < frame.ClipChainCount, "clip chain parent")
      let rec = frame.ClipChains[cur]
      if (rec.Flags & uint32(SceneClipChainFlags.Zero)) != 0u || rec.MaskIndex < 0 { zero = true }
      else { PushTemp(ref pathDepth, rec.MaskIndex) }
      cur = rec.ParentIndex
    }
    var p = pathDepth - 1
    while !zero && p >= 0 && depth < MaxDepth {
      let mIdx = tempRecs[p--]
      if !frame.ClipMasks[mIdx].IsAnalytic { hasBand = true }
      chains[off + 1 + depth++] = uint32(maskRecs[mIdx])
    }
    if !zero && p >= 0 { zero = true }
    var rectDepth = 0
    cur = rectIdx
    steps = 0
    var aaCount = 0
    var singleAa = -1
    var aaMinX = Single.NegativeInfinity
    var aaMinY = Single.NegativeInfinity
    var aaMaxX = Single.PositiveInfinity
    var aaMaxY = Single.PositiveInfinity
    while cur >= 0 && !zero {
      vkRange(cur < frame.RectClipCount && steps++ < frame.RectClipCount, "rect clip parent")
      let rc = frame.RectClips[cur]
      if rc.Bounds.IsEmpty { zero = true }
      else {
        let t = ResolveTransform(frame, rc.TransformIndex)
        if t.B == 0.0F && t.C == 0.0F && t.A != 0.0F && t.D != 0.0F {
          ScreenAabb(rc.Bounds, t, 0.0F, out var x0, out var y0, out var x1, out var y1)
          aaMinX = MathF.Max(aaMinX, x0)
          aaMinY = MathF.Max(aaMinY, y0)
          aaMaxX = MathF.Min(aaMaxX, x1)
          aaMaxY = MathF.Min(aaMaxY, y1)
          if aaMaxX <= aaMinX || aaMaxY <= aaMinY { zero = true }
          else {
            aaCount++
            singleAa = cur
          }
        } else { PushTemp(ref rectDepth, EnsureRectRec(cur)) }
      }
      cur = rc.ParentIndex
    }
    if !zero {
      if aaCount > 0 {
        if depth >= MaxDepth { zero = true }
        else {
          var rIdx = -1
          if aaCount > 1 {
            rIdx = recordCount++
            mergedRects.Add(MergedRectRecord(rIdx, ConservativeBounds{
              X: aaMinX, Y: aaMinY, Width: aaMaxX - aaMinX, Height: aaMaxY - aaMinY,
            }))
          } else if singleAa >= 0 { rIdx = EnsureRectRec(singleAa) }
          chains[off + 1 + depth++] = uint32(rIdx)
        }
      }
      var r = rectDepth - 1
      while !zero && r >= 0 && depth < MaxDepth { chains[off + 1 + depth++] = uint32(tempRecs[r--]) }
      if r >= 0 { zero = true }
    }
    chains[off] = zero ? 0u : uint32(depth)
    chains[off + 11] = (zero ? VulkanShaderAbi.GooScissorChainFlagForceZero : 0u) | ((preTransform & 3u) << 2)
    chains[off + 12] = sx
    chains[off + 13] = sy
    chains[off + 14] = ox
    chains[off + 15] = oy
    chainHasPathBand[idx] = !zero && hasBand
    chainCount++
    chainMap.TryAdd(ScissorChainKey(rectIdx, pathChain, sx, sy, ox, oy, preTransform & 3u), uint32(idx))
    return uint32(idx)
  }

  private func EnsureRectRec(i int32) int32 {
    if rectRecs[i] < 0 { rectRecs[i] = recordCount++ }
    return rectRecs[i]
  }

  private func WriteClipMaskRecord(
    frame SceneFrame, maskIdx int32, off int32,
    stroke VulkanPathStrokeEncoder?, scaleX float32, scaleY float32) {
    let m = frame.ClipMasks[maskIdx]
    let t = ResolveTransform(frame, m.TransformIndex)
    if m.AnalyticBox || m.LinearMask {
      WriteAnalyticRecord(off, m.Bounds, m.RadiusTopLeft, m.RadiusTopRight,
        m.RadiusBottomRight, m.RadiusBottomLeft, t, m.LinearMask)
      return
    }
    if m.ScaleX == 0.0F || m.ScaleY == 0.0F || m.Bounds.IsEmpty {
      stagingWords[off + 20] = VulkanShaderAbi.GooScissorKindZero
      return
    }
    let aOff = uint64(m.AtlasWordOffset)
    let aCnt = uint64(m.AtlasWordCount)
    vkRange(m.Encoding != nil && aCnt != 0uL && aOff < activePathCap && aCnt <= activePathCap - aOff,
      "clip mask path atlas range")
    let pt = PrimitiveTransform{
      A: t.A * m.ScaleX, B: t.B * m.ScaleX, C: t.C * m.ScaleY, D: t.D * m.ScaleY,
      TX: t.A * m.TranslateX + t.C * m.TranslateY + t.TX,
      TY: t.B * m.TranslateX + t.D * m.TranslateY + t.TY,
    }
    let px = MathF.Max(MathF.Sqrt(pt.A * pt.A + pt.B * pt.B), PathMinPixelsPerUnit)
    let py = MathF.Max(MathF.Sqrt(pt.C * pt.C + pt.D * pt.D), PathMinPixelsPerUnit)
    let pad = if m.Stroke.Width > 0.0F {
      let ext = resolveShapeStrokeExtent(m.Stroke.Width, m.Stroke.Join, m.Stroke.MiterLimit, m.Stroke.Cap)
      ext * MathF.Max(scaleX, scaleY) + 2.0F
    } else { 2.0F }
    if !WriteInvRows(off + 4, pt, 0.0F, 0.0F, px, py)
      || !WriteScreenBounds(off, m.Bounds, m.PathBounds, t, 2.0F, pad) {
      stagingWords[off + 20] = VulkanShaderAbi.GooScissorKindZero
      return
    }
    let _ = WriteInvRows(off + 12, t, m.Bounds.X, m.Bounds.Y, m.Bounds.Width, m.Bounds.Height)
    stagingWords[off + 20] = VulkanShaderAbi.GooScissorKindPathBand
    stagingWords[off + 21] = m.AtlasWordOffset
    stagingWords[off + 22] = m.FillRule == 1u ? 1u : 0u
    stagingWords[off + 23] = m.Stroke.Width > 0.0F ? (stroke?.StyleOffset(maskIdx, true) ?? 0u) : 0u
  }

  private func WriteAnalyticRecord(
    off int32, b ConservativeBounds, p0 float32, p1 float32, p2 float32, p3 float32,
    t PrimitiveTransform, linear bool) {
    if b.IsEmpty || !WriteInvRows(off + 4, t, b.X, b.Y, b.Width, b.Height) {
      stagingWords[off + 20] = VulkanShaderAbi.GooScissorKindZero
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
    if !linear { ScreenAabb(b, t, 2.0F, out minX, out minY, out maxX, out maxY) }
    let aa = t.B == 0.0F && t.C == 0.0F && (linear ? (t.A > 0.0F && t.D > 0.0F) : (t.A != 0.0F && t.D != 0.0F))
    if aa {
      ScreenAabb(b, t, 0.0F, out var sMinX, out var sMinY, out var sMaxX, out var sMaxY)
      if linear {
        if p3 > 0.0F { minX = sMinX - 2.0F }
        if p0 > 0.0F { minY = sMinY - 2.0F }
        if p1 > 0.0F { maxX = sMaxX + 2.0F }
        if p2 > 0.0F { maxY = sMaxY + 2.0F }
        let c0 = p3 > 0.0F ? sMinX + p3 * t.A + 1.5F : -far
        let c1 = p0 > 0.0F ? sMinY + p0 * t.D + 1.5F : -far
        let c2 = p1 > 0.0F ? sMaxX - p1 * t.A - 1.5F : far
        let c3 = p2 > 0.0F ? sMaxY - p2 * t.D - 1.5F : far
        if c0 <= c2 && c1 <= c3 {
          inMinX = c0
          inMinY = c1
          inMaxX = c2
          inMaxY = c3
        }
      } else {
        let maxR = MathF.Max(0.0F, MathF.Max(MathF.Max(p0, p1), MathF.Max(p2, p3)))
        let inX = maxR * MathF.Abs(t.A) + 1.5F
        let inY = maxR * MathF.Abs(t.D) + 1.5F
        if sMinX + inX <= sMaxX - inX && sMinY + inY <= sMaxY - inY {
          inMinX = sMinX + inX
          inMinY = sMinY + inY
          inMaxX = sMaxX - inX
          inMaxY = sMaxY - inY
        }
      }
    }
    WriteFloat4(off, minX, minY, maxX, maxY)
    WriteFloat4(off + 12, p0, p1, p2, p3)
    WriteFloat4(off + 16, inMinX, inMinY, inMaxX, inMaxY)
    stagingWords[off + 20] = linear
      ? VulkanShaderAbi.GooScissorKindLinearMask : VulkanShaderAbi.GooScissorKindRoundedBox
  }

  private func WriteFloat4(off int32, x float32, y float32, z float32, w float32) {
    stagingWords[off] = FloatBits(x)
    stagingWords[off + 1] = FloatBits(y)
    stagingWords[off + 2] = FloatBits(z)
    stagingWords[off + 3] = FloatBits(w)
  }

  private func WriteInvRows(
    off int32, t PrimitiveTransform, ox float32, oy float32, e0 float32, e1 float32) bool {
    let det = t.A * t.D - t.B * t.C
    if MathF.Abs(det) <= 1e-7F { return false }
    let inv = 1.0F / det
    let i00 = t.D * inv
    let i01 = -t.C * inv
    let i10 = -t.B * inv
    let i11 = t.A * inv
    WriteFloat4(off, i00, i01, -(i00 * t.TX + i01 * t.TY) - ox, e0)
    WriteFloat4(off + 4, i10, i11, -(i10 * t.TX + i11 * t.TY) - oy, e1)
    return true
  }

  private func WriteScreenBounds(
    off int32, b ConservativeBounds, pb ConservativeBounds,
    t PrimitiveTransform, bInf float32, pInf float32) bool {
    ScreenAabb(b, t, bInf, out var x0, out var y0, out var x1, out var y1)
    if !pb.IsEmpty {
      ScreenAabb(pb, t, pInf, out var px0, out var py0, out var px1, out var py1)
      x0 = MathF.Max(x0, px0)
      y0 = MathF.Max(y0, py0)
      x1 = MathF.Min(x1, px1)
      y1 = MathF.Min(y1, py1)
      if x1 <= x0 || y1 <= y0 { return false }
    }
    WriteFloat4(off, x0, y0, x1, y1)
    return true
  }

  private func ScreenAabb(
    b ConservativeBounds, t PrimitiveTransform, inf float32,
    out minX float32, out minY float32, out maxX float32, out maxY float32) {
    let ax0 = t.A * b.X
    let ax1 = t.A * b.Right
    let cx0 = t.C * b.Y + t.TX
    let cx1 = t.C * b.Bottom + t.TX
    let bx0 = t.B * b.X
    let bx1 = t.B * b.Right
    let dy0 = t.D * b.Y + t.TY
    let dy1 = t.D * b.Bottom + t.TY
    minX = MathF.Min(MathF.Min(ax0 + cx0, ax1 + cx0), MathF.Min(ax1 + cx1, ax0 + cx1)) - inf
    minY = MathF.Min(MathF.Min(bx0 + dy0, bx1 + dy0), MathF.Min(bx1 + dy1, bx0 + dy1)) - inf
    maxX = MathF.Max(MathF.Max(ax0 + cx0, ax1 + cx0), MathF.Max(ax1 + cx1, ax0 + cx1)) + inf
    maxY = MathF.Max(MathF.Max(bx0 + dy0, bx1 + dy0), MathF.Max(bx1 + dy1, bx0 + dy1)) + inf
  }

  private func ResolveTransform(frame SceneFrame, index int32) PrimitiveTransform {
    var r = PrimitiveTransform{ A: 1.0F, D: 1.0F }
    var cur = index
    var steps = 0
    var sx = 0.0F
    var sy = 0.0F
    while cur >= 0 {
      vkCheck(cur < frame.TransformCount && steps++ < frame.TransformCount, "Invalid transform chain")
      let v = frame.Transforms[cur]
      if v.IsScrollPlacement {
        sx += v.TX
        sy += v.TY
      } else {
        r = PrimitiveTransform{
          A: v.A * r.A + v.C * r.B, B: v.B * r.A + v.D * r.B,
          C: v.A * r.C + v.C * r.D, D: v.B * r.C + v.D * r.D,
          TX: v.A * r.TX + v.C * r.TY + v.TX, TY: v.B * r.TX + v.D * r.TY + v.TY,
        }
      }
      cur = v.ParentIndex
    }
    r.TX -= sx
    r.TY -= sy
    return r
  }

  private func FloatBits(v float32) uint32 -> uint32(BitConverter.SingleToInt32Bits(v))
}

internal unsafe sealed class VulkanScissorTable : VulkanResidentFrameBase {
  private let allocator VulkanMemoryAllocator
  private var bound []ScissorBinding = [2]ScissorBinding
  private var lastBound ScissorBinding
  private var lastCompletedSerial uint64
  private var fallbackBuf VkBuffer = VkBuffer.Null
  private var fallbackAlloc VulkanMemoryAllocation?
  private let encoder VulkanScissorEncoder = VulkanScissorEncoder()
  private var activePathBuf VkBuffer = VkBuffer.Null
  private var activePathGen uint64
  private var lastStats VulkanScissorTableStats
  private var totals VulkanScissorTableTotals

  internal prop LastStats VulkanScissorTableStats { get -> lastStats }
  internal prop Totals VulkanScissorTableTotals { get -> totals }

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, nativeAllocator VulkanMemoryAllocator,
    nativeDescriptorSetLayout VkDescriptorSetLayout, nativeMaxStorageBufferRange VkDeviceSize,
    nativeSlotCount int32, nativeObjectAccounting VulkanObjectAccounting?, memoryOwnerId uint64 = 0uL)
    : base(nativeDevice, nativeDispatch, nativeAllocator, nativeMaxStorageBufferRange,
      nativeSlotCount, nativeObjectAccounting, 4096uL, memoryOwnerId,
      "VulkanScissorTable", "scissor table", 256uL, nativeSlotCount) {
    vkArg(nativeDescriptorSetLayout != VkDescriptorSetLayout.Null, "Scissor descriptor set layout is null")
    allocator = nativeAllocator
    try {
      let c = VulkanBufferFactory.CreateMapped(
        nativeDevice, nativeDispatch, nativeAllocator, nativeObjectAccounting, 16uL,
        uint32(VkConstants.VK_BUFFER_USAGE_STORAGE_BUFFER_BIT),
        VulkanMemoryPolicy.HostVisibleCoherentCached, ownerId: memoryOwnerId)
      fallbackBuf = c.Buffer
      fallbackAlloc = c.Allocation
      Span[uint32](c.Allocation.mapped, 4).Clear()
      let _ = allocator.FlushBeforeSubmit(c.Allocation, 0uL, 16uL)
      descriptors.InitStoragePool(nativeDescriptorSetLayout, descriptorsPerSet: 2)
    } catch (_ Exception) {
      Dispose()
      rethrow
    }
  }

  internal func InvalidateRetention() -> history.Reset()

  internal override func Collect(completedSubmissionSerial uint64) {
    if disposed { return }
    lastCompletedSerial = Math.Max(lastCompletedSerial, completedSubmissionSerial)
    buffer.Collect(lastCompletedSerial)
  }

  internal func BeginBuild(
    frame SceneFrame, pathBuffer VkBuffer, pathWordCapacity uint64,
    slotIndex int32, completedSubmissionSerial uint64) ->
    BeginBuild(frame, pathBuffer, 0uL, pathWordCapacity, slotIndex, completedSubmissionSerial)

  internal func BeginBuild(
    frame SceneFrame, pathBuffer VkBuffer, pathBufferGeneration uint64,
    pathWordCapacity uint64, slotIndex int32, completedSubmissionSerial uint64) ->
    BeginBuild(frame, pathBuffer, pathBufferGeneration, pathWordCapacity, slotIndex,
      completedSubmissionSerial, VkExtent2D{}, 0u)

  internal func BeginBuild(
    frame SceneFrame, pathBuffer VkBuffer, pathBufferGeneration uint64,
    pathWordCapacity uint64, slotIndex int32, completedSubmissionSerial uint64,
    rootExtent VkExtent2D, preTransform uint32) {
    CheckSlot(slotIndex)
    Collect(completedSubmissionSerial)
    buffer.EnsureSlotIdle(slotIndex, completedSubmissionSerial, "scissor table")
    encoder.BeginBuild(frame, pathWordCapacity, rootExtent, preTransform)
    activePathBuf = pathBuffer
    activePathGen = pathBufferGeneration
    activeSlot = slotIndex
  }

  internal func ChainHasPathBand(chainId uint32) bool -> encoder.ChainHasPathBand(chainId)
  internal func MaskRecordIndex(maskIndex int32) uint32 -> encoder.MaskRecordIndex(maskIndex)

  internal func ResolveChainId(
    rectClipIndex int32, pathClipChainId int32, layerOriginX float32, layerOriginY float32,
    logicalExtent VkExtent2D, physicalExtent VkExtent2D, preTransform uint32 = 0u) uint32 ->
    encoder.ResolveChainId(
      rectClipIndex, pathClipChainId, layerOriginX, layerOriginY, logicalExtent, physicalExtent, preTransform)

  internal func ResolveTextClipChains(frame SceneFrame, layerPool VulkanOffscreenLayerPool?) ([]int32)? ->
    encoder.ResolveTextClipChains(frame, layerPool)

  internal func FinishPrepare(
    strokeData VulkanPathStrokeFrameData?, textScaleX float32, textScaleY float32) VulkanScissorTableStats {
    EnsureOpen()
    guard let frame = encoder.ActiveFrame else { throw InvalidOperationException("Scissor build not started") }
    vkCheck(activeSlot >= 0, "Scissor table slot is invalid")
    let words = encoder.FinishBuild(strokeData, textScaleX, textScaleY, out var totalWords)
    let pathBuf = activePathBuf != VkBuffer.Null ? activePathBuf : fallbackBuf
    let pathGen = activePathBuf != VkBuffer.Null ? activePathGen : 0uL
    let byteCount = VkDeviceSize(totalWords) * 4uL
    vkCheck(byteCount <= maxRange, "Scissor table exceeds maxStorageBufferRange")
    let grew = buffer.BeginPrepare(
      activeSlot, byteCount, lastCompletedSerial, VkDeviceSize(history.WordCount) * 4uL)
    let staged = history.Stage(buffer, activeSlot, words, totalWords)
    buffer.FlushOrThrow(activeSlot, "scissor table")
    let slotGen = buffer.GenerationForSlot(activeSlot)
    let cur = ScissorBinding(slotGen, pathBuf, pathGen)
    let retained = !grew && staged == 0uL && lastBound.Equals(ScissorBinding(buffer.Generation, pathBuf, pathGen))
    if retained {
      totals.SkippedBytes += byteCount
      totals.RetainedReuse += 1uL
    } else {
      totals.WrittenBytes += staged
      totals.SkippedBytes += byteCount - staged
      totals.MappedWrites += 1uL
      totals.Flushes += 1uL
    }
    if !bound[activeSlot].Equals(cur) {
      descriptors.WriteStorage(activeSlot, 0u, buffer.BufferForSlot(activeSlot))
      descriptors.WriteStorage(activeSlot, 1u, pathBuf)
      bound[activeSlot] = cur
    }
    lastBound = ScissorBinding(buffer.Generation, pathBuf, pathGen)
    lastStats = VulkanScissorTableStats{
      SlotIndex: activeSlot, DrawCount: frame.DrawRefCount, MaskCount: frame.ClipMaskCount,
      ClipChainCount: encoder.ChainCount, RecordCount: encoder.RecordCount, ByteCount: byteCount,
      Capacity: buffer.Capacity, BufferGeneration: buffer.Generation,
      LastUseSerial: buffer.SlotLifecycle(activeSlot).LastUseSerial,
      RetentionEligible: true, Retained: retained, RetentionValid: history.Generation == buffer.Generation,
    }
    return lastStats
  }

  internal func Record(commandBuffer VkCommandBuffer) ->
    RecordCore(commandBuffer, VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT)
  internal func Bind(commandBuffer VkCommandBuffer, layout VkPipelineLayout, setIndex uint32) ->
    BindCore(commandBuffer, layout, setIndex)

  protected override func OnAfterSubmit(serial uint64) {
    lastStats.LastUseSerial = serial
    OnClearActive()
  }

  protected override func OnClearActive() {
    activeSlot = -1
    activePathBuf = VkBuffer.Null
    activePathGen = 0uL
    encoder.ClearActiveBuild()
  }

  protected override func OnDeviceLoss() {
    Array.Clear(bound)
    lastBound = ScissorBinding{}
  }

  protected override func OnDisposeResources() ->
    VulkanBufferFactory.Destroy(
      descriptors.Device, descriptors.Dispatch, allocator, descriptors.ObjectAccounting,
      ref fallbackBuf, ref fallbackAlloc, descriptors.ObjectAccounting != nil)
}
