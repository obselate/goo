package Goo

import System
import System.Collections.Generic

internal unsafe partial class VulkanPrimitiveRenderer {
  private const StagingKindOrdered uint8 = 0u
  private const StagingKindDirect uint8 = 1u
  private const StagingKindAuxStop uint8 = 2u
  private const StagingKindMultiStopGradient uint8 = 3u
  private const ChunkDigestBasis uint64 = 14695981039346656037uL
  private const ChunkDigestPrime uint64 = 1099511628211uL

  private var drawOrderStart []uint32 = [1]uint32
  private var drawDirectStart []int32 = [1]int32
  private var directDrawSlots []uint32 = [16]uint32
  private var directDrawSlotCount int32
  private var currentDirectCursor int32

  private var chunkStagingRecords []VulkanPrimitiveGpuRecord = [64]VulkanPrimitiveGpuRecord
  private var chunkStagingKinds []uint8 = [64]uint8
  private var chunkStagingCount int32
  private var chunkDrawStageStart []int32 = [64]int32
  private var chunkDrawStageEnd []int32 = [64]int32
  private var chunkEmitFastEligible bool
  private let chunkOwnerOccurrences Dictionary[uint64, int32] = Dictionary[uint64, int32](16)

  private func EnsureRetainedPlanCapacity(drawCount int32) {
    if drawCount < 0 || drawCount > Int32.MaxValue - 1 {
      throw ArgumentOutOfRangeException("draw count")
    }
    let needed = drawCount + 1
    if needed > drawOrderStart.Length {
      drawOrderStart = GrowArray(drawOrderStart, drawOrderStart.Length, needed, 8)
    }
    if needed > drawDirectStart.Length {
      drawDirectStart = GrowArray(drawDirectStart, drawDirectStart.Length, needed, 8)
    }
  }

