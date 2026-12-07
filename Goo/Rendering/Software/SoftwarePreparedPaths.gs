package Goo

import System
import System.Collections.Generic
import System.Numerics

private data struct SoftwarePathMaskKey(Id uint64, Revision uint64, FillRule uint32, Matrix Matrix3x2, Phase Vector2,
    Start Vector2, Width int32, Height int32, Stroke PathStrokeStyle, DashRevision uint64, Dpi Vector2, Scanlines bool) { }

private sealed class SoftwarePathMask {
    internal let Width int32
    internal let Height int32
    internal let Pixels []uint8
    internal var LastUse int64

    internal init(width int32, height int32, pixels []uint8) {
        Width = width
        Height = height
        Pixels = pixels
    }
}

private data struct SoftwarePathPlacement(Mask SoftwarePathMask?, Left int32, Top int32, Supported bool) { }

private sealed partial class SoftwarePreparedPaths {
    private const MaskBudgetBytes int64 = 32 * 1024 * 1024
    private const RepeatedMaskBudgetBytes int64 = 64 * 1024 * 1024
    private let masks Dictionary[SoftwarePathMaskKey, SoftwarePathMask] = Dictionary[SoftwarePathMaskKey, SoftwarePathMask]()
    private let evictionKeys List[SoftwarePathMaskKey] = List[SoftwarePathMaskKey]()
    private var maskBytes int64
    private var generation int64
    private var draws []SoftwarePathPlacement = Array.Empty[SoftwarePathPlacement]()
    private var clips []SoftwarePathPlacement = Array.Empty[SoftwarePathPlacement]()
    private var drawCount int32
    private var clipCount int32
    private let work List[SoftwarePathMaskWork] = List[SoftwarePathMaskWork]()
    private var nextWork int32
    private var workPixels int64
    private var useScanlines bool
    internal prop ParallelWork bool { get -> work.Count > 1 && workPixels >= 4096 }
    internal prop HasWork bool { get -> work.Count != 0 }

    internal func Draw(index int32) SoftwarePathPlacement -> draws[index]
    internal func Clip(index int32) SoftwarePathPlacement -> clips[index]

    internal func ClearCache() {
        masks.Clear()
        evictionKeys.Clear()
        maskBytes = 0L
        affineMasks.Clear()
        affineMaskBytes = 0L
        shadowMasks.Clear()
        shadowMaskBytes = 0L
    }

    internal func Prepare(frame SceneFrame, dpi Vector2, width int32, height int32, damage VulkanDamageRegion) {
        generation++
        nextWork = 0
        workPixels = 0L
        PrepareAffineClips(frame, width, height)
        PrepareShapeShadows(frame, dpi, width, height)
        let paths = frame.AnalyticPathBandCount
        useScanlines = paths >= 128 && frame.PathCount <= 16
        let masks = frame.PathCount == 0 ? 0 : frame.ClipMaskCount
        if draws.Length < paths { draws = [paths]SoftwarePathPlacement }
        if clips.Length < masks { clips = [masks]SoftwarePathPlacement }
        if drawCount > paths { Array.Clear(draws, paths, drawCount - paths) }
        if clipCount > masks { Array.Clear(clips, masks, clipCount - masks) }
        drawCount = paths
        clipCount = masks
        for index in 0 ... paths {
            let draw = frame.AnalyticPathBands[index]
            draws[index] = PrepareMask(draw.Encoding, draw.FillRule, draw.Stroke, dpi,
                Vector2(draw.ScaleX, draw.ScaleY), Vector2(draw.TranslateX, draw.TranslateY),
                SoftwareRasterBand.ResolveTransform(frame, draw.TransformIndex, out var scroll), width, height, damage)
        }
        for index in 0 ... masks {
            let mask = frame.ClipMasks[index]
            clips[index] = if mask.IsAnalytic { SoftwarePathPlacement{} } else {
                let transform = SoftwareRasterBand.ResolveTransform(frame, mask.TransformIndex, out var scroll)
                if mask.Bounds.IsEmpty || MathF.Abs(transform.GetDeterminant() * mask.ScaleX * mask.ScaleY) <= 1e-7F {
                    SoftwarePathPlacement(nil, 0, 0, true)
                } else {
                    PrepareMask(mask.Encoding, mask.FillRule, PathStrokeStyle{}, dpi,
                        Vector2(mask.ScaleX, mask.ScaleY), Vector2(mask.TranslateX, mask.TranslateY),
                        transform, width, height, damage)
                }
            }
        }
    }

