package Goo.Embedding

import Goo
import System
import System.Collections.Generic
import System.Runtime.ExceptionServices
import System.Runtime.InteropServices
import System.Threading

private func nonNeg64(v int64, p string) int64 ->
  if v < 0L { throw ArgumentOutOfRangeException(p) } else { v }
private func clipDetail(d string) string -> d.Length > 256 ? d.Substring(0, 256) : d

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
  public prop Offset int64 { get -> offset init -> offset = nonNeg64(value, "Offset") }
  /// Gets the row stride in bytes.
  public prop RowPitch int64 { get -> rowPitch init -> rowPitch = nonNeg64(value, "RowPitch") }
  /// Reports whether another plane layout has the same offset and row pitch.
  public func Equals(other GpuTexturePlane) bool -> offset == other.offset && rowPitch == other.rowPitch
  /// Reports whether an object is an equal plane layout.
  public override func Equals(obj object?) bool -> if obj is GpuTexturePlane o { Equals(o) } else { false }
  /// Returns a hash code for this plane layout.
  public override func GetHashCode() int32 -> HashCode.Combine(offset, rowPitch)
}

/// Reports whether two plane layouts are equal.
public func (left GpuTexturePlane) operator == (right GpuTexturePlane) bool -> left.Equals(right)
/// Reports whether two plane layouts differ.
public func (left GpuTexturePlane) operator != (right GpuTexturePlane) bool -> !left.Equals(right)

/// Describes a borrowed exportable 2D Vulkan allocation. Goo duplicates Memory before import.
public class GpuVulkanTextureDescription {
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
    get -> allocationSize init -> allocationSize = nonNeg64(value, "AllocationSize")
  }
  /// Gets the image binding offset in bytes.
  public prop MemoryOffset int64 {
    get -> memoryOffset init -> memoryOffset = nonNeg64(value, "MemoryOffset")
  }
  /// Gets the producer allocation memory type index.
  public prop MemoryTypeIndex int32 {
    get -> memoryTypeIndex init -> memoryTypeIndex = int32(nonNeg64(int64(value), "MemoryTypeIndex"))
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
  /// Reports whether another frame description matches this one.
  public func Equals(other GpuSurfaceFrame) bool ->
    X == other.X && Y == other.Y && Width == other.Width && Height == other.Height
      && Orientation == other.Orientation && AlphaMode == other.AlphaMode
  /// Reports whether an object is an equal frame description.
  public override func Equals(obj object?) bool -> if obj is GpuSurfaceFrame o { Equals(o) } else { false }
  /// Returns a hash code for this frame description.
  public override func GetHashCode() int32 -> HashCode.Combine(X, Y, Width, Height, Orientation, AlphaMode)
}

/// Reports whether two frame descriptions are equal.
public func (left GpuSurfaceFrame) operator == (right GpuSurfaceFrame) bool -> left.Equals(right)
/// Reports whether two frame descriptions differ.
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
  shared {
    /// Creates synchronization metadata for a frame whose producer GPU work is already complete.
    /// @param imageLayout The producer's released numeric VkImageLayout (for example GENERAL or SHADER_READ_ONLY_OPTIMAL).
    /// @param queueFamily The released external or foreign queue family index. Default -2 (VK_QUEUE_FAMILY_EXTERNAL).
    /// @returns Ready synchronization metadata.
    public func AlreadyComplete(imageLayout int32, queueFamily int32 = -2) GpuSurfaceSync ->
      GpuSurfaceSync{ Kind: GpuSurfaceSyncKind.AlreadyComplete, ImageLayout: imageLayout,
        QueueFamily: queueFamily }
  }
  /// Reports whether another sync description matches this one.
  public func Equals(other GpuSurfaceSync) bool ->
    Kind == other.Kind && Object.ReferenceEquals(Handle, other.Handle) && Timeline == other.Timeline
      && Value == other.Value && ImageLayout == other.ImageLayout && QueueFamily == other.QueueFamily
  /// Reports whether an object is an equal sync description.
  public override func Equals(obj object?) bool -> if obj is GpuSurfaceSync o { Equals(o) } else { false }
  /// Returns a hash code for this sync description.
  public override func GetHashCode() int32 ->
    HashCode.Combine(Kind, Handle, Timeline, Value, ImageLayout, QueueFamily)
}

