package Goo

import System
import System.Numerics

private sealed partial class SoftwareRasterBand {
    private var quarterImageRows []SoftwareImageRow = Array.Empty[SoftwareImageRow]()
    private var nextQuarterImageRows []SoftwareImageRow = Array.Empty[SoftwareImageRow]()

    private func DrawTransformedImage[TClip](pixels Span[uint32], value CachedImageRefRecord,
        image SoftwareImage, transform Matrix3x2) bool {
        if value.Opacity <= 0.0F { return true }
        let quarterTurn = MathF.Abs(transform.M11) <= MathF.Abs(transform.M12) * 0.0000002F
            && MathF.Abs(transform.M22) <= MathF.Abs(transform.M21) * 0.0000002F
        var placement = transform
        if quarterTurn {
            placement.M11 = 0.0F
            placement.M22 = 0.0F
        }
        let quad = SoftwareAffineQuad(value.Bounds, placement)
        if !quad.Valid { return true }
        quad.Bounds(Vector2.Zero, quad.Size, out var minimum, out var maximum)
        let left = ClampedPixel(minimum.X, damage.X, damage.Right)
        let right = ClampedPixel(maximum.X, left, damage.Right)
        let top = ClampedPixel(minimum.Y, damage.Y, damage.Bottom)
        let bottom = ClampedPixel(maximum.Y, top, damage.Bottom)
        if right <= left || bottom <= top { return true }

        let baseLevel = image.Levels[0]
        let uvScale = Vector2(value.SourceWidth, value.SourceHeight) / quad.Size
        let uvOrigin = Vector2(value.SourceX, value.SourceY)
        let texelScale = uvScale * Vector2(float32(baseLevel.Width), float32(baseLevel.Height))
        let rho = MathF.Max((quad.Dx * texelScale).Length(), (quad.Dy * texelScale).Length())
        var source = ImageSampling(value, image, rho)
        if quarterTurn {
            PaintQuarterTurnImage[TClip](pixels, in quad, left, right, top, bottom, uvOrigin, uvScale, ref source)
            return true
        }
        let step = quad.Dx * uvScale

        for y in top ... bottom {
            let sy = float32(y) + 0.5F
            var start = left
            var end = right
            quad.Span(sy, Vector2.Zero, quad.Size, ref start, ref end)
            if end <= start { continue }
            let row = pixels.Slice(RowOffset(y, start), end - start)
            CompositeInterior(start, end, y, out var clipStart, out var clipEnd)
            var block = start & ~31
            while block < end {
                var uv = uvOrigin + quad.Point(float32(block) + 0.5F, sy) * uvScale
                for x in block ... Math.Min(block + 32, end) {
                    let point = uv
                    uv += step
                    if x < start { continue }
                    let full = x >= clipStart && x < clipEnd
                    let coverage = ImageCoverage[TClip](x, y, full)
                    if coverage <= 0.0F { continue }
                    PrepareImageRow(ref source, point.Y)
                    let column = ImageColumn(point.X, source.Level.Width, source.Nearest)
                    let next = source.Weight > 0.0F ? ImageColumn(point.X, source.Next.Width, false) : SoftwareImageColumn{}
                    ShadeImage(ref row[x - start], in source, column, next, coverage, full)
                }
                block += 32
            }
        }
        return true
    }

    private func PaintQuarterTurnImage[TClip](pixels Span[uint32], in quad SoftwareAffineQuad, left int32,
        right int32, top int32, bottom int32, uvOrigin Vector2, uvScale Vector2, ref source SoftwareImageSpan) {
        let count = right - left
        let hasNext = source.Weight > 0.0F
        if quarterImageRows.Length < count { quarterImageRows = [count]SoftwareImageRow }
        if hasNext && nextQuarterImageRows.Length < count { nextQuarterImageRows = [count]SoftwareImageRow }
        for x in left ... right {
            let v = uvOrigin.Y + quad.Point(float32(x) + 0.5F, 0.5F).Y * uvScale.Y
            quarterImageRows[x - left] = source.Nearest ? SoftwareImageRow{Top: source.Level.NearestRow(v)}
                : source.Level.LinearRow(v)
            if hasNext { nextQuarterImageRows[x - left] = source.Next.LinearRow(v) }
        }
        for y in top ... bottom {
            let u = uvOrigin.X + quad.Point(0.5F, float32(y) + 0.5F).X * uvScale.X
            let column = ImageColumn(u, source.Level.Width, source.Nearest)
            let next = hasNext ? ImageColumn(u, source.Next.Width, false) : SoftwareImageColumn{}
            let row = pixels.Slice(RowOffset(y, left), count)
            CompositeInterior(left, right, y, out var clipStart, out var clipEnd)
            for index in 0 ... count {
                let x = left + index
                let full = x >= clipStart && x < clipEnd
                let coverage = ImageCoverage[TClip](x, y, full)
                if coverage <= 0.0F { continue }
                source.Row = quarterImageRows[index]
                source.NearestRow = source.Row.Top
                if hasNext { source.NextRow = nextQuarterImageRows[index] }
                ShadeImage(ref row[index], in source, column, next, coverage, full)
            }
        }
    }
}
