# GPU surfaces

`GpuSurface` displays a texture that another GPU renderer owns. Goo imports the texture memory and samples it in place. Goo does not copy or convert pixels.

```gsharp
import Goo
import Goo.Embedding

func ShowFrames(window Window, producer Producer) GpuSurfaceSession? {
    guard let session = GpuSurfaceSession.Open(window) else { return nil }

    guard let texture = session.ImportVulkan(GpuVulkanTextureDescription{
        HandleKind: GpuTextureHandleKind.DmaBuf,
        Memory: producer.DmaBuf,
        Width: 1280,
        Height: 720,
        Format: 37,
        DrmModifier: producer.Modifier,
        Planes: producer.Planes,
    }) else {
        session.Dispose()
        return nil
    }

    session.Publish(texture, GpuSurfaceSync.AlreadyComplete(1), (release GpuSurfaceFrameRelease) -> {
        producer.Reuse(texture)
    })
    return session
}
```

Return the element from `Build`:

```gsharp
GpuSurface{Session: session, Fit: ContentFit.Contain}
```

`GpuSurfaceSession.Open` returns `nil` when the window is closed or does not render with Vulkan.

Create the session and import textures on the window UI thread. Keep the session and textures in app state, not in `Build`. `Publish` can run on any thread. Goo calls `released`, `FrameSampled` and `Invalidated` on the UI thread.

## Producer contract

| The producer must | Detail |
| --- | --- |
| Render to an exportable texture | 2D, one mip level, one array layer, one sample. |
| Use the same GPU as the window | Compare `session.DeviceUuid` and `session.DriverUuid`. `OpaqueFd` and `OpaqueWin32` imports require both. |
| Keep a ring of textures | A texture holds one published frame. Publish it again only after its `released` callback. Keep three or more textures. |
| Finish or signal its GPU work | Publish with a completion handle, or with `AlreadyComplete` after the work is complete. |
| Release ownership of the texture | Publish in layout `GENERAL` or `SHADER_READ_ONLY_OPTIMAL`, released to queue family `EXTERNAL` or `FOREIGN`. Goo returns the texture in the same layout. |
| Output display-ready pixels | sRGB-encoded 8-bit RGBA or BGRA. Alpha is premultiplied or opaque. |

Goo duplicates memory and synchronization handles. The caller keeps and closes its own handles.

## Formats

| `GpuVulkanTextureDescription.Format` | Value | `ImportVulkan` |
| --- | --- | --- |
| `VK_FORMAT_R8G8B8A8_UNORM` | 37 | All handle kinds. |
| `VK_FORMAT_B8G8R8A8_UNORM` | 44 | All handle kinds. |
| `VK_FORMAT_R8G8B8A8_SRGB` | 43 | `DmaBuf` without conditions. Other handle kinds need the mutable format flag. |
| `VK_FORMAT_B8G8R8A8_SRGB` | 50 | Same as 43. |

Goo samples the stored bytes as sRGB-encoded values for all four formats. An SRGB render target stores the same bytes that Goo expects, so it needs no copy.

- For an SRGB image that is not a DMA-BUF, create the image with `VK_IMAGE_CREATE_MUTABLE_FORMAT_BIT` and a `VkImageFormatListCreateInfo` that lists the SRGB format, then its UNORM format. Set `ImageCreateFlags` to 8.
- Blending into an SRGB target stores linear premultiplied color. Translucent pixels then show lighter than the same content from a UNORM target. Use `GpuSurfaceAlphaMode.Opaque` or a UNORM target when translucent edges must be exact.
- Other formats are not supported. `ImportVulkan` returns `nil` for them.
- Metal and Android imports accept 8-bit RGBA and BGRA UNORM textures.

Ask the session before the producer allocates:

```gsharp
let support = session.QueryFormat(GpuTextureHandleKind.DmaBuf, 43)
if support.IsSupported {
    producer.Allocate(support.DrmModifiers)
}
```

`DrmModifiers` lists each DRM format modifier that Goo can import and sample with linear filtering. Allocate with one of them. Import rejects a modifier that is not in the list. The list is empty for other handle kinds. For `OpaqueFd` and the Windows handle kinds, the query checks sampled usage only. `ImportVulkan` checks the exact usage and flags.

