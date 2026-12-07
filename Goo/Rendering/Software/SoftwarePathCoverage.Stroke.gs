package Goo

import System
import System.Numerics

private struct SoftwareStrokeCandidates {
    internal var C0 float32
    internal var C1 float32
    internal var C2 float32
    internal var C3 float32
    internal var C4 float32
    internal var C5 float32
    internal var C6 float32
    internal var Count int32
    internal var Normals uint32

    internal func At(index int32) float32 -> switch index {
        case 0: C0
        case 1: C1
        case 2: C2
        case 3: C3
        case 4: C4
        case 5: C5
        default: C6
    }

    internal func Add(value float32, normal bool) {
        if normal { Normals |= 1u << Count }
        switch Count {
            case 0 { C0 = value }
            case 1 { C1 = value }
            case 2 { C2 = value }
            case 3 { C3 = value }
            case 4 { C4 = value }
            case 5 { C5 = value }
            default { C6 = value }
        }
        Count++
    }
}

private struct SoftwareStrokePartitions {
    internal var P0 float32
    internal var P1 float32
    internal var P2 float32
    internal var P3 float32
    internal var Count int32

    internal func At(index int32) float32 -> switch index {
        case 0: P0
        case 1: P1
        case 2: P2
        default: P3
    }

    internal func Add(value float32) {
        switch Count {
            case 0 { P0 = value }
            case 1 { P1 = value }
            case 2 { P2 = value }
            default { P3 = value }
        }
        Count++
    }
}

private sealed partial class SoftwarePathCoverage {
    private let stroke SoftwarePathStroke
    private var metrics []float32 = Array.Empty[float32]()
    private var localMetrics int32
    private var metricScale float32
    private var trimStart float32
    private var trimEnd float32

    private func PrepareStrokeMetrics() {
        let m11 = float64(stroke.Matrix.M11)
        let m12 = float64(stroke.Matrix.M12)
        let m21 = float64(stroke.Matrix.M21)
        let m22 = float64(stroke.Matrix.M22)
        let xx = m11 * m11 + m12 * m12
        let yy = m21 * m21 + m22 * m22
        if xx == yy && m11 * m21 + m12 * m22 == 0.0 {
            let offset = int32(words[7])
            localMetrics = offset + 1
            metricScale = float32(Math.Sqrt(xx)) * FloatWord(offset)
        } else {
            metrics = [curveCount * 2 + 1]float32
            var prefix = 0.0F
            for index in 0 ... curveCount {
                let curve = CurveAt(index)
                metrics[index * 2] = prefix
                if (words[curves + index * 8 + 6] & 8u) == 0u {
                    let control = curve.Control - curve.Start
                    let finish = curve.Finish - curve.Start
                    let length = float32(PathCurves.QuadraticArcLength(0.0, 0.0,
                        m11 * float64(control.X) + m21 * float64(control.Y),
                        m12 * float64(control.X) + m22 * float64(control.Y),
                        m11 * float64(finish.X) + m21 * float64(finish.Y),
                        m12 * float64(finish.X) + m22 * float64(finish.Y)))
                    metrics[index * 2 + 1] = length
                    prefix += length
                }
            }
            metrics[curveCount * 2] = prefix
        }
        let total = Metric(curveCount * 2)
        trimStart = stroke.Style.Start * total
        trimEnd = stroke.Style.End * total
    }

    private func Metric(index int32) float32 -> localMetrics != 0 ? FloatWord(localMetrics + index) * metricScale : metrics[index]

    internal func Stroke(point Vector2, dx Vector2, dy Vector2, window Vector2) float32 {
        let top = point.Y - window.Y
        let bottom = point.Y + window.Y
        let firstBand = BandAt(top, false, 0.0F)
        let lastBand = BandAt(bottom, false, 0.0F)
        var coverage = 0u
        for bandIndex in 0 ... ((lastBand - firstBand) / 8 + 1) {
            let band = firstBand + bandIndex * 8
            if FloatWord(band + 1) < top || FloatWord(band) > bottom { continue }
            let start = horizontalIndices + int32(words[band + 3])
            for offset in start ... (start + int32(words[band + 4])) {
                let index = int32(words[offset])
                let curve = CurveAt(index)
                if bandIndex > 0 && StrokeMinimumY(curve) <= FloatWord(band - 7) { continue }
                let minimum = MathF.Min(MathF.Min(curve.Start.X, curve.Control.X), curve.Finish.X)
                let maximum = MathF.Max(MathF.Max(curve.Start.X, curve.Control.X), curve.Finish.X)
                if point.X < minimum - window.X || point.X > maximum + window.X { continue }
                for sample in 0 ... 8 {
                    let bit = 1u << sample
                    if (coverage & bit) != 0u { continue }
                    let x = (float32(sample & 3) + 0.5F) * 0.25F - 0.5F
                    let y = (float32(sample >> 2) + 0.5F) * 0.5F - 0.5F
                    if StrokeCurveHit(index, curve, point + dx * x + dy * y) { coverage |= bit }
                }
                if coverage == 255u { return 1.0F }
            }
        }
        return float32(BitOperations.PopCount(coverage)) * 0.125F
    }

