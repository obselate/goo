package Goo

import System
import System.Collections.Generic
import System.Numerics

private func boundsHitsDmg(b ConservativeBounds, d VulkanDamageRegion) bool ->
  !b.IsEmpty && b.Right > float32(d.X) && b.X < float32(d.Right)
    && b.Bottom > float32(d.Y) && b.Y < float32(d.Bottom)

private func boundsOverlap(a ConservativeBounds, b ConservativeBounds) bool ->
  !a.IsEmpty && !b.IsEmpty && a.Right > b.X && a.X < b.Right && a.Bottom > b.Y && a.Y < b.Bottom

private func unionBounds(a ConservativeBounds, b ConservativeBounds) ConservativeBounds {
  if a.IsEmpty { return b }
  if b.IsEmpty { return a }
  let (x, y) = (MathF.Min(a.X, b.X), MathF.Min(a.Y, b.Y))
  return ConservativeBounds{ X: x, Y: y, Width: MathF.Max(a.Right, b.Right) - x, Height: MathF.Max(a.Bottom, b.Bottom) - y }
}

private func unionClip(a PrimitiveClip, b PrimitiveClip) PrimitiveClip -> PrimitiveClip{
  Left: Math.Min(a.Left, b.Left), Top: Math.Min(a.Top, b.Top),
  Right: Math.Max(a.Right, b.Right), Bottom: Math.Max(a.Bottom, b.Bottom),
}

private func addDirtyRect(rects List[ConservativeBounds], b ConservativeBounds) {
  if b.IsEmpty { return }
  let n = rects.Count
  if n > 0 {
    let last = rects[n - 1]
    if last.X == b.X && last.Y == b.Y && last.Width == b.Width && last.Height == b.Height { return }
    if n >= 64 {
      rects[n - 1] = unionBounds(last, b)
      return
    }
  }
  rects.Add(b)
}

private func anyOverlap(rects List[ConservativeBounds], b ConservativeBounds) bool {
  if b.IsEmpty { return false }
  for r in rects { if boundsOverlap(r, b) { return true } }
  return false
}

private func maxRadius4(a float32, b float32, c float32, d float32) float32 ->
  MathF.Max(MathF.Max(a, b), MathF.Max(c, d))

private func clampPx(v float32) int32 ->
  int32(Math.Clamp(v, -float32(Int32.MaxValue / 2), float32(Int32.MaxValue / 2)))

private func paddedBounds(l float32, t float32, r float32, b float32) PrimitiveClip -> PrimitiveClip{
  Left: clampPx(MathF.Floor(l - 2.0F)), Top: clampPx(MathF.Floor(t - 2.0F)),
  Right: clampPx(MathF.Ceiling(r + 2.0F)), Bottom: clampPx(MathF.Ceiling(b + 2.0F)),
}

private func chunkTouches(b ConservativeBounds, c PrimitiveClip) bool -> !b.IsEmpty
  && b.Right > float32(c.Left) && b.X < float32(c.Right)
  && b.Bottom > float32(c.Top) && b.Y < float32(c.Bottom)

private func isEmptyClip(v PrimitiveClip) bool -> v.Right <= v.Left || v.Bottom <= v.Top
private func clipsOverlap(a PrimitiveClip, b PrimitiveClip) bool ->
  a.Left < b.Right && a.Right > b.Left && a.Top < b.Bottom && a.Bottom > b.Top
private func sameClip(a PrimitiveClip, b PrimitiveClip) bool ->
  a.Left == b.Left && a.Top == b.Top && a.Right == b.Right && a.Bottom == b.Bottom
private func clipArea(v PrimitiveClip) int64 ->
  isEmptyClip(v) ? 0L : int64(v.Right - v.Left) * int64(v.Bottom - v.Top)

private func mixHash(h uint64, v uint64) uint64 -> (h ^ v) * 1099511628211uL
private func mixHashF(h uint64, v float32) uint64 ->
  mixHash(h, uint64(uint32(BitConverter.SingleToInt32Bits(v == 0.0F ? 0.0F : v))))

private func maxMipLevel(sx float32, sy float32, avail uint32) uint32 {
  var (lvl, vx, vy, sc) = (0u, 0.0F, 0.0F, 1.0F)
  let maxL = avail > 0u ? avail - 1u : 0u
  while lvl < maxL {
    let rx = MathF.Sqrt(MathF.Max(0.0F, sx * sx - vx)) / sc
    let ry = MathF.Sqrt(MathF.Max(0.0F, sy * sy - vy)) / sc
    if MathF.Max(rx, ry) <= 1.45F { break }
    let step = 0.75F * sc * sc
    let (nx, ny) = (vx + step, vy + step)
    if nx > sx * sx && ny > sy * sy { break }
    vx = MathF.Min(nx, sx * sx)
    vy = MathF.Min(ny, sy * sy)
    lvl++
    sc *= 2.0F
  }
  return lvl
}

private func transformRect(t PrimitiveTransform, l float32, tp float32, r float32, bt float32) PrimitiveClip {
  let (x0, y0) = (t.A * l + t.C * tp + t.TX, t.B * l + t.D * tp + t.TY)
  let (x1, y1) = (t.A * r + t.C * tp + t.TX, t.B * r + t.D * tp + t.TY)
  let (x2, y2) = (t.A * l + t.C * bt + t.TX, t.B * l + t.D * bt + t.TY)
  let (x3, y3) = (t.A * r + t.C * bt + t.TX, t.B * r + t.D * bt + t.TY)
  return paddedBounds(MathF.Min(MathF.Min(x0, x1), MathF.Min(x2, x3)),
    MathF.Min(MathF.Min(y0, y1), MathF.Min(y2, y3)),
    MathF.Max(MathF.Max(x0, x1), MathF.Max(x2, x3)),
    MathF.Max(MathF.Max(y0, y1), MathF.Max(y2, y3)))
}

internal unsafe partial class VulkanPrimitiveRenderer {
  private const SharedWastePad int64 = 4096L
  private const OccNone int32 = -1
  private const OccCovered int32 = -2
  private const OccMinPixels int64 = 16384L
  private const ShadowHollowMinPixels int64 = 8192L
  private const StageOrdered uint8 = 0u
  private const StageDirect uint8 = 1u
  private const StageAuxStop uint8 = 2u
  private const StageMultiStop uint8 = 3u
  private const DigestBasis uint64 = 14695981039346656037uL

  private var blurEffect Shader?
  private var reuseBackdrops bool
  private var occPlan []int32 = [1]int32
  private var occTrim []PrimitiveClip = [1]PrimitiveClip
  private var occSegs []int32 = [1]int32
  private var occRectClips []int32 = [1]int32
  private var occClipStack []int32 = [1]int32
  private var rectClips []RectClipCacheEntry = [1]RectClipCacheEntry
  private var rectStamp int32
  private var occs []OccluderEntry = [8]OccluderEntry
  private var occCount int32
  private var maxOccDraw int32 = -1
  private var plannedOccCount int32
  private var skippedOccCount int32
  private let occBands []PrimitiveClip = [16]PrimitiveClip
  private var drawRanges []DrawRangeEntry = [1]DrawRangeEntry
  private var directSlots []uint32 = [16]uint32
  private var directSlotCount int32
  private var curDirectCursor int32
  private var stageRecs []VulkanPrimitiveGpuRecord = [64]VulkanPrimitiveGpuRecord
  private var stageKinds []uint8 = [64]uint8
  private var stageCount int32
  private var chunkStart []int32 = [64]int32
  private var chunkEnd []int32 = [64]int32
  private var chunkEmitFast bool
  private let chunkOwners Dictionary[uint64, int32] = Dictionary[uint64, int32](16)

  internal prop LastOccluderCountForTest int32 { get -> occCount }
  internal prop LastSkippedOcclusionDrawCountForTest int32 { get -> skippedOccCount }

  internal func CanRedrawBackdrops(frame SceneFrame, dmg VulkanDamageRegion) bool ->
    CanRedrawBackdrops(frame, dmg, VkExtent2D{})

