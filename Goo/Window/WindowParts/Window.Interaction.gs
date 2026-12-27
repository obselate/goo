package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Threading
import System.Threading.Tasks

internal enum NativeModalStatus { Accepted; Busy; OwnerClosed }

internal sealed class NativeModalLease(win Window, window nint) : IDisposable {
  private var owner Window? = win
  private var completion Action?
  internal let SDLWindow nint = window
  internal var Closing Action?
  internal prop IsOwnerClosing bool { get -> owner?.NativeOwnerClosing ?? true }
  internal prop HasCompletion bool { get -> completion != nil }

  internal func PostCompletion(action Action) {
    guard let cur = owner else { return }
    cur.RequireNativeServiceThread()
    completion = action
    cur.wakeHost()
  }

  internal func DrainCompletion() {
    let action = completion
    completion = nil
    action?.Invoke()
  }

  public func Dispose() {
    guard let cur = owner else { return }
    cur.RequireNativeServiceThread()
    owner = nil
    Closing = nil
    completion = nil
    cur.EndNativeModal(this)
  }
}

internal sealed class WindowDependency[T any](readersChanged Action[bool]? = nil) {
  private var current T
  private let dependency StateDependency = StateDependency{ OnReadersChanged: readersChanged }

  internal func Read(reader object, value T) {
    if !dependency.HasReaders { current = value }
    dependency.Read(reader)
  }

  internal func Sync(value T) {
    if EqualityComparer[T].Default.Equals(current, value) { return }
    current = value
    using let _ = WinSubOriginScope(LayoutCause.Environment)
    dependency.Changed()
  }
}

private struct WinSubTracked {
  internal var Open WindowDependency[bool]?
  internal var Visible WindowDependency[bool]?
  internal var CanNavigateBack WindowDependency[bool]?
  internal var CanNavigateForward WindowDependency[bool]?
  internal var Theme WindowDependency[Theme?]?
  internal var Backdrop WindowDependency[bool]?
  internal var Device WindowDependency[RenderingDeviceInfo]?
  internal var Shaders WindowDependency[bool]?
  internal var State WindowDependency[WindowState]?
  internal var Focus WindowDependency[bool]?
  internal var X WindowDependency[int32]?
  internal var Y WindowDependency[int32]?
  internal var Size WindowDependency[LayoutSize]?
  internal var Metrics WindowDependency[WindowMetrics]?
  internal var Scale WindowDependency[float64]?
  internal var PixelScale WindowDependency[float64]?
  internal var Preferences WindowDependency[PlatformPreferences]?
  internal var SafeAreaInsets WindowDependency[Edges]?
  internal var KeyboardInsets WindowDependency[Edges]?
  internal var TitlebarControlsRect WindowDependency[ElementRect?]?
}

/// Hosts a Goo tree on one process-wide UI thread.
/// After Open or Attach, only RequestClose is safe from another thread. Use Application.Post or Application.InvokeAsync to marshal work to the UI thread.
/// Each instance has one lifetime. Create a new Window after closing.
/// A Cell or retained builder that reads a property in Build rebuilds when that property changes.
/// Event handlers and timers rebuild the Cell that adds them, except MetricsChanged and FramePresented handlers.
public partial class Window {
  private var elementRequests List[ElementHandle]?
  private var flushingElementRequests bool
  private var popup PopupWindow?
  private var popupAnchor ElementRect
  private var popupPlacement PortalPlacement
  private var pendingPopupFocus WeakReference?
  internal var EmbeddedPopupFactory Func[Window, PopupKind, Action[PopupDismissReason], EmbeddedPopupSurface]?
  internal var PopupAvailableSize Func[LayoutSize]?
  private var nativeModal NativeModalLease?
  private var nativeModalFocus WeakReference?
  private var nativeModalClosePending bool
  internal var NativeWindowClosing Action?
  internal var NativeMessageBox Func[Window, MessageBoxOptions, Action[MessageBoxResult], IDisposable?]?
  internal var NativeContextMenu Func[Window, Point, NativeMenuSnapshot, Task[NativeMenuResult]]?
  private var contextValues Dictionary[object, ContextFrame]?
  private var tracked WinSubTracked
  /// Counts finished metric flushes, to tell a first layout from a later one.
  internal var MetricFlushes int64
  internal var trackedModifiers WindowDependency[KeyModifiers]?
  internal var trackedEditsText WindowDependency[bool]?
  internal var trackedEditor WindowDependency[FocusedEditorSnapshot?]?
  internal var trackedSelection WindowDependency[TextSelection?]?
  internal var trackedSelectedText WindowDependency[string]?
  internal var SemanticAttachments AccessibilityAttachmentRegistry?
  private var platformInput PlatformInput?
  private var windowInput WindowInput?
  private var modifiers KeyModifiers
  private var wheelScrollScale float64 = 1.0
  private var dragStartDistance float64 = 8.0
  private var smoothScrolling bool = true

