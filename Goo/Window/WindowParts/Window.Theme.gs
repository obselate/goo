package Goo

import System

/// Describes one frame of a custom window theme overlay transition.
public struct ThemeTransitionFrame : IEquatable[ThemeTransitionFrame] {
  /// Creates a theme transition frame snapshot.
  /// @param outgoing The captured outgoing window image before the theme changed.
  /// @param size The current logical viewport size of the window.
  /// @param progress The simulation progress from 0 to 1 (springs may overshoot).
  public init(outgoing ImageSource, size LayoutSize, progress float64) {
    ArgumentNullException.ThrowIfNull(outgoing, "outgoing")
    Outgoing = outgoing
    Size = size
    Progress = progress
  }

  /// Gets the captured outgoing window image before the theme changed.
  public prop Outgoing ImageSource { get; }
  /// Gets the current logical viewport size of the window.
  public prop Size LayoutSize { get; }
  /// Gets the simulation progress, starting at 0 and settling at 1.
  public prop Progress float64 { get; }

  /// Reports whether this frame equals another.
  public func Equals(other ThemeTransitionFrame) bool ->
    Object.Equals(Outgoing, other.Outgoing) && Size == other.Size && Progress.Equals(other.Progress)
  /// Reports whether this frame equals another object.
  public override func Equals(obj object?) bool ->
    obj is ThemeTransitionFrame other ? Equals(other) : false
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Outgoing, Size, Progress)
}

/// Reports whether two theme transition frames are equal.
public func (left ThemeTransitionFrame) operator == (right ThemeTransitionFrame) bool -> left.Equals(right)
/// Reports whether two theme transition frames differ.
public func (left ThemeTransitionFrame) operator != (right ThemeTransitionFrame) bool -> !left.Equals(right)

private sealed class WinSubThemeParticle(owner Window) : MotionParticle {
  private var sim Simulation?
  private var startTime float64
  private var active bool
  private var onStep Func[float64, bool]?
  private var onComplete Action?
  private var onCancel Action?

  internal func Start(factory (float64, float64, float64) -> Simulation, pump MotionPump,
    step Func[float64, bool], complete Action?, cancel Action?, runInitial bool = false) {
    let s = factory(0.0, 1.0, 0.0)
    WinSubCheck(!Object.ReferenceEquals(s, nil), "ThemeTransition simulation factory returned nil")
    sim = s
    startTime = pump.Now
    onStep = step
    onComplete = complete
    onCancel = cancel
    if s.Done(TimeSpan.Zero) { finish(true) }
    else if runInitial && !step(s.Position(TimeSpan.Zero)) { finish(false) }
    else {
      active = true
      pump.Register(this)
    }
  }

  internal func Cancel() -> finish(false)

  private func finish(completed bool) {
    let cb = completed ? onComplete : onCancel
    active = false
    sim = nil
    onStep = nil
    onComplete = nil
    onCancel = nil
    registrationPump?.Deregister(this)
    cb?.Invoke()
  }

  internal override func Tick(now float64) bool {
    if !active { return false }
    guard let s = sim, let step = onStep else {
      finish(false)
      return false
    }
    let scale = Motion.TimeScale
    let elapsed = secondsToTimeSpan(Math.Max(0.0, (now - startTime) * scale))
    if owner.Preferences.ReducedMotion == true || scale <= 0.0 || s.Done(elapsed) {
      finish(true)
      return false
    }
    if step(s.Position(elapsed)) { return true }
    finish(false)
    return false
  }

  internal override func RequestsFrame() bool -> active
  internal override func Dispose() -> finish(false)
  internal override func Bind(pump MotionPump) { }
}

private struct WinSubPendingOverlay {
  internal var Active bool
  internal var Theme Theme?
  internal var Transition ((float64, float64, float64) -> Simulation)?
  internal var Builder ((ThemeTransitionFrame) -> Blob?)?
}

private func clearOverlayInteraction(n Node) {
  n.HitTestSelf = false
  n.Focusable = false
  n.TabStop = false
  for child in n.Children { clearOverlayInteraction(child) }
}

/// Hosts a Goo tree on one process-wide UI thread.
/// After Open or Attach, only RequestClose is safe from another thread. Use Application.Post or Application.InvokeAsync to marshal work to the UI thread.
/// Each instance has one lifetime. Create a new Window after closing.
/// A Cell or retained builder that reads a property in Build rebuilds when that property changes.
/// Event handlers and timers rebuild the Cell that adds them, except MetricsChanged and FramePresented handlers.
public partial class Window {
  private var declaredTheme Theme?
  private var effectiveTheme Theme?
  private var themeMode ThemeMode?
  private var themeTransition ((float64, float64, float64) -> Simulation)?
  private var themeTransitionOverlay ((ThemeTransitionFrame) -> Blob?)?
  private var themeColorParticle WinSubThemeParticle?
  private var themeOverlayParticle WinSubThemeParticle?
  internal var themeOverlayPortal Node?
  private var pendingOverlay WinSubPendingOverlay
  private var themeVariantEpoch int32

