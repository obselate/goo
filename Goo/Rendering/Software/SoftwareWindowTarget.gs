package Goo

import System
import System.Diagnostics
import System.Numerics

internal enum SoftwareFullRedrawReason {
  None;
  TargetInvalidated;
  ScaleChanged;
  TextResources;
  SceneDamage;
}

internal struct SoftwareFrameMeasurement {
  internal var PresentDamage VulkanDamageRegion
  internal var RasterDamage VulkanDamageRegion
  internal var RasterTicks int64
  internal var PresentTicks int64
  internal var FullRedraw SoftwareFullRedrawReason
}

internal sealed class SoftwareWindowTarget : WindowRenderTarget {
  private let compiler VulkanSceneCompiler
  private let optimizeDamage bool
  private let atlases VulkanTextAtlasSet
  private let text VulkanTextScene
  private let images SoftwareImageScene = SoftwareImageScene()
  private let rasterizer SoftwareSceneRasterizer = SoftwareSceneRasterizer()
  private let presenter SoftwarePresenter
  private var capCompiler VulkanSceneCompiler?
  private var capAtlases VulkanTextAtlasSet?
  private var capText VulkanTextScene?
  private var pixels []uint32 = Array.Empty[uint32]()
  private var width int32
  private var height int32
  private var scale Vector2
  private var renderedVer uint64
  private var damage VulkanDamageRegion
  private var fullRedraw bool = true
  private var presentDemand bool
  private var forcedFrame bool
  private var textDeferred bool
  private var textRedraw bool
  private var rasterPending bool
  private var hidden bool
  private var capture WindowReadbackResult?

  internal init(host SoftwareSurfaceHost, optimizeDamage bool = true) {
    this.optimizeDamage = optimizeDamage
    compiler = MakeSwPipeline(images, true, true, optimizeDamage, out atlases, out text)
    try { presenter = host.CreateSoftwarePresenter() } catch {
      atlases.Dispose()
      rethrow
    }
  }

  internal prop RenderingDevice RenderingDeviceInfo {
    get -> RenderingDeviceInfo{Kind: RenderingDeviceKind.Cpu, Name: "Goo software rasterizer"}
  }
  internal prop SupportsPerPixelAlpha bool { get -> presenter.SupportsPerPixelAlpha }
  public prop SupportsShaders bool { get -> false }
  internal prop ImageCache SoftwareImageScene { get -> images }
  internal var MeasureFrames bool
  internal var Measurement SoftwareFrameMeasurement
  internal prop RetainedPixels ArraySegment[uint32] { get -> ArraySegment[uint32](pixels) }
  internal prop RasterizerWorkers int32 {
    get -> rasterizer.WorkerCount
    set(value) -> rasterizer.WorkerCount = value
  }
  internal prop PresentationRetryPending bool { get; private set; }
  public event PresentationAccepted Action[int64]
  public prop ProfileSink FrameProfileSink? { get -> nil }
  public prop NeedsRender bool {
    get -> !hidden && pixels.Length != 0 && (fullRedraw || textDeferred || textRedraw || !damage.IsEmpty)
  }
  public prop LastFrameSubmitted bool { get; private set; }
  public prop LastFrameDamageResult DamageResult { get; private set; }
  public prop MemoryPressureWaiting bool { get -> false }
  public prop QueueWorkPending bool { get -> false }
  public prop RetirementWorkPending bool { get -> false }
  public prop CaptureFailure Exception? { get -> nil }

  internal func DrawFullReference(reference SoftwareSceneRasterizer, output []uint32) {
    VulkanWindowTarget.ScaleSceneFrame(compiler.Frame, scale.X, scale.Y)
    reference.Rasterize(compiler.Frame, text, atlases, scale,
      SoftwarePixelBuffer.FromWords(output, width * height), width, height,
      Dmg(0, 0, width, height), images)
  }

  public func PrepareClose() bool -> true
  public func WaitForClose() { }
  public func SetVSync(value bool) { }

