package Goo

import System
import System.Diagnostics
import System.Numerics
import System.Runtime.InteropServices

internal enum SoftwareFullRedrawReason {
    None; TargetInvalidated; ScaleChanged; TextResources; SceneDamage;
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
    private let atlases VulkanTextAtlasSet = VulkanTextAtlasSet(1048576uL)
    private let text VulkanTextScene
    private let images SoftwareImageScene = SoftwareImageScene()
    private let rasterizer SoftwareSceneRasterizer = SoftwareSceneRasterizer()
    private let presenter SoftwarePresenter
    private var captureCompiler VulkanSceneCompiler?
    private var captureAtlases VulkanTextAtlasSet?
    private var captureText VulkanTextScene?
    private var pixels []uint32 = []uint32{}
    private var width int32
    private var height int32
    private var scale Vector2
    private var renderedVersion uint64
    private var damage VulkanDamageRegion
    private var fullRedraw bool = true
    private var presentDemand bool
    private var forcedFrame bool
    private var textDeferred bool
    private var textRedraw bool
    private var rasterizedPending bool
    private var hidden bool
    private var capture WindowReadbackResult?

    internal init(host SoftwareSurfaceHost, optimizeDamage bool = true) {
        this.optimizeDamage = optimizeDamage
        compiler = VulkanSceneCompiler{TrackSoftwareEditorDamage: optimizeDamage}
        text = VulkanTextScene(atlases, VulkanColorGlyphAtlas(nativeBudgetBytes: 32uL * 1024uL * 1024uL, deferOfflineUploads: false))
        compiler.SetTextScene(text)
        compiler.SetImageScene(images)
        try { presenter = host.CreateSoftwarePresenter() }
        catch {
            atlases.Dispose()
            rethrow
        }
    }

    public prop RenderingDevice RenderingDeviceInfo {
        get -> RenderingDeviceInfo{Kind: RenderingDeviceKind.Cpu, Name: "Goo software rasterizer"}
    }

    internal prop SupportsPerPixelAlpha bool { get -> presenter.SupportsPerPixelAlpha }
    public prop IsTransparent bool { get -> SupportsPerPixelAlpha }
    public prop SupportsShaders bool { get -> false }

    internal prop ImageCache SoftwareImageScene { get -> images }
    internal var MeasureFrames bool
    internal var Measurement SoftwareFrameMeasurement
    internal prop RetainedPixels ArraySegment[uint32] { get -> ArraySegment[uint32](pixels) }
    internal prop RasterizerWorkers int32 { get -> rasterizer.WorkerCount set(value) -> rasterizer.WorkerCount = value }

    internal func DrawFullReference(reference SoftwareSceneRasterizer, output []uint32) {
        VulkanWindowTarget.ScaleSceneFrame(compiler.Frame, scale.X, scale.Y)
        reference.Rasterize(compiler.Frame, text, atlases, scale,
            SoftwarePixelBuffer.FromWords(output, width * height), width, height, FullRegion(), images)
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

        pixels = if width == 0 || height == 0 { Array.Empty[uint32]() } else { [width * height]uint32 }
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
        let result = compiler.Compile(root, portalRoot, background, float32(width) / dpi.X, float32(height) / dpi.Y, overlay)
        captureCompiler?.ResetCache()
        images.CollectDisposed()
        textDeferred = text.ResourceDeferred
        if textDeferred {
            compiler.ClearSoftwareScroll()
            LastFrameDamageResult = DamageResult.Rendered
            return
        }

        var region VulkanDamageRegion
        var journalFull bool
        var changed = false
        if renderedVersion != result.FrameVersion {
            changed = compiler.BuildDamage(renderedVersion, result.FrameVersion, dpi.X, dpi.Y,
                uint32(width), uint32(height), out region, out journalFull)
        }
        let invalidate = fullRedraw || scale != dpi || textRedraw || text.RedrawRequired
        if invalidate {
            changed = true
            region = FullRegion()
        }
        var scroll SoftwareScrollCopy
        let canScroll = optimizeDamage && dpi == Vector2.One && overlay == nil && compiler.Frame.TransformCount == 1
        let copyScroll = if canScroll {
            compiler.UpdateSoftwareScroll(changed && !invalidate && !journalFull, out scroll)
        } else {
            compiler.ClearSoftwareScroll()
            false
        }
        if changed && !region.IsEmpty {
            VulkanWindowTarget.ScaleSceneFrame(compiler.Frame, dpi.X, dpi.Y)
            let start = MeasureFrames ? Stopwatch.GetTimestamp() : 0L
            var rasterRegion = region
            if copyScroll { rasterRegion = CopyScroll(scroll) }
            rasterizer.Rasterize(compiler.Frame, text, atlases, dpi,
                SoftwarePixelBuffer.FromWords(pixels, width * height), width, height, rasterRegion, images)
            if MeasureFrames {
                Measurement.RasterTicks = Stopwatch.GetTimestamp() - start
                Measurement.RasterDamage = rasterizer.RasterRegion
                Measurement.FullRedraw = if fullRedraw { SoftwareFullRedrawReason.TargetInvalidated }
                    else if scale != dpi { SoftwareFullRedrawReason.ScaleChanged }
                    else if textRedraw || text.RedrawRequired { SoftwareFullRedrawReason.TextResources }
                    else if journalFull || region.Width == width && region.Height == height {
                        SoftwareFullRedrawReason.SceneDamage
                    } else { SoftwareFullRedrawReason.None }
            }
            AccumulateDamage(copyScroll ? unionSoftwareDamage(region, scroll.Region) : region)
            rasterizedPending = true
        }

        scale = dpi
        renderedVersion = result.FrameVersion
        fullRedraw = false
        textRedraw = text.RedrawRequired
        if presentDemand { damage = FullRegion() }
        if !damage.IsEmpty {
            LastFrameDamageResult = rasterizedPending ? DamageResult.Rendered : DamageResult.PresentOnly
        }
    }

