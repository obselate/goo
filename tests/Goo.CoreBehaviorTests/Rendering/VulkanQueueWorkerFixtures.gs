package Goo

import System
import System.Diagnostics
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Threading
import System.Threading.Tasks
import Xunit

internal class ThrowingQueueWakeHost : VulkanSurfaceHost {
    private var throwNext int32 = 1
    private var throws int32
    private var wakes int32

    internal init(throwFirst bool = true) {
        throwNext = throwFirst ? 1 : 0
    }

    internal prop Throws int32 {
        get -> Interlocked.CompareExchange(ref throws, 0, 0)
    }
    internal prop Wakes int32 {
        get -> Interlocked.CompareExchange(ref wakes, 0, 0)
    }

    public prop LogicalWidth int32 {
        get -> 1
    }
    public prop LogicalHeight int32 {
        get -> 1
    }
    public prop FramebufferWidth int32 {
        get -> 1
    }
    public prop FramebufferHeight int32 {
        get -> 1
    }
    public prop Transparent bool {
        get -> false
    }
    public prop VSync bool {
        get -> true
    }
    public prop WindowHandle nint {
        get -> nint(0)
    }
    public prop WindowsPresentationHandle nint {
        get -> nint(0)
    }
    public prop PreferRequestedFramebufferExtent bool {
        get -> false
    }
    public prop AllowInheritedCompositeAlpha bool {
        get -> false
    }
    public prop HasPresentationSurface bool {
        get -> true
    }
    public prop IsLayerWindow bool {
        get -> false
    }
    public prop IsPopup bool {
        get -> false
    }
    public prop PreferMinimumSwapchainImageCount bool {
        get -> false
    }
    public prop UsesStillImage bool {
        get -> false
    }
    public prop IsPresentationUnavailable bool {
        get -> false
    }

    public func Wake() {
        if Interlocked.Exchange(ref throwNext, 0) != 0 {
            Interlocked.Increment(ref throws)
            throw InvalidOperationException("queue wake failure probe")
        }
        Interlocked.Increment(ref wakes)
    }

    public func RefreshDisplayPacing(reset bool) { }

    public func DeferFirstShow() bool -> false

    public func IsPresentationFrameReady() bool -> true

    public func PresentationGeometryVersion() uint64 -> 0uL

    public func PresentationGeometryMatches(version uint64, extent VkExtent2D) bool -> true

    public func PrepareFirstPresent() bool -> true

    public func PreparePresentLock() { }

    public func CancelPresentLock() { }

    public func PrepareNativePresent() { }

    public func FinishNativePresent(committed bool) { }

    public func LoadVulkanLibrary() bool -> false

    public func RetainVulkanLibrary() Action -> () -> { }

    public func GetVulkanGetInstanceProcAddr() nint -> nint(0)

    public func UnloadVulkanLibrary() { }

    public func GetVulkanInstanceExtensions()[]string -> []string{}

    public func CreateVulkanSurface(instance nint, out surface uint64) bool {
        surface = 0uL
        return false
    }

    public func DestroyVulkanSurface(instance nint, surface uint64) { }
}

public unsafe class VulkanQueueWorkerFixtures {
    shared {
        private let submitReleased ManualResetEventSlim = ManualResetEventSlim(true)
        private var mockTimelineValue uint64
        private let waitEntered ManualResetEventSlim = ManualResetEventSlim(false)

        @UnmanagedCallersOnly(CallConvs = []Type{typeof(CallConvCdecl)})
        private func Submit(queue VkQueue, count uint32, info *VkSubmitInfo2, fence VkFence) int32 {
            submitReleased.Wait()
            return VkConstants.VK_SUCCESS
        }

        @UnmanagedCallersOnly(CallConvs = []Type{typeof(CallConvCdecl)})
        private func Present(queue VkQueue, info *VkPresentInfoKHR) int32 -> VkConstants.VK_SUCCESS

        @UnmanagedCallersOnly(CallConvs = []Type{typeof(CallConvCdecl)})
        private func WaitSemaphores(device VkDevice, info *VkSemaphoreWaitInfo, timeout uint64) int32 {
            let target = info[0].pValues[0]
            waitEntered.Set()
            if Interlocked.Read(in mockTimelineValue) >= target {
                return VkConstants.VK_SUCCESS
            }
            Thread.Sleep(5)
            return Interlocked.Read(in mockTimelineValue) >= target ? VkConstants.VK_SUCCESS : VkConstants.VK_TIMEOUT
        }
    }

