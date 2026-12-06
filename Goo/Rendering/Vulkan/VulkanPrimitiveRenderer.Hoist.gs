package Goo

import System

internal unsafe partial class VulkanPrimitiveRenderer {
  private var hoistedRecorded []bool = [0]bool
  private var hoistedEndTargets []VulkanOffscreenLayerTarget? = [0]VulkanOffscreenLayerTarget?
  private var hoistedEndRecords []LayerRecord = [0]LayerRecord
  private var rootPassTimestampActive bool
  private var preRootBackdropsDiscarded bool
  private var lastPreRootHoistedLayerCount int32

  internal prop LastPreRootHoistedLayerCount int32 { get -> lastPreRootHoistedLayerCount }

  private func EnsureHoistedCapacity(layerCount int32) {
    if hoistedRecorded.Length < layerCount {
      hoistedRecorded = [layerCount]bool
      hoistedEndTargets = [layerCount]VulkanOffscreenLayerTarget?
      hoistedEndRecords = [layerCount]LayerRecord
    }
    for i in 0 ... layerCount {
      hoistedRecorded[i] = false
      hoistedEndTargets[i] = nil
    }
  }

  private func IsHoistedRecorded(layerIndex int32) bool ->
    layerIndex >= 0 && layerIndex < hoistedRecorded.Length && hoistedRecorded[layerIndex]

  internal func RecordPreRootLayers(
    commandBuffer VkCommandBuffer,
    frame SceneFrame,
    extent VkExtent2D) VulkanPrimitiveRecordResult -> RecordPreRootLayers(commandBuffer, frame, extent,
      VulkanDamageRegion{
        X: 0,
        Y: 0,
        Width: int32(extent.width),
        Height: int32(extent.height),
      }, false)