    private func PrepareMask(encoding PathBandEncoding?, fillRule uint32, stroke PathStrokeStyle, dpi Vector2,
        scale Vector2, translation Vector2, transform Matrix3x2, width int32, height int32,
        damage VulkanDamageRegion) SoftwarePathPlacement {
        if encoding == nil { return SoftwarePathPlacement{} }
        let matrix = Matrix3x2(transform.M11 * scale.X, transform.M12 * scale.X,
            transform.M21 * scale.Y, transform.M22 * scale.Y, 0.0F, 0.0F)
        if !Matrix3x2.Invert(matrix, out var inverse) { return SoftwarePathPlacement(nil, 0, 0, true) }
        let affine = matrix.M12 != 0.0F || matrix.M21 != 0.0F
        let dx = affine ? Vector2(inverse.M11, inverse.M12) : Vector2(1.0F / matrix.M11, 0.0F)
        let dy = affine ? Vector2(inverse.M21, inverse.M22) : Vector2(0.0F, 1.0F / matrix.M22)
        let minimum = Vector2(encoding.MinimumX, encoding.MinimumY)
        let maximum = Vector2(encoding.MaximumX, encoding.MaximumY)
        let anchor = Vector2.TransformNormal(minimum, matrix) + Vector2.Transform(translation, transform)
        let extent = maximum - minimum
        let basisX = Vector2(matrix.M11, matrix.M12)
        let basisY = Vector2(matrix.M21, matrix.M22)
        let sideX = basisX * extent.X
        let sideY = basisY * extent.Y
        let padding = if stroke.Width > 0.0F {
            resolveShapeStrokeExtent(stroke.Width, stroke.Join, stroke.MiterLimit, stroke.Cap) * MathF.Max(dpi.X, dpi.Y) + 1.0F
        } else { 1.0F }
        let expansion = MathF.Abs(matrix.GetDeterminant()) <= 1e-7F ? 0.0F : padding
        let window = (Vector2.Abs(dx) + Vector2.Abs(dy)) * expansion
        let screenPadding = if affine { Vector2.Abs(basisX) * window.X + Vector2.Abs(basisY) * window.Y }
            else { Vector2(expansion) }
        let start = anchor + Vector2.Min(sideX, Vector2.Zero) + Vector2.Min(sideY, Vector2.Zero) - screenPadding
        let end = anchor + Vector2.Max(sideX, Vector2.Zero) + Vector2.Max(sideY, Vector2.Zero) + screenPadding
        let left = ClippedPixel(start.X, width)
        let top = ClippedPixel(start.Y, height)
        let right = ClippedPixel(end.X, width)
        let bottom = ClippedPixel(end.Y, height)
        if right <= Math.Max(left, damage.X) || bottom <= Math.Max(top, damage.Y)
            || left >= damage.Right || top >= damage.Bottom {
            return SoftwarePathPlacement(nil, 0, 0, true)
        }
        let snappedAnchor = Vector2(MathF.Round(anchor.X * 16.0F) * (1.0F / 16.0F),
            MathF.Round(anchor.Y * 16.0F) * (1.0F / 16.0F))
        let whole = Vector2(MathF.Floor(snappedAnchor.X), MathF.Floor(snappedAnchor.Y))
        let phase = snappedAnchor - whole
        let relative = Vector2(float32(left), float32(top)) - whole
        let maskWidth = right - left
        let maskHeight = bottom - top
        let scanlines = useScanlines && !affine && stroke.Width <= 0.0F && fillRule == 0u
            && matrix.M11 >= 1e-4F && matrix.M22 >= 1e-4F && maskWidth <= 32 && maskHeight <= 32
            && encoding.Header.CurveCount <= 64u && !encoding.StrokeCapable
        let key = SoftwarePathMaskKey(encoding.EncodingId, encoding.GeometryRevision, fillRule, matrix,
            phase, relative, maskWidth, maskHeight, stroke, stroke.Dashes?.Revision ?? 0uL,
            stroke.Width > 0.0F ? dpi : Vector2.One, scanlines)
        if !masks.TryGetValue(key, out var mask) {
            if encoding.HorizontalBandCount <= 0 || encoding.VerticalBandCount <= 0 || encoding.Header.CurveCount == 0u
                || (encoding.FillRuleMask & (fillRule == 1u ? 2u : 1u)) == 0u {
                return SoftwarePathPlacement(nil, 0, 0, true)
            }
            let values = [checked(key.Width * key.Height)]uint8
            mask = SoftwarePathMask(key.Width, key.Height, values)
            let initial = relative + Vector2(0.5F) - phase
            let rows = scanlines ? key.Height : Math.Max(1, 4096 / key.Width)
            var first = 0
            while first < key.Height {
                let last = Math.Min(first + rows, key.Height)
                work.Add(SoftwarePathMaskWork(mask, encoding, fillRule, matrix, stroke, dpi, dx, dy,
                    initial, minimum, extent, window, affine, scanlines, first, last))
                first = last
            }
            workPixels += values.LongLength
            let bytes = values.LongLength + 160L
            let budget = useScanlines || maskBytes > MaskBudgetBytes ? RepeatedMaskBudgetBytes : MaskBudgetBytes
            if bytes <= budget {
                if maskBytes + bytes > budget { EvictPathMasks(bytes, budget) }
                if maskBytes + bytes <= budget {
                    masks.Add(key, mask)
                    maskBytes += bytes
                }
            }
        }
        mask.LastUse = generation
        return SoftwarePathPlacement(mask, left, top, true)
    }

