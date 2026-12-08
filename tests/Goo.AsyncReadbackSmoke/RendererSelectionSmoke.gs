package GooAsyncReadbackSmoke

import Goo
import System
import System.Runtime.InteropServices
import System.Threading
import System.Threading.Tasks

internal struct RendererSelectionSmokeOptions {
    internal var Expected string = ""
    internal var ApiPreference string? = nil
    internal var Fault string? = nil
    internal var Presentation string = ""
    internal var CheckIdle bool = false
    internal var Hold bool = false
    internal var Failover string? = nil
    internal var Handoff string? = nil
}

internal sealed class RendererSelectionSmokeCell(alpha bool = false) : Cell {
    protected override func Build() Blob ->
        Container{Width: Length.Percent(100), Height: Length.Percent(100),
            BackgroundColor: alpha ? Color.Rgba(200, 100, 40, 128) : Color.Rgb(31, 113, 197)}
}

internal class RendererSelectionWin32 {
    shared {
        @DllImport("user32.dll")
        internal func InvalidateRect(window nint, rect nint, erase int32) int32;

        @DllImport("user32.dll", EntryPoint: "PostMessageW")
        internal func PostMessage(window nint, message uint32, wparam nuint, lparam nint) int32;
    }
}

func RendererSelectionPixel(window Window, halfAlpha bool) string {
    Require(window.requestCaptureInternal(nil) == WindowReadbackRequestStatus.Accepted, "Software capture was not accepted")
    let capture = window.pollCaptureInternal() ?? throw InvalidOperationException("Software capture was not ready")
    let metrics = window.CurrentWindowMetrics()
    Require(capture.Width == metrics.FramebufferWidth && capture.Height == metrics.FramebufferHeight,
        "Software capture size does not match the framebuffer")
    let pixel = capture.Height / 2 * capture.RowBytes + capture.Width / 2 * 4
    let red = int32(capture.Pixels[pixel])
    let green = int32(capture.Pixels[pixel + 1])
    let blue = int32(capture.Pixels[pixel + 2])
    let alpha = int32(capture.Pixels[pixel + 3])
    Require(if halfAlpha { red == 100 && green == 50 && blue == 20 && alpha == 128 }
        else { red == 31 && green == 113 && blue == 197 && alpha == 255 },
        "Software capture did not contain the solid root color: $red,$green,$blue,$alpha")
    return "${capture.Width}x${capture.Height}:rgba($red,$green,$blue,$alpha)"
}

func RendererSelectionAwait(window Window, previous uint64, width int32 = 0, height int32 = 0) {
    let deadline = Environment.TickCount64 + 5000L
    while window.IsOpen && Environment.TickCount64 < deadline {
        let metrics = window.CurrentWindowMetrics()
        if window.PresentationAcceptedIndexForTest > previous && (width == 0
            || Math.Abs(float64(metrics.FramebufferWidth) - float64(width) * window.PixelScale) <= 1.0
            && Math.Abs(float64(metrics.FramebufferHeight) - float64(height) * window.PixelScale) <= 1.0) { return }
        window.Pump(0.0)
        Thread.Sleep(1)
    }
    throw InvalidOperationException("No frame was presented at the requested size")
}

