package Goo

import System
import System.Collections.Generic

internal partial class EmbeddedWindowBridge : WindowHost, VulkanSurfaceHost {
  private let host EmbeddedWindowHost
  internal let Owner Window
  private var closing bool
  private var textInputActive bool
  private var loaderReferences int32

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
  public event PointerMoved Action[int64, PointerDevice, float32, float32,
    PointerButtons, float32, KeyModifiers]
  public event PointerPressed Action[int64, PointerDevice, float32, float32,
    PointerButton, PointerButtons, float32, KeyModifiers]
  public event PointerReleased Action[int64, PointerDevice, float32, float32,
    PointerButton, PointerButtons, float32, KeyModifiers]
  public event PointerCanceled Action[int64, PointerDevice]
  public event PointerHoverInvalidated Action
  public event Wheel Action[float32, float32, float32, float32, KeyModifiers, WheelPrecision]
  public event KeyPressed Action[Key, KeyModifiers]
  public event KeyReleased Action[Key, KeyModifiers]
  public event TextEntered Action[string]
  public event TextEditing Action[string, int32, int32]
  public event TextEditingCandidates Action[IReadOnlyList[string], int32, bool]
  public event TextCompositionCanceled Action

  internal init(host EmbeddedWindowHost, window Window) {
    this.host = host
    Owner = window
  }
  public prop LogicalWidth int32{ get -> host.LogicalWidth }
  public prop LogicalHeight int32{ get -> host.LogicalHeight }
  public prop FramebufferWidth int32{ get -> host.FramebufferWidth }
  public prop FramebufferHeight int32{ get -> host.FramebufferHeight }
  public prop DisplayScale float32{ get -> 0.0F }
  public prop PixelDensity float32{ get -> 0.0F }
  public prop PreferRequestedFramebufferExtent bool{ get -> host.UsesRequestedFramebufferExtent() }
  public prop AllowInheritedCompositeAlpha bool{ get -> host.AllowsInheritedCompositeAlpha() }
  public prop HasPresentationSurface bool { get -> true }
  public prop WindowsPresentationHandle nint { get -> nint(0) }
  public prop SupportsSoftwareFallback bool { get -> false }
  public prop IsLayerWindow bool { get -> false }
  public prop IsPopup bool { get -> false }
  public prop PreferMinimumSwapchainImageCount bool { get -> false }
  public prop UsesStillImage bool { get -> false }
  public prop IsPresentationUnavailable bool { get -> false }
  public prop X int32{ get -> 0 }
  public prop Y int32{ get -> 0 }
  public prop IsClosing bool{ get -> closing }
  public prop IsTextInputActive bool{ get -> textInputActive }
  public prop HasPendingEvents bool{ get -> false }
  public prop SchedulerPacingAvailable bool{ get -> false }
  public prop NativeResizable bool{ get -> false }
  public prop OutsideResizeBorder bool{ get -> false }
  public prop CanMove bool{ get -> false }
  public prop IsVisible bool { get -> host.IsPresentationAttached && !host.IsSuspended }
  public prop Capabilities WindowCapabilities { get -> WindowCapabilities.None }
  public prop Preferences PlatformPreferences { get -> host.Preferences }
  internal func RaisePreferencesChanged(value PlatformPreferences) { PreferencesChanged?.Invoke(value) }
  internal func RaiseVisibilityChanged() { VisibilityChanged?.Invoke() }
  public prop Transparent bool{ get -> Owner.Transparent }
  public prop VSync bool{ get -> Owner.VSync }
  public prop WindowHandle nint{ get -> host.NativeHandle() }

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
  public func PreparePresentLock() { }
  public func CancelPresentLock() { }
  public func PrepareNativePresent() { }
  public func FinishNativePresent(committed bool) { }
  public func Wake() { host.Wake() }
  public func SetTitle(value string) { }
  public func SetSize(width int32, height int32) { }
  public func SetMinimumSize(width int32, height int32) {
    throw NotSupportedException("Embedded hosts own their viewport size constraints")
  }
  public func SetMaximumSize(width int32, height int32) {
    throw NotSupportedException("Embedded hosts own their viewport size constraints")
  }
  public func SetPosition(x int32, y int32) { }
  public func SetState(value WindowState) { }
  public func GetDisplays() IReadOnlyList[WindowDisplay] -> Array.Empty[WindowDisplay]()
  public func GetCurrentDisplay() WindowDisplay? -> nil
  public func SetFullscreenDisplay(display WindowDisplayId) WindowOperationResult -> WindowOperationResult.Unsupported
  public func CapturePlacement() WindowPlacementResult -> WindowPlacementResult(WindowOperationResult.Unsupported)
  public func ApplyPlacement(value WindowPlacement) WindowPlacementResult -> WindowPlacementResult(WindowOperationResult.Unsupported)
  public func RequestActivation() WindowOperationResult -> WindowOperationResult.Unsupported
  public func SetBorder(decorated bool, resizable bool) { }
  public func SetVSync(value bool) { }
  public func SetCursor(value Cursor) { host.ChangeCursor(value) }
  public func SetFocusable(value bool) { throw NotSupportedException("Embedded hosts own their viewport focusability") }
  public func SetTopmost(value bool) { throw NotSupportedException("Embedded hosts own their viewport stacking") }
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
  public func SetImeArea(x int32, y int32, width int32, height int32, cursor int32) bool ->
  host.SetTextArea(x, y, width, height, cursor)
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
    if loaderReferences == 0 && !host.LoadLoader() { return false }
    loaderReferences++
    return true
  }
  public func RetainVulkanLibrary() Action {
    loaderReferences++
    return () -> UnloadVulkanLibrary()
  }
  public func GetVulkanGetInstanceProcAddr() nint -> host.LookupLoader()
  public func UnloadVulkanLibrary() {
    loaderReferences--
    if loaderReferences == 0 { host.UnloadLoader() }
  }
  public func GetVulkanInstanceExtensions() []string -> host.InstanceExtensions()
  public func CreateVulkanSurface(instance nint, out surface uint64) bool -> host.CreateSurface(instance, out surface)
  public func DestroyVulkanSurface(instance nint, surface uint64) { host.DestroySurface(instance, surface) }
}
