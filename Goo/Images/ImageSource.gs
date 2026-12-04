package Goo

import System
import System.Collections.Generic
import System.Threading

/// Supplies one bitmap image binding when a Goo element mounts.
public interface ImageSourceProvider {
  /// Gets the content version used to invalidate mounted image bindings.
  prop ContentVersion uint64 { get }
  /// Occurs when provider-backed image content changes.
  event ContentChanged Action
  /// Creates the lease Goo owns and disposes for one mounted element.
  func Acquire() ImageSourceLease;
}

/// Owns one immutable premultiplied RGBA image resource.
public partial class ImageSource : ImageSourceProvider, IDisposable {
  shared {
    /// Creates an immutable source by taking ownership of an exact pixel buffer.
    /// @param width The positive pixel width.
    /// @param height The positive pixel height.
    /// @param pixels The exact row-major premultiplied RGBA buffer transferred to Goo.
    /// @param released Called exactly once after Goo can no longer read the transferred array.
    /// @returns The owned image source.
    public func Transfer(width int32, height int32, pixels []uint8,
      released Action) ImageSource {
        validate(width, height, pixels)
        if Object.ReferenceEquals(released, nil) { throw ArgumentNullException("released") }
        let created = DecodedImage.FromTransferredRgba(width, height, pixels, released)
        return ImageSource(width, height, created)
      }

    internal func Adopt(width int32, height int32, pixels []uint8) ImageSource ->
      ImageSource(width, height, DecodedImage.FromTransferredRgba(width, height, pixels))

    private var disposeEpoch int64
    internal prop DisposeEpoch int64 { get -> Interlocked.Read(&disposeEpoch) }
    internal func BumpDisposeEpoch() { Interlocked.Increment(&disposeEpoch) }

    private func validate(width int32, height int32, pixels []uint8) {
      if Object.ReferenceEquals(pixels, nil) { throw ArgumentNullException("pixels") }
      validateSpan(width, height, pixels.Length)
    }

    private func validateSpan(width int32, height int32, length int32) {
      if width <= 0 { throw ArgumentOutOfRangeException("width") }
      if height <= 0 { throw ArgumentOutOfRangeException("height") }
      if int64(width) > Int64.MaxValue / int64(height) / int64(4) {
        throw ArgumentOutOfRangeException("width")
      }
      let required = int64(width) * int64(height) * int64(4)
      if required != int64(length) {
        throw ArgumentException("Pixels must exactly fill the image", "pixels")
      }
    }
  }

  private let gate object
  private var image DecodedImage?
  private let width int32
  private let height int32
  private var disposed bool
  internal let DecodedRuntimeId uint64

  /// Copies exactly Width times Height premultiplied RGBA pixels into an owned image.
  /// @param width The positive pixel width.
  /// @param height The positive pixel height.
  /// @param pixels The row-major premultiplied RGBA pixels.
  public init(width int32, height int32, pixels []uint8) {
    gate = Object()
    validate(width, height, pixels)
    let created = DecodedImage.FromRgba(width, height, ReadOnlySpan[uint8](pixels))
    if !created.IsValid {
      created.Release()
      throw InvalidOperationException("Unable to create image source")
    }
    this.width = width
    this.height = height
    image = created
    DecodedRuntimeId = created.RuntimeId
  }

  /// Copies exactly Width times Height premultiplied RGBA pixels from a span into an owned image.
  /// @param width The positive pixel width.
  /// @param height The positive pixel height.
  /// @param pixels The row-major premultiplied RGBA pixels.
  public init(width int32, height int32, pixels ReadOnlySpan[uint8]) {
    gate = Object()
    validateSpan(width, height, pixels.Length)
    let created = DecodedImage.FromRgba(width, height, pixels)
    if !created.IsValid {
      created.Release()
      throw InvalidOperationException("Unable to create image source")
    }
    this.width = width
    this.height = height
    image = created
    DecodedRuntimeId = created.RuntimeId
  }

  internal init(width int32, height int32, created DecodedImage) {
    gate = Object()
    this.width = width
    this.height = height
    image = created
    DecodedRuntimeId = created.RuntimeId
  }

