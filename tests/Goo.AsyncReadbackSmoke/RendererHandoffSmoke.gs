package GooAsyncReadbackSmoke

import Goo
import Goo.Embedding
import System

internal sealed class RendererHandoffEntry : Cell {
    internal let Entry ElementHandle = ElementHandle()
    protected override func Build() Blob -> TextEntry{Handle: Entry, Width: 72, Height: 24, DefaultValue: "retained text"}
}

internal sealed class RendererHandoffAccessibility : AccessibilityAdapter {
    internal var Tree AccessibilityTree?
    public func Update(tree AccessibilityTree) { Tree = tree }
}

internal sealed class RendererHandoffSurface : Cell {
    internal var Paint Color
    internal init(color Color) { Paint = color }
    protected override func Build() Blob -> Container{Width: Length.Percent(100), Height: Length.Percent(100), BorderRadius: 24, BackgroundColor: Paint}
}

private sealed class RendererHandoffPopupCell : Cell {
    protected override func Build() Blob -> Container{Width: 24, Height: 16, BackgroundColor: Color.Rgb(240, 200, 40)}
}

func RendererHandoffFocused(node AccessibilityNode?) bool {
    guard let current = node else { return false }
    if current.Focused { return true }
    for child in current.Children {
        if RendererHandoffFocused(child) { return true }
    }
    return false
}

func RendererHandoffPixel(window Window, red int32, green int32, blue int32, alpha int32) string {
    Require(window.requestCaptureInternal(nil) == WindowReadbackRequestStatus.Accepted, "CPU capture was not accepted")
    let image = window.pollCaptureInternal() ?? throw InvalidOperationException("CPU capture did not complete synchronously")
    let metrics = window.CurrentWindowMetrics()
    Require(image.Width == metrics.FramebufferWidth && image.Height == metrics.FramebufferHeight,
        "CPU capture does not match the framebuffer size")
    let offset = image.Height / 2 * image.RowBytes + image.Width / 2 * 4
    let pixels = image.Pixels
    let rgba = "${pixels[offset]},${pixels[offset + 1]},${pixels[offset + 2]},${pixels[offset + 3]}"
    Require(int32(pixels[offset]) == red && int32(pixels[offset + 1]) == green
        && int32(pixels[offset + 2]) == blue && int32(pixels[offset + 3]) == alpha,
        "Unexpected center pixel: $rgba")
    if alpha != 255 { Require(pixels[3] == 0, "The rounded corner did not preserve zero alpha") }
    return "${image.Width}x${image.Height}:rgba($rgba)"
}