  private func prepElement(op string) {
    requireUiThread(op)
    FlushDeferredVirtualization()
  }

  internal func QueueElementRequest(handle ElementHandle) {
    let list = elementRequests ??= List[ElementHandle]()
    if !list.Contains(handle) { list.Add(handle) }
    markDirtyAndRender()
  }

  internal func FlushElementRequests() {
    guard let requests = elementRequests && !flushingElementRequests else { return }
    flushingElementRequests = true
    try {
      var i = 0
      while i < requests.Count {
        if requests[i].FlushRequests(this) { i++ } else { requests.RemoveAt(i) }
      }
      if requests.Count > 0 { markDirtyAndRender() }
    } finally { flushingElementRequests = false }
  }

  internal func SelectElementText(n Node, start int32, end int32) bool {
    prepElement("ElementHandle.SelectText")
    return !IsInputBlocked && !n.Retired
      && (n.Kind == NodeKind.Entry || n.Kind == NodeKind.Editor || n.Kind == NodeKind.Text)
      && input.FocusElement(resolver, n) && finishFocusMutation(input.SetEditorSelection(node, start, end))
  }

  internal func SyncControlledEntry(n Node, value string) bool -> input.SyncControlledEntry(n, value)
  internal func ExecuteEditor(n Node, command TextCommand) bool -> input.Text.ExecuteEditor(resolver, n, command)
  internal func RequireElementHandleThread(operation string) -> requireUiThread(operation)

  internal func CurrentWindowMetrics() WindowMetrics {
    if let reported = MetricSubscriptions.ReportedWindowMetrics(this) {
      return WindowMetrics{ ...reported, UiScale: EffectiveUiScale }
    }
    let (fbw, fbh) = (host?.FramebufferWidth ?? framebufferWidth, host?.FramebufferHeight ?? framebufferHeight)
    let lw = fbw <= 0 || fbh <= 0 ? NativeLogicalWidth : (host?.LogicalWidth ?? width)
    let lh = fbw <= 0 || fbh <= 0 ? NativeLogicalHeight : (host?.LogicalHeight ?? height)
    return WindowMetrics{ ...DisplayScale.ResolveWindowMetrics(lw, lh, fbw, fbh,
      host?.DisplayScale ?? 0.0F, host?.PixelDensity ?? 0.0F), UiScale: EffectiveUiScale }
  }

  private func finishFocusMutation(ok bool) bool {
    if ok {
      markDirtyAndRender()
      RefreshPlatformInput()
    }
    return ok
  }

  internal func FocusElement(n Node) bool {
    prepElement("ElementHandle.Focus")
    return !IsInputBlocked && finishFocusMutation(input.FocusElement(resolver, n))
  }

  internal func SetElementFocusTarget(n Node, target ElementHandle?) bool {
    prepElement("ElementHandle.SetFocusTarget")
    if n.Retired { return false }
    if InputCallbacks.SetFocusTarget(n, target) && input.RefreshFocusProjection(resolver) {
      resolver.Flush()
      markDirtyAndRender()
    }
    return true
  }

  private func markIf(ok bool) bool {
    if ok { markDirtyAndRender() }
    return ok
  }

  internal func CancelElementGestures(n Node) bool ->
    ui("ElementHandle.CancelGestures", markIf(input.CancelGestures(node, resolver, n)))

  internal func ActivateElement(n Node) bool {
    prepElement("ElementHandle.Activate")
    return !IsInputBlocked && markIf(hitActivate(node, n))
  }

  internal func BeginFocusScope(n Node, options FocusScopeOptions) FocusScope {
    prepElement("ElementHandle.BeginFocusScope")
    return input.BeginFocusScope(this,
      node ?? throw InvalidOperationException("The window has no mounted tree"), n, options)
  }

  internal func FocusScopeChanged() {
    pendingReconcileEffects |= EfInput | EfA11y
    markDirtyAndRender()
  }

  internal func BlurElement(n Node) bool {
    prepElement("ElementHandle.Blur")
    return finishFocusMutation(input.BlurElement(resolver, n))
  }

  internal func SetTextInputArea(n Node, area ElementRect) bool {
    prepElement("ElementHandle.SetTextInputArea")
    if !isOpen || n.Retired || input.FocusedNode() != n
      || n.Kind == NodeKind.Entry || n.Kind == NodeKind.Editor
      || !TextInputCallbacks.HasNodeCallbacks(n) { return false }
    guard let native = host else { return false }
    let (l, t) = (Math.Floor(area.X * NativeScale), Math.Floor(area.Y * NativeScale))
    let (r, b) = (Math.Ceiling((area.X + area.Width) * NativeScale),
      Math.Ceiling((area.Y + area.Height) * NativeScale))
    return native.SetImeArea(int32(l), int32(t), r > l ? int32(r - l) : 1, b > t ? int32(b - t) : 1, 0)
  }

