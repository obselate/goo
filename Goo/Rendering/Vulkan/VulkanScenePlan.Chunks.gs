package Goo

import System
import System.Collections.Generic

internal partial class SceneFrame {
  internal func SetChunkRetainedMeta(chunkIndex int32, cachedHit bool, contentKey uint64, topologyKey uint64) {
    chunks[chunkIndex].CachedHit = cachedHit
    chunks[chunkIndex].ContentKey = contentKey
    chunks[chunkIndex].TopologyKey = topologyKey
  }

  internal func ChunkTopologyDigest(chunkIndex int32) uint64 {
    RequireClosedChunk()
    if chunkIndex < 0 || chunkIndex >= chunkCount {
      throw ArgumentOutOfRangeException("chunkIndex")
    }
    let chunk = chunks[chunkIndex]
    var hash = HashOffset
    hash = Mix(hash, uint64(chunk.DrawCount))
    hash = Mix(hash, uint64(chunk.ResourceCount))
    for index in chunk.FirstDraw ... chunk.FirstDraw + chunk.DrawCount {
      let reference = drawRefs[index]
      hash = Mix(hash, uint64(int32(reference.Kind)))
      hash = Mix(hash, uint64(reference.Flags))
      hash = Mix(hash, uint64(reference.ClipChainId))
    }
    for index in chunk.FirstResource ... chunk.FirstResource + chunk.ResourceCount {
      hash = Mix(hash, uint64(int32(resourceRefs[index].Kind)))
    }
    return hash
  }

  internal func ChunkContentDigest(chunkIndex int32) uint64 {
    RequireClosedChunk()
    if chunkIndex < 0 || chunkIndex >= chunkCount {
      throw ArgumentOutOfRangeException("chunkIndex")
    }
    let chunk = chunks[chunkIndex]
    var hash = HashOffset
    hash = HashBounds(hash, chunk.Bounds)
    hash = Mix(hash, uint64(chunk.DrawCount))
    hash = Mix(hash, uint64(chunk.ResourceCount))
    for index in chunk.FirstDraw ... chunk.FirstDraw + chunk.DrawCount {
      let reference = drawRefs[index]
      hash = Mix(hash, uint64(int32(reference.Kind)))
      hash = Mix(hash, uint64(reference.Flags))
      hash = HashClipChain(hash, reference.ClipChainId)
      hash = HashDrawContent(hash, reference)
    }
    for index in chunk.FirstResource ... chunk.FirstResource + chunk.ResourceCount {
      hash = HashResource(hash, resourceRefs[index])
    }
    return hash
  }

  internal func ClipChainContentDigest(chainId int32) uint64 -> HashClipChain(HashOffset, chainId)

  private func HashClipChain(hash uint64, chainId int32) uint64 {
    var result = Mix(hash, uint64(chainId))
    var cursor = chainId
    var steps int32 = 0
    while cursor > 0 && cursor < clipChainCount && steps < clipChainCount {
      let chain = clipChains[cursor]
      result = Mix(result, chain.ContentKey)
      result = Mix(result, uint64(chain.Flags))
      if chain.MaskIndex >= 0 && chain.MaskIndex < clipMaskCount {
        let mask = clipMasks[chain.MaskIndex]
        result = Mix(result, mask.ContentKey)
        result = Mix(result, uint64(mask.FillRule))
        result = Mix(result, mask.Encoding?.EncodingId ?? 0uL)
        result = Mix(result, mask.GeometryRevision)
        result = HashBounds(result, mask.Bounds)
        result = Mix(result, mask.AnalyticBox ? 1uL : 0uL)
        result = HashFloat(result, mask.RadiusTopLeft)
        result = HashFloat(result, mask.RadiusTopRight)
        result = HashFloat(result, mask.RadiusBottomRight)
        result = HashFloat(result, mask.RadiusBottomLeft)
        result = HashFloat(result, mask.ScaleX)
        result = HashFloat(result, mask.ScaleY)
        result = HashFloat(result, mask.TranslateX)
        result = HashFloat(result, mask.TranslateY)
        result = HashPathStroke(result, mask.Stroke)
        result = HashTransformIndex(result, mask.TransformIndex)
      }
      cursor = chain.ParentIndex
      steps = steps + 1
    }
    return result
  }