    private func StrokeCurveHit(index int32, curve SoftwarePathCurve, point Vector2) bool {
        let curveWords = curves + index * 8
        let flags = words[curveWords + 6]
        if (flags & 8u) != 0u { return false }
        let first = Math.Min(int32(words[curveWords + 7]), curveCount - 1)
        let last = Math.Min(int32(flags >> 4), curveCount - 1)
        var prefix = 0.0F
        var total = 0.0F
        var contourStart = 0.0F
        var contourEnd = 0.0F
        if stroke.Measured {
            prefix = Metric(index * 2)
            total = Metric(index * 2 + 1)
            contourStart = Metric(first * 2)
            contourEnd = Metric(last * 2) + Metric(last * 2 + 1)
        }
        let dashStart = MathF.Max(contourStart, trimStart)
        let lowDistance = MathF.Max(trimStart - prefix, 0.0F)
        let highDistance = MathF.Min(trimEnd - prefix, total)
        if highDistance < lowDistance || (highDistance == lowDistance && total > 0.0F) { return false }
        var closed = (flags & 4u) != 0u && trimStart <= contourStart && trimEnd >= contourEnd
        if closed && curve.Start == curve.Control && curve.Start == curve.Finish {
            let local = int32(words[7]) + 1
            closed = FloatWord(local + first * 2) != FloatWord(local + (last + 1) * 2)
        }
        let a = Vector2.TransformNormal(curve.Start - point, stroke.Matrix)
        let b = Vector2.TransformNormal(curve.Control - point, stroke.Matrix)
        let c = Vector2.TransformNormal(curve.Finish - point, stroke.Matrix)
        let low = stroke.Measured ? StrokeParameter(a, b, c, lowDistance, total) : 0.0F
        let high = stroke.Measured ? StrokeParameter(a, b, c, highDistance, total) : 1.0F
        let candidates = StrokeParameters(a, b, c, low, high)
        for slot in 0 ... candidates.Count {
            let t = candidates.At(slot)
            let p = StrokePoint(a, b, c, t)
            let body = (candidates.Normals & (1u << slot)) != 0u && p.LengthSquared() <= stroke.HalfWidth * stroke.HalfWidth
            if !stroke.Measured {
                if body { return true }
                continue
            }
            let distance = StrokeLength(a, b, c, t)
            let on = stroke.Dash(prefix + distance - dashStart, false, out var previous, out var next,
                out var previousDot, out var nextDot)
            if on && body { return true }
            if (!on && stroke.Style.Cap != StrokeCap.Butt) || stroke.Style.Cap == StrokeCap.Square {
                let end = distance - previous
                let start = distance + next
                if (end > 0.0F || index == first) && StrokeDashCap(a, b, c, end, total, on, previousDot,
                    lowDistance, highDistance) { return true }
                if (start < total || index == last) && StrokeDashCap(a, b, c, start, total, !on, nextDot,
                    lowDistance, highDistance) { return true }
            }
        }
        let lowAlong = prefix + lowDistance - dashStart
        let highAlong = prefix + highDistance - dashStart
        let lowAfter = stroke.DashOn(lowAlong, false)
        let highBefore = stroke.DashOn(highAlong, true)
        let startCap = lowDistance > 0.0F || (index == first && !closed)
            || (stroke.Measured && trimStart == prefix && !(closed && index == first))
            || (lowAfter && !stroke.DashOn(lowAlong, true))
        let endCap = highDistance < total || (index == last && !closed)
            || (stroke.Measured && trimEnd == prefix + total && !(closed && index == last))
            || (highBefore && !stroke.DashOn(highAlong, false))
        if startCap && lowAfter && stroke.Cap(StrokePoint(a, b, c, low), -StrokeTangent(a, b, c, low)) { return true }
        if endCap && highBefore && stroke.Cap(StrokePoint(a, b, c, high), StrokeTangent(a, b, c, high)) { return true }
        let closing = index == last
        if high != 1.0F || (closing && !closed) || (stroke.Measured && !closing && trimEnd <= prefix + total)
            || !highBefore || !stroke.DashOn(closing ? 0.0F : highAlong, false) { return false }
        let nextCurve = CurveAt(closing ? first : index + 1)
        return stroke.Join(c, StrokeTangent(a, b, c, 1.0F), StrokeTangent(
            Vector2.TransformNormal(nextCurve.Start - point, stroke.Matrix),
            Vector2.TransformNormal(nextCurve.Control - point, stroke.Matrix),
            Vector2.TransformNormal(nextCurve.Finish - point, stroke.Matrix), 0.0F))
    }