    @Fact
    public func StopTimesOutOnlyDuringPresent() -> UiTestThread.Check(check_StopTimesOutOnlyDuringPresent)

    private func check_StopTimesOutOnlyDuringPresent() bool {
        let boundMs = 100
        let dispatch = VkDeviceDispatch{
            vkQueueSubmit2: cast[unmanaged[Cdecl](VkQueue, uint32, *VkSubmitInfo2, VkFence) -> int32](nint(&Submit)),
            vkQueuePresentKHR: cast[unmanaged[Cdecl](VkQueue, *VkPresentInfoKHR) -> int32](nint(&Present)),
        }
        using let submitWorker = VulkanQueueWorker(VkQueue(nint(1)), dispatch, VkSemaphore(1uL))
        let submit = VulkanQueueMailbox(nil)
        submit.PrepareSubmit(VkCommandBuffer.Null, VkSemaphore.Null, VkSemaphore.Null)
        VulkanQueueWorker.HoldSubmitForMailboxForTest(submit)
        submitReleased.Reset()
        var stopped = false
        let stopSubmit = Thread(
            () -> {
                stopped = submitWorker.Stop(boundMs)
            }
        )
        stopSubmit.IsBackground = true
        try {
            if !submit.BeginSubmit() || !submitWorker.EnqueueSubmit(submit, (serial uint64) -> { })
            || !VulkanQueueWorker.WaitForHeldQueueCallForTest(5000) {
                return false
            }
            stopSubmit.Start()
            if !SpinWait.SpinUntil(
                () -> !stopSubmit.IsAlive
                || (int32(stopSubmit.ThreadState) & int32(System.Threading.ThreadState.WaitSleepJoin)) != 0,
                5000
            ) {
                return false
            }
            if stopSubmit.Join(boundMs * 3) {
                throw InvalidOperationException("Stop returned before the held submit was released")
            }
        } finally {
            submitReleased.Set()
            VulkanQueueWorker.ReleaseHeldQueueCallForTest()
        }
        if !stopSubmit.Join(5000) || !stopped || submitWorker.HasOutstandingWork
        || submit.Phase != VulkanQueueMailboxPhase.SubmitComplete || submit.SubmitResult != VkConstants.VK_SUCCESS {
            return false
        }

        using let presentWorker = VulkanQueueWorker(VkQueue(nint(1)), dispatch, VkSemaphore(1uL))
        let present = VulkanQueueMailbox(nil)
        present.FailSubmit(VkConstants.VK_SUCCESS)
        present.PreparePresent(VkSwapchainKHR.Null, 0u, VkSemaphore.Null, VkFence.Null, false)
        VulkanQueueWorker.HoldPresentForMailboxForTest(present)
        let behind = VulkanQueueMailbox(nil)
        behind.PrepareSubmit(VkCommandBuffer.Null, VkSemaphore.Null, VkSemaphore.Null)
        try {
            if !present.BeginPresent() || !presentWorker.EnqueuePresent(present)
            || !VulkanQueueWorker.WaitForHeldQueueCallForTest(5000) {
                return false
            }
            if !behind.BeginSubmit() || !presentWorker.EnqueueSubmit(behind, (serial uint64) -> { }) {
                return false
            }
            let stopPresent = Task.Run[bool](
                () -> {
                    let elapsed = Stopwatch.StartNew()
                    return !presentWorker.Stop(boundMs) && elapsed.ElapsedMilliseconds >= boundMs - 10
                }
            )
            if !stopPresent.Wait(5000) || !stopPresent.Result || !presentWorker.HasOutstandingWork {
                return false
            }
            VulkanQueueWorker.ReleaseHeldQueueCallForTest()
            return presentWorker.Stop(Timeout.Infinite) && behind.Phase == VulkanQueueMailboxPhase.SubmitComplete
        } finally {
            VulkanQueueWorker.ReleaseHeldQueueCallForTest()
        }
    }

