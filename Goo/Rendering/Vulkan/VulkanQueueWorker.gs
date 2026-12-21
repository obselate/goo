package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Threading

internal class VulkanQueueMailboxPhase {
  shared {
    internal const Idle int32 = 0
    internal const SubmitQueued int32 = 1
    internal const SubmitRunning int32 = 2
    internal const SubmitComplete int32 = 3
    internal const PresentQueued int32 = 4
    internal const PresentRunning int32 = 5
    internal const PresentComplete int32 = 6
    internal const CompletionWaitQueued int32 = 7
    internal const CompletionWaitRunning int32 = 8
  }
}

internal unsafe sealed class VulkanQueueMailbox {
  private const ExternalSemaphoreCapacity int32 = 64
  private let host VulkanSurfaceHost?
  private var phase int32
  private var submitResult VkResult = VkConstants.VK_NOT_READY
  private var presentResult VkResult = VkConstants.VK_NOT_READY
  private var syntheticDrainResult VkResult = VkConstants.VK_NOT_READY
  private var syntheticDrainPerformed bool
  private let waitInfos []VkSemaphoreSubmitInfo = [ExternalSemaphoreCapacity + 1]VkSemaphoreSubmitInfo
  private let signalInfos []VkSemaphoreSubmitInfo = [2]VkSemaphoreSubmitInfo
  private let waitPins []object? = [ExternalSemaphoreCapacity]object?
  private var externalWaitCount int32
  private var completionDevice VkDevice
  private var completionSerial uint64
  private var completionFence VkFence
  private var completionResult VkResult
  private let signalGate object = Object()
  private var signalEpoch int64
  internal var IdleWaitNext VulkanQueueMailbox?
  internal var IdleWaitRegistered bool
  internal var SubmitCommandBuffer VkCommandBuffer
  internal var SubmitWaitSemaphore VkSemaphore
  internal var SubmitWaitValue uint64
  internal var SubmitSignalSemaphore VkSemaphore
  internal var SubmitSignalValue uint64
  internal var SubmitTimeline VkSemaphore
  internal var SubmitSerial uint64
  internal var SubmitHasWait bool
  internal var SubmitHasSignal bool
  internal var PresentSwapchain VkSwapchainKHR
  internal var PresentImageIndex uint32
  internal var PresentWaitSemaphore VkSemaphore
  internal var PresentFence VkFence
  internal var PresentFenceEnabled bool
  internal var PresentComposition VulkanCompositionPresentation?
  internal var PresentCompositionValue uint64
  internal var PresentCompositionWidth uint32
  internal var PresentCompositionHeight uint32
  internal var PresentCompositionDamage VulkanDamageRegion
  internal var PresentCompositionPartial bool
  internal var PresentIncrementalEnabled bool
  internal let PresentRegions []VkRectLayerKHR = [VulkanSceneDamageJournal.MaxDamageRects]VkRectLayerKHR
  internal var PresentRegionCount uint32
  internal var ChainPresent bool
  internal var PresentStartTicks uint64
  internal var TraceId string?
  internal var TraceContext FrameTraceContext

  internal init(nativeHost VulkanSurfaceHost?) { host = nativeHost }

  private func CasPhase(next int32, expected int32) bool ->
    Interlocked.CompareExchange(ref phase, next, expected) == expected

  private func SemInfo(sem VkSemaphore, val uint64) VkSemaphoreSubmitInfo -> VkSemaphoreSubmitInfo{
    sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_SUBMIT_INFO,
    semaphore: sem, value: val, stageMask: VkConstants.VK_PIPELINE_STAGE_2_ALL_COMMANDS_BIT,
  }

  internal prop TraceRecorder FrameRecorder? {
    get -> if let cur = FrameRecorder.Current && cur.TraceId == TraceId { cur } else { nil }
  }
  internal prop Phase int32 { get -> Interlocked.CompareExchange(ref phase, 0, 0) }
  internal prop SubmitResult VkResult { get -> submitResult }
  internal prop PresentResult VkResult { get -> presentResult }
  internal prop SyntheticDrainPerformed bool { get -> syntheticDrainPerformed }
  internal prop SyntheticDrainResult VkResult { get -> syntheticDrainResult }
  internal prop CompletionResult VkResult { get -> completionResult }
  internal prop CompletionWaitPending bool {
    get -> Phase == VulkanQueueMailboxPhase.CompletionWaitQueued
      || Phase == VulkanQueueMailboxPhase.CompletionWaitRunning
  }
  internal prop SignalEpoch int64 { get { lock signalGate { return signalEpoch } } }

