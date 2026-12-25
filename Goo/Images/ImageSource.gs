package Goo

import System
import System.Buffers
import System.Buffers.Binary
import System.Collections.Generic
import System.IO
import System.IO.Compression
import System.Threading
import System.Threading.Tasks

/// Owns one premultiplied RGBA image resource or dynamic/deferred bitmap source.
public open class ImageSource : IDisposable {
  shared {
    private let none ImageSource = NoImage()
    /// Gets a source that draws nothing and removes an inherited image.
    public prop None ImageSource { get -> none }

    private var disposeEpoch int64
    internal prop DisposeEpoch int64 { get -> Interlocked.Read(&disposeEpoch) }
    internal func BumpDisposeEpoch() -> Interlocked.Increment(&disposeEpoch)

    /// Creates an immutable source by taking ownership of an exact pixel buffer.
    /// @param width The positive pixel width.
    /// @param height The positive pixel height.
    /// @param pixels The exact row-major premultiplied RGBA buffer transferred to Goo.
    /// @param released Called exactly once after Goo can no longer read the transferred array.
    /// @returns The owned image source.
    public func Transfer(width int32, height int32, pixels []uint8, released Action) ImageSource {
      ValidatePixels(width, height, pixels, released)
      return ImageSource(width, height, DecodedImage.FromTransferredRgba(width, height, pixels, released))
    }

    internal func Adopt(width int32, height int32, pixels []uint8) ImageSource ->
      ImageSource(width, height, DecodedImage.FromTransferredRgba(width, height, pixels))

    /// Loads a local PNG, JPEG, GIF, or WebP file into an owned premultiplied RGBA source,
    /// reusing the process image cache when unchanged on disk.
    /// Applies EXIF orientation, optional thumbnail target bounds, and SDR sRGB color conversion.
    /// @param path The local file path.
    /// @param options Decode limits, thumbnail bounds, and color-profile options, or defaults when nil.
    /// @param cancellationToken Cancels reading, validation, and publication.
    /// @returns The owned image source.
    public func FromFile(path string, options ImageDecodeOptions? = nil,
      cancellationToken CancellationToken = default(CancellationToken)) ImageSource {
      if String.IsNullOrWhiteSpace(path) { throw ArgumentException("Image path required", "path") }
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
      ArgumentNullException.ThrowIfNull(stream)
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
    public func TryDecode(encoded ReadOnlyMemory[uint8], options ImageDecodeOptions? = nil,
      cancellationToken CancellationToken = default(CancellationToken)) ImageSource? ->
      tryDecode(() -> FromBytes(encoded, options, cancellationToken))

    /// Decodes a readable stream without throwing on format, limit, profile, or cancellation failures.
    /// Leaves the stream open.
    /// @param stream The readable image stream.
    /// @param options Decode limits, thumbnail bounds, and color-profile options, or defaults when nil.
    /// @param cancellationToken Cancels reads, validation, and publication.
    /// @returns The owned image source on success, or nil on format, limit, profile, or cancellation failure.
    public func TryDecode(stream Stream, options ImageDecodeOptions? = nil,
      cancellationToken CancellationToken = default(CancellationToken)) ImageSource? {
      ArgumentNullException.ThrowIfNull(stream)
      return tryDecode(() -> FromStream(stream, options, cancellationToken))
    }

    private func tryDecode(fn () -> ImageSource) ImageSource? {
      try { return fn() }
      catch (e Exception) when e is OperationCanceledException || e is ImageLimitException
        || e is InvalidDataException || e is NotSupportedException { return nil }
    }

    internal func ValidatePixels(w int32, h int32, pixels []uint8, released Action) {
      ArgumentNullException.ThrowIfNull(pixels)
      ArgumentNullException.ThrowIfNull(released)
      ValidateSpan(w, h, pixels.Length)
    }

    internal func ValidateSpan(w int32, h int32, length int32) {
      if w <= 0 || int64(w) > Int64.MaxValue / Math.Max(1L, int64(h)) / 4L {
        throw ArgumentOutOfRangeException("width")
      }
      if h <= 0 { throw ArgumentOutOfRangeException("height") }
      if int64(w) * int64(h) * 4L != int64(length) { throw ArgumentException("Pixels must fill image", "pixels") }
    }

    internal func CreateFromSpan(w int32, h int32, pixels ReadOnlySpan[uint8]) DecodedImage {
      ValidateSpan(w, h, pixels.Length)
      let c = DecodedImage.FromRgba(w, h, pixels)
      if c.IsValid { return c }
      c.Release()
      throw InvalidOperationException("Unable to create image")
    }

    internal func UnpremultiplyRow(src ReadOnlySpan[uint8], dst Span[uint8]) {
      var o = 0
      while o < src.Length {
        let a = int32(src[o + 3])
        if a == 255 { src.Slice(o, 4).CopyTo(dst.Slice(o, 4)) }
        else if a == 0 { dst.Slice(o, 4).Clear() }
        else {
          for c in 0 ... 3 { dst[o + c] = uint8(Math.Min(255, (int32(src[o + c]) * 255 + (a >> 1)) / a)) }
          dst[o + 3] = uint8(a)
        }
        o += 4
      }
    }

    internal func EncodePng(width int32, height int32, pixels ReadOnlySpan[uint8],
      premultiplied bool, maxBytes int32, stride int32 = 0) []uint8 {
      using let ms = MemoryStream()
      WritePng(ms, width, height, pixels, premultiplied, maxBytes, stride)
      return ms.ToArray()
    }

    internal func WritePng(stream Stream, width int32, height int32, pixels ReadOnlySpan[uint8],
      premultiplied bool, maxBytes int32, stride int32 = 0) {
      let (rowBytes, maxComp) = (checked(width * 4), maxBytes - 57)
      let rowStride = stride == 0 ? rowBytes : stride
      using let comp = MemoryStream()
      let rented = premultiplied ? ArrayPool[uint8].Shared.Rent(rowBytes) : Array.Empty[uint8]()
      try {
        {
          using let zlib = ZLibStream(comp, CompressionLevel.Fastest, true)
          for row in 0 ... height {
            zlib.WriteByte(0)
            let src = pixels.Slice(row * rowStride, rowBytes)
            if premultiplied {
              UnpremultiplyRow(src, rented.AsSpan(0, rowBytes))
              zlib.Write(rented.AsSpan(0, rowBytes))
            } else { zlib.Write(src) }
            if comp.Length > maxComp { throw ClipboardLimitException("Encoded PNG exceeds limit") }
          }
        }
        if comp.Length > maxComp { throw ClipboardLimitException("Encoded PNG exceeds limit") }
        stream.Write(RasterImageDecoder.PngSig)
        let ihdr = []uint8{0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0}
        BinaryPrimitives.WriteUInt32BigEndian(ihdr.AsSpan(0, 4), uint32(width))
        BinaryPrimitives.WriteUInt32BigEndian(ihdr.AsSpan(4, 4), uint32(height))
        writeChunk(stream, 0x49484452u, ihdr)
        writeChunk(stream, 0x49444154u, ReadOnlySpan[uint8](comp.GetBuffer(), 0, int32(comp.Length)))
        writeChunk(stream, 0x49454E44u, ReadOnlySpan[uint8].Empty)
      } finally { if premultiplied { ArrayPool[uint8].Shared.Return(rented) } }
    }

    private func writeChunk(stream Stream, tag uint32, bytes ReadOnlySpan[uint8]) {
      let head = [8]uint8
      BinaryPrimitives.WriteUInt32BigEndian(head.AsSpan(0, 4), uint32(bytes.Length))
      BinaryPrimitives.WriteUInt32BigEndian(head.AsSpan(4, 4), tag)
      stream.Write(head)
      if bytes.Length > 0 { stream.Write(bytes) }
      var crc = 0xFFFFFFFFu
      for i in 4 ... 8 { crc = RasterImageDecoder.CrcUpdate(crc, head[i]) }
      for b in bytes { crc = RasterImageDecoder.CrcUpdate(crc, b) }
      BinaryPrimitives.WriteUInt32BigEndian(head.AsSpan(0, 4), crc ^ 0xFFFFFFFFu)
      stream.Write(head.AsSpan(0, 4))
    }
  }

  internal let gate object = Object()
  internal var image DecodedImage?
  private let width int32
  private let height int32
  internal var disposed bool
  private var contentChangedHandler Action?
  internal let DecodedRuntimeId uint64

  /// Copies exactly Width times Height premultiplied RGBA pixels into an owned image.
  /// @param width The positive pixel width.
  /// @param height The positive pixel height.
  /// @param pixels The row-major premultiplied RGBA pixels.
  public convenience init(width int32, height int32, pixels []uint8) {
    init(width, height,
      CreateFromSpan(width, height, ReadOnlySpan[uint8](pixels ?? throw ArgumentNullException("pixels"))))
  }

  /// Copies exactly Width times Height premultiplied RGBA pixels from a span into an owned image.
  /// @param width The positive pixel width.
  /// @param height The positive pixel height.
  /// @param pixels The row-major premultiplied RGBA pixels.
  public convenience init(width int32, height int32, pixels ReadOnlySpan[uint8]) {
    init(width, height, CreateFromSpan(width, height, pixels))
  }

  internal init(width int32, height int32, created DecodedImage) {
    this.width = width
    this.height = height
    image = created
    DecodedRuntimeId = created.RuntimeId
  }

  internal init() { }

  /// Gets this image source's pixel width, or 0 when pending or empty.
  public open prop Width int32 { get -> width }
  /// Gets this image source's pixel height, or 0 when pending or empty.
  public open prop Height int32 { get -> height }
  internal open prop ContentVersion int64 { get -> 1L }
  internal open prop SubscribesContentChanged bool { get -> false }
  internal open prop RuntimeProviderId uint64 { get -> 0uL }
  internal open prop IsProviderDisposed bool { get -> IsDisposed }
  internal open func OnContentChangedSubscribed() { }
  internal event ContentChanged Action {
    add {
      OnContentChangedSubscribed()
      contentChangedHandler += value
    }
    remove { contentChangedHandler -= value }
  }
  internal func RaiseContentChanged() -> contentChangedHandler?.Invoke()
  /// Gets whether this source has released its owner reference.
  public open prop IsDisposed bool { get { lock gate { return disposed } } }
  internal open func Acquire() ImageSourceLease -> ImageSourceLease(this)

  /// Releases this source's owner reference. Existing mounted leases stay valid.
  public open func Dispose() {
    var cur DecodedImage?
    lock gate {
      if disposed { return }
      disposed = true
      cur = image
      image = nil
    }
    cur?.Release()
  }

  internal func ProfileIdentity(rec FrameRecorder) uint64 {
    lock gate { return if let cur = image { cur.Profile(rec, true) } else { 0uL } }
  }

  internal prop CacheOnly bool { get { lock gate { return image?.CacheOnly == true } } }
  internal func PeekImage() DecodedImage? { lock gate { return disposed ? nil : image } }

  internal open func retainImage() DecodedImage? {
    lock gate {
      if disposed { return nil }
      guard let cur = image else { return nil }
      cur.Retain()
      return cur
    }
  }

  private func retainOrThrow() DecodedImage -> retainImage() ?? throw ObjectDisposedException("ImageSource")

  internal func RetainSource() ImageSource {
    let r = retainOrThrow()
    return ImageSource(r.Width, r.Height, r)
  }

  private func withPixels[T](fn ([]uint8) -> T) T {
    let cur = retainOrThrow()
    try { return fn(cur.Pixels()!!) } finally { cur.Release() }
  }

  private func copyRgba(dst Span[uint8], straight bool) {
    let cur = retainOrThrow()
    try {
      let px = ReadOnlySpan[uint8](cur.Pixels())
      if dst.Length < px.Length { throw ArgumentException("Destination is too small", "destination") }
      if straight { UnpremultiplyRow(px, dst.Slice(0, px.Length)) } else { px.CopyTo(dst) }
    } finally { cur.Release() }
  }

  /// Copies Width times Height times four bytes of row-major premultiplied RGBA pixels.
  /// The copy is synchronous and can run outside the UI thread.
  /// @param destination The buffer to receive the pixels. Extra bytes are left unchanged.
  /// @exception ArgumentException when destination is too small.
  /// @exception ObjectDisposedException when this source is disposed.
  public func CopyPixels(destination Span[uint8]) -> copyRgba(destination, false)

  /// Copies Width times Height times four bytes of row-major straight-alpha RGBA pixels.
  /// @param destination The buffer to receive straight RGBA bytes. Extra bytes are left unchanged.
  /// @exception ArgumentException when destination is too small.
  /// @exception ObjectDisposedException when this source is disposed.
  public func CopyStraightPixels(destination Span[uint8]) -> copyRgba(destination, true)

  /// Creates a new owned source containing the requested rectangular pixel crop.
  /// @param x The crop left edge in pixels.
  /// @param y The crop top edge in pixels.
  /// @param cropWidth The positive crop width in pixels.
  /// @param cropHeight The positive crop height in pixels.
  /// @returns A new owned image source with the cropped pixels.
  public func Crop(x int32, y int32, cropWidth int32, cropHeight int32) ImageSource {
    if x < 0 || x >= width { throw ArgumentOutOfRangeException("x") }
    if y < 0 || y >= height { throw ArgumentOutOfRangeException("y") }
    if cropWidth <= 0 || cropWidth > width - x { throw ArgumentOutOfRangeException("cropWidth") }
    if cropHeight <= 0 || cropHeight > height - y { throw ArgumentOutOfRangeException("cropHeight") }
    return withPixels[ImageSource](px -> {
      let (outBuf, ds) = ([cropWidth * cropHeight * 4]uint8, cropWidth * 4)
      for r in 0 ... cropHeight {
        px.AsSpan(((y + r) * width + x) * 4, ds).CopyTo(outBuf.AsSpan(r * ds, ds))
      }
      Adopt(cropWidth, cropHeight, outBuf)
    })
  }

  /// Creates a new owned source resampled to the requested positive pixel dimensions.
  /// Returns a retained owner sharing pixels when dimensions match.
  /// @param targetWidth The positive output width in pixels.
  /// @param targetHeight The positive output height in pixels.
  /// @param cancellationToken Cancels resampling before completion.
  /// @returns A new owned image source at the target dimensions.
  public func Resize(targetWidth int32, targetHeight int32,
    cancellationToken CancellationToken = default(CancellationToken)) ImageSource {
    if targetWidth <= 0 || int64(targetWidth) > Int64.MaxValue / Math.Max(1L, int64(targetHeight)) / 4L
      || int64(targetWidth) * int64(targetHeight) * 4L > Int32.MaxValue {
      throw ArgumentOutOfRangeException("targetWidth")
    }
    if targetHeight <= 0 { throw ArgumentOutOfRangeException("targetHeight") }
    cancellationToken.ThrowIfCancellationRequested()
    if targetWidth == width && targetHeight == height { return RetainSource() }
    return withPixels[ImageSource](px -> Adopt(targetWidth, targetHeight,
      RasterImageDecoder.Resample(px, width, height, targetWidth, targetHeight, 1, cancellationToken)))
  }

  /// Encodes this source as owned PNG bytes with straight RGBA pixels.
  /// Encoding is synchronous and can run outside the UI thread.
  /// @returns The encoded PNG bytes.
  /// @exception ObjectDisposedException when this source is disposed.
  public func EncodePng() []uint8 ->
    withPixels[[]uint8](px -> EncodePng(width, height, px, true, Int32.MaxValue))

  /// Writes this source as a straight-RGBA PNG directly to the destination stream without closing it.
  /// @param stream The writable destination stream.
  public func SavePng(stream Stream) {
    ArgumentNullException.ThrowIfNull(stream)
    let cur = retainOrThrow()
    try { WritePng(stream, width, height, cur.Pixels()!!, true, Int32.MaxValue) } finally { cur.Release() }
  }

  /// Saves this source as a straight-RGBA PNG file at the given local path.
  /// @param path The destination file path.
  public func SavePng(path string) {
    if String.IsNullOrWhiteSpace(path) { throw ArgumentException("Destination path required", "path") }
    using let file = File.Create(path)
    SavePng(file)
  }
}

internal sealed class NoImage : ImageSource {
  internal init() : base() { }
  public override func Dispose() { }
}

internal class ImageSourceLease : IDisposable {
  private let gate object = Object()
  private var regs List[ImageSourceCompletion]?
  private var payload DecodedImage?
  private var completed bool
  private var failed bool
  private var error Exception?
  private var disposed bool
  private var verSnap int64
  private var verProv ImageSource?
  private var ownerPost ((Action) -> void)?
  private var ownerTid int32

