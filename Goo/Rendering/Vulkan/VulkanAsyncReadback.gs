package Goo

import System
import System.Runtime.InteropServices

internal data struct VulkanReadbackRegion {
  internal var X uint32
  internal var Y uint32
  internal var Width uint32
  internal var Height uint32
}

internal data struct VulkanReadbackPlan {
  internal let Region VulkanReadbackRegion
  internal let Extent VkExtent2D
  internal let RowBytes VkDeviceSize
  internal let ByteSize VkDeviceSize
  internal let ImageByteSize VkDeviceSize
  internal let ResourceByteSize VkDeviceSize

  shared {
    internal func Full(extent VkExtent2D) VulkanReadbackPlan ->
      Create(VulkanReadbackRegion{ Width: extent.width, Height: extent.height }, extent)

    private func CheckedArea4(w uint32, h uint32, msg string) (uint64, uint64) {
      let row = uint64(w) * 4uL
      if uint64(h) > uint64.MaxValue / row { throw OverflowException(msg) }
      return (row, row * uint64(h))
    }

    internal func Create(region VulkanReadbackRegion, extent VkExtent2D) VulkanReadbackPlan {
      vkRange(extent.width != 0u && extent.height != 0u, "extent")
      vkRange(region.Width != 0u && region.Height != 0u && region.X < extent.width && region.Y < extent.height
        && region.Width <= extent.width - region.X && region.Height <= extent.height - region.Y, "region")
      let (_, imgBytes) = CheckedArea4(extent.width, extent.height, "Readback image byte size overflow")
      let (rowBytes, byteSize) = CheckedArea4(region.Width, region.Height, "Readback byte size overflow")
      if imgBytes > uint64.MaxValue - byteSize {
        throw OverflowException("Readback resource byte size overflow")
      }
      return VulkanReadbackPlan{
        Region: region, Extent: extent, RowBytes: VkDeviceSize(rowBytes),
        ByteSize: VkDeviceSize(byteSize), ImageByteSize: VkDeviceSize(imgBytes),
        ResourceByteSize: VkDeviceSize(imgBytes + byteSize),
      }
    }
  }
}

internal enum VulkanReadbackState {
  Idle;
  Pending;
  Complete;
  Failed;
  Abandoned;
}

internal sealed class VulkanReadbackResult : WindowReadbackResult {
  internal let OwnedPixels []uint8
  internal let Format VkFormat
  internal let Generation uint64
  internal let SubmissionSerial uint64

  public prop Width uint32 { get; private set }
  public prop Height uint32 { get; private set }
  public prop RowBytes uint32 { get; private set }
  public prop LayerResolutionShift int32 { get; private set }
  public prop Premultiplied bool { get -> true }
  public prop OriginBottomLeft bool { get -> false }
  public prop SrgbEncoded bool { get -> true }
  public prop Pixels []uint8 {
    get {
      let copy = [OwnedPixels.Length]uint8
      Array.Copy(OwnedPixels, copy, OwnedPixels.Length)
      return copy
    }
  }

  internal init(
    nativePixels []uint8, nativeWidth uint32, nativeHeight uint32, nativeRowBytes uint32,
    nativeFormat VkFormat, nativeGeneration uint64, nativeSubmissionSerial uint64,
    nativeLayerResolutionShift int32) {
    vkRange(nativeWidth != 0u && nativeHeight != 0u && nativeRowBytes != 0u
      && nativeGeneration != 0uL && nativeSubmissionSerial != 0uL, "nativeWidth")
    Width = nativeWidth
    Height = nativeHeight
    RowBytes = nativeRowBytes
    Format = nativeFormat
    Generation = nativeGeneration
    SubmissionSerial = nativeSubmissionSerial
    LayerResolutionShift = nativeLayerResolutionShift
    OwnedPixels = nativePixels
  }
}

internal unsafe sealed class VulkanAsyncReadback : IDisposable {
  private let target VulkanOffscreenTarget
  private let sharedLease VulkanSharedLease
  internal let Generation uint64
  private var state VulkanReadbackState = VulkanReadbackState.Idle
  private var region VulkanReadbackRegion
  private var result VulkanReadbackResult? = nil
  private var submissionSerial uint64
  private var disposed bool
  private var reusablePixels ([]uint8)?

