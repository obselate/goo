package GooGallery

import Goo
import System
import System.Globalization
import System.Text

class GalleryMathAssets : IDisposable {
    /// Gets the generated Mandelbrot image source.
    public let Mandelbrot ImageSource
    /// Gets the harmonograph curve vector path.
    public let Harmonograph VectorPath

    public init() {
        let log2 = Math.Log(2.0)
        let px = [640 * 360 * 4]uint8{}
        let gamma = (lin float64) -> {
            let b = Math.Clamp(lin, 0.0, 1.0)
            let e = b <= 0.0031308 ? b * 12.92 : 1.055 * Math.Pow(b, 1.0 / 2.4) - 0.055
            return uint8(Math.Round(Math.Clamp(e * 255.0, 0.0, 255.0)))
        }
        var off = 0
        for y in 0 ... 360 {
            let cy = -1.12 + float64(y) * 2.24 / 359.0
            for x in 0 ... 640 {
                let cx = -2.45 + float64(x) * 3.45 / 639.0
                var zr = 0.0
                var zi = 0.0
                var m2 = 0.0
                var it = 0
                while it < 200 && m2 <= 16.0 {
                    let nr = zr * zr - zi * zi + cx
                    zi = 2.0 * zr * zi + cy
                    zr = nr
                    m2 = zr * zr + zi * zi
                    it++
                }
                let sm = float64(it) + 1.0 - Math.Log(Math.Log(Math.Sqrt(m2)) / log2) / log2
                let n = m2 > 16.0 ? Math.Clamp(sm / 200.0, 0.0, 1.0) : 0.0
                let c = 0.5 - 0.5 * Math.Cos(n * Math.PI * 6.0)
                let w = n * n
                px[off] = gamma(0.0015 + 0.035 * c + 0.400 * w * w)
                px[off + 1] = gamma(0.002 + 0.015 * c + 0.100 * w)
                px[off + 2] = gamma(0.003 + 0.042 * (1.0 - c) + 0.012 * c + 0.012 * w)
                px[off + 3] = 255u
                8
                off += 4
            }
        }
        Mandelbrot = ImageSource(640, 360, px)
        let pts = [28]Point{}
        var loX = Double.MaxValue
        var hiX = Double.MinValue
        var loY = Double.MaxValue
        var hiY = Double.MinValue
        for i in 0 ... 28 {
            let t = 7.0 * float64(i) / 27.0
            let p = Point{
                X: Math.Sin(3.51 * t + 0.35) * Math.Exp(-0.065 * t),
                Y: Math.Sin(3.72 * t + 1.10) * Math.Exp(-0.082 * t),
            }
            pts[i] = p
            loX = Math.Min(loX, p.X)
            hiX = Math.Max(hiX, p.X)
            loY = Math.Min(loY, p.Y)
            hiY = Math.Max(hiY, p.Y)
        }
        let norm = (v float64, lo float64, span float64) ->
        (8.0 + (v - lo) / (span < 0.000001 ? 1.0 : span) * 84.0).ToString("R", CultureInfo.InvariantCulture)
        let sb = StringBuilder()
        for i in 0 ... 28 {
            sb
                .Append(i == 0 ? "M" : " L")
                .Append(norm(pts[i].X, loX, hiX - loX))
                .Append(' ')
                .Append(norm(pts[i].Y, loY, hiY - loY))
        }
        Harmonograph = VectorPath.Parse(sb.ToString(), 100, 100)
    }

    /// Releases owned image and math resources.
    public func Dispose() {
        Mandelbrot.Dispose()
    }
}
