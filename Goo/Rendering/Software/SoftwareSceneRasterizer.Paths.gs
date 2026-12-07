package Goo

import System
import System.Numerics

private struct SoftwareWithPathClip { }
private struct SoftwareWithoutPathClip { }

private sealed partial class SoftwareRasterBand {
    private var paths SoftwarePreparedPaths
    private var pathClips []SoftwarePathPlacement = [InitialClipCapacity]SoftwarePathPlacement
    private var pathClipCount int32

    private func EnsurePathClipCapacity(required int32) {
        if required <= pathClips.Length { return }
        Array.Resize(ref pathClips, Math.Max(pathClips.Length * 2, required))
    }

    private func AddPathClip(index int32, out visible bool) bool {
        let placement = paths.Clip(index)
        visible = placement.Mask != nil
        if !placement.Supported || !visible { return placement.Supported }
        let record = frame.ClipMasks[index]
        if !AddClip(record.Bounds, record.TransformIndex, Vector4.Zero, index, false, false, out visible) { return false }
        EnsurePathClipCapacity(pathClipCount + 1)
        pathClips[pathClipCount] = placement
        pathClipCount++
        return true
    }

    private func PathClipCoverage(x int32, y int32) float32 {
        var coverage = 1.0F
        for index in 0 ... pathClipCount {
            let clip = pathClips[index]
            let mask = clip.Mask!!
            let localX = x - clip.Left
            let localY = y - clip.Top
            if localX < 0 || localX >= mask.Width || localY < 0 || localY >= mask.Height { return 0.0F }
            coverage *= float32(mask.Pixels[localY * mask.Width + localX]) / 255.0F
            if coverage <= 0.0F { return 0.0F }
        }
        return coverage
    }

    private func DrawPath(pixels Span[uint32], index int32) bool {
        return pathClipCount == 0
            ? PaintPath[SoftwareWithoutPathClip](pixels, index) : PaintPath[SoftwareWithPathClip](pixels, index)
    }

    private func PaintPath[TClip](pixels Span[uint32], index int32) bool {
        let placement = paths.Draw(index)
        let record = frame.AnalyticPathBands[index]
        let rgba = record.FillColor
        let a = Math.Clamp(float32(rgba & 255u) / 255.0F * record.Opacity, 0.0F, 1.0F)
        if a <= 0.0F { return placement.Supported }
        let color = Vector4(float32((rgba >> 24) & 255u) / 255.0F * a, float32((rgba >> 16) & 255u) / 255.0F * a,
            float32((rgba >> 8) & 255u) / 255.0F * a, a)
        return PaintPathMask[TClip](pixels, placement, color)
    }

    private func PaintPathMask[TClip](pixels Span[uint32], placement SoftwarePathPlacement, color Vector4) bool {
        if !placement.Supported { return false }
        guard let mask = placement.Mask else { return true }
        let x0 = Math.Max(placement.Left, damage.X)
        let y0 = Math.Max(placement.Top, damage.Y)
        let x1 = Math.Min(placement.Left + mask.Width, damage.Right)
        let y1 = Math.Min(placement.Top + mask.Height, damage.Bottom)
        if x1 <= x0 || y1 <= y0 { return true }
        let packed = Encode(color)
        for y in y0 ... y1 {
            let row = pixels.Slice(RowOffset(y, x0), x1 - x0)
            let offset = (y - placement.Top) * mask.Width + x0 - placement.Left
            let sy = float32(y) + 0.5F
            if typeof(TClip) == typeof(SoftwareWithoutPathClip) {
                CompositeInterior(x0, x1, y, out var fullStart, out var fullEnd)
                for x in 0 ... (fullStart - x0) {
                    let value = mask.Pixels[offset + x]
                    if value == 0 { continue }
                    var clip = 1.0F
                    let sx = float32(x0 + x) + 0.5F
                    for c in 0 ... clipCount { clip *= clipBoxes[c].Coverage(sx, sy) }
                    if clip > 0.0F { Blend(ref row[x], color * (float32(value) / 255.0F * clip)) }
                }
                if fullEnd > fullStart {
                    let start = fullStart - x0
                    let length = fullEnd - fullStart
                    BlendCoverageVectors(row.Slice(start, length), mask.Pixels.AsSpan(offset + start, length), color)
                }
                for x in (fullEnd - x0) ... row.Length {
                    let value = mask.Pixels[offset + x]
                    if value == 0 { continue }
                    var clip = 1.0F
                    let sx = float32(x0 + x) + 0.5F
                    for c in 0 ... clipCount { clip *= clipBoxes[c].Coverage(sx, sy) }
                    if clip > 0.0F { Blend(ref row[x], color * (float32(value) / 255.0F * clip)) }
                }
                continue
            }
            for x in 0 ... row.Length {
                let value = mask.Pixels[offset + x]
                if value == 0 { continue }
                if value == 255 && clipCount == 0 && color.W >= 1.0F {
                    row[x] = packed
                    continue
                }
                let clip = PathClipCoverage(x0 + x, y)
                if clip <= 0.0F { continue }
                var totalClip = clip
                let sx = float32(x0 + x) + 0.5F
                for c in 0 ... clipCount { totalClip *= clipBoxes[c].Coverage(sx, sy) }
                if totalClip > 0.0F { Blend(ref row[x], color * (float32(value) / 255.0F * totalClip)) }
            }
        }
        return true
    }

    shared {
        internal func ResolveTransform(frame SceneFrame, index int32, out scroll Vector2) Matrix3x2 {
            var value = Matrix3x2.Identity
            scroll = Vector2.Zero
            var cursor = index
            while cursor >= 0 {
                let record = frame.Transforms[cursor]
                if record.IsScrollPlacement { scroll += Vector2(record.TX, record.TY) }
                else { value = value * Matrix3x2(record.A, record.B, record.C, record.D, record.TX, record.TY) }
                cursor = record.ParentIndex
            }
            value.M31 -= scroll.X
            value.M32 -= scroll.Y
            return value
        }
    }
}
