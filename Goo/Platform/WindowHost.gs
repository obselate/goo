package Goo

import System
import System.Collections.Generic
import System.Numerics

internal enum WindowHitResult {
  Normal; Draggable; TopLeft; Top; TopRight; Right; BottomRight; Bottom; BottomLeft; Left; MaximizeButton
}

internal enum WindowCloseReason { WindowRequest; Terminating }
internal enum WindowReadbackRequestStatus { Accepted; Busy; BudgetExceeded; NotReady; Failed; DeviceLost }
internal enum WindowReadbackPollStatus { NotReady; Complete; Failed; DeviceLost }

internal interface PinchInputHost {
  event Pinch Action[GestureInputKind, float32, float32, float32]
}

internal interface WindowHost {
  event MetricsChanged Action[int32, int32, int32, int32]
  event Moved Action[int32, int32]
  event DisplayChanged Action
  event StateChanged Action[WindowState]
  event FocusChanged Action[bool]
  event VisibilityChanged Action
  event OcclusionChanged Action[WindowOcclusion]
  event PreferencesChanged Action[PlatformPreferences]
  event CloseRequested Action[WindowCloseReason]
  event Closed Action?
  event Exposed Action
  event PointerMoved Action[int64, PointerDevice, float32, float32, PointerButtons, float32, KeyModifiers]
  event PointerPressed Action[
    int64, PointerDevice, float32, float32, PointerButton, PointerButtons, float32, KeyModifiers]
  event PointerReleased Action[
    int64, PointerDevice, float32, float32, PointerButton, PointerButtons, float32, KeyModifiers]
  event PointerCanceled Action[int64, PointerDevice]
  event PointerHoverInvalidated Action
  event Wheel Action[float32, float32, float32, float32, KeyModifiers, WheelPrecision]
  event KeyPressed Action[Key, KeyModifiers, int32]
  event KeyReleased Action[Key, KeyModifiers, int32]
  event TextEntered Action[string]
  event TextEditing Action[string, int32, int32]
  event TextEditingCandidates Action[IReadOnlyList[string], int32, bool]
  event TextCompositionCanceled Action

  prop LogicalWidth int32 { get; }
  prop LogicalHeight int32 { get; }
  prop FramebufferWidth int32 { get; }
  prop FramebufferHeight int32 { get; }
  prop DisplayScale float32 { get; }
  prop PixelDensity float32 { get; }
  prop X int32 { get; }
  prop Y int32 { get; }
  prop IsClosing bool { get; }
  prop IsTextInputActive bool { get; }
  prop HasPendingEvents bool { get; }
  prop SchedulerPacingAvailable bool { get; }
  prop NativeResizable bool { get; }
  prop OutsideResizeBorder bool { get; }
  prop CanMove bool { get; }
  prop IsVisible bool { get; }
  prop Capabilities WindowCapabilities { get; }
  prop Preferences PlatformPreferences { get; }

  func PollEvents();
  func WaitEvents(timeoutMs int32);
  func ClearPendingEvents();
  func MarkFrame(nowTicks float64);
  func DeferFrame(nowTicks float64);
  func RetryFrame(nowTicks float64);
  func IsFrameDue(nowTicks float64) bool;
  func FrameWaitMilliseconds(nowTicks float64, fallbackMs int32) int32;
  func RefreshMetricsIfChanged();
  func Wake();
  func SetTitle(value string);
  func SetSize(width int32, height int32);
  func SetMinimumSize(width int32, height int32);
  func SetMaximumSize(width int32, height int32);
  func SetPosition(x int32, y int32);
  func SetState(value WindowState);
  func GetDisplays() IReadOnlyList[WindowDisplay];
  func GetCurrentDisplay() WindowDisplay?;
  func SetFullscreenDisplay(display WindowDisplayId) WindowOperationResult;
  func CapturePlacement() WindowPlacementResult;
  func ApplyPlacement(value WindowPlacement) WindowPlacementResult;
  func RequestActivation() WindowOperationResult;
  func SetBorder(decorated bool, resizable bool);
  func SetVSync(value bool);
  func SetCursor(value Cursor);
  func SetFocusable(value bool);
  func SetTopmost(value bool);
  func ShowWithoutActivation() WindowOperationResult;
  func Hide() WindowOperationResult;
  func StartTextInput() bool;
  func StopTextInput();
  func SetImeArea(x int32, y int32, width int32, height int32, cursor int32) bool;
  func GetClipboardText() ClipboardTextResult;
  func SetClipboardText(value string) ClipboardWriteResult;
  func BeginClose();
  func Dispose();
}

