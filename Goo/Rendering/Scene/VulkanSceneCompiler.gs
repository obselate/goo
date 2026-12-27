package Goo

import System
import System.Collections.Generic

internal enum SceneSubUField {
  None = 0;
  BackgroundGradient = 1;
  BackgroundImageSource = 3;
  BackgroundImageFit = 4;
  ClipPath = 5;
  ClipPathFit = 6;
  BorderStyle = 7;
  BlendMode = 8;
  BoxShadows = 10;
  TextShadows = 14;
  TextStrokeWidth = 15;
  TextDecoration = 17;
  OverflowX = 28;
  OverflowY = 29;
  Content = 30;
  ImageSource = 32;
  ImageFit = 33;
  BorderRadius = 47;
  ClipDepth = 48;
}

internal enum SceneSubUPrim {
  None = 0;
  Text = 1;
  Image = 2;
  TextEntry = 4;
  TextEditor = 5;
  Gradient = 6;
  LinearGradient = 7;
  RadialGradient = 8;
  Border = 10;
  BackgroundImage = 13;
  ClipPath = 14;
  Blend = 15;
  BoxShadow = 16;
  TextShadow = 18;
  TextStroke = 19;
  RectClipMixedAxis = 22;
  RectClipRounded = 23;
  RectClipDepth = 25;
}

internal data struct VulkanSceneUnsupportedDetail(
  OwnerId uint64, Blob int32, Field SceneSubUField, Primitive SceneSubUPrim)

internal data struct SceneSubOvClip(
  ClipsX bool, ClipsY bool, BothAxes bool, HasRadius bool, DepthExceeded bool, RectOk bool)

internal struct SceneSubCtx {
  internal var Tr int32
  internal var RectClip int32
  internal var Op float32
  internal var Axis bool
  internal var ClipDepth int32
  internal var Chain int32
  internal var Iso bool
  internal var Sib int32
  internal var OvOwner Node?
  internal var OvTr int32
  internal var OvLayer int32
  internal var Clip ConservativeBounds
  internal var WTr PrimitiveTransform
  internal var WTrKey uint64
  internal var NoScKey uint64
  internal var ChainDig uint64
  internal var TrId bool
}

internal data struct VulkanSceneCompileResult {
  internal var FrameVersion uint64
  internal var RootOwnerId uint64
  internal var ChunkCount int32
  internal var DrawCount int32
  internal var VisibleNodeCount int32
  internal var EmittedNodeCount int32
  internal var UnsupportedNodeCount int32
  internal var UnsupportedPrimitiveCount int32
  internal var SkippedNodeCount int32
  internal var ClipCount int32
  internal var PathClipCount int32
  internal var ClipMaskCount int32
  internal var ClipChainCount int32
  internal var PathResourceDeferred bool
  internal var TransformCount int32
  internal var CacheHitCount int32
  internal var CacheCompileCount int32
  internal var UnsupportedDetails []VulkanSceneUnsupportedDetail = Array.Empty[VulkanSceneUnsupportedDetail]()
  internal var UnsupportedDetailCount int32
  internal var UnsupportedDetailDropped int32
  internal var BackgroundDrawn bool
  internal var TextLayoutRequestCount int32

  internal prop HasUnsupported bool {
    get -> UnsupportedNodeCount != 0 || UnsupportedPrimitiveCount != 0
      || UnsupportedDetailCount != 0 || UnsupportedDetailDropped != 0
  }
}

private struct SceneSubExtraStats {
  internal var UnsupNodes int32
  internal var UnsupPrims int32
  internal var UnsupDetails int32
  internal var UnsupDropped int32
  internal var NonCacheable int32
  internal var PainterTransforms int32
  internal var PathClips int32
  internal var BgDrawn bool
  internal var ScrollFractional bool
}

private data struct SceneSubFxCap(
  Layer int32, BlurIndex int32, Bounds ConservativeBounds, Backdrop bool, DrawOrdinal int32)

