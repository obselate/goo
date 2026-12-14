package Goo

import System
import System.Collections.Generic

internal unsafe sealed partial class VulkanTextScene : VulkanGpuCache {
  internal const MaximumStrokeWidth float32 = 4.0F
  private const TextEffectFill uint32 = 0u
  private const TextEffectShadow uint32 = 1u
  private const TextEffectStroke uint32 = 2u
  private const TextEffectBlurShadow uint32 = 3u
  internal const ColorPaintByteThreshold int32 = 65536
  private const GlyphRenderModeMonochrome uint32 = 2u
  private const GlyphRenderModeColorPaint uint32 = 3u
  private const GlyphRenderModeColorAtlas uint32 = 4u
  private const GlyphRenderModeEmptySkip uint32 = 5u
  private const GlyphRenderModeEmptyInk uint32 = 6u
  private const MaxPooledTextSegments int32 = 512
  private const TextSegmentPoolBucketCount int32 = 16
  private const MaxPooledSegmentCapacity int32 = 131072

  private let atlasSet VulkanTextAtlasSet
  private let colorGlyphAtlas VulkanColorGlyphAtlas?
  private var states []VulkanTextSceneAtlasState?
  private var providerTables []VulkanTextProviderGlyphTable?
  private var lastGlyphProvider VulkanTextProvider?
  private var lastGlyphTable VulkanTextProviderGlyphTable?
  private var cachedGlyphCount int32
  private let glyphWorkspace VulkanTextProviderWorkspace
  private let buildWorkspace VulkanTextSegmentBuildWorkspace
  private let entryMetrics TextMetrics
  private var activeAtlasUse []bool
  private var segmentEpoch uint64 = 1uL
  private let segmentPool []List[VulkanRetainedTextSegment]?
  private var pooledSegmentCount int32
  private var activeNodeSegments VulkanTextNodeSegmentCache?
  private var activeSegmentReuse bool
  private var nextSegmentId uint64
  private var stateCount int32
  private var trimAtlasPages bool
  private var redrawRequired bool
  private var resourceDeferred bool
  private var colorEffectSkipped bool
  private var colorGlyphFallback bool
  private var publicationPending bool
  private var emissionFailed bool
  private var fallbackGlyphSkipCount uint64
  private var completedGlobalSubmissionSerial uint64
  private var textLayoutRequestCount int32
  private var pixelScale float32 = 1.0F
  private var scaleChanged bool
  private var scaleAnimating bool
  internal var CacheAtNode bool = true
  private var nodeSegments []VulkanTextNodeSegmentCache? = Array.Empty[VulkanTextNodeSegmentCache?]()
  private var ephemeralNodeSegments Dictionary[Node, VulkanTextNodeSegmentCache]?

  internal prop ResourceGeneration uint64{ get -> atlasSet.Generation }
  internal prop PixelScale float32{ get -> pixelScale }
  internal prop ScaleChanged bool{ get -> scaleChanged }
  internal prop RedrawRequired bool{ get -> redrawRequired }
  internal prop ResourceDeferred bool{ get -> resourceDeferred }
  internal prop TextLayoutRequestCount int32{ get -> textLayoutRequestCount }
  internal prop FallbackGlyphSkipCount uint64{ get -> fallbackGlyphSkipCount }
  internal prop GlyphWorkspaceByteCapacity int32{ get -> glyphWorkspace.ByteCapacity }

  internal func AtlasBytes(index int32, out length int32) []uint8 {
    let state = states[index] ?? throw ArgumentOutOfRangeException("index")
    length = int32(state.NextByteOffset)
    return state.Bytes
  }

  internal func LookupBitmap(id ResourceId) SoftwareImage? -> colorGlyphAtlas?.LookupOfflineImage(id)

  internal func BitmapGlyphCount(id ResourceId) int32 -> colorGlyphAtlas?.LookupOfflineGlyphCount(id) ?? 0

  internal func ClearEphemeralSegments() {
    ephemeralNodeSegments?.Clear()
  }

  internal func ConsumeColorEffectSkipped() bool {
    let result = colorEffectSkipped
    colorEffectSkipped = false
    return result
  }

  internal func ConsumeColorGlyphFallback() bool {
    let result = colorGlyphFallback
    colorGlyphFallback = false
    return result
  }

  internal func ConsumePublicationPending() bool {
    let result = publicationPending && !emissionFailed
    publicationPending = false
    emissionFailed = false
    return result
  }

