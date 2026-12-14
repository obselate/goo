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
  private var safeAreaInsets Edges = Edges(0)
  private var keyboardInsets Edges = Edges(0)
  private var pendingAccessibilityAdapter AccessibilityAdapter?
  private var hasPendingAccessibilityAdapter bool

  /// Gets the most recent preference snapshot supplied by this host.
  public prop Preferences PlatformPreferences { get -> preferences }

  /// Gets the safe-area insets (system bars, cutouts) in host logical units.
  public prop SafeAreaInsets Edges { get -> safeAreaInsets }

  /// Gets the software-keyboard (IME) insets in host logical units.
  public prop KeyboardInsets Edges { get -> keyboardInsets }

  /// Updates safe-area insets on the owner thread, before or after attaching a window.
  public func UpdateSafeAreaInsets(value Edges) {
    RequireOwnerThread()
    let normalized = NormalizeInsets(value)
    if safeAreaInsets == normalized { return }
    safeAreaInsets = normalized
    Window?.SyncEmbeddedInsets()
    RequestFrame()
  }

  /// Updates software-keyboard insets on the owner thread, before or after attaching a window.
  public func UpdateKeyboardInsets(value Edges) {
    RequireOwnerThread()
    let normalized = NormalizeInsets(value)
    if keyboardInsets == normalized { return }
    keyboardInsets = normalized
    Window?.SyncEmbeddedInsets()
    RequestFrame()
  }

  /// Gets the host input bridge for the attached window.
  public prop Input PlatformInput { get -> RequireWindow().PlatformInputHost }

  /// Gets or sets the accessibility adapter for the attached window.
  /// May be assigned before or after Window.Attach.
  public prop AccessibilityAdapter AccessibilityAdapter? {
    get {
      RequireOwnerThread()
      if let window = Window { return window.AccessibilityAdapter }
      return pendingAccessibilityAdapter
    }
    set(value) {
      RequireOwnerThread()
      if let window = Window {
        window.AccessibilityAdapter = value
      } else {
        pendingAccessibilityAdapter = value
        hasPendingAccessibilityAdapter = true
      }
    }
  }

  /// Finds the published semantic node at a point in window logical coordinates.
  public func AccessibilityHitTest(x float64, y float64) AccessibilityId? {
    RequireOwnerThread()
    return RequireWindow().AccessibilityHitTest(x, y)
  }

  /// Routes one platform-neutral accessibility action to a mounted semantic node.
  public func PerformAccessibilityAction(id AccessibilityId, request AccessibilityActionRequest) bool {
    RequireOwnerThread()
    return RequireWindow().PerformAccessibilityAction(id, request)
  }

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
  protected open func CreateVulkanSurface(instance nint) int64? -> nil
  /// Destroys a Vulkan surface previously created for the supplied instance.
  protected open func DestroyVulkanSurface(instance nint, surface int64) { }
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
  /// Reads bounded plain text asynchronously, or returns nil when empty or unavailable.
  protected open func ReadClipboardTextAsync(cancellationToken CancellationToken) Task[string?] ->
    Task.FromResult[string?](nil)
  /// Publishes plain text asynchronously. Returns true on success.
  protected open func WriteClipboardTextAsync(value string, cancellationToken CancellationToken) Task[bool] ->
    Task.FromResult(false)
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

  /// Queries available native clipboard content types asynchronously.
  protected open func GetClipboardFormatsAsync(cancellationToken CancellationToken) Task[IReadOnlyList[string]] ->
    Task.FromResult[IReadOnlyList[string]](Array.Empty[string]())

  /// Reads native clipboard data matching one of the requested content types asynchronously.
  protected open func ReadClipboardAsync(contentTypes IReadOnlyList[string],
    cancellationToken CancellationToken) Task[TransferData?] ->
    Task.FromResult[TransferData?](nil)

  /// Publishes rich clipboard data for the specified intent asynchronously.
  protected open func WriteClipboardAsync(data TransferData, intent ClipboardIntent,
    cancellationToken CancellationToken) Task[bool] ->
    Task.FromResult(false)

  internal prop LogicalWidth int32{ get -> logicalWidth }
  internal prop LogicalHeight int32{ get -> logicalHeight }
  internal prop FramebufferWidth int32{ get -> framebufferWidth }
  internal prop FramebufferHeight int32{ get -> framebufferHeight }
  internal func Bind(window Window) EmbeddedWindowBridge {
    if disposed { throw ObjectDisposedException("EmbeddedWindowHost") }
    if Bridge != nil { throw InvalidOperationException("Host already has an attached window") }
    let bridge = EmbeddedWindowBridge(this, window)
    Bridge = bridge
    if hasPendingAccessibilityAdapter {
      window.AccessibilityAdapter = pendingAccessibilityAdapter
      pendingAccessibilityAdapter = nil
      hasPendingAccessibilityAdapter = false
    }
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
      surface = unchecked(uint64(created))
      return true
    }
    surface = 0uL
    return false
  }
  internal func DestroySurface(instance nint, surface uint64) { DestroyVulkanSurface(instance, unchecked(int64(surface))) }
  internal func NativeHandle() nint -> GetNativeHandle()
  internal func UsesRequestedFramebufferExtent() bool -> PreferRequestedFramebufferExtent()
  internal func AllowsInheritedCompositeAlpha() bool -> AllowInheritedCompositeAlpha()
  internal func BeginTextInput() bool -> StartTextInput()
  internal func EndTextInput() { StopTextInput() }
  internal func SetTextArea(x int32, y int32, width int32, height int32, cursor int32) bool ->
  SetImeArea(x, y, width, height, cursor)
  internal open func ClipboardText() ClipboardTextResult {
    try {
      let pending = ReadClipboardTextAsync(CancellationToken.None)
      if pending.IsFaulted {
        return ClipboardTextResult(ClipboardReadStatus.Failed, error: pending.Exception?.GetBaseException().Message ?? "")
      }
      if !pending.IsCompletedSuccessfully {
        return ClipboardTextResult(ClipboardReadStatus.Unsupported)
      }
      guard let text = pending.Result else {
        return ClipboardTextResult(ClipboardReadStatus.Empty)
      }
      if text.Length == 0 {
        return ClipboardTextResult(ClipboardReadStatus.Empty)
      }
      if !ClipboardTransfer.TextFits(text) {
        return ClipboardTextResult(ClipboardReadStatus.TooLarge, error: "Clipboard text exceeds 16 MiB")
      }
      return ClipboardTextResult(ClipboardReadStatus.Success, text)
    } catch (error Exception) {
      return ClipboardTextResult(ClipboardReadStatus.Failed, error: error.Message)
    }
  }
  internal open func CopyText(value string) ClipboardWriteResult {
    try {
      let pending = WriteClipboardTextAsync(value, CancellationToken.None)
      if pending.IsFaulted {
        return ClipboardWriteResult(DataTransferStatus.Failed, error: pending.Exception?.GetBaseException().Message ?? "")
      }
      if !pending.IsCompletedSuccessfully {
        return ClipboardWriteResult(DataTransferStatus.Unsupported)
      }
      return ClipboardWriteResult(if pending.Result { DataTransferStatus.Success } else { DataTransferStatus.Failed })
    } catch (error Exception) {
      return ClipboardWriteResult(DataTransferStatus.Failed, error.Message)
    }
  }
  internal prop HostCanPickFiles bool { get -> CanPickFiles }
  internal func HostShowFileDialogAsync(kind FileDialogKind, options FileDialogOptions,
    cancellationToken CancellationToken) Task[IReadOnlyList[PickedFile]] ->
    ShowFileDialogAsync(kind, options, cancellationToken)
  internal async func HostReadClipboardTextAsync(cancellationToken CancellationToken) Task[string?] {
    try {
      let text = await ReadClipboardTextAsync(cancellationToken).ConfigureAwait(false)
      guard let value = text else { return nil }
      if value.Length == 0 || !ClipboardTransfer.TextFits(value) { return nil }
      return value
    } catch (cancelled OperationCanceledException) {
      System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(cancelled).Throw()
      return nil
    } catch (_ Exception) {
      return nil
    }
  }
  internal async func HostWriteClipboardTextAsync(value string, cancellationToken CancellationToken) Task[bool] {
    if !ClipboardTransfer.TextFits(value) { return false }
    try {
      return await WriteClipboardTextAsync(value, cancellationToken).ConfigureAwait(false)
    } catch (cancelled OperationCanceledException) {
      System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(cancelled).Throw()
      return false
    } catch (_ Exception) {
      return false
    }
  }
  internal async func HostGetClipboardFormatsAsync(cancellationToken CancellationToken) Task[IReadOnlyList[string]] {
    try {
      return await GetClipboardFormatsAsync(cancellationToken).ConfigureAwait(false)
    } catch (cancelled OperationCanceledException) {
      System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(cancelled).Throw()
      return Array.Empty[string]()
    } catch (_ Exception) {
      return Array.Empty[string]()
    }
  }
  internal async func HostReadClipboardAsync(contentTypes IReadOnlyList[string], cancellationToken CancellationToken) Task[TransferData?] {
    try {
      return await ReadClipboardAsync(contentTypes, cancellationToken).ConfigureAwait(false)
    } catch (cancelled OperationCanceledException) {
      System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(cancelled).Throw()
      return nil
    } catch (_ Exception) {
      return nil
    }
  }
  internal async func HostWriteClipboardAsync(data TransferData, intent ClipboardIntent, cancellationToken CancellationToken) Task[bool] {
    try {
      return await WriteClipboardAsync(data, intent, cancellationToken).ConfigureAwait(false)
    } catch (cancelled OperationCanceledException) {
      System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(cancelled).Throw()
      return false
    } catch (_ Exception) {
      return false
    }
  }
  internal func ChangeCursor(value Cursor) { SetCursor(value) }
  internal open func ChangeTitle(value string) { }

  shared {
    private func NormalizeInsets(value Edges) Edges {
      let top = if value.HasTop { value.Top } else { Length.Px(0) }
      let right = if value.HasRight { value.Right } else { Length.Px(0) }
      let bottom = if value.HasBottom { value.Bottom } else { Length.Px(0) }
      let left = if value.HasLeft { value.Left } else { Length.Px(0) }
      if (top.Unit == LengthUnit.Px && top.Value < 0.0F)
        || (right.Unit == LengthUnit.Px && right.Value < 0.0F)
        || (bottom.Unit == LengthUnit.Px && bottom.Value < 0.0F)
        || (left.Unit == LengthUnit.Px && left.Value < 0.0F) {
        throw ArgumentOutOfRangeException("value", "Window insets cannot be negative")
      }
      return Edges(top, right, bottom, left)
    }
  }
}