  internal func DrawContentDigest(reference DrawRef) uint64 ->
  HashClipChain(HashDrawContent(HashOffset, reference), reference.ClipChainId)

  private func HashDrawContent(hash uint64, reference DrawRef) uint64 {
    var result = hash
    switch reference.Kind {
      case SceneDrawKind.SolidBox {
        return HashSolidBox(result, solidBoxes[reference.Index])
      }
      case SceneDrawKind.RoundedBox {
        return HashRoundedBox(result, roundedBoxes[reference.Index])
      }
      case SceneDrawKind.PerEdgeBorder {
        let value = perEdgeBorders[reference.Index]
        result = HashBounds(result, value.Bounds)
        result = HashFloat(result, value.TopWidth)
        result = HashFloat(result, value.RightWidth)
        result = HashFloat(result, value.BottomWidth)
        result = HashFloat(result, value.LeftWidth)
        result = HashFloat(result, value.RadiusTopLeft)
        result = HashFloat(result, value.RadiusTopRight)
        result = HashFloat(result, value.RadiusBottomRight)
        result = HashFloat(result, value.RadiusBottomLeft)
        result = Mix(result, uint64(value.TopColor))
        result = Mix(result, uint64(value.RightColor))
        result = Mix(result, uint64(value.BottomColor))
        result = Mix(result, uint64(value.LeftColor))
        result = Mix(result, uint64(value.Style))
        result = Mix(result, value.ClipOwnsOuterCoverage ? 1uL : 0uL)
        return HashTransformIndex(result, value.TransformIndex)
      }
      case SceneDrawKind.LinearGradient {
        let value = linearGradients[reference.Index]
        result = HashBounds(result, value.Bounds)
        result = HashFloat(result, value.RadiusTopLeft)
        result = HashFloat(result, value.RadiusTopRight)
        result = HashFloat(result, value.RadiusBottomRight)
        result = HashFloat(result, value.RadiusBottomLeft)
        result = HashFloat(result, value.StartX)
        result = HashFloat(result, value.StartY)
        result = HashFloat(result, value.EndX)
        result = HashFloat(result, value.EndY)
        result = HashFloat(result, value.Opacity)
        result = HashGradientStops(result, value.StopStart, value.StopCount)
        return HashTransformIndex(result, value.TransformIndex)
      }
      case SceneDrawKind.RadialGradient {
        let value = radialGradients[reference.Index]
        result = HashBounds(result, value.Bounds)
        result = HashFloat(result, value.RadiusTopLeft)
        result = HashFloat(result, value.RadiusTopRight)
        result = HashFloat(result, value.RadiusBottomRight)
        result = HashFloat(result, value.RadiusBottomLeft)
        result = HashFloat(result, value.CenterX)
        result = HashFloat(result, value.CenterY)
        result = HashFloat(result, value.RadiusX)
        result = HashFloat(result, value.RadiusY)
        result = HashFloat(result, value.Opacity)
        result = HashGradientStops(result, value.StopStart, value.StopCount)
        return HashTransformIndex(result, value.TransformIndex)
      }
      case SceneDrawKind.CachedImage {
        return HashCachedImage(result, cachedImages[reference.Index])
      }
      case SceneDrawKind.CachedTextSegment {
        return HashCachedTextSegment(result, cachedTextSegments[reference.Index])
      }
      case SceneDrawKind.AnalyticPathBand {
        return HashAnalyticPathBand(result, analyticPathBands[reference.Index])
      }
      case SceneDrawKind.Transform {
        return HashTransform(result, transforms[reference.Index])
      }
      case SceneDrawKind.RectClipBegin {
        return HashRectClip(result, rectClips[reference.Index])
      }
      case SceneDrawKind.RectClipEnd {
        return HashRectClip(result, rectClips[reference.Index])
      }
      case SceneDrawKind.Shadow {
        return HashShadow(result, shadows[reference.Index])
      }
      case SceneDrawKind.Underline {
        return HashUnderline(result, underlines[reference.Index])
      }
      case SceneDrawKind.LayerBegin {
        return HashLayerContent(result, reference.Index)
      }
      case SceneDrawKind.LayerEnd {
        return HashLayerContent(result, reference.Index)
      }
      case SceneDrawKind.GeneratorEffect {
        return HashLayerContent(result, reference.Index)
      }
      case SceneDrawKind.BackdropBlur {
        return HashBackdropBlur(result, backdropBlurs[reference.Index])
      }
      default {
        return result
      }
    }
  }