    @Fact
    public func WakeFailureDrainsFollowingMailboxAndQuiesces() -> UiTestThread.Check(
        check_WakeFailureDrainsFollowingMailboxAndQuiesces
    )

    private func check_WakeFailureDrainsFollowingMailboxAndQuiesces() bool {
        let host = ThrowingQueueWakeHost()
        using let worker = VulkanQueueWorker(VkQueue(nint(1)), VkDeviceDispatch{}, VkSemaphore(1uL))
        worker.MarkFaulted()
        let first = worker.CreateMailbox(host)
        let second = worker.CreateMailbox(host)
        first.PrepareSubmit(VkCommandBuffer.Null, VkSemaphore.Null, VkSemaphore.Null)
        second.PrepareSubmit(VkCommandBuffer.Null, VkSemaphore.Null, VkSemaphore.Null)
        if !first.BeginSubmit() || !second.BeginSubmit() {
            return false
        }
        if !worker.EnqueueSubmit(
            first,
            (serial uint64) -> {
                if serial == 0uL {
                    throw InvalidOperationException("serial")
                }
            }
        ) ||
            !worker.EnqueueSubmit(
            second,
            (serial uint64) -> {
                if serial == 0uL {
                    throw InvalidOperationException("serial")
                }
            }
        ) {
            return false
        }
        let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
        while (
            first.Phase != VulkanQueueMailboxPhase.SubmitComplete
            || second.Phase != VulkanQueueMailboxPhase.SubmitComplete
            || worker.HasOutstandingWork
        ) &&
            Stopwatch.GetTimestamp() < deadline {
            Thread.Sleep(1)
        }
        if first.Phase != VulkanQueueMailboxPhase.SubmitComplete
        || second.Phase != VulkanQueueMailboxPhase.SubmitComplete
        || first.SubmitResult != VkConstants.VK_ERROR_DEVICE_LOST
        || second.SubmitResult != VkConstants.VK_ERROR_DEVICE_LOST
        || worker.HasOutstandingWork {
            return false
        }
        worker.QuiesceAfterDeviceLoss()
        return host.Throws == 1 && host.Wakes == 1
    }

    @Fact
    public func SubmissionWakeCoalescesSerialsAndQuiescesOnFault() -> UiTestThread.Check(
        check_SubmissionWakeCoalescesSerialsAndQuiescesOnFault
    )

    private func check_SubmissionWakeCoalescesSerialsAndQuiescesOnFault() bool {
        Interlocked.Exchange(ref mockTimelineValue, 0uL)
        waitEntered.Reset()
        let dispatch = VkDeviceDispatch{
            vkWaitSemaphores: cast[unmanaged[Cdecl](VkDevice, *VkSemaphoreWaitInfo, uint64) -> int32](
                nint(&WaitSemaphores)
            ),
        }
        let host = ThrowingQueueWakeHost(false)
        let wake = VulkanSubmissionWake(host)
        using let worker = VulkanQueueWorker(VkQueue(nint(1)), dispatch, VkSemaphore(1uL))
        if !worker.EnqueueSubmissionWake(wake, VkDevice(nint(1)), 1uL) {
            return false
        }
        if !waitEntered.Wait(5000) {
            return false
        }
        if !worker.EnqueueSubmissionWake(wake, VkDevice(nint(1)), 2uL) {
            return false
        }
        Interlocked.Exchange(ref mockTimelineValue, 1uL)
        Thread.Sleep(30)
        if host.Wakes != 0 {
            return false
        }
        Interlocked.Exchange(ref mockTimelineValue, 2uL)
        if !SpinWait.SpinUntil(() -> host.Wakes == 1 && !worker.HasOutstandingWork, 5000) {
            return false
        }

        waitEntered.Reset()
        if !worker.EnqueueSubmissionWake(wake, VkDevice(nint(1)), 3uL) {
            return false
        }
        if !waitEntered.Wait(5000) {
            return false
        }
        worker.QuiesceAfterDeviceLoss()
        return !worker.HasOutstandingWork && host.Wakes == 2
    }
}
