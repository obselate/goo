package Goo

import System
import System.Threading

internal sealed class DecodedImage : IProfiledManagedResource {
  public prop ProfileIdentity FrameResourceIdentity? { get; set }
  shared {
    private var nextId int64
    private let failed DecodedImage = DecodedImage()
    internal prop Failed DecodedImage { get -> failed }
    internal func AllocateRuntimeId() uint64 -> uint64(Interlocked.Increment(&nextId))

    internal func FromRgba(w int32, h int32, src ReadOnlySpan[uint8]) DecodedImage {
      if w <= 0 || h <= 0 || int64(w) > Int64.MaxValue / int64(h) / 4L
        || int64(w) * int64(h) * 4L != int64(src.Length) { return Failed }
      return DecodedImage(w, h, src.ToArray())
    }

    internal func FromTransferredRgba(w int32, h int32, src []uint8, released Action? = nil) DecodedImage ->
      DecodedImage(w, h, src, released)
  }

  private let gate object = Object()
  private var pixels ([]uint8)?
  private var refs int32
  private var disposed bool
  private var released Action?
  private var bound bool
  internal let RuntimeId uint64
  internal prop Width int32 { get; private set }
  internal prop Height int32 { get; private set }
  internal prop IsValid bool { get -> pixels != nil && !disposed }
  internal prop CacheOnly bool { get { lock gate { return refs == 1 && !disposed } } }
  private init() { GC.SuppressFinalize(this) }

  private init(w int32, h int32, owned []uint8, release Action? = nil) {
    Width = w
    Height = h
    pixels = owned
    refs = 1
    released = release
    RuntimeId = AllocateRuntimeId()
    if let rec = FrameRecorder.Current { Profile(rec, false) }
  }

  internal func BindRenderer() bool {
    Volatile.Write(&bound, true)
    return IsValid
  }

  internal func Profile(rec FrameRecorder, baseline bool) uint64 {
    let id = rec.ManagedResource(this, out var first)
    if first || !baseline {
      rec.Resource(FrameResourceKind.ImageSource, id, VulkanDiagnosticEventIds.ResourceCreate,
        "image.decoded", bytes: uint64(Width) * uint64(Height) * 4uL,
        width: Width, height: Height, baseline: baseline)
    }
    return id
  }

  internal func Retain() { lock gate { if pixels != nil && !disposed { refs++ } } }

  internal func Release() {
    var done Action?
    lock gate {
      if pixels == nil || disposed || --refs > 0 { return }
      if let rec = FrameRecorder.Current {
        rec.Resource(FrameResourceKind.ImageSource, Profile(rec, true),
          VulkanDiagnosticEventIds.ResourceEvict, "image.decoded.release")
        rec.ReleaseManagedResource(this)
      }
      disposed = true
      pixels = nil
      done = released
      released = nil
    }
    GC.SuppressFinalize(this)
    if Volatile.Read(&bound) { ImageSource.BumpDisposeEpoch() }
    if let cb = done { try { cb.Invoke() } catch (_ Exception) { } }
  }

  deinit { if !disposed && Volatile.Read(&bound) { ImageSource.BumpDisposeEpoch() } }
  internal func Pixels() ([]uint8)? { lock gate { return pixels } }
}
