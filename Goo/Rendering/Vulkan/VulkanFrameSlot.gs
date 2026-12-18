package Goo

import System

internal unsafe sealed class VulkanFrameSlot : IDisposable {
  private const FlagAcqPrep uint8 = 1u
  private const FlagAcq uint8 = 2u
  private const FlagWaitPend uint8 = 4u
  private const FlagSubPrep uint8 = 8u
  private const FlagInFlight uint8 = 16u
  private const FlagFailed uint8 = 32u

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  internal let CommandBuffer VkCommandBuffer
  private let accounting VulkanObjectAccounting?
  private let sharedLease VulkanSharedLease
  internal let UploadBatch VulkanUploadBatch
  private var acquireSem VkSemaphore
  private var flags uint8
  private var submissionSerial uint64
  private var lastCompletedSerial uint64
  private var globalSubmissionSerial uint64
  private var lastCompletedGlobalSerial uint64
  private var disposed bool

  private func Has(f uint8) bool -> (flags & f) != 0u

  internal prop AcquireSemaphore VkSemaphore { get -> acquireSem }
  internal prop SubmitWaitSemaphore VkSemaphore { get -> Has(FlagWaitPend) ? acquireSem : VkSemaphore.Null }
  internal prop InFlight bool { get -> Has(FlagInFlight) }
  internal prop SubmissionSerial uint64 { get -> submissionSerial }
  internal prop NextSubmissionSerial uint64 { get -> submissionSerial + 1uL }
  internal prop LastCompletedSerial uint64 { get -> lastCompletedSerial }
  internal prop GlobalSubmissionSerial uint64 { get -> globalSubmissionSerial }
  internal prop LastCompletedGlobalSubmissionSerial uint64 { get -> lastCompletedGlobalSerial }

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, suppliedCommandBuffer VkCommandBuffer,
    nativeObjectAccounting VulkanObjectAccounting?, nativeSharedLease VulkanSharedLease) {
    vkArg(nativeDevice != VkDevice.Null && suppliedCommandBuffer != VkCommandBuffer.Null, "Invalid slot args")
    ArgumentNullException.ThrowIfNull(nativeSharedLease, "nativeSharedLease")
    device = nativeDevice
    dispatch = nativeDispatch
    CommandBuffer = suppliedCommandBuffer
    accounting = nativeObjectAccounting
    sharedLease = nativeSharedLease
    UploadBatch = VulkanUploadBatch(nativeSharedLease.Runtime.ImageResources)
    acquireSem = VulkanSynchronizationFactory.CreateSemaphore(device, dispatch, accounting)
  }

  private func EnsureOpen(checkFailed bool = true) {
    ObjectDisposedException.ThrowIf(disposed, "VulkanFrameSlot")
    vkCheck(!checkFailed || !Has(FlagFailed), "VulkanFrameSlot submission failed")
  }

  private func CompleteSubmission(wait bool) VkResult {
    EnsureOpen(false)
    vkCheck(!Has(FlagAcq | FlagSubPrep), "Unconsumed acquired work")
    if !Has(FlagInFlight) { return VkConstants.VK_SUCCESS }
    let r = wait
      ? sharedLease.Runtime.WaitGraphicsSubmission(globalSubmissionSerial, VkConstants.VK_WHOLE_SIZE)
      : sharedLease.Runtime.PollGraphicsSubmission(globalSubmissionSerial)
    if r == VkConstants.VK_SUCCESS {
      lastCompletedSerial = submissionSerial
      lastCompletedGlobalSerial = globalSubmissionSerial
      flags &= ~FlagInFlight
    }
    return r
  }

  internal func PrepareAcquire() VkResult {
    EnsureOpen()
    vkCheck(!Has(FlagAcqPrep | FlagAcq | FlagSubPrep), "Frame slot has prepared work")
    if Has(FlagInFlight) {
      let st = CompleteSubmission(false)
      if st != VkConstants.VK_SUCCESS { return st }
    }
    let r = dispatch.vkResetCommandBuffer(CommandBuffer, VkCommandBufferResetFlags(0u))
    if r == VkConstants.VK_SUCCESS { flags |= FlagAcqPrep }
    return r
  }

  internal func PollForCompletion() VkResult -> CompleteSubmission(false)
  internal func WaitForCompletion() VkResult -> CompleteSubmission(true)

  internal func MarkAcquired(acquireResult VkResult, semaphoreSignaled bool = true) VkResult {
    EnsureOpen()
    vkCheck((flags & (FlagAcqPrep | FlagAcq | FlagSubPrep | FlagInFlight)) == FlagAcqPrep,
      "Frame slot not ready for image acquisition")
    flags &= ~FlagAcqPrep
    if acquireResult == VkConstants.VK_SUCCESS || acquireResult == VkConstants.VK_SUBOPTIMAL_KHR {
      flags |= FlagAcq | (semaphoreSignaled ? FlagWaitPend : 0u)
    }
    return acquireResult
  }

  internal func PrepareSubmit() VkResult {
    EnsureOpen()
    vkCheck((flags & (FlagAcq | FlagSubPrep | FlagInFlight)) == FlagAcq, "Frame slot not ready to submit")
    flags |= FlagSubPrep
    return VkConstants.VK_SUCCESS
  }

  internal func MarkSubmitted(submitResult VkResult, submittedGlobalSerial uint64) VkResult {
    EnsureOpen()
    vkCheck((flags & (FlagSubPrep | FlagAcqPrep | FlagAcq | FlagInFlight)) == (FlagSubPrep | FlagAcq),
      "Frame slot has no prepared submission")
    flags &= ~(FlagAcq | FlagSubPrep | FlagWaitPend)
    if submitResult == VkConstants.VK_SUCCESS {
      vkRange(submittedGlobalSerial != 0uL, "submittedGlobalSerial")
      submissionSerial++
      globalSubmissionSerial = submittedGlobalSerial
      flags |= FlagInFlight
    } else { flags |= FlagFailed }
    return submitResult
  }

  internal func AbortPrepared() {
    EnsureOpen(false)
    vkCheck(!Has(FlagFailed | FlagAcq | FlagSubPrep | FlagInFlight), "Frame slot submission in flight")
    flags &= ~FlagAcqPrep
  }

  internal func PrepareAcquiredImageReplay() VkResult {
    EnsureOpen(false)
    vkCheck(!Has(FlagFailed | FlagAcqPrep | FlagAcq | FlagSubPrep), "Cannot replay acquired work")
    let comp = CompleteSubmission(false)
    if comp != VkConstants.VK_SUCCESS { return comp }
    let r = dispatch.vkResetCommandBuffer(CommandBuffer, VkCommandBufferResetFlags(0u))
    if r == VkConstants.VK_SUCCESS { flags |= FlagAcq }
    return r
  }

  internal func AbandonAcquiredForSwapchainRetirement() VkResult {
    EnsureOpen(false)
    vkCheck((flags & (FlagFailed | FlagAcq | FlagInFlight)) == FlagAcq, "No abandonable acquired work")
    let drain = Has(FlagWaitPend)
      ? sharedLease.Runtime.DrainAcquiredSemaphore(acquireSem) : VkConstants.VK_SUCCESS
    if drain != VkConstants.VK_SUCCESS { return drain }
    vkIgnore(() -> UploadBatch.Abort())
    flags &= ~(FlagAcq | FlagWaitPend | FlagAcqPrep | FlagSubPrep)
    return VkConstants.VK_SUCCESS
  }

  private func DisposeCore(afterDeviceLoss bool) {
    if disposed { return }
    if !afterDeviceLoss {
      vkCheck(!Has(FlagAcq | FlagSubPrep), "Unconsumed acquired work")
      if Has(FlagInFlight) {
        vkCheck(sharedLease.Runtime.PollGraphicsSubmission(globalSubmissionSerial) == VkConstants.VK_SUCCESS,
          "Frame slot submission still in flight")
        lastCompletedSerial = submissionSerial
        lastCompletedGlobalSerial = globalSubmissionSerial
        flags &= ~FlagInFlight
      }
      vkIgnore(() -> UploadBatch.Abort())
    } else {
      flags = FlagFailed
      UploadBatch.AbandonAfterDeviceLoss()
    }
    disposed = true
    if acquireSem != VkSemaphore.Null {
      let stale = acquireSem
      acquireSem = VkSemaphore.Null
      vkTry(afterDeviceLoss, () -> dispatch.vkDestroySemaphore(device, stale, nil))
      VulkanImageFactory.ReleaseAccounting(accounting, 1, afterDeviceLoss)
    }
  }

  public func Dispose() -> DisposeCore(false)
  internal func DisposeAfterDeviceLoss() -> DisposeCore(true)
}