  /// Gets this immutable source's pixel width.
  public prop Width int32 { get -> width }
  /// Gets this immutable source's pixel height.
  public prop Height int32 { get -> height }
  /// Gets the current image content version.
  public prop ContentVersion uint64 { get -> 1uL }
  /// Never raised by immutable ImageSource. Satisfies ImageSourceProvider.
  public event ContentChanged Action
  /// Gets whether this source has released its owner reference.
  public prop IsDisposed bool {
    get {
      var result bool
      lock gate { result = disposed }
      return result
    }
  }

  /// Creates an already-completed binding that retains this source until release.
  /// @returns The completed binding for this source.
  public func Acquire() ImageSourceLease -> ImageSourceLease(this)

  /// Releases this source's owner reference. Existing mounted leases stay valid.
  public func Dispose() {
    var current DecodedImage?
    var release bool
    lock gate {
      if !disposed {
        disposed = true
        current = image
        image = nil
        release = true
      }
    }
    if release {
      current?.Release()
    }
  }

  internal func ProfileIdentity(recorder FrameRecorder) uint64 {
    lock gate {
      if let current = image { return current.Profile(recorder, true) }
      return 0uL
    }
  }

  internal prop CacheOnly bool { get { lock gate { return image?.CacheOnly == true } } }

  internal func PeekImage() DecodedImage? {
    lock gate { return if disposed { nil } else { image } }
  }

  internal func retainImage() DecodedImage? {
    lock gate {
      if disposed { return nil }
      if let current = image {
        current.Retain()
        return current
      }
    }
    return nil
  }

  internal func RetainSource() ImageSource {
    guard let retained = retainImage() else { throw ObjectDisposedException("ImageSource") }
    return ImageSource(width, height, retained)
  }
}

/// Owns one bitmap provider result while it is mounted by Goo.
public class ImageSourceLease : IDisposable {
  private let gate object = Object()
  private var registrations List[ImageSourceCompletion]?
  private var payload DecodedImage?
  private var completed bool
  private var failed bool
  private var disposed bool
  private var versionSnapshot uint64
  private var contentVersionProvider ImageSourceProvider?
  private var ownerPost ((Action) -> void)?
  private var ownerThreadId int32

  /// Raised synchronously once when Goo releases this binding.
  public event Released Action

  /// Creates a pending provider binding.
  public init() { }

  internal init(source ImageSource) {
    let retained = source.retainImage()
    completed = true
    payload = retained
    failed = retained == nil
  }

  internal init(decoded DecodedImage?) {
    completed = true
    if let current = decoded {
      current.Retain()
      payload = current
      failed = !current.IsValid
    } else {
      failed = true
    }
  }

  internal func BindContentVersion(version uint64) bool -> BindContentVersion(version, nil)

  internal func BindContentVersion(version uint64, provider ImageSourceProvider?) bool {
    if version == 0uL { throw ArgumentOutOfRangeException("version") }
    lock gate {
      if disposed { return false }
      if versionSnapshot != 0uL && versionSnapshot != version { return false }
      contentVersionProvider = provider
      if completed {
        if versionSnapshot == 0uL { versionSnapshot = version }
        return true
      }
      versionSnapshot = version
      return true
    }
  }

  internal func BindOwner(post ((Action) -> void)?, threadId int32) {
    if threadId == 0 { return }
    lock gate {
      if disposed || ownerThreadId != 0 { return }
      ownerPost = post
      ownerThreadId = threadId
      if let list = registrations {
        for registration in list {
          registration.BindOwner(post, threadId)
        }
      }
    }
  }

  /// Gets whether the provider completed this binding.
  public prop IsComplete bool {
    get {
      var result bool
      lock gate { result = completed }
      return result
    }
  }
  /// Gets whether this binding completed without an image.
  public prop IsFailed bool {
    get {
      var result bool
      lock gate { result = completed && failed }
      return result
    }
  }
  /// Gets whether Goo released this binding.
  public prop IsDisposed bool {
    get {
      var result bool
      lock gate { result = disposed }
      return result
    }
  }

  /// Completes this binding with a retained source resource.
  /// @param source The source whose image the binding retains.
  /// @returns False when this binding was already completed or released.
  public func Complete(source ImageSource) bool {
    if Object.ReferenceEquals(source, nil) { throw ArgumentNullException("source") }
    return complete(source)
  }