private data struct SceneSubPrevState(
  Vp ConservativeBounds, BgDrawn bool, BgCol uint32,
  OvVis bool, OvB ConservativeBounds, OvDig uint64, Unsup bool)

internal partial class VulkanSceneCompiler {
  private const LinearFadeMaskBit uint64 = 1uL << 60
  private const BackdropBlurMaskBit uint64 = 1uL << 61
  private const OverflowClipMaskBit uint64 = 1uL << 62
  private const MaxRectClipDepth int32 = 64
  private const MaxPathClipDepth int32 = 8
  private const PathHashOffset uint64 = 14695981039346656037uL

  private let frame SceneFrame
  private let paintCache VulkanNodePaintCache
  private let damageJournal VulkanSceneDamageJournal?
  private let tooltipNode Node = Node(){
    Kind = NodeKind.Text, FontSize = Length{ Unit: LengthUnit.Px, Value: 11.0F }, Color = Color.White,
    FontWeight = 600.0, PaddingLeft = Length{ Unit: LengthUnit.Px, Value: 7.0F },
    PaddingRight = Length{ Unit: LengthUnit.Px, Value: 7.0F },
    PaddingTop = Length{ Unit: LengthUnit.Px, Value: 5.0F },
    PaddingBottom = Length{ Unit: LengthUnit.Px, Value: 4.0F },
    TextWrap = TextWrap.NoWrap, TextTrimming = TextTrimming.Ellipsis,
  }
  private let fxCaps List[SceneSubFxCap] = List[SceneSubFxCap]()
  private let grownB List[ConservativeBounds] = List[ConservativeBounds]()
  private var unsup []VulkanSceneUnsupportedDetail
  private var textScene VulkanTextScene?
  private var imageScene ImageScene?
  private var frameVersion uint64
  private var lastCommittedVersion uint64
  private var compileStamp uint64
  private var clipViewportWidth float32
  private var clipViewportHeight float32
  private var cs SceneSubSliceCounters
  private var ex SceneSubExtraStats
  private var blendModeSupported bool = true
  private var lastCompileDamaged bool
  private var forceCacheReset bool
  internal var ConsumeNodeState bool = true
  internal var TrackSoftwareEditorDamage bool
  private var lastFontGen uint64
  private var lastAtlasGen uint64
  private var lastPxScale float32 = 1.0F
  private var lastBlendSup bool = true
  private var lastResult VulkanSceneCompileResult
  private var partSafe bool
  private var hasCompiled bool
  private var prev SceneSubPrevState
  private var retainedTextHitCount uint64
  private var retainedTextRebuildCount uint64
  private var retainedTextFallbackCount uint64
  private var retainedTextInvalidationCount uint64
  private var dmgCloseB ConservativeBounds
  private var dmgCloseDraw int32

  internal convenience init() { init(32) }

  internal init(capacity int32) {
    if capacity <= 0 { throw ArgumentOutOfRangeException("capacity") }
    frame = SceneFrame(capacity, deferTransforms: true)
    paintCache = VulkanNodePaintCache(capacity)
    damageJournal = VulkanSceneDamageJournal(Math.Max(32, capacity * 2))
    unsup = [capacity]VulkanSceneUnsupportedDetail
  }

  internal prop Frame SceneFrame { get -> frame }
  internal prop LastResult VulkanSceneCompileResult { get -> lastResult }
  internal prop LastCompileDamaged bool { get -> lastCompileDamaged }
  internal prop CacheCompileCount int32 { get -> paintCache.CompileCount }
  internal prop CacheHitCount int32 { get -> paintCache.HitCount }
  internal prop SubtreeSliceHitCount int32 { get -> paintCache.SubtreeHitCount }
  internal prop RetainedOwnerCount int32 { get -> paintCache.RetainedNodeCount }
  internal prop RangeRetainedBytes int64 { get -> paintCache.RetainedBytes }
  internal prop RangePeakBytes int64 { get -> paintCache.PeakBytes }
  internal prop RetainedTextHitCount uint64 { get -> retainedTextHitCount }
  internal prop RetainedTextRebuildCount uint64 { get -> retainedTextRebuildCount }
  internal prop RetainedTextFallbackCount uint64 { get -> retainedTextFallbackCount }
  internal prop RetainedTextInvalidationCount uint64 { get -> retainedTextInvalidationCount }