  private func HashSolidBox(hash uint64, value SolidBoxRecord) uint64 {
    var result = HashBounds(hash, value.Bounds)
    result = Mix(result, uint64(value.Color))
    result = HashFloat(result, value.Opacity)
    result = Mix(result, value.SnapToPixels ? 1uL : 0uL)
    return HashTransformIndex(result, value.TransformIndex)
  }

  private func HashRoundedBox(hash uint64, value RoundedBoxRecord) uint64 {
    var result = HashBounds(hash, value.Bounds)
    result = HashFloat(result, value.RadiusTopLeft)
    result = HashFloat(result, value.RadiusTopRight)
    result = HashFloat(result, value.RadiusBottomRight)
    result = HashFloat(result, value.RadiusBottomLeft)
    result = HashFloat(result, value.OpaqueBorderWidth)
    result = HashFloat(result, value.OpaqueBorderHeight)
    result = Mix(result, uint64(value.Color))
    result = HashFloat(result, value.Opacity)
    return HashTransformIndex(result, value.TransformIndex)
  }

  private func HashCachedImage(hash uint64, value CachedImageRefRecord) uint64 {
    var result = HashBounds(hash, value.Bounds)
    result = HashResource(result, value.ImageId)
    result = HashResource(result, value.SamplerId)
    result = HashFloat(result, value.SourceX)
    result = HashFloat(result, value.SourceY)
    result = HashFloat(result, value.SourceWidth)
    result = HashFloat(result, value.SourceHeight)
    result = HashFloat(result, value.Opacity)
    result = Mix(result, uint64(value.Sampling))
    return HashTransformIndex(result, value.TransformIndex)
  }

  private func HashCachedTextSegment(hash uint64, value CachedTextSegmentRefRecord) uint64 {
    var result = HashBounds(hash, value.Bounds)
    result = Mix(result, value.SegmentId)
    result = Mix(result, value.SegmentVersion)
    result = Mix(result, uint64(value.GlyphCount))
    return HashTransformIndex(result, value.TransformIndex)
  }

  private func HashAnalyticPathBand(hash uint64, value AnalyticPathBandRecord) uint64 {
    var result = HashBounds(hash, value.Bounds)
    result = Mix(result, value.Encoding?.EncodingId ?? 0uL)
    result = Mix(result, value.GeometryRevision)
    result = Mix(result, uint64(value.AtlasWordCount))
    result = Mix(result, uint64(value.FillColor))
    result = Mix(result, uint64(value.FillRule))
    result = HashFloat(result, value.Opacity)
    result = HashFloat(result, value.ScaleX)
    result = HashFloat(result, value.ScaleY)
    result = HashFloat(result, value.TranslateX)
    result = HashFloat(result, value.TranslateY)
    result = HashPathStroke(result, value.Stroke)
    return HashTransformIndex(result, value.TransformIndex)
  }

  private func HashPathStroke(hash uint64, stroke PathStrokeStyle) uint64 {
    if stroke.Width <= 0.0F { return Mix(hash, 0uL) }
    var result = HashFloat(hash, stroke.Width)
    result = Mix(result, uint64(int32(stroke.Cap)))
    result = Mix(result, uint64(int32(stroke.Join)))
    result = HashFloat(result, stroke.MiterLimit)
    result = HashFloat(result, stroke.Start)
    result = HashFloat(result, stroke.End)
    if let dashes = stroke.Dashes {
      result = Mix(result, uint64(dashes.Intervals.Count))
      result = Mix(result, dashes.Revision)
      result = HashFloat(result, float32(dashes.Offset))
      for i in 0 ... dashes.Intervals.Count {
        result = HashFloat(result, float32(dashes.Intervals[i]))
      }
    }
    return result
  }

