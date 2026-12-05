package Goo.CoreBehaviorTests

import Goo
import System
import System.IO
import System.Threading
import Xunit

class Area5ContractsTests {
  @Fact
  func OffscreenRenderOptionsDefaultsTo128MiBAndFromPixelsComputesLogicalSize() {
    let fromLogical = OffscreenRenderOptions(LayoutSize(100, 50), 2.0)
    Assert.Equal(134_217_728L, fromLogical.MaxBytes)
    Assert.Equal(200u, fromLogical.PixelWidth)
    Assert.Equal(100u, fromLogical.PixelHeight)

    let fromPixels = OffscreenRenderOptions.FromPixels(3840u, 2160u, 2.0, Color.Black)
    Assert.Equal(1920.0, fromPixels.Size.Width)
    Assert.Equal(1080.0, fromPixels.Size.Height)
    Assert.Equal(3840u, fromPixels.PixelWidth)
    Assert.Equal(2160u, fromPixels.PixelHeight)
    Assert.Equal(Color.Black, fromPixels.Background)
    Assert.Equal(134_217_728L, fromPixels.MaxBytes)

    Assert.Throws[ArgumentOutOfRangeException](() -> OffscreenRenderOptions.FromPixels(0u, 100u))
    Assert.Throws[ArgumentOutOfRangeException](() -> OffscreenRenderOptions.FromPixels(100u, 0u))
    Assert.Throws[ArgumentOutOfRangeException](() -> OffscreenRenderOptions.FromPixels(100u, 100u, 0.0))
    Assert.Throws[ArgumentOutOfRangeException](() -> OffscreenRenderOptions.FromPixels(100u, 100u, Double.NaN))
    Assert.Throws[ArgumentOutOfRangeException](() -> OffscreenRenderOptions.FromPixels(100u, 100u, 1.0, default(Color), 0L))
  }

  @Fact
  func WindowCaptureHelpersRoundTripPngAndImageSourceAndTrackDegradation() {
    let raw = []uint8{
      255, 0, 0, 255,   0, 255, 0, 255,
      0, 0, 255, 255,   128, 128, 128, 255,
    }
    let vkResult = VulkanReadbackResult(raw, 2u, 2u, 8u, VkConstants.VK_FORMAT_R8G8B8A8_UNORM, 1uL, 1uL, 1)
    let capture = WindowCapture(vkResult)
    Assert.True(capture.IsDegraded)
    Assert.Same(raw, capture.Pixels)

    let normalResult = VulkanReadbackResult(raw, 2u, 2u, 8u, VkConstants.VK_FORMAT_R8G8B8A8_UNORM, 1uL, 1uL, 0)
    let normalCapture = WindowCapture(normalResult)
    Assert.False(normalCapture.IsDegraded)

    let image = capture.ToImageSource()
    Assert.Equal(2, image.Width)
    Assert.Equal(2, image.Height)

    using let stream = MemoryStream()
    capture.SavePng(stream)
    let pngBytes = stream.ToArray()
    Assert.True(pngBytes.Length > 8)
    Assert.Equal(uint8(0x89), pngBytes[0])
    Assert.Equal(uint8(0x50), pngBytes[1])
    Assert.Equal(uint8(0x4E), pngBytes[2])
    Assert.Equal(uint8(0x47), pngBytes[3])

    let tempPath = Path.Combine(Path.GetTempPath(), "goo-area5-capture-" + Guid.NewGuid().ToString("N") + ".png")
    try {
      capture.SavePng(tempPath)
      Assert.Equal(pngBytes, File.ReadAllBytes(tempPath))
    } finally {
      if File.Exists(tempPath) { File.Delete(tempPath) }
    }

    Assert.Throws[ArgumentException](() -> { capture.SavePng("   ") })
  }

  @Fact
  func WindowCaptureAsyncReturnsExplicitStatusBeforeOpenAndOnCancellation() {
    let window = Window{ Title: "Area5CaptureAsync", Size: LayoutSize(160, 90) }
    let notReady = window.CaptureAsync().GetAwaiter().GetResult()
    Assert.Equal(OffscreenRenderStatus.NotReady, notReady.Status)
    Assert.Equal("", notReady.Error)
    Assert.Null(notReady.Capture)

    using let cts = CancellationTokenSource()
    cts.Cancel()
    let cancelled = window.CaptureAsync(cts.Token).GetAwaiter().GetResult()
    Assert.Equal(OffscreenRenderStatus.Cancelled, cancelled.Status)
    Assert.Equal("", cancelled.Error)
    Assert.Null(cancelled.Capture)

    let sessionNotReady = window.CreateOffscreenSession()
    Assert.Equal(OffscreenRenderStatus.NotReady, sessionNotReady.Status)
    Assert.Equal("", sessionNotReady.Error)
    Assert.Null(sessionNotReady.Session)
  }

  @Fact
  func VulkanTimestampClampsOverflowAndHandlesWraparound() {
    Assert.Equal(uint64.MaxValue, VulkanTimestamp.Nanoseconds(uint64.MaxValue, 1000.0F))
    Assert.Equal(0uL, VulkanTimestamp.Nanoseconds(100uL, 0.0F))
    Assert.Equal(0uL, VulkanTimestamp.Nanoseconds(100uL, -1.0F))
    Assert.Equal(0uL, VulkanTimestamp.Nanoseconds(100uL, float32.NaN))
    Assert.Equal(0uL, VulkanTimestamp.Nanoseconds(100uL, float32.PositiveInfinity))

    let mask32 = VulkanTimestamp.BuildMask(32u)
    Assert.Equal(0xFFFF_FFFFuL, mask32)
    Assert.Equal(15uL, VulkanTimestamp.ElapsedTicks(0xFFFF_FFF6uL, 5uL, mask32))
  }

  @Fact
  func DashPatternStrokeWordCacheMatchesIntervalsAndTracksRevisions() {
    let odd = DashPattern([]float64{ 4.0, 2.0, 6.0 }, 1.5)
    let words = odd.ResolveStrokeWords()
    Assert.Equal(6, words.Words.Length)
    Assert.Equal(24.0F, words.Total)
    Assert.Same(words, odd.ResolveStrokeWords())

    odd.SetOffset(3.0)
    let updated = odd.ResolveStrokeWords()
    Assert.NotSame(words, updated)
    Assert.Equal(odd.Revision, updated.Revision)
  }
}
