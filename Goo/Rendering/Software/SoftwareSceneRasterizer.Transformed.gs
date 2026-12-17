package Goo

import System
import System.Numerics

private struct SoftwareAffineQuad {
    internal let Transform Matrix3x2
    internal let Inverse Matrix3x2
    internal let Size Vector2
    internal let Valid bool
    private let axisScale Vector2

    internal init(bounds ConservativeBounds, transform Matrix3x2) {
        Size = Vector2(bounds.Width, bounds.Height)
        var local = transform
        local.Translation = Vector2.Transform(Vector2(bounds.X, bounds.Y), transform)
        let snap = 0.0000002F
        if MathF.Abs(local.M11) <= snap * MathF.Abs(local.M12)
            && MathF.Abs(local.M22) <= snap * MathF.Abs(local.M21) {
            local.M11 = 0.0F
            local.M22 = 0.0F
        } else if MathF.Abs(local.M12) <= snap * MathF.Abs(local.M11)
            && MathF.Abs(local.M21) <= snap * MathF.Abs(local.M22) {
            local.M12 = 0.0F
            local.M21 = 0.0F
        }
        Transform = local
        let invertible = Matrix3x2.Invert(local, out var inverse)
        Valid = !bounds.IsEmpty && invertible
        Inverse = inverse
        let inverseCross = MathF.Abs(inverse.M12) + MathF.Abs(inverse.M21)
        let inverseDiagonal = MathF.Abs(inverse.M11) + MathF.Abs(inverse.M22)
        axisScale = if invertible && inverseCross <= 0.0001F * inverseDiagonal {
            Vector2.One / Vector2(Vector2(inverse.M11, inverse.M21).Length(), Vector2(inverse.M12, inverse.M22).Length())
        } else { Vector2.Zero }
    }

    internal prop Dx Vector2 { get -> Vector2(Inverse.M11, Inverse.M12) }
    internal prop Dy Vector2 { get -> Vector2(Inverse.M21, Inverse.M22) }
    internal prop Footprint Vector2 { get -> Vector2.Abs(Dx) + Vector2.Abs(Dy) }

    internal func Point(x float32, y float32) Vector2 -> Vector2.Transform(Vector2(x, y), Inverse)

    internal func Bounds(low Vector2, high Vector2, out start Vector2, out end Vector2) {
        let a = Vector2.Transform(low, Transform)
        let b = Vector2.Transform(Vector2(high.X, low.Y), Transform)
        let c = Vector2.Transform(Vector2(low.X, high.Y), Transform)
        let d = Vector2.Transform(high, Transform)
        start = Vector2.Min(Vector2.Min(a, b), Vector2.Min(c, d))
        end = Vector2.Max(Vector2.Max(a, b), Vector2.Max(c, d))
    }

    internal func Span(y float32, low Vector2, high Vector2, ref start int32, ref end int32) {
        let origin = Point(0.5F, y)
        var left = float32(start)
        var right = float32(end - 1)
        if low.X > high.X || low.Y > high.Y
            || !Restrict(origin.X, Dx.X, low.X, high.X, ref left, ref right)
            || !Restrict(origin.Y, Dx.Y, low.Y, high.Y, ref left, ref right) {
            end = start
            return
        }
        start = int32(MathF.Ceiling(left))
        end = int32(MathF.Floor(right)) + 1
    }

    internal func Coverage(point Vector2, size Vector2, radii Vector4) float32 {
        if size.X <= 0.0F || size.Y <= 0.0F { return 0.0F }
        if axisScale.X > 0.0F {
            let box = SoftwareBox{Width: size.X, Height: size.Y, ScaleX: axisScale.X, ScaleY: axisScale.Y, Radii: radii}
            return box.Coverage(point.X * axisScale.X, point.Y * axisScale.Y)
        }
        let centered = point - size * 0.5F
        let radius = if centered.X < 0.0F { centered.Y < 0.0F ? radii.X : radii.W }
            else { centered.Y < 0.0F ? radii.Y : radii.Z }
        let q = Vector2.Abs(centered) - size * 0.5F + Vector2(radius)
        let positive = Vector2.Max(q, Vector2.Zero)
        let length = positive.Length()
        let distance = radius - length - MathF.Min(MathF.Max(q.X, q.Y), 0.0F)
        var normal = length > 0.0F ? positive / length : (q.X > q.Y ? Vector2.UnitX : Vector2.UnitY)
        normal *= Vector2(centered.X < 0.0F ? -1.0F : 1.0F, centered.Y < 0.0F ? -1.0F : 1.0F)
        let gradient = Vector2.Abs(Vector2(Vector2.Dot(normal, Dx), Vector2.Dot(normal, Dy)))
        let width = gradient.Length()
        if width < 0.0001F { return distance >= 0.0F ? 1.0F : 0.0F }
        let major = MathF.Max(gradient.X, gradient.Y)
        let minor = MathF.Max(MathF.Min(gradient.X, gradient.Y), 0.000001F * width)
        let offset = MathF.Abs(distance)
        if offset <= (major - minor) * 0.5F { return 0.5F + distance / major }
        let tail = MathF.Max((major + minor) * 0.5F - offset, 0.0F)
        let area = tail * tail / (2.0F * major * minor)
        return distance > 0.0F ? 1.0F - area : area
    }

