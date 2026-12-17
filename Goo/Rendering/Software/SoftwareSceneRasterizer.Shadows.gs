package Goo

import System
import System.Numerics
import System.Collections.Generic
import System.Runtime.CompilerServices
import System.Runtime.Intrinsics

internal sealed partial class SoftwareSceneRasterizer {
    private let shadows SoftwarePreparedShadows = SoftwarePreparedShadows()

    private func PrepareShadows(frame SceneFrame) { shadows.Prepare(frame) }
}

private data struct SoftwareShadowKey(Size Vector2, Matrix Matrix3x2, Radii Vector4, Offset Vector2,
    Blur float32, Spread float32, Color uint32, Inset bool, Phase Vector2, DerivativePhase Vector2) { }

private data struct SoftwareShadowPlacement(Mask SoftwareShadowMask?, X int32, Y int32) { }

private data struct SoftwareShadowRow(Offset int32, Left int32, LeftCount int32, Right int32, RightCount int32) { }

private sealed class SoftwareShadowMask {
    internal let Bounds VulkanDamageRegion
    internal let Pixels []uint32
    internal let Rows []SoftwareShadowRow
    internal var LastUse int64

    internal prop Bytes int64 { get -> int64(Pixels.Length) * 4 + int64(Rows.Length) * 20 }

    internal init(bounds VulkanDamageRegion, dense ReadOnlySpan[uint32]) {
        Bounds = bounds
        Rows = [bounds.Height]SoftwareShadowRow
        let width = bounds.Width
        var count = 0
        for y in 0 ... bounds.Height {
            let row = dense.Slice(y * width, width)
            var start = 0
            var end = width
            while start < end && row[start] == 0u { start++ }
            while end > start && row[end - 1] == 0u { end-- }
            var gapStart = start
            var gapEnd = start
            var x = start
            while x < end {
                if row[x] != 0u {
                    x++
                    continue
                }
                let first = x
                while x < end && row[x] == 0u { x++ }
                if x - first > gapEnd - gapStart {
                    gapStart = first
                    gapEnd = x
                }
            }
            let first = gapStart - start
            let second = end - gapEnd
            Rows[y] = SoftwareShadowRow(count, start, first, gapEnd, second)
            count += first + second
        }
        Pixels = [count]uint32
        for y in 0 ... bounds.Height {
            let runs = Rows[y]
            let row = dense.Slice(y * width, width)
            row.Slice(runs.Left, runs.LeftCount).CopyTo(Pixels.AsSpan(runs.Offset, runs.LeftCount))
            row.Slice(runs.Right, runs.RightCount).CopyTo(Pixels.AsSpan(runs.Offset + runs.LeftCount, runs.RightCount))
        }
    }
}

private sealed class SoftwarePreparedShadows {
    private const Budget int64 = 24 * 1024 * 1024
    private let cache Dictionary[SoftwareShadowKey, SoftwareShadowMask] = Dictionary[SoftwareShadowKey, SoftwareShadowMask]()
    private var placements []SoftwareShadowPlacement = Array.Empty[SoftwareShadowPlacement]()
    private var scratch []uint32 = Array.Empty[uint32]()
    private var builder SoftwareRasterBand?
    private var bytes int64
    private var generation int64
    private var count int32
    internal prop NeedsScratch bool { get; private set; }

    internal func Placement(index int32) SoftwareShadowPlacement -> placements[index]

    internal func Clear() {
        cache.Clear()
        placements = Array.Empty[SoftwareShadowPlacement]()
        scratch = Array.Empty[uint32]()
        builder = nil
        bytes = 0L
        count = 0
    }