  internal func SetTextScene(value VulkanTextScene?) {
    if !Object.ReferenceEquals(textScene, value) { forceCacheReset = true }
    textScene = value
  }

  internal func SetImageScene(value ImageScene?) {
    if !Object.ReferenceEquals(imageScene, value) { forceCacheReset = true }
    imageScene = value
  }

  internal func SetBlendModeSupport(value bool) {
    if blendModeSupported != value { forceCacheReset = true }
    blendModeSupported = value
  }

  internal func ResetCache() -> forceCacheReset = true

  internal func OwnerId(node Node) uint64 ->
    paintCache.Entries[paintCache.ResolveSlot(node, BackdropBlurMaskBit)].OwnerId

  internal func LayerPromotionReasons(node Node) VulkanLayerPromotionReasons ->
    paintCache.GetLayerReasons(node, compileStamp)

  internal func FormatLayerPromotionProfile() string -> paintCache.FormatLayerProfile(compileStamp)

  private func SetClip(c int32) -> frame.SetActiveClipChain(c)
  private func SetTr(t int32) -> frame.SetActiveTransform(t)
  private func BoundTr(extra int32 = 0) ->
    frame.BoundTransforms(Math.Max(lastResult.VisibleNodeCount, cs.Visible) + extra)

  private func AddRC(b ConservativeBounds, tr int32, p int32, begin bool = true) int32 {
    let r = RectClipRecord{ Bounds: b, TransformIndex: tr, ParentIndex: p }
    return begin ? frame.AddRectClipBegin(r) : frame.AddRectClipEnd(r)
  }

  private func EmitUniformBorder(
    b ConservativeBounds, w float32, r0 float32, r1 float32, r2 float32, r3 float32,
    col uint32, tr int32) {
    let _ = frame.AddPerEdgeBorder(PerEdgeBorderRecord{
      Bounds: b, TopWidth: w, RightWidth: w, BottomWidth: w, LeftWidth: w,
      RadiusTopLeft: r0, RadiusTopRight: r1, RadiusBottomRight: r2, RadiusBottomLeft: r3,
      TopColor: col, RightColor: col, BottomColor: col, LeftColor: col,
      Style: uint32(int32(BorderStyle.Solid)), TransformIndex: tr,
    })
  }

  internal func Compile(
    root Node?, background Color, viewportWidth float32, viewportHeight float32) VulkanSceneCompileResult ->
    Compile(root, nil, background, viewportWidth, viewportHeight, nil)

