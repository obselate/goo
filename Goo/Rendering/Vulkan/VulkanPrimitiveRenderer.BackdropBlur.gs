package Goo

import System
import System.Collections.Generic
import System.Numerics

internal unsafe partial class VulkanPrimitiveRenderer {
  private var backdropBlurEffect ShaderEffect?
  private var reuseBackdrops bool

  internal func CanRedrawBackdrops(frame SceneFrame, damage VulkanDamageRegion) bool ->
    CanRedrawBackdrops(frame, damage, VkExtent2D{})

  internal func CanRedrawBackdrops(frame SceneFrame, damage VulkanDamageRegion, extent VkExtent2D) bool {
    for index in 0 ... frame.LayerCount {
      let layer = frame.Layer(index)
      if layer.BackdropVersion == 0uL || !LayerIntersectsDamage(frame, index, damage) { continue }
      if float32(damage.X) <= layer.OriginX && float32(damage.Y) <= layer.OriginY
        && float32(damage.Right) >= layer.OriginX + float32(layer.ExtentWidth)
        && float32(damage.Bottom) >= layer.OriginY + float32(layer.ExtentHeight) { continue }
      if layerPool?.FindBackdrop(layer) == nil || layerPool?.FindBackdrop(layer, true) == nil { return false }
    }
    for index in 0 ... frame.BackdropBlurCount {
      let blur = frame.BackdropBlurs[index]
      if !BoundsIntersectsDamage(blur.Bounds, damage) { continue }
      var grabLeft = blur.OriginX
      var grabTop = blur.OriginY
      var grabRight = blur.OriginX + float32(blur.ExtentWidth)
      var grabBottom = blur.OriginY + float32(blur.ExtentHeight)
      if extent.width > 0u && extent.height > 0u {
        if grabLeft < 0.0F { grabLeft = 0.0F }
        if grabTop < 0.0F { grabTop = 0.0F }
        if grabRight > float32(extent.width) { grabRight = float32(extent.width) }
        if grabBottom > float32(extent.height) { grabBottom = float32(extent.height) }
      }
      if float32(damage.X) <= grabLeft && float32(damage.Y) <= grabTop
        && float32(damage.Right) >= grabRight
        && float32(damage.Bottom) >= grabBottom { continue }
      if layerPool?.FindRetainedBackdropPyramid(blur) == nil { return false }
    }
    return true
  }

  private func BoundsIntersectsDamage(bounds ConservativeBounds, damage VulkanDamageRegion) bool ->
    !bounds.IsEmpty
      && bounds.Right > float32(damage.X)
      && bounds.X < float32(damage.Right)
      && bounds.Bottom > float32(damage.Y)
      && bounds.Y < float32(damage.Bottom)

  private func BoundsOverlap(left ConservativeBounds, right ConservativeBounds) bool ->
    !left.IsEmpty && !right.IsEmpty
      && left.Right > right.X && left.X < right.Right
      && left.Bottom > right.Y && left.Y < right.Bottom

  private func UnionConservativeBounds(left ConservativeBounds, right ConservativeBounds) ConservativeBounds {
    if left.IsEmpty { return right }
    if right.IsEmpty { return left }
    let x = MathF.Min(left.X, right.X)
    let y = MathF.Min(left.Y, right.Y)
    return ConservativeBounds{
      X: x,
      Y: y,
      Width: MathF.Max(left.Right, right.Right) - x,
      Height: MathF.Max(left.Bottom, right.Bottom) - y,
    }
  }

  private func BackdropBlurRadius(record LayerRecord, frame SceneFrame) float32 ->
  if record.EffectIndex >= 0 {
    frame.ShaderEffects[record.EffectIndex].BackdropBlur
  } else {
    0.0F
  }