    internal func Prepare(frame SceneFrame) {
        let length = frame.ShadowCount
        if placements.Length < length { placements = [length]SoftwareShadowPlacement }
        if count > length { Array.Clear(placements, length, count - length) }
        count = length
        generation++
        var uncachedAxisShadows = 0
        for index in 0 ... length {
            var shadow = frame.Shadows[index]
            placements[index] = SoftwareShadowPlacement{}
            if shadow.MaskIndex >= 0 || shadow.Bounds.IsEmpty { continue }
            var transform = SoftwareRasterBand.ResolveTransform(frame, shadow.TransformIndex, out var scroll)
            let axis = transform.M12 == 0.0F && transform.M21 == 0.0F
            if axis { uncachedAxisShadows++ }
            if shadow.Blur <= 0.0F { continue }
            let anchor = Vector2.Transform(Vector2(shadow.Bounds.X, shadow.Bounds.Y), transform)
            if !Single.IsFinite(anchor.X) || !Single.IsFinite(anchor.Y)
                || MathF.Abs(anchor.X) > 1000000.0F || MathF.Abs(anchor.Y) > 1000000.0F { continue }
            let x = int32(MathF.Floor(anchor.X))
            let y = int32(MathF.Floor(anchor.Y))
            let phase = anchor - Vector2(float32(x), float32(y))
            let derivativePhase = Vector2(float32((x + int32(MathF.Floor(scroll.X + 0.5F))) & 1),
                float32((y + int32(MathF.Floor(scroll.Y + 0.5F))) & 1))
            transform.Translation = Vector2.Zero
            let key = SoftwareShadowKey(Vector2(shadow.Bounds.Width, shadow.Bounds.Height), transform,
                Vector4(shadow.RadiusTopLeft, shadow.RadiusTopRight, shadow.RadiusBottomRight, shadow.RadiusBottomLeft),
                Vector2(shadow.OffsetX, shadow.OffsetY), shadow.Blur, shadow.Spread, shadow.Color, shadow.Inset, phase, derivativePhase)
            if !cache.TryGetValue(key, out var mask) {
                transform.Translation = phase
                shadow.Bounds.X = 0.0F
                shadow.Bounds.Y = 0.0F
                let quad = SoftwareAffineQuad(SoftwareRasterBand.ShadowQuad(shadow, out _), transform)
                if !quad.Valid { continue }
                quad.Bounds(Vector2.Zero, quad.Size, out var min, out var max)
                if max.X - min.X > 8192.0F || max.Y - min.Y > 8192.0F
                    || MathF.Abs(min.X) > 1000000.0F || MathF.Abs(min.Y) > 1000000.0F { continue }
                let bounds = SoftwareRasterBand.BoundsPixels(ConservativeBounds{
                    X: min.X, Y: min.Y, Width: max.X - min.X, Height: max.Y - min.Y}, true)
                let required = int64(bounds.Width) * bounds.Height
                if bounds.IsEmpty || !Reserve(required * 4 + int64(bounds.Height) * 20) { continue }
                let size = int32(required)
                if scratch.Length < size { scratch = [size]uint32 }
                let dense = scratch.AsSpan(0, size)
                dense.Clear()
                let band = builder ??= SoftwareRasterBand()
                band.RenderShadowMask(dense, bounds, shadow, transform, derivativePhase)
                mask = SoftwareShadowMask(bounds, dense)
                cache.Add(key, mask)
                bytes += mask.Bytes
            }
            mask.LastUse = generation
            placements[index] = SoftwareShadowPlacement(mask, x, y)
            if axis { uncachedAxisShadows-- }
        }
        NeedsScratch = uncachedAxisShadows != 0
    }

    private func Reserve(required int64) bool {
        if required > Budget / 4 { return false }
        while bytes + required > Budget {
            var oldest = generation
            var key SoftwareShadowKey
            var found = false
            for pair in cache {
                if pair.Value.LastUse >= oldest { continue }
                oldest = pair.Value.LastUse
                key = pair.Key
                found = true
            }
            if !found { return false }
            bytes -= cache[key].Bytes
            cache.Remove(key)
        }
        return true
    }
}

private sealed partial class SoftwareRasterBand {
    private var shadowScratch []float32 = Array.Empty[float32]()
    private var shadowMasks SoftwarePreparedShadows?

    internal func SetShadowMasks(masks SoftwarePreparedShadows, width int32) {
        shadowMasks = masks
        if masks.NeedsScratch && shadowScratch.Length < width * 3 { shadowScratch = [width * 3]float32 }
    }

    internal func RenderShadowMask(pixels Span[uint32], bounds VulkanDamageRegion, value ShadowRecord,
        transform Matrix3x2, derivativePhase Vector2) {
        damage = bounds
        targetLeft = damage.X
        targetTop = damage.Y
        targetWidth = damage.Width
        DrawAnalyticShadow(pixels, value, transform, derivativePhase)
    }

    private func PaintShadowMask(pixels Span[uint32], placement SoftwareShadowPlacement, mask SoftwareShadowMask) {
        let x = placement.X + mask.Bounds.X
        let y = placement.Y + mask.Bounds.Y
        let startY = Math.Max(y, damage.Y)
        let endY = Math.Min(y + mask.Bounds.Height, damage.Bottom)
        if endY <= startY { return }
        for row in startY ... endY {
            let runs = mask.Rows[row - y]
            if runs.LeftCount != 0 {
                PaintShadowMaskSpan(pixels, mask.Pixels.AsSpan(runs.Offset, runs.LeftCount), x + runs.Left, row)
            }
            if runs.RightCount != 0 {
                PaintShadowMaskSpan(pixels, mask.Pixels.AsSpan(runs.Offset + runs.LeftCount, runs.RightCount), x + runs.Right, row)
            }
        }
    }