  internal func Compile(
    root Node?, overlayRoot Node?, background Color,
    viewportWidth float32, viewportHeight float32,
    overlay DiagnosticOverlay? = nil) VulkanSceneCompileResult {
    if !Single.IsFinite(viewportWidth) || !Single.IsFinite(viewportHeight)
      || viewportWidth < 0.0F || viewportHeight < 0.0F { throw ArgumentOutOfRangeException("viewport") }
    clipViewportWidth = viewportWidth
    clipViewportHeight = viewportHeight
    textScene?.ResetCompileCounters()
    textScene?.ReclaimRetiredNodeSegments()
    imageScene?.BeginCompile()
    frameVersion = SceneSubNextVersion(lastCommittedVersion)
    frame.ResetForReuse()
    let vp = SceneSubRect(0.0F, 0.0F, viewportWidth, viewportHeight)
    frame.ViewportBounds = vp
    frame.BoundLayerCoverage(lastResult.VisibleNodeCount)
    frame.BoundTransforms(lastResult.VisibleNodeCount)
    cs = SceneSubSliceCounters{}
    ex = SceneSubExtraStats{}
    let atlasGen = if let ts = textScene { ts.ResourceGeneration } else { 0uL }
    let pxScale = if let ts = textScene { ts.PixelScale } else { 1.0F }
    let rootResDirty = if let r = root { r.SceneResourcesDirty } else { false }
    let ovResDirty = if let ov = overlayRoot { ov.SceneResourcesDirty } else { false }
    let resetCache = forceCacheReset || rootResDirty || ovResDirty
      || lastFontGen != FontRegistry.Generation
      || lastAtlasGen != atlasGen || lastPxScale != pxScale || lastBlendSup != blendModeSupported
    if ConsumeNodeState {
      if let n = root { n.SceneResourcesDirty = false }
      if let n = overlayRoot { n.SceneResourcesDirty = false }
    }
    forceCacheReset = false
    lastFontGen = FontRegistry.Generation
    lastAtlasGen = atlasGen
    lastPxScale = pxScale
    lastBlendSup = blendModeSupported
    compileStamp = paintCache.BeginCompile(resetCache)
    let rootCoversBg = root != nil && !root.IsPortal && !root.Retired && root.Display != Display.None
      && root.Visibility != Visibility.Hidden && root.Opacity == 1.0 && !vp.IsEmpty
      && SceneSubExactBounds(NodeBounds(root), vp) && !HasRadius(root, vp)
      && (root.Kind == NodeKind.Container || root.Kind == NodeKind.Button)
      && root.BackgroundColor.A == uint8(255) && HasNoBoxDecoration(root, vp)
      && !root.HasClipPath && root.OverflowX == Overflow.Visible && root.OverflowY == Overflow.Visible
      && !root.HasTransformState && !root.HasVisualTransform
    frame.BeginChunk(1uL, frameVersion, vp, true)
    SetClip(0)
    if background.A > 0.0F && !rootCoversBg {
      frame.AddSolidBox(SolidBoxRecord{
        Bounds: vp, Color: background.ToPackedRgba(), Opacity: 1.0F, TransformIndex: -1,
      })
      ex.BgDrawn = true
    }
    frame.EndChunk()
    let id = PrimitiveTransform{ A: 1.0F, D: 1.0F }
    let rootCtx = SceneSubCtx{
      Tr: -1, RectClip: -1, Op: 1.0F, Axis: true, Clip: vp, WTr: id, WTrKey: TransformKey(id), TrId: true,
    }
    var rootOwnerId = 0uL
    if let n = root {
      rootOwnerId = OwnerId(n)
      if !n.IsPortal { CompileNode(n, rootCtx) }
    }
    if let overlays = overlayRoot {
      let portals = Stacking.Children(overlays)
      for i in 0 ... portals.Count {
        if !Portals.Presented(portals[i]) { continue }
        var ctx = rootCtx
        ctx.Sib = i
        CompileNode(portals[i], ctx)
      }
    }
    let ovStart = frame.ChunkCount
    if let dbg = overlay { AppendDebugOverlay(dbg, frameVersion, viewportWidth, viewportHeight) }
    frame.BoundLayerCoverage(cs.Visible, true)
    frame.BoundTransforms(cs.Visible + ex.PainterTransforms, true)
    if frame.ShaderEffectCount != 0 {
      for i in 0 ... frame.LayerCount {
        let l = frame.Layers[i]
        if l.ParentClipLayerId == 0 || l.EffectIndex < 0
          || frame.DrawRefs[l.DrawOrdinal].Kind != SceneDrawKind.LayerBegin { continue }
        let pl = frame.Layer(i)
        let cap = ClipB(vp, SceneSubRect(pl.OriginX, pl.OriginY, float32(pl.ExtentWidth), float32(pl.ExtentHeight)))
        if !cap.IsEmpty { frame.AddLayerBackdropBounds(l.ParentClipLayerId, cap) }
      }
    }
    FinalizeCompileDamage(vp, background, ovStart)
    lastResult = VulkanSceneCompileResult{
      FrameVersion: frameVersion, RootOwnerId: rootOwnerId, ChunkCount: frame.ChunkCount,
      DrawCount: frame.DrawRefCount, VisibleNodeCount: cs.Visible, EmittedNodeCount: cs.Emitted,
      UnsupportedNodeCount: ex.UnsupNodes, UnsupportedPrimitiveCount: ex.UnsupPrims,
      SkippedNodeCount: cs.Skipped, ClipCount: cs.Clips, PathClipCount: ex.PathClips,
      ClipMaskCount: frame.ClipMaskCount, ClipChainCount: frame.ClipChainCount - 1,
      TransformCount: frame.TransformCount, CacheHitCount: paintCache.HitCount,
      CacheCompileCount: paintCache.CompileCount, UnsupportedDetails: unsup,
      UnsupportedDetailCount: ex.UnsupDetails, UnsupportedDetailDropped: ex.UnsupDropped,
      BackgroundDrawn: ex.BgDrawn,
      TextLayoutRequestCount: if let ts = textScene { ts.TextLayoutRequestCount } else { 0 },
    }
    return lastResult
  }

