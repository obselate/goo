package Goo.Embedding

import Goo
import System
import System.Runtime.InteropServices

/// Reports internal GPU surface session, import, and publication outcomes.
internal enum GpuSurfaceStatus {
  Success;
  Unsupported;
  UnsupportedFormat;
  UnsupportedSynchronization;
  WrongDevice;
  StaleGeneration;
  Busy;
  DeviceLost;
  Closed;
  Failed;
}

/// Identifies an exported Vulkan external memory handle kind.
public enum GpuTextureHandleKind {
  /// POSIX opaque file descriptor (VK_EXTERNAL_MEMORY_HANDLE_TYPE_OPAQUE_FD_BIT).
  OpaqueFd;
  /// Linux DMA-BUF file descriptor with explicit DRM modifier and plane layouts.
  DmaBuf;
  /// Windows opaque NT handle (VK_EXTERNAL_MEMORY_HANDLE_TYPE_OPAQUE_WIN32_BIT).
  OpaqueWin32;
  /// Windows D3D11 shared NT texture handle.
  D3D11TextureNt;
  /// Windows D3D12 shared NT resource handle.
  D3D12Resource;
}

/// Identifies a producer completion dependency for a published GPU frame.
public enum GpuSurfaceSyncKind {
  /// POSIX opaque timeline semaphore file descriptor.
  OpaqueFdSemaphore;
  /// Linux sync_file fence file descriptor.
  SyncFd;
  /// Windows opaque timeline semaphore NT handle.
  OpaqueWin32Semaphore;
  /// Windows D3D12 shared fence NT handle.
  D3D12Fence;
  /// macOS MTLSharedEvent pointer.
  MetalSharedEvent;
  /// Producer GPU work is already complete before Publish is called.
  AlreadyComplete;
}

/// Identifies alpha storage of imported GPU surface pixels.
public enum GpuSurfaceAlphaMode {
  /// RGB channels are premultiplied by alpha.
  Premultiplied;
  /// Surface pixels are treated as opaque (alpha forced to 1).
  Opaque;
}

/// Reports the internal terminal outcome of a published GPU frame lease.
internal enum GpuSurfaceFrameStatus {
  Released;
  Dropped;
  DeviceLost;
  Closed;
}

/// Describes one explicit memory plane for DMA-BUF texture import.
public struct GpuTexturePlane : IEquatable[GpuTexturePlane] {
  private var offset int64
  private var rowPitch int64

  /// Gets the byte offset of this plane.
  public prop Offset int64 {
    get -> offset
    init {
      if value < 0L { throw ArgumentOutOfRangeException("Offset") }
      offset = value
    }
  }
  /// Gets the row stride in bytes.
  public prop RowPitch int64 {
    get -> rowPitch
    init {
      if value < 0L { throw ArgumentOutOfRangeException("RowPitch") }
      rowPitch = value
    }
  }

  /// Reports whether this plane equals another.
  public func Equals(other GpuTexturePlane) bool -> Offset == other.Offset && RowPitch == other.RowPitch

  /// Reports whether this plane equals another object.
  public override func Equals(obj object?) bool -> if obj is GpuTexturePlane other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Offset, RowPitch)
}

/// Reports whether two GPU texture planes are equal.
public func (left GpuTexturePlane) operator == (right GpuTexturePlane) bool -> left.Equals(right)

/// Reports whether two GPU texture planes differ.
public func (left GpuTexturePlane) operator != (right GpuTexturePlane) bool -> !left.Equals(right)

/// Describes a borrowed exportable 2D Vulkan allocation. Goo duplicates Memory before import.
public sealed class GpuVulkanTextureDescription {
  private var allocationSize int64
  private var memoryOffset int64
  private var memoryTypeIndex int32

  /// Creates allocation metadata. Set required image and allocation fields before import.
  public init() { }

