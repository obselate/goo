package Goo

import System

internal partial class VulkanSceneCompiler {
  private const BackgroundOwnerId uint64 = 1uL
  private const FirstNodeOwnerId uint64 = 2uL
  private const LinearFadeMaskBit uint64 = 1uL << 60
  private const BackdropBlurMaskBit uint64 = 1uL << 61
  private const OverflowClipMaskBit uint64 = 1uL << 62
  private const ShapePaintMaskBit uint64 = 1uL << 63
  private const DefaultTextTrimFadeLineHeights float32 = 2.2F
  private const MaxRectClipDepth int32 = 64
  private const MaxPathClipDepth int32 = 8
  private const MaxUnsupportedDetails int32 = 4096
  private const MixedOverflowMargin float32 = 2.0F
  private const BackdropBlurSigmaRadius float32 = 3.0F
  private const SubtreeSliceFlagAxisAligned uint32 = 1u
  private const SubtreeSliceFlagClipDepthExceeded uint32 = 2u
  private const SubtreeSliceFlagIsolation uint32 = 4u
  private const SubtreeSliceFlagExactCullSafe uint32 = 8u
  private const SubtreeSliceFlagRoundedOverflow uint32 = 16u
  private const SubtreeSliceFlagBlendSupported uint32 = 32u
  private const SubtreeSliceFlagFullyUnclipped uint32 = 64u
  private const PathHashOffset uint64 = 14695981039346656037uL
  private const PathHashPrime uint64 = 1099511628211uL

  private let frame SceneFrame
  private let paintCache VulkanNodePaintCache
  private let subtreeSliceCache VulkanSubtreeSliceCache = VulkanSubtreeSliceCache()
  private var unsupportedDetails []VulkanSceneUnsupportedDetail
  private var textScene VulkanTextScene?
  private var imageScene VulkanImageScene?
  private var frameVersion uint64
  private var lastCommittedVersion uint64
  private var compileStamp uint64
  private var clipViewportWidth float32
  private var clipViewportHeight float32
  private var visibleNodeCount int32
  private var emittedNodeCount int32
  private var unsupportedNodeCount int32
  private var unsupportedPrimitiveCount int32
  private var unsupportedDetailCount int32
  private var unsupportedDetailDropped int32
  private var nonCacheableSubtreeNodeCount int32
  private var skippedNodeCount int32
  private var exactTextClipCandidateCount int32
  private var exactTextClipCullCount int32
  private var cachedTextPaintCullCount int32
  private var scrollNodeCount int32
  private var unsupportedMask uint32
  private var clipCount int32
  private var pathClipCount int32
  private var mixedOverflowClipCount int32
  private var clipMaskCount int32
  private var clipChainCount int32
  private var blendModeSupported bool
  private var exactTextClipCullEnabled bool
  private var backgroundDrawn bool
  private var lastCompileDamaged bool
  private var forceCacheReset bool
  private var lastFontGeneration uint64
  private var lastAtlasGeneration uint64
  private var lastPixelScale float32 = 1.0F
  private var lastBlendModeSupported bool = true
  private var lastExactCullEnabled bool = true
  private var lastResult VulkanSceneCompileResult

  internal convenience init() {
    init(32)
  }

  internal init(capacity int32) {
    if capacity <= 0 {
      throw ArgumentOutOfRangeException("capacity")
    }
    frame = SceneFrame(capacity, deferTransforms: true)
    paintCache = VulkanNodePaintCache(capacity)
    InitializeRetention(capacity)
    unsupportedDetails = [capacity]VulkanSceneUnsupportedDetail
    blendModeSupported = true
    exactTextClipCullEnabled = true
    RegisterCompiler(this)
  }

  internal prop Frame SceneFrame{
    get -> frame
  }

  internal prop LastResult VulkanSceneCompileResult{
    get -> lastResult
  }

  internal prop LastCompileDamaged bool{
    get -> lastCompileDamaged
  }

  internal prop CacheCompileCount int32{
    get -> paintCache.CompileCount
  }

  internal prop CacheHitCount int32{
    get -> paintCache.HitCount
  }

  internal prop SubtreeSliceHitCount int32{
    get -> subtreeSliceCache.HitCount
  }

  internal prop RetainedOwnerCount int32{
    get -> paintCache.RetainedNodeCount
  }

  internal prop RangeRetainedBytes int64{
    get -> paintCache.RetainedBytes
  }

  internal prop RangePeakBytes int64{
    get -> paintCache.PeakBytes
  }

  internal func SetTextScene(value VulkanTextScene?) {
    if !Object.ReferenceEquals(textScene, value) { forceCacheReset = true }
    textScene = value
  }

