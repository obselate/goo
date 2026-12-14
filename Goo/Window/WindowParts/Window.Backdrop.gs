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
    get -> (host as SdlHost?)?.TitlebarControlsRect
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