    shared {
        private func Restrict(origin float32, step float32, minimum float32, maximum float32,
            ref left float32, ref right float32) bool {
            if step == 0.0F { return origin >= minimum && origin <= maximum }
            let first = (minimum - origin) / step
            let last = (maximum - origin) / step
            left = MathF.Max(left, MathF.Min(first, last))
            right = MathF.Min(right, MathF.Max(first, last))
            return right >= left
        }
    }
}

private sealed partial class SoftwareRasterBand {
    private func DrawTransformedSolid(pixels Span[uint32], bounds ConservativeBounds, transform Matrix3x2,
        color Vector4) bool {
        PaintTransformed(pixels, bounds, transform, Vector4.Zero, SoftwarePaint{Color: color})
        return true
    }

    private func DrawTransformedRounded(pixels Span[uint32], solid RoundedBoxRecord, transform Matrix3x2) bool {
        let bounds = solid.Bounds
        let radii = SoftwareBox.Normalize(bounds.Width, bounds.Height,
            Vector4(solid.RadiusTopLeft, solid.RadiusTopRight, solid.RadiusBottomRight, solid.RadiusBottomLeft))
        let box = LocalBox(bounds.Width, bounds.Height, radii)
        let insetX = SnapWidth(solid.OpaqueBorderWidth)
        let insetY = SnapWidth(solid.OpaqueBorderHeight)
        var paint = SoftwarePaint{Color: ColorComponents(solid.Color, solid.Opacity)}
        if insetX > 0.0F && insetY > 0.0F {
            paint.OpaqueBorder = true
            paint.Inner = box.Inset(insetX, insetY, insetX, insetY, radii - Vector4(MathF.Max(insetX, insetY)))
        }
        PaintTransformed(pixels, bounds, transform, radii, paint)
        return true
    }

    private func DrawTransformedBorder(pixels Span[uint32], value PerEdgeBorderRecord, transform Matrix3x2) bool {
        let bounds = value.Bounds
        if bounds.IsEmpty { return true }
        let radii = SoftwareBox.Normalize(bounds.Width, bounds.Height,
            Vector4(value.RadiusTopLeft, value.RadiusTopRight, value.RadiusBottomRight, value.RadiusBottomLeft))
        let box = LocalBox(bounds.Width, bounds.Height, radii)
        let top = MathF.Min(SnapWidth(value.TopWidth), bounds.Height)
        let right = MathF.Min(SnapWidth(value.RightWidth), bounds.Width)
        let bottom = MathF.Min(SnapWidth(value.BottomWidth), bounds.Height - top)
        let left = MathF.Min(SnapWidth(value.LeftWidth), bounds.Width - right)
        let edges = Vector4(top, right, bottom, left)
        let topColor = ColorComponents(value.TopColor, 1.0F)
        let rightColor = ColorComponents(value.RightColor, 1.0F)
        let bottomColor = ColorComponents(value.BottomColor, 1.0F)
        let leftColor = ColorComponents(value.LeftColor, 1.0F)
        if value.Style == 0u && radii == Vector4.Zero {
            let innerHeight = bounds.Height - top - bottom
            DrawTransformedSolid(pixels, ConservativeBounds{X: bounds.X, Y: bounds.Y,
                Width: bounds.Width, Height: top}, transform, topColor)
            DrawTransformedSolid(pixels, ConservativeBounds{X: bounds.Right - right, Y: bounds.Y + top,
                Width: right, Height: innerHeight}, transform, rightColor)
            DrawTransformedSolid(pixels, ConservativeBounds{X: bounds.X, Y: bounds.Bottom - bottom,
                Width: bounds.Width, Height: bottom}, transform, bottomColor)
            DrawTransformedSolid(pixels, ConservativeBounds{X: bounds.X, Y: bounds.Y + top,
                Width: left, Height: innerHeight}, transform, leftColor)
            return true
        }
        let quad = SoftwareAffineQuad(bounds, transform)
        let inner = box.Inset(left, top, right, bottom, radii - Vector4(MathF.Max(top, left), MathF.Max(top, right),
            MathF.Max(bottom, right), MathF.Max(bottom, left)))
        let paint = SoftwarePaint{Expand: radii != Vector4.Zero, Border: true, Inner: inner,
            OuterClip: value.ClipOwnsOuterCoverage, Edges: edges, Color: topColor, Right: rightColor,
            Bottom: bottomColor, Left: leftColor,
            Pattern: value.Style != 0u ? SoftwareBorderPattern(value.Style, box, edges, quad.Footprint) : SoftwareBorderPattern{}}
        PaintTransformed(pixels, bounds, transform, radii, paint)
        return true
    }

