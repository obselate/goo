package Goo

import System
import System.IO

/// Describes a non-throwing image decode outcome.
internal enum ImageDecodeStatus {
  /// Decoding succeeded and produced an owned ImageSource.
  Success;
  /// The input was malformed, truncated, or contained invalid metadata.
  InvalidData;
  /// The input exceeded an ImageDecodeOptions byte or pixel limit.
  LimitExceeded;
  /// The image format or a strict embedded color profile is unsupported.
  Unsupported;
  /// The operation was cancelled before completion.
  Cancelled;
}

/// Sets size limits and color-profile behavior for image loading and decoding.
public class ImageDecodeOptions {
  shared {
    private let defaults ImageDecodeOptions = ImageDecodeOptions()

    /// Gets the default decode options (16 MiB encoded, 8192 px per side, 64 MiB decoded, ColorManaged enabled).
    public prop Default ImageDecodeOptions { get -> defaults }

    /// Creates decode options targeting a bounded thumbnail size while keeping aspect ratio.
    /// @param width The maximum thumbnail width in pixels.
    /// @param height The maximum thumbnail height in pixels.
    /// @returns Decode options configured for bounded thumbnail downsampling.
    public func Thumbnail(width int32, height int32) ImageDecodeOptions ->
      ImageDecodeOptions{
        TargetWidth: positive(width, "width"),
        TargetHeight: positive(height, "height"),
      }

    private func positive(value int32, name string) int32 {
      if value <= 0 { throw ArgumentOutOfRangeException(name) }
      return value
    }

    private func optionalPositive(value int32?, name string) int32? {
      if let actual = value { return positive(actual, name) }
      return nil
    }
  }

  private var maxEncodedBytes int32 = 16777216
  private var maxPixelsPerSide int32 = 8192
  private var maxDecodedBytes int32 = 67108864
  private var colorManaged bool = true
  private var strictColorProfile bool = false
  private var targetWidth int32?
  private var targetHeight int32?

  /// Gets the maximum encoded input size in bytes. The default is 16 MiB.
  public prop MaxEncodedBytes int32 { get -> maxEncodedBytes init -> maxEncodedBytes = positive(value, "MaxEncodedBytes") }
  /// Gets the maximum source width and height in pixels. The default is 8192.
  public prop MaxPixelsPerSide int32 { get -> maxPixelsPerSide init -> maxPixelsPerSide = positive(value, "MaxPixelsPerSide") }
  /// Gets the maximum size in bytes of the RGBA pixels that the decode keeps. The default is 64 MiB.
  /// For a thumbnail, this limit applies to the reduced pixels and not to the source.
  public prop MaxDecodedBytes int32 { get -> maxDecodedBytes init -> maxDecodedBytes = positive(value, "MaxDecodedBytes") }
  /// Gets whether embedded PNG, JPEG, and WebP ICC profiles convert to SDR sRGB. Default true.
  public prop ColorManaged bool { get -> colorManaged init -> colorManaged = value }
  /// Gets whether unsupported ICC profiles (such as LUT or CMYK) fail instead of falling back to raw sRGB. Default false.
  public prop StrictColorProfile bool { get -> strictColorProfile init -> strictColorProfile = value }
  /// Gets the optional maximum target width in pixels for aspect-preserving downsampling.
  public prop TargetWidth int32? { get -> targetWidth init -> targetWidth = optionalPositive(value, "TargetWidth") }
  /// Gets the optional maximum target height in pixels for aspect-preserving downsampling.
  public prop TargetHeight int32? { get -> targetHeight init -> targetHeight = optionalPositive(value, "TargetHeight") }

  /// Initializes the default decode options.
  public init() { }

  /// Initializes decode options with explicit size limits and color-profile behavior.
  public init(maxEncodedBytes int32, maxPixelsPerSide int32 = 8192,
    maxDecodedBytes int32 = 67108864, colorManaged bool = true,
    strictColorProfile bool = false) {
    this.maxEncodedBytes = positive(maxEncodedBytes, "maxEncodedBytes")
    this.maxPixelsPerSide = positive(maxPixelsPerSide, "maxPixelsPerSide")
    this.maxDecodedBytes = positive(maxDecodedBytes, "maxDecodedBytes")
    this.colorManaged = colorManaged
    this.strictColorProfile = strictColorProfile
  }
}

/// Thrown when an encoded or decoded image exceeds configured ImageDecodeOptions limits.
public class ImageLimitException : IOException {
  private let width int32
  private let height int32

  /// Gets the source pixel width, or 0 when the limit was exceeded before the header gave it.
  public prop Width int32 { get -> width }
  /// Gets the source pixel height, or 0 when the limit was exceeded before the header gave it.
  public prop Height int32 { get -> height }

  internal init(message string, width int32, height int32) : base(message) {
    this.width = width
    this.height = height
  }
}