    private func PaintShadowMaskSpan(pixels Span[uint32], source ReadOnlySpan[uint32], x int32, y int32) {
        let start = Math.Max(x, damage.X)
        let end = Math.Min(x + source.Length, damage.Right)
        if end <= start { return }
        let row = pixels.Slice(RowOffset(y, start), end - start)
        let coverage = source.Slice(start - x, end - start)
        CompositeInterior(start, end, y, out var fullStart, out var fullEnd)
        for column in start ... fullStart {
            let pixel = coverage[column - start]
            if pixel != 0u { Blend(ref row[column - start], Decode(pixel) * CompositeCoverage(column, y)) }
        }
        if fullEnd > fullStart {
            BlendLayerSpan(row.Slice(fullStart - start, fullEnd - fullStart),
                coverage.Slice(fullStart - start, fullEnd - fullStart), 1.0F, BlendMode.Normal)
        }
        for column in fullEnd ... end {
            let pixel = coverage[column - start]
            if pixel != 0u { Blend(ref row[column - start], Decode(pixel) * CompositeCoverage(column, y)) }
        }
    }

    private func DrawShadow(pixels Span[uint32], index int32) bool {
        let value = frame.Shadows[index]
        if value.MaskIndex >= 0 {
            let placement = paths.Shadow(index)
            let color = ColorComponents(value.Color, 1.0F)
            return pathClipCount == 0 ? PaintPathMask[SoftwareWithoutPathClip](pixels, placement, color)
                : PaintPathMask[SoftwareWithPathClip](pixels, placement, color)
        }
        if let masks = shadowMasks {
            let placement = masks.Placement(index)
            if let mask = placement.Mask {
                PaintShadowMask(pixels, placement, mask)
                return true
            }
        }
        let transform = ResolveTransform(value.TransformIndex, out var scroll)
        return DrawAnalyticShadow(pixels, value, transform, scroll)
    }

    private func DrawAnalyticShadow(pixels Span[uint32], value ShadowRecord, transform Matrix3x2, scroll Vector2) bool {
        if !AxisAligned(transform) { return DrawTransformedShadow(pixels, value, transform, scroll) }
        let radii = Vector4(value.RadiusTopLeft, value.RadiusTopRight, value.RadiusBottomRight, value.RadiusBottomLeft)
        let baseBox = SoftwareShadow.Normalize(Shape(value.Bounds, transform, radii))
        if baseBox.Empty { return true }

        let quadBounds = ShadowQuad(value, out var expansion)
        let quad = Shape(quadBounds, transform, Vector4.Zero)
        let offset = value.Inset ? expansion + value.Spread : expansion - value.Spread
        let sourceWidth = quad.Width - offset * 2.0F
        let sourceHeight = quad.Height - offset * 2.0F
        if !value.Inset && (sourceWidth <= 0.0F || sourceHeight <= 0.0F) { return true }
        var source = SoftwareBox{X: quad.X + offset * quad.ScaleX, Y: quad.Y + offset * quad.ScaleY,
            Width: sourceWidth, Height: sourceHeight, ScaleX: quad.ScaleX, ScaleY: quad.ScaleY,
            Radii: value.Inset ? Vector4.Max(radii - Vector4(value.Spread), Vector4.Zero) : radii}
        if !source.Empty { source = SoftwareShadow.Normalize(source) }
        let color = ColorComponents(value.Color, 1.0F)
        if color == Vector4.Zero { return true }
        let shadow = SoftwareShadow{Source: source, Base: baseBox, Color: color,
            Dither: scroll, Blur: value.Blur, Inset: value.Inset}
        if pathClipCount == 0 { PaintShadow[SoftwareWithoutPathClip](pixels, quad, in shadow) }
        else { PaintShadow[SoftwareWithPathClip](pixels, quad, in shadow) }
        return true
    }

