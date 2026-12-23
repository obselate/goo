package Goo.Android

import Goo.Embedding
import Android.Content
import Android.Graphics
import Android.OS
import Android.Views
import Android.Views.InputMethods
import System.Runtime.CompilerServices
import System.Text
import AndroidKeyEvent = Android.Views.KeyEvent
import AndroidRect = Android.Graphics.Rect
import NativeAccessibilityEvent = Android.Views.Accessibility.AccessibilityEvent
import NativeEventTypes = Android.Views.Accessibility.EventTypes
import SystemMath = System.Math
import SystemObject = System.Object
import Android
import Android.Animation
import Android.Content.Res
import Android.Database
import Android.Provider
import Android.Text
import Android.Util
import Android.Views.Accessibility
import Android.Views.Autofill
import Android.Window
import Goo
import Java.Lang
import System
import System.Collections.Generic
import System.Diagnostics
import System.Threading

/// Presents a Goo window on an Android surface and forwards input and accessibility events.
class GooView : SurfaceView, ISurfaceHolderCallback {
    private let host AndroidVulkanHost
    internal prop HostActivity GooActivity? { get -> Context as GooActivity? }
    internal prop Clipboard AndroidClipboard { get; }
    private let handler Handler = Handler.CreateAsync(Looper.MainLooper!!)
    private let frameCallback FrameCallback
    private let preferenceObserver PreferenceObserver
    private let memoryCallbacks MemoryTrimCallbacks
    private let callbackContext Context
    private let backCallback IOnBackInvokedCallback
    private var backDispatcher IOnBackInvokedDispatcher?
    private let consumedKeys HashSet[Keycode] = HashSet[Keycode]()
    private var hatX int32
    private var hatY int32
    private var surfaceWidth int32
    private var surfaceHeight int32
    private let audioFocus AndroidAudioFocus
    private let perfHint AndroidPerformanceHint
    private let selectionActionCallback SelectionActionCallback
    private let selectionHandles AndroidSelectionHandles
    private let longPressRunnable Runnable
    private let wakeRunnable Runnable
    private let idleFrameRateRunnable Runnable
    private var selectionActionMode ActionMode?
    private var selectionModeExplicit bool
    private var lastCaretRect AndroidRect = AndroidRect(0, 0, 1, 1)
    private var lastSelStartRect AndroidRect = AndroidRect(0, 0, 1, 1)
    private var lastSelEndRect AndroidRect = AndroidRect(0, 0, 1, 1)
    private var longPressPending bool
    private var longPressDownX float32
    private var longPressDownY float32
    private var longPressPointerId int64
    private var longPressDevice PointerDevice = PointerDevice.Touch
    private var suppressTouchUntilUp bool
    private var touchSlopPx float32
    private var cachedDensity float32 = 1f
    private var cachedMaxRefreshRate float32
    private var idleFrameRatePosted bool
    private var backRegistered bool
    private var lastLightBars bool?
    private var lastBackdropColor Goo.Color?
    private var imePanPx float32
    private let scheduleFrame Runnable
    private let choreographer Choreographer
    private let inputMethod InputMethodManager
    private let accessibility GooAccessibilityProvider
    private let wakeGate object = SystemObject()
    private var framePosted bool
    private var resumed bool = true
    private var surfaceReady bool
    private var disposed bool
    private var lastFrameTime int64
    private var editorFocus int64
    private var editorConfiguration int32
    private var editorOptions TextInputOptions?
    private var batchConnection GooInputConnection?
    private var batchDepth int32
    private var pendingEditor FocusedEditorSnapshot?
    private var editorPending bool
    private var wakePosted int32
    private var safeInsetTop int32
    private var safeInsetRight int32
    private var safeInsetBottom int32
    private var safeInsetLeft int32
    private var imeInsetTop int32
    private var imeInsetRight int32
    private var imeInsetBottom int32
    private var imeInsetLeft int32
    private var hasWindowInsets bool

    init(context Context, window Goo.Window) : base(context) {
        ArgumentNullException.ThrowIfNull(window, paramName: "window")
        if Looper.MyLooper() != Looper.MainLooper {
            throw InvalidOperationException("Create GooView on the Android main thread.")
        }
        if window.AccessibilityAdapter != nil {
            throw InvalidOperationException("GooView owns the window accessibility adapter.")
        }
        AndroidSystemFontResolver.Install()
        Window = window
        Clipboard = AndroidClipboard(this)
        host = AndroidVulkanHost(this)
        frameCallback = FrameCallback(this)
        scheduleFrame = Runnable(ScheduleFrame)
        wakeRunnable = Runnable(OnWakeFrame)
        idleFrameRateRunnable = Runnable(OnIdleFrameRate)
        cachedDensity = ReadDensity()
        choreographer = Choreographer.Instance!!
        inputMethod = cast[InputMethodManager](context.GetSystemService(Context.InputMethodService)!!)
        Focusable = true
        FocusableInTouchMode = true
        // Goo draws focus on its own elements, so Android must not highlight the whole view.
        DefaultFocusHighlightEnabled = false
        Clickable = true
        if window.Backdrop != WindowBackdrop.Opaque {
            SetZOrderOnTop(true)
            Holder!!.SetFormat(Format.Translucent)
        }
        Holder!!.AddCallback(this)
        accessibility = GooAccessibilityProvider(this)
        window.Attach(host)
        nativeOwners.Add(window, this)
        window.EmbeddedPopupFactory = (
            popup Goo.Window,
            kind PopupKind,
            dismissed(PopupDismissReason) -> void
        ) -> AndroidPopupSurface(this, popup, kind, dismissed)
        window.PopupAvailableSize = () -> AndroidPopupSurface.AvailableSize(this)
        window.NativeMessageBox = AndroidMessageBox.Show
        window.NativeContextMenu = (owner, point, snapshot) -> AndroidMenuBridge.Show(owner, point, snapshot)
        RefreshPreferences()
        preferenceObserver = PreferenceObserver(this, handler)
        context.ContentResolver!!.RegisterContentObserver(
            Settings.System.GetUriFor(Settings.System.SoundEffectsEnabled)!!,
            false,
            preferenceObserver
        )
        context.ContentResolver!!.RegisterContentObserver(
            Settings.Secure.GetUriFor("high_text_contrast_enabled")!!,
            false,
            preferenceObserver
        )
        callbackContext = context.ApplicationContext ?? context
        memoryCallbacks = MemoryTrimCallbacks(this)
        backCallback = if OperatingSystem.IsAndroidVersionAtLeast(34) {
            BackAnimationCallback(this)
        } else {
            BackInvokedCallback(this)
        }
        window.NavigationStateChanged = SyncBackCallback
        audioFocus = AndroidAudioFocus(context, handler)
        perfHint = AndroidPerformanceHint()
        selectionActionCallback = SelectionActionCallback(this)
        selectionHandles = AndroidSelectionHandles(this, context)
        longPressRunnable = Runnable(OnEditorLongPress)
        touchSlopPx = float32(ViewConfiguration.Get(context)?.ScaledTouchSlop ?? 24)
        callbackContext.RegisterComponentCallbacks(memoryCallbacks)
        Input.EditorChanged += OnEditorChanged
    }

    /// Gets the Goo window hosted by this Android surface view.
    prop Window Goo.Window {
        get;
    }

    /// Reports changes in immediate frame demand on the Android UI thread.
    event FrameDemandChanged Action[bool]?

    /// Gets whether a frame is pending or another immediate frame is needed.
    prop HasFrameDemand bool {
        get;
        private set;
    }

    private var _dismissKeyboardOnSubmit bool = true

    /// Gets or sets whether the Done editor action hides the software keyboard.
    prop DismissKeyboardOnSubmit bool {
        get {
            return _dismissKeyboardOnSubmit
        }
        set {
            _dismissKeyboardOnSubmit = value
        }
    }

    internal prop Density float32 -> cachedDensity
    internal prop Input PlatformInput -> host.Input
    internal prop NativeContextMenu NativeContextMenu?