  /// Gets the native memory handle type.
  public prop HandleKind GpuTextureHandleKind { get; init; }
  /// Gets the borrowed memory handle. The caller retains ownership.
  public prop Memory SafeHandle { get; init; }
  /// Gets the producer physical device UUID, exactly 16 bytes for opaque imports.
  public prop DeviceUuid ReadOnlyMemory[uint8] { get; init; }
  /// Gets the producer driver UUID, exactly 16 bytes for opaque imports.
  public prop DriverUuid ReadOnlyMemory[uint8] { get; init; }
  /// Gets the allocation width in pixels.
  public prop Width int32 { get; init; }
  /// Gets the allocation height in pixels.
  public prop Height int32 { get; init; }
  /// Gets the numeric VkFormat: RGBA8 or BGRA8, UNORM or SRGB.
  /// Goo samples the stored bytes as encoded sRGB in both cases.
  /// An SRGB image that is not a DMA-BUF needs VK_IMAGE_CREATE_MUTABLE_FORMAT_BIT and a VkImageFormatListCreateInfo
  /// that lists the SRGB format, then its UNORM format.
  public prop Format int32 { get; init; }
  /// Gets the numeric VkImageTiling.
  public prop Tiling int32 { get; init; }
  /// Gets the exported allocation size in bytes.
  public prop AllocationSize int64 {
    get -> allocationSize
    init {
      if value < 0L { throw ArgumentOutOfRangeException("AllocationSize") }
      allocationSize = value
    }
  }
  /// Gets the image binding offset in bytes.
  public prop MemoryOffset int64 {
    get -> memoryOffset
    init {
      if value < 0L { throw ArgumentOutOfRangeException("MemoryOffset") }
      memoryOffset = value
    }
  }
  /// Gets the producer allocation memory type index.
  public prop MemoryTypeIndex int32 {
    get -> memoryTypeIndex
    init {
      if value < 0 { throw ArgumentOutOfRangeException("MemoryTypeIndex") }
      memoryTypeIndex = value
    }
  }
  /// Gets the matching numeric VkImageCreateFlags: 0,
  /// or VK_IMAGE_CREATE_MUTABLE_FORMAT_BIT for an SRGB image that is not a DMA-BUF.
  public prop ImageCreateFlags int32 { get; init; }
  /// Gets the exact numeric VkImageUsageFlags, including sampled usage.
  public prop ImageUsage int32 { get; init; }
  /// Gets whether the producer used a dedicated image allocation.
  public prop DedicatedAllocation bool { get; init; }
  /// Gets the explicit DRM format modifier for DMA-BUF import.
  public prop DrmModifier int64 { get; init; }
  /// Gets the explicit DRM plane layouts.
  public prop Planes ReadOnlyMemory[GpuTexturePlane] { get; init; }
}

/// Describes visible source pixels for one published GPU frame.
/// Zero Width or Height spans the remaining texture extent from X or Y. Zero Orientation defaults to 1 (upright).
public struct GpuSurfaceFrame : IEquatable[GpuSurfaceFrame] {
  /// Gets the crop left edge in pixels.
  public prop X int32 { get; init; }
  /// Gets the crop top edge in pixels.
  public prop Y int32 { get; init; }
  /// Gets the crop width in pixels, or 0 for texture.Width minus X.
  public prop Width int32 { get; init; }
  /// Gets the crop height in pixels, or 0 for texture.Height minus Y.
  public prop Height int32 { get; init; }
  /// Gets the EXIF orientation from 1 through 8, or 0 for upright (1).
  public prop Orientation int32 { get; init; }
  /// Gets the source alpha storage mode. Default Premultiplied.
  public prop AlphaMode GpuSurfaceAlphaMode { get; init; }

  /// Reports whether this frame description equals another.
  public func Equals(other GpuSurfaceFrame) bool ->
    X == other.X && Y == other.Y && Width == other.Width && Height == other.Height
      && Orientation == other.Orientation && AlphaMode == other.AlphaMode

  /// Reports whether this frame description equals another object.
  public override func Equals(obj object?) bool -> if obj is GpuSurfaceFrame other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(X, Y, Width, Height, Orientation, int32(AlphaMode))
}

/// Reports whether two GPU surface frames are equal.
public func (left GpuSurfaceFrame) operator == (right GpuSurfaceFrame) bool -> left.Equals(right)

/// Reports whether two GPU surface frames differ.
public func (left GpuSurfaceFrame) operator != (right GpuSurfaceFrame) bool -> !left.Equals(right)

/// Describes borrowed producer synchronization for a published GPU frame.
public struct GpuSurfaceSync : IEquatable[GpuSurfaceSync] {
  /// Gets the producer completion kind.
  public prop Kind GpuSurfaceSyncKind { get; init; }
  /// Gets the borrowed semaphore or fence handle.
  public prop Handle SafeHandle? { get; init; }
  /// Gets whether the payload is a timeline semaphore.
  public prop Timeline bool { get; init; }
  /// Gets the required timeline value.
  public prop Value int64 { get; init; }
  /// Gets the producer's released numeric VkImageLayout.
  public prop ImageLayout int32 { get; init; }
  /// Gets the released external or foreign queue family index.
  public prop QueueFamily int32 { get; init; }

  /// Reports whether this sync metadata equals another.
  public func Equals(other GpuSurfaceSync) bool ->
    Kind == other.Kind && Object.Equals(Handle, other.Handle) && Timeline == other.Timeline
      && Value == other.Value && ImageLayout == other.ImageLayout && QueueFamily == other.QueueFamily

  /// Reports whether this sync metadata equals another object.
  public override func Equals(obj object?) bool -> if obj is GpuSurfaceSync other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(int32(Kind), Handle, Timeline, Value, ImageLayout, QueueFamily)