  internal func NotifyCompletion() {
    lock signalGate {
      signalEpoch++
      Monitor.PulseAll(signalGate)
    }
    host?.Wake()
  }

  internal func WaitForSignal(timeoutMs int32) {
    if timeoutMs > 0 { lock signalGate { let _ = Monitor.Wait(signalGate, timeoutMs) } }
  }

  internal func WaitForSignalSince(epoch int64, timeoutMs int32) {
    if timeoutMs > 0 {
      lock signalGate { if signalEpoch == epoch { let _ = Monitor.Wait(signalGate, timeoutMs) } }
    }
  }

  internal func PrepareSubmit(cmd VkCommandBuffer, waitSem VkSemaphore, signalSem VkSemaphore) {
    if externalWaitCount != 0 { Array.Clear(waitPins, 0, externalWaitCount) }
    externalWaitCount = 0
    completionResult = VkConstants.VK_SUCCESS
    SubmitCommandBuffer = cmd
    SubmitWaitSemaphore = waitSem
    SubmitWaitValue = 0uL
    SubmitSignalSemaphore = signalSem
    SubmitSignalValue = 0uL
    SubmitTimeline = VkSemaphore.Null
    SubmitSerial = 0uL
    SubmitHasWait = waitSem != VkSemaphore.Null
    SubmitHasSignal = signalSem != VkSemaphore.Null
    ChainPresent = false
    PresentStartTicks = 0uL
  }

  internal func AddExternalWait(semaphore VkSemaphore, value uint64, pin object) {
    vkCheck(Phase == VulkanQueueMailboxPhase.Idle, "External waits require idle mailbox")
    for i in 0 ... externalWaitCount {
      if waitInfos[i + 1].semaphore == semaphore {
        waitInfos[i + 1].value = Math.Max(waitInfos[i + 1].value, value)
        return
      }
    }
    vkCheck(externalWaitCount < ExternalSemaphoreCapacity, "External semaphore capacity reached")
    waitInfos[externalWaitCount + 1] = SemInfo(semaphore, value)
    waitPins[externalWaitCount++] = pin
  }

  internal func PrepareNativePresent() { host?.PrepareNativePresent() }

  internal func PreparePresent(
    swapchain VkSwapchainKHR, imageIndex uint32, waitSem VkSemaphore, fence VkFence, fenceEnabled bool) {
    PresentSwapchain = swapchain
    PresentImageIndex = imageIndex
    PresentWaitSemaphore = waitSem
    PresentFence = fence
    PresentFenceEnabled = fenceEnabled
    PresentComposition = nil
    PresentCompositionValue = 0uL
    PresentCompositionWidth = 0u
    PresentCompositionHeight = 0u
    PresentCompositionDamage = VulkanDamageRegion{}
    PresentCompositionPartial = false
    PresentIncrementalEnabled = false
    PresentRegionCount = 0u
  }

  internal func BeginSubmit() bool {
    if !CasPhase(VulkanQueueMailboxPhase.SubmitQueued, VulkanQueueMailboxPhase.Idle) { return false }
    syntheticDrainResult = VkConstants.VK_NOT_READY
    syntheticDrainPerformed = false
    return true
  }

  internal func BeginPresent() bool ->
    CasPhase(VulkanQueueMailboxPhase.PresentQueued, VulkanQueueMailboxPhase.SubmitComplete)
  internal func CancelSubmit() bool ->
    CasPhase(VulkanQueueMailboxPhase.Idle, VulkanQueueMailboxPhase.SubmitQueued)
  internal func ResetSubmitCompletion() {
    let _ = CasPhase(VulkanQueueMailboxPhase.Idle, VulkanQueueMailboxPhase.SubmitComplete)
  }
  internal func RetryPresent() {
    let _ = CasPhase(VulkanQueueMailboxPhase.SubmitComplete, VulkanQueueMailboxPhase.PresentQueued)
  }

  private func TakePhase(next int32, expected int32, val VkResult, out result VkResult) bool {
    if !CasPhase(next, expected) {
      result = VkConstants.VK_NOT_READY
      return false
    }
    result = val
    return true
  }

