package Goo

import System
import System.Diagnostics
import System.Text.Json
import System.Threading
import System.Threading.Tasks

internal class DiagnosticCaptureCell : Cell {
  internal var Frame int32

  protected override func Build() Blob -> Container{ Width: Length.Percent(100), Height: Length.Percent(100), BackgroundColor: Color.Rgb(12, 20, 32),
    Container{
        Width: 16, Height: 16, Margin: 8,
        BackgroundColor: Color.Rgb(Frame % 256, 120, 200),
    },
  }
}

internal class DiagnosticCaptureFixture {
  shared {
    private func Require(condition bool, message string) {
      if !condition { throw InvalidOperationException(message) }
    }

    private func Capture(window Window, reusable WindowCapture? = nil) WindowCapture {
      let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10L
      window.Pump(0.0)
      var request = window.requestCaptureInternal(reusable)
      while request != WindowReadbackRequestStatus.Accepted && Stopwatch.GetTimestamp() < deadline {
        Require(
          request == WindowReadbackRequestStatus.NotReady || request == WindowReadbackRequestStatus.Busy,
          "Capture reuse request failed: " + request.ToString()
        )
        window.Pump(0.0)
        request = window.requestCaptureInternal(reusable)
      }
      Require(request == WindowReadbackRequestStatus.Accepted, "Capture reuse request timed out")
      while Stopwatch.GetTimestamp() < deadline {
        if let capture = window.pollCaptureInternal() {
          return capture
        }
        window.Pump(0.0)
        Thread.Sleep(1)
      }
      throw TimeoutException("Capture reuse completion timed out")
    }

    internal func Run() {
      let root = DiagnosticCaptureCell{}
      let window = Window{
        Title: "Goo diagnostic capture Busy regression",
        Size: LayoutSize(64, 64),  Root: root,
      }.Open()
      try {
        WindowReadbackTestFixture.ForceRender(window, 0.0)
        let session = window.AttachDiagnostics()
        WindowReadbackTestFixture.RuntimeHoldNextQueueSubmit(window)
        window.ForceRenderForTest(0.016)
        Require(WindowReadbackTestFixture.RuntimeWaitForHeldQueueCall(window, 2000),
          "Capture regression did not hold a real queue submission")
        Require(window.QueueWorkPending
            && window.RequestDiagnosticsCapture() == WindowReadbackRequestStatus.Accepted,
          "Capture regression did not start a capture behind a held queue submission")
        for i in 0 ... 3 {
          using let response = JsonDocument.Parse(session.CapturePayload())
          Require(response.RootElement.GetProperty("pending").GetBoolean(),
            "Busy capture did not remain pending")
        }
        WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
        for capture in 0 ... 3 {
          let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
          var complete = false
          while Stopwatch.GetTimestamp() < deadline {
            using let response = JsonDocument.Parse(session.CapturePayload())
            let payload = response.RootElement
            if !payload.GetProperty("pending").GetBoolean() {
              let width = payload.GetProperty("width").GetInt32()
              let height = payload.GetProperty("height").GetInt32()
              let stride = payload.GetProperty("stride").GetInt32()
              let pixels = Convert.FromBase64String(payload.GetProperty("rgbaBase64").GetString() ?? "")
              Require(width > 0 && height > 0 && stride == width * 4
                  && pixels.Length == stride * height,
                "Capture returned invalid image dimensions")
              let pixel = 2 * stride + 8
              Require(Math.Abs(int32(pixels[pixel]) - 12) <= 2
                  && Math.Abs(int32(pixels[pixel + 1]) - 20) <= 2
                  && Math.Abs(int32(pixels[pixel + 2]) - 32) <= 2
                  && pixels[pixel + 3] == 255,
                "Capture returned incorrect background pixels: "
                +Convert.ToHexString(pixels.AsSpan(pixel, 4)))
              complete = true
              break
            }
            root.Frame++
            root.RequestRebuild()
            window.ForceRenderForTest(0.016)
            Thread.Sleep(1)
          }
          Require(complete, "Capture did not complete after releasing the queue")
          WindowReadbackTestFixture.ForceRender(window, 0.016)
        }
        var accepted uint64
        window.PresentationAccepted += (receipt WindowPresentationAccepted) -> {
          Require(receipt.FrameIndex > accepted && receipt.AcceptedTicks > 0L,
            "Presentation acceptance sequence or timestamp was invalid")
          accepted = receipt.FrameIndex
        }
        root.Frame = 57
        root.RequestRebuild()
        window.Pump(1.0 / 60.0)
        let captureDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
        while window.QueueWorkPending && Stopwatch.GetTimestamp() < captureDeadline {
          window.Pump(0.0)
        }
        Require(!window.QueueWorkPending, "Manual capture did not drain the native queue")
        var request = window.requestCaptureInternal(nil)
        while (request == WindowReadbackRequestStatus.NotReady
          || request == WindowReadbackRequestStatus.Busy)
          && Stopwatch.GetTimestamp() < captureDeadline {
            root.Frame++
            root.RequestRebuild()
            window.Pump(1.0 / 60.0)
            request = window.requestCaptureInternal(nil)
          }
        Require(request == WindowReadbackRequestStatus.Accepted,
          "Manual capture request was not accepted: " + request.ToString())
        let requestedFrame = root.Frame
        Require(window.RequestDiagnosticsCapture() == WindowReadbackRequestStatus.Busy
          && window.PollDiagnosticsCapture() == nil,
          "DevTools took ownership of the public capture")
        var manual WindowCapture?
        while manual == nil && Stopwatch.GetTimestamp() < captureDeadline {
          manual = window.pollCaptureInternal()
          if manual == nil {
            root.Frame++
            root.RequestRebuild()
            window.Pump(1.0 / 60.0)
          }
        }
        guard let frame = manual else { throw InvalidOperationException("Manual capture timed out") }
        let metrics = WindowReadbackTestFixture.Metrics(window)
        let data = frame.Pixels
        let sx = int32(Math.Floor(12.0 * (if metrics.DisplayScaleX > 0.0 { metrics.DisplayScaleX } else { 1.0 })))
        let sy = int32(Math.Floor(12.0 * (if metrics.DisplayScaleY > 0.0 { metrics.DisplayScaleY } else { 1.0 })))
        let at = sy * frame.RowBytes + sx * 4
        Require(frame.Width == metrics.FramebufferWidth && frame.Height == metrics.FramebufferHeight
          && data.Length == frame.RowBytes * frame.Height
          && int32(data[at]) >= requestedFrame - 2 && int32(data[at]) <= root.Frame + 2 && data[at + 1] == 120
          && data[at + 2] == 200 && data[at + 3] == 255,
          "Manual capture returned the wrong frame pixels")
        let originalPixel = data[at]
        root.Frame = 91
        root.RequestRebuild()
        let independent = Capture(window)
        Require(
          !object.ReferenceEquals(data, independent.Pixels) && data[at] == originalPixel,
          "A default capture overwrote a retained snapshot"
        )
        root.Frame = 123
        root.RequestRebuild()
        let reused = Capture(window, independent)
        Require(
          object.ReferenceEquals(independent.Pixels, reused.Pixels)
          && Math.Abs(int32(reused.Pixels[at]) - 123) <= 2,
          "A reused capture did not update the caller-owned pixels"
        )
        window.Size = LayoutSize(1824, 1026)
        window.Pump(0.0)
        WindowReadbackTestFixture.ForceRender(window, 0.016, waitForPresentation: true)
        WindowReadbackTestFixture.DrainWindowQueue(window, 10000)
        let target = WindowReadbackTestFixture.CaptureTarget(window)!!
        let runtimeGeneration = WindowReadbackTestFixture.GraphicsTimeline(window).RuntimeGeneration
        for capture in 0 ... 2 {
          if capture == 1 { target.UsePresentedSceneForTest(float32(1.0), float32(1.0)) }
          target.FailMemoryAllocationsForTest(2)
          var failure string?
          let failureTracker = DiagnosticCaptureTracker()
          try {
            Require(session.CapturePayload(failureTracker).Contains("\"pending\":true"),
              "Allocation failure capture was not pending")
            let failureDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
            while Stopwatch.GetTimestamp() < failureDeadline {
              window.Pump(0.0)
              if !session.CapturePayload(failureTracker).Contains("\"pending\":true") { break }
            }
          } catch (error InvalidOperationException) {
            failure = error.Message
          } finally {
            target.FailMemoryAllocationsForTest(0)
          }
          Console.WriteLine("capture-allocation-failure: immediate=${capture == 1} error=$failure")
          Require(failure != nil && failure.StartsWith("Readback image allocation failed (Vulkan result -2):"),
            "Capture lost the native allocation error: " + failure)
        }
        let resized = Capture(window, reused)
        Require(
          resized.Pixels.Length == resized.RowBytes * resized.Height
          && !object.ReferenceEquals(resized.Pixels, reused.Pixels),
          "A resized capture reused an incompatible pixel buffer"
        )
        Require(window.IsOpen
          && WindowReadbackTestFixture.GraphicsTimeline(window).RuntimeGeneration == runtimeGeneration
          && resized.Pixels[0] == 12 && resized.Pixels[1] == 20
          && resized.Pixels[2] == 32 && resized.Pixels[3] == 255,
          "Capture allocation failure did not leave a healthy window")
        window.Size = LayoutSize(64, 64)
        window.Pump(0.0)
        Require(accepted > 0uL, "No native presentation acceptance was reported")
        let diagnosticDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
        var diagnosticRequest = window.RequestDiagnosticsCapture()
        while (diagnosticRequest == WindowReadbackRequestStatus.NotReady
          || diagnosticRequest == WindowReadbackRequestStatus.Busy)
          && Stopwatch.GetTimestamp() < diagnosticDeadline {
            window.Pump(0.0)
            diagnosticRequest = window.RequestDiagnosticsCapture()
          }
        Require(diagnosticRequest == WindowReadbackRequestStatus.Accepted
          && window.pollCaptureInternal() == nil,
          "Public capture took ownership of the DevTools result")
        var diagnosticFrame WindowReadbackResult?
        while diagnosticFrame == nil && Stopwatch.GetTimestamp() < diagnosticDeadline {
          diagnosticFrame = window.PollDiagnosticsCapture()
          if diagnosticFrame == nil { window.Pump(0.0) }
        }
        Require(diagnosticFrame != nil, "DevTools capture did not complete after public capture")
        Console.WriteLine("diagnostic-capture: busy_pending=3 repeated_images=3 pixels=verified")
      } finally {
        WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
        window.RequestClose()
        let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 5
        while window.IsOpen && Stopwatch.GetTimestamp() < deadline {
          window.PumpScheduled(0.0)
          Thread.Sleep(1)
        }
        Require(!window.IsOpen, "Capture regression window did not close")
      }
      RunIdlePublicCapture()
    }

    private func RunIdlePublicCapture() {
      let window = Window{
        Title: "Goo idle capture notification",
        Size: LayoutSize(64, 64), Root: DiagnosticCaptureCell{},
      }.Open()
      try {
        WindowReadbackTestFixture.StabilizeNativeMetrics(window)
        WindowReadbackTestFixture.ForceRender(window, 0.0, waitForPresentation: true)
        let idleMetrics = WindowReadbackTestFixture.Metrics(window)
        let target = WindowReadbackTestFixture.CaptureTarget(window)!!
        target.UsePresentedSceneForTest(float32(idleMetrics.DisplayScaleX), float32(idleMetrics.DisplayScaleY))

        let uiThread = Environment.CurrentManagedThreadId
        var completed bool
        let pending = window.CaptureAsync()
        Require(!pending.IsCompleted
          && target.ReadbackRequestCount == 1uL && !window.QueueWorkPending,
          "Idle capture did not start readback without a native present")
        let _ = pending.ContinueWith((task Task[OffscreenRenderResult]) -> {
          window.Post(() -> {
            let result = task.GetAwaiter().GetResult()
            Require(!completed && Environment.CurrentManagedThreadId == uiThread
              && result.Status == OffscreenRenderStatus.Success && result.Capture != nil,
              "Capture notification did not run once on the UI thread")
            let capture = result.Capture!!
            Require(capture.Width == idleMetrics.FramebufferWidth
              && capture.Height == idleMetrics.FramebufferHeight
              && capture.Pixels.Length == capture.RowBytes * capture.Height,
              "Idle capture returned invalid pixels")
            completed = true
            window.RequestClose()
          })
        })
        window.After(10000.0, () -> {
          throw TimeoutException("Idle capture did not notify the UI thread")
        })
        Application.Run(window)
        Require(completed, "Idle capture did not complete")
      } finally {
        if window.IsOpen {
          window.RequestClose()
          Application.Run(window)
        }
      }
    }
  }
}
