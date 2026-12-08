package Goo.CoreBehaviorTests

import Goo
import System
import System.IO
import System.Threading
import Xunit

class OffscreenCaptureTests {
  @Fact
  func OffscreenRenderOptionsDefaultsTo128MiBAndFromPixelsComputesLogicalSize() {
    let fromLogical = OffscreenRenderOptions(LayoutSize(100, 50), 2.0)
    Assert.Equal(134_217_728L, fromLogical.MaxBytes)
    Assert.Equal(200, fromLogical.PixelWidth)
    Assert.Equal(100, fromLogical.PixelHeight)

    let fromPixels = OffscreenRenderOptions.FromPixels(3840, 2160, 2.0, Color.Black)
    Assert.Equal(1920.0, fromPixels.Size.Width)
    Assert.Equal(1080.0, fromPixels.Size.Height)
    Assert.Equal(3840, fromPixels.PixelWidth)
    Assert.Equal(2160, fromPixels.PixelHeight)
    Assert.Equal(Color.Black, fromPixels.Background)
    Assert.Equal(134_217_728L, fromPixels.MaxBytes)

    Assert.Throws[ArgumentOutOfRangeException](() -> OffscreenRenderOptions.FromPixels(0, 100))
    Assert.Throws[ArgumentOutOfRangeException](() -> OffscreenRenderOptions.FromPixels(100, 0))
    Assert.Throws[ArgumentOutOfRangeException](() -> OffscreenRenderOptions.FromPixels(100, 100, 0.0))
    Assert.Throws[ArgumentOutOfRangeException](() -> OffscreenRenderOptions.FromPixels(100, 100, Double.NaN))
    Assert.Throws[ArgumentOutOfRangeException](() -> OffscreenRenderOptions.FromPixels(100, 100, 1.0, default(Color), 0L))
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

    let tempPath = Path.Combine(Path.GetTempPath(), "goo-window-capture-" + Guid.NewGuid().ToString("N") + ".png")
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
    let window = Window{ Title: "UnopenedCaptureAsync", Size: LayoutSize(160, 90) }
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
}
