package Goo.Embedding

import Goo
import System
import System.Collections.Generic
import System.Threading
import System.Threading.Tasks

/// Connects a host-owned viewport and frame loop to an ordinary Goo window.
/// All calls except RequestFrame run on the thread that attaches the window.
public open class EmbeddedWindowHost : IDisposable {
  internal var Bridge EmbeddedWindowBridge?
  private var disposed bool
  private var disposing bool
  private var logicalWidth int32
  private var logicalHeight int32
  private var framebufferWidth int32
  private var framebufferHeight int32
  private var suspended bool
  private var preferences PlatformPreferences

  /// Gets the most recent preference snapshot supplied by this host.
  public prop Preferences PlatformPreferences { get -> preferences }

  /// Updates platform preferences on the owner thread, before or after attaching a window.
  public func UpdatePreferences(value PlatformPreferences) {
    RequireOwnerThread()
    if preferences == value { return }
    preferences = value
    Bridge?.RaisePreferencesChanged(value)
    RequestFrame()
  }

  /// Gets the attached Goo window, or nil after disposal.
  public prop Window Window? { get -> Bridge?.Owner }
  /// Reports whether a presentation target is attached.
  public prop IsPresentationAttached bool{ get -> Window?.EmbeddedPresentationAttached == true }
  /// Reports whether frame simulation and presentation are suspended.
  public prop IsSuspended bool{ get -> suspended }
  /// Gets the time until frame service is needed, or nil while idle.
  public prop NextFrameDelay TimeSpan? {
    get {
      RequireOwnerThread()
      let seconds = Window?.EmbeddedFrameDelay(suspended) ?? Double.PositiveInfinity
      if !Double.IsFinite(seconds) { return nil }
      return seconds <= 0.0 ? TimeSpan.Zero : TimeSpan.FromSeconds(seconds)
    }
  }

  /// Reports content size in logical units and the corresponding framebuffer pixels.
  public func Resize(width int32, height int32, pixelWidth int32, pixelHeight int32) {
    RequireOwnerThread()
    if width < 0 || height < 0 || pixelWidth < 0 || pixelHeight < 0 {
      throw ArgumentOutOfRangeException("width", "Viewport dimensions cannot be negative")
    }
    logicalWidth = width
    logicalHeight = height
    framebufferWidth = pixelWidth
    framebufferHeight = pixelHeight
    Window?.queueNativeMetrics(width, height, pixelWidth, pixelHeight)
    RequestFrame()
  }

  /// Creates presentation resources for the current native surface without remounting Cells.
  public func AttachPresentation() {
    RequireOwnerThread()
    RequireWindow().AttachEmbeddedPresentation()
    Bridge?.RaiseVisibilityChanged()
    RequestFrame()
  }

  /// Releases presentation resources and waits for submitted GPU work to finish.
  /// The retained tree remains mounted and may be attached to a replacement surface.
  public func DetachPresentation() {
    RequireOwnerThread()
    Window?.DetachEmbeddedPresentation()
    Bridge?.RaiseVisibilityChanged()
  }

  /// Advances a completed graphics submission into presentation without
  /// simulating, rendering, or consuming presentation completion.
  /// Returns true when a completed submission was consumed.
  public func ServicePendingSubmission() bool {
    RequireOwnerThread()
    return Window?.ServiceEmbeddedPendingSubmission() == true
  }

  /// Processes queued work and one externally timed frame without polling native events.
  /// The first frame after idle preserves wall time but does not advance animation time.
  /// @param dt The nonnegative elapsed time since the previous frame.
  public func RenderFrame(dt TimeSpan) {
    RequireOwnerThread()
    RequireWindow().PumpEmbedded(dt.TotalSeconds, suspended)
  }

  /// Reports whether the viewport has native input focus.
  public func SetFocused(value bool) {
    RequireOwnerThread()
    RequireWindow().handleFocusChanged(value)
    RequestFrame()
  }

  /// Pauses simulation and presentation and cancels transient input state.
  public func Suspend() {
    RequireOwnerThread()
    if suspended { return }
    suspended = true
    Window?.handleFocusChanged(false)
    Bridge?.RaiseVisibilityChanged()
  }