| Handle kind | Platform | Import method |
| --- | --- | --- |
| `OpaqueFd`, `DmaBuf` | Linux | `ImportVulkan` |
| `OpaqueWin32`, `D3D11TextureNt`, `D3D12Resource` | Windows | `ImportVulkan` |
| `MTLTexture`, `IOSurface` | macOS | `ImportMetalTexture`, `ImportMetalIoSurface` |
| `AHardwareBuffer` | Android | `ImportAndroidHardwareBuffer` |

## Publishing frames

`GpuSurfaceFrame` selects the visible pixels of one publication.

| Field | Use |
| --- | --- |
| `X`, `Y`, `Width`, `Height` | Crop in texture pixels. Zero `Width` or `Height` uses the rest of the texture. |
| `Orientation` | EXIF orientation 1 through 8. Zero means upright. |
| `AlphaMode` | `Premultiplied` or `Opaque`. `Opaque` ignores the stored alpha. |

| `GpuSurfaceSyncKind` | Handle |
| --- | --- |
| `AlreadyComplete` | None. The producer GPU work is complete before `Publish`. |
| `SyncFd` | Linux sync file. Set `Timeline` to false and `Value` to 0. |
| `OpaqueFdSemaphore`, `OpaqueWin32Semaphore` | Vulkan timeline semaphore. Set `Timeline` to true and `Value` to the completion value. |
| `D3D12Fence` | Direct3D 12 shared fence. Set `Timeline` to true and `Value` to the fence value. |
| `MetalSharedEvent` | `MTLSharedEvent` pointer. Set `Timeline` to true and `Value` to the signaled value. |

Goo shows a frame after its completion handle signals. A newer publication replaces a frame that Goo has not shown yet.

| `GpuSurfaceFrameRelease` property | Meaning |
| --- | --- |
| `WasSampled` | True when Goo sampled the frame and finished its GPU reads. False when a newer frame replaced it first, the session or window closed, or the graphics device was lost. |
| `ReleaseSync`, `Value` | The completion handle and value, when the frame ended before the handle signaled. Wait for it before you reuse the texture, then dispose it. Otherwise `nil` and 0. |

`Publish` returns `true` when Goo accepts the frame, and then calls `released` exactly once. It returns `false` without calling `released` when the texture still holds a frame, 64 published frames are not released yet, the session or texture is closed, or the completion handle is not supported.

## Display

| `GpuSurface` property | Effect |
| --- | --- |
| `Fit` | `Contain` by default. `Fill`, `Cover` and `None` match `Image.Fit`. |
| `PixelsPerUnit` | Frame pixels per layout unit, 1 by default. Sets the natural size and the size that `Fit: ContentFit.None` draws. |
| `Sampling` | `Linear` by default. `Nearest` keeps hard pixel edges when the frame is scaled. |
| `Fallback` | Content shown while the session is missing, closed or has no ready frame. |

For one frame pixel per device pixel, set `PixelsPerUnit` to `Window.PixelScale` and use `Fit: ContentFit.None`. The natural size follows the crop and orientation of the current frame.

A new frame repaints the surface without rebuilding the Cell.

## Pacing

A producer that publishes faster than the window draws wastes GPU work: Goo drops the frames it did not show.

```gsharp
session.FrameSampled += () -> { producer.RequestFrame() }
```

`FrameSampled` is raised once for each published frame, after the first rendered frame that samples it. Subscribe before the first `Publish`. Publish the first frame without waiting. Then publish one frame for each event. When no texture is free at an event, publish after the next `released` callback. The producer follows the window frame rate. It stops while no visible `GpuSurface` draws the session and continues when one draws again.

A handler runs on the UI thread. Signal the producer thread and return.

## Lifetime

- Dispose the session to release all imports. Dispose a texture to stop new publications of it. Goo keeps the storage alive until the last frame that uses it is released.
- `Clear` removes the displayed and pending frames and keeps the session open.
- `Invalidated` is raised once when the session closes or the device is lost. When `session.IsDeviceLost` is true, create a new session and import the textures again. Imports do not survive a device change.
- A session holds at most 64 imported textures.

## Convert in the producer

`GpuSurface` does not convert color. Convert these in the producer, in one pass, before `Publish`:

| Content | Convert to |
| --- | --- |
| Video in YUV formats (NV12, P010) | 8-bit RGBA. |
| HDR or wide-gamut targets (RGBA16F, 10-bit) | sRGB-encoded 8-bit RGBA after tone mapping. |
| Straight alpha | Premultiplied alpha. |
| Multisampled targets | A resolved single-sample texture. |
