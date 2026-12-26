package Goo

import System

/// Defines a local bitmap image element.
public class Image : Element {
  private var src ImageSource?
  private var placeholder Blob?
  private var fallback Blob?
  private var onLoadFailed Action[Exception]?
  private var keepPrev bool
  private var ppu float64 = 1.0

  internal override func coreBlob() { }

  /// Gets or sets the image source.
  public prop Source ImageSource? { get -> src set -> setMut(&src, value) }

  /// Gets or sets how the image fits its destination box. Default Contain.
  public prop Fit ContentFit {
    get -> getEnum[ContentFit](StyleField.ImageFit) ?? ContentFit.Contain
    set {
      CheckMutable()
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("Fit") }
      addEntry(StyleEntry{ Field: StyleField.ImageFit, A: float32(int32(value)) })
    }
  }

  /// Gets or sets content shown inside the image box while its source is pending.
  public prop Placeholder Blob? { get -> placeholder set -> setMut(&placeholder, value) }

  /// Gets or sets content shown inside the image box when its source fails.
  public prop Fallback Blob? { get -> fallback set -> setMut(&fallback, value) }

  /// Gets or sets the callback that gets the exception when the loader of an ImageSource.FromAsync source fails.
  /// Fallback shows, and the error does not go to OnError.
  public prop OnLoadFailed Action[Exception]? { get -> onLoadFailed set -> setMut(&onLoadFailed, value) }

  /// Gets or sets whether to keep the previous image and its intrinsic size while a new source loads. Default false.
  public prop KeepPreviousWhilePending bool { get -> keepPrev set -> setMut(&keepPrev, value) }

  /// Gets or sets source pixels per logical layout unit. Positive and finite, default 1.
  public prop PixelsPerUnit float64 {
    get -> ppu
    set {
      CheckMutable()
      if !Double.IsFinite(value) || value <= 0.0 { throw ArgumentOutOfRangeException("PixelsPerUnit") }
      ppu = value
    }
  }

  /// Initializes an image with contained fit mode.
  public init() : base(BlobKind.Image) { }

  /// Initializes an image bound to the given source and fit mode.
  public init(source ImageSource, fit ContentFit = ContentFit.Contain) : base(BlobKind.Image) {
    if Object.ReferenceEquals(source, nil) { throw ArgumentNullException("source") }
    if !Enum.IsDefined(fit) { throw ArgumentOutOfRangeException("fit") }
    src = source
    addEntry(StyleEntry{ Field: StyleField.ImageFit, A: float32(int32(fit)) })
  }
}
