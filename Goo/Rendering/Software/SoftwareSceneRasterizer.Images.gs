package Goo

import System
import System.Numerics
import System.Runtime.CompilerServices
import System.Runtime.Intrinsics

private sealed partial class SoftwareRasterBand {
    private var images SoftwareImageScene?
    private var imageColumns []SoftwareImageColumn = Array.Empty[SoftwareImageColumn]()
    private var nextImageColumns []SoftwareImageColumn = Array.Empty[SoftwareImageColumn]()

    private func RowOffset(y int32, x int32) int32 -> (y - targetTop) * targetWidth + x - targetLeft

    private func DrawImage(pixels Span[uint32], value CachedImageRefRecord) bool {
        return pathClipCount == 0
            ? PaintImage[SoftwareWithoutPathClip](pixels, value) : PaintImage[SoftwareWithPathClip](pixels, value)
    }

    private func PaintImage[TClip](pixels Span[uint32], value CachedImageRefRecord) bool {
        guard let image = images?.Lookup(value.ImageId) ?? text.LookupBitmap(value.ImageId) else { return false }
        var transform = ResolveTransform(value.TransformIndex, out _)
        if !AxisAligned(transform) {
            if MathF.Abs(transform.M12) <= MathF.Abs(transform.M11) * 0.0000002F
                && MathF.Abs(transform.M21) <= MathF.Abs(transform.M22) * 0.0000002F {
                transform.M12 = 0.0F
                transform.M21 = 0.0F
            } else {
                return DrawTransformedImage[TClip](pixels, value, image, transform)
            }
        }
        let box = Shape(value.Bounds, transform, Vector4.Zero)
        if box.Empty || value.Opacity <= 0.0F { return true }

        var left = MathF.Max(box.Left, float32(damage.X))
        var top = MathF.Max(box.Top, float32(damage.Y))
        var right = MathF.Min(box.Right, float32(damage.Right))
        var bottom = MathF.Min(box.Bottom, float32(damage.Bottom))
        for index in 0 ... clipCount { clipBoxes[index].ClampBounds(ref left, ref top, ref right, ref bottom) }
        let x0 = CeilPixel(left)
        let y0 = CeilPixel(top)
        let x1 = CeilPixel(right)
        let y1 = CeilPixel(bottom)
        if x1 <= x0 || y1 <= y0 { return true }

        let baseLevel = image.Levels[0]
        let du = value.SourceWidth / (box.Width * box.ScaleX)
        let dv = value.SourceHeight / (box.Height * box.ScaleY)
        let texelDx = du * float32(baseLevel.Width)
        let texelDy = dv * float32(baseLevel.Height)
        var source = ImageSampling(value, image, MathF.Max(MathF.Abs(texelDx), MathF.Abs(texelDy)))
        let level = source.Level
        let next = source.Next
        let weight = source.Weight
        let offsetX = value.SourceX * float32(baseLevel.Width) - box.X
        let offsetY = value.SourceY * float32(baseLevel.Height) - box.Y
        let opaque = source.Opaque
        let unclipped = typeof(TClip) == typeof(SoftwareWithoutPathClip)
        let texelPerPixel = texelDx == 1.0F && texelDy == 1.0F
            && offsetX == MathF.Floor(offsetX) && offsetY == MathF.Floor(offsetY)
        if texelPerPixel { source.Nearest = true }
        let direct = unclipped && texelPerPixel

        let count = x1 - x0
        let nearest = source.Nearest
        if !direct || clipCount != 0 {
            if imageColumns.Length < count { imageColumns = [count]SoftwareImageColumn }
            if weight > 0.0F && nextImageColumns.Length < count { nextImageColumns = [count]SoftwareImageColumn }
            for x in x0 ... x1 {
                let u = value.SourceX + (float32(x) + 0.5F - box.X) * du
                imageColumns[x - x0] = ImageColumn(u, level.Width, nearest)
                if weight > 0.0F { nextImageColumns[x - x0] = ImageColumn(u, next.Width, false) }
            }
        }
        for y in y0 ... y1 {
            let sy = float32(y) + 0.5F
            var start = x0
            var end = x1
            for index in 0 ... clipCount {
                clipBoxes[index].Interior(sy, out var clipStart, out var clipEnd)
                start = Math.Max(start, clipStart)
                end = Math.Min(end, clipEnd)
            }
            start = Math.Clamp(start, x0, x1)
            end = Math.Clamp(end, start, x1)
            let row = pixels.Slice(RowOffset(y, x0), count)
            if !direct || start != x0 || end != x1 {
                let v = value.SourceY + (sy - box.Y) * dv
                PrepareImageRow(ref source, v)
                ImageSpan[TClip](row, x0, x0, start, y, in source, false)
                ImageSpan[TClip](row, x0, end, x1, y, in source, false)
            }
            if direct && end > start {
                let offset = (y + int32(offsetY)) * baseLevel.Width + start + int32(offsetX)
                let texels = baseLevel.Pixels.AsSpan(offset, end - start)
                let target = row.Slice(start - x0, end - start)
                if opaque { texels.CopyTo(target) }
                else { BlendTexels(target, texels, source.Opacity) }
            } else {
                ImageSpan[TClip](row, x0, start, end, y, in source, unclipped)
            }
        }
        return true
    }

    @MethodImpl(MethodImplOptions.AggressiveOptimization)
    private func ImageSpan[TClip](row Span[uint32], left int32, start int32, end int32, y int32,
        in source SoftwareImageSpan, full bool) {
        for x in start ... end {
            let coverage = ImageCoverage[TClip](x, y, full)
            if coverage <= 0.0F { continue }
            let i = x - left
            let next = source.Weight > 0.0F ? nextImageColumns[i] : SoftwareImageColumn{}
            ShadeImage(ref row[i], in source, imageColumns[i], next, coverage, full)
        }
    }