  private func canScrollNode(op string, n Node) bool {
    requireUiThread(op)
    return !n.Retired
      && (n.Kind == NodeKind.Editor || n.OverflowX == Overflow.Scroll || n.OverflowY == Overflow.Scroll)
  }

  internal func ScrollElementTo(n Node, x float64, y float64) bool {
    if !canScrollNode("ElementHandle.ScrollTo", n) { return false }
    Virtualization.State(n)?.CancelScroll()
    if ScrollState.To(n, float32(x), float32(y)) { markDirtyAndRender() } else { accessibility?.MarkDirty() }
    return true
  }

  internal func ScrollElementBy(n Node, dx float64, dy float64) bool {
    if !canScrollNode("ElementHandle.ScrollBy", n) { return false }
    let lim = float64(Single.MaxValue)
    let d = ScrollState.By(n, float32(Math.Clamp(dx, -lim, lim)), float32(Math.Clamp(dy, -lim, lim)))
    if d.X != 0.0 || d.Y != 0.0 { markDirtyAndRender() } else { accessibility?.MarkDirty() }
    return true
  }

  internal func JumpElementTo(n Node, x float64, y float64) bool {
    if !canScrollNode("ElementHandle.JumpTo", n) { return false }
    Virtualization.State(n)?.CancelScroll()
    ScrollState.To(n, float32(x), float32(y), true)
    pendingReconcileEffects |= EfPaint | EfScroll | EfA11y
    markDirtyAndRender()
    return true
  }

  internal func ScrollElementIntoView(n Node) bool {
    prepElement("ElementHandle.ScrollIntoView")
    if n.Retired { return false }
    Virtualization.State(n)?.CancelScroll()
    let _ = ScrollState.IntoView(n)
    markDirtyAndRender()
    return true
  }

  internal prop HasDismissibleOverlay bool {
    get -> HasChildPopup || Portals.HasDismissible(node)
  }

  internal prop HasModalFocusScope bool {
    get -> if let root = node { FocusScopes.ModalRoot(root) != nil } else { false }
  }

  /// Registers a Back and Forward navigation handler on this window's LIFO navigation stack.
  /// Dispose the returned handle to unregister. Overlays always take precedence over registered Back handlers.
  /// @param handler The navigation callbacks and availability predicates to register.
  /// @returns A handle that removes this registration when disposed.
  public func RegisterNavigation(handler NavigationHandler) IDisposable {
    ArgumentNullException.ThrowIfNull(handler, "handler")
    requireUiThread("Window.RegisterNavigation")
    let stack = navigationStack ??= WindowNavigationStack(this)
    return stack.Add(handler)
  }

  /// Reports whether Back navigation can currently dismiss an overlay or invoke a registered handler.
  public prop CanNavigateBack bool {
    get -> ui("Window.CanNavigateBack", track(&tracked.CanNavigateBack,
      HasDismissibleOverlay || navigationStack?.HasBackHandler == true))
  }

  /// Reports whether Forward navigation can currently invoke a registered handler without a blocking modal scope.
  public prop CanNavigateForward bool {
    get -> ui("Window.CanNavigateForward", track(&tracked.CanNavigateForward,
      !HasModalFocusScope && navigationStack?.HasForwardHandler == true))
  }

  /// Attempts Back navigation by dismissing the topmost overlay first, then invoking the top eligible Back handler.
  /// @returns True when an overlay was dismissed or a Back handler ran.
  public func TryNavigateBack() bool {
    requireUiThread("Window.TryNavigateBack")
    if TryDismissTopOverlay() {
      navigationStack?.NotifyBackCancelled()
      NotifyNavigationStateChanged()
      return true
    }
    if navigationStack?.TryInvokeBack() == true {
      markDirtyAndRender()
      return true
    }
    return false
  }

  /// Attempts Forward navigation by invoking the top eligible Forward handler when no modal focus scope is active.
  /// @returns True when a Forward handler ran.
  public func TryNavigateForward() bool {
    requireUiThread("Window.TryNavigateForward")
    if HasModalFocusScope { return false }
    if navigationStack?.TryInvokeForward() == true {
      markDirtyAndRender()
      return true
    }
    return false
  }

  internal func NotifyNavigationStateChanged() {
    syncNavigation()
    NavigationStateChanged?.Invoke()
  }

  internal func NotifyBackProgress(progress BackGestureProgress) {
    requireUiThread("Window.NotifyBackProgress")
    if HasDismissibleOverlay {
      navigationStack?.NotifyBackCancelled()
      return
    }
    navigationStack?.NotifyBackProgress(progress)
    markDirtyAndRender()
  }