    private func ReadDensity() float32 -> SystemMath.Max(Resources?.DisplayMetrics?.Density ?? 1f, 0.1f)

    internal func ApplyWindowInsets(safe Android.Graphics.Insets, ime Android.Graphics.Insets) {
        safeInsetTop = SystemMath.Max(0, safe.Top)
        safeInsetRight = SystemMath.Max(0, safe.Right)
        safeInsetBottom = SystemMath.Max(0, safe.Bottom)
        safeInsetLeft = SystemMath.Max(0, safe.Left)
        imeInsetTop = SystemMath.Max(0, ime.Top)
        imeInsetRight = SystemMath.Max(0, ime.Right)
        imeInsetBottom = SystemMath.Max(0, ime.Bottom)
        imeInsetLeft = SystemMath.Max(0, ime.Left)
        hasWindowInsets = true
        PushWindowInsets()
        if imeInsetBottom == 0 && imePanPx != 0f {
            ResetImePan()
        }
        RequestFrame()
    }

    private func PushWindowInsets() {
        if disposed || !hasWindowInsets { return }
        let density = float64(Density)
        host.UpdateSafeAreaInsets(Edges(
            Length.Px(float64(safeInsetTop) / density),
            Length.Px(float64(safeInsetRight) / density),
            Length.Px(float64(safeInsetBottom) / density),
            Length.Px(float64(safeInsetLeft) / density)
        ))
        host.UpdateKeyboardInsets(Edges(
            Length.Px(float64(imeInsetTop) / density),
            Length.Px(float64(imeInsetRight) / density),
            Length.Px(float64(imeInsetBottom) / density),
            Length.Px(float64(imeInsetLeft) / density)
        ))
    }

    internal func PostPopupClose(close() -> void) -> handler.Post(close)
    override prop AccessibilityNodeProvider AccessibilityNodeProvider? -> accessibility

    /// Resumes rendering and input delivery when the host Android activity resumes.
    func Resume() {
        if disposed || !Window.IsOpen {
            return
        }
        resumed = true
        RefreshPreferences()
        lastFrameTime = 0
        host.Resume()
        audioFocus.OnResume()
        host.SetFocused(HasWindowFocus)
    }

    protected override func OnConfigurationChanged(newConfig Configuration?) {
        base.OnConfigurationChanged(newConfig)
        let prevDensity = cachedDensity
        cachedDensity = ReadDensity()
        cachedMaxRefreshRate = 0f
        touchSlopPx = float32(ViewConfiguration.Get(Context)?.ScaledTouchSlop ?? 24)
        if cachedDensity != prevDensity && surfaceWidth > 0 && surfaceHeight > 0 && Window.IsOpen {
            let (logicalW, logicalH) = ResolveLogicalSize(surfaceWidth, surfaceHeight, cachedDensity)
            host.Resize(logicalW, logicalH, surfaceWidth, surfaceHeight)
        }
        RefreshPreferences()
        PushWindowInsets()
        accessibility.ConfigurationChanged()
    }

    private func RefreshPreferences() {
        let configuration = Resources?.Configuration
        let mode = configuration?.UiMode & UiMode.NightMask
        let sounds = Settings.System.GetInt(Context!!.ContentResolver!!, Settings.System.SoundEffectsEnabled, -1)
        var contrast = -1
        try {
            contrast = Settings.Secure.GetInt(Context!!.ContentResolver!!, "high_text_contrast_enabled", -1)
        } catch (SecurityException) { }
        using let accent = TypedValue()
        let accentColor = if Context!!.Theme?.ResolveAttribute(
            Android.Resource.Attribute.ColorAccent,
            accent,
            true
        ) == true &&
            accent.Type >= DataType.FirstColorInt &&
            accent.Type <= DataType
            .LastColorInt {
            Goo.Color.Rgba(
                (accent.Data >> 16) & 255,
                (accent.Data >> 8) & 255,
                accent.Data & 255,
                int32((uint32(accent.Data) >> 24))
            )
        } else {
            default(Goo.Color?)
        }
        let locales = configuration?.Locales
        let preferredLocales = if locales != nil && locales.IsEmpty == false {
            locales.ToLanguageTags()?.Split(',')
        } else {
            default([]?string)
        }
        host.UpdatePreferences(
            PlatformPreferences{
                Theme: if mode == UiMode.NightYes {
                    SystemTheme.Dark
                } else {
                    (
                        if mode == UiMode.NightNo {
                            SystemTheme.Light
                        } else {
                            SystemTheme.Unknown
                        }
                    )
                },
                TextScaleFactor: if let scale = configuration?.FontScale { float64(scale) } else { nil },
                PreferredLocales: preferredLocales,
                ReducedMotion: !ValueAnimator.AreAnimatorsEnabled(),
                AccentColor: accentColor,
                HighContrast: switch contrast {
                    case 0: false
                    case 1: true
                    default: default(bool?)
                },
                EventSoundsEnabled: switch sounds {
                    case 0: false
                    case 1: true
                    default: default(bool?)
                }
            }
        )
    }

    /// Pauses rendering, dismisses child popups, and suspends the host surface.
    func Pause() {
        if disposed {
            return
        }
        resumed = false
        consumedKeys.Clear()
        ResetGamepadHat()
        CancelLongPress()
        suppressTouchUntilUp = false
        selectionHandles.Hide()
        DismissSelectionActionMode()
        audioFocus.OnPause()
        NativeContextMenu?.OwnerClosed()
        accessibility.SetPresentationReady(false)
        Window.DismissChildPopups(PopupDismissReason.OwnerHidden)
        CancelFrames()
        CancelIdleFrameRate()
        perfHint.CloseSession()
        host.SetFrameRate(0f)
        host.Suspend()
        PersistPipelineCacheAsync()
    }

    private func PersistPipelineCacheAsync() {
        ThreadPool.QueueUserWorkItem(_ -> {
            VulkanSharedRuntime.PersistPipelineCache()
        })
    }

    private func HandleTrimMemory(level int32) {
        if disposed || level < int32(TrimMemory.UiHidden) { return }
        TextLayouts.TrimSharedCache(0L)
        let background = level >= int32(TrimMemory.Background)
        TextShaping.TrimCaches(clearFaces: background)
        if background {
            AndroidSystemFontResolver.Instance.ClearCache()
        }
        PersistPipelineCacheAsync()
    }

    func (ISurfaceHolderCallback) SurfaceCreated(holder ISurfaceHolder) {
        if disposed || !Window.IsOpen || holder.Surface is not{} surface {
            return
        }
        host.AcquireSurface(surface)
    }

    func (ISurfaceHolderCallback) SurfaceChanged(holder ISurfaceHolder, format Format, width int32, height int32) {
        if disposed || !Window.IsOpen {
            return
        }
        if holder.Surface is {} surface {
            host.RefreshSurface(surface)
        }
        surfaceWidth = width
        surfaceHeight = height
        if !host.IsPresentationAttached || width <= 0 || height <= 0 {
            accessibility.SetPresentationReady(false)
        }
        let (logicalW, logicalH) = ResolveLogicalSize(width, height, Density)
        host.Resize(logicalW, logicalH, width, height)
        if !host.IsPresentationAttached && width > 0 && height > 0 {
            host.AttachPresentation()
        }
        surfaceReady = host.IsPresentationAttached && width > 0 && height > 0
    }

    func (ISurfaceHolderCallback) SurfaceDestroyed(holder ISurfaceHolder) {
        if disposed {
            return
        }
        NativeContextMenu?.OwnerClosed()
        accessibility.SetPresentationReady(false)
        surfaceReady = false
        surfaceWidth = 0
        surfaceHeight = 0
        Window.DismissChildPopups(PopupDismissReason.OwnerHidden)
        CancelFrames()
        CancelIdleFrameRate()
        perfHint.CloseSession()
        Input.FocusLost()
        host.DetachPresentation()
        host.ReleaseSurface()
    }