  /// Gets the window's resolved active theme, or nil when unthemed.
  public prop EffectiveTheme Theme? { get -> ui("Window.EffectiveTheme", track(&tracked.Theme, effectiveTheme)) }
  internal prop EffectiveThemeInternal Theme? { get -> effectiveTheme }
  internal prop ThemeModeInternal ThemeMode { get -> themeMode ?? Owner?.ThemeModeInternal ?? ThemeMode.System }
  private prop SourceTheme Theme? { get -> declaredTheme ?? Owner?.SourceTheme }
  // A popup is part of the surface of its owner, so the box styles of the owner's Theme do not paint its root.
  internal prop TakesOnlyInheritedStyles bool { get -> popup != nil && declaredTheme == nil }
  internal prop PortalRoot Node { get -> portalRoot }

  internal func ConfigureNodeLayoutTransition(n Node, value LayoutTransition?) {
    if !sameLayoutTransition(LayoutTransitions.Value(n), value) {
      LayoutTransitions.Configure(n, value, motionPump, hooks.RetainedInvalidation)
    }
  }

  internal func themeOverlayCapturePending() bool -> pendingOverlay.Active && capture.Owner == CapTheme

  /// Gets or sets the window-wide cascading theme. Nil uses the Theme of the Owner, or blank-slate defaults without one.
  /// It fills only the window colors, Backdrop and ContentUnderTitlebar that the application did not set.
  /// Changing this property uses ThemeTransition (and ThemeTransitionOverlay when set), or cuts immediately when nil.
  public prop Theme Theme? {
    get -> Follow(declaredTheme) set(v) -> SetTheme(v, themeTransition, themeTransitionOverlay)
  }

  /// Gets or sets how this window resolves light and dark variants of Theme. The default is the mode of the Owner, or System without one.
  public prop ThemeMode ThemeMode {
    get -> Follow(ThemeModeInternal)
    set(v) {
      requireUiThread("Window.ThemeMode")
      WinSubRange(Enum.IsDefined[ThemeMode](v), "value")
      if themeMode == v { return }
      themeMode = v
      themeModeChanged()
    }
  }

  private func themeModeChanged() {
    SettingChanged()
    sdl?.SetFrameTheme(resolvedFrameTheme())
    refreshThemeForPreferences()
    if let children = family?.Children {
      for child in children { if child.themeMode == nil { child.themeModeChanged() } }
    }
  }

  /// Gets or sets the default simulation factory used when Theme or ThemeMode changes.
  /// Nil switches themes immediately in one frame.
  public prop ThemeTransition ((float64, float64, float64) -> Simulation)? {
    get -> Follow(themeTransition) set(v) -> setField("Window.ThemeTransition", ref themeTransition, v)
  }

  /// Gets or sets an optional custom overlay builder for window theme transitions.
  /// When both ThemeTransition and ThemeTransitionOverlay are non-nil, Goo captures the outgoing
  /// window frame, applies the new theme immediately underneath, and renders the returned Blob
  /// above the scene for each Simulation step until Done.
  public prop ThemeTransitionOverlay ((ThemeTransitionFrame) -> Blob?)? {
    get -> Follow(themeTransitionOverlay)
    set(v) -> setField("Window.ThemeTransitionOverlay", ref themeTransitionOverlay, v)
  }

  /// Applies a window theme using an explicit one-shot simulation override.
  /// Pass nil for transition to force an immediate cut.
  /// @param theme The theme to apply, or nil to use the Theme of the Owner or none.
  /// @param transition The simulation factory for this switch, or nil for an immediate cut.
  public func SetTheme(theme Theme?, transition ((float64, float64, float64) -> Simulation)?) ->
    SetTheme(theme, transition, transition != nil ? themeTransitionOverlay : nil)

  /// Applies a window theme using explicit one-shot simulation and custom overlay overrides.
  /// Pass nil for transition to force an immediate cut, or nil for overlay to interpolate styles in place.
  /// @param theme The theme to apply, or nil to use the Theme of the Owner or none.
  /// @param transition The simulation factory for this switch, or nil for an immediate cut.
  /// @param overlay The custom overlay builder for this switch, or nil for in-place style interpolation.
  public func SetTheme(theme Theme?, transition ((float64, float64, float64) -> Simulation)?,
    overlay ((ThemeTransitionFrame) -> Blob?)?) {
    requireUiThread("Window.SetTheme")
    theme?.FreezeStyle(typeof(Window))
    let changed = !Object.ReferenceEquals(declaredTheme, theme)
    declaredTheme = theme
    if !changed && Object.ReferenceEquals(effectiveTheme, SourceTheme?.ResolveFor(this))
      && !pendingOverlay.Active { return }
    SettingChanged()
    applySourceTheme(transition, overlay)
  }