  private func PrepareRetainedChunks(frame SceneFrame, extent VkExtent2D, scaleX float32, scaleY float32) {
    let _ = extent
    EnsureRetainedPlanCapacity(frame.DrawRefCount)
    directDrawSlotCount = 0
    chunkOwnerOccurrences.Clear()

    var expectedDraw int32 = 0
    for chunkIndex in 0 ... frame.ChunkCount {
      let chunk = frame.Chunks[chunkIndex]
      ValidateChunk(frame, chunk)
      if chunk.DrawCount > 0 {
        if chunk.FirstDraw != expectedDraw {
          throw InvalidOperationException("Vulkan scene draw reference is outside its chunk")
        }
        expectedDraw += chunk.DrawCount
      }
      if chunk.DrawCount == 0 { continue }

      let subOrdinal = if chunk.OwnerId == 0uL {
        chunkIndex
      } else if chunkOwnerOccurrences.TryGetValue(chunk.OwnerId, out var seen) {
        chunkOwnerOccurrences[chunk.OwnerId] = seen + 1
        seen
      } else {
        chunkOwnerOccurrences[chunk.OwnerId] = 1
        0
      }
      let key = RetainedChunkKey(chunk.OwnerId, subOrdinal)
      let digest = TryBuildFastChunkDigest(frame, chunk, scaleX, scaleY)

      if digest != 0uL && primitiveFrameData.TryReuseChunk(key, digest, out var cached) && cached != nil {
        let entry = cached
        let perDraw = entry.PerDrawOrderCounts!!
        var localCursor int32 = 0
        for i in 0 ... chunk.DrawCount {
          let drawIdx = chunk.FirstDraw + i
          drawOrderStart[drawIdx] = uint32(primitiveFrameData.OrderWordCount)
          drawDirectStart[drawIdx] = directDrawSlotCount
          let count = perDraw[i]
          if count > 0 {
            if !entry.HasAuxiliary {
              primitiveFrameData.AppendOrderRange(entry.FirstSlot + localCursor, count)
            } else {
              let offsets = entry.OrderLocalOffsets!!
              for k in 0 ... count {
                primitiveFrameData.AppendOrderSlot(uint32(entry.FirstSlot + offsets[localCursor + k]))
              }
            }
            localCursor += count
          }
        }
        primitiveFrameData.RecordRetainedChunkCount(entry.RecordCount)
        continue
      }

      if chunk.DrawCount > chunkDrawStageStart.Length {
        chunkDrawStageStart = GrowArray(chunkDrawStageStart, 0, chunk.DrawCount, 64)
        chunkDrawStageEnd = GrowArray(chunkDrawStageEnd, 0, chunk.DrawCount, 64)
      }
      chunkStagingCount = 0
      chunkEmitFastEligible = digest != 0uL
      for i in 0 ... chunk.DrawCount {
        let drawIdx = chunk.FirstDraw + i
        currentDrawOrdinal = uint32(drawIdx)
        activeDrawIndex = drawIdx
        activeDrawChunkIndex = chunkIndex
        let stageStart = chunkStagingCount
        ProcessDraw(VkCommandBuffer.Null, frame.DrawRefs[drawIdx], frame)
        chunkDrawStageStart[i] = stageStart
        chunkDrawStageEnd[i] = chunkStagingCount
      }

      if chunkStagingCount == 0 {
        primitiveFrameData.RemoveChunk(key)
        for i in 0 ... chunk.DrawCount {
          let drawIdx = chunk.FirstDraw + i
          drawOrderStart[drawIdx] = uint32(primitiveFrameData.OrderWordCount)
          drawDirectStart[drawIdx] = directDrawSlotCount
        }
        continue
      }

      let entry = primitiveFrameData.CommitChunkRecords(
        key, chunkStagingRecords, chunkStagingKinds, chunkStagingCount,
        digest, chunkEmitFastEligible, false, out var firstSlot
      )
      primitiveFrameData.RecordRetainedChunkCount(chunkStagingCount)

      var hasAux = false
      var totalOrdered int32 = 0
      for k in 0 ... chunkStagingCount {
        let sk = chunkStagingKinds[k]
        if sk == StagingKindOrdered || sk == StagingKindMultiStopGradient {
          totalOrdered++
        } else if sk == StagingKindAuxStop {
          hasAux = true
        }
      }

      var perDraw ([]int32)? = nil
      var orderOffsets ([]int32)? = nil
      if chunkEmitFastEligible {
        perDraw = entry.PerDrawOrderCounts
        if perDraw == nil || perDraw.Length < chunk.DrawCount {
          perDraw = [chunk.DrawCount]int32
          entry.PerDrawOrderCounts = perDraw
        }
        entry.HasAuxiliary = hasAux
        if hasAux {
          orderOffsets = entry.OrderLocalOffsets
          if orderOffsets == nil || orderOffsets.Length < totalOrdered {
            orderOffsets = [totalOrdered]int32
            entry.OrderLocalOffsets = orderOffsets
          }
        } else {
          entry.OrderLocalOffsets = nil
        }
      }

      var orderOffsetCursor int32 = 0
      for i in 0 ... chunk.DrawCount {
        let drawIdx = chunk.FirstDraw + i
        drawOrderStart[drawIdx] = uint32(primitiveFrameData.OrderWordCount)
        drawDirectStart[drawIdx] = directDrawSlotCount
        var drawOrdered int32 = 0
        let sStart = chunkDrawStageStart[i]
        let sEnd = chunkDrawStageEnd[i]
        for k in sStart ... sEnd {
          let sk = chunkStagingKinds[k]
          let slot = uint32(firstSlot + k)
          if sk == StagingKindOrdered || sk == StagingKindMultiStopGradient {
            primitiveFrameData.AppendOrderSlot(slot)
            if hasAux && orderOffsets != nil {
              orderOffsets[orderOffsetCursor] = k
              orderOffsetCursor++
            }
            drawOrdered++
          } else if sk == StagingKindDirect {
            AppendDirectDrawSlot(slot)
          }
        }
        if perDraw != nil {
          perDraw[i] = drawOrdered
        }
      }
    }

    if expectedDraw != frame.DrawRefCount {
      throw InvalidOperationException("Vulkan scene draw reference is outside its chunk")
    }
    drawOrderStart[frame.DrawRefCount] = uint32(primitiveFrameData.OrderWordCount)
    drawDirectStart[frame.DrawRefCount] = directDrawSlotCount
  }

