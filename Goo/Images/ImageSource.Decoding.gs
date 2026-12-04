package Goo

import System
import System.IO
import System.Threading
import System.Threading.Tasks

public partial class ImageSource {
  shared {
    /// Loads a local PNG, JPEG, GIF, or WebP file into an owned premultiplied RGBA source.
    /// Applies EXIF orientation and converts embedded ICC profiles to SDR sRGB by default.
    /// @param path The local file path.
    /// @param options Decode limits and color-profile options, or defaults when nil.
    /// @param cancellationToken Cancels reading, validation, and publication.
    /// @returns The owned image source.
    public func Load(path string, options ImageDecodeOptions? = nil,
      cancellationToken CancellationToken = default(CancellationToken)) ImageSource {
        if String.IsNullOrWhiteSpace(path) { throw ArgumentException("A local image path is required", "path") }
        return RasterImageDecoder.Load(path, options ?? ImageDecodeOptions.Default, cancellationToken)
      }

    /// Loads a local PNG, JPEG, GIF, or WebP file asynchronously on a worker thread.
    /// @param path The local file path.
    /// @param options Decode limits and color-profile options, or defaults when nil.
    /// @param cancellationToken Cancels reading, validation, and publication.
    /// @returns A task completing with the owned image source.
    public func LoadAsync(path string, options ImageDecodeOptions? = nil,
      cancellationToken CancellationToken = default(CancellationToken)) Task[ImageSource] {
        if String.IsNullOrWhiteSpace(path) {
          return Task.FromException[ImageSource](ArgumentException("A local image path is required", "path"))
        }
        if cancellationToken.IsCancellationRequested { return Task.FromCanceled[ImageSource](cancellationToken) }
        let resolved = options ?? ImageDecodeOptions.Default
        return Task.Run[ImageSource](() -> RasterImageDecoder.Load(path, resolved, cancellationToken), cancellationToken)
      }

    /// Decodes a readable stream asynchronously on a worker thread and leaves the stream open.
    /// @param stream The readable image stream positioned at the start of the encoded image.
    /// @param options Decode limits and color-profile options, or defaults when nil.
    /// @param cancellationToken Cancels reading, validation, and publication.
    /// @returns A task completing with the owned image source.
    public func LoadAsync(stream Stream, options ImageDecodeOptions? = nil,
      cancellationToken CancellationToken = default(CancellationToken)) Task[ImageSource] {
        if Object.ReferenceEquals(stream, nil) {
          return Task.FromException[ImageSource](ArgumentNullException("stream"))
        }
        if cancellationToken.IsCancellationRequested { return Task.FromCanceled[ImageSource](cancellationToken) }
        let resolved = options ?? ImageDecodeOptions.Default
        return Task.Run[ImageSource](() -> RasterImageDecoder.Load(stream, resolved, cancellationToken), cancellationToken)
      }

    /// Decodes PNG, JPEG, or the first frame of GIF or WebP into an owned premultiplied RGBA source.
    /// Applies EXIF orientation and converts embedded ICC profiles to SDR sRGB by default.
    /// @param encoded The complete encoded image bytes.
    /// @param options Decode limits and color-profile options, or defaults when nil.
    /// @param cancellationToken Cancels validation, color conversion, and publication.
    /// @returns The owned image source.
    public func Decode(encoded ReadOnlyMemory[uint8], options ImageDecodeOptions? = nil,
      cancellationToken CancellationToken = default(CancellationToken)) ImageSource ->
      RasterImageDecoder.Decode(encoded, options ?? ImageDecodeOptions.Default, cancellationToken)

    /// Decodes from the stream's current position and leaves the stream open.
    /// @param stream The readable image stream.
    /// @param options Decode limits and color-profile options, or defaults when nil.
    /// @param cancellationToken Cancels reads, validation, and publication.
    /// @returns The owned image source.
    public func Decode(stream Stream, options ImageDecodeOptions? = nil,
      cancellationToken CancellationToken = default(CancellationToken)) ImageSource {
        if Object.ReferenceEquals(stream, nil) { throw ArgumentNullException("stream") }
        return RasterImageDecoder.Load(stream, options ?? ImageDecodeOptions.Default, cancellationToken)
      }

    /// Decodes encoded bytes without throwing on format, limit, profile, or cancellation failures.
    /// @param encoded The complete encoded image bytes.
    /// @param source Receives the owned image source on Success, otherwise nil.
    /// @param options Decode limits and color-profile options, or defaults when nil.
    /// @param cancellationToken Cancels validation, color conversion, and publication.
    /// @returns The decode status.
    public func TryDecode(encoded ReadOnlyMemory[uint8], out source ImageSource?,
      options ImageDecodeOptions? = nil, cancellationToken CancellationToken = default(CancellationToken)) ImageDecodeStatus {
        source = nil
        let resolved = options ?? ImageDecodeOptions.Default
        try {
          source = RasterImageDecoder.Decode(encoded, resolved, cancellationToken)
          return ImageDecodeStatus.Success
        } catch (_ OperationCanceledException) { return ImageDecodeStatus.Cancelled }
          catch (_ ImageLimitException) { return ImageDecodeStatus.LimitExceeded }
          catch (_ InvalidDataException) { return ImageDecodeStatus.InvalidData }
          catch (_ NotSupportedException) { return ImageDecodeStatus.Unsupported }
      }

    /// Decodes a readable stream without throwing on format, limit, profile, or cancellation failures.
    /// Leaves the stream open.
    /// @param stream The readable image stream.
    /// @param source Receives the owned image source on Success, otherwise nil.
    /// @param options Decode limits and color-profile options, or defaults when nil.
    /// @param cancellationToken Cancels reads, validation, and publication.
    /// @returns The decode status.
    public func TryDecode(stream Stream, out source ImageSource?,
      options ImageDecodeOptions? = nil, cancellationToken CancellationToken = default(CancellationToken)) ImageDecodeStatus {
        if Object.ReferenceEquals(stream, nil) { throw ArgumentNullException("stream") }
        source = nil
        let resolved = options ?? ImageDecodeOptions.Default
        try {
          source = RasterImageDecoder.Load(stream, resolved, cancellationToken)
          return ImageDecodeStatus.Success
        } catch (_ OperationCanceledException) { return ImageDecodeStatus.Cancelled }
          catch (_ ImageLimitException) { return ImageDecodeStatus.LimitExceeded }
          catch (_ InvalidDataException) { return ImageDecodeStatus.InvalidData }
          catch (_ NotSupportedException) { return ImageDecodeStatus.Unsupported }
      }

    /// Loads a local PNG, JPEG, or the first frame of GIF or WebP as an owned bounded thumbnail.
    /// Applies EXIF orientation, keeps aspect ratio, and never enlarges the image.
    /// @param path The local file path.
    /// @param maxWidth The maximum thumbnail width in pixels.
    /// @param maxHeight The maximum thumbnail height in pixels.
    /// @param options Decode limits and color-profile options, or defaults when nil.
    /// @param cancellationToken Cancels reading, validation, and resampling.
    /// @returns The owned thumbnail source.
    public func LoadThumbnail(path string, maxWidth int32, maxHeight int32,
      options ImageDecodeOptions? = nil, cancellationToken CancellationToken = default(CancellationToken)) ImageSource {
        if String.IsNullOrWhiteSpace(path) { throw ArgumentException("A local image path is required", "path") }
        if maxWidth <= 0 { throw ArgumentOutOfRangeException("maxWidth") }
        if maxHeight <= 0 { throw ArgumentOutOfRangeException("maxHeight") }
        return RasterImageDecoder.LoadThumbnail(path, maxWidth, maxHeight,
          options ?? ImageDecodeOptions.Default, cancellationToken)
      }

    /// Decodes a bounded thumbnail from PNG, JPEG, or the first frame of GIF or WebP bytes.
    /// @param encoded The complete encoded image bytes.
    /// @param maxWidth The maximum thumbnail width in pixels.
    /// @param maxHeight The maximum thumbnail height in pixels.
    /// @param options Decode limits and color-profile options, or defaults when nil.
    /// @param cancellationToken Cancels validation and resampling.
    /// @returns The owned thumbnail source.
    public func LoadThumbnail(encoded ReadOnlyMemory[uint8], maxWidth int32, maxHeight int32,
      options ImageDecodeOptions? = nil, cancellationToken CancellationToken = default(CancellationToken)) ImageSource {
        if maxWidth <= 0 { throw ArgumentOutOfRangeException("maxWidth") }
        if maxHeight <= 0 { throw ArgumentOutOfRangeException("maxHeight") }
        return RasterImageDecoder.LoadThumbnail(encoded, maxWidth, maxHeight,
          options ?? ImageDecodeOptions.Default, cancellationToken)
      }

    /// Decodes a bounded thumbnail from a stream and leaves the stream open.
    /// @param stream The readable image stream.
    /// @param maxWidth The maximum thumbnail width in pixels.
    /// @param maxHeight The maximum thumbnail height in pixels.
    /// @param options Decode limits and color-profile options, or defaults when nil.
    /// @param cancellationToken Cancels reads, validation, and resampling.
    /// @returns The owned thumbnail source.
    public func LoadThumbnail(stream Stream, maxWidth int32, maxHeight int32,
      options ImageDecodeOptions? = nil, cancellationToken CancellationToken = default(CancellationToken)) ImageSource {
        if Object.ReferenceEquals(stream, nil) { throw ArgumentNullException("stream") }
        if maxWidth <= 0 { throw ArgumentOutOfRangeException("maxWidth") }
        if maxHeight <= 0 { throw ArgumentOutOfRangeException("maxHeight") }
        return RasterImageDecoder.LoadThumbnail(stream, maxWidth, maxHeight,
          options ?? ImageDecodeOptions.Default, cancellationToken)
      }
  }
}
