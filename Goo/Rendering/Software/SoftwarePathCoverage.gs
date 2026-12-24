package Goo

import System
import System.Numerics

private data struct SoftwarePathCurve(Start Vector2, Control Vector2, Finish Vector2) { }

private data struct SoftwarePathRoots(First float32, Second float32, Code uint32) { }

private struct SoftwarePathRay {
    internal var Value float32
    internal var Weight float32
    internal var Count int32
    internal var Parity int32
}

private sealed partial class SoftwarePathCoverage {
    private let words []uint32
    private let horizontalCount int32
    private let verticalCount int32
    private let verticalBands int32
    private let horizontalIndices int32
    private let verticalIndices int32
    private let curves int32
    private let curveCount int32
    private let origin Vector2
    private let extent Vector2
    private var pixels Vector2
    private let evenOdd bool
    private let forwardDistances []float32
    private let reverseDistances []float32
    internal let Valid bool

    internal init(encoding PathBandEncoding, fillRule uint32, matrix Matrix3x2, stroke PathStrokeStyle, dpi Vector2) {
        words = encoding.Words
        horizontalCount = encoding.HorizontalBandCount
        verticalCount = encoding.VerticalBandCount
        verticalBands = 12 + horizontalCount * 8
        horizontalIndices = verticalBands + verticalCount * 8
        verticalIndices = horizontalIndices + encoding.HorizontalCurveIndexCount
        curves = verticalIndices + encoding.VerticalCurveIndexCount
        curveCount = int32(encoding.Header.CurveCount)
        let minimum = Vector2(encoding.MinimumX, encoding.MinimumY)
        origin = stroke.Width > 0.0F ? Vector2.Zero : minimum
        extent = Vector2(encoding.MaximumX, encoding.MaximumY) - minimum
        let scale = Vector2(Vector2(matrix.M11, matrix.M12).Length(), Vector2(matrix.M21, matrix.M22).Length())
        pixels = Vector2.Max(scale, Vector2(1.0F / 65536.0F))
        evenOdd = fillRule == 1u
        Valid = horizontalCount > 0 && verticalCount > 0 && curveCount > 0
            && (encoding.FillRuleMask & (evenOdd ? 2u : 1u)) != 0u
        forwardDistances = evenOdd ? [curveCount * 2]float32 : Array.Empty[float32]()
        reverseDistances = evenOdd ? [curveCount * 2]float32 : Array.Empty[float32]()
        this.stroke = SoftwarePathStroke(stroke, matrix, dpi)
        if Valid && this.stroke.Measured { PrepareStrokeMetrics() }
    }

    internal func Fill(point Vector2) float32 {
        let margin = Vector2.One / pixels
        if point.X < -margin.X || point.Y < -margin.Y || point.X > extent.X + margin.X
            || point.Y > extent.Y + margin.Y { return 0.0F }
        let horizontalBand = BandAt(point.Y, false, 0.0F)
        let verticalBand = BandAt(point.X, true, 0.0F)
        if OutsideBand(point.X, margin.X, horizontalBand, false)
            && OutsideBand(point.Y, margin.Y, verticalBand, true) { return 0.0F }
        let h = AxisCoverage(point, horizontalBand, false)
        let v = AxisCoverage(point, verticalBand, true)
        let weighted = MathF.Abs(h.X * h.Y + v.X * v.Y) / MathF.Max(h.Y + v.Y, 1.0F / 65536.0F)
        return Saturate(MathF.Max(weighted, MathF.Min(MathF.Abs(h.X), MathF.Abs(v.X))))
    }

    private func FloatWord(index int32) float32 -> BitConverter.UInt32BitsToSingle(words[index])

    private func CurveAt(index int32) SoftwarePathCurve {
        let offset = curves + index * 8
        return SoftwarePathCurve(Vector2(FloatWord(offset), FloatWord(offset + 1)) - origin,
            Vector2(FloatWord(offset + 2), FloatWord(offset + 3)) - origin,
            Vector2(FloatWord(offset + 4), FloatWord(offset + 5)) - origin)
    }