  internal func TakeSubmitCompletion(out result VkResult) bool ->
    TakePhase(VulkanQueueMailboxPhase.SubmitComplete, VulkanQueueMailboxPhase.SubmitComplete,
      submitResult, out result)

  internal func TakePresentCompletion(out result VkResult) bool ->
    TakePhase(VulkanQueueMailboxPhase.Idle, VulkanQueueMailboxPhase.PresentComplete,
      presentResult, out result)

  internal func TakeChainedCompletion(out subR VkResult, out presR VkResult) bool {
    if !CasPhase(VulkanQueueMailboxPhase.Idle, VulkanQueueMailboxPhase.PresentComplete) {
      subR = VkConstants.VK_NOT_READY
      presR = VkConstants.VK_NOT_READY
      return false
    }
    subR = submitResult
    presR = presentResult
    return true
  }

  internal func BeginCompletionWait(device VkDevice, serial uint64, fence VkFence) {
    completionDevice = device
    completionSerial = serial
    completionFence = fence
    vkCheck(CasPhase(VulkanQueueMailboxPhase.CompletionWaitQueued, VulkanQueueMailboxPhase.SubmitComplete),
      "Completion wait requires completed submission")
  }

  internal func RunCompletionWait(dispatch VkDeviceDispatch, faulted bool) {
    Interlocked.Exchange(ref phase, VulkanQueueMailboxPhase.CompletionWaitRunning)
    try {
      if faulted { completionResult = VkConstants.VK_ERROR_DEVICE_LOST }
      else if completionFence != VkFence.Null {
        var f = completionFence
        completionResult = dispatch.vkWaitForFences(
          completionDevice, 1u, &f, VkConstants.VK_TRUE, VkConstants.VK_WHOLE_SIZE)
      } else {
        completionResult = vkWaitSem(
          completionDevice, dispatch, SubmitTimeline, completionSerial, VkConstants.VK_WHOLE_SIZE)
      }
    } catch (_ Exception) { completionResult = VkConstants.VK_ERROR_DEVICE_LOST }
    Interlocked.Exchange(ref phase, VulkanQueueMailboxPhase.SubmitComplete)
  }

