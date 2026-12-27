# Raster images

```gsharp
using let logo = ImageSource.FromFile(Path.Combine(AppContext.BaseDirectory, "Assets/logo.png"))
Image{Source: logo, Width: 64, Height: 64, Fit: ContentFit.Contain}
```

Load before building the UI, or use `ImageSource.FromAsync(loader)` for deferred background loading. Retain the source in app state and dispose caller-owned sources when done. For manual background loads, run work off the UI thread and publish through `Cell.Post` or `Application.Post`. Never load or decode in `Build`, painting, or input handlers.

Copy assets with `<GooAsset Include="Assets/**" />` and load via `Assets.Open(name)` or `ImageSource.FromFile` / `FromStream` / `FromBytes` / `FromAsync`.

## Formats and limits

| Input | Support |
| --- | --- |
| PNG | Grayscale, RGB, indexed, grayscale-alpha and RGBA, standard bit depths and Adam7. First image only. |
| JPEG | 8-bit grayscale, RGB/YCbCr and CMYK/YCCK, baseline or progressive, at most 64 scans. Opaque alpha. |
| WebP | Lossy and lossless, with alpha. First frame of animated files. |
| GIF87a/GIF89a | First frame on the logical screen, transparency and interlacing. At most 1024 frames. No animation playback. |
| Orientation | PNG eXIf, JPEG EXIF, and WebP EXIF, including mirrors. Bounds use displayed orientation. Invalid or duplicate metadata is ignored. |
| Pixels | Premultiplied RGBA8. `ImageDecodeOptions` defaults `ColorManaged = true`, converting supported embedded ICC profiles to sRGB before premultiplication. |
| Other formats | `NotSupportedException`. A consumer decoder can create an `ImageSource` or `DynamicImageSource`. |

Default decode limits are 16 MiB encoded, 8192 pixels per dimension and 64 MiB decoded. Pass `ImageDecodeOptions` to change limits, color management, or `TargetWidth` / `TargetHeight` thumbnail downscaling. Exceeding a limit throws `ImageLimitException : IOException` (with `Width` and `Height`).

## Owned pixels and dynamic sources

`Image.Source` and `Style.BackgroundImageSource` accept `ImageSource` (including `DynamicImageSource : ImageSource`).

| API | Ownership |
| --- | --- |
| `ImageSource(width, height, pixels)` | Copies exactly `width * height * 4` row-major premultiplied RGBA bytes. Dimensions must be positive. |
| `ImageSource.Transfer(width, height, pixels, released)` | Adopts the validated buffer. Do not read, write or reuse it until `released` runs. Rejected arguments leave ownership with the caller and do not call `released`. |
| `ImageSource.FromAsync(loader)` | Runs an async loader (`Func[CancellationToken, Task[ImageSource]]`) on mount and cancels if unmounted or replaced before completion. `Image.OnLoadFailed` gets the exception of a failed loader. |
| `DynamicImageSource(initial, takeOwnership = false)` | Publishes mutable frames over time via `Publish(source, takeOwnership = false)`. Borrows `source` by default; pass `takeOwnership: true` only when transferring ownership of a temporary `ImageSource`. After `Dispose`, `Publish` returns `false`. |

Disposing a source releases its owner reference while mounted GPU uploads remain safe. The transfer callback runs exactly once after Goo can no longer read the buffer.

## Decode, thumbnails, and image transforms

```gsharp
using let source = ImageSource.FromBytes(encodedBytes)
using let thumbnail = ImageSource.FromFile(path, ImageDecodeOptions{TargetWidth: 320, TargetHeight: 240})
```

- `FromBytes`, `FromFile`, `FromStream`, and `TryDecode` accept `ImageDecodeOptions` (and leave caller-owned streams open). `ImageSource` also provides `Crop`, `Resize`, `CopyStraightPixels`, `EncodePng`, and `SavePng`. The caller owns returned sources.
- `TargetWidth` and `TargetHeight` preserve aspect ratio, never enlarge, and area-filter premultiplied RGBA.

## Raster density

```gsharp
Image{Source: logo2x, PixelsPerUnit: 2, Fit: ContentFit.None}
```

A 128-by-64 source at density 2 measures 64-by-32 layout units. `ContentFit.None` uses that size. Other fit modes keep their normal behavior.

## GPU memory pressure

An image can stay missing until GPU memory frees or headroom grows. A frame that fails allocation can stop automatic rendering until input, a rebuild or a render request. Goo does not crash. Diagnostics count refusals and failures.

## Embedded color profiles

```gsharp
let options = ImageDecodeOptions{ ColorManaged: true, StrictColorProfile: true }
if let source = ImageSource.TryDecode(bytes, options, token) {
    using let owned = source
    Image{Source: owned, Width: 240, Height: 160}
}
```

| Profile | Behavior |
| --- | --- |
| PNG iCCP, JPEG APP2, or WebP ICCP RGB matrix/TRC and gray ICC v2/v4 | Converts to SDR sRGB before premultiplication, with relative colorimetric intent. Parametric and sampled curves are supported. |
| LUT, CMYK or unsupported class | Rejected when `StrictColorProfile` is true. |
| No ICC profile | Assumes sRGB. PNG gamma/chromaticity tags do not create a profile. |

The uncompressed profile limit is 4 MiB. JPEG ICC fragments can arrive in any order. Core includes no AVIF codec or global decoder registry; external decoders can construct `ImageSource` or `DynamicImageSource` directly.
