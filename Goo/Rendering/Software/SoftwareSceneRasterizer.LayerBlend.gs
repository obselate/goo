package Goo

import System
import System.Numerics
import System.Runtime.CompilerServices
import System.Runtime.Intrinsics

private sealed partial class SoftwareRasterBand {
    shared {
        private func BlendLayerSpan(dst Span[uint32], src ReadOnlySpan[uint32], opacity float32, mode BlendMode) {
            let packedSourceOver = mode == BlendMode.Normal && opacity == 1.0F
            let fraction = Vector128.Create(opacity)
            let end = dst.Length & ~3
            var x = 0
            while x < end {
                let backdrop = Vector128.LoadUnsafe(in dst[x])
                let source = Vector128.LoadUnsafe(in src[x])
                let pixel = packedSourceOver ? BlendPacked(backdrop, source)
                    : BlendLayerVector(backdrop, source, fraction, mode)
                Vector128.StoreUnsafe(pixel, ref dst[x])
                x += 4
            }
            while x < dst.Length {
                dst[x] = packedSourceOver ? BlendPacked(dst[x], src[x])
                    : BlendLayerVector(Vector128.CreateScalar(dst[x]), Vector128.CreateScalar(src[x]), fraction, mode)
                        .GetElement(0)
                x++
            }
        }

        private func BlendLayerVector(backdrop Vector128[uint32], source Vector128[uint32],
            opacity Vector128[float32], mode BlendMode) Vector128[uint32] {
            let one = Vector128.Create(1.0F)
            let originalAlpha = LayerChannel(source, 24)
            let sa = originalAlpha * opacity
            let ba = LayerChannel(backdrop, 24)
            let keep = one - sa
            let alpha = RoundByteVector(sa + ba * keep) << 24
            if mode == BlendMode.Normal {
                return alpha
                    | (RoundByteVector(LayerChannel(source, 16) * opacity + LayerChannel(backdrop, 16) * keep) << 16)
                    | (RoundByteVector(LayerChannel(source, 8) * opacity + LayerChannel(backdrop, 8) * keep) << 8)
                    | RoundByteVector(LayerChannel(source, 0) * opacity + LayerChannel(backdrop, 0) * keep)
            }
            let minimum = Vector128.Create(1.0F / 255.0F)
            let sourceInverse = one / Vector128.MaxNative(originalAlpha, minimum)
            let backdropInverse = one / Vector128.MaxNative(ba, minimum)
            let weight = sa * ba
            let gain = (one - ba) * opacity
            if int32(mode) >= 12 {
                return alpha | BlendNonseparableLayerVector(backdrop, source,
                    backdropInverse, sourceInverse, weight, gain, keep, mode)
            }
            return alpha
                | (ShadeBlendChannel(LayerChannel(backdrop, 16), LayerChannel(source, 16),
                    backdropInverse, sourceInverse, weight, gain, keep, mode) << 16)
                | (ShadeBlendChannel(LayerChannel(backdrop, 8), LayerChannel(source, 8),
                    backdropInverse, sourceInverse, weight, gain, keep, mode) << 8)
                | ShadeBlendChannel(LayerChannel(backdrop, 0), LayerChannel(source, 0),
                    backdropInverse, sourceInverse, weight, gain, keep, mode)
        }

        private func BlendNonseparableLayerVector(backdrop Vector128[uint32], source Vector128[uint32],
            backdropInverse Vector128[float32], sourceInverse Vector128[float32],
            weight Vector128[float32], gain Vector128[float32], keep Vector128[float32],
            mode BlendMode) Vector128[uint32] {
            let one = Vector128.Create(1.0F)
            let epsilon = Vector128.Create(1e-20F)
            let br = LayerChannel(backdrop, 16)
            let bg = LayerChannel(backdrop, 8)
            let bb = LayerChannel(backdrop, 0)
            let sr = LayerChannel(source, 16)
            let sg = LayerChannel(source, 8)
            let sb = LayerChannel(source, 0)
            let cr = Vector128.MinNative(br * backdropInverse, one)
            let cg = Vector128.MinNative(bg * backdropInverse, one)
            let cb = Vector128.MinNative(bb * backdropInverse, one)
            let tr = Vector128.MinNative(sr * sourceInverse, one)
            let tg = Vector128.MinNative(sg * sourceInverse, one)
            let tb = Vector128.MinNative(sb * sourceInverse, one)
            let srcLum = LayerLuminance(tr, tg, tb)
            let dstLum = LayerLuminance(cr, cg, cb)
            let useSource = mode == BlendMode.Hue || mode == BlendMode.Color
            let lum = mode == BlendMode.Luminosity ? srcLum : dstLum
            let center = useSource ? srcLum : dstLum
            var red = (useSource ? tr : cr) - center
            var green = (useSource ? tg : cg) - center
            var blue = (useSource ? tb : cb) - center
            if mode == BlendMode.Hue || mode == BlendMode.Saturation {
                let srcSat = Vector128.MaxNative(tr, Vector128.MaxNative(tg, tb)) - Vector128.MinNative(tr, Vector128.MinNative(tg, tb))
                let dstSat = Vector128.MaxNative(cr, Vector128.MaxNative(cg, cb)) - Vector128.MinNative(cr, Vector128.MinNative(cg, cb))
                let from = useSource ? srcSat : dstSat
                let to = useSource ? dstSat : srcSat
                let ratio = Vector128.ConditionalSelect(Vector128.GreaterThan(from, epsilon),
                    to / Vector128.MaxNative(from, epsilon), Vector128[float32].Zero)
                red *= ratio
                green *= ratio
                blue *= ratio
            }
            let low = Vector128.MinNative(red, Vector128.MinNative(green, blue))
            let high = Vector128.MaxNative(red, Vector128.MaxNative(green, blue))
            let down = Vector128.ConditionalSelect(Vector128.LessThan(lum + low, Vector128[float32].Zero),
                lum / Vector128.MaxNative(-low, epsilon), one)
            let up = Vector128.ConditionalSelect(Vector128.GreaterThan(lum + high, one),
                (one - lum) / Vector128.MaxNative(high, epsilon), one)
            let scale = Vector128.MinNative(down, up)
            let r = sr * gain + (lum + red * scale) * weight + br * keep
            let g = sg * gain + (lum + green * scale) * weight + bg * keep
            let b = sb * gain + (lum + blue * scale) * weight + bb * keep
            return RoundByteVector(Vector128.Clamp(r, Vector128[float32].Zero, one)) << 16
                | (RoundByteVector(Vector128.Clamp(g, Vector128[float32].Zero, one)) << 8)
                | RoundByteVector(Vector128.Clamp(b, Vector128[float32].Zero, one))
        }

        private func LayerLuminance(r Vector128[float32], g Vector128[float32],
            b Vector128[float32]) Vector128[float32] ->
            r * Vector128.Create(0.3F) + g * Vector128.Create(0.59F) + b * Vector128.Create(0.11F)

        @MethodImpl(MethodImplOptions.AggressiveInlining)
        private func LayerChannel(pixels Vector128[uint32], shift int32) Vector128[float32] ->
            Vector128.ConvertToSingle(Vector128.AsInt32((pixels >> shift) & Vector128.Create(255u))) *
                Vector128.Create(1.0F / 255.0F)

        private func ShadeBlendChannel(b Vector128[float32], s Vector128[float32],
            backdropInverse Vector128[float32], sourceInverse Vector128[float32], weight Vector128[float32],
            gain Vector128[float32], keep Vector128[float32], mode BlendMode) Vector128[uint32] {
            let one = Vector128.Create(1.0F)
            let cb = Vector128.MinNative(b * backdropInverse, one)
            let cs = Vector128.MinNative(s * sourceInverse, one)
            let color = s * gain + weight * BlendSeparableChannel(cb, cs, mode) + b * keep
            return RoundByteVector(Vector128.Clamp(color, Vector128[float32].Zero, one))
        }

        private func BlendSeparableChannel(b Vector128[float32], s Vector128[float32],
            mode BlendMode) Vector128[float32] {
            let one = Vector128.Create(1.0F)
            let two = Vector128.Create(2.0F)
            let half = Vector128.Create(0.5F)
            let epsilon = Vector128.Create(1e-6F)
            switch mode {
                case BlendMode.Multiply { return b * s }
                case BlendMode.Screen { return b + s - b * s }
                case BlendMode.Darken { return Vector128.MinNative(b, s) }
                case BlendMode.Lighten { return Vector128.MaxNative(b, s) }
                case BlendMode.Difference { return Vector128.Abs(b - s) }
                case BlendMode.Exclusion { return b + s - two * b * s }
                case BlendMode.Overlay, BlendMode.HardLight {
                    let control = mode == BlendMode.Overlay ? b : s
                    return Vector128.ConditionalSelect(Vector128.LessThan(control, half), two * b * s,
                        one - two * (one - b) * (one - s))
                }
                case BlendMode.ColorDodge {
                    return Vector128.ConditionalSelect(Vector128.LessThan(s, one),
                        Vector128.MinNative(one, b / Vector128.MaxNative(epsilon, one - s)), one)
                }
                case BlendMode.ColorBurn {
                    let value = one - Vector128.MinNative(one, (one - b) / Vector128.MaxNative(epsilon, s))
                    return Vector128.ConditionalSelect(Vector128.LessThan(s, epsilon), Vector128[float32].Zero, value)
                }
                case BlendMode.SoftLight {
                    let d = Vector128.ConditionalSelect(Vector128.LessThan(b, Vector128.Create(0.25F)),
                        ((Vector128.Create(16.0F) * b - Vector128.Create(12.0F)) * b + Vector128.Create(4.0F)) * b,
                        Vector128.Sqrt(b))
                    return Vector128.ConditionalSelect(Vector128.LessThan(s, half),
                        b - (one - two * s) * b * (one - b), (two * s - one) * (d - b) + b)
                }
                default { return s }
            }
        }

        @MethodImpl(MethodImplOptions.AggressiveInlining)
        internal func Decode(value uint32) Vector4 {
            let packed = Vector128.AsByte(Vector128.CreateScalar(value))
            let widened = Vector128.WidenLower(Vector128.WidenLower(packed))
            let rgba = Vector128.AsInt32(Vector128.Shuffle(widened, Vector128.Create(2u, 1u, 0u, 3u)))
            let decoded = Vector128.ConvertToSingle(rgba) * Vector128.Create(1.0F / 255.0F)
            return Unsafe.BitCast[Vector128[float32], Vector4](decoded)
        }
    }
}