    private func PaintTransformed(pixels Span[uint32], bounds ConservativeBounds, transform Matrix3x2,
        radii Vector4, in paint SoftwarePaint) {
        let quad = SoftwareAffineQuad(bounds, transform)
        if !quad.Valid { return }
        quad.Bounds(-Vector2.One, quad.Size + Vector2.One, out var minimum, out var maximum)
        let left = ClampedPixel(minimum.X, damage.X, damage.Right)
        let right = ClampedPixel(maximum.X, left, damage.Right)
        let top = ClampedPixel(minimum.Y, damage.Y, damage.Bottom)
        let bottom = ClampedPixel(maximum.Y, top, damage.Bottom)
        var gradient = pathClipCount == 0 && paint.GradientCount > 0 && !paint.Radial
        if gradient {
            for index in (paint.GradientStart + 1) ... (paint.GradientStart + paint.GradientCount) {
                if frame.GradientStops[index - 1].Offset == frame.GradientStops[index].Offset {
                    gradient = false
                    break
                }
            }
        }
        let fast = pathClipCount == 0 && !paint.Border && (paint.GradientCount == 0 || gradient)
        let packed = fast && !gradient ? Encode(paint.Color) : 0u
        var screenPaint = paint
        if gradient {
            let direction = paint.Direction / quad.Size
            screenPaint.Origin = Vector2.Transform(paint.Origin * quad.Size, quad.Transform)
            screenPaint.Direction = Vector2(Vector2.Dot(quad.Dx, direction), Vector2.Dot(quad.Dy, direction))
        }
        let inner = paint.Inner
        let shape = paint.OpaqueBorder || paint.Border ? Vector2(inner.Width, inner.Height) : quad.Size
        let origin = paint.OpaqueBorder || paint.Border ? Vector2(inner.X, inner.Y) : Vector2.Zero
        let corners = paint.OpaqueBorder || paint.Border ? inner.Radii : radii
        let radius = MathF.Max(MathF.Max(corners.X, corners.Y), MathF.Max(corners.Z, corners.W))
        let margin = Vector2(radius) + quad.Footprint * 0.5F
        for y in top ... bottom {
            let sy = float32(y) + 0.5F
            var x0 = left
            var x1 = right
            if x1 <= x0 { continue }
            quad.Span(sy, -Vector2.One, quad.Size + Vector2.One, ref x0, ref x1)
            if x1 <= x0 { continue }
            let row = pixels.Slice(RowOffset(y, x0), x1 - x0)
            var start = x0
            var end = x0
            if fast || paint.Border {
                end = x1
                quad.Span(sy, origin + margin, origin + shape - margin, ref start, ref end)
                if fast {
                    CompositeInterior(start, end, y, out var clipStart, out var clipEnd)
                    start = clipStart
                    end = clipEnd
                    if end > start {
                        if gradient {
                            GradientSpan(pixels.Slice(RowOffset(y, targetLeft), targetWidth), start, end, sy,
                                LocalBox(1.0F, 1.0F, Vector4.Zero), in screenPaint)
                        } else {
                            let interior = row.Slice(start - x0, end - start)
                            if paint.Color.W >= 1.0F { interior.Fill(packed) }
                            else { BlendSolid(interior, packed) }
                        }
                    }
                }
            }
            TransformedSpan(row, x0, x0, start, y, in quad, radii, in paint)
            TransformedSpan(row, x0, end, x1, y, in quad, radii, in paint)
        }
    }

