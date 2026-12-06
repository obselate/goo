package Goo

import System
import System.Threading

internal unsafe sealed class VulkanQueueWorker : IDisposable {
  private const MailboxCapacity int32 = 64
  private const DeviceLossPollSliceNs uint64 = 100000000uL
  private let graphicsQueue VkQueue
  private let presentQueue VkQueue
  private let queueAccessGate object?
  private let dispatch VkDeviceDispatch
  private let graphicsTimeline VkSemaphore
  private let gate object
  private let submitSignal AutoResetEvent
  private let presentSignal AutoResetEvent
  private let submitPending []VulkanQueueMailbox?
  private let presentPending []VulkanQueueMailbox?
  private let submitThread Thread
  private let presentThread Thread
  private let completionWaitCallback WaitCallback
  private let submissionWakeCallback WaitCallback
  private var submitHead int32
  private var submitTail int32
  private var submitCount int32
  private var presentHead int32
  private var presentTail int32
  private var presentCount int32
  private var stopping bool
  private var submitStopped bool
  private var presentStopped bool
  private var submissionsClosed bool
  private var presenting bool
  private var presentSequence int64
  private var faulted int32
  private var submitRunning int32
  private var presentRunning int32
  private var waitRunning int32
  private var notifying int32
  private var idleWaiters VulkanQueueMailbox?
  private var nextGraphicsSubmissionSerial uint64 = 1uL
  private var submittedGraphicsSerial uint64
  private var disposed bool

  shared {
    private var holdSubmit int32
    private var holdPresent int32
    private var deferEnqueue int32
    private var holdSubmitMailbox VulkanQueueMailbox?
    private var holdPresentMailbox VulkanQueueMailbox?
    private let holdGate object = Object()
    private let submitHoldReleased ManualResetEventSlim = ManualResetEventSlim(true)
    private let presentHoldReleased ManualResetEventSlim = ManualResetEventSlim(true)
    private let holdEntered ManualResetEventSlim = ManualResetEventSlim(false)
    private var enqueueDeferralCount int64

    internal func HoldNextSubmitForTest() {
      holdEntered.Reset()
      submitHoldReleased.Reset()
      Interlocked.Exchange(ref holdSubmit, 1)
    }

    internal func HoldNextPresentForTest() {
      holdEntered.Reset()
      presentHoldReleased.Reset()
      Interlocked.Exchange(ref holdPresent, 1)
    }

    internal func HoldSubmitForMailboxForTest(mailbox VulkanQueueMailbox) {
      lock holdGate {
        holdEntered.Reset()
        holdSubmitMailbox = mailbox
        submitHoldReleased.Reset()
      }
    }

    internal func HoldPresentForMailboxForTest(mailbox VulkanQueueMailbox) {
      lock holdGate {
        holdEntered.Reset()
        holdPresentMailbox = mailbox
        presentHoldReleased.Reset()
      }
    }

    internal func ReleaseHeldQueueCallForTest() {
      holdEntered.Reset()
      submitHoldReleased.Set()
      presentHoldReleased.Set()
    }

    private func ClearTestHoldsForShutdown() {
      lock holdGate {
        holdSubmitMailbox = nil
        holdPresentMailbox = nil
        Interlocked.Exchange(ref holdSubmit, 0)
        Interlocked.Exchange(ref holdPresent, 0)
      }
    }

    internal func WaitForHeldQueueCallForTest(timeoutMs int32) bool -> holdEntered.Wait(timeoutMs)

    internal func DeferNextEnqueueForTest() {
      Interlocked.Exchange(ref deferEnqueue, 1)
    }

    internal prop EnqueueDeferralCountForTest int64{
      get -> Interlocked.Read(in enqueueDeferralCount)
    }

    private func TakeHold(kind int32, mailbox VulkanQueueMailbox) bool {
      lock holdGate {
        return if kind == 0 {
          if let armed = holdSubmitMailbox {
            if Object.ReferenceEquals(armed, mailbox) {
              holdSubmitMailbox = nil
              true
            } else { false }
          } else {
            Interlocked.Exchange(ref holdSubmit, 0) != 0
          }
        } else {
          if let armed = holdPresentMailbox {
            if Object.ReferenceEquals(armed, mailbox) {
              holdPresentMailbox = nil
              true
            } else { false }
          } else {
            Interlocked.Exchange(ref holdPresent, 0) != 0
          }
        }
      }
    }
  }