  internal func NotifyBackCancelled() {
    requireUiThread("Window.NotifyBackCancelled")
    navigationStack?.NotifyBackCancelled()
    markDirtyAndRender()
  }

  internal func TryDismissTopOverlay() bool {
    if HasChildPopup {
      DismissChildPopups(PopupDismissReason.Escape)
      markDirtyAndRender()
      return true
    }
    if Portals.Dismiss(node, PopupDismissReason.Escape) {
      markDirtyAndRender()
      return true
    }
    return false
  }

  internal func TrySelectionHandleAreas(out startArea ElementRect, out endArea ElementRect) bool ->
    input.TrySelectionHandleAreas(out startArea, out endArea)

  internal func TryFocusedCaretColor(out color Color) bool ->
    input.TryFocusedCaretColor(out color)

  internal func HitTestFocusedTextOffset(windowX float32, windowY float32) int32 ->
    input.HitTestFocusedTextOffset(windowX, windowY)

  internal func SelectFocusedWordAt(windowX float32, windowY float32) bool ->
    finishFocusMutation(input.SelectFocusedWordAt(node, windowX, windowY))

  internal func RevealFocusedEditorAboveKeyboard(bottomInsetLogical float32) float32 {
    if bottomInsetLogical <= 0.0F { return 0.0F }
    guard let focused = input.FocusedNode() && !focused.Retired else { return 0.0F }
    if focused.Kind != NodeKind.Entry && focused.Kind != NodeKind.Editor { return 0.0F }
    let winH = float32(CurrentSize.Height)
    if winH <= 0.0F { return 0.0F }
    let maxVisibleY = MathF.Max(0.0F, winH - bottomInsetLogical - 12.0F)
    let bounds = TransformGeometry.BoundsToWindow(focused)
    let bottom = bounds.Y + bounds.H
    if bottom <= maxVisibleY { return 0.0F }
    if ScrollState.IntoView(focused, maxVisibleY) {
      markDirtyAndRender()
    }
    let after = TransformGeometry.BoundsToWindow(focused)
    return MathF.Max(0.0F, (after.Y + after.H) - maxVisibleY)
  }

  internal func EffectiveBackgroundColor() Color {
    var cur = node
    var depth = 0
    while let n = cur && depth < 8 {
      if n.BackgroundColor.A >= uint8(128) { return n.BackgroundColor }
      if n.Children.Count == 1 {
        cur = n.Children[0]
        depth++
      } else {
        break
      }
    }
    return Background
  }

  internal func HasScrollableAt(x float32, y float32) bool {
    guard let root = node else { return false }
    var cur = hitTopmost(root, x, y)
    while let n = cur {
      if n.OverflowX == Overflow.Scroll || n.OverflowY == Overflow.Scroll || n.Kind == NodeKind.Editor {
        return true
      }
      cur = n.IsPortal ? nil : n.Parent
    }
    return false
  }

  private func markDirtyAndRender() {
    accessibility?.MarkDirty()
    requestRender()
  }

  internal prop PopupMaximum LayoutSize {
    get {
      if let avail = PopupAvailableSize { return avail() }
      let d = host?.GetCurrentDisplay()
      let area = d?.UsableBounds ?? d?.Bounds
      return LayoutSize((area?.Width ?? float64(host?.LogicalWidth ?? width)) / NativeScale,
        (area?.Height ?? float64(host?.LogicalHeight ?? height)) / NativeScale)
    }
  }

  internal prop NativePopupPlacement PortalPlacement { get -> popupPlacement }
  internal prop PopupOwnerOpen bool { get -> isOpen && !NativeOwnerClosing }
  internal prop PopupFocusedNode Node? { get -> input.FocusedNode() }
  internal func CanOpenPopup() bool -> PopupOwnerOpen && Showing && !IsInputBlocked && !HasChildPopup
    && (EmbeddedPopupFactory != nil || (embeddedHost == nil && host is SdlHost))

  internal prop HasChildPopup bool {
    get {
      guard let children = family?.Children else { return false }
      for c in children { if c.popup != nil && c.isOpen { return true } }
      return false
    }
  }

  internal func ConfigurePopup(value PopupWindow) -> popup = value

  internal func SetPopupPlacement(anchor ElementRect, size LayoutSize, placement PortalPlacement) {
    popupAnchor = anchor
    popupPlacement = resolvePopupPlacement(placement)
    width = scaledPopupSize(size.Width)
    height = scaledPopupSize(size.Height)
    x = 0
    y = 0
    positionSet = true
  }