  /// Resumes frame service without applying elapsed background time to animations.
  public func Resume() {
    RequireOwnerThread()
    if !suspended { return }
    suspended = false
    Window?.ResetEmbeddedClock()
    Bridge?.RaiseVisibilityChanged()
    RequestFrame()
  }

  /// Closes the attached window and releases its retained and presentation resources.
  /// The host controls how UI-thread close continuations are drained.
  public func Dispose() {
    if disposed || disposing { return }
    RequireOwnerThread()
    disposing = true
    try {
      if let window = Window {
        window.DetachEmbeddedPresentation()
        window.Close()
        DrainCloseCallbacks(window)
      }
      disposed = true
      Bridge = nil
    } finally { disposing = false }
  }

  /// Schedules frame service on the owner thread. The framework may call this from any thread.
  protected open func RequestFrame();
  /// Loads or retains the platform Vulkan loader.
  protected open func LoadVulkanLibrary() bool -> false
  /// Returns the Vulkan global procedure lookup address.
  protected open func GetVulkanGetInstanceProcAddr() nint -> nint(0)
  /// Releases the loader reference acquired by LoadVulkanLibrary.
  protected open func UnloadVulkanLibrary() { }
  /// Returns the Vulkan instance extensions needed by this native surface.
  protected open func GetVulkanInstanceExtensions() []string -> Array.Empty[string]()
  /// Creates a Vulkan surface owned by Goo for the supplied instance, or nil when unavailable.
  protected open func CreateVulkanSurface(instance nint) uint64? -> nil
  /// Destroys a Vulkan surface previously created for the supplied instance.
  protected open func DestroyVulkanSurface(instance nint, surface uint64) { }
  /// Returns the native viewport handle used for diagnostics.
  protected open func GetNativeHandle() nint -> nint(0)
  /// Uses the requested framebuffer extent when the native WSI permits scaling.
  protected open func PreferRequestedFramebufferExtent() bool -> false

  /// Allows inherited Vulkan alpha when the native compositor has configured premultiplied transparency.
  protected open func AllowInheritedCompositeAlpha() bool -> false
  /// Starts the platform text input session and reports whether it is active.
  protected open func StartTextInput() bool -> false
  /// Stops the platform text input session.
  protected open func StopTextInput() { }
  /// Updates the text caret area in logical viewport units.
  protected open func SetImeArea(x int32, y int32, width int32, height int32, cursor int32) bool -> false
  /// Reads bounded plain text with an explicit native outcome.
  protected open func ReadClipboardText() ClipboardTextResult -> ClipboardTextResult(ClipboardReadStatus.Unsupported)
  /// Publishes plain text with an explicit native outcome.
  protected open func WriteClipboardText(value string) ClipboardWriteResult -> ClipboardWriteResult(DataTransferStatus.Unsupported)
  /// Updates the pointer cursor when the platform supports one.
  protected open func SetCursor(value Cursor) { }

  /// Reports whether this host can present a platform file picker.
  protected open prop CanPickFiles bool { get -> false }

  /// Shows a platform file picker for the attached window.
  /// @param kind The open-file, save-file, or folder picker kind.
  /// @param options Validated chooser hints.
  /// @param cancellationToken Cancels the picker request.
  /// @returns The selected files or folders, or an empty list when cancelled or unsupported.
  protected open func ShowFileDialogAsync(kind FileDialogKind, options FileDialogOptions,
    cancellationToken CancellationToken) Task[IReadOnlyList[PickedFile]] ->
    Task.FromResult[IReadOnlyList[PickedFile]](Array.Empty[PickedFile]())

  /// Queries available native clipboard content types.
  protected open func QueryClipboardFormats() ClipboardFormats ->
    ClipboardFormats(ClipboardReadStatus.Unsupported, []string{}, "The embedded host does not provide clipboard data")

  /// Reads native clipboard data matching one of the requested content types.
  protected open func ReadClipboardDataAsync(contentTypes IReadOnlyList[string]) Task[ClipboardDataResult] ->
    Task.FromResult(ClipboardDataResult(ClipboardReadStatus.Unsupported, error: "The embedded host does not provide clipboard data"))

