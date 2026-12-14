package Goo

import System
import System.IO
import System.Runtime.InteropServices
import System.Threading

internal unsafe partial class RasterImageDecoder {
  shared {
    private const JpegMarkerPrefix uint8 = 0xFF
    private const JpegMarkerSoi uint8 = 0xD8
    private const JpegMarkerEoi int32 = 0xD9
    private const JpegMarkerSos int32 = 0xDA
    private const JpegMarkerTem int32 = 0x01
    private const JpegMarkerRst0 int32 = 0xD0
    private const JpegMarkerRst7 int32 = 0xD7
    private const JpegMarkerSof0 int32 = 0xC0
    private const JpegMarkerSof1 int32 = 0xC1
    private const JpegMarkerSof2 int32 = 0xC2
    private const JpegMarkerDht int32 = 0xC4
    private const JpegMarkerJpg int32 = 0xC8
    private const JpegMarkerDac int32 = 0xCC
    private const JpegMarkerSofEnd int32 = 0xCF
    private const JpegMarkerApp1 int32 = 0xE1
    private const JpegMarkerApp2 int32 = 0xE2
    private const JpegMaxScans int32 = 64
    private const GifHeaderLength int32 = 13
    private const GifTrailer uint8 = 0x3B
    private const GifExtension uint8 = 0x21
    private const GifImageSeparator uint8 = 0x2C
    private const GifColorTableFlag uint8 = 0x80
    private const GifColorTableSizeMask uint8 = 0x07
    private const GifMaxFrames int32 = 1024
    private const GifMaxLzwCodes int32 = 4096
    private const GifMaxLzwBits int32 = 12
    private const WebpHeaderBytes int32 = 12
    private const ChunkRiff uint32 = 0x52494646u
    private const ChunkWebp uint32 = 0x57454250u

    private func ValidateFormat(bytes ReadOnlySpan[uint8], bounds RasterDecodeBounds, token CancellationToken) {
      if bytes.Length < PngHeaderBytes { throw InvalidDataException("Truncated image header") }
      if IsJpegSignature(bytes) {
        ScanJpeg(bytes, bounds, false, token, out _, out _, out _)
        return
      }
      if IsGifSignature(bytes) {
        ValidateGif(bytes, bounds, token)
        return
      }
      if IsWebpSignature(bytes) {
        if goo_image_get_info(ref MemoryMarshal.GetReference[uint8](bytes), bytes.Length, out var width, out var height) == 0 {
          throw InvalidDataException("Invalid WebP header")
        }
        ValidateDimensions(width, height, bounds)
        return
      }
      throw NotSupportedException("Only PNG, JPEG, GIF, and WebP images are supported")
    }

    private func ValidateSideLimits(width int32, height int32, options ImageDecodeOptions) {
      if width <= 0 || height <= 0 { throw InvalidDataException("Image has no pixels") }
      if width > options.MaxPixelsPerSide || height > options.MaxPixelsPerSide {
        throw ImageLimitException("Image exceeds " + options.MaxPixelsPerSide.ToString() + " pixels per side",
          width, height)
      }
      if int64(width) * height * 4 > Int32.MaxValue {
        throw ImageLimitException("Image source exceeds 2 GiB of RGBA pixels", width, height)
      }
    }

    private func ValidateDimensions(width int32, height int32, bounds RasterDecodeBounds) {
      ValidateSideLimits(width, height, bounds.Options)
      ThumbnailSize(width, height, bounds, out var keptWidth, out var keptHeight)
      if int64(keptWidth) * keptHeight * 4 > bounds.Options.MaxDecodedBytes {
        throw ImageLimitException("Decoded image exceeds " + bounds.Options.MaxDecodedBytes.ToString() + " bytes",
          width, height)
      }
    }

    // Validate every marker, extract EXIF orientation and ICC fragments, and scan
    // entropy blocks in a single pass before the native decoder allocates pixels.
    private func ScanJpeg(bytes ReadOnlySpan[uint8], bounds RasterDecodeBounds, readProfile bool,
      token CancellationToken, out orientation int32, out profile ([]uint8)?, out gray bool) {
        var offset = 2
        var frame = false
        var rawWidth = 0
        var rawHeight = 0
        var components = 0
        var scans int32
        orientation = 1
        var exifFound = false
        var exifMalformed = false
        profile = nil
        gray = false
        var starts = Array.Empty[int32]()
        var lengths = Array.Empty[int32]()
        var total = 0
        var fragments = 0
        var encodedBytes = 0
        while offset < bytes.Length {
          token.ThrowIfCancellationRequested()
          if bytes[offset] != JpegMarkerPrefix { throw InvalidDataException("Invalid JPEG marker") }
          while offset < bytes.Length && bytes[offset] == JpegMarkerPrefix { offset++ }
          if offset >= bytes.Length { break }
          let marker = int32(bytes[offset])
          offset++
          if marker == JpegMarkerEoi {
            if !frame || scans == 0 { throw InvalidDataException("JPEG has no image scan") }
            if exifMalformed { orientation = 1 }
            ValidateDimensions(rawWidth, rawHeight, OrientedBounds(bounds, orientation))
            if readProfile && total != 0 {
              if fragments != total { throw InvalidDataException("Missing JPEG ICC fragment") }
              if components == 4 {
                if bounds.Options.StrictColorProfile {
                  throw NotSupportedException("CMYK ICC conversion requires original CMYK samples")
                }
                return
              }
              gray = components == 1
              let icc = [encodedBytes]uint8
              var target = 0
              for part in 1 ... total + 1 {
                bytes.Slice(starts[part], lengths[part]).CopyTo(icc.AsSpan(target))
                target += lengths[part]
              }
              profile = icc
            }
            return
          }
          if marker == int32(JpegMarkerSoi) || marker == 0 || (marker >= JpegMarkerRst0 && marker <= JpegMarkerRst7) {
            throw InvalidDataException("Unexpected JPEG marker")
          }
          if marker == JpegMarkerTem { continue }
          if bytes.Length - offset < 2 { throw InvalidDataException("Truncated JPEG segment") }
          let size = Big16(bytes, offset)
          if size < 2 || size > bytes.Length - offset { throw InvalidDataException("Truncated JPEG segment") }
          if marker >= JpegMarkerSof0 && marker <= JpegMarkerSofEnd
            && marker != JpegMarkerDht && marker != JpegMarkerJpg && marker != JpegMarkerDac {
              if marker != JpegMarkerSof0 && marker != JpegMarkerSof1 && marker != JpegMarkerSof2 {
                throw NotSupportedException("Unsupported JPEG frame encoding")
              }
              if frame || size < 8 { throw InvalidDataException("Invalid or duplicate JPEG frame") }
              if bytes[offset + 2] != 8 { throw NotSupportedException("Only 8-bit JPEG samples are supported") }
              rawWidth = Big16(bytes, offset + 5)
              rawHeight = Big16(bytes, offset + 3)
              if bounds.MaxWidth <= 0 {
                ValidateDimensions(rawWidth, rawHeight, bounds)
              } else {
                ValidateSideLimits(rawWidth, rawHeight, bounds.Options)
              }
              components = int32(bytes[offset + 7])
              if (components != 1 && components != 3 && components != 4) || size != 8 + components * 3 {
                throw InvalidDataException("Invalid JPEG component table")
              }
              frame = true
          } else if marker == JpegMarkerApp1 && size >= 8 && HasExifHeader(bytes.Slice(offset + 2, 6)) {
            ApplyTiffOrientation(bytes.Slice(offset + 8, size - 8), ref exifFound, ref exifMalformed, ref orientation)
          } else if readProfile && marker == JpegMarkerApp2 && size >= 16 && IsIccSignature(bytes.Slice(offset + 2, 12)) {
            let part = int32(bytes[offset + 14])
            let count = int32(bytes[offset + 15])
            if part == 0 || count == 0 || part > count
              || (total != 0 && total != count) { throw InvalidDataException("Invalid JPEG ICC fragments") }
            if total == 0 {
              starts = [count + 1]int32
              lengths = [count + 1]int32
              total = count
            }
            if starts[part] != 0 { throw InvalidDataException("Duplicate JPEG ICC fragment") }
            starts[part] = offset + 16
            lengths[part] = size - 16
            encodedBytes += size - 16
            if encodedBytes > ImageColorProfile.MaxProfileBytes { throw InvalidDataException("ICC profile exceeds its byte limit") }
            fragments++
          }
          offset += size
          if marker == JpegMarkerSos {
            if !frame || size < 6 { throw InvalidDataException("JPEG scan precedes its frame") }
            scans++
            if scans > JpegMaxScans { throw InvalidDataException("JPEG exceeds 64 scans") }
            while offset < bytes.Length {
              if (offset & 65535) == 0 { token.ThrowIfCancellationRequested() }
              if bytes[offset] != JpegMarkerPrefix {
                offset++
                continue
              }
              let start = offset
              while offset < bytes.Length && bytes[offset] == JpegMarkerPrefix { offset++ }
              if offset >= bytes.Length { break }
              let next = int32(bytes[offset])
              if next == 0 || (next >= JpegMarkerRst0 && next <= JpegMarkerRst7) {
                offset++
                continue
              }
              offset = start
              break
            }
          }
        }
        throw InvalidDataException("JPEG has no end marker")
      }

    // Decode only the first frame. All remaining blocks are checked for bounded
    // structure, without allocating or decompressing the rest of an animation.
    private func ValidateGif(bytes ReadOnlySpan[uint8], bounds RasterDecodeBounds, token CancellationToken) {
      if bytes.Length < GifHeaderLength { throw InvalidDataException("Truncated GIF screen descriptor") }
      let width = Little16(bytes, 6)
      let height = Little16(bytes, 8)
      ValidateDimensions(width, height, bounds)
      var offset = GifHeaderLength
      if (bytes[10] & GifColorTableFlag) != 0 { offset += 3 * (1 << (int32(bytes[10] & GifColorTableSizeMask) + 1)) }
      var frames int32
      while offset < bytes.Length {
        token.ThrowIfCancellationRequested()
        let kind = bytes[offset]
        offset++
        if kind == GifTrailer {
          if frames == 0 { throw InvalidDataException("GIF contains no image") }
          return
        }
        if kind == GifExtension {
          if offset >= bytes.Length { throw InvalidDataException("Truncated GIF extension") }
          offset++
          offset = SkipGifBlocks(bytes, offset, nil, token)
          continue
        }
        if kind != GifImageSeparator || bytes.Length - offset < 9 { throw InvalidDataException("Invalid GIF image descriptor") }
        let left = Little16(bytes, offset)
        let top = Little16(bytes, offset + 2)
        let frameWidth = Little16(bytes, offset + 4)
        let frameHeight = Little16(bytes, offset + 6)
        if frameWidth <= 0 || frameHeight <= 0 || left + frameWidth > width || top + frameHeight > height {
          throw InvalidDataException("GIF frame is outside its logical screen")
        }
        let flags = bytes[offset + 8]
        offset += 9
        if (flags & GifColorTableFlag) != 0 { offset += 3 * (1 << (int32(flags & GifColorTableSizeMask) + 1)) }
        if offset >= bytes.Length { throw InvalidDataException("Truncated GIF color table") }
        let codeSize = int32(bytes[offset])
        if codeSize < 2 || codeSize > 8 { throw InvalidDataException("Invalid GIF LZW code size") }
        offset++
        if frames == 0 {
          using let compressed = PooledByteBuffer(bytes.Length - offset)
          offset = SkipGifBlocks(bytes, offset, compressed, token)
          ValidateGifCodes(ReadOnlySpan[uint8](compressed.Buffer, 0, compressed.Length), codeSize, frameWidth * frameHeight, token)
        } else { offset = SkipGifBlocks(bytes, offset, nil, token) }
        frames++
        if frames > GifMaxFrames { throw InvalidDataException("GIF exceeds 1024 frames") }
      }
      throw InvalidDataException("GIF has no trailer")
    }

    private func SkipGifBlocks(bytes ReadOnlySpan[uint8], start int32, copy PooledByteBuffer?, token CancellationToken) int32 {
      var offset = start
      while offset < bytes.Length {
        token.ThrowIfCancellationRequested()
        let count = int32(bytes[offset])
        offset++
        if count == 0 { return offset }
        if count > bytes.Length - offset { throw InvalidDataException("Truncated GIF data block") }
        copy?.Append(bytes.Slice(offset, count))
        offset += count
      }
      throw InvalidDataException("Unterminated GIF data blocks")
    }

    // Track expansion lengths in the fixed 4096-code dictionary. This rejects
    // early termination and over-expansion without materializing pixel indices.
    private func ValidateGifCodes(bytes ReadOnlySpan[uint8], minimum int32, pixels int32, token CancellationToken) {
      let lengths = [GifMaxLzwCodes]int32
      let clear = 1 << minimum
      let end = clear + 1
      for i in 0 ... clear { lengths[i] = 1 }
      var next = end + 1
      var size = minimum + 1
      var bit int64
      var previous int32
      var expanded int32
      var codes int32
      var started = false
      while bit + size <= int64(bytes.Length) * 8 {
        if (codes & 1023) == 0 { token.ThrowIfCancellationRequested() }
        codes++
        var code int32
        for i in 0 ... size {
          code |= ((int32(bytes[int32((bit + i) / 8)]) >> int32((bit + i) % 8)) & 1) << i
        }
        bit += size
        if code == clear {
          next = end + 1
          size = minimum + 1
          previous = 0
          started = true
          continue
        }
        if !started { throw InvalidDataException("GIF LZW stream must start with clear") }
        if code == end {
          if expanded != pixels { throw InvalidDataException("GIF pixel data is truncated") }
          return
        }
        if code > next || (code == next && previous == 0) { throw InvalidDataException("Invalid GIF LZW code") }
        let length = if code == next { previous + 1 } else { lengths[code] }
        if length <= 0 || length > pixels - expanded { throw InvalidDataException("GIF decompression exceeds its declared raster size") }
        expanded += length
        if previous > 0 && next < GifMaxLzwCodes {
          lengths[next] = previous + 1
          next++
          if next == (1 << size) && size < GifMaxLzwBits { size++ }
        }
        previous = length
      }
      throw InvalidDataException("GIF LZW stream has no end code")
    }

    private func Big16(bytes ReadOnlySpan[uint8], offset int32) int32 -> (int32(bytes[offset]) << 8) | int32(bytes[offset + 1])
    private func Little16(bytes ReadOnlySpan[uint8], offset int32) int32 -> int32(bytes[offset]) | (int32(bytes[offset + 1]) << 8)
  }
}
