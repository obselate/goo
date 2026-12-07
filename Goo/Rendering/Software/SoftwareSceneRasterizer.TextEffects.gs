package Goo

import System
import System.Numerics

private enum SoftwareTextEffectMode { Fill; OffsetShadow; Stroke; BlurShadow; ColorPaint; }

private struct SoftwareGlyphKey : IEquatable[SoftwareGlyphKey] {
    internal let AtlasVersion uint64
    internal let Glyph int32
    internal let Linear Vector4
    internal let Phase Vector2
    internal let Mode SoftwareTextEffectMode
    internal let Details Vector4
    internal let Radius float32

    internal init(atlasVersion uint64, glyph int32, linear Vector4, phase Vector2, mode SoftwareTextEffectMode,
        details Vector4, radius float32) {
        AtlasVersion = atlasVersion
        Glyph = glyph
        Linear = linear
        Phase = phase
        Mode = mode
        Details = details
        Radius = radius
    }

    func Equals(other SoftwareGlyphKey) bool ->
        AtlasVersion == other.AtlasVersion && Glyph == other.Glyph && Linear == other.Linear && Phase == other.Phase
        && Mode == other.Mode && Details == other.Details && Radius == other.Radius

    override func Equals(value object?) bool -> switch value {
        case other is SoftwareGlyphKey: Equals(other)
        case _: false
    }

    override func GetHashCode() int32 ->
        Mode == SoftwareTextEffectMode.Fill ? HashCode.Combine(AtlasVersion, Glyph, Linear, Phase)
            : HashCode.Combine(AtlasVersion, Glyph, Linear, Phase, Mode, Details, Radius)
}

internal partial struct SoftwareGlyphCoverage {
    private func CreateMask(bounds Vector4, scale Vector2, phase Vector2) SoftwareGlyphMask {
        let dilation = SoftwareGlyphQuad.GlyphDilation(scale)
        let first = Vector2(bounds.X - dilation, bounds.Y - dilation) * scale + phase
        let last = Vector2(bounds.Z + dilation, bounds.W + dilation) * scale + phase
        return CreateMask(Vector2.Min(first, last), Vector2.Max(first, last))
    }

    shared {
        private func CreateMask(minimum Vector2, maximum Vector2, colored bool = false) SoftwareGlyphMask {
            let left = int32(MathF.Ceiling(minimum.X - 0.5F))
            let top = int32(MathF.Ceiling(minimum.Y - 0.5F))
            let width = int32(MathF.Ceiling(maximum.X - 0.5F)) - left
            let height = int32(MathF.Ceiling(maximum.Y - 0.5F)) - top
            return SoftwareGlyphMask{Left: left, Top: top, Width: width, Height: height,
                Pixels: colored ? Array.Empty[uint8]() : [width * height]uint8,
                Colors: colored ? [width * height]uint32 : nil}
        }
    }

    internal func EffectMask(atlas ReadOnlySpan[int16], bounds Vector4, scale Vector2, phase Vector2,
        mode SoftwareTextEffectMode, radius float32) SoftwareGlyphMask {
        let mask = CreateMask(bounds, scale, phase)
        let step = Vector2.One / scale
        let pixelsPerUnit = Vector2.One / Vector2.Abs(step)
        let taps = EffectTaps(mode, radius, pixelsPerUnit)
        for y in 0 ... mask.Height {
            let sy = (float32(mask.Top + y) + 0.5F - phase.Y) * step.Y
            for x in 0 ... mask.Width {
                let sx = (float32(mask.Left + x) + 0.5F - phase.X) * step.X
                let coverage = EffectCoverage(atlas, sx, sy, pixelsPerUnit, mode, taps)
                mask.Pixels[y * mask.Width + x] = uint8(MathF.Round(coverage * 255.0F))
            }
        }
        return mask
    }

    private func EffectTaps(mode SoftwareTextEffectMode, radius float32, pixelsPerUnit Vector2) Vector2 {
        if radius <= 0.0F { return Vector2.Zero }
        if mode == SoftwareTextEffectMode.Stroke { return Vector2(radius, radius * 0.70710678F) }
        if mode == SoftwareTextEffectMode.BlurShadow {
            return Vector2(MathF.Max(radius * 0.5F, 0.0001F)) / Vector2.Max(pixelsPerUnit, Vector2(0.0001F))
        }
        return Vector2.Zero
    }

    private func EffectCoverage(atlas ReadOnlySpan[int16], x float32, y float32, pixelsPerUnit Vector2,
        mode SoftwareTextEffectMode, taps Vector2) float32 {
        var coverage = Sample(atlas, x, y, pixelsPerUnit)
        if taps.X <= 0.0F { return coverage }
        if mode == SoftwareTextEffectMode.Stroke {
            let radius = taps.X
            let diagonal = taps.Y
            coverage = MathF.Max(coverage, Sample(atlas, x + radius, y, pixelsPerUnit))
            coverage = MathF.Max(coverage, Sample(atlas, x - radius, y, pixelsPerUnit))
            coverage = MathF.Max(coverage, Sample(atlas, x, y + radius, pixelsPerUnit))
            coverage = MathF.Max(coverage, Sample(atlas, x, y - radius, pixelsPerUnit))
            coverage = MathF.Max(coverage, Sample(atlas, x + diagonal, y + diagonal, pixelsPerUnit))
            coverage = MathF.Max(coverage, Sample(atlas, x - diagonal, y + diagonal, pixelsPerUnit))
            coverage = MathF.Max(coverage, Sample(atlas, x + diagonal, y - diagonal, pixelsPerUnit))
            coverage = MathF.Max(coverage, Sample(atlas, x - diagonal, y - diagonal, pixelsPerUnit))
        } else {
            let dx = taps.X
            let dy = taps.Y
            coverage *= 0.20417996F
            coverage += 0.1238414F * Sample(atlas, x + dx, y, pixelsPerUnit)
            coverage += 0.1238414F * Sample(atlas, x - dx, y, pixelsPerUnit)
            coverage += 0.1238414F * Sample(atlas, x, y + dy, pixelsPerUnit)
            coverage += 0.1238414F * Sample(atlas, x, y - dy, pixelsPerUnit)
            coverage += 0.07511361F * Sample(atlas, x + dx, y + dy, pixelsPerUnit)
            coverage += 0.07511361F * Sample(atlas, x - dx, y + dy, pixelsPerUnit)
            coverage += 0.07511361F * Sample(atlas, x + dx, y - dy, pixelsPerUnit)
            coverage += 0.07511361F * Sample(atlas, x - dx, y - dy, pixelsPerUnit)
        }
        return coverage
    }
}