  private func HashTransform(hash uint64, value TransformRecord) uint64 {
    var result = HashFloat(hash, value.A)
    result = HashFloat(result, value.B)
    result = HashFloat(result, value.C)
    result = HashFloat(result, value.D)
    result = HashFloat(result, value.TX)
    result = HashFloat(result, value.TY)
    result = Mix(result, uint64(value.ParentIndex))
    result = Mix(result, uint64(value.Kind))
    result = Mix(result, value.ScrollOwnerId)
    result = HashFloat(result, value.ScrollPixelX)
    return HashFloat(result, value.ScrollPixelY)
  }

  private func HashRectClip(hash uint64, value RectClipRecord) uint64 {
    var result = HashBounds(hash, value.Bounds)
    result = HashTransformIndex(result, value.TransformIndex)
    return Mix(result, uint64(value.ParentIndex))
  }

  private func HashShadow(hash uint64, value ShadowRecord) uint64 {
    var result = HashBounds(hash, value.Bounds)
    result = HashFloat(result, value.RadiusTopLeft)
    result = HashFloat(result, value.RadiusTopRight)
    result = HashFloat(result, value.RadiusBottomRight)
    result = HashFloat(result, value.RadiusBottomLeft)
    result = HashFloat(result, value.OffsetX)
    result = HashFloat(result, value.OffsetY)
    result = HashFloat(result, value.Spread)
    result = HashFloat(result, value.Blur)
    result = Mix(result, uint64(value.Color))
    result = HashResource(result, value.MaskId)
    result = Mix(result, uint64(value.MaskIndex))
    result = Mix(result, value.Inset ? 1uL : 0uL)
    return HashTransformIndex(result, value.TransformIndex)
  }

  private func HashUnderline(hash uint64, value UnderlineRecord) uint64 {
    var result = HashBounds(hash, value.Bounds)
    result = HashFloat(result, value.Thickness)
    result = Mix(result, uint64(value.Color))
    result = Mix(result, uint64(value.Mode))
    return HashTransformIndex(result, value.TransformIndex)
  }

  private func HashTransformIndex(hash uint64, index int32) uint64 -> Mix(hash, uint64(index))

  private func HashBackdropBlur(hash uint64, value BackdropBlurRecord) uint64 {
    var result = HashBounds(hash, value.Bounds)
    result = HashBounds(result, value.PaintBounds)
    result = HashFloat(result, value.OriginX)
    result = HashFloat(result, value.OriginY)
    result = Mix(result, uint64(value.ExtentWidth))
    result = Mix(result, uint64(value.ExtentHeight))
    result = HashFloat(result, value.Opacity)
    result = HashFloat(result, value.Sigma)
    result = HashResource(result, value.OffscreenTargetId)
    return HashTransformIndex(result, value.TransformIndex)
  }

  private func HashLayerContent(hash uint64, index int32) uint64 {
    let value = layers[index]
    var result = HashBounds(hash, value.Bounds)
    if value.ReferenceIndex >= 0 {
      let coverage = layerCoverage[value.ReferenceIndex]
      result = HashBounds(result, coverage.Bounds)
      result = HashBounds(result, coverage.PaintBounds)
      result = HashFloat(result, coverage.CaptureOriginX)
      result = HashFloat(result, coverage.CaptureOriginY)
    }
    result = HashFloat(result, value.OriginX)
    result = HashFloat(result, value.OriginY)
    result = Mix(result, uint64(value.ExtentWidth))
    result = Mix(result, uint64(value.ExtentHeight))
    result = HashFloat(result, value.Opacity)
    result = Mix(result, uint64(value.BlendMode))
    result = HashResource(result, value.OffscreenTargetId)
    result = Mix(result, value.EffectProgramId)
    result = Mix(result, value.EffectVersion)
    result = Mix(result, uint64(value.EffectIndex))
    if value.EffectIndex >= 0 {
      let effect = shaderEffects[value.EffectIndex]
      result = HashFloat(result, effect.ElapsedSeconds)
      result = HashFloat(result, effect.BackdropBlur)
      result = HashVector4(result, effect.Parameter0)
      result = HashVector4(result, effect.Parameter1)
      result = HashVector4(result, effect.Parameter2)
      result = HashVector4(result, effect.Parameter3)
      result = HashVector4(result, effect.Parameter4)
      result = HashVector4(result, effect.Parameter5)
      result = HashVector4(result, effect.Parameter6)
      result = HashVector4(result, effect.Parameter7)
    }
    result = Mix(result, uint64(value.Flags))
    return HashTransformIndex(result, value.TransformIndex)
  }

