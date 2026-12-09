package Goo.CoreBehaviorTests

import Goo
import System
import System.IO
import System.Numerics
import System.Threading
import Xunit

class OffscreenCaptureTests {
    @Fact
    func OffscreenRenderOptionsFromPixelsComputesLogicalSizeAndValidates() {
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
        Assert.Throws[ArgumentOutOfRangeException](
            () -> OffscreenRenderOptions.FromPixels(100, 100, 1.0, default(Color), 0L)
        )
    }

    @Fact
    func WindowCaptureHelpersRoundTripPngAndImageSourceAndTrackDegradation() {
        let raw = []uint8{255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 128, 128, 128, 255,}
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
            if File.Exists(tempPath) {
                File.Delete(tempPath)
            }
        }

        Assert.Throws[ArgumentException](
            () -> {
                capture.SavePng("   ")
            }
        )
    }

    @Fact
    func WindowCaptureAsyncReturnsExplicitStatusBeforeOpenAndOnCancellation() {
        let window = Window{Title: "UnopenedCaptureAsync", Size: LayoutSize(160, 90)}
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
    func OffscreenRenderHandlesMultipleClippedHoistedShaderEffectsAndPrecedingBackdropLayer() {
        let created = OffscreenRenderSession.Create()
        if created.Status != OffscreenRenderStatus.Success || created.Session == nil {
            created.Session?.Dispose()
            return
        }
        using let session = created.Session!!
        let program = ShaderEffectProgram.LoadEmbedded("filtered_backdrop.goo-effect")
        let firstEffect = ShaderEffect(program)
        firstEffect.SetParameter(0, Vector4(0.0F, 0.0F, 4.0F, 0.0F))
        firstEffect.SetParameter(1, Vector4(0.0F, 0.0F, 1.0F, 1.0F))
        firstEffect.SetParameter(2, Vector4(1.0F, 1.0F, 0.0F, 0.0F))
        let secondEffect = ShaderEffect(program)
        secondEffect.SetParameter(0, Vector4(0.0F, 0.0F, 4.0F, 0.0F))
        secondEffect.SetParameter(1, Vector4(0.0F, 0.0F, 1.0F, 1.0F))
        secondEffect.SetParameter(2, Vector4(1.0F, 1.0F, 0.0F, 0.0F))
        let backdropEffect = ShaderEffect(program, true)
        backdropEffect.SetParameter(0, Vector4(0.0F, 0.0F, 4.0F, 0.0F))
        backdropEffect.SetParameter(1, Vector4(0.0F, 0.0F, 1.0F, 1.0F))
        backdropEffect.SetParameter(2, Vector4(1.0F, 1.0F, 0.0F, 0.0F))

        let root = HoistedClippedEffectsPage(backdropEffect, firstEffect, secondEffect)
        let options = OffscreenRenderOptions(LayoutSize(360, 120), 1.0, Color.Rgb(16, 20, 28))
        let pending = session.RenderAsync(root, options, CancellationToken.None)
        let timer = System.Diagnostics.Stopwatch.StartNew()
        while !pending.IsCompleted && timer.Elapsed < TimeSpan.FromSeconds(15) {
            session.Service()
            Thread.Sleep(1)
        }
        Assert.True(pending.IsCompleted)
        let rendered = pending.GetAwaiter().GetResult()
        Assert.Equal(OffscreenRenderStatus.Success, rendered.Status)
        Assert.NotNull(rendered.Capture)
        Assert.Equal(360, rendered.Capture!!.Width)
        Assert.Equal(120, rendered.Capture!!.Height)
    }
}

private class HoistedClippedEffectsPage : Cell {
    private let backdropEffect ShaderEffect
    private let firstEffect ShaderEffect
    private let secondEffect ShaderEffect

    internal init(backdrop ShaderEffect, first ShaderEffect, second ShaderEffect) {
        backdropEffect = backdrop
        firstEffect = first
        secondEffect = second
    }

