package Goo

import System
import System.Buffers.Binary
import System.Threading

internal unsafe partial class RasterImageDecoder {
  shared {
    private const ChunkExifUpper uint32 = 0x45584946u
    private const ChunkIccpUpper uint32 = 0x49434350u
    private const TiffLittleEndianByte uint8 = uint8('I')
    private const TiffBigEndianByte uint8 = uint8('M')
    private const TiffMagic int32 = 42
    private const TiffTagOrientation int32 = 0x0112
    private const TiffTypeShort int32 = 3
    private const TiffHeaderBytes int32 = 8
    private const TiffIfdEntryBytes int32 = 12

    private func HasExifHeader(bytes ReadOnlySpan[uint8]) bool ->
      bytes.Length >= 6 && bytes[0] == uint8('E') && bytes[1] == uint8('x')
      && bytes[2] == uint8('i') && bytes[3] == uint8('f') && bytes[4] == 0 && bytes[5] == 0

    private func OrientedBounds(bounds RasterDecodeBounds, orientation int32) RasterDecodeBounds ->
    RasterDecodeBounds{Options: bounds.Options,
      MaxWidth: if orientation >= 5 { bounds.MaxHeight } else { bounds.MaxWidth },
      MaxHeight: if orientation >= 5 { bounds.MaxWidth } else { bounds.MaxHeight }}

    private func ApplyTiffOrientation(tiff ReadOnlySpan[uint8], ref found bool, ref malformed bool,
      ref orientation int32) {
        if found {
          malformed = true
          return
        }
        found = true
        let parsed = TiffOrientation(tiff)
        if parsed == 0 {
          malformed = true
          return
        }
        orientation = parsed
      }

    private func ReadWebpMetadata(bytes ReadOnlySpan[uint8], readProfile bool, token CancellationToken,
      out orientation int32, out profile ([]uint8)?) {
      orientation = 1
      profile = nil
      if bytes.Length < WebpHeaderBytes { return }
      let riffSize = BinaryPrimitives.ReadUInt32LittleEndian(bytes.Slice(4, 4))
      if riffSize < 4u || int64(riffSize) + 8 > bytes.Length { return }
      let riffEnd = 8 + int32(riffSize)
      var offset = WebpHeaderBytes
      var found = false
      var malformed = false
      while offset + 8 <= riffEnd {
        token.ThrowIfCancellationRequested()
        let kind = U32(bytes, offset)
        let chunkSize = BinaryPrimitives.ReadUInt32LittleEndian(bytes.Slice(offset + 4, 4))
        let stride = 8 + int64(chunkSize) + (int64(chunkSize) & 1L)
        if int64(offset) + stride > riffEnd {
          orientation = 1
          return
        }
        if kind == ChunkExifUpper {
          var payload = bytes.Slice(offset + 8, int32(chunkSize))
          if HasExifHeader(payload) { payload = payload.Slice(6) }
          ApplyTiffOrientation(payload, ref found, ref malformed, ref orientation)
        } else if readProfile && kind == ChunkIccpUpper {
          if profile != nil { throw System.IO.InvalidDataException("Duplicate WebP ICC profile") }
          if chunkSize == 0u || int64(chunkSize) > ImageColorProfile.MaxProfileBytes {
            throw System.IO.InvalidDataException("Invalid WebP ICC profile size")
          }
          profile = bytes.Slice(offset + 8, int32(chunkSize)).ToArray()
        }
        offset += int32(stride)
      }
      if offset != riffEnd || malformed { orientation = 1 }
    }

    private func TiffOrientation(bytes ReadOnlySpan[uint8]) int32 {
      if bytes.Length < TiffHeaderBytes { return 0 }
      let little = bytes[0] == TiffLittleEndianByte && bytes[1] == TiffLittleEndianByte
      if !little && !(bytes[0] == TiffBigEndianByte && bytes[1] == TiffBigEndianByte) { return 0 }
      if Tiff16(bytes, 2, little) != TiffMagic { return 0 }
      let start = Tiff32(bytes, 4, little)
      if start < uint32(TiffHeaderBytes) || int64(start) + 2 > bytes.Length { return 0 }
      let count = Tiff16(bytes, int32(start), little)
      if int64(start) + 2 + int64(count) * TiffIfdEntryBytes + 4 > bytes.Length {
        return 0
      }
      var orientation = 1
      var found = false
      for i in 0 ... count {
        let offset = int32(start) + 2 + i * TiffIfdEntryBytes
        if Tiff16(bytes, offset, little) != TiffTagOrientation { continue }
        if found || Tiff16(bytes, offset + 2, little) != TiffTypeShort || Tiff32(bytes, offset + 4, little) != 1u {
          return 0
        }
        found = true
        orientation = Tiff16(bytes, offset + 8, little)
        if orientation < 1 || orientation > 8 { return 0 }
      }
      return orientation
    }

    private func Tiff16(bytes ReadOnlySpan[uint8], offset int32, little bool) int32 ->
    if little { int32(BinaryPrimitives.ReadUInt16LittleEndian(bytes.Slice(offset, 2))) }
    else { int32(BinaryPrimitives.ReadUInt16BigEndian(bytes.Slice(offset, 2))) }

    private func Tiff32(bytes ReadOnlySpan[uint8], offset int32, little bool) uint32 ->
    if little { BinaryPrimitives.ReadUInt32LittleEndian(bytes.Slice(offset, 4)) }
    else { BinaryPrimitives.ReadUInt32BigEndian(bytes.Slice(offset, 4)) }

    private func OrientedSource(width int32, height int32, pixels ReadOnlySpan[uint8], orientation int32,
      token CancellationToken) ImageSource {
        if orientation == 1 { return ImageSource.Adopt(width, height, pixels.ToArray()) }
        let output = [pixels.Length]uint8
        let targetWidth = if orientation >= 5 { height } else { width }
        let targetHeight = if orientation >= 5 { width } else { height }
        let step = OrientationStep(height, orientation)
        for y in 0 ... height {
          token.ThrowIfCancellationRequested()
          var target = OrientationRow(width, height, y, orientation)
          for x in 0 ... width {
            pixels.Slice((y * width + x) * 4, 4).CopyTo(output.AsSpan(target * 4, 4))
            target += step
          }
        }
        return ImageSource.Adopt(targetWidth, targetHeight, output)
      }

    private func OrientationStep(height int32, orientation int32) int32 -> switch orientation {
      case 2 or 3: -1
      case 5 or 6: height
      case 7 or 8: -height
      default: 1
    }

    private func OrientationRow(width int32, height int32, y int32, orientation int32) int32 -> switch orientation {
      case 2: y * width + width - 1
      case 3: (height - y) * width - 1
      case 4: (height - y - 1) * width
      case 5: y
      case 6: height - y - 1
      case 7: width * height - y - 1
      case 8: height * (width - 1) + y
      default: y * width
    }
  }
}
