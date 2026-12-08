package Goo

import System

/// Displays a reusable SvgSource directly in the UI tree with native style and color inheritance.
public class Svg : Element {
  private var declarationSource SvgSource?
  private var declarationFit ContentFit
  private var declarationPlaying bool

  internal override func coreBlob() { }

  /// Gets or sets the SVG source to display.
  public prop Source SvgSource? {
    get -> declarationSource
    set {
      CheckMutable()
      declarationSource = value
    }
  }

  /// Gets or sets how the SVG view box fits its content box. Default Contain.
  public prop Fit ContentFit {
    get -> declarationFit
    set {
      CheckMutable()
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("Fit") }
      declarationFit = value
    }
  }

  /// Gets or sets whether embedded SMIL playback tracks advance. Default true.
  public prop Playing bool {
    get -> declarationPlaying
    set {
      CheckMutable()
      declarationPlaying = value
    }
  }

  /// Initializes an empty SVG element with contained fit mode.
  public init() : base(BlobKind.Svg) {
    declarationFit = ContentFit.Contain
    declarationPlaying = true
  }

  /// Initializes an SVG element bound to the given source.
  /// @param source The reusable SVG source to display.
  /// @param fit How the SVG view box fits its content box.
  public init(source SvgSource, fit ContentFit = ContentFit.Contain) : base(BlobKind.Svg) {
    ArgumentNullException.ThrowIfNull(source, paramName: "source")
    if !Enum.IsDefined(fit) { throw ArgumentOutOfRangeException("fit") }
    declarationSource = source
    declarationFit = fit
    declarationPlaying = true
  }
}