  /// Publishes rich clipboard data for the specified intent.
  protected open func WriteClipboardAsync(data TransferData, intent ClipboardIntent) Task[ClipboardWriteResult] ->
    Task.FromResult(ClipboardWriteResult(DataTransferStatus.Unsupported, "The embedded host does not publish clipboard data"))

  internal prop LogicalWidth int32{ get -> logicalWidth }
  internal prop LogicalHeight int32{ get -> logicalHeight }
  internal prop FramebufferWidth int32{ get -> framebufferWidth }
  internal prop FramebufferHeight int32{ get -> framebufferHeight }
  internal func Bind(window Window) EmbeddedWindowBridge {
    if disposed { throw ObjectDisposedException("EmbeddedWindowHost") }
    if Bridge != nil { throw InvalidOperationException("Host already has an attached window") }
    let bridge = EmbeddedWindowBridge(this, window)
    Bridge = bridge
    return bridge
  }
  internal func Unbind() { Bridge = nil }
  internal func RequireOwnerThread() {
    if disposed { throw ObjectDisposedException("EmbeddedWindowHost") }
    Window?.RequireEmbeddedThread()
  }
  private func RequireWindow() Window {
    guard let window = Window else { throw InvalidOperationException("Attach a Window before using the host") }
    return window
  }
  internal func Wake() { RequestFrame() }
  internal open func CreateRenderTarget(bridge EmbeddedWindowBridge) WindowRenderTarget ->
    VulkanWindowTarget(bridge)
  internal open func DrainCloseCallbacks(window Window) { window.DrainCloseCallbacks() }
  internal func LoadLoader() bool -> LoadVulkanLibrary()
  internal func LookupLoader() nint -> GetVulkanGetInstanceProcAddr()
  internal func UnloadLoader() { UnloadVulkanLibrary() }
  internal func InstanceExtensions() []string -> GetVulkanInstanceExtensions()
  internal func CreateSurface(instance nint, out surface uint64) bool {
    if let created = CreateVulkanSurface(instance) {
      surface = created
      return true
    }
    surface = 0uL
    return false
  }
  internal func DestroySurface(instance nint, surface uint64) { DestroyVulkanSurface(instance, surface) }
  internal func NativeHandle() nint -> GetNativeHandle()
  internal func UsesRequestedFramebufferExtent() bool -> PreferRequestedFramebufferExtent()
  internal func AllowsInheritedCompositeAlpha() bool -> AllowInheritedCompositeAlpha()
  internal func BeginTextInput() bool -> StartTextInput()
  internal func EndTextInput() { StopTextInput() }
  internal func SetTextArea(x int32, y int32, width int32, height int32, cursor int32) bool ->
  SetImeArea(x, y, width, height, cursor)
  internal open func ClipboardText() ClipboardTextResult {
    try {
      let result = ReadClipboardText()
      if !ClipboardTransfer.TextFits(result.Text) {
        return ClipboardTextResult(ClipboardReadStatus.TooLarge, error: "Clipboard text exceeds 16 MiB")
      }
      return result
    } catch (error Exception) {
      return ClipboardTextResult(ClipboardReadStatus.Failed, error: error.Message)
    }
  }
  internal open func CopyText(value string) ClipboardWriteResult {
    try {
      return WriteClipboardText(value)
    } catch (error Exception) {
      return ClipboardWriteResult(DataTransferStatus.Failed, error.Message)
    }
  }
  internal prop HostCanPickFiles bool { get -> CanPickFiles }
  internal func HostShowFileDialogAsync(kind FileDialogKind, options FileDialogOptions,
    cancellationToken CancellationToken) Task[IReadOnlyList[PickedFile]] ->
    ShowFileDialogAsync(kind, options, cancellationToken)
  internal func HostQueryClipboardFormats() ClipboardFormats -> QueryClipboardFormats()
  internal func HostReadClipboardDataAsync(contentTypes IReadOnlyList[string]) Task[ClipboardDataResult] ->
    ReadClipboardDataAsync(contentTypes)
  internal func HostWriteClipboardAsync(data TransferData, intent ClipboardIntent) Task[ClipboardWriteResult] ->
    WriteClipboardAsync(data, intent)
  internal func ChangeCursor(value Cursor) { SetCursor(value) }
  internal open func ChangeTitle(value string) { }
}