  internal init(nativeAtlases VulkanTextAtlasSet,
    nativeColorGlyphAtlas VulkanColorGlyphAtlas? = nil) {
    if nativeAtlases == nil {
      throw ArgumentNullException("nativeAtlases")
    }
    atlasSet = nativeAtlases
    colorGlyphAtlas = nativeColorGlyphAtlas
    states = [nativeAtlases.AtlasSlotCapacity]VulkanTextSceneAtlasState?
    providerTables = [16]VulkanTextProviderGlyphTable?
    activeAtlasUse = [nativeAtlases.AtlasSlotCapacity]bool
    segmentPool = [TextSegmentPoolBucketCount]List[VulkanRetainedTextSegment]?
    nextSegmentId = 1uL
    let atlasBytes = nativeAtlases.AtlasAt(0).ByteSize
    if atlasBytes > uint64(Int32.MaxValue) {
      throw ArgumentOutOfRangeException("nativeAtlases")
    }
    let initialWorkspaceBytes = Math.Min(Math.Max(int32(atlasBytes), 65536), 262144)
    glyphWorkspace = VulkanTextProviderWorkspace([initialWorkspaceBytes]uint8)
    buildWorkspace = VulkanTextSegmentBuildWorkspace(4)
    entryMetrics = TextMetrics()
    EnsureAtlasStates()
    nativeAtlases.TrackAtlases(this)
  }

  internal func BeginCompile(completedSerial uint64, deviceScale float32) {
    if !CacheAtNode { ephemeralNodeSegments?.Clear() }
    ReclaimRetiredNodeSegments()
    let changed = deviceScale != pixelScale
    if changed {
      pixelScale = deviceScale
      segmentEpoch = segmentEpoch + 1uL
    }
    scaleAnimating = changed && scaleChanged
    scaleChanged = changed
    redrawRequired = false
    resourceDeferred = false
    colorEffectSkipped = false
    colorGlyphFallback = false
    emissionFailed = false
    publicationPending = false
    completedGlobalSubmissionSerial = completedSerial
    textLayoutRequestCount = 0
    Array.Clear(activeAtlasUse, 0, activeAtlasUse.Length)
    colorGlyphAtlas?.BeginCompile(completedSerial)
  }

  internal func ResetCompileCounters() {
    textLayoutRequestCount = 0
  }

  internal func PublishCompletedUploads() {
    colorGlyphAtlas?.PublishCompletedUploads()
    EnsureAtlasStates()
    var stateIndex int32 = 0
    while stateIndex < states.Length {
      if atlasSet.IsActive(stateIndex) {
        guard let state = states[stateIndex] else {
          throw InvalidOperationException("Vulkan text atlas state is not resident")
        }
        if state.UploadQueued && state.Atlas.CompletedUploadSequence
        >= state.QueuedUploadSequence{
          state.PublishedBytePrefix = state.QueuedBytePrefix
          state.QueuedBytePrefix = state.PublishedBytePrefix
          state.QueuedUploadSequence = 0uL
          state.UploadQueued = false
        }
      }
      stateIndex = stateIndex + 1
    }
  }

  internal func PrepareUpload() {
    EnsureAtlasStates()
    if trimAtlasPages { TrimUnusedAtlasPages() }
    var stateIndex int32 = 0
    while stateIndex < states.Length {
      if atlasSet.IsActive(stateIndex) {
        guard let state = states[stateIndex] else {
          throw InvalidOperationException("Vulkan text atlas state is not resident")
        }
        if !state.Atlas.UploadPending {
          if state.NextByteOffset < state.PublishedBytePrefix {
            throw InvalidOperationException("Vulkan text atlas published prefix is invalid")
          }
          if state.NextByteOffset != state.PublishedBytePrefix {
            let uploadByteOffset = state.PublishedBytePrefix
            let uploadByteCount = state.NextByteOffset - uploadByteOffset
            fixed source * uint8 = state.Bytes{
              if !state.Atlas.QueueUpload(source, uint64(uploadByteOffset),
                uint64(uploadByteCount)) {
                  throw InvalidOperationException("Vulkan text atlas upload was not queued")
                }
            }
            state.QueuedBytePrefix = state.NextByteOffset
            state.QueuedUploadSequence = state.Atlas.UploadSequence
            state.UploadQueued = true
          }
        }
      }
      stateIndex = stateIndex + 1
    }
  }

  internal func RestoreUpload() {
    colorGlyphAtlas?.AbortUploads()
    var stateIndex int32 = 0
    while stateIndex < states.Length {
      if atlasSet.IsActive(stateIndex) {
        guard let state = states[stateIndex] else {
          throw InvalidOperationException("Vulkan text atlas state is not resident")
        }
        if state.UploadQueued && !state.Atlas.UploadSubmitted {
          state.QueuedBytePrefix = state.PublishedBytePrefix
          state.QueuedUploadSequence = 0uL
          state.UploadQueued = false
        }
      }
      stateIndex = stateIndex + 1
    }
  }