  private func complete(source ImageSource?) bool {
    var completedRegistrations ([]ImageSourceCompletion)? = nil
    var provider ImageSourceProvider?
    var snapshot uint64
    var retained DecodedImage?
    var finalProvider ImageSourceProvider?
    var finalSnapshot uint64
    lock gate {
      if disposed || completed { return false }
      provider = contentVersionProvider
      snapshot = versionSnapshot
    }
    if !providerVersionMatches(provider, snapshot) { return false }
    if let currentSource = source { retained = currentSource.retainImage() }
    lock gate {
      if disposed || completed {
        finalProvider = nil
        finalSnapshot = 0uL
      } else {
        finalProvider = contentVersionProvider
        finalSnapshot = versionSnapshot
      }
    }
    if !Object.ReferenceEquals(provider, finalProvider) || snapshot != finalSnapshot
      || !providerVersionMatches(finalProvider, finalSnapshot) {
        retained?.Release()
        return false
      }
    var published bool
    lock gate {
      if disposed || completed || !Object.ReferenceEquals(contentVersionProvider, finalProvider)
        || versionSnapshot != finalSnapshot {
          published = false
        } else {
          completed = true
          payload = retained
          failed = retained == nil
          if let list = registrations && list.Count > 0 {
            completedRegistrations = list.ToArray()
            list.Clear()
          }
          published = true
        }
    }
    if !published {
      retained?.Release()
      return false
    }
    if let current = completedRegistrations {
      for registration in current { registration.InvokeOnOwner() }
    }
    return true
  }

  private func providerVersionMatches(provider ImageSourceProvider?, snapshot uint64) bool {
    if let currentProvider = provider {
      if snapshot == 0uL { return false }
      var currentVersion uint64
      try { currentVersion = currentProvider.ContentVersion } catch (error Exception) { return false }
      return currentVersion != 0uL && currentVersion == snapshot
    }
    return snapshot == 0uL
  }

  /// Completes this binding as a failure.
  /// @returns False when this binding was already completed or released.
  public func Fail() bool -> complete(nil)

  internal func OnCompleted(callback Action) ImageSourceCompletion {
    if Object.ReferenceEquals(callback, nil) { throw ArgumentNullException("callback") }
    let registration = ImageSourceCompletion(callback, gate)
    var invokeNow bool
    lock gate {
      registration.BindOwner(ownerPost, ownerThreadId)
      if completed && !disposed {
        invokeNow = true
      } else if !disposed {
        registrations ??= List[ImageSourceCompletion]()
        registrations!!.Add(registration)
      } else {
        registration.Dispose()
      }
    }
    if invokeNow { registration.InvokeOnOwner() }
    return registration
  }

  /// Releases the retained result and notifies the provider.
  public func Dispose() {
    var current DecodedImage?
    var cancelled ([]ImageSourceCompletion)? = nil
    var release bool
    lock gate {
      if !disposed {
        disposed = true
        current = payload
        payload = nil
        contentVersionProvider = nil
        if let list = registrations && list.Count > 0 {
          cancelled = list.ToArray()
          list.Clear()
        }
        ownerPost = nil
        ownerThreadId = 0
        release = true
      }
    }
    if !release { return }
    if let currentCancelled = cancelled {
      for registration in currentCancelled { registration.Dispose() }
    }
    current?.Release()
    try { Released?.Invoke() } catch (error Exception) { }
  }

  internal func Result() DecodedImage? {
    var result DecodedImage?
    lock gate { result = payload }
    return result
  }
}

internal class ImageSourceCompletion : IDisposable {
  private let gate object
  private var callback Action?
  private var ownerPost ((Action) -> void)?
  private var ownerThreadId int32

  internal init(callback Action, gate object) {
    this.gate = gate
    this.callback = callback
  }

  internal func BindOwner(post ((Action) -> void)?, threadId int32) {
    if threadId == 0 { return }
    lock gate {
      if ownerThreadId == 0 {
        ownerPost = post
        ownerThreadId = threadId
      }
    }
  }

  public func Dispose() {
    lock gate { callback = nil }
  }

  internal func Invoke() {
    var current Action?
    lock gate {
      current = callback
      callback = nil
    }
    current?.Invoke()
  }

  internal func InvokeOnOwner() {
    var post ((Action) -> void)?
    var threadId int32
    lock gate {
      post = ownerPost
      threadId = ownerThreadId
    }
    if let queue = post {
      if Environment.CurrentManagedThreadId != threadId {
        try { queue(func() { Invoke() }) } catch (error Exception) { Dispose() }
        return
      }
    }
    Invoke()
  }
}