  public func SetHidden(value bool) {
    if hidden && !value { fullRedraw = true }
    hidden = value
    PresentationRetryPending = false
    if value { rasterizer.TrimCaches() }
  }

  public func SetFrameDemand(presentRequired bool, forceRender bool) {
    presentDemand = presentRequired
    if forceRender && !forcedFrame { fullRedraw = true }
    forcedFrame = forceRender
  }

  public func BeginFrame() {
    LastFrameSubmitted = false
    if MeasureFrames { Measurement = SoftwareFrameMeasurement{} }
    LastFrameDamageResult = DamageResult.Unchanged
  }

  public func Resize(width int32, height int32) bool {
    if width < 0 || height < 0 || int64(width) * height > Array.MaxLength / 4 { return false }
    if this.width == width && this.height == height { return true }
    pixels = width == 0 || height == 0 ? Array.Empty[uint32]() : [width * height]uint32
    this.width = width
    this.height = height
    damage = VulkanDamageRegion{}
    fullRedraw = true
    PresentationRetryPending = false
    return true
  }

  public func Render(root Node?, portalRoot Node?, background Color, dpi Vector2, overlay DiagnosticOverlay?) {
    if hidden || pixels.Length == 0 { return }
    text.BeginCompile(uint64.MaxValue, dpi.Y)
    let res = compiler.Compile(root, portalRoot, background, float32(width) / dpi.X,
      float32(height) / dpi.Y, overlay)
    images.CollectDisposed()
    textDeferred = text.ResourceDeferred
    if textDeferred {
      compiler.ClearSoftwareScroll()
      LastFrameDamageResult = DamageResult.Rendered
      return
    }
    var reg VulkanDamageRegion
    var jFull bool
    var changed = renderedVer != res.FrameVersion && compiler.BuildDamage(renderedVer,
      res.FrameVersion, dpi.X, dpi.Y, uint32(width), uint32(height), out reg, out jFull)
    let inv = fullRedraw || scale != dpi || textRedraw || text.RedrawRequired
    let full = Dmg(0, 0, width, height)
    if inv {
      changed = true
      reg = full
    }
    var scroll SoftwareScrollCopy
    var copyScroll = false
    if optimizeDamage && dpi == Vector2.One && overlay == nil && compiler.Frame.TransformCount == 1 {
      copyScroll = compiler.UpdateSoftwareScroll(changed && !inv && !jFull, out scroll)
    } else { compiler.ClearSoftwareScroll() }
    if changed && !reg.IsEmpty {
      VulkanWindowTarget.ScaleSceneFrame(compiler.Frame, dpi.X, dpi.Y)
      let start = MeasureFrames ? Stopwatch.GetTimestamp() : 0L
      rasterizer.Rasterize(compiler.Frame, text, atlases, dpi,
        SoftwarePixelBuffer.FromWords(pixels, width * height), width, height,
        copyScroll ? CopyScroll(scroll) : reg, images)
      if MeasureFrames {
        Measurement.RasterTicks = Stopwatch.GetTimestamp() - start
        Measurement.RasterDamage = rasterizer.RasterRegion
        Measurement.FullRedraw = fullRedraw ? SoftwareFullRedrawReason.TargetInvalidated
          : (scale != dpi ? SoftwareFullRedrawReason.ScaleChanged
            : (textRedraw || text.RedrawRequired ? SoftwareFullRedrawReason.TextResources
              : (jFull || (reg.Width == width && reg.Height == height)
                ? SoftwareFullRedrawReason.SceneDamage : SoftwareFullRedrawReason.None)))
      }
      damage = unionSoftwareDamage(damage, copyScroll ? unionSoftwareDamage(reg, scroll.Region) : reg)
      rasterPending = true
    }
    scale = dpi
    renderedVer = res.FrameVersion
    fullRedraw = false
    textRedraw = text.RedrawRequired
    if presentDemand { damage = full }
    if !damage.IsEmpty {
      LastFrameDamageResult = rasterPending ? DamageResult.Rendered : DamageResult.PresentOnly
    }
  }

