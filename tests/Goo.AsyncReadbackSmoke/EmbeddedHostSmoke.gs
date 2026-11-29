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

  public override func Build() Blob {
    Builds++
    return Container{
      Width: Percent(100), Height: Percent(100),
      BackgroundColor: Red ? Color.Rgb(180, 20, 30) : Color.Rgb(10, 40, 90),
    }
  }
  public func Dispose() { Disposals++ }
}

internal class EmbeddedPreferenceCell : Cell {
  internal let TextHandle ElementHandle = ElementHandle()
  public override func Build() Blob -> Container{
    AlignItems: AlignItems.FlexStart,
    Text{Handle: TextHandle, Content: "Scaled text", FontSize: 16},
  }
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
  protected override func CreateVulkanSurface(instance nint, out surface uint64) bool {
    let result = native!!.CreateVulkanSurface(instance, out surface)
    if result { Creates++ }
    return result
  }
  protected override func DestroyVulkanSurface(instance nint, surface uint64) {
    native!!.DestroyVulkanSurface(instance, surface)
    Destroys++
  }
}

internal class EmbeddedLayoutTransitionCell : Cell {
  internal let Target ElementHandle = ElementHandle()
  internal let Control ElementHandle = ElementHandle()
  internal var Factories int32

  public override func Build() Blob -> Container{
    Width: Percent(100), Height: Percent(100), AlignItems: AlignItems.FlexStart,
    Container{Handle: Target, Width: Percent(50), Height: 40,
      LayoutTransition: LayoutTransition{SimulationFactory: (from float64, to float64, velocity float64) -> {
        Factories++
        return LinearTimed(1.0, from, to, Easing.Linear)
      }}},
    Container{Handle: Control, Width: Percent(50), Height: 40},
  }
}