  internal func BuildDamage(
    appliedVersion uint64, currentVersion uint64,
    scaleX float32, scaleY float32, extentWidth uint32, extentHeight uint32,
    out region VulkanDamageRegion, out fullRedraw bool) bool {
    let tracked = damageJournal!!.BuildSince(appliedVersion, currentVersion, scaleX, scaleY,
      extentWidth, extentHeight, out region, out fullRedraw)
    if partSafe { return tracked }
    region = VulkanDamageRegion{ Width: int32(extentWidth), Height: int32(extentHeight) }
    fullRedraw = true
    return true
  }

  internal func BuildDamageMulti(
    appliedVersion uint64, currentVersion uint64,
    scaleX float32, scaleY float32, extentWidth uint32, extentHeight uint32,
    out region VulkanDamageRegion, rects []VulkanDamageRegion,
    out rectCount int32, out fullRedraw bool) bool {
    let tracked = damageJournal!!.BuildSinceMulti(appliedVersion, currentVersion, scaleX, scaleY,
      extentWidth, extentHeight, out region, rects, out rectCount, out fullRedraw)
    if partSafe { return tracked }
    region = VulkanDamageRegion{ Width: int32(extentWidth), Height: int32(extentHeight) }
    if rects.Length > 0 { rects[0] = region }
    rectCount = rects.Length > 0 ? 1 : 0
    fullRedraw = true
    return true
  }

  private func IncText(ref value uint64) { if value != uint64.MaxValue { value++ } }

  private func TransformKey(v PrimitiveTransform) uint64 {
    var h = SceneSubHasher{ V: PathHashOffset }
    h.F4(v.A, v.B, v.C, v.D)
    h.F2(v.TX, v.TY)
    return h.V
  }

  private func GrowDamageToEffectLayers(b ConservativeBounds, firstDraw int32) ConservativeBounds ->
    GrowFxDmg(b, firstDraw)

  private func GrowFxDmg(b ConservativeBounds, firstDraw int32, cache bool = false) ConservativeBounds {
    if fxCaps.Count == 0 || b.IsEmpty { return b }
    if cache && !dmgCloseB.IsEmpty && firstDraw >= dmgCloseDraw && b.X >= dmgCloseB.X
      && b.Y >= dmgCloseB.Y && b.Right <= dmgCloseB.Right && b.Bottom <= dmgCloseB.Bottom { return b }
    var res = b
    var grown = true
    while grown {
      grown = false
      for cap in fxCaps {
        if (cap.Backdrop && cap.DrawOrdinal < firstDraw) || ClipB(res, cap.Bounds).IsEmpty { continue }
        let exp = unionVulkanSceneBounds(res, cap.Bounds)
        if !SceneSubExactBounds(res, exp) {
          res = exp
          grown = true
        }
      }
    }
    if cache {
      dmgCloseB = res
      dmgCloseDraw = firstDraw
    }
    return res
  }