  private func ComputeBackdropMaxMipLevel(sigmaX float32, sigmaY float32, maxAvail uint32) uint32 {
    var level uint32 = 0u
    var varX = 0.0F
    var varY = 0.0F
    var scale = 1.0F
    let maxLvl = maxAvail > 0u ? maxAvail - 1u : 0u
    while level < maxLvl {
      let resX = MathF.Sqrt(MathF.Max(0.0F, sigmaX * sigmaX - varX)) / scale
      let resY = MathF.Sqrt(MathF.Max(0.0F, sigmaY * sigmaY - varY)) / scale
      if MathF.Max(resX, resY) <= 1.45F { break }
      let stepVar = 0.75F * scale * scale
      let nextVarX = varX + stepVar
      let nextVarY = varY + stepVar
      if nextVarX > sigmaX * sigmaX && nextVarY > sigmaY * sigmaY { break }
      varX = MathF.Min(nextVarX, sigmaX * sigmaX)
      varY = MathF.Min(nextVarY, sigmaY * sigmaY)
      level++
      scale = scale * 2.0F
    }
    return level
  }

  private func ClampBackdropCapture(blur BackdropBlurRecord, extent VkExtent2D) PrimitiveClip {
    let minX = int32(MathF.Floor(blur.OriginX - currentOriginX))
    let minY = int32(MathF.Floor(blur.OriginY - currentOriginY))
    let maxX = int32(MathF.Ceiling(blur.OriginX + float32(blur.ExtentWidth) - currentOriginX))
    let maxY = int32(MathF.Ceiling(blur.OriginY + float32(blur.ExtentHeight) - currentOriginY))
    let left = Math.Clamp(minX, 0, int32(extent.width))
    let top = Math.Clamp(minY, 0, int32(extent.height))
    let right = Math.Clamp(maxX, left, int32(extent.width))
    let bottom = Math.Clamp(maxY, top, int32(extent.height))
    if right > left && bottom > top {
      return PrimitiveClip{ Left: left, Top: top, Right: right, Bottom: bottom }
    }
    let fbLeft = Math.Clamp(int32(MathF.Floor(blur.Bounds.X - currentOriginX)), 0, int32(extent.width) - 1)
    let fbTop = Math.Clamp(int32(MathF.Floor(blur.Bounds.Y - currentOriginY)), 0, int32(extent.height) - 1)
    return PrimitiveClip{
      Left: fbLeft,
      Top: fbTop,
      Right: Math.Min(int32(extent.width), fbLeft + 1),
      Bottom: Math.Min(int32(extent.height), fbTop + 1),
    }
  }

  private func UnionPrimitiveClip(left PrimitiveClip, right PrimitiveClip) PrimitiveClip ->
    PrimitiveClip{
      Left: Math.Min(left.Left, right.Left),
      Top: Math.Min(left.Top, right.Top),
      Right: Math.Max(left.Right, right.Right),
      Bottom: Math.Max(left.Bottom, right.Bottom),
    }

  private func AddDirtyRect(rects List[ConservativeBounds], bounds ConservativeBounds) {
    if bounds.IsEmpty { return }
    let count = rects.Count
    if count > 0 {
      let last = rects[count - 1]
      if last.X == bounds.X && last.Y == bounds.Y
        && last.Width == bounds.Width && last.Height == bounds.Height {
        return
      }
      if count >= 64 {
        rects[count - 1] = UnionConservativeBounds(last, bounds)
        return
      }
    }
    rects.Add(bounds)
  }

  private func AnyDirtyRectOverlaps(rects List[ConservativeBounds], bounds ConservativeBounds) bool {
    if bounds.IsEmpty { return false }
    for rect in rects {
      if BoundsOverlap(rect, bounds) { return true }
    }
    return false
  }

