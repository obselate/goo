package Goo

import System
import System.Xml

internal class SvgPathParser {
    shared {
        private const MaxCurves int32 = 262144

        internal func Parse(value string, info IXmlLineInfo?, allowEmpty bool = false) SvgPathData {
            var scanner = SvgScanner(value, info, "path")
            try {
                return ParseCore(ref scanner, info, allowEmpty)
            } catch (error SvgParseException) {
                throw SvgParseException("character position ${scanner.Position}: ${error.Message}", error)
            }
        }

        private func ParseCore(ref scanner SvgScanner, info IXmlLineInfo?, allowEmpty bool) SvgPathData {
            let path = SvgPathData()
            var curveCount = 0
            var contourStart = -1
            var current = SvgPoint(0.0, 0.0)
            var start = current
            var prevCubic = current
            var prevQuad = current
            var hasPrevCubic = false
            var hasPrevQuad = false
            var command = '\u0000'
            while scanner.TryReadCommandOrNumber(out var token, out var tokenIsCommand) {
                if tokenIsCommand {
                    command = token
                    if command is 'z' or 'Z' {
                        if contourStart >= 0 {
                            if current.X != start.X || current.Y != start.Y {
                                path.AddLine(current, start, ref curveCount, MaxCurves)
                            }
                            path.FinishContour(contourStart, true)
                            contourStart = -1
                            current = start
                        }
                        hasPrevCubic = false
                        hasPrevQuad = false
                        continue
                    }
                    ValidateCommand(command, info)
                } else if command == '\u0000' {
                    throw SvgParser.FailInfo(info, "path data must start with a command")
                } else if command is 'z' or 'Z' {
                    throw SvgParser.FailInfo(info, "path data cannot continue after close without a command")
                }
                if command is 'm' or 'M' {
                    let point = ReadPoint(ref scanner, info, command == 'm', current)
                    if contourStart >= 0 { path.FinishContour(contourStart, false) }
                    contourStart = path.Quadratics.Count
                    current = point
                    start = point
                    hasPrevCubic = false
                    hasPrevQuad = false
                    command = command == 'm' ? 'l' : 'L'
                    continue
                }
                if contourStart < 0 { contourStart = path.Quadratics.Count }
                switch command {
                    case 'l' or 'L' or 'h' or 'H' or 'v' or 'V' {
                        let point = ReadLinePoint(ref scanner, info, command, current)
                        path.AddLine(current, point, ref curveCount, MaxCurves)
                        current = point
                    }
                    case 'c' or 'C' or 's' or 'S' {
                        let rel = command is 'c' or 's'
                        let first = switch command {
                            case 'c' or 'C': ReadPoint(ref scanner, info, rel, current)
                            case _ when hasPrevCubic: Reflect(prevCubic, current)
                            default: current
                        }
                        let second = ReadPoint(ref scanner, info, rel, current)
                        let end = ReadPoint(ref scanner, info, rel, current)
                        path.AddCubic(current, first, second, end, ref curveCount, MaxCurves)
                        prevCubic = second
                        current = end
                    }
                    case 'q' or 'Q' or 't' or 'T' {
                        let rel = command is 'q' or 't'
                        let control = switch command {
                            case 'q' or 'Q': ReadPoint(ref scanner, info, rel, current)
                            case _ when hasPrevQuad: Reflect(prevQuad, current)
                            default: current
                        }
                        let end = ReadPoint(ref scanner, info, rel, current)
                        path.AddQuadratic(current, control, end, ref curveCount, MaxCurves)
                        prevQuad = control
                        current = end
                    }
                    case 'a' or 'A' {
                        let rx = scanner.ReadNumber(true)
                        let ry = scanner.ReadNumber(true)
                        let rotation = scanner.ReadNumber(true)
                        let largeArc = scanner.ReadNumber(true)
                        let sweep = scanner.ReadNumber(true)
                        let end = ReadPoint(ref scanner, info, command == 'a', current)
                        if largeArc is not(0.0 or 1.0) || sweep is not(0.0 or 1.0) {
                            throw SvgParser.FailInfo(info, "arc flags must be zero or one")
                        }
                        AddArc(path, current, Math.Abs(rx), Math.Abs(ry), rotation,
                            largeArc != 0.0, sweep != 0.0, end, ref curveCount)
                        current = end
                    }
                }
                hasPrevCubic = command is 'c' or 'C' or 's' or 'S'
                hasPrevQuad = command is 'q' or 'Q' or 't' or 'T'
            }
            if contourStart >= 0 { path.FinishContour(contourStart, false) }
            if !allowEmpty && path.Contours.Count == 0 {
                throw SvgParser.FailInfo(info, "path contains no geometry")
            }
            return path
        }

        private func ValidateCommand(command char, info IXmlLineInfo?) {
            if command is not('m' or 'M' or 'l' or 'L' or 'h' or 'H' or 'v' or 'V'
                or 'c' or 'C' or 's' or 'S' or 'q' or 'Q' or 't' or 'T' or 'a' or 'A') {
                throw SvgParser.FailInfo(info, "path command '$command' is not supported")
            }
        }

        private func ReadLinePoint(ref scanner SvgScanner, info IXmlLineInfo?, command char, current SvgPoint) SvgPoint {
            if command is 'l' or 'L' { return ReadPoint(ref scanner, info, command == 'l', current) }
            if command is 'h' or 'H' {
                let x = scanner.ReadNumber(true)
                return SvgPoint(command == 'h' ? current.X + x : x, current.Y)
            }
            let y = scanner.ReadNumber(true)
            return SvgPoint(current.X, command == 'v' ? current.Y + y : y)
        }

        private func ReadPoint(ref scanner SvgScanner, info IXmlLineInfo?, relative bool, current SvgPoint) SvgPoint {
            let x = scanner.ReadNumber(true)
            let y = scanner.ReadNumber(true)
            let result = relative ? SvgPoint(current.X + x, current.Y + y) : SvgPoint(x, y)
            if !result.IsFinite { throw SvgParser.FailInfo(info, "path coordinate is not finite") }
            return result
        }

        private func Reflect(point SvgPoint, around SvgPoint) SvgPoint ->
            SvgPoint(2.0 * around.X - point.X, 2.0 * around.Y - point.Y)

        private func AddArc(
            path SvgPathData, from SvgPoint, radiusX float64, radiusY float64,
            rotation float64, largeArc bool, sweep bool, to SvgPoint, ref curveCount int32
        ) {
            var rx = radiusX
            var ry = radiusY
            if from.X == to.X && from.Y == to.Y { return }
            if rx == 0.0 || ry == 0.0 {
                path.AddLine(from, to, ref curveCount, MaxCurves)
                return
            }
            let angle = rotation * Math.PI / 180.0
            let cosA = Math.Cos(angle)
            let sinA = Math.Sin(angle)
            let dx = (from.X - to.X) * 0.5
            let dy = (from.Y - to.Y) * 0.5
            let xPrime = cosA * dx + sinA * dy
            let yPrime = -sinA * dx + cosA * dy
            let lambda = xPrime * xPrime / (rx * rx) + yPrime * yPrime / (ry * ry)
            if lambda > 1.0 {
                let scale = Math.Sqrt(lambda)
                rx *= scale
                ry *= scale
            }
            let sign = largeArc == sweep ? -1.0 : 1.0
            let num = Math.Max(0.0, rx * rx * ry * ry - rx * rx * yPrime * yPrime - ry * ry * xPrime * xPrime)
            let den = rx * rx * yPrime * yPrime + ry * ry * xPrime * xPrime
            let coef = den == 0.0 ? 0.0 : sign * Math.Sqrt(num / den)
            let cxPrime = coef * rx * yPrime / ry
            let cyPrime = coef * -ry * xPrime / rx
            let cx = cosA * cxPrime - sinA * cyPrime + (from.X + to.X) * 0.5
            let cy = sinA * cxPrime + cosA * cyPrime + (from.Y + to.Y) * 0.5
            let ux = (xPrime - cxPrime) / rx
            let uy = (yPrime - cyPrime) / ry
            let vx = (-xPrime - cxPrime) / rx
            let vy = (-yPrime - cyPrime) / ry
            let startAngle = VectorAngle(1.0, 0.0, ux, uy)
            var deltaAngle = VectorAngle(ux, uy, vx, vy)
            if !sweep && deltaAngle > 0.0 { deltaAngle -= 2.0 * Math.PI }
            if sweep && deltaAngle < 0.0 { deltaAngle += 2.0 * Math.PI }
            let segments = Math.Max(1, int32(Math.Ceiling(Math.Abs(deltaAngle) / (Math.PI * 0.5))))
            let step = deltaAngle / float64(segments)
            var cur = startAngle
            for _ in 0 ... segments {
                let next = cur + step
                let tangent = 4.0 / 3.0 * Math.Tan((next - cur) * 0.25)
                let p0 = EllipsePoint(cx, cy, rx, ry, cosA, sinA, cur)
                let p3 = EllipsePoint(cx, cy, rx, ry, cosA, sinA, next)
                let c1 = EllipsePoint(cx, cy, rx, ry, cosA, sinA, cur, tangent, true)
                let c2 = EllipsePoint(cx, cy, rx, ry, cosA, sinA, next, tangent, false)
                path.AddCubic(p0, c1, c2, p3, ref curveCount, MaxCurves)
                cur = next
            }
        }

        private func EllipsePoint(
            cx float64, cy float64, rx float64, ry float64,
            cosA float64, sinA float64, angle float64,
            tangent float64 = 0.0, firstControl bool = false
        ) SvgPoint {
            var x = rx * Math.Cos(angle)
            var y = ry * Math.Sin(angle)
            if tangent != 0.0 {
                let tx = -tangent * rx * Math.Sin(angle)
                let ty = tangent * ry * Math.Cos(angle)
                if firstControl {
                    x += tx
                    y += ty
                } else {
                    x -= tx
                    y -= ty
                }
            }
            return SvgPoint(cx + cosA * x - sinA * y, cy + sinA * x + cosA * y)
        }

        private func VectorAngle(x1 float64, y1 float64, x2 float64, y2 float64) float64 ->
            Math.Atan2(x1 * y2 - y1 * x2, x1 * x2 + y1 * y2)
    }
}