  private func createNativeHost() SdlHost {
    if OperatingSystem.IsBrowser() {
      throw PlatformNotSupportedException("Native desktop popups are not supported in browser-wasm.")
    }
    return SdlHost(Title, width, height, x, y, positionSet, State, decorated, resizable,
      backdrop != WindowBackdrop.Opaque, VSync, (px int32, py int32) -> {
        if !OperatingSystem.IsMacOS() { hostState.NativePointer = Point{ X: float64(px), Y: float64(py) } }
        return hitTest(px, py)
      }, popup != nil ? Owner?.sdl : nil, popup?.Kind ?? PopupKind.Menu, popup?.NativeTimestamp ?? 0uL,
      popupAnchor, popupPlacement, float32(NativeScale),
      scaledSize(minSize.Width), scaledSize(minSize.Height), ownsVulkanPresentation: true)
  }

  internal func ShowNativePopup() {
    (sdl ?? throw InvalidOperationException("A desktop popup host is required")).ShowPopup()
    observeVisibility()
  }

  internal func UpdateNativePopup(anchor ElementRect, size LayoutSize,
    placement PortalPlacement, surface EmbeddedPopupSurface? = nil) WindowOperationResult {
    popupAnchor = anchor
    popupPlacement = resolvePopupPlacement(placement)
    let (w, h) = (scaledPopupSize(size.Width), scaledPopupSize(size.Height))
    if let embedded = surface {
      width = w
      height = h
      return embedded.UpdatePlacement(anchor, w, h, popupPlacement)
    }
    return sdl?.UpdatePopup(anchor, w, h, popupPlacement, float32(NativeScale))
      ?? WindowOperationResult.Closed
  }

  private func resolvePopupPlacement(p PortalPlacement) PortalPlacement ->
    Owner?.node?.Direction != Direction.RightToLeft ? p : switch p {
      case PortalPlacement.BottomStart: PortalPlacement.BottomEnd
      case PortalPlacement.BottomEnd: PortalPlacement.BottomStart
      case PortalPlacement.TopStart: PortalPlacement.TopEnd
      case PortalPlacement.TopEnd: PortalPlacement.TopStart
      case _: p
    }

  internal func SuspendPopupInput(kind PopupKind) {
    if kind == PopupKind.Tooltip { return }
    input.FocusLost(node, resolver)
    RefreshPlatformInput()
    markDirtyAndRender()
  }

  internal func RestorePopupInput(previous Node?) {
    if !PopupOwnerOpen || !Showing || IsInputBlocked { return }
    if embeddedHost != nil {
      if !isFocused {
        pendingPopupFocus = previous != nil ? WeakReference(previous) : nil
        return
      }
    } else if sdl?.HasPopupKeyboardFocus != true { return }
    handleFocusChanged(true)
    if let focused = previous && !focused.Retired { FocusElement(focused) }
    RefreshPlatformInput()
    requestRender()
  }

  private func dismissPopups(reason PopupDismissReason, menusOnly bool) {
    guard let children = family?.Children else { return }
    for c in children.ToArray() {
      if !menusOnly || c.popup?.Kind == PopupKind.Menu { c.popup?.Dismiss(reason) }
    }
  }

  internal func DismissChildPopups(reason PopupDismissReason) -> dismissPopups(reason, false)
  private func DismissChildMenus(reason PopupDismissReason) -> dismissPopups(reason, true)

  private func popupChainFocused() bool {
    if isFocused || sdl?.HasPopupKeyboardFocus == true { return true }
    guard let children = family?.Children else { return false }
    for c in children { if c.popup != nil && c.isOpen && c.popupChainFocused() { return true } }
    return false
  }

  private func checkPopupDismissal() {
    if !PopupOwnerOpen { DismissChildPopups(PopupDismissReason.OwnerClosed) }
    else if !Showing { DismissChildPopups(PopupDismissReason.OwnerHidden) }
    else if IsInputBlocked { DismissChildPopups(PopupDismissReason.OutsideInteraction) }
    else if embeddedHost == nil && popup == nil && !SdlRuntime.InLiveWatch && !popupChainFocused() {
      DismissChildMenus(PopupDismissReason.FocusLost)
    }
  }

  internal prop NativeOwnerClosing bool {
    get -> nativeModalClosePending || !isOpen || hostClosing || family?.Closing == true || closeState != 0
  }
  internal func RequireNativeServiceThread() -> requireUiThread("Native window service")

  internal func BorrowNativeWindow() nint {
    RequireNativeServiceThread()
    WinSubCheck(isOpen, "A native service requires an open owner")
    return sdl?.WindowHandle ?? 0
  }

