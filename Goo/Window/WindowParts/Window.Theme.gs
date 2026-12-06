package Goo

import System

/// Describes one frame of a custom window theme overlay transition.
public data struct ThemeTransitionFrame {
  private let outgoing ImageSource
  private let size LayoutSize
  private let progress float64

  /// Creates a theme transition frame snapshot.
  /// @param outgoing The captured outgoing window image before the theme changed.
  /// @param size The current logical viewport size of the window.
  /// @param progress The simulation progress from 0 to 1 (springs may overshoot).
  public init(outgoing ImageSource, size LayoutSize, progress float64) {
    if Object.ReferenceEquals(outgoing, nil) { throw ArgumentNullException("outgoing") }
    this.outgoing = outgoing
    this.size = size
    this.progress = progress
  }

  /// Gets the captured outgoing window image before the theme changed.
  public prop Outgoing ImageSource { get -> outgoing }
  /// Gets the current logical viewport size of the window.
  public prop Size LayoutSize { get -> size }
  /// Gets the simulation progress, starting at 0 and settling at 1.
  public prop Progress float64 { get -> progress }
}

internal sealed class WindowThemeMotionParticle : MotionParticle {
  private let owner Window
  private var fromBg Color
  private var toBg Color
  private var fromFg Color
  private var toFg Color
  private var simulation Simulation?
  private var startTime float64
  private var active bool

  internal init(owner Window) {
    this.owner = owner
  }

  internal func Start(fromBg Color, toBg Color, fromFg Color, toFg Color,
    factory (float64, float64, float64) -> Simulation, pump MotionPump) {
    let sim = factory(0.0, 1.0, 0.0)
    if Object.ReferenceEquals(sim, nil) {
      throw InvalidOperationException("ThemeTransition simulation factory returned nil")
    }
    this.fromBg = fromBg
    this.toBg = toBg
    this.fromFg = fromFg
    this.toFg = toFg
    simulation = sim
    startTime = pump.Now
    if sim.Done(0.0) {
      Cancel()
      owner.SetColors(toBg, toFg)
      return
    }
    active = true
    pump.Register(this)
  }

  internal func Cancel() {
    active = false
    simulation = nil
    registrationPump?.Deregister(this)
  }

  internal override func Tick(now float64) bool {
    if !active { return false }
    guard let sim = simulation else {
      active = false
      return false
    }
    let scale = Motion.TimeScale
    let reduced = owner.Preferences.ReducedMotion == true
    let elapsed = Math.Max(0.0, (now - startTime) * scale)
    if reduced || scale <= 0.0 || sim.Done(elapsed) {
      active = false
      simulation = nil
      owner.SetColors(toBg, toFg)
      return false
    }
    let progress = sim.Position(elapsed)
    owner.SetColors(lerpThemeColor(fromBg, toBg, progress), lerpThemeColor(fromFg, toFg, progress))
    return true
  }

  internal override func RequestsFrame() bool -> active
  internal override func Dispose() { Cancel() }
  internal override func Bind(pump MotionPump) { }
}

internal sealed class WindowThemeOverlayParticle : MotionParticle {
  private let owner Window
  private var snapshot ImageSource?
  private var simulation Simulation?
  private var builder ((ThemeTransitionFrame) -> Blob?)?
  private var startTime float64
  private var active bool

  internal init(owner Window) {
    this.owner = owner
  }

  internal func Start(snapshot ImageSource, factory (float64, float64, float64) -> Simulation,
    builder (ThemeTransitionFrame) -> Blob?, pump MotionPump) {
    let sim = factory(0.0, 1.0, 0.0)
    if Object.ReferenceEquals(sim, nil) {
      throw InvalidOperationException("ThemeTransition simulation factory returned nil")
    }
    this.snapshot = snapshot
    simulation = sim
    this.builder = builder
    startTime = pump.Now
    if sim.Done(0.0) {
      Cancel()
      return
    }
    let initialProgress = sim.Position(0.0)
    if !owner.updateThemeOverlayPortal(snapshot, initialProgress, builder) {
      Cancel()
      return
    }
    active = true
    pump.Register(this)
  }

  internal func Cancel() {
    active = false
    simulation = nil
    snapshot = nil
    builder = nil
    registrationPump?.Deregister(this)
    owner.clearThemeOverlayPortal()
  }

