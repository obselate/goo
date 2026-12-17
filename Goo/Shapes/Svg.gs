package Goo

import System

/// Displays a reusable SvgSource directly in the UI tree with native style and color inheritance.
public class Svg : Element {
  private var source SvgSource?
  private var fit ContentFit = ContentFit.Contain
  private var playing bool = true

  internal override func coreBlob() { }

  private func setMut[T](ref f T, v T) {
    CheckMutable()
    f = v
  }

  /// Gets or sets the SVG source to display.
  public prop Source SvgSource? { get -> source; set -> setMut(&source, value) }

  /// Gets or sets how the SVG view box fits its content box. Default Contain.
  public prop Fit ContentFit {
    get -> fit
    set {
      CheckMutable()
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("Fit") }
      fit = value
    }
  }

  /// Gets or sets whether embedded SMIL playback tracks advance. Default true.
  public prop Playing bool { get -> playing; set -> setMut(&playing, value) }

  /// Initializes an empty SVG element with contained fit mode.
  public init() : base(BlobKind.Svg) { }

  /// Initializes an SVG element bound to the given source.
  /// @param source The reusable SVG source to display.
  /// @param fit How the SVG view box fits its content box.
  public init(source SvgSource, fit ContentFit = ContentFit.Contain) : base(BlobKind.Svg) {
    ArgumentNullException.ThrowIfNull(source, paramName: "source")
    if !Enum.IsDefined(fit) { throw ArgumentOutOfRangeException("fit") }
    this.source = source
    this.fit = fit
  }
}