    private func TransformedSpan(row Span[uint32], left int32, start int32, end int32, y int32,
        in quad SoftwareAffineQuad, radii Vector4, in paint SoftwarePaint) {
        if end <= start { return }
        let sy = float32(y) + 0.5F
        let ditherY = MathF.Floor(sy + paint.Dither.Y) * 0.00583715F
        let inner = paint.Inner
        let innerOrigin = Vector2(inner.X, inner.Y)
        let innerSize = Vector2(inner.Width, inner.Height)
        let outerBox = LocalBox(quad.Size.X, quad.Size.Y, radii)
        CompositeInterior(start, end, y, out var clipStart, out var clipEnd)
        var stop = paint.GradientStart
        var block = start & ~31
        while block < end {
            var point = quad.Point(float32(block) + 0.5F, sy)
            for x in block ... Math.Min(block + 32, end) {
                let local = point
                point += quad.Dx
                if x < start { continue }
                let sx = float32(x) + 0.5F
                var clip = pathClipCount == 0 ? 1.0F : PathClipCoverage(x, y)
                if x < clipStart || x >= clipEnd {
                    for index in 0 ... clipCount { clip *= clipBoxes[index].Coverage(sx, sy) }
                }
                if clip <= 0.0F { continue }
                if paint.Pattern.Style != 0u && radii == Vector4.Zero {
                    Blend(ref row[x - left], RectangularBorderColor(local, quad.Size, in paint) * clip)
                    continue
                }
                let outer = quad.Coverage(local, quad.Size, radii)
                var coverage = outer
                var color = paint.Color
                if paint.Border || paint.OpaqueBorder {
                    let innerPoint = local - innerOrigin
                    let mask = quad.Coverage(innerPoint, innerSize, inner.Radii)
                    if paint.Border {
                        coverage = MathF.Max(outer - mask, 0.0F)
                        if paint.OuterClip {
                            coverage = if outer > 0.0F { coverage / outer }
                                else if inner.Empty || inner.Distance(local.X, local.Y) > outerBox.Distance(local.X, local.Y) {
                                    1.0F - mask
                                } else { 0.0F }
                        }
                        if coverage <= 0.0F { continue }
                        let right = quad.Size.X - local.X
                        let bottom = quad.Size.Y - local.Y
                        var distance = 1000000.0F
                        var thickness = 0.0F
                        if paint.Edges.X > 0.0F && local.Y < distance {
                            distance = local.Y
                            thickness = paint.Edges.X
                        }
                        if paint.Edges.Y > 0.0F && right < distance {
                            distance = right
                            thickness = paint.Edges.Y
                            color = paint.Right
                        }
                        if paint.Edges.Z > 0.0F && bottom < distance {
                            distance = bottom
                            thickness = paint.Edges.Z
                            color = paint.Bottom
                        }
                        if paint.Edges.W > 0.0F && local.X < distance {
                            thickness = paint.Edges.W
                            color = paint.Left
                        }
                        if thickness == 0.0F { continue }
                        if paint.Pattern.Style != 0u { coverage *= paint.Pattern.Coverage(local, thickness) }
                    } else {
                        let fill = MathF.Min(mask, outer)
                        let remaining = 1.0F - MathF.Max(outer - fill, 0.0F)
                        coverage = remaining > 0.00001F ? fill / remaining : 1.0F
                    }
                } else if paint.GradientCount > 0 && coverage > 0.0F {
                    color = GradientColor(in paint, local / quad.Size, sx, ditherY, ref stop)
                }
                if coverage > 0.0F { Blend(ref row[x - left], color * (coverage * clip)) }
            }
            block += 32
        }
    }

    private func AddTransformedClip(placement SoftwarePathPlacement, out visible bool) bool {
        visible = placement.Mask != nil
        guard let mask = placement.Mask else { return placement.Supported }
        EnsureClipBoxCapacity(clipCount + 1)
        clipBoxes[clipCount] = SoftwareBox{X: float32(placement.Left), Y: float32(placement.Top),
            Width: float32(mask.Width), Height: float32(mask.Height), ScaleX: 1.0F, ScaleY: 1.0F}
        clipCount++
        EnsurePathClipCapacity(pathClipCount + 1)
        pathClips[pathClipCount] = placement
        pathClipCount++
        return true
    }