    private func PaintShadow[TClip](pixels Span[uint32], quad SoftwareBox, in shadow SoftwareShadow) {
        var left = quad.Left
        var top = quad.Top
        var right = quad.Right
        var bottom = quad.Bottom
        for index in 0 ... clipCount { clipBoxes[index].ClampBounds(ref left, ref top, ref right, ref bottom) }

        let x0 = Math.Max(CeilPixel(left), damage.X)
        let x1 = Math.Min(CeilPixel(right), damage.Right)
        let y0 = Math.Max(CeilPixel(top), damage.Y)
        let y1 = Math.Min(CeilPixel(bottom), damage.Bottom)
        if x1 <= x0 || y1 <= y0 { return }
        let inverseX = 1.0F / MathF.Abs(quad.ScaleX)
        let inverseY = 1.0F / MathF.Abs(quad.ScaleY)
        let edgeMin = MathF.Min(inverseX, inverseY)
        let edgeMax = inverseX + inverseY
        let antialias = 0.5F * edgeMax
        let sigma = shadow.Blur * 0.5F
        let blur = sigma > 0.0F
        let sourceOutside = blur ? 2.9F * sigma : antialias
        let sourceInside = blur ? -3.6F * sigma : -antialias
        let gaussianScale = blur ? shadow.GaussianScale : 0.0F
        let halfWidth = shadow.Source.Width * 0.5F
        let radii = shadow.Source.Radii
        let cornerThreshold = halfWidth - 3.0F * sigma
            - MathF.Max(MathF.Max(radii.X, radii.Y), MathF.Max(radii.Z, radii.W))
        let ditherScale = 1.0F / (255.0F * MathF.Max(shadow.Color.W, 0.004F))
        let columns = x1 - x0
        if shadowScratch.Length < columns * 3 { shadowScratch = [columns * 3]float32 }
        let scratch = Span[float32](shadowScratch)
        let horizontal = scratch.Slice(0, columns)
        let phases = scratch.Slice(columns, columns)
        let amounts = scratch.Slice(columns * 2, columns)
        for x in x0 ... x1 {
            let sx = float32(x) + 0.5F
            phases[x - x0] = MathF.Floor(sx + shadow.Dither.X)
            if blur {
                let centered = (sx - shadow.Source.X) / shadow.Source.ScaleX - halfWidth
                horizontal[x - x0] = SoftwareShadow.Gaussian(centered - halfWidth, gaussianScale)
                    - SoftwareShadow.Gaussian(centered + halfWidth, gaussianScale)
            }
        }
        let samples = shadowSamples.AsSpan()
        for y in y0 ... y1 {
            let sy = float32(y) + 0.5F
            SoftwareShadow.Span(shadow.Source, sy, sourceOutside, out var sourceStart, out var sourceEnd)
            SoftwareShadow.Span(shadow.Base, sy, shadow.Inset ? antialias : 0.0F, out var baseStart, out var baseEnd)
            let start = Math.Max(x0, shadow.Inset ? baseStart : sourceStart)
            let end = Math.Min(x1, shadow.Inset ? baseEnd : sourceEnd)
            if end <= start { continue }
            SoftwareShadow.Span(shadow.Source, sy, sourceInside, out var fullStart, out var fullEnd)
            SoftwareShadow.Span(shadow.Base, sy, shadow.Inset ? -antialias : -1.5F * edgeMax,
                out var deepStart, out var deepEnd)
            let skipStart = Math.Clamp(shadow.Inset ? fullStart : deepStart, start, end)
            let skipEnd = Math.Clamp(shadow.Inset ? fullEnd : deepEnd, skipStart, end)
            if skipStart == start && skipEnd == end { continue }

            var vertical = 0.0F
            var count = 0
            if blur && sourceStart < end && sourceEnd > start {
                let localY = (sy - shadow.Source.Y) / shadow.Source.ScaleY
                vertical = SoftwareShadow.Gaussian(localY - shadow.Source.Height, gaussianScale)
                    - SoftwareShadow.Gaussian(localY, gaussianScale)
                if radii != Vector4.Zero { count = shadow.Samples(sy, gaussianScale, samples) }
            }

            let phaseY = MathF.Floor(sy + shadow.Dither.Y)
            let directionY = (int32(phaseY) & 1) == 0 ? 1.0F : -1.0F
            let ditherY = phaseY * 0.00583715F
            let rowSamples ReadOnlySpan[Vector3] = samples.Slice(0, count)
            let gap = skipEnd - skipStart
            for index in start ... (end - gap) {
                let x = index >= skipStart ? index + gap : index
                let sx = float32(x) + 0.5F
                var clip = 1.0F
                if typeof(TClip) == typeof(SoftwareWithPathClip) { clip = PathClipCoverage(x, y) }
                for clipIndex in 0 ... clipCount { clip *= clipBoxes[clipIndex].Coverage(sx, sy) }
                if clip <= 0.0F {
                    amounts[index - start] = 0.0F
                    continue
                }

                let phaseX = phases[x - x0]
                let directionX = (int32(phaseX) & 1) == 0 ? 1.0F : -1.0F
                var baseCoverage = 1.0F
                if shadow.Inset ? x < deepStart || x >= deepEnd : x >= baseStart && x < baseEnd {
                    let distance = shadow.Base.Distance(sx, sy)
                    let edge = SoftwareShadow.Edge(shadow.Base, sx, sy, distance, directionX, directionY, edgeMin)
                    let intercept = shadow.Inset ? 0.5F : 1.5F
                    baseCoverage = Math.Clamp(intercept + (shadow.Inset ? -distance : distance) / edge, 0.0F, 1.0F)
                    if baseCoverage <= 0.0F {
                        amounts[index - start] = 0.0F
                        continue
                    }
                }

                var coverage = 0.0F
                if x >= fullStart && x < fullEnd { coverage = 1.0F }
                else if x >= sourceStart && x < sourceEnd {
                    if blur {
                        let profile = horizontal[x - x0]
                        coverage = profile * vertical
                        if count > 0 {
                            let centered = (sx - shadow.Source.X) / shadow.Source.ScaleX - halfWidth
                            if MathF.Abs(centered) >= cornerThreshold {
                                coverage = SoftwareShadow.CornerCoverage(centered, profile, coverage,
                                    gaussianScale, rowSamples)
                            }
                        }
                    } else {
                        let distance = shadow.Source.Distance(sx, sy)
                        let edge = SoftwareShadow.Edge(shadow.Source, sx, sy, distance, directionX, directionY, edgeMin)
                        coverage = Math.Clamp(0.5F - distance / edge, 0.0F, 1.0F)
                    }
                }
                if shadow.Inset { coverage = baseCoverage * (1.0F - coverage) }
                let noise = Fraction(52.9829189F * Fraction(phaseX * 0.06711056F + ditherY))
                coverage = Math.Clamp(coverage + (noise - 0.5F) * ditherScale, 0.0F, 1.0F)
                if !shadow.Inset { coverage *= baseCoverage }
                amounts[index - start] = coverage * clip
            }

            let before = skipStart - start
            let after = end - skipEnd
            if before > 0 {
                BlendShadowSpan(pixels.Slice(RowOffset(y, start), before), amounts.Slice(0, before), shadow.Color)
            }
            if after > 0 {
                BlendShadowSpan(pixels.Slice(RowOffset(y, skipEnd), after), amounts.Slice(before, after), shadow.Color)
            }
        }
    }