  internal func RunSubmit(dispatch VkDeviceDispatch, queue VkQueue, queueAccessGate object? = nil) {
    if !CasPhase(VulkanQueueMailboxPhase.SubmitRunning, VulkanQueueMailboxPhase.SubmitQueued) { return }
    if VulkanSharedRuntime.TakeTestGraphicsSubmissionFailure() {
      syntheticDrainResult = VulkanSharedRuntime.DrainTestGraphicsSubmissionFailure()
      syntheticDrainPerformed = true
      FailSubmit(syntheticDrainResult == VkConstants.VK_SUCCESS
        ? VkConstants.VK_ERROR_DEVICE_LOST : syntheticDrainResult)
      return
    }
    waitInfos[0] = SemInfo(SubmitWaitSemaphore, SubmitWaitValue)
    signalInfos[0] = SemInfo(SubmitTimeline, SubmitSerial)
    if SubmitHasSignal { signalInfos[1] = SemInfo(SubmitSignalSemaphore, SubmitSignalValue) }
    var cmdInfo = VkCommandBufferSubmitInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_COMMAND_BUFFER_SUBMIT_INFO, commandBuffer: SubmitCommandBuffer,
    }
    let hasCmd = SubmitCommandBuffer != VkCommandBuffer.Null
    var submitInfo = VkSubmitInfo2{
      sType: VkConstants.VK_STRUCTURE_TYPE_SUBMIT_INFO_2,
      waitSemaphoreInfoCount: uint32(externalWaitCount) + (SubmitHasWait ? 1u : 0u),
      commandBufferInfoCount: hasCmd ? 1u : 0u, pCommandBufferInfos: hasCmd ? &cmdInfo : nil,
      signalSemaphoreInfoCount: SubmitHasSignal ? 2u : 1u,
    }
    let start = TraceRecorder != nil ? Stopwatch.GetTimestamp() : 0L
    fixed waits *VkSemaphoreSubmitInfo = waitInfos {
      fixed signals *VkSemaphoreSubmitInfo = signalInfos {
        submitInfo.pWaitSemaphoreInfos = SubmitHasWait ? waits : waits + 1
        submitInfo.pSignalSemaphoreInfos = signals
        if let g = queueAccessGate {
          lock g { submitResult = dispatch.vkQueueSubmit2(queue, 1u, &submitInfo, VkFence.Null) }
        } else { submitResult = dispatch.vkQueueSubmit2(queue, 1u, &submitInfo, VkFence.Null) }
      }
    }
    TraceRecorder?.Duration(VulkanDiagnosticEventIds.Submit, VulkanDiagnosticCategories.Timing,
      TraceContext, start, Stopwatch.GetTimestamp(), result: int32(submitResult), source: "vkQueueSubmit2")
    Interlocked.Exchange(ref phase,
      ChainPresent && submitResult == VkConstants.VK_SUCCESS
        ? VulkanQueueMailboxPhase.PresentQueued
        : VulkanQueueMailboxPhase.SubmitComplete)
  }

  internal func RunPresent(dispatch VkDeviceDispatch, queue VkQueue, queueAccessGate object? = nil) {
    if !CasPhase(VulkanQueueMailboxPhase.PresentRunning, VulkanQueueMailboxPhase.PresentQueued) { return }
    if let comp = PresentComposition {
      FailPresent(comp.Present(PresentCompositionValue, PresentCompositionWidth, PresentCompositionHeight,
        PresentCompositionDamage, PresentCompositionPartial))
      return
    }
    var presentFence = PresentFence
    var fenceInfo = VkSwapchainPresentFenceInfoEXT{
      sType: VkConstants.VK_STRUCTURE_TYPE_SWAPCHAIN_PRESENT_FENCE_INFO_EXT,
      swapchainCount: 1u, pFences: &presentFence,
    }
    let rectLayers *VkRectLayerKHR = stackalloc[VulkanSceneDamageJournal.MaxDamageRects]VkRectLayerKHR
    var presentRegion = VkPresentRegionKHR{}
    var presentRegions = VkPresentRegionsKHR{}
    var swapchain = PresentSwapchain
    var imageIndex = PresentImageIndex
    var waitSem = PresentWaitSemaphore
    var presentInfo = VkPresentInfoKHR{
      sType: VkConstants.VK_STRUCTURE_TYPE_PRESENT_INFO_KHR,
      pNext: PresentFenceEnabled ? *void(&fenceInfo) : nil,
      waitSemaphoreCount: 1u, pWaitSemaphores: &waitSem,
      swapchainCount: 1u, pSwapchains: &swapchain, pImageIndices: &imageIndex,
    }
    if PresentIncrementalEnabled && PresentRegionCount > 0u {
      let cnt = Math.Min(int32(PresentRegionCount), VulkanSceneDamageJournal.MaxDamageRects)
      for i in 0 ... cnt { rectLayers[i] = PresentRegions[i] }
      presentRegion = VkPresentRegionKHR{
        rectangleCount: uint32(cnt), pRectangles: rectLayers,
      }
      presentRegions = VkPresentRegionsKHR{
        sType: VkConstants.VK_STRUCTURE_TYPE_PRESENT_REGIONS_KHR, pNext: presentInfo.pNext,
        swapchainCount: 1u, pRegions: *VkPresentRegionKHR(Unsafe.AsPointer(in presentRegion)),
      }
      presentInfo.pNext = Unsafe.AsPointer(in presentRegions)
    }
    let start = TraceRecorder != nil ? Stopwatch.GetTimestamp() : 0L
    if let g = queueAccessGate { lock g { presentResult = dispatch.vkQueuePresentKHR(queue, &presentInfo) } }
    else { presentResult = dispatch.vkQueuePresentKHR(queue, &presentInfo) }
    TraceRecorder?.Duration(VulkanDiagnosticEventIds.SwapchainPresent, VulkanDiagnosticCategories.Timing,
      TraceContext, start, Stopwatch.GetTimestamp(),
      result: int32(presentResult), source: "vkQueuePresentKHR")
    Interlocked.Exchange(ref phase, VulkanQueueMailboxPhase.PresentComplete)
  }

  internal func FailSubmit(result VkResult) {
    submitResult = result
    Interlocked.Exchange(ref phase, VulkanQueueMailboxPhase.SubmitComplete)
  }

  internal func FailPresent(result VkResult) {
    presentResult = result
    Interlocked.Exchange(ref phase, VulkanQueueMailboxPhase.PresentComplete)
  }
}

