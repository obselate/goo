package Goo

import System

/// Publishes mutable CPU bitmap frames through one stable ImageSource identity.
/// Mounted Image elements update in place without rebuilding the owning Cell.
public class DynamicImageSource : ImageSource {
  private let runtimeId uint64 = DecodedImage.AllocateRuntimeId()
  private var version int64 = 1L

  /// Creates a dynamic bitmap stream with an optional initial image.
  /// @param initial Optional initial image to display immediately.
  /// @param takeOwnership False by default so callers retain ownership. Pass true to dispose initial immediately after retaining its frame.
  public init(initial ImageSource? = nil, takeOwnership bool = false) : base() {
    if let src = initial && !(src is NoImage) {
      image = src.retainImage() ?? throw ObjectDisposedException("ImageSource")
      if takeOwnership && !Object.ReferenceEquals(src, this) { src.Dispose() }
    }
  }

  internal override prop ContentVersion int64 { get { lock gate { return version } } }
  internal override prop SubscribesContentChanged bool { get -> true }
  /// Gets whether a frame is currently published.
  public prop HasImage bool { get { lock gate { return image != nil && !disposed } } }
  /// Gets the current frame width in pixels, or 0 when empty.
  public override prop Width int32 { get { lock gate { return image?.Width ?? 0 } } }
  /// Gets the current frame height in pixels, or 0 when empty.
  public override prop Height int32 { get { lock gate { return image?.Height ?? 0 } } }
  /// Gets whether this source has been disposed.
  public override prop IsDisposed bool { get { lock gate { return disposed } } }
  internal override prop RuntimeProviderId uint64 { get -> runtimeId }

  /// Publishes a replacement immutable ImageSource frame.
  /// @param source The replacement image.
  /// @param takeOwnership False by default so callers retain ownership. Pass true to dispose source immediately after retaining its frame.
  /// @returns False when this source is disposed.
  public func Publish(source ImageSource, takeOwnership bool = false) bool {
    ArgumentNullException.ThrowIfNull(source)
    let published = swapFrame(source is NoImage ? nil : source.retainImage() ?? throw ObjectDisposedException("ImageSource"))
    if takeOwnership && !Object.ReferenceEquals(source, this) { source.Dispose() }
    return published
  }

  /// Publishes a replacement frame copied from row-major premultiplied RGBA pixels.
  /// @param width The positive pixel width.
  /// @param height The positive pixel height.
  /// @param pixels The exact row-major premultiplied RGBA pixel span.
  /// @returns False when this source is disposed.
  public func Publish(width int32, height int32, pixels ReadOnlySpan[uint8]) bool ->
    swapFrame(ImageSource.CreateFromSpan(width, height, pixels))

  /// Publishes a replacement frame by taking ownership of a premultiplied RGBA pixel array.
  /// @param width The positive pixel width.
  /// @param height The positive pixel height.
  /// @param pixels The exact row-major premultiplied RGBA buffer transferred to Goo.
  /// @param released Called exactly once after Goo can no longer read the transferred array.
  /// @returns False when this source is disposed. Goo then releases the array at once.
  public func PublishTransfer(width int32, height int32, pixels []uint8, released Action) bool {
    ImageSource.ValidatePixels(width, height, pixels, released)
    return swapFrame(DecodedImage.FromTransferredRgba(width, height, pixels, released))
  }

  private func swapFrame(next DecodedImage?) bool {
    var prev DecodedImage?
    lock gate {
      if disposed {
        next?.Release()
        return false
      }
      if next == nil && image == nil { return true }
      prev = image
      image = next
      version = version == Int64.MaxValue ? 1L : version + 1L
    }
    prev?.Release()
    RaiseContentChanged()
    return true
  }

  /// Clears the published frame and notifies mounted bindings.
  public func Clear() { let _ = swapFrame(nil) }

  internal override func Acquire() ImageSourceLease {
    lock gate { return ImageSourceLease(disposed ? nil : image) }
  }

  /// Releases the current frame owner. Existing mounted leases stay valid until replaced or unmounted.
  public override func Dispose() {
    let was = IsDisposed
    base.Dispose()
    if !was { ImageSource.BumpDisposeEpoch() }
  }
}