  private func TryBuildFastChunkDigest(frame SceneFrame, chunk SceneChunk, scaleX float32, scaleY float32) uint64 {
    if chunk.ContentKey == 0uL || chunk.OwnerId == 0uL || chunk.DrawCount <= 0
      || layerDepth > 0 || clipDepth != 1 || forceZeroScissor {
      return 0uL
    }
    var hash = ChunkDigestBasis
    hash = MixDigest(hash, chunk.ContentKey)
    hash = MixDigest(hash, uint64(chunk.DrawCount))
    hash = MixDigest(hash, uint64(uint32(BitConverter.SingleToInt32Bits(scaleX))))
    hash = MixDigest(hash, uint64(uint32(BitConverter.SingleToInt32Bits(scaleY))))

    var lastTransformIndex int32 = -2
    var hasPrimitiveDraw = false
    for i in 0 ... chunk.DrawCount {
      let drawRef = frame.DrawRefs[chunk.FirstDraw + i]
      let kind = drawRef.Kind
      if kind == SceneDrawKind.RectClipBegin || kind == SceneDrawKind.RectClipEnd
        || kind == SceneDrawKind.LayerBegin || kind == SceneDrawKind.LayerEnd
        || kind == SceneDrawKind.GeneratorEffect || kind == SceneDrawKind.BackdropBlur
        || kind == SceneDrawKind.CachedImage {
        return 0uL
      }
      if kind == SceneDrawKind.CachedTextSegment {
        continue
      }
      if kind == SceneDrawKind.Transform {
        RequireRecordIndex(drawRef.Index, frame.TransformCount, "transform index")
        let _ = ResolveContentTransform(frame, drawRef.Index)
        continue
      }
      hasPrimitiveDraw = true
      var transformIndex int32 = -1
      switch kind {
        case SceneDrawKind.SolidBox {
          RequireRecordIndex(drawRef.Index, frame.SolidBoxCount, "solid box index")
          let box = frame.SolidBoxes[drawRef.Index]
          transformIndex = box.TransformIndex
          if box.SnapToPixels {
            let scroll = ResolveScrollOffset(frame, transformIndex)
            if scroll.X != MathF.Truncate(scroll.X) || scroll.Y != MathF.Truncate(scroll.Y) {
              return 0uL
            }
          }
        }
        case SceneDrawKind.RoundedBox {
          RequireRecordIndex(drawRef.Index, frame.RoundedBoxCount, "rounded box index")
          transformIndex = frame.RoundedBoxes[drawRef.Index].TransformIndex
        }
        case SceneDrawKind.Underline {
          RequireRecordIndex(drawRef.Index, frame.UnderlineCount, "underline index")
          transformIndex = frame.Underlines[drawRef.Index].TransformIndex
        }
        case SceneDrawKind.PerEdgeBorder {
          RequireRecordIndex(drawRef.Index, frame.PerEdgeBorderCount, "border index")
          transformIndex = frame.PerEdgeBorders[drawRef.Index].TransformIndex
        }
        case SceneDrawKind.LinearGradient {
          RequireRecordIndex(drawRef.Index, frame.LinearGradientCount, "linear gradient index")
          transformIndex = frame.LinearGradients[drawRef.Index].TransformIndex
        }
        case SceneDrawKind.RadialGradient {
          RequireRecordIndex(drawRef.Index, frame.RadialGradientCount, "radial gradient index")
          transformIndex = frame.RadialGradients[drawRef.Index].TransformIndex
        }
        case SceneDrawKind.Shadow {
          RequireRecordIndex(drawRef.Index, frame.ShadowCount, "shadow index")
          let shadow = frame.Shadows[drawRef.Index]
          if shadow.MaskIndex >= 0 { return 0uL }
          transformIndex = shadow.TransformIndex
        }
        case SceneDrawKind.AnalyticPathBand {
          RequireRecordIndex(drawRef.Index, frame.AnalyticPathBandCount, "analytic path band index")
          let path = frame.AnalyticPathBands[drawRef.Index]
          if path.Stroke.Width > 0.0F { return 0uL }
          transformIndex = path.TransformIndex
          hash = MixDigest(hash, uint64(path.AtlasWordOffset))
          hash = MixDigest(hash, uint64(path.AtlasWordCount))
        }
        default {
          return 0uL
        }
      }
      hash = MixDigest(hash, uint64(drawRef.ClipChainId))
      if drawRef.ClipChainId > 0 && drawRef.ClipChainId < frame.ClipChainCount {
        hash = MixDigest(hash, frame.ClipChains[drawRef.ClipChainId].ContentKey)
      }
      if transformIndex != lastTransformIndex {
        lastTransformIndex = transformIndex
        let contentT = ResolveContentTransform(frame, transformIndex)
        let transformSlot = ResolveTransformSlotForIndex(frame, transformIndex)
        hash = MixDigest(hash, uint64(transformSlot))
        hash = MixDigest(hash, uint64(uint32(BitConverter.SingleToInt32Bits(contentT.A))))
        hash = MixDigest(hash, uint64(uint32(BitConverter.SingleToInt32Bits(contentT.B))))
        hash = MixDigest(hash, uint64(uint32(BitConverter.SingleToInt32Bits(contentT.C))))
        hash = MixDigest(hash, uint64(uint32(BitConverter.SingleToInt32Bits(contentT.D))))
        hash = MixDigest(hash, uint64(uint32(BitConverter.SingleToInt32Bits(contentT.TX))))
        hash = MixDigest(hash, uint64(uint32(BitConverter.SingleToInt32Bits(contentT.TY))))
      }
    }
    if !hasPrimitiveDraw { return 0uL }
    return hash == 0uL ? 1uL : hash
  }