func RendererSelectionPresentation(window Window, mode string, alpha bool) string {
    let original = RendererSelectionPixel(window, alpha)
    if mode == "resize" {
        var summary = ""
        var renderedWidth int32
        var renderedHeight int32
        let stopObserving = window.ObserveSoftwarePresentationForTest((damage, width, height) -> {
            if damage == DamageResult.Rendered {
                renderedWidth = width
                renderedHeight = height
            }
        })
        try {
            for (width, height) in [](int32, int32){(160, 120), (48, 40), (112, 96)} {
                let previous = window.PresentationAcceptedIndexForTest
                renderedWidth = 0
                renderedHeight = 0
                try {
                    window.Size = LayoutSize(width, height)
                    RendererSelectionAwait(window, previous, width, height)
                } finally {
                    let logical = window.Size
                    let pixels = window.CurrentWindowMetrics()
                    Console.WriteLine("renderer-resize: requested=${width}x${height} logical=${logical.Width}x${logical.Height}"
                        + " pixels=${pixels.FramebufferWidth}x${pixels.FramebufferHeight}"
                        + " presented=$previous->${window.PresentationAcceptedIndexForTest} redraw=${renderedWidth}x${renderedHeight}")
                }
                let pixels = window.CurrentWindowMetrics()
                Require(renderedWidth == pixels.FramebufferWidth && renderedHeight == pixels.FramebufferHeight,
                    "No rasterized frame was accepted at the resized framebuffer dimensions")
                summary += " " + RendererSelectionPixel(window, false)
            }
        } finally { stopObserving() }
        return " resize=" + summary.Trim()
    }
    if mode == "scale" {
        let scale = window.PixelScale
        let previous = window.PresentationAcceptedIndexForTest
        let deadline = Environment.TickCount64 + 8000L
        Console.WriteLine("software-scale-ready: scale=$scale frame=$original")
        while Environment.TickCount64 < deadline && (window.PixelScale == scale
            || window.PresentationAcceptedIndexForTest <= previous) { window.Pump(0.0) }
        Require(scale == 1.0 && Math.Abs(window.PixelScale - 1.5) < 0.01, "The display did not change to scale 1.5")
        Require(window.PresentationAcceptedIndexForTest > previous
            && window.SoftwareFrameDamageForTest == DamageResult.Rendered, "Scale change did not redraw")
        return " scale=$scale->${window.PixelScale} before=$original after=" + RendererSelectionPixel(window, false)
    }
    if mode == "expose" || mode == "session-resume" {
        let settle = Environment.TickCount64 + 100L
        while Environment.TickCount64 < settle { window.Pump(0.0) }
        let previous = window.PresentationAcceptedIndexForTest
        if mode == "session-resume" {
            Require(OperatingSystem.IsWindows()
                && RendererSelectionWin32.PostMessage(window.NativeHandle.Handle, 0x02B1u, nuint(8), nint(0)) != 0,
                "Could not post session-unlock notification")
        } else if OperatingSystem.IsWindows() {
            Require(RendererSelectionWin32.InvalidateRect(window.NativeHandle.Handle, nint(0), 0) != 0,
                "Could not invalidate the Win32 window")
        } else { window.ExposeSoftwareWindowForTest() }
        RendererSelectionAwait(window, previous)
        Require(window.SoftwareFrameDamageForTest == DamageResult.PresentOnly, "Expose rasterized unchanged pixels")
        return " $mode=present-only"
    }
    return if mode == "" { "" } else { " $mode=$original" }
}

