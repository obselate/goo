package Goo

import System
import System.Collections.Generic
import System.Numerics

private data struct SoftwareShapeShadowKey(Id uint64, Revision uint64, FillRule uint32, Stroke PathStrokeStyle,
    DashRevision uint64, Dpi Vector2, Path Matrix3x2, Mask Matrix3x2, MaskSize Vector2, Draw Matrix3x2,
    DrawSize Vector2, Width int32, Height int32, Offset Vector2, Spread float32, Blur float32, Inset bool) { }

private struct SoftwareShapeShadow {
    internal var Coverage SoftwarePathCoverage
    internal var PathInverse Matrix3x2
    internal var Mask SoftwareAffineQuad
    internal var Minimum Vector2
    internal var Maximum Vector2
    internal var StrokeWindow Vector2
    internal var Shift Vector2
    internal var Spread float32
    internal var OuterRadius float32
    internal var Inset bool

    // An inset shadow fills the shape itself, except where the shifted and shrunken shape lets light in.
    internal func Evaluate(point Vector2) float32 {
        if !Inset { return BlurAt(point - Shift) }
        let shape = Sample(point)
        return shape == 0.0F ? 0.0F : shape * (1.0F - BlurAt(point - Shift))
    }

    private func BlurAt(point Vector2) float32 {
        let center = SpreadAt(point)
        if OuterRadius == 0.0F { return center }
        var result = center * 0.25F
        for tap in 0 ... 8 {
            result += SpreadAt(point + Offset(tap) * OuterRadius) * (tap < 4 ? 0.125F : 0.0625F)
        }
        return result
    }

    private func SpreadAt(point Vector2) float32 {
        var result = Sample(point)
        if Spread == 0.0F { return result }
        let distance = MathF.Abs(Spread)
        for tap in 0 ... 8 {
            if result == (Spread > 0.0F ? 1.0F : 0.0F) { break }
            let value = Sample(point + Offset(tap) * (tap < 4 ? distance : distance * 0.707106781186F))
            result = Spread > 0.0F ? MathF.Max(result, value) : MathF.Min(result, value)
        }
        return result
    }

    private func Sample(point Vector2) float32 {
        if point.X < Minimum.X || point.Y < Minimum.Y || point.X >= Maximum.X || point.Y >= Maximum.Y { return 0.0F }
        let local = Vector2.Transform(point, PathInverse)
        if StrokeWindow != Vector2.Zero {
            return Coverage.Stroke(local, Vector2(PathInverse.M11, PathInverse.M12),
                Vector2(PathInverse.M21, PathInverse.M22), StrokeWindow)
        }
        let border = Mask.Coverage(Vector2.Transform(point, Mask.Inverse), Mask.Size, Vector4.Zero)
        return border > 0.0F ? Coverage.Fill(local) * border : 0.0F
    }

    shared {
        private func Offset(tap int32) Vector2 -> switch tap {
            case 0: Vector2.UnitX
            case 1: -Vector2.UnitX
            case 2: Vector2.UnitY
            case 3: -Vector2.UnitY
            case 4: Vector2.One
            case 5: Vector2(-1.0F, 1.0F)
            case 6: Vector2(1.0F, -1.0F)
            default: -Vector2.One
        }
    }
}

private sealed partial class SoftwarePreparedPaths {
    private let shadowMasks Dictionary[SoftwareShapeShadowKey, SoftwarePathMask] = Dictionary[SoftwareShapeShadowKey, SoftwarePathMask]()
    private var shadowMaskBytes int64
    private var shadowDraws []SoftwarePathPlacement = Array.Empty[SoftwarePathPlacement]()

    internal func Shadow(index int32) SoftwarePathPlacement -> shadowDraws[index]

    private func PrepareShapeShadows(frame SceneFrame, dpi Vector2, width int32, height int32) {
        Array.Clear(shadowDraws)
        for index in 0 ... frame.ShadowCount {
            let shadow = frame.Shadows[index]
            if shadow.MaskIndex < 0 { continue }
            if shadowDraws.Length < frame.ShadowCount { shadowDraws = [frame.ShadowCount]SoftwarePathPlacement }
            let mask = frame.ClipMasks[shadow.MaskIndex]
            shadowDraws[index] = PrepareShapeShadow(frame, shadow, mask, dpi, width, height)
        }
    }

