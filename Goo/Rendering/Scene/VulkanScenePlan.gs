package Goo

import System
import System.Buffers.Binary
import System.Collections.Generic
import System.Numerics
import System.Runtime.CompilerServices
import System.Runtime.InteropServices

internal func SceneSubNextVersion(value uint64) uint64 ->
  value == uint64.MaxValue ? 1uL : value + 1uL

internal func finiteVulkanSceneValue(value float32) bool -> Single.IsFinite(value)

internal func SceneSubRect(x float32, y float32, w float32, h float32) ConservativeBounds ->
  ConservativeBounds{ X: x, Y: y, Width: w, Height: h }

internal func SceneSubSameBounds(a ConservativeBounds, b ConservativeBounds) bool ->
  a.X == b.X && a.Y == b.Y && a.Width == b.Width && a.Height == b.Height

internal func unionVulkanSceneBounds(
  left ConservativeBounds, right ConservativeBounds) ConservativeBounds {
  let (x, y) = (MathF.Min(left.X, right.X), MathF.Min(left.Y, right.Y))
  return SceneSubRect(x, y, MathF.Max(left.Right, right.Right) - x, MathF.Max(left.Bottom, right.Bottom) - y)
}

internal func SceneSubUnionBounds(
  a ConservativeBounds, b ConservativeBounds) ConservativeBounds ->
  a.IsEmpty ? b : b.IsEmpty ? a : unionVulkanSceneBounds(a, b)

internal func SceneSubToBounds(r Rect) ConservativeBounds -> SceneSubRect(r.X, r.Y, r.W, r.H)

internal func SceneSubFBits(x float32) uint64 -> uint64(uint32(BitConverter.SingleToInt32Bits(x)))

internal func SceneSubExactBounds(a ConservativeBounds, b ConservativeBounds) bool ->
  SceneSubFBits(a.X) == SceneSubFBits(b.X) && SceneSubFBits(a.Y) == SceneSubFBits(b.Y)
    && SceneSubFBits(a.Width) == SceneSubFBits(b.Width) && SceneSubFBits(a.Height) == SceneSubFBits(b.Height)

internal func SceneSubHashMix(h uint64, v uint64) uint64 -> (h ^ v) * 1099511628211uL

internal func SceneSubClipBounds(a ConservativeBounds, b ConservativeBounds) ConservativeBounds {
  if a.IsEmpty || b.IsEmpty { return ConservativeBounds{} }
  let (l, t) = (MathF.Max(a.X, b.X), MathF.Max(a.Y, b.Y))
  let (r, bot) = (MathF.Min(a.Right, b.Right), MathF.Min(a.Bottom, b.Bottom))
  return r <= l || bot <= t ? ConservativeBounds{} : SceneSubRect(l, t, r - l, bot - t)
}

internal struct SceneSubHasher {
  internal var V uint64

  internal func U(x uint64) { V = SceneSubHashMix(V, x) }
  internal func U2(a uint64, b uint64) { V = SceneSubHashMix(SceneSubHashMix(V, a), b) }
  internal func U3(a uint64, b uint64, c uint64) {
    V = SceneSubHashMix(SceneSubHashMix(SceneSubHashMix(V, a), b), c)
  }
  internal func U4(a uint64, b uint64, c uint64, d uint64) {
    U2(a, b)
    U2(c, d)
  }
  internal func I(x int32) -> U(uint64(x))
  internal func F(x float32) -> U(SceneSubFBits(x))
  internal func F2(a float32, b float32) -> U2(SceneSubFBits(a), SceneSubFBits(b))
  internal func F4(a float32, b float32, c float32, d float32) ->
    U4(SceneSubFBits(a), SceneSubFBits(b), SceneSubFBits(c), SceneSubFBits(d))
  internal func V4x2(a Vector4, b Vector4) {
    F4(a.X, a.Y, a.Z, a.W)
    F4(b.X, b.Y, b.Z, b.W)
  }
  internal func Rect(b ConservativeBounds) -> F4(b.X, b.Y, b.Width, b.Height)
  internal func Res(r ResourceId) -> U3(uint64(int32(r.Kind)), r.LogicalId, r.Version)

  internal func Bytes(data Span[uint8]) {
    let words = MemoryMarshal.Cast[uint8, uint32](data)
    for i in 0 ... words.Length { U(uint64(words[i])) }
    for i in (words.Length << 2) ... data.Length { U(uint64(data[i])) }
  }
}

internal func SceneSubPixelExtent(
  left float32, top float32, right float32, bottom float32) (float32, float32, uint32, uint32) {
  let ox = MathF.Floor(left)
  let oy = MathF.Floor(top)
  return (ox, oy, uint32(MathF.Max(1.0F, MathF.Ceiling(right) - ox)),
    uint32(MathF.Max(1.0F, MathF.Ceiling(bottom) - oy)))
}

internal class VulkanRetainedTextValidation {
  shared {
    internal func ValidReferenceStorage(
      value CachedTextSegmentRefRecord, segment VulkanRetainedTextSegment) bool ->
      value.SegmentId != 0uL && value.SegmentId == segment.Id
        && value.SegmentVersion != 0uL && value.SegmentVersion == segment.Version
        && value.GlyphCount > 0 && value.GlyphCount == segment.GlyphCount
        && segment.RecordCount == segment.GlyphCount && segment.RecordCount <= segment.Records.Length
        && segment.RunCount > 0 && segment.RunCount <= segment.Runs.Length

    internal func SameBounds(left ConservativeBounds, right ConservativeBounds) bool ->
      SceneSubSameBounds(left, right)
  }
}

internal func SceneSubExactFloat(a float32, b float32) bool ->
  BitConverter.SingleToInt32Bits(a) == BitConverter.SingleToInt32Bits(b)

internal struct SceneSubBuf[T any] {
  internal var Items []T
  internal var Count int32

  internal func Init(cap int32) {
    Items = cap > 0 ? [cap]T : Array.Empty[T]()
    Count = 0
  }

  internal func Grow(required int32, minCap int32 = 1) {
    let missing = Object.ReferenceEquals(Items, nil)
    if missing || required > Items.Length {
      Items = GrowArray(missing ? Array.Empty[T]() : Items, Count, required, minCap)
    }
  }

  internal func Push(value T, minCap int32 = 1) int32 {
    if Count >= Int32.MaxValue { throw OverflowException("SceneFrame count overflow") }
    Grow(Count + 1, minCap)
    Items[Count] = value
    return Count++
  }

