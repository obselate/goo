package Goo

import System

/// Selects how the window surface composites behind rendered Goo content.
public enum WindowBackdrop {
  /// Renders an opaque window surface.
  Opaque;
  /// Requests per-pixel transparency without native compositor blur.
  Transparent;
  /// Requests per-pixel transparency with native compositor blur behind the window.
  Blurred;
}

internal enum WindowsBackdropMaterial {
  Acrylic;
  Automatic;
  Mica;
  MicaAlt;
}

internal data struct WindowsBackdropOptions {
  private var material WindowsBackdropMaterial

  internal prop Material WindowsBackdropMaterial {
    get -> material
    init -> material = value
  }
}

internal enum MacOSBackdropMaterial {
  UnderWindowBackground;
  Titlebar = 3;
  Selection = 4;
  Menu = 5;
  Popover = 6;
  Sidebar = 7;
  HeaderView = 10;
  Sheet = 11;
  WindowBackground = 12;
  HudWindow = 13;
  FullScreenUI = 15;
  ToolTip = 17;
  ContentBackground = 18;
  UnderPageBackground = 22;
}

internal enum MacOSBackdropState {
  FollowWindow;
  Active;
  Inactive;
}

internal data struct MacOSBackdropOptions {
  private var material MacOSBackdropMaterial
  private var state MacOSBackdropState
  private var emphasized bool

  internal prop Material MacOSBackdropMaterial { get -> material init -> material = value }
  internal prop State MacOSBackdropState { get -> state init -> state = value }
  internal prop Emphasized bool { get -> emphasized init -> emphasized = value }
}

internal data struct WaylandBackdropOptions {
  private var region ElementRect?
  private var cornerRadius float64

  internal prop CornerRadius float64 { get -> cornerRadius init -> cornerRadius = value }
  internal prop Region ElementRect? { get -> region init -> region = value }
}

/// Configures native desktop materials independently of widget shader effects.
public partial class Window {
  private var backdrop WindowBackdrop
  private var backdropFallbackColor Color = Color.Black
  private var contentUnderTitlebar bool

  internal func resolvedFrameTheme() SystemTheme -> switch themeMode {
    case ThemeMode.Light: SystemTheme.Light
    case ThemeMode.Dark: SystemTheme.Dark
    case _: SystemTheme.Unknown
  }

  internal func syncFrameTheme() {
    if let native = host as SdlHost? {
      native.SetFrameTheme(resolvedFrameTheme())
    }
  }

  /// Gets or sets whether macOS content extends under the transparent titlebar. Defaults to false.
  /// Keeps native window controls. Other platforms ignore it.
  public prop ContentUnderTitlebar bool {
    get -> contentUnderTitlebar
    set(value) {
      requireUiThread("Window.ContentUnderTitlebar")
      if contentUnderTitlebar == value { return }
      contentUnderTitlebar = value
      if let native = host as SdlHost? { native.SetContentUnderTitlebar(value) }
      requestRender()
    }
  }

  /// Gets the macOS window controls' bounds in top-left window logical pixels, including titlebar height.
  /// Returns nil without overlapping native controls, including fullscreen and other platforms.
  public prop TitlebarControlsRect ElementRect? {
    get -> TrackWindowValue(&trackedTitlebarControlsRect, (host as SdlHost?)?.TitlebarControlsRect)
  }

  /// Gets the reactive safe-area insets (system bars, notches, cutouts) in layout pixels.
  /// Reading this property in Build subscribes the owning Cell to changes.
  public prop SafeAreaInsets Edges {
    get -> TrackWindowValue(&trackedSafeAreaInsets, currentSafeAreaInsets())
  }

  /// Gets the reactive software-keyboard (IME) insets in layout pixels.
  /// Reading this property in Build subscribes the owning Cell to changes.
  public prop KeyboardInsets Edges {
    get -> TrackWindowValue(&trackedKeyboardInsets, currentKeyboardInsets())
  }