  internal override func Tick(now float64) bool {
    if !active { return false }
    guard let sim = simulation, let img = snapshot, let fn = builder else {
      Cancel()
      return false
    }
    let scale = Motion.TimeScale
    let reduced = owner.Preferences.ReducedMotion == true
    let elapsed = Math.Max(0.0, (now - startTime) * scale)
    if reduced || scale <= 0.0 || sim.Done(elapsed) {
      Cancel()
      return false
    }
    let progress = sim.Position(elapsed)
    if !owner.updateThemeOverlayPortal(img, progress, fn) {
      Cancel()
      return false
    }
    return true
  }

  internal override func RequestsFrame() bool -> active
  internal override func Dispose() { Cancel() }
  internal override func Bind(pump MotionPump) { }
}

internal func lerpThemeColor(from Color, to Color, progress float64) Color {
  let t = float32(progress)
  let fromWeight = from.A * (1.0F - t)
  let toWeight = to.A * t
  let alpha = Math.Clamp(fromWeight + toWeight, 0.0F, 1.0F)
  if alpha <= 0.0F {
    return Color.FromNormalized(
      Math.Clamp(from.R + (to.R - from.R) * t, 0.0F, 1.0F),
      Math.Clamp(from.G + (to.G - from.G) * t, 0.0F, 1.0F),
      Math.Clamp(from.B + (to.B - from.B) * t, 0.0F, 1.0F),
      0.0F)
  }
  return Color.FromNormalized(
    Math.Clamp((from.R * fromWeight + to.R * toWeight) / alpha, 0.0F, 1.0F),
    Math.Clamp((from.G * fromWeight + to.G * toWeight) / alpha, 0.0F, 1.0F),
    Math.Clamp((from.B * fromWeight + to.B * toWeight) / alpha, 0.0F, 1.0F),
    alpha)
}

private func clearOverlayInteraction(n Node) {
  n.HitTestSelf = false
  n.Focusable = false
  n.TabStop = false
  for i in 0 ... n.Children.Count {
    clearOverlayInteraction(n.Children[i])
  }
}

private func synthesizeSolidSnapshot(color Color) ImageSource {
  let a = float32(Math.Clamp(color.A, 0.0F, 1.0F))
  let r = uint8(Math.Clamp(MathF.Round(color.R * a * 255.0F), 0.0F, 255.0F))
  let g = uint8(Math.Clamp(MathF.Round(color.G * a * 255.0F), 0.0F, 255.0F))
  let b = uint8(Math.Clamp(MathF.Round(color.B * a * 255.0F), 0.0F, 255.0F))
  let alpha = uint8(Math.Clamp(MathF.Round(a * 255.0F), 0.0F, 255.0F))
  return ImageSource.Adopt(1, 1, []uint8{ r, g, b, alpha })
}

public partial class Window {
  private var declaredTheme Theme?
  private var effectiveTheme Theme?
  private var themeMode ThemeMode = ThemeMode.System
  private var themeTransition ((float64, float64, float64) -> Simulation)?
  private var themeTransitionOverlay ((ThemeTransitionFrame) -> Blob?)?
  private var themeColorParticle WindowThemeMotionParticle?
  private var themeOverlayParticle WindowThemeOverlayParticle?
  internal var themeOverlayPortal Node?
  private var pendingOverlayTheme Theme?
  private var pendingOverlayTransition ((float64, float64, float64) -> Simulation)?
  private var pendingOverlayBuilder ((ThemeTransitionFrame) -> Blob?)?
  private var hasPendingOverlayCapture bool
  private var themeVariantEpoch int32

  private func bumpThemeVariantEpoch() {
    themeVariantEpoch++
    Theme.ThemeVariantEpochKey.Set(this, themeVariantEpoch)
  }

  internal prop EffectiveTheme Theme? { get -> effectiveTheme }
  internal prop PortalRootForTest Node { get -> portalRoot }

  internal func ConfigureNodeLayoutTransition(n Node, value LayoutTransition?) {
    if !sameLayoutTransition(LayoutTransitions.Value(n), value) {
      LayoutTransitions.Configure(n, value, motionPump, retainedInvalidationHook)
    }
  }

  internal func themeOverlayCapturePending() bool ->
    hasPendingOverlayCapture && captureOwner == WindowCaptureOwner.ThemeTransition

  /// Gets or sets the window-wide cascading theme. Nil restores blank-slate defaults.
  /// Changing this property uses ThemeTransition (and ThemeTransitionOverlay when set), or cuts immediately when nil.
  public prop Theme Theme? {
    get -> declaredTheme
    set(value) {
      requireUiThread("Window.Theme")
      SetTheme(value, themeTransition, themeTransitionOverlay)
    }
  }

