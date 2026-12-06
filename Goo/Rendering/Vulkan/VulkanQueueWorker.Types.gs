package Goo

import System.Threading
import System.Diagnostics
import System.Runtime.CompilerServices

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
  private let host VulkanSurfaceHost?
  private var phase int32
  private var submitResult VkResult = VkConstants.VK_NOT_READY
  private var presentResult VkResult = VkConstants.VK_NOT_READY
  private var syntheticDrainResult VkResult = VkConstants.VK_NOT_READY
  private var syntheticDrainPerformed bool
  private const ExternalSemaphoreCapacity int32 = 64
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
  internal var TraceId string?
  internal var TraceContext FrameTraceContext

  internal prop TraceRecorder FrameRecorder? {
    get {
      let current = FrameRecorder.Current
      return if current != nil && current.TraceId == TraceId { current } else { nil }
    }
  }

  internal init(nativeHost VulkanSurfaceHost?) {
    host = nativeHost
  }

  internal prop Phase int32{
    get -> Interlocked.CompareExchange(ref phase, 0, 0)
  }

  internal prop SubmitResult VkResult{ get -> submitResult }
  internal prop PresentResult VkResult{ get -> presentResult }
  internal prop SyntheticDrainPerformed bool{ get -> syntheticDrainPerformed }
  internal prop SyntheticDrainResult VkResult{ get -> syntheticDrainResult }
  internal prop CompletionResult VkResult{ get -> completionResult }
  internal prop CompletionWaitPending bool{
    get -> Phase == VulkanQueueMailboxPhase.CompletionWaitQueued
      || Phase == VulkanQueueMailboxPhase.CompletionWaitRunning
  }

  internal prop SignalEpoch int64 {
    get { lock (signalGate) { return signalEpoch } }
  }

  internal func NotifyCompletion() {
    lock (signalGate) {
      signalEpoch = signalEpoch + 1L
      Monitor.PulseAll(signalGate)
    }
    host?.Wake()
  }

  internal func WaitForSignal(timeoutMs int32) {
    if timeoutMs <= 0 { return }
    lock (signalGate) {
      let _ = Monitor.Wait(signalGate, timeoutMs)
    }
  }

  internal func WaitForSignalSince(epoch int64, timeoutMs int32) {
    if timeoutMs <= 0 { return }
    lock (signalGate) {
      if signalEpoch == epoch {
        let _ = Monitor.Wait(signalGate, timeoutMs)
      }
    }
  }

  internal func PrepareSubmit(commandBuffer VkCommandBuffer, waitSemaphore VkSemaphore,
    signalSemaphore VkSemaphore) {
      if externalWaitCount != 0 { System.Array.Clear(waitPins, 0, externalWaitCount) }
      externalWaitCount = 0
      completionResult = VkConstants.VK_SUCCESS
      SubmitCommandBuffer = commandBuffer
      SubmitWaitSemaphore = waitSemaphore
      SubmitWaitValue = 0uL
      SubmitSignalSemaphore = signalSemaphore
      SubmitSignalValue = 0uL
      SubmitTimeline = VkSemaphore.Null
      SubmitSerial = 0uL
      SubmitHasWait = waitSemaphore != VkSemaphore.Null
      SubmitHasSignal = signalSemaphore != VkSemaphore.Null
    }

  internal func AddExternalWait(semaphore VkSemaphore, value uint64, pin object) {
    if Phase != VulkanQueueMailboxPhase.Idle { throw System.InvalidOperationException("External waits require an idle mailbox") }
    for index in 0 ... externalWaitCount {
      if waitInfos[index + 1].semaphore == semaphore {
        waitInfos[index + 1].value = System.Math.Max(waitInfos[index + 1].value, value)
        return
      }
    }
    if externalWaitCount == ExternalSemaphoreCapacity { throw System.InvalidOperationException("External semaphore capacity reached") }
    waitInfos[externalWaitCount + 1] = VkSemaphoreSubmitInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_SUBMIT_INFO,
      semaphore: semaphore,
      value: value,
      stageMask: VkConstants.VK_PIPELINE_STAGE_2_ALL_COMMANDS_BIT,
    }
    waitPins[externalWaitCount] = pin
    externalWaitCount++
  }

  internal func PrepareNativePresent() {
    host?.PrepareNativePresent()
  }

  internal func PreparePresent(swapchain VkSwapchainKHR, imageIndex uint32,
    waitSemaphore VkSemaphore, fence VkFence, fenceEnabled bool) {
      PresentSwapchain = swapchain
      PresentImageIndex = imageIndex
      PresentWaitSemaphore = waitSemaphore
      PresentFence = fence
      PresentFenceEnabled = fenceEnabled
      PresentComposition = nil
      PresentCompositionValue = 0uL
      PresentCompositionWidth = 0u
      PresentCompositionHeight = 0u
      PresentCompositionDamage = VulkanDamageRegion{}
      PresentCompositionPartial = false
      PresentIncrementalEnabled = false
    }

  internal func BeginSubmit() bool {
    if Interlocked.CompareExchange(
      ref phase, VulkanQueueMailboxPhase.SubmitQueued, VulkanQueueMailboxPhase.Idle)
    != VulkanQueueMailboxPhase.Idle{
      return false
    }
    syntheticDrainResult = VkConstants.VK_NOT_READY
    syntheticDrainPerformed = false
    return true
  }

  internal func BeginPresent() bool -> Interlocked.CompareExchange(
    ref phase, VulkanQueueMailboxPhase.PresentQueued, VulkanQueueMailboxPhase.SubmitComplete)
  == VulkanQueueMailboxPhase.SubmitComplete

  internal func CancelSubmit() bool -> Interlocked.CompareExchange(ref phase, VulkanQueueMailboxPhase.Idle,
    VulkanQueueMailboxPhase.SubmitQueued) == VulkanQueueMailboxPhase.SubmitQueued

  internal func ResetSubmitCompletion() {
    Interlocked.CompareExchange(ref phase, VulkanQueueMailboxPhase.Idle,
      VulkanQueueMailboxPhase.SubmitComplete)
  }

  internal func RetryPresent() {
    Interlocked.CompareExchange(ref phase, VulkanQueueMailboxPhase.SubmitComplete,
      VulkanQueueMailboxPhase.PresentQueued)
  }

  internal func TakeSubmitCompletion(out result VkResult) bool {
    if Interlocked.CompareExchange(
      ref phase, VulkanQueueMailboxPhase.SubmitComplete, VulkanQueueMailboxPhase.SubmitComplete)
    != VulkanQueueMailboxPhase.SubmitComplete{
      result = VkConstants.VK_NOT_READY
      return false
    }
    result = submitResult
    return true
  }

  internal func TakePresentCompletion(out result VkResult) bool {
    if Interlocked.CompareExchange(
      ref phase, VulkanQueueMailboxPhase.Idle, VulkanQueueMailboxPhase.PresentComplete)
    != VulkanQueueMailboxPhase.PresentComplete{
      result = VkConstants.VK_NOT_READY
      return false
    }
    result = presentResult
    return true
  }

  internal func BeginCompletionWait(device VkDevice, serial uint64, fence VkFence) {
    completionDevice = device
    completionSerial = serial
    completionFence = fence
    if Interlocked.CompareExchange(ref phase, VulkanQueueMailboxPhase.CompletionWaitQueued,
      VulkanQueueMailboxPhase.SubmitComplete) != VulkanQueueMailboxPhase.SubmitComplete {
      throw System.InvalidOperationException("Vulkan completion wait requires a completed submission")
    }
  }

  internal func RunCompletionWait(dispatch VkDeviceDispatch, faulted bool) {
    Interlocked.Exchange(ref phase, VulkanQueueMailboxPhase.CompletionWaitRunning)
    try {
      if faulted {
        completionResult = VkConstants.VK_ERROR_DEVICE_LOST
      } else if completionFence != VkFence.Null {
        var fence = completionFence
        let wait = dispatch.vkWaitForFences
        completionResult = wait(completionDevice, 1u, &fence, VkConstants.VK_TRUE,
          VkConstants.VK_WHOLE_SIZE)
      } else {
        var semaphore = SubmitTimeline
        var serial = completionSerial
        var info = VkSemaphoreWaitInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_WAIT_INFO,
          semaphoreCount: 1u,
          pSemaphores: &semaphore,
          pValues: &serial,
        }
        let wait = dispatch.vkWaitSemaphores
        completionResult = wait(completionDevice, &info, VkConstants.VK_WHOLE_SIZE)
      }
    } catch (error System.Exception) {
      completionResult = VkConstants.VK_ERROR_DEVICE_LOST
    }
    Interlocked.Exchange(ref phase, VulkanQueueMailboxPhase.SubmitComplete)
  }

  internal func RunSubmit(dispatch VkDeviceDispatch, queue VkQueue, queueAccessGate object? = nil) {
    if Interlocked.CompareExchange(
      ref phase, VulkanQueueMailboxPhase.SubmitRunning, VulkanQueueMailboxPhase.SubmitQueued)
    != VulkanQueueMailboxPhase.SubmitQueued{
      return
    }
    if VulkanSharedRuntime.TakeTestGraphicsSubmissionFailure() {
      syntheticDrainResult = VulkanSharedRuntime.DrainTestGraphicsSubmissionFailure()
      syntheticDrainPerformed = true
      submitResult = if syntheticDrainResult == VkConstants.VK_SUCCESS {
        VkConstants.VK_ERROR_DEVICE_LOST
      } else {
        syntheticDrainResult
      }
      Interlocked.Exchange(ref phase, VulkanQueueMailboxPhase.SubmitComplete)
      return
    }
    waitInfos[0] = VkSemaphoreSubmitInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_SUBMIT_INFO,
      semaphore: SubmitWaitSemaphore,
      value: SubmitWaitValue,
      stageMask: VkConstants.VK_PIPELINE_STAGE_2_ALL_COMMANDS_BIT,
    }
    signalInfos[0] = VkSemaphoreSubmitInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_SUBMIT_INFO,
      semaphore: SubmitTimeline,
      value: SubmitSerial,
      stageMask: VkConstants.VK_PIPELINE_STAGE_2_ALL_COMMANDS_BIT,
    }
    if SubmitHasSignal {
      signalInfos[1] = VkSemaphoreSubmitInfo{}
      signalInfos[1].sType = VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_SUBMIT_INFO
      signalInfos[1].semaphore = SubmitSignalSemaphore
      signalInfos[1].value = SubmitSignalValue
      signalInfos[1].stageMask = VkConstants.VK_PIPELINE_STAGE_2_ALL_COMMANDS_BIT
    }
    var commandInfo = VkCommandBufferSubmitInfo{}
    commandInfo.sType = VkConstants.VK_STRUCTURE_TYPE_COMMAND_BUFFER_SUBMIT_INFO
    commandInfo.commandBuffer = SubmitCommandBuffer
    var submitInfo = VkSubmitInfo2{}
    submitInfo.sType = VkConstants.VK_STRUCTURE_TYPE_SUBMIT_INFO_2
    submitInfo.waitSemaphoreInfoCount = uint32(externalWaitCount) + if SubmitHasWait { 1u } else { 0u }
    let hasCommand = SubmitCommandBuffer != VkCommandBuffer.Null
    submitInfo.commandBufferInfoCount = if hasCommand { 1u } else { 0u }
    submitInfo.pCommandBufferInfos = if hasCommand { &commandInfo } else { nil }
    submitInfo.signalSemaphoreInfoCount = if SubmitHasSignal { 2u } else { 1u }
    let queueSubmit = dispatch.vkQueueSubmit2
    let recorder = TraceRecorder
    let start = if recorder != nil { Stopwatch.GetTimestamp() } else { 0L }
    fixed waits *VkSemaphoreSubmitInfo = waitInfos {
      fixed signals *VkSemaphoreSubmitInfo = signalInfos {
        submitInfo.pWaitSemaphoreInfos = if SubmitHasWait { waits } else { waits + 1 }
        submitInfo.pSignalSemaphoreInfos = signals
        if let accessGate = queueAccessGate {
          lock (accessGate) { submitResult = queueSubmit(queue, 1u, &submitInfo, VkFence.Null) }
        } else {
          submitResult = queueSubmit(queue, 1u, &submitInfo, VkFence.Null)
        }
      }
    }
    if let current = TraceRecorder {
      current.Duration(VulkanDiagnosticEventIds.Submit, VulkanDiagnosticCategories.Timing,
        TraceContext, start, Stopwatch.GetTimestamp(), result: int32(submitResult), source: "vkQueueSubmit2")
    }
    Interlocked.Exchange(ref phase, VulkanQueueMailboxPhase.SubmitComplete)
  }

  internal func RunPresent(dispatch VkDeviceDispatch, queue VkQueue, queueAccessGate object? = nil) {
    if Interlocked.CompareExchange(
      ref phase, VulkanQueueMailboxPhase.PresentRunning, VulkanQueueMailboxPhase.PresentQueued)
    != VulkanQueueMailboxPhase.PresentQueued{
      return
    }
    if let composition = PresentComposition {
      presentResult = composition.Present(PresentCompositionValue,
        PresentCompositionWidth, PresentCompositionHeight,
        PresentCompositionDamage, PresentCompositionPartial)
      Interlocked.Exchange(ref phase, VulkanQueueMailboxPhase.PresentComplete)
      return
    }
    var fenceInfo = VkSwapchainPresentFenceInfoEXT{}
    var presentFence VkFence
    var rectLayer = VkRectLayerKHR{}
    var presentRegion = VkPresentRegionKHR{}
    var presentRegions = VkPresentRegionsKHR{}
    var swapchain = PresentSwapchain
    var imageIndex = PresentImageIndex
    var waitSemaphore = PresentWaitSemaphore
    var presentInfo = VkPresentInfoKHR{}
    presentInfo.sType = VkConstants.VK_STRUCTURE_TYPE_PRESENT_INFO_KHR
    if PresentFenceEnabled {
      presentFence = PresentFence
      fenceInfo.sType = VkConstants.VK_STRUCTURE_TYPE_SWAPCHAIN_PRESENT_FENCE_INFO_EXT
      fenceInfo.swapchainCount = 1u
      fenceInfo.pFences = &presentFence
      presentInfo.pNext = *void(&fenceInfo)
    }
    if PresentIncrementalEnabled && PresentCompositionPartial
      && PresentCompositionWidth > 0u && PresentCompositionHeight > 0u {
      let maxW = int32(PresentCompositionWidth)
      let maxH = int32(PresentCompositionHeight)
      let x0 = Math.Clamp(PresentCompositionDamage.X, 0, maxW)
      let y0 = Math.Clamp(PresentCompositionDamage.Y, 0, maxH)
      let x1 = Math.Clamp(PresentCompositionDamage.X + PresentCompositionDamage.Width, x0, maxW)
      let y1 = Math.Clamp(PresentCompositionDamage.Y + PresentCompositionDamage.Height, y0, maxH)
      if x1 > x0 && y1 > y0 && (x0 > 0 || y0 > 0 || x1 < maxW || y1 < maxH) {
        rectLayer = VkRectLayerKHR{
          offset: VkOffset2D{ x: x0, y: y0 },
          extent: VkExtent2D{ width: uint32(x1 - x0), height: uint32(y1 - y0) },
          layer: 0u,
        }
        presentRegion = VkPresentRegionKHR{
          rectangleCount: 1u,
          pRectangles: *VkRectLayerKHR(Unsafe.AsPointer(in rectLayer)),
        }
        presentRegions = VkPresentRegionsKHR{
          sType: VkConstants.VK_STRUCTURE_TYPE_PRESENT_REGIONS_KHR,
          pNext: presentInfo.pNext,
          swapchainCount: 1u,
          pRegions: *VkPresentRegionKHR(Unsafe.AsPointer(in presentRegion)),
        }
        presentInfo.pNext = Unsafe.AsPointer(in presentRegions)
      }
    }
    presentInfo.waitSemaphoreCount = 1u
    presentInfo.pWaitSemaphores = &waitSemaphore
    presentInfo.swapchainCount = 1u
    presentInfo.pSwapchains = &swapchain
    presentInfo.pImageIndices = &imageIndex
    let queuePresent = dispatch.vkQueuePresentKHR
    let recorder = TraceRecorder
    let start = if recorder != nil { Stopwatch.GetTimestamp() } else { 0L }
    if let accessGate = queueAccessGate {
      lock (accessGate) { presentResult = queuePresent(queue, &presentInfo) }
    } else {
      presentResult = queuePresent(queue, &presentInfo)
    }
    if let current = TraceRecorder {
      current.Duration(VulkanDiagnosticEventIds.SwapchainPresent, VulkanDiagnosticCategories.Timing,
        TraceContext, start, Stopwatch.GetTimestamp(), result: int32(presentResult), source: "vkQueuePresentKHR")
    }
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

// Wakes a window host once its pending graphics submission serial completes on the GPU.
internal unsafe sealed class VulkanSubmissionWake {
  private let host VulkanSurfaceHost
  private var device VkDevice
  private var targetSerial uint64
  private var running int32

  internal init(nativeHost VulkanSurfaceHost) {
    host = nativeHost
  }

  internal func Arm(nativeDevice VkDevice, serial uint64) bool {
    device = nativeDevice
    while true {
      let current = Interlocked.Read(in targetSerial)
      if serial <= current { break }
      if Interlocked.CompareExchange(ref targetSerial, serial, current) == current { break }
    }
    return Interlocked.CompareExchange(ref running, 1, 0) == 0
  }

  internal func WaitUntilComplete(dispatch VkDeviceDispatch, timeline VkSemaphore, stepNs uint64, ref faulted int32) {
    let wait = dispatch.vkWaitSemaphores
    while true {
      var observed = Interlocked.Read(in targetSerial)
      while Interlocked.CompareExchange(ref faulted, 0, 0) == 0 {
        var semaphore = timeline
        var value = observed
        var info = VkSemaphoreWaitInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_WAIT_INFO,
          semaphoreCount: 1u,
          pSemaphores: &semaphore,
          pValues: &value,
        }
        let result = wait(device, &info, stepNs)
        if result == VkConstants.VK_ERROR_DEVICE_LOST {
          Interlocked.Exchange(ref faulted, 1)
          break
        }
        if result != VkConstants.VK_TIMEOUT { break }
        let updated = Interlocked.Read(in targetSerial)
        if updated > observed { observed = updated }
      }
      Interlocked.Exchange(ref running, 0)
      if Interlocked.CompareExchange(ref faulted, 0, 0) != 0 { return }
      let latest = Interlocked.Read(in targetSerial)
      if latest <= observed { return }
      if Interlocked.CompareExchange(ref running, 1, 0) != 0 { return }
    }
  }

  internal func NotifyHost() {
    Interlocked.Exchange(ref running, 0)
    host.Wake()
  }
}
