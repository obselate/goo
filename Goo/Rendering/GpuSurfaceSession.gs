package Goo.Embedding

import Goo
import System
import System.Collections.Generic
import System.Runtime.InteropServices
import System.Threading

/// Owns one imported zero-copy GPU texture allocation. Dispose retires it after its last frame lease.
public sealed class GpuSurfaceTexture : IDisposable {
  internal let Native VulkanExternalImage
  internal var Session GpuSurfaceSession?

  internal init(native VulkanExternalImage) { Native = native }

  /// Gets the allocation width in pixels.
  public prop Width int32 { get -> Native.Width }
  /// Gets the allocation height in pixels.
  public prop Height int32 { get -> Native.Height }

  /// Stops new publications. Native storage remains alive through existing reads.
  public func Dispose() {
    guard let session = Session else { return }
    lock session.Gate {
      Native.Closed = true
      if !Native.Busy { Native.Dispose() }
    }
  }
}

internal sealed class GpuSurfaceFrameLease {
  internal let Session GpuSurfaceSession
  internal let Texture GpuSurfaceTexture
  internal let Description GpuSurfaceFrame
  internal let Sync GpuSurfaceSync
  internal let Released Action[GpuSurfaceFrameRelease]
  internal let FrameVersion uint64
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

  internal init(session GpuSurfaceSession, texture GpuSurfaceTexture, description GpuSurfaceFrame,
    sync GpuSurfaceSync, released Action[GpuSurfaceFrameRelease], frameVersion uint64) {
    Session = session
    Texture = texture
    Description = description
    Sync = sync
    Released = released
    FrameVersion = frameVersion
  }

  internal prop Width int32 { get -> if Description.Orientation >= 5 { Description.Height } else { Description.Width } }
  internal prop Height int32 { get -> if Description.Orientation >= 5 { Description.Width } else { Description.Height } }

