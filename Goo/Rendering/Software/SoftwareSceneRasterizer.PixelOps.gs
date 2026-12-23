package Goo

import System
import System.Numerics
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Runtime.Intrinsics
import System.Runtime.Intrinsics.Arm
import System.Runtime.Intrinsics.X86

internal struct SoftwarePixelBuffer {
  internal var Words ([]uint32)?
  internal var Bytes ([]uint8)?
  internal var Length int32

  shared {
    internal func FromWords(words []uint32, length int32) SoftwarePixelBuffer ->
      SoftwarePixelBuffer{Words: words, Length: length}

    internal func FromBytes(bytes []uint8, pixelLength int32) SoftwarePixelBuffer ->
      SoftwarePixelBuffer{Bytes: bytes, Length: pixelLength}
  }
}

internal class SoftwarePixelOps {
  shared {
    internal func SwizzleBgraToRgbaInPlace(bytes Span[uint8]) {
      var offset = 0
      if Vector128.IsHardwareAccelerated && bytes.Length >= 16 {
        let mask = Vector128.Create(
          uint8(2), uint8(1), uint8(0), uint8(3),
          uint8(6), uint8(5), uint8(4), uint8(7),
          uint8(10), uint8(9), uint8(8), uint8(11),
          uint8(14), uint8(13), uint8(12), uint8(15))
        let simdEnd = bytes.Length & ~15
        while offset < simdEnd {
          let chunk = Vector128.LoadUnsafe(in bytes[offset])
          Vector128.StoreUnsafe(Vector128.Shuffle(chunk, mask), ref bytes[offset])
          offset += 16
        }
      }
      while offset + 4 <= bytes.Length {
        let b = bytes[offset]
        bytes[offset] = bytes[offset + 2]
        bytes[offset + 2] = b
        offset += 4
      }
    }

    internal func CopyBgraToRgba(source ReadOnlySpan[uint32], target Span[uint32]) {
      var x = 0
      if Vector128.IsHardwareAccelerated {
        let mask = Vector128.Create(
          uint8(2), uint8(1), uint8(0), uint8(3),
          uint8(6), uint8(5), uint8(4), uint8(7),
          uint8(10), uint8(9), uint8(8), uint8(11),
          uint8(14), uint8(13), uint8(12), uint8(15))
        let end = source.Length & ~3
        while x < end {
          let chunk = Vector128.AsByte(Vector128.LoadUnsafe(in source[x]))
          Vector128.StoreUnsafe(Vector128.AsUInt32(Vector128.Shuffle(chunk, mask)), ref target[x])
          x += 4
        }
      }
      while x < source.Length {
        let word = source[x]
        target[x] = (word & 0xFF00FF00u) | ((word >> 16) & 255u) | ((word & 255u) << 16)
        x++
      }
    }
  }
}