  internal func RecordPreRootLayers(
    commandBuffer VkCommandBuffer,
    frame SceneFrame,
    extent VkExtent2D,
    damage VulkanDamageRegion,
    partial bool) VulkanPrimitiveRecordResult {
      lastPreRootHoistedLayerCount = 0
      rootPassTimestampActive = false
      preRootBackdropsDiscarded = false
      guard let pool = layerPool else { return VulkanPrimitiveRecordResult{} }
      if !pool.HasHoistedLayers || frame == nil || frame.LayerCount == 0 {
        return VulkanPrimitiveRecordResult{}
      }
      if disposed { throw ObjectDisposedException("VulkanPrimitiveRenderer") }
      if commandBuffer == VkCommandBuffer.Null { throw ArgumentException("Command buffer is null", "commandBuffer") }
      if extent.width == 0u || extent.height == 0u { throw ArgumentOutOfRangeException("extent") }
      if frame.ActiveChunk >= 0 { throw InvalidOperationException("Vulkan primitive renderer requires a closed scene frame") }
      if !primitivePrepared || primitiveFrameData.PreparedSlot != primitiveFrameSlot
        || textFrameData.PreparedSlot != primitiveFrameSlot {
          throw InvalidOperationException("Vulkan primitive and text frame data must be prepared before scene recording")
        }
      if rootCommandBuffer != commandBuffer || rootImage == VkImage.Null || rootImageView == VkImageView.Null {
        throw InvalidOperationException("Vulkan layer frame target was not configured")
      }
      if damage.IsEmpty || damage.X < 0 || damage.Y < 0
        || damage.Right > int32(extent.width) || damage.Bottom > int32(extent.height) {
          throw ArgumentOutOfRangeException("damage")
        }

      EnsureHoistedCapacity(frame.LayerCount)
      reuseBackdrops = partial
      activePartialFlag = partial
      activeBackdropPyramid = nil
      boundBackdropPyramid = nil
      dirtyRectsSincePyramidGrab.Clear()
      pool.DiscardBackdrops(frame, !partial)
      preRootBackdropsDiscarded = true
      layerDepth = 0
      currentTarget = nil
      currentOriginX = 0.0F
      currentOriginY = 0.0F
      activePipeline = VkPipeline.Null
      boundDescriptorLayout = VkPipelineLayout.Null
      clipDescriptorLayout = VkPipelineLayout.Null
      clipDescriptorBound = false
      clipDescriptorSlot = -1
      currentDrawOrdinal = 0u
      currentDrawClipChainId = 0
      forceZeroScissor = false
      primitiveRecordOrdinal = 0u
      ClearStageDescriptors()
      strokeDescriptorBound = false
      textInstanceDescriptorBound = false
      textInstanceDescriptorLayout = VkPipelineLayout.Null
      textInstanceDescriptorSlot = -1
      primitiveDescriptorBound = false
      primitiveDescriptorLayout = VkPipelineLayout.Null
      primitiveDescriptorSlot = -1
      recordPipelineChangeCount = 0uL
      recordDescriptorChangeCount = 0uL
      ResetPrimitiveBatching()

      let baseClip = PrimitiveClip{
        Left: damage.X,
        Top: damage.Y,
        Right: damage.Right,
        Bottom: damage.Bottom,
      }
      activeExtent = extent
      physicalExtent = extent
      clipStack[0] = baseClip
      activeDamageRegion = damage
      activeDamageClip = baseClip
      activeRectClipStack[0] = -1
      clipDepth = 1

      var drawIndex int32 = 0
      var chunkIndex int32 = 0
      var skippedLayerDepth int32 = 0
      while drawIndex < frame.DrawRefCount {
        while chunkIndex < frame.ChunkCount
          && drawIndex >= frame.Chunks[chunkIndex].FirstDraw + frame.Chunks[chunkIndex].DrawCount {
          chunkIndex = chunkIndex + 1
        }
        let reference = frame.DrawRefs[drawIndex]
        let kind = reference.Kind
        if skippedLayerDepth > 0 {
          if kind == SceneDrawKind.LayerBegin {
            skippedLayerDepth = skippedLayerDepth + 1
          } else if kind == SceneDrawKind.LayerEnd {
            skippedLayerDepth = skippedLayerDepth - 1
          }
        } else if layerDepth == 0 {
          if kind == SceneDrawKind.RectClipBegin {
            PushClip(reference.Index)
          } else if kind == SceneDrawKind.RectClipEnd {
            PopClip()
          } else if kind == SceneDrawKind.LayerBegin {
            if (partial && !LayerIntersectsDamage(frame, reference.Index, damage))
              || !pool.IsLayerHoisted(reference.Index) {
              skippedLayerDepth = 1
            } else {
              RequireRecordIndex(reference.Index, frame.LayerCount, "layer index")
              currentDrawOrdinal = uint32(drawIndex)
              activeDrawIndex = drawIndex
              activeDrawChunkIndex = chunkIndex
              currentDrawClipChainId = reference.ClipChainId
              primitiveRecordOrdinal = drawOrderStart[drawIndex]
              currentDirectCursor = drawDirectStart[drawIndex]
              BeginHoistedLayer(commandBuffer, frame.Layer(reference.Index), frame, reference.Index)
              hoistedRecorded[reference.Index] = true
              lastPreRootHoistedLayerCount++
            }
          }
        } else {
          currentDrawOrdinal = uint32(drawIndex)
          activeDrawIndex = drawIndex
          activeDrawChunkIndex = chunkIndex
          primitiveRecordOrdinal = drawOrderStart[drawIndex]
          currentDirectCursor = drawDirectStart[drawIndex]
          if layerDepth == 1 && kind == SceneDrawKind.LayerEnd {
            RequireRecordIndex(reference.Index, frame.LayerCount, "layer index")
            currentDrawClipChainId = reference.ClipChainId
            EndHoistedLayer(commandBuffer, frame.Layer(reference.Index), reference.Index)
          } else {
            if let hidden = HiddenRegion(reference, frame, drawIndex) {
              ProcessDrawAround(commandBuffer, reference, frame, hidden)
            } else {
              ProcessDraw(commandBuffer, reference, frame)
            }
            if activeBackdropPyramid != nil
              && kind != SceneDrawKind.BackdropBlur
              && kind != SceneDrawKind.Transform
              && kind != SceneDrawKind.RectClipBegin
              && kind != SceneDrawKind.RectClipEnd {
              let drawnBounds = if kind == SceneDrawKind.GeneratorEffect || kind == SceneDrawKind.LayerBegin {
                frame.Layer(reference.Index).Bounds
              } else if kind != SceneDrawKind.LayerEnd && chunkIndex < frame.ChunkCount {
                frame.Chunks[chunkIndex].Bounds
              } else { ConservativeBounds{} }
              AddDirtyRect(dirtyRectsSincePyramidGrab, drawnBounds)
            }
          }
        }
        drawIndex = drawIndex + 1
      }

      if clipDepth != 1 || layerDepth != 0 || currentTarget != nil {
        throw InvalidOperationException("Vulkan hoisted layer stack is not balanced")
      }
      ReleaseActiveBackdropPyramid()
      return VulkanPrimitiveRecordResult{
        drawCallCount: recordDrawCallCount,
        pipelineChangeCount: recordPipelineChangeCount,
        descriptorChangeCount: recordDescriptorChangeCount,
      }
    }

