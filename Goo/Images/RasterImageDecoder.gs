package Goo

import System
import System.Diagnostics
import System.IO
import System.Runtime.InteropServices
import System.Threading

internal data struct RasterDecodeBounds {
  var Options ImageDecodeOptions
  var MaxWidth int32
  var MaxHeight int32
}

internal unsafe partial class RasterImageDecoder {
  shared {
    private const MaxIconEdge uint32 = 1024u
    private let signature []uint8 = []uint8{137, 80, 78, 71, 13, 10, 26, 10}
    private let jpegIccSignature []uint8 = []uint8{
      uint8('I'), uint8('C'), uint8('C'), uint8('_'), uint8('P'), uint8('R'),
      uint8('O'), uint8('F'), uint8('I'), uint8('L'), uint8('E'), 0
    }
    private let crcTable []uint32 = CreateCrcTable()

    private func IsIccSignature(bytes ReadOnlySpan[uint8]) bool -> bytes.SequenceEqual(jpegIccSignature)

    internal func Load(path string, options ImageDecodeOptions, token CancellationToken) ImageSource {
      guard let recorder = FrameRecorder.Current else {
        using let file = File.OpenRead(path)
        return Load(file, options, token)
      }
      let start = Stopwatch.GetTimestamp()
      var completed = false
      try {
        using let file = File.OpenRead(path)
        let image = Load(file, options, token)
        if !Object.ReferenceEquals(FrameRecorder.Current, recorder) {
          completed = true
          return image
        }
        let end = Stopwatch.GetTimestamp()
        let id = image.ProfileIdentity(recorder)
        let name = Path.GetFileName(path)
        recorder.Publish(FrameTraceRecord{Kind: FrameTraceKind.Metadata,
          Ticks: end - recorder.Origin, ResourceId: id, ResourceKind: int32(FrameResourceKind.ImageSource),
          Name: if name.Length > 128 { name.Substring(0, 128) } else { name }, Source: "resource.name"})
        recorder.ResourceDuration(FrameResourceKind.ImageSource, id, "image.load", start, end: end)
        completed = true
        return image
      } finally {
        if !completed { recorder.ResourceDuration(FrameResourceKind.ImageSource, 0uL, "image.load", start, result: if token.IsCancellationRequested { -2 } else { -1 }) }
      }
    }

    internal func LoadThumbnail(path string, maxWidth int32, maxHeight int32,
      options ImageDecodeOptions, token CancellationToken) ImageSource {
        token.ThrowIfCancellationRequested()
        using let file = File.OpenRead(path)
        return LoadThumbnail(file, maxWidth, maxHeight, options, token)
      }

    internal func LoadThumbnail(stream Stream, maxWidth int32, maxHeight int32,
      options ImageDecodeOptions, token CancellationToken) ImageSource ->
    Load(stream, RasterDecodeBounds{ Options: options, MaxWidth: maxWidth, MaxHeight: maxHeight }, token)

    internal func LoadThumbnail(encoded ReadOnlyMemory[uint8], maxWidth int32, maxHeight int32,
      options ImageDecodeOptions, token CancellationToken) ImageSource {
        token.ThrowIfCancellationRequested()
        return DecodeCore(encoded.Span,
          RasterDecodeBounds{ Options: options, MaxWidth: maxWidth, MaxHeight: maxHeight }, token)
      }

    internal func Load(stream Stream, options ImageDecodeOptions, token CancellationToken) ImageSource ->
    Load(stream, boundsFromOptions(options), token)

    private func boundsFromOptions(options ImageDecodeOptions) RasterDecodeBounds ->
      RasterDecodeBounds{
        Options: options,
        MaxWidth: options.TargetWidth ?? 0,
        MaxHeight: options.TargetHeight ?? 0,
      }

    private func EncodedLimit(options ImageDecodeOptions) ImageLimitException ->
    ImageLimitException("Encoded image exceeds " + options.MaxEncodedBytes.ToString() + " bytes", 0, 0)

    private func Load(stream Stream, bounds RasterDecodeBounds, token CancellationToken) ImageSource {
      token.ThrowIfCancellationRequested()
      var encoded PooledByteBuffer
      try { encoded = BoundedInput.ReadAll(stream, bounds.Options.MaxEncodedBytes, "Encoded image", token) }
      catch (error InvalidDataException) { throw EncodedLimit(bounds.Options) }
      using let retained = encoded
      return DecodeCore(ReadOnlySpan[uint8](encoded.Buffer, 0, encoded.Length), bounds, token)
    }

    internal func DecodeIconPng(bytes []uint8) NativeImage ->
    DecodeRaw(bytes, RasterDecodeBounds{ Options: ImageDecodeOptions.Default }, CancellationToken.None, true)

    private func ThumbnailSize(sourceWidth int32, sourceHeight int32, bounds RasterDecodeBounds,
      out width int32, out height int32) {
        width = sourceWidth
        height = sourceHeight
        let maxW = bounds.MaxWidth > 0 ? bounds.MaxWidth : Int32.MaxValue
        let maxH = bounds.MaxHeight > 0 ? bounds.MaxHeight : Int32.MaxValue
        if (bounds.MaxWidth <= 0 && bounds.MaxHeight <= 0)
          || (sourceWidth <= maxW && sourceHeight <= maxH) { return }
        if bounds.MaxHeight <= 0 || (bounds.MaxWidth > 0 && int64(sourceWidth) * maxH > int64(sourceHeight) * maxW) {
          width = maxW
          height = int32(Math.Max(1L, (int64(sourceHeight) * maxW + sourceWidth / 2) / sourceWidth))
        } else {
          width = int32(Math.Max(1L, (int64(sourceWidth) * maxH + sourceHeight / 2) / sourceHeight))
          height = maxH
        }
      }

    private func DecodeCore(bytes ReadOnlySpan[uint8], bounds RasterDecodeBounds,
      token CancellationToken) ImageSource {
      guard let recorder = FrameRecorder.Current else { return DecodePixels(bytes, bounds, token) }
      let start = Stopwatch.GetTimestamp()
      var completed = false
      try {
        let source = DecodePixels(bytes, bounds, token)
        if !Object.ReferenceEquals(FrameRecorder.Current, recorder) {
          completed = true
          return source
        }
        let end = Stopwatch.GetTimestamp()
        recorder.ResourceDuration(FrameResourceKind.ImageSource, source.ProfileIdentity(recorder),
          "image.decode", start, bytes: uint64(bytes.Length), end: end)
        completed = true
        return source
      } finally {
        if !completed { recorder.ResourceDuration(FrameResourceKind.ImageSource, 0uL, "image.decode", start,
          result: if token.IsCancellationRequested { -2 } else { -1 }) }
      }
    }

    private func IsPngSignature(bytes ReadOnlySpan[uint8]) bool ->
      bytes.Length >= PngHeaderBytes && bytes[0] == signature[0] && bytes[1] == signature[1]

    private func IsJpegSignature(bytes ReadOnlySpan[uint8]) bool ->
      bytes.Length >= 2 && bytes[0] == JpegMarkerPrefix && bytes[1] == JpegMarkerSoi

    private func IsGifSignature(bytes ReadOnlySpan[uint8]) bool ->
      bytes.Length >= 6 && bytes[0] == uint8('G') && bytes[1] == uint8('I') && bytes[2] == uint8('F')
      && bytes[3] == uint8('8') && (bytes[4] == uint8('7') || bytes[4] == uint8('9')) && bytes[5] == uint8('a')

    private func IsWebpSignature(bytes ReadOnlySpan[uint8]) bool ->
      bytes.Length >= WebpHeaderBytes && U32(bytes, 0) == ChunkRiff && U32(bytes, 8) == ChunkWebp

    private func DecodePixels(bytes ReadOnlySpan[uint8], bounds RasterDecodeBounds,
      token CancellationToken) ImageSource {
        token.ThrowIfCancellationRequested()
        if bytes.Length > bounds.Options.MaxEncodedBytes { throw EncodedLimit(bounds.Options) }
        if bytes.Length < PngHeaderBytes { throw InvalidDataException("Truncated image header") }
        let colorManaged = bounds.Options.ColorManaged
        var orientation = 1
        var profile ([]uint8)? = nil
        var gray = false
        if IsPngSignature(bytes) {
          DecodePngForSource(bytes, bounds, colorManaged, token,
            out var pngWidth, out var pngHeight, out orientation, out profile, out gray,
            out var nativeScratch, out var managedPixels)
          if managedPixels != nil {
            return FinalizeDecodedPixels(pngWidth, pngHeight, managedPixels, managedPixels, bounds,
              orientation, profile, gray, token)
          }
          using let ownedPng = nativeScratch!!
          return FinalizeDecodedPixels(ownedPng.Width, ownedPng.Height, ownedPng.Pixels, nil,
            bounds, orientation, profile, gray, token)
        }
        var image NativeImage
        if IsJpegSignature(bytes) {
          ScanJpeg(bytes, bounds, colorManaged, token, out orientation, out profile, out gray)
          image = DecodeNativeChecked(bytes, OrientedBounds(bounds, orientation), token)
        } else if IsGifSignature(bytes) {
          ValidateGif(bytes, bounds, token)
          image = DecodeNativeChecked(bytes, bounds, token)
        } else if IsWebpSignature(bytes) {
          if goo_image_get_info(ref MemoryMarshal.GetReference[uint8](bytes), bytes.Length,
            out var webpWidth, out var webpHeight) == 0 {
              throw InvalidDataException("Invalid WebP header")
            }
          ValidateSideLimits(webpWidth, webpHeight, bounds.Options)
          ReadWebpMetadata(bytes, colorManaged, token, out orientation, out profile)
          let orientedBounds = OrientedBounds(bounds, orientation)
          ValidateDimensions(webpWidth, webpHeight, orientedBounds)
          image = DecodeNativeChecked(bytes, orientedBounds, token)
        } else {
          throw NotSupportedException("Only PNG, JPEG, GIF, and WebP images are supported")
        }
        using let ownedImage = image
        return FinalizeDecodedPixels(ownedImage.Width, ownedImage.Height, ownedImage.Pixels, nil,
          bounds, orientation, profile, gray, token)
      }

    private func FinalizeDecodedPixels(sourceWidth int32, sourceHeight int32, pixels Span[uint8],
      ownedManaged ([]uint8)?, bounds RasterDecodeBounds, orientation int32, profile ([]uint8)?,
      gray bool, token CancellationToken) ImageSource {
        let orientedBounds = OrientedBounds(bounds, orientation)
        if let color = profile {
          try {
            ImageColorProfile.Convert(color, gray, pixels, token)
          } catch (_ NotSupportedException) {
            if bounds.Options.StrictColorProfile { rethrow }
          }
        }
        PremultiplyRgba(pixels, token)
        ThumbnailSize(sourceWidth, sourceHeight, orientedBounds, out var width, out var height)
        if width != sourceWidth || height != sourceHeight {
          let resized = Resample(pixels, sourceWidth, sourceHeight, width, height, orientation, token)
          token.ThrowIfCancellationRequested()
          return ImageSource.Adopt(if orientation >= 5 { height } else { width },
            if orientation >= 5 { width } else { height }, resized)
        }
        token.ThrowIfCancellationRequested()
        if orientation == 1 && ownedManaged != nil {
          return ImageSource.Adopt(sourceWidth, sourceHeight, ownedManaged)
        }
        return OrientedSource(sourceWidth, sourceHeight, pixels, orientation, token)
      }

    private func PremultiplyRgba(pixels Span[uint8], token CancellationToken) {
      var offset = 0
      while offset + 16 <= pixels.Length {
        if (offset & 65535) == 0 { token.ThrowIfCancellationRequested() }
        if (pixels[offset + 3] & pixels[offset + 7] & pixels[offset + 11] & pixels[offset + 15]) == uint8(255) {
          offset += 16
          continue
        }
        PremultiplyPixel(pixels, offset)
        PremultiplyPixel(pixels, offset + 4)
        PremultiplyPixel(pixels, offset + 8)
        PremultiplyPixel(pixels, offset + 12)
        offset += 16
      }
      while offset < pixels.Length {
        PremultiplyPixel(pixels, offset)
        offset += 4
      }
    }

    private func PremultiplyPixel(pixels Span[uint8], offset int32) {
      let alpha = int32(pixels[offset + 3])
      if alpha == 255 { return }
      if alpha == 0 {
        pixels[offset] = 0
        pixels[offset + 1] = 0
        pixels[offset + 2] = 0
        return
      }
      let r = int32(pixels[offset]) * alpha + 128
      let g = int32(pixels[offset + 1]) * alpha + 128
      let b = int32(pixels[offset + 2]) * alpha + 128
      pixels[offset] = uint8((r + (r >> 8)) >> 8)
      pixels[offset + 1] = uint8((g + (g >> 8)) >> 8)
      pixels[offset + 2] = uint8((b + (b >> 8)) >> 8)
    }

    internal func DecodeRaw(bytes ReadOnlySpan[uint8], bounds RasterDecodeBounds, token CancellationToken,
      pngOnly bool) NativeImage {
        token.ThrowIfCancellationRequested()
        if bytes.Length > bounds.Options.MaxEncodedBytes { throw EncodedLimit(bounds.Options) }
        if pngOnly || IsPngSignature(bytes) {
          return DecodePng(bytes, bounds, false, pngOnly, token, out _, out _, out _)
        }
        ValidateFormat(bytes, bounds, token)
        return DecodeNativeChecked(bytes, bounds, token)
      }

    private func DecodeNativeChecked(bytes ReadOnlySpan[uint8], bounds RasterDecodeBounds,
      token CancellationToken) NativeImage {
        token.ThrowIfCancellationRequested()
        let image = NativeImage.Decode(bytes)
        var valid = false
        try {
          ValidateDimensions(image.Width, image.Height, bounds)
          token.ThrowIfCancellationRequested()
          valid = true
          return image
        } finally {
          if !valid { image.Dispose() }
        }
      }

    internal func Resample(pixels ReadOnlySpan[uint8], sourceWidth int32, sourceHeight int32,
      width int32, height int32, orientation int32, token CancellationToken) []uint8 {
        let resized = [width * height * 4]uint8
        let spans = [width * 4]int32
        let row = [width * 4]int32
        let sums = [width * 4]int64
        let srcW = int64(sourceWidth)
        let srcH = int64(sourceHeight)
        let dstW = int64(width)
        let dstH = int64(height)
        for x in 0 ... width {
          let left = int64(x) * srcW
          let right = left + srcW
          let first = int32(left / dstW)
          let last = int32((right - 1L) / dstW)
          let target = x * 4
          spans[target] = first * 4
          spans[target + 1] = last * 4
          spans[target + 2] = int32(Math.Min(right, int64(first + 1) * dstW) - left)
          spans[target + 3] = if last > first { int32(right - int64(last) * dstW) } else { 0 }
        }
        let invArea = 1.0 / (float64(sourceWidth) * float64(sourceHeight))
        var cachedRow = -1
        let step = OrientationStep(height, orientation) * 4
        for y in 0 ... height {
          token.ThrowIfCancellationRequested()
          Array.Clear(sums)
          let top = int64(y) * srcH
          let bottom = top + srcH
          let firstRow = int32(top / dstH)
          let lastRow = int32((bottom - 1L) / dstH)
          for sy in firstRow ... lastRow + 1 {
            token.ThrowIfCancellationRequested()
            if cachedRow != sy {
              FilterRow(pixels, sy * sourceWidth * 4, width, spans, row)
              cachedRow = sy
            }
            let weight = Math.Min(bottom, int64(sy + 1) * dstH) - Math.Max(top, int64(sy) * dstH)
            for channel in 0 ... row.Length { sums[channel] += int64(row[channel]) * weight }
          }
          var target = OrientationRow(width, height, y, orientation) * 4
          for x in 0 ... width {
            let baseChannel = x * 4
            for channel in 0 ... 4 {
              resized[target + channel] = uint8(Math.Round(float64(sums[baseChannel + channel]) * invArea))
            }
            target += step
          }
        }
        return resized
      }

    private func FilterRow(pixels ReadOnlySpan[uint8], offset int32, width int32, spans []int32, row []int32) {
      for x in 0 ... width {
        let target = x * 4
        let first = offset + spans[target]
        let last = offset + spans[target + 1]
        let firstWeight = spans[target + 2]
        let lastWeight = spans[target + 3]
        var red int32
        var green int32
        var blue int32
        var alpha int32
        var source = first + 4
        while source < last {
          red += pixels[source]
          green += pixels[source + 1]
          blue += pixels[source + 2]
          alpha += pixels[source + 3]
          source += 4
        }
        row[target] = red * width + int32(pixels[first]) * firstWeight + int32(pixels[last]) * lastWeight
        row[target + 1] = green * width + int32(pixels[first + 1]) * firstWeight + int32(pixels[last + 1]) * lastWeight
        row[target + 2] = blue * width + int32(pixels[first + 2]) * firstWeight + int32(pixels[last + 2]) * lastWeight
        row[target + 3] = alpha * width + int32(pixels[first + 3]) * firstWeight + int32(pixels[last + 3]) * lastWeight
      }
    }

    internal func Decode(bytes ReadOnlyMemory[uint8], options ImageDecodeOptions,
      token CancellationToken) ImageSource {
        token.ThrowIfCancellationRequested()
        return DecodeCore(bytes.Span, boundsFromOptions(options), token)
      }

    private func U32(bytes ReadOnlySpan[uint8], offset int32) uint32 ->
    (uint32(bytes[offset]) << 24) | (uint32(bytes[offset + 1]) << 16)
    | (uint32(bytes[offset + 2]) << 8) | uint32(bytes[offset + 3])

    private func CreateCrcTable() []uint32 {
      let table = [256]uint32
      for i in 0 ... 256 {
        var crc = uint32(i)
        for bit in 0 ... 8 { crc = (crc >> 1) ^ ((crc & 1u) != 0u ? 0xEDB88320u : 0u) }
        table[i] = crc
      }
      return table
    }

    private func Crc(bytes ReadOnlySpan[uint8], offset int32, count int32) uint32 {
      var crc = 0xFFFFFFFFu
      for i in offset ... offset + count { crc = (crc >> 8) ^ crcTable[int32((crc ^ bytes[i]) & 255u)] }
      return crc ^ 0xFFFFFFFFu
    }

    internal func CrcUpdate(crc uint32, value uint8) uint32 ->
    (crc >> 8) ^ crcTable[int32((crc ^ uint32(value)) & 255u)]
  }
}
