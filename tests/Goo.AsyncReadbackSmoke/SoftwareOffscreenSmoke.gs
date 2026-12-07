package GooAsyncReadbackSmoke

import Goo
import System
import System.Threading.Tasks

internal sealed class SoftwareOffscreenSmokeCell : Cell {
    override func Build() Blob ->
        Container{Width: Percent(100), Height: Percent(100), BackgroundColor: Color.Rgba(48, 112, 192, 128)}
}

func CheckSoftwareOffscreen(pending Task[OffscreenRenderResult], width uint32) {
    Require(pending.IsCompletedSuccessfully, "Software offscreen render did not complete synchronously")
    let result = pending.GetAwaiter().GetResult()
    Require(result.Status == OffscreenRenderStatus.Success, "Software offscreen render: ${result.Status} ${result.Error}")
    let capture = result.Capture ?? throw InvalidOperationException("Software offscreen render returned no pixels")
    Require(capture.Width == width && capture.Height == width && capture.RowBytes == width * 4u
        && uint32(capture.Pixels.Length) == width * capture.RowBytes, "Software offscreen dimensions are incorrect")
    Require(capture.Premultiplied && capture.SrgbEncoded && capture.OriginTopLeft,
        "Software offscreen capture format differs from Vulkan")
    let center = int32(width / 2u * capture.RowBytes + width / 2u * 4u)
    Require(capture.Pixels[center] == uint8(24) && capture.Pixels[center + 1] == uint8(56)
        && capture.Pixels[center + 2] == uint8(96) && capture.Pixels[center + 3] == uint8(128),
        "Software offscreen center pixel is not the premultiplied root color")
}

func RunSoftwareOffscreenSmoke() {
    Application.Renderer = RendererPreference.Software
    let size = LayoutSize(64, 64)
    let normal = OffscreenRenderOptions(size)
    let scaled = OffscreenRenderOptions(size, 2.0)
    let standalone = OffscreenRenderSession.Create()
    using let session = standalone.Session ?? throw InvalidOperationException(standalone.Error)
    CheckSoftwareOffscreen(session.RenderAsync(SoftwareOffscreenSmokeCell{}, normal), 64u)
    CheckSoftwareOffscreen(session.RenderAsync(SoftwareOffscreenSmokeCell{}, scaled), 128u)
    session.Service()

    let window = Window{Title: "Software offscreen render", Size: size, Root: Cell{}}.Open()
    try {
        CheckSoftwareOffscreen(window.RenderOffscreenAsync(SoftwareOffscreenSmokeCell{}, normal), 64u)
        let fromWindow = window.CreateOffscreenSession()
        using let linked = fromWindow.Session ?? throw InvalidOperationException(fromWindow.Error)
        CheckSoftwareOffscreen(linked.RenderAsync(SoftwareOffscreenSmokeCell{}, scaled), 128u)
    } finally { window.Close() }
    Console.WriteLine("software-offscreen: session=ok window=ok")
}
