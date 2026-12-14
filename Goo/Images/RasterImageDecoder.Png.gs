package Goo

import System
import System.Buffers
import System.IO
import System.IO.Compression
import System.Runtime.Intrinsics
import System.Threading

internal unsafe partial class RasterImageDecoder {
  shared {
    private const PngHeaderBytes int32 = 8
    private const PngChunkOverheadBytes int32 = 12
    private const PngIhdrLength int32 = 13
    private const PngMaxPaletteBytes int32 = 768
    private const PngMaxProfileNameLength int32 = 79
    private const PngMaxSrgbIntent uint8 = 3
    private const PngCriticalChunkBit uint8 = 32
    private const PngCicpLength int32 = 4
    private const PngCicpSrgbPrimaries uint8 = 1
    private const PngCicpSrgbTransfer uint8 = 13
    private const PngCicpIdentityMatrix uint8 = 0
    private const PngCicpFullRange uint8 = 1
    private const ChunkIhdr uint32 = 0x49484452u
    private const ChunkPlte uint32 = 0x504C5445u
    private const ChunkTrns uint32 = 0x74524E53u
    private const ChunkIdat uint32 = 0x49444154u
    private const ChunkIend uint32 = 0x49454E44u
    private const ChunkExif uint32 = 0x65584966u
    private const ChunkIccp uint32 = 0x69434350u
    private const ChunkSrgb uint32 = 0x73524742u
    private const ChunkCicp uint32 = 0x63494350u
    private const PngColorGray int32 = 0
    private const PngColorRgb int32 = 2
    private const PngColorPalette int32 = 3
    private const PngColorGrayAlpha int32 = 4
    private const PngColorRgba int32 = 6
    private const PngFilterNone uint8 = 0
    private const PngFilterSub uint8 = 1
    private const PngFilterUp uint8 = 2
    private const PngFilterAverage uint8 = 3
    private const PngFilterPaeth uint8 = 4

    private let adam7StartX []int32 = []int32{0, 4, 0, 2, 0, 1, 0}
    private let adam7StartY []int32 = []int32{0, 0, 4, 0, 2, 0, 1}
    private let adam7StepX []int32 = []int32{8, 8, 4, 4, 2, 2, 1}
    private let adam7StepY []int32 = []int32{8, 8, 8, 4, 4, 2, 2}

    internal func DecodePng(bytes ReadOnlySpan[uint8], bounds RasterDecodeBounds, readProfile bool,
      pngOnly bool, token CancellationToken, out orientation int32, out profile ([]uint8)?,
      out gray bool) NativeImage {
        DecodePngCore(bytes, bounds, readProfile, pngOnly, false, token,
          out _, out _, out orientation, out profile, out gray, out var nativeImage, out _)
        return nativeImage!!
      }

    internal func DecodePngForSource(bytes ReadOnlySpan[uint8], bounds RasterDecodeBounds, readProfile bool,
      token CancellationToken, out width int32, out height int32, out orientation int32,
      out profile ([]uint8)?, out gray bool, out nativeScratch NativeImage?, out managedPixels ([]uint8)?) {
        DecodePngCore(bytes, bounds, readProfile, false, true, token,
          out width, out height, out orientation, out profile, out gray, out nativeScratch, out managedPixels)
      }

    private func DecodePngCore(bytes ReadOnlySpan[uint8], bounds RasterDecodeBounds, readProfile bool,
      pngOnly bool, managed bool, token CancellationToken, out width int32, out height int32,
      out orientation int32, out profile ([]uint8)?, out gray bool,
      out nativeImage NativeImage?, out managedPixels ([]uint8)?) {
        token.ThrowIfCancellationRequested()
        if bytes.Length < PngHeaderBytes { throw InvalidDataException("Truncated image header") }
        for i in 0 ... PngHeaderBytes {
          if bytes[i] != signature[i] {
            throw NotSupportedException("Only PNG images are supported; use ImageSource for other formats")
          }
        }
        width = 0
        height = 0
        var depth = 0
        var color = 0
        var channels = 0
        var interlace = uint8(0)
        var seenHeader = false
        var seenData = false
        var dataEnded = false
        var ended = false
        var plteStart = 0
        var plteLength = 0
        var seenPalette = false
        var trnsStart = 0
        var trnsLength = 0
        var seenTrns = false
        var idatStart = 0
        var idatLength = 0
        var idatCount = 0
        var combinedIdat PooledByteBuffer? = nil
        orientation = 1
        var exifFound = false
        var exifMalformed = false
        profile = nil
        gray = false
        nativeImage = nil
        managedPixels = nil
        var srgb = false
        var cicp = false
        try {
          var offset = PngHeaderBytes
          while offset < bytes.Length {
            token.ThrowIfCancellationRequested()
            if bytes.Length - offset < PngChunkOverheadBytes { throw InvalidDataException("Truncated PNG chunk") }
            let size = U32(bytes, offset)
            if int64(size) + PngChunkOverheadBytes > bytes.Length - offset { throw InvalidDataException("Truncated PNG chunk data") }
            let length = int32(size)
            let kind = U32(bytes, offset + 4)
            let start = offset + 8
            if Crc(bytes, offset + 4, length + 4) != U32(bytes, start + length) {
              throw InvalidDataException("PNG chunk checksum mismatch")
            }
            if !seenHeader && kind != ChunkIhdr { throw InvalidDataException("PNG must start with IHDR") }
            if kind == ChunkIhdr {
              if seenHeader || length != PngIhdrLength { throw InvalidDataException("Invalid or duplicate PNG header") }
              seenHeader = true
              let rawWidth = U32(bytes, start)
              let rawHeight = U32(bytes, start + 4)
              if rawWidth == 0u || rawHeight == 0u || rawWidth > uint32(Int32.MaxValue) || rawHeight > uint32(Int32.MaxValue) {
                throw InvalidDataException("Invalid PNG dimensions")
              }
              width = int32(rawWidth)
              height = int32(rawHeight)
              if pngOnly {
                if rawWidth > MaxIconEdge || rawHeight > MaxIconEdge {
                  throw InvalidDataException("Window icon exceeds 1024 pixels per side")
                }
              } else {
                ValidateSideLimits(width, height, bounds.Options)
              }
              depth = int32(bytes[start + 8])
              color = int32(bytes[start + 9])
              channels = color == PngColorGray || color == PngColorPalette ? 1
                : color == PngColorRgb ? 3
                : color == PngColorGrayAlpha ? 2
                : color == PngColorRgba ? 4 : 0
              if channels == 0 || (depth != 8 && depth != 16 && !(color == PngColorGray || color == PngColorPalette))
                || (depth != 1 && depth != 2 && depth != 4 && depth != 8 && depth != 16)
                || (color == PngColorPalette && depth == 16) {
                  throw NotSupportedException("Unsupported PNG color type or bit depth")
                }
              interlace = bytes[start + 12]
              if bytes[start + 10] != uint8(0) || bytes[start + 11] != uint8(0) || interlace > uint8(1) {
                throw NotSupportedException("Unsupported PNG compression, filter, or interlace method")
              }
              gray = color == PngColorGray || color == PngColorGrayAlpha
            } else if kind == ChunkPlte {
              if seenData || seenPalette { throw InvalidDataException("Invalid or duplicate PNG palette") }
              if color == PngColorGray || color == PngColorGrayAlpha || length == 0 || length % 3 != 0 || length > PngMaxPaletteBytes {
                throw InvalidDataException("Invalid PNG palette")
              }
              seenPalette = true
              plteStart = start
              plteLength = length
            } else if kind == ChunkTrns {
              if seenData || seenTrns { throw InvalidDataException("Invalid or duplicate PNG transparency chunk") }
              if (color == PngColorGray && length != 2) || (color == PngColorRgb && length != 6)
                || (color == PngColorPalette && (!seenPalette || length == 0 || length > plteLength / 3))
                || color == PngColorGrayAlpha || color == PngColorRgba {
                  throw InvalidDataException("Invalid PNG transparency chunk")
                }
              seenTrns = true
              trnsStart = start
              trnsLength = length
            } else if kind == ChunkIdat {
              if dataEnded { throw InvalidDataException("PNG IDAT chunks must be consecutive") }
              if color == PngColorPalette && !seenPalette { throw InvalidDataException("Indexed PNG is missing a palette") }
              seenData = true
              if idatCount == 0 {
                idatStart = start
                idatLength = length
              } else {
                if combinedIdat == nil {
                  var totalIdat = int64(idatLength)
                  var scanOffset = offset
                  while scanOffset + PngChunkOverheadBytes <= bytes.Length {
                    let scanSize = U32(bytes, scanOffset)
                    if int64(scanSize) + PngChunkOverheadBytes > bytes.Length - scanOffset { break }
                    if U32(bytes, scanOffset + 4) != ChunkIdat { break }
                    totalIdat += int64(scanSize)
                    if totalIdat > Int32.MaxValue { throw InvalidDataException("PNG image data exceeds 2 GiB") }
                    scanOffset += PngChunkOverheadBytes + int32(scanSize)
                  }
                  combinedIdat = PooledByteBuffer(Math.Max(int32(totalIdat), 256))
                  combinedIdat.Append(bytes.Slice(idatStart, idatLength))
                }
                combinedIdat.Append(bytes.Slice(start, length))
              }
              idatCount++
            } else {
              if seenData { dataEnded = true }
              if kind == ChunkIend {
                if length != 0 || !seenData || start + 4 != bytes.Length {
                  throw InvalidDataException("Invalid PNG end chunk")
                }
                ended = true
              } else if kind == ChunkExif && !pngOnly {
                ApplyTiffOrientation(bytes.Slice(start, length), ref exifFound, ref exifMalformed, ref orientation)
              } else if readProfile && kind == ChunkIccp {
                if profile != nil { throw InvalidDataException("Duplicate PNG ICC profile") }
                let chunk = bytes.Slice(start, length)
                let zero = chunk.IndexOf(uint8(0))
                if zero < 1 || zero > PngMaxProfileNameLength || zero + 2 >= chunk.Length || chunk[zero + 1] != 0 {
                  throw InvalidDataException("Invalid PNG ICC profile header")
                }
                fixed compressed * uint8 = chunk.Slice(zero + 2) {
                  using let input = UnmanagedMemoryStream(compressed, int64(chunk.Length - zero - 2))
                  using let inflated = ZLibStream(input, CompressionMode.Decompress)
                  using let output = BoundedInput.ReadAll(inflated, ImageColorProfile.MaxProfileBytes,
                    "ICC profile", token)
                  profile = ReadOnlySpan[uint8](output.Buffer, 0, output.Length).ToArray()
                }
              } else if readProfile && kind == ChunkSrgb {
                if length != 1 || bytes[start] > PngMaxSrgbIntent {
                  throw InvalidDataException("Invalid PNG sRGB chunk")
                }
                srgb = true
              } else if readProfile && kind == ChunkCicp {
                if cicp { throw InvalidDataException("Duplicate PNG cICP declaration") }
                cicp = true
                let chunk = bytes.Slice(start, length)
                if length != PngCicpLength || chunk[0] != PngCicpSrgbPrimaries || chunk[1] != PngCicpSrgbTransfer
                  || chunk[2] != PngCicpIdentityMatrix || chunk[3] != PngCicpFullRange {
                    if bounds.Options.StrictColorProfile {
                      throw NotSupportedException("Unsupported PNG cICP color encoding")
                    }
                  }
              } else if (bytes[offset + 4] & PngCriticalChunkBit) == uint8(0) {
                throw NotSupportedException("Unsupported critical PNG chunk")
              }
            }
            offset = start + length + 4
          }
          if !ended { throw InvalidDataException("PNG has no end chunk") }
          if exifMalformed { orientation = 1 }
          if readProfile {
            if profile != nil && srgb { throw InvalidDataException("Conflicting PNG sRGB and ICC declarations") }
            if cicp { profile = nil }
          }
          let orientedBounds = OrientedBounds(bounds, orientation)
          ValidateDimensions(width, height, if pngOnly { bounds } else { orientedBounds })
          ThumbnailSize(width, height, orientedBounds, out var keptWidth, out var keptHeight)
          let allocateManaged = managed && orientation == 1 && keptWidth == width && keptHeight == height
          let palette = bytes.Slice(plteStart, plteLength)
          let trns = bytes.Slice(trnsStart, trnsLength)
          if allocateManaged {
            let pixels = [width * height * 4]uint8
            fixed basePtr * uint8 = bytes {
              using let idatStream = if combinedIdat != nil { combinedIdat.Stream() } else { UnmanagedMemoryStream(basePtr + idatStart, int64(idatLength)) }
              using let zlib = ZLibStream(idatStream, CompressionMode.Decompress)
              DecodePngPasses(zlib, width, height, depth, color, channels, interlace, palette, trns,
                pixels, token)
            }
            managedPixels = pixels
            return
          }
          let image = NativeImage.Allocate(width, height)
          var decoded = false
          try {
            fixed basePtr * uint8 = bytes {
              using let idatStream = if combinedIdat != nil { combinedIdat.Stream() } else { UnmanagedMemoryStream(basePtr + idatStart, int64(idatLength)) }
              using let zlib = ZLibStream(idatStream, CompressionMode.Decompress)
              DecodePngPasses(zlib, width, height, depth, color, channels, interlace, palette, trns,
                image.Pixels, token)
            }
            decoded = true
            nativeImage = image
          } finally {
            if !decoded { image.Dispose() }
          }
        } finally {
          combinedIdat?.Dispose()
        }
      }

    private func DecodePngPasses(zlib Stream, width int32, height int32, depth int32, color int32,
      channels int32, interlace uint8, palette ReadOnlySpan[uint8], trns ReadOnlySpan[uint8],
      outputPixels Span[uint8], token CancellationToken) {
        let maxRowBytes = int32((int64(width) * channels * depth + 7L) / 8L)
        let bpp = Math.Max(1, (channels * depth + 7) / 8)
        let pool = ArrayPool[uint8].Shared
        var rowA = pool.Rent(maxRowBytes + 1)
        var rowB = pool.Rent(maxRowBytes + 1)
        try {
          let passCount = if interlace == uint8(0) { 1 } else { 7 }
          for pass in 0 ... passCount {
            let passX = if interlace == uint8(0) { 0 } else { adam7StartX[pass] }
            let passY = if interlace == uint8(0) { 0 } else { adam7StartY[pass] }
            let passDx = if interlace == uint8(0) { 1 } else { adam7StepX[pass] }
            let passDy = if interlace == uint8(0) { 1 } else { adam7StepY[pass] }
            let passWidth = (width - passX + passDx - 1) / passDx
            let passHeight = (height - passY + passDy - 1) / passDy
            if passWidth <= 0 || passHeight <= 0 { continue }
            let rowBytes = int32((int64(passWidth) * channels * depth + 7L) / 8L)
            rowB.AsSpan(1, rowBytes).Clear()
            for row in 0 ... passHeight {
              token.ThrowIfCancellationRequested()
              let currentSpan = rowA.AsSpan(0, 1 + rowBytes)
              if !ReadExact(zlib, currentSpan, token) {
                throw InvalidDataException("PNG pixel data is truncated")
              }
              let filter = rowA[0]
              let pixelsRow = rowA.AsSpan(1, rowBytes)
              UnfilterPngRow(filter, pixelsRow, rowB.AsSpan(1, rowBytes), bpp)
              WritePngRowRgba(pixelsRow, outputPixels, width, passX, passDx, passY + row * passDy,
                passWidth, depth, color, palette, trns)
              let previous = rowB
              rowB = rowA
              rowA = previous
            }
          }
          let trailing = stackalloc[1]uint8
          if zlib.Read(trailing) != 0 {
            throw InvalidDataException("PNG decompression exceeds its declared raster size")
          }
        } finally {
          pool.Return(rowA)
          pool.Return(rowB)
        }
      }

    private func ReadExact(stream Stream, target Span[uint8], token CancellationToken) bool {
      var readTotal = 0
      while readTotal < target.Length {
        token.ThrowIfCancellationRequested()
        let count = stream.Read(target.Slice(readTotal))
        if count == 0 { return false }
        readTotal += count
      }
      return true
    }

    private func UnfilterPngRow(filter uint8, current Span[uint8], previous ReadOnlySpan[uint8], bpp int32) {
      if filter == PngFilterNone { return }
      if filter == PngFilterSub {
        for i in bpp ... current.Length { current[i] = uint8(current[i] + current[i - bpp]) }
        return
      }
      if filter == PngFilterUp {
        var i = 0
        if Vector256.IsHardwareAccelerated {
          while i + Vector256[uint8].Count <= current.Length {
            (Vector256.Create[uint8](current.Slice(i)) + Vector256.Create[uint8](previous.Slice(i))).CopyTo(current.Slice(i))
            i += Vector256[uint8].Count
          }
        }
        if Vector128.IsHardwareAccelerated {
          while i + Vector128[uint8].Count <= current.Length {
            (Vector128.Create[uint8](current.Slice(i)) + Vector128.Create[uint8](previous.Slice(i))).CopyTo(current.Slice(i))
            i += Vector128[uint8].Count
          }
        }
        while i < current.Length {
          current[i] = uint8(current[i] + previous[i])
          i++
        }
        return
      }
      if filter == PngFilterAverage {
        for i in 0 ... bpp { current[i] = uint8(current[i] + (int32(previous[i]) >> 1)) }
        for i in bpp ... current.Length {
          current[i] = uint8(current[i] + ((int32(current[i - bpp]) + int32(previous[i])) >> 1))
        }
        return
      }
      if filter == PngFilterPaeth {
        let head = Math.Min(bpp, current.Length)
        for i in 0 ... head { current[i] = uint8(current[i] + previous[i]) }
        for i in bpp ... current.Length {
          let a = int32(current[i - bpp])
          let b = int32(previous[i])
          let c = int32(previous[i - bpp])
          let p = a + b - c
          let pa = Math.Abs(p - a)
          let pb = Math.Abs(p - b)
          let pc = Math.Abs(p - c)
          let predictor = if pa <= pb && pa <= pc { a } else if pb <= pc { b } else { c }
          current[i] = uint8(current[i] + predictor)
        }
        return
      }
      throw InvalidDataException("Invalid PNG scanline filter type")
    }

    private func WritePngRowRgba(src ReadOnlySpan[uint8], dst Span[uint8], imageWidth int32,
      startX int32, stepX int32, y int32, passWidth int32, depth int32, color int32,
      palette ReadOnlySpan[uint8], trns ReadOnlySpan[uint8]) {
        let rowOffset = y * imageWidth
        if color == 6 && depth == 8 && stepX == 1 {
          src.Slice(0, passWidth * 4).CopyTo(dst.Slice((rowOffset + startX) * 4, passWidth * 4))
          return
        }
        let hasTrns = trns.Length > 0
        if color == 0 {
          let mask = (1 << depth) - 1
          let scale = if depth < 8 { 255 / mask } else { 1 }
          let key = if hasTrns { (int32(trns[0]) << 8) | int32(trns[1]) } else { -1 }
          for i in 0 ... passWidth {
            var raw int32
            var gray8 uint8
            if depth == 16 {
              let off = i * 2
              raw = (int32(src[off]) << 8) | int32(src[off + 1])
              gray8 = src[off]
            } else if depth == 8 {
              raw = int32(src[i])
              gray8 = src[i]
            } else {
              let bitOffset = i * depth
              let shift = 8 - depth - (bitOffset & 7)
              raw = (int32(src[bitOffset >> 3]) >> shift) & mask
              gray8 = uint8(raw * scale)
            }
            let outIdx = (rowOffset + startX + i * stepX) * 4
            dst[outIdx] = gray8
            dst[outIdx + 1] = gray8
            dst[outIdx + 2] = gray8
            dst[outIdx + 3] = if hasTrns && raw == key { uint8(0) } else { uint8(255) }
          }
          return
        }
        if color == 3 {
          let mask = (1 << depth) - 1
          for i in 0 ... passWidth {
            let idx = if depth == 8 {
              int32(src[i])
            } else {
              let bitOffset = i * depth
              (int32(src[bitOffset >> 3]) >> (8 - depth - (bitOffset & 7))) & mask
            }
            let p = idx * 3
            if p + 2 >= palette.Length { throw InvalidDataException("PNG palette index out of range") }
            let outIdx = (rowOffset + startX + i * stepX) * 4
            dst[outIdx] = palette[p]
            dst[outIdx + 1] = palette[p + 1]
            dst[outIdx + 2] = palette[p + 2]
            dst[outIdx + 3] = if idx < trns.Length { trns[idx] } else { uint8(255) }
          }
          return
        }
        if color == 2 {
          let tr = if hasTrns { (int32(trns[0]) << 8) | int32(trns[1]) } else { -1 }
          let tg = if hasTrns { (int32(trns[2]) << 8) | int32(trns[3]) } else { -1 }
          let tb = if hasTrns { (int32(trns[4]) << 8) | int32(trns[5]) } else { -1 }
          for i in 0 ... passWidth {
            var r uint8
            var g uint8
            var b uint8
            var alpha = uint8(255)
            if depth == 8 {
              let off = i * 3
              r = src[off]
              g = src[off + 1]
              b = src[off + 2]
              if hasTrns && int32(r) == tr && int32(g) == tg && int32(b) == tb { alpha = uint8(0) }
            } else {
              let off = i * 6
              let rr = (int32(src[off]) << 8) | int32(src[off + 1])
              let gg = (int32(src[off + 2]) << 8) | int32(src[off + 3])
              let bb = (int32(src[off + 4]) << 8) | int32(src[off + 5])
              r = src[off]
              g = src[off + 2]
              b = src[off + 4]
              if hasTrns && rr == tr && gg == tg && bb == tb { alpha = uint8(0) }
            }
            let outIdx = (rowOffset + startX + i * stepX) * 4
            dst[outIdx] = r
            dst[outIdx + 1] = g
            dst[outIdx + 2] = b
            dst[outIdx + 3] = alpha
          }
          return
        }
        if color == 4 {
          let stride = if depth == 8 { 2 } else { 4 }
          let alphaShift = if depth == 8 { 1 } else { 2 }
          for i in 0 ... passWidth {
            let off = i * stride
            let gray8 = src[off]
            let outIdx = (rowOffset + startX + i * stepX) * 4
            dst[outIdx] = gray8
            dst[outIdx + 1] = gray8
            dst[outIdx + 2] = gray8
            dst[outIdx + 3] = src[off + alphaShift]
          }
          return
        }
        let stride = if depth == 8 { 4 } else { 8 }
        let step = if depth == 8 { 1 } else { 2 }
        for i in 0 ... passWidth {
          let off = i * stride
          let outIdx = (rowOffset + startX + i * stepX) * 4
          dst[outIdx] = src[off]
          dst[outIdx + 1] = src[off + step]
          dst[outIdx + 2] = src[off + step * 2]
          dst[outIdx + 3] = src[off + step * 3]
        }
      }
  }
}