  private func applySourceTheme(transition ((float64, float64, float64) -> Simulation)?,
    overlay ((ThemeTransitionFrame) -> Blob?)?) {
    applyThemeResolved(SourceTheme, transition, overlay, false)
    if let children = family?.Children {
      for child in children {
        if child.declaredTheme == nil { child.applySourceTheme(child.themeTransition, child.themeTransitionOverlay) }
      }
    }
  }

  internal func refreshThemeForPreferences() {
    themeVariantEpoch++
    Theme.ThemeVariantEpochKey.Set(this, themeVariantEpoch)
    let source = SourceTheme
    if source != nil || node != nil { applyThemeResolved(source, themeTransition, themeTransitionOverlay, true) }
  }

  internal func RegisterThemeFonts(source Theme?) {
    guard let list = source?.RawFonts else { return }
    for font in list { FontRegistry.Register(font) }
  }

  private func cancelPendingThemeOverlayCapture() {
    pendingOverlay = WinSubPendingOverlay{}
    if capture.Owner != CapTheme { return }
    if windowTarget?.PollCapture() == CapDone { windowTarget?.TakeCaptureResult() }
    resetCapture()
  }

  internal func updateThemeOverlayPortal(snapshot ImageSource, progress float64,
    builder (ThemeTransitionFrame) -> Blob?) bool {
    let vw = LayoutWidth > 0.0F ? float64(LayoutWidth) : float64(width)
    let vh = LayoutHeight > 0.0F ? float64(LayoutHeight) : float64(height)
    guard let content = builder(ThemeTransitionFrame(snapshot, LayoutSize(vw, vh), progress)) else {
      return false
    }
    let wrapper = Portal{
      ZIndex: Int32.MaxValue, Width: Length.Percent(100.0), Height: Length.Percent(100.0),
      Children: []Blob{ content },
    }
    wrapper.Freeze()
    let rec = makeReconciler()
    themeOverlayPortal = themeOverlayPortal != nil
      ? rec.Diff(themeOverlayPortal!!, wrapper) : rec.Mount(wrapper)
    rec.FlushStyles()
    if let ov = themeOverlayPortal { clearOverlayInteraction(ov) }
    Portals.Sync(node, portalRoot, themeOverlayPortal)
    layout.MarkStructureDirty()
    if let rn = node && LayoutWidth > 0.0F && LayoutHeight > 0.0F {
      layout.Calculate(rn, portalRoot, LayoutWidth, LayoutHeight)
      layout.RefreshRects(rn, portalRoot)
    }
    resolver.VisualDirty = true
    wakeRender()
    return true
  }

  internal func clearThemeOverlayPortal() {
    guard let existing = themeOverlayPortal else { return }
    themeOverlayPortal = nil
    Portals.Sync(node, portalRoot, nil)
    NodeLifecycle.DisposeTree(existing)
    layout.MarkStructureDirty()
    resolver.VisualDirty = true
    wakeRender()
  }

  private func startThemeOverlay(snap ImageSource, theme Theme?,
    factory (float64, float64, float64) -> Simulation, builder (ThemeTransitionFrame) -> Blob?,
    refreshSubtrees bool) {
    themeOverlayParticle?.Cancel()
    applyThemeImmediateOrLerp(theme, nil, refreshSubtrees)
    (themeOverlayParticle ??= WinSubThemeParticle(this)).Start(factory, motionPump,
      progress -> updateThemeOverlayPortal(snap, progress, builder),
      clearThemeOverlayPortal, clearThemeOverlayPortal, true)
  }

  internal func completePendingThemeOverlayCapture() {
    let p = pendingOverlay
    pendingOverlay = WinSubPendingOverlay{}
    let captured = takeThemeTransitionCapture()
    if captured == nil || p.Transition == nil || p.Builder == nil || node == nil
      || preferences.ReducedMotion == true || Motion.TimeScale <= 0.0 {
      applyThemeImmediateOrLerp(p.Theme, nil, false)
    } else { startThemeOverlay(captured.ToImageSource(), p.Theme, p.Transition!!, p.Builder!!, false) }
    if node != nil { UpdateTree(0.0) }
  }

  private func canAnimateTheme(transition ((float64, float64, float64) -> Simulation)?) bool ->
    node != nil && transition != nil && preferences.ReducedMotion != true && Motion.TimeScale > 0.0

  private func refreshSubtreeThemeVariants(transition ((float64, float64, float64) -> Simulation)?) {
    guard let rn = node else { return }
    let anim = canAnimateTheme(transition)
    if resolver.ApplySubtreeThemeVariants(rn, !anim, anim ? ThemeSimulationDriver(transition!!) : nil) {
      dirtyRender()
    }
  }

