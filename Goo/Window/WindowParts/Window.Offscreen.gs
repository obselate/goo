package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Diagnostics
import System.Numerics
import System.Threading
import System.Threading.Tasks

/// Renders independent page cells without changing the visible window.
public partial class Window {
  private var offscreenViewport Vector2?
  private var offscreenSessions List[OffscreenRenderSession]?
  private var offscreenServiceTicks float64

  internal func OpenGpuSurfaceSessionResult() GpuSurfaceSessionResult {
    requireUiThread("GpuSurfaceSession.Open")
    if !IsOpen { return GpuSurfaceSessionResult(GpuSurfaceStatus.Closed) }
    guard let target = windowTarget as VulkanWindowTarget? else {
      return GpuSurfaceSessionResult(GpuSurfaceStatus.Unsupported)
    }
    return target.OpenGpuSurfaceSession(this)
  }

  /// Creates a renderer lease from an open window, or returns nil before Open, after close, or when unsupported.
  /// The lease does not require the window's presentation surface to remain attached.
  /// Pages complete in the window loop without calling Service while the window is open.
  /// @returns A caller-owned offscreen render session, or nil when unavailable.
  internal func CreateOffscreenSession() OffscreenRenderSession? -> CreateOffscreenSessionResult().Session

  internal func CreateOffscreenSessionResult() OffscreenRenderSessionResult {
    requireUiThread("Window.CreateOffscreenSession")
    if !IsOpen || Closed.IsCancellationRequested {
      return OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.NotReady, Error: "" }
    }
    let result = switch windowTarget {
      case target is VulkanWindowTarget: target.CreateOffscreenSession(Closed)
      case _ is SoftwareWindowTarget: OffscreenRenderSession.CreateSoftware(Closed)
      case _: OffscreenRenderSessionResult{Status: OffscreenRenderStatus.Unsupported, Error: ""}
    }
    if let session = result.Session {
      let sessions = offscreenSessions ?? List[OffscreenRenderSession]()
      offscreenSessions = sessions
      sessions.Add(session)
      session.SourceWindow = this
    }
    return result
  }

  internal func UnregisterOffscreenSession(session OffscreenRenderSession) {
    offscreenSessions?.Remove(session)
    session.SourceWindow = nil
  }

  internal func RequestOffscreenService() {
    if offscreenServiceTicks == 0.0 {
      offscreenServiceTicks = float64(Stopwatch.GetTimestamp()) + float64(Stopwatch.Frequency) / 1000.0
    }
    host?.Wake()
  }

  internal func nextOffscreenDeadlineSeconds() float64 {
    if let sessions = offscreenSessions {
      for session in sessions {
        if session.WorkPending {
          return (offscreenServiceTicks - float64(Stopwatch.GetTimestamp())) / float64(Stopwatch.Frequency)
        }
      }
    }
    return Double.PositiveInfinity
  }

  private func serviceOffscreenSessions() {
    guard let sessions = offscreenSessions else { return }
    var index int32
    while index < sessions.Count {
      let session = sessions[index]
      if session.WorkPending { session.Service() }
      if index < sessions.Count && Object.ReferenceEquals(sessions[index], session) { index++ }
    }
    offscreenServiceTicks = 0.0
    if nextOffscreenDeadlineSeconds() != Double.PositiveInfinity {
      offscreenServiceTicks = float64(Stopwatch.GetTimestamp()) + float64(Stopwatch.Frequency) / 1000.0
    }
  }

  private func prepareOffscreenSessionsClose() bool {
    guard let sessions = offscreenSessions else { return true }
    var ready = true
    var index int32
    while index < sessions.Count {
      let session = sessions[index]
      if !session.PrepareClose() { ready = false }
      if index < sessions.Count && Object.ReferenceEquals(sessions[index], session) { index++ }
    }
    if ready {
      for session in sessions { session.SourceWindow = nil }
      offscreenSessions = nil
      offscreenServiceTicks = 0.0
    }
    return ready
  }

  /// Renders a fresh, unattached cell at a separate layout size without resizing or presenting this window.
  /// Keep pumping the owner until completion. Pixels and new GPU allocations share MaxBytes.
  /// @param root The independent page content.
  /// @param options The logical viewport, pixel size, background and memory limit.
  /// @param cancellation Cancels the operation after in-flight GPU work is safe to release.
  /// @param reusable Previous pixels to reuse when the output size matches. Do not access them until completion.
  /// @returns Owned pixels on success, or nil on cancellation, budget limit, device loss, or render failure.
  /// @exception InvalidOperationException when root is attached to a window.
  internal func RenderOffscreenAsync(root Cell, options OffscreenRenderOptions,
    cancellation CancellationToken = default(CancellationToken), reusable WindowCapture? = nil) Task[WindowCapture?] ->
    OffscreenRenderSession.UnwrapCapture(RenderOffscreenResultAsync(root, options, cancellation, reusable))

  internal func RenderOffscreenResultAsync(root Cell, options OffscreenRenderOptions,
    cancellation CancellationToken = default(CancellationToken), reusable WindowCapture? = nil) Task[OffscreenRenderResult] {
      requireUiThread("Window.RenderOffscreenAsync")
      if root == nil { throw ArgumentNullException("root") }
      validateOffscreenOptions(options)
      if cancellation.IsCancellationRequested || Closed.IsCancellationRequested {
        return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Cancelled, Error: "" })
      }
      if !IsOpen {
        return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.NotReady, Error: "" })
      }
      if windowTarget is SoftwareWindowTarget {
        return Task.FromResult(renderSoftwareOffscreen(root, options, cancellation, Closed, reusable, out _))
      }
      guard let target = windowTarget as VulkanWindowTarget? else {
        return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Unsupported, Error: "" })
      }
      return target.RenderOffscreenAsync(root, options, cancellation, Closed, reusable)
    }

  internal func PrepareOffscreenPage(options OffscreenRenderOptions) {
    offscreenViewport = Vector2(float32(options.Size.Width), float32(options.Size.Height))
    dpi = Vector2(float32(float64(options.PixelWidth) / options.Size.Width), float32(float64(options.PixelHeight) / options.Size.Height))
    if let theme = Environment.GetEnvironmentVariable("GOO_RENDER_THEME") {
      applyPreferences(PlatformPreferences{Theme: theme == "dark" ? SystemTheme.Dark : SystemTheme.Light})
    }
    let settle = options.Settle || Environment.GetEnvironmentVariable("GOO_RENDER_SETTLE") == "1"
    if !settle {
      UpdateTree()
      return
    }
    let maxPasses = 32
    for pass in 0 ... maxPasses {
      UpdateTree()
      if virtualRefreshDeferred {
        FlushDeferredVirtualization()
      }
      if hasPostedActions() {
        drainPostedActions()
      }
      if !hasPendingOffscreenSettleWork() {
        break
      }
    }
  }

  private func hasPendingOffscreenSettleWork() bool {
    if hasPostedActions() || dirty || virtualRefreshDeferred {
      return true
    }
    if Interlocked.CompareExchange(&pendingRebuild, 0, 0) != 0
      || Interlocked.CompareExchange(&pendingRetainedInvalidation, 0, 0) != 0
      || Interlocked.CompareExchange(&pendingImageCompletion, 0, 0) != 0 {
      return true
    }
    lock cellQueueGate {
      if pendingCells.Count != 0 { return true }
    }
    return false
  }
}

internal func validateOffscreenOptions(options OffscreenRenderOptions) {
  if !Double.IsFinite(options.Size.Width) || !Double.IsFinite(options.Size.Height)
    || options.Size.Width <= 0.0 || options.Size.Height <= 0.0
    || options.Size.Width >= float64(Int32.MaxValue)
    || options.Size.Height >= float64(Int32.MaxValue) {
      throw ArgumentOutOfRangeException("options", "Layout dimensions must be finite and positive")
    }
  if options.PixelWidth <= 0 || options.PixelHeight <= 0 || options.MaxBytes <= 0 {
    throw ArgumentOutOfRangeException("options", "Pixel dimensions and MaxBytes must be positive")
  }
}