internal unsafe sealed class VulkanSubmissionWake {
  private let host VulkanSurfaceHost
  private var device VkDevice
  private var targetSerial uint64
  private var running int32

  internal init(nativeHost VulkanSurfaceHost) { host = nativeHost }

  internal func Arm(nativeDevice VkDevice, serial uint64) bool {
    device = nativeDevice
    while true {
      let cur = Interlocked.Read(in targetSerial)
      if serial <= cur || Interlocked.CompareExchange(ref targetSerial, serial, cur) == cur { break }
    }
    return Interlocked.CompareExchange(ref running, 1, 0) == 0
  }

  internal func WaitUntilComplete(
    dispatch VkDeviceDispatch, timeline VkSemaphore, stepNs uint64, ref faulted int32) {
    while true {
      var observed = Interlocked.Read(in targetSerial)
      while Interlocked.CompareExchange(ref faulted, 0, 0) == 0 {
        let r = vkWaitSem(device, dispatch, timeline, observed, stepNs)
        if r == VkConstants.VK_ERROR_DEVICE_LOST {
          Interlocked.Exchange(ref faulted, 1)
          break
        }
        if r != VkConstants.VK_TIMEOUT { break }
        observed = Math.Max(observed, Interlocked.Read(in targetSerial))
      }
      Interlocked.Exchange(ref running, 0)
      if Interlocked.CompareExchange(ref faulted, 0, 0) != 0
        || Interlocked.Read(in targetSerial) <= observed
        || Interlocked.CompareExchange(ref running, 1, 0) != 0 { return }
    }
  }

  internal func NotifyHost() {
    Interlocked.Exchange(ref running, 0)
    host.Wake()
  }
}

private sealed class QueueChannel {
  internal let Signal AutoResetEvent = AutoResetEvent(false)
  internal let Items Queue[VulkanQueueMailbox] = Queue[VulkanQueueMailbox](64)
  internal var Worker Thread?
  internal var Stopped bool
  internal var Running int32
}

internal unsafe sealed class VulkanQueueWorker : IDisposable {
  private const MailboxCapacity int32 = 64
  private const DeviceLossPollSliceNs uint64 = 100000000uL
  private let graphicsQueue VkQueue
  private let presentQueue VkQueue
  internal let GraphicsQueueGate object
  internal let PresentQueueGate object
  private let dispatch VkDeviceDispatch
  private let graphicsTimeline VkSemaphore
  private let gate object = Object()
  private let channels []QueueChannel = []QueueChannel{ QueueChannel(), QueueChannel() }
  private let completionWaitCb WaitCallback
  private let submissionWakeCb WaitCallback
  private var stopping bool
  private var submissionsClosed bool
  private var presentingCount int32
  private var presentSequence int64
  private var faulted int32
  private var waitRunning int32
  private var notifying int32
  private var idleWaiters VulkanQueueMailbox?
  private var nextGraphicsSerial uint64 = 1uL
  private var submittedGraphicsSerial uint64
  private var submitWorkerTid int32
  private var disposed bool

  internal prop SubmitWorkerTid int32 { get -> Volatile.Read(in submitWorkerTid) }

  shared {
    private var deferEnqueue int32
    private let holds []VulkanQueueMailbox? = [2]VulkanQueueMailbox?
    private let holdGate object = Object()
    private let holdReleased []ManualResetEventSlim =
      []ManualResetEventSlim{ ManualResetEventSlim(true), ManualResetEventSlim(true) }
    private let holdEntered ManualResetEventSlim = ManualResetEventSlim(false)
    private var enqueueDeferralCount int64

    private func SetHold(ch int32, mailbox VulkanQueueMailbox) {
      lock holdGate {
        holdEntered.Reset()
        holds[ch] = mailbox
        holdReleased[ch].Reset()
      }
    }

    internal func HoldSubmitForMailboxForTest(mailbox VulkanQueueMailbox) -> SetHold(0, mailbox)
    internal func HoldPresentForMailboxForTest(mailbox VulkanQueueMailbox) -> SetHold(1, mailbox)

    internal func ReleaseHeldQueueCallForTest() {
      holdEntered.Reset()
      holdReleased[0].Set()
      holdReleased[1].Set()
    }

    private func ClearTestHolds() { lock holdGate { Array.Clear(holds) } }
    internal func WaitForHeldQueueCallForTest(timeoutMs int32) bool -> holdEntered.Wait(timeoutMs)
    internal func DeferNextEnqueueForTest() { Interlocked.Exchange(ref deferEnqueue, 1) }
    internal prop EnqueueDeferralCountForTest int64 { get -> Interlocked.Read(in enqueueDeferralCount) }

    @DllImport("libc.so", EntryPoint = "gettid")
    private func AndroidGetTid() int32;

    private func WaitIfHeld(ch int32, mailbox VulkanQueueMailbox) {
      var held = false
      lock holdGate {
        if Object.ReferenceEquals(holds[ch], mailbox) {
          holds[ch] = nil
          held = true
        }
      }
      if !held { return }
      holdEntered.Set()
      holdReleased[ch].Wait()
    }
  }