func RunRendererSelectionSmoke(options RendererSelectionSmokeOptions) {
    if let preference = options.ApiPreference {
        Require(preference == "vulkan" || preference == "software", "Unknown API renderer preference: $preference")
        Application.Renderer = preference == "vulkan" ? RendererPreference.Vulkan : RendererPreference.Software
    }
    if let failover = options.Failover {
        if failover == "startup-device-lost" {
            RunPendingDeviceRecoverySmoke(true)
            Console.WriteLine("renderer-selection: startup-device-lost recovered=true resources=released")
            return
        }
        if failover == "startup-oom" {
            RunRendererStartupRetrySmoke()
            return
        }
        RunRendererFailoverSmoke(failover, options.Hold)
        return
    }
    if let handoff = options.Handoff {
        RunRendererHandoffSmoke(handoff, options.Hold)
        return
    }
    let expected = options.Expected
    Require(expected == "gpu" || expected == "cpu" || expected == "software" || expected == "unavailable",
        "Unknown renderer outcome: $expected")
    let fault = options.Fault
    Require(fault == nil || fault == "candidate", "Unknown renderer startup fault: $fault")
    var injected = 0
    let mode = options.Presentation
    let transparent = mode == "transparent" || mode == "transparent-decorated"
    let alpha = transparent || mode == "opaque-alpha"
    let decorated = mode != "transparent" && mode != "undecorated" && mode != "resize"
    let window = Window{Title: "Renderer selection", Size: LayoutSize(64, 64),
        Root: RendererSelectionSmokeCell(alpha), Transparent: transparent, Decorated: decorated,
        Background: alpha ? Color.Transparent : Color.White}
    Require(!window.SupportsCustomShaderEffects, "An unopened window reported shader support")

    try {
        if fault == "candidate" {
            VulkanWindowTarget.CandidateStartupForTest = (target VulkanWindowTarget) -> {
                if injected == 0 && target.RenderingDevice.Kind != RenderingDeviceKind.Cpu {
                    injected++
                    throw InvalidOperationException("injected candidate startup failure")
                }
            }
        }
        var failure GraphicsUnavailableException?
        try {
            window.Open()
        } catch (error GraphicsUnavailableException) {
            failure = error
        }
        let opened = window.IsOpen
        let device = window.RenderingDevice
        if opened && expected != "unavailable" {
            let deadline = Environment.TickCount64 + 5000L
            while window.IsOpen && window.PresentationAcceptedIndexForTest == 0uL && Environment.TickCount64 < deadline {
                window.Pump(0.0)
                if window.PresentationAcceptedIndexForTest == 0uL { Thread.Sleep(1) }
            }
        }

        let kind = device.Kind
        let name = device.Name
        let presented = window.PresentationAcceptedIndexForTest
        var extra uint64
        let checkIdle = options.CheckIdle
        if (checkIdle || options.Hold) && presented > 0uL {
            let deadline = Environment.TickCount64 + 2000L
            while window.IsOpen && Environment.TickCount64 < deadline { window.Pump(0.0) }
            extra = window.PresentationAcceptedIndexForTest - presented
        }
        var presentation = ""
        if expected == "unavailable" {
            Require(failure != nil && !opened,
                "Expected Window.Open to throw GraphicsUnavailableException and leave the window closed")
        } else {
            Require(failure == nil && opened && window.IsOpen, failure?.Message ?? "Window did not open")
            Require(presented > 0uL, "No frame was presented")
            let gpu = kind == RenderingDeviceKind.IntegratedGpu || kind == RenderingDeviceKind.DiscreteGpu
                || kind == RenderingDeviceKind.VirtualGpu
            Require(expected == "gpu" ? gpu : kind == RenderingDeviceKind.Cpu, "Expected $expected renderer, got $kind")
            let builtIn = name == "Goo software rasterizer"
            Require(expected != "cpu" || !builtIn, "Expected a Vulkan CPU renderer, got $name")
            Require(Application.Renderer != RendererPreference.Vulkan || !builtIn,
                "The Vulkan preference selected the built-in renderer")
            Require(window.SupportsCustomShaderEffects == !builtIn, "The active renderer reported the wrong shader support")
            if expected == "software" {
                Require(builtIn, "Expected the built-in software rasterizer, got $name")
                Require(window.IsTransparent == transparent && window.Decorated == decorated,
                    "Software presentation did not match the window configuration")
                presentation = RendererSelectionPresentation(window, mode, alpha)
                window.ReportSoftwareCoverageForTest()
            }
            if checkIdle { Require(extra <= 2uL, "Idle window presented $extra extra frames") }
        }
        Require(injected == (fault == "candidate" ? 1 : 0), "Unexpected renderer startup fault count: $injected")
        Console.WriteLine("renderer-selection: expected=$expected kind=$kind name=$name"
            + " presented=$presented injected=$injected" + (checkIdle ? " idle-extra=$extra" : "") + presentation)
    } finally {
        VulkanWindowTarget.CandidateStartupForTest = nil
        window.Close()
    }
}

func RunRendererStartupRetrySmoke() {
    let owner = Window{Title: "Startup retry owner", Size: LayoutSize(96, 96)}
    let child = Window{Title: "Startup retry child", Owner: owner, Size: LayoutSize(96, 96)}
    var attempts = 0
    try {
        owner.Open()
        RendererSelectionAwait(owner, 0uL)
        VulkanWindowTarget.SecondaryStartupForTest = () -> {
            if Interlocked.Increment(ref attempts) == 1 {
                throw ExternalException("Injected vkCreateSwapchainKHR out of memory", int32(VkConstants.VK_ERROR_OUT_OF_DEVICE_MEMORY))
            }
        }
        child.Open()
        RendererSelectionAwait(child, 0uL)
        Require(attempts == 2 && child.RenderingDevice == owner.RenderingDevice && child.SupportsCustomShaderEffects,
            "The secondary window did not retry startup on the existing Vulkan device")
        Console.WriteLine("renderer-selection: startup-oom attempts=$attempts retried=true child=presented")
    } finally {
        VulkanWindowTarget.SecondaryStartupForTest = nil
        child.Close()
        owner.Close()
    }
}

