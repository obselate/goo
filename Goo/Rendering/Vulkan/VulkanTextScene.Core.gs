package Goo

import System
import System.Collections.Generic

internal func PackVulkanTextGlyphKey(glyphId uint32, ppem int32, renderMode uint32) uint64 {
  let clamped = ppem <= 0 ? 0uL : (ppem > 0xFFFFFF ? 0xFFFFFFuL : uint64(uint32(ppem)))
  return uint64(glyphId) | (clamped << 32) | (uint64(renderMode & 0xFFu) << 56)
}

internal data struct VkGlyphRef(ProviderIndex int32, PackedKey uint64) { }

internal data struct VkTextPass(
  Shape ShapedText, FontSize float32, LineX float32, Baseline float32,
  Color uint32, EffectMode uint32, EffectRadiusPixels float32,
  EffectOffsetX float32, EffectOffsetY float32) { }

internal sealed class VkProvGlyphs {
  internal let ProviderIndex int32
  internal let Glyphs Dictionary[uint64, VkAtlasGlyph] = Dictionary[uint64, VkAtlasGlyph]()
  internal init(providerIndex int32) { ProviderIndex = providerIndex }
}

internal sealed class VkAtlasState {
  private const InitBytes int32 = 4096
  private const InitKeys int32 = 64

  internal var Atlas VulkanTextAtlas
  internal var Identity ResourceId
  internal var Bytes []uint8
  internal var Keys []VkGlyphRef
  internal var NextByteOffset uint32
  internal var PublishedBytePrefix uint32
  internal var QueuedBytePrefix uint32
  internal var QueuedUploadSequence uint64
  internal var UploadQueued bool
  internal var KeyCount int32
  internal var UnusedCompiles int32

  internal init(nativeAtlas VulkanTextAtlas, identity ResourceId) {
    Atlas = nativeAtlas
    Identity = identity
    if nativeAtlas.ByteSize > uint64(Int32.MaxValue) {
      throw ArgumentOutOfRangeException("nativeAtlas")
    }
    Bytes = [int32(Math.Min(nativeAtlas.ByteSize, uint64(InitBytes)))]uint8
    Keys = [Math.Min(int32(nativeAtlas.ByteSize / 8uL), InitKeys)]VkGlyphRef
  }

  internal func Reset(nativeAtlas VulkanTextAtlas, identity ResourceId) {
    Atlas = nativeAtlas
    Identity = identity
    NextByteOffset = 0u
    PublishedBytePrefix = 0u
    QueuedBytePrefix = 0u
    QueuedUploadSequence = 0uL
    UploadQueued = false
    KeyCount = 0
    UnusedCompiles = 0
  }

  internal func EnsureByteCapacity(required uint32) {
    if required <= uint32(Bytes.Length) { return }
    if uint64(required) > Atlas.ByteSize || required > uint32(Int32.MaxValue) {
      throw InvalidOperationException("Vulkan text atlas byte range exceeds managed array limits")
    }
    let cap = Math.Min(ArrayGrowthCapacity(Bytes.Length, int32(required), InitBytes), int32(Atlas.ByteSize))
    Bytes = GrowArray(Bytes, int32(NextByteOffset), cap, cap)
  }

  internal func AddKey(providerIndex int32, packedKey uint64) {
    if KeyCount >= Keys.Length {
      let maxCap = int32(Atlas.ByteSize / 8uL)
      if KeyCount + 1 > maxCap {
        throw InvalidOperationException("Vulkan text atlas glyph key capacity is exhausted")
      }
      let cap = Math.Min(ArrayGrowthCapacity(Keys.Length, KeyCount + 1, InitKeys), maxCap)
      Keys = GrowArray(Keys, KeyCount, cap, cap)
    }
    Keys[KeyCount] = VkGlyphRef(providerIndex, packedKey)
    KeyCount++
  }
}

internal sealed class VkAtlasGlyph {
  internal var AtlasId ResourceId
  internal var AtlasSlotIndex int32 = -1
  internal var AtlasGeneration uint64
  internal var ByteOffset uint32
  internal var ByteLength uint32
  internal var EffectByteOffset uint32
  internal var EffectByteLength uint32
  internal var Scale int32
  internal var Extents VulkanTextGlyphExtents
  internal var EffectExtents VulkanTextGlyphExtents
  internal var RenderMode uint32
  internal var ColorPlacement VulkanColorGlyphPlacement
}

internal sealed class VulkanTextNodeSegmentCache {
  internal var SceneToken uint64
  internal var Generation uint64
  internal var SceneEpoch uint64
  internal var Segments []VulkanRetainedTextSegment? = [4]VulkanRetainedTextSegment?
  internal var Cursor int32
  internal var Gutter VulkanTextNodeSegmentCache?
  internal var PaintLayout TextLayout?
  internal var PaintBounds ConservativeBounds
  internal var PaintContentX float32
  internal var PaintContentY float32
  internal var PaintContentWidth float32
  internal var PaintLineHeight float32
  internal var PaintAlign TextAlign
  internal var PaintContent string?
  internal var PaintVersion uint64
  internal var PaintScale float32
  internal var PaintNodeBounds ConservativeBounds