    public func Present() {
        if hidden || pixels.Length == 0 { return }
        let start = MeasureFrames ? Stopwatch.GetTimestamp() : 0L
        if textDeferred || !damage.IsEmpty && !presenter.Present(pixels.AsSpan(), width, height, damage) {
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
        rasterizedPending = false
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

        if captureCompiler == nil {
            let capCompiler = VulkanSceneCompiler{ConsumeNodeState: false}
            let capAtlases = VulkanTextAtlasSet(1048576uL)
            let capText = VulkanTextScene(capAtlases,
                VulkanColorGlyphAtlas(nativeBudgetBytes: 32uL * 1024uL * 1024uL, deferOfflineUploads: false))
            capText.CacheAtNode = false
            capCompiler.SetImageScene(images)
            capCompiler.SetTextScene(capText)
            captureCompiler = capCompiler
            captureAtlases = capAtlases
            captureText = capText
        }
        let activeCompiler = captureCompiler!!
        let activeAtlases = captureAtlases!!
        let activeText = captureText!!
        activeText.BeginCompile(uint64.MaxValue, dpi.Y)
        images.ReadOnlyCompile = true
        try {
            activeCompiler.Compile(root, portalRoot, background, float32(width) / dpi.X, float32(height) / dpi.Y)
            if activeText.ResourceDeferred { return WindowReadbackRequestStatus.NotReady }
            VulkanWindowTarget.ScaleSceneFrame(activeCompiler.Frame, dpi.X, dpi.Y)
            let byteLength = pixels.Length * 4
            let bytes = reusablePixels != nil && reusablePixels.Length == byteLength ? reusablePixels : [byteLength]uint8
            rasterizer.Rasterize(activeCompiler.Frame, activeText, activeAtlases, dpi,
                SoftwarePixelBuffer.FromBytes(bytes, pixels.Length), width, height, FullRegion(), images)
            SoftwarePixelOps.SwizzleBgraToRgbaInPlace(bytes.AsSpan())
            capture = SoftwareReadbackResult(uint32(width), uint32(height), bytes)
            return WindowReadbackRequestStatus.Accepted
        } finally {
            images.ReadOnlyCompile = false
            activeText.ClearEphemeralSegments()
        }
    }

    public func PollCapture() WindowReadbackPollStatus ->
        capture == nil ? WindowReadbackPollStatus.NotReady : WindowReadbackPollStatus.Complete

    public func TakeCaptureResult() WindowReadbackResult? {
        let result = capture
        capture = nil
        return result
    }

    public func Dispose() {
        try { presenter.Dispose() }
        finally {
            images.Clear()
            try { rasterizer.Dispose() }
            finally {
                try { captureAtlases?.Dispose() }
                finally { atlases.Dispose() }
            }
        }
    }

    private func CopyScroll(scroll SoftwareScrollCopy) VulkanDamageRegion {
        let rect = scroll.Region
        let offset = scroll.Offset
        let rows = rect.Height - Math.Abs(offset)
        let src = rect.Y + Math.Max(offset, 0)
        let dst = rect.Y + Math.Max(-offset, 0)
        if rect.Width == width {
            pixels.AsSpan(src * width, rows * width).CopyTo(pixels.AsSpan(dst * width, rows * width))
        } else {
            for index in 0 ... rows {
                let row = offset > 0 ? index : rows - index - 1
                pixels.AsSpan((src + row) * width + rect.X, rect.Width)
                    .CopyTo(pixels.AsSpan((dst + row) * width + rect.X, rect.Width))
            }
        }
        return VulkanDamageRegion{X: rect.X, Y: offset > 0 ? rect.Bottom - offset : rect.Y,
            Width: rect.Width, Height: Math.Abs(offset)}
    }

    private func FullRegion() VulkanDamageRegion -> VulkanDamageRegion{Width: width, Height: height}

    private func AccumulateDamage(region VulkanDamageRegion) {
        damage = unionSoftwareDamage(damage, region)
    }
}

internal func unionSoftwareDamage(left VulkanDamageRegion, right VulkanDamageRegion) VulkanDamageRegion {
    if left.IsEmpty { return right }
    if right.IsEmpty { return left }
    let x = Math.Min(left.X, right.X)
    let y = Math.Min(left.Y, right.Y)
    return VulkanDamageRegion{X: x, Y: y, Width: Math.Max(left.Right, right.Right) - x,
        Height: Math.Max(left.Bottom, right.Bottom) - y}
}

internal sealed class SoftwareReadbackResult : WindowReadbackResult {
    internal init(width uint32, height uint32, pixels []uint8) {
        Width = width
        Height = height
        Pixels = pixels
    }

    public prop Width uint32 { get; }
    public prop Height uint32 { get; }
    public prop Pixels []uint8 { get; }
    public prop RowBytes uint32 { get -> Width * 4u }
    public prop Premultiplied bool { get -> true }
    public prop OriginBottomLeft bool { get -> false }
    public prop SrgbEncoded bool { get -> true }
    public prop LayerResolutionShift int32 { get -> 0 }
}
