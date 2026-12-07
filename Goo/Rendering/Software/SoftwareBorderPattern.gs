package Goo

import System
import System.Numerics

internal struct SoftwareBorderPattern {
    private const QuarterTurn float32 = 1.57079632679F
    internal let Style uint32
    internal let Footprint Vector2
    private let inset Vector2
    private let extent Vector2
    private let radiusX Vector4
    private let radiusY Vector4
    private let sides Vector4
    private let starts Vector4
    private let period float32

    internal convenience init(style uint32, box SoftwareBox, widths Vector4) {
        init(style, box, widths, Vector2(1.0F / MathF.Abs(box.ScaleX), 1.0F / MathF.Abs(box.ScaleY)))
    }

    internal init(style uint32, box SoftwareBox, widths Vector4, footprint Vector2) {
        Style = style
        Footprint = footprint
        inset = Vector2(widths.W, widths.X) * 0.5F
        extent = Vector2.Max(Vector2(box.Width, box.Height) - inset - Vector2(widths.Y, widths.Z) * 0.5F, Vector2.Zero)
        radiusX = Vector4.Max(box.Radii - Vector4(widths.W, widths.Y, widths.Y, widths.W) * 0.5F, Vector4.Zero)
        radiusY = Vector4.Max(box.Radii - Vector4(widths.X, widths.X, widths.Z, widths.Z) * 0.5F, Vector4.Zero)
        for corner in 0 ... 4 {
            if MathF.Min(radiusX[corner], radiusY[corner]) <= 0.0F {
                radiusX[corner] = 0.0F
                radiusY[corner] = 0.0F
            }
        }

        sides = Vector4.Max(Vector4(extent.X - (radiusX.X + radiusX.Y), extent.Y - (radiusY.Y + radiusY.Z),
            extent.X - (radiusX.Z + radiusX.W), extent.Y - (radiusY.W + radiusY.X)), Vector4.Zero)
        let arcs = Vector4(Arc(Vector2(radiusX.X, radiusY.X), QuarterTurn), Arc(Vector2(radiusY.Y, radiusX.Y), QuarterTurn),
            Arc(Vector2(radiusX.Z, radiusY.Z), QuarterTurn), Arc(Vector2(radiusY.W, radiusX.W), QuarterTurn))
        starts = Vector4(0.0F, sides.X + arcs.Y, sides.X + arcs.Y + sides.Y + arcs.Z,
            sides.X + arcs.Y + sides.Y + arcs.Z + sides.Z + arcs.W)
        let perimeter = Vector4.Dot(sides + arcs, Vector4.One)
        let width = MathF.Max(MathF.Max(MathF.Max(widths.X, widths.Y), MathF.Max(widths.Z, widths.W)), 0.0001F)
        let target = width * (Style == uint32(BorderStyle.Dashed) ? 6.0F : 3.0F)
        period = MathF.Max(perimeter / MathF.Max(MathF.Round(perimeter / target), 1.0F), 0.0001F)
    }

