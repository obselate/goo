package Goo

import System

/// Displays a reusable VectorAsset directly in the UI tree with native style and color inheritance.
public class Vector : Blob {
  private var declarationSource VectorAsset?
  private var declarationFit ShapeFit
  private var declarationPlaying bool

  internal override func coreBlob() { }

  /// Gets or sets the vector asset to display.
  public prop Source VectorAsset? {
    get -> declarationSource
    set {
      CheckMutable()
      declarationSource = value
    }
  }

  /// Gets or sets how the asset view box fits its content box. Default Contain.
  public prop Fit ShapeFit {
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

  /// Initializes an empty vector element with contained fit mode.
  public init() : base(BlobKind.Vector) {
    declarationFit = ShapeFit.Contain
    declarationPlaying = true
  }

  /// Initializes a vector element bound to the given asset.
  /// @param source The reusable vector asset to display.
  /// @param fit How the asset view box fits its content box.
  public init(source VectorAsset, fit ShapeFit = ShapeFit.Contain) : base(BlobKind.Vector) {
    ArgumentNullException.ThrowIfNull(source, paramName: "source")
    if !Enum.IsDefined(fit) { throw ArgumentOutOfRangeException("fit") }
    declarationSource = source
    declarationFit = fit
    declarationPlaying = true
  }
}