    private func BlendShadowSpan(row Span[uint32], amounts ReadOnlySpan[float32], color Vector4) {
        let maximum = Vector128.Create(1.0F)
        let mask = Vector128.Create(255u)
        let alpha = Vector128.Create(color.W)
        let groups = row.Length / 4
        for group in 0 ... groups {
            let index = group * 4
            let amount = Vector128.LoadUnsafe(in amounts[index])
            let dst = Vector128.LoadUnsafe(in row[index])
            let remaining = (maximum - amount * alpha) / Vector128.Create(255.0F)
            let pixel = BlendShadowChannel(dst & mask, amount, remaining, color.Z)
                | (BlendShadowChannel((dst >> 8) & mask, amount, remaining, color.Y) << 8)
                | (BlendShadowChannel((dst >> 16) & mask, amount, remaining, color.X) << 16)
                | (BlendShadowChannel(dst >> 24, amount, remaining, color.W) << 24)
            Vector128.StoreUnsafe(pixel, ref row[index])
        }
        for index in (groups * 4) ... row.Length { Blend(ref row[index], color * amounts[index]) }
    }

    shared {
        internal func ShadowQuad(value ShadowRecord, out expansion float32) ConservativeBounds {
            let blurExtent = value.Blur > 0.0F ? value.Blur * 2.0F + 2.0F : 0.0F
            let offsetExtent = MathF.Max(MathF.Abs(value.OffsetX), MathF.Abs(value.OffsetY))
            expansion = value.Inset ? MathF.Max(blurExtent, offsetExtent) : blurExtent + MathF.Max(value.Spread, 0.0F)
            return ConservativeBounds{X: value.Bounds.X + value.OffsetX - expansion,
                Y: value.Bounds.Y + value.OffsetY - expansion, Width: value.Bounds.Width + expansion + expansion,
                Height: value.Bounds.Height + expansion + expansion}
        }

        @MethodImpl(MethodImplOptions.AggressiveInlining)
        private func BlendShadowChannel(destination Vector128[uint32], amount Vector128[float32],
            remaining Vector128[float32], color float32) Vector128[uint32] {
            let channel = Vector128.Create(color) * amount
                + Vector128.ConvertToSingle(Vector128.AsInt32(destination)) * remaining
            return RoundByteVector(Vector128.MinNative(channel, Vector128.Create(1.0F)))
        }
    }
}
