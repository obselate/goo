package Goo

import System
import System.Collections.Generic

internal data struct SceneEffectCapture {
  internal var Layer int32
  internal var BlurIndex int32
  internal var Bounds ConservativeBounds
  internal var Backdrop bool
  internal var DrawOrdinal int32
}

internal partial class VulkanSceneCompiler {
  private var partialRedrawSafe bool
  private var retainedUnsupportedContent bool
  private var hasCompiledFrame bool
  private var prevViewportBounds ConservativeBounds
  private var prevBackgroundDrawn bool
  private var prevBackgroundColor uint32
  private var prevOverlayVisible bool
  private var prevOverlayBounds ConservativeBounds
  private var prevOverlayDigest uint64
  private var retainedTextHitCount uint64
  private var retainedTextRebuildCount uint64
  private var retainedTextFallbackCount uint64
  private var retainedTextInvalidationCount uint64
  private var damageJournal VulkanSceneDamageJournal? = nil
  private var damageClosureBounds ConservativeBounds
  private var damageClosureFirstDraw int32
  private let effectCaptures List[SceneEffectCapture] = List[SceneEffectCapture]()
  private let grownChunkBounds List[ConservativeBounds] = List[ConservativeBounds]()

  internal prop RetainedTextHitCount uint64{ get -> retainedTextHitCount }
  internal prop RetainedTextRebuildCount uint64{ get -> retainedTextRebuildCount }
  internal prop RetainedTextFallbackCount uint64{ get -> retainedTextFallbackCount }
  internal prop RetainedTextInvalidationCount uint64{ get -> retainedTextInvalidationCount }

  private func IncrementRetainedTextCounter(ref value uint64) {
    if value != uint64.MaxValue {
      value++
    }
  }

  internal func InitializeRetention(capacity int32) {
    let journalCapacity = capacity < 32 ? 32 : capacity * 2
    damageJournal = VulkanSceneDamageJournal(journalCapacity)
  }

  internal func BuildDamage(appliedVersion uint64, currentVersion uint64,
    scaleX float32, scaleY float32, extentWidth uint32, extentHeight uint32,
    out region VulkanDamageRegion, out fullRedraw bool) bool{
      guard let journal = damageJournal else {
        region = VulkanDamageRegion{}
        fullRedraw = true
        return true
      }
      let tracked = journal.BuildSince(appliedVersion, currentVersion, scaleX, scaleY,
        extentWidth, extentHeight, out region, out fullRedraw)
      if !partialRedrawSafe {
        region = VulkanDamageRegion{
          X: 0,
          Y: 0,
          Width: int32(extentWidth),
          Height: int32(extentHeight),
        }
        fullRedraw = true
        return true
      }
      return tracked
    }

  private func ExactFloat(left float32, right float32) bool ->
    BitConverter.SingleToInt32Bits(left) == BitConverter.SingleToInt32Bits(right)

  private func ExactBounds(left ConservativeBounds, right ConservativeBounds) bool ->
    ExactFloat(left.X, right.X) && ExactFloat(left.Y, right.Y)
      && ExactFloat(left.Width, right.Width) && ExactFloat(left.Height, right.Height)

  private func RootCoversBackgroundEligible(node Node, bounds ConservativeBounds) bool ->
    (node.Kind == NodeKind.Container || node.Kind == NodeKind.Button)
      && !bounds.IsEmpty
      && finiteVulkanSceneValue(node.BackgroundColor.R)
      && finiteVulkanSceneValue(node.BackgroundColor.G)
      && finiteVulkanSceneValue(node.BackgroundColor.B)
      && finiteVulkanSceneValue(node.BackgroundColor.A)
      && node.BackgroundColor.A >= 1.0F
      && node.BackgroundGradient == nil
      && !node.HasBackgroundImageState
      && !node.HasOutlineState
      && boxShadowCount(node.BoxShadows) == 0
      && !node.HasClipPath
      && node.OverflowX == Overflow.Visible
      && node.OverflowY == Overflow.Visible
      && !node.HasTransformState
      && !node.HasVisualTransform
      && node.BlendMode == BlendMode.Normal
      && !styleMaskHas(node.AppliedMask, StyleField.ShaderEffect)
      && node.BackdropBlur <= 0.0F
      && !HasBorderWidth(node, bounds)

  private func TransformKey(value PrimitiveTransform) uint64 {
    var key = 1469598103934665603uL
    key = (key ^ uint64(uint32(BitConverter.SingleToInt32Bits(value.A)))) * 1099511628211uL
    key = (key ^ uint64(uint32(BitConverter.SingleToInt32Bits(value.B)))) * 1099511628211uL
    key = (key ^ uint64(uint32(BitConverter.SingleToInt32Bits(value.C)))) * 1099511628211uL
    key = (key ^ uint64(uint32(BitConverter.SingleToInt32Bits(value.D)))) * 1099511628211uL
    key = (key ^ uint64(uint32(BitConverter.SingleToInt32Bits(value.TX)))) * 1099511628211uL
    return (key ^ uint64(uint32(BitConverter.SingleToInt32Bits(value.TY)))) * 1099511628211uL
  }

