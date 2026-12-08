package Goo

import System

/// Defines a local bitmap image element.
public class Image : Element {
  private var declarationSource ImageSourceProvider?
  private var declarationPlaceholder Blob?
  private var declarationFallback Blob?
  private var keepPreviousWhilePending bool
  private var pixelsPerUnit float64 = 1.0

  internal override func coreBlob() { }

  /// Gets or sets the owned or provider-backed image source.
  public prop Source ImageSourceProvider? {
    get -> declarationSource
    set {
      CheckMutable()
      declarationSource = value
    }
  }

  /// Gets or sets how the image fits its destination box. Default Contain.
  public prop Fit ContentFit {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.ImageFit) { ContentFit(o) } else { ContentFit.Contain }
    set {
      CheckMutable()
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("Fit") }
      addEntry(StyleEntry{Field: StyleField.ImageFit, A: float32(int32(value))})
    }
  }

  /// Gets or sets content shown inside the image box while its source is pending.
  public prop Placeholder Blob? {
    get -> declarationPlaceholder
    set {
      CheckMutable()
      declarationPlaceholder = value
    }
  }

  /// Gets or sets content shown inside the image box when its source fails.
  public prop Fallback Blob? {
    get -> declarationFallback
    set {
      CheckMutable()
      declarationFallback = value
    }
  }

  /// Gets or sets whether to keep the previous image and its intrinsic size while a new source loads. Default false.
  public prop KeepPreviousWhilePending bool {
    get -> keepPreviousWhilePending
    set {
      CheckMutable()
      keepPreviousWhilePending = value
    }
  }

  /// Gets or sets source pixels per logical layout unit. Positive and finite, default 1.
  public prop PixelsPerUnit float64 {
    get -> pixelsPerUnit
    set {
      CheckMutable()
      if !Double.IsFinite(value) || value <= 0.0 { throw ArgumentOutOfRangeException("PixelsPerUnit") }
      pixelsPerUnit = value
    }
  }

  /// Initializes an image with contained fit mode.
  public init() : base(BlobKind.Image) { }

  /// Initializes an image bound to the given source and fit mode.
  public init(source ImageSourceProvider, fit ContentFit = ContentFit.Contain) : base(BlobKind.Image) {
    if Object.ReferenceEquals(source, nil) { throw ArgumentNullException("source") }
    if !Enum.IsDefined(fit) { throw ArgumentOutOfRangeException("fit") }
    declarationSource = source
    addEntry(StyleEntry{Field: StyleField.ImageFit, A: float32(int32(fit))})
  }
}