  internal init(
    nativeQueue VkQueue, nativeDispatch VkDeviceDispatch,
    nativeGraphicsTimeline VkSemaphore, nativePresentQueue VkQueue = default(VkQueue)) {
    vkArg(nativeQueue != VkQueue.Null && nativeGraphicsTimeline != VkSemaphore.Null, "Invalid queue/timeline")
    graphicsQueue = nativeQueue
    presentQueue = nativePresentQueue == VkQueue.Null ? nativeQueue : nativePresentQueue
    GraphicsQueueGate = Object()
    PresentQueueGate = presentQueue == graphicsQueue ? GraphicsQueueGate : Object()
    dispatch = nativeDispatch
    graphicsTimeline = nativeGraphicsTimeline
    completionWaitCb = (s object?) -> { if let c = s as VulkanQueueMailbox { RunCompletionWaitItem(c) } }
    submissionWakeCb = (s object?) -> { if let c = s as VulkanSubmissionWake { RunSubmissionWake(c) } }
    for ch in 0 ... 2 {
      let idx = ch
      let t = Thread(() -> RunQueueLoop(idx))
      t.IsBackground = true
      t.Priority = ThreadPriority.AboveNormal
      t.Start()
      channels[idx].Worker = t
    }
  }

  private func IsFaulted() bool -> Interlocked.CompareExchange(ref faulted, 0, 0) != 0

  private func ConsumeDeferral() bool {
    if Interlocked.Exchange(ref deferEnqueue, 0) == 0 { return false }
    Interlocked.Increment(ref VulkanQueueWorker.enqueueDeferralCount)
    return true
  }

  internal func CreateMailbox(host VulkanSurfaceHost?) VulkanQueueMailbox -> VulkanQueueMailbox(host)

  internal func EnqueueSubmit(mailbox VulkanQueueMailbox, validate Action[uint64]) bool {
    ArgumentNullException.ThrowIfNull(validate, "validate")
    if ConsumeDeferral() { return false }
    lock gate {
      if stopping || channels[0].Items.Count >= MailboxCapacity { return false }
      vkCheck(mailbox.Phase == VulkanQueueMailboxPhase.SubmitQueued, "No queued graphics submission")
      try {
        if nextGraphicsSerial == uint64.MaxValue { throw OverflowException("Submission serial overflow") }
        let serial = nextGraphicsSerial
        validate.Invoke(serial)
        mailbox.SubmitTimeline = graphicsTimeline
        mailbox.SubmitSerial = serial
        nextGraphicsSerial++
      } catch (_ Exception) {
        mailbox.CancelSubmit()
        rethrow
      }
      mailbox.TraceRecorder?.Instant(VulkanDiagnosticEventIds.Submit, VulkanDiagnosticCategories.Timing,
        mailbox.TraceContext, source: "submit.enqueue")
      if mailbox.ChainPresent {
        mailbox.TraceRecorder?.Instant(VulkanDiagnosticEventIds.SwapchainPresent,
          VulkanDiagnosticCategories.Timing, mailbox.TraceContext, source: "present.enqueue")
        mailbox.PrepareNativePresent()
      }
      channels[0].Items.Enqueue(mailbox)
    }
    channels[0].Signal.Set()
    return true
  }

  internal func EnqueuePresent(mailbox VulkanQueueMailbox) bool {
    if ConsumeDeferral() { return false }
    lock gate {
      if stopping || channels[1].Items.Count >= MailboxCapacity { return false }
      vkCheck(mailbox.Phase == VulkanQueueMailboxPhase.PresentQueued, "No queued presentation")
      mailbox.TraceRecorder?.Instant(VulkanDiagnosticEventIds.SwapchainPresent,
        VulkanDiagnosticCategories.Timing, mailbox.TraceContext, source: "present.enqueue")
      mailbox.PrepareNativePresent()
      channels[1].Items.Enqueue(mailbox)
    }
    channels[1].Signal.Set()
    return true
  }