  private func UpdateBackdropVersions() {
    grownB.Clear()
    let hasFx = fxCaps.Count != 0
    var lastTrIdx = -2
    var lastTr = PrimitiveTransform{ A: 1.0F, D: 1.0F }
    var lastTrKey = 0uL
    for i in 0 ... frame.ChunkCount {
      let trIdx = frame.Chunks[i].TransformIndex
      let tb = frame.Chunks[i].TextBounds
      if trIdx == -1 && tb.IsEmpty { continue }
      var b = frame.Chunks[i].Bounds
      if trIdx != -1 && !b.IsEmpty {
        if trIdx != lastTrIdx {
          lastTr = FrameTr(trIdx, true)
          if hasFx { lastTrKey = TransformKey(lastTr) }
          lastTrIdx = trIdx
        }
        b = XformB(b, lastTr).Inflate(1.0F)
        if hasFx { frame.Chunks[i].TransformKey = lastTrKey }
      }
      if !tb.IsEmpty {
        let sc = frame.ScrollOffset(trIdx)
        b = SceneSubUnionBounds(b, SceneSubRect(tb.X - sc.X, tb.Y - sc.Y, tb.Width, tb.Height))
      }
      frame.Chunks[i].Bounds = b
    }
    if !hasFx { return }
    for cap in fxCaps {
      if !cap.Backdrop { continue }
      var h = SceneSubHasher{ V: PathHashOffset }
      for ci in 0 ... frame.ChunkCount {
        let c = frame.Chunks[ci]
        if c.FirstDraw >= cap.DrawOrdinal { break }
        if ci == grownB.Count { grownB.Add(GrowFxDmg(c.Bounds, c.FirstDraw)) }
        if !ClipB(grownB[ci], cap.Bounds).IsEmpty { h.U3(c.OwnerId, c.ContentKey, c.TransformKey) }
      }
      if cap.BlurIndex >= 0 { frame.BackdropBlurs[cap.BlurIndex].BackdropVersion = h.V | 1uL }
      else if cap.Layer >= 0 { frame.Layers[cap.Layer].BackdropVersion = h.V | 1uL }
    }
  }

  private func FinalizeCompileDamage(vp ConservativeBounds, bg Color, ovStart int32) {
    paintCache.EndCompile()
    fxCaps.Clear()
    for i in 0 ... frame.LayerCount {
      if frame.Layers[i].EffectIndex < 0 { continue }
      let l = frame.Layer(i)
      if frame.ShaderEffects[l.EffectIndex].Program?.SourceIndependent == true { continue }
      fxCaps.Add(SceneSubFxCap(i, -1,
        SceneSubRect(l.OriginX, l.OriginY, float32(l.ExtentWidth), float32(l.ExtentHeight)),
        false, l.DrawOrdinal))
    }
    for i in 0 ... frame.BackdropBlurCount {
      let bl = frame.BackdropBlur(i)
      fxCaps.Add(SceneSubFxCap(-1, i,
        SceneSubRect(bl.OriginX, bl.OriginY, float32(bl.ExtentWidth), float32(bl.ExtentHeight)),
        true, bl.DrawOrdinal))
    }
    dmgCloseB = ConservativeBounds{}
    dmgCloseDraw = 0
    let packedBg = bg.ToPackedRgba()
    let bgChanged = hasCompiled && (prev.BgDrawn != ex.BgDrawn || (ex.BgDrawn && prev.BgCol != packedBg))
    let hasUnsup = ex.UnsupNodes != 0 || ex.UnsupPrims != 0
    partSafe = hasCompiled && SceneSubExactBounds(prev.Vp, vp) && !prev.Unsup && !hasUnsup
    var ovB = ConservativeBounds{}
    var ovDig = PathHashOffset
    for ci in ovStart ... frame.ChunkCount {
      let c = frame.Chunks[ci]
      ovB = SceneSubUnionBounds(ovB, ClipB(c.Bounds, vp))
      ovDig = SceneSubHashMix(ovDig, c.ContentKey)
    }
    let ovVis = !ovB.IsEmpty
    let ovChanged = ovVis != prev.OvVis
      || (ovVis && (!SceneSubExactBounds(ovB, prev.OvB) || ovDig != prev.OvDig))
    let deferred = if let ts = textScene { ts.ResourceDeferred } else { false }
    let textRedraw = if let ts = textScene { ts.RedrawRequired } else { false }
    let imgRedraw = if let im = imageScene { im.RedrawRequired } else { false }
    let fullRedraw = !partSafe || textRedraw || imgRedraw
    if deferred || !(fullRedraw || bgChanged || ovChanged || paintCache.PendingDmg.Count > 0) {
      if deferred { hasCompiled = false }
      lastCompileDamaged = false
      frameVersion = lastCommittedVersion
      UpdateBackdropVersions()
      return
    }
    let journal = damageJournal!!
    journal.BeginVersion(frameVersion)
    if fullRedraw {
      journal.MarkFullRedraw()
      journal.AddChange(ConservativeBounds{}, false, vp, true)
    } else {
      if bgChanged { journal.AddChange(vp, prev.BgDrawn, vp, ex.BgDrawn) }
      if ovChanged { journal.AddChange(prev.OvB, prev.OvVis, ovB, ovVis) }
      for i in 0 ... paintCache.PendingDmg.Count {
        let ev = paintCache.PendingDmg.Items[i]
        let hasO = !ev.OldBounds.IsEmpty
        let hasN = !ev.NewBounds.IsEmpty
        journal.AddChange(
          hasO ? GrowFxDmg(ev.OldBounds, ev.FirstDraw, true) : ConservativeBounds{}, hasO,
          hasN ? GrowFxDmg(ev.NewBounds, ev.FirstDraw, true) : ConservativeBounds{}, hasN)
      }
    }
    journal.EndVersion()
    lastCommittedVersion = frameVersion
    lastCompileDamaged = true
    hasCompiled = true
    prev = SceneSubPrevState(vp, ex.BgDrawn, packedBg, ovVis, ovB, ovDig, hasUnsup)
    UpdateBackdropVersions()
  }