    private func DrawTransformedShadow(pixels Span[uint32], value ShadowRecord, transform Matrix3x2,
        scroll Vector2) bool {
        let bounds = value.Bounds
        if bounds.IsEmpty { return true }
        let color = ColorComponents(value.Color, 1.0F)
        if color == Vector4.Zero { return true }
        let offset = Vector2(value.OffsetX, value.OffsetY)
        let radii = Vector4(value.RadiusTopLeft, value.RadiusTopRight, value.RadiusBottomRight, value.RadiusBottomLeft)
        let quad = SoftwareAffineQuad(ShadowQuad(value, out var expansion), transform)
        let sourceInset = value.Inset ? expansion + value.Spread : expansion - value.Spread
        if !quad.Valid { return true }
        var source = LocalBox(quad.Size.X - sourceInset * 2.0F, quad.Size.Y - sourceInset * 2.0F,
            value.Inset ? Vector4.Max(radii - Vector4(value.Spread), Vector4.Zero) : radii)
        if !value.Inset && source.Empty { return true }
        source.X = sourceInset
        source.Y = sourceInset
        if !source.Empty { source = SoftwareShadow.Normalize(source) }
        var baseBox = SoftwareShadow.Normalize(LocalBox(bounds.Width, bounds.Height, radii))
        baseBox.X = expansion - offset.X
        baseBox.Y = expansion - offset.Y
        let shadow = SoftwareShadow{Source: source, Base: baseBox, Color: color, Dither: scroll,
            Blur: value.Blur, Inset: value.Inset}
        PaintTransformedShadow(pixels, in quad, in shadow)
        return true
    }