  internal init(nativeQueue VkQueue, nativeDispatch VkDeviceDispatch,
    nativeGraphicsTimeline VkSemaphore, nativePresentQueue VkQueue = default(VkQueue)) {
      if nativeQueue == VkQueue.Null {
        throw ArgumentException("nativeQueue")
      }
      if nativeGraphicsTimeline == VkSemaphore.Null {
        throw ArgumentException("nativeGraphicsTimeline")
      }
      graphicsQueue = nativeQueue
      presentQueue = if nativePresentQueue == VkQueue.Null { nativeQueue } else { nativePresentQueue }
      queueAccessGate = if presentQueue == graphicsQueue { Object() } else { nil }
      dispatch = nativeDispatch
      graphicsTimeline = nativeGraphicsTimeline
      gate = Object()
      submitSignal = AutoResetEvent(false)
      presentSignal = AutoResetEvent(false)
      submitPending = [MailboxCapacity]VulkanQueueMailbox?
      presentPending = [MailboxCapacity]VulkanQueueMailbox?
      completionWaitCallback = (state object?) -> {
        if let current = state as VulkanQueueMailbox {
          RunCompletionWaitItem(current)
        }
      }
      submissionWakeCallback = (state object?) -> {
        if let current = state as VulkanSubmissionWake {
          RunSubmissionWake(current)
        }
      }
      submitThread = Thread(() -> { RunSubmitLoop() })
      submitThread.IsBackground = true
      submitThread.Start()
      presentThread = Thread(() -> { RunPresentLoop() })
      presentThread.IsBackground = true
      presentThread.Start()
    }

  internal func CreateMailbox(host VulkanSurfaceHost?) VulkanQueueMailbox -> VulkanQueueMailbox(host)

  internal func EnqueueSubmit(mailbox VulkanQueueMailbox, validate Action[uint64]) bool {
    if Object.ReferenceEquals(validate, nil) { throw ArgumentNullException("validate") }
    if Interlocked.Exchange(ref deferEnqueue, 0) != 0 {
      Interlocked.Increment(ref VulkanQueueWorker.enqueueDeferralCount)
      return false
    }
    lock gate {
      if stopping || submitCount >= MailboxCapacity {
        return false
      }
      if mailbox.Phase != VulkanQueueMailboxPhase.SubmitQueued {
        throw InvalidOperationException("Vulkan queue mailbox has no queued graphics submission")
      }
      try {
        if nextGraphicsSubmissionSerial == uint64.MaxValue {
          throw OverflowException("Vulkan graphics submission serial overflow")
        }
        let serial = nextGraphicsSubmissionSerial
        validate.Invoke(serial)
        mailbox.SubmitTimeline = graphicsTimeline
        mailbox.SubmitSerial = serial
        nextGraphicsSubmissionSerial++
      } catch (error Exception) {
        mailbox.CancelSubmit()
        rethrow
      }
      if let recorder = mailbox.TraceRecorder {
        recorder.Instant(VulkanDiagnosticEventIds.Submit, VulkanDiagnosticCategories.Timing,
          mailbox.TraceContext, source: "submit.enqueue")
      }
      submitPending[submitTail] = mailbox
      submitTail = (submitTail + 1) % MailboxCapacity
      submitCount = submitCount + 1
    }
    submitSignal.Set()
    return true
  }

  internal func EnqueuePresent(mailbox VulkanQueueMailbox) bool {
    if Interlocked.Exchange(ref deferEnqueue, 0) != 0 {
      Interlocked.Increment(ref VulkanQueueWorker.enqueueDeferralCount)
      return false
    }
    lock gate {
      if stopping || presentCount >= MailboxCapacity {
        return false
      }
      if mailbox.Phase != VulkanQueueMailboxPhase.PresentQueued {
        throw InvalidOperationException("Vulkan queue mailbox has no queued presentation")
      }
      if let recorder = mailbox.TraceRecorder {
        recorder.Instant(VulkanDiagnosticEventIds.SwapchainPresent, VulkanDiagnosticCategories.Timing,
          mailbox.TraceContext, source: "present.enqueue")
      }
      mailbox.PrepareNativePresent()
      presentPending[presentTail] = mailbox
      presentTail = (presentTail + 1) % MailboxCapacity
      presentCount++
    }
    presentSignal.Set()
    return true
  }

  internal func EnqueueCompletionWait(mailbox VulkanQueueMailbox, device VkDevice,
    serial uint64, fence VkFence) {
    lock gate {
      if stopping || submissionsClosed {
        throw InvalidOperationException("Vulkan queue cannot accept a completion wait")
      }
      mailbox.BeginCompletionWait(device, serial, fence)
      waitRunning = waitRunning + 1
    }
    ThreadPool.UnsafeQueueUserWorkItem(completionWaitCallback, mailbox)
  }