    private func StrokeDashCap(a Vector2, b Vector2, c Vector2, distance float32, total float32, start bool,
        dot bool, low float32, high float32) bool {
        if distance < low || distance > high { return false }
        let t = StrokeParameter(a, b, c, distance, total)
        let point = StrokePoint(a, b, c, t)
        let tangent = StrokeTangent(a, b, c, t) * (start ? -1.0F : 1.0F)
        return stroke.Cap(point, tangent) || (dot && stroke.Cap(point, -tangent))
    }

    shared {
        private func StrokeMinimumY(curve SoftwarePathCurve) float32 {
            let minimum = MathF.Min(curve.Start.Y, curve.Finish.Y)
            let denominator = curve.Start.Y - 2.0F * curve.Control.Y + curve.Finish.Y
            if MathF.Abs(denominator) <= 1e-20F { return minimum }
            let t = (curve.Start.Y - curve.Control.Y) / denominator
            return t > 0.0F && t < 1.0F ? MathF.Min(minimum, StrokePoint(curve.Start, curve.Control, curve.Finish, t).Y) : minimum
        }

        private func StrokePoint(a Vector2, b Vector2, c Vector2, t float32) Vector2 {
            let first = a + (b - a) * t
            let second = b + (c - b) * t
            return first + (second - first) * t
        }

        private func StrokeTangent(a Vector2, b Vector2, c Vector2, t float32) Vector2 {
            let first = b - a
            var tangent = first + (c - b - first) * t
            if tangent.LengthSquared() < 1e-20F { tangent = c - a }
            return tangent.LengthSquared() < 1e-20F ? Vector2.UnitX : tangent / MathF.Max(tangent.Length(), 1e-20F)
        }

        private func LengthPrimitive(a float32, b float32, c float32, t float32) float32 {
            let x = a * t + b
            let q = MathF.Sqrt(MathF.Max(a * t * t + 2.0F * b * t + c, 0.0F))
            let determinant = MathF.Max(a * c - b * b, 0.0F)
            var value = x * q / (2.0F * a)
            if determinant > 1e-10F {
                let ratio = x / MathF.Sqrt(determinant)
                let inverse = float32(MathF.Sign(ratio)) * MathF.Log(MathF.Abs(ratio) + MathF.Sqrt(ratio * ratio + 1.0F))
                value += determinant * inverse / (2.0F * a * MathF.Sqrt(a))
            }
            return value
        }

        private func StrokeLength(p0 Vector2, p1 Vector2, p2 Vector2, t float32) float32 {
            var linear = 2.0F * (p1 - p0)
            var quadratic = 2.0F * (p0 - 2.0F * p1 + p2)
            let scale = MathF.Max(MaxAbs(linear), MaxAbs(quadratic))
            if scale < 1e-20F { return 0.0F }
            linear /= scale
            quadratic /= scale
            let a = quadratic.LengthSquared()
            let b = Vector2.Dot(quadratic, linear)
            let c = linear.LengthSquared()
            if a < 1e-10F { return MathF.Sqrt(c) * scale * t }
            return MathF.Max(LengthPrimitive(a, b, c, t) - LengthPrimitive(a, b, c, 0.0F), 0.0F) * scale
        }

        private func StrokeParameter(a Vector2, b Vector2, c Vector2, distance float32, total float32) float32 {
            if distance <= 0.0F { return 0.0F }
            if distance >= total { return 1.0F }
            if (a - 2.0F * b + c).LengthSquared() < 1e-10F * MathF.Max((c - a).LengthSquared(), 1e-20F) {
                return distance / total
            }
            var low = 0.0F
            var high = 1.0F
            for index in 0 ... 24 {
                let middle = (low + high) * 0.5F
                if StrokeLength(a, b, c, middle) < distance { low = middle } else { high = middle }
            }
            return (low + high) * 0.5F
        }

        private func MaxAbs(value Vector2) float32 -> MathF.Max(MathF.Abs(value.X), MathF.Abs(value.Y))

        private func Polynomial(v Vector4, t float32) float32 -> ((v.X * t + v.Y) * t + v.Z) * t + v.W

        private func StrokeParameters(p0 Vector2, p1 Vector2, p2 Vector2, low float32, high float32) SoftwareStrokeCandidates {
            let scale = MathF.Max(MathF.Max(MaxAbs(p0), MathF.Max(MaxAbs(p1), MaxAbs(p2))), 1e-20F)
            let a = p0 / scale
            let b = p1 / scale
            let c = p2 / scale
            let linear = 2.0F * (b - a)
            let quadratic = a - 2.0F * b + c
            var v = Vector4(2.0F * quadratic.LengthSquared(), 3.0F * Vector2.Dot(linear, quadratic),
                linear.LengthSquared() + 2.0F * Vector2.Dot(a, quadratic), Vector2.Dot(a, linear))
            v /= MathF.Max(MathF.Max(MaxAbs(Vector2(v.X, v.Y)), MaxAbs(Vector2(v.Z, v.W))), 1e-30F)
            var candidates = SoftwareStrokeCandidates{}
            candidates.Add(low, false)
            candidates.Add(high, false)
            if MathF.Abs(v.X) < 1e-7F {
                if MathF.Abs(v.Y) < 1e-7F {
                    if MathF.Abs(v.Z) > 1e-20F {
                        AddStrokeNormal(-v.W / v.Z, low, high, ref candidates)
                    }
                } else {
                    let discriminant = v.Z * v.Z - 4.0F * v.Y * v.W
                    if discriminant >= 0.0F {
                        let root = MathF.Sqrt(discriminant)
                        let q = -0.5F * (v.Z + (v.Z < 0.0F ? -root : root))
                        let first = q / v.Y
                        let second = q == 0.0F ? 0.0F : v.W / q
                        AddStrokeNormal(first, low, high, ref candidates)
                        AddStrokeNormal(second, low, high, ref candidates)
                    }
                }
                return candidates
            }
            var partitions = SoftwareStrokePartitions{}
            partitions.Add(low)
            let discriminant = v.Y * v.Y - 3.0F * v.X * v.Z
            if discriminant >= 0.0F {
                let root = MathF.Sqrt(discriminant)
                let q = -v.Y - (v.Y < 0.0F ? -root : root)
                let far = q / (3.0F * v.X)
                let near = q == 0.0F ? 0.0F : v.Z / q
                let first = MathF.Min(far, near)
                let second = MathF.Max(far, near)
                if first > low && first < high {
                    partitions.Add(first)
                    candidates.Add(first, false)
                }
                if second > low && second < high {
                    partitions.Add(second)
                    candidates.Add(second, false)
                }
            }
            partitions.Add(high)
            for index in 1 ... partitions.Count {
                var left = partitions.At(index - 1)
                var right = partitions.At(index)
                var leftValue = Polynomial(v, left)
                if leftValue * Polynomial(v, right) > 0.0F { continue }
                for step in 0 ... 24 {
                    let middle = (left + right) * 0.5F
                    let value = Polynomial(v, middle)
                    if leftValue * value <= 0.0F { right = middle }
                    else {
                        left = middle
                        leftValue = value
                    }
                }
                candidates.Add((left + right) * 0.5F, true)
            }
            return candidates
        }

        private func AddStrokeNormal(root float32, low float32, high float32, ref candidates SoftwareStrokeCandidates) {
            if root >= low && root <= high { candidates.Add(root, true) }
        }
    }
}