  internal func Reserve(additional int32) int32 {
    let start = Count
    Grow(start + additional, 8)
    Count = start + additional
    return start
  }

  internal func Span1(i int32) Span[T] -> MemoryExtensions.AsSpan(Items, i, 1)
  internal func Slice(s int32, c int32) Span[T] -> MemoryExtensions.AsSpan(Items, s, c)
  internal func AllocatedBytes() int64 ->
    Object.ReferenceEquals(Items, nil) ? 0L : int64(Items.Length) * int64(Unsafe.SizeOf[T]())
}

private data struct SceneSubFxKey(Id uint64, Ver uint64, Len int32, Off int32)
private data struct SceneSubFxPackKey(
  D0 SceneSubFxKey, D1 SceneSubFxKey, D2 SceneSubFxKey, D3 SceneSubFxKey)

internal partial class SceneFrame {
  private const HashOffset uint64 = 14695981039346656037uL
  private const FxBudgetBytes int32 = 67108864

  internal var Scaled bool
  internal var ViewportBounds ConservativeBounds
  private var chunks SceneSubBuf[SceneChunk]
  private var drawRefs SceneSubBuf[DrawRef]
  private var resRefs SceneSubBuf[ResourceId]
  private var solids SceneSubBuf[SolidBoxRecord]
  private var roundeds SceneSubBuf[RoundedBoxRecord]
  private var borders SceneSubBuf[PerEdgeBorderRecord]
  private var stops SceneSubBuf[GradientStopRecord]
  private var linears SceneSubBuf[LinearGradientRecord]
  private var radials SceneSubBuf[RadialGradientRecord]
  private var images SceneSubBuf[CachedImageRefRecord]
  private var texts SceneSubBuf[CachedTextSegmentRefRecord]
  private var paths SceneSubBuf[AnalyticPathBandRecord]
  private var pathEncs []PathBandEncoding?
  private var pathOffs []uint32
  private var pathCount int32
  private var pathWords uint32
  private let pathMap Dictionary[uint64, uint32] = Dictionary[uint64, uint32]()
  private var transforms SceneSubBuf[TransformRecord]
  private var trLimit int32 = Int32.MaxValue
  private var rectClips SceneSubBuf[RectClipRecord]
  private var clipMasks SceneSubBuf[ClipMaskRecord]
  private var clipChains SceneSubBuf[ClipChainRecord]
  private var shadows SceneSubBuf[ShadowRecord]
  private var underlines SceneSubBuf[UnderlineRecord]
  private var layers SceneSubBuf[LayerRecord]
  private var layerBdBounds Dictionary[int32, ConservativeBounds]?
  private var covs SceneSubBuf[VulkanSceneLayerCoverage]
  private var covLimit int32 = Int32.MaxValue
  private var effects SceneSubBuf[ShaderEffectRecord]
  private var blurs SceneSubBuf[BackdropBlurRecord]

  private var activeChunk int32 = -1
  private var activeChain int32
  private var activeTr int32 = -1
  private var recordOps uint64

  private var fxData []uint8 = [256]uint8
  private var fxLen int32
  private var fxPrevLen int32
  private var fxSigs []SceneSubFxKey = [16]SceneSubFxKey
  private var fxSigCount int32
  private var fxPrevSigs int32
  private var fxVer uint64
  private var fxChanged bool
  private var fxFinal bool = true
  private let fxPacks Dictionary[SceneSubFxPackKey, uint64] = Dictionary[SceneSubFxPackKey, uint64]()

  internal convenience init() { init(8) }

  internal init(capacity int32, deferTransforms bool = false) {
    ReqRange(capacity > 0 && capacity <= Int32.MaxValue, "capacity")
    chunks.Init(capacity)
    drawRefs.Init(capacity)
    resRefs.Init(capacity)
    solids.Init(capacity)
    roundeds.Init(capacity)
    borders.Init(capacity)
    stops.Init(capacity)
    linears.Init(capacity)
    radials.Init(capacity)
    images.Init(capacity)
    texts.Init(capacity)
    paths.Init(capacity)
    pathEncs = [capacity]PathBandEncoding?
    pathOffs = [capacity]uint32
    transforms.Init(deferTransforms ? 0 : capacity)
    rectClips.Init(capacity)
    clipMasks.Init(capacity)
    clipChains.Init(capacity)
    shadows.Init(capacity)
    underlines.Init(capacity)
    layers.Init(capacity)
    covs.Init(0)
    effects.Init(capacity)
    blurs.Init(capacity)
  }