  public func Present() {
    if hidden || pixels.Length == 0 { return }
    let start = MeasureFrames ? Stopwatch.GetTimestamp() : 0L
    if textDeferred || (!damage.IsEmpty && !presenter.Present(pixels.AsSpan(), width, height, damage)) {
      PresentationRetryPending = true
      return
    }
    PresentationRetryPending = false
    if damage.IsEmpty { return }
    if MeasureFrames {
      Measurement.PresentTicks = Stopwatch.GetTimestamp() - start
      Measurement.PresentDamage = damage
    }
    damage = VulkanDamageRegion{}
    rasterPending = false
    forcedFrame = false
    LastFrameSubmitted = true
    PresentationAccepted?.Invoke(Stopwatch.GetTimestamp())
  }

  public func ServicePendingSubmission() bool -> false

  public func PollQueueCompletion() bool {
    images.CollectDisposed()
    return false
  }

  public func RequestCapture(root Node?, portalRoot Node?, background Color, dpi Vector2,
    reusablePixels([]uint8)? = nil) WindowReadbackRequestStatus {
    if capture != nil { return WindowReadbackRequestStatus.Busy }
    if pixels.Length == 0 || width <= 0 || height <= 0 { return WindowReadbackRequestStatus.NotReady }
    if capCompiler == nil {
      capCompiler = MakeSwPipeline(images, false, false, false, out var ca, out var ct)
      capAtlases = ca
      capText = ct
    }
    let ac = capCompiler!!
    let at = capText!!
    at.BeginCompile(uint64.MaxValue, dpi.Y)
    images.ReadOnlyCompile = true
    try {
      ac.Compile(root, portalRoot, background, float32(width) / dpi.X, float32(height) / dpi.Y)
      if at.ResourceDeferred { return WindowReadbackRequestStatus.NotReady }
      let n = pixels.Length * 4
      let bytes = reusablePixels != nil && reusablePixels.Length == n ? reusablePixels : [n]uint8
      SwRasterRgba(rasterizer, ac.Frame, at, capAtlases!!, images, dpi, width, height, bytes)
      capture = SoftwareReadbackResult(uint32(width), uint32(height), bytes)
      return WindowReadbackRequestStatus.Accepted
    } finally {
      images.ReadOnlyCompile = false
      at.ClearEphemeralSegments()
    }
  }

  public func PollCapture() WindowReadbackPollStatus ->
    capture == nil ? WindowReadbackPollStatus.NotReady : WindowReadbackPollStatus.Complete

  public func TakeCaptureResult() WindowReadbackResult? {
    let r = capture
    capture = nil
    return r
  }

  public func Dispose() {
    try { presenter.Dispose() } finally {
      images.Clear()
      try { rasterizer.Dispose() } finally {
        try { capAtlases?.Dispose() } finally { atlases.Dispose() }
      }
    }
  }

  private func CopyScroll(scroll SoftwareScrollCopy) VulkanDamageRegion {
    let r = scroll.Region
    let off = scroll.Offset
    let rows = r.Height - Math.Abs(off)
    let src = r.Y + Math.Max(off, 0)
    let dst = r.Y + Math.Max(-off, 0)
    for i in 0 ... rows {
      let row = off > 0 ? i : rows - i - 1
      pixels.AsSpan((src + row) * width + r.X, r.Width)
        .CopyTo(pixels.AsSpan((dst + row) * width + r.X, r.Width))
    }
    return Dmg(r.X, off > 0 ? r.Bottom - off : r.Y, r.Width, Math.Abs(off))
  }
}

internal func unionSoftwareDamage(left VulkanDamageRegion, right VulkanDamageRegion) VulkanDamageRegion {
  if left.IsEmpty || right.IsEmpty { return left.IsEmpty ? right : left }
  let x = Math.Min(left.X, right.X)
  let y = Math.Min(left.Y, right.Y)
  return Dmg(x, y, Math.Max(left.Right, right.Right) - x, Math.Max(left.Bottom, right.Bottom) - y)
}