  private func HashVector4(hash uint64, value System.Numerics.Vector4) uint64 {
    var result = HashFloat(hash, value.X)
    result = HashFloat(result, value.Y)
    result = HashFloat(result, value.Z)
    return HashFloat(result, value.W)
  }

  private func HashGradientStops(hash uint64, start int32, count int32) uint64 {
    var result = Mix(hash, uint64(start))
    result = Mix(result, uint64(count))
    for index in start ... start + count {
      let stop = gradientStops[index]
      result = HashFloat(result, stop.Offset)
      result = Mix(result, uint64(stop.Color))
    }
    return result
  }

  private func AddRectClip(value RectClipRecord, begin bool) int32 {
    RequireOpenChunk()
    ValidateTransformIndex(value.TransformIndex)
    ValidateRectClipParentIndex(value.ParentIndex)
    let index = AppendRecord(&rectClips, &rectClipCount, value)
    AppendDrawRef(DrawRef{
      Kind: begin ? SceneDrawKind.RectClipBegin : SceneDrawKind.RectClipEnd,
      Index: index,
      Flags: 0u,
      ClipChainId: 0,
    })
    return index
  }

  private func AddLayer(value LayerRecord, begin bool) int32 {
    RequireOpenChunk()
    ValidateLayer(value)
    ValidateTransformIndex(value.TransformIndex)
    let index = AppendRecord(&layers, &layerCount, value)
    layers[index].DrawOrdinal = drawRefCount
    AppendResourceIfValid(value.OffscreenTargetId)
    if value.EffectIndex >= 0 {
      AppendResourceIfValid(ResourceId{
        Kind: SceneResourceKind.Pipeline,
        LogicalId: value.EffectProgramId,
        Version: 1uL,
      })
    }
    AppendDrawRef(DrawRef{
      Kind: begin ? SceneDrawKind.LayerBegin : SceneDrawKind.LayerEnd,
      Index: index,
      Flags: 0u,
      ClipChainId: 0,
    })
    return index
  }

  internal func AddLayerCoverage(value VulkanSceneLayerCoverage) int32 {
    GrowLayerCoverage(layerCoverageCount + 1)
    let index = layerCoverageCount
    layerCoverage[index] = value
    layerCoverageCount++
    recordOperations++
    return index
  }

  internal func SetLayerCoverageNodeLimit(nodes int32) {
    layerCoverageLimit = int32(Math.Min(int64(Int32.MaxValue), int64(nodes) * 2L))
  }

  internal func TrimLayerCoverage(nodes int32) {
    SetLayerCoverageNodeLimit(nodes)
    if layerCoverageCount > layerCoverageLimit {
      throw InvalidOperationException("Layer coverage exceeds the live-node bound")
    }
    if layerCoverage.Length <= layerCoverageLimit {
      return
    }
    let replacement = layerCoverageLimit == 0
    ? Array.Empty[VulkanSceneLayerCoverage](): [layerCoverageLimit]VulkanSceneLayerCoverage
    Array.Copy(layerCoverage, replacement, layerCoverageCount)
    layerCoverage = replacement
  }

  private func GrowLayerCoverage(required int32) {
    if required > layerCoverageLimit {
      throw InvalidOperationException("Layer coverage exceeds the live-node bound")
    }
    if required <= layerCoverage.Length {
      return
    }
    let capacity = int32(
      Math.Min(
        int64(layerCoverageLimit),
        Math.Max(int64(required), Math.Max(8L, int64(layerCoverage.Length) * 2L))
      )
    )
    let replacement = [capacity]VulkanSceneLayerCoverage
    Array.Copy(layerCoverage, replacement, layerCoverageCount)
    layerCoverage = replacement
    growthOperations++
  }