    override func OnWindowFocusChanged(hasWindowFocus bool) {
        base.OnWindowFocusChanged(hasWindowFocus)
        if !hasWindowFocus {
            consumedKeys.Clear()
            ResetGamepadHat()
        }
        if !disposed && Window.IsOpen {
            host.SetFocused(hasWindowFocus && resumed)
        }
    }

    protected override func OnAttachedToWindow() {
        base.OnAttachedToWindow()
        if !disposed && !nativeOwners.TryGetValue(Window, out _) {
            nativeOwners.Add(Window, this)
        }
        if !disposed {
            cachedDensity = ReadDensity()
            cachedMaxRefreshRate = 0f
            accessibility.Attach()
            SyncBackCallback()
            SyncSystemBarAppearance()
            if HostActivity != nil {
                FocusedByDefault = true
                let _ = RequestFocus()
            }
        }
    }

    protected override func OnWindowVisibilityChanged(visibility ViewStates) {
        base.OnWindowVisibilityChanged(visibility)
        if !disposed {
            accessibility.RefreshNativeGeometry()
        }
    }

    protected override func DispatchHoverEvent(e MotionEvent?) bool -> !disposed &&
        (e != nil && accessibility.DispatchHover(e) || base.DispatchHoverEvent(e))

    protected override func OnDetachedFromWindow() {
        nativeOwners.Remove(Window)
        NativeContextMenu?.OwnerClosed()
        surfaceReady = false
        Window.DismissChildPopups(PopupDismissReason.OwnerHidden)
        UnregisterBackCallback()
        ResetImePan()
        CancelFrames()
        CancelIdleFrameRate()
        perfHint.CloseSession()
        cachedMaxRefreshRate = 0f
        accessibility.Detach()
        base.OnDetachedFromWindow()
    }

    override func SendAccessibilityEventUnchecked(e NativeAccessibilityEvent?) {
        if (
            e?.EventType is NativeEventTypes.ViewClicked or
                NativeEventTypes.ViewFocused or
                NativeEventTypes.ViewHoverEnter or
                NativeEventTypes.ViewHoverExit
        ) {
            return
        }
        base.SendAccessibilityEventUnchecked(e)
    }

    internal func RequestFrame() {
        lock wakeGate {
            if disposed || Interlocked.Exchange(&wakePosted, 1) != 0 {
                return
            }
            handler.Post(wakeRunnable)
        }
    }

    private func OnWakeFrame() {
        Interlocked.Exchange(&wakePosted, 0)
        if disposed {
            return
        }
        if resumed && host.IsPresentationAttached {
            host.PollPendingQueueCompletion()
        }
        handler.RemoveCallbacks(scheduleFrame)
        ScheduleFrame()
    }

    private func ScheduleFrame() {
        if disposed || !resumed || !host.IsPresentationAttached || framePosted {
            return
        }
        framePosted = true
        SetFrameDemand(true)
        choreographer.PostFrameCallback(frameCallback)
    }

    private func CancelIdleFrameRate() {
        if !idleFrameRatePosted { return }
        idleFrameRatePosted = false
        handler.RemoveCallbacks(idleFrameRateRunnable)
    }

    private func ScheduleIdleFrameRate() {
        if idleFrameRatePosted {
            handler.RemoveCallbacks(idleFrameRateRunnable)
        }
        idleFrameRatePosted = true
        handler.PostDelayed(idleFrameRateRunnable, 1000L)
    }

    private func OnIdleFrameRate() {
        idleFrameRatePosted = false
        if disposed || framePosted { return }
        host.SetFrameRate(0f)
    }

    private func DrawFrame(frameTime int64) {
        framePosted = false
        if disposed || !resumed || !host.IsPresentationAttached {
            return
        }
        let workStart = Stopwatch.GetTimestamp()
        let rate = PreferredRefreshRate()
        let targetNanos = int64(1_000_000_000.0 / float64(rate))
        let workerTid = host.QueueWorkerTid
        perfHint.EnsureSession(targetNanos, workerTid)
        host.PollPendingQueueCompletion()
        let dt = if lastFrameTime == int64(0) {
            TimeSpan.Zero
        } else {
            TimeSpan.FromSeconds(SystemMath.Max(0.0, float64((frameTime - lastFrameTime)) / 1_000_000_000d))
        }
        lastFrameTime = frameTime
        host.RenderFrame(dt)
        accessibility.SetPresentationReady(true)
        accessibility.RefreshNativeGeometry()
        SyncBackCallback()
        SyncSystemBarAppearance()
        SyncImeReveal()
        if ScrollState.ConsumeOverscrollEdgeHit() {
            let _ = PerformHapticFeedback(FeedbackConstants.ClockTick)
        }
        if let ed = Input.Editor && ed.SelectionStart != ed.SelectionEnd {
            SyncSelectionHandles(ed)
        }
        let workEnd = Stopwatch.GetTimestamp()
        let workNanos = int64(float64(workEnd - workStart) * (1_000_000_000.0 / float64(Stopwatch.Frequency)))
        let gpuNanos = host.LastGpuFrameNanos
        guard let delay = host.NextFrameDelay else {
            if workNanos >= 250_000L || gpuNanos > 0L {
                perfHint.ReportWorkDuration(workStart, workNanos, targetNanos, workerTid, gpuNanos)
            }
            SetFrameDemand(false)
            ScheduleIdleFrameRate()
            return
        }
        perfHint.ReportWorkDuration(workStart, workNanos, targetNanos, workerTid, gpuNanos)
        SetFrameDemand(delay <= TimeSpan.Zero)
        if delay <= TimeSpan.FromMilliseconds(16.0) {
            CancelIdleFrameRate()
            host.SetFrameRate(rate)
            ScheduleFrame()
        } else {
            if delay <= TimeSpan.FromMilliseconds(100.0) {
                CancelIdleFrameRate()
                host.SetFrameRate(rate)
            } else {
                ScheduleIdleFrameRate()
            }
            handler.PostDelayed(scheduleFrame, SystemMath.Max(1, int64(SystemMath.Ceiling(delay.TotalMilliseconds))))
        }
    }

    private func PreferredRefreshRate() float32 {
        if cachedMaxRefreshRate > 0f {
            return cachedMaxRefreshRate
        }
        var maxRate = Display?.RefreshRate ?? 120f
        if let display = Display {
            let cur = display.GetMode()
            if let modes = display.GetSupportedModes() {
                for mode in modes {
                    if cur == nil || (mode.PhysicalWidth == cur.PhysicalWidth && mode.PhysicalHeight == cur.PhysicalHeight) {
                        if mode.RefreshRate > maxRate {
                            maxRate = mode.RefreshRate
                        }
                    }
                }
            }
        }
        let resolved = SystemMath.Clamp(maxRate > 1f ? maxRate : 120f, 60f, 240f)
        if Display != nil {
            cachedMaxRefreshRate = resolved
        }
        return resolved
    }

    private func SyncImeReveal() {
        if disposed || !resumed || imeInsetBottom <= 0 || Input.Editor == nil {
            if imePanPx != 0f { ResetImePan() }
            return
        }
        let occludedLogical = Window.RevealFocusedEditorAboveKeyboard(float32(imeInsetBottom) / Density)
        if occludedLogical > 0.5f {
            let targetPan = -SystemMath.Min(float32(imeInsetBottom), occludedLogical * Density)
            if SystemMath.Abs(targetPan - imePanPx) > 1f {
                imePanPx = targetPan
                TranslationY = targetPan
            }
        } else if imePanPx != 0f {
            ResetImePan()
        }
    }

    private func ResetImePan() {
        imePanPx = 0f
        TranslationY = 0f
    }