  internal prop Chunks []SceneChunk { get -> chunks.Items }
  internal prop ChunkCount int32 { get -> chunks.Count }
  internal prop DrawRefs []DrawRef { get -> drawRefs.Items }
  internal prop DrawRefCount int32 { get -> drawRefs.Count }
  internal prop ResourceRefs []ResourceId { get -> resRefs.Items }
  internal prop ResourceRefCount int32 { get -> resRefs.Count }
  internal prop SolidBoxes []SolidBoxRecord { get -> solids.Items }
  internal prop SolidBoxCount int32 { get -> solids.Count }
  internal prop RoundedBoxes []RoundedBoxRecord { get -> roundeds.Items }
  internal prop RoundedBoxCount int32 { get -> roundeds.Count }
  internal prop PerEdgeBorders []PerEdgeBorderRecord { get -> borders.Items }
  internal prop PerEdgeBorderCount int32 { get -> borders.Count }
  internal prop GradientStops []GradientStopRecord { get -> stops.Items }
  internal prop GradientStopCount int32 { get -> stops.Count }
  internal prop LinearGradients []LinearGradientRecord { get -> linears.Items }
  internal prop LinearGradientCount int32 { get -> linears.Count }
  internal prop RadialGradients []RadialGradientRecord { get -> radials.Items }
  internal prop RadialGradientCount int32 { get -> radials.Count }
  internal prop CachedImages []CachedImageRefRecord { get -> images.Items }
  internal prop CachedImageCount int32 { get -> images.Count }
  internal prop CachedTextSegments []CachedTextSegmentRefRecord { get -> texts.Items }
  internal prop CachedTextSegmentCount int32 { get -> texts.Count }
  internal prop AnalyticPathBands []AnalyticPathBandRecord { get -> paths.Items }
  internal prop AnalyticPathBandCount int32 { get -> paths.Count }
  internal prop PathEncodings []PathBandEncoding? { get -> pathEncs }
  internal prop PathOffsets []uint32 { get -> pathOffs }
  internal prop PathCount int32 { get -> pathCount }
  internal prop PathWordCount uint32 { get -> pathWords }
  internal prop Transforms []TransformRecord { get -> transforms.Items }
  internal prop TransformCount int32 { get -> transforms.Count }
  internal prop RectClips []RectClipRecord { get -> rectClips.Items }
  internal prop RectClipCount int32 { get -> rectClips.Count }
  internal prop ClipMasks []ClipMaskRecord { get -> clipMasks.Items }
  internal prop ClipMaskCount int32 { get -> clipMasks.Count }
  internal prop ClipChains []ClipChainRecord { get -> clipChains.Items }
  internal prop ClipChainCount int32 { get -> clipChains.Count }
  internal prop Shadows []ShadowRecord { get -> shadows.Items }
  internal prop ShadowCount int32 { get -> shadows.Count }
  internal prop Underlines []UnderlineRecord { get -> underlines.Items }
  internal prop UnderlineCount int32 { get -> underlines.Count }
  internal prop Layers []LayerRecord { get -> layers.Items }
  internal prop LayerCount int32 { get -> layers.Count }
  internal prop LayerCoverage []VulkanSceneLayerCoverage { get -> covs.Items }
  internal prop LayerCoverageCount int32 { get -> covs.Count }
  internal prop ShaderEffects []ShaderEffectRecord { get -> effects.Items }
  internal prop ShaderEffectCount int32 { get -> effects.Count }
  internal prop BackdropBlurs []BackdropBlurRecord { get -> blurs.Items }
  internal prop BackdropBlurCount int32 { get -> blurs.Count }
  internal prop ActiveTransformIndex int32 { get -> activeTr }
  internal prop ActiveChunk int32 { get -> activeChunk }
  internal prop ActiveClipChainId int32 { get -> activeChain }
  internal prop RecordOperations uint64 { get -> recordOps }
  internal prop ShaderEffectDataBytes []uint8 { get -> fxData }
  internal prop ShaderEffectDataByteCount int32 { get -> fxLen }
  internal prop ShaderEffectDataVersion uint64 {
    get {
      FinalizeFxVersion()
      return fxVer
    }
  }
  internal prop ShaderPlaybackActive bool {
    get {
      for i in 0 ... effects.Count {
        if effects.Items[i].Program?.PlaybackActive == true { return true }
      }
      return false
    }
  }

  internal func Reset() {
    if activeChunk >= 0 { throw InvalidOperationException("SceneFrame has an open chunk") }
    Scaled = false
    ViewportBounds = ConservativeBounds{}
    Array.Clear(effects.Items, 0, effects.Count)
    Array.Clear(texts.Items, 0, texts.Count)
    Array.Clear(pathEncs, 0, pathCount)
    FinalizeFxVersion()
    fxPrevSigs = fxSigCount
    fxPrevLen = fxLen
    fxSigCount = 0
    fxLen = 0
    fxPacks.Clear()
    fxChanged = false
    fxFinal = false
    chunks.Count = 0
    drawRefs.Count = 0
    resRefs.Count = 0
    solids.Count = 0
    roundeds.Count = 0
    borders.Count = 0
    stops.Count = 0
    linears.Count = 0
    radials.Count = 0
    images.Count = 0
    texts.Count = 0
    paths.Count = 0
    pathCount = 0
    pathWords = 0u
    pathMap.Clear()
    transforms.Count = 0
    rectClips.Count = 0
    clipMasks.Count = 0
    clipChains.Count = 1
    clipChains.Items[0] = ClipChainRecord{ ParentIndex: -1, MaskIndex: -1 }
    shadows.Count = 0
    underlines.Count = 0
    layers.Count = 0
    layerBdBounds?.Clear()
    covs.Count = 0
    effects.Count = 0
    blurs.Count = 0
    activeChunk = -1
    activeChain = 0
    activeTr = -1
  }

  internal func ResetForReuse() -> Reset()

  internal func BeginChunk(ownerId uint64, version uint64, bounds ConservativeBounds, dirty bool) int32 {
    if activeChunk >= 0 { throw InvalidOperationException("SceneFrame has an open chunk") }
    ReqRange(ownerId != 0uL && version != 0uL, "chunk")
    activeChunk = chunks.Push(SceneChunk{
      OwnerId: ownerId, Version: version, Bounds: bounds, FirstDraw: drawRefs.Count,
      FirstResource: resRefs.Count, Dirty: dirty, TransformIndex: activeTr,
    })
    return activeChunk
  }

  internal func EndChunk(computeDigests bool = true) {
    RequireOpenChunk()
    let i = activeChunk
    chunks.Items[i].DrawCount = drawRefs.Count - chunks.Items[i].FirstDraw
    chunks.Items[i].ResourceCount = resRefs.Count - chunks.Items[i].FirstResource
    activeChunk = -1
    chunks.Items[i].ContentKey = computeDigests ? ChunkContentDigest(i) : 0uL
  }

  internal func SetChunkRetainedMeta(chunkIndex int32, cachedHit bool, contentKey uint64) {
    chunks.Items[chunkIndex].CachedHit = cachedHit
    chunks.Items[chunkIndex].ContentKey = contentKey
  }

  internal func AddSolidBox(value SolidBoxRecord) int32 ->
    EmitDraw(ref solids, value, value.TransformIndex, SceneDrawKind.SolidBox)

  internal func AddRoundedBox(value RoundedBoxRecord) int32 ->
    EmitDraw(ref roundeds, value, value.TransformIndex, SceneDrawKind.RoundedBox)

  internal func AddPerEdgeBorder(value PerEdgeBorderRecord) int32 ->
    EmitDraw(ref borders, value, value.TransformIndex, SceneDrawKind.PerEdgeBorder)

  internal func AddGradientStop(value GradientStopRecord) int32 {
    RequireOpenChunk()
    return PushRec(ref stops, value)
  }

  private func CheckStops(s int32, c int32) ->
    ReqRange(s >= 0 && c >= 2 && s <= stops.Count && c <= stops.Count - s, "gradient stop range")

  internal func AddLinearGradient(value LinearGradientRecord) int32 {
    CheckStops(value.StopStart, value.StopCount)
    return EmitDraw(ref linears, value, value.TransformIndex, SceneDrawKind.LinearGradient)
  }

  internal func AddRadialGradient(value RadialGradientRecord) int32 {
    CheckStops(value.StopStart, value.StopCount)
    return EmitDraw(ref radials, value, value.TransformIndex, SceneDrawKind.RadialGradient)
  }

