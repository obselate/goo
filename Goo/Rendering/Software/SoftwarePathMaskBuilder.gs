package Goo

import System
import System.Collections.Generic
import System.Numerics
import System.Runtime.CompilerServices

private data struct SoftwarePathMaskWork(Mask SoftwarePathMask, Encoding PathBandEncoding, FillRule uint32,
    Matrix Matrix3x2, Stroke PathStrokeStyle, Dpi Vector2, Dx Vector2, Dy Vector2, Initial Vector2,
    Minimum Vector2, Extent Vector2, Window Vector2, Affine bool, Scanlines bool, First int32, Last int32) { }

private sealed class SoftwarePathMaskBuilder {
    private let scanlines Dictionary[(uint64, uint64), SoftwarePathCoverage] =
        Dictionary[(uint64, uint64), SoftwarePathCoverage]()
    private var scratch []Vector2 = Array.Empty[Vector2]()
    private var previousMask SoftwarePathMask?
    private var previousCoverage SoftwarePathCoverage?

    internal func TrimScratch() {
        scanlines.Clear()
        scratch = Array.Empty[Vector2]()
        previousMask = nil
        previousCoverage = nil
    }

    internal func Build(work SoftwarePathMaskWork) {
        let mask = work.Mask
        if work.Scanlines {
            let geometry = (work.Encoding.EncodingId, work.Encoding.GeometryRevision)
            if !scanlines.TryGetValue(geometry, out var scanlineCoverage) {
                if scanlines.Count >= 16 { scanlines.Clear() }
                scanlineCoverage = SoftwarePathCoverage(work.Encoding, work.FillRule, work.Matrix, work.Stroke, work.Dpi)
                scanlines.Add(geometry, scanlineCoverage)
            }
            let length = (mask.Width + 1) * mask.Height
            if scratch.Length < length { scratch = [length]Vector2 }
            scanlineCoverage.FillScanlines(mask.Pixels, mask.Width, mask.Height, work.Initial,
                Vector2(work.Dx.X, work.Dy.Y), Vector2(work.Matrix.M11, work.Matrix.M22), scratch)
        } else {
            if previousMask != mask {
                previousCoverage = SoftwarePathCoverage(work.Encoding, work.FillRule, work.Matrix, work.Stroke, work.Dpi)
                previousMask = mask
            }
            FillRows(work, previousCoverage!!)
        }
    }

    @MethodImpl(MethodImplOptions.AggressiveOptimization)
    private func FillRows(work SoftwarePathMaskWork, coverage SoftwarePathCoverage) {
        let mask = work.Mask
        let strokeEnabled = work.Stroke.Width > 0.0F
        let low = -work.Window
        let high = work.Extent + work.Window
        for y in work.First ... work.Last {
            let localY = work.Dy * (work.Initial.Y + float32(y))
            let row = y * mask.Width
            for x in 0 ... mask.Width {
                let point = work.Dx * (work.Initial.X + float32(x)) + localY
                if work.Affine && (point.X < low.X || point.Y < low.Y || point.X > high.X || point.Y > high.Y) {
                    continue
                }
                let alpha = strokeEnabled ? coverage.Stroke(point + work.Minimum, work.Dx, work.Dy, work.Window)
                    : coverage.Fill(point)
                mask.Pixels[row + x] = uint8(MathF.Round(alpha * 255.0F))
            }
        }
    }
}