/// Reports whether two sync descriptions are equal.
public func (left GpuSurfaceSync) operator == (right GpuSurfaceSync) bool -> left.Equals(right)
/// Reports whether two sync descriptions differ.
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
  /// Reports whether this frame release equals another.
  public func Equals(other GpuSurfaceFrameRelease) bool ->
    Status == other.Status && Object.ReferenceEquals(ReleaseSync, other.ReleaseSync) && Value == other.Value
  /// Reports whether this frame release equals another object.
  public override func Equals(obj object?) bool ->
    if obj is GpuSurfaceFrameRelease o { Equals(o) } else { false }
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(int32(Status), ReleaseSync, Value)
}

/// Reports whether two frame release values are equal.
public func (left GpuSurfaceFrameRelease) operator == (right GpuSurfaceFrameRelease) bool ->
  left.Equals(right)
/// Reports whether two frame release values differ.
public func (left GpuSurfaceFrameRelease) operator != (right GpuSurfaceFrameRelease) bool ->
  !left.Equals(right)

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
  public override func Equals(obj object?) bool ->
    if obj is GpuSurfaceFormatSupport o { Equals(o) } else { false }
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(int32(Status), DrmModifiers.Length)
}

/// Reports whether two GPU format support values are equal.
public func (left GpuSurfaceFormatSupport) operator == (right GpuSurfaceFormatSupport) bool ->
  left.Equals(right)
/// Reports whether two GPU format support values differ.
public func (left GpuSurfaceFormatSupport) operator != (right GpuSurfaceFormatSupport) bool ->
  !left.Equals(right)

internal data struct GpuSurfaceImportResult {
  internal let Status GpuSurfaceStatus
  internal let Texture GpuSurfaceTexture?
  internal let Detail string
  internal init(status GpuSurfaceStatus, texture GpuSurfaceTexture? = nil, detail string = "") {
    Status = status
    Texture = texture
    Detail = clipDetail(detail)
  }
}

internal data struct GpuSurfaceSessionResult {
  internal let Status GpuSurfaceStatus
  internal let Session GpuSurfaceSession?
  internal let Detail string
  internal init(status GpuSurfaceStatus, session GpuSurfaceSession? = nil, detail string = "") {
    Status = status
    Session = session
    Detail = clipDetail(detail)
  }
}

/// Owns one imported zero-copy GPU texture allocation. Dispose retires it after its last frame lease.
public class GpuSurfaceTexture : IDisposable {
  internal let Native VulkanExternalImage
  internal var Session GpuSurfaceSession?
  internal init(native VulkanExternalImage) { Native = native }
  /// Gets the allocation width in pixels.
  public prop Width int32 { get -> Native.Width }
  /// Gets the allocation height in pixels.
  public prop Height int32 { get -> Native.Height }
  /// Stops new publications. Native storage remains alive through existing reads.
  public func Dispose() {
    guard let s = Session else { return }
    lock s.Gate {
      Native.Closed = true
      if !Native.Busy { Native.Dispose() }
    }
  }
}