  internal func CanRedrawBackdrops(frame SceneFrame, dmg VulkanDamageRegion, ext VkExtent2D) bool {
    for i in 0 ... frame.LayerCount {
      let l = frame.Layer(i)
      if l.BackdropVersion == 0uL || !LayerIntersectsDamage(frame, i, dmg) { continue }
      if float32(dmg.X) <= l.OriginX && float32(dmg.Y) <= l.OriginY
        && float32(dmg.Right) >= l.OriginX + float32(l.ExtentWidth)
        && float32(dmg.Bottom) >= l.OriginY + float32(l.ExtentHeight) { continue }
      if layerPool?.FindBackdrop(l) == nil || layerPool?.FindBackdrop(l, true) == nil { return false }
    }
    for i in 0 ... frame.BackdropBlurCount {
      let b = frame.BackdropBlurs[i]
      if !boundsHitsDmg(b.Bounds, dmg) { continue }
      var (l, t) = (b.OriginX, b.OriginY)
      var (r, bt) = (b.OriginX + float32(b.ExtentWidth), b.OriginY + float32(b.ExtentHeight))
      if ext.width > 0u && ext.height > 0u {
        l = MathF.Max(l, 0.0F)
        t = MathF.Max(t, 0.0F)
        r = MathF.Min(r, float32(ext.width))
        bt = MathF.Min(bt, float32(ext.height))
      }
      if float32(dmg.X) <= l && float32(dmg.Y) <= t && float32(dmg.Right) >= r
        && float32(dmg.Bottom) >= bt { continue }
      if layerPool?.FindRetainedBackdropPyramid(b) == nil { return false }
    }
    return true
  }

  private func BackdropBlurRadius(rec LayerRecord, frame SceneFrame) float32 ->
    rec.EffectIndex >= 0 ? frame.ShaderEffects[rec.EffectIndex].BackdropBlur : 0.0F

  private func ClampBlurCapture(b BackdropBlurRecord) PrimitiveClip {
    let (w, h) = (int32(view.Extent.width), int32(view.Extent.height))
    let l = Math.Clamp(int32(MathF.Floor(b.OriginX - view.OriginX)), 0, w)
    let t = Math.Clamp(int32(MathF.Floor(b.OriginY - view.OriginY)), 0, h)
    let r = Math.Clamp(int32(MathF.Ceiling(b.OriginX + float32(b.ExtentWidth) - view.OriginX)), l, w)
    let bt = Math.Clamp(int32(MathF.Ceiling(b.OriginY + float32(b.ExtentHeight) - view.OriginY)), t, h)
    if r > l && bt > t { return PrimitiveClip{ Left: l, Top: t, Right: r, Bottom: bt } }
    let fl = Math.Clamp(int32(MathF.Floor(b.Bounds.X - view.OriginX)), 0, w - 1)
    let ft = Math.Clamp(int32(MathF.Floor(b.Bounds.Y - view.OriginY)), 0, h - 1)
    return PrimitiveClip{ Left: fl, Top: ft, Right: Math.Min(w, fl + 1), Bottom: Math.Min(h, ft + 1) }
  }

  private func CollectBlurGroup(
    frame SceneFrame, startIdx int32, first BackdropBlurRecord, out clip PrimitiveClip) {
    clip = ClampBlurCapture(first)
    capBlurs.Clear()
    capBlurs.Add(first)
    if (layerPool?.LayerResolutionShift ?? 0) > 0 { return }
    var sumArea = clipArea(clip)
    dirtyRects.Clear()
    var depth = 0
    var chunkIdx = activeChunkIdx
    for i in (startIdx + 1) ... frame.DrawRefCount {
      chunkIdx = ChunkOfDraw(frame, i, chunkIdx)
      let r = frame.DrawRefs[i]
      if r.Kind == SceneDrawKind.LayerBegin {
        if depth == 0 && (!activePartial || LayerIntersectsDamage(frame, r.Index, activeDmg)) {
          addDirtyRect(dirtyRects, frame.Layer(r.Index).Bounds)
        }
        depth++
        continue
      }
      if r.Kind == SceneDrawKind.LayerEnd {
        if depth == 0 { break }
        depth--
        continue
      }
      if depth > 0 || (activePartial && chunkIdx < frame.ChunkCount
        && !boundsHitsDmg(frame.Chunks[chunkIdx].Bounds, activeDmg)) { continue }
      if r.Kind == SceneDrawKind.BackdropBlur {
        let cand = frame.BackdropBlurs[r.Index]
        if anyOverlap(dirtyRects, cand.Bounds) { break }
        var hit = false
        for prev in capBlurs {
          if boundsOverlap(prev.Bounds, cand.Bounds) {
            hit = true
            break
          }
        }
        if hit { break }
        let cc = ClampBlurCapture(cand)
        let ca = clipArea(cc)
        let u = unionClip(clip, cc)
        if clipArea(u) > (sumArea + ca) * 2L + SharedWastePad { break }
        clip = u
        sumArea += ca
        capBlurs.Add(cand)
      } else if r.Kind != SceneDrawKind.Transform && r.Kind != SceneDrawKind.RectClipBegin && r.Kind != SceneDrawKind.RectClipEnd {
        if r.Kind == SceneDrawKind.GeneratorEffect {
          if !activePartial || LayerIntersectsDamage(frame, r.Index, activeDmg) {
            addDirtyRect(dirtyRects, frame.Layer(r.Index).Bounds)
          }
        } else if chunkIdx < frame.ChunkCount { addDirtyRect(dirtyRects, frame.Chunks[chunkIdx].Bounds) }
      }
    }
  }

  private func BuildMipChain(
    cmd VkCommandBuffer, pyr VulkanBackdropMipPyramid, dw uint32, dh uint32, activeMips uint32) {
    if activeMips > 1u {
      let layout = primState.BackdropMipPipelineLayout
      vk.vkCmdBindPipeline(cmd, VkConstants.VK_PIPELINE_BIND_POINT_COMPUTE, primState.BackdropMipPipeline)
      let sets *VkDescriptorSet = stackalloc[2]VkDescriptorSet
      var m = 0u
      while m + 1u < activeMips {
        let (se, de, sh) = (pyr.MipExtent(m), pyr.MipExtent(m + 1u), int32(m))
        let svw = Math.Min(se.width, Math.Max(1u, (dw + (1u << sh) - 1u) >> sh))
        let svh = Math.Min(se.height, Math.Max(1u, (dh + (1u << sh) - 1u) >> sh))
        let dsh = sh + 1
        let ddw = Math.Min(de.width, Math.Max(1u, (dw + (1u << dsh) - 1u) >> dsh) + 2u)
        let ddh = Math.Min(de.height, Math.Max(1u, (dh + (1u << dsh) - 1u) >> dsh) + 2u)
        pyr.TransitionMip(cmd, m + 1u, VkConstants.VK_IMAGE_LAYOUT_GENERAL,
          VkConstants.VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VkConstants.VK_ACCESS_2_SHADER_STORAGE_WRITE_BIT)
        sets[0] = pyr.ComputeSourceSet(sh)
        sets[1] = pyr.ComputeDestSet(sh)
        vk.vkCmdBindDescriptorSets(cmd, VkConstants.VK_PIPELINE_BIND_POINT_COMPUTE, layout, 0u, 2u, sets, 0u, nil)
        var push = BackdropMipPushConstants{
          dstSize_x: de.width, dstSize_y: de.height,
          invSrcSize_x: 1.0F / float32(se.width), invSrcSize_y: 1.0F / float32(se.height),
          srcMaxUv_x: (float32(svw) - 0.5F) / float32(se.width),
          srcMaxUv_y: (float32(svh) - 0.5F) / float32(se.height),
        }
        vk.vkCmdPushConstants(cmd, layout, uint32(VkConstants.VK_SHADER_STAGE_COMPUTE_BIT), 0u, 24u, *void(&push))
        vk.vkCmdDispatch(cmd, (ddw + 7u) / 8u, (ddh + 7u) / 8u, 1u)
        pyr.TransitionMip(cmd, m + 1u, VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
          VkConstants.VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT | VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT,
          VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT)
        m++
      }
    }
    if activeMips < pyr.MipLevels {
      pyr.TransitionMipRange(cmd, activeMips, pyr.MipLevels - activeMips,
        VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
        VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT, VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT)
    }
  }