  private func CollectSharedBackdropGroup(
    frame SceneFrame,
    extent VkExtent2D,
    startDrawIndex int32,
    startBlur BackdropBlurRecord,
    out grabClip PrimitiveClip) {
      grabClip = ClampBackdropCapture(startBlur, extent)
      capturedBlurRecords.Clear()
      capturedBlurRecords.Add(startBlur)
      if (layerPool?.LayerResolutionShift ?? 0) > 0 { return }
      var sumCardArea = int64(grabClip.Right - grabClip.Left) * int64(grabClip.Bottom - grabClip.Top)
      interveningDirtyRects.Clear()
      var depth int32 = 0
      var chunkIndex = activeDrawChunkIndex
      var i = startDrawIndex + 1
      while i < frame.DrawRefCount {
        while chunkIndex < frame.ChunkCount
          && i >= frame.Chunks[chunkIndex].FirstDraw + frame.Chunks[chunkIndex].DrawCount {
          chunkIndex++
        }
        let r = frame.DrawRefs[i]
        if r.Kind == SceneDrawKind.LayerBegin {
          if depth == 0 && (!activePartialFlag || LayerIntersectsDamage(frame, r.Index, activeDamageRegion)) {
            AddDirtyRect(interveningDirtyRects, frame.Layer(r.Index).Bounds)
          }
          depth++
          i++
          continue
        }
        if r.Kind == SceneDrawKind.LayerEnd {
          if depth == 0 { break }
          depth--
          i++
          continue
        }
        if depth > 0 {
          i++
          continue
        }
        if activePartialFlag && chunkIndex < frame.ChunkCount
          && !ChunkIntersectsDamage(frame.Chunks[chunkIndex], activeDamageRegion) {
          i++
          continue
        }
        if r.Kind == SceneDrawKind.BackdropBlur {
          let candidate = frame.BackdropBlurs[r.Index]
          if AnyDirtyRectOverlaps(interveningDirtyRects, candidate.Bounds) {
            break
          }
          var overlapsCaptured = false
          for prev in capturedBlurRecords {
            if BoundsOverlap(prev.Bounds, candidate.Bounds) {
              overlapsCaptured = true
              break
            }
          }
          if overlapsCaptured {
            break
          }
          let candClip = ClampBackdropCapture(candidate, extent)
          let candArea = int64(candClip.Right - candClip.Left) * int64(candClip.Bottom - candClip.Top)
          let unioned = UnionPrimitiveClip(grabClip, candClip)
          let unionArea = int64(unioned.Right - unioned.Left) * int64(unioned.Bottom - unioned.Top)
          if unionArea > (sumCardArea + candArea) * 2L + 4096L {
            break
          }
          grabClip = unioned
          sumCardArea += candArea
          capturedBlurRecords.Add(candidate)
        } else if r.Kind != SceneDrawKind.Transform
          && r.Kind != SceneDrawKind.RectClipBegin
          && r.Kind != SceneDrawKind.RectClipEnd {
          if r.Kind == SceneDrawKind.GeneratorEffect {
            if !activePartialFlag || LayerIntersectsDamage(frame, r.Index, activeDamageRegion) {
              AddDirtyRect(interveningDirtyRects, frame.Layer(r.Index).Bounds)
            }
          } else if chunkIndex < frame.ChunkCount {
            AddDirtyRect(interveningDirtyRects, frame.Chunks[chunkIndex].Bounds)
          }
        }
        i++
      }
    }