    private func BandAt(coordinate float32, vertical bool, offset float32) int32 {
        let start = vertical ? verticalBands : 12
        let count = vertical ? verticalCount : horizontalCount
        let zero = Axis(origin, vertical)
        var low = 0
        var high = count
        while low < high {
            let middle = low + (high - low) / 2
            if (FloatWord(start + middle * 8 + 1) - zero) - coordinate >= offset { high = middle }
            else { low = middle + 1 }
        }
        return start + Math.Min(low, count - 1) * 8
    }

    private func OutsideBand(coordinate float32, margin float32, band int32, vertical bool) bool {
        if words[band + 4] == 0u { return true }
        let indices = vertical ? verticalIndices : horizontalIndices
        let first = CurveAt(int32(words[indices + int32(words[band + 3])]))
        let last = CurveAt(int32(words[indices + int32(words[band + 5])]))
        let near = MathF.Min(MathF.Min(Ray(first.Start, vertical), Ray(first.Control, vertical)), Ray(first.Finish, vertical))
        let far = MathF.Max(MathF.Max(Ray(last.Start, vertical), Ray(last.Control, vertical)), Ray(last.Finish, vertical))
        return coordinate < near - margin || coordinate > far + margin
    }

    private func AxisCoverage(point Vector2, band int32, vertical bool) Vector2 {
        let coordinate = Axis(point, vertical)
        let tolerance = MathF.Min(MathF.Max(1e-7F, MathF.Max(MathF.Abs(coordinate), Axis(extent, vertical)) * 1e-6F),
            1.0F / (2048.0F * Axis(pixels, vertical)))
        let center = AxisCoverageAt(point, band, vertical, 0.0F, tolerance, out var endpoint)
        if !endpoint { return center }
        let margin = tolerance * 2.0F
        let low = AxisCoverageAt(point, BandAt(coordinate, vertical, -margin), vertical, -margin, tolerance, out endpoint)
        let high = AxisCoverageAt(point, BandAt(coordinate, vertical, margin), vertical, margin, tolerance, out endpoint)
        return Vector2(low.X * 0.5F + high.X * 0.5F, MathF.Max(low.Y, high.Y))
    }