private struct SoftwarePathStroke {
    internal let Style PathStrokeStyle
    internal let Matrix Matrix3x2
    internal let HalfWidth float32
    internal let Measured bool
    private let dashes []float32
    private let dashOffset float32
    private let dashTotal float32

    internal init(style PathStrokeStyle, matrix Matrix3x2, dpi Vector2) {
        Style = style
        Matrix = Matrix3x2(matrix.M11 / dpi.X, matrix.M12 / dpi.Y, matrix.M21 / dpi.X, matrix.M22 / dpi.Y, 0.0F, 0.0F)
        HalfWidth = style.Width * 0.5F
        let count = style.Dashes?.Intervals.Count ?? 0
        Measured = style.Width > 0.0F && (count > 0 || style.Start != 0.0F || style.End != 1.0F)
        dashes = count > 0 ? [count]float32 : Array.Empty[float32]()
        dashOffset = float32(style.Dashes?.Offset ?? 0.0)
        var total = 0.0F
        for index in 0 ... count {
            let interval = float32(style.Dashes!!.Intervals[index])
            dashes[index] = interval
            total += interval
        }
        dashTotal = total
    }

    internal func Dash(distance float32, before bool, out previous float32, out next float32,
        out previousDot bool, out nextDot bool) bool {
        previous = 0.0F
        next = 0.0F
        previousDot = false
        nextDot = false
        if dashTotal <= 0.0F { return true }
        var phase = distance + dashOffset
        phase -= MathF.Floor(phase / dashTotal) * dashTotal
        if before && phase == 0.0F { phase = dashTotal }
        var cursor = 0.0F
        for index in 0 ... dashes.Length {
            let end = cursor + dashes[index]
            if before ? phase > cursor && phase <= end : phase >= cursor && phase < end {
                previous = phase - cursor
                next = end - phase
                if (index & 1) == 0 { return true }
                previousDot = dashes[(index + dashes.Length - 1) % dashes.Length] == 0.0F
                nextDot = dashes[(index + 1) % dashes.Length] == 0.0F
                return false
            }
            cursor = end
        }
        return false
    }

