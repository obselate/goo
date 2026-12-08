package GooAsyncReadbackSmoke

import Goo
import System
import System.Globalization
import System.IO
import System.Text
import System.Threading

class PathAtlasGrowthCell : Cell {
  internal var Boxes int32

  protected override func Build() Blob {
    let root = Container{
      Width: Length.Percent(100),
      Height: Length.Percent(100),
      Shape{
        Width: Length.Percent(100),
        Height: Length.Percent(100),
        Path: PendingPathReadinessCell.CoveredPath,
        Fit: ContentFit.Fill,
        Fill: Color.White,
      },
    }
    for index in 0 ... Boxes {
      root.Children.Add(Container{
        Position: PositionType.Absolute,
        Left: index % 180,
        Top: index / 180,
        Width: 1,
        Height: 1,
        BackgroundColor: Color.White,
      })
    }
    return root
  }
}

func RunPathAtlasGrowthSmoke() {
  let capturedError = StringWriter()
  let originalError = Console.Error
  Console.SetError(capturedError)
  try {
    for mode in 0 ... 3 {
      let inv = CultureInfo.InvariantCulture
      let sb = StringBuilder(262144)
      sb.Append("M 1 0.5 ")
      for index in 1 ... 9000 {
        let angle = float64(index) * Math.PI * 2.0 / 9000.0
        let x = 0.5 + Math.Cos(angle) * 0.5
        let y = 0.5 + Math.Sin(angle) * 0.5
        sb.Append("L ").Append(x.ToString("R", inv)).Append(' ').Append(y.ToString("R", inv)).Append(' ')
      }
      sb.Append("Z")
      let firstRoot = PathAtlasGrowthCell{}
      let secondRoot = PendingPathReadinessCell(PendingPathReadinessCell.CoveredPath)
      let first = Window{
        Title: "Goo path atlas recorded use",
        Size: LayoutSize(180, 120),
        VSync: false,
        Root: firstRoot,
      }
      let second = Window{
        Title: "Goo path atlas growth",
        Size: LayoutSize(180, 120),
        VSync: false,
        Root: secondRoot,
      }
      try {
        first.Open()
        second.Open()
        WindowReadbackTestFixture.StabilizeNativeMetrics(first)
        WindowReadbackTestFixture.ForceRender(second, 0.0)
        for frame in 0 ... 4 { WindowReadbackTestFixture.ForceRender(first, 0.0) }
        guard let target = WindowReadbackTestFixture.CaptureTarget(first) else {
          throw InvalidOperationException("Path atlas fixture target is unavailable")
        }
        let serial = target.GraphicsTimelineForTest().LastEnqueuedSerial
        let completionDeadline = Environment.TickCount64 + 10000
        while target.GraphicsTimelineForTest().CompletedSerial < serial
          && Environment.TickCount64 < completionDeadline { Thread.Yield() }
        Require(target.GraphicsTimelineForTest().CompletedSerial >= serial,
          "Path atlas fixture could not complete its warm-up submissions")

        if mode == 0 {
          secondRoot.clip = PendingPathReadinessCell.UncoveredPath
          secondRoot.RequestRebuild()
          WindowReadbackTestFixture.UpdateTreeOnly(second, 0.0)
          let uncoveredProbe = WindowReadbackTestFixture.CompilePathProbe(first, second)
          Require(!uncoveredProbe.PathResourceDeferred
              && uncoveredProbe.PathClipCount == 1
              && uncoveredProbe.ClipMaskCount == 1,
            "Per-frame path geometry should be immediately renderable without deferral")
        }
        secondRoot.clip = VectorPath.Parse(sb.ToString(), 1.0, 1.0)
        secondRoot.RequestRebuild()
        WindowReadbackTestFixture.UpdateTreeOnly(second, 0.0)

        first.Background = Color.Rgb(24, 32, 48)
        WindowReadbackTestFixture.SetForceFullRedraw(first, true)
        let deadline = Environment.TickCount64 + 10000
        if mode == 2 {
          let pressureBefore = WindowReadbackTestFixture.DiagnosticCounters(first)[VulkanCounterId.MemoryPressureCount]
          firstRoot.Boxes = 4000
          firstRoot.RequestRebuild()
          target.FailMemoryAllocationsForTest(2)
          while WindowReadbackTestFixture.DiagnosticCounters(first)[VulkanCounterId.MemoryPressureCount] == pressureBefore
            && Environment.TickCount64 < deadline {
            WindowReadbackTestFixture.ForceRenderNonblocking(first, 0.0)
            Thread.Yield()
          }
          target.FailMemoryAllocationsForTest(0)
          Require(WindowReadbackTestFixture.DiagnosticCounters(first)[VulkanCounterId.MemoryPressureCount] > pressureBefore
              && !WindowReadbackTestFixture.RuntimeQueueWorkPending(first),
            "Path atlas fixture did not abandon a recorded frame under memory pressure")
        } else {
          if mode == 1 {
            WindowReadbackTestFixture.RuntimeDeferNextQueueEnqueue(first)
          } else {
            WindowReadbackTestFixture.RuntimeHoldNextQueueSubmit(first)
          }
          while !WindowReadbackTestFixture.RuntimeQueueWorkPending(first)
            && Environment.TickCount64 < deadline {
            WindowReadbackTestFixture.ForceRenderNonblocking(first, 0.0)
            Thread.Yield()
          }
          Require(WindowReadbackTestFixture.RuntimeQueueWorkPending(first),
            "Path atlas fixture did not retain an unmarked command buffer")
          if mode == 0 {
            Require(WindowReadbackTestFixture.RuntimeWaitForHeldQueueCall(first, 10000),
              "Path atlas fixture did not hold the queued submission")
          }

          let growthProbe = WindowReadbackTestFixture.CompilePathProbe(second, second)
          Require(!growthProbe.PathResourceDeferred && growthProbe.ClipMaskCount == 1,
            "Large path geometry failed to compile while another window held the queue")

          WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
          WindowReadbackTestFixture.DrainWindowQueue(first, 10000)
        }

        WindowReadbackTestFixture.ForceRender(second, 0.0)
        let probe = WindowReadbackTestFixture.CompilePathProbe(second, second)
        Require(!probe.PathResourceDeferred && probe.ClipMaskCount == 1,
          "Large path frame failed to render after growth")
      } finally {
        WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
        if first.IsOpen {
          WindowReadbackTestFixture.DrainWindowQueue(first, 10000)
          first.RequestClose()
          WindowReadbackTestFixture.Pump(first, 0.0)
        }
        if second.IsOpen {
          second.RequestClose()
          WindowReadbackTestFixture.Pump(second, 0.0)
        }
      }
    }
  } finally {
    Console.SetError(originalError)
  }
  ReadbackValidateCommonDiagnostics(capturedError.ToString())
  Console.WriteLine("path-atlas-growth-smoke: queued=1 enqueue_deferred=1 abandoned=1 validation_errors=0")
}
