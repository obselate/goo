package Goo

import System

internal class PathCurves {
    shared {
        internal func ComputeShapeFitScaleAndOffset(
            sourceWidth float32,
            sourceHeight float32,
            destinationX float32,
            destinationY float32,
            destinationWidth float32,
            destinationHeight float32,
            fit ShapeFit,
            out scaleX float32,
            out scaleY float32,
            out offsetX float32,
            out offsetY float32
        ) bool {
            scaleX = 0.0F
            scaleY = 0.0F
            offsetX = 0.0F
            offsetY = 0.0F
            if !finite32(sourceWidth) || !finite32(sourceHeight)
            || sourceWidth <= 0.0F || sourceHeight <= 0.0F
            || !finite32(destinationWidth) || !finite32(destinationHeight)
            || destinationWidth <= 0.0F || destinationHeight <= 0.0F {
                return false
            }
            var sx = destinationWidth / sourceWidth
            var sy = destinationHeight / sourceHeight
            switch fit {
                case ShapeFit.Contain {
                    let uniform = sx < sy ? sx: sy
                    sx = uniform
                    sy = uniform
                }
                case ShapeFit.Cover {
                    let uniform = sx > sy ? sx: sy
                    sx = uniform
                    sy = uniform
                }
                case ShapeFit.None {
                    sx = 1.0F
                    sy = 1.0F
                }
                default { }
            }
            scaleX = sx
            scaleY = sy
            offsetX = destinationX + (destinationWidth - sourceWidth * sx) * 0.5F
            offsetY = destinationY + (destinationHeight - sourceHeight * sy) * 0.5F
            return finite32(scaleX) && finite32(scaleY) && finite32(offsetX) && finite32(offsetY)
        }

        internal func QuadraticValue(start float32, control float32, finish float32, t float32) float32 {
            let inverse = 1.0F - t
            return inverse * inverse * start + 2.0F * inverse * t * control + t * t * finish
        }

        internal func QuadraticMinimum(start float32, control float32, finish float32) float32 {
            var value = MathF.Min(start, finish)
            let denominator = start - 2.0F * control + finish
            if MathF.Abs(denominator) > 0.000001F {
                let t = (start - control) / denominator
                if t > 0.0F && t < 1.0F {
                    let candidate = QuadraticValue(start, control, finish, t)
                    if candidate < value {
                        value = candidate
                    }
                }
            }
            return value
        }

        internal func QuadraticMaximum(start float32, control float32, finish float32) float32 {
            var value = MathF.Max(start, finish)
            let denominator = start - 2.0F * control + finish
            if MathF.Abs(denominator) > 0.000001F {
                let t = (start - control) / denominator
                if t > 0.0F && t < 1.0F {
                    let candidate = QuadraticValue(start, control, finish, t)
                    if candidate > value {
                        value = candidate
                    }
                }
            }
            return value
        }

        internal func QuadraticArcLength(
            x0 float64,
            y0 float64,
            cx float64,
            cy float64,
            x1 float64,
            y1 float64
        ) float64 {
            let x = 2.0 * (cx - x0)
            let y = 2.0 * (cy - y0)
            let dx = 2.0 * (x0 - 2.0 * cx + x1)
            let dy = 2.0 * (y0 - 2.0 * cy + y1)
            let a = dx * dx + dy * dy
            let b = dx * x + dy * y
            let c = x * x + y * y
            if a == 0.0 || a < c * 1e-10 {
                let chordX = x1 - x0
                let chordY = y1 - y0
                if chordX == 0.0 { return Math.Abs(chordY) }
                if chordY == 0.0 { return Math.Abs(chordX) }
                return Math.Sqrt(chordX * chordX + chordY * chordY)
            }
            var length = ((a + b) * Math.Sqrt(Math.Max(a + 2.0 * b + c, 0.0)) - b * Math.Sqrt(c)) / (2.0 * a)
            let determinant = Math.Max(a * c - b * b, 0.0)
            if determinant > 0.0 {
                let root = Math.Sqrt(determinant)
                length += determinant * (Math.Asinh((a + b) / root) - Math.Asinh(b / root)) / (2.0 * a * Math.Sqrt(a))
            }
            return Math.Max(length, 0.0)
        }

        internal func IsLinearQuadratic(x0 float64, y0 float64, cx float64, cy float64, x1 float64, y1 float64) bool {
            let dx = x1 - x0
            let dy = y1 - y0
            let lengthSquared = dx * dx + dy * dy
            if lengthSquared <= 0.0 {
                return cx == x0 && cy == y0
            }
            let px = cx - x0
            let py = cy - y0
            let cross = Math.Abs(px * dy - py * dx)
            let projection = px * dx + py * dy
            return cross * cross <= 1e-10 * lengthSquared * lengthSquared
            && projection >= -1e-5 * lengthSquared
            && projection <= lengthSquared * (1.0 + 1e-5)
        }

        internal func IsQuadraticFlat(
            x0 float32,
            y0 float32,
            cx float32,
            cy float32,
            x1 float32,
            y1 float32,
            tolerance float32,
            minimumTolerance float32
        ) bool {
            let dx = x1 - x0
            let dy = y1 - y0
            let lengthSquared = dx * dx + dy * dy
            let controlX = cx - x0
            let controlY = cy - y0
            let toleranceSquared = tolerance * tolerance
            if lengthSquared > minimumTolerance * minimumTolerance {
                let cross = controlX * dy - controlY * dx
                let projection = controlX * dx + controlY * dy
                let limit = tolerance * MathF.Sqrt(lengthSquared)
                return cross * cross <= toleranceSquared * lengthSquared
                && projection >= -limit && projection <= lengthSquared + limit
            }
            return controlX * controlX + controlY * controlY <= toleranceSquared
        }

        private func finite32(value float32) bool -> !Single.IsNaN(value) && !Single.IsInfinity(value)
    }
}