    internal func DashOn(distance float32, before bool) bool ->
        Dash(distance, before, out var previous, out var next, out var previousDot, out var nextDot)

    internal func Cap(center Vector2, outward Vector2) bool {
        let along = Vector2.Dot(-center, outward)
        if along < 0.0F { return false }
        if Style.Cap == StrokeCap.Round { return center.LengthSquared() <= HalfWidth * HalfWidth }
        return Style.Cap == StrokeCap.Square && along <= HalfWidth && MathF.Abs(Cross(outward, center)) <= HalfWidth
    }

    internal func Join(center Vector2, before Vector2, after Vector2) bool {
        let turn = Cross(before, after)
        if MathF.Abs(turn) < 1e-7F {
            return Vector2.Dot(before, after) < 0.0F && Style.Join == StrokeJoin.Round
                && Vector2.Dot(-center, before) >= 0.0F && center.LengthSquared() <= HalfWidth * HalfWidth
        }
        let sign = float32(MathF.Sign(turn))
        let n0 = Vector2(before.Y, -before.X) * sign
        let n1 = Vector2(after.Y, -after.X) * sign
        if Style.Join == StrokeJoin.Round {
            return center.LengthSquared() <= HalfWidth * HalfWidth
                && Cross(n0, -center) * turn >= 0.0F && Cross(-center, n1) * turn >= 0.0F
        }
        let p0 = center + n0 * HalfWidth
        let p1 = center + n1 * HalfWidth
        let denominator = 1.0F + Vector2.Dot(n0, n1)
        if Style.Join == StrokeJoin.Miter && denominator > 1e-10F {
            let miter = (n0 + n1) * HalfWidth / denominator
            if miter.Length() <= HalfWidth * Style.MiterLimit {
                return Triangle(center, p0, center + miter) || Triangle(center, center + miter, p1)
            }
        }
        return Triangle(center, p0, p1)
    }

    shared {
        private func Cross(a Vector2, b Vector2) float32 -> a.X * b.Y - a.Y * b.X

        private func Triangle(a Vector2, b Vector2, c Vector2) bool {
            if MathF.Abs(Cross(b - a, c - a)) < 1e-20F { return false }
            let ab = Cross(b - a, -a)
            let bc = Cross(c - b, -b)
            let ca = Cross(a - c, -c)
            return (ab >= 0.0F && bc >= 0.0F && ca >= 0.0F) || (ab <= 0.0F && bc <= 0.0F && ca <= 0.0F)
        }
    }
}