internal interface WindowReadbackResult {
  prop Width uint32 { get; }
  prop Height uint32 { get; }
  prop RowBytes uint32 { get; }
  prop Premultiplied bool { get; }
  prop OriginBottomLeft bool { get; }
  prop SrgbEncoded bool { get; }
  prop Pixels []uint8 { get; }
  prop LayerResolutionShift int32 { get; }
}

internal interface WindowRenderTarget {
  event PresentationAccepted Action[int64]
  prop RenderingDevice RenderingDeviceInfo { get; }
  prop IsTransparent bool { get; }
  prop ProfileSink FrameProfileSink? { get; }
  prop NeedsRender bool { get; }
  prop MemoryPressureWaiting bool { get; }
  prop LastFrameSubmitted bool { get; }
  prop LastFrameDamageResult DamageResult { get; }
  prop QueueWorkPending bool { get; }
  prop RetirementWorkPending bool { get; }
  prop SupportsShaders bool { get; }
  prop CaptureFailure Exception? { get; }

  func PrepareClose() bool;
  func WaitForClose();
  func SetVSync(value bool);
  func SetHidden(value bool);
  func SetFrameDemand(presentRequired bool, forceRender bool);
  func BeginFrame();
  func Render(root Node?, portalRoot Node?, background Color, dpi Vector2, overlay DiagnosticOverlay?);
  func Present();
  func ServicePendingSubmission() bool;
  func PollQueueCompletion() bool;
  func Resize(width int32, height int32) bool;
  func RequestCapture(root Node?, portalRoot Node?, background Color, dpi Vector2,
    reusablePixels([]uint8)? = nil) WindowReadbackRequestStatus;
  func PollCapture() WindowReadbackPollStatus;
  func TakeCaptureResult() WindowReadbackResult?;
  func Dispose();
}

internal interface EmbeddedPopupSurface : IDisposable {
  func Open(anchor ElementRect, width int32, height int32, placement PortalPlacement) bool;
  func UpdatePlacement(anchor ElementRect, width int32, height int32,
    placement PortalPlacement) WindowOperationResult;
  func RequestClose();
}

internal class PopupInputContext {
  shared {
    internal var Timestamp uint64
  }
}

/// Shows CPU-rendered pixels in a native window.
internal interface SoftwarePresenter : IDisposable {
  prop SupportsPerPixelAlpha bool { get; }
  func Present(pixels ReadOnlySpan[uint32], width int32, height int32,
    damage VulkanDamageRegion) bool;
}

/// A window host that can show CPU-rendered pixels.
internal interface SoftwareSurfaceHost {
  func CreateSoftwarePresenter() SoftwarePresenter;
}

/// Finds the part of a native host that can show CPU-rendered pixels, if it has one.
internal func softwareSurfaceOf(host object?) SoftwareSurfaceHost? {
  if let native = host as SdlHost? {
    return SdlHost.SupportsBuiltinSoftwarePresentation() ? native : nil
  }
  return (host as EmbeddedWindowBridge?)?.SoftwareSurface
}

internal struct NativeTransferResult {
  internal let Status DataTransferStatus
  internal let Effect DragEffect
  internal let SourceRemovalRequired bool
  internal let Error string

  internal init(status DataTransferStatus, effect DragEffect = DragEffect.None,
    sourceRemovalRequired bool = false, error string = "") {
    Status = status
    Effect = effect
    SourceRemovalRequired = sourceRemovalRequired
    Error = error.Length <= 1024 ? error : error.Substring(0, 1024)
  }
}

internal interface NativeDragHost {
  func BeginNativeDrag(data TransferData, effects DragEffect,
    completed Action[NativeTransferResult]) NativeTransferResult;
  func CancelNativeDrag();
}
