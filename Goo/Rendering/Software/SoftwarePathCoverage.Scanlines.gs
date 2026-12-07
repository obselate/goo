package Goo

import System
import System.Collections.Generic
import System.Numerics
import System.Runtime.CompilerServices

private data struct SoftwarePathScanline(Start int32, End int32) { }

private sealed partial class SoftwarePathCoverage {
    private const ScanlineLimit int32 = 4096
    private var rows Dictionary[float32, SoftwarePathScanline]?
    private var columns Dictionary[float32, SoftwarePathScanline]?
    private var crossings []Vector2 = Array.Empty[Vector2]()
    private var crossingCount int32

    @MethodImpl(MethodImplOptions.AggressiveOptimization)
    internal func FillScanlines(values []uint8, width int32, height int32, initial Vector2, step Vector2,
        scale Vector2, scratch Span[Vector2]) {
        if rows == nil {
            rows = Dictionary[float32, SoftwarePathScanline]()
            columns = Dictionary[float32, SoftwarePathScanline]()
        }
        if pixels != scale || rows!!.Count + columns!!.Count >= ScanlineLimit {
            pixels = scale
            rows!!.Clear()
            columns!!.Clear()
            crossingCount = 0
        }
        let horizontal = scratch.Slice(0, width * height)
        let vertical = scratch.Slice(horizontal.Length, height)
        for y in 0 ... height {
            let point = (initial + Vector2(0.0F, float32(y))) * step
            FillStrip(point, step.X, false, horizontal.Slice(y * width, width))
        }
        for x in 0 ... width {
            let point = (initial + Vector2(float32(x), 0.0F)) * step
            FillStrip(point, step.Y, true, vertical)
            for y in 0 ... height {
                let index = y * width + x
                let h = horizontal[index]
                let v = vertical[y]
                let weighted = MathF.Abs(h.X * h.Y + v.X * v.Y) / MathF.Max(h.Y + v.Y, 1.0F / 65536.0F)
                let alpha = Saturate(MathF.Max(weighted, MathF.Min(MathF.Abs(h.X), MathF.Abs(v.X))))
                values[index] = uint8(MathF.Round(alpha * 255.0F))
            }
        }
    }

    @MethodImpl(MethodImplOptions.AggressiveOptimization)
    private func FillStrip(point Vector2, step float32, vertical bool, values Span[Vector2]) {
        let coordinate = Axis(point, vertical)
        let lookup = vertical ? columns!! : rows!!
        if !lookup.TryGetValue(coordinate, out var line) {
            line = BuildScanline(coordinate, vertical)
            lookup.Add(coordinate, line)
        }
        if line.Start < 0 {
            let band = BandAt(coordinate, vertical, 0.0F)
            for index in 0 ... values.Length {
                let delta = float32(index) * step
                values[index] = AxisCoverage(point + (vertical ? Vector2(0.0F, delta) : Vector2(delta, 0.0F)), band, vertical)
            }
            return
        }
        values.Clear()
        let origin = Ray(point, vertical)
        let density = Ray(pixels, vertical)
        var winding = 0.0F
        for index in line.Start ... line.End {
            let cross = crossings[index]
            let offset = (cross.X - origin) * density
            if offset <= -0.5F { continue }
            winding += cross.Y
            if offset >= float32(values.Length) - 0.5F { continue }
            let pixel = int32(offset + 0.5F)
            let distance = offset - float32(pixel)
            let coverage = distance + 0.5F
            values[pixel].X += cross.Y * (coverage - 1.0F)
            values[pixel].Y = MathF.Max(values[pixel].Y, 1.0F - MathF.Abs(distance) * 2.0F)
            if pixel + 1 < values.Length { values[pixel + 1].X -= cross.Y * coverage }
        }
        for index in 0 ... values.Length {
            winding += values[index].X
            values[index].X = winding
        }
    }

    @MethodImpl(MethodImplOptions.AggressiveOptimization)
    private func BuildScanline(coordinate float32, vertical bool) SoftwarePathScanline {
        let band = BandAt(coordinate, vertical, 0.0F)
        let indices = vertical ? verticalIndices : horizontalIndices
        let start = indices + int32(words[band + 3])
        let count = int32(words[band + 4])
        let point = vertical ? Vector2(coordinate, 0.0F) : Vector2(0.0F, coordinate)
        let tolerance = MathF.Min(MathF.Max(1e-7F, MathF.Max(MathF.Abs(coordinate), Axis(extent, vertical)) * 1e-6F),
            1.0F / (2048.0F * Axis(pixels, vertical)))
        let first = crossingCount
        let required = first + count * 2
        if crossings.Length < required { Array.Resize(ref crossings, Math.Max(required, Math.Max(64, crossings.Length * 2))) }
        var net = 0
        for index in start ... (start + count) {
            let curve = CurveAt(int32(words[index]))
            if MathF.Abs(Axis(curve.Start, vertical) - coordinate) <= tolerance
                || MathF.Abs(Axis(curve.Finish, vertical) - coordinate) <= tolerance {
                crossingCount = first
                return SoftwarePathScanline(-1, 0)
            }
            let roots = SolveRoots(curve, point, vertical, 0.0F)
            if roots.Code == 0u { continue }
            let a = Axis(curve.Control, vertical) - Axis(curve.Start, vertical)
            let b = Axis(curve.Finish, vertical) - Axis(curve.Control, vertical)
            let directionTolerance = MathF.Max(1e-7F, MathF.Max(MathF.Abs(a), MathF.Abs(b)) * 1e-6F)
            for slot in 0 ... 2 {
                if (roots.Code & (1u << (8 * slot))) == 0u { continue }
                let root = slot == 0 ? roots.First : roots.Second
                if !Single.IsFinite(root) { continue }
                let t = Saturate(root)
                let direction = 2.0F * ((1.0F - t) * a + t * b)
                if MathF.Abs(direction) <= directionTolerance { continue }
                let distance = RootDistance(curve, point, vertical, t, 1.0F)
                if !Single.IsFinite(distance) { continue }
                let sign = (vertical ? direction < 0.0F : direction > 0.0F) ? 1 : -1
                net += sign
                crossings[crossingCount] = Vector2(distance, float32(sign))
                crossingCount++
            }
        }
        if net != 0 {
            crossingCount = first
            return SoftwarePathScanline(-1, 0)
        }
        return SoftwarePathScanline(first, crossingCount)
    }
}
