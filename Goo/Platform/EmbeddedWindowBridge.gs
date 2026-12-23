package Goo

import Goo.Embedding
import System
import System.Collections.Generic

internal partial class EmbeddedWindowBridge(host EmbeddedWindowHost, window Window)
  : WindowHost, VulkanSurfaceHost {
  internal let Owner Window = window
  private var closing bool
  private var textInputActive bool
  private var loaderRefs int32

  public event MetricsChanged Action[int32, int32, int32, int32]
  public event Moved Action[int32, int32]
  public event DisplayChanged Action
  public event StateChanged Action[WindowState]
  public event FocusChanged Action[bool]
  public event VisibilityChanged Action
  public event OcclusionChanged Action[WindowOcclusion]
  public event PreferencesChanged Action[PlatformPreferences]
  public event CloseRequested Action[WindowCloseReason]
  public event Closed Action?
  public event Exposed Action
  public event PointerMoved Action[
    int64, PointerDevice, float32, float32, PointerButtons, float32, KeyModifiers]
  public event PointerPressed Action[
    int64, PointerDevice, float32, float32, PointerButton, PointerButtons, float32, KeyModifiers]
  public event PointerReleased Action[
    int64, PointerDevice, float32, float32, PointerButton, PointerButtons, float32, KeyModifiers]
  public event PointerCanceled Action[int64, PointerDevice]
  public event PointerHoverInvalidated Action
  public event Wheel Action[float32, float32, float32, float32, KeyModifiers, WheelPrecision]
  public event KeyPressed Action[Key, KeyModifiers, int32]
  public event KeyReleased Action[Key, KeyModifiers, int32]
  public event TextEntered Action[string]
  public event TextEditing Action[string, int32, int32]
  public event TextEditingCandidates Action[IReadOnlyList[string], int32, bool]
  public event TextCompositionCanceled Action

  public prop LogicalWidth int32 { get -> host.LogicalWidth }
  public prop LogicalHeight int32 { get -> host.LogicalHeight }
  public prop FramebufferWidth int32 { get -> host.FramebufferWidth }
  public prop FramebufferHeight int32 { get -> host.FramebufferHeight }
  public prop DisplayScale float32 { get -> 0.0F }
  public prop PixelDensity float32 { get -> 0.0F }
  public prop PreferRequestedFramebufferExtent bool { get -> host.UsesRequestedFramebufferExtent() }
  public prop AllowInheritedCompositeAlpha bool { get -> host.AllowsInheritedCompositeAlpha() }
  public prop HasPresentationSurface bool { get -> true }
  public prop WindowsPresentationHandle nint { get -> nint(0) }
  public prop IsPopup bool { get -> false }
  public prop PreferMinimumSwapchainImageCount bool { get -> OperatingSystem.IsAndroid() }
  public prop IsPresentationUnavailable bool { get -> false }
  public prop X int32 { get -> 0 }
  public prop Y int32 { get -> 0 }
  public prop IsClosing bool { get -> closing }
  public prop IsTextInputActive bool { get -> textInputActive }
  public prop HasPendingEvents bool { get -> false }
  public prop SchedulerPacingAvailable bool { get -> false }
  public prop NativeResizable bool { get -> false }
  public prop OutsideResizeBorder bool { get -> false }
  public prop CanMove bool { get -> false }
  public prop IsVisible bool { get -> host.IsPresentationAttached && !host.IsSuspended }
  public prop Capabilities WindowCapabilities { get -> WindowCapabilities.None }
  public prop Preferences PlatformPreferences { get -> host.Preferences }
  public prop Transparent bool { get -> Owner.Backdrop != WindowBackdrop.Opaque }
  public prop VSync bool { get -> Owner.VSync }
  public prop WindowHandle nint { get -> host.NativeHandle() }
  internal prop SoftwareSurface SoftwareSurfaceHost? { get -> host as SoftwareSurfaceHost? }

  internal func RaisePreferencesChanged(value PlatformPreferences) -> PreferencesChanged?.Invoke(value)
  internal func RaiseVisibilityChanged() -> VisibilityChanged?.Invoke()
  public func PollEvents() { }
  public func WaitEvents(timeoutMs int32) { }
  public func ClearPendingEvents() { }
  public func MarkFrame(nowTicks float64) { }
  public func DeferFrame(nowTicks float64) { }
  public func RetryFrame(nowTicks float64) { }
  public func IsFrameDue(nowTicks float64) bool -> true
  public func FrameWaitMilliseconds(nowTicks float64, fallbackMs int32) int32 -> fallbackMs
  public func RefreshMetricsIfChanged() { }
  public func RefreshDisplayPacing(reset bool) { }
  public func DeferFirstShow() bool -> false
  public func IsPresentationFrameReady() bool -> true
  public func PresentationGeometryVersion() uint64 -> 0uL
  public func PresentationGeometryMatches(version uint64, extent VkExtent2D) bool -> true
  public func PrepareFirstPresent() bool -> true
  public func PrepareNativePresent() { }
  public func FinishNativePresent(committed bool) { }
  public func Wake() -> host.Wake()
  public func SetTitle(value string) -> host.ChangeTitle(value)
  public func SetSize(width int32, height int32) { }
  public func SetMinimumSize(w int32, h int32) {
    throw NotSupportedException("Embedded hosts own size constraints")
  }
  public func SetMaximumSize(w int32, h int32) {
    throw NotSupportedException("Embedded hosts own size constraints")
  }
  public func SetPosition(x int32, y int32) { }
  public func SetState(value WindowState) { }
  public func GetDisplays() IReadOnlyList[WindowDisplay] -> Array.Empty[WindowDisplay]()
  public func GetCurrentDisplay() WindowDisplay? -> nil
  public func SetFullscreenDisplay(d WindowDisplayId) WindowOperationResult ->
    WindowOperationResult.Unsupported
  public func CapturePlacement() WindowPlacementResult ->
    WindowPlacementResult(WindowOperationResult.Unsupported)
  public func ApplyPlacement(v WindowPlacement) WindowPlacementResult ->
    WindowPlacementResult(WindowOperationResult.Unsupported)
  public func RequestActivation() WindowOperationResult -> WindowOperationResult.Unsupported
  public func SetBorder(decorated bool, resizable bool) { }
  public func SetVSync(value bool) { }
  public func SetCursor(value Cursor) -> host.ChangeCursor(value)
  public func SetFocusable(v bool) { throw NotSupportedException("Embedded hosts own viewport focusability") }
  public func SetTopmost(v bool) { throw NotSupportedException("Embedded hosts own viewport stacking") }
  public func ShowWithoutActivation() WindowOperationResult -> WindowOperationResult.Unsupported
  public func Hide() WindowOperationResult -> WindowOperationResult.Unsupported

  public func StartTextInput() bool {
    textInputActive = host.BeginTextInput()
    return textInputActive
  }

  public func StopTextInput() {
    host.EndTextInput()
    textInputActive = false
  }

  public func SetImeArea(x int32, y int32, w int32, h int32, cursor int32) bool ->
    host.SetTextArea(x, y, w, h, cursor)
  public func GetClipboardText() ClipboardTextResult -> host.ClipboardText()
  public func SetClipboardText(value string) ClipboardWriteResult -> host.CopyText(value)
  public func BeginClose() { closing = true }

  public func Dispose() {
    host.Unbind()
    let closed = Closed
    Closed = nil
    closed?.Invoke()
  }

  public func LoadVulkanLibrary() bool {
    if loaderRefs == 0 && !host.LoadLoader() { return false }
    loaderRefs++
    return true
  }

  public func RetainVulkanLibrary() Action {
    loaderRefs++
    return () -> UnloadVulkanLibrary()
  }

  public func GetVulkanGetInstanceProcAddr() nint -> host.LookupLoader()

  public func UnloadVulkanLibrary() {
    loaderRefs--
    if loaderRefs == 0 { host.UnloadLoader() }
  }

  public func GetVulkanInstanceExtensions() []string -> host.InstanceExtensions()
  public func CreateVulkanSurface(i nint, out s uint64) bool -> host.CreateSurface(i, out s)
  public func DestroyVulkanSurface(i nint, s uint64) -> host.DestroySurface(i, s)
}
