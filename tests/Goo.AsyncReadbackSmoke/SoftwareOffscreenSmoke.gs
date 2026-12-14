package GooAsyncReadbackSmoke

import Goo
import System
import System.Threading.Tasks

internal sealed class SoftwareOffscreenSmokeCell : Cell {
    protected override func Build() Blob ->
        Container{Width: Length.Percent(100), Height: Length.Percent(100), BackgroundColor: Color.Rgba(48, 112, 192, 128)}
}

func CheckSoftwareOffscreen(pending Task[WindowCapture?], width uint32) {
    Require(pending.IsCompletedSuccessfully, "Software offscreen render did not complete synchronously")
    let capture = pending.GetAwaiter().GetResult() ?? throw InvalidOperationException("Software offscreen render returned no pixels")
    let expected = int32(width)
    Require(capture.Width == expected && capture.Height == expected && capture.RowBytes == expected * 4
        && capture.Pixels.Length == expected * capture.RowBytes, "Software offscreen dimensions are incorrect")
    let center = expected / 2 * capture.RowBytes + expected / 2 * 4
    Require(capture.Pixels[center] == uint8(24) && capture.Pixels[center + 1] == uint8(56)
        && capture.Pixels[center + 2] == uint8(96) && capture.Pixels[center + 3] == uint8(128),
        "Software offscreen center pixel is not the premultiplied root color")
}

func RunSoftwareOffscreenSmoke() {
    Application.Renderer = RendererPreference.Software
    let size = LayoutSize(64, 64)
    let normal = OffscreenRenderOptions(size)
    let scaled = OffscreenRenderOptions(size, 2.0)
    using let session = OffscreenRenderSession.Create() ?? throw InvalidOperationException("Software offscreen session failed")
    CheckSoftwareOffscreen(session.RenderAsync(SoftwareOffscreenSmokeCell{}, normal), 64u)
    CheckSoftwareOffscreen(session.RenderAsync(SoftwareOffscreenSmokeCell{}, scaled), 128u)
    session.Service()

    let window = Window{Title: "Software offscreen render", Size: size, Root: EmptySmokeCell{}}.Open()
    try {
        CheckSoftwareOffscreen(OffscreenRenderSession.RenderAsync(window, SoftwareOffscreenSmokeCell{}, normal), 64u)
        using let linked = OffscreenRenderSession.Open(window) ?? throw InvalidOperationException("Window offscreen session failed")
        CheckSoftwareOffscreen(linked.RenderAsync(SoftwareOffscreenSmokeCell{}, scaled), 128u)
    } finally { window.Close() }
    Console.WriteLine("software-offscreen: session=ok window=ok")
}