  internal func SetImageScene(value VulkanImageScene?) {
    if !Object.ReferenceEquals(imageScene, value) { forceCacheReset = true }
    imageScene = value
  }

  internal func SetBlendModeSupport(value bool) {
    if blendModeSupported != value { forceCacheReset = true }
    blendModeSupported = value
  }

  internal func Compile(
    root Node?,
    background Color,
    viewportWidth float32,
    viewportHeight float32) VulkanSceneCompileResult ->
    Compile(root, nil, background, viewportWidth, viewportHeight, nil)

  internal func Compile(
    root Node?,
    overlayRoot Node?,
    background Color,
    viewportWidth float32,
    viewportHeight float32) VulkanSceneCompileResult ->
    Compile(root, overlayRoot, background, viewportWidth, viewportHeight, nil)

  internal func Compile(
    root Node?,
    overlayRoot Node?,
    background Color,
    viewportWidth float32,
    viewportHeight float32,
    overlay DiagnosticOverlay?) VulkanSceneCompileResult{
      ValidateViewport(viewportWidth, viewportHeight)
      clipViewportWidth = viewportWidth
      clipViewportHeight = viewportHeight
      textScene?.ResetCompileCounters()
      imageScene?.BeginCompile()
      frameVersion = nextVulkanSceneVersion(lastCommittedVersion)
      frame.ResetForReuse()
      frame.ViewportBounds = ConservativeBounds{Width: viewportWidth, Height: viewportHeight}
      frame.SetLayerCoverageNodeLimit(lastResult.VisibleNodeCount)
      frame.SetTransformNodeLimit(lastResult.VisibleNodeCount)
      visibleNodeCount = 0
      emittedNodeCount = 0
      unsupportedNodeCount = 0
      unsupportedPrimitiveCount = 0
      unsupportedDetailCount = 0
      unsupportedDetailDropped = 0
      nonCacheableSubtreeNodeCount = 0
      skippedNodeCount = 0
      exactTextClipCandidateCount = 0
      exactTextClipCullCount = 0
      cachedTextPaintCullCount = 0
      scrollNodeCount = 0
      unsupportedMask = 0u
      clipCount = 0
      pathClipCount = 0
      mixedOverflowClipCount = 0
      clipMaskCount = 0
      clipChainCount = 0
      backgroundDrawn = false

      let currentAtlasGen = textScene?.ResourceGeneration ?? 0uL
      let currentPixelScale = textScene?.PixelScale ?? 1.0F
      let resetCache = forceCacheReset
        || root?.SceneResourcesDirty == true || overlayRoot?.SceneResourcesDirty == true
        || lastFontGeneration != FontRegistry.Generation
        || lastAtlasGeneration != currentAtlasGen
        || lastPixelScale != currentPixelScale
        || lastBlendModeSupported != blendModeSupported
        || lastExactCullEnabled != exactTextClipCullEnabled
      if let node = root { node.SceneResourcesDirty = false }
      if let node = overlayRoot { node.SceneResourcesDirty = false }
      forceCacheReset = false
      lastFontGeneration = FontRegistry.Generation
      lastAtlasGeneration = currentAtlasGen
      lastPixelScale = currentPixelScale
      lastBlendModeSupported = blendModeSupported
      lastExactCullEnabled = exactTextClipCullEnabled
      compileStamp = paintCache.BeginCompile(resetCache)
      subtreeSliceCache.BeginCompile(resetCache, paintCache.ArenaGeneration)

      let viewport = ConservativeBounds{
        X: 0.0F,
        Y: 0.0F,
        Width: viewportWidth,
        Height: viewportHeight,
      }
      let rootCoversBackground = if let node = root {
        !node.IsPortal && !node.Retired && node.Display != Display.None
          && node.Visibility != Visibility.Hidden && node.Opacity == 1.0
          && node.BackgroundColor.A == 1.0F
          && ExactBounds(NodeBounds(node), viewport) && !HasRadius(node, viewport)
          && RootCoversBackgroundEligible(node, viewport)
      } else { false }
      frame.BeginChunk(BackgroundOwnerId, frameVersion, viewport, true)
      frame.SetActiveClipChain(0)
      if background.A > 0.0F && !rootCoversBackground {
        frame.AddSolidBox(SolidBoxRecord{
          Bounds: viewport,
          Color: background.ToPackedRgba(),
          Opacity: 1.0F,
          TransformIndex: -1,
        })
        backgroundDrawn = true
      }
      frame.EndChunk()

      var rootOwnerId uint64 = 0uL
      if let node = root {
        rootOwnerId = OwnerId(node)
        if !node.IsPortal {
          CompileNode(node, RootTraversalContext(viewport))
        }
      }
      if let overlays = overlayRoot {
        let portals = Stacking.Children(overlays)
        for index in 0 ... portals.Count {
          if Portals.Presented(portals[index]) {
            var portalContext = RootTraversalContext(viewport)
            portalContext.SiblingOrdinal = index
            CompileNode(portals[index], portalContext)
          }
        }
      }
      let overlayStartChunk = frame.ChunkCount
      if let debugOverlay = overlay {
        AppendDebugOverlay(debugOverlay, frameVersion, viewportWidth, viewportHeight)
      }

      frame.TrimLayerCoverage(visibleNodeCount)
      frame.TrimTransformCapacity(visibleNodeCount)
      if frame.ShaderEffectCount != 0 {
        for index in 0 ... frame.LayerCount {
          let layer = frame.Layers[index]
          if layer.ParentClipLayerId == 0 || layer.EffectIndex < 0
            || frame.DrawRefs[layer.DrawOrdinal].Kind != SceneDrawKind.LayerBegin { continue }
          let placed = frame.Layer(index)
          let capture = IntersectBounds(viewport, ConservativeBounds{
            X: placed.OriginX, Y: placed.OriginY,
            Width: float32(placed.ExtentWidth), Height: float32(placed.ExtentHeight),
          })
          if !capture.IsEmpty {
            frame.AddLayerBackdropBounds(layer.ParentClipLayerId, capture)
          }
        }
      }
      FinalizeCompileDamage(viewport, background, overlayStartChunk)

      lastResult.FrameVersion = frameVersion
      lastResult.RootOwnerId = rootOwnerId
      lastResult.ChunkCount = frame.ChunkCount
      lastResult.DrawCount = frame.DrawRefCount
      lastResult.VisibleNodeCount = visibleNodeCount
      lastResult.EmittedNodeCount = emittedNodeCount
      lastResult.UnsupportedNodeCount = unsupportedNodeCount
      lastResult.UnsupportedPrimitiveCount = unsupportedPrimitiveCount
      lastResult.SkippedNodeCount = skippedNodeCount
      lastResult.ScrollNodeCount = scrollNodeCount
      lastResult.ClipCount = clipCount
      lastResult.PathClipCount = pathClipCount
      lastResult.ClipMaskCount = clipMaskCount
      lastResult.ClipChainCount = clipChainCount
      lastResult.PathResourceDeferred = false
      lastResult.TransformCount = frame.TransformCount
      lastResult.CacheHitCount = paintCache.HitCount
      lastResult.CacheCompileCount = paintCache.CompileCount
      lastResult.CacheRetainedNodes = paintCache.RetainedNodeCount
      lastResult.UnsupportedMask = unsupportedMask
      lastResult.UnsupportedDetails = unsupportedDetails
      lastResult.UnsupportedDetailCount = unsupportedDetailCount
      lastResult.UnsupportedDetailDropped = unsupportedDetailDropped
      lastResult.BackgroundDrawn = backgroundDrawn
      lastResult.ExactTextClipCandidateCount = exactTextClipCandidateCount
      lastResult.ExactTextClipCullCount = exactTextClipCullCount
      lastResult.CachedTextPaintCullCount = cachedTextPaintCullCount
      lastResult.TextLayoutRequestCount = if let scene = textScene {
        scene.TextLayoutRequestCount
      } else { 0 }
      return lastResult
    }