  private func applyThemeResolved(nextDeclared Theme?,
    transition ((float64, float64, float64) -> Simulation)?,
    overlay ((ThemeTransitionFrame) -> Blob?)?, refreshSubtreesWhenUnchanged bool) {
    if Object.ReferenceEquals(effectiveTheme, nextDeclared?.ResolveFor(this)) && !pendingOverlay.Active {
      if refreshSubtreesWhenUnchanged { refreshSubtreeThemeVariants(transition) }
      return
    }
    if canAnimateTheme(transition) && overlay != nil {
      if let target = windowTarget {
        let reuse = pendingOverlay.Active && capture.Owner == CapTheme
        if reuse || (capture.Owner == CapNone && startCapture(target, CapTheme) == CapReqOk) {
          pendingOverlay = WinSubPendingOverlay{Active: true, Theme: nextDeclared,
            Transition: transition, Builder: overlay}
          if !reuse { wakeRender() }
          return
        }
      } else {
        let ch = (v float32) -> uint8(Math.Clamp(MathF.Round(v * background.A01 * 255.0F), 0.0F, 255.0F))
        let snap = ImageSource.Adopt(1, 1,
          []uint8{ ch(background.R01), ch(background.G01), ch(background.B01), background.A })
        cancelPendingThemeOverlayCapture()
        startThemeOverlay(snap, nextDeclared, transition!!, overlay, refreshSubtreesWhenUnchanged)
        return
      }
    }
    cancelPendingThemeOverlayCapture()
    themeOverlayParticle?.Cancel()
    applyThemeImmediateOrLerp(nextDeclared, transition, refreshSubtreesWhenUnchanged)
  }

  private func applyThemeColors(themeBackground Color, themeForeground Color) ->
    applyColors(ownBackground ? background : themeBackground, ownForeground ? foreground : themeForeground)

  private func applyThemeImmediateOrLerp(nextDeclared Theme?,
    transition ((float64, float64, float64) -> Simulation)?, refreshSubtreesWhenUnchanged bool) {
    let nextEff = nextDeclared?.ResolveFor(this)
    if Object.ReferenceEquals(effectiveTheme, nextEff) {
      if refreshSubtreesWhenUnchanged { refreshSubtreeThemeVariants(transition) }
      return
    }
    effectiveTheme = nextEff
    tracked.Theme?.Sync(nextEff)
    Theme.ThemeContextKey.Set(this, nextEff)
    RegisterThemeFonts(nextDeclared)
    if !Object.ReferenceEquals(nextEff, nextDeclared) { RegisterThemeFonts(nextEff) }
    if !ownContentUnderTitlebar { applyContentUnderTitlebar(nextEff?.ContentUnderTitlebar ?? false) }
    if !ownBackdropFallback { applyBackdropFallback(nextEff?.BackdropFallbackColor ?? Color.Black) }
    let bd = ownBackdrop ? backdrop : (nextEff?.Backdrop ?? WindowBackdrop.Opaque)
    let canBlur = sdl != nil ? (sdl!!.Transparent && IsTransparent) : (!IsOpen || IsTransparent)
    let fallbackOpaqueBg = !ownBackdrop && (bd is WindowBackdrop.Blurred or WindowBackdrop.Mica) && !canBlur
    applyBackdrop(fallbackOpaqueBg ? WindowBackdrop.Opaque : bd)
    var targetBg = nextEff?.BackgroundColor ?? Color.White
    let targetFg = nextEff?.Color ?? Color.Black
    if fallbackOpaqueBg {
      targetBg = (ownBackdropFallback ? backdropFallbackColor : nextEff?.BackdropFallbackColor)
        ?? (targetBg.A < uint8(255) ? targetBg.WithOpacity(1.0) : targetBg)
    }
    if !canAnimateTheme(transition) {
      themeColorParticle?.Cancel()
      applyThemeColors(targetBg, targetFg)
      if let rn = node {
        resolver.ApplyThemeChange(rn, true, nil)
        dirtyRender()
      }
      return
    }
    let factory = transition!!
    if background != targetBg || foreground != targetFg {
      let fromBg = background
      let fromFg = foreground
      (themeColorParticle ??= WinSubThemeParticle(this)).Start(factory, motionPump, p -> {
        let t = float32(p)
        applyThemeColors(interpolateStyleColor(fromBg, targetBg, t), interpolateStyleColor(fromFg, targetFg, t))
        return true
      }, () -> applyThemeColors(targetBg, targetFg), nil)
    } else { themeColorParticle?.Cancel() }
    if let rn = node { resolver.ApplyThemeChange(rn, false, ThemeSimulationDriver(factory)) }
    dirtyRender()
  }
}