  private func ResolveBackdropPyramid(
    cmd VkCommandBuffer, blur BackdropBlurRecord, frame SceneFrame) VulkanBackdropMipPyramid {
    guard let pool = layerPool else { throw InvalidOperationException("Layer pool unavailable") }
    if activePartial && reuseBackdrops && pool.LayerResolutionShift == 0
      && !anyOverlap(pyramidDirty, blur.Bounds) {
      if let ret = pool.FindRetainedBackdropPyramid(blur, acquire: true) {
        if activePyramid != nil && !Object.ReferenceEquals(activePyramid, ret) {
          pool.ReleasePyramidForReuse(activePyramid)
        }
        activePyramid = ret
        pyramidDirty.Clear()
        return ret
      }
    }
    let (sx, sy) = PhysScale()
    if let cur = activePyramid {
      if !anyOverlap(pyramidDirty, blur.Bounds) {
        let cc = ClampBlurCapture(blur)
        if float32(cc.Left) * sx >= cur.GrabOriginX - 0.5F
          && float32(cc.Top) * sy >= cur.GrabOriginY - 0.5F
          && float32(cc.Right) * sx <= cur.GrabOriginX + float32(cur.GrabLogicalWidth) + 0.5F
          && float32(cc.Bottom) * sy <= cur.GrabOriginY + float32(cur.GrabLogicalHeight) + 0.5F {
          return cur
        }
      }
      pool.ReleasePyramidForReuse(cur)
      activePyramid = nil
      boundPyramid = nil
    }
    CollectBlurGroup(frame, activeDrawIdx, blur, out var grab)
    let x0 = Math.Clamp(int32(MathF.Floor(float32(grab.Left) * sx)), 0, int32(view.PhysExtent.width) - 1)
    let y0 = Math.Clamp(int32(MathF.Floor(float32(grab.Top) * sy)), 0, int32(view.PhysExtent.height) - 1)
    let x1 = Math.Clamp(int32(MathF.Ceiling(float32(grab.Right) * sx)), x0 + 1, int32(view.PhysExtent.width))
    let y1 = Math.Clamp(int32(MathF.Ceiling(float32(grab.Bottom) * sy)), y0 + 1, int32(view.PhysExtent.height))
    let pt = ActivePreTransform()
    let physGrab = VulkanPreTransform.TransformRect(VkRect2D{
      offset: VkOffset2D{ x: x0, y: y0 },
      extent: VkExtent2D{ width: uint32(x1 - x0), height: uint32(y1 - y0) },
    }, view.PhysExtent, pt)
    let (sw, sh, div) = (physGrab.extent.width, physGrab.extent.height, 1u << pool.LayerResolutionShift)
    let (dw, dh) = (Math.Max(1u, (sw + div - 1u) / div), Math.Max(1u, (sh + div - 1u) / div))
    guard let pyr = pool.AcquirePyramid(dw, dh, doneSerial) else {
      throw InvalidOperationException("Backdrop mip pyramid acquisition failed")
    }
    pyr.GrabOriginX = float32(physGrab.offset.x)
    pyr.GrabOriginY = float32(physGrab.offset.y)
    pyr.GrabLogicalWidth = sw
    pyr.GrabLogicalHeight = sh
    pyr.ContentExtent = VkExtent2D{ width: dw, height: dh }
    var maxLvl = 0u
    for item in capBlurs {
      let l = maxMipLevel(item.Sigma * scaleX / float32(div),
        item.Sigma * scaleY / float32(div), pyr.MipLevels)
      if l > maxLvl { maxLvl = l }
    }
    let mips = Math.Min(pyr.MipLevels, maxLvl + 1u)
    pyr.ActiveMipLevels = mips
    SuspendActivePass(cmd)
    let ts = BeginTs(VulkanDiagnosticTimestampStage.Effects, VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT)
    pool.RecordLayerPass(uint64(sw), uint64(sh))
    let srcImg = curTarget?.Image ?? rootImg
    if let p = curTarget { p.TransitionToTransferSource(cmd) } else { TransitionRoot(cmd, true) }
    pyr.TransitionMip(cmd, 0u, VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
      VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT, VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT)
    let sub = colorSubLayers()
    var blit = VkImageBlit{
      srcSubresource: sub, dstSubresource: sub,
      srcOffset0: VkOffset3D{ x: physGrab.offset.x, y: physGrab.offset.y },
      srcOffset1: VkOffset3D{ x: physGrab.offset.x + int32(sw), y: physGrab.offset.y + int32(sh), z: 1 },
      dstOffset1: VkOffset3D{ x: int32(dw), y: int32(dh), z: 1 },
    }
    vk.vkCmdBlitImage(cmd, srcImg, VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
      pyr.Image, VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1u, &blit, VkConstants.VK_FILTER_LINEAR)
    pyr.TransitionMip(cmd, 0u, VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
      VkConstants.VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT | VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT,
      VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT)
    BuildMipChain(cmd, pyr, dw, dh, mips)
    EndTs(ts, mips > 1u ? VkConstants.VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT : VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT)
    ResumeActiveTarget(cmd, frame, transitionParent: true)
    activePipe = VkPipeline.Null
    EnsureDescriptorLayout(VkPipelineLayout.Null)
    ClearStageDescriptors()
    strokeBound = false
    boundPyramid = nil
    activePyramid = pyr
    pyramidDirty.Clear()
    if curTarget == nil && pool.LayerResolutionShift == 0 && (!activePartial
      || (activeDmgClip.Left <= grab.Left && activeDmgClip.Top <= grab.Top
        && activeDmgClip.Right >= grab.Right && activeDmgClip.Bottom >= grab.Bottom)) {
      for item in capBlurs { pyr.RecordRetainedBlur(item) }
    }
    return pyr
  }

  private func EmitBackdropBlurDraw(cmd VkCommandBuffer, v BackdropBlurRecord, frame SceneFrame) {
    vkBounds(v.Bounds)
    vkOpacity(v.Opacity)
    if v.Bounds.IsEmpty { return }
    if prepass {
      let div = float32(1 << (layerPool?.LayerResolutionShift ?? 0))
      let (sx, sy) = (v.Sigma * scaleX / div, v.Sigma * scaleY / div)
      let pt = ActivePreTransform()
      let (rx, ry) = VulkanPreTransform.IsQuarterTurn(pt) ? (sy, sx) : (sx, sy)
      let (psx, psy) = PhysScale()
      var prim = VulkanPrimitiveGpuRecord{
        radii_x: v.Opacity, radii_y: rx, radii_z: ry,
        radii_w: float32(maxMipLevel(rx, ry, VulkanBackdropMipPyramid.MaxMipLevels)),
        stopPositions_x: psx, stopPositions_y: psy,
        stopPositions_z: v.Bounds.X - view.OriginX, stopPositions_w: v.Bounds.Y - view.OriginY,
        packedColorsExtra_x: pt != 0u ? 1u : 0u,
      }
      FillTransform(ref prim, v.Bounds, PrimitiveTransform{ A: 1.0F, D: 1.0F })
      WritePrepassRecord(ref prim, StageDirect)
      return
    }
    if HasPendingDraws() { FlushPendingDraws(cmd) }
    let pyr = ResolveBackdropPyramid(cmd, v, frame)
    let layout = Layout(VulkanPipelineLayoutId.BackdropBlur)
    if !Object.ReferenceEquals(boundPyramid, pyr) || boundLayout != layout {
      FlushPendingDraws(cmd)
      EnsureDescriptorLayout(layout)
      BindDesc(cmd, layout, 0u, pyr.FragmentDescriptorSet)
      let (pw, ph) = (float32(pyr.Extent.width), float32(pyr.Extent.height))
      let (cw, ch) = (float32(pyr.ContentExtent.width), float32(pyr.ContentExtent.height))
      var push = BackdropBlurPushConstants{
        grabRect_x: pyr.GrabOriginX, grabRect_y: pyr.GrabOriginY,
        grabRect_z: cw / (pw * float32(pyr.GrabLogicalWidth)),
        grabRect_w: ch / (ph * float32(pyr.GrabLogicalHeight)),
        pyramidScale_x: cw / pw, pyramidScale_y: ch / ph,
        pyramidScale_z: 1.0F / pw, pyramidScale_w: 1.0F / ph,
      }
      vk.vkCmdPushConstants(cmd, layout, uint32(VkConstants.VK_SHADER_STAGE_FRAGMENT_BIT), 0u, 32u, *void(&push))
      boundPyramid = pyr
    }
    let hasPath = drawClipChain > 0 && scissorTable.ChainHasPathBand(uint32(drawClipChain))
    QueueDirectDraw(cmd, Pipe(hasPath ? VulkanBuiltInPipeline.BackdropBlur : VulkanBuiltInPipeline.BackdropBlurFast), layout, 1u)
  }