internal sealed class SoftwareReadbackResult(width uint32, height uint32, pixels []uint8)
  : WindowReadbackResult {
  public prop Width uint32 { get -> width }
  public prop Height uint32 { get -> height }
  public prop Pixels []uint8 { get -> pixels }
  public prop RowBytes uint32 { get -> Width * 4u }
  public prop Premultiplied bool { get -> true }
  public prop OriginBottomLeft bool { get -> false }
  public prop SrgbEncoded bool { get -> true }
  public prop LayerResolutionShift int32 { get -> 0 }
}

internal sealed class SoftwareOffscreenContext : IDisposable {
  private let compiler VulkanSceneCompiler
  private let atlases VulkanTextAtlasSet
  private let text VulkanTextScene
  private let images SoftwareImageScene = SoftwareImageScene()
  private let rasterizer SoftwareSceneRasterizer = SoftwareSceneRasterizer()
  private var disposed bool

  internal init() { compiler = MakeSwPipeline(images, false, true, false, out atlases, out text) }

  internal func Render(root Node?, options OffscreenRenderOptions, out skippedDraws int32) []uint8 {
    ObjectDisposedException.ThrowIf(disposed, this)
    validateOffscreenOptions(options)
    let w = checked(int32(options.PixelWidth))
    let h = checked(int32(options.PixelHeight))
    if int64(w) * h > options.MaxBytes / 4 {
      throw ArgumentOutOfRangeException("options", "Pixel buffer exceeds MaxBytes")
    }
    let scale = Vector2(float32(w / options.Size.Width), float32(h / options.Size.Height))
    text.BeginCompile(uint64.MaxValue, scale.Y)
    try {
      compiler.Compile(root, options.Background, float32(options.Size.Width), float32(options.Size.Height))
      images.CollectDisposed()
      let bytes = [checked(w * h * 4)]uint8
      SwRasterRgba(rasterizer, compiler.Frame, text, atlases, images, scale, w, h, bytes)
      skippedDraws = rasterizer.SkippedDraws
      return bytes
    } finally { text.ClearEphemeralSegments() }
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    images.Clear()
    try { rasterizer.Dispose() } finally { atlases.Dispose() }
  }
}

internal class SoftwareOffscreenRenderer {
  shared {
    internal func Render(root Node?, options OffscreenRenderOptions) []uint8 -> Render(root, options, out _)

    internal func Render(root Node?, options OffscreenRenderOptions, out skippedDraws int32) []uint8 {
      using let ctx = SoftwareOffscreenContext()
      return ctx.Render(root, options, out skippedDraws)
    }
  }
}

private func MakeSwPipeline(images SoftwareImageScene, cacheAtNode bool, consume bool,
  trackDmg bool, out atlases VulkanTextAtlasSet, out text VulkanTextScene) VulkanSceneCompiler {
  atlases = VulkanTextAtlasSet(1048576uL)
  text = VulkanTextScene(atlases,
    VulkanColorGlyphAtlas(nativeBudgetBytes: 32uL * 1024uL * 1024uL, deferOfflineUploads: false))
  text.CacheAtNode = cacheAtNode
  let compiler = VulkanSceneCompiler{ConsumeNodeState: consume, TrackSoftwareEditorDamage: trackDmg}
  compiler.SetImageScene(images)
  compiler.SetTextScene(text)
  return compiler
}

private func SwRasterRgba(rasterizer SoftwareSceneRasterizer, frame SceneFrame, text VulkanTextScene,
  atlases VulkanTextAtlasSet, images SoftwareImageScene, scale Vector2, w int32, h int32, bytes []uint8) {
  VulkanWindowTarget.ScaleSceneFrame(frame, scale.X, scale.Y)
  rasterizer.Rasterize(frame, text, atlases, scale, SoftwarePixelBuffer.FromBytes(bytes, w * h),
    w, h, Dmg(0, 0, w, h), images)
  var i = 0
  while i + 4 <= bytes.Length {
    let b = bytes[i]
    bytes[i] = bytes[i + 2]
    bytes[i + 2] = b
    i += 4
  }
}