internal sealed class GpuSurfaceFrameLease(session GpuSurfaceSession, texture GpuSurfaceTexture,
  description GpuSurfaceFrame, sync GpuSurfaceSync, released Action[GpuSurfaceFrameRelease],
  frameVersion uint64) {
  internal let Session GpuSurfaceSession = session
  internal let Texture GpuSurfaceTexture = texture
  internal let Description GpuSurfaceFrame = description
  internal let Sync GpuSurfaceSync = sync
  internal let Released Action[GpuSurfaceFrameRelease] = released
  internal let FrameVersion uint64 = frameVersion
  internal var ReadySemaphore VkSemaphore
  internal var ReadyHandle SafeHandle?
  internal var Ready bool
  internal var ReadyResult VkResult = VkConstants.VK_NOT_READY
  internal var Dropped bool
  internal var AcquireCommand VkCommandBuffer
  internal var Retiring bool
  internal var Sampled bool
  internal var Acquired bool
  internal var LastUse uint64
  internal var References int32 = 1
  internal var Terminal bool
  internal var ReleaseSerial uint64
  internal var ReleaseQueued bool

  internal prop Width int32 { get -> Description.Orientation >= 5 ? Description.Height : Description.Width }
  internal prop Height int32 { get -> Description.Orientation >= 5 ? Description.Width : Description.Height }

  internal func Retain() {
    lock Session.Gate {
      ObjectDisposedException.ThrowIf(Terminal, "GpuSurfaceFrameLease")
      References++
    }
  }

  internal func Release() {
    lock Session.Gate {
      if References <= 0 { throw InvalidOperationException("GPU surface frame reference count is invalid") }
      References--
    }
    Session.Wake()
  }
}

/// Imports and publishes zero-copy GPU textures for one device generation.
/// Open, import, Clear, and Dispose require the owning window UI thread.
public partial class GpuSurfaceSession : IDisposable {
  internal const FrameCapacity int32 = 64
  internal let SessionId uint64 = DecodedImage.AllocateRuntimeId()
  internal let Gate object = Object()
  internal let Runtime VulkanSharedLease
  private let window Window
  private let ownerThread int32
  private let frames []GpuSurfaceFrameLease? = [FrameCapacity]GpuSurfaceFrameLease?
  private let textures List[GpuSurfaceTexture] = List[GpuSurfaceTexture]()
  private let timer Timer
  private let pump Action
  private var current GpuSurfaceFrameLease?
  private var pending GpuSurfaceFrameLease?
  private var version int64 = 1L
  private var nextFrameVersion uint64 = 1uL
  private var changed bool
  private var sampled bool
  private var posted int32
  private var closed bool
  private var disposed bool
  private var closeStatus GpuSurfaceStatus
  private var callbackError Exception?
  private let deviceUuid []uint8 = [16]uint8
  private let driverUuid []uint8 = [16]uint8
  private var adapterLuid []uint8 = Array.Empty[uint8]()
  private var adapterNodeMask int32

  /// Raised once on the owner thread when the session closes or its device is lost.
  public event Invalidated Action
  /// Raised on the owner thread after a rendered frame first samples a published frame.
  /// A producer that publishes one frame for each event follows the window frame rate.
  /// It stops while no GpuSurface draws the session.
  public event FrameSampled Action
  private var frameChanged Action?

  shared {
    /// Opens a zero-copy GPU surface session for the window's active graphics device generation.
    /// @param window An open Vulkan-backed Goo window on its UI thread.
    /// @returns A caller-owned session, or nil when closed or unsupported.
    public func Open(window Window) GpuSurfaceSession? -> OpenResult(window).Session
    internal func OpenResult(window Window) GpuSurfaceSessionResult ->
      (window ?? throw ArgumentNullException("window")).OpenGpuSurfaceSessionResult()
  }

  internal func SetFrameChanged(h Action, add bool) -> RenderSubModAction(Gate, ref frameChanged, h, add)

  /// Gets the device generation. Imports never survive a device change.
  public prop Generation int64 { get -> int64(Runtime.Runtime.Generation) }
  /// Gets the 16-byte physical device UUID.
  public prop DeviceUuid ReadOnlyMemory[uint8] { get -> ReadOnlyMemory[uint8](deviceUuid) }
  /// Gets the 16-byte driver UUID.
  public prop DriverUuid ReadOnlyMemory[uint8] { get -> ReadOnlyMemory[uint8](driverUuid) }
  /// Gets the 8-byte Windows adapter LUID, or empty when unavailable.
  public prop AdapterLuid ReadOnlyMemory[uint8] { get -> ReadOnlyMemory[uint8](adapterLuid) }
  /// Gets the Windows physical device node mask, or 0 when unavailable.
  public prop AdapterNodeMask int32 { get -> adapterNodeMask }
  /// Gets the nonzero session publication version.
  public prop ContentVersion int64 { get { lock Gate { return version } } }
  /// Gets whether a ready frame is currently available for GpuSurface display.
  public prop HasReadyFrame bool { get { lock Gate { return !closed && current?.Terminal == false } } }
  /// Reports whether the graphics device backing this session has been lost.
  public prop IsDeviceLost bool {
    get { lock Gate { return closeStatus == GpuSurfaceStatus.DeviceLost || Runtime.Runtime.DeviceLost } }
  }
  internal prop IsClosed bool { get -> closed }
  internal prop NativeDisposed bool { get -> disposed }