  internal prop State VulkanReadbackState { get -> state }
  internal prop SubmissionSerial uint64 { get -> submissionSerial }
  internal prop PendingSubmissionSerial uint64 { get -> target.PendingSubmissionSerial }
  internal prop StagingByteSize VkDeviceSize { get -> target.StagingByteSize }
  internal prop TargetResourceByteSize VkDeviceSize { get -> target.ResourceByteSize }
  internal prop Extent VkExtent2D { get -> target.Extent }
  internal prop Region VulkanReadbackRegion { get -> region }
  internal prop IsPending bool { get -> state == VulkanReadbackState.Pending }
  internal prop SubmissionPendingReconcile bool { get -> IsPending && target.SubmissionPendingReconcile }
  internal prop SubmissionReadyForReconcile bool { get -> IsPending && target.SubmissionReadyForReconcile }
  internal prop TargetPending bool { get -> IsPending || target.State == VulkanOffscreenState.Pending }
  internal prop DeviceLossDetected bool { get -> target.DeviceLossDetected }
  internal prop GpuTimingAvailable bool { get -> target.GpuTimingAvailable }
  internal prop Result VulkanReadbackResult? { get -> state == VulkanReadbackState.Complete ? result : nil }

  internal func SetPartialRepeat(damage VulkanDamageRegion, retainPrevious bool = false) ->
    target.SetPartialRepeat(damage, retainPrevious)

  internal init(
    nativeTarget VulkanOffscreenTarget, nativeSharedLease VulkanSharedLease, expectedGeneration uint64) {
    ArgumentNullException.ThrowIfNull(nativeTarget, "nativeTarget")
    ArgumentNullException.ThrowIfNull(nativeSharedLease, "nativeSharedLease")
    vkRange(expectedGeneration != 0uL && nativeTarget.ResourceGeneration == expectedGeneration
      && nativeSharedLease.Runtime.Generation == expectedGeneration, "expectedGeneration")
    target = nativeTarget
    sharedLease = nativeSharedLease
    Generation = expectedGeneration
    region = VulkanReadbackPlan.Full(target.Extent).Region
  }

  internal func Request(
    frame SceneFrame, clearColor VkClearColorValue, requestedRegion VulkanReadbackRegion,
    textScaleX float32, textScaleY float32, destination ([]uint8)? = nil) VkResult {
    EnsureOpen()
    ArgumentNullException.ThrowIfNull(frame, "frame")
    vkCheck(state != VulkanReadbackState.Pending, "Readback is already pending")
    let plan = VulkanReadbackPlan.Create(requestedRegion, target.Extent)
    vkRange(plan.ByteSize <= target.StagingByteSize && plan.ByteSize <= uint64(Int32.MaxValue), "requestedRegion")
    let prepare = target.PrepareSubmit(requestedRegion)
    if prepare != VkConstants.VK_SUCCESS {
      MarkDeviceLossIfDetected()
      state = VulkanReadbackState.Failed
      return prepare
    }
    try {
      target.RecordScene(frame, clearColor, textScaleX, textScaleY)
      let submit = target.Submit()
      if submit == VkConstants.VK_ERROR_DEVICE_LOST || target.DeviceLossDetected {
        sharedLease.Runtime.MarkDeviceLost()
      }
      if submit == VkConstants.VK_SUCCESS {
        region = requestedRegion
        submissionSerial = target.PendingSubmissionSerial
        result = nil
        reusablePixels = destination
        state = VulkanReadbackState.Pending
      } else { state = VulkanReadbackState.Failed }
      return submit
    } catch (_ Exception) {
      MarkDeviceLossIfDetected()
      if target.State != VulkanOffscreenState.Pending { vkIgnore(() -> target.AbortPrepared()) }
      state = VulkanReadbackState.Failed
      rethrow
    }
  }

  internal func Request(frame SceneFrame, clearColor VkClearColorValue) VkResult ->
    Request(frame, clearColor, VulkanReadbackPlan.Full(target.Extent).Region, 1.0F, 1.0F)