  private func ResolveBackdropPyramidForDraw(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    blur BackdropBlurRecord,
    frame SceneFrame) VulkanBackdropMipPyramid {
      guard let pool = layerPool else {
        throw InvalidOperationException("Vulkan layer pool is unavailable")
      }
      if activePartialFlag && reuseBackdrops && pool.LayerResolutionShift == 0
        && !AnyDirtyRectOverlaps(dirtyRectsSincePyramidGrab, blur.Bounds) {
        if let retained = pool.FindRetainedBackdropPyramid(blur, acquire: true) {
          if activeBackdropPyramid != nil && !Object.ReferenceEquals(activeBackdropPyramid, retained) {
            pool.ReleasePyramidForReuse(activeBackdropPyramid)
          }
          activeBackdropPyramid = retained
          dirtyRectsSincePyramidGrab.Clear()
          return retained
        }
      }
      if let active = activeBackdropPyramid {
        if !AnyDirtyRectOverlaps(dirtyRectsSincePyramidGrab, blur.Bounds) {
          let cardClip = ClampBackdropCapture(blur, extent)
          let activeScaleX = float32(physicalExtent.width) / float32(activeExtent.width)
          let activeScaleY = float32(physicalExtent.height) / float32(activeExtent.height)
          let cardLeft = float32(cardClip.Left) * activeScaleX
          let cardTop = float32(cardClip.Top) * activeScaleY
          let cardRight = float32(cardClip.Right) * activeScaleX
          let cardBottom = float32(cardClip.Bottom) * activeScaleY
          if cardLeft >= active.GrabOriginX - 0.5F
            && cardTop >= active.GrabOriginY - 0.5F
            && cardRight <= active.GrabOriginX + float32(active.GrabLogicalWidth) + 0.5F
            && cardBottom <= active.GrabOriginY + float32(active.GrabLogicalHeight) + 0.5F {
            return active
          }
        }
        pool.ReleasePyramidForReuse(active)
        activeBackdropPyramid = nil
        boundBackdropPyramid = nil
      }

      CollectSharedBackdropGroup(frame, extent, activeDrawIndex, blur, out var grabClip)
      let srcScaleX = float32(physicalExtent.width) / float32(activeExtent.width)
      let srcScaleY = float32(physicalExtent.height) / float32(activeExtent.height)
      let srcX0 = Math.Clamp(int32(MathF.Floor(float32(grabClip.Left) * srcScaleX)), 0, int32(physicalExtent.width) - 1)
      let srcY0 = Math.Clamp(int32(MathF.Floor(float32(grabClip.Top) * srcScaleY)), 0, int32(physicalExtent.height) - 1)
      let srcX1 = Math.Clamp(int32(MathF.Ceiling(float32(grabClip.Right) * srcScaleX)), srcX0 + 1, int32(physicalExtent.width))
      let srcY1 = Math.Clamp(int32(MathF.Ceiling(float32(grabClip.Bottom) * srcScaleY)), srcY0 + 1, int32(physicalExtent.height))
      let srcW = uint32(srcX1 - srcX0)
      let srcH = uint32(srcY1 - srcY0)
      let divisor = 1u << pool.LayerResolutionShift
      let dstW = Math.Max(1u, (srcW + divisor - 1u) / divisor)
      let dstH = Math.Max(1u, (srcH + divisor - 1u) / divisor)

      guard let pyramid = pool.AcquirePyramid(dstW, dstH, completedLayerSerial) else {
        throw InvalidOperationException("Vulkan backdrop mip pyramid acquisition failed")
      }
      pyramid.GrabOriginX = float32(srcX0)
      pyramid.GrabOriginY = float32(srcY0)
      pyramid.GrabLogicalWidth = srcW
      pyramid.GrabLogicalHeight = srcH
      pyramid.ContentExtent = VkExtent2D{ width: dstW, height: dstH }

      var maxNeededLevel uint32 = 0u
      for item in capturedBlurRecords {
        let sx = item.Sigma * textFrameScaleX / float32(divisor)
        let sy = item.Sigma * textFrameScaleY / float32(divisor)
        let lvl = ComputeBackdropMaxMipLevel(sx, sy, pyramid.MipLevels)
        if lvl > maxNeededLevel { maxNeededLevel = lvl }
      }
      let activeMips = Math.Min(pyramid.MipLevels, maxNeededLevel + 1u)
      pyramid.ActiveMipLevels = activeMips

      FlushPendingPrimitiveDraw(commandBuffer)
      dispatch.vkCmdEndRendering(commandBuffer)
      ClearSampledDescriptor()

      let effectHandle = BeginLayerTimestamp(
        VulkanDiagnosticTimestampStage.Effects,
        VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT)
      pool.RecordLayerPass(uint64(srcW), uint64(srcH))

      let sourceImage = if let parent = currentTarget { parent.Image } else { rootImage }
      if let parent = currentTarget {
        parent.TransitionToTransferSource(commandBuffer)
      } else {
        TransitionRootToTransferSource(commandBuffer)
      }
      pyramid.TransitionMip(commandBuffer, 0u, VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
        VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT, VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT)

      var blit = VkImageBlit{}
      blit.srcSubresource = VkImageSubresourceLayers{
        aspectMask: uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
        mipLevel: 0u,
        baseArrayLayer: 0u,
        layerCount: 1u,
      }
      blit.dstSubresource = blit.srcSubresource
      blit.srcOffset0 = VkOffset3D{ x: srcX0, y: srcY0, z: 0 }
      blit.srcOffset1 = VkOffset3D{ x: srcX1, y: srcY1, z: 1 }
      blit.dstOffset0 = VkOffset3D{ x: 0, y: 0, z: 0 }
      blit.dstOffset1 = VkOffset3D{ x: int32(dstW), y: int32(dstH), z: 1 }
      dispatch.vkCmdBlitImage(
        commandBuffer,
        sourceImage,
        VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
        pyramid.Image,
        VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
        1u,
        &blit,
        VkConstants.VK_FILTER_LINEAR)

      pyramid.TransitionMip(
        commandBuffer,
        0u,
        VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
        VkConstants.VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT | VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT,
        VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT)

      if activeMips > 1u {
        let mipPipeline = primitiveState.BackdropMipPipeline
        let mipLayout = primitiveState.BackdropMipPipelineLayout
        dispatch.vkCmdBindPipeline(commandBuffer, VkConstants.VK_PIPELINE_BIND_POINT_COMPUTE, mipPipeline)
        var m uint32 = 0u
        while m + 1u < activeMips {
          let srcMipExt = pyramid.MipExtent(m)
          let dstMipExt = pyramid.MipExtent(m + 1u)
          let shiftBits = int32(m)
          let srcValidW = Math.Min(srcMipExt.width, Math.Max(1u, (dstW + (1u << shiftBits) - 1u) >> shiftBits))
          let srcValidH = Math.Min(srcMipExt.height, Math.Max(1u, (dstH + (1u << shiftBits) - 1u) >> shiftBits))
          let dstShift = shiftBits + 1
          let dstDispatchW = Math.Min(dstMipExt.width,
            Math.Max(1u, (dstW + (1u << dstShift) - 1u) >> dstShift) + 2u)
          let dstDispatchH = Math.Min(dstMipExt.height,
            Math.Max(1u, (dstH + (1u << dstShift) - 1u) >> dstShift) + 2u)
          pyramid.TransitionMip(
            commandBuffer,
            m + 1u,
            VkConstants.VK_IMAGE_LAYOUT_GENERAL,
            VkConstants.VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT,
            VkConstants.VK_ACCESS_2_SHADER_STORAGE_WRITE_BIT)
          var sets = stackalloc[2]VkDescriptorSet
          sets[0] = pyramid.ComputeSourceSet(int32(m))
          sets[1] = pyramid.ComputeDestSet(int32(m))
          dispatch.vkCmdBindDescriptorSets(
            commandBuffer,
            VkConstants.VK_PIPELINE_BIND_POINT_COMPUTE,
            mipLayout,
            0u,
            2u,
            &sets[0],
            0u,
            nil)
          var mipPush = BackdropMipPushConstants{
            dstSize_x: dstMipExt.width,
            dstSize_y: dstMipExt.height,
            invSrcSize_x: 1.0F / float32(srcMipExt.width),
            invSrcSize_y: 1.0F / float32(srcMipExt.height),
            srcMaxUv_x: (float32(srcValidW) - 0.5F) / float32(srcMipExt.width),
            srcMaxUv_y: (float32(srcValidH) - 0.5F) / float32(srcMipExt.height),
          }
          dispatch.vkCmdPushConstants(
            commandBuffer,
            mipLayout,
            uint32(VkConstants.VK_SHADER_STAGE_COMPUTE_BIT),
            0u,
            24u,
            *void(&mipPush))
          dispatch.vkCmdDispatch(
            commandBuffer,
            (dstDispatchW + 7u) / 8u,
            (dstDispatchH + 7u) / 8u,
            1u)
          pyramid.TransitionMip(
            commandBuffer,
            m + 1u,
            VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
            VkConstants.VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT | VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT,
            VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT)
          m++
        }
      }
      var tailMip = activeMips
      while tailMip < pyramid.MipLevels {
        pyramid.TransitionMip(
          commandBuffer,
          tailMip,
          VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
          VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT,
          VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT)
        tailMip++
      }

      EndLayerTimestamp(
        effectHandle,
        activeMips > 1u
          ? VkConstants.VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT
          : VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT)

      if let parent = currentTarget {
        parent.TransitionToColorAttachment(commandBuffer)
        BeginLayerRendering(commandBuffer, physicalExtent, parent.ImageView, true)
      } else {
        TransitionRootToColorAttachment(commandBuffer)
        let clip = clipStack[0]
        BeginRendering(commandBuffer, VkRect2D{
          offset: VkOffset2D{ x: clip.Left, y: clip.Top },
          extent: VkExtent2D{ width: uint32(clip.Right - clip.Left), height: uint32(clip.Bottom - clip.Top) },
        }, rootImageView, true)
      }
      SetLayerViewport(commandBuffer)
      SetScissor(commandBuffer, clipStack[clipDepth - 1])
      activePipeline = VkPipeline.Null
      EnsureDescriptorLayout(VkPipelineLayout.Null)
      boundBackdropPyramid = nil
      pathDescriptorBound = false
      strokeDescriptorBound = false
      textDescriptorBound = false
      textAtlasId = ResourceId{}

      activeBackdropPyramid = pyramid
      dirtyRectsSincePyramidGrab.Clear()
      if currentTarget == nil && pool.LayerResolutionShift == 0 {
        let damageCoversGrab = !activePartialFlag
          || (activeDamageClip.Left <= grabClip.Left && activeDamageClip.Top <= grabClip.Top
              && activeDamageClip.Right >= grabClip.Right && activeDamageClip.Bottom >= grabClip.Bottom)
        if damageCoversGrab {
          for item in capturedBlurRecords {
            pyramid.RecordRetainedBlur(item)
          }
        }
      }
      return pyramid
    }