  internal init(owner Window, runtime VulkanSharedLease) {
    window = owner
    Runtime = runtime
    ownerThread = Environment.CurrentManagedThreadId
    ReadDeviceIdentity()
    pump = () -> {
      Interlocked.Exchange(ref posted, 0)
      Pump()
    }
    CreateReleaseCommandPool()
    timer = Timer(_ -> { PollDependencies() }, nil, Timeout.Infinite, Timeout.Infinite)
  }

  private func PollDependencies() {
    lock Gate {
      if disposed { return }
      for f in frames {
        if let a = f && !a.Ready && a.ReadyResult == VkConstants.VK_NOT_READY { a.ReadyResult = PollReady(a) }
      }
    }
    Wake()
  }

  private func RequireOwner() {
    if Environment.CurrentManagedThreadId != ownerThread {
      throw InvalidOperationException("GPU surface operation requires the window owner thread")
    }
  }

  /// Imports a Vulkan external memory ring slot. The caller keeps the original memory handle and allocation.
  /// @param description Exact exported allocation metadata.
  /// @returns A caller-owned imported texture, or nil when unsupported, closed, busy, or failed.
  public func ImportVulkan(description GpuVulkanTextureDescription) GpuSurfaceTexture? ->
    ImportVulkanResult(description).Texture

  internal func ImportVulkanResult(description GpuVulkanTextureDescription) GpuSurfaceImportResult {
    RequireOwner()
    let d = description ?? throw ArgumentNullException("description")
    let opq = d.HandleKind == GpuTextureHandleKind.OpaqueFd || d.HandleKind == GpuTextureHandleKind.OpaqueWin32
    let badLen = (m ReadOnlyMemory[uint8]) -> m.Length != 16 && (opq || !m.IsEmpty)
    if d.Width <= 0 || d.Height <= 0 || Object.ReferenceEquals(d.Memory, nil)
      || (opq && d.AllocationSize == 0L) || badLen(d.DeviceUuid) || badLen(d.DriverUuid) {
      throw ArgumentException("Invalid external allocation description", "description")
    }
    lock Gate {
      let st = ImportStatus()
      if st != GpuSurfaceStatus.Success { return GpuSurfaceImportResult(st) }
      if (!d.DeviceUuid.IsEmpty && !d.DeviceUuid.Span.SequenceEqual(DeviceUuid.Span))
        || (!d.DriverUuid.IsEmpty && !d.DriverUuid.Span.SequenceEqual(DriverUuid.Span)) {
        return GpuSurfaceImportResult(GpuSurfaceStatus.WrongDevice)
      }
      return TrackImport(VulkanExternalImage.Import(Runtime, d))
    }
  }

  private func ImportStatus() GpuSurfaceStatus {
    if closed { return closeStatus }
    if Runtime.Runtime.DeviceLost { return GpuSurfaceStatus.DeviceLost }
    textures.RemoveAll(t -> t.Native.Closed && !t.Native.Busy)
    return textures.Count >= FrameCapacity ? GpuSurfaceStatus.Busy : GpuSurfaceStatus.Success
  }

  private func TrackImport(res GpuSurfaceImportResult) GpuSurfaceImportResult {
    if let t = res.Texture {
      t.Session = this
      textures.Add(t)
    }
    return res
  }