  private func MarkUnsupportedNode(n Node) {
    let p = switch n.Kind {
      case NodeKind.Text when textScene == nil: SceneSubUPrim.Text
      case NodeKind.Image when n.ImageSource != nil && imageScene == nil: SceneSubUPrim.Image
      case NodeKind.Entry when textScene == nil: SceneSubUPrim.TextEntry
      case NodeKind.Editor when n.EditorState != nil && textScene == nil: SceneSubUPrim.TextEditor
      case _: SceneSubUPrim.None
    }
    if p != SceneSubUPrim.None { MarkUnsupported(n, SceneSubUField.None, p, true) }
  }

  private func MarkUnsupported(n Node, field SceneSubUField, prim SceneSubUPrim, incNode bool = false) {
    ex.UnsupPrims++
    RecUnsup(n, field, prim)
    if incNode { ex.UnsupNodes++ }
  }

  private func RecUnsup(n Node, field SceneSubUField, prim SceneSubUPrim) {
    if ex.UnsupDetails >= 4096 {
      ex.UnsupDropped++
      return
    }
    if ex.UnsupDetails >= unsup.Length {
      unsup = GrowArray(unsup, ex.UnsupDetails, Math.Min(4096, Math.Max(32, unsup.Length * 2)), 32)
    }
    let k = int32(n.Kind)
    unsup[ex.UnsupDetails++] =
      VulkanSceneUnsupportedDetail(OwnerId(n), k >= 0 && k <= 6 ? k + 1 : 0, field, prim)
  }