  internal func AddLayerBackdropBounds(firstLayerId int32, capture ConservativeBounds) {
    let bounds = layerBackdropBounds ??= Dictionary[int32, ConservativeBounds]()
    var clipLayerId = firstLayerId
    while clipLayerId != 0 {
      let clipLayer = clipLayerId - 1
      bounds[clipLayer] = if bounds.TryGetValue(clipLayer, out var prior) {
        unionVulkanSceneBounds(prior, capture)
      } else { capture }
      clipLayerId = layers[clipLayer].ParentClipLayerId
    }
  }

  internal func Layer(index int32) LayerRecord {
    var value = PlaceLayer(index, layers[index])
    if value.EffectIndex < 0 &&
      (
      value.Bounds.X < value.OriginX || value.Bounds.Y < value.OriginY
      || value.Bounds.Right > value.OriginX + float32(value.ExtentWidth)
      || value.Bounds.Bottom > value.OriginY + float32(value.ExtentHeight)
    ) {
      let left = MathF.Max(value.Bounds.X, value.OriginX)
      let top = MathF.Max(value.Bounds.Y, value.OriginY)
      let right = MathF.Min(value.Bounds.Right, value.OriginX + float32(value.ExtentWidth))
      let bottom = MathF.Min(value.Bounds.Bottom, value.OriginY + float32(value.ExtentHeight))
      value.Bounds = ConservativeBounds{
        X: left,
        Y: top,
        Width: MathF.Max(0.0F, right - left),
        Height: MathF.Max(0.0F, bottom - top),
      }
    }
    let backdropBounds = layerBackdropBounds
    if (value.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u
      && backdropBounds != nil && backdropBounds.TryGetValue(index, out var capture) {
      let right = value.OriginX + float32(value.ExtentWidth)
      let bottom = value.OriginY + float32(value.ExtentHeight)
      if capture.X < value.OriginX || capture.Y < value.OriginY
        || capture.Right > right || capture.Bottom > bottom {
        value.Flags |= uint32(LayerRecordFlags.ExpandedBackdropCapture)
        value.OriginX = MathF.Min(value.OriginX, MathF.Floor(capture.X))
        value.OriginY = MathF.Min(value.OriginY, MathF.Floor(capture.Y))
        value.ExtentWidth = uint32(MathF.Max(right, MathF.Ceiling(capture.Right)) - value.OriginX)
        value.ExtentHeight = uint32(MathF.Max(bottom, MathF.Ceiling(capture.Bottom)) - value.OriginY)
      }
    }
    return value
  }

  private func ValidateLayer(value LayerRecord) {
    if value.ReferenceIndex < -1 || value.ReferenceIndex >= layerCoverageCount
    || (value.EffectIndex >= 0) != (value.ReferenceIndex >= 0) {
      throw ArgumentException("layer coverage reference is invalid")
    }
    if !value.OffscreenTargetId.IsValid
      || value.OffscreenTargetId.Kind != SceneResourceKind.OffscreenTarget{
        throw ArgumentException("layer target resource is invalid")
      }
    if value.ExtentWidth == 0u || value.ExtentHeight == 0u {
      throw ArgumentOutOfRangeException("layer extent")
    }
    if Single.IsNaN(value.OriginX) || Single.IsInfinity(value.OriginX)
      || Single.IsNaN(value.OriginY) || Single.IsInfinity(value.OriginY) {
        throw ArgumentException("layer origin")
      }
    if Single.IsNaN(value.Opacity) || Single.IsInfinity(value.Opacity)
      || value.Opacity < 0.0F || value.Opacity > 1.0F {
        throw ArgumentOutOfRangeException("layer opacity")
      }
    if value.BlendMode > uint32(int32(BlendMode.Luminosity)) {
      throw NotSupportedException("unknown layer blend mode")
    }
    if value.EffectIndex < -1 || value.EffectIndex >= shaderEffectCount {
      throw ArgumentOutOfRangeException("layer effect index")
    }
    if value.EffectIndex >= 0 {
      let effect = shaderEffects[value.EffectIndex]
      if effect.Program == nil || effect.ProgramId != value.EffectProgramId
        || effect.Version != value.EffectVersion{
          throw ArgumentException("layer effect identity is invalid")
        }
      let dataOffset = uint64(effect.DataWordOffset) * 4uL
      if effect.DataByteCount < 32
        || dataOffset + uint64(effect.DataByteCount) > uint64(shaderEffectDataCount) {
          throw ArgumentException("layer effect data is invalid")
        }
    } else if value.EffectProgramId != 0uL || value.EffectVersion != 0uL {
      throw ArgumentException("layer effect identity is unexpected")
    }
  }

  private func AppendDrawRef(value DrawRef) int32 {
    RequireOpenChunk()
    Grow[DrawRef](&drawRefs, drawRefCount, NextCount(drawRefCount))
    let index = drawRefCount
    drawRefs[index] = DrawRef{
      Kind: value.Kind,
      Index: value.Index,
      Flags: value.Flags,
      ClipChainId: activeClipChainId,
    }
    drawRefCount = NextCount(drawRefCount)
    drawReferenceOperations = drawReferenceOperations + 1uL
    return index
  }

  private func AppendResourceReference(value ResourceId) int32 {
    RequireOpenChunk()
    Grow[ResourceId](&resourceRefs, resourceRefCount, NextCount(resourceRefCount))
    let index = resourceRefCount
    resourceRefs[index] = value
    resourceRefCount = NextCount(resourceRefCount)
    resourceReferenceOperations = resourceReferenceOperations + 1uL
    return index
  }

  private func AppendResourceIfValid(value ResourceId) {
    if value.IsValid {
      AppendResourceReference(value)
    }
  }

  private func RequireOpenChunk() {
    if activeChunk < 0 || activeChunk >= chunkCount {
      throw InvalidOperationException("SceneFrame requires an open chunk")
    }
  }

  private func RequireClosedChunk() {
    if activeChunk >= 0 {
      throw InvalidOperationException("SceneFrame has an open chunk")
    }
  }

  private func NextCount(current int32) int32 {
    if current >= Int32.MaxValue {
      throw OverflowException("SceneFrame count overflow")
    }
    return current + 1
  }

  private func ValidateGradientRange(start int32, count int32) {
    if start < 0 || count < 2
      || start > gradientStopCount || count > gradientStopCount - start{
        throw ArgumentOutOfRangeException("gradient stop range")
      }
  }

  private func ValidateTransformIndex(index int32) {
    if index == -1 { return }
    if index < 0 || index >= transformCount {
      throw ArgumentOutOfRangeException("transform index")
    }
  }

  private func ValidateTransformParentIndex(index int32) {
    ValidateTransformIndex(index)
  }

  private func ValidateRectClipParentIndex(index int32) {
    if index == -1 { return }
    if index < 0 || index >= rectClipCount {
      throw ArgumentOutOfRangeException("rect clip parent index")
    }
  }

  private func ValidateClipChainIndex(index int32) {
    if index < 0 || index >= clipChainCount {
      throw ArgumentOutOfRangeException("clip chain index")
    }
  }

  private func ValidateClipChainParentIndex(index int32) {
    ValidateClipChainIndex(index)
  }


  private func Mix(hash uint64, value uint64) uint64 -> (hash ^ value) * HashPrime

  private func HashFloat(hash uint64, value float32) uint64 -> Mix(hash, uint64(uint32(BitConverter.SingleToInt32Bits(value))))

  private func HashResource(hash uint64, value ResourceId) uint64 {
    var result = Mix(hash, uint64(int32(value.Kind)))
    result = Mix(result, value.LogicalId)
    return Mix(result, value.Version)
  }

  private func HashBounds(hash uint64, value ConservativeBounds) uint64 {
    var result = HashFloat(hash, value.X)
    result = HashFloat(result, value.Y)
    result = HashFloat(result, value.Width)
    return HashFloat(result, value.Height)
  }
}
