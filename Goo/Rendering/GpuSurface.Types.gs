package Goo

import System
import System.Runtime.InteropServices

/// Reports GPU surface session, import, and publication outcomes.
public enum GpuSurfaceStatus {
  /// The operation succeeded.
  Success;
  /// Zero-copy GPU surface import is unsupported on this platform or device.
  Unsupported;
  /// The texture format, tiling, dimensions, or alpha mode is unsupported.
  UnsupportedFormat;
  /// The requested synchronization primitive, layout, or queue family is unsupported.
  UnsupportedSynchronization;
  /// The handle belongs to a different GPU device or driver.
  WrongDevice;
  /// The texture belongs to a previous device generation.
  StaleGeneration;
  /// The texture slot or frame ring is currently busy.
  Busy;
  /// The graphics device was lost.
  DeviceLost;
  /// The window or session is closed.
  Closed;
  /// The native import or synchronization call failed.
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

/// Identifies how GpuSurface filters frame pixels when a frame is scaled.
public enum GpuSurfaceSampling {
  /// Blends the four nearest frame pixels.
  Linear;
  /// Uses the nearest frame pixel. Keeps hard pixel edges.
  Nearest;
}

/// Reports the terminal outcome of a published GPU frame lease.
public enum GpuSurfaceFrameStatus {
  /// The frame was sampled and released after GPU completion.
  Released;
  /// A newer pending frame replaced this frame before sampling.
  Dropped;
  /// The graphics device was lost before completion.
  DeviceLost;
  /// The session or window closed before sampling.
  Closed;
}

/// Describes one explicit memory plane for DMA-BUF texture import.
public struct GpuTexturePlane : IEquatable[GpuTexturePlane] {
  /// Gets the byte offset of this plane.
  public prop Offset uint64 { get; init; }
  /// Gets the row stride in bytes.
  public prop RowPitch uint64 { get; init; }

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
public class GpuVulkanTextureDescription {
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
  public prop AllocationSize uint64 { get; init; }
  /// Gets the image binding offset in bytes.
  public prop MemoryOffset uint64 { get; init; }
  /// Gets the producer allocation memory type index.
  public prop MemoryTypeIndex uint32 { get; init; }
  /// Gets the matching numeric VkImageCreateFlags: 0,
  /// or VK_IMAGE_CREATE_MUTABLE_FORMAT_BIT for an SRGB image that is not a DMA-BUF.
  public prop ImageCreateFlags uint32 { get; init; }
  /// Gets the exact numeric VkImageUsageFlags, including sampled usage.
  public prop ImageUsage uint32 { get; init; }
  /// Gets whether the producer used a dedicated image allocation.
  public prop DedicatedAllocation bool { get; init; }
  /// Gets the explicit DRM format modifier for DMA-BUF import.
  public prop DrmModifier uint64 { get; init; }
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
  public prop Value uint64 { get; init; }
  /// Gets the producer's released numeric VkImageLayout.
  public prop ImageLayout int32 { get; init; }
  /// Gets the released external or foreign queue family index.
  public prop QueueFamily uint32 { get; init; }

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
    /// @param queueFamily The released external or foreign queue family index. Default VK_QUEUE_FAMILY_EXTERNAL.
    /// @returns Ready synchronization metadata.
    public func AlreadyComplete(imageLayout int32, queueFamily uint32 = 0xFFFFFFFEu) GpuSurfaceSync ->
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
  /// Gets the terminal frame status.
  public prop Status GpuSurfaceFrameStatus { get; }
  /// Gets an owned completion or unused acquire handle. Dispose the handle after use.
  public prop ReleaseSync SafeHandle? { get; }
  /// Gets the synchronization value for the returned handle, when present.
  public prop Value uint64 { get; }

  internal init(status GpuSurfaceFrameStatus, releaseSync SafeHandle? = nil, value uint64 = 0uL) {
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

/// Reports a zero-copy GPU texture import outcome.
public data struct GpuSurfaceImportResult {
  /// Gets the import status.
  public prop Status GpuSurfaceStatus { get; }
  /// Gets the caller-owned imported texture on Success, otherwise nil.
  public prop Texture GpuSurfaceTexture? { get; }
  /// Gets a bounded failure explanation.
  public prop Detail string { get; }

  internal init(status GpuSurfaceStatus, texture GpuSurfaceTexture? = nil, detail string = "") {
    Status = status
    Texture = texture
    Detail = if detail.Length > 256 { detail.Substring(0, 256) } else { detail }
  }
}

/// Reports whether a session can import one texture format through one memory handle kind.
public struct GpuSurfaceFormatSupport : IEquatable[GpuSurfaceFormatSupport] {
  /// Gets Success when the driver can import the format, otherwise an explicit status.
  public prop Status GpuSurfaceStatus { get; }
  /// Gets the DRM format modifiers that DmaBuf imports accept. Empty for other handle kinds.
  public prop DrmModifiers ReadOnlyMemory[uint64] { get; }

  internal init(status GpuSurfaceStatus, drmModifiers []uint64) {
    Status = status
    DrmModifiers = ReadOnlyMemory[uint64](drmModifiers)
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

/// Reports creating a GpuSurfaceSession on a Window.
public data struct GpuSurfaceSessionResult {
  /// Gets the session creation status.
  public prop Status GpuSurfaceStatus { get; }
  /// Gets the caller-owned session on Success, otherwise nil.
  public prop Session GpuSurfaceSession? { get; }
  /// Gets a bounded failure explanation.
  public prop Detail string { get; }

  internal init(status GpuSurfaceStatus, session GpuSurfaceSession? = nil, detail string = "") {
    Status = status
    Session = session
    Detail = if detail.Length > 256 { detail.Substring(0, 256) } else { detail }
  }
}