  /// Raised synchronously once when Goo releases this binding.
  public event Released Action
  /// Creates a pending provider binding.
  public init() { }

  internal init(source ImageSource) {
    payload = source.retainImage()
    completed = true
    failed = payload == nil
  }

  internal init(decoded DecodedImage?) {
    completed = true
    if let cur = decoded {
      cur.Retain()
      payload = cur
      failed = !cur.IsValid
    } else { failed = true }
  }

  internal func BindContentVersion(version int64, provider ImageSource? = nil) bool {
    if version <= 0L { throw ArgumentOutOfRangeException("version") }
    lock gate {
      if disposed || (verSnap != 0L && verSnap != version) { return false }
      verProv = provider
      if verSnap == 0L { verSnap = version }
      return true
    }
  }

  internal func BindOwner(post ((Action) -> void)?, threadId int32) {
    if threadId == 0 { return }
    lock gate {
      if disposed || ownerTid != 0 { return }
      ownerPost = post
      ownerTid = threadId
    }
  }

  /// Gets whether the provider completed this binding.
  public prop IsComplete bool { get { lock gate { return completed } } }
  /// Gets whether this binding completed without an image.
  public prop IsFailed bool { get { lock gate { return completed && failed } } }
  /// Gets whether Goo released this binding.
  public prop IsDisposed bool { get { lock gate { return disposed } } }
  /// Completes this binding as a failure.
  /// @returns False when this binding was already completed or released.
  /// @param error The exception of the loader, when there is one.
  public func Fail(error Exception? = nil) bool -> complete(nil, error)
  internal prop Error Exception? { get { lock gate { return error } } }
  internal func Result() DecodedImage? { lock gate { return payload } }