  internal func BeginNativeModal(out status NativeModalStatus) NativeModalLease? {
    status = NativeModalStatus.OwnerClosed
    RequireNativeServiceThread()
    WinSubCheck(isOpen, "A native service requires an open owner")
    if NativeOwnerClosing { return nil }
    var root = this
    while let p = root.Owner { root = p }
    if IsInputBlocked || root.hasNativeModalInTree() || HasChildPopup {
      if HasChildPopup { DismissChildPopups(PopupDismissReason.OutsideInteraction) }
      status = NativeModalStatus.Busy
      return nil
    }
    let lease = NativeModalLease(this, BorrowNativeWindow())
    nativeModal = lease
    try {
      if let focused = input.FocusedNode() { nativeModalFocus = WeakReference(focused) }
      input.Reset(node, resolver)
      input.FocusLost(node, resolver)
      RefreshPlatformInput()
      markDirtyAndRender()
      status = NativeModalStatus.Accepted
      return lease
    } catch (_ Exception) {
      nativeModal = nil
      nativeModalFocus = nil
      rethrow
    }
  }

  internal func EndNativeModal(lease NativeModalLease) {
    if !Object.ReferenceEquals(nativeModal, lease) { return }
    nativeModal = nil
    let prev = nativeModalFocus
    nativeModalFocus = nil
    host?.PollEvents()
    input.Reset(node, resolver)
    if isFocused { input.FocusGained() }
    if nativeModalClosePending || hostClosing || drainCloseRequest() {
      nativeModalClosePending = false
      Close()
      return
    }
    RefreshPlatformInput()
    accessibility?.MarkDirty()
    if isOpen && Showing && isFocused && !IsInputBlocked {
      if let focused = prev?.Target as Node? && !focused.Retired { FocusElement(focused) }
      requestRender()
    }
  }

  private func hasNativeModalInTree() bool {
    if nativeModal != nil { return true }
    if let children = family?.Children {
      for c in children { if c.hasNativeModalInTree() { return true } }
    }
    return false
  }

  private func closeNativeModal() bool {
    if let lease = nativeModal {
      if !nativeModalClosePending {
        nativeModalClosePending = true
        lease.Closing?.Invoke()
      }
      if family?.Dialog != nil { closeFileDialog() }
      host?.PollEvents()
      lease.DrainCompletion()
      return false
    }
    let closing = NativeWindowClosing
    NativeWindowClosing = nil
    closing?.Invoke()
    return true
  }

  internal func TrackWindowValue[T any](ref dep WindowDependency[T]?, value T) T {
    requireUiThread("Reading a Window property")
    if let reader = StateDependency.Reader() { (dep ??= WindowDependency[T]()).Read(reader, value) }
    return value
  }

  private func syncNavigation() {
    tracked.CanNavigateBack?.Sync(CanNavigateBack)
    tracked.CanNavigateForward?.Sync(CanNavigateForward)
  }

  private func SyncWindowValues() {
    syncNavigation()
    tracked.Visible?.Sync(IsVisible)
    tracked.Backdrop?.Sync(BackdropAvailable)
    tracked.Device?.Sync(RenderingDevice)
    tracked.Shaders?.Sync(SupportsShaders)
    tracked.State?.Sync(state)
    tracked.Focus?.Sync(isFocused)
    tracked.Size?.Sync(CurrentSize)
    tracked.Metrics?.Sync(CurrentWindowMetrics())
    tracked.Scale?.Sync(EffectiveUiScale)
    tracked.PixelScale?.Sync(float64(dpi.X) * NativeScale)
    tracked.Preferences?.Sync(preferences)
    tracked.SafeAreaInsets?.Sync(currentSafeAreaInsets())
    tracked.KeyboardInsets?.Sync(currentKeyboardInsets())
    tracked.TitlebarControlsRect?.Sync(sdl?.TitlebarControlsRect)
    trackedModifiers?.Sync(modifiers)
    SyncWindowFocus()
  }

  private func SyncWindowFocus() ->
    SyncWindowFocus(trackedEditor != nil ? input.EditorSnapshot() : nil,
      trackedSelection != nil ? input.EditorSelection() : nil)

  internal func SyncWindowFocus(editor FocusedEditorSnapshot?, selection TextSelection?) {
    trackedEditsText?.Sync(WindowInput.TargetEditsText(input.FocusedNode()))
    trackedEditor?.Sync(editor)
    trackedSelection?.Sync(selection)
    if let selected = trackedSelectedText { selected.Sync(input.SelectedText()) }
  }

  internal func RequireContextThread() -> requireUiThread("Context")
  internal func ContextValue(key object) ContextFrame? ->
    if let vals = contextValues && vals.TryGetValue(key, out var v) { v } else { nil }

  internal func EnsureContextSlot(key object, value ContextFrame) {
    value.Owner = this
    (contextValues ??= Dictionary[object, ContextFrame]()).Add(key, value)
  }

  internal func AddContextValue(key object, value ContextFrame) {
    EnsureContextSlot(key, value)
    InvalidateVirtualContexts(value, false)
  }

