package Goo

import System
import System.Buffers.Binary
import System.IO
import System.Threading

/// Converts consumer-decoded straight RGBA samples from bounded ICC profiles to SDR sRGB.
internal shared class ImageColorProfile {
  internal const MaxProfileBytes int32 = 4194304
  private let srgbLut []uint8 = [8192]uint8

  init { for i in 0 ... 8192 { srgbLut[i] = encExact(float64(i) / 8191.0) } }

  private func need(ok bool, msg string) { if !ok { throw InvalidDataException(msg) } }
  private func unsup(ok bool, msg string) { if !ok { throw NotSupportedException(msg) } }

  /// Converts straight RGBA8 samples in place before ImageSource.Transfer or alpha premultiplication.
  /// Alpha bytes are unchanged. Failed or cancelled output must not be published.
  /// @param profile The complete ICC v2/v4 profile, at most 4 MiB.
  /// @param straightRgba The nonempty RGBA8 buffer. Its length must be divisible by four.
  /// @param gray True for original gray samples replicated into the RGB channels.
  /// @param cancellationToken Cancels conversion before publication.
  /// @returns Success, InvalidData, Unsupported for LUT or incompatible profiles, or Cancelled.
  internal func ToSrgb(profile ReadOnlyMemory[uint8], straightRgba Span[uint8], gray bool,
    cancellationToken CancellationToken) ImageDecodeStatus {
    if straightRgba.Length == 0 || straightRgba.Length % 4 != 0 {
      throw ArgumentException("Complete RGBA pixel buffer required", "straightRgba")
    }
    try {
      cancellationToken.ThrowIfCancellationRequested()
      Convert(profile.Span, gray, straightRgba, cancellationToken)
      return ImageDecodeStatus.Success
    } catch (_ OperationCanceledException) { return ImageDecodeStatus.Cancelled }
      catch (_ InvalidDataException) { return ImageDecodeStatus.InvalidData }
      catch (_ NotSupportedException) { return ImageDecodeStatus.Unsupported }
  }

  internal func Convert(p ReadOnlySpan[uint8], gray bool, px Span[uint8], token CancellationToken) {
    need(p.Length >= 132 && p.Length <= MaxProfileBytes
      && u32(p, 0) == uint32(p.Length) && u32(p, 36) == 0x61637370u, "Invalid ICC")
    unsup((p[8] == 2 || p[8] == 4) && u32(p, 20) == 0x58595A20u
      && u32(p, 12) is (0x73636E72u or 0x6D6E7472u or 0x73706163u)
      && u32(p, 16) == (gray ? 0x47524159u : 0x52474220u), "Unsupported ICC")
    let count = int32(u32(p, 128))
    need(u32(p, 128) <= uint32((p.Length - 132) / 12), "Invalid ICC table")
    for i in 0 ... count {
      let b = 132 + i * 12
      let (t, o, l) = (u32(p, b), u32(p, b + 4), u32(p, b + 8))
      need(o >= uint32(132 + count * 12) && l >= 8u && int64(o) + l <= p.Length, "Invalid ICC tag")
      let k = u32(p, int32(o))
      unsup(t is not(0x41324230u or 0x41324231u or 0x41324232u or 0x44324230u or 0x44324231u
        or 0x44324232u or 0x44324233u)
        && k is not(0x6D667431u or 0x6D667432u or 0x6D414220u or 0x6D424120u), "LUT ICC unsupported")
    }
    if gray {
      let (trc, lut) = (curveTable(tag(p, 0x6B545243u)), [256]uint8)
      let _ = xyz(tag(p, 0x77747074u), 0)
      for i in 0 ... 256 { lut[i] = encExact(trc[i]) }
      for off in 0 ... px.Length / 4 {
        if (off & 16383) == 0 { token.ThrowIfCancellationRequested() }
        let v = lut[int32(px[off * 4])]
        for c in 0 ... 3 { px[off * 4 + c] = v }
      }
      return
    }
    let rt = tag(p, 0x72545243u)
    let gt = tag(p, 0x67545243u)
    let bt = tag(p, 0x62545243u)
    let red = curveTable(rt)
    let green = rt.SequenceEqual(gt) ? red : curveTable(gt)
    let blue = rt.SequenceEqual(bt) ? red : (gt.SequenceEqual(bt) ? green : curveTable(bt))
    let m = [9]float64
    let xyzTags = []uint32{ 0x7258595Au, 0x6758595Au, 0x6258595Au }
    for col in 0 ... 3 {
      let s = tag(p, xyzTags[col])
      let (x, y, z) = (xyz(s, 0), xyz(s, 1), xyz(s, 2))
      m[col] = 3.1338561 * x - 1.6168667 * y - 0.4906146 * z
      m[col + 3] = -0.9787684 * x + 1.9161415 * y + 0.0334540 * z
      m[col + 6] = 0.0719453 * x - 0.2289914 * y + 1.4052427 * z
    }
    for off in 0 ... px.Length / 4 {
      if (off & 16383) == 0 { token.ThrowIfCancellationRequested() }
      let idx = off * 4
      let (r, g, b) = (red[int32(px[idx])], green[int32(px[idx + 1])], blue[int32(px[idx + 2])])
      for row in 0 ... 3 {
        px[idx + row] = enc(m[row * 3] * r + m[row * 3 + 1] * g + m[row * 3 + 2] * b)
      }
    }
  }

  private func tag(p ReadOnlySpan[uint8], name uint32) ReadOnlySpan[uint8] {
    var res ReadOnlySpan[uint8]
    for i in 0 ... int32(u32(p, 128)) {
      let o = 132 + i * 12
      if u32(p, o) != name { continue }
      need(res.IsEmpty, "Duplicate ICC tag")
      res = p.Slice(int32(u32(p, o + 4)), int32(u32(p, o + 8)))
    }
    unsup(!res.IsEmpty, "Missing ICC tag")
    return res
  }

  private func xyz(t ReadOnlySpan[uint8], ch int32) float64 {
    need(t.Length >= 20 && u32(t, 0) == 0x58595A20u, "Invalid ICC XYZ")
    return fix(t, 8 + ch * 4)
  }

  private func curveTable(t ReadOnlySpan[uint8]) []float64 {
    need(t.Length >= 12, "Truncated ICC curve")
    let (kind, tbl, p) = (u32(t, 0), [256]float64, [7]float64)
    var (count, fn, gamma) = (0, 0, 0.0)
    if kind == 0x63757276u {
      need(int64(u32(t, 8)) * 2 <= t.Length - 12, "Truncated ICC curve")
      count = int32(u32(t, 8))
      if count == 1 {
        gamma = float64(u16(t, 12)) / 256.0
        need(gamma > 0.0, "Invalid ICC gamma")
      }
    } else if kind == 0x70617261u {
      fn = u16(t, 8)
      count = switch fn { case 0: 1 case 1: 3 case 2: 4 case 3: 5 case 4: 7 default: 0 }
      unsup(count != 0, "Unsupported ICC curve")
      need(count * 4 <= t.Length - 12, "Truncated ICC params")
      for i in 0 ... count { p[i] = fix(t, 12 + i * 4) }
      need(p[0] > 0.0 && (fn == 0 || p[1] > 0.0), "Invalid ICC params")
    } else { throw NotSupportedException("Unsupported ICC curve") }
    for i in 0 ... 256 {
      let x = float64(i) / 255.0
      let v = if kind == 0x70617261u { paramVal(x, fn, p) }
        else if count == 0 { x }
        else if count == 1 { Math.Pow(x, gamma) }
        else {
          let pos = x * float64(count - 1)
          let f = int32(pos)
          let (a, b) = (float64(u16(t, 12 + f * 2)), float64(u16(t, 12 + Math.Min(f + 1, count - 1) * 2)))
          (a + (b - a) * (pos - f)) / 65535.0
        }
      need(Double.IsFinite(v) && v >= 0.0 && v <= 1.0001 && (i == 0 || v >= tbl[i - 1]), "Invalid ICC curve")
      tbl[i] = v
    }
    return tbl
  }

  private func paramVal(x float64, fn int32, p []float64) float64 {
    if fn == 0 { return Math.Pow(x, p[0]) }
    let t = p[1] * x + p[2]
    let pw = t > 0.0 ? Math.Pow(t, p[0]) : 0.0
    return switch fn {
      case 1: x >= -p[2] / p[1] ? pw : 0.0
      case 2: x >= -p[2] / p[1] ? pw + p[3] : p[3]
      case 3: x >= p[4] ? pw : p[3] * x
      default: x >= p[4] ? pw + p[5] : p[3] * x + p[6]
    }
  }

  private func encExact(v float64) uint8 {
    let l = Math.Clamp(v, 0.0, 1.0)
    return uint8(Math.Round((l <= 0.0031308 ? l * 12.92 : 1.055 * Math.Pow(l, 1.0 / 2.4) - 0.055) * 255.0))
  }

  private func enc(v float64) uint8 ->
    v <= 0.0 ? uint8(0) : (v >= 1.0 ? uint8(255) : srgbLut[int32(v * 8191.0 + 0.5)])
  private func u16(b ReadOnlySpan[uint8], o int32) int32 -> RasterImageDecoder.U16(b, o)
  private func u32(b ReadOnlySpan[uint8], o int32) uint32 -> RasterImageDecoder.U32(b, o)
  private func fix(b ReadOnlySpan[uint8], o int32) float64 ->
    float64(BinaryPrimitives.ReadInt32BigEndian(b.Slice(o, 4))) / 65536.0
}