  internal func EnqueueCompletionWait(mailbox VulkanQueueMailbox, device VkDevice, serial uint64, fence VkFence) {
    lock gate {
      vkCheck(!stopping && !submissionsClosed, "Queue cannot accept completion wait")
      mailbox.BeginCompletionWait(device, serial, fence)
      waitRunning++
    }
    ThreadPool.UnsafeQueueUserWorkItem(completionWaitCb, mailbox)
  }

  internal func EnqueueSubmissionWake(wake VulkanSubmissionWake, device VkDevice, serial uint64) bool {
    lock gate {
      if stopping || submissionsClosed { return false }
      if !wake.Arm(device, serial) { return true }
      waitRunning++
    }
    ThreadPool.UnsafeQueueUserWorkItem(submissionWakeCb, wake)
    return true
  }

  internal func NotifyWhenIdle(mailbox VulkanQueueMailbox) bool {
    lock gate {
      if !HasOutstandingWorkLocked() { return false }
      if !mailbox.IdleWaitRegistered {
        mailbox.IdleWaitNext = idleWaiters
        mailbox.IdleWaitRegistered = true
        idleWaiters = mailbox
      }
      return true
    }
  }

  private func NotifyIdleWaiters() {
    while true {
      var mailbox VulkanQueueMailbox?
      lock gate {
        if HasOutstandingWorkLocked() { return }
        mailbox = idleWaiters
        if let cur = mailbox {
          idleWaiters = cur.IdleWaitNext
          cur.IdleWaitNext = nil
          cur.IdleWaitRegistered = false
        }
      }
      guard let cur = mailbox else { return }
      try { cur.NotifyCompletion() } catch (_ Exception) { MarkFaulted() }
    }
  }

  internal prop LastEnqueuedGraphicsSubmissionSerial uint64 {
    get { lock gate { return nextGraphicsSerial - 1uL } }
  }
  internal prop LastSubmittedGraphicsSubmissionSerial uint64 {
    get { lock gate { return submittedGraphicsSerial } }
  }
  internal prop HasOutstandingSubmitWork bool {
    get { lock gate { return channels[0].Items.Count != 0 || channels[0].Running != 0 } }
  }
  internal prop HasOutstandingWork bool { get { lock gate { return HasOutstandingWorkLocked() } } }

  private func HasOutstandingWorkLocked() bool ->
    channels[0].Items.Count != 0 || channels[1].Items.Count != 0
      || channels[0].Running != 0 || channels[1].Running != 0 || waitRunning != 0

  private func Dequeue(ch QueueChannel) VulkanQueueMailbox? {
    lock gate {
      if submissionsClosed || ch.Items.Count == 0 { return nil }
      ch.Running++
      return ch.Items.Dequeue()
    }
  }

  private func FinishItem(ref running int32, mailbox VulkanQueueMailbox?, wake VulkanSubmissionWake? = nil) {
    Interlocked.Increment(ref notifying)
    lock gate {
      running--
      if stopping { Monitor.PulseAll(gate) }
    }
    try {
      mailbox?.NotifyCompletion()
      wake?.NotifyHost()
    } catch (_ Exception) { MarkFaulted() } finally {
      NotifyIdleWaiters()
      Interlocked.Decrement(ref notifying)
    }
  }

  private func RunQueueLoop(idx int32) {
    if idx == 0 && OperatingSystem.IsAndroid() {
      try { Volatile.Write(ref submitWorkerTid, VulkanQueueWorker.AndroidGetTid()) } catch (_ Exception) { }
    }
    let ch = channels[idx]
    let isPresent = idx == 1
    while true {
      ch.Signal.WaitOne()
      while let cur = Dequeue(ch) {
        try {
          if IsFaulted() {
            if isPresent { cur.FailPresent(VkConstants.VK_ERROR_DEVICE_LOST) }
            else { cur.FailSubmit(VkConstants.VK_ERROR_DEVICE_LOST) }
          } else if isPresent { RunPresentItem(cur) } else { RunSubmitItem(cur) }
        } finally { FinishItem(ref ch.Running, cur) }
      }
      lock gate {
        if stopping && (ch.Items.Count == 0 || submissionsClosed) {
          ch.Stopped = true
          Monitor.PulseAll(gate)
          break
        }
      }
    }
  }