  internal func Emit(
    frame SceneFrame,
    node Node,
    opacity float32,
    parentTransformIndex int32, verticalTransformIndex int32 = -1) bool{
      var complete bool
      return Emit(frame, node, opacity, parentTransformIndex, out complete, verticalTransformIndex)
    }

  internal func Emit(
    frame SceneFrame,
    node Node,
    opacity float32,
    parentTransformIndex int32,
    out complete bool, verticalTransformIndex int32 = -1,
    baseClipChainId int32 = -1, fadeClipChainId int32 = -1) bool{
      complete = true
      if node.Kind == NodeKind.Text || node.Kind == NodeKind.Entry
        || node.Kind == NodeKind.Editor{
          let cache = GetNodeSegmentCache(node)
          cache.BeginBuild()
          activeNodeSegments = cache
          activeSegmentReuse = true
        }
      try {
        switch node.Kind {
          case NodeKind.Text {
            return EmitText(frame, node, opacity, parentTransformIndex, ref complete,
              baseClipChainId, fadeClipChainId)
          }
          case NodeKind.Entry {
            return EmitEntry(frame, node, opacity, parentTransformIndex)
          }
          case NodeKind.Editor {
            return EmitEditorContent(frame, node, opacity, parentTransformIndex,
              verticalTransformIndex >= 0 ? verticalTransformIndex : parentTransformIndex)
          }
          case _ { return true }
        }
      } finally {
        activeNodeSegments = nil
      }
    }

  internal func IsAtlasRangeResident(atlasId ResourceId, byteRangeEnd uint64,
    slotHint int32 = -1) bool {
      let index = ResolveAtlasSlot(atlasId, slotHint)
      if index < 0 || index >= states.Length {
        return false
      }
      guard let state = states[index] else {
        return false
      }
      return IsStateRangeResident(state, byteRangeEnd)
    }

  internal func IsStateRangeResident(state VulkanTextSceneAtlasState, byteRangeEnd uint64) bool {
    if byteRangeEnd <= uint64(state.PublishedBytePrefix) {
      return true
    }
    if state.Atlas.UploadPending {
      return state.UploadQueued && state.Atlas.UploadSubmitted
        && byteRangeEnd <= uint64(state.QueuedBytePrefix)
    }
    return byteRangeEnd <= uint64(state.NextByteOffset)
  }

  internal func TryMarkAtlasActive(atlasId ResourceId, slotHint int32 = -1) bool {
    let index = ResolveAtlasSlot(atlasId, slotHint)
    if index < 0 || index >= activeAtlasUse.Length {
      return false
    }
    activeAtlasUse[index] = true
    return true
  }

  internal func TryValidateActiveAtlasRange(atlasId ResourceId, byteRangeEnd uint64,
    slotHint int32 = -1) bool {
      let index = ResolveAtlasSlot(atlasId, slotHint)
      if index < 0 || index >= states.Length || index >= activeAtlasUse.Length {
        return false
      }
      activeAtlasUse[index] = true
      guard let state = states[index] else {
        return false
      }
      return IsStateRangeResident(state, byteRangeEnd)
    }

