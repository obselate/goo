package Goo

import System
import System.IO
import System.Threading
import System.Threading.Tasks

public partial class ImageSource {
  shared {
    /// Loads a local PNG, JPEG, GIF, or WebP file into an owned premultiplied RGBA source,
    /// reusing the process image cache when unchanged on disk.
    /// Applies EXIF orientation, optional thumbnail target bounds, and SDR sRGB color conversion.
    /// @param path The local file path.
    /// @param options Decode limits, thumbnail bounds, and color-profile options, or defaults when nil.
    /// @param cancellationToken Cancels reading, validation, and publication.
    /// @returns The owned image source.
    public func FromFile(path string, options ImageDecodeOptions? = nil,
      cancellationToken CancellationToken = default(CancellationToken)) ImageSource {
        if String.IsNullOrWhiteSpace(path) { throw ArgumentException("A local image path is required", "path") }
        return SharedImageFileCache.Shared.Load(path, options ?? ImageDecodeOptions.Default, cancellationToken)
      }

    /// Decodes PNG, JPEG, or the first frame of GIF or WebP bytes into an owned premultiplied RGBA source.
    /// Applies EXIF orientation, optional thumbnail target bounds, and SDR sRGB color conversion.
    /// @param encoded The complete encoded image bytes.
    /// @param options Decode limits, thumbnail bounds, and color-profile options, or defaults when nil.
    /// @param cancellationToken Cancels validation, color conversion, and publication.
    /// @returns The owned image source.
    public func FromBytes(encoded ReadOnlyMemory[uint8], options ImageDecodeOptions? = nil,
      cancellationToken CancellationToken = default(CancellationToken)) ImageSource ->
      RasterImageDecoder.Decode(encoded, options ?? ImageDecodeOptions.Default, cancellationToken)

    /// Decodes a readable stream from its current position into an owned premultiplied RGBA source and leaves the stream open.
    /// @param stream The readable image stream.
    /// @param options Decode limits, thumbnail bounds, and color-profile options, or defaults when nil.
    /// @param cancellationToken Cancels reads, validation, and publication.
    /// @returns The owned image source.
    public func FromStream(stream Stream, options ImageDecodeOptions? = nil,
      cancellationToken CancellationToken = default(CancellationToken)) ImageSource {
        if Object.ReferenceEquals(stream, nil) { throw ArgumentNullException("stream") }
        return RasterImageDecoder.Load(stream, options ?? ImageDecodeOptions.Default, cancellationToken)
      }

    /// Creates a deferred image source that runs the loader when mounted and cancels when all bindings unmount.
    /// @param load Asynchronous loader returning an owned ImageSource.
    /// @returns A deferred ImageSource whose pixels populate when the task completes.
    public func FromAsync(load (CancellationToken) -> Task[ImageSource]) ImageSource -> AsyncImageSource(load)

    /// Decodes encoded bytes without throwing on format, limit, profile, or cancellation failures.
    /// @param encoded The complete encoded image bytes.
    /// @param options Decode limits, thumbnail bounds, and color-profile options, or defaults when nil.
    /// @param cancellationToken Cancels validation, color conversion, and publication.
    /// @returns The owned image source on success, or nil on format, limit, profile, or cancellation failure.
    public func TryDecode(encoded ReadOnlyMemory[uint8],
      options ImageDecodeOptions? = nil, cancellationToken CancellationToken = default(CancellationToken)) ImageSource? {
        let resolved = options ?? ImageDecodeOptions.Default
        try {
          return RasterImageDecoder.Decode(encoded, resolved, cancellationToken)
        } catch (_ OperationCanceledException) { return nil }
          catch (_ ImageLimitException) { return nil }
          catch (_ InvalidDataException) { return nil }
          catch (_ NotSupportedException) { return nil }
      }

    /// Decodes a readable stream without throwing on format, limit, profile, or cancellation failures.
    /// Leaves the stream open.
    /// @param stream The readable image stream.
    /// @param options Decode limits, thumbnail bounds, and color-profile options, or defaults when nil.
    /// @param cancellationToken Cancels reads, validation, and publication.
    /// @returns The owned image source on success, or nil on format, limit, profile, or cancellation failure.
    public func TryDecode(stream Stream,
      options ImageDecodeOptions? = nil, cancellationToken CancellationToken = default(CancellationToken)) ImageSource? {
        if Object.ReferenceEquals(stream, nil) { throw ArgumentNullException("stream") }
        let resolved = options ?? ImageDecodeOptions.Default
        try {
          return RasterImageDecoder.Load(stream, resolved, cancellationToken)
        } catch (_ OperationCanceledException) { return nil }
          catch (_ ImageLimitException) { return nil }
          catch (_ InvalidDataException) { return nil }
          catch (_ NotSupportedException) { return nil }
      }
  }
}