  private func AdvanceBlurPass(
    cmd VkCommandBuffer, pool VulkanOffscreenLayerPool, ext VkExtent2D,
    ref src VulkanOffscreenLayerTarget?, cap VulkanOffscreenLayerTarget?,
    blur Shader, param Vector4, uvMap Vector4, dst VulkanOffscreenLayerTarget? = nil) bool {
    let target = RenderBlurPass(cmd, ext, src, blur, param, uvMap, dst)
    if !prepass && target == nil { return false }
    if let prev = src && prev != cap { pool.ReleaseForReuse(prev) }
    src = target
    return true
  }

  private func BlurBackdrop(
    cmd VkCommandBuffer, rec LayerRecord, frame SceneFrame, cap VulkanOffscreenLayerTarget?,
    keepCap bool = false, dst VulkanOffscreenLayerTarget? = nil) VulkanOffscreenLayerTarget? {
    let rad = BackdropBlurRadius(rec, frame)
    if rad <= 0.0F || (layerPool?.LayerResolutionShift ?? 0) > 0 { return cap }
    let blur = blurEffect ?? Shader(ShaderProgram.LoadBuiltIn("filtered_backdrop"))
    blurEffect = blur
    let sig = Vector2(rad * scaleX, rad * scaleY)
    let (px, py) = (MathF.Ceiling(sig.X * 3.0F), MathF.Ceiling(sig.Y * 3.0F))
    let (pw, ph) = (rec.ExtentWidth + uint32(px) * 2u, rec.ExtentHeight + uint32(py) * 2u)
    var ext = VkExtent2D{ width: pw, height: ph }
    let id = Vector4(0.0F, 0.0F, 1.0F, 1.0F)
    var uvMap = Vector4(-px / float32(rec.ExtentWidth), -py / float32(rec.ExtentHeight),
      float32(pw) / float32(rec.ExtentWidth), float32(ph) / float32(rec.ExtentHeight))
    let (savedExt, savedPhys) = (view.Extent, view.PhysExtent)
    guard let pool = layerPool else { throw InvalidOperationException("Layer pool unavailable") }
    var src = cap
    let ts = BeginTs(VulkanDiagnosticTimestampStage.Effects, VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
    try {
      var (sc, vr) = (Vector2.One, Vector2.Zero)
      while ext.width > 1u || ext.height > 1u {
        let (nw, nh) = ((ext.width + 1u) / 2u, (ext.height + 1u) / 2u)
        let nsc = Vector2(float32(pw) / float32(nw), float32(ph) / float32(nh))
        let nvr = vr + 1.25F * sc * sc
        let interp = (nsc * nsc + Vector2(0.5F)) / 6.0F
        let dx = ext.width > 1u && nvr.X + interp.X <= 0.81F * sig.X * sig.X
        let dy = ext.height > 1u && nvr.Y + interp.Y <= 0.81F * sig.Y * sig.Y
        if !dx && !dy { break }
        if dx {
          ext.width = nw
          sc.X = nsc.X
          vr.X = nvr.X
        }
        if dy {
          ext.height = nh
          sc.Y = nsc.Y
          vr.Y = nvr.Y
        }
        if !AdvanceBlurPass(cmd, pool, ext, ref src, cap, blur,
          Vector4(dx ? 1.0F : 0.0F, dy ? 1.0F : 0.0F, 2.0F, 0.0F), uvMap) { return cap }
        uvMap = id
      }
      for axis in 0 ... 2 {
        let h = axis == 0
        let (req, dim, asc, avr) = h ? (sig.X, ext.width, sc.X, vr.X) : (sig.Y, ext.height, sc.Y, vr.Y)
        let iv = asc > 1.0F ? (asc * asc + 0.5F) / 6.0F : 0.0F
        let res = dim == 1u ? 0.0F : MathF.Sqrt(MathF.Max(0.0F, req * req - avr - iv)) / asc
        if !AdvanceBlurPass(cmd, pool, ext, ref src, cap, blur,
          Vector4(res, res, float32(axis), 0.0F), uvMap) { return cap }
        uvMap = id
      }
      if !AdvanceBlurPass(cmd, pool, VkExtent2D{ width: rec.ExtentWidth, height: rec.ExtentHeight },
        ref src, cap, blur, Vector4(0.0F, 0.0F, 4.0F, 0.0F),
        Vector4(px / float32(pw), py / float32(ph),
          float32(rec.ExtentWidth) / float32(pw), float32(rec.ExtentHeight) / float32(ph)),
        dst) { return cap }
      if !keepCap && (rec.Flags & uint32(LayerRecordFlags.BorrowsParentBackdrop)) == 0u {
        if let t = cap { pool.ReleaseForReuse(t) }
      }
      let outT = src
      src = nil
      return outT
    } finally {
      EndTs(ts, VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
      view.Extent = savedExt
      view.PhysExtent = savedPhys
      if let t = src && t != cap { pool.ReleaseForReuse(t) }
    }
  }

  private func RenderBlurPass(
    cmd VkCommandBuffer, ext VkExtent2D, src VulkanOffscreenLayerTarget?, blur Shader,
    param Vector4, uvMap Vector4, dst VulkanOffscreenLayerTarget? = nil) VulkanOffscreenLayerTarget? {
    let b = ConservativeBounds{ X: view.OriginX, Y: view.OriginY, Width: float32(ext.width), Height: float32(ext.height) }
    let layer = LayerRecord{
      Bounds: b, ReferenceIndex: -1, OriginX: view.OriginX, OriginY: view.OriginY,
      ExtentWidth: ext.width, ExtentHeight: ext.height, Opacity: 1.0F,
    }
    let sc = if let s = src {
      Vector4(float32(s.ContentExtent.width) / float32(s.Extent.width),
        float32(s.ContentExtent.height) / float32(s.Extent.height), 0.0F, 0.0F)
    } else { Vector4.One }
    let eff = ShaderEffectRecord{ Program: blur, Parameter0: param, Parameter1: uvMap, Parameter2: sc }
    view.Extent = ext
    view.PhysExtent = ext
    let prevZero = view.ForceZeroScissor
    view.ForceZeroScissor = true
    try {
      if prepass {
        EmitShaderEffect(cmd, layer, nil, nil, eff, b)
        return nil
      }
      guard let pool = layerPool else { throw InvalidOperationException("Layer pool unavailable") }
      guard let target = dst ?? pool.Acquire(ext.width, ext.height, doneSerial,
        allowBucketAllocation: true) else { return nil }
      try {
        target.TransitionToColorAttachment(cmd)
        BeginRender(cmd, VkRect2D{ extent: ext }, target.ImageView, false)
        SetLayerViewport(cmd)
        SetScissor(cmd, FullClip())
        pool.RecordLayerPass(uint64(ext.width), uint64(ext.height))
        EmitShaderEffect(cmd, layer, src, nil, eff, b)
        FlushPendingDraws(cmd)
        vk.vkCmdEndRendering(cmd)
        target.TransitionToShaderRead(cmd)
        return target
      } catch (_ Exception) {
        pool.ReleaseForReuse(target)
        rethrow
      }
    } finally { view.ForceZeroScissor = prevZero }
  }

  private func PlanOcclusion(frame SceneFrame, dmg PrimitiveClip) {
    vkGrow(ref occSegs, 0, frame.DrawRefCount, 64)
    vkGrow(ref occRectClips, 0, frame.DrawRefCount, 64)
    vkGrow(ref rectClips, 0, frame.RectClipCount, 16)
    rectStamp = rectStamp == Int32.MaxValue ? 1 : rectStamp + 1
    if rectStamp == 1 { for i in 0 ... rectClips.Length { rectClips[i].Stamp = 0 } }
    skippedOccCount = 0
    CollectOccluders(frame, dmg)
    PlanOccludedDraws(frame, dmg)
  }

  private func CollectOccluders(frame SceneFrame, dmg PrimitiveClip) {
    occCount = 0
    maxOccDraw = -1
    var (depth, seg, rDepth, cIdx) = (0, 0, 0, 0)
    var layerOpaqueOk = false
    var layerOpaque = PrimitiveClip{}
    let fullRes = (layerPool?.LayerResolutionShift ?? 0) == 0
    let minArea = float32(OccMinPixels)
    for i in 0 ... frame.DrawRefCount {
      let r = frame.DrawRefs[i]
      let k = r.Kind
      cIdx = ChunkOfDraw(frame, i, cIdx)
      occSegs[i] = depth == 0 ? seg : OccNone
      occRectClips[i] = rDepth > 0 ? occClipStack[rDepth - 1] : -1
      switch k {
        case SceneDrawKind.LayerBegin {
          let l = frame.Layer(r.Index)
          let reads = LayerReadsTarget(l, frame)
          if depth == 0 {
            if reads {
              seg++
              occSegs[i] = OccNone
            }
            layerOpaqueOk = l.Opacity >= 1.0F && fullRes
            layerOpaque = PrimitiveClip{}
          }
          layerOpaqueOk = layerOpaqueOk && !reads
            && (l.EffectIndex < 0 || (depth > 0 && CompositesOver(frame, l.EffectIndex)))
          depth++
        }
        case SceneDrawKind.LayerEnd {
          depth--
          occSegs[i] = OccNone
          if depth == 0 && layerOpaqueOk && !isEmptyClip(layerOpaque) {
            let b = frame.Layer(r.Index).Bounds
            let inset = PrimitiveClip{
              Left: int32(MathF.Ceiling(b.X + 1.0F)), Top: int32(MathF.Ceiling(b.Y + 1.0F)),
              Right: int32(MathF.Floor(b.Right - 1.0F)), Bottom: int32(MathF.Floor(b.Bottom - 1.0F)),
            }
            let comp = Intersect(Intersect(layerOpaque, inset),
              ShaderClipInterior(frame, occRectClips[i], r.ClipChainId))
            InsertOccluder(Intersect(comp, dmg), i, seg)
          }
        }
        case SceneDrawKind.BackdropBlur, SceneDrawKind.GeneratorEffect {
          if depth == 0 {
            seg++
            occSegs[i] = OccNone
          }
          layerOpaqueOk = layerOpaqueOk && k == SceneDrawKind.GeneratorEffect
            && !LayerReadsTarget(frame.Layer(r.Index), frame)
            && CompositesOver(frame, frame.Layer(r.Index).EffectIndex)
        }
        case SceneDrawKind.RectClipBegin {
          vkGrow(ref occClipStack, rDepth, rDepth + 1, 16)
          occClipStack[rDepth] = r.Index
          rDepth++
        }
        case SceneDrawKind.RectClipEnd { rDepth-- }
        case SceneDrawKind.SolidBox, SceneDrawKind.RoundedBox, SceneDrawKind.LinearGradient {
          if cIdx >= frame.ChunkCount { break }
          let cb = frame.Chunks[cIdx].Bounds
          if cb.Width * cb.Height >= minArea
            && ((depth == 0 && chunkTouches(cb, dmg)) || (depth == 1 && layerOpaqueOk)) {
            let intr = Intersect(OccluderInterior(frame, r),
              ShaderClipInterior(frame, occRectClips[i], r.ClipChainId))
            if depth == 0 { InsertOccluder(Intersect(intr, dmg), i, seg) }
            else if clipArea(intr) > clipArea(layerOpaque) { layerOpaque = intr }
          }
        }
        default { }
      }
    }
  }

  private func LayerReadsTarget(rec LayerRecord, frame SceneFrame) bool {
    let flags = uint32(LayerRecordFlags.SamplesBackdrop) | uint32(LayerRecordFlags.BorrowsParentBackdrop)
      | uint32(LayerRecordFlags.PreservesBackdrop) | uint32(LayerRecordFlags.ExpandedBackdropCapture)
    return rec.BlendMode != 0u || (rec.Flags & flags) != 0u || BackdropBlurRadius(rec, frame) > 0.0F
  }

  private func OccluderInterior(frame SceneFrame, r DrawRef) PrimitiveClip ->
    if r.Kind == SceneDrawKind.SolidBox {
      let v = frame.SolidBoxes[r.Index]
      OpaqueInterior(frame, v.Bounds, v.Color, v.Opacity, v.TransformIndex, 0.0F)
    } else if r.Kind == SceneDrawKind.RoundedBox {
      let v = frame.RoundedBoxes[r.Index]
      OpaqueInterior(frame, v.Bounds, v.Color, v.Opacity, v.TransformIndex,
        maxRadius4(v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight, v.RadiusBottomLeft))
    } else {
      LinearGradientOpaqueInterior(frame, frame.LinearGradients[r.Index])
    }

  private func LinearGradientOpaqueInterior(frame SceneFrame, v LinearGradientRecord) PrimitiveClip {
    if v.Opacity < 1.0F || v.StopCount < 2 || v.StopStart < 0
      || v.StopStart > frame.GradientStopCount - v.StopCount { return PrimitiveClip{} }
    for k in 0 ... v.StopCount {
      if (frame.GradientStops[v.StopStart + k].Color & 255u) != 255u { return PrimitiveClip{} }
    }
    let rad = maxRadius4(v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight, v.RadiusBottomLeft)
    return BoxInterior(frame, v.Bounds, v.TransformIndex, rad, rad > 0.0F ? 2.0F : 0.0F)
  }

  private func CompositesOver(frame SceneFrame, idx int32) bool ->
    idx >= 0 && frame.ShaderEffects[idx].Program?.Program.ReplacesBackdrop == false

  private func InsertOccluder(intr PrimitiveClip, drawIdx int32, seg int32) {
    if clipArea(intr) < OccMinPixels { return }
    vkGrow(ref occs, occCount, occCount + 1)
    occs[occCount] = OccluderEntry{ Rect: intr, DrawIdx: drawIdx, Seg: seg }
    occCount++
    if drawIdx > maxOccDraw { maxOccDraw = drawIdx }
  }

  private func OpaqueInterior(
    frame SceneFrame, b ConservativeBounds, col uint32, op float32, tIdx int32, rad float32) PrimitiveClip ->
    (col & 255u) != 255u || op < 1.0F ? PrimitiveClip{} : BoxInterior(frame, b, tIdx, rad, rad > 0.0F ? 2.0F : 0.0F)

  private func BoxInterior(
    frame SceneFrame, b ConservativeBounds, tIdx int32, rad float32, margin float32) PrimitiveClip {
    if b.IsEmpty { return PrimitiveClip{} }
    let t = Localize(ResolveTransform(frame, tIdx))
    if t.B != 0.0F || t.C != 0.0F || t.A <= 0.0F || t.D <= 0.0F { return PrimitiveClip{} }
    let pr = rad * MathF.Max(t.A, t.D)
    let ins = pr > margin ? pr - (pr - margin) * 0.70710677F + 1.0F : margin
    return PrimitiveClip{
      Left: int32(MathF.Ceiling(t.A * b.X + t.TX + ins)),
      Top: int32(MathF.Ceiling(t.D * b.Y + t.TY + ins)),
      Right: int32(MathF.Floor(t.A * b.Right + t.TX - ins)),
      Bottom: int32(MathF.Floor(t.D * b.Bottom + t.TY - ins)),
    }
  }

  private func TrimClipByOccluder(ref b PrimitiveClip, o PrimitiveClip) bool {
    if isEmptyClip(b) || o.Right <= b.Left || o.Left >= b.Right || o.Bottom <= b.Top || o.Top >= b.Bottom {
      return false
    }
    var changed = false
    if o.Top <= b.Top && o.Bottom >= b.Bottom {
      if o.Left <= b.Left && o.Right > b.Left {
        b.Left = Math.Min(b.Right, o.Right)
        changed = true
      }
      if o.Right >= b.Right && o.Left < b.Right {
        b.Right = Math.Max(b.Left, o.Left)
        changed = true
      }
    }
    if !isEmptyClip(b) && o.Left <= b.Left && o.Right >= b.Right {
      if o.Top <= b.Top && o.Bottom > b.Top {
        b.Top = Math.Min(b.Bottom, o.Bottom)
        changed = true
      }
      if o.Bottom >= b.Bottom && o.Top < b.Bottom {
        b.Bottom = Math.Max(b.Top, o.Top)
        changed = true
      }
    }
    return changed
  }

  private func SubtractClip(ref count int32, hole PrimitiveClip, minSplitArea int64) {
    if count <= 0 || isEmptyClip(hole) { return }
    var i = 0
    while i < count {
      let _ = TrimClipByOccluder(ref occBands[i], hole)
      if isEmptyClip(occBands[i]) {
        count--
        occBands[i] = occBands[count]
      } else { i++ }
    }
    let limit = count
    i = 0
    while i < limit && i < count {
      let band = occBands[i]
      let ov = Intersect(band, hole)
      if clipArea(ov) < minSplitArea {
        i++
        continue
      }
      let (mt, mb) = (Math.Max(ov.Top, band.Top), Math.Min(ov.Bottom, band.Bottom))
      var sub0 = PrimitiveClip{ Left: band.Left, Top: band.Top, Right: band.Right, Bottom: Math.Min(ov.Top, band.Bottom) }
      var sub1 = PrimitiveClip{ Left: band.Left, Top: Math.Max(ov.Bottom, band.Top), Right: band.Right, Bottom: band.Bottom }
      var sub2 = PrimitiveClip{ Left: band.Left, Top: mt, Right: Math.Min(ov.Left, band.Right), Bottom: mb }
      var sub3 = PrimitiveClip{ Left: Math.Max(ov.Right, band.Left), Top: mt, Right: band.Right, Bottom: mb }
      let n = (!isEmptyClip(sub0) ? 1 : 0) + (!isEmptyClip(sub1) ? 1 : 0)
        + (!isEmptyClip(sub2) ? 1 : 0) + (!isEmptyClip(sub3) ? 1 : 0)
      if n == 0 {
        count--
        occBands[i] = occBands[count]
        continue
      }
      if count - 1 + n > occBands.Length {
        i++
        continue
      }
      var placed = false
      for s in 0 ... 4 {
        let cand = s == 0 ? sub0 : (s == 1 ? sub1 : (s == 2 ? sub2 : sub3))
        if isEmptyClip(cand) { continue }
        if !placed {
          occBands[i] = cand
          placed = true
        } else {
          occBands[count] = cand
          count++
        }
      }
      i++
    }
  }

  private func TryEmitOccludedDraw(
    cmd VkCommandBuffer, r DrawRef, frame SceneFrame, idx int32) bool {
    if layerDepth != 0 || view.PhysExtent.width != view.Extent.width
      || view.PhysExtent.height != view.Extent.height { return false }
    let planned = idx < plannedOccCount && occPlan[idx] >= 0
    let isShadow = r.Kind == SceneDrawKind.Shadow
    if !planned && !isShadow { return false }
    let dr = drawRanges[activeDrawIdx]
    let recCnt = drawRanges[activeDrawIdx + 1].OrderStart - dr.OrderStart
    if recCnt == 0u { return false }
    let c = clipStack[clipDepth - 1]
    var first = planned ? Intersect(c, occTrim[idx]) : c
    var bandCount = isEmptyClip(first) ? 0 : 1
    if bandCount > 0 { occBands[0] = first }
    if isShadow && recCnt == 1u && bandCount > 0 {
      let v = frame.Shadows[r.Index]
      if !v.Inset && v.MaskIndex < 0 {
        let rad = maxRadius4(v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight, v.RadiusBottomLeft)
        let intr = BoxInterior(frame, v.Bounds, v.TransformIndex, rad, 3.0F)
        if clipArea(intr) >= ShadowHollowMinPixels {
          SubtractClip(ref bandCount, intr, ShadowHollowMinPixels)
        }
      }
    }
    if planned && bandCount > 0 {
      let seg = occSegs[idx]
      let shadowHole = if isShadow && recCnt > 1u {
        let v = frame.Shadows[r.Index]
        BoxInterior(frame, v.Bounds, v.TransformIndex,
          maxRadius4(v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight, v.RadiusBottomLeft), 3.0F)
      } else { PrimitiveClip{} }
      for i in 0 ... occCount {
        let o = occs[i]
        if o.DrawIdx <= idx || o.Seg != seg { continue }
        if !isEmptyClip(shadowHole) && o.Rect.Left >= shadowHole.Left - 4 && o.Rect.Top >= shadowHole.Top - 4
          && o.Rect.Right <= shadowHole.Right + 4 && o.Rect.Bottom <= shadowHole.Bottom + 4 { continue }
        SubtractClip(ref bandCount, o.Rect, OccMinPixels)
        if bandCount == 0 { break }
      }
    }
    if bandCount == 0 {
      skippedOccCount++
      return true
    }
    if bandCount == 1 && sameClip(occBands[0], c) { return false }
    if HasPendingDraws() {
      if let db = DrawWorldBounds(frame, r) { FlushOverlappingPending(cmd, db) }
      else { FlushPendingDraws(cmd) }
    }
    inOccludedBand = true
    try {
      for i in 0 ... bandCount {
        SetScissor(cmd, occBands[i], false)
        primOrdinal = dr.OrderStart
        curDirectCursor = dr.DirectStart
        ProcessDraw(cmd, r, frame)
      }
      SetScissor(cmd, c, false)
    } finally { inOccludedBand = false }
    return true
  }

  private func ShaderClipInterior(frame SceneFrame, rectClip int32, chainId int32) PrimitiveClip {
    var intr = FullClip()
    var (ch, steps) = (chainId, 0)
    while ch > 0 && steps <= frame.ClipChainCount && !isEmptyClip(intr) {
      let rec = frame.ClipChains[ch]
      if (rec.Flags & uint32(SceneClipChainFlags.Zero)) != 0u || rec.MaskIndex < 0
        || !frame.ClipMasks[rec.MaskIndex].IsAnalytic { return PrimitiveClip{} }
      let m = frame.ClipMasks[rec.MaskIndex]
      intr = Intersect(intr, m.LinearMask ? ShaderLinearInterior(frame, m)
        : ShaderBoxInterior(frame, m.Bounds, m.TransformIndex,
          maxRadius4(m.RadiusTopLeft, m.RadiusTopRight, m.RadiusBottomRight, m.RadiusBottomLeft)))
      ch = rec.ParentIndex
      steps++
    }
    var (cur, depth) = (rectClip, 0)
    while cur >= 0 && depth <= frame.RectClipCount && !isEmptyClip(intr) {
      let v = frame.RectClips[cur]
      intr = Intersect(intr, ShaderBoxInterior(frame, v.Bounds, v.TransformIndex, 0.0F))
      cur = v.ParentIndex
      depth++
    }
    return steps + depth > VulkanShaderAbi.GooScissorMaxDepth ? PrimitiveClip{} : intr
  }

  private func ShaderBoxInterior(frame SceneFrame, b ConservativeBounds, tIdx int32, rad float32) PrimitiveClip {
    let t = ResolveTransform(frame, tIdx)
    if b.IsEmpty || t.B != 0.0F || t.C != 0.0F || t.A == 0.0F || t.D == 0.0F {
      return PrimitiveClip{}
    }
    let (x0, x1) = (t.A * b.X + t.TX, t.A * b.Right + t.TX)
    let (y0, y1) = (t.D * b.Y + t.TY, t.D * b.Bottom + t.TY)
    let (ix, iy) = (MathF.Max(rad, 0.0F) * MathF.Abs(t.A) + 1.5F, MathF.Max(rad, 0.0F) * MathF.Abs(t.D) + 1.5F)
    return PrimitiveClip{
      Left: clampPx(MathF.Ceiling(MathF.Min(x0, x1) + ix - 0.5F) + 1.0F),
      Top: clampPx(MathF.Ceiling(MathF.Min(y0, y1) + iy - 0.5F) + 1.0F),
      Right: clampPx(MathF.Floor(MathF.Max(x0, x1) - ix - 0.5F)),
      Bottom: clampPx(MathF.Floor(MathF.Max(y0, y1) - iy - 0.5F)),
    }
  }

  private func ShaderLinearInterior(frame SceneFrame, m ClipMaskRecord) PrimitiveClip {
    let t = ResolveTransform(frame, m.TransformIndex)
    if m.Bounds.IsEmpty || t.B != 0.0F || t.C != 0.0F || t.A <= 0.0F || t.D <= 0.0F {
      return PrimitiveClip{}
    }
    return PrimitiveClip{
      Left: m.RadiusBottomLeft > 0.0F
        ? clampPx(MathF.Ceiling(t.A * m.Bounds.X + t.TX + m.RadiusBottomLeft * t.A + 1.5F) + 1.0F) : 0,
      Top: m.RadiusTopLeft > 0.0F
        ? clampPx(MathF.Ceiling(t.D * m.Bounds.Y + t.TY + m.RadiusTopLeft * t.D + 1.5F) + 1.0F) : 0,
      Right: m.RadiusTopRight > 0.0F
        ? clampPx(MathF.Floor(t.A * m.Bounds.Right + t.TX - m.RadiusTopRight * t.A - 1.5F))
        : int32(view.Extent.width),
      Bottom: m.RadiusBottomRight > 0.0F
        ? clampPx(MathF.Floor(t.D * m.Bounds.Bottom + t.TY - m.RadiusBottomRight * t.D - 1.5F))
        : int32(view.Extent.height),
    }
  }

  private func PlanOccludedDraws(frame SceneFrame, dmg PrimitiveClip) {
    plannedOccCount = maxOccDraw > 0 ? maxOccDraw : 0
    if plannedOccCount == 0 { return }
    vkGrow(ref occPlan, 0, plannedOccCount, 64)
    vkGrow(ref occTrim, 0, plannedOccCount, 64)
    var cIdx = 0
    for i in 0 ... plannedOccCount {
      let seg = occSegs[i]
      occPlan[i] = OccNone
      cIdx = ChunkOfDraw(frame, i, cIdx)
      if seg < 0 || cIdx >= frame.ChunkCount || !chunkTouches(frame.Chunks[cIdx].Bounds, dmg) { continue }
      let r = frame.DrawRefs[i]
      guard let db = OccludableBounds(frame, r, frame.Chunks[cIdx].Bounds) else { continue }
      let b = Intersect(Intersect(db, dmg), DrawClipPixels(frame, occRectClips[i], r.ClipChainId))
      occPlan[i] = isEmptyClip(b) ? OccCovered : PlanOneDraw(r.Kind, i, seg, b)
    }
  }

  private func ChunkOfDraw(frame SceneFrame, drawIdx int32, cIdx int32) int32 {
    var i = cIdx
    while i < frame.ChunkCount && drawIdx >= frame.Chunks[i].FirstDraw + frame.Chunks[i].DrawCount {
      i++
    }
    return i
  }

  private func DrawClipPixels(frame SceneFrame, rectClip int32, chainId int32) PrimitiveClip {
    let clip = RectClipPixels(frame, rectClip)
    if rectClip < 0 { return clip }
    var (pDepth, ch) = (0, chainId)
    while ch > 0 && pDepth <= frame.ClipChainCount {
      pDepth++
      ch = frame.ClipChains[ch].ParentIndex
    }
    return rectClips[rectClip].Depth + pDepth <= VulkanShaderAbi.GooScissorMaxDepth ? clip : FullClip()
  }

  private func RectClipPixels(frame SceneFrame, rectClip int32) PrimitiveClip {
    let full = FullClip()
    if rectClip < 0 { return full }
    if rectClips[rectClip].Stamp != rectStamp {
      var (clip, depth, cur) = (full, 0, rectClip)
      while cur >= 0 && depth <= frame.RectClipCount {
        let v = frame.RectClips[cur]
        clip = Intersect(clip, TransformedBounds(frame, v.Bounds, v.TransformIndex) ?? PrimitiveClip{})
        cur = v.ParentIndex
        depth++
      }
      rectClips[rectClip] = RectClipCacheEntry{ Pixels: clip, Depth: depth, Stamp: rectStamp }
    }
    return rectClips[rectClip].Pixels
  }

  private func PlanOneDraw(k SceneDrawKind, idx int32, seg int32, b PrimitiveClip) int32 {
    var cur = b
    let origArea = clipArea(cur)
    for _ in 0 ... 2 {
      var trimmedAny = false
      for i in 0 ... occCount {
        let o = occs[i]
        if o.DrawIdx <= idx || o.Seg != seg { continue }
        if TrimClipByOccluder(ref cur, o.Rect) {
          trimmedAny = true
          if isEmptyClip(cur) { return OccCovered }
        }
      }
      if !trimmedAny { break }
    }
    occTrim[idx] = cur
    let banded = k == SceneDrawKind.SolidBox || k == SceneDrawKind.RoundedBox || k == SceneDrawKind.Shadow
    if !banded { return OccNone }
    if origArea - clipArea(cur) >= OccMinPixels { return 0 }
    for i in 0 ... occCount {
      let o = occs[i]
      if o.DrawIdx <= idx || o.Seg != seg { continue }
      if clipArea(Intersect(cur, o.Rect)) >= OccMinPixels { return i }
    }
    return OccNone
  }

  private func OccludableBounds(frame SceneFrame, r DrawRef, chunkBounds ConservativeBounds) PrimitiveClip? {
    let i = r.Index
    let (b, tIdx) = switch r.Kind {
      case SceneDrawKind.SolidBox: {
        let sb = frame.SolidBoxes[i].Bounds
        if sb.IsEmpty { return nil }
        let st = Localize(ResolveTransform(frame, frame.SolidBoxes[i].TransformIndex))
        if st.B == 0.0F && st.C == 0.0F && st.A > 0.0F && st.D > 0.0F {
          return PrimitiveClip{
            Left: clampPx(MathF.Floor(st.A * sb.X + st.TX)),
            Top: clampPx(MathF.Floor(st.D * sb.Y + st.TY)),
            Right: clampPx(MathF.Ceiling(st.A * sb.Right + st.TX)),
            Bottom: clampPx(MathF.Ceiling(st.D * sb.Bottom + st.TY)),
          }
        }
        (sb, frame.SolidBoxes[i].TransformIndex)
      }
      case SceneDrawKind.RoundedBox: (frame.RoundedBoxes[i].Bounds, frame.RoundedBoxes[i].TransformIndex)
      case SceneDrawKind.PerEdgeBorder: (frame.PerEdgeBorders[i].Bounds, frame.PerEdgeBorders[i].TransformIndex)
      case SceneDrawKind.LinearGradient: (frame.LinearGradients[i].Bounds, frame.LinearGradients[i].TransformIndex)
      case SceneDrawKind.RadialGradient: (frame.RadialGradients[i].Bounds, frame.RadialGradients[i].TransformIndex)
      case SceneDrawKind.Shadow: {
        let v = frame.Shadows[i]
        let be = v.Blur > 0.0F ? v.Blur * 2.0F + 2.0F : 0.0F
        let ex = v.Inset ? MathF.Max(be, MathF.Max(MathF.Abs(v.OffsetX), MathF.Abs(v.OffsetY)))
          : be + MathF.Max(v.Spread, 0.0F)
        let sb = ConservativeBounds{
          X: v.Bounds.X + v.OffsetX - ex, Y: v.Bounds.Y + v.OffsetY - ex,
          Width: v.Bounds.Width + ex + ex, Height: v.Bounds.Height + ex + ex,
        }
        return TransformedBounds(frame, sb, v.TransformIndex)
      }
      default: (ConservativeBounds{}, -2)
    }
    if tIdx != -2 { return TransformedBounds(frame, b, tIdx) }
    if r.Kind == SceneDrawKind.CachedTextSegment || r.Kind == SceneDrawKind.AnalyticPathBand
      || r.Kind == SceneDrawKind.CachedImage || r.Kind == SceneDrawKind.Underline {
      return chunkBounds.IsEmpty ? nil
        : paddedBounds(chunkBounds.X, chunkBounds.Y, chunkBounds.Right, chunkBounds.Bottom)
    }
    return nil
  }

  private func TransformedBounds(frame SceneFrame, b ConservativeBounds, tIdx int32) PrimitiveClip? ->
    b.IsEmpty ? nil
      : transformRect(ResolveTransform(frame, tIdx), b.X - 1.0F, b.Y - 1.0F, b.Right + 1.0F, b.Bottom + 1.0F)

  private func EnsureRetainedPlanCapacity(drawCount int32) {
    vkRng(drawCount >= 0 && drawCount <= Int32.MaxValue - 1, "draw count")
    vkGrow(ref drawRanges, drawRanges.Length, drawCount + 1)
  }

  private func RecordDrawStart(i int32) {
    drawRanges[i] = DrawRangeEntry{
      OrderStart: uint32(primData.OrderWordCount), DirectStart: directSlotCount,
    }
  }

  private func EnsureIntArr(ref arr ([]int32)?, n int32) []int32 {
    if let cur = arr && cur.Length >= n { return cur }
    let next = [n]int32
    arr = next
    return next
  }

  private func PrepareRetainedChunks(frame SceneFrame, sx float32, sy float32) {
    EnsureRetainedPlanCapacity(frame.DrawRefCount)
    directSlotCount = 0
    chunkOwners.Clear()
    var expDraw = 0
    for cIdx in 0 ... frame.ChunkCount {
      let chunk = frame.Chunks[cIdx]
      ValidateChunk(frame, chunk)
      if chunk.DrawCount == 0 { continue }
      vkCheck(chunk.FirstDraw == expDraw, "Scene draw reference outside its chunk")
      expDraw += chunk.DrawCount
      let sub = if chunk.OwnerId == 0uL { cIdx }
        else {
          let seen = chunkOwners.TryGetValue(chunk.OwnerId, out var v) ? v : 0
          chunkOwners[chunk.OwnerId] = seen + 1
          seen
        }
      let key = RetainedChunkKey(chunk.OwnerId, sub)
      let dig = TryBuildChunkDigest(frame, chunk, sx, sy)
      if dig != 0uL && primData.TryReuseChunk(key, dig, out var cached) && cached != nil {
        let per = cached.PerDrawOrderCounts!!
        var cur = 0
        for i in 0 ... chunk.DrawCount {
          RecordDrawStart(chunk.FirstDraw + i)
          let cnt = per[i]
          if cnt <= 0 { continue }
          if !cached.HasAuxiliary { primData.AppendOrderRange(cached.FirstSlot + cur, cnt) }
          else {
            let offs = cached.OrderLocalOffsets!!
            for k in 0 ... cnt { primData.AppendOrderSlot(uint32(cached.FirstSlot + offs[cur + k])) }
          }
          cur += cnt
        }
        primData.RecordRetainedChunkCount(cached.RecordCount)
        continue
      }
      vkGrow(ref chunkStart, 0, chunk.DrawCount, 64)
      vkGrow(ref chunkEnd, 0, chunk.DrawCount, 64)
      stageCount = 0
      chunkEmitFast = dig != 0uL
      for i in 0 ... chunk.DrawCount {
        let dIdx = chunk.FirstDraw + i
        drawOrdinal = uint32(dIdx)
        activeDrawIdx = dIdx
        activeChunkIdx = cIdx
        chunkStart[i] = stageCount
        ProcessDraw(VkCommandBuffer.Null, frame.DrawRefs[dIdx], frame)
        chunkEnd[i] = stageCount
      }
      if stageCount == 0 {
        primData.RemoveChunk(key)
        for i in 0 ... chunk.DrawCount { RecordDrawStart(chunk.FirstDraw + i) }
        continue
      }
      let entry = primData.CommitChunkRecords(
        key, stageRecs, stageKinds, stageCount, dig, chunkEmitFast, false, out var firstSlot)
      primData.RecordRetainedChunkCount(stageCount)
      var (hasAux, totOrd) = (false, 0)
      for k in 0 ... stageCount {
        let sk = stageKinds[k]
        if sk == StageOrdered || sk == StageMultiStop { totOrd++ }
        else if sk == StageAuxStop { hasAux = true }
      }
      var per ([]int32)?
      var offs ([]int32)?
      if chunkEmitFast {
        per = EnsureIntArr(ref entry.PerDrawOrderCounts, chunk.DrawCount)
        entry.HasAuxiliary = hasAux
        if hasAux { offs = EnsureIntArr(ref entry.OrderLocalOffsets, totOrd) }
        else { entry.OrderLocalOffsets = nil }
      }
      var offCur = 0
      for i in 0 ... chunk.DrawCount {
        RecordDrawStart(chunk.FirstDraw + i)
        var ord = 0
        for k in chunkStart[i] ... chunkEnd[i] {
          let (sk, slot) = (stageKinds[k], uint32(firstSlot + k))
          if sk == StageOrdered || sk == StageMultiStop {
            primData.AppendOrderSlot(slot)
            if hasAux && offs != nil {
              offs[offCur] = k
              offCur++
            }
            ord++
          } else if sk == StageDirect {
            vkGrow(ref directSlots, directSlotCount, directSlotCount + 1, 16)
            directSlots[directSlotCount] = slot
            directSlotCount++
          }
        }
        if per != nil { per[i] = ord }
      }
    }
    vkCheck(expDraw == frame.DrawRefCount, "Scene draw reference outside its chunk")
    RecordDrawStart(frame.DrawRefCount)
  }

  private func TryBuildChunkDigest(frame SceneFrame, chunk SceneChunk, sx float32, sy float32) uint64 {
    if chunk.ContentKey == 0uL || chunk.OwnerId == 0uL || chunk.DrawCount <= 0
      || layerDepth > 0 || clipDepth != 1 || view.ForceZeroScissor { return 0uL }
    var h = mixHashF(mixHashF(mixHash(mixHash(DigestBasis, chunk.ContentKey), uint64(chunk.DrawCount)), sx), sy)
    var (lastT, hasPrim) = (-2, false)
    for j in 0 ... chunk.DrawCount {
      let r = frame.DrawRefs[chunk.FirstDraw + j]
      let (k, i) = (r.Kind, r.Index)
      if k == SceneDrawKind.CachedTextSegment { continue }
      if k == SceneDrawKind.Transform {
        reqIdx(i, frame.TransformCount, "transform")
        let _ = ResolveContentTransform(frame, i)
        continue
      }
      let tIdx = switch k {
        case SceneDrawKind.SolidBox: {
          reqIdx(i, frame.SolidBoxCount, "solid")
          let b = frame.SolidBoxes[i]
          if b.SnapToPixels {
            let s = ResolveScroll(frame, b.TransformIndex)
            if s.X != MathF.Truncate(s.X) || s.Y != MathF.Truncate(s.Y) { return 0uL }
          }
          b.TransformIndex
        }
        case SceneDrawKind.RoundedBox: {
          reqIdx(i, frame.RoundedBoxCount, "rounded")
          frame.RoundedBoxes[i].TransformIndex
        }
        case SceneDrawKind.Underline: {
          reqIdx(i, frame.UnderlineCount, "underline")
          frame.Underlines[i].TransformIndex
        }
        case SceneDrawKind.PerEdgeBorder: {
          reqIdx(i, frame.PerEdgeBorderCount, "border")
          frame.PerEdgeBorders[i].TransformIndex
        }
        case SceneDrawKind.LinearGradient: {
          reqIdx(i, frame.LinearGradientCount, "linear")
          frame.LinearGradients[i].TransformIndex
        }
        case SceneDrawKind.RadialGradient: {
          reqIdx(i, frame.RadialGradientCount, "radial")
          frame.RadialGradients[i].TransformIndex
        }
        case SceneDrawKind.Shadow: {
          reqIdx(i, frame.ShadowCount, "shadow")
          let s = frame.Shadows[i]
          if s.MaskIndex >= 0 { return 0uL }
          s.TransformIndex
        }
        case SceneDrawKind.AnalyticPathBand: {
          reqIdx(i, frame.AnalyticPathBandCount, "path")
          let p = frame.AnalyticPathBands[i]
          if p.Stroke.Width > 0.0F { return 0uL }
          h = mixHash(mixHash(h, uint64(p.AtlasWordOffset)), uint64(p.AtlasWordCount))
          p.TransformIndex
        }
        default: -2
      }
      if tIdx == -2 { return 0uL }
      hasPrim = true
      h = mixHash(h, uint64(r.ClipChainId))
      if r.ClipChainId > 0 && r.ClipChainId < frame.ClipChainCount {
        h = mixHash(h, frame.ClipChains[r.ClipChainId].ContentKey)
      }
      if tIdx != lastT {
        lastT = tIdx
        let t = ResolveContentTransform(frame, tIdx)
        h = mixHash(h, uint64(ResolveTransformSlot(frame, tIdx)))
        h = mixHashF(mixHashF(mixHashF(mixHashF(mixHashF(mixHashF(h, t.A), t.B), t.C), t.D), t.TX), t.TY)
      }
    }
    return !hasPrim ? 0uL : (h == 0uL ? 1uL : h)
  }

  private func WritePrepassRecord(ref push VulkanPrimitiveGpuRecord, kind uint8 = StageOrdered) {
    push.transform0_w = BitConverter.UInt32BitsToSingle(ActiveScissorChainId())
    StagePrepassRecord(ref push, kind)
  }

  private func StagePrepassRecord(ref push VulkanPrimitiveGpuRecord, kind uint8) {
    if stageCount >= stageRecs.Length {
      let next = Math.Max(stageCount + 1, stageRecs.Length * 2)
      stageRecs = GrowArray(stageRecs, stageCount, next, 64)
      stageKinds = GrowArray(stageKinds, stageCount, next, 64)
    }
    stageRecs[stageCount] = push
    stageKinds[stageCount] = kind
    stageCount++
  }

  private func NextDirectSlot() uint32 {
    vkCheck(curDirectCursor >= 0 && curDirectCursor < directSlotCount, "Direct slot cursor out of range")
    let s = directSlots[curDirectCursor]
    curDirectCursor++
    return s
  }
}