  /// Completes this binding with a retained source resource.
  /// @param source The source whose image the binding retains.
  /// @returns False when this binding was already completed or released.
  public func Complete(source ImageSource) bool {
    ArgumentNullException.ThrowIfNull(source)
    return complete(source, nil)
  }

  private func snapVer() (bool, ImageSource?, int64) {
    lock gate { return (!disposed && !completed, verProv, verSnap) }
  }

  private func dispatch(r ImageSourceCompletion, post ((Action) -> void)?, tid int32) {
    if let q = post && Environment.CurrentManagedThreadId != tid {
      try { q(() -> r.Invoke()) } catch (_ Exception) { r.Dispose() }
    } else { r.Invoke() }
  }

  private func complete(source ImageSource?, cause Exception?) bool {
    let (ok0, prov, snap) = snapVer()
    if !ok0 || !verOk(prov, snap) { return false }
    let ret = source?.retainImage()
    let (ok1, fp, fs) = snapVer()
    var (done, ok, post, tid) = (cast[([]ImageSourceCompletion)?](nil), false,
      cast[((Action) -> void)?](nil), 0)
    if ok1 && Object.ReferenceEquals(prov, fp) && snap == fs && verOk(fp, fs) {
      lock gate {
        if !disposed && !completed && Object.ReferenceEquals(verProv, fp) && verSnap == fs {
          completed = true
          payload = ret
          failed = ret == nil
          error = cause
          done = drainRegs()
          post = ownerPost
          tid = ownerTid
          ok = true
        }
      }
    }
    if !ok {
      ret?.Release()
      return false
    }
    if let list = done { for r in list { dispatch(r, post, tid) } }
    return true
  }

