package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Threading

internal partial class VulkanWindowTarget {
  internal prop EmbeddedSubmitCompletionServiceReadyForTest bool{
    get -> queueStage == QueueStageSubmit
      && queueMailbox?.Phase == VulkanQueueMailboxPhase.SubmitComplete
      && runtime?.Runtime.QueueWorker.HasOutstandingSubmitWork != true
  }
  internal prop EmbeddedSubmittedFrameCompleteForTest bool{
    get -> EmbeddedSubmitCompletionServiceReadyForTest
      && runtime?.Runtime.PollGraphicsSubmission(pendingGlobalSubmissionSerial) == VkConstants.VK_SUCCESS
  }
  internal prop EmbeddedPresentCompletionReadyForTest bool{
    get -> queueMailbox?.Phase == VulkanQueueMailboxPhase.PresentComplete
  }
}

internal class EmbeddedSmokeCell : Cell, IDisposable {
  internal var Builds int32
  internal var Disposals int32
  internal var Red bool

  internal func StartAnimation(initial float64) Anim[float64] -> Animate(initial)

  protected override func Build() Blob {
    Builds++
    return Container{
      Width: Length.Percent(100), Height: Length.Percent(100),
      BackgroundColor: Red ? Color.Rgb(180, 20, 30) : Color.Rgb(10, 40, 90),
    }
  }
  public func Dispose() { Disposals++ }
}

internal open class EmbeddedSmokeHost : EmbeddedWindowHost {
  private var native SdlHost?
  internal var Creates int32
  internal var Destroys int32
  internal var WakeNotificationForTest ManualResetEventSlim?
  private var frameRequests int32

  internal prop FrameRequests int32{
    get -> Interlocked.CompareExchange(ref frameRequests, 0, 0)
  }
  private var serviceableSubmissionWakes int32

  internal prop ServiceableSubmissionWakes int32{
    get -> Interlocked.CompareExchange(ref serviceableSubmissionWakes, 0, 0)
  }

  internal func CreateNative() {
    native = SdlHost("Goo embedded lifecycle", 64, 64, 0, 0, false,
      WindowState.Normal, true, false, false, true,
      (x int32, y int32) -> WindowHitResult.Normal)
    native!!.RequestActivation()
  }
  internal func DestroyNative() {
    native?.Dispose()
    native = nil
  }
  protected override func RequestFrame() {
    Interlocked.Increment(ref frameRequests)
    WakeNotificationForTest?.Set()
    if Window?.CaptureTargetForTest()?.EmbeddedSubmitCompletionServiceReadyForTest == true {
      Interlocked.Increment(ref serviceableSubmissionWakes)
    }
  }
  protected override func LoadVulkanLibrary() bool -> native!!.LoadVulkanLibrary()
  protected override func GetVulkanGetInstanceProcAddr() nint -> native!!.GetVulkanGetInstanceProcAddr()
  protected override func UnloadVulkanLibrary() { native!!.UnloadVulkanLibrary() }
  protected override func GetVulkanInstanceExtensions() []string -> native!!.GetVulkanInstanceExtensions()
  protected override func GetNativeHandle() nint -> native!!.WindowHandle
  protected override func CreateVulkanSurface(instance nint) int64? {
    var surface uint64 = 0uL
    let result = native!!.CreateVulkanSurface(instance, out surface)
    if result {
      Creates++
      return unchecked(int64(surface))
    }
    return nil
  }
  protected override func DestroyVulkanSurface(instance nint, surface int64) {
    native!!.DestroyVulkanSurface(instance, unchecked(uint64(surface)))
    Destroys++
  }
  protected override func PreferRequestedFramebufferExtent() bool -> true
}