  private func EmitBackdropBlurDraw(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    value BackdropBlurRecord,
    frame SceneFrame) {
      ValidateBounds(value.Bounds)
      ValidateOpacity(value.Opacity)
      if value.Bounds.IsEmpty { return }
      let shiftDivisor = float32(1 << (layerPool?.LayerResolutionShift ?? 0))
      let sigmaX = value.Sigma * textFrameScaleX / shiftDivisor
      let sigmaY = value.Sigma * textFrameScaleY / shiftDivisor

      var primitive = VulkanPrimitiveGpuRecord{}
      FillTransform(&primitive, value.Bounds, PrimitiveTransform{ A: 1.0F, D: 1.0F }, extent)
      primitive.radii_x = value.Opacity
      primitive.radii_y = sigmaX
      primitive.radii_z = sigmaY
      primitive.stopPositions_x = float32(physicalExtent.width) / float32(activeExtent.width)
      primitive.stopPositions_y = float32(physicalExtent.height) / float32(activeExtent.height)
      primitive.stopPositions_z = value.Bounds.X - currentOriginX
      primitive.stopPositions_w = value.Bounds.Y - currentOriginY

      if primitivePrepass {
        primitive.radii_w = float32(ComputeBackdropMaxMipLevel(
          sigmaX, sigmaY, VulkanBackdropMipPyramid.MaxMipLevels))
        WritePrepassRecord(*void(&primitive))
        return
      }
      let pyramid = ResolveBackdropPyramidForDraw(commandBuffer, extent, value, frame)
      primitive.radii_w = float32(ComputeBackdropMaxMipLevel(sigmaX, sigmaY, pyramid.ActiveMipLevels))
      let layout = primitivePipelines.BackdropBlurPipelineLayout
      let pipeline = primitivePipelines.BackdropBlurPipeline
      if !Object.ReferenceEquals(boundBackdropPyramid, pyramid) || boundDescriptorLayout != layout {
        FlushPendingPrimitiveDraw(commandBuffer)
        EnsureDescriptorLayout(layout)
        var descriptorSet = pyramid.FragmentDescriptorSet
        dispatch.vkCmdBindDescriptorSets(
          commandBuffer,
          VkConstants.VK_PIPELINE_BIND_POINT_GRAPHICS,
          layout,
          0u,
          1u,
          &descriptorSet,
          0u,
          nil)
        recordDescriptorChangeCount++
        var push = BackdropBlurPushConstants{
          grabRect_x: pyramid.GrabOriginX,
          grabRect_y: pyramid.GrabOriginY,
          grabRect_z: float32(pyramid.ContentExtent.width)
            / (float32(pyramid.Extent.width) * float32(pyramid.GrabLogicalWidth)),
          grabRect_w: float32(pyramid.ContentExtent.height)
            / (float32(pyramid.Extent.height) * float32(pyramid.GrabLogicalHeight)),
          pyramidScale_x: float32(pyramid.ContentExtent.width) / float32(pyramid.Extent.width),
          pyramidScale_y: float32(pyramid.ContentExtent.height) / float32(pyramid.Extent.height),
          pyramidScale_z: 1.0F / float32(pyramid.Extent.width),
          pyramidScale_w: 1.0F / float32(pyramid.Extent.height),
        }
        dispatch.vkCmdPushConstants(
          commandBuffer,
          layout,
          uint32(VkConstants.VK_SHADER_STAGE_FRAGMENT_BIT),
          0u,
          32u,
          *void(&push))
        boundBackdropPyramid = pyramid
      }
      BindPrimitiveAndDraw(commandBuffer, pipeline, layout, *void(&primitive), 1u)
    }