    private func SyncSystemBarAppearance() {
        let bg = Window.EffectiveBackgroundColor()
        if lastBackdropColor == nil || lastBackdropColor!! != bg {
            lastBackdropColor = bg
            HostActivity?.SyncBackdropColor(Android.Graphics.Color.Argb(int32(bg.A), int32(bg.R), int32(bg.G), int32(bg.B)))
        }
        let luminance = (0.2126 * float64(bg.R) + 0.7152 * float64(bg.G) + 0.0722 * float64(bg.B)) / 255.0
        let isLight = luminance > 0.5
        if lastLightBars != nil && lastLightBars!! == isLight { return }
        guard let controller = WindowInsetsController ?? HostActivity?.Window?.InsetsController else { return }
        let mask = int32(WindowInsetsControllerAppearance.LightStatusBars | WindowInsetsControllerAppearance.LightNavigationBars)
        controller.SetSystemBarsAppearance(isLight ? mask : 0, mask)
        lastLightBars = isLight
    }

    private func SyncBackCallback() {
        let wantsBack = !disposed && Window.IsOpen && Window.CanNavigateBack
        let dispatcher = FindOnBackInvokedDispatcher() ?? HostActivity?.OnBackInvokedDispatcher
        if backRegistered && !SystemObject.ReferenceEquals(backDispatcher, dispatcher) {
            backDispatcher?.UnregisterOnBackInvokedCallback(backCallback)
            backDispatcher = nil
            backRegistered = false
        }
        if wantsBack == backRegistered { return }
        guard let target = dispatcher else { return }
        if wantsBack {
            target.RegisterOnBackInvokedCallback(IOnBackInvokedDispatcher.PriorityDefault, backCallback)
            backDispatcher = target
            backRegistered = true
        } else {
            target.UnregisterOnBackInvokedCallback(backCallback)
            backDispatcher = nil
            backRegistered = false
        }
    }

    private func UnregisterBackCallback() {
        if !backRegistered { return }
        backRegistered = false
        let dispatcher = backDispatcher ?? FindOnBackInvokedDispatcher() ?? HostActivity?.OnBackInvokedDispatcher
        backDispatcher = nil
        dispatcher?.UnregisterOnBackInvokedCallback(backCallback)
    }

    private func HandleBackProgress(e BackEvent) {
        if disposed || !Window.IsOpen { return }
        let scale = float64(Density) * Window.UiScale
        let invScale = scale > 0.0 ? 1.0 / scale : 1.0
        let edge = switch int32(e.SwipeEdge) {
            case 0: BackSwipeEdge.Left
            case 1: BackSwipeEdge.Right
            default: BackSwipeEdge.None
        }
        Window.NotifyBackProgress(BackGestureProgress(
            float64(e.Progress),
            edge,
            float64(e.TouchX) * invScale,
            float64(e.TouchY) * invScale
        ))
    }

    private func HandleBackCancelled() {
        if disposed || !Window.IsOpen { return }
        Window.NotifyBackCancelled()
    }

    private func HandleBackInvoked() {
        if disposed || !Window.IsOpen { return }
        let _ = Window.TryNavigateBack()
        SyncBackCallback()
    }

    private func CancelFrames() {
        handler.RemoveCallbacks(scheduleFrame)
        choreographer.RemoveFrameCallback(frameCallback)
        framePosted = false
        lastFrameTime = 0
        SetFrameDemand(false)
    }

    private func SetFrameDemand(value bool) {
        if HasFrameDemand == value {
            return
        }
        HasFrameDemand = value
        FrameDemandChanged?(value)
    }

    override func OnTouchEvent(e MotionEvent?) bool {
        if disposed || e == nil || !resumed {
            return false
        }
        if e.ActionMasked == MotionEventActions.Down {
            suppressTouchUntilUp = false
            RequestFocus()
            let disallow = HostActivity != nil
                || Window.HasDismissibleOverlay
                || Window.HasScrollableAt(e.GetX(0) / Density, e.GetY(0) / Density)
            if disallow {
                Parent?.RequestDisallowInterceptTouchEvent(true)
            }
            if e.PointerCount == 1 {
                ScheduleLongPress(e.GetX(0), e.GetY(0), e.GetPointerId(0), Device(e.GetToolType(0)))
            } else {
                CancelLongPress()
            }
        } else if suppressTouchUntilUp {
            if e.ActionMasked == MotionEventActions.Up || e.ActionMasked == MotionEventActions.Cancel {
                suppressTouchUntilUp = false
            }
            return true
        } else if e.ActionMasked == MotionEventActions.PointerDown
            || e.ActionMasked == MotionEventActions.Up
            || e.ActionMasked == MotionEventActions.Cancel {
            CancelLongPress()
        } else if e.ActionMasked == MotionEventActions.Move && longPressPending {
            let dx = e.GetX(0) - longPressDownX
            let dy = e.GetY(0) - longPressDownY
            if dx * dx + dy * dy > touchSlopPx * touchSlopPx {
                CancelLongPress()
                if selectionModeExplicit {
                    DismissSelectionActionMode()
                }
            }
        }
        let modifiers = Modifiers(e.MetaState)
        if e.ActionMasked == MotionEventActions.Move {
            let count = e.PointerCount
            var samples = stackalloc[count]QueuedPointerEvent
            let history = e.HistorySize
            for var h = 0; h < history; h++ {
                for var i = 0; i < count; i++ {
                    samples[i] = QueuedPointerEvent{
                        PointerId: e.GetPointerId(i),
                        Device: Device(e.GetToolType(i)),
                        X: e.GetHistoricalX(i, h) / Density,
                        Y: e.GetHistoricalY(i, h) / Density,
                        Modifiers: modifiers,
                        Pressure: e.GetHistoricalPressure(i, h),
                        HasPressure: true
                    }
                }
                Input.PointerMotionFrame(samples)
            }
            for var i = 0; i < count; i++ {
                samples[i] = QueuedPointerEvent{
                    PointerId: e.GetPointerId(i),
                    Device: Device(e.GetToolType(i)),
                    X: e.GetX(i) / Density,
                    Y: e.GetY(i) / Density,
                    Modifiers: modifiers,
                    Pressure: e.GetPressure(i),
                    HasPressure: true
                }
            }
            Input.PointerMotionFrame(samples)
        } else {
            let first = if e.ActionMasked == MotionEventActions.Cancel {
                0
            } else {
                e.ActionIndex
            }
            let count = if e.ActionMasked == MotionEventActions.Cancel {
                e.PointerCount
            } else {
                first + 1
            }
            let button = PointerButtonFrom(e)
            for var i = first; i < count; i++ {
                let id = e.GetPointerId(i)
                let device = Device(e.GetToolType(i))
                let x = float64(e.GetX(i)) / Density
                let y = float64(e.GetY(i)) / Density
                switch e.ActionMasked {
                    case MotionEventActions.Down, MotionEventActions.PointerDown {
                        Input.PointerPress(id, device, x, y, button, modifiers, e.GetPressure(i))
                    }
                    case MotionEventActions.Up, MotionEventActions.PointerUp {
                        Input.PointerRelease(id, device, x, y, button, modifiers, e.GetPressure(i))
                    }
                    case MotionEventActions.Cancel {
                        Input.PointerCancel(id, device)
                    }
                    default {
                        Input.PointerMove(id, device, x, y, modifiers, e.GetPressure(i))
                    }
                }
            }
        }
        if e.ActionMasked == MotionEventActions.Up {
            PerformClick()
            if Input.Editor is {IsReadOnly: false} {
                inputMethod.ShowSoftInput(this, ShowFlags.Implicit)
            }
        }
        return true
    }

    override func PerformClick() bool {
        base.PerformClick()
        return true
    }

