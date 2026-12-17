package Goo

import System
import System.Numerics
import System.Runtime.CompilerServices

private struct SoftwareShadow {
    internal var Source SoftwareBox
    internal var Base SoftwareBox
    internal var Color Vector4
    internal var Dither Vector2
    internal var Blur float32
    internal var Inset bool

    internal prop GaussianScale float32 {
        get -> MathF.Min(GaussianSamplesPerUnit / (Blur * 0.707106781185F), Single.MaxValue)
    }

    internal func Samples(y float32, gaussianScale float32, samples Span[Vector3]) int32 {
        let box = Source
        let radius = box.Radii
        let halfSize = Vector2(box.Width, box.Height) * 0.5F
        let centeredY = (y - box.Y) / box.ScaleY - halfSize.Y
        let sigma = Blur * 0.5F
        var count = 0
        for band in 0 ... 2 {
            let side = band == 0 ? -1.0F : 1.0F
            let corners = band == 0 ? Vector2(radius.X, radius.Y) : Vector2(radius.W, radius.Z)
            let bandRadius = MathF.Max(corners.X, corners.Y)
            let depth = halfSize.Y - side * centeredY
            let low = MathF.Sqrt(Math.Clamp(depth - 3.0F * sigma, 0.0F, bandRadius))
            let high = MathF.Sqrt(Math.Clamp(depth + 3.0F * sigma, 0.0F, bandRadius))
            if high <= low { continue }

            let steps = int32(Math.Clamp(MathF.Ceiling((high - low) * MathF.Sqrt(2.0F * bandRadius) / sigma), 2.0F, 8.0F))
            let step = (high - low) / float32(steps)
            var previous = Gaussian(low * low - depth, gaussianScale)
            for index in 0 ... steps {
                let middle = low + (float32(index) + 0.5F) * step
                let boundary = low + float32(index + 1) * step
                let next = Gaussian(boundary * boundary - depth, gaussianScale)
                let delta = Vector2.Min(Vector2(middle * middle) - corners, Vector2.Zero)
                let roots = Vector2.SquareRoot(Vector2.Max(corners * corners - delta * delta, Vector2.Zero))
                let extent = Vector2(halfSize.X) - corners + roots
                samples[count] = Vector3(extent, previous - next)
                count++
                previous = next
            }
        }
        return count
    }

    shared {
        internal func CornerCoverage(centered float32, horizontal float32, coverage float32,
            gaussianScale float32, samples ReadOnlySpan[Vector3]) float32 {
            var result = coverage
            for index in 0 ... samples.Length {
                let sample = samples[index]
                let row = Gaussian(centered - sample.Y, gaussianScale) - Gaussian(centered + sample.X, gaussianScale)
                result += (row - horizontal) * sample.Z
            }
            return result
        }

        private const GaussianSamplesPerUnit float32 = 256.0F
        private const GaussianSampleLimit int32 = 1088
        private let gaussianSamples []float32 = BuildGaussianSamples()

        @MethodImpl(MethodImplOptions.AggressiveInlining)
        internal func Gaussian(distance float32, scale float32) float32 {
            let x = MathF.Abs(distance * scale)
            if x >= float32(GaussianSampleLimit) { return distance < 0.0F ? 1.0F : 0.0F }

            let index = int32(x)
            let start = gaussianSamples[index]
            let coverage = start + (gaussianSamples[index + 1] - start) * (x - float32(index))
            return distance < 0.0F ? 1.0F - coverage : coverage
        }

        private func BuildGaussianSamples() []float32 {
            let table = [GaussianSampleLimit + 1]float32
            for index in 0 ... table.Length {
                table[index] = SampleGaussian(float32(index) / GaussianSamplesPerUnit)
            }
            return table
        }

        private func SampleGaussian(a float32) float32 {
            let t = 1.0F / (1.0F + 0.3275911F * a)
            let polynomial = t * (0.254829592F + t * (-0.284496736F + t * (1.421413741F
                + t * (-1.453152027F + t * 1.061405429F))))
            let erf = 1.0F - polynomial * MathF.Exp(-a * a)
            return 0.5F * (1.0F - erf)
        }

        internal func Normalize(box SoftwareBox) SoftwareBox {
            var result = box
            result.Radii = Vector4.Min(SoftwareBox.Normalize(box.Width, box.Height, box.Radii),
                Vector4(MathF.Min(box.Width, box.Height) * 0.5F))
            return result
        }

        internal func Edge(box SoftwareBox, x float32, y float32, distance float32, dx float32, dy float32,
            edgeMin float32) float32 -> MathF.Max(MathF.Abs(box.Distance(x + dx, y) - distance)
                + MathF.Abs(box.Distance(x, y + dy) - distance), edgeMin)

        internal func Span(box SoftwareBox, y float32, distance float32, out start int32, out end int32) {
            let halfWidth = box.Width * 0.5F
            let centeredY = (y - box.Y) / box.ScaleY - box.Height * 0.5F
            let depth = MathF.Abs(centeredY) - box.Height * 0.5F
            if box.Empty || depth > distance || halfWidth + distance < 0.0F {
                start = 0
                end = 0
                return
            }

            let left = Extent(halfWidth, depth, centeredY < 0.0F ? box.Radii.X : box.Radii.W, distance)
            let right = Extent(halfWidth, depth, centeredY < 0.0F ? box.Radii.Y : box.Radii.Z, distance)
            let center = box.X + box.ScaleX * halfWidth
            let x0 = center - left * box.ScaleX
            let x1 = center + right * box.ScaleX
            start = int32(MathF.Ceiling(MathF.Min(x0, x1) - 0.5F))
            end = int32(MathF.Floor(MathF.Max(x0, x1) - 0.5F)) + 1
        }

        private func Extent(halfWidth float32, depth float32, radius float32, distance float32) float32 {
            let q = depth + radius
            if q <= 0.0F { return halfWidth + distance }
            let r = radius + distance
            return halfWidth - radius + MathF.Sqrt(MathF.Max((r - q) * (r + q), 0.0F))
        }
    }
}