  private func BlurBackdrop(
    commandBuffer VkCommandBuffer,
    record LayerRecord,
    frame SceneFrame,
    captured VulkanOffscreenLayerTarget?,
    preserveCaptured bool = false,
    destination VulkanOffscreenLayerTarget? = nil
  ) VulkanOffscreenLayerTarget? {
    let radius = BackdropBlurRadius(record, frame)
    if radius <= 0.0F || (layerPool?.LayerResolutionShift ?? 0) > 0 {
      return captured
    }
    let blur = backdropBlurEffect ?? ShaderEffect(ShaderEffectProgram.LoadEmbedded("filtered_backdrop.goo-effect"))
    backdropBlurEffect = blur
    let sigma = Vector2(radius * textFrameScaleX, radius * textFrameScaleY)
    let paddingX = MathF.Ceiling(sigma.X * 3.0F)
    let paddingY = MathF.Ceiling(sigma.Y * 3.0F)
    let paddedWidth = record.ExtentWidth + uint32(paddingX) * 2u
    let paddedHeight = record.ExtentHeight + uint32(paddingY) * 2u
    var extent = VkExtent2D{width: paddedWidth, height: paddedHeight}
    let identity = Vector4(0.0F, 0.0F, 1.0F, 1.0F)
    var mapping = Vector4(-paddingX / float32(record.ExtentWidth), -paddingY / float32(record.ExtentHeight),
      float32(paddedWidth) / float32(record.ExtentWidth), float32(paddedHeight) / float32(record.ExtentHeight))
    let parentExtent = activeExtent
    let parentPhysicalExtent = physicalExtent
    guard let pool = layerPool else {
      throw InvalidOperationException("Vulkan layer pool is unavailable")
    }
    var source = captured
    let timestamp = BeginLayerTimestamp(
      VulkanDiagnosticTimestampStage.Effects,
      VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
    try {
      var scale = Vector2.One
      var variance = Vector2.Zero
      while extent.width > 1u || extent.height > 1u {
        let nextWidth = (extent.width + 1u) / 2u
        let nextHeight = (extent.height + 1u) / 2u
        let nextScale = Vector2(float32(paddedWidth) / float32(nextWidth),
          float32(paddedHeight) / float32(nextHeight))
        let nextVariance = variance + 1.25F * scale * scale
        let interpolation = (nextScale * nextScale + Vector2(0.5F)) / 6.0F
        let downX = extent.width > 1u && nextVariance.X + interpolation.X <= 0.81F * sigma.X * sigma.X
        let downY = extent.height > 1u && nextVariance.Y + interpolation.Y <= 0.81F * sigma.Y * sigma.Y
        if !downX && !downY { break }
        if downX {
          extent.width = nextWidth
          scale.X = nextScale.X
          variance.X = nextVariance.X
        }
        if downY {
          extent.height = nextHeight
          scale.Y = nextScale.Y
          variance.Y = nextVariance.Y
        }
        let target = RenderBackdropBlurPass(commandBuffer, extent, source, blur,
          Vector4(downX ? 1.0F: 0.0F, downY ? 1.0F: 0.0F, 2.0F, 0.0F), mapping)
        if !primitivePrepass && target == nil { return captured }
        if let previous = source {
          if previous != captured { pool.ReleaseForReuse(previous) }
        }
        source = target
        mapping = identity
      }
      for axis in 0 ... 2 {
        let horizontal = axis == 0
        let requested = horizontal ? sigma.X: sigma.Y
        let dimension = horizontal ? extent.width: extent.height
        let axisScale = horizontal ? scale.X: scale.Y
        let axisVariance = horizontal ? variance.X: variance.Y
        let interpolationVariance = if axisScale > 1.0F { (axisScale * axisScale + 0.5F) / 6.0F } else { 0.0F }
        let residual = if dimension == 1u { 0.0F } else {
          MathF.Sqrt(MathF.Max(0.0F, requested * requested - axisVariance - interpolationVariance)) / axisScale
        }
        let target = RenderBackdropBlurPass(commandBuffer, extent, source, blur,
          Vector4(residual, residual, float32(axis), 0.0F), mapping)
        if !primitivePrepass && target == nil { return captured }
        if let previous = source {
          if previous != captured { pool.ReleaseForReuse(previous) }
        }
        source = target
        mapping = identity
      }
      let cropped = RenderBackdropBlurPass(commandBuffer,
        VkExtent2D{width: record.ExtentWidth, height: record.ExtentHeight}, source, blur,
        Vector4(0.0F, 0.0F, 4.0F, 0.0F),
        Vector4(paddingX / float32(paddedWidth), paddingY / float32(paddedHeight),
          float32(record.ExtentWidth) / float32(paddedWidth), float32(record.ExtentHeight) / float32(paddedHeight)),
        destination)
      if !primitivePrepass && cropped == nil { return captured }
      if let previous = source {
        if previous != captured { pool.ReleaseForReuse(previous) }
      }
      source = cropped
      if !preserveCaptured && (record.Flags & uint32(LayerRecordFlags.BorrowsParentBackdrop)) == 0u {
        if let target = captured { pool.ReleaseForReuse(target) }
      }
      let result = source
      source = nil
      return result
    } finally {
      EndLayerTimestamp(timestamp, VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
      activeExtent = parentExtent
      physicalExtent = parentPhysicalExtent
      if let target = source {
        if target != captured { pool.ReleaseForReuse(target) }
      }
    }
  }

  private func RenderBackdropBlurPass(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    source VulkanOffscreenLayerTarget?,
    blur ShaderEffect,
    parameter Vector4,
    mapping Vector4,
    destination VulkanOffscreenLayerTarget? = nil
  ) VulkanOffscreenLayerTarget? {
    let bounds = ConservativeBounds{
      X: currentOriginX, Y: currentOriginY,
      Width: float32(extent.width), Height: float32(extent.height),
    }
    let layer = LayerRecord{
      Bounds: bounds,
      ReferenceIndex: -1,
      OriginX: currentOriginX, OriginY: currentOriginY,
      ExtentWidth: extent.width, ExtentHeight: extent.height,
      Opacity: 1.0F,
    }
    let scale = if let sampled = source {
      Vector4(float32(sampled.ContentExtent.width) / float32(sampled.Extent.width),
        float32(sampled.ContentExtent.height) / float32(sampled.Extent.height), 0.0F, 0.0F)
    } else { Vector4.One }
    let effect = ShaderEffectRecord{Program: blur, Parameter0: parameter, Parameter1: mapping, Parameter2: scale}
    activeExtent = extent
    physicalExtent = extent
    if primitivePrepass {
      let previousForceZero = forceZeroScissor
      forceZeroScissor = true
      try {
        EmitShaderEffect(commandBuffer, extent, layer, nil, nil, effect, bounds)
      } finally {
        forceZeroScissor = previousForceZero
      }
      return nil
    }
    guard let pool = layerPool else {
      throw InvalidOperationException("Vulkan layer pool is unavailable")
    }
    guard let target = destination ?? pool.Acquire(extent.width, extent.height, completedLayerSerial,
      allowBucketAllocation: true) else { return nil }
    let previousForceZero = forceZeroScissor
    forceZeroScissor = true
    try {
      target.TransitionToColorAttachment(commandBuffer)
      BeginLayerRendering(commandBuffer, extent, target.ImageView, false)
      SetLayerViewport(commandBuffer)
      SetScissor(commandBuffer, FullClip())
      pool.RecordLayerPass(uint64(extent.width), uint64(extent.height))
      EmitShaderEffect(commandBuffer, extent, layer, source, nil, effect, bounds)
      FlushPendingPrimitiveDraw(commandBuffer)
      let endRendering = dispatch.vkCmdEndRendering
      endRendering(commandBuffer)
      target.TransitionToShaderRead(commandBuffer)
      return target
    } catch (error Exception) {
      pool.ReleaseForReuse(target)
      rethrow
    } finally {
      forceZeroScissor = previousForceZero
    }
  }
}