internal class EmbeddedHostSmoke {
  shared {
    private func Require(value bool, message string) {
      if !value { throw InvalidOperationException(message) }
    }

    private func Settle(host EmbeddedSmokeHost) {
      let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
      while Stopwatch.GetTimestamp() < deadline {
        host.RenderFrame(TimeSpan.FromSeconds(0.016))
        if host.NextFrameDelay == nil { return }
        Thread.Sleep(1)
      }
      throw InvalidOperationException("Embedded viewport did not become idle")
    }

    private func VerifyIdleRestart(window Window, host EmbeddedSmokeHost, root EmbeddedSmokeCell) {
      let animation = root.StartAnimation(0.0)
      for target in []float64{1.0, 2.0} {
        let previous = animation.Value
        if target == 1.0 {
          animation.To(target, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
        } else {
          Application.Post(() -> animation.To(target, Motion.Tween(TimeSpan.FromMilliseconds(1000.0))))
        }
        host.RenderFrame(TimeSpan.FromSeconds(5.0))
        Require(animation.Value == previous,
          "Idle restart applied elapsed idle time to a retained animation")
        host.RenderFrame(TimeSpan.FromSeconds(1.0 / 120.0))
        Require(animation.Value > previous && animation.Value < target,
          "Idle restart did not advance on the next display interval")
        Settle(host)
      }
      Console.WriteLine("embedded-idle-restart: retained_animation=verified posted_animation=verified first_step=0 next_step=1/120")
    }

    private func Capture(window Window, host EmbeddedSmokeHost, red bool) {
      let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
      var requested bool
      while Stopwatch.GetTimestamp() < deadline {
        host.RenderFrame(TimeSpan.FromSeconds(0.016))
        if !requested {
          requested = window.RequestDiagnosticsCapture() == WindowReadbackRequestStatus.Accepted
        }
        if requested {
          if let image = window.PollDiagnosticsCapture() {
            let expectedRed = red ? uint8(180) : uint8(10)
            Require(image.Width == 64u && image.Height == 64u,
              "Embedded capture lost framebuffer dimensions")
            let pixel = int32(image.RowBytes) * 32 + 32 * 4
            Require(Math.Abs(int32(image.Pixels[pixel]) - int32(expectedRed)) <= 2
                && image.Pixels[pixel + 3] == uint8(255),
              "Embedded capture did not preserve retained content")
            return
          }
        }
        Thread.Sleep(1)
      }
      throw InvalidOperationException("Embedded capture did not complete")
    }

    private func VerifyPendingInvalidation(window Window, host EmbeddedSmokeHost,
      root EmbeddedSmokeCell) {
        let baselineBuilds = root.Builds
        WindowReadbackTestFixture.RuntimeHoldNextQueuePresent(window)
        try {
          Application.Post(() -> {
            root.Red = true
            root.RequestRebuild()
          })
          let heldDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
          var held bool
          while Stopwatch.GetTimestamp() < heldDeadline {
            host.RenderFrame(TimeSpan.FromSeconds(0.016))
            if WindowReadbackTestFixture.RuntimeWaitForHeldQueueCall(window, 10) {
              held = true
              break
            }
          }
          Require(held, "Embedded frame did not reach held presentation")
          Application.Post(() -> {
            root.Red = false
            root.RequestRebuild()
          })
          host.RenderFrame(TimeSpan.FromSeconds(0.016))
          Require(root.Builds == baselineBuilds + 2 && window.RenderPending(),
            "Embedded dispatch did not retain a newer frame while presentation was pending")
          let previousFrame = window.DiagnosticFrameIdForTest()
          WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
          let completedDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
          while window.CaptureTargetForTest()?.EmbeddedPresentCompletionReadyForTest != true
            && Stopwatch.GetTimestamp() < completedDeadline{
              Thread.Sleep(1)
            }
          Require(window.CaptureTargetForTest()?.EmbeddedPresentCompletionReadyForTest == true,
            "Embedded presentation did not complete")
          host.RenderFrame(TimeSpan.FromSeconds(0.016))
          Require(window.DiagnosticFrameIdForTest() > previousFrame,
            "Completion of an older frame discarded a newer embedded invalidation")
          Settle(host)
          Capture(window, host, false)
          Settle(host)
        } finally {
          WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
        }
      }

    private func VerifyPendingSubmissionService(window Window, host EmbeddedSmokeHost,
      root EmbeddedSmokeCell) {
        Settle(host)
        let baselineBuilds = root.Builds
        let baselineServiceableWakes = host.ServiceableSubmissionWakes
        WindowReadbackTestFixture.RuntimeHoldNextQueueSubmit(window)
        try {
          WindowReadbackTestFixture.ForceRenderNonblocking(window, 0.0)
          Require(WindowReadbackTestFixture.RuntimeWaitForHeldQueueCall(window, 2000),
            "Embedded frame did not reach held submission")
          WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
          let submitDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
          while host.ServiceableSubmissionWakes == baselineServiceableWakes
            && Stopwatch.GetTimestamp() < submitDeadline{
              Thread.Sleep(1)
            }
          Require(host.ServiceableSubmissionWakes > baselineServiceableWakes,
            "Queue worker woke the embedded host before clearing outstanding work")
          while window.CaptureTargetForTest()?.EmbeddedSubmitCompletionServiceReadyForTest
          != true && Stopwatch.GetTimestamp() < submitDeadline{
            Thread.Sleep(1)
          }
          Require(window.CaptureTargetForTest()?.EmbeddedSubmitCompletionServiceReadyForTest
            == true,
            "Embedded submission did not become serviceable")
          WindowReadbackTestFixture.RuntimeHoldNextQueuePresent(window)
          let frameBeforeService = window.DiagnosticFrameIdForTest()
          Require(host.ServicePendingSubmission(),
            "Embedded host did not consume completed submission")
          Require(window.DiagnosticFrameIdForTest() == frameBeforeService
              && root.Builds == baselineBuilds,
            "Submission service performed a frame pump")
          Require(WindowReadbackTestFixture.RuntimeWaitForHeldQueueCall(window, 2000),
            "Submission service did not enqueue presentation")
          root.Red = !root.Red
          root.RequestRebuild()
          WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
          let presentDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
          while window.CaptureTargetForTest()?.EmbeddedPresentCompletionReadyForTest
          != true && Stopwatch.GetTimestamp() < presentDeadline{
            Thread.Sleep(1)
          }
          Require(window.CaptureTargetForTest()?.EmbeddedPresentCompletionReadyForTest == true,
            "Embedded presentation did not complete")
          Require(!host.ServicePendingSubmission()
              && window.CaptureTargetForTest()?.EmbeddedPresentCompletionReadyForTest == true,
            "Submission service consumed presentation completion")
          let frameBeforePump = window.DiagnosticFrameIdForTest()
          host.RenderFrame(TimeSpan.FromSeconds(0.016))
          Require(window.CaptureTargetForTest()?.EmbeddedPresentCompletionReadyForTest != true,
            "Normal embedded pump did not consume presentation completion")
          Require(root.Builds == baselineBuilds + 1
              && window.DiagnosticFrameIdForTest() > frameBeforePump,
            "Normal embedded pump did not render pending invalidation")
          Settle(host)
        } finally {
          WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
        }
      }

    private func VerifySharedQueueDetach() {
      let host = EmbeddedSmokeHost()
      let otherHost = EmbeddedSmokeHost()
      let window = Window{Root: EmbeddedSmokeCell()}
      let otherWindow = Window{Root: EmbeddedSmokeCell()}
      try {
        for nativeHost in []EmbeddedSmokeHost{host, otherHost} {
          nativeHost.Resize(64, 64, 64, 64)
          nativeHost.CreateNative()
        }
        window.Attach(host)
        host.AttachPresentation()
        Settle(host)
        otherWindow.Attach(otherHost)
        otherHost.AttachPresentation()
        Settle(otherHost)
        WindowReadbackTestFixture.RuntimeHoldNextQueueSubmit(otherWindow)
        WindowReadbackTestFixture.ForceRenderNonblocking(otherWindow, 0.0)
        Require(WindowReadbackTestFixture.RuntimeWaitForHeldQueueCall(otherWindow, 2000),
          "Shared queue did not reach held submission")
        using let wake = ManualResetEventSlim(false)
        host.WakeNotificationForTest = wake
        let requests = host.FrameRequests
        Require(window.CaptureTargetForTest()?.PrepareClose() == false,
          "Embedded close accepted another window's held queue work")
        Require(host.FrameRequests == requests && !wake.IsSet,
          "Embedded close woke itself while shared queue work was pending")
        WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
        Require(wake.Wait(2000), "Shared queue completion did not wake the detaching host")
        Require(host.FrameRequests == requests + 1,
          "Shared queue completion did not wake the detaching host exactly once")
        host.WakeNotificationForTest = nil
        let started = Stopwatch.GetTimestamp()
        host.DetachPresentation()
        let elapsed = Stopwatch.GetElapsedTime(started).TotalMilliseconds
        Require(elapsed < 2000.0 && host.Destroys == 1
            && !host.IsPresentationAttached && otherHost.IsPresentationAttached,
          "Embedded detach did not complete after the shared queue wake")
        Console.WriteLine("embedded-shared-queue-detach: pending_close_calls=1 self_wakes=0 completion_wakes=1 detach_ms="
          + elapsed.ToString("F3", System.Globalization.CultureInfo.InvariantCulture))
        Settle(otherHost)
      } finally {
        host.WakeNotificationForTest = nil
        WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
        host.Dispose()
        otherHost.Dispose()
        host.DestroyNative()
        otherHost.DestroyNative()
      }
    }

    private func VerifyDetachWithSubmittedFrame() {
      let host = EmbeddedSmokeHost()
      let root = EmbeddedSmokeCell()
      let window = Window{Root: root}
      try {
        host.Resize(64, 64, 64, 64)
        host.CreateNative()
        window.Attach(host)
        host.AttachPresentation()
        // Present every swapchain image, so the frame below reuses an image with an earlier present.
        var presented = 0
        while presented < 8 {
          root.Red = !root.Red
          root.RequestRebuild()
          Settle(host)
          presented++
        }
        WindowReadbackTestFixture.RuntimeHoldNextQueueSubmit(window)
        Application.Post(() -> {
          root.Red = !root.Red
          root.RequestRebuild()
        })
        let heldDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
        var held bool
        while !held && Stopwatch.GetTimestamp() < heldDeadline {
          host.RenderFrame(TimeSpan.FromSeconds(0.016))
          held = WindowReadbackTestFixture.RuntimeWaitForHeldQueueCall(window, 10)
        }
        Require(held, "Embedded frame did not reach held submission")
        WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
        // Detach must see a submission that the GPU completed and that was not presented.
        let completeDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
        while window.CaptureTargetForTest()?.EmbeddedSubmittedFrameCompleteForTest != true
          && Stopwatch.GetTimestamp() < completeDeadline {
          Thread.Sleep(1)
        }
        Require(window.CaptureTargetForTest()?.EmbeddedSubmittedFrameCompleteForTest == true,
          "Embedded submission did not complete on the GPU")
        host.DetachPresentation()
        Require(host.Destroys == 1 && !host.IsPresentationAttached,
          "Embedded detach with a submitted frame did not release Vulkan presentation")
      } finally {
        WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
        host.Dispose()
        host.DestroyNative()
      }
    }

    private func VerifyTerminalFailure() {
      let savedPreference = Application.Renderer
      let host = EmbeddedSmokeHost()
      let root = EmbeddedSmokeCell()
      let window = Window{Root: root}
      var events int32
      let notify Action[GraphicsUnavailableEventArgs] = args -> {
        events++
        Require(args.AffectedWindows.Count == 1 && args.AffectedWindows[0] == window
          && !args.AffectedWindowsUseSoftwareRenderer, "Embedded terminal failure reported the wrong window")
      }
      Application.GraphicsUnavailable += notify
      try {
        host.Resize(64, 64, 64, 64)
        host.CreateNative()
        window.Attach(host)
        host.AttachPresentation()
        Settle(host)
        VulkanWindowTarget.RecoveryStartupForTest = _ -> { throw InvalidOperationException("injected embedded recovery failure") }
        VulkanSharedRuntime.FailNextGraphicsSubmissionForTest()
        root.Red = true
        root.RequestRebuild()
        let deadline = Environment.TickCount64 + 5000L
        var propagated bool
        try {
          while Environment.TickCount64 < deadline {
            host.RenderFrame(TimeSpan.FromSeconds(0.016))
            Thread.Sleep(1)
          }
        } catch (error InvalidOperationException) when (error.Message.Contains("injected embedded recovery failure", StringComparison.Ordinal)) {
          propagated = true
        }
        Require(propagated && events == 1, "Embedded terminal failure did not notify and throw from RenderFrame")
        Console.WriteLine("embedded-terminal-failure: events=$events propagated=$propagated")
      } finally {
        Application.GraphicsUnavailable -= notify
        VulkanWindowTarget.RecoveryStartupForTest = nil
        host.Dispose()
        host.DestroyNative()
        VulkanDeviceRecoveryCoordinator.ResetForTest()
        RendererSelection.ResetForTest()
        Application.Renderer = savedPreference
      }
    }

    internal func Run() {
      VerifySharedQueueDetach()
      VerifyDetachWithSubmittedFrame()
      let host = EmbeddedSmokeHost()
      let root = EmbeddedSmokeCell()
      let window = Window{ Root: root }
      try {
        host.Resize(32, 32, 64, 64)
        window.Attach(host)
        host.RenderFrame(TimeSpan.Zero)
        let mounted = window.Tree
        Require(mounted != nil && root.Builds == 1, "Embedded Cell did not mount")
        Require(host.NextFrameDelay == nil,
          "Detached viewport did not remain idle")
        let initialMetrics = window.CurrentWindowMetrics()
        Require(initialMetrics.NativeWidth == 32 && initialMetrics.FramebufferWidth == 64
            && initialMetrics.DisplayScaleX == 2.0,
          "Embedded density did not use separate logical and framebuffer dimensions")
        host.CreateNative()
        host.AttachPresentation()
        Settle(host)
        Capture(window, host, false)
        Settle(host)
        VerifyIdleRestart(window, host, root)
        VerifyPendingInvalidation(window, host, root)
        host.SetFocused(true)
        host.Suspend()
        host.RenderFrame(TimeSpan.FromSeconds(10.0))
        Require(!window.IsFocused && host.NextFrameDelay == nil,
          "Suspended viewport retained focus or frame demand")
        host.DetachPresentation()
        Require(host.Destroys == 1 && !host.IsPresentationAttached,
          "Surface detach did not release Vulkan presentation")
        host.DestroyNative()
        Require(window.Tree == mounted && root.Disposals == 0,
          "Surface detach disposed or replaced the mounted Cell")
        let buildsBeforeSuspend = root.Builds
        Application.Post(() -> {
          root.Red = true
          root.RequestRebuild()
        })
        host.RenderFrame(TimeSpan.Zero)
        Require(root.Builds == buildsBeforeSuspend + 1 && window.Tree == mounted,
          "Suspended dispatch did not update the retained Cell")
        host.Resize(64, 64, 64, 64)
        host.CreateNative()
        host.AttachPresentation()
        host.Resume()
        Settle(host)
        Capture(window, host, true)
        Require(root.Builds == buildsBeforeSuspend + 1 && root.Disposals == 0 && host.Creates == 2,
          "Presentation recreation remounted application state")
        VerifyPendingSubmissionService(window, host, root)
        host.DetachPresentation()
        Require(host.Destroys == 2, "Replacement Vulkan surface was not released")
        host.DestroyNative()
        host.Dispose()
        Require(root.Disposals == 1 && !window.IsOpen,
          "Final host disposal did not dispose the retained Cell exactly once")
        Console.WriteLine("embedded-host: density=verified idle=verified pending_invalidation=verified pending_submission_service=verified suspend=verified surfaces=2 retained_state=verified pixels=verified")
      } finally {
        host.Dispose()
        host.DestroyNative()
      }
      VerifyTerminalFailure()
    }
  }
}