    override func OnGenericMotionEvent(e MotionEvent?) bool {
        if e == nil || disposed || !resumed {
            return false
        }
        if e.ActionMasked == MotionEventActions.Scroll {
            Input.PointerWheel(
                float64(e.GetX()) / Density,
                float64(e.GetY()) / Density,
                e.GetAxisValue(Axis.Hscroll),
                e.GetAxisValue(Axis.Vscroll),
                Modifiers(e.MetaState)
            )
        } else if (e.ActionMasked is MotionEventActions.HoverMove or MotionEventActions.HoverEnter) {
            Input.PointerMove(
                e.GetPointerId(0),
                Device(e.GetToolType(0)),
                float64(e.GetX()) / Density,
                float64(e.GetY()) / Density,
                Modifiers(e.MetaState),
                e.GetPressure(0)
            )
        } else if e.ActionMasked == MotionEventActions.ButtonPress {
            Input.PointerPress(
                e.GetPointerId(0),
                Device(e.GetToolType(0)),
                float64(e.GetX()) / Density,
                float64(e.GetY()) / Density,
                PointerButtonFrom(e),
                Modifiers(e.MetaState),
                e.GetPressure(0)
            )
        } else if e.ActionMasked == MotionEventActions.ButtonRelease {
            Input.PointerRelease(
                e.GetPointerId(0),
                Device(e.GetToolType(0)),
                float64(e.GetX()) / Density,
                float64(e.GetY()) / Density,
                PointerButtonFrom(e),
                Modifiers(e.MetaState),
                e.GetPressure(0)
            )
        } else if e.ActionMasked == MotionEventActions.Move
            && ((e.Source & InputSourceType.Joystick) == InputSourceType.Joystick
                || (e.Source & InputSourceType.Gamepad) == InputSourceType.Gamepad) {
            return DispatchGamepadHat(e)
        } else {
            return base.OnGenericMotionEvent(e)
        }
        return true
    }

    private func DispatchGamepadHat(e MotionEvent) bool {
        let rawX = e.GetAxisValue(Axis.HatX)
        let rawY = e.GetAxisValue(Axis.HatY)
        let nextX = rawX <= -0.5f ? -1 : rawX >= 0.5f ? 1 : 0
        let nextY = rawY <= -0.5f ? -1 : rawY >= 0.5f ? 1 : 0
        if nextX == hatX && nextY == hatY { return false }
        let mods = Modifiers(e.MetaState)
        var handled = false
        if nextX != hatX {
            if hatX != 0 {
                let oldKey = hatX < 0 ? Key.Left : Key.Right
                let _ = Input.DispatchKeyRelease(oldKey, mods)
            }
            hatX = nextX
            if nextX != 0 {
                let newKey = nextX < 0 ? Key.Left : Key.Right
                handled = Input.DispatchKeyPress(newKey, mods, 0, false, false) || handled
            }
        }
        if nextY != hatY {
            if hatY != 0 {
                let oldKey = hatY < 0 ? Key.Up : Key.Down
                let _ = Input.DispatchKeyRelease(oldKey, mods)
            }
            hatY = nextY
            if nextY != 0 {
                let newKey = nextY < 0 ? Key.Up : Key.Down
                handled = Input.DispatchKeyPress(newKey, mods, 0, false, false) || handled
            }
        }
        return handled
    }

    private func ResetGamepadHat() {
        if hatX != 0 {
            let oldKey = hatX < 0 ? Key.Left : Key.Right
            hatX = 0
            if !disposed && Window.IsOpen { Input.KeyRelease(oldKey) }
        }
        if hatY != 0 {
            let oldKey = hatY < 0 ? Key.Up : Key.Down
            hatY = 0
            if !disposed && Window.IsOpen { Input.KeyRelease(oldKey) }
        }
    }

    override func OnKeyDown(keyCode Keycode, e AndroidKeyEvent?) bool {
        if disposed || !resumed || e == nil {
            return false
        }
        let key = AndroidKeys.Map(keyCode)
        let mods = Modifiers(e.MetaState)
        var handled = Input.DispatchKeyPress(key, mods, int32(keyCode), e.RepeatCount > 0, false)
        let scalar = e.UnicodeChar
        if !e.IsCtrlPressed && !e.IsAltPressed && Rune.TryCreate(scalar, out var character) && !Rune.IsControl(
            character
        ) {
            Input.QueueTextInput(character.ToString())
            handled = true
        }
        if handled {
            let _ = consumedKeys.Add(keyCode)
            SyncBackCallback()
            return true
        }
        return base.OnKeyDown(keyCode, e)
    }

    override func OnKeyUp(keyCode Keycode, e AndroidKeyEvent?) bool {
        if disposed || !resumed || e == nil {
            return false
        }
        let key = AndroidKeys.Map(keyCode)
        let mods = Modifiers(e.MetaState)
        let wasConsumed = consumedKeys.Remove(keyCode)
        let handled = Input.DispatchKeyRelease(key, mods, int32(keyCode))
        if wasConsumed || handled {
            SyncBackCallback()
            return true
        }
        return base.OnKeyUp(keyCode, e)
    }

    override func OnCheckIsTextEditor() bool -> Input.HasTextInputTarget

    override func OnCreateInputConnection(outAttrs EditorInfo?) IInputConnection? {
        if disposed || outAttrs == nil {
            return nil
        }
        if let editor = Input.Editor {
            if editor.IsReadOnly {
                return nil
            }
            let purpose = if editor.IsPassword {
                InputPurpose.Password
            } else {
                editor.InputOptions?.Purpose ?? InputPurpose.Text
            }
            outAttrs.InputType = switch purpose {
                case InputPurpose.Email: InputTypes.ClassText | InputTypes.TextVariationEmailAddress
                case InputPurpose.Url: InputTypes.ClassText | InputTypes.TextVariationUri
                case InputPurpose.Number: InputTypes.ClassNumber
                case InputPurpose.Decimal: InputTypes.ClassNumber | InputTypes.NumberFlagDecimal
                case InputPurpose.Phone: InputTypes.ClassPhone
                case InputPurpose.Password: InputTypes.ClassText | InputTypes.TextVariationPassword
                default: InputTypes.ClassText
            }
            if editor.IsMultiline && (outAttrs.InputType & InputTypes.MaskClass) == InputTypes.ClassText {
                outAttrs.InputType |= InputTypes.TextFlagMultiLine
            }
            let action = editor
                .InputOptions
                ?.EnterAction ??
                (
                if editor.IsMultiline {
                    EnterAction.None
                } else {
                    (
                        if purpose == InputPurpose.Search {
                            EnterAction.Search
                        } else {
                            EnterAction.Done
                        }
                    )
                }
            )
            outAttrs.ImeOptions = ImeFlags(
                (
                    switch action {
                        case EnterAction.Go: ImeAction.Go
                        case EnterAction.Next: ImeAction.Next
                        case EnterAction.Search: ImeAction.Search
                        case EnterAction.Send: ImeAction.Send
                        case EnterAction.None: ImeAction.None
                        default: ImeAction.Done
                    }
                )
            ) | ImeFlags.NoExtractUi | (
                if purpose == InputPurpose.Password {
                    ImeFlags.NoPersonalizedLearning
                } else {
                    ImeFlags(0)
                }
            )
            outAttrs.InitialSelStart = editor.SelectionStart
            outAttrs.InitialSelEnd = editor.SelectionEnd
            return GooInputConnection(this, editor.FocusId)
        }
        if !Input.HasTextInputTarget {
            return nil
        }
        outAttrs.InputType = InputTypes.ClassText
        outAttrs.ImeOptions = ImeFlags.NoExtractUi
        return BaseInputConnection(this, false)
    }

    internal func BeginTextInput() bool {
        RequestFocus()
        inputMethod.RestartInput(this)
        ShowTextInput()
        return true
    }

    internal func ShowTextInput() -> inputMethod.ShowSoftInput(this, ShowFlags.Implicit)

    internal func EndTextInput() -> inputMethod.HideSoftInputFromWindow(WindowToken, HideSoftInputFlags.None)

