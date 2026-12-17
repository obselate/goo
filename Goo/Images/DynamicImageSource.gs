package Goo

import System
import System.Threading

/// Publishes mutable CPU bitmap frames through one stable ImageSource identity.
/// Mounted Image elements update in place without rebuilding the owning Cell.
public class DynamicImageSource : ImageSource {
  private let gate object = Object()
  private let runtimeId uint64 = DecodedImage.AllocateRuntimeId()
  private var current DecodedImage?
  private var version int64 = 1L
  private var disposed bool

  /// Creates a dynamic bitmap stream with an optional initial image.
  /// @param initial Optional initial image to display immediately.
  /// @param takeOwnership False by default so callers retain ownership. Pass true to dispose initial immediately after retaining its frame.
  public init(initial ImageSource? = nil, takeOwnership bool = false) : base() {
    if let source = initial {
      let retained = source.retainImage()
      if retained == nil { throw ObjectDisposedException("ImageSource") }
      current = retained
      if takeOwnership && !Object.ReferenceEquals(source, this) { source.Dispose() }
    }
  }

  internal override prop ContentVersion int64 { get { lock gate { return version } } }
  internal override prop SubscribesContentChanged bool { get -> true }
  /// Gets whether a frame is currently published.
  public prop HasImage bool { get { lock gate { return current != nil && !disposed } } }
  /// Gets the current frame width in pixels, or 0 when empty.
  public override prop Width int32 { get { lock gate { return current?.Width ?? 0 } } }
  /// Gets the current frame height in pixels, or 0 when empty.
  public override prop Height int32 { get { lock gate { return current?.Height ?? 0 } } }
  /// Gets whether this source has been disposed.
  public override prop IsDisposed bool { get { lock gate { return disposed } } }

  internal override prop RuntimeProviderId uint64 { get -> runtimeId }
  internal override prop IsProviderDisposed bool { get { lock gate { return disposed } } }

  internal override func retainImage() DecodedImage? {
    lock gate {
      if disposed { return nil }
      if let frame = current {
        frame.Retain()
        return frame
      }
    }
    return nil
  }

  /// Publishes a replacement immutable ImageSource frame.
  /// @param source The replacement image.
  /// @param takeOwnership False by default so callers retain ownership. Pass true to dispose source immediately after retaining its frame.
  public func Publish(source ImageSource, takeOwnership bool = false) {
    if Object.ReferenceEquals(source, nil) { throw ArgumentNullException("source") }
    let retained = source.retainImage()
    if retained == nil { throw ObjectDisposedException("ImageSource") }
    publishDecoded(retained)
    if takeOwnership && !Object.ReferenceEquals(source, this) { source.Dispose() }
  }

  /// Publishes a replacement frame copied from row-major premultiplied RGBA pixels.
  /// @param width The positive pixel width.
  /// @param height The positive pixel height.
  /// @param pixels The exact row-major premultiplied RGBA pixel span.
  public func Publish(width int32, height int32, pixels ReadOnlySpan[uint8]) {
    if width <= 0 { throw ArgumentOutOfRangeException("width") }
    if height <= 0 { throw ArgumentOutOfRangeException("height") }
    if int64(width) > Int64.MaxValue / int64(height) / int64(4) { throw ArgumentOutOfRangeException("width") }
    if int64(width) * int64(height) * 4 != int64(pixels.Length) {
      throw ArgumentException("Pixels must exactly fill the image", "pixels")
    }
    let created = DecodedImage.FromRgba(width, height, pixels)
    if !created.IsValid {
      created.Release()
      throw InvalidOperationException("Unable to create image frame")
    }
    publishDecoded(created)
  }

  /// Publishes a replacement frame by taking ownership of a premultiplied RGBA pixel array.
  /// @param width The positive pixel width.
  /// @param height The positive pixel height.
  /// @param pixels The exact row-major premultiplied RGBA buffer transferred to Goo.
  /// @param released Called exactly once after Goo can no longer read the transferred array.
  public func PublishTransfer(width int32, height int32, pixels []uint8, released Action) {
    if Object.ReferenceEquals(pixels, nil) { throw ArgumentNullException("pixels") }
    if Object.ReferenceEquals(released, nil) { throw ArgumentNullException("released") }
    if width <= 0 { throw ArgumentOutOfRangeException("width") }
    if height <= 0 { throw ArgumentOutOfRangeException("height") }
    if int64(width) > Int64.MaxValue / int64(height) / int64(4) { throw ArgumentOutOfRangeException("width") }
    if int64(width) * int64(height) * 4 != int64(pixels.Length) {
      throw ArgumentException("Pixels must exactly fill the image", "pixels")
    }
    publishDecoded(DecodedImage.FromTransferredRgba(width, height, pixels, released))
  }

  private func publishDecoded(next DecodedImage) {
    var previous DecodedImage?
    lock gate {
      if disposed {
        next.Release()
        throw ObjectDisposedException("DynamicImageSource")
      }
      previous = current
      current = next
      version = if version == Int64.MaxValue { 1L } else { version + 1L }
    }
    previous?.Release()
    RaiseContentChanged()
  }

  /// Clears the published frame and notifies mounted bindings.
  public func Clear() {
    var previous DecodedImage?
    lock gate {
      if disposed || current == nil { return }
      previous = current
      current = nil
      version = if version == Int64.MaxValue { 1L } else { version + 1L }
    }
    previous?.Release()
    RaiseContentChanged()
  }

  /// Acquires the current published frame, or a failed lease when empty or disposed.
  /// @returns A completed lease for the current frame or a failed lease.
  internal override func Acquire() ImageSourceLease {
    lock gate {
      return ImageSourceLease(if disposed { nil } else { current })
    }
  }

  /// Releases the current frame owner. Existing mounted leases stay valid until replaced or unmounted.
  public override func Dispose() {
    var previous DecodedImage?
    lock gate {
      if disposed { return }
      disposed = true
      previous = current
      current = nil
    }
    previous?.Release()
    ImageSource.BumpDisposeEpoch()
  }
}