func RunRendererHandoffSmoke(mode string, hold bool) {
    let transparent = mode == "transparent" || mode == "transparent-decorated"
    let chain = mode == "popup-chain"
    let popupMode = mode == "popup" || mode == "popup-dismiss" || chain
    let dismissPopup = popupMode && (OperatingSystem.IsWindows() || mode == "popup-dismiss")
    let multi = mode == "multi"
    let original = transparent ? Color.Rgba(34, 166, 100, 128) : Color.Rgb(17, 83, 141)
    let nextColor = transparent ? Color.Rgba(200, 100, 40, 128) : Color.Rgb(31, 113, 197)
    let surface = RendererHandoffSurface(original)
    let entry = RendererHandoffEntry{}
    let adapter = RendererHandoffAccessibility{}
    let first = Window{Title: "Renderer handoff", Size: multi ? LayoutSize(160, 136) : LayoutSize(96, 96),
        Background: transparent ? Color.Transparent : original,
        Transparent: transparent, Decorated: mode != "undecorated" && mode != "transparent",
        Root: popupMode ? entry : (transparent ? surface : EmptySmokeCell{}), AccessibilityAdapter: popupMode ? adapter : nil}
    let peer = Window{Title: "Renderer handoff peer", Size: LayoutSize(104, 88), Background: Color.Rgb(71, 151, 63)}
    using let popup = PopupWindow(first, RendererHandoffPopupCell{}, PopupKind.Tooltip)
    using let child = PopupWindow(popup, RendererHandoffPopupCell{}, PopupKind.Tooltip)
    var dismissed int32
    popup.Dismissed += reason -> {
        if dismissPopup { Require(reason == PopupDismissReason.PlatformDismissed, "Wrong native popup dismissal reason") }
        dismissed++
    }
    var events int32
    var closeVetoes int32
    if mode == "close-veto" {
        first.OnClosing = () -> {
            closeVetoes++
            return false
        }
    }
    var failureReason = ""
    let baseline = SdlRuntime.ReferenceCountsForTest
    let notify Action[GraphicsUnavailableEventArgs] = args -> {
        events++
        failureReason = args.Reason
        Require(args.NewWindowsUseSoftwareRenderer && args.AffectedWindowsUseSoftwareRenderer == !dismissPopup,
            "Unexpected renderer handoff: ${args.Reason}")
        Require(args.AffectedWindows.Count == (chain ? 3 : (multi || popupMode ? 2 : 1)) && args.AffectedWindows[0] == first,
            "The shared failure did not report the same window objects")
    }
    Application.GraphicsUnavailable += notify
    try {
        first.Open()
        RendererSelectionAwait(first, 0uL)
        let device = first.RenderingDevice
        Require(device.Kind == RenderingDeviceKind.IntegratedGpu || device.Kind == RenderingDeviceKind.DiscreteGpu
            || device.Kind == RenderingDeviceKind.VirtualGpu, "Handoff did not start on a Vulkan GPU")
        let handle = first.NativeHandle.Handle
        let old = WindowReadbackTestFixture.CaptureTarget(first)!!
        let accounting = old.RecoveryRuntime()!!.Runtime.ObjectAccounting
            ?? throw InvalidOperationException("Handoff verification requires Vulkan object accounting")
        Require(accounting.LiveCount > 0uL, "Object accounting did not observe live Vulkan resources")
        if multi {
            peer.Open()
            RendererSelectionAwait(peer, 0uL)
        }
        if popupMode {
            Require(popup.Open(ElementRect{X: 68.0, Y: 8.0, Width: 10.0, Height: 10.0},
                maximum: LayoutSize(40, 28)).Status == PopupStatus.Opened, "Could not open the child tooltip")
            RendererSelectionAwait(popup.HostedWindowForTest, 0uL)
            if chain {
                Require(child.Open(ElementRect{X: 8.0, Y: 8.0, Width: 8.0, Height: 8.0}, LayoutSize(24, 20)).Status
                    == PopupStatus.Opened, "Could not open the descendant tooltip")
                RendererSelectionAwait(child.HostedWindowForTest, 0uL)
            }
            first.handleFocusChanged(true)
            Require(entry.Entry.Focus(), "Could not focus the text entry")
            first.Pump(0.0)
        }
        let popupHandle = if popupMode { popup.HostedWindowForTest.NativeHandle.Handle } else { nint(0) }
        let popupFrame = if popupMode { popup.HostedWindowForTest.PresentationAcceptedIndexForTest } else { 0uL }
        let childHandle = chain ? child.HostedWindowForTest.NativeHandle.Handle : nint(0)
        let childFrame = child.HostedWindowForTest.PresentationAcceptedIndexForTest
        let peerHandle = if multi { peer.NativeHandle.Handle } else { nint(0) }
        let peerFrame = peer.PresentationAcceptedIndexForTest
        let focus = if popupMode { first.InputForTest.EditorSnapshot() } else { nil }
        let nativeFocus = first.IsFocused
        if popupMode {
            Require(focus?.Text == "retained text" && RendererHandoffFocused(adapter.Tree?.Root),
                "Focused editor before loss: text=${focus?.Text} native=${first.IsFocused} accessibility=${RendererHandoffFocused(adapter.Tree?.Root)}")
        }
        let beforeStyle = OperatingSystem.IsWindows() ? WindowsSoftwarePresenter.GetExtendedStyle(handle).ToString("x") : "-"
        Console.WriteLine("renderer-handoff-before: hwnd=$handle name=${device.Name} exstyle=$beforeStyle")
        if multi { Console.WriteLine("renderer-handoff-peer-before: hwnd=$peerHandle name=${peer.RenderingDevice.Name}") }
        if hold && OperatingSystem.IsWindows() {
            let wait = Environment.TickCount64 + 1200L
            while Environment.TickCount64 < wait { first.Pump(0.0) }
        }
        VulkanWindowTarget.RecoveryStartupForTest = _ -> {
            if mode == "popup-dismiss" { popup.HostedWindowForTest.CloseAfterGraphicsFailure() }
            if mode == "close-veto" { first.RequestClose() }
            throw InvalidOperationException("injected handoff recovery failure")
        }
        VulkanSharedRuntime.FailNextGraphicsSubmissionForTest()
        let before = first.PresentationAcceptedIndexForTest
        if transparent {
            surface.Paint = nextColor
            surface.RequestRebuild()
        } else { first.Background = nextColor }
        let deadline = Environment.TickCount64 + 6000L
        while events == 0 && Environment.TickCount64 < deadline { first.Pump(0.0) }
        Require(events == 1, "Expected one notification for the shared failure")
        Require(first.IsOpen && first.NativeHandle.Handle == handle && first.RenderingDevice.Name == "Goo software rasterizer"
            && !first.SupportsCustomShaderEffects, "Original window did not survive: $failureReason")
        RendererSelectionAwait(first, before)
        if mode == "resize" {
            let cpuFrame = first.PresentationAcceptedIndexForTest
            first.Size = LayoutSize(128, 112)
            RendererSelectionAwait(first, cpuFrame, 128, 112)
        }
        if mode == "close-veto" { Require(closeVetoes == 1 && first.IsOpen, "Vetoed close prevented renderer handoff") }
        var idleNoCapture uint64
        if mode == "idle" {
            let idleStart = first.PresentationAcceptedIndexForTest
            let idleUntil = Environment.TickCount64 + 2000L
            while Environment.TickCount64 < idleUntil { first.Pump(0.0) }
            idleNoCapture = first.PresentationAcceptedIndexForTest - idleStart
            Require(idleNoCapture == 0uL, "The converted static window presented $idleNoCapture frames without capture")
        }
        let pixel = if transparent { RendererHandoffPixel(first, 100, 50, 20, 128) }
            else { RendererHandoffPixel(first, 31, 113, 197, 255) }
        if multi {
            RendererSelectionAwait(peer, peerFrame)
            Require(peer.NativeHandle.Handle == peerHandle && peer.RenderingDevice.Kind == RenderingDeviceKind.Cpu,
                "The second window was not kept on the CPU renderer")
            RendererHandoffPixel(peer, 71, 151, 63, 255)
        }
        if dismissPopup {
            while popup.IsOpen && Environment.TickCount64 < deadline { popup.HostedWindowForTest.Pump(0.0) }
            Require(!popup.IsOpen && dismissed == 1, "The unswitched popup was not dismissed exactly once")
        } else if popupMode {
            RendererSelectionAwait(popup.HostedWindowForTest, popupFrame)
            Require(popup.IsOpen && popup.HostedWindowForTest.NativeHandle.Handle == popupHandle
                && popup.HostedWindowForTest.RenderingDevice.Kind == RenderingDeviceKind.Cpu,
                "The native tooltip did not survive handoff")
            if chain {
                RendererSelectionAwait(child.HostedWindowForTest, childFrame)
                Require(child.IsOpen && child.HostedWindowForTest.NativeHandle.Handle == childHandle
                    && child.HostedWindowForTest.RenderingDevice.Kind == RenderingDeviceKind.Cpu,
                    "The descendant tooltip did not survive handoff")
            }
            Require(first.InputForTest.EditorSnapshot()?.FocusId == focus?.FocusId && first.IsFocused == nativeFocus
                && RendererHandoffFocused(adapter.Tree?.Root), "Input or accessibility focus changed during handoff")
            first.InputForTest.QueueKeyPress(Key.Home, KeyModifiers.None)
            first.InputForTest.QueueKeyRelease(Key.Home)
            first.InputForTest.QueueText("x")
            first.Pump(0.0)
            Require(first.InputForTest.EditorSnapshot()?.Text == "xretained text", "Retained editor did not accept keyboard input")
        }
        Require(old.RecoveryRuntime() == nil && !VulkanSharedRuntime.HasPublishedRuntime && VulkanDeviceRecoveryCoordinator.Count == 0
            && SdlRuntime.ReferenceCountsForTest.Item2 == baseline.Item2
            && old.ReadbackResidentResourceBytes == 0uL && accounting.LiveCount == 0uL,
            "Handoff retained Vulkan resources: objects=${accounting.LiveCount}")
        let afterStyle = OperatingSystem.IsWindows() ? WindowsSoftwarePresenter.GetExtendedStyle(handle).ToString("x") : "-"
        Console.WriteLine("renderer-handoff-after: hwnd=${first.NativeHandle.Handle} name=${first.RenderingDevice.Name} pixel=$pixel exstyle=$afterStyle")
        if multi {
            Console.WriteLine("renderer-handoff-peer-after: hwnd=${peer.NativeHandle.Handle} name=${peer.RenderingDevice.Name}")
        }
        let waitAfter = Environment.TickCount64 + (hold ? 1800L : 0L)
        while Environment.TickCount64 < waitAfter { first.Pump(0.0) }
        var changedPixel = ""
        var idleExtra uint64
        if !popupMode {
            let previous = first.PresentationAcceptedIndexForTest
            VulkanSharedRuntime.FailNextGraphicsSubmissionForTest()
            if transparent {
                surface.Paint = Color.Rgba(80, 160, 220, 128)
                surface.RequestRebuild()
            } else { first.Background = Color.Rgb(71, 151, 63) }
            RendererSelectionAwait(first, previous)
            changedPixel = transparent ? RendererHandoffPixel(first, 40, 80, 110, 128) : RendererHandoffPixel(first, 71, 151, 63, 255)
            Console.WriteLine("renderer-handoff-change: hwnd=${first.NativeHandle.Handle} pixel=$changedPixel")
            let idleStart = first.PresentationAcceptedIndexForTest
            let idleUntil = Environment.TickCount64 + (hold ? 2000L : 0L)
            while Environment.TickCount64 < idleUntil { first.Pump(0.0) }
            idleExtra = first.PresentationAcceptedIndexForTest - idleStart
            if transparent {
                first.Size = LayoutSize(128, 112)
                RendererSelectionAwait(first, first.PresentationAcceptedIndexForTest, 128, 112)
                let resized = RendererHandoffPixel(first, 40, 80, 110, 128)
                Console.WriteLine("renderer-handoff-resize: hwnd=${first.NativeHandle.Handle} pixel=$resized")
                let waitResize = Environment.TickCount64 + (hold ? 1600L : 0L)
                while Environment.TickCount64 < waitResize { first.Pump(0.0) }
            }
        }
        let dismissedAtHandoff = dismissed
        if chain { child.HostedWindowForTest.Close() }
        if popupMode { popup.HostedWindowForTest.Close() }
        peer.Close()
        first.Close()
        Require(events == 1 && SdlRuntime.ReferenceCountsForTest == baseline, "Handoff leaked SDL references or notified twice")
        Console.WriteLine("renderer-selection: handoff=$mode retained=true events=$events hwnd=$handle name=${device.Name}->Goo software rasterizer"
            + " pixel=$pixel changed=$changedPixel idle-extra=$idleExtra references=restored"
            + (multi ? " peer-hwnd=$peerHandle" : "") + (mode == "idle" ? " idle-no-capture=$idleNoCapture" : "")
            + (popupMode ? " popup-dismissed=$dismissedAtHandoff popup-handle=$popupHandle" : "")
            + " exstyle-before=$beforeStyle exstyle-after=$afterStyle")
    } finally {
        Application.GraphicsUnavailable -= notify
        VulkanWindowTarget.RecoveryStartupForTest = nil
        peer.Close()
        first.Close()
    }
}