    protected override func Build() Blob -> Row{
        Width: 360,
        Height: 120,
        Gap: 12,
        Padding: 12,
        Children: []Blob{
            Container{
                Width: 96,
                Height: 96,
                BorderRadius: 12,
                Overflow: Overflow.Hidden,
                ShaderEffect: backdropEffect,
                BackgroundColor: Color.Rgb(64, 128, 220),
            },
            Container{
                Width: 96,
                Height: 96,
                BorderRadius: 12,
                Overflow: Overflow.Hidden,
                ShaderEffect: firstEffect,
                BackgroundColor: Color.Rgb(220, 96, 64),
            },
            Container{
                Width: 96,
                Height: 96,
                BorderRadius: 12,
                Overflow: Overflow.Hidden,
                ShaderEffect: secondEffect,
                BackgroundColor: Color.Rgb(80, 200, 110),
            },
        },
    }
}

class OffscreenInlineAndSettleTests {
    @Fact
    func TextInlineBackgroundColorEmitsHighlightPixels() {
        let highlight = Color.Rgb(255, 220, 60)
        let text = Text("ab ", TextSpan("mark", Style{BackgroundColor: highlight}), " cd"){
            Width = 200,
            FontSize = 16,
            Color = Color.White,
        }
        let styleRange = Assert.Single(text.StyleRanges)
        Assert.Equal(highlight, styleRange.Style.BackgroundColor)

        let created = OffscreenRenderSession.CreateSoftware(CancellationToken.None)
        Assert.Equal(OffscreenRenderStatus.Success, created.Status)
        using let session = created.Session!!
        let rendered = session
            .RenderAsync(BuildCell(() -> text), OffscreenRenderOptions(LayoutSize(200, 120), 1.0, Color.Black))
            .GetAwaiter()
            .GetResult()
        Assert.Equal(OffscreenRenderStatus.Success, rendered.Status)
        let px = rendered.Capture!!.Pixels
        var foundHighlight = false
        var i = 0
        while i + 3 < px.Length {
            if Math.Abs(int32(px[i]) - int32(highlight.R)) <= 2
            && Math.Abs(int32(px[i + 1]) - int32(highlight.G)) <= 2
            && Math.Abs(int32(px[i + 2]) - int32(highlight.B)) <= 2
            && px[i + 3] >= uint8(250) {
                foundHighlight = true
                break
            }
            i += 4
        }
        Assert.True(foundHighlight, "Expected inline TextSpan BackgroundColor to emit a highlight rect.")
    }

    @Fact
    func OffscreenRenderOptionsSettleConvergesAndBoundsPasses() {
        let converging = SettlingCell(3)
        let w1 = Window{Size: LayoutSize(100, 100), Root: converging}
        try {
            w1.PrepareOffscreenPage(
                OffscreenRenderOptions(
                    LayoutSize(100, 100),
                    1.0,
                    Color.Black,
                    OffscreenRenderOptions.DefaultMaxBytes,
                    true
                )
            )
            Assert.Equal(3, converging.Builds)
            Assert.Equal("pass-3", w1.Tree!!.Content)
        } finally {
            w1.Close()
        }

        let unbounded = SettlingCell(100)
        let w2 = Window{Size: LayoutSize(100, 100), Root: unbounded}
        try {
            w2.PrepareOffscreenPage(
                OffscreenRenderOptions(
                    LayoutSize(100, 100),
                    1.0,
                    Color.Black,
                    OffscreenRenderOptions.DefaultMaxBytes,
                    true
                )
            )
            Assert.InRange(unbounded.Builds, 2, 33)
        } finally {
            w2.Close()
        }
    }
}

private class SettlingStepCell(parent SettlingCell, targetBuilds int32) : Cell[int32] {
    protected override func Build() Blob -> Text{Content: "pass-" + Props.ToString()}

    protected override func Mounted() {
        if parent.Builds < targetBuilds {
            let _ = Post(
                () -> {
                    parent.TriggerRebuild()
                }
            )
        }
    }
}

private class SettlingCell(targetBuilds int32) : Cell {
    internal var Builds int32
    internal func TriggerRebuild() {
        Rebuild()
    }

    protected override func Build() Blob {
        Builds++
        return Cell.Mount[int32, SettlingStepCell](
            Builds,
            () -> SettlingStepCell(this, targetBuilds),
            "step-" + Builds.ToString()
        )
    }
}