internal class EmbeddedHostSmoke {
  shared {
    private func Require(value bool, message string) {
      if !value { throw InvalidOperationException(message) }
    }

    private func VerifyLayoutTransitions() {
      using let host = EmbeddedSmokeHost()
      let root = EmbeddedLayoutTransitionCell()
      let window = Window{Root: root}
      host.Resize(400, 200, 400, 200)
      window.Attach(host)
      host.RenderFrame(0.0)
      for frame in 0 ... 120 {
        let width = 400 + frame % 80 * 2
        let scale = frame < 60 ? 1 : 2
        host.Resize(width, 200, width * scale, 200 * scale)
        host.RenderFrame(0.016)
        let actual = root.Target.BorderBox
        let expected = root.Control.BorderBox
        Require(actual.X == expected.X && actual.Width == expected.Width
            && actual.Height == expected.Height && root.Factories == 0,
          "Embedded resize started a bounds transition at frame $frame")
      }
      Console.WriteLine("embedded-layout-transition: samples=120 factory_calls=0 viewport=verified density=verified")
    }

    private func VerifyPreferences() {
      using let host = EmbeddedSmokeHost()
      let root = EmbeddedPreferenceCell()
      let window = Window{Root: root}
      host.Resize(640, 200, 1280, 400)
      window.Attach(host)
      host.RenderFrame(0.0)
      let initial = root.TextHandle.BorderBox
      let density = window.CurrentWindowMetrics().DisplayScaleX
      var notifications = 0
      window.PreferencesChanged += (value PlatformPreferences) -> { notifications++ }
      let muted = PlatformPreferences{EventSoundsEnabled: false}
      host.UpdatePreferences(muted)
      host.UpdatePreferences(muted)
      Require(notifications == 1 && window.Preferences.EventSoundsEnabled == false
          && Double.IsPositiveInfinity(host.NextFrameDelaySeconds),
        "Disabled event sounds were lost or duplicated a preference notification")
      host.UpdatePreferences(PlatformPreferences{EventSoundsEnabled: true})
      Require(notifications == 2 && window.Preferences.EventSoundsEnabled == true
          && Double.IsPositiveInfinity(host.NextFrameDelaySeconds),
        "Enabling event sounds scheduled tree work or lost its notification")
      host.UpdatePreferences(PlatformPreferences{})
      Require(notifications == 3 && window.Preferences.EventSoundsEnabled == nil,
        "Unknown event sound preference was not delivered")
      host.UpdatePreferences(PlatformPreferences{Theme: SystemTheme.Dark, HighContrast: true,
        TextScaleFactor: 1.0F, ReducedMotion: false})
      Require(notifications == 4 && window.Preferences.Theme == SystemTheme.Dark
          && window.Preferences.HighContrast == true

          && Double.IsPositiveInfinity(host.NextFrameDelaySeconds),
        "Appearance-only preferences scheduled tree work or lost their notification")
      let preferences = PlatformPreferences{TextScaleFactor: 2.0F, ReducedMotion: true}
      host.UpdatePreferences(preferences)
      host.UpdatePreferences(preferences)
      host.RenderFrame(0.0)
      let scaled = root.TextHandle.BorderBox
      Require(initial.Width > 0.0 && initial.Height > 0.0
          && scaled.Width > initial.Width * 1.7 && scaled.Height > initial.Height * 1.7,
        "Platform text scale did not resize explicitly sized mounted text")
      Require(notifications == 5 && window.Preferences.ReducedMotion == true
          && window.CurrentWindowMetrics().DisplayScaleX == density,
        "Preference delivery changed density, lost motion policy or duplicated a snapshot")
      host.UpdatePreferences(PlatformPreferences{})
      host.RenderFrame(0.0)
      Require(Math.Abs(root.TextHandle.BorderBox.Width - initial.Width) < 0.1,
        "Removing host text scale did not restore mounted text geometry")
      let accented = PlatformPreferences{AccentColor: Color.Rgb(17, 101, 191)}
      host.UpdatePreferences(accented)
      host.UpdatePreferences(accented)
      Require(notifications == 7 && window.Preferences.AccentColor == accented.AccentColor
          && Double.IsPositiveInfinity(host.NextFrameDelaySeconds),
        "An accent-only update was lost, duplicated or scheduled tree work")
      host.UpdatePreferences(PlatformPreferences{})
      Require(notifications == 8 && window.Preferences.AccentColor == nil,
        "An unavailable accent did not clear the previous color")
      let source = List[string]()
      source.Add("fr-CA")
      source.Add("en")
      let localized = PlatformPreferences{PreferredLocales: source}
      source[0] = "ja"
      host.UpdatePreferences(localized)
      host.UpdatePreferences(PlatformPreferences{PreferredLocales: List[string](localized.PreferredLocales!!)})
      Require(notifications == 9 && window.Preferences.PreferredLocales!![0] == "fr-CA"
          && window.Preferences.PreferredLocales!![1] == "en"
          && Double.IsPositiveInfinity(host.NextFrameDelaySeconds),
        "Locale preferences lost their order, retained mutable input or duplicated equal lists")
      source[0] = "en"
      source[1] = "fr-CA"
      host.UpdatePreferences(PlatformPreferences{PreferredLocales: source})
      Require(notifications == 10 && window.Preferences.PreferredLocales!![0] == "en",
        "A locale-order change did not notify")
      host.UpdatePreferences(PlatformPreferences{})
      Require(notifications == 11 && window.Preferences.PreferredLocales == nil,
        "Unknown preferred locales did not clear the previous list")
      Require(window.Show() == WindowOperationResult.Unsupported
          && window.Hide() == WindowOperationResult.Unsupported,
        "Embedded lifecycle operations claimed native window support")
      Require(window.CapturePlacement().Status == WindowOperationResult.Unsupported
          && window.ApplyPlacement(WindowPlacement{
            Fields: WindowPlacementFields.State, State: WindowState.Normal,
          }).Status == WindowOperationResult.Unsupported,
        "Embedded hosts claimed desktop placement support")
    }

    private func Settle(host EmbeddedSmokeHost) {
      let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
      while Stopwatch.GetTimestamp() < deadline {
        host.RenderFrame(0.016)
        if Double.IsPositiveInfinity(host.NextFrameDelaySeconds) { return }
        Thread.Sleep(1)
      }
      throw InvalidOperationException("Embedded viewport did not become idle")
    }

    private func VerifyIdleRestart() {
      using let host = EmbeddedSmokeHost()
      let root = EmbeddedSmokeCell()
      let window = Window{Root: root}
      try {
        host.Resize(64, 64, 64, 64)
        window.Attach(host)
        host.CreateNative()
        host.AttachPresentation()
        Settle(host)
        let animation = root.Animate(0.0)
        for target in []float64{1.0, 2.0} {
          let previous = animation.Value
          if target == 1.0 {
            animation.To(target, Motion.Tween(1000.0))
          } else {
            window.Post(() -> animation.To(target, Motion.Tween(1000.0)))
          }
          host.RenderFrame(5.0)
          Require(animation.Value == previous,
            "Idle restart applied elapsed idle time to a retained animation")
          host.RenderFrame(1.0 / 120.0)
          Require(animation.Value > previous && animation.Value < target,
            "Idle restart did not advance on the next display interval")
          Settle(host)
        }
        Console.WriteLine("embedded-idle-restart: retained_animation=verified posted_animation=verified first_step=0 next_step=1/120")
      } finally {
        host.Dispose()
        host.DestroyNative()
      }
    }

    private func Capture(window Window, host EmbeddedSmokeHost, red bool) {
      let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
      var requested bool
      while Stopwatch.GetTimestamp() < deadline {
        host.RenderFrame(0.016)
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
        WindowReadbackTestFixture.RuntimeHoldNextQueuePresent(window)
        try {
          window.Post(() -> {
            root.Red = true
            root.Rebuild()
          })
          let heldDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
          var held bool
          while Stopwatch.GetTimestamp() < heldDeadline {
            host.RenderFrame(0.016)
            if WindowReadbackTestFixture.RuntimeWaitForHeldQueueCall(window, 10) {
              held = true
              break
            }
          }
          Require(held, "Embedded frame did not reach held presentation")
          window.Post(() -> {
            root.Red = false
            root.Rebuild()
          })
          host.RenderFrame(0.016)
          Require(root.Builds == 3 && window.RenderPending(),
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
          host.RenderFrame(0.016)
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
          root.Rebuild()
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
          host.RenderFrame(0.016)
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
          root.Rebuild()
          Settle(host)
          presented++
        }
        WindowReadbackTestFixture.RuntimeHoldNextQueueSubmit(window)
        window.Post(() -> {
          root.Red = !root.Red
          root.Rebuild()
        })
        let heldDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
        var held bool
        while !held && Stopwatch.GetTimestamp() < heldDeadline {
          host.RenderFrame(0.016)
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

    internal func Run() {
      let unmountedRoot = EmbeddedSmokeCell()
      using let unmountedHost = EmbeddedSmokeHost()
      let unmountedWindow = Window{Root: unmountedRoot}.Attach(unmountedHost)
      unmountedHost.Dispose()
      unmountedHost.Dispose()
      Require(unmountedRoot.Builds == 0 && unmountedRoot.Disposals == 1 && !unmountedWindow.IsOpen,
        "Host disposal before the first frame did not dispose the root exactly once")
      VerifyPreferences()
      VerifyLayoutTransitions()
      VerifyIdleRestart()
      VerifySharedQueueDetach()
      VerifyDetachWithSubmittedFrame()
      let host = EmbeddedSmokeHost()
      let root = EmbeddedSmokeCell()
      let window = Window{ Root: root }
      try {
        host.Resize(32, 32, 64, 64)
        window.Attach(host)
        host.RenderFrame(0.0)
        let mounted = window.Tree
        Require(mounted != nil && root.Builds == 1, "Embedded Cell did not mount")
        Require(Double.IsPositiveInfinity(host.NextFrameDelaySeconds),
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
        VerifyPendingInvalidation(window, host, root)
        host.SetFocused(true)
        host.Suspend()
        host.RenderFrame(10.0)
        Require(!window.IsFocused && Double.IsPositiveInfinity(host.NextFrameDelaySeconds),
          "Suspended viewport retained focus or frame demand")
        host.DetachPresentation()
        Require(host.Destroys == 1 && !host.IsPresentationAttached,
          "Surface detach did not release Vulkan presentation")
        host.DestroyNative()
        Require(window.Tree == mounted && root.Disposals == 0,
          "Surface detach disposed or replaced the mounted Cell")
        window.Post(() -> {
          root.Red = true
          root.Rebuild()
        })
        host.RenderFrame(0.0)
        Require(root.Builds == 4 && window.Tree == mounted,
          "Suspended dispatch did not update the retained Cell")
        host.Resize(64, 64, 64, 64)
        host.CreateNative()
        host.AttachPresentation()
        host.Resume()
        Settle(host)
        Capture(window, host, true)
        Require(root.Builds == 4 && root.Disposals == 0 && host.Creates == 2,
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
    }
  }
}