  internal func InvalidateVirtualContexts(frame ContextFrame, lineageChanged bool) {
    if Virtualization.ActiveCount == 0 { return }
    guard let root = node else { return }
    for c in layout.ScrollNodes(root) {
      if let s = Virtualization.State(c) && s.ContextAffected(frame, lineageChanged) { s.InvalidateContext() }
    }
  }

  internal func ContextVirtualInvalidated() -> enqueueRetainedInvalidation(EfLayout)

  private func ClearContextValues() {
    if let vals = contextValues {
      for e in vals { e.Value.Clear() }
      vals.Clear()
    }
    contextValues = nil
  }

  internal func CaptureDiagnosticsAccessibility(root Node?) AccessibilityManager {
    let mgr = accessibility ??= AccessibilityManager(this)
    mgr.CaptureForDiagnostics(root)
    return mgr
  }

  internal prop AccessibilityAdapter AccessibilityAdapter? {
    get -> ui("Window.AccessibilityAdapter", accessibility?.Adapter)
    set(v) {
      requireUiThread("Window.AccessibilityAdapter")
      if accessibility?.Adapter == v { return }
      if let next = v as NativeAccessibilityAdapter? {
        WinSubCheck(!isOpen, "Assign native accessibility before Window.Open")
        next.CheckOwner(this)
      }
      (accessibility?.Adapter as NativeAccessibilityAdapter?)?.Detach()
      (v as NativeAccessibilityAdapter?)?.SetOwner(this)
      (accessibility ??= AccessibilityManager(this)).SetAdapter(v)
      requestRender()
    }
  }

  internal prop LastAccessibilityError Exception? {
    get -> ui("Window.LastAccessibilityError", accessibility?.LastError)
  }

  internal func AccessibilityHitTest(x float64, y float64) AccessibilityId? {
    requireUiThread("Window.AccessibilityHitTest")
    WinSubRange(Double.IsFinite(x) && Math.Abs(x) <= float64(Single.MaxValue), "x")
    WinSubRange(Double.IsFinite(y) && Math.Abs(y) <= float64(Single.MaxValue), "y")
    if hostState.HidePending || IsInputBlocked || x < 0.0 || y < 0.0
      || x >= CurrentSize.Width || y >= CurrentSize.Height { return nil }
    guard let root = node, let mgr = accessibility else { return nil }
    mgr.EnsureBuilt(root)
    guard let hit = hitTopmost(root, float32(x), float32(y), mgr) else { return nil }
    return mgr.DiagnosticNodeFor(hit)?.Id
  }

  internal func PerformAccessibilityAction(id AccessibilityId,
    request AccessibilityActionRequest) bool {
    requireUiThread("Window.PerformAccessibilityAction")
    if hostState.HidePending || IsInputBlocked { return false }
    FlushDeferredVirtualization()
    guard let mgr = accessibility else { return false }
    mgr.EnsureBuilt(node)
    if let linkRes = mgr.TryPerformLinkAction(id, request.Action, resolver) { return markIf(linkRes) }
    if !mgr.Supports(id, request.Action) { return false }
    guard let target = mgr.NodeFor(id) else { return false }
    if request.Action != AccessibilityAction.ScrollIntoView && !canReceiveInput(target) { return false }
    return markIf(mgr.InvokeDeclared(target, request) || switch request.Action {
      case AccessibilityAction.Focus: FocusElement(target)
      case AccessibilityAction.Blur: BlurElement(target)
      case AccessibilityAction.ScrollIntoView: ScrollElementIntoView(target)
      case AccessibilityAction.Activate: hitActivate(node, target)
      case AccessibilityAction.SetValue: input.AccessibilitySetValue(node, resolver, target, request.Value)
      case AccessibilityAction.SetSelection: input.AccessibilitySetSelection(resolver, target,
        request.SelectionStart, request.SelectionLength, request.SelectionCaret)
      case AccessibilityAction.Scroll: ScrollElementTo(target, request.ScrollX, request.ScrollY)
      default: false
    })
  }

  /// Gets the owner-thread live pointer, modifier, keyboard, focus, and text-editing operations.
  public prop Input WindowInput { get -> ui("Window.Input", windowInput ??= WindowInput(this, input, resolver)) }
  internal prop CurrentModifiers KeyModifiers { get -> modifiers }
  internal func RequireUiThreadForInput(operation string) -> requireUiThread(operation)

  internal func SetInputModifiers(value KeyModifiers) {
    modifiers = value
    trackedModifiers?.Sync(value)
  }

  internal prop SmoothScrollingInternal bool {
    get -> smoothScrolling
    set(v) { if setUi("WindowInput.SmoothScrolling", ref smoothScrolling, v) { requestRender() } }
  }

  internal prop WheelScrollScaleInternal float64 {
    get -> wheelScrollScale
    set(v) {
      setFinite("WindowInput.WheelScrollScale", ref wheelScrollScale, v, 0.0, false, 10.0)
      input.SetWheelScrollScale(float32(v))
    }
  }

