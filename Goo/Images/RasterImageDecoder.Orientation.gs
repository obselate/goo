package Goo

import System
import System.Buffers.Binary
import System.Threading

internal unsafe partial class RasterImageDecoder {
  shared {
    private func OrientedBounds(bounds RasterDecodeBounds, orientation int32) RasterDecodeBounds ->
    RasterDecodeBounds{Limits: bounds.Limits,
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

    private func ReadWebpOrientation(bytes ReadOnlySpan[uint8], token CancellationToken) int32 {
      if bytes.Length < 12 { return 1 }
      let riffSize = BinaryPrimitives.ReadUInt32LittleEndian(bytes.Slice(4, 4))
      if riffSize < 4u || int64(riffSize) + 8 > bytes.Length { return 1 }
      let riffEnd = 8 + int32(riffSize)
      var offset = 12
      var orientation = 1
      var found = false
      var malformed = false
      while offset + 8 <= riffEnd {
        token.ThrowIfCancellationRequested()
        let kind = U32(bytes, offset)
        let chunkSize = BinaryPrimitives.ReadUInt32LittleEndian(bytes.Slice(offset + 4, 4))
        let stride = 8 + int64(chunkSize) + (int64(chunkSize) & 1L)
        if int64(offset) + stride > riffEnd { return 1 }
        if kind == 0x45584946u {
          var payload = bytes.Slice(offset + 8, int32(chunkSize))
          if payload.Length >= 6 && payload[0] == 69 && payload[1] == 120
            && payload[2] == 105 && payload[3] == 102 && payload[4] == 0 && payload[5] == 0 {
              payload = payload.Slice(6)
            }
          ApplyTiffOrientation(payload, ref found, ref malformed, ref orientation)
          if malformed { return 1 }
        }
        offset += int32(stride)
      }
      if offset != riffEnd { return 1 }
      return if malformed { 1 } else { orientation }
    }

    private func TiffOrientation(bytes ReadOnlySpan[uint8]) int32 {
      if bytes.Length < 8 { return 0 }
      let little = bytes[0] == 73 && bytes[1] == 73
      if !little && !(bytes[0] == 77 && bytes[1] == 77) { return 0 }
      if Tiff16(bytes, 2, little) != 42 { return 0 }
      let start = Tiff32(bytes, 4, little)
      if start < 8u || int64(start) + 2 > bytes.Length { return 0 }
      let count = Tiff16(bytes, int32(start), little)
      if int64(start) + 2 + int64(count) * 12 + 4 > bytes.Length {
        return 0
      }
      var orientation = 1
      var found = false
      for i in 0 ... count {
        let offset = int32(start) + 2 + i * 12
        if Tiff16(bytes, offset, little) != 0x0112 { continue }
        if found || Tiff16(bytes, offset + 2, little) != 3 || Tiff32(bytes, offset + 4, little) != 1u {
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
        if orientation == 1 { return ImageSource.Transfer(width, height, pixels.ToArray(), () -> { }) }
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
        return ImageSource.Transfer(targetWidth, targetHeight, output, () -> { })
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
