package Goo

import System
import System.Numerics
import System.Runtime.InteropServices

internal sealed class SoftwareOffscreenContext : IDisposable {
    private let compiler VulkanSceneCompiler = VulkanSceneCompiler()
    private let atlases VulkanTextAtlasSet = VulkanTextAtlasSet(1048576uL)
    private let text VulkanTextScene
    private let images SoftwareImageScene = SoftwareImageScene()
    private let rasterizer SoftwareSceneRasterizer = SoftwareSceneRasterizer()
    private var disposed bool

    internal init() {
        text = VulkanTextScene(atlases, VulkanColorGlyphAtlas(nativeBudgetBytes: 32uL * 1024uL * 1024uL, deferOfflineUploads: false))
        text.CacheAtNode = false
        compiler.SetImageScene(images)
        compiler.SetTextScene(text)
    }

    internal func Render(root Node?, options OffscreenRenderOptions, out skippedDraws int32) []uint8 {
        if disposed { throw ObjectDisposedException("SoftwareOffscreenContext") }
        validateOffscreenOptions(options)
        let width = checked(int32(options.PixelWidth))
        let height = checked(int32(options.PixelHeight))
        if int64(width) * height > options.MaxBytes / 4 {
            throw ArgumentOutOfRangeException("options", "Pixel buffer exceeds MaxBytes")
        }

        let scale = Vector2(float32(width / options.Size.Width), float32(height / options.Size.Height))
        text.BeginCompile(uint64.MaxValue, scale.Y)
        try {
            compiler.Compile(root, options.Background, float32(options.Size.Width), float32(options.Size.Height))
            images.CollectDisposed()
            VulkanWindowTarget.ScaleSceneFrame(compiler.Frame, scale.X, scale.Y)

            let bytes = [checked(width * height * 4)]uint8
            let pixelCount = width * height
            let region = VulkanDamageRegion{Width: width, Height: height}
            rasterizer.Rasterize(compiler.Frame, text, atlases, scale,
                SoftwarePixelBuffer.FromBytes(bytes, pixelCount), width, height, region, images)
            skippedDraws = rasterizer.SkippedDraws
            SoftwarePixelOps.SwizzleBgraToRgbaInPlace(bytes.AsSpan())
            return bytes
        } finally {
            text.ClearEphemeralSegments()
        }
    }

    public func Dispose() {
        if disposed { return }
        disposed = true
        images.Clear()
        try { rasterizer.Dispose() } finally { atlases.Dispose() }
    }
}

internal class SoftwareOffscreenRenderer {
    shared {
        internal func Render(root Node?, options OffscreenRenderOptions) []uint8 -> Render(root, options, out _)

        internal func Render(root Node?, options OffscreenRenderOptions, out skippedDraws int32) []uint8 {
            using let context = SoftwareOffscreenContext()
            return context.Render(root, options, out skippedDraws)
        }
    }
}