  private func GrowJournalDamage(bounds ConservativeBounds, firstDraw int32) ConservativeBounds {
    if (frame.LayerCount == 0 && frame.BackdropBlurCount == 0) || bounds.IsEmpty { return bounds }
    if !damageClosureBounds.IsEmpty && firstDraw >= damageClosureFirstDraw
      && bounds.X >= damageClosureBounds.X && bounds.Y >= damageClosureBounds.Y
      && bounds.Right <= damageClosureBounds.Right && bounds.Bottom <= damageClosureBounds.Bottom {
        return bounds
      }
    damageClosureBounds = GrowDamageToEffectLayers(bounds, firstDraw)
    damageClosureFirstDraw = firstDraw
    return damageClosureBounds
  }

  private func CollectEffectCaptures() {
    effectCaptures.Clear()
    for index in 0 ... frame.LayerCount {
      if frame.Layers[index].EffectIndex < 0 { continue }
      let layer = frame.Layer(index)
      let program = frame.ShaderEffects[layer.EffectIndex].Program
      if program?.SourceIndependent == true { continue }
      effectCaptures.Add(SceneEffectCapture{
        Layer: index,
        BlurIndex: -1,
        Bounds: ConservativeBounds{
          X: layer.OriginX,
          Y: layer.OriginY,
          Width: float32(layer.ExtentWidth),
          Height: float32(layer.ExtentHeight),
        },
        Backdrop: false,
        DrawOrdinal: layer.DrawOrdinal,
      })
    }
    for index in 0 ... frame.BackdropBlurCount {
      let blur = frame.BackdropBlur(index)
      effectCaptures.Add(SceneEffectCapture{
        Layer: -1,
        BlurIndex: index,
        Bounds: ConservativeBounds{
          X: blur.OriginX,
          Y: blur.OriginY,
          Width: float32(blur.ExtentWidth),
          Height: float32(blur.ExtentHeight),
        },
        Backdrop: true,
        DrawOrdinal: blur.DrawOrdinal,
      })
    }
  }

  private func GrowDamageToEffectLayers(bounds ConservativeBounds, firstDraw int32) ConservativeBounds{
    if effectCaptures.Count == 0 || bounds.IsEmpty { return bounds }
    var result = bounds
    var grown = true
    while grown {
      grown = false
      for capture in effectCaptures {
        if capture.Backdrop && capture.DrawOrdinal < firstDraw { continue }
        if !IntersectBounds(result, capture.Bounds).IsEmpty {
          let expanded = unionVulkanSceneBounds(result, capture.Bounds)
          if !ExactBounds(result, expanded) {
            result = expanded
            grown = true
          }
        }
      }
    }
    return result
  }

  private func UpdateBackdropVersions() {
    grownChunkBounds.Clear()
    let hasEffects = effectCaptures.Count != 0
    var lastTransformIdx int32 = -2
    var lastTransform = PrimitiveTransform{ A: 1.0F, D: 1.0F }
    var lastTransformKey uint64 = 0uL
    for index in 0 ... frame.ChunkCount {
      let transformIdx = frame.Chunks[index].TransformIndex
      let hasTextBounds = !frame.Chunks[index].TextBounds.IsEmpty
      if transformIdx == -1 && !hasTextBounds { continue }
      var bounds = frame.Chunks[index].Bounds
      if transformIdx != -1 && !bounds.IsEmpty {
        if transformIdx != lastTransformIdx {
          lastTransform = ResolveCompilerFrameTransform(transformIdx, true)
          if hasEffects { lastTransformKey = TransformKey(lastTransform) }
          lastTransformIdx = transformIdx
        }
        bounds = TransformCompilerBounds(bounds, lastTransform).Inflate(1.0F)
        if hasEffects { frame.Chunks[index].TransformKey = lastTransformKey }
      }
      if hasTextBounds {
        let scroll = frame.ScrollOffset(transformIdx)
        let tb = ConservativeBounds{
          X: frame.Chunks[index].TextBounds.X - scroll.X,
          Y: frame.Chunks[index].TextBounds.Y - scroll.Y,
          Width: frame.Chunks[index].TextBounds.Width,
          Height: frame.Chunks[index].TextBounds.Height,
        }
        bounds = bounds.IsEmpty ? tb : unionVulkanSceneBounds(bounds, tb)
      }
      frame.Chunks[index].Bounds = bounds
    }
    if !hasEffects { return }
    for capture in effectCaptures {
      if !capture.Backdrop { continue }
      var version = PathHashOffset
      for chunkIndex in 0 ... frame.ChunkCount {
        let chunk = frame.Chunks[chunkIndex]
        if chunk.FirstDraw >= capture.DrawOrdinal { break }
        if chunkIndex == grownChunkBounds.Count {
          grownChunkBounds.Add(GrowDamageToEffectLayers(chunk.Bounds, chunk.FirstDraw))
        }
        if !IntersectBounds(grownChunkBounds[chunkIndex], capture.Bounds).IsEmpty {
          version = (version ^ chunk.OwnerId) * PathHashPrime
          version = (version ^ chunk.ContentKey) * PathHashPrime
          version = (version ^ chunk.TransformKey) * PathHashPrime
        }
      }
      if capture.BlurIndex >= 0 {
        frame.BackdropBlurs[capture.BlurIndex].BackdropVersion = version | 1uL
      } else if capture.Layer >= 0 {
        frame.Layers[capture.Layer].BackdropVersion = version | 1uL
      }
    }
  }