    private func AxisCoverageAt(point Vector2, band int32, vertical bool, offset float32, tolerance float32,
        out endpoint bool) Vector2 {
        endpoint = false
        let forward = Ray(point, vertical) < FloatWord(band + 2) - Ray(origin, vertical)
        let side = evenOdd || forward ? band + 3 : band + 5
        let indices = vertical ? verticalIndices : horizontalIndices
        let start = indices + int32(words[side])
        let count = int32(words[side + 1])
        let rayPixels = Ray(pixels, vertical)
        var positive = SoftwarePathRay{}
        var negative = SoftwarePathRay{}
        for index in start ... (start + count) {
            let curve = CurveAt(int32(words[index]))
            let a = Axis(curve.Control, vertical) - Axis(curve.Start, vertical)
            let b = Axis(curve.Finish, vertical) - Axis(curve.Control, vertical)
            let directionTolerance = MathF.Max(1e-7F, MathF.Max(MathF.Abs(a), MathF.Abs(b)) * 1e-6F)
            let firstNear = NearEndpoint(curve.Start - point, vertical, rayPixels, tolerance)
            let lastNear = NearEndpoint(curve.Finish - point, vertical, rayPixels, tolerance)
            let firstTangent = MathF.Abs(a * 2.0F) <= directionTolerance
            let lastTangent = MathF.Abs(b * 2.0F) <= directionTolerance
            let tangent = (firstNear && firstTangent) || (lastNear && lastTangent)
            endpoint = endpoint || (offset == 0.0F && ((firstNear && !firstTangent) || (lastNear && !lastTangent)))
            let roots = SolveRoots(curve, point, vertical, offset)
            for slot in 0 ... 2 {
                if (roots.Code & (1u << (8 * slot))) == 0u { continue }
                let root = slot == 0 ? roots.First : roots.Second
                if !Single.IsFinite(root) { continue }
                let t = Saturate(root)
                let direction = EndpointDirection(a, b, t, directionTolerance)
                if MathF.Abs(direction) <= directionTolerance { continue }
                let distance = RootDistance(curve, point, vertical, t, rayPixels)
                if !Single.IsFinite(distance) { continue }
                let weight = tangent ? 0.0F : Saturate(1.0F - MathF.Abs(distance) * 2.0F)
                if evenOdd {
                    AddParityRoot(distance, weight, forwardDistances, ref positive)
                    AddParityRoot(-distance, weight, reverseDistances, ref negative)
                } else {
                    let sign = (vertical ? direction < 0.0F : direction > 0.0F) ? 1.0F : -1.0F
                    AddSignedRoot(distance, weight, sign, ref positive)
                    AddSignedRoot(-distance, weight, sign, ref negative)
                }
            }
        }
        if evenOdd {
            FinishParityRay(forwardDistances, ref positive)
            if negative.Count > 32 {
                let parity = negative.Parity
                negative = SoftwarePathRay{Parity: parity}
                ReverseOverflow(point, vertical, band, offset, tolerance, rayPixels, ref negative)
            }
            FinishParityRay(reverseDistances, ref negative)
        }
        if positive.Weight > negative.Weight
            || (positive.Weight == negative.Weight && MathF.Abs(positive.Value) > MathF.Abs(negative.Value))
            || (positive.Weight == negative.Weight && MathF.Abs(positive.Value) == MathF.Abs(negative.Value) && forward) {
            return Vector2(positive.Value, positive.Weight)
        }
        return Vector2(-negative.Value, negative.Weight)
    }

    private func ReverseOverflow(point Vector2, vertical bool, band int32, offset float32, tolerance float32,
        rayPixels float32, ref ray SoftwarePathRay) {
        let indices = vertical ? verticalIndices : horizontalIndices
        let start = indices + int32(words[band + 5])
        for index in start ... (start + int32(words[band + 6])) {
            let curve = CurveAt(int32(words[index]))
            let a = Axis(curve.Control, vertical) - Axis(curve.Start, vertical)
            let b = Axis(curve.Finish, vertical) - Axis(curve.Control, vertical)
            let dirTolerance = MathF.Max(1e-7F, MathF.Max(MathF.Abs(a), MathF.Abs(b)) * 1e-6F)
            let tangent = (MathF.Abs(a * 2.0F) <= dirTolerance && NearEndpoint(curve.Start - point, vertical, rayPixels, tolerance))
                || (MathF.Abs(b * 2.0F) <= dirTolerance && NearEndpoint(curve.Finish - point, vertical, rayPixels, tolerance))
            let roots = SolveRoots(curve, point, vertical, offset)
            for slot in 0 ... 2 {
                if (roots.Code & (1u << (8 * slot))) == 0u { continue }
                let root = slot == 0 ? roots.First : roots.Second
                if !Single.IsFinite(root) { continue }
                let t = Saturate(root)
                let direction = EndpointDirection(a, b, t, dirTolerance)
                if MathF.Abs(direction) <= dirTolerance { continue }
                let distance = -RootDistance(curve, point, vertical, t, rayPixels)
                if distance >= -0.5F && distance < 0.5F {
                    reverseDistances[ray.Count] = distance
                    ray.Count++
                    if !tangent { ray.Weight = MathF.Max(ray.Weight, Saturate(1.0F - MathF.Abs(distance) * 2.0F)) }
                }
            }
        }
    }

