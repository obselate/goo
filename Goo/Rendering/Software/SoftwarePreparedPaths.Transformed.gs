package Goo

import System
import System.Collections.Generic
import System.Numerics

private data struct SoftwareAffineClipKey(Matrix Matrix3x2, Size Vector2, Radii Vector4,
    Left int32, Top int32, Width int32, Height int32, LinearMask bool) { }

private sealed partial class SoftwarePreparedPaths {
    private let affineMasks Dictionary[SoftwareAffineClipKey, SoftwarePathMask] =
        Dictionary[SoftwareAffineClipKey, SoftwarePathMask]()
    private var affineMaskBytes int64
    private var boxClips []SoftwarePathPlacement = Array.Empty[SoftwarePathPlacement]()
    private var rectClips []SoftwarePathPlacement = Array.Empty[SoftwarePathPlacement]()
    private var boxClipCount int32
    private var rectClipCount int32

    internal func AffineClip(index int32, rect bool) SoftwarePathPlacement -> rect ? rectClips[index] : boxClips[index]

    private func PrepareAffineClips(frame SceneFrame, width int32, height int32) {
        var affine = false
        for index in 0 ... frame.TransformCount {
            let transform = frame.Transforms[index]
            if transform.B != 0.0F || transform.C != 0.0F {
                affine = true
                break
            }
        }
        let boxes = affine ? frame.ClipMaskCount : 0
        let rects = affine ? frame.RectClipCount : 0
        if boxClips.Length < boxes { boxClips = [boxes]SoftwarePathPlacement }
        if rectClips.Length < rects { rectClips = [rects]SoftwarePathPlacement }
        if boxClipCount > boxes { Array.Clear(boxClips, boxes, boxClipCount - boxes) }
        if rectClipCount > rects { Array.Clear(rectClips, rects, rectClipCount - rects) }
        boxClipCount = boxes
        rectClipCount = rects
        for index in 0 ... boxes {
            let record = frame.ClipMasks[index]
            boxClips[index] = PrepareAffineClip(record.Bounds, record.TransformIndex, frame,
                Vector4(record.RadiusTopLeft, record.RadiusTopRight, record.RadiusBottomRight, record.RadiusBottomLeft),
                record.LinearMask, width, height)
        }
        for index in 0 ... rects {
            let record = frame.RectClips[index]
            rectClips[index] = PrepareAffineClip(record.Bounds, record.TransformIndex, frame, Vector4.Zero, false, width, height)
        }
    }

    private func PrepareAffineClip(bounds ConservativeBounds, index int32, frame SceneFrame,
        sourceRadii Vector4, linearMask bool, width int32, height int32) SoftwarePathPlacement {
        let transform = SoftwareRasterBand.ResolveTransform(frame, index, out _)
        if transform.M12 == 0.0F && transform.M21 == 0.0F { return SoftwarePathPlacement{} }
        let quad = SoftwareAffineQuad(bounds, transform)
        if !quad.Valid || MathF.Abs(transform.GetDeterminant()) <= 1e-7F { return SoftwarePathPlacement(nil, 0, 0, true) }
        var left = 0
        var top = 0
        var right = width
        var bottom = height
        if !linearMask {
            quad.Bounds(Vector2.Zero, quad.Size, out var minimum, out var maximum)
            left = ClippedPixel(minimum.X - 2.0F, width)
            top = ClippedPixel(minimum.Y - 2.0F, height)
            right = ClippedPixel(maximum.X + 2.0F, width)
            bottom = ClippedPixel(maximum.Y + 2.0F, height)
        }
        if right <= left || bottom <= top { return SoftwarePathPlacement(nil, 0, 0, true) }
        let radii = linearMask ? Vector4.Max(sourceRadii, Vector4.Zero) : SoftwareBox.Normalize(bounds.Width, bounds.Height, sourceRadii)
        let key = SoftwareAffineClipKey(quad.Transform, quad.Size, radii, left, top, right - left, bottom - top, linearMask)
        if !affineMasks.TryGetValue(key, out var mask) {
            let values = [checked(key.Width * key.Height)]uint8
            let dx = quad.Dx
            for y in 0 ... key.Height {
                var point = quad.Point(float32(left) + 0.5F, float32(top + y) + 0.5F)
                let row = y * key.Width
                for x in 0 ... key.Width {
                    let cov = if linearMask {
                        var value = 1.0F
                        if radii.W > 0.0F { value *= Math.Clamp(point.X / radii.W, 0.0F, 1.0F) }
                        if radii.X > 0.0F { value *= Math.Clamp(point.Y / radii.X, 0.0F, 1.0F) }
                        if radii.Y > 0.0F { value *= Math.Clamp((quad.Size.X - point.X) / radii.Y, 0.0F, 1.0F) }
                        if radii.Z > 0.0F { value *= Math.Clamp((quad.Size.Y - point.Y) / radii.Z, 0.0F, 1.0F) }
                        value
                    } else { quad.Coverage(point, quad.Size, radii) }
                    values[row + x] = uint8(MathF.Round(cov * 255.0F))
                    point += dx
                }
            }
            mask = SoftwarePathMask(key.Width, key.Height, values)
            let bytes = values.LongLength + 128
            if affineMaskBytes + bytes > MaskBudgetBytes {
                affineMasks.Clear()
                affineMaskBytes = 0
            }
            if bytes <= MaskBudgetBytes {
                affineMasks.Add(key, mask)
                affineMaskBytes += bytes
            }
        }
        return SoftwarePathPlacement(mask, left, top, true)
    }
}