  private func RunSubmitItem(cur VulkanQueueMailbox) {
    try {
      VulkanQueueWorker.WaitIfHeld(0, cur)
      let serial = cur.SubmitSerial
      cur.RunSubmit(dispatch, graphicsQueue, GraphicsQueueGate)
      if cur.SubmitResult != VkConstants.VK_SUCCESS { MarkFaulted() }
      else {
        lock gate { submittedGraphicsSerial = serial }
        if cur.ChainPresent {
          cur.PresentStartTicks = cur.TraceRecorder != nil ? uint64(Stopwatch.GetTimestamp()) : 0uL
          RunPresentItem(cur)
        }
      }
    } catch (_ Exception) {
      MarkFaulted()
      if cur.Phase < VulkanQueueMailboxPhase.SubmitComplete {
        cur.FailSubmit(VkConstants.VK_ERROR_DEVICE_LOST)
      } else if cur.ChainPresent && cur.Phase < VulkanQueueMailboxPhase.PresentComplete {
        cur.FailPresent(VkConstants.VK_ERROR_DEVICE_LOST)
      }
    }
  }

  private func RunPresentItem(cur VulkanQueueMailbox) {
    lock gate {
      presentingCount++
      presentSequence++
      if stopping { Monitor.PulseAll(gate) }
    }
    try {
      VulkanQueueWorker.WaitIfHeld(1, cur)
      cur.RunPresent(dispatch, presentQueue, PresentQueueGate)
      if cur.PresentResult == VkConstants.VK_ERROR_DEVICE_LOST { MarkFaulted() }
    } catch (_ Exception) {
      MarkFaulted()
      cur.FailPresent(VkConstants.VK_ERROR_DEVICE_LOST)
    } finally {
      lock gate {
        presentingCount--
        if stopping { Monitor.PulseAll(gate) }
      }
    }
  }

  private func RunCompletionWaitItem(cur VulkanQueueMailbox) {
    try {
      cur.RunCompletionWait(dispatch, IsFaulted())
      if cur.CompletionResult == VkConstants.VK_ERROR_DEVICE_LOST { MarkFaulted() }
    } finally { FinishItem(ref waitRunning, cur) }
  }

  private func RunSubmissionWake(cur VulkanSubmissionWake) {
    try { cur.WaitUntilComplete(dispatch, graphicsTimeline, DeviceLossPollSliceNs, ref faulted) }
    catch (_ Exception) { MarkFaulted() }
    finally { FinishItem(ref waitRunning, nil, cur) }
  }

  internal func QuiesceAfterDeviceLoss() {
    MarkFaulted()
    VulkanQueueWorker.ReleaseHeldQueueCallForTest()
    VulkanQueueWorker.ClearTestHolds()
    for ch in channels { ch.Signal.Set() }
    while true {
      lock gate { if !HasOutstandingWorkLocked() && notifying == 0 { return } }
      Thread.Yield()
    }
  }

  internal func MarkFaulted() { Interlocked.Exchange(ref faulted, 1) }
  public func Dispose() { let _ = Stop(Timeout.Infinite) }

  internal func Stop(presentTimeoutMs int32) bool {
    lock gate {
      if disposed { return true }
      if presentTimeoutMs == Timeout.Infinite {
        VulkanQueueWorker.ReleaseHeldQueueCallForTest()
        VulkanQueueWorker.ClearTestHolds()
      }
      stopping = true
      for ch in channels { ch.Signal.Set() }
      while !channels[0].Stopped || !channels[1].Stopped || waitRunning != 0 {
        if presentTimeoutMs == Timeout.Infinite {
          Monitor.Wait(gate)
          continue
        }
        let present = presentSequence
        let waitMs = presentingCount > 0 ? presentTimeoutMs : Timeout.Infinite
        if !Monitor.Wait(gate, waitMs) && presentingCount > 0 && presentSequence == present {
          submissionsClosed = true
          return false
        }
      }
    }
    for ch in channels { ch.Worker?.Join() }
    lock gate {
      if !disposed {
        for ch in channels { ch.Signal.Dispose() }
        disposed = true
      }
    }
    return true
  }
}