    private func PaintTransformedShadow(pixels Span[uint32], in quad SoftwareAffineQuad, in shadow SoftwareShadow) {
        quad.Bounds(Vector2.Zero, quad.Size, out var minimum, out var maximum)
        let left = ClampedPixel(minimum.X, damage.X, damage.Right)
        let right = ClampedPixel(maximum.X, left, damage.Right)
        let top = ClampedPixel(minimum.Y, damage.Y, damage.Bottom)
        let bottom = ClampedPixel(maximum.Y, top, damage.Bottom)
        let dx = quad.Dx
        let dy = quad.Dy
        let dxLength = dx.Length()
        let dyLength = dy.Length()
        let edgeMin = MathF.Min(dxLength, dyLength)
        let edgeMax = dxLength + dyLength
        let sigma = shadow.Blur * 0.5F
        let blur = sigma > 0.0F
        let gaussianScale = blur ? shadow.GaussianScale : 0.0F
        let source = shadow.Source
        let baseBox = shadow.Base
        let halfWidth = source.Width * 0.5F
        let corners = source.Radii
        let sourceRadius = MathF.Max(MathF.Max(corners.X, corners.Y), MathF.Max(corners.Z, corners.W))
        let cornerThreshold = halfWidth - 3.0F * sigma - sourceRadius
        let baseRadii = baseBox.Radii
        let baseRadius = MathF.Max(MathF.Max(baseRadii.X, baseRadii.Y), MathF.Max(baseRadii.Z, baseRadii.W))
        let sourceOrigin = Vector2(source.X, source.Y)
        let sourceEnd = sourceOrigin + Vector2(source.Width, source.Height)
        let baseOrigin = Vector2(baseBox.X, baseBox.Y)
        let baseEnd = baseOrigin + Vector2(baseBox.Width, baseBox.Height)
        let casterMargin = Vector2(baseRadius + 1.5F * edgeMax)
        let sourceMargin = Vector2(sourceRadius + (blur ? 3.6F * sigma : 0.5F * edgeMax))
        let outset = Vector2(shadow.Inset || !blur ? 0.5F * edgeMax : 2.9F * sigma)
        let ditherScale = 1.0F / (255.0F * MathF.Max(shadow.Color.W, 0.004F))
        let samples = shadowSamples.AsSpan()
        for y in top ... bottom {
            let sy = float32(y) + 0.5F
            var start = left
            var end = right
            quad.Span(sy, Vector2.Zero, quad.Size, ref start, ref end)
            if shadow.Inset { quad.Span(sy, baseOrigin - outset, baseEnd + outset, ref start, ref end) }
            else { quad.Span(sy, sourceOrigin - outset, sourceEnd + outset, ref start, ref end) }
            if end <= start { continue }
            let row = pixels.Slice(RowOffset(y, start), end - start)
            var gapStart = start
            var gapEnd = end
            if shadow.Inset { quad.Span(sy, sourceOrigin + sourceMargin, sourceEnd - sourceMargin, ref gapStart, ref gapEnd) }
            else { quad.Span(sy, baseOrigin + casterMargin, baseEnd - casterMargin, ref gapStart, ref gapEnd) }
            CompositeInterior(start, end, y, out var clipStart, out var clipEnd)
            let phaseY = MathF.Floor(sy + shadow.Dither.Y)
            let deltaY = (int32(phaseY) & 1) == 0 ? dy : -dy
            let ditherY = phaseY * 0.00583715F
            var block = start & ~31
            while block < end {
                if block >= gapStart && block + 32 <= gapEnd {
                    block = gapEnd & ~31
                    continue
                }
                var point = quad.Point(float32(block) + 0.5F, sy)
                for x in block ... Math.Min(block + 32, end) {
                    let local = point
                    point += dx
                    if x < start || (x >= gapStart && x < gapEnd) { continue }
                    let sx = float32(x) + 0.5F
                    var clip = pathClipCount == 0 ? 1.0F : PathClipCoverage(x, y)
                    if x < clipStart || x >= clipEnd {
                        for index in 0 ... clipCount { clip *= clipBoxes[index].Coverage(sx, sy) }
                    }
                    if clip <= 0.0F { continue }
                    let phaseX = MathF.Floor(sx + shadow.Dither.X)
                    let deltaX = (int32(phaseX) & 1) == 0 ? dx : -dx
                    let baseCoverage = if !shadow.Inset && (local.X <= baseOrigin.X || local.X >= baseEnd.X
                        || local.Y <= baseOrigin.Y || local.Y >= baseEnd.Y) { 1.0F }
                    else {
                        let d = baseBox.Distance(local.X, local.Y)
                        let edge = TransformedShadowEdge(baseBox, local, d, deltaX, deltaY, edgeMin)
                        Math.Clamp(shadow.Inset ? 0.5F - d / edge : 1.5F + d / edge, 0.0F, 1.0F)
                    }
                    if baseCoverage <= 0.0F { continue }
                    var coverage = 0.0F
                    if !source.Empty {
                        let distance = source.Distance(local.X, local.Y)
                        if !blur {
                            let sourceEdge = TransformedShadowEdge(source, local, distance, deltaX, deltaY, edgeMin)
                            coverage = Math.Clamp(0.5F - distance / sourceEdge, 0.0F, 1.0F)
                        } else if distance <= -3.6F * sigma { coverage = 1.0F }
                        else if distance < 2.9F * sigma {
                            let centered = local.X - source.X - halfWidth
                            let localY = local.Y - source.Y
                            let vertical = SoftwareShadow.Gaussian(localY - source.Height, gaussianScale)
                                - SoftwareShadow.Gaussian(localY, gaussianScale)
                            let horizontal = SoftwareShadow.Gaussian(centered - halfWidth, gaussianScale)
                                - SoftwareShadow.Gaussian(centered + halfWidth, gaussianScale)
                            coverage = horizontal * vertical
                            if MathF.Abs(centered) >= cornerThreshold && corners != Vector4.Zero {
                                let count = shadow.Samples(local.Y, gaussianScale, samples)
                                coverage = SoftwareShadow.CornerCoverage(centered, horizontal, coverage,
                                    gaussianScale, samples.Slice(0, count))
                            }
                        }
                    }
                    if shadow.Inset { coverage = baseCoverage * (1.0F - coverage) }
                    let noise = Fraction(52.9829189F * Fraction(phaseX * 0.06711056F + ditherY))
                    coverage = Math.Clamp(coverage + (noise - 0.5F) * ditherScale, 0.0F, 1.0F)
                    if !shadow.Inset { coverage *= baseCoverage }
                    Blend(ref row[x - start], shadow.Color * (coverage * clip))
                }
                block += 32
            }
        }
    }

    shared {
        private func LocalBox(width float32, height float32, radii Vector4) SoftwareBox ->
            SoftwareBox{Width: width, Height: height, ScaleX: 1.0F, ScaleY: 1.0F, Radii: radii}

        private func TransformedShadowEdge(box SoftwareBox, point Vector2, distance float32,
            dx Vector2, dy Vector2, minimum float32) float32 ->
            MathF.Max(MathF.Abs(box.Distance(point.X + dx.X, point.Y + dx.Y) - distance)
                + MathF.Abs(box.Distance(point.X + dy.X, point.Y + dy.Y) - distance), minimum)

        private func ClampedPixel(value float32, minimum int32, maximum int32) int32 ->
            int32(Math.Clamp(MathF.Ceiling(value - 0.5F), float32(minimum), float32(maximum)))
    }
}