  internal func BeginBuild() { Cursor = 0 }

  internal func EnsureCapacity(required int32) {
    Segments = GrowArray(Segments, Segments.Length, required, 1)
  }

  internal func ClearPaintCache() {
    PaintLayout = nil
    PaintContent = nil
    PaintVersion = 0uL
  }
}

internal unsafe sealed partial class VulkanTextScene : VulkanGpuCache {
  internal const MaximumStrokeWidth float32 = 4.0F
  internal const ColorPaintByteThreshold int32 = 65536
  private const TextEffectFill uint32 = 0u
  private const TextEffectShadow uint32 = 1u
  private const TextEffectStroke uint32 = 2u
  private const TextEffectBlurShadow uint32 = 3u
  private const ModeMono uint32 = 2u
  private const ModeColorPaint uint32 = 3u
  private const ModeColorAtlas uint32 = 4u
  private const ModeEmptySkip uint32 = 5u
  private const ModeEmptyInk uint32 = 6u
  private const MaxPooledSegments int32 = 512
  private const PoolBuckets int32 = 16
  private const MaxPooledCap int32 = 131072

  private let atlasSet VulkanTextAtlasSet
  private let colorAtlas VulkanColorGlyphAtlas?
  private var states []VkAtlasState?
  private var tables []VkProvGlyphs? = [16]VkProvGlyphs?
  private var lastProvider VulkanTextProvider?
  private var lastTable VkProvGlyphs?
  private var cachedGlyphCount int32
  private let glyphWs VulkanTextProviderWorkspace
  private let buildWs VulkanTextSegmentBuildWorkspace = VulkanTextSegmentBuildWorkspace(4)
  private let entryMetrics TextMetrics = TextMetrics()
  private var activeAtlasUse []bool
  private var segmentEpoch uint64 = 1uL
  private let segmentPool []List[VulkanRetainedTextSegment]? =
    [PoolBuckets]List[VulkanRetainedTextSegment]?
  private var pooledCount int32
  private var activeNodeSegments VulkanTextNodeSegmentCache?
  private var activeSegmentReuse bool
  private var nextSegmentId uint64 = 1uL
  private var trimPages bool
  private var colorEffectSkipped bool
  private var colorGlyphFallback bool
  private var publicationPending bool
  private var emissionFailed bool
  private var completedSerial uint64
  private var scaleAnimating bool
  internal var CacheAtNode bool = true
  private var nodeSegments []VulkanTextNodeSegmentCache? = Array.Empty[VulkanTextNodeSegmentCache?]()
  private var ephemeralSegments Dictionary[Node, VulkanTextNodeSegmentCache]?

  internal prop ResourceGeneration uint64 { get -> atlasSet.Generation }
  internal prop PixelScale float32 { get; private set }
  internal prop ScaleChanged bool { get; private set }
  internal prop RedrawRequired bool { get; private set }
  internal prop ResourceDeferred bool { get; private set }
  internal prop TextLayoutRequestCount int32 { get; private set }
  internal prop FallbackGlyphSkipCount uint64 { get; private set }
  internal prop GlyphWorkspaceByteCapacity int32 { get -> glyphWs.ByteCapacity }

  internal func AtlasBytes(index int32, out length int32) []uint8 {
    let s = states[index] ?? throw ArgumentOutOfRangeException("index")
    length = int32(s.NextByteOffset)
    return s.Bytes
  }

  internal func LookupBitmap(id ResourceId) SoftwareImage? -> colorAtlas?.LookupOfflineImage(id)
  internal func BitmapGlyphCount(id ResourceId) int32 -> colorAtlas?.LookupOfflineGlyphCount(id) ?? 0
  internal func ClearEphemeralSegments() { ephemeralSegments?.Clear() }
  internal func TouchColorAtlasImage(id ResourceId) { colorAtlas?.TouchPage(id) }
  internal func ResetCompileCounters() { TextLayoutRequestCount = 0 }

  private func ConsumeFlag(ref flag bool) bool {
    let r = flag
    flag = false
    return r
  }

  internal func ConsumeColorEffectSkipped() bool -> ConsumeFlag(ref colorEffectSkipped)
  internal func ConsumeColorGlyphFallback() bool -> ConsumeFlag(ref colorGlyphFallback)

  internal func ConsumePublicationPending() bool {
    let r = publicationPending && !emissionFailed
    publicationPending = false
    emissionFailed = false
    return r
  }