  internal prop DragStartDistanceInternal float64 {
    get -> dragStartDistance
    set(v) {
      setFinite("WindowInput.DragStartDistance", ref dragStartDistance, v, 0.0, false)
      input.SetDragStartDistance(float32(v))
    }
  }

  internal prop PlatformInputHost PlatformInput {
    get -> ui("PlatformInput.For", platformInput ??= PlatformInput(this, input, resolver))
  }

  internal func AddKeyPressed(v Action[Key, KeyModifiers]) ->
    wire("WindowInput.KeyPressed", ref notifications.KeyPressed, v, true)
  internal func RemoveKeyPressed(v Action[Key, KeyModifiers]) ->
    wire("WindowInput.KeyPressed", ref notifications.KeyPressed, v, false)
  internal func AddPreviewKeyPressed(v Func[Key, KeyModifiers, bool]) ->
    wire("WindowInput.PreviewKeyPressed", ref notifications.PreviewKeyPressed, v, true)
  internal func RemovePreviewKeyPressed(v Func[Key, KeyModifiers, bool]) ->
    wire("WindowInput.PreviewKeyPressed", ref notifications.PreviewKeyPressed, v, false)
  internal func NotifyKeyPressed(k Key, m KeyModifiers) ->
    notifications.KeyPressed.Raise((k, m), (h, key) -> h(key.Item1, key.Item2))
  internal func PreviewKeyPress(k Key, m KeyModifiers) bool ->
    notifications.PreviewKeyPressed.Any((k, m), (h, key) -> h(key.Item1, key.Item2))
  internal func NotifyInputActivity(kind WindowInputKind) -> notifications.InputActivity?.Invoke(kind)

  internal func RefreshPlatformInput() {
    if let existing = platformInput { existing.Refresh() }
    else if !input.IsDispatching && (trackedEditsText != nil || trackedSelection != nil
      || trackedSelectedText != nil || trackedEditor != nil) { SyncWindowFocus() }
  }

  internal func InvalidatePlatformInput() -> markDirtyAndRender()
  internal prop NativeTransferCapabilities NativeTransferCapabilities {
    get -> ui("Window.NativeTransferCapabilities",
      openSdl?.TransferCapabilities() ?? Goo.NativeTransferCapabilities.None)
  }

  internal func SyncNativeDropTargets() {
    guard let native = openSdl else { return }
    let caps = native.TransferCapabilities()
    if caps == Goo.NativeTransferCapabilities.None { return }
    var acceptFiles = false
    var formats List[string]? = nil
    var seen HashSet[string]? = nil
    if let root = node { collectNativeDropTargets(root, ref acceptFiles, ref formats, ref seen) }
    if !Object.ReferenceEquals(portalRoot, node) {
      collectNativeDropTargets(portalRoot, ref acceptFiles, ref formats, ref seen)
    }
    let hasData = (caps & Goo.NativeTransferCapabilities.DataDrop) != Goo.NativeTransferCapabilities.None
    let desired = (hasData ? formats?.ToArray() : nil) ?? Array.Empty[string]()
    if !acceptFiles && desired.Length == 0 {
      if let existing = family?.NativeDrop {
        let _ = existing.RequestConfiguration(false, Array.Empty[string]())
        if !existing.HasActiveOffer && !existing.PendingConfigDirty { family!!.NativeDrop = nil }
      }
      return
    }
    let state = GetNativeDropState()
    if !state.HasActiveOffer { state.Bind(native) }
    let _ = state.RequestConfiguration(acceptFiles, desired)
  }

  private func collectNativeDropTargets(cur Node, ref acceptFiles bool,
    ref formats List[string]?, ref seen HashSet[string]?) {
    if cur.Retired { return }
    if let target = DragDropMetadata.Target(cur) {
      if target.AcceptFiles { acceptFiles = true }
      for fmt in target.Formats {
        if fmt == "text/uri-list" { acceptFiles = true }
        let list = formats ??= List[string]()
        if list.Count < 128 && (seen ??= HashSet[string](StringComparer.Ordinal)).Add(fmt) { list.Add(fmt) }
      }
    }
    for child in cur.Children { collectNativeDropTargets(child, ref acceptFiles, ref formats, ref seen) }
  }

  internal func GetNativeDropState() NativeDropState {
    if let state = family?.NativeDrop { return state }
    let state = NativeDropState(() -> node, canReceiveNativeDrop, requestRender, () -> float32(EffectiveUiScale))
    (family ??= WindowFamily()).NativeDrop = state
    if let native = sdl { state.Bind(native) }
    return state
  }

  private func canReceiveNativeDrop() bool -> openHost != nil && Root != nil && !IsInputBlocked
    && family?.NativeDrop != nil && family?.Closing != true && closeState == 0
}
