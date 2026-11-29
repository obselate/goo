# Images API

Source: [`Goo/Images`](https://github.com/obselate/goo/tree/main/Goo/Images)

See [image loading](../images.md) and [owned sources](tree.md#owned-image-sources).

## `Assets`


Resolves embedded assets before files beside the application. Results are not cached.

### `Open(System.Reflection.Assembly,string)`

Opens a manifest resource, then a file under AppContext.BaseDirectory. Both slash forms are accepted. The caller disposes the stream. Rooted names and parent segments throw ArgumentException.

### `ReadAllBytes(System.Reflection.Assembly,string)`

Reads an application-relative resource or file. Both slash forms are accepted. Rooted names and parent segments throw ArgumentException.

## `AsyncImageSource`


Shares a deferred image across mounted leases. Keep this source in a field or model. Keeping the source in a Cell field makes that Cell rebuild after every callback.

### `ContentChanged`

Never raised. Completion is delivered through each lease.

### `new(System.Func{System.Threading.CancellationToken,System.Threading.Tasks.Task{ImageSource}})`

Creates a source whose Task-returning loader runs off the UI thread. The source owns the returned image. The last pending lease cancels the load.

### `Acquire`

Acquires the shared result or starts a load. Failed loads can be retried.

### `Dispose`

Cancels pending work and releases the cached image. Existing completed leases stay valid.

### `ContentVersion`

Gets the fixed version of this source.

## `ImageAssetResult`


Contains an independently disposable image owner and its selected density on success.

### `Detail`

Gets a bounded failure explanation, or an empty string.

### `PixelsPerUnit`

Gets the selected density. Assign it with Source to Image.PixelsPerUnit.

### `Source`

Gets the owned source on success, otherwise nil.

### `Status`

Gets the load outcome.

## `ImageAssetStatus`


Distinguishes a loaded variant from unavailable metrics, cancellation and file or decoder failures.

### Values

- `Success`
- `NotReady`
- `NotFound`
- `InvalidData`
- `LimitExceeded`
- `Unsupported`
- `Cancelled`
- `Failed`

## `ImageColorProfile`


Converts consumer-decoded straight RGBA samples from bounded ICC profiles to SDR sRGB.

### `ToSrgb(System.ReadOnlyMemory{System.Byte},System.Span{System.Byte},bool,System.Threading.CancellationToken)`

Converts straight RGBA8 samples in place before ImageSource.Transfer or alpha premultiplication. Alpha bytes are unchanged. Failed or cancelled output must not be published.

- `profile`: The complete ICC v2/v4 profile, at most 4 MiB.
- `straightRgba`: The nonempty RGBA8 buffer. Its length must be divisible by four.
- `gray`: True for original gray samples replicated into the RGB channels.
- `cancellationToken`: Cancels conversion before publication.

Returns: Success, InvalidData, Unsupported for LUT or incompatible profiles, or Cancelled.

## `ImageDecodeLimits`


Sets the size limits for one image decode.

### `new`

Initializes the default limits.

### `Default`

Gets the default limits.

### `MaxDecodedBytes`

Gets the maximum size in bytes of the RGBA pixels that the decode keeps. The default is 64 MiB. For a thumbnail, this limit applies to the reduced pixels and not to the source.

### `MaxEncodedBytes`

Gets the maximum encoded input size in bytes. The default is 16 MiB.

### `MaxPixelsPerSide`

Gets the maximum source width and height in pixels. The default is 8192.

## `ImageDecodeResult`


Contains the owned image on success and a bounded explanation on failure.

### `Detail`

Gets a bounded failure explanation, or an empty string on success.

### `Source`

Gets the independently disposable source on success, otherwise nil.

### `Status`

Gets the decode outcome.

## `ImageDecodeStatus`


Describes a strict image decode outcome without hiding unsupported color profiles.

### Values

- `Success`
- `InvalidData`
- `LimitExceeded`
- `Unsupported`
- `Cancelled`

## `ImageLimitException`


Reports an image that exceeds an ImageDecodeLimits value.

### `Height`

Gets the source pixel height, or 0 when the limit was exceeded before the header gave it.

### `Width`

Gets the source pixel width, or 0 when the limit was exceeded before the header gave it.

## `ImageSource`


Owns one immutable premultiplied RGBA image resource.

### `ContentChanged`

Never raised by immutable ImageSource. Satisfies ImageSourceProvider.

### `new(int32,int32,System.Byte[])`

Copies exactly Width times Height premultiplied RGBA pixels into an owned image.

- `width`: The positive pixel width.
- `height`: The positive pixel height.
- `pixels`: The row-major premultiplied RGBA pixels.

### `Acquire`

Creates an already-completed binding that retains this source until release.

Returns: The completed binding for this source.

### `CopyPixels(System.Span{System.Byte})`

Copies Width times Height times four bytes of row-major premultiplied RGBA pixels. The copy is synchronous and can run outside the UI thread.

- `destination`: The buffer to receive the pixels. Extra bytes are left unchanged.

### `Decode(System.IO.Stream)`

Decodes from the stream's current position and leaves the stream open. Uses the same limits and synchronous decoding as the encoded-byte overload.

### `Decode(System.IO.Stream,ImageDecodeLimits,System.Threading.CancellationToken)`

Decodes a stream with the given limits and leaves the stream open.

### `Decode(System.IO.Stream,System.Threading.CancellationToken)`

Decodes a stream with cancellation between reads and during validation. Leaves the stream open, including on cancellation or decoding failure.

### `Decode(System.ReadOnlyMemory{System.Byte})`

Decodes PNG, JPEG, or the first frame of GIF or WebP into an owned premultiplied RGBA source. PNG and JPEG EXIF orientation is applied. Color-profile metadata is not converted. The default ImageDecodeLimits apply. An image that exceeds a limit throws ImageLimitException. Decoding is synchronous. Call from a worker when loading outside the UI thread.

### `Decode(System.ReadOnlyMemory{System.Byte},ImageDecodeLimits,System.Threading.CancellationToken)`

Decodes encoded bytes with the given limits.

### `Decode(System.ReadOnlyMemory{System.Byte},System.Threading.CancellationToken)`

Decodes encoded bytes with cancellation during validation and before publication.

### `DecodeColorManaged(System.ReadOnlyMemory{System.Byte},ImageDecodeLimits,System.Threading.CancellationToken)`

Decodes PNG or JPEG with embedded RGB matrix/TRC or gray ICC profiles converted to SDR sRGB. Applies EXIF orientation. LUT and CMYK profiles return Unsupported. Files without an embedded profile use sRGB. Existing Decode overloads keep their sRGB assumption.

- `encoded`: The complete bounded encoded image.
- `limits`: The encoded and decoded image limits.
- `cancellationToken`: Cancels validation, color conversion and publication.

Returns: An owned source on success or an explicit failure status.

### `Dispose`

Releases this source's owner reference. Existing mounted leases stay valid.

### `EncodePng`

Encodes this source as owned PNG bytes with straight RGBA pixels. Encoding is synchronous and can run outside the UI thread.

Returns: The encoded PNG bytes.

### `LoadThumbnail(System.IO.Stream,int32,int32)`

Decodes a bounded thumbnail from the stream's current position and leaves the stream open. Applies EXIF orientation and never upscales the image.

### `LoadThumbnail(System.IO.Stream,int32,int32,ImageDecodeLimits,System.Threading.CancellationToken)`

Decodes a bounded thumbnail with the given limits and leaves the stream open. The decoded-byte limit applies to the reduced pixels.

### `LoadThumbnail(System.IO.Stream,int32,int32,System.Threading.CancellationToken)`

Decodes a bounded thumbnail with cancellation and the default limits. Leaves the stream open.

### `LoadThumbnail(System.ReadOnlyMemory{System.Byte},int32,int32)`

Decodes a bounded thumbnail from PNG, JPEG, or the first frame of GIF or WebP. Applies EXIF orientation and never upscales the image.

### `LoadThumbnail(System.ReadOnlyMemory{System.Byte},int32,int32,ImageDecodeLimits,System.Threading.CancellationToken)`

Decodes a bounded thumbnail with the given limits. The decoded-byte limit applies to the reduced pixels.

### `LoadThumbnail(System.ReadOnlyMemory{System.Byte},int32,int32,System.Threading.CancellationToken)`

Decodes a bounded thumbnail with cancellation and the default limits.

### `LoadThumbnail(string,int32,int32)`

Loads a local PNG, JPEG, or the first frame of GIF or WebP as an owned bounded thumbnail. The image applies EXIF orientation, keeps its displayed aspect ratio, never grows, and retains only reduced pixels. This synchronous operation belongs on a worker outside the UI thread.

### `LoadThumbnail(string,int32,int32,ImageDecodeLimits,System.Threading.CancellationToken)`

Loads a bounded thumbnail with the given limits.

### `LoadThumbnail(string,int32,int32,System.Threading.CancellationToken)`

Loads a bounded thumbnail with cancellation during reading, validation, and resampling. The default ImageDecodeLimits apply. The decoded-byte limit applies to the reduced pixels.

### `Transfer(int32,int32,System.Byte[],System.Action)`

Creates an immutable source by taking ownership of an exact pixel buffer.

- `width`: The positive pixel width.
- `height`: The positive pixel height.
- `pixels`: The exact row-major premultiplied RGBA buffer transferred to Goo.
- `released`: Called exactly once after Goo can no longer read the transferred array.

Returns: The owned image source.

### `ContentVersion`

Gets the current image content version.

### `Height`

Gets this immutable source's pixel height.

### `IsDisposed`

Gets whether this source has released its owner reference.

### `Width`

Gets this immutable source's pixel width.

## `ImageSourceCache`


Loads local PNG, JPEG, GIF, and WebP assets outside painting and shares immutable decoded pixels. Each result is an independently disposable owner. Mounted leases survive both result and cache disposal. Cache-only entries can be evicted in least-recently-used order. A later load decodes an evicted path again and can read changed file content.

### `new(int32,int32,ImageDecodeLimits)`

Creates a cache bounded by decoded RGBA bytes and unique paths. Limits must be positive; the default budget is 64 MiB and 128 paths. Each load uses the given decode limits, or the default limits when none are given.

### `Dispose`

Cancels queued/in-flight loads and releases cached owners. Existing returned sources and mounted leases remain valid. Repeated disposal is harmless.

### `LoadAsync(string)`

Loads a local raster image and returns an owned source for Image.Source. Only the first frame is loaded. File, decoding, unsupported-format, and capacity errors fault the task.

### `LoadAsync(string,System.Threading.CancellationToken)`

Loads a local raster image with cancellation before reading, during validation, and before publication. Cancellation affects only this caller. Concurrent loads serialize decoding and reuse completed paths; failed loads can be retried.

## `ImageSourceLease`


Owns one provider result while it is mounted by Goo.

### `Released`

Raised synchronously once when Goo releases this binding.

### `new`

Creates a pending provider binding.

### `Complete(ImageSource)`

Completes this binding with a retained source resource.

- `source`: The source whose image the binding retains.

Returns: False when this binding was already completed or released.

### `Dispose`

Releases the retained result and notifies the provider.

### `Fail`

Completes this binding as a failure.

Returns: False when this binding was already completed or released.

### `IsComplete`

Gets whether the provider completed this binding.

### `IsDisposed`

Gets whether Goo released this binding.

### `IsFailed`

Gets whether this binding completed without an image.

## `ImageSourceProvider`


Supplies one image binding when a Goo element mounts.

### `ContentChanged`

Occurs when provider-backed image content changes.

### `Acquire`

Creates the lease Goo owns and disposes for one mounted element.

### `ContentVersion`

Gets the content version used to invalidate mounted image bindings.

## `ImageVariant`


Identifies one local image and the number of source pixels per logical unit.

### `new(string,float64)`

Creates a variant such as logo@2x.png with density 2.

- `path`: The local file path.
- `pixelsPerUnit`: The source pixels per logical unit.

### `Path`

Gets the local image path.

### `PixelsPerUnit`

Gets the positive finite source pixel density.

## `ImageVariants`


Selects and caches explicit local raster variants from stable window metrics.

### `new(System.Collections.Generic.IReadOnlyList{Images.ImageVariant},ImageDecodeLimits)`

Creates a family whose filenames may include @1.5x, @2x or @3x. Every variant must have the same logical size. The caller supplies filenames and densities.

- `variants`: Up to 64 variants with distinct densities.
- `limits`: The image decode limits, or the defaults.

### `Dispose`

Releases cached owners and cancels pending loads. Returned sources and mounted leases stay valid.

### `LoadAsync(WindowMetrics,System.Threading.CancellationToken)`

Loads the smallest density at least as large as the effective window scale, else the largest. Repeated selections reuse decoded pixels. Concurrent calls return independent owners.

- `metrics`: The current Window.MetricsChanged snapshot, including UiScale.
- `cancellationToken`: Cancels only this load.

Returns: The owned selected image and density, or an explicit failure status.