    shared {
        private func Axis(point Vector2, vertical bool) float32 -> vertical ? point.X : point.Y
        private func Ray(point Vector2, vertical bool) float32 -> vertical ? point.Y : point.X
        private func Saturate(value float32) float32 -> Math.Clamp(value, 0.0F, 1.0F)

        // A curve that touches the ray at either end still crosses it. Take its direction just inside that end.
        private func EndpointDirection(a float32, b float32, t float32, tolerance float32) float32 {
            let direction = 2.0F * ((1.0F - t) * a + t * b)
            if MathF.Abs(direction) > tolerance || (t > 0.0F && t < 1.0F) { return direction }
            let inside = MathF.Abs(t - 0.0001F)
            return 2.0F * ((1.0F - inside) * a + inside * b)
        }

        private func NearEndpoint(delta Vector2, vertical bool, pixels float32, tolerance float32) bool ->
            MathF.Abs(Axis(delta, vertical)) <= tolerance && MathF.Abs(Ray(delta, vertical)) * pixels <= 0.5F

        private func RootDistance(curve SoftwarePathCurve, point Vector2, vertical bool, t float32, pixels float32) float32 {
            let u = 1.0F - t
            return (u * u * Ray(curve.Start - point, vertical) + 2.0F * u * t * Ray(curve.Control - point, vertical)
                + t * t * Ray(curve.Finish - point, vertical)) * pixels
        }

        private func AddSignedRoot(distance float32, weight float32, sign float32, ref ray SoftwarePathRay) {
            if distance < -0.5F { return }
            ray.Value += sign * Saturate(distance + 0.5F)
            ray.Weight = MathF.Max(ray.Weight, weight)
        }

        private func AddParityRoot(distance float32, weight float32, values []float32, ref ray SoftwarePathRay) {
            if distance < -0.5F { return }
            ray.Weight = MathF.Max(ray.Weight, weight)
            ray.Parity ^= 1
            if distance < 0.5F {
                values[ray.Count] = distance
                ray.Count++
            }
        }

        private func FinishParityRay(values []float32, ref ray SoftwarePathRay) {
            if ray.Count > 1 { Array.Sort(values, 0, ray.Count) }
            for index in 0 ... ray.Count {
                let amount = Saturate(values[index] + 0.5F)
                ray.Value += (index & 1) == 0 ? amount : -amount
            }
            if (ray.Parity ^ (ray.Count & 1)) != 0 { ray.Value += (ray.Count & 1) == 0 ? 1.0F : -1.0F }
        }

        private func SolveRoots(curve SoftwarePathCurve, point Vector2, vertical bool, offset float32) SoftwarePathRoots {
            let first = Axis(curve.Start - point, vertical) - offset
            let second = Axis(curve.Control - point, vertical) - offset
            let third = Axis(curve.Finish - point, vertical) - offset
            let signs = (BitConverter.SingleToUInt32Bits(first) >> 31) | ((BitConverter.SingleToUInt32Bits(second) >> 30) & 2u)
                | ((BitConverter.SingleToUInt32Bits(third) >> 29) & 4u)
            let code = (0x2e74u >> int32(signs)) & 0x0101u
            if code == 0u { return SoftwarePathRoots{} }
            let a = first - 2.0F * second + third
            let b = first - second
            let tolerance = MathF.Max(1e-7F, MathF.Max(MathF.Max(MathF.Abs(first), MathF.Abs(2.0F * b)), MathF.Abs(a)) * 1e-6F)
            if MathF.Abs(a) > tolerance {
                let discriminant = b * b - a * first
                if discriminant < 0.0F { return SoftwarePathRoots{} }
                let root = MathF.Sqrt(discriminant)
                let q = b + (b < 0.0F ? -root : root)
                let near = q == 0.0F ? 0.0F : first / q
                let far = q / a
                return b < 0.0F ? SoftwarePathRoots(far, near, code) : SoftwarePathRoots(near, far, code)
            }
            if MathF.Abs(b) <= tolerance { return SoftwarePathRoots{} }
            let root = 0.5F * first / b
            return SoftwarePathRoots(root, root, code)
        }
    }
}
