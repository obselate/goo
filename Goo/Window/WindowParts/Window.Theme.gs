package Goo

import System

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

public partial class Window {
  private var declaredTheme Theme?
  private var effectiveTheme Theme?
  private var themeMode ThemeMode = ThemeMode.System
  private var themeTransition ((float64, float64, float64) -> Simulation)?
  private var themeColorParticle WindowThemeMotionParticle?

  internal prop EffectiveTheme Theme? { get -> effectiveTheme }

  internal func ConfigureNodeLayoutTransition(n Node, value LayoutTransition?) {
    if !sameLayoutTransition(LayoutTransitions.Value(n), value) {
      LayoutTransitions.Configure(n, value, motionPump, retainedInvalidationHook)
    }
  }

  /// Gets or sets the window-wide cascading theme. Nil restores blank-slate defaults.
  /// Changing this property uses ThemeTransition when set, or cuts immediately when nil.
  public prop Theme Theme? {
    get -> declaredTheme
    set(value) {
      requireUiThread("Window.Theme")
      SetTheme(value, themeTransition)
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
      if declaredTheme != nil || node != nil {
        applyThemeResolved(declaredTheme, themeTransition, true)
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

  /// Applies a window theme using an explicit one-shot transition override without changing ThemeTransition.
  /// Pass nil for transition to force an immediate cut.
  /// @param theme The theme to apply, or nil to clear theming.
  /// @param transition The simulation factory for this switch, or nil for an immediate cut.
  public func SetTheme(theme Theme?, transition ((float64, float64, float64) -> Simulation)?) {
    requireUiThread("Window.SetTheme")
    if let next = theme { next.FreezeStyle(typeof(Window)) }
    let sameDeclared = Object.ReferenceEquals(declaredTheme, theme)
    let nextEffective = theme?.ResolveVariant(themeMode, preferences.Theme, preferences.HighContrast == true)
    if sameDeclared && Object.ReferenceEquals(effectiveTheme, nextEffective) { return }
    declaredTheme = theme
    applyThemeResolved(theme, transition, false)
  }

  internal func refreshThemeForPreferences() {
    if declaredTheme == nil && node == nil { return }
    applyThemeResolved(declaredTheme, themeTransition, true)
  }

  private func registerThemeFonts(source Theme?) {
    guard let list = source?.RawFonts else { return }
    for font in list { FontRegistry.Register(font) }
  }

  private func applyThemeResolved(nextDeclared Theme?,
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