    internal func Coverage(point Vector2, width float32) float32 {
        let p = point - inset
        let corner = if p.X < radiusX.X && p.Y < radiusY.X { 0 }
            else if p.X > extent.X - radiusX.Y && p.Y < radiusY.Y { 1 }
            else if p.X > extent.X - radiusX.Z && p.Y > extent.Y - radiusY.Z { 2 }
            else if p.X < radiusX.W && p.Y > extent.Y - radiusY.W { 3 }
            else { -1 }
        var along float32
        var across float32
        var normal Vector2
        if corner >= 0 && radiusX[corner] > 0.0F {
            let axes = Vector2(radiusX[corner], radiusY[corner])
            let sideX = (corner == 0 || corner == 3) ? -1.0F : 1.0F
            let sideY = corner < 2 ? -1.0F : 1.0F
            let center = Vector2(sideX < 0.0F ? axes.X : extent.X - axes.X,
                sideY < 0.0F ? axes.Y : extent.Y - axes.Y)
            let q = p - center
            let local = Vector2.Abs(q)
            var angle float32
            if axes.X == axes.Y {
                angle = MathF.Atan2(local.Y, local.X)
                let distance = q.Length()
                normal = q / distance
                across = distance - axes.X
            } else {
                angle = MathF.Atan2(local.Y / axes.Y, local.X / axes.X)
                for iteration in 0 ... 4 {
                    let radial = Vector2(MathF.Cos(angle), MathF.Sin(angle))
                    let tangent = axes * Vector2(-radial.Y, radial.X)
                    let delta = axes * radial - local
                    let curvature = Vector2.Dot(tangent, tangent) - Vector2.Dot(delta, axes * radial)
                    angle = Math.Clamp(angle - Vector2.Dot(delta, tangent) / MathF.Max(curvature, 0.0001F),
                        0.0F, QuarterTurn)
                }
                let radial = Vector2(MathF.Cos(angle), MathF.Sin(angle))
                let outward = Vector2.Normalize(radial / axes)
                normal = outward * Vector2(sideX, sideY)
                across = Vector2.Dot(local - axes * radial, Vector2.Abs(outward))
            }

            let previous = (corner + 3) & 3
            let arc = (corner & 1) == 0 ? Arc(axes, angle) : Arc(Vector2(axes.Y, axes.X), QuarterTurn - angle)
            along = starts[previous] + sides[previous] + arc
        } else {
            let d = Vector4(p.Y, extent.X - p.X, extent.Y - p.Y, p.X)
            let side = d.X <= d.Y && d.X <= d.Z && d.X <= d.W ? 0
                : (d.Y <= d.Z && d.Y <= d.W ? 1 : (d.Z <= d.W ? 2 : 3))
            let coordinate = Vector4(p.X - radiusX.X, p.Y - radiusY.Y,
                extent.X - radiusX.Z - p.X, extent.Y - radiusY.W - p.Y)[side]
            along = starts[side] + Math.Clamp(coordinate, 0.0F, sides[side])
            across = -d[side]
            normal = (side & 1) == 0 ? Vector2.UnitY : Vector2.UnitX
        }

        let repeat = along / period
        let coordinate = (repeat - MathF.Floor(repeat)) * period
        let absNormal = Vector2.Abs(normal)
        let alongAa = MathF.Max(Vector2.Dot(Vector2(absNormal.Y, absNormal.X), Footprint), 0.0001F)
        if Style == uint32(BorderStyle.Dashed) { return Dash(coordinate, period, period * 0.5F, alongAa) }
        let dotAa = MathF.Max(alongAa, Vector2.Dot(absNormal, Footprint))
        return Dot(MathF.Min(coordinate, period - coordinate), across, MathF.Max(width, 0.0001F) * 0.5F, dotAa)
    }

    shared {
        private func Arc(radii Vector2, angle float32) float32 {
            if radii.X == radii.Y { return radii.X * angle }
            var sum = 0.0F
            for sample in 0 ... 9 {
                let t = angle * float32(sample) / 8.0F
                let speed = (radii * Vector2(MathF.Sin(t), MathF.Cos(t))).Length()
                sum += speed * (sample == 0 || sample == 8 ? 1.0F : ((sample & 1) == 0 ? 2.0F : 4.0F))
            }
            return sum * angle / 24.0F
        }

        private func SmoothStep(low float32, high float32, value float32) float32 {
            let t = Math.Clamp((value - low) / (high - low), 0.0F, 1.0F)
            return t * t * (3.0F - 2.0F * t)
        }

        internal func Dash(coordinate float32, period float32, end float32, aa float32) float32 ->
            MathF.Max(1.0F - SmoothStep(end - aa, end + aa, coordinate), SmoothStep(period - aa, period, coordinate))

        internal func Dot(axial float32, across float32, radius float32, aa float32) float32 ->
            1.0F - SmoothStep(radius - aa, radius + aa, Vector2(axial, across).Length())
    }
}