  private func importPlatform(ok bool, handle nint, param string,
    fn Func[GpuSurfaceImportResult], plane int32 = 0) GpuSurfaceImportResult {
    RequireOwner()
    if !ok { return GpuSurfaceImportResult(GpuSurfaceStatus.Unsupported) }
    if handle == nint(0) { throw ArgumentNullException(param) }
    if plane < 0 { throw ArgumentOutOfRangeException("plane") }
    if plane != 0 { return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat) }
    lock Gate {
      let st = ImportStatus()
      return st != GpuSurfaceStatus.Success ? GpuSurfaceImportResult(st) : TrackImport(fn())
    }
  }

  /// Reports whether this session can import a texture format through a memory handle kind.
  /// Call it before the producer allocates.
  /// OpaqueFd and Windows handle kinds are checked for sampled usage only. ImportVulkan checks the exact allocation.
  /// @param handleKind The memory handle kind that the producer exports.
  /// @param format The numeric VkFormat of the producer image.
  /// @returns Success, with the accepted DRM format modifiers for DmaBuf, or an explicit status.
  public func QueryFormat(handleKind GpuTextureHandleKind, format int32) GpuSurfaceFormatSupport {
    RequireOwner()
    lock Gate {
      let st = closed ? closeStatus
        : (Runtime.Runtime.DeviceLost ? GpuSurfaceStatus.DeviceLost : GpuSurfaceStatus.Success)
      return st != GpuSurfaceStatus.Success ? GpuSurfaceFormatSupport(st, Array.Empty[int64]())
        : VulkanExternalImage.QueryFormat(Runtime, handleKind, format)
    }
  }

  /// Imports a retained Android hardware buffer when the platform route is available.
  /// @param buffer A borrowed AHardwareBuffer pointer.
  /// @returns A caller-owned texture, or nil when unsupported or unavailable.
  public func ImportAndroidHardwareBuffer(buffer nint) GpuSurfaceTexture? ->
    ImportAndroidHardwareBufferResult(buffer).Texture
  internal func ImportAndroidHardwareBufferResult(buffer nint) GpuSurfaceImportResult ->
    importPlatform(OperatingSystem.IsAndroid(), buffer, "buffer",
      () -> VulkanExternalImage.ImportAndroid(Runtime, buffer))

  /// Imports a retained Metal texture when the platform route is available.
  /// @param texture A borrowed MTLTexture pointer.
  /// @returns A caller-owned texture, or nil when unsupported or unavailable.
  public func ImportMetalTexture(texture nint) GpuSurfaceTexture? ->
    ImportMetalTextureResult(texture).Texture
  internal func ImportMetalTextureResult(texture nint) GpuSurfaceImportResult ->
    importPlatform(OperatingSystem.IsMacOS(), texture, "texture",
      () -> VulkanExternalImage.ImportMetal(Runtime, texture, false))

  /// Imports a retained IOSurface plane when the platform route is available.
  /// @param surface A borrowed IOSurface pointer.
  /// @param plane The surface plane index. Default 0.
  /// @returns A caller-owned RGBA plane, or nil when unsupported or unavailable.
  public func ImportMetalIoSurface(surface nint, plane int32 = 0) GpuSurfaceTexture? ->
    ImportMetalIoSurfaceResult(surface, plane).Texture
  internal func ImportMetalIoSurfaceResult(surface nint, plane int32 = 0) GpuSurfaceImportResult ->
    importPlatform(OperatingSystem.IsMacOS(), surface, "surface",
      () -> VulkanExternalImage.ImportMetal(Runtime, surface, true), plane)

  /// Publishes a full upright premultiplied texture frame without waiting for producer GPU work.
  public func Publish(texture GpuSurfaceTexture, ready GpuSurfaceSync,
    released Action[GpuSurfaceFrameRelease]) bool ->
    PublishResult(texture, GpuSurfaceFrame{}, ready, released) == GpuSurfaceStatus.Success

  /// Publishes one texture frame without waiting for producer GPU work. False preserves caller ownership.
  public func Publish(texture GpuSurfaceTexture, frame GpuSurfaceFrame, ready GpuSurfaceSync,
    released Action[GpuSurfaceFrameRelease]) bool ->
    PublishResult(texture, frame, ready, released) == GpuSurfaceStatus.Success

  internal func PublishResult(texture GpuSurfaceTexture, frame GpuSurfaceFrame, ready GpuSurfaceSync,
    released Action[GpuSurfaceFrameRelease]) GpuSurfaceStatus {
    ArgumentNullException.ThrowIfNull(texture)
    ArgumentNullException.ThrowIfNull(released)
    let ew = frame.Width == 0 ? texture.Width - frame.X : frame.Width
    let eh = frame.Height == 0 ? texture.Height - frame.Y : frame.Height
    let eo = frame.Orientation == 0 ? 1 : frame.Orientation
    if frame.X < 0 || frame.Y < 0 || ew <= 0 || eh <= 0 || frame.X > texture.Width - ew
      || frame.Y > texture.Height - eh || eo < 1 || eo > 8 { throw ArgumentOutOfRangeException("frame") }
    if frame.AlphaMode != GpuSurfaceAlphaMode.Premultiplied
      && frame.AlphaMode != GpuSurfaceAlphaMode.Opaque { return GpuSurfaceStatus.UnsupportedFormat }
    let norm = GpuSurfaceFrame{ X: frame.X, Y: frame.Y, Width: ew, Height: eh,
      Orientation: eo, AlphaMode: frame.AlphaMode }
    lock Gate {
      if closed || texture.Native.Closed { return GpuSurfaceStatus.Closed }
      if texture.Native.Runtime.Runtime.Generation != Runtime.Runtime.Generation {
        return GpuSurfaceStatus.StaleGeneration
      }
      if !Object.ReferenceEquals(texture.Session, this) { return GpuSurfaceStatus.WrongDevice }
      if texture.Native.Busy { return GpuSurfaceStatus.Busy }
      let aSt = texture.Native.EnsureAlphaView(norm.AlphaMode)
      if aSt != GpuSurfaceStatus.Success { return aSt }
      let fv = nextFrameVersion
      nextFrameVersion = fv == uint64.MaxValue ? 1uL : fv + 1uL
      let next = GpuSurfaceFrameLease(this, texture, norm, ready, released, fv)
      let st = Accept(next)
      if st != GpuSurfaceStatus.Success { return st }
      let _ = retireSlot(ref pending, true)
      pending = next
      texture.Native.Busy = true
      AdvanceVersion()
    }
    Wake()
    return GpuSurfaceStatus.Success
  }

  /// Retires the displayed and pending frame leases without closing this session.
  public func Clear() {
    RequireOwner()
    lock Gate { if !closed { RetireActiveFramesLocked() } }
    Wake()
  }

  private func retireSlot(ref slot GpuSurfaceFrameLease?, dropped bool) bool {
    guard let f = slot else { return false }
    if dropped { f.Dropped = true } else { f.Retiring = true }
    f.Release()
    slot = nil
    return true
  }

  private func RetireActiveFramesLocked() {
    let a = retireSlot(ref pending, true)
    if retireSlot(ref current, false) || a { AdvanceVersion() }
  }

  private func AdvanceVersion() {
    version = version == Int64.MaxValue ? 1L : version + 1L
    changed = true
  }

  internal func AcquireFrame() GpuSurfaceFrameLease? {
    lock Gate {
      guard let f = current && !closed && !f.Terminal else { return nil }
      f.Retain()
      return f
    }
  }

  private func NotifyChanged() {
    var listeners Action?
    lock Gate {
      if changed {
        changed = false
        listeners = frameChanged
      }
    }
    guard let list = listeners else { return }
    var cbs = Delegate.EnumerateInvocationList[Action](list)
    while cbs.MoveNext() { try { cbs.Current.Invoke() } catch (e Exception) { callbackError ??= e } }
  }

  internal func Accept(frame GpuSurfaceFrameLease) GpuSurfaceStatus {
    let slot = Array.IndexOf[GpuSurfaceFrameLease?](frames, nil)
    if slot < 0 || !Runtime.Runtime.ImageResources.ReserveExternalFrame() { return GpuSurfaceStatus.Busy }
    var ok = false
    try {
      let st = ImportReady(frame)
      if st != GpuSurfaceStatus.Success { return st }
      frames[slot] = frame
      ok = true
      if !frame.Ready { timer.Change(0, 4) }
      return GpuSurfaceStatus.Success
    } finally { if !ok { Runtime.Runtime.ImageResources.ReleaseExternalFrame() } }
  }

  internal func Wake() {
    if Interlocked.CompareExchange(ref posted, 1, 0) == 0 && !window.Post(pump) {
      Interlocked.Exchange(ref posted, 0)
    }
  }

  internal func MarkSampled() {
    if FrameSampled == nil { return }
    sampled = true
    Wake()
  }

  private func throwIf(e Exception?) { if let err = e { ExceptionDispatchInfo.Capture(err).Throw() } }

  private func takeError() Exception? {
    let err = callbackError
    callbackError = nil
    return err
  }

  private func Pump() {
    RequireOwner()
    if disposed { return }
    if Runtime.Runtime.DeviceLost {
      throwIf(Close(GpuSurfaceStatus.DeviceLost))
      return
    }
    var active bool
    lock Gate {
      Runtime.Runtime.ImageResources.CollectCompletedExternal()
      for i in 0 ... FrameCapacity {
        guard let f = frames[i] else { continue }
        if !f.Ready {
          let r = f.ReadyResult
          if r == VkConstants.VK_NOT_READY {
            active = true
            continue
          }
          if r != VkConstants.VK_SUCCESS {
            throwIf(Close(r == VkConstants.VK_ERROR_DEVICE_LOST
              ? GpuSurfaceStatus.DeviceLost : GpuSurfaceStatus.Failed))
            return
          }
          f.Ready = true
        }
        if f.Ready && !f.Dropped && !closed && Object.ReferenceEquals(pending, f) {
          let _ = retireSlot(ref current, false)
          current = f
          pending = nil
          AdvanceVersion()
        }
        if f.References == 0 { if !ReleaseFrame(i, f) { active = true } }
        else if f.Retiring { active = true }
        if closed && frames[i] != nil { active = true }
      }
    }
    NotifyChanged()
    if sampled {
      sampled = false
      try { FrameSampled?.Invoke() } catch (e Exception) { callbackError ??= e }
    }
    lock Gate {
      if !disposed {
        if closed && !Array.Exists(frames, f -> f != nil) { DisposeNative() }
        else { timer.Change(active || closed ? 4 : Timeout.Infinite, active || closed ? 4 : Timeout.Infinite) }
      }
    }
    throwIf(takeError())
  }

  private func closeLocked(status GpuSurfaceStatus) bool {
    let first = !closed
    closed = true
    closeStatus = status
    RetireActiveFramesLocked()
    return first
  }

  /// Invalidates this session and retires its native resources. Closed is not a producer completion promise.
  public func Dispose() {
    RequireOwner()
    lock Gate {
      if !closeLocked(GpuSurfaceStatus.Closed) { return }
      for t in textures { t.Native.Closed = true }
      timer.Change(0, 4)
    }
    Wake()
    ImageSource.BumpDisposeEpoch()
    Invalidated?.Invoke()
  }

  internal func Close(status GpuSurfaceStatus) Exception? {
    RequireOwner()
    var notify bool
    lock Gate {
      if disposed { return nil }
      notify = closeLocked(status)
      timer.Dispose()
    }
    NotifyChanged()
    lock Gate {
      if !disposed {
        CloseFrames(status)
        DisposeNative()
      }
    }
    if notify {
      ImageSource.BumpDisposeEpoch()
      try { Invalidated?.Invoke() } catch (e Exception) { callbackError ??= e }
    }
    let err = takeError()
    if let e = err && window.IsOpen
      && window.Post(() -> { ExceptionDispatchInfo.Capture(e).Throw() }) { return nil }
    return err
  }

  private func DisposeNative() {
    disposed = true
    timer.Dispose()
    for t in textures { t.Native.Dispose() }
    textures.Clear()
    DestroyReleaseCommands()
    Runtime.Release()
  }
}