    internal func SetImeArea(x int32, y int32, width int32, height int32) bool {
        if batchDepth > 0 {
            return true
        }
        let metrics = Window.CurrentWindowMetrics()
        let scaleX = float32(metrics.DisplayScaleX > 0.0 ? metrics.DisplayScaleX : float64(Density))
        let scaleY = float32(metrics.DisplayScaleY > 0.0 ? metrics.DisplayScaleY : float64(Density))
        using let area = AndroidRect(
            int32(float32(x) * scaleX),
            int32(float32(y) * scaleY),
            int32(float32(x + width) * scaleX),
            int32(float32(y + height) * scaleY)
        )
        lastCaretRect.Set(area)
        selectionActionMode?.InvalidateContentRect()
        RequestRectangleOnScreen(area)
        let editor FocusedEditorSnapshot? = Input.Editor
        if editor == nil {
            return false
        }
        let location = [2]int32
        GetLocationOnScreen(location)
        using let matrix = Matrix()
        matrix.SetTranslate(location[0], location[1])
        using let builder = CursorAnchorInfo.Builder()
        builder.SetMatrix(matrix)
        builder.SetSelectionRange(editor.SelectionStart, editor.SelectionEnd)
        builder.SetInsertionMarkerLocation(
            area.Left,
            area.Top,
            area.Bottom,
            area.Bottom,
            CursorAnchorFlags.HasVisibleRegion
        )
        using let anchor = builder.Build()
        inputMethod.UpdateCursorAnchorInfo(this, anchor)
        return true
    }

    private func OnEditorChanged(editor FocusedEditorSnapshot?) {
        let focus = editor?.FocusId ?? int64(0)
        let configuration = EditorConfiguration(editor)
        let optionsChanged = !SameEditorOptions(editor?.InputOptions, editorOptions)
        if batchDepth > 0 && focus == editorFocus && configuration == editorConfiguration && !optionsChanged {
            pendingEditor = editor
            editorPending = true
            RequestFrame()
            return
        }
        if focus != editorFocus || configuration != editorConfiguration || optionsChanged {
            let autofill = Context?.GetSystemService("autofill") as AutofillManager
            autofill?.NotifyViewExited(this)
            if focus != editorFocus {
                autofill?.Cancel()
            }
            batchConnection = nil
            batchDepth = 0
            editorPending = false
            pendingEditor = nil
            editorFocus = focus
            editorConfiguration = configuration
            editorOptions = editor?.InputOptions
            SetAutofillHints(editorOptions?.AutofillHintValues ?? System.Array.Empty[string]())
            ImportantForAutofill = if editor != nil &&
                editor.IsReadOnly == false &&
                editorOptions
                ?.AutofillHintValues
                .Length > 0 {
                ImportantForAutofill.Yes
            } else {
                ImportantForAutofill.No
            }
            if ImportantForAutofill == ImportantForAutofill.Yes {
                autofill?.NotifyViewEntered(this)
            }
            inputMethod.RestartInput(this)
            if editor != nil && editor.IsReadOnly == false {
                inputMethod.ShowSoftInput(this, ShowFlags.Implicit)
                RequestFrame()
            } else {
                ResetImePan()
                EndTextInput()
            }
        }
        if let value = editor {
            UpdateCaretRectFromSnapshot(value)
            inputMethod.UpdateSelection(
                this,
                value.SelectionStart,
                value.SelectionEnd,
                value.CompositionStart,
                value.CompositionEnd
            )
        }
        SyncSelectionActionMode(editor)
        RequestFrame()
    }

    internal func ViewPixelsToLogical(x float32, y float32) (float32, float32) {
        let metrics = Window.CurrentWindowMetrics()
        let uiScale = float32(Window.UiScale > 0.0 ? Window.UiScale : 1.0)
        let scaleX = float32(metrics.DisplayScaleX > 0.0 ? metrics.DisplayScaleX : float64(Density))
        let scaleY = float32(metrics.DisplayScaleY > 0.0 ? metrics.DisplayScaleY : float64(Density))
        return (x / (scaleX * uiScale), y / (scaleY * uiScale))
    }

    internal func OnSelectionHandleDragStarted() {
        CancelLongPress()
        if let mode = selectionActionMode {
            selectionActionMode = nil
            mode.Finish()
        }
    }

    internal func OnSelectionHandleDragEnded() {
        guard let editor = Input.Editor else {
            selectionHandles.Hide()
            DismissSelectionActionMode()
            return
        }
        SyncSelectionHandles(editor)
        if editor.SelectionStart != editor.SelectionEnd {
            ShowOrUpdateSelectionActionMode()
        }
    }

    private func FillPixelRect(area ElementRect, target AndroidRect) {
        let metrics = Window.CurrentWindowMetrics()
        let uiScale = Window.UiScale
        let scaleX = float32(metrics.DisplayScaleX > 0.0 ? metrics.DisplayScaleX : float64(Density))
        let scaleY = float32(metrics.DisplayScaleY > 0.0 ? metrics.DisplayScaleY : float64(Density))
        let left = int32(float32(area.X * uiScale) * scaleX)
        let top = int32(float32(area.Y * uiScale) * scaleY)
        let width = SystemMath.Max(1, int32(float32(SystemMath.Max(1.0, area.Width * uiScale)) * scaleX))
        let height = SystemMath.Max(1, int32(float32(SystemMath.Max(1.0, area.Height * uiScale)) * scaleY))
        target.Set(left, top, left + width, top + height)
    }

    private func UpdateCaretRectFromSnapshot(editor FocusedEditorSnapshot) {
        FillPixelRect(editor.CaretArea, lastCaretRect)
    }

    private func SyncSelectionHandles(editor FocusedEditorSnapshot?) {
        if disposed || !resumed || editor == nil || editor.SelectionStart == editor.SelectionEnd {
            selectionHandles.Hide()
            return
        }
        if !Window.TrySelectionHandleAreas(out var sArea, out var eArea) {
            selectionHandles.Hide()
            return
        }
        let tint Android.Graphics.Color? = if Window.TryFocusedCaretColor(out var cc) {
            Android.Graphics.Color.Argb(int32(cc.A), int32(cc.R), int32(cc.G), int32(cc.B))
        } else {
            default(Android.Graphics.Color?)
        }
        selectionHandles.SetTint(tint)
        FillPixelRect(sArea, lastSelStartRect)
        FillPixelRect(eArea, lastSelEndRect)
        lastCaretRect.Set(
            SystemMath.Min(lastSelStartRect.Left, lastSelEndRect.Left),
            SystemMath.Min(lastSelStartRect.Top, lastSelEndRect.Top),
            SystemMath.Max(lastSelStartRect.Right, lastSelEndRect.Right),
            SystemMath.Max(lastSelStartRect.Bottom, lastSelEndRect.Bottom)
        )
        selectionHandles.Update(lastSelStartRect, lastSelEndRect, true)
    }

    private func ScheduleLongPress(x float32, y float32, pointerId int64, device PointerDevice) {
        CancelLongPress()
        longPressDownX = x
        longPressDownY = y
        longPressPointerId = pointerId
        longPressDevice = device
        longPressPending = true
        handler.PostDelayed(longPressRunnable, int64(ViewConfiguration.LongPressTimeout))
    }

    private func CancelLongPress() {
        if !longPressPending { return }
        longPressPending = false
        handler.RemoveCallbacks(longPressRunnable)
    }

    private func OnEditorLongPress() {
        longPressPending = false
        if disposed || !resumed { return }
        guard let initial = Input.Editor else { return }
        var editor = initial
        var hasSel = editor.SelectionStart != editor.SelectionEnd
        if !hasSel && editor.Text.Length > 0 && !editor.IsPassword {
            Input.PointerCancel(longPressPointerId, longPressDevice)
            suppressTouchUntilUp = true
            let (lx, ly) = ViewPixelsToLogical(longPressDownX, longPressDownY)
            if Window.SelectFocusedWordAt(lx, ly) {
                if let updated = Input.Editor {
                    editor = updated
                    hasSel = editor.SelectionStart != editor.SelectionEnd
                }
            }
        }
        let canPaste = !editor.IsReadOnly && HasClipboardText()
        let canSelectAll = editor.Text.Length > 0 && !IsAllSelected(editor)
        if !hasSel && !canPaste && !canSelectAll { return }
        if !suppressTouchUntilUp {
            Input.PointerCancel(longPressPointerId, longPressDevice)
            suppressTouchUntilUp = true
        }
        let _ = PerformHapticFeedback(FeedbackConstants.LongPress)
        selectionModeExplicit = !hasSel
        SyncSelectionHandles(editor)
        ShowOrUpdateSelectionActionMode()
    }