  internal func AddCachedImage(value CachedImageRefRecord) int32 {
    let idx = EmitDraw(ref images, value, value.TransformIndex, SceneDrawKind.CachedImage)
    if value.ImageId.IsValid { let _ = resRefs.Push(value.ImageId) }
    if value.SamplerId.IsValid { let _ = resRefs.Push(value.SamplerId) }
    return idx
  }

  internal func AddCachedTextSegment(value CachedTextSegmentRefRecord) int32 {
    RequireOpenChunk()
    guard let seg = value.Segment else { throw ArgumentNullException("segment") }
    Req(VulkanRetainedTextValidation.ValidReferenceStorage(value, seg)
      && seg.ClipChainId >= 0 && activeChain == seg.ClipChainId
      && value.FirstInstance == -1 && seg.AtlasGeneration != 0uL
      && ValidTextB(value.Bounds) && ValidTextB(seg.Bounds)
      && SceneSubSameBounds(value.Bounds, seg.Bounds), "cached text segment")
    if seg.SceneValidationVersion != seg.Version {
      let pt = seg.ParentTransform
      Req(Finite4(pt.A, pt.B, pt.C, pt.D) && Finite4(pt.TX, pt.TY, seg.FontSize, seg.LineX)
        && Finite4(seg.Baseline, seg.EffectRadiusPixels, seg.EffectOffsetX, seg.EffectOffsetY)
        && seg.FontSize >= 0.0F && seg.EffectRadiusPixels >= 0.0F, "cached text segment params")
      var first = 0
      for i in 0 ... seg.RunCount {
        let run = seg.Runs[i]
        let s = seg.Records[run.FirstInstance]
        Req(run.FirstInstance == first && run.InstanceCount > 0 && run.InstanceCount <= seg.GlyphCount - first
          && run.AtlasId.IsValid && run.AtlasId.Kind == SceneResourceKind.Atlas
          && run.PipelineKind <= 1u && run.ByteRangeEnd != 0uL
          && Finite4(s.transform_m00, s.transform_m01, s.transform_m10, s.transform_m11)
          && Finite4(s.transform_m30, s.transform_m31, s.runOrigin_x, s.runOrigin_y)
          && Single.IsFinite(s.foreground_w) && s.foreground_w >= 0.0F && s.foreground_w <= 1.0F
          && s.glyphBounds_x < s.glyphBounds_z && s.glyphBounds_y < s.glyphBounds_w
          && s.glyphInput_y <= 3u && s.glyphInput_z == uint32(seg.ClipChainId), "cached text run")
        first += run.InstanceCount
      }
      Req(first == seg.GlyphCount, "cached text run count")
      seg.SceneValidationVersion = seg.Version
    }
    for i in 0 ... seg.RunCount { let _ = resRefs.Push(seg.Runs[i].AtlasId) }
    chunks.Items[activeChunk].TextBounds = SceneSubUnionBounds(
      chunks.Items[activeChunk].TextBounds, value.Bounds)
    var r = value
    r.TransformIndex = activeTr
    let idx = PushRec(ref texts, r)
    PushDrawRef(SceneDrawKind.CachedTextSegment, idx)
    return idx
  }

  internal func GetOrAddPath(encoding PathBandEncoding) uint32 {
    if encoding == nil { throw ArgumentNullException("encoding") }
    if pathMap.TryGetValue(encoding.EncodingId, out var baseWord) { return baseWord }
    let w = encoding.WordCount
    ReqRange(w > 0 && uint64(pathWords) + uint64(w) <= uint64(UInt32.MaxValue), "encoding")
    if pathCount >= Int32.MaxValue { throw OverflowException("SceneFrame count overflow") }
    if pathCount + 1 > pathEncs.Length {
      pathEncs = GrowArray(pathEncs, pathCount, pathCount + 1, 1)
      pathOffs = GrowArray(pathOffs, pathCount, pathCount + 1, 1)
    }
    let off = pathWords
    pathEncs[pathCount] = encoding
    pathOffs[pathCount++] = off
    pathWords += uint32(w)
    pathMap.Add(encoding.EncodingId, off)
    return off
  }

  internal func AddAnalyticPathBand(value AnalyticPathBandRecord) int32 {
    ReqRange(value.Encoding != nil && value.AtlasWordCount != 0u
      && value.ScaleX != 0.0F && value.ScaleY != 0.0F, "analytic path band")
    return EmitDraw(ref paths, value, value.TransformIndex, SceneDrawKind.AnalyticPathBand)
  }

  internal func AddTransform(value TransformRecord) int32 {
    RequireOpenChunk()
    ValidateTrIdx(value.ParentIndex)
    let idx = PushBounded(ref transforms, value, trLimit, "Scene transform growth exceeds bound")
    PushDrawRef(SceneDrawKind.Transform, idx)
    return idx
  }

  internal func AddRectClipBegin(value RectClipRecord) int32 -> AddRectClip(value, true)
  internal func AddRectClipEnd(value RectClipRecord) int32 -> AddRectClip(value, false)

  private func AddRectClip(v RectClipRecord, begin bool) int32 {
    ReqRange(v.ParentIndex == -1 || (v.ParentIndex >= 0 && v.ParentIndex < rectClips.Count), "rect clip")
    return EmitDraw(ref rectClips, v, v.TransformIndex,
      begin ? SceneDrawKind.RectClipBegin : SceneDrawKind.RectClipEnd)
  }

  internal func AddClipMask(value ClipMaskRecord) int32 {
    RequireOpenChunk()
    ValidateTrIdx(value.TransformIndex)
    ReqRange(value.IsAnalytic || (value.AtlasWordCount != 0u && value.Encoding != nil), "clip mask")
    return PushRec(ref clipMasks, value)
  }

  internal func AddClipChain(value ClipChainRecord) int32 {
    RequireOpenChunk()
    ReqRange(value.ParentIndex >= 0 && value.ParentIndex < clipChains.Count
      && value.Depth > 0 && value.Depth <= 8
      && value.MaskIndex >= 0 && value.MaskIndex < clipMasks.Count, "clip chain")
    return PushRec(ref clipChains, value)
  }