  private func currentSafeAreaInsets() Edges {
    if let embedded = embeddedHost { return scaleHostEdges(embedded.SafeAreaInsets, EffectiveUiScale) }
    if let sdl = host as SdlHost? { return scaleHostEdges(sdl.SafeAreaInsets, NativeScale) }
    return Edges(0)
  }

  private func currentKeyboardInsets() Edges {
    if let embedded = embeddedHost { return scaleHostEdges(embedded.KeyboardInsets, EffectiveUiScale) }
    return Edges(0)
  }

  private func scaleHostEdges(raw Edges, scale float64) Edges {
    let divisor = if Double.IsFinite(scale) && scale > 0.0 { scale } else { 1.0 }
    let top = if raw.HasTop && raw.Top.Unit == LengthUnit.Px { Length.Px(float64(raw.Top.Value) / divisor) } else if raw.HasTop { raw.Top } else { Length.Px(0) }
    let right = if raw.HasRight && raw.Right.Unit == LengthUnit.Px { Length.Px(float64(raw.Right.Value) / divisor) } else if raw.HasRight { raw.Right } else { Length.Px(0) }
    let bottom = if raw.HasBottom && raw.Bottom.Unit == LengthUnit.Px { Length.Px(float64(raw.Bottom.Value) / divisor) } else if raw.HasBottom { raw.Bottom } else { Length.Px(0) }
    let left = if raw.HasLeft && raw.Left.Unit == LengthUnit.Px { Length.Px(float64(raw.Left.Value) / divisor) } else if raw.HasLeft { raw.Left } else { Length.Px(0) }
    return Edges(top, right, bottom, left)
  }

  internal func SyncEmbeddedInsets() {
    trackedSafeAreaInsets?.Sync(currentSafeAreaInsets())
    trackedKeyboardInsets?.Sync(currentKeyboardInsets())
    requestRender()
  }

  /// Gets or sets the window surface compositing mode. Transparent and Blurred request per-pixel alpha at Open.
  /// Native policy controls blur appearance. Unsupported hosts or opaque surfaces fall back to BackdropFallbackColor.
  public prop Backdrop WindowBackdrop {
    get -> backdrop
    set(value) {
      requireUiThread("Window.Backdrop")
      if value != WindowBackdrop.Opaque && value != WindowBackdrop.Transparent && value != WindowBackdrop.Blurred {
        throw ArgumentOutOfRangeException("value")
      }
      if backdrop == value { return }
      if let native = host as SdlHost? {
        if value == WindowBackdrop.Blurred && native.Transparent {
          native.SetBackdrop(true, WindowsBackdropOptions{}, MacOSBackdropOptions{}, WaylandBackdropOptions{})
        } else {
          native.SetBackdrop(false, WindowsBackdropOptions{}, MacOSBackdropOptions{}, WaylandBackdropOptions{})
        }
      }
      backdrop = value
      requestRender()
    }
  }

  /// Reports whether the open native host accepts blur and advertises support.
  /// The compositor can still vary or suppress its material according to system policy.
  public prop BackdropAvailable bool {
    get -> IsTransparent && backdrop == WindowBackdrop.Blurred
      && (host as SdlHost?)?.BackdropAvailable == true
  }

  /// Gets or sets the opaque window background used when requested blur is unavailable.
  /// Defaults to black. Foreground content is rendered over this color normally.
  public prop BackdropFallbackColor Color {
    get -> backdropFallbackColor
    set(value) {
      requireUiThread("Window.BackdropFallbackColor")
      if value.A != uint8(255) { throw ArgumentException("Backdrop fallback must be opaque", "value") }
      if backdropFallbackColor == value { return }
      backdropFallbackColor = value
      requestRender()
    }
  }

  private prop RenderBackground Color {
    get -> if backdrop == WindowBackdrop.Blurred && !BackdropAvailable {
      backdropFallbackColor
    } else if backdrop == WindowBackdrop.Opaque && IsTransparent && Background.A < uint8(255) {
      Background.WithOpacity(1.0)
    } else {
      Background
    }
  }
}