    private func EvictPathMasks(required int64, budget int64) {
        let target = Math.Max(0L, budget - budget / 4L - required)
        evictionKeys.Clear()
        for pair in masks {
            if pair.Value.LastUse < generation { evictionKeys.Add(pair.Key) }
        }
        if evictionKeys.Count == 0 {
            masks.Clear()
            maskBytes = 0L
            return
        }
        var minUse = generation
        for key in evictionKeys {
            let use = masks[key].LastUse
            if use < minUse { minUse = use }
        }
        let cutoff = minUse + Math.Max(1L, (generation - minUse) / 2L)
        for key in evictionKeys {
            if maskBytes <= target { break }
            let entry = masks[key]
            if entry.LastUse <= cutoff {
                masks.Remove(key)
                maskBytes -= entry.Pixels.LongLength + 160L
            }
        }
        if maskBytes + required > budget {
            for key in evictionKeys {
                if maskBytes <= target { break }
                if masks.TryGetValue(key, out var entry) {
                    masks.Remove(key)
                    maskBytes -= entry.Pixels.LongLength + 160L
                }
            }
        }
        if maskBytes + required > budget {
            masks.Clear()
            maskBytes = 0L
        }
        evictionKeys.Clear()
    }

    internal func BuildMasks(builder SoftwarePathMaskBuilder) {
        let batch = useScanlines ? 16 : 1
        while true {
            let first = System.Threading.Interlocked.Add(ref nextWork, batch) - batch
            if first >= work.Count { return }
            for index in first ... Math.Min(first + batch, work.Count) { builder.Build(work[index]) }
        }
    }

    internal func FinishMasks(completed bool) {
        work.Clear()
        if !completed {
            masks.Clear()
            maskBytes = 0
        }
    }

    shared {
        private func ClippedPixel(value float32, limit int32) int32 ->
            int32(Math.Clamp(MathF.Ceiling(value - 0.5F), 0.0F, float32(limit)))
    }
}