  private func WritePrepassRecord(ref push VulkanPrimitiveGpuRecord, stagingKind uint8 = StagingKindOrdered) {
    push.transform0_w = BitConverter.UInt32BitsToSingle(ActiveScissorChainId())
    StagePrepassRecord(ref push, stagingKind)
  }

  private func StagePrepassRecord(ref push VulkanPrimitiveGpuRecord, stagingKind uint8) {
    if chunkStagingCount >= chunkStagingRecords.Length {
      let next = Math.Max(chunkStagingCount + 1, chunkStagingRecords.Length * 2)
      chunkStagingRecords = GrowArray(chunkStagingRecords, chunkStagingCount, next, 64)
      chunkStagingKinds = GrowArray(chunkStagingKinds, chunkStagingCount, next, 64)
    }
    chunkStagingRecords[chunkStagingCount] = push
    chunkStagingKinds[chunkStagingCount] = stagingKind
    chunkStagingCount++
  }

  private func AppendDirectDrawSlot(slot uint32) {
    if directDrawSlotCount >= directDrawSlots.Length {
      directDrawSlots = GrowArray(directDrawSlots, directDrawSlotCount, directDrawSlotCount + 1, 16)
    }
    directDrawSlots[directDrawSlotCount] = slot
    directDrawSlotCount++
  }

  private func NextDirectDrawSlot() uint32 {
    if currentDirectCursor < 0 || currentDirectCursor >= directDrawSlotCount {
      throw InvalidOperationException("Vulkan direct primitive slot cursor is out of range")
    }
    let slot = directDrawSlots[currentDirectCursor]
    currentDirectCursor++
    return slot
  }

  private func MixDigest(hash uint64, value uint64) uint64 -> (hash ^ value) * ChunkDigestPrime
}