  shared {
    /// Creates synchronization metadata for a frame whose producer GPU work is already complete.
    /// @param imageLayout The producer's released numeric VkImageLayout (for example GENERAL or SHADER_READ_ONLY_OPTIMAL).
    /// @param queueFamily The released external or foreign queue family index. Default -2 (VK_QUEUE_FAMILY_EXTERNAL).
    /// @returns Ready synchronization metadata.
    public func AlreadyComplete(imageLayout int32, queueFamily int32 = -2) GpuSurfaceSync ->
      GpuSurfaceSync{
        Kind: GpuSurfaceSyncKind.AlreadyComplete,
        ImageLayout: imageLayout,
        QueueFamily: queueFamily,
      }
  }
}

/// Reports whether two GPU surface sync values are equal.
public func (left GpuSurfaceSync) operator == (right GpuSurfaceSync) bool -> left.Equals(right)

/// Reports whether two GPU surface sync values differ.
public func (left GpuSurfaceSync) operator != (right GpuSurfaceSync) bool -> !left.Equals(right)

/// Reports the end of a published GPU frame lease. Wait the returned dependency before reuse.
public struct GpuSurfaceFrameRelease : IEquatable[GpuSurfaceFrameRelease] {
  internal prop Status GpuSurfaceFrameStatus { get; }
  /// Reports whether the frame was sampled by Goo before release.
  public prop WasSampled bool { get -> Status == GpuSurfaceFrameStatus.Released }
  /// Gets an owned completion or unused acquire handle. Dispose the handle after use.
  public prop ReleaseSync SafeHandle? { get; }
  /// Gets the synchronization value for the returned handle, when present.
  public prop Value int64 { get; }

  internal init(status GpuSurfaceFrameStatus, releaseSync SafeHandle? = nil, value int64 = 0L) {
    Status = status
    ReleaseSync = releaseSync
    Value = value
  }

  /// Reports whether this release equals another.
  public func Equals(other GpuSurfaceFrameRelease) bool ->
    Status == other.Status && Object.Equals(ReleaseSync, other.ReleaseSync) && Value == other.Value

  /// Reports whether this release equals another object.
  public override func Equals(obj object?) bool -> if obj is GpuSurfaceFrameRelease other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(int32(Status), ReleaseSync, Value)
}

/// Reports whether two GPU surface frame releases are equal.
public func (left GpuSurfaceFrameRelease) operator == (right GpuSurfaceFrameRelease) bool -> left.Equals(right)

/// Reports whether two GPU surface frame releases differ.
public func (left GpuSurfaceFrameRelease) operator != (right GpuSurfaceFrameRelease) bool -> !left.Equals(right)

/// Reports a zero-copy GPU texture import outcome internally.
internal data struct GpuSurfaceImportResult {
  internal prop Status GpuSurfaceStatus { get; }
  internal prop Texture GpuSurfaceTexture? { get; }
  internal prop Detail string { get; }

  internal init(status GpuSurfaceStatus, texture GpuSurfaceTexture? = nil, detail string = "") {
    Status = status
    Texture = texture
    Detail = if detail.Length > 256 { detail.Substring(0, 256) } else { detail }
  }
}

/// Reports whether a session can import one texture format through one memory handle kind.
public struct GpuSurfaceFormatSupport : IEquatable[GpuSurfaceFormatSupport] {
  internal prop Status GpuSurfaceStatus { get; }
  /// Reports whether the driver can import the requested format and handle kind.
  public prop IsSupported bool { get -> Status == GpuSurfaceStatus.Success }
  /// Gets the DRM format modifiers that DmaBuf imports accept. Empty for other handle kinds.
  public prop DrmModifiers ReadOnlyMemory[int64] { get; }

  internal init(status GpuSurfaceStatus, drmModifiers []int64) {
    Status = status
    DrmModifiers = ReadOnlyMemory[int64](drmModifiers)
  }

  /// Reports whether this format support equals another.
  public func Equals(other GpuSurfaceFormatSupport) bool ->
    Status == other.Status && DrmModifiers.Span.SequenceEqual(other.DrmModifiers.Span)

  /// Reports whether this format support equals another object.
  public override func Equals(obj object?) bool -> if obj is GpuSurfaceFormatSupport other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(int32(Status), DrmModifiers.Length)
}

/// Reports whether two GPU format support values are equal.
public func (left GpuSurfaceFormatSupport) operator == (right GpuSurfaceFormatSupport) bool -> left.Equals(right)

/// Reports whether two GPU format support values differ.
public func (left GpuSurfaceFormatSupport) operator != (right GpuSurfaceFormatSupport) bool -> !left.Equals(right)

/// Reports creating a GpuSurfaceSession on a Window internally.
internal data struct GpuSurfaceSessionResult {
  internal prop Status GpuSurfaceStatus { get; }
  internal prop Session GpuSurfaceSession? { get; }
  internal prop Detail string { get; }

  internal init(status GpuSurfaceStatus, session GpuSurfaceSession? = nil, detail string = "") {
    Status = status
    Session = session
    Detail = if detail.Length > 256 { detail.Substring(0, 256) } else { detail }
  }
}