  internal func LayerPromotionReasons(node Node) VulkanLayerPromotionReasons ->
    paintCache.GetLayerReasons(node, compileStamp)

  internal func FormatLayerPromotionProfile() string {
    paintCache.CountLayerReasons(compileStamp,
      out var total, out var opacity, out var blend, out var effect,
      out var blur, out var roundedCorner, out var roundedBackdrop)
    return "[goo.profile.layers] total=$total opacity=$opacity blend=$blend effect=$effect backdrop_blur=$blur rounded_corner=$roundedCorner rounded_backdrop=$roundedBackdrop"
  }

  private func RootTraversalContext(viewport ConservativeBounds)
  VulkanSceneTraversalContext {
    let identity = PrimitiveTransform{ A: 1.0F, D: 1.0F }
    return VulkanSceneTraversalContext{
      ParentTransformIndex: -1,
      ParentRectClipIndex: -1,
      ParentOpacity: 1.0F,
      ParentAxisAligned: true,
      ParentRectClipDepth: 0,
      ParentPathClipChainId: 0,
      ParentIsolation: false,
      ExactCullContextSafe: true,
      ActiveClipBounds: viewport,
      ParentWorldTransform: identity,
      ParentWorldTransformKey: TransformKey(identity),
      ParentNoScrollTransformKey: 0uL,
      ParentClipChainDigest: 0uL,
      ParentTransformIdentity: true,
    }
  }

}
