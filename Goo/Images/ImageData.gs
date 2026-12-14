package Goo

import System
import System.Threading

internal sealed class DecodedImage : IProfiledManagedResource {
  public prop ProfileIdentity FrameResourceIdentity? { get; set }
  shared {
    private var nextRuntimeId int64
    private let failed DecodedImage = DecodedImage()

    internal prop Failed DecodedImage { get -> failed }

    internal func AllocateRuntimeId() uint64 -> uint64(Interlocked.Increment(&nextRuntimeId))

    internal func FromRgba(width int32, height int32, source ReadOnlySpan[uint8]) DecodedImage {
      if width <= 0 || height <= 0 {
        return Failed
      }
      if int64(width) > Int64.MaxValue / int64(height) / int64(4) {
        return Failed
      }
      let required = int64(width) * int64(height) * int64(4)
      if required != int64(source.Length) || required > int64(Int32.MaxValue) {
        return Failed
      }
      let owned = [source.Length]uint8
      source.CopyTo(owned)
      return DecodedImage(width, height, owned)
    }

    internal func FromTransferredRgba(width int32, height int32, source []uint8,
      released Action? = nil) DecodedImage -> DecodedImage(width, height, source, released)
  }

  private let gate object
  private var pixels ([]uint8)?
  private var references int32
  private var disposed bool
  private var released Action?
  private var rendererBound bool
  internal let RuntimeId uint64

  private init() {
    gate = Object()
    pixels = nil
    RuntimeId = 0uL
    GC.SuppressFinalize(this)
  }

  private init(width int32, height int32, owned []uint8, release Action? = nil) {
    gate = Object()
    Width = width
    Height = height
    pixels = owned
    references = 1
    released = release
    RuntimeId = AllocateRuntimeId()
    if let recorder = FrameRecorder.Current { Profile(recorder, false) }
  }

  internal prop Width int32 { get; private set; }
  internal prop Height int32 { get; private set; }
  internal prop IsValid bool { get -> pixels != nil && !disposed }
  internal prop CacheOnly bool { get { lock gate { return references == 1 && !disposed } } }

  internal func BindRenderer() bool {
    Volatile.Write(&rendererBound, true)
    return IsValid
  }

  internal func Profile(recorder FrameRecorder, baseline bool) uint64 {
    let id = recorder.ManagedResource(this, out var first)
    if first || !baseline {
      recorder.Resource(FrameResourceKind.ImageSource, id, VulkanDiagnosticEventIds.ResourceCreate,
        "image.decoded", bytes: uint64(Width) * uint64(Height) * 4uL,
        width: Width, height: Height, baseline: baseline)
    }
    return id
  }

  internal func Retain() {
    lock gate {
      if pixels == nil || disposed {
        return
      }
      references++
    }
  }

  internal func Release() {
    var completion Action?
    var freed = false
    lock gate {
      if pixels == nil || disposed {
        return
      }
      references--
      if references == 0 {
        if let recorder = FrameRecorder.Current {
          recorder.Resource(FrameResourceKind.ImageSource, Profile(recorder, true),
            VulkanDiagnosticEventIds.ResourceEvict, "image.decoded.release")
          recorder.ReleaseManagedResource(this)
        }
        disposed = true
        pixels = nil
        completion = released
        released = nil
        freed = true
      }
    }
    if freed {
      GC.SuppressFinalize(this)
      if Volatile.Read(&rendererBound) { ImageSource.BumpDisposeEpoch() }
    }
    if let current = completion {
      try { current.Invoke() } catch (error Exception) { }
    }
  }

  deinit {
    if !disposed && Volatile.Read(&rendererBound) {
      ImageSource.BumpDisposeEpoch()
    }
  }

  internal func Pixels() ([]uint8)? {
    lock gate { return pixels }
  }
}