  /// Gets or sets how this window resolves light and dark variants of Theme. Defaults to System.
  public prop ThemeMode ThemeMode {
    get -> themeMode
    set(value) {
      requireUiThread("Window.ThemeMode")
      if !Enum.IsDefined[ThemeMode](value) { throw ArgumentOutOfRangeException("value") }
      if themeMode == value { return }
      themeMode = value
      bumpThemeVariantEpoch()
      if declaredTheme != nil || node != nil {
        applyThemeResolved(declaredTheme, themeTransition, themeTransitionOverlay, true)
      }
    }
  }

  /// Gets or sets the default simulation factory used when Theme or ThemeMode changes.
  /// Nil switches themes immediately in one frame.
  public prop ThemeTransition ((float64, float64, float64) -> Simulation)? {
    get -> themeTransition
    set(value) {
      requireUiThread("Window.ThemeTransition")
      themeTransition = value
    }
  }

  /// Gets or sets an optional custom overlay builder for window theme transitions.
  /// When both ThemeTransition and ThemeTransitionOverlay are non-nil, Goo captures the outgoing
  /// window frame, applies the new theme immediately underneath, and renders the returned Blob
  /// above the scene for each Simulation step until Done.
  public prop ThemeTransitionOverlay ((ThemeTransitionFrame) -> Blob?)? {
    get -> themeTransitionOverlay
    set(value) {
      requireUiThread("Window.ThemeTransitionOverlay")
      themeTransitionOverlay = value
    }
  }

  /// Applies a window theme using an explicit one-shot transition override without changing ThemeTransition.
  /// Pass nil for transition to force an immediate cut.
  /// @param theme The theme to apply, or nil to clear theming.
  /// @param transition The simulation factory for this switch, or nil for an immediate cut.
  public func SetTheme(theme Theme?, transition ((float64, float64, float64) -> Simulation)?) ->
    SetTheme(theme, transition, transition != nil ? themeTransitionOverlay : nil)

  /// Applies a window theme using explicit one-shot simulation and custom overlay overrides.
  /// Pass nil for transition to force an immediate cut, or nil for overlay to interpolate styles in place.
  /// @param theme The theme to apply, or nil to clear theming.
  /// @param transition The simulation factory for this switch, or nil for an immediate cut.
  /// @param overlay The custom overlay builder for this switch, or nil for in-place style interpolation.
  public func SetTheme(theme Theme?, transition ((float64, float64, float64) -> Simulation)?,
    overlay ((ThemeTransitionFrame) -> Blob?)?) {
    requireUiThread("Window.SetTheme")
    if let next = theme { next.FreezeStyle(typeof(Window)) }
    let sameDeclared = Object.ReferenceEquals(declaredTheme, theme)
    let nextEffective = theme?.ResolveVariant(themeMode, preferences.Theme, preferences.HighContrast == true)
    if sameDeclared && Object.ReferenceEquals(effectiveTheme, nextEffective) && !hasPendingOverlayCapture { return }
    declaredTheme = theme
    applyThemeResolved(theme, transition, overlay, false)
  }

  internal func refreshThemeForPreferences() {
    bumpThemeVariantEpoch()
    if declaredTheme == nil && node == nil { return }
    applyThemeResolved(declaredTheme, themeTransition, themeTransitionOverlay, true)
  }

  private func registerThemeFonts(source Theme?) {
    guard let list = source?.RawFonts else { return }
    for font in list { FontRegistry.Register(font) }
  }

  private func cancelPendingThemeOverlayCapture() {
    hasPendingOverlayCapture = false
    pendingOverlayTheme = nil
    pendingOverlayTransition = nil
    pendingOverlayBuilder = nil
    if captureOwner == WindowCaptureOwner.ThemeTransition {
      if let target = windowTarget {
        if target.PollCapture() == WindowReadbackPollStatus.Complete { target.TakeCaptureResult() }
      }
      captureOwner = WindowCaptureOwner.None
      capturePending = false
      captureStatus = WindowReadbackPollStatus.NotReady
    }
  }

