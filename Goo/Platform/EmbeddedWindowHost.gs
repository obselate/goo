package Goo.Embedding

import Goo
import System
import System.Collections.Generic
import System.Runtime.ExceptionServices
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
  private var pendingA11y AccessibilityAdapter?
  private var hasPendingA11y bool

  /// Gets the most recent preference snapshot supplied by this host.
  public prop Preferences PlatformPreferences { get -> preferences }
  /// Gets the safe-area insets (system bars, cutouts) in host logical units.
  public prop SafeAreaInsets Edges { get -> safeAreaInsets }
  /// Gets the software-keyboard (IME) insets in host logical units.
  public prop KeyboardInsets Edges { get -> keyboardInsets }
  /// Gets the host input bridge for the attached window.
  public prop Input PlatformInput { get -> RequireWindow().PlatformInputHost }
  /// Gets the attached Goo window, or nil after disposal.
  public prop Window Window? { get -> Bridge?.Owner }
  /// Reports whether a presentation target is attached.
  public prop IsPresentationAttached bool { get -> Window?.EmbeddedPresentationAttached == true }
  /// Reports whether frame simulation and presentation are suspended.
  public prop IsSuspended bool { get -> suspended }

  /// Gets or sets the accessibility adapter for the attached window.
  /// May be assigned before or after Window.Attach.
  public prop AccessibilityAdapter AccessibilityAdapter? {
    get {
      RequireOwnerThread()
      return Window != nil ? Window!!.AccessibilityAdapter : pendingA11y
    }
    set(value) {
      RequireOwnerThread()
      if let window = Window { window.AccessibilityAdapter = value }
      else {
        pendingA11y = value
        hasPendingA11y = true
      }
    }
  }

  /// Gets the time until frame service is needed, or nil while idle.
  public prop NextFrameDelay TimeSpan? {
    get {
      RequireOwnerThread()
      let s = Window?.EmbeddedFrameDelay(suspended) ?? Double.PositiveInfinity
      return !Double.IsFinite(s) ? nil : s <= 0.0 ? TimeSpan.Zero : TimeSpan.FromSeconds(s)
    }
  }

  /// Updates safe-area insets on the owner thread, before or after attaching a window.
  public func UpdateSafeAreaInsets(value Edges) -> UpdateInsets(ref safeAreaInsets, value)
  /// Updates software-keyboard insets on the owner thread, before or after attaching a window.
  public func UpdateKeyboardInsets(value Edges) -> UpdateInsets(ref keyboardInsets, value)

  private func UpdateInsets(ref target Edges, value Edges) {
    RequireOwnerThread()
    let norm = NormalizeInsets(value)
    if target == norm { return }
    target = norm
    Window?.SyncEmbeddedInsets()
    RequestFrame()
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
  protected open func GetClipboardFormatsAsync(
    cancellationToken CancellationToken) Task[IReadOnlyList[string]] ->
    Task.FromResult[IReadOnlyList[string]](Array.Empty[string]())
  /// Reads native clipboard data matching one of the requested content types asynchronously.
  protected open func ReadClipboardAsync(contentTypes IReadOnlyList[string],
    cancellationToken CancellationToken) Task[TransferData?] -> Task.FromResult[TransferData?](nil)
  /// Publishes rich clipboard data for the specified intent asynchronously.
  protected open func WriteClipboardAsync(data TransferData, intent ClipboardIntent,
    cancellationToken CancellationToken) Task[bool] -> Task.FromResult(false)

  internal prop LogicalWidth int32 { get -> logicalWidth }
  internal prop LogicalHeight int32 { get -> logicalHeight }
  internal prop FramebufferWidth int32 { get -> framebufferWidth }
  internal prop FramebufferHeight int32 { get -> framebufferHeight }
  internal prop HostCanPickFiles bool { get -> CanPickFiles }

  internal func Bind(window Window) EmbeddedWindowBridge {
    ObjectDisposedException.ThrowIf(disposed, "EmbeddedWindowHost")
    if Bridge != nil { throw InvalidOperationException("Host already has an attached window") }
    let bridge = EmbeddedWindowBridge(this, window)
    Bridge = bridge
    if hasPendingA11y {
      window.AccessibilityAdapter = pendingA11y
      pendingA11y = nil
      hasPendingA11y = false
    }
    return bridge
  }

  internal func Unbind() { Bridge = nil }

  internal func RequireOwnerThread() {
    ObjectDisposedException.ThrowIf(disposed, "EmbeddedWindowHost")
    Window?.RequireEmbeddedThread()
  }

  private func RequireWindow() Window ->
    Window ?? throw InvalidOperationException("Attach a Window before using the host")

  internal func PollPendingQueueCompletion() bool {
    RequireOwnerThread()
    return Window?.PollEmbeddedQueueCompletion() == true
  }

  internal prop QueueWorkerTid int32 { get -> Window?.EmbeddedQueueWorkerTid ?? 0 }
  internal prop LastGpuFrameNanos int64 { get -> Window?.EmbeddedLastGpuFrameNanos ?? 0L }

  internal func Wake() -> RequestFrame()
  internal open func CreateRenderTarget(bridge EmbeddedWindowBridge) WindowRenderTarget ->
    VulkanWindowTarget(bridge)
  internal open func DrainCloseCallbacks(window Window) -> window.DrainCloseCallbacks()
  internal func LoadLoader() bool -> LoadVulkanLibrary()
  internal func LookupLoader() nint -> GetVulkanGetInstanceProcAddr()
  internal func UnloadLoader() -> UnloadVulkanLibrary()
  internal func InstanceExtensions() []string -> GetVulkanInstanceExtensions()

  internal func CreateSurface(instance nint, out surface uint64) bool {
    let created = CreateVulkanSurface(instance)
    surface = created != nil ? unchecked(uint64(created)) : 0uL
    return created != nil
  }

  internal func DestroySurface(instance nint, surface uint64) ->
    DestroyVulkanSurface(instance, unchecked(int64(surface)))
  internal func NativeHandle() nint -> GetNativeHandle()
  internal func UsesRequestedFramebufferExtent() bool -> PreferRequestedFramebufferExtent()
  internal func AllowsInheritedCompositeAlpha() bool -> AllowInheritedCompositeAlpha()
  internal func BeginTextInput() bool -> StartTextInput()
  internal func EndTextInput() -> StopTextInput()
  internal func SetTextArea(x int32, y int32, w int32, h int32, cursor int32) bool ->
    SetImeArea(x, y, w, h, cursor)
  internal func ChangeCursor(value Cursor) -> SetCursor(value)
  internal open func ChangeTitle(value string) { }

  internal open func ClipboardText() ClipboardTextResult {
    try {
      let p = ReadClipboardTextAsync(CancellationToken.None)
      if p.IsFaulted {
        return ClipboardTextResult(ClipboardReadStatus.Failed,
          error: p.Exception?.GetBaseException().Message ?? "")
      }
      if !p.IsCompletedSuccessfully { return ClipboardTextResult(ClipboardReadStatus.Unsupported) }
      guard let text = p.Result && text.Length != 0 else {
        return ClipboardTextResult(ClipboardReadStatus.Empty)
      }
      return ClipboardTransfer.TextFits(text)
        ? ClipboardTextResult(ClipboardReadStatus.Success, text)
        : ClipboardTextResult(ClipboardReadStatus.TooLarge, error: "Clipboard text exceeds 16 MiB")
    } catch (err Exception) { return ClipboardTextResult(ClipboardReadStatus.Failed, error: err.Message) }
  }

  internal open func CopyText(value string) ClipboardWriteResult {
    try {
      let p = WriteClipboardTextAsync(value, CancellationToken.None)
      return p.IsFaulted
        ? ClipboardWriteResult(DataTransferStatus.Failed, p.Exception?.GetBaseException().Message ?? "")
        : !p.IsCompletedSuccessfully ? ClipboardWriteResult(DataTransferStatus.Unsupported)
        : ClipboardWriteResult(p.Result ? DataTransferStatus.Success : DataTransferStatus.Failed)
    } catch (err Exception) { return ClipboardWriteResult(DataTransferStatus.Failed, err.Message) }
  }

  internal func HostShowFileDialogAsync(kind FileDialogKind, options FileDialogOptions,
    cancellationToken CancellationToken) Task[IReadOnlyList[PickedFile]] ->
    ShowFileDialogAsync(kind, options, cancellationToken)

  private async func SafeAsync[T](call Func[Task[T]], fallback T) Task[T] {
    try { return await call().ConfigureAwait(false) }
    catch (cancelled OperationCanceledException) {
      ExceptionDispatchInfo.Capture(cancelled).Throw()
      return fallback
    } catch (_ Exception) { return fallback }
  }

  internal async func HostReadClipboardTextAsync(ct CancellationToken) Task[string?] {
    let text = await SafeAsync(() -> ReadClipboardTextAsync(ct), nil).ConfigureAwait(false)
    return text != nil && text.Length > 0 && ClipboardTransfer.TextFits(text) ? text : nil
  }

  internal func HostWriteClipboardTextAsync(value string, ct CancellationToken) Task[bool] ->
    !ClipboardTransfer.TextFits(value) ? Task.FromResult(false)
    : SafeAsync(() -> WriteClipboardTextAsync(value, ct), false)
  internal func HostGetClipboardFormatsAsync(ct CancellationToken) Task[IReadOnlyList[string]] ->
    SafeAsync(() -> GetClipboardFormatsAsync(ct), Array.Empty[string]())
  internal func HostReadClipboardAsync(types IReadOnlyList[string],
    ct CancellationToken) Task[TransferData?] -> SafeAsync(() -> ReadClipboardAsync(types, ct), nil)
  internal func HostWriteClipboardAsync(data TransferData, intent ClipboardIntent,
    ct CancellationToken) Task[bool] -> SafeAsync(() -> WriteClipboardAsync(data, intent, ct), false)

  shared {
    private func NormSide(has bool, v Length) Length {
      let r = has ? v : Length.Px(0)
      if r.Unit == LengthUnit.Px && r.Value < 0.0F {
        throw ArgumentOutOfRangeException("value", "Window insets cannot be negative")
      }
      return r
    }
    private func NormalizeInsets(v Edges) Edges ->
      Edges(NormSide(v.HasTop, v.Top), NormSide(v.HasRight, v.Right),
        NormSide(v.HasBottom, v.Bottom), NormSide(v.HasLeft, v.Left))
  }
}