  private func CheckCompletionDeviceLoss(completion VkResult) bool {
    if completion != VkConstants.VK_ERROR_DEVICE_LOST
      && !target.DeviceLossDetected && !sharedLease.Runtime.DeviceLost { return false }
    AbandonAfterDeviceLoss()
    return true
  }

  internal func PollCompletion() VkResult {
    EnsureOpen()
    if state == VulkanReadbackState.Complete { return VkConstants.VK_SUCCESS }
    if state != VulkanReadbackState.Pending { return VkConstants.VK_NOT_READY }
    let comp = target.PollCompletion()
    if comp == VkConstants.VK_NOT_READY { return comp }
    if comp != VkConstants.VK_SUCCESS {
      return CheckCompletionDeviceLoss(comp) ? VkConstants.VK_ERROR_DEVICE_LOST : comp
    }
    let len = int32(target.ReadbackByteSize)
    let bytes = if let reuse = reusablePixels && reuse.Length == len { reuse } else { [len]uint8 }
    Marshal.Copy(nint(target.ReadbackPointer), bytes, 0, bytes.Length)
    reusablePixels = nil
    result = VulkanReadbackResult(bytes, region.Width, region.Height, region.Width * 4u,
      target.TargetFormat, Generation, submissionSerial, target.LayerResolutionShift)
    state = VulkanReadbackState.Complete
    return VkConstants.VK_SUCCESS
  }

  internal func PollTargetCompletionForClose() VkResult {
    EnsureOpen()
    if state != VulkanReadbackState.Pending { return VkConstants.VK_SUCCESS }
    let comp = target.PollCompletion()
    if comp == VkConstants.VK_NOT_READY || comp == VkConstants.VK_TIMEOUT { return comp }
    return CheckCompletionDeviceLoss(comp) ? VkConstants.VK_ERROR_DEVICE_LOST : comp
  }

  private func ResetIdleState() {
    state = VulkanReadbackState.Idle
    result = nil
    reusablePixels = nil
    submissionSerial = 0uL
    region = VulkanReadbackPlan.Full(target.Extent).Region
  }

  internal func EnsureExtent(extent VkExtent2D, stagingByteSize VkDeviceSize) {
    EnsureOpen()
    vkCheck(state == VulkanReadbackState.Idle || state == VulkanReadbackState.Complete,
      "Readback cannot resize while active")
    target.EnsureExtent(extent, stagingByteSize)
    ResetIdleState()
  }

  internal func Reset() {
    EnsureOpen()
    vkCheck(state != VulkanReadbackState.Abandoned && state != VulkanReadbackState.Pending
      && (target.State == VulkanOffscreenState.Idle || target.State == VulkanOffscreenState.Complete),
      "Readback target is not reusable")
    ResetIdleState()
  }

  internal func AbandonAfterDeviceLoss() {
    if disposed { return }
    sharedLease.Runtime.MarkDeviceLost()
    state = VulkanReadbackState.Abandoned
    result = nil
    reusablePixels = nil
    target.AbandonAfterDeviceLoss()
    sharedLease.AbandonAfterDeviceLoss()
    disposed = true
  }

  internal func ConfirmDeviceIdleForTeardown() { if !disposed { target.ConfirmDeviceIdleForTeardown() } }

  private func DisposeCore(allowPending bool) {
    if disposed { return }
    vkCheck(allowPending || !TargetPending, "Readback must be drained or abandoned before dispose")
    try { target.Dispose() } catch (_ Exception) {
      MarkDeviceLossIfDetected()
      state = VulkanReadbackState.Abandoned
      rethrow
    }
    disposed = true
    sharedLease.Release()
    state = VulkanReadbackState.Abandoned
    result = nil
    reusablePixels = nil
  }

  internal func DrainAndDispose() -> DisposeCore(true)
  public func Dispose() -> DisposeCore(false)
  private func MarkDeviceLossIfDetected() { if target.DeviceLossDetected { sharedLease.Runtime.MarkDeviceLost() } }
  private func EnsureOpen() -> ObjectDisposedException.ThrowIf(disposed, "VulkanAsyncReadback")
}