  internal func updateThemeOverlayPortal(snapshot ImageSource, progress float64,
    builder (ThemeTransitionFrame) -> Blob?) bool {
    let viewW = LayoutWidth > 0.0F ? float64(LayoutWidth) : float64(width)
    let viewH = LayoutHeight > 0.0F ? float64(LayoutHeight) : float64(height)
    guard let content = builder(ThemeTransitionFrame(snapshot, LayoutSize(viewW, viewH), progress)) else {
      return false
    }
    let wrapper = Portal{
      ZIndex: Int32.MaxValue,
      Width: Percent(100),
      Height: Percent(100),
      Children: []Blob{ content },
    }
    wrapper.Freeze()
    let rec = Reconciler{
      Owner: this,
      CellInvalidated: cellHook,
      ImageCompleted: imageCompletionHook,
      RetainedInvalidated: retainedInvalidationHook,
      Res: resolver,
      ChildScratch: childDiffScratch,
      DeferStyleFlush: true,
      Pump: motionPump,
    }
    if let existing = themeOverlayPortal {
      themeOverlayPortal = rec.Diff(existing, wrapper)
    } else {
      themeOverlayPortal = rec.Mount(wrapper)
    }
    rec.FlushStyles()
    if let overlayNode = themeOverlayPortal {
      clearOverlayInteraction(overlayNode)
    }
    Portals.Sync(node, portalRoot, themeOverlayPortal)
    layout.MarkPortalStructureDirty()
    if let rootNode = node {
      if LayoutWidth > 0.0F && LayoutHeight > 0.0F {
        layout.Calculate(rootNode, portalRoot, LayoutWidth, LayoutHeight)
        layout.RefreshRects(rootNode, portalRoot)
      }
    }
    resolver.VisualDirty = true
    requestRender()
    host?.Wake()
    return true
  }

  internal func clearThemeOverlayPortal() {
    guard let existing = themeOverlayPortal else { return }
    themeOverlayPortal = nil
    Portals.Sync(node, portalRoot, nil)
    NodeLifecycle.DisposeTree(existing)
    layout.MarkPortalStructureDirty()
    resolver.VisualDirty = true
    requestRender()
    host?.Wake()
  }

  internal func completePendingThemeOverlayCapture() {
    let targetDeclared = pendingOverlayTheme
    let factory = pendingOverlayTransition
    let builder = pendingOverlayBuilder
    hasPendingOverlayCapture = false
    pendingOverlayTheme = nil
    pendingOverlayTransition = nil
    pendingOverlayBuilder = nil

    let captured = takeThemeTransitionCapture()
    if captured == nil || factory == nil || builder == nil || node == nil
      || preferences.ReducedMotion == true || Motion.TimeScale <= 0.0 {
      applyThemeImmediateOrLerp(targetDeclared, nil, false)
      if node != nil { UpdateTree(0.0) }
      return
    }
    let snapshot = captured.ToImageSource()
    themeOverlayParticle?.Cancel()
    applyThemeImmediateOrLerp(targetDeclared, nil, false)
    themeOverlayParticle ??= WindowThemeOverlayParticle(this)
    themeOverlayParticle!!.Start(snapshot, factory, builder, motionPump)
    if node != nil { UpdateTree(0.0) }
  }

  private func applyThemeResolved(nextDeclared Theme?,
    transition ((float64, float64, float64) -> Simulation)?,
    overlay ((ThemeTransitionFrame) -> Blob?)?,
    refreshSubtreesWhenUnchanged bool) {
    let nextEffective = nextDeclared?.ResolveVariant(themeMode, preferences.Theme, preferences.HighContrast == true)
    let changedEffective = !Object.ReferenceEquals(effectiveTheme, nextEffective)
    if !changedEffective && !hasPendingOverlayCapture {
      if refreshSubtreesWhenUnchanged && node != nil {
        let useTransition = transition != nil && preferences.ReducedMotion != true && Motion.TimeScale > 0.0
        let driver = if useTransition { ThemeSimulationDriver(transition!!) } else { nil }
        if resolver.ApplySubtreeThemeVariants(node!!, !useTransition, driver) {
          requestReconcile()
          requestRender()
          host?.Wake()
        }
      }
      return
    }

    let canOverlay = node != nil && transition != nil && overlay != nil
      && preferences.ReducedMotion != true && Motion.TimeScale > 0.0
    if canOverlay {
      if let target = windowTarget {
        if hasPendingOverlayCapture && captureOwner == WindowCaptureOwner.ThemeTransition {
          pendingOverlayTheme = nextDeclared
          pendingOverlayTransition = transition
          pendingOverlayBuilder = overlay
          return
        }
        if captureOwner == WindowCaptureOwner.None {
          let status = startCapture(target, WindowCaptureOwner.ThemeTransition)
          if status == WindowReadbackRequestStatus.Accepted {
            hasPendingOverlayCapture = true
            pendingOverlayTheme = nextDeclared
            pendingOverlayTransition = transition
            pendingOverlayBuilder = overlay
            requestRender()
            host?.Wake()
            return
          }
        }
      } else {
        let snapshot = synthesizeSolidSnapshot(background)
        cancelPendingThemeOverlayCapture()
        themeOverlayParticle?.Cancel()
        applyThemeImmediateOrLerp(nextDeclared, nil, refreshSubtreesWhenUnchanged)
        themeOverlayParticle ??= WindowThemeOverlayParticle(this)
        themeOverlayParticle!!.Start(snapshot, transition!!, overlay!!, motionPump)
        return
      }
    }

    cancelPendingThemeOverlayCapture()
    themeOverlayParticle?.Cancel()
    applyThemeImmediateOrLerp(nextDeclared, transition, refreshSubtreesWhenUnchanged)
  }

