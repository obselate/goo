package Goo

import System
import System.Numerics

/// Port of HarfBuzz hb-gpu-paint-fragment.glsl.
/// Copyright (C) 2026 Behdad Esfahbod
/// Permission is hereby granted, without written agreement and without license or royalty fees,
/// to use, copy, modify, and distribute this software and its documentation for any purpose,
/// provided that the above copyright notice and the following two paragraphs appear in all copies of this software.
/// IN NO EVENT SHALL THE COPYRIGHT HOLDER BE LIABLE TO ANY PARTY FOR DIRECT, INDIRECT, SPECIAL,
/// INCIDENTAL, OR CONSEQUENTIAL DAMAGES ARISING OUT OF THE USE OF THIS SOFTWARE AND ITS
/// DOCUMENTATION, EVEN IF THE COPYRIGHT HOLDER HAS BEEN ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
/// THE COPYRIGHT HOLDER SPECIFICALLY DISCLAIMS ANY WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
/// THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE. THE SOFTWARE
/// PROVIDED HEREUNDER IS ON AN "AS IS" BASIS, AND THE COPYRIGHT HOLDER HAS NO OBLIGATION TO
/// PROVIDE MAINTENANCE, SUPPORT, UPDATES, ENHANCEMENTS, OR MODIFICATIONS.
internal partial struct SoftwareGlyphCoverage {
    shared {
        internal func PaintMask(atlas ReadOnlySpan[int16], glyph SoftwareGlyphKey, bounds Vector4,
            foreground Vector4) SoftwareGlyphMask {
            let quad = SoftwareGlyphQuad(bounds, glyph.Linear, glyph.Phase)
            if quad.Area <= 0.0F { return SoftwareGlyphMask{Pixels: Array.Empty[uint8]()} }
            let mask = CreateMask(quad.Minimum, quad.Maximum, true)
            let colors = mask.Colors!!
            let start = glyph.Glyph * 4
            let count = int32(atlas[start])
            let operations = start + int32(atlas[start + 8]) * 4
            let margin = Vector2(2.0F) / quad.PixelsPerUnit
            for y in 0 ... mask.Height {
                let sy = float32(mask.Top + y) + 0.5F - glyph.Phase.Y
                for x in 0 ... mask.Width {
                    let sx = float32(mask.Left + x) + 0.5F - glyph.Phase.X
                    let point = Vector2.Transform(Vector2(sx, sy), quad.Inverse)
                    if quad.Contains(point) {
                        let color = EvaluatePaint(atlas, start, operations, count, point, quad.PixelsPerUnit, margin, foreground)
                        colors[y * mask.Width + x] = SoftwareRasterBand.Encode(color)
                    }
                }
            }
            return mask
        }

        private func EvaluatePaint(atlas ReadOnlySpan[int16], start int32, operations int32, count int32,
            point Vector2, scale Vector2, margin Vector2, foreground Vector4) Vector4 {
            var group0 = Vector4.Zero
            var group1 = Vector4.Zero
            var group2 = Vector4.Zero
            var group3 = Vector4.Zero
            var color = Vector4.Zero
            var depth = 0
            var cursor = operations
            for index in 0 ... count {
                let kind = int32(atlas[cursor])
                let flags = int32(atlas[cursor + 1])
                if kind == 2 {
                    if depth < 4 {
                        switch depth {
                            case 0 { group0 = color }
                            case 1 { group1 = color }
                            case 2 { group2 = color }
                            default { group3 = color }
                        }
                        depth++
                    }
                    color = Vector4.Zero
                    cursor += 4
                    continue
                }
                if kind == 3 {
                    if depth > 0 {
                        depth--
                        let saved = switch depth {
                            case 0: group0
                            case 1: group1
                            case 2: group2
                            default: group3
                        }
                        color = CompositePaint(color, saved, flags)
                    }
                    cursor += 4
                    continue
                }
                if kind != 0 && kind != 1 { break }
                var coverage = PaintClip(atlas, start, cursor + 2, point, scale, margin)
                if coverage > 0.0F && (flags & 0x100) != 0 {
                    coverage *= PaintClip(atlas, start, cursor + 4, point, scale, margin)
                    if coverage > 0.0F && (flags & 0x200) != 0 {
                        coverage *= PaintClip(atlas, start, cursor + 6, point, scale, margin)
                    }
                }
                if coverage > 0.0F {
                    let layer = if kind == 0 { PaintColor(atlas, cursor + 8, (flags & 1) != 0, foreground) }
                        else { GradientColor(atlas, start + PaintOffset(atlas, cursor + 8) * 4, flags & 255,
                            int32(atlas[cursor + 10]), int32(atlas[cursor + 11]), point, foreground) }
                    let source = layer * coverage
                    color = source + color * (1.0F - source.W)
                }
                cursor += 12
            }
            return color
        }

        private func PaintOffset(atlas ReadOnlySpan[int16], index int32) int32 ->
            (int32(atlas[index]) << 16) | (int32(atlas[index + 1]) & 65535)

        private func PaintClip(atlas ReadOnlySpan[int16], start int32, offset int32, point Vector2,
            scale Vector2, margin Vector2) float32 {
            let glyph = SoftwareGlyphCoverage(atlas, start / 4 + PaintOffset(atlas, offset))
            let ext = glyph.extent
            if point.X < ext.X - margin.X || point.Y < ext.Y - margin.Y
                || point.X > ext.Z + margin.X || point.Y > ext.W + margin.Y { return 0.0F }
            return glyph.Sample(atlas, point.X, point.Y, scale)
        }

        private func PaintColor(atlas ReadOnlySpan[int16], index int32, foreground bool, current Vector4) Vector4 {
            let alpha = float32(atlas[index + 3]) / 32767.0F
            if foreground {
                let a = alpha * current.W
                return Vector4(current.X * a, current.Y * a, current.Z * a, a)
            }
            return Vector4(float32(atlas[index]) / 32767.0F * alpha, float32(atlas[index + 1]) / 32767.0F * alpha,
                float32(atlas[index + 2]) / 32767.0F * alpha, alpha)
        }

        private func GradientColor(atlas ReadOnlySpan[int16], start int32, kind int32, extend int32, stops int32,
            point Vector2, foreground Vector4) Vector4 {
            let matrix = start + (kind == 1 ? 8 : 4)
            let delta = point - Vector2(float32(atlas[start]), float32(atlas[start + 1]))
            let p = Vector2(delta.X * (float32(atlas[matrix]) / 1024.0F) + delta.Y * (float32(atlas[matrix + 1]) / 1024.0F),
                delta.X * (float32(atlas[matrix + 2]) / 1024.0F) + delta.Y * (float32(atlas[matrix + 3]) / 1024.0F))
            let d = Vector2(float32(atlas[start + 2]), float32(atlas[start + 3]))
            var t float32
            if kind == 0 {
                let denominator = Vector2.Dot(d, d)
                if denominator < 0.000001F { return Vector4.Zero }
                t = Vector2.Dot(p, d) / denominator
            } else if kind == 1 {
                let r0 = float32(atlas[start + 4])
                let dr = float32(atlas[start + 5]) - r0
                let a = Vector2.Dot(d, d) - dr * dr
                let b = -2.0F * (Vector2.Dot(p, d) + r0 * dr)
                let c = Vector2.Dot(p, p) - r0 * r0
                if MathF.Abs(a) > 0.000001F {
                    let discriminant = b * b - 4.0F * a * c
                    if discriminant < 0.0F { return Vector4.Zero }
                    let root = MathF.Sqrt(discriminant)
                    t = (-b + root) / (2.0F * a)
                    if r0 + t * dr < 0.0F { t = (-b - root) / (2.0F * a) }
                } else {
                    if MathF.Abs(b) < 0.000001F { return Vector4.Zero }
                    t = -c / b
                }
            } else if kind == 2 {
                let first = d.X / 16384.0F
                let span = d.Y / 16384.0F - first
                if MathF.Abs(span) < 0.000001F { return Vector4.Zero }
                var angle = MathF.Atan2(p.Y, p.X) / MathF.PI
                if angle < 0.0F { angle += 2.0F }
                t = (angle - first) / span
            } else { return Vector4.Zero }
            if extend == 1 { t -= MathF.Floor(t) }
            else if extend == 2 {
                t -= 2.0F * MathF.Floor(t * 0.5F)
                if t > 1.0F { t = 2.0F - t }
            } else { t = Math.Clamp(t, 0.0F, 1.0F) }

            let firstStop = matrix + 4
            var previousOffset = float32(atlas[firstStop]) / 32767.0F
            var previous = PaintColor(atlas, firstStop + 4, (atlas[firstStop + 1] & 1) != 0, foreground)
            if t <= previousOffset { return previous }
            for index in 1 ... stops {
                let stop = firstStop + index * 8
                let offset = float32(atlas[stop]) / 32767.0F
                let color = PaintColor(atlas, stop + 4, (atlas[stop + 1] & 1) != 0, foreground)
                if t <= offset {
                    let span = offset - previousOffset
                    return Vector4.Lerp(previous, color, span > 0.000001F ? (t - previousOffset) / span : 0.0F)
                }
                previous = color
                previousOffset = offset
            }
            return previous
        }

        private func CompositePaint(source Vector4, destination Vector4, mode int32) Vector4 {
            let sa = source.W
            let da = destination.W
            let outside = source * (1.0F - da) + destination * (1.0F - sa)
            let alpha = sa + da - sa * da
            switch mode {
                case 0 { return Vector4.Zero }
                case 1 { return source }
                case 2 { return destination }
                case 4 { return destination + source * (1.0F - da) }
                case 5 { return source * da }
                case 6 { return destination * sa }
                case 7 { return source * (1.0F - da) }
                case 8 { return destination * (1.0F - sa) }
                case 9 { return source * da + destination * (1.0F - sa) }
                case 10 { return destination * sa + source * (1.0F - da) }
                case 11 { return outside }
                case 12 { return Vector4.Min(source + destination, Vector4.One) }
                case 13, 17, 20 { return source + destination - source * destination }
                case 14, 18, 19, 23 { return PaintAlpha(outside + source * destination, alpha) }
                case 15 { return PaintAlpha(outside + Vector4.Min(source * da, destination * sa), alpha) }
                case 16 { return PaintAlpha(outside + Vector4.Max(source * da, destination * sa), alpha) }
                default { return source + destination * (1.0F - sa) }
            }
        }

        private func PaintAlpha(value Vector4, alpha float32) Vector4 -> Vector4(value.X, value.Y, value.Z, alpha)
    }
}