  // Wakes the host when serial completes on the graphics timeline, or returns false while stopping.
  internal func EnqueueSubmissionWake(wake VulkanSubmissionWake, device VkDevice, serial uint64) bool {
    lock gate {
      if stopping || submissionsClosed {
        return false
      }
      if !wake.Arm(device, serial) {
        return true
      }
      waitRunning = waitRunning + 1
    }
    ThreadPool.UnsafeQueueUserWorkItem(submissionWakeCallback, wake)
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
        if let current = mailbox {
          idleWaiters = current.IdleWaitNext
          current.IdleWaitNext = nil
          current.IdleWaitRegistered = false
        }
      }
      guard let current = mailbox else { return }
      try { current.NotifyCompletion() }
      catch (error Exception) { Interlocked.Exchange(ref faulted, 1) }
    }
  }

  internal prop LastEnqueuedGraphicsSubmissionSerial uint64{
    get {
      lock gate { return nextGraphicsSubmissionSerial - 1uL }
    }
  }

  internal prop LastSubmittedGraphicsSubmissionSerial uint64{
    get {
      lock gate { return submittedGraphicsSerial }
    }
  }

  private func HasOutstandingWorkLocked() bool ->
    submitCount != 0 || presentCount != 0 || submitRunning != 0 || presentRunning != 0 || waitRunning != 0

  private func DequeueSubmit() VulkanQueueMailbox? {
    lock gate {
      if submitCount == 0 || submissionsClosed {
        return nil
      }
      let mailbox = submitPending[submitHead]
      submitPending[submitHead] = nil
      submitHead = (submitHead + 1) % MailboxCapacity
      submitCount = submitCount - 1
      if mailbox != nil {
        submitRunning = submitRunning + 1
      }
      return mailbox
    }
  }

  private func DequeuePresent() VulkanQueueMailbox? {
    lock gate {
      if presentCount == 0 || submissionsClosed {
        return nil
      }
      let mailbox = presentPending[presentHead]
      presentPending[presentHead] = nil
      presentHead = (presentHead + 1) % MailboxCapacity
      presentCount = presentCount - 1
      if mailbox != nil {
        presentRunning = presentRunning + 1
      }
      return mailbox
    }
  }

  private func RunSubmitLoop() {
    while true {
      submitSignal.WaitOne()
      while true {
        let mailbox = DequeueSubmit()
        if mailbox == nil {
          break
        }
        let current = mailbox
        try {
          if Interlocked.CompareExchange(ref faulted, 0, 0) != 0 {
            current.FailSubmit(VkConstants.VK_ERROR_DEVICE_LOST)
          } else {
            try {
              if VulkanQueueWorker.TakeHold(0, current) {
                VulkanQueueWorker.holdEntered.Set()
                VulkanQueueWorker.submitHoldReleased.Wait()
              }
              let serial = current.SubmitSerial
              current.RunSubmit(dispatch, graphicsQueue, queueAccessGate)
              if current.SubmitResult != VkConstants.VK_SUCCESS {
                Interlocked.Exchange(ref faulted, 1)
              } else {
                lock gate { submittedGraphicsSerial = serial }
              }
            } catch (error Exception) {
              Interlocked.Exchange(ref faulted, 1)
              current.FailSubmit(VkConstants.VK_ERROR_DEVICE_LOST)
            }
          }
        } finally {
          Interlocked.Increment(ref notifying)
          lock gate {
            submitRunning = submitRunning - 1
            if stopping { Monitor.PulseAll(gate) }
          }
          try {
            current.NotifyCompletion()
          } catch (error Exception) {
            Interlocked.Exchange(ref faulted, 1)
          } finally {
            NotifyIdleWaiters()
            Interlocked.Decrement(ref notifying)
          }
        }
      }
      lock gate {
        if stopping && (submitCount == 0 || submissionsClosed) {
          submitStopped = true
          Monitor.PulseAll(gate)
          break
        }
      }
    }
  }

  private func RunPresentLoop() {
    while true {
      presentSignal.WaitOne()
      while true {
        let mailbox = DequeuePresent()
        if mailbox == nil {
          break
        }
        let current = mailbox
        try {
          if Interlocked.CompareExchange(ref faulted, 0, 0) != 0 {
            current.FailPresent(VkConstants.VK_ERROR_DEVICE_LOST)
          } else {
            lock gate {
              presenting = true
              presentSequence++
              if stopping { Monitor.PulseAll(gate) }
            }
            try {
              if VulkanQueueWorker.TakeHold(1, current) {
                VulkanQueueWorker.holdEntered.Set()
                VulkanQueueWorker.presentHoldReleased.Wait()
              }
              current.RunPresent(dispatch, presentQueue, queueAccessGate)
              if current.PresentResult == VkConstants.VK_ERROR_DEVICE_LOST {
                Interlocked.Exchange(ref faulted, 1)
              }
            } catch (error Exception) {
              Interlocked.Exchange(ref faulted, 1)
              current.FailPresent(VkConstants.VK_ERROR_DEVICE_LOST)
            } finally {
              lock gate {
                presenting = false
                if stopping { Monitor.PulseAll(gate) }
              }
            }
          }
        } finally {
          Interlocked.Increment(ref notifying)
          lock gate {
            presentRunning = presentRunning - 1
            if stopping { Monitor.PulseAll(gate) }
          }
          try {
            current.NotifyCompletion()
          } catch (error Exception) {
            Interlocked.Exchange(ref faulted, 1)
          } finally {
            NotifyIdleWaiters()
            Interlocked.Decrement(ref notifying)
          }
        }
      }
      lock gate {
        if stopping && (presentCount == 0 || submissionsClosed) {
          presentStopped = true
          Monitor.PulseAll(gate)
          break
        }
      }
    }
  }

  private func RunCompletionWaitItem(current VulkanQueueMailbox) {
    try {
      current.RunCompletionWait(dispatch, Interlocked.CompareExchange(ref faulted, 0, 0) != 0)
      if current.CompletionResult == VkConstants.VK_ERROR_DEVICE_LOST {
        Interlocked.Exchange(ref faulted, 1)
      }
    } finally {
      Interlocked.Increment(ref notifying)
      lock gate {
        waitRunning = waitRunning - 1
        if stopping { Monitor.PulseAll(gate) }
      }
      try {
        current.NotifyCompletion()
      } catch (error Exception) {
        Interlocked.Exchange(ref faulted, 1)
      } finally {
        NotifyIdleWaiters()
        Interlocked.Decrement(ref notifying)
      }
    }
  }

  // Waits in bounded slices so device-loss quiescing never blocks on a lost GPU.
  private func RunSubmissionWake(current VulkanSubmissionWake) {
    try {
      current.WaitUntilComplete(dispatch, graphicsTimeline, DeviceLossPollSliceNs, ref faulted)
    } catch (error Exception) {
      Interlocked.Exchange(ref faulted, 1)
    } finally {
      Interlocked.Increment(ref notifying)
      lock gate {
        waitRunning = waitRunning - 1
        if stopping { Monitor.PulseAll(gate) }
      }
      try {
        current.NotifyHost()
      } catch (error Exception) {
        Interlocked.Exchange(ref faulted, 1)
      } finally {
        NotifyIdleWaiters()
        Interlocked.Decrement(ref notifying)
      }
    }
  }

  internal prop HasOutstandingSubmitWork bool{
    get {
      lock gate { return submitCount != 0 || submitRunning != 0 }
    }
  }

  internal prop HasOutstandingWork bool{
    get {
      lock gate { return HasOutstandingWorkLocked() }
    }
  }

  internal func QuiesceAfterDeviceLoss() {
    Interlocked.Exchange(ref faulted, 1)
    VulkanQueueWorker.ReleaseHeldQueueCallForTest()
    VulkanQueueWorker.ClearTestHoldsForShutdown()
    submitSignal.Set()
    presentSignal.Set()
    while true {
      lock gate {
        if !HasOutstandingWorkLocked() && notifying == 0 {
          return
        }
      }
      Thread.Yield()
    }
  }

  internal func MarkFaulted() {
    Interlocked.Exchange(ref faulted, 1)
  }

  public func Dispose() {
    Stop(Timeout.Infinite)
  }

  internal func Stop(presentTimeoutMs int32) bool {
    lock gate {
      if disposed {
        return true
      }
      if presentTimeoutMs == Timeout.Infinite {
        VulkanQueueWorker.ReleaseHeldQueueCallForTest()
        VulkanQueueWorker.ClearTestHoldsForShutdown()
      }
      if !stopping {
        stopping = true
      }
      submitSignal.Set()
      presentSignal.Set()
      while !submitStopped || !presentStopped || waitRunning != 0 {
        if presentTimeoutMs == Timeout.Infinite {
          Monitor.Wait(gate)
          continue
        }
        let present = presentSequence
        let waitMs = if presenting { presentTimeoutMs } else { Timeout.Infinite }
        if !Monitor.Wait(gate, waitMs) && presenting && presentSequence == present {
          submissionsClosed = true
          return false
        }
      }
    }
    submitThread.Join()
    presentThread.Join()
    lock gate {
      if !disposed {
        submitSignal.Dispose()
        presentSignal.Dispose()
        disposed = true
      }
    }
    return true
  }
}
