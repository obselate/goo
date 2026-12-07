package Goo

import System
import System.Numerics

internal partial struct SoftwareGlyphCoverage {
    internal func AffineMask(atlas ReadOnlySpan[int16], bounds Vector4, linear Vector4, phase Vector2,
        mode SoftwareTextEffectMode, radius float32) SoftwareGlyphMask {
        let quad = SoftwareGlyphQuad(bounds, linear, phase)
        if quad.Area <= 0.0F { return SoftwareGlyphMask{Pixels: Array.Empty[uint8]()} }
        let mask = CreateMask(quad.Minimum, quad.Maximum)
        if horizontalBands <= 0 || verticalBands <= 0 { return mask }
        let inverse = quad.Inverse
        let stepX = Vector2(inverse.M11, inverse.M12)
        let stepY = Vector2(inverse.M21, inverse.M22)
        let pixelsPerUnit = quad.PixelsPerUnit
        let emsPerPixel = Vector2.Abs(stepX) + Vector2.Abs(stepY)
        let dx = stepX * 0.25F
        let dy = stepY * 0.25F
        let pad = Vector2.Abs(dx) + Vector2.Abs(dy) + Vector2(0.5F) / Vector2.Max(pixelsPerUnit, Vector2(0.0001F))
        let ppem = upem / MathF.Max(MathF.Max(emsPerPixel.X, emsPerPixel.Y), 0.000001F)
        let useSingle = ppem >= MsaaCutoffPpem
        let fullMsaa = ppem <= MsaaFullPpem
        let blend = if !useSingle && !fullMsaa { Smoothstep(MsaaCutoffPpem, MsaaFullPpem, ppem) } else { 0.0F }
        let subpixelScale = pixelsPerUnit * 2.0F
        let taps = EffectTaps(mode, radius, pixelsPerUnit)

        for y in 0 ... mask.Height {
            let sy = float32(mask.Top + y) + 0.5F - phase.Y
            for x in 0 ... mask.Width {
                let sx = float32(mask.Left + x) + 0.5F - phase.X
                let point = Vector2.Transform(Vector2(sx, sy), inverse)
                if !quad.Contains(point) { continue }

                var coverage float32
                if mode == SoftwareTextEffectMode.Fill {
                    if point.X + pad.X < extent.X || point.X - pad.X > extent.Z
                        || point.Y + pad.Y < extent.Y || point.Y - pad.Y > extent.W { continue }
                    if useSingle {
                        coverage = Sample(atlas, point.X, point.Y, pixelsPerUnit)
                    } else {
                        let p0 = point - dx - dy
                        let p1 = point + dx - dy
                        let p2 = point + dx + dy
                        let p3 = point - dx + dy
                        let msaa = (Sample(atlas, p0.X, p0.Y, subpixelScale) + Sample(atlas, p1.X, p1.Y, subpixelScale)
                            + Sample(atlas, p2.X, p2.Y, subpixelScale) + Sample(atlas, p3.X, p3.Y, subpixelScale)) * 0.25F
                        if fullMsaa { coverage = msaa } else {
                            let single = Sample(atlas, point.X, point.Y, pixelsPerUnit)
                            coverage = single + (msaa - single) * blend
                        }
                    }
                } else { coverage = EffectCoverage(atlas, point.X, point.Y, pixelsPerUnit, mode, taps) }
                mask.Pixels[y * mask.Width + x] = uint8(MathF.Round(coverage * 255.0F))
            }
        }
        return mask
    }
}

private struct SoftwareGlyphQuad {
    internal let Inverse Matrix3x2
    internal let Minimum Vector2
    internal let Maximum Vector2
    internal let Area float32
    internal let PixelsPerUnit Vector2
    private let origin Vector2
    private let edgeX Vector2
    private let edgeY Vector2

    internal init(bounds Vector4, linear Vector4, phase Vector2) {
        let basis = Matrix3x2(linear.X, linear.Y, linear.Z, linear.W, 0.0F, 0.0F)
        if !Matrix3x2.Invert(basis, out var inverse) { return }
        Inverse = inverse
        PixelsPerUnit = Vector2.One / (Vector2.Abs(Vector2(inverse.M11, inverse.M12))
            + Vector2.Abs(Vector2(inverse.M21, inverse.M22)))
        let firstAxis = Vector2(linear.X, linear.Y)
        let secondAxis = Vector2(linear.Z, linear.W)
        let main = GlyphDilation(firstAxis + secondAxis)
        let anti = GlyphDilation(firstAxis - secondAxis)
        let a = Vector2(bounds.X - main, bounds.Y - main)
        let b = Vector2(bounds.Z + anti, bounds.Y - anti)
        let c = Vector2(bounds.Z + main, bounds.W + main)
        let d = Vector2(bounds.X - anti, bounds.W + anti)
        origin = a
        edgeX = b - a
        edgeY = d - a
        Area = edgeX.X * edgeY.Y - edgeX.Y * edgeY.X
        let screenA = Vector2.Transform(a, basis) + phase
        let screenB = Vector2.Transform(b, basis) + phase
        let screenC = Vector2.Transform(c, basis) + phase
        let screenD = Vector2.Transform(d, basis) + phase
        Minimum = Vector2.Min(Vector2.Min(screenA, screenB), Vector2.Min(screenC, screenD))
        Maximum = Vector2.Max(Vector2.Max(screenA, screenB), Vector2.Max(screenC, screenD))
    }

    internal func Contains(point Vector2) bool {
        let local = point - origin
        let across = local.X * edgeY.Y - local.Y * edgeY.X
        let down = edgeX.X * local.Y - edgeX.Y * local.X
        return across >= 0.0F && across <= Area && down >= 0.0F && down <= Area
    }

    shared {
        internal func GlyphDilation(diagonal Vector2) float32 {
            let denominator = 2.0F * diagonal.LengthSquared()
            return denominator > 1.0F / 16777216.0F ? 1.0F / MathF.Sqrt(denominator) : 0.0F
        }
    }
}