  internal init(nativeAtlases VulkanTextAtlasSet, nativeColorGlyphAtlas VulkanColorGlyphAtlas? = nil) {
    if nativeAtlases == nil { throw ArgumentNullException("nativeAtlases") }
    PixelScale = 1.0F
    atlasSet = nativeAtlases
    colorAtlas = nativeColorGlyphAtlas
    states = [nativeAtlases.AtlasSlotCapacity]VkAtlasState?
    activeAtlasUse = [nativeAtlases.AtlasSlotCapacity]bool
    let bytes = nativeAtlases.AtlasAt(0).ByteSize
    if bytes > uint64(Int32.MaxValue) { throw ArgumentOutOfRangeException("nativeAtlases") }
    glyphWs = VulkanTextProviderWorkspace([Math.Min(Math.Max(int32(bytes), 65536), 262144)]uint8)
    EnsureAtlasStates()
    nativeAtlases.TrackAtlases(this)
  }

  internal func BeginCompile(completedSerial uint64, deviceScale float32) {
    if !CacheAtNode { ephemeralSegments?.Clear() }
    ReclaimRetiredNodeSegments()
    let changed = deviceScale != PixelScale
    if changed {
      PixelScale = deviceScale
      segmentEpoch++
    }
    scaleAnimating = changed && ScaleChanged
    ScaleChanged = changed
    RedrawRequired = false
    ResourceDeferred = false
    colorEffectSkipped = false
    colorGlyphFallback = false
    emissionFailed = false
    publicationPending = false
    this.completedSerial = completedSerial
    TextLayoutRequestCount = 0
    Array.Clear(activeAtlasUse, 0, activeAtlasUse.Length)
    colorAtlas?.BeginCompile(completedSerial)
  }

  private func ActiveState(i int32) VkAtlasState? ->
    if !atlasSet.IsActive(i) { nil }
    else { states[i] ?? throw InvalidOperationException("Vulkan text atlas state is not resident") }

  internal func PublishCompletedUploads() {
    colorAtlas?.PublishCompletedUploads()
    EnsureAtlasStates()
    for i in 0 ... states.Length {
      guard let s = ActiveState(i) else { continue }
      if s.UploadQueued && s.Atlas.CompletedUploadSequence >= s.QueuedUploadSequence {
        s.PublishedBytePrefix = s.QueuedBytePrefix
        s.QueuedUploadSequence = 0uL
        s.UploadQueued = false
      }
    }
  }

  internal func PrepareUpload() {
    EnsureAtlasStates()
    if trimPages { TrimUnusedAtlasPages() }
    for i in 0 ... states.Length {
      guard let s = ActiveState(i) else { continue }
      if s.Atlas.UploadPending { continue }
      if s.NextByteOffset < s.PublishedBytePrefix {
        throw InvalidOperationException("Vulkan text atlas published prefix is invalid")
      }
      if s.NextByteOffset == s.PublishedBytePrefix { continue }
      let off = s.PublishedBytePrefix
      let cnt = s.NextByteOffset - off
      fixed src *uint8 = s.Bytes {
        if !s.Atlas.QueueUpload(src, uint64(off), uint64(cnt)) {
          throw InvalidOperationException("Vulkan text atlas upload was not queued")
        }
      }
      s.QueuedBytePrefix = s.NextByteOffset
      s.QueuedUploadSequence = s.Atlas.UploadSequence
      s.UploadQueued = true
    }
  }

  internal func RestoreUpload() {
    colorAtlas?.AbortUploads()
    for i in 0 ... states.Length {
      guard let s = ActiveState(i) else { continue }
      if s.UploadQueued && !s.Atlas.UploadSubmitted {
        s.QueuedBytePrefix = s.PublishedBytePrefix
        s.QueuedUploadSequence = 0uL
        s.UploadQueued = false
      }
    }
  }

  internal func Emit(
    frame SceneFrame, node Node, opacity float32,
    parentTransformIndex int32, verticalTransformIndex int32 = -1) bool ->
    Emit(frame, node, opacity, parentTransformIndex, out _, verticalTransformIndex)