  private func FinalizeCompileDamage(
    viewport ConservativeBounds,
    background Color,
    overlayStartChunk int32) {
      guard let journal = damageJournal else {
        throw InvalidOperationException("Vulkan scene damage journal is unavailable")
      }
      paintCache.EndCompile()
      CollectEffectCaptures()
      damageClosureBounds = ConservativeBounds{}
      damageClosureFirstDraw = 0

      let packedBg = background.ToPackedRgba()
      let backgroundChanged = hasCompiledFrame
        && (prevBackgroundDrawn != backgroundDrawn || (backgroundDrawn && prevBackgroundColor != packedBg))
      let viewportChanged = !hasCompiledFrame || !ExactBounds(prevViewportBounds, viewport)
      let unsupportedContent = unsupportedNodeCount != 0 || unsupportedPrimitiveCount != 0
      partialRedrawSafe = hasCompiledFrame && !viewportChanged && !retainedUnsupportedContent && !unsupportedContent
      let forceFullRedraw = !partialRedrawSafe

      var overlayVisible = false
      var overlayBounds = ConservativeBounds{}
      var overlayDigest = PathHashOffset
      if overlayStartChunk < frame.ChunkCount {
        for chunkIdx in overlayStartChunk ... frame.ChunkCount {
          let chunk = frame.Chunks[chunkIdx]
          let clipped = IntersectBounds(chunk.Bounds, viewport)
          if !clipped.IsEmpty {
            overlayBounds = overlayVisible ? unionVulkanSceneBounds(overlayBounds, clipped) : clipped
            overlayVisible = true
          }
          overlayDigest = (overlayDigest ^ chunk.ContentKey) * PathHashPrime
        }
      }
      let overlayChanged = overlayVisible != prevOverlayVisible
        || (overlayVisible && (!ExactBounds(overlayBounds, prevOverlayBounds) || overlayDigest != prevOverlayDigest))

      if textScene?.ResourceDeferred == true {
        // An aborted deferred compile mutated paintCache; invalidate baseline so the next rendered compile redraws cleanly.
        hasCompiledFrame = false
        lastCompileDamaged = false
        frameVersion = lastCommittedVersion
        UpdateBackdropVersions()
        return
      }

      let resourceRedraw = textScene?.RedrawRequired == true
        || imageScene?.RedrawRequired == true
      let fullRedrawRequired = forceFullRedraw || resourceRedraw

      let hasDamage = fullRedrawRequired || backgroundChanged || overlayChanged
        || paintCache.PendingDamageCount > 0

      if !hasDamage {
        lastCompileDamaged = false
        frameVersion = lastCommittedVersion
        UpdateBackdropVersions()
        return
      }

      let oldBackgroundDrawn = prevBackgroundDrawn
      let oldOverlayVisible = prevOverlayVisible
      let oldOverlayBounds = prevOverlayBounds

      lastCommittedVersion = frameVersion
      lastCompileDamaged = true
      hasCompiledFrame = true
      prevViewportBounds = viewport
      prevBackgroundDrawn = backgroundDrawn
      prevBackgroundColor = packedBg
      prevOverlayVisible = overlayVisible
      prevOverlayBounds = overlayBounds
      prevOverlayDigest = overlayDigest
      retainedUnsupportedContent = unsupportedContent

      journal.BeginVersion(frameVersion)
      if fullRedrawRequired {
        journal.MarkFullRedraw()
        journal.AddChange(ConservativeBounds{}, false, viewport, true)
      } else {
        if backgroundChanged {
          journal.AddChange(viewport, oldBackgroundDrawn, viewport, backgroundDrawn)
        }
        if overlayChanged {
          journal.AddChange(oldOverlayBounds, oldOverlayVisible, overlayBounds, overlayVisible)
        }
        for idx in 0 ... paintCache.PendingDamageCount {
          let ev = paintCache.PendingDamageAt(idx)
          let grownOld = ev.HasOld ? GrowJournalDamage(ev.OldBounds, ev.FirstDraw) : ConservativeBounds{}
          let grownNew = ev.HasNew ? GrowJournalDamage(ev.NewBounds, ev.FirstDraw) : ConservativeBounds{}
          journal.AddChange(grownOld, ev.HasOld, grownNew, ev.HasNew)
        }
      }
      journal.EndVersion()
      UpdateBackdropVersions()
    }
}