  internal func AddZeroClipChain(parentIndex int32, contentKey uint64) int32 {
    RequireOpenChunk()
    ReqRange(parentIndex >= 0 && parentIndex < clipChains.Count, "clip chain")
    let depth = parentIndex == 0 ? 0 : clipChains.Items[parentIndex].Depth
    ReqRange(depth < 8, "clip chain depth")
    return PushRec(ref clipChains, ClipChainRecord{
      ParentIndex: parentIndex, MaskIndex: -1, Depth: depth + 1,
      Flags: uint32(SceneClipChainFlags.Zero), ContentKey: contentKey,
    })
  }

  internal func SetActiveTransform(index int32) {
    ValidateTrIdx(index)
    activeTr = index
    if activeChunk >= 0 { chunks.Items[activeChunk].TransformIndex = index }
  }

  internal func SetActiveClipChain(value int32) {
    ReqRange(value >= 0 && value < clipChains.Count, "clip chain")
    activeChain = value
  }

  internal func AddShadow(value ShadowRecord) int32 {
    ReqRange(value.MaskIndex >= -1 && value.MaskIndex < clipMasks.Count, "shadow mask")
    return EmitDraw(ref shadows, value, value.TransformIndex, SceneDrawKind.Shadow)
  }

  internal func AddUnderline(value UnderlineRecord) int32 {
    let idx = EmitDraw(ref underlines, value, value.TransformIndex, SceneDrawKind.Underline)
    chunks.Items[activeChunk].Bounds = SceneSubUnionBounds(chunks.Items[activeChunk].Bounds, value.Bounds)
    return idx
  }

  internal func AddLayerBegin(value LayerRecord) int32 -> AddLayerCore(value, SceneDrawKind.LayerBegin)
  internal func AddLayerEnd(value LayerRecord) int32 -> AddLayerCore(value, SceneDrawKind.LayerEnd)

  internal func AddGeneratorEffect(value LayerRecord) int32 {
    Req(value.EffectIndex >= 0 && value.Flags == 0u && value.EffectIndex < effects.Count
      && effects.Items[value.EffectIndex].Program?.SourceIndependent == true, "generator effect")
    return AddLayerCore(value, SceneDrawKind.GeneratorEffect)
  }

  private func AddLayerCore(v LayerRecord, kind SceneDrawKind) int32 {
    RequireOpenChunk()
    Req(v.ReferenceIndex >= -1 && v.ReferenceIndex < covs.Count
      && (v.EffectIndex >= 0) == (v.ReferenceIndex >= 0)
      && v.OffscreenTargetId.IsValid && v.OffscreenTargetId.Kind == SceneResourceKind.OffscreenTarget
      && Single.IsFinite(v.OriginX) && Single.IsFinite(v.OriginY), "layer record")
    ReqRange(v.ExtentWidth != 0u && v.ExtentHeight != 0u && Single.IsFinite(v.Opacity)
      && v.Opacity >= 0.0F && v.Opacity <= 1.0F && v.EffectIndex >= -1
      && v.EffectIndex < effects.Count, "layer")
    if v.BlendMode > uint32(int32(BlendMode.Luminosity)) {
      throw NotSupportedException("unknown layer blend mode")
    }
    if v.EffectIndex >= 0 {
      let e = effects.Items[v.EffectIndex]
      Req(e.Program != nil && e.ProgramId == v.EffectProgramId && e.Version == v.EffectVersion
        && e.DataByteCount >= 32
        && uint64(e.DataWordOffset) * 4uL + uint64(e.DataByteCount) <= uint64(fxLen), "layer effect")
    } else { Req(v.EffectProgramId == 0uL && v.EffectVersion == 0uL, "layer effect identity") }
    if kind != SceneDrawKind.GeneratorEffect { ValidateTrIdx(v.TransformIndex) }
    let idx = PushRec(ref layers, v)
    if kind != SceneDrawKind.GeneratorEffect {
      layers.Items[idx].DrawOrdinal = drawRefs.Count
      let _ = resRefs.Push(v.OffscreenTargetId)
    }
    if v.EffectIndex >= 0 {
      let _ = resRefs.Push(ResourceId{
        Kind: SceneResourceKind.Pipeline, LogicalId: v.EffectProgramId, Version: 1uL,
      })
    }
    PushDrawRef(kind, idx)
    return idx
  }

  internal func AddBackdropBlur(value BackdropBlurRecord) int32 {
    RequireOpenChunk()
    ValidateTrIdx(value.TransformIndex)
    Req(value.Sigma > 0.0F && Single.IsFinite(value.Sigma) && Single.IsFinite(value.OriginX)
      && Single.IsFinite(value.OriginY) && value.ExtentWidth != 0u && value.ExtentHeight != 0u,
      "backdrop blur")
    var stored = value
    stored.DrawOrdinal = drawRefs.Count
    let idx = PushRec(ref blurs, stored)
    if stored.OffscreenTargetId.IsValid { let _ = resRefs.Push(stored.OffscreenTargetId) }
    PushDrawRef(SceneDrawKind.BackdropBlur, idx)
    return idx
  }

  internal func AddShaderEffect(value ShaderEffectSnapshot) int32 {
    RequireOpenChunk()
    try {
      Req(value.Program != nil && value.ProgramId != 0uL && value.Version != 0uL, "shader effect")
      if effects.Count >= Int32.MaxValue { throw OverflowException("SceneFrame count overflow") }
      effects.Grow(effects.Count + 1)
      let packed = PackFxData(value)
      return PushRec(ref effects, ShaderEffectRecord{
        Program: value.Program, ProgramId: value.ProgramId, Version: value.Version,
        SamplesBackdrop: value.SamplesBackdrop, BackdropBlur: value.BackdropBlur,
        ElapsedSeconds: value.ElapsedSeconds, Parameter0: value.Parameter0, Parameter1: value.Parameter1,
        Parameter2: value.Parameter2, Parameter3: value.Parameter3, Parameter4: value.Parameter4,
        Parameter5: value.Parameter5, Parameter6: value.Parameter6, Parameter7: value.Parameter7,
        DataWordOffset: uint32(packed >> 32), DataByteCount: int32(packed & 4294967295uL),
      })
    } finally {
      value.Data0.Release()
      value.Data1.Release()
      value.Data2.Release()
      value.Data3.Release()
    }
  }

  internal func AddLayerCoverage(value VulkanSceneLayerCoverage) int32 ->
    PushBounded(ref covs, value, covLimit, "Layer coverage exceeds bound")

  internal func BoundLayerCoverage(nodes int32, trim bool = false) {
    covLimit = int32(Math.Min(int64(Int32.MaxValue), int64(nodes) * 2L))
    if trim { TrimBounded(ref covs, covLimit, "Layer coverage exceeds bound") }
  }