internal unsafe struct VulkanFrameSlotRing {
  private var first VulkanFrameSlot? = nil
  private var second VulkanFrameSlot? = nil
  private var currentIndex uint32

  internal prop CurrentIndex uint32 { get -> currentIndex }
  internal prop Current VulkanFrameSlot? { get -> currentIndex == 0u ? first : second }

  internal func Slot(index uint32) VulkanFrameSlot? ->
    index == 0u ? first : (index == 1u ? second : throw ArgumentOutOfRangeException("index"))

  internal func Create(
    device VkDevice, dispatch VkDeviceDispatch,
    firstCmd VkCommandBuffer, secondCmd VkCommandBuffer,
    accounting VulkanObjectAccounting?, sharedLease VulkanSharedLease) {
    vkCheck(first == nil && second == nil, "Frame slot ring already created")
    let f = VulkanFrameSlot(device, dispatch, firstCmd, accounting, sharedLease)
    first = f
    try { second = VulkanFrameSlot(device, dispatch, secondCmd, accounting, sharedLease) } catch (_ Exception) {
      vkIgnore(() -> f.Dispose())
      first = nil
      rethrow
    }
    currentIndex = 0u
  }

  internal func Advance() { currentIndex = currentIndex == 0u ? 1u : 0u }

  private func DisposeCore(afterDeviceLoss bool) {
    let a = first
    let b = second
    first = nil
    second = nil
    currentIndex = 0u
    for s in []VulkanFrameSlot?{ a, b } {
      if let slot = s {
        vkIgnore(() -> { if afterDeviceLoss { slot.DisposeAfterDeviceLoss() } else { slot.Dispose() } })
      }
    }
  }

  internal func Dispose() -> DisposeCore(false)
  internal func DisposeAfterDeviceLoss() -> DisposeCore(true)
}
