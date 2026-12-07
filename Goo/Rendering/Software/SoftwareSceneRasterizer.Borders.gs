package Goo

import System
import System.Numerics

private sealed partial class SoftwareRasterBand {
    shared {
        private func RectangularBorderColor(point Vector2, size Vector2, in paint SoftwarePaint) Vector4 {
            let widths = paint.Edges
            let edge = if widths.X > 0.0F && point.Y < widths.X { 0 }
                else if widths.Z > 0.0F && point.Y >= size.Y - widths.Z { 2 }
                else if widths.Y > 0.0F && point.X >= size.X - widths.Y { 1 }
                else if widths.W > 0.0F && point.X < widths.W { 3 }
                else { return Vector4.Zero }

            let width = widths[edge]
            let horizontal = (edge & 1) == 0
            let along = Vector4(point.X, size.X + point.Y, size.X + size.Y + (size.X - point.X),
                size.X + size.Y + size.X + (size.Y - point.Y))[edge]
            let across = Vector4(point.Y, size.X - point.X, size.Y - point.Y, point.X)[edge]
            let footprint = paint.Pattern.Footprint
            let alongAa = MathF.Max(horizontal ? footprint.X : footprint.Y, 0.0001F)
            let acrossAa = MathF.Max(horizontal ? footprint.Y : footprint.X, 0.0001F)
            let patternWidth = MathF.Max(width, 0.0001F)
            let dashed = paint.Pattern.Style == uint32(BorderStyle.Dashed)
            let period = patternWidth * (dashed ? 6.0F : 3.0F)
            let coordinate = along % period
            var pattern = 0.0F
            if dashed {
                pattern = SoftwareBorderPattern.Dash(coordinate, period, patternWidth * 3.0F, alongAa)
            } else {
                let radius = MathF.Max(width * 0.5F, 0.0001F)
                let axial = MathF.Abs(coordinate - radius)
                pattern = SoftwareBorderPattern.Dot(MathF.Min(axial, period - axial), across - width * 0.5F,
                    radius, MathF.Max(alongAa, acrossAa))
            }

            let color = edge == 0 ? paint.Color : (edge == 1 ? paint.Right : (edge == 2 ? paint.Bottom : paint.Left))
            return color * (Math.Clamp(0.5F - (across - width) / acrossAa, 0.0F, 1.0F) * pattern)
        }
    }
}