  internal func BoundTransforms(nodes int32, trim bool = false) {
    trLimit = int32(Math.Min(int64(Int32.MaxValue), int64(nodes) * 3L))
    if trim { TrimBounded(ref transforms, trLimit, "Scene transform count exceeds bound") }
  }

  internal func AddLayerBackdropBounds(firstLayerId int32, capture ConservativeBounds) {
    let bounds = layerBdBounds ??= Dictionary[int32, ConservativeBounds]()
    var id = firstLayerId
    while id != 0 {
      let li = id - 1
      bounds[li] = bounds.TryGetValue(li, out var prior) ? unionVulkanSceneBounds(prior, capture) : capture
      id = layers.Items[li].ParentClipLayerId
    }
  }

  internal func Layer(index int32) LayerRecord {
    var v = PlaceLayer(index, layers.Items[index])
    let (r, b) = (v.OriginX + float32(v.ExtentWidth), v.OriginY + float32(v.ExtentHeight))
    if v.EffectIndex < 0 {
      v.Bounds = SceneSubClipBounds(v.Bounds,
        SceneSubRect(v.OriginX, v.OriginY, float32(v.ExtentWidth), float32(v.ExtentHeight)))
    }
    if (v.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u {
      if let bd = layerBdBounds && bd.TryGetValue(index, out var cap)
        && (cap.X < v.OriginX || cap.Y < v.OriginY || cap.Right > r || cap.Bottom > b) {
        v.Flags |= uint32(LayerRecordFlags.ExpandedBackdropCapture)
        v.OriginX = MathF.Min(v.OriginX, MathF.Floor(cap.X))
        v.OriginY = MathF.Min(v.OriginY, MathF.Floor(cap.Y))
        v.ExtentWidth = uint32(MathF.Max(r, MathF.Ceiling(cap.Right)) - v.OriginX)
        v.ExtentHeight = uint32(MathF.Max(b, MathF.Ceiling(cap.Bottom)) - v.OriginY)
      }
    }
    return v
  }

  private func SetExtent(
    ref ox float32, ref oy float32, ref ew uint32, ref eh uint32,
    l float32, t float32, r float32, b float32) {
    let (x, y, w, h) = SceneSubPixelExtent(l, t, r, b)
    ox = x
    oy = y
    ew = w
    eh = h
  }

  internal func BackdropBlur(index int32) BackdropBlurRecord {
    let v = blurs.Items[index]
    let sc = ScrollOffset(v.TransformIndex)
    if sc.X == 0.0F && sc.Y == 0.0F { return v }
    var res = v
    let (l, t, r, b) = ClampToViewport(v.PaintBounds.X - sc.X, v.PaintBounds.Y - sc.Y,
      v.PaintBounds.Right - sc.X, v.PaintBounds.Bottom - sc.Y)
    res.Bounds = SceneSubRect(l, t, MathF.Max(0.0F, r - l), MathF.Max(0.0F, b - t))
    let o = v.Sigma * 3.0F
    let (cl, ct, cr, cb) = ClampToViewport(l - o, t - o, r + o, b + o)
    SetExtent(ref res.OriginX, ref res.OriginY, ref res.ExtentWidth, ref res.ExtentHeight, cl, ct, cr, cb)
    return res
  }

  internal func ScrollOffset(index int32) ScrollTranslation {
    var (x, y, px, py) = (0.0F, 0.0F, 0.0F, 0.0F)
    var steps = 0
    var cur = index
    while cur >= 0 {
      if cur >= transforms.Count || steps++ >= transforms.Count {
        throw InvalidOperationException("Vulkan scene transform chain is invalid")
      }
      let v = transforms.Items[cur]
      if v.IsScrollPlacement {
        x += v.TX
        y += v.TY
        px += v.ScrollPixelX
        py += v.ScrollPixelY
      }
      cur = v.ParentIndex
    }
    if cur != -1 { throw InvalidOperationException("Vulkan scene transform parent is invalid") }
    return ScrollTranslation(x, y, px, py)
  }

  internal func ChunkContentDigest(chunkIndex int32) uint64 {
    if activeChunk >= 0 { throw InvalidOperationException("SceneFrame has an open chunk") }
    ReqRange(chunkIndex >= 0 && chunkIndex < chunks.Count, "chunkIndex")
    let c = chunks.Items[chunkIndex]
    var h = SceneSubHasher{ V: HashOffset }
    h.Rect(c.Bounds)
    h.U2(uint64(c.DrawCount), uint64(c.ResourceCount))
    var lastChain int32 = -1
    var lastDig uint64 = 0uL
    for i in c.FirstDraw ... c.FirstDraw + c.DrawCount {
      let r = drawRefs.Items[i]
      if r.ClipChainId != lastChain {
        lastChain = r.ClipChainId
        lastDig = ClipChainContentDigest(r.ClipChainId)
      }
      h.U3(uint64(int32(r.Kind)), uint64(r.Flags), lastDig)
      HashDraw(ref h, r)
    }
    for i in c.FirstResource ... c.FirstResource + c.ResourceCount { h.Res(resRefs.Items[i]) }
    return h.V
  }

  internal func ClipChainContentDigest(chainId int32) uint64 {
    var h = SceneSubHasher{ V: HashOffset }
    HashClipChain(ref h, chainId)
    return h.V
  }

  internal func DrawContentDigest(reference DrawRef) uint64 {
    var h = SceneSubHasher{ V: HashOffset }
    h.I(int32(reference.Kind))
    HashDraw(ref h, reference)
    HashClipChain(ref h, reference.ClipChainId)
    return h.V
  }

  private func HashClipChain(ref h SceneSubHasher, chainId int32) {
    h.I(chainId)
    var cur = chainId
    var steps = 0
    while cur > 0 && cur < clipChains.Count && steps++ < clipChains.Count {
      let c = clipChains.Items[cur]
      h.U2(c.ContentKey, uint64(c.Flags))
      if c.MaskIndex >= 0 && c.MaskIndex < clipMasks.Count {
        let m = clipMasks.Items[c.MaskIndex]
        h.U4(m.ContentKey, uint64(m.FillRule), m.Encoding?.EncodingId ?? 0uL, m.GeometryRevision)
        h.Rect(m.Bounds)
        h.U2((m.AnalyticBox ? 1uL : 0uL) | (m.LinearMask ? 2uL : 0uL), uint64(m.TransformIndex))
        h.F4(m.RadiusTopLeft, m.RadiusTopRight, m.RadiusBottomRight, m.RadiusBottomLeft)
        h.F4(m.ScaleX, m.ScaleY, m.TranslateX, m.TranslateY)
        HashPathStroke(ref h, m.Stroke)
      }
      cur = c.ParentIndex
    }
  }

  private func HashRec[T struct](ref h SceneSubHasher, b SceneSubBuf[T], i int32) ->
    h.Bytes(MemoryMarshal.Cast[T, uint8](b.Span1(i)))

  private func HashStops(ref h SceneSubHasher, s int32, c int32) {
    if c > 0 { h.Bytes(MemoryMarshal.Cast[GradientStopRecord, uint8](stops.Slice(s, c))) }
  }

  private func HashDraw(ref h SceneSubHasher, r DrawRef) {
    let i = r.Index
    switch r.Kind {
      case SceneDrawKind.SolidBox { HashRec(ref h, solids, i) }
      case SceneDrawKind.RoundedBox { HashRec(ref h, roundeds, i) }
      case SceneDrawKind.PerEdgeBorder { HashRec(ref h, borders, i) }
      case SceneDrawKind.LinearGradient {
        HashRec(ref h, linears, i)
        HashStops(ref h, linears.Items[i].StopStart, linears.Items[i].StopCount)
      }
      case SceneDrawKind.RadialGradient {
        HashRec(ref h, radials, i)
        HashStops(ref h, radials.Items[i].StopStart, radials.Items[i].StopCount)
      }
      case SceneDrawKind.CachedImage { HashRec(ref h, images, i) }
      case SceneDrawKind.CachedTextSegment {
        let v = texts.Items[i]
        h.Rect(v.Bounds)
        h.U4(v.SegmentId, v.SegmentVersion, uint64(v.GlyphCount), uint64(v.TransformIndex))
      }
      case SceneDrawKind.AnalyticPathBand {
        let v = paths.Items[i]
        h.Rect(v.Bounds)
        h.U4(v.Encoding?.EncodingId ?? 0uL, v.GeometryRevision, uint64(v.AtlasWordCount), uint64(v.FillColor))
        h.U2(uint64(v.FillRule), uint64(v.TransformIndex))
        h.F(v.Opacity)
        h.F4(v.ScaleX, v.ScaleY, v.TranslateX, v.TranslateY)
        HashPathStroke(ref h, v.Stroke)
      }
      case SceneDrawKind.Transform { HashRec(ref h, transforms, i) }
      case SceneDrawKind.RectClipBegin, SceneDrawKind.RectClipEnd { HashRec(ref h, rectClips, i) }
      case SceneDrawKind.Shadow { HashRec(ref h, shadows, i) }
      case SceneDrawKind.Underline { HashRec(ref h, underlines, i) }
      case SceneDrawKind.LayerBegin, SceneDrawKind.LayerEnd, SceneDrawKind.GeneratorEffect {
        let v = layers.Items[i]
        h.Rect(v.Bounds)
        if v.ReferenceIndex >= 0 { HashRec(ref h, covs, v.ReferenceIndex) }
        h.F2(v.OriginX, v.OriginY)
        h.F(v.Opacity)
        h.U4(uint64(v.ExtentWidth), uint64(v.ExtentHeight), uint64(v.BlendMode), uint64(v.Flags))
        h.Res(v.OffscreenTargetId)
        h.U4(v.EffectProgramId, v.EffectVersion, uint64(v.EffectIndex), uint64(v.TransformIndex))
        if v.EffectIndex >= 0 {
          let e = effects.Items[v.EffectIndex]
          h.F2(e.ElapsedSeconds, e.BackdropBlur)
          h.V4x2(e.Parameter0, e.Parameter1)
          h.V4x2(e.Parameter2, e.Parameter3)
          h.V4x2(e.Parameter4, e.Parameter5)
          h.V4x2(e.Parameter6, e.Parameter7)
        }
      }
      case SceneDrawKind.BackdropBlur {
        let v = blurs.Items[i]
        h.Rect(v.Bounds)
        h.Rect(v.PaintBounds)
        h.F4(v.OriginX, v.OriginY, v.Opacity, v.Sigma)
        h.U3(uint64(v.ExtentWidth), uint64(v.ExtentHeight), uint64(v.TransformIndex))
        h.Res(v.OffscreenTargetId)
      }
      default { }
    }
  }

  private func HashPathStroke(ref h SceneSubHasher, s PathStrokeStyle) {
    if s.Width <= 0.0F {
      h.U(0uL)
      return
    }
    h.F4(s.Width, s.MiterLimit, s.Start, s.End)
    h.U2(uint64(int32(s.Cap)), uint64(int32(s.Join)))
    if let dashes = s.Dashes {
      h.U2(uint64(dashes.Intervals.Count), dashes.Revision)
      h.F(float32(dashes.Offset))
      for i in 0 ... dashes.Intervals.Count { h.F(float32(dashes.Intervals[i])) }
    }
  }

  private func ClampToViewport(
    l float32, t float32, r float32, b float32) (float32, float32, float32, float32) {
    if ViewportBounds.IsEmpty { return (l, t, r, b) }
    let cl = MathF.Max(l, ViewportBounds.X)
    let ct = MathF.Max(t, ViewportBounds.Y)
    return (cl, ct, MathF.Max(cl, MathF.Min(r, ViewportBounds.Right)),
      MathF.Max(ct, MathF.Min(b, ViewportBounds.Bottom)))
  }

  private func PlaceLayer(index int32, v LayerRecord) LayerRecord {
    let sc = ScrollOffset(v.TransformIndex)
    if sc.X == 0.0F && sc.Y == 0.0F { return v }
    var res = v
    var refIdx = v.ReferenceIndex
    if refIdx < 0 {
      for i in Math.Max(0, index - 1) ... Math.Min(layers.Count, index + 2) {
        let c = layers.Items[i]
        if (c.Flags & uint32(LayerRecordFlags.BorrowsParentBackdrop)) != 0u
          && c.OffscreenTargetId.LogicalId == v.OffscreenTargetId.LogicalId
          && c.OriginX == v.OriginX && c.OriginY == v.OriginY
          && c.ExtentWidth == v.ExtentWidth && c.ExtentHeight == v.ExtentHeight {
          refIdx = c.ReferenceIndex
          break
        }
      }
    }
    res.Bounds = refIdx >= 0 ? covs.Items[refIdx].PaintBounds : v.Bounds
    res.Bounds.X -= sc.X
    res.Bounds.Y -= sc.Y
    var (l, t, r, b) = ClampToViewport(res.Bounds.X, res.Bounds.Y, res.Bounds.Right, res.Bounds.Bottom)
    if refIdx >= 0 {
      let cov = covs.Items[refIdx].Bounds
      l -= MathF.Max(0.0F, cov.X - v.OriginX)
      t -= MathF.Max(0.0F, cov.Y - v.OriginY)
      r += MathF.Max(0.0F, v.OriginX + float32(v.ExtentWidth) - cov.Right)
      b += MathF.Max(0.0F, v.OriginY + float32(v.ExtentHeight) - cov.Bottom)
    }
    SetExtent(ref res.OriginX, ref res.OriginY, ref res.ExtentWidth, ref res.ExtentHeight, l, t, r, b)
    return res
  }

  private func FxKey(v ShaderEffectDataCapture, off int32 = 0) SceneSubFxKey ->
    SceneSubFxKey(v.Identity, v.Version, v.ByteLength, off)

  private func PackFxData(v ShaderEffectSnapshot) uint64 {
    let key = SceneSubFxPackKey(FxKey(v.Data0), FxKey(v.Data1), FxKey(v.Data2), FxKey(v.Data3))
    if fxPacks.TryGetValue(key, out var existing) { return existing }
    let req = 32 + ((v.Data0.ByteLength + 3) & -4) + ((v.Data1.ByteLength + 3) & -4)
      + ((v.Data2.ByteLength + 3) & -4) + ((v.Data3.ByteLength + 3) & -4)
    if req > FxBudgetBytes - fxLen {
      throw InvalidOperationException("ShaderEffect retained data budget exceeded")
    }
    let seg = fxLen
    let need = seg + req
    if need > fxData.Length {
      var next = fxData.Length
      while next < need { next = next > FxBudgetBytes / 2 ? need : next * 2 }
      let expanded = [next]uint8
      Array.Copy(fxData, expanded, Math.Max(fxLen, fxPrevLen))
      fxData = expanded
    }
    var cur = seg + 32
    cur = WriteFxCapture(v.Data0, 0, seg, cur)
    cur = WriteFxCapture(v.Data1, 1, seg, cur)
    cur = WriteFxCapture(v.Data2, 2, seg, cur)
    cur = WriteFxCapture(v.Data3, 3, seg, cur)
    fxLen = cur
    let packed = (uint64(uint32(seg / 4)) << 32) | uint64(uint32(cur - seg))
    fxPacks.Add(key, packed)
    return packed
  }

  private func W32(off int32, val uint32) ->
    BinaryPrimitives.WriteUInt32LittleEndian(MemoryExtensions.AsSpan(fxData, off, 4), val)

  private func WriteFxCapture(v ShaderEffectDataCapture, slot int32, seg int32, cur int32) int32 {
    let hdr = seg + slot * 8
    let i = fxSigCount++
    let sig = FxKey(v, v.ByteLength > 0 ? cur : 0)
    let same = i < fxPrevSigs && fxSigs[i] == sig
    if i >= fxSigs.Length { fxSigs = GrowArray(fxSigs, fxSigs.Length, i + 1, 16) }
    fxSigs[i] = sig
    if !same { fxChanged = true }
    W32(hdr, v.ByteLength > 0 ? uint32((cur - seg) / 4) : 0u)
    W32(hdr + 4, v.ByteLength > 0 ? uint32(v.ByteLength) : 0u)
    if v.ByteLength <= 0 { return cur }
    if !same { v.CopyTo(fxData, cur) }
    let aligned = (v.ByteLength + 3) & -4
    if aligned > v.ByteLength { Array.Clear(fxData, cur + v.ByteLength, aligned - v.ByteLength) }
    return cur + aligned
  }

  private func FinalizeFxVersion() {
    if fxFinal { return }
    if fxChanged || fxSigCount != fxPrevSigs { fxVer = SceneSubNextVersion(fxVer) }
    fxFinal = true
  }

  private func TrimBounded[T any](ref buf SceneSubBuf[T], limit int32, msg string) {
    if buf.Count > limit { throw InvalidOperationException(msg) }
    if buf.Items.Length <= limit { return }
    let values = limit == 0 ? Array.Empty[T]() : [limit]T
    Array.Copy(buf.Items, values, buf.Count)
    buf.Items = values
  }

  private func Req(ok bool, msg string) { if !ok { throw ArgumentException(msg) } }
  private func ReqRange(ok bool, name string) { if !ok { throw ArgumentOutOfRangeException(name) } }
  private func PushDrawRef(kind SceneDrawKind, idx int32) {
    let _ = drawRefs.Push(DrawRef(kind, idx, 0u, activeChain))
  }

  private func PushRec[T any](ref buf SceneSubBuf[T], value T) int32 {
    recordOps++
    return buf.Push(value)
  }

  private func PushBounded[T any](ref buf SceneSubBuf[T], value T, limit int32, msg string) int32 {
    if buf.Count >= Int32.MaxValue { throw OverflowException("SceneFrame count overflow") }
    let req = buf.Count + 1
    if req > limit { throw InvalidOperationException(msg) }
    if req > buf.Items.Length {
      buf.Items = GrowArray(buf.Items, buf.Count, Math.Min(limit, ArrayGrowthCapacity(buf.Items.Length, req, 1)), 1)
    }
    buf.Items[buf.Count] = value
    recordOps++
    return buf.Count++
  }

  private func EmitDraw[T any](ref buf SceneSubBuf[T], v T, tr int32, kind SceneDrawKind) int32 {
    RequireOpenChunk()
    ValidateTrIdx(tr)
    let idx = PushRec(ref buf, v)
    PushDrawRef(kind, idx)
    return idx
  }

  private func RequireOpenChunk() {
    if activeChunk < 0 || activeChunk >= chunks.Count {
      throw InvalidOperationException("SceneFrame requires an open chunk")
    }
  }

  private func ValidateTrIdx(index int32) ->
    ReqRange(index == -1 || (index >= 0 && index < transforms.Count), "transform index")

  private func Finite4(a float32, b float32, c float32, d float32) bool ->
    Single.IsFinite(a) && Single.IsFinite(b) && Single.IsFinite(c) && Single.IsFinite(d)

  private func ValidTextB(v ConservativeBounds) bool ->
    Finite4(v.X, v.Y, v.Width, v.Height) && v.Width > 0.0F && v.Height > 0.0F
}