private sealed partial class SoftwareRasterBand {
  shared {
    @MethodImpl(MethodImplOptions.AggressiveInlining)
    private func ClampZeroTo(value Vector128[float32], upper Vector128[float32]) Vector128[float32] {
      let zero = Vector128[float32].Zero
      return Vector128.ConditionalSelect(
        Vector128.GreaterThan(value, zero),
        Vector128.ConditionalSelect(Vector128.LessThan(value, upper), value, upper),
        zero)
    }

    @MethodImpl(MethodImplOptions.AggressiveInlining)
    internal func Encode(color Vector4) uint32 {
      let rgba = Unsafe.BitCast[Vector4, Vector128[float32]](color)
      let bytes = RoundByteVector(ClampZeroTo(rgba, Vector128.Create(1.0F)))
      return PackChannels(SwapRedBlue(bytes))
    }

    @MethodImpl(MethodImplOptions.AggressiveInlining)
    private func PackChannels(bgra Vector128[uint32]) uint32 {
      let words = if Sse2.IsSupported {
        Vector128.AsUInt16(Sse2.PackSignedSaturate(Vector128.AsInt32(bgra), Vector128[int32].Zero))
      } else if AdvSimd.IsSupported {
        let low = AdvSimd.ExtractNarrowingSaturateLower(bgra)
        AdvSimd.ExtractNarrowingSaturateUpper(low, Vector128[uint32].Zero)
      } else { Vector128.Narrow(bgra, Vector128[uint32].Zero) }
      return SaturateBytes(words, Vector128[uint16].Zero).GetElement(0)
    }

    @MethodImpl(MethodImplOptions.AggressiveInlining)
    private func SwapRedBlue(value Vector128[uint32]) Vector128[uint32] ->
      Vector128.Shuffle(value, Vector128.Create(2u, 1u, 0u, 3u))

    private func Blend(ref pixel uint32, color Vector4) {
      if color.W >= 1.0F {
        pixel = Encode(color)
        return
      }
      if color == Vector4.Zero { return }
      let dst = Vector128.AsByte(Vector128.CreateScalar(pixel))
      let channels = SwapRedBlue(Vector128.WidenLower(Vector128.WidenLower(dst)))
      let backdrop = Unsafe.BitCast[Vector128[float32], Vector4](Vector128.ConvertToSingle(Vector128.AsInt32(channels)))
      let remaining = (1.0F - color.W) / 255.0F
      pixel = Encode(color + backdrop * remaining)
    }

    private func BlendSolid(row Span[uint32], source uint32) {
      if source == 0u { return }
      let opacity = source >> 24
      var x = 0
      if Vector256.IsHardwareAccelerated && row.Length >= 8 {
        let src256 = Vector256.WidenLower(Vector256.AsByte(Vector256.Create(source)))
        let keep256 = Vector256.Create(uint16(255u - opacity))
        let bias256 = Vector256.Create(uint16(128))
        let end256 = row.Length & ~7
        while x < end256 {
          let dst = Vector256.AsByte(Vector256.LoadUnsafe(in row[x]))
          let low = Vector256.WidenLower(dst) * keep256 + bias256
          let high = Vector256.WidenUpper(dst) * keep256 + bias256
          let rLow = src256 + ((low + (low >> 8)) >> 8)
          let rHigh = src256 + ((high + (high >> 8)) >> 8)
          let packed = SaturateBytes256(rLow, rHigh)
          Vector256.StoreUnsafe(packed, ref row[x])
          x += 8
        }
      }
      let src = Vector128.WidenLower(Vector128.AsByte(Vector128.Create(source)))
      let keep = Vector128.Create(uint16(255u - opacity))
      let bias = Vector128.Create(uint16(128))
      let end = row.Length & ~3
      while x < end {
        let dst = Vector128.AsByte(Vector128.LoadUnsafe(in row[x]))
        let low = Vector128.WidenLower(dst) * keep + bias
        let high = Vector128.WidenUpper(dst) * keep + bias
        let result = SaturateBytes(src + ((low + (low >> 8)) >> 8), src + ((high + (high >> 8)) >> 8))
        Vector128.StoreUnsafe(result, ref row[x])
        x += 4
      }
      while x < row.Length {
        row[x] = BlendPacked(row[x], source)
        x++
      }
    }

    @MethodImpl(MethodImplOptions.AggressiveInlining)
    private func BlendPacked(destination uint32, source uint32) uint32 {
      let retain = 255u - (source >> 24)
      var pixel = 0u
      for shift in 0 ... 4 {
        let bit = shift * 8
        let channel = (((destination >> bit) & 255u) * retain) + 128u
        let sum = ((source >> bit) & 255u) + ((channel + (channel >> 8)) >> 8)
        pixel |= Math.Min(sum, 255u) << bit
      }
      return pixel
    }

    @MethodImpl(MethodImplOptions.AggressiveInlining)
    private func BlendPacked(destination Vector128[uint32], source Vector128[uint32]) Vector128[uint32] {
      let retain = Vector128.AsByte((Vector128.Create(255u) - (source >> 24)) * Vector128.Create(0x01010101u))
      let dst = Vector128.AsByte(destination)
      let src = Vector128.AsByte(source)
      let bias = Vector128.Create(uint16(128))
      let low = Vector128.WidenLower(dst) * Vector128.WidenLower(retain) + bias
      let high = Vector128.WidenUpper(dst) * Vector128.WidenUpper(retain) + bias
      return SaturateBytes(Vector128.WidenLower(src) + ((low + (low >> 8)) >> 8),
        Vector128.WidenUpper(src) + ((high + (high >> 8)) >> 8))
    }

    @MethodImpl(MethodImplOptions.AggressiveInlining)
    private func SaturateBytes(low Vector128[uint16], high Vector128[uint16]) Vector128[uint32] {
      if Sse2.IsSupported {
        return Vector128.AsUInt32(Sse2.PackUnsignedSaturate(Vector128.AsInt16(low), Vector128.AsInt16(high)))
      }
      if AdvSimd.IsSupported {
        let narrowLow = AdvSimd.ExtractNarrowingSaturateLower(low)
        return Vector128.AsUInt32(AdvSimd.ExtractNarrowingSaturateUpper(narrowLow, high))
      }
      let maximum = Vector128.Create(uint16(255))
      return Vector128.AsUInt32(Vector128.Narrow(Vector128.Min(low, maximum), Vector128.Min(high, maximum)))
    }

    @MethodImpl(MethodImplOptions.AggressiveInlining)
    private func SaturateBytes256(low Vector256[uint16], high Vector256[uint16]) Vector256[uint32] {
      let lo = SaturateBytes(low.GetLower(), low.GetUpper())
      let hi = SaturateBytes(high.GetLower(), high.GetUpper())
      return Vector256.Create(lo, hi)
    }

    @MethodImpl(MethodImplOptions.AggressiveInlining)
    private func RoundByteVector(value Vector128[float32]) Vector128[uint32] ->
      RoundByteValues(value * Vector128.Create(255.0F))

    @MethodImpl(MethodImplOptions.AggressiveInlining)
    private func RoundByteValues(value Vector128[float32]) Vector128[uint32] {
      // At 1.5 * 2^23 the float spacing is one, giving ties-to-even byte rounding.
      let rounded = value + Vector128.Create(12582912.0F)
      return Vector128.AsUInt32(rounded) - Vector128.Create(0x4b400000u)
    }

    private func BlendCoverageVectors(row Span[uint32], mask ReadOnlySpan[uint8], color Vector4) {
      let red = Vector128.Create(color.X)
      let green = Vector128.Create(color.Y)
      let blue = Vector128.Create(color.Z)
      let alpha = Vector128.Create(color.W)
      let inv255 = Vector128.Create(1.0F / 255.0F)
      let one = Vector128.Create(1.0F)
      let zero = Vector128[float32].Zero
      let byteMask = Vector128.Create(255u)
      var offset = 0
      while offset + 4 <= row.Length {
        let raw = Vector128.Create(
          float32(mask[offset]), float32(mask[offset + 1]),
          float32(mask[offset + 2]), float32(mask[offset + 3]))
        if Vector128.EqualsAll(raw, zero) {
          offset += 4
          continue
        }
        let cov = raw * inv255
        let dst = Vector128.LoadUnsafe(in row[offset])
        let keep = (one - alpha * cov) * inv255
        let dr = Vector128.ConvertToSingle(Vector128.AsInt32((dst >> 16) & byteMask))
        let dg = Vector128.ConvertToSingle(Vector128.AsInt32((dst >> 8) & byteMask))
        let db = Vector128.ConvertToSingle(Vector128.AsInt32(dst & byteMask))
        let da = Vector128.ConvertToSingle(Vector128.AsInt32(dst >> 24))
        let outR = RoundByteVector(ClampZeroTo(red * cov + dr * keep, one))
        let outG = RoundByteVector(ClampZeroTo(green * cov + dg * keep, one))
        let outB = RoundByteVector(ClampZeroTo(blue * cov + db * keep, one))
        let outA = RoundByteVector(ClampZeroTo(alpha * cov + da * keep, one))
        Vector128.StoreUnsafe((outA << 24) | (outR << 16) | (outG << 8) | outB, ref row[offset])
        offset += 4
      }
      while offset < row.Length {
        let cov = float32(mask[offset]) * (1.0F / 255.0F)
        if cov > 0.0F { Blend(ref row[offset], color * cov) }
        offset++
      }
    }
  }
}