  private func applyThemeImmediateOrLerp(nextDeclared Theme?,
    transition ((float64, float64, float64) -> Simulation)?,
    refreshSubtreesWhenUnchanged bool) {
    let nextEffective = nextDeclared?.ResolveVariant(themeMode, preferences.Theme, preferences.HighContrast == true)
    let changedEffective = !Object.ReferenceEquals(effectiveTheme, nextEffective)
    if !changedEffective {
      if refreshSubtreesWhenUnchanged && node != nil {
        let useTransition = transition != nil && preferences.ReducedMotion != true && Motion.TimeScale > 0.0
        let driver = if useTransition { ThemeSimulationDriver(transition!!) } else { nil }
        if resolver.ApplySubtreeThemeVariants(node!!, !useTransition, driver) {
          requestReconcile()
          requestRender()
          host?.Wake()
        }
      }
      return
    }
    effectiveTheme = nextEffective
    Theme.ThemeContextKey.Set(this, nextEffective)
    registerThemeFonts(nextDeclared)
    if !Object.ReferenceEquals(nextEffective, nextDeclared) { registerThemeFonts(nextEffective) }

    var fallbackOpaqueBg = false
    if let eff = nextEffective {
      if !IsOpen {
        if eff.Transparent == true || eff.Backdrop == WindowBackdrop.Blur {
          transparent = true
        }
      }
      if let ft = eff.FrameTheme { FrameTheme = ft }
      if let under = eff.ContentUnderTitlebar { ContentUnderTitlebar = under }
      if let fb = eff.BackdropFallbackColor { BackdropFallbackColor = fb }
      if let wb = eff.WindowsBackdrop { WindowsBackdrop = wb }
      if let mb = eff.MacOSBackdrop { MacOSBackdrop = mb }
      if let lb = eff.WaylandBackdrop { WaylandBackdrop = lb }
      if let bd = eff.Backdrop {
        let canBlur = if let native = host as SdlHost? { native.Transparent && IsTransparent } else { !IsOpen || IsTransparent }
        if bd == WindowBackdrop.Blur && !canBlur {
          fallbackOpaqueBg = true
          if backdrop != WindowBackdrop.None { Backdrop = WindowBackdrop.None }
        } else {
          Backdrop = bd
        }
      } else if backdrop != WindowBackdrop.None {
        Backdrop = WindowBackdrop.None
      }
    } else if backdrop != WindowBackdrop.None {
      Backdrop = WindowBackdrop.None
    }

    var targetBg = Color.White
    var targetFg = Color.Black
    if let eff = nextEffective {
      if eff.TryGetBackgroundColor(out var bg) { targetBg = bg }
      if eff.TryGetTextColor(out var fg) { targetFg = fg }
      if fallbackOpaqueBg {
        if let fb = eff.BackdropFallbackColor {
          targetBg = fb
        } else if targetBg.A < 1.0F {
          targetBg = targetBg.WithAlpha(1.0)
        }
      }
    }

    let canAnimate = node != nil && transition != nil
      && preferences.ReducedMotion != true && Motion.TimeScale > 0.0
    if !canAnimate {
      themeColorParticle?.Cancel()
      SetColors(targetBg, targetFg)
      if let rootNode = node {
        resolver.ApplyThemeChange(rootNode, true, nil)
        requestReconcile()
        requestRender()
        host?.Wake()
      }
      return
    }

    let factory = transition!!
    let driver = ThemeSimulationDriver(factory)
    if background != targetBg || foreground != targetFg {
      themeColorParticle ??= WindowThemeMotionParticle(this)
      themeColorParticle!!.Start(background, targetBg, foreground, targetFg, factory, motionPump)
    } else {
      themeColorParticle?.Cancel()
    }
    if let rootNode = node {
      resolver.ApplyThemeChange(rootNode, false, driver)
    }
    requestReconcile()
    requestRender()
    host?.Wake()
  }
}