  internal func TryGetCachedTextPaintBounds(
    node Node,
    nodeBounds ConservativeBounds,
    out bounds ConservativeBounds) bool{
      let cache = GetNodeSegmentCache(node)
      if cache.PaintLayout != nil
        && cache.PaintScale == pixelScale
        && cache.PaintLayout!!.FontRegistryGeneration == FontRegistry.Generation
        && Object.ReferenceEquals(cache.PaintContent, node.Content)
        && cache.PaintVersion == node.ScenePaintVersion
        && cache.PaintNodeBounds.X == nodeBounds.X
        && cache.PaintNodeBounds.Y == nodeBounds.Y
        && cache.PaintNodeBounds.Width == nodeBounds.Width
        && cache.PaintNodeBounds.Height == nodeBounds.Height{
          bounds = cache.PaintBounds
          return true
        }
      bounds = ConservativeBounds{}
      let contentX = BoxGeometry.ContentLeft(node)
      let contentY = BoxGeometry.ContentTop(node)
      let contentWidth = BoxGeometry.ContentWidth(node)
      let lineHeight = TextLayouts.resolvedLineHeight(node)
      let layout = RequestTextLayout(node, contentWidth)
      if layout.Rich != nil { return false }
      if Object.ReferenceEquals(cache.PaintLayout, layout)
        && cache.PaintScale == pixelScale
        && cache.PaintContentX == contentX
        && cache.PaintContentY == contentY
        && cache.PaintContentWidth == contentWidth
        && cache.PaintLineHeight == lineHeight
        && cache.PaintAlign == node.TextAlign{
          bounds = cache.PaintBounds
          StoreCachedTextPaintFingerprint(cache, node, nodeBounds)
          return true
        }
      let natural = layout.Descent - layout.Ascent
      let leading = (lineHeight - natural) * 0.5F
      var hasBounds = false
      var lineIndex int32 = 0
      while lineIndex < layout.Lines.Count {
        let line = layout.Lines[lineIndex]
        guard let shape = line.Shape else {
          lineIndex = lineIndex + 1
          continue
        }
        let baseline = node.SvgAlphabeticBaseline
          ? contentY + float32(lineIndex) * lineHeight
          : contentY + float32(lineIndex) * lineHeight + leading - layout.Ascent
        let lineX = contentX + TextLayouts.lineOffset(node, line, contentWidth)
        let runs = shape.Runs
        var runIndex int32 = 0
        while runIndex < runs.Count {
          let run = runs[runIndex]
          let provider = run.Provider
          let providerTable = GetProviderGlyphTable(provider)
          let ppem = HintPpem(provider, layout.FontSize)
          let bitmapPpem = BitmapPpem(layout.FontSize)
          var glyphIndex int32 = 0
          while glyphIndex < run.Glyphs.Length {
            let glyphId = run.Glyphs[glyphIndex]
            if glyphId != 0u {
              guard let glyph = CachedGlyph(providerTable, provider, glyphId, ppem, bitmapPpem) else {
                return false
              }
              if !CanRender(glyph) { return false }
              if glyph.ByteLength != 0u || glyph.RenderMode == GlyphRenderModeColorAtlas {
                let extents = glyph.Extents
                let minX = float32(extents.XBearing)
                let minY = float32(extents.YBearing + extents.Height)
                let maxX = float32(extents.XBearing + extents.Width)
                let maxY = float32(extents.YBearing)
                if maxX <= minX || maxY <= minY { return false }
                if glyph.Scale <= 0 { return false }
                let scale = layout.FontSize / float32(glyph.Scale)
                if scale <= 0.0F || !FiniteValue(scale) { return false }
                let point = run.Points[glyphIndex]
                let glyphMinX = lineX + point.X + minX * scale
                let glyphMinY = baseline - point.Y - maxY * scale
                let glyphMaxX = lineX + point.X + maxX * scale
                let glyphMaxY = baseline - point.Y - minY * scale
                if !FiniteValue(glyphMinX) || !FiniteValue(glyphMinY)
                  || !FiniteValue(glyphMaxX) || !FiniteValue(glyphMaxY) {
                    return false
                  }
                let value = ConservativeBounds{
                  X: glyphMinX,
                  Y: glyphMinY,
                  Width: glyphMaxX - glyphMinX,
                  Height: glyphMaxY - glyphMinY,
                }
                if value.IsEmpty { return false }
                if !hasBounds {
                  bounds = value
                  hasBounds = true
                } else {
                  let left = bounds.X < value.X ? bounds.X : value.X
                  let top = bounds.Y < value.Y ? bounds.Y : value.Y
                  let right = bounds.Right > value.Right ? bounds.Right : value.Right
                  let bottom = bounds.Bottom > value.Bottom ? bounds.Bottom : value.Bottom
                  bounds = ConservativeBounds{
                    X: left,
                    Y: top,
                    Width: right - left,
                    Height: bottom - top,
                  }
                }
              }
            }
            glyphIndex = glyphIndex + 1
          }
          runIndex = runIndex + 1
        }
        lineIndex = lineIndex + 1
      }
      cache.PaintLayout = layout
      cache.PaintBounds = bounds
      cache.PaintContentX = contentX
      cache.PaintContentY = contentY
      cache.PaintContentWidth = contentWidth
      cache.PaintLineHeight = lineHeight
      cache.PaintAlign = node.TextAlign
      StoreCachedTextPaintFingerprint(cache, node, nodeBounds)
      return true
    }
  private func RequestTextLayout(node Node, width float32) TextLayout {
    textLayoutRequestCount = textLayoutRequestCount + 1
    return TextLayouts.For(node, width)
  }

  private func StoreCachedTextPaintFingerprint(
    cache VulkanTextNodeSegmentCache,
    node Node,
    nodeBounds ConservativeBounds) {
      cache.PaintContent = node.Content
      cache.PaintVersion = node.ScenePaintVersion
      cache.PaintScale = pixelScale
      cache.PaintNodeBounds = nodeBounds
    }

}