    private func SyncSelectionActionMode(editor FocusedEditorSnapshot?) {
        if disposed || !resumed || editor == nil {
            selectionHandles.Hide()
            DismissSelectionActionMode()
            return
        }
        let hasSel = editor.SelectionStart != editor.SelectionEnd
        SyncSelectionHandles(editor)
        if selectionHandles.IsDragging { return }
        if hasSel {
            selectionModeExplicit = false
            ShowOrUpdateSelectionActionMode()
        } else if !selectionModeExplicit {
            DismissSelectionActionMode()
        } else {
            selectionActionMode?.Invalidate()
            selectionActionMode?.InvalidateContentRect()
        }
    }

    private func ShowOrUpdateSelectionActionMode() {
        if disposed || !resumed || !IsAttachedToWindow { return }
        if let mode = selectionActionMode {
            mode.Invalidate()
            mode.InvalidateContentRect()
            return
        }
        selectionActionMode = StartActionMode(selectionActionCallback, ActionModeType.Floating)
    }

    private func DismissSelectionActionMode() {
        selectionModeExplicit = false
        if let mode = selectionActionMode {
            selectionActionMode = nil
            mode.Finish()
        }
    }

    private func HasClipboardText() bool {
        let clipboard = Context?.GetSystemService(Context.ClipboardService) as Android.Content.ClipboardManager
        return clipboard?.HasPrimaryClip == true && GetClipboardText().Length > 0
    }

    private func PopulateSelectionMenu(menu IMenu) bool {
        menu.Clear()
        guard let editor = Input.Editor else { return false }
        let hasSel = editor.SelectionStart != editor.SelectionEnd
        if hasSel && !editor.IsReadOnly && !editor.IsPassword {
            menu.Add(0, Android.Resource.Id.Cut, 0, Android.Resource.String.Cut)
        }
        if hasSel && !editor.IsPassword {
            menu.Add(0, Android.Resource.Id.Copy, 1, Android.Resource.String.Copy)
        }
        if !editor.IsReadOnly && HasClipboardText() {
            menu.Add(0, Android.Resource.Id.Paste, 2, Android.Resource.String.Paste)
        }
        if editor.Text.Length > 0 && !IsAllSelected(editor) {
            menu.Add(0, Android.Resource.Id.SelectAll, 3, Android.Resource.String.SelectAll)
        }
        return menu.Size() > 0
    }

    private func HandleSelectionActionItem(mode ActionMode, itemId int32) bool {
        guard let editor = Input.Editor else {
            DismissSelectionActionMode()
            return false
        }
        let kind = switch itemId {
            case Android.Resource.Id.Cut: TextCommandKind.Cut
            case Android.Resource.Id.Copy: TextCommandKind.Copy
            case Android.Resource.Id.Paste: TextCommandKind.Paste
            case Android.Resource.Id.SelectAll: TextCommandKind.SelectAll
            default: default(TextCommandKind?)
        }
        if kind == nil || (editor.IsPassword && (kind is TextCommandKind.Copy or TextCommandKind.Cut)) {
            return false
        }
        let executed = Window.Input.Execute(
            TextCommand(kind, if kind == TextCommandKind.Paste { nil } else { "" }, false)
        )
        if kind == TextCommandKind.SelectAll {
            selectionModeExplicit = false
            mode.Invalidate()
            mode.InvalidateContentRect()
        } else {
            DismissSelectionActionMode()
        }
        return executed
    }

    private func FillSelectionContentRect(outRect AndroidRect) {
        let pad = int32(4f * Density)
        let left = SystemMath.Clamp(lastCaretRect.Left, 0, SystemMath.Max(0, Width))
        let top = SystemMath.Clamp(lastCaretRect.Top - pad, 0, SystemMath.Max(0, Height))
        let right = SystemMath.Clamp(SystemMath.Max(lastCaretRect.Right, left + 1), 0, SystemMath.Max(1, Width))
        let bottom = SystemMath.Clamp(SystemMath.Max(lastCaretRect.Bottom + pad, top + 1), 0, SystemMath.Max(1, Height))
        outRect.Set(left, top, right, bottom)
    }

    private func OnSelectionActionModeDestroyed(mode ActionMode?) {
        if object.ReferenceEquals(selectionActionMode, mode) {
            selectionActionMode = nil
            selectionModeExplicit = false
        }
    }

    internal func BeginInputBatch(connection GooInputConnection) bool {
        if disposed || batchConnection != nil && batchConnection != connection || batchDepth == int32.MaxValue {
            return false
        }
        batchConnection = connection
        batchDepth++
        return true
    }

    internal func EndInputBatch(connection GooInputConnection) bool {
        if disposed || batchConnection != connection || batchDepth == 0 {
            return false
        }
        batchDepth--
        if batchDepth != 0 {
            return true
        }
        EndInputBatches(connection)
        return false
    }

    internal func EndInputBatches(connection GooInputConnection) {
        if disposed || batchConnection != connection {
            return
        }
        batchConnection = nil
        batchDepth = 0
        if !editorPending {
            return
        }
        let editor = pendingEditor
        pendingEditor = nil
        editorPending = false
        OnEditorChanged(editor)
        if let value = editor {
            let scale = Window.UiScale
            SetImeArea(
                int32(value.CaretArea.X * scale),
                int32(value.CaretArea.Y * scale),
                SystemMath.Max(1, int32(SystemMath.Ceiling(value.CaretArea.Width * scale))),
                SystemMath.Max(1, int32(SystemMath.Ceiling(value.CaretArea.Height * scale)))
            )
        }
    }

    override prop AutofillType AutofillType -> if Input.Editor is {IsReadOnly: false} {
        AutofillType.Text
    } else {
        AutofillType.None
    }

    override prop AutofillValue AutofillValue? {
        get {
            return if let editor = Input.Editor {
                AutofillValue.ForText(editor.Text)
            } else {
                default(AutofillValue?)
            }
        }
    }

    override func Autofill(value AutofillValue?) {
        if !(value != nil && value.IsText == true) || Input.Editor is not{IsReadOnly: false} {
            return
        }
        Window.Input.Execute(TextCommand(TextCommandKind.SelectAll, "", false))
        Input.CommitText(value.TextValue?.ToString() ?? "")
    }

    internal func GetClipboardText() string {
        let clipboard = cast[Android.Content.ClipboardManager](Context!!.GetSystemService(Context.ClipboardService)!!)
        using let text ICharSequence? = clipboard.PrimaryClip?.GetItemAt(0)?.CoerceToTextFormatted(Context)
        if text == nil || text.Length() > ClipboardTransfer.MaxTextBytes {
            return ""
        }
        let value = text.ToString()
        return if ClipboardTransfer.TextFits(value) {
            value
        } else {
            ""
        }
    }

    internal func SetClipboardText(value string) {
        let clipboard = cast[Android.Content.ClipboardManager](Context!!.GetSystemService(Context.ClipboardService)!!)
        using let clip = ClipData.NewPlainText("Goo", value)
        clipboard.PrimaryClip = clip
    }