  internal func Emit(
    frame SceneFrame, node Node, opacity float32, parentTransformIndex int32,
    out complete bool, verticalTransformIndex int32 = -1,
    baseClipChainId int32 = -1, fadeClipChainId int32 = -1) bool {
    complete = true
    if node.Kind == NodeKind.Text || node.Kind == NodeKind.Entry || node.Kind == NodeKind.Editor {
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
        case NodeKind.Entry { return EmitEntry(frame, node, opacity, parentTransformIndex, ref complete) }
        case NodeKind.Editor {
          let vIdx = verticalTransformIndex >= 0 ? verticalTransformIndex : parentTransformIndex
          return EmitEditorContent(frame, node, opacity, parentTransformIndex, vIdx)
        }
        case _ { return true }
      }
    } finally { activeNodeSegments = nil }
  }

  private func CheckAtlasRange(atlasId ResourceId, end uint64, hint int32, mark bool) bool {
    let i = ResolveAtlasSlot(atlasId, hint)
    if i < 0 || i >= states.Length || (mark && i >= activeAtlasUse.Length) { return false }
    if mark { activeAtlasUse[i] = true }
    guard let s = states[i] else { return false }
    return IsStateRangeResident(s, end)
  }

  internal func IsAtlasRangeResident(atlasId ResourceId, byteRangeEnd uint64, slotHint int32 = -1) bool ->
    CheckAtlasRange(atlasId, byteRangeEnd, slotHint, false)

  internal func TryValidateActiveAtlasRange(
    atlasId ResourceId, byteRangeEnd uint64, slotHint int32 = -1) bool ->
    CheckAtlasRange(atlasId, byteRangeEnd, slotHint, true)

  internal func IsStateRangeResident(state VkAtlasState, byteRangeEnd uint64) bool {
    if byteRangeEnd <= uint64(state.PublishedBytePrefix) { return true }
    if state.Atlas.UploadPending {
      return state.UploadQueued && state.Atlas.UploadSubmitted
        && byteRangeEnd <= uint64(state.QueuedBytePrefix)
    }
    return byteRangeEnd <= uint64(state.NextByteOffset)
  }

  internal func TryMarkAtlasActive(atlasId ResourceId, slotHint int32 = -1) bool {
    let i = ResolveAtlasSlot(atlasId, slotHint)
    if i < 0 || i >= activeAtlasUse.Length { return false }
    activeAtlasUse[i] = true
    return true
  }

  private func TryComputeGlyphRect(
    ext VulkanTextGlyphExtents, glyphScale int32, fontSize float32, ox float32, oy float32,
    out minX float32, out minY float32, out maxX float32, out maxY float32) bool {
    minX = 0.0F
    minY = 0.0F
    maxX = 0.0F
    maxY = 0.0F
    let eMinX = float32(ext.XBearing)
    let eMinY = float32(ext.YBearing + ext.Height)
    let eMaxX = float32(ext.XBearing + ext.Width)
    let eMaxY = float32(ext.YBearing)
    if eMaxX <= eMinX || eMaxY <= eMinY || glyphScale <= 0 { return false }
    let scale = fontSize / float32(glyphScale)
    if scale <= 0.0F || !Single.IsFinite(scale) { return false }
    minX = ox + eMinX * scale
    minY = oy - eMaxY * scale
    maxX = ox + eMaxX * scale
    maxY = oy - eMinY * scale
    return Single.IsFinite(minX) && Single.IsFinite(minY)
      && Single.IsFinite(maxX) && Single.IsFinite(maxY) && maxX > minX && maxY > minY
  }

  internal func TryGetCachedTextPaintBounds(
    node Node, nodeBounds ConservativeBounds, out bounds ConservativeBounds) bool {
    let cache = GetNodeSegmentCache(node)
    if let pl = cache.PaintLayout && cache.PaintScale == PixelScale
      && pl.FontRegistryGeneration == FontRegistry.Generation
      && Object.ReferenceEquals(cache.PaintContent, node.Content)
      && cache.PaintVersion == node.ScenePaintVersion
      && SceneSubExactBounds(cache.PaintNodeBounds, nodeBounds) {
      bounds = cache.PaintBounds
      return true
    }
    bounds = ConservativeBounds{}
    let cx = BoxGeometry.ContentLeft(node)
    let cy = BoxGeometry.ContentTop(node)
    let cw = BoxGeometry.ContentWidth(node)
    let lh = TextLayouts.resolvedLineHeight(node)
    let layout = RequestTextLayout(node, cw)
    if layout.Rich != nil { return false }
    if Object.ReferenceEquals(cache.PaintLayout, layout) && cache.PaintScale == PixelScale
      && cache.PaintContentX == cx && cache.PaintContentY == cy
      && cache.PaintContentWidth == cw && cache.PaintLineHeight == lh
      && cache.PaintAlign == node.TextAlign {
      bounds = cache.PaintBounds
      StorePaintFingerprint(cache, node, nodeBounds)
      return true
    }
    let lead = (lh - (layout.Descent - layout.Ascent)) * 0.5F
    var hasBounds = false
    for li in 0 ... layout.Lines.Count {
      let line = layout.Lines[li]
      guard let shape = line.Shape else { continue }
      let top = cy + float32(li) * lh
      let baseY = node.SvgAlphabeticBaseline ? top : top + lead - layout.Ascent
      let lx = cx + TextLayouts.lineOffset(node, line, cw)
      for run in shape.Runs {
        let p = run.Provider
        let tbl = GetProviderGlyphTable(p)
        let ppem = HintPpem(p, layout.FontSize)
        let bmp = BitmapPpem(layout.FontSize)
        for gi in 0 ... run.Glyphs.Length {
          let gid = run.Glyphs[gi]
          if gid == 0u { continue }
          guard let g = CachedGlyph(tbl, p, gid, ppem, bmp) else { return false }
          if !CanRender(g) { return false }
          if g.ByteLength == 0u && g.RenderMode != ModeColorAtlas { continue }
          let pt = run.Points[gi]
          if !TryComputeGlyphRect(g.Extents, g.Scale, layout.FontSize, lx + pt.X, baseY - pt.Y,
              out var x0, out var y0, out var x1, out var y1) { return false }
          let v = ConservativeBounds{ X: x0, Y: y0, Width: x1 - x0, Height: y1 - y0 }
          if v.IsEmpty { return false }
          bounds = hasBounds ? unionVulkanSceneBounds(bounds, v) : v
          hasBounds = true
        }
      }
    }
    cache.PaintLayout = layout
    cache.PaintBounds = bounds
    cache.PaintContentX = cx
    cache.PaintContentY = cy
    cache.PaintContentWidth = cw
    cache.PaintLineHeight = lh
    cache.PaintAlign = node.TextAlign
    StorePaintFingerprint(cache, node, nodeBounds)
    return true
  }

  private func RequestTextLayout(node Node, width float32) TextLayout {
    TextLayoutRequestCount++
    return TextLayouts.For(node, width)
  }

  private func StorePaintFingerprint(c VulkanTextNodeSegmentCache, n Node, b ConservativeBounds) {
    c.PaintContent = n.Content
    c.PaintVersion = n.ScenePaintVersion
    c.PaintScale = PixelScale
    c.PaintNodeBounds = b
  }

  private func GetProviderGlyphTable(provider VulkanTextProvider) VkProvGlyphs {
    if let cached = lastTable && Object.ReferenceEquals(lastProvider, provider) { return cached }
    let idx = provider.ProviderId
    if idx >= tables.Length {
      Array.Resize(ref tables, ArrayGrowthCapacity(tables.Length, idx + 1, 16))
    }
    let tbl = tables[idx] ?? VkProvGlyphs(idx)
    tables[idx] = tbl
    lastProvider = provider
    lastTable = tbl
    return tbl
  }

  private func StoreTableGlyph(tbl VkProvGlyphs, key uint64, g VkAtlasGlyph) {
    if tbl.Glyphs.TryAdd(key, g) { cachedGlyphCount++ } else { tbl.Glyphs[key] = g }
  }

  private func TryGetAtlasState(g VkAtlasGlyph, out state VkAtlasState?) bool {
    let slot = g.AtlasSlotIndex
    if slot >= 0 && slot < states.Length && g.AtlasGeneration == ResourceGeneration {
      if let c = states[slot] && SameResourceId(c.Identity, g.AtlasId) {
        state = c
        return true
      }
    }
    state = nil
    return false
  }

  internal func ResolveAtlasSlot(atlasId ResourceId, slotHint int32 = -1) int32 {
    if !atlasId.IsValid || atlasId.Kind != SceneResourceKind.Atlas { return -1 }
    if slotHint >= 0 && slotHint < states.Length {
      if let c = states[slotHint] && SameResourceId(c.Identity, atlasId) { return slotHint }
    }
    return atlasSet.FindIndex(atlasId)
  }

  private func IsEmptyMode(mode uint32) bool -> mode == ModeEmptySkip || mode == ModeEmptyInk

  private func IsGlyphResident(g VkAtlasGlyph) bool ->
    if g.RenderMode == ModeColorAtlas { colorAtlas?.IsPlacementResident(g.ColorPlacement) == true }
    else if IsEmptyMode(g.RenderMode) { true }
    else { TryGetAtlasState(g, out _) }

  private func TryGetResidentGlyph(tbl VkProvGlyphs, key uint64) VkAtlasGlyph? ->
    tbl.Glyphs.TryGetValue(key, out var g) && IsGlyphResident(g) ? g : nil

  private func TryEncodeWithGrowth(
    p VulkanTextProvider, gid uint32, ppem int32, paint bool, out res VulkanTextProviderResult) bool {
    res = paint ? p.EncodePaintGlyphInto(gid, 0u, glyphWs) : p.EncodeGlyphInto(gid, glyphWs, ppem)
    if res.Status == VulkanTextProviderAbi.CapacityExceeded {
      if !glyphWs.EnsureByteCapacity(res.Required) { return false }
      res = paint ? p.EncodePaintGlyphInto(gid, 0u, glyphWs) : p.EncodeGlyphInto(gid, glyphWs, ppem)
    }
    return res.Status == VulkanTextProviderAbi.Success && res.Count >= 0 && (res.Count & 7) == 0
  }

  private func StoreColorBitmapGlyph(
    tbl VkProvGlyphs, run ShapedRun, gid uint32, ppem int32, key uint64) VkAtlasGlyph? {
    guard let ca = colorAtlas else { return nil }
    if !run.Provider.HasColorBitmaps() { return nil }
    var pl VulkanColorGlyphPlacement
    if !ca.TryGetCachedPlacement(run.Family, run.Provider, gid, ppem, out pl) {
      if !run.Provider.TryDecodeColorBitmapGlyph(
          gid, ppem, out var w, out var h, out var rgba, out var ext, out var sc)
        || rgba == nil || w <= 0 || h <= 0
        || !ca.TryAcquireGlyph(run.Family, run.Provider, gid, ppem, w, h, rgba, ext, sc, out pl) {
        return nil
      }
    }
    let created = VkAtlasGlyph{
      Scale: pl.Scale, Extents: pl.Extents, EffectExtents: pl.Extents,
      RenderMode: ModeColorAtlas, ColorPlacement: pl,
    }
    StoreTableGlyph(tbl, key, created)
    return created
  }

  private func TryPackIntoAtlas(
    tbl VkProvGlyphs, key uint64, byteCount int32, mode uint32,
    out glyph VkAtlasGlyph?, out pressure bool) bool {
    glyph = nil
    pressure = false
    let total = uint64(byteCount)
    if byteCount < 0 || (byteCount & 7) != 0 || total > atlasSet.HardwareMaxByteSize { return false }
    var s = CurrentState(out var slot)
    if uint64(s.NextByteOffset) + total > s.Atlas.ByteSize
      || s.KeyCount >= int32(s.Atlas.ByteSize / 8uL) {
      var created = -1
      trimPages = true
      try { created = atlasSet.CreateAtlas(total) } catch (_ VulkanMemoryPressureException) {
        if !RecycleAtlas(total) {
          atlasSet.RecordPressureFailure()
          pressure = true
          return false
        }
      } catch (_ Exception) { return false }
      if created >= 0 {
        EnsureAtlasStates()
        slot = created
        s = states[created]!!
      } else { s = CurrentState(out slot) }
      if total > s.Atlas.ByteSize { return false }
    }
    let off = s.NextByteOffset
    if off > uint32(Int32.MaxValue) || (off & 7u) != 0u
      || (byteCount > 0 && uint64(off) + total > s.Atlas.ByteSize) { return false }
    let req = off + uint32(byteCount)
    s.EnsureByteCapacity(req)
    if byteCount > 0 { Array.Copy(glyphWs.ByteBuffer, 0, s.Bytes, int32(off), byteCount) }
    let mono = mode == ModeMono
    let ext = glyphWs.GlyphExtents
    let g = VkAtlasGlyph{
      AtlasId: s.Identity, AtlasSlotIndex: slot, AtlasGeneration: ResourceGeneration,
      ByteOffset: off, ByteLength: uint32(byteCount),
      EffectByteOffset: mono ? off : 0u, EffectByteLength: mono ? uint32(byteCount) : 0u,
      Scale: glyphWs.GlyphScale, Extents: ext, EffectExtents: ext, RenderMode: mode,
    }
    StoreTableGlyph(tbl, key, g)
    s.AddKey(tbl.ProviderIndex, key)
    s.NextByteOffset = req
    glyph = g
    return true
  }

  private func CacheEmptyGlyph(
    tbl VkProvGlyphs, key uint64, mode uint32, fallback bool = false) VkAtlasGlyph {
    if fallback {
      FallbackGlyphSkipCount++
      colorGlyphFallback = true
    }
    let empty = VkAtlasGlyph{ RenderMode: mode }
    StoreTableGlyph(tbl, key, empty)
    return empty
  }

  private func TryEncodeMonoGlyph(
    tbl VkProvGlyphs, p VulkanTextProvider, gid uint32, ppem int32,
    key uint64, out res VkAtlasGlyph?, out pressure bool) bool {
    res = nil
    pressure = false
    if !TryEncodeWithGrowth(p, gid, ppem, false, out var enc) { return false }
    if enc.Count == 0 {
      res = CacheEmptyGlyph(tbl, key, ModeEmptyInk)
      return true
    }
    return (TryPackIntoAtlas(tbl, key, enc.Count, ModeMono, out res, out pressure) && res != nil)
      || pressure
  }

  private func EffectiveBitmapPpem(ppem int32, bmp int32) int32 ->
    bmp > 0 ? bmp : (ppem > 0 ? Math.Max(1, int32(MathF.Round(float32(ppem) / 64.0F))) : 128)

  private func GlyphKeyPpem(p VulkanTextProvider, ppem int32, effBmp int32) int32 ->
    !p.OutlineHintingAvailable && p.HasColorBitmaps() ? effBmp : ppem

  private func GetGlyph(
    tbl VkProvGlyphs, run ShapedRun, gid uint32, ppem int32, bmp int32 = 0) VkAtlasGlyph? {
    let p = run.Provider
    let effBmp = EffectiveBitmapPpem(ppem, bmp)
    let key = PackVulkanTextGlyphKey(gid, GlyphKeyPpem(p, ppem, effBmp), 0u)
    if let ex = TryGetResidentGlyph(tbl, key) {
      if ex.RenderMode == ModeColorAtlas { colorAtlas?.TouchPage(ex.ColorPlacement.ImageId) }
      return ex
    }
    let hasPaint = (p.HasColorPaint() && p.GlyphHasColorPaint(gid))
      || (p.HasColorLayers() && p.GlyphHasColorLayers(gid))
    if hasPaint {
      if TryEncodeWithGrowth(p, gid, 0, true, out var paint) {
        if paint.Count > ColorPaintByteThreshold {
          if let b = StoreColorBitmapGlyph(tbl, run, gid, effBmp, key) { return b }
        }
        if paint.Count > 0 {
          if TryPackIntoAtlas(tbl, key, paint.Count, ModeColorPaint, out var g, out var pr) && g != nil {
            return g
          }
          if pr { return nil }
        }
      }
      if let b = StoreColorBitmapGlyph(tbl, run, gid, effBmp, key) { return b }
      colorGlyphFallback = true
    } else if p.HasColorBitmaps() || p.HasColorSvg() {
      if let b = StoreColorBitmapGlyph(tbl, run, gid, effBmp, key) { return b }
      if !p.HasColorBitmaps() { colorGlyphFallback = true }
    }
    if TryEncodeMonoGlyph(tbl, p, gid, ppem, key, out var mono, out var pr) { return pr ? nil : mono }
    if gid != 0u && TryEncodeWithGrowth(p, 0u, ppem, false, out var nd) && nd.Count > 0 {
      if TryPackIntoAtlas(tbl, key, nd.Count, ModeMono, out var packed, out var ndPr) && packed != nil {
        FallbackGlyphSkipCount++
        colorGlyphFallback = true
        return packed
      }
      if ndPr { return nil }
    }
    return CacheEmptyGlyph(tbl, key, ModeEmptySkip, true)
  }

  private func GetEffectOutlineGlyph(
    tbl VkProvGlyphs, run ShapedRun, gid uint32, ppem int32) VkAtlasGlyph? {
    if let fill = TryGetResidentGlyph(tbl, PackVulkanTextGlyphKey(gid, ppem, 0u))
      && (fill.RenderMode == ModeMono || fill.RenderMode == ModeEmptyInk) { return fill }
    let key = PackVulkanTextGlyphKey(gid, ppem, ModeMono)
    if let ex = TryGetResidentGlyph(tbl, key) { return ex }
    if TryEncodeMonoGlyph(tbl, run.Provider, gid, ppem, key, out var packed, out var pr) {
      return pr ? nil : packed
    }
    return CacheEmptyGlyph(tbl, key, ModeEmptySkip, true)
  }

  private func CachedGlyph(
    tbl VkProvGlyphs, p VulkanTextProvider, gid uint32, ppem int32, bmp int32 = 0) VkAtlasGlyph? {
    let k = PackVulkanTextGlyphKey(gid, GlyphKeyPpem(p, ppem, EffectiveBitmapPpem(ppem, bmp)), 0u)
    return TryGetResidentGlyph(tbl, k)
  }

  private func HintPpem(p VulkanTextProvider, fontSize float32) int32 {
    if !p.OutlineHintingAvailable || !(fontSize > 0.0F) { return 0 }
    let sc = fontSize * PixelScale
    if !Single.IsFinite(sc) || sc > 32.5F { return 0 }
    let fp = int32(MathF.Round(sc * 64.0F))
    return fp > 2080 ? 0 : Math.Max(1, fp)
  }

  private func BitmapPpem(fontSize float32) int32 {
    if !(fontSize > 0.0F) { return 0 }
    let sc = fontSize * PixelScale
    return Single.IsFinite(sc) ? Math.Max(1, int32(MathF.Round(sc))) : 0
  }

  private func CanRender(g VkAtlasGlyph) bool {
    if IsEmptyMode(g.RenderMode) { return true }
    if g.RenderMode == ModeColorAtlas { return colorAtlas?.IsPlacementResident(g.ColorPlacement) == true }
    if !TryGetAtlasState(g, out var s) || s == nil { return false }
    return IsStateRangeResident(s, uint64(g.ByteOffset) + uint64(g.ByteLength))
  }

  private func ProtectSegmentAtlases(seg VulkanRetainedTextSegment) bool {
    if seg.GlyphCount <= 0 || seg.GlyphCount != seg.RecordCount
      || seg.RunCount <= 0 || seg.RunCount > seg.Runs.Length
      || seg.GlyphCount > seg.Records.Length { return false }
    var baseIdx = 0
    for i in 0 ... seg.RunCount {
      let r = seg.Runs[i]
      if r.FirstInstance != baseIdx || r.InstanceCount <= 0
        || r.InstanceCount > seg.GlyphCount - baseIdx
        || !TryMarkAtlasActive(r.AtlasId, r.AtlasSlotHint) || r.ByteRangeEnd == 0uL
        || !IsAtlasRangeResident(r.AtlasId, r.ByteRangeEnd, r.AtlasSlotHint) { return false }
      baseIdx += r.InstanceCount
    }
    return baseIdx == seg.GlyphCount
  }

  private func CurrentState(out slot int32) VkAtlasState {
    EnsureAtlasStates()
    slot = atlasSet.CurrentAtlasIndex
    return states[slot] ?? throw InvalidOperationException("Vulkan current text atlas state is unavailable")
  }

  private func ClearAtlasStateSlot(i int32, s VkAtlasState) {
    RemoveStateGlyphs(s, i)
    states[i] = nil
  }

  private func EnsureAtlasStates() {
    if states.Length < atlasSet.AtlasSlotCapacity {
      Array.Resize(ref states, atlasSet.AtlasSlotCapacity)
      Array.Resize(ref activeAtlasUse, atlasSet.AtlasSlotCapacity)
    }
    for i in 0 ... states.Length {
      if atlasSet.IsActive(i) {
        let id = atlasSet.IdentityAt(i)
        if let s = states[i] && !SameResourceId(s.Identity, id) { ClearAtlasStateSlot(i, s) }
        if states[i] == nil { states[i] = VkAtlasState(atlasSet.AtlasAt(i), id) }
      } else if let s = states[i] { ClearAtlasStateSlot(i, s) }
    }
  }

  public func EvictionSerial(handle int32) uint64? ->
    handle != atlasSet.CurrentAtlasIndex && handle < activeAtlasUse.Length
      && !activeAtlasUse[handle] && atlasSet.IsActive(handle)
      && atlasSet.CanRetireAtlas(handle, completedSerial)
      ? atlasSet.LastUseSerial(handle) : nil

  public func Evict(handle int32) {
    if !atlasSet.TryRetireAtlas(handle, completedSerial) {
      throw InvalidOperationException("Vulkan text atlas eviction candidate did not retire")
    }
    EnsureAtlasStates()
  }

  private func RecycleAtlas(minBytes VkDeviceSize = 0uL) bool {
    EnsureAtlasStates()
    let idx = atlasSet.FindReclaimable(completedSerial, activeAtlasUse)
    if idx < 0 { return false }
    guard let s = states[idx] else {
      throw InvalidOperationException("Vulkan reclaimable text atlas state is unavailable")
    }
    var id ResourceId
    try { id = atlasSet.RecycleAtlas(idx, completedSerial, minBytes) } catch (_ Exception) {
      ClearAtlasStateSlot(idx, s)
      return false
    }
    RemoveStateGlyphs(s, idx)
    s.Reset(atlasSet.AtlasAt(idx), id)
    return true
  }

  private func RemoveStateGlyphs(s VkAtlasState, slot int32) {
    for k in 0 ... s.KeyCount {
      let e = s.Keys[k]
      if e.ProviderIndex >= 0 && e.ProviderIndex < tables.Length {
        if let t = tables[e.ProviderIndex] && t.Glyphs.TryGetValue(e.PackedKey, out var cur)
          && cur.AtlasSlotIndex == slot && SameResourceId(cur.AtlasId, s.Identity) {
          if t.Glyphs.Remove(e.PackedKey) && cachedGlyphCount > 0 { cachedGlyphCount-- }
          if t.Glyphs.Count == 0 {
            tables[e.ProviderIndex] = nil
            if Object.ReferenceEquals(lastTable, t) {
              lastProvider = nil
              lastTable = nil
            }
          }
        }
      }
      s.Keys[k] = VkGlyphRef{}
    }
    s.KeyCount = 0
  }

  private func TrimUnusedAtlasPages() {
    for i in 0 ... states.Length {
      guard let s = states[i] else { continue }
      if activeAtlasUse[i] {
        s.UnusedCompiles = 0
        continue
      }
      if s.UnusedCompiles < 2 { s.UnusedCompiles++ }
      if s.UnusedCompiles >= 2 && atlasSet.TryRetireAtlas(i, completedSerial) {
        ClearAtlasStateSlot(i, s)
      }
    }
    trimPages = atlasSet.AtlasCount > 1
    if !trimPages { states[atlasSet.CurrentAtlasIndex]!!.UnusedCompiles = 0 }
  }

  private func MarkActiveAtlas(g VkAtlasGlyph) {
    if g.RenderMode == ModeColorAtlas {
      colorAtlas?.TouchPage(g.ColorPlacement.ImageId)
    } else if !IsEmptyMode(g.RenderMode)
      && g.AtlasId.IsValid && TryGetAtlasState(g, out _) && g.AtlasSlotIndex < activeAtlasUse.Length {
      activeAtlasUse[g.AtlasSlotIndex] = true
    }
  }
}