  private func BeginHoistedLayer(
    commandBuffer VkCommandBuffer,
    record LayerRecord,
    frame SceneFrame,
    layerIndex int32) {
      guard let pool = layerPool else {
        throw NotSupportedException("Vulkan layer pool is unavailable")
      }
      if layerDepth >= layerStates.Length {
        throw InvalidOperationException("Vulkan layer depth exceeded")
      }
      if record.ExtentWidth == 0u || record.ExtentHeight == 0u {
        throw ArgumentOutOfRangeException("layer extent")
      }
      let canonical = frame.Layers[layerIndex]
      let canonicalOriginX = canonical.ReferenceIndex >= 0
        ? frame.LayerCoverage[canonical.ReferenceIndex].CaptureOriginX : canonical.OriginX
      let canonicalOriginY = canonical.ReferenceIndex >= 0
        ? frame.LayerCoverage[canonical.ReferenceIndex].CaptureOriginY : canonical.OriginY
      let ditherOffsetX = record.OriginX - canonicalOriginX
      let ditherOffsetY = record.OriginY - canonicalOriginY
      let layerTarget = pool.AcquireLayer(layerIndex)
      pool.RecordLayerPass(uint64(record.ExtentWidth), uint64(record.ExtentHeight))
      layerTarget.TransitionToColorAttachment(commandBuffer, discardContents: true)
      let timestampHandle = BeginLayerTimestamp(
        VulkanDiagnosticTimestampStage.Offscreen,
        VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
      BeginLayerRendering(commandBuffer, layerTarget.ContentExtent, layerTarget.ImageView, false)
      PushLayerState(record, layerTarget, nil, layerTarget,
        ditherOffsetX, ditherOffsetY, layerTarget.ContentExtent, timestampHandle)
      if (record.Flags & uint32(LayerRecordFlags.ExpandedBackdropCapture)) != 0u {
        let clip = PrimitiveClip{
          Left: int32(MathF.Floor(record.Bounds.X - record.OriginX)),
          Top: int32(MathF.Floor(record.Bounds.Y - record.OriginY)),
          Right: int32(MathF.Ceiling(record.Bounds.Right - record.OriginX)),
          Bottom: int32(MathF.Ceiling(record.Bounds.Bottom - record.OriginY)),
        }
        clipStack[0] = clip
        for index in 1 ... clipDepth {
          clipStack[index] = Intersect(clipStack[index], clip)
        }
      } else if record.EffectIndex >= 0 {
        clipStack[0] = FullClip()
      }
      SetLayerViewport(commandBuffer)
      SetScissor(commandBuffer, clipStack[clipDepth - 1])
    }

  private func EndHoistedLayer(
    commandBuffer VkCommandBuffer,
    record LayerRecord,
    layerIndex int32) {
      if layerDepth != 1 {
        throw InvalidOperationException("Vulkan hoisted layer stack underflow")
      }
      let state = layerStates[0]
      if state.Record.OffscreenTargetId.Kind != record.OffscreenTargetId.Kind
        || state.Record.OffscreenTargetId.LogicalId != record.OffscreenTargetId.LogicalId
        || state.Record.OffscreenTargetId.Version != record.OffscreenTargetId.Version {
          throw InvalidOperationException("Vulkan hoisted layer record does not match layer stack")
        }
      FlushPendingPrimitiveDraw(commandBuffer)
      guard let target = state.Target else {
        throw InvalidOperationException("Vulkan hoisted layer target is unavailable")
      }
      dispatch.vkCmdEndRendering(commandBuffer)
      ClearSampledDescriptor()
      ReleaseActiveBackdropPyramid()
      EndLayerTimestamp(state.TimestampHandle, VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
      target.TransitionToShaderRead(commandBuffer)
      PopLayerState(state)
      hoistedEndTargets[layerIndex] = target
      hoistedEndRecords[layerIndex] = state.Record
    }

  private func CompositeHoistedLayer(
    commandBuffer VkCommandBuffer,
    record LayerRecord,
    frame SceneFrame,
    layerIndex int32) {
      if layerIndex < 0 || layerIndex >= hoistedEndTargets.Length {
        throw InvalidOperationException("Vulkan hoisted layer index is out of range")
      }
      guard let target = hoistedEndTargets[layerIndex] else {
        throw InvalidOperationException("Vulkan hoisted layer target is unavailable")
      }
      let savedRecord = hoistedEndRecords[layerIndex]
      hoistedEndTargets[layerIndex] = nil
      layerPool?.RecordLayerComposite(uint64(record.ExtentWidth), uint64(record.ExtentHeight))
      EmitLayer(commandBuffer, activeExtent, savedRecord, target, nil, frame, layerIndex)
      FlushPendingPrimitiveDraw(commandBuffer)
      if sampledTarget != nil { ClearSampledDescriptor() }
      layerPool?.ReleaseForReuse(target)
    }

  private func PauseActivePassTimestamp() {
    if primitivePrepass { return }
    if currentTarget != nil {
      if layerDepth > 0 && layerStates[layerDepth - 1].TimestampHandle >= 0 {
        EndLayerTimestamp(
          layerStates[layerDepth - 1].TimestampHandle,
          VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
        layerStates[layerDepth - 1].TimestampHandle = -1
      }
    } else if rootPassTimestampActive {
      if let state = timestampState {
        let _ = state.EndTimestampStage(
          rootCommandBuffer,
          timestampSlot,
          VulkanDiagnosticTimestampStage.Main,
          timestampContext)
      }
      rootPassTimestampActive = false
    }
  }

  private func ResumeActivePassTimestamp() {
    if primitivePrepass { return }
    if currentTarget != nil {
      if layerDepth > 0 {
        layerStates[layerDepth - 1].TimestampHandle = BeginLayerTimestamp(
          VulkanDiagnosticTimestampStage.Offscreen,
          VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
      }
    } else if timestampState != nil && !rootPassTimestampActive {
      let _ = BeginLayerTimestamp(
        VulkanDiagnosticTimestampStage.Main,
        VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
      rootPassTimestampActive = true
    }
  }
}
