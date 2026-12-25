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
  public func Publish(source ImageSource, takeOwnership bool = false) {
    ArgumentNullException.ThrowIfNull(source)
    swapFrame(source is NoImage ? nil : source.retainImage() ?? throw ObjectDisposedException("ImageSource"), true)
    if takeOwnership && !Object.ReferenceEquals(source, this) { source.Dispose() }
  }

  /// Publishes a replacement frame copied from row-major premultiplied RGBA pixels.
  /// @param width The positive pixel width.
  /// @param height The positive pixel height.
  /// @param pixels The exact row-major premultiplied RGBA pixel span.
  public func Publish(width int32, height int32, pixels ReadOnlySpan[uint8]) ->
    swapFrame(ImageSource.CreateFromSpan(width, height, pixels), true)

  /// Publishes a replacement frame by taking ownership of a premultiplied RGBA pixel array.
  /// @param width The positive pixel width.
  /// @param height The positive pixel height.
  /// @param pixels The exact row-major premultiplied RGBA buffer transferred to Goo.
  /// @param released Called exactly once after Goo can no longer read the transferred array.
  public func PublishTransfer(width int32, height int32, pixels []uint8, released Action) {
    ImageSource.ValidatePixels(width, height, pixels, released)
    swapFrame(DecodedImage.FromTransferredRgba(width, height, pixels, released), true)
  }

  private func swapFrame(next DecodedImage?, failIfDisposed bool) {
    var prev DecodedImage?
    lock gate {
      if disposed {
        next?.Release()
        if failIfDisposed { throw ObjectDisposedException("DynamicImageSource") }
        return
      }
      if next == nil && image == nil { return }
      prev = image
      image = next
      version = version == Int64.MaxValue ? 1L : version + 1L
    }
    prev?.Release()
    RaiseContentChanged()
  }

  /// Clears the published frame and notifies mounted bindings.
  public func Clear() -> swapFrame(nil, false)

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