func RunRendererFailoverSmoke(mode string, hold bool) {
    let title = "Renderer failover"
    let first = Window{Title: title, Size: LayoutSize(96, 96), Decorated: false, Root: EmptySmokeCell{}}
    let peer = Window{Title: "$title peer", Size: LayoutSize(96, 96), Decorated: false, Root: EmptySmokeCell{}}
    var replacement Window?
    var events int32
    var affectedCount int32
    var losses int32
    var recoveries int32
    var generation uint64
    var captureLosses int32
    var deadCapture WindowReadbackRequestStatus
    var captureTask Task[OffscreenRenderResult]?
    var offscreen bool
    var propagated bool
    var proof = ""
    let uiThread = Environment.CurrentManagedThreadId
    let pinnedHandled = mode == "vulkan-handled"
    let pinned = mode == "vulkan" || pinnedHandled
    let localStartup = mode == "secondary"
    let unlimited = mode == "vulkan-limit"
    let captureRecovers = mode == "capture-recover"
    let capture = mode == "capture" || captureRecovers
    let recovered = mode == "recover" || unlimited || captureRecovers
    let limited = mode == "limit"
    let expectedReason = if localStartup { "injected secondary startup failure" }
        else if limited { "three times within 30 seconds" } else { "injected device recovery failure" }
    let notify Action[GraphicsUnavailableEventArgs] = args -> {
        events++
        affectedCount = args.AffectedWindows.Count
        Require(Environment.CurrentManagedThreadId == uiThread && events == 1, "Terminal failure was not delivered once on the UI thread")
        Require(!recovered && args.Reason.Contains(expectedReason, StringComparison.Ordinal), "Unexpected failure: ${args.Reason}")
        Require(args.AffectedWindowsUseSoftwareRenderer == (!pinned && !localStartup)
            && args.NewWindowsUseSoftwareRenderer == (!pinned && !localStartup),
            "Incorrect renderer reported after failure")
        Require(args.AffectedWindows.Count == (localStartup ? 1 : 2)
            && args.AffectedWindows[args.AffectedWindows.Count - 1] == peer
            && (localStartup || args.AffectedWindows[0] == first), "Incorrect affected windows")
        if pinned {
            if pinnedHandled {
                first.RequestClose()
                peer.RequestClose()
            }
            return
        }
        if localStartup {
            Require(first.IsOpen && first.SupportsCustomShaderEffects, "Secondary failure disabled the healthy primary")
            let before = first.PresentationAcceptedIndexForTest
            first.Background = Color.Black
            first.PresentationAccepted += _ -> {
                if first.PresentationAcceptedIndexForTest > before {
                    proof = " healthy-peer=presented"
                    first.RequestClose()
                }
            }
            return
        }
        Require(!VulkanSharedRuntime.HasPublishedRuntime, "Lost runtime remains published after safe teardown")
        if mode == "capture" {
            guard let pending = captureTask else {
                throw InvalidOperationException("The interrupted capture did not start")
            }
            Require(pending.IsCompleted,
                "The interrupted capture did not complete on device loss")
            let failedCapture = pending.GetAwaiter().GetResult()
            Require(failedCapture.Status == OffscreenRenderStatus.DeviceLost
                && failedCapture.Error.Contains("device lost", StringComparison.Ordinal),
                failedCapture.Error)
            captureLosses++
            deadCapture = first.requestCaptureInternal(nil)
            Require(deadCapture == WindowReadbackRequestStatus.Accepted && first.pollCaptureInternal() != nil,
                "The interrupted capture could not start its CPU successor")
        }
        if mode == "offscreen" {
            let result = OffscreenRenderSession.Create()
            using let session = result.Session ?? throw InvalidOperationException(result.Error)
            CheckSoftwareOffscreen(session.RenderAsync(SoftwareOffscreenSmokeCell{}, OffscreenRenderOptions(LayoutSize(64, 64))), 64u)
            offscreen = true
        }
        let next = Window{Title: "$title software", Size: LayoutSize(96, 96), Decorated: false, Root: RendererSelectionSmokeCell{}}
        replacement = next.Open()
        Require(next.RenderingDevice.Kind == RenderingDeviceKind.Cpu && next.RenderingDevice.Name == "Goo software rasterizer",
            "Window opened from the handler did not select the built-in renderer")
        next.PresentationAccepted += _ -> {
            if proof != "" { return }
            proof = " software=presented capture=" + RendererSelectionPixel(next, false)
            if hold {
                Console.WriteLine("renderer-failover-proof: hwnd=${next.NativeHandle.Handle}")
                next.After(3000.0, next.RequestClose)
            } else { next.RequestClose() }
        }
        next.After(8000.0, () -> { throw InvalidOperationException("Software replacement did not present") })
        first.Close()
        peer.RequestClose()
    }
    Application.GraphicsUnavailable += notify
    try {
        first.Open()
        RendererSelectionAwait(first, 0uL)
        let device = first.RenderingDevice
        Require(device.Kind == RenderingDeviceKind.IntegratedGpu || device.Kind == RenderingDeviceKind.DiscreteGpu
            || device.Kind == RenderingDeviceKind.VirtualGpu, "Failover did not start on a Vulkan GPU: ${device.Name}")
        if localStartup {
            VulkanWindowTarget.SecondaryStartupForTest = () -> { throw InvalidOperationException(expectedReason) }
        }
        peer.Open()
        if !localStartup { RendererSelectionAwait(peer, 0uL) }
        let target = WindowReadbackTestFixture.CaptureTarget(first)!!
        generation = target.RecoveryRuntime()!!.Runtime.Generation
        if !localStartup && !recovered && !limited {
            VulkanWindowTarget.RecoveryStartupForTest = _ -> { throw InvalidOperationException(expectedReason) }
        }
        let lose Action = () -> {
            losses++
            VulkanSharedRuntime.FailNextGraphicsSubmissionForTest()
            if capture {
                let pending = first.CaptureAsync()
                captureTask = pending
                Require(!pending.IsCompleted || pending.GetAwaiter().GetResult().Status == OffscreenRenderStatus.Success,
                    "Capture before device loss was not accepted")
            }
            first.Background = losses % 2 == 1 ? Color.Black : Color.White
        }
        var peerBaseline uint64?
        peer.PresentationAccepted += _ -> {
            if let baseline = peerBaseline && peer.PresentationAcceptedIndexForTest > baseline {
                proof = " recovered-peer=presented"
                first.RequestClose()
                peer.RequestClose()
            }
        }
        first.PresentationAccepted += _ -> {
            if captureRecovers {
                if let pending = captureTask {
                    if pending.IsCompleted {
                        let result = pending.GetAwaiter().GetResult()
                        Require(result.Status == OffscreenRenderStatus.DeviceLost
                            && result.Error.Contains("device lost", StringComparison.Ordinal),
                            "Capture returned without reporting device loss: ${result.Status} ${result.Error}")
                        captureLosses++
                        captureTask = nil
                    }
                }
            }
            let current = target.RecoveryRuntime()?.Runtime.Generation ?? generation
            if current == generation { return }
            Require(events == 0 && first.SupportsCustomShaderEffects, "Successful recovery changed the renderer")
            generation = current
            recoveries++
            if limited || unlimited && recoveries < 3 { lose() }
            else {
                peerBaseline = peer.PresentationAcceptedIndexForTest
                peer.Background = Color.Black
            }
        }
        if !localStartup { first.After(0.0, lose) }
        first.After(12000.0, () -> { throw InvalidOperationException("Failover did not progress: $mode losses=$losses recoveries=$recoveries events=$events") })
        try { Application.Run(first) }
        catch (error InvalidOperationException) when (pinned && error.Message.Contains(expectedReason, StringComparison.Ordinal)) {
            propagated = true
        }
        Require(!first.IsOpen && (pinned && !pinnedHandled || !peer.IsOpen), "An affected window remained open")
        if localStartup { Require(peer.Closed.IsCancellationRequested, "The failed secondary was not closed by the scheduler") }
        Require(events == (recovered ? 0 : 1) && recoveries == (unlimited ? 3 : limited ? 2 : recovered ? 1 : 0)
            && losses == (localStartup ? 0 : limited || unlimited ? 3 : 1) && propagated == (pinned && !pinnedHandled),
            "Incorrect loss, recovery or notification count")
        Require(pinned || proof != "", "No accepted frame after failure")
        if captureRecovers { Require(captureLosses == 1, "Recoverable capture did not report device loss once") }
        Console.WriteLine("renderer-selection: failover=$mode gpu=${device.Name} losses=$losses recoveries=$recoveries"
            + " events=$events affected=$affectedCount propagated=$propagated"
            + (capture ? " capture-losses=$captureLosses" : "")
            + (mode == "capture" ? " later-capture=$deadCapture" : "")
            + (mode == "offscreen" ? " offscreen=$offscreen" : "") + proof)
    } finally {
        Application.GraphicsUnavailable -= notify
        VulkanWindowTarget.RecoveryStartupForTest = nil
        VulkanWindowTarget.SecondaryStartupForTest = nil
        replacement?.Close()
        peer.Close()
        first.Close()
    }
}