    protected override func Dispose(disposing bool) {
        if disposing && !disposed {
            lock wakeGate {
                disposed = true
                nativeOwners.Remove(Window)
                handler.RemoveCallbacksAndMessages(nil)
            }
            CancelLongPress()
            selectionHandles.Dispose()
            DismissSelectionActionMode()
            NativeContextMenu?.OwnerClosed()
            this.Window.EmbeddedPopupFactory = nil
            this.Window.PopupAvailableSize = nil
            this.Window.NativeMessageBox = nil
            this.Window.NativeContextMenu = nil
            this.Window.NavigationStateChanged = nil
            consumedKeys.Clear()
            hatX = 0
            hatY = 0
            Window.DismissChildPopups(PopupDismissReason.OwnerClosed)
            CancelFrames()
            Clipboard.Dispose()
            Input.EditorChanged -= OnEditorChanged
            audioFocus.Dispose()
            perfHint.Dispose()
            wakeRunnable.Dispose()
            idleFrameRateRunnable.Dispose()
            longPressRunnable.Dispose()
            selectionActionCallback.Dispose()
            lastCaretRect.Dispose()
            lastSelStartRect.Dispose()
            lastSelEndRect.Dispose()
            UnregisterBackCallback()
            (backCallback as IDisposable?)?.Dispose()
            callbackContext.UnregisterComponentCallbacks(memoryCallbacks)
            memoryCallbacks.Dispose()
            Context!!.ContentResolver!!.UnregisterContentObserver(preferenceObserver)
            preferenceObserver.Dispose()
            IDisposable(accessibility).Dispose()
            EndTextInput()
            host.Dispose()
            host.ReleaseSurface()
            Holder?.RemoveCallback(this)
            frameCallback.Dispose()
            scheduleFrame.Dispose()
            handler.Dispose()
        }
        base.Dispose(disposing)
    }

    private class PreferenceObserver(view GooView, handler Handler) : ContentObserver(handler) {
        override func OnChange(selfChange bool) {
            if !view.disposed {
                view.RefreshPreferences()
            }
        }
    }

    private class FrameCallback(view GooView) : Java.Lang.Object, Choreographer.IFrameCallback {
        func DoFrame(frameTimeNanos int64) -> view.DrawFrame(frameTimeNanos)
    }

    private class MemoryTrimCallbacks(view GooView) : Java.Lang.Object, IComponentCallbacks2 {
        func OnConfigurationChanged(newConfig Configuration) { }
        func OnLowMemory() -> view.HandleTrimMemory(int32(TrimMemory.Background))
        func OnTrimMemory(level TrimMemory) -> view.HandleTrimMemory(int32(level))
    }

    private class BackInvokedCallback(view GooView) : Java.Lang.Object, IOnBackInvokedCallback {
        func OnBackInvoked() -> view.HandleBackInvoked()
    }

    private class BackAnimationCallback(view GooView) : Java.Lang.Object, IOnBackAnimationCallback {
        func OnBackStarted(backEvent BackEvent) -> view.HandleBackProgress(backEvent)
        func OnBackProgressed(backEvent BackEvent) -> view.HandleBackProgress(backEvent)
        func OnBackCancelled() -> view.HandleBackCancelled()
        func OnBackInvoked() -> view.HandleBackInvoked()
    }

    private class SelectionActionCallback(view GooView) : ActionMode.Callback2 {
        override func OnCreateActionMode(mode ActionMode?, menu IMenu?) bool ->
            menu != nil && view.PopulateSelectionMenu(menu)
        override func OnPrepareActionMode(mode ActionMode?, menu IMenu?) bool ->
            menu != nil && view.PopulateSelectionMenu(menu)
        override func OnActionItemClicked(mode ActionMode?, item IMenuItem?) bool ->
            mode != nil && item != nil && view.HandleSelectionActionItem(mode, item.ItemId)
        override func OnDestroyActionMode(mode ActionMode?) ->
            view.OnSelectionActionModeDestroyed(mode)
        override func OnGetContentRect(mode ActionMode?, anchor Android.Views.View?, outRect AndroidRect?) {
            if let rect = outRect { view.FillSelectionContentRect(rect) }
        }
    }

    shared {
        private let nativeOwners ConditionalWeakTable[Goo.Window, GooView] = ConditionalWeakTable[Goo.Window, GooView]()
        internal func TryGetNativeOwner(window Goo.Window) GooView? -> if nativeOwners.TryGetValue(
            window,
            out var view
        ) &&
            !view.disposed &&
            view.resumed &&
            view.surfaceReady &&
            view.IsAttachedToWindow &&
            view
            .host
            .IsPresentationAttached {
            view
        } else {
            default(GooView?)
        }

        private func ResolveLogicalSize(pixelWidth int32, pixelHeight int32, density float32) (int32, int32) {
            if pixelWidth <= 0 || pixelHeight <= 0 {
                return (1, 1)
            }
            let d = float64(density)
            let baseW = SystemMath.Max(1, int32(SystemMath.Round(float64(pixelWidth) / d)))
            let baseH = SystemMath.Max(1, int32(SystemMath.Round(float64(pixelHeight) / d)))
            let covers = (w int32, h int32) -> {
                let scaled = float64(h) * float64(pixelWidth) / float64(w)
                return SystemMath.Round(scaled) >= scaled - 0.0005
            }
            if covers(baseW, baseH) { return (baseW, baseH) }
            if covers(baseW + 1, baseH) { return (baseW + 1, baseH) }
            if covers(baseW, baseH + 1) { return (baseW, baseH + 1) }
            if covers(baseW + 1, baseH + 1) { return (baseW + 1, baseH + 1) }
            if baseW > 1 && covers(baseW - 1, baseH) { return (baseW - 1, baseH) }
            return (baseW, baseH)
        }

        private func IsAllSelected(editor FocusedEditorSnapshot) bool ->
            editor.Text.Length > 0
                && SystemMath.Min(editor.SelectionStart, editor.SelectionEnd) == 0
                && SystemMath.Max(editor.SelectionStart, editor.SelectionEnd) == editor.Text.Length

        private func EditorConfiguration(editor FocusedEditorSnapshot?) int32 {
            return if let value = editor {
                (
                    if value.IsPassword {
                        1
                    } else {
                        0
                    }
                ) | (
                    if value.IsMultiline {
                        2
                    } else {
                        0
                    }
                ) | (
                    if value.IsReadOnly {
                        4
                    } else {
                        0
                    }
                )
            } else {
                0
            }
        }

        private func SameEditorOptions(left TextInputOptions?, right TextInputOptions?) bool -> object.ReferenceEquals(
            left,
            right
        ) ||
            left != nil &&
            right != nil &&
            left.Purpose == right.Purpose &&
            left.EnterAction == right.EnterAction &&
            left
            .AutofillHintValues
            .AsSpan()
            .SequenceEqual(right.AutofillHintValues)

        private func PointerButtonFrom(e MotionEvent) PointerButton {
            let action = e.ActionButton
            if action == MotionEventButtonState.Secondary || action == MotionEventButtonState.StylusPrimary {
                return PointerButton.Secondary
            }
            if action == MotionEventButtonState.Tertiary {
                return PointerButton.Middle
            }
            if action == MotionEventButtonState.Back {
                return PointerButton.Back
            }
            if action == MotionEventButtonState.Forward {
                return PointerButton.Forward
            }
            if action == MotionEventButtonState.Primary {
                return PointerButton.Primary
            }
            let state = e.ButtonState
            if (state & (MotionEventButtonState.Secondary | MotionEventButtonState.StylusPrimary)) != 0 {
                return PointerButton.Secondary
            }
            if (state & MotionEventButtonState.Tertiary) != 0 {
                return PointerButton.Middle
            }
            if (state & MotionEventButtonState.Back) != 0 {
                return PointerButton.Back
            }
            if (state & MotionEventButtonState.Forward) != 0 {
                return PointerButton.Forward
            }
            return PointerButton.Primary
        }

        private func Device(tool MotionEventToolType) PointerDevice -> switch tool {
            case MotionEventToolType.Finger: PointerDevice.Touch
            case MotionEventToolType.Stylus or MotionEventToolType.Eraser: PointerDevice.Pen
            default: PointerDevice.Mouse
        }

        private func Modifiers(state MetaKeyStates) KeyModifiers -> KeyModifiers.FromFlags(
            (state & MetaKeyStates.AltOn) != 0,
            (state & MetaKeyStates.ShiftOn) != 0,
            (state & MetaKeyStates.CtrlOn) != 0,
            (state & MetaKeyStates.MetaOn) != 0
        )
    }
}