    private func PrepareShapeShadow(frame SceneFrame, shadow ShadowRecord, mask ClipMaskRecord, dpi Vector2,
        width int32, height int32) SoftwarePathPlacement {
        guard let encoding = mask.Encoding else { return SoftwarePathPlacement{} }
        let empty = SoftwarePathPlacement(nil, 0, 0, true)
        if shadow.Bounds.IsEmpty || mask.Bounds.IsEmpty || (!shadow.Inset &&
            (shadow.Bounds.Width + shadow.Spread * 2.0F <= 0.0F || shadow.Bounds.Height + shadow.Spread * 2.0F <= 0.0F)) { return empty }
        let offset = Vector2(shadow.OffsetX, shadow.OffsetY)
        let blurExtent = shadow.Blur > 0.0F ? shadow.Blur * 2.0F + 2.0F : 0.0F
        let expansion = shadow.Inset ? MathF.Max(blurExtent, MathF.Max(MathF.Abs(offset.X), MathF.Abs(offset.Y)))
            : blurExtent + MathF.Max(shadow.Spread, 0.0F)
        var drawTransform = SoftwareRasterBand.ResolveTransform(frame, shadow.TransformIndex, out var scroll)
        let bounds = ConservativeBounds{X: shadow.Bounds.X + offset.X - expansion, Y: shadow.Bounds.Y + offset.Y - expansion,
            Width: shadow.Bounds.Width + expansion * 2.0F, Height: shadow.Bounds.Height + expansion * 2.0F}
        let draw = SoftwareAffineQuad(bounds, drawTransform)
        if !draw.Valid { return empty }
        draw.Bounds(Vector2.Zero, draw.Size, out var low, out var high)

        var maskTransform = SoftwareRasterBand.ResolveTransform(frame, mask.TransformIndex, out scroll)
        var path = Matrix3x2.CreateScale(mask.ScaleX, mask.ScaleY) * maskTransform
        path.Translation = Vector2.Transform(Vector2(mask.TranslateX, mask.TranslateY), maskTransform)
        if MathF.Abs(path.GetDeterminant()) <= 1e-7F { return empty }
        let stroked = mask.Stroke.Width > 0.0F
        let padding = stroked ? resolveShapeStrokeExtent(mask.Stroke.Width, mask.Stroke.Join, mask.Stroke.MiterLimit,
            mask.Stroke.Cap) * MathF.Max(dpi.X, dpi.Y) + 1.0F : 2.0F
        let radius = shadow.Blur > 0.0F ? MathF.Max(shadow.Blur * 0.75F, 0.5F) : 0.0F
        let pathMin = Vector2(encoding.MinimumX, encoding.MinimumY)
        let pathMax = Vector2(encoding.MaximumX, encoding.MaximumY)
        let geometry = SoftwareAffineQuad(ConservativeBounds{X: pathMin.X, Y: pathMin.Y,
            Width: pathMax.X - pathMin.X, Height: pathMax.Y - pathMin.Y}, path)
        geometry.Bounds(Vector2.Zero, geometry.Size, out var sampleLow, out var sampleHigh)
        let support = Vector2(shadow.Inset ? padding : padding + MathF.Abs(shadow.Spread) + radius)
        let moved = shadow.Inset ? Vector2.Zero : offset
        low = Vector2.Max(low, sampleLow + moved - support)
        high = Vector2.Min(high, sampleHigh + moved + support)
        let left = ClippedPixel(low.X, width)
        let top = ClippedPixel(low.Y, height)
        let right = ClippedPixel(high.X, width)
        let bottom = ClippedPixel(high.Y, height)
        if right <= left || bottom <= top { return empty }
        let origin = Vector2(float32(left), float32(top))
        drawTransform.Translation -= origin
        maskTransform.Translation -= origin
        path.Translation -= origin
        if !stroked { path.Translation += Vector2.TransformNormal(pathMin, path) }
        let drawQuad = SoftwareAffineQuad(bounds, drawTransform)
        let maskQuad = SoftwareAffineQuad(mask.Bounds, maskTransform)
        let key = SoftwareShapeShadowKey(encoding.EncodingId, encoding.GeometryRevision, mask.FillRule, mask.Stroke,
            mask.Stroke.Dashes?.Revision ?? 0uL, stroked ? dpi : Vector2.One, path, maskQuad.Transform, maskQuad.Size,
            drawQuad.Transform, drawQuad.Size, right - left, bottom - top, offset, shadow.Spread, shadow.Blur, shadow.Inset)
        if !shadowMasks.TryGetValue(key, out var prepared) {
            let coverage = SoftwarePathCoverage(encoding, mask.FillRule, path, mask.Stroke, dpi)
            if !coverage.Valid { return empty }
            Matrix3x2.Invert(path, out var inverse)
            maskQuad.Bounds(Vector2.Zero, maskQuad.Size, out var minimum, out var maximum)
            let strokeWindow = stroked ? (Vector2.Abs(Vector2(inverse.M11, inverse.M12))
                + Vector2.Abs(Vector2(inverse.M21, inverse.M22))) * padding : Vector2.Zero
            let source = SoftwareShapeShadow{Coverage: coverage, PathInverse: inverse, Mask: maskQuad,
                Minimum: Vector2.Max(minimum - Vector2(2.0F), sampleLow - origin - Vector2(padding)),
                Maximum: Vector2.Min(maximum + Vector2(2.0F), sampleHigh - origin + Vector2(padding)),
                StrokeWindow: strokeWindow, Shift: offset, Spread: shadow.Inset ? -shadow.Spread : shadow.Spread,
                OuterRadius: radius, Inset: shadow.Inset}
            let pixels = [checked(key.Width * key.Height)]uint8
            for y in 0 ... key.Height {
                let sy = float32(y) + 0.5F
                var x0 = 0
                var x1 = key.Width
                drawQuad.Span(sy, Vector2.Zero, drawQuad.Size, ref x0, ref x1)
                for x in x0 ... x1 {
                    let point = Vector2(float32(x) + 0.5F, sy)
                    pixels[y * key.Width + x] = uint8(MathF.Round(source.Evaluate(point) * 255.0F))
                }
            }
            prepared = SoftwarePathMask(key.Width, key.Height, pixels)
            let bytes = pixels.LongLength + 224
            if shadowMaskBytes + bytes > MaskBudgetBytes {
                shadowMasks.Clear()
                shadowMaskBytes = 0
            }
            if bytes <= MaskBudgetBytes {
                shadowMasks.Add(key, prepared)
                shadowMaskBytes += bytes
            }
        }
        return SoftwarePathPlacement(prepared, left, top, true)
    }
}