  internal func Retain() {
    lock Session.Gate {
      if Terminal { throw ObjectDisposedException("GpuSurfaceFrameLease") }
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
public sealed partial class GpuSurfaceSession : IDisposable {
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

    internal func OpenResult(window Window) GpuSurfaceSessionResult {
      if window == nil { throw ArgumentNullException("window") }
      return window.OpenGpuSurfaceSessionResult()
    }
  }

  internal func SubscribeFrameChanged(handler Action) {
    lock Gate { frameChanged = cast[Action?](Delegate.Combine(frameChanged, handler)) }
  }

  internal func UnsubscribeFrameChanged(handler Action) {
    lock Gate { frameChanged = cast[Action?](Delegate.Remove(frameChanged, handler)) }
  }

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
  public prop HasReadyFrame bool { get { lock Gate { return !closed && current != nil && !current!!.Terminal } } }
  /// Reports whether the graphics device backing this session has been lost.
  public prop IsDeviceLost bool { get { lock Gate { return closeStatus == GpuSurfaceStatus.DeviceLost || Runtime.Runtime.DeviceLost } } }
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
    timer = Timer((_ object?) -> { PollDependencies() }, nil, Timeout.Infinite, Timeout.Infinite)
  }

  private func PollDependencies() {
    lock Gate {
      if disposed { return }
      for frame in frames {
        if let active = frame {
          if !active.Ready && active.ReadyResult == VkConstants.VK_NOT_READY {
            active.ReadyResult = PollReady(active)
          }
        }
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
    if Object.ReferenceEquals(description, nil) { throw ArgumentNullException("description") }
    let opaque = description.HandleKind == GpuTextureHandleKind.OpaqueFd
      || description.HandleKind == GpuTextureHandleKind.OpaqueWin32
    if description.Width <= 0 || description.Height <= 0 || Object.ReferenceEquals(description.Memory, nil)
      || (opaque && (description.AllocationSize == 0L || description.DeviceUuid.Length != 16 || description.DriverUuid.Length != 16))
      || (!opaque && ((!description.DeviceUuid.IsEmpty && description.DeviceUuid.Length != 16)
        || (!description.DriverUuid.IsEmpty && description.DriverUuid.Length != 16))) {
      throw ArgumentException("Invalid external allocation description", "description")
    }
    lock Gate {
      let status = ImportStatus()
      if status != GpuSurfaceStatus.Success { return GpuSurfaceImportResult(status) }
      if (!description.DeviceUuid.IsEmpty && !description.DeviceUuid.Span.SequenceEqual(DeviceUuid.Span))
        || (!description.DriverUuid.IsEmpty && !description.DriverUuid.Span.SequenceEqual(DriverUuid.Span)) {
        return GpuSurfaceImportResult(GpuSurfaceStatus.WrongDevice)
      }
      return TrackImport(VulkanExternalImage.Import(Runtime, description))
    }
  }

  private func ImportStatus() GpuSurfaceStatus {
    if closed { return closeStatus }
    if Runtime.Runtime.DeviceLost { return GpuSurfaceStatus.DeviceLost }
    var index = textures.Count - 1
    while index >= 0 {
      if textures[index].Native.Closed && !textures[index].Native.Busy { textures.RemoveAt(index) }
      index--
    }
    return if textures.Count >= FrameCapacity { GpuSurfaceStatus.Busy } else { GpuSurfaceStatus.Success }
  }

  private func TrackImport(result GpuSurfaceImportResult) GpuSurfaceImportResult {
    if let texture = result.Texture {
      texture.Session = this
      textures.Add(texture)
    }
    return result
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
      if closed { return GpuSurfaceFormatSupport(closeStatus, Array.Empty[int64]()) }
      if Runtime.Runtime.DeviceLost {
        return GpuSurfaceFormatSupport(GpuSurfaceStatus.DeviceLost, Array.Empty[int64]())
      }
      return VulkanExternalImage.QueryFormat(Runtime, handleKind, format)
    }
  }

  /// Imports a retained Android hardware buffer when the platform route is available.
  /// @param buffer A borrowed AHardwareBuffer pointer.
  /// @returns A caller-owned texture, or nil when unsupported or unavailable.
  public func ImportAndroidHardwareBuffer(buffer nint) GpuSurfaceTexture? ->
    ImportAndroidHardwareBufferResult(buffer).Texture

  internal func ImportAndroidHardwareBufferResult(buffer nint) GpuSurfaceImportResult {
    RequireOwner()
    if !OperatingSystem.IsAndroid() { return GpuSurfaceImportResult(GpuSurfaceStatus.Unsupported) }
    if buffer == nint(0) { throw ArgumentNullException("buffer") }
    lock Gate {
      let status = ImportStatus()
      return if status != GpuSurfaceStatus.Success { GpuSurfaceImportResult(status) }
        else { TrackImport(VulkanExternalImage.ImportAndroid(Runtime, buffer)) }
    }
  }

  /// Imports a retained Metal texture when the platform route is available.
  /// @param texture A borrowed MTLTexture pointer.
  /// @returns A caller-owned texture, or nil when unsupported or unavailable.
  public func ImportMetalTexture(texture nint) GpuSurfaceTexture? ->
    ImportMetalTextureResult(texture).Texture

  internal func ImportMetalTextureResult(texture nint) GpuSurfaceImportResult {
    RequireOwner()
    if !OperatingSystem.IsMacOS() { return GpuSurfaceImportResult(GpuSurfaceStatus.Unsupported) }
    if texture == nint(0) { throw ArgumentNullException("texture") }
    lock Gate {
      let status = ImportStatus()
      return if status != GpuSurfaceStatus.Success { GpuSurfaceImportResult(status) }
        else { TrackImport(VulkanExternalImage.ImportMetal(Runtime, texture, false)) }
    }
  }

  /// Imports a retained IOSurface plane when the platform route is available.
  /// @param surface A borrowed IOSurface pointer.
  /// @param plane The surface plane index. Default 0.
  /// @returns A caller-owned RGBA plane, or nil when unsupported or unavailable.
  public func ImportMetalIoSurface(surface nint, plane int32 = 0) GpuSurfaceTexture? ->
    ImportMetalIoSurfaceResult(surface, plane).Texture

  internal func ImportMetalIoSurfaceResult(surface nint, plane int32 = 0) GpuSurfaceImportResult {
    RequireOwner()
    if !OperatingSystem.IsMacOS() { return GpuSurfaceImportResult(GpuSurfaceStatus.Unsupported) }
    if surface == nint(0) { throw ArgumentNullException("surface") }
    if plane < 0 { throw ArgumentOutOfRangeException("plane") }
    if plane != 0 { return GpuSurfaceImportResult(GpuSurfaceStatus.UnsupportedFormat) }
    lock Gate {
      let status = ImportStatus()
      return if status != GpuSurfaceStatus.Success { GpuSurfaceImportResult(status) }
        else { TrackImport(VulkanExternalImage.ImportMetal(Runtime, surface, true)) }
    }
  }

  /// Publishes a full upright premultiplied texture frame without waiting for producer GPU work.
  /// @param texture An unused texture imported by this session.
  /// @param ready Producer completion and released layout ownership.
  /// @param released Receives exactly one terminal result after a successful publication.
  /// @returns True when accepted; false preserves caller ownership.
  public func Publish(texture GpuSurfaceTexture, ready GpuSurfaceSync,
    released Action[GpuSurfaceFrameRelease]) bool ->
    PublishResult(texture, GpuSurfaceFrame{}, ready, released) == GpuSurfaceStatus.Success

  /// Publishes one texture frame without waiting for producer GPU work. False preserves caller ownership.
  /// @param texture An unused texture imported by this session.
  /// @param frame Visible sRGB crop, orientation, and alpha mode.
  /// @param ready Producer completion and released layout ownership.
  /// @param released Receives exactly one terminal result after a successful publication.
  /// @returns True when accepted; false preserves caller ownership.
  public func Publish(texture GpuSurfaceTexture, frame GpuSurfaceFrame, ready GpuSurfaceSync,
    released Action[GpuSurfaceFrameRelease]) bool ->
    PublishResult(texture, frame, ready, released) == GpuSurfaceStatus.Success

  internal func PublishResult(texture GpuSurfaceTexture, frame GpuSurfaceFrame, ready GpuSurfaceSync,
    released Action[GpuSurfaceFrameRelease]) GpuSurfaceStatus {
    if Object.ReferenceEquals(texture, nil) { throw ArgumentNullException("texture") }
    if Object.ReferenceEquals(ready, nil) { throw ArgumentNullException("ready") }
    if Object.ReferenceEquals(released, nil) { throw ArgumentNullException("released") }
    let effWidth = if frame.Width == 0 { texture.Width - frame.X } else { frame.Width }
    let effHeight = if frame.Height == 0 { texture.Height - frame.Y } else { frame.Height }
    let effOrientation = if frame.Orientation == 0 { 1 } else { frame.Orientation }
    if frame.X < 0 || frame.Y < 0 || effWidth <= 0 || effHeight <= 0
      || frame.X > texture.Width - effWidth || frame.Y > texture.Height - effHeight
      || effOrientation < 1 || effOrientation > 8 { throw ArgumentOutOfRangeException("frame") }
    if frame.AlphaMode != GpuSurfaceAlphaMode.Premultiplied && frame.AlphaMode != GpuSurfaceAlphaMode.Opaque {
      return GpuSurfaceStatus.UnsupportedFormat
    }
    let normalized = GpuSurfaceFrame{
      X: frame.X, Y: frame.Y, Width: effWidth, Height: effHeight,
      Orientation: effOrientation, AlphaMode: frame.AlphaMode,
    }
    lock Gate {
      if closed { return GpuSurfaceStatus.Closed }
      if texture.Native.Runtime.Runtime.Generation != Runtime.Runtime.Generation { return GpuSurfaceStatus.StaleGeneration }
      if !Object.ReferenceEquals(texture.Session, this) { return GpuSurfaceStatus.WrongDevice }
      if texture.Native.Closed { return GpuSurfaceStatus.Closed }
      if texture.Native.Busy { return GpuSurfaceStatus.Busy }
      let alphaStatus = texture.Native.EnsureAlphaView(normalized.AlphaMode)
      if alphaStatus != GpuSurfaceStatus.Success { return alphaStatus }
      let frameVersion = nextFrameVersion
      nextFrameVersion = if nextFrameVersion == uint64.MaxValue { 1uL } else { nextFrameVersion + 1uL }
      let next = GpuSurfaceFrameLease(this, texture, normalized, ready, released, frameVersion)
      let status = Accept(next)
      if status != GpuSurfaceStatus.Success { return status }
      if let old = pending {
        old.Dropped = true
        old.Release()
      }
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
    lock Gate {
      if closed { return }
      RetireActiveFramesLocked()
    }
    Wake()
  }

  private func RetireActiveFramesLocked() {
    var retired = false
    if let frame = pending {
      frame.Dropped = true
      frame.Release()
      pending = nil
      retired = true
    }
    if let frame = current {
      frame.Retiring = true
      frame.Release()
      current = nil
      retired = true
    }
    if retired { AdvanceVersion() }
  }

  private func AdvanceVersion() {
    version = if version == Int64.MaxValue { 1L } else { version + 1L }
    changed = true
  }

  private func SelectFrameLocked(frame GpuSurfaceFrameLease) {
    if closed || !Object.ReferenceEquals(pending, frame) { return }
    let old = current
    current = frame
    if let previous = old {
      previous.Retiring = true
      previous.Release()
    }
    pending = nil
    AdvanceVersion()
  }

  internal func AcquireFrame() GpuSurfaceFrameLease? {
    lock Gate {
      if closed { return nil }
      guard let frame = current else { return nil }
      if frame.Terminal { return nil }
      frame.Retain()
      return frame
    }
  }

  private func NotifyChanged() {
    var notify bool
    var listeners Action?
    lock Gate {
      notify = changed
      changed = false
      if notify { listeners = frameChanged }
    }
    if !notify || listeners == nil { return }
    var failure Exception?
    var callbacks = Delegate.EnumerateInvocationList[Action](listeners)
    while callbacks.MoveNext() {
      try { callbacks.Current.Invoke() } catch (error Exception) { failure ??= error }
    }
    if let error = failure { callbackError ??= error }
  }

  internal func Accept(frame GpuSurfaceFrameLease) GpuSurfaceStatus {
    var slot int32 = -1
    for index in 0 ... FrameCapacity {
      if frames[index] == nil {
        slot = index
        break
      }
    }
    if slot < 0 { return GpuSurfaceStatus.Busy }
    if !Runtime.Runtime.ImageResources.ReserveExternalFrame() { return GpuSurfaceStatus.Busy }
    var accepted bool = false
    try {
      let status = ImportReady(frame)
      if status != GpuSurfaceStatus.Success { return status }
      frames[slot] = frame
      accepted = true
      if !frame.Ready { timer.Change(0, 4) }
      return GpuSurfaceStatus.Success
    } finally {
      if !accepted { Runtime.Runtime.ImageResources.ReleaseExternalFrame() }
    }
  }

  internal func Wake() {
    if Interlocked.CompareExchange(ref posted, 1, 0) == 0 {
      if !window.Post(pump) { Interlocked.Exchange(ref posted, 0) }
    }
  }

  internal func MarkSampled() {
    if FrameSampled == nil { return }
    sampled = true
    Wake()
  }

  private func Pump() {
    RequireOwner()
    if disposed { return }
    if Runtime.Runtime.DeviceLost {
      if let error = Close(GpuSurfaceStatus.DeviceLost) {
        System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(error).Throw()
      }
      return
    }
    var active bool
    lock Gate {
      Runtime.Runtime.ImageResources.CollectCompletedExternal()
      for index in 0 ... FrameCapacity {
        guard let frame = frames[index] else { continue }
        if !frame.Ready {
          let result = frame.ReadyResult
          if result == VkConstants.VK_ERROR_DEVICE_LOST {
            if let error = Close(GpuSurfaceStatus.DeviceLost) {
              System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(error).Throw()
            }
            return
          }
          if result != VkConstants.VK_SUCCESS && result != VkConstants.VK_NOT_READY {
            if let error = Close(GpuSurfaceStatus.Failed) {
              System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(error).Throw()
            }
            return
          }
          if result == VkConstants.VK_NOT_READY {
            active = true
            continue
          }
          frame.Ready = true
        }
        if frame.Ready && !frame.Dropped { SelectFrameLocked(frame) }
        if frame.References == 0 {
          if !ReleaseFrame(index, frame) { active = true }
        } else if frame.Retiring { active = true }
        if closed && frames[index] != nil { active = true }
      }
    }
    NotifyChanged()
    if sampled {
      sampled = false
      try { FrameSampled?.Invoke() } catch (error Exception) { callbackError ??= error }
    }
    lock Gate {
      if !disposed {
        var remaining bool
        for frame in frames { remaining = remaining || frame != nil }
        if closed && !remaining { DisposeNative() }
        else if active || closed { timer.Change(4, 4) }
        else { timer.Change(Timeout.Infinite, Timeout.Infinite) }
      }
    }
    ThrowCallbackError()
  }

  /// Invalidates this session and retires its native resources. Closed is not a producer completion promise.
  public func Dispose() {
    RequireOwner()
    lock Gate {
      if closed { return }
      closed = true
      closeStatus = GpuSurfaceStatus.Closed
      RetireActiveFramesLocked()
      for texture in textures { texture.Native.Closed = true }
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
      notify = !closed
      closed = true
      closeStatus = status
      timer.Dispose()
      RetireActiveFramesLocked()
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
      try { Invalidated?.Invoke() } catch (error Exception) { callbackError ??= error }
    }
    let error = callbackError
    callbackError = nil
    if let currentError = error {
      if window.IsOpen && window.Post(() -> {
        System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(currentError).Throw()
      }) { return nil }
    }
    return error
  }

  private func DisposeNative() {
    disposed = true
    timer.Dispose()
    for texture in textures { texture.Native.Dispose() }
    textures.Clear()
    DestroyReleaseCommands()
    Runtime.Release()
  }

  private func ThrowCallbackError() {
    let error = callbackError
    callbackError = nil
    if let currentError = error {
      System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(currentError).Throw()
    }
  }
}