    @MethodImpl(MethodImplOptions.AggressiveInlining)
    private func ImageCoverage[TClip](x int32, y int32, full bool) float32 {
        var coverage = 1.0F
        if typeof(TClip) == typeof(SoftwareWithPathClip) {
            coverage = PathClipCoverage(x, y)
            if coverage <= 0.0F { return 0.0F }
        }
        if !full {
            let sx = float32(x) + 0.5F
            let sy = float32(y) + 0.5F
            for index in 0 ... clipCount { coverage *= clipBoxes[index].Coverage(sx, sy) }
        }
        return coverage
    }

    shared {
        private func ImageSampling(value CachedImageRefRecord, image SoftwareImage, rho float32) SoftwareImageSpan {
            let nearest = value.Sampling == 0u
            let lod = nearest ? 0.0F : Math.Clamp(MathF.Log2(rho), 0.0F, float32(image.MipCount - 1))
            let first = int32(lod)
            let opacity = Math.Clamp(value.Opacity, 0.0F, 1.0F)
            return SoftwareImageSpan{Level: image.Levels[first], Next: image.Levels[Math.Min(first + 1, image.MipCount - 1)],
                Weight: lod - float32(first), Nearest: nearest, Opacity: opacity, Opaque: image.Opaque && opacity == 1.0F}
        }

        @MethodImpl(MethodImplOptions.AggressiveInlining)
        private func PrepareImageRow(ref source SoftwareImageSpan, v float32) {
            if source.Nearest { source.NearestRow = source.Level.NearestRow(v) }
            else {
                source.Row = source.Level.LinearRow(v)
                if source.Weight > 0.0F { source.NextRow = source.Next.LinearRow(v) }
            }
        }

        @MethodImpl(MethodImplOptions.AggressiveInlining)
        private func ShadeImage(ref pixel uint32, in source SoftwareImageSpan, column SoftwareImageColumn,
            nextColumn SoftwareImageColumn, coverage float32, full bool) {
            var color = if source.Nearest { ImageChannels(source.Level.Pixels[source.NearestRow + column.Left]) }
                else { SampleImage(source.Level.Pixels, in source.Row, column) }
            if source.Weight > 0.0F {
                let next = SampleImage(source.Next.Pixels, in source.NextRow, nextColumn)
                color += (next - color) * Vector128.Create(source.Weight)
            }
            if !full || !source.Opaque {
                color *= Vector128.Create(coverage * source.Opacity)
                let alpha = color.GetElement(3)
                color += ImageChannels(pixel) * Vector128.Create((255.0F - alpha) / 255.0F)
            }
            pixel = PackImageChannels(color)
        }

        @MethodImpl(MethodImplOptions.AggressiveOptimization)
        private func BlendTexels(row Span[uint32], texels Span[uint32], opacity float32) {
            let scale = Vector128.Create(opacity)
            for i in 0 ... row.Length {
                let color = ImageChannels(texels[i]) * scale
                row[i] = PackImageChannels(color + ImageChannels(row[i]) * Vector128.Create((255.0F - color.GetElement(3)) / 255.0F))
            }
        }

        private func ImageColumn(u float32, width int32, nearest bool) SoftwareImageColumn {
            if nearest { return SoftwareImageColumn{Left: Math.Clamp(int32(u * float32(width)), 0, width - 1)} }
            let x = Math.Clamp(u * float32(width) - 0.5F, 0.0F, float32(width - 1))
            let left = int32(x)
            return SoftwareImageColumn{Left: left, Right: Math.Min(left + 1, width - 1), Weight: x - float32(left)}
        }

        @MethodImpl(MethodImplOptions.AggressiveInlining)
        private func ImageChannels(pixel uint32) Vector128[float32] {
            let bytes = Vector128.AsByte(Vector128.CreateScalar(pixel))
            return Vector128.ConvertToSingle(Vector128.AsInt32(Vector128.WidenLower(Vector128.WidenLower(bytes))))
        }

        @MethodImpl(MethodImplOptions.AggressiveInlining)
        private func SampleImage(pixels []uint32, in row SoftwareImageRow, column SoftwareImageColumn) Vector128[float32] {
            let x = Vector128.Create(column.Weight)
            let tl = ImageChannels(pixels[row.Top + column.Left])
            let tr = ImageChannels(pixels[row.Top + column.Right])
            let bl = ImageChannels(pixels[row.Bottom + column.Left])
            let br = ImageChannels(pixels[row.Bottom + column.Right])
            let top = tl + (tr - tl) * x
            let bottom = bl + (br - bl) * x
            return top + (bottom - top) * Vector128.Create(row.Weight)
        }

        @MethodImpl(MethodImplOptions.AggressiveInlining)
        private func PackImageChannels(color Vector128[float32]) uint32 ->
            PackChannels(RoundByteValues(Vector128.MinNative(color, Vector128.Create(255.0F))))
    }
}

private struct SoftwareImageSpan {
    internal var Level SoftwareImageLevel
    internal var Next SoftwareImageLevel
    internal var Row SoftwareImageRow
    internal var NextRow SoftwareImageRow
    internal var NearestRow int32
    internal var Nearest bool
    internal var Weight float32
    internal var Opaque bool
    internal var Opacity float32
}

private struct SoftwareImageColumn {
    internal var Left int32
    internal var Right int32
    internal var Weight float32
}