  private func drainRegs() ([]ImageSourceCompletion)? {
    guard let list = regs && list.Count != 0 else { return nil }
    let arr = list.ToArray()
    list.Clear()
    return arr
  }

  private func verOk(prov ImageSource?, snap int64) bool {
    guard let p = prov else { return snap == 0L }
    if snap <= 0L { return false }
    try { return p.ContentVersion == snap } catch (_ Exception) { return false }
  }

  internal func OnCompleted(callback Action) ImageSourceCompletion {
    ArgumentNullException.ThrowIfNull(callback)
    let reg = ImageSourceCompletion(callback, gate)
    var (now, post, tid) = (false, cast[((Action) -> void)?](nil), 0)
    lock gate {
      if disposed { reg.Dispose() }
      else if completed {
        now = true
        post = ownerPost
        tid = ownerTid
      } else { (regs ??= List[ImageSourceCompletion]()).Add(reg) }
    }
    if now { dispatch(reg, post, tid) }
    return reg
  }

  /// Releases the retained result and notifies the provider.
  public func Dispose() {
    var (cur, cancelled) = (cast[DecodedImage?](nil), cast[([]ImageSourceCompletion)?](nil))
    lock gate {
      if disposed { return }
      disposed = true
      cur = payload
      payload = nil
      verProv = nil
      cancelled = drainRegs()
      ownerPost = nil
      ownerTid = 0
    }
    if let list = cancelled { for r in list { r.Dispose() } }
    cur?.Release()
    try { Released?.Invoke() } catch (_ Exception) { }
  }
}

internal class ImageSourceCompletion(callback Action, gate object) : IDisposable {
  private var cb Action? = callback
  public func Dispose() { lock gate { cb = nil } }
  internal func Invoke() {
    var cur Action?
    lock gate {
      cur = cb
      cb = nil
    }
    cur?.Invoke()
  }
}