  private func AppendDebugOverlay(value DiagnosticOverlay, version uint64, vw float32, vh float32) {
    if value == nil || version == 0uL { return }
    let (sel, hov) = (value.SelectedNode, value.HoveredNode)
    var b = ConservativeBounds{}
    if let n = sel && !n.Retired { b = DebugBox(n, 0) }
    if let n = hov && !n.Retired { b = SceneSubUnionBounds(b, DebugBox(n, 0)) }
    if !b.IsEmpty {
      frame.BeginChunk(18446744073709551614uL, version, b.Inflate(4.0F), true)
      if let n = sel && !n.Retired { PaintDebugNode(n, false) }
      if let n = hov && !n.Retired && n != sel { PaintDebugNode(n, true) }
      frame.EndChunk()
    }
    if value.TooltipText == "" { return }
    guard let node = sel ?? hov else { return }
    let a = TransformGeometry.BoundsToWindow(node)
    let x = MathF.Max(0.0F, a.X + a.W + 228.0F > vw ? a.X - 228.0F : a.X + a.W + 8.0F)
    let y = a.Y - 34.0F < 0.0F ? a.Y + a.H + 8.0F : a.Y - 34.0F
    let tb = SceneSubRect(x, MathF.Max(0.0F, MathF.Min(y, vh - 26.0F)), 220.0F, 26.0F)
    frame.BeginChunk(18446744073709551613uL, version, tb, true)
    let _ = EmitBox(tb, 3.0F, 3.0F, 3.0F, 3.0F, Color.Rgba(13, 17, 23, 235), 1.0F, -1)
    AddDebugRect(tb, Color.Rgba(86, 214, 192, 230), false, 3.0F)
    tooltipNode.Content = value.TooltipText
    tooltipNode.Rect = Rect{ X: tb.X, Y: tb.Y, W: 220.0F, H: 26.0F }
    tooltipNode.Width = Length{ Unit: LengthUnit.Px, Value: 220.0F }
    tooltipNode.Height = Length{ Unit: LengthUnit.Px, Value: 26.0F }
    tooltipNode.FontFamily = node.FontFamily
    textScene?.Emit(frame, tooltipNode, 1.0F, -1)
    frame.EndChunk()
  }

  private func PaintDebugNode(node Node, hov bool) {
    let (m, p, c) = (DebugBox(node, 3), DebugBox(node, 1), DebugBox(node, 2))
    let mCol = Color.Rgba(244, 189, 102, hov ? 42 : 58)
    let pCol = Color.Rgba(123, 220, 151, hov ? 52 : 72)
    let cCol = Color.Rgba(180, 151, 255, hov ? 62 : 84)
    for pass in 0 ... 2 {
      let fill = pass == 0
      AddDebugRect(m, mCol, fill)
      if !fill {
        AddDebugRect(DebugBox(node, 0),
          hov ? Color.Rgba(86, 214, 192, 225) : Color.Rgba(255, 189, 102, 240), false)
      }
      AddDebugRect(p, pCol, fill)
      AddDebugRect(c, cCol, fill)
    }
  }

  private func AddDebugRect(b ConservativeBounds, color Color, fill bool, r float32 = 0.0F) {
    if b.IsEmpty { return }
    let c = color.ToPackedRgba()
    if fill {
      let _ = frame.AddSolidBox(SolidBoxRecord{ Bounds: b, Color: c, Opacity: 1.0F, TransformIndex: -1 })
    } else { EmitUniformBorder(b, 1.0F, r, r, r, r, c, -1) }
  }

  private func DebugBox(node Node, mode int32) ConservativeBounds {
    var (x, y, w, h) = (node.Rect.X, node.Rect.Y, node.Rect.W, node.Rect.H)
    if node.LogicalLayout.Valid && mode != 0 {
      for pass in 0 ... (mode == 2 ? 2 : 1) {
        let e = mode == 3 ? node.LogicalLayout.Margin
          : pass == 0 ? node.LogicalLayout.Border : node.LogicalLayout.Padding
        let s = mode == 3 ? -1.0F : 1.0F
        let fin = (v float32) -> finiteVulkanSceneValue(v) ? v : 0.0F
        let fl = fin(e.Get(PhysicalEdge.Left)) * s
        let ft = fin(e.Get(PhysicalEdge.Top)) * s
        x += fl
        y += ft
        w -= fl + fin(e.Get(PhysicalEdge.Right)) * s
        h -= ft + fin(e.Get(PhysicalEdge.Bottom)) * s
      }
    }
    let tb = TransformGeometry.BoundsToWindow(node, x, y, MathF.Max(0.0F, w), MathF.Max(0.0F, h))
    return SceneSubRect(tb.X, tb.Y, tb.W, tb.H)
  }
}
