package Goo

import System
import System.Collections.Generic
import System.Globalization
import System.Xml

internal data struct SvgPoint(X float64, Y float64) {
    internal prop IsFinite bool -> Double.IsFinite(X) && Double.IsFinite(Y)
}

internal data struct SvgViewport(X float64, Y float64, Width float64, Height float64) {
    internal prop Diagonal float64 -> Math.Sqrt((Width * Width + Height * Height) / 2.0)
}

internal data struct SvgBounds(MinX float64, MinY float64, MaxX float64, MaxY float64, Valid bool) {
    internal func Union(other SvgBounds) SvgBounds {
        if !other.Valid { return this }
        if !Valid { return other }
        return SvgBounds(
            Math.Min(MinX, other.MinX), Math.Min(MinY, other.MinY),
            Math.Max(MaxX, other.MaxX), Math.Max(MaxY, other.MaxY), true
        )
    }
}

internal data struct SvgMatrix(A float64, B float64, C float64, D float64, E float64, F float64) {
    shared {
        internal prop Identity SvgMatrix -> SvgMatrix(1.0, 0.0, 0.0, 1.0, 0.0, 0.0)
        internal func Translate(x float64, y float64) SvgMatrix -> SvgMatrix(1.0, 0.0, 0.0, 1.0, x, y)
    }

    internal prop IsIdentity bool ->
        A == 1.0 && B == 0.0 && C == 0.0 && D == 1.0 && E == 0.0 && F == 0.0

    internal func Apply(point SvgPoint) SvgPoint -> SvgPoint(
        A * point.X + C * point.Y + E,
        B * point.X + D * point.Y + F
    )
}

func (left SvgMatrix) operator * (right SvgMatrix) SvgMatrix -> SvgMatrix(
    left.A * right.A + left.C * right.B,
    left.B * right.A + left.D * right.B,
    left.A * right.C + left.C * right.D,
    left.B * right.C + left.D * right.D,
    left.A * right.E + left.C * right.F + left.E,
    left.B * right.E + left.D * right.F + left.F
)

internal sealed class SvgPathData {
    internal const QuadraticTolerance float64 = 0.0001
    internal const MaxCubicDepth int32 = 10

    internal let Quadratics List[PathQuadratic] = List[PathQuadratic]()
    internal let Contours List[PathContour] = List[PathContour]()
    internal var HasClosed bool

    internal prop IsEmpty bool -> Contours.Count == 0
    internal prop CurveCount int32 -> Quadratics.Count

    internal func AddLine(from SvgPoint, to SvgPoint, ref curveCount int32, limit int32) {
        let x0 = float32(from.X)
        let y0 = float32(from.Y)
        let x1 = float32(to.X)
        let y1 = float32(to.Y)
        AddCurve(PathQuadratic{
            X0: x0, Y0: y0, CX: (x0 + x1) * 0.5F, CY: (y0 + y1) * 0.5F, X1: x1, Y1: y1
        }, ref curveCount, limit)
    }

    internal func AddQuadratic(from SvgPoint, control SvgPoint, to SvgPoint, ref curveCount int32, limit int32) {
        let x0 = float32(from.X)
        let y0 = float32(from.Y)
        let x1 = float32(to.X)
        let y1 = float32(to.Y)
        let isLinear = PathCurves.IsLinearQuadratic(from.X, from.Y, control.X, control.Y, to.X, to.Y)
        let cx = isLinear ? (x0 + x1) * 0.5F : float32(control.X)
        let cy = isLinear ? (y0 + y1) * 0.5F : float32(control.Y)
        AddCurve(PathQuadratic{ X0: x0, Y0: y0, CX: cx, CY: cy, X1: x1, Y1: y1 }, ref curveCount, limit)
    }

    internal func AddCubic(from SvgPoint, c1 SvgPoint, c2 SvgPoint, to SvgPoint, ref curveCount int32, limit int32) {
        AddCubicRecursive(from, c1, c2, to, 0, ref curveCount, limit)
    }

    private func AddCubicRecursive(
        p0 SvgPoint, p1 SvgPoint, p2 SvgPoint, p3 SvgPoint,
        depth int32, ref curveCount int32, limit int32
    ) {
        let control = SvgPoint((3.0 * (p1.X + p2.X) - p0.X - p3.X) / 4.0, (3.0 * (p1.Y + p2.Y) - p0.Y - p3.Y) / 4.0)
        let dx = p3.X - 3.0 * p2.X + 3.0 * p1.X - p0.X
        let dy = p3.Y - 3.0 * p2.Y + 3.0 * p1.Y - p0.Y
        let error = Math.Sqrt(dx * dx + dy * dy) * Math.Sqrt(3.0) / 36.0
        if !control.IsFinite || !Double.IsFinite(error) {
            throw SvgParseException("cubic curve contains non-finite geometry")
        }
        if error <= QuadraticTolerance || depth >= MaxCubicDepth {
            AddQuadratic(p0, control, p3, ref curveCount, limit)
            return
        }
        let p01 = SvgPoint((p0.X + p1.X) * 0.5, (p0.Y + p1.Y) * 0.5)
        let p12 = SvgPoint((p1.X + p2.X) * 0.5, (p1.Y + p2.Y) * 0.5)
        let p23 = SvgPoint((p2.X + p3.X) * 0.5, (p2.Y + p3.Y) * 0.5)
        let p012 = SvgPoint((p01.X + p12.X) * 0.5, (p01.Y + p12.Y) * 0.5)
        let p123 = SvgPoint((p12.X + p23.X) * 0.5, (p12.Y + p23.Y) * 0.5)
        let mid = SvgPoint((p012.X + p123.X) * 0.5, (p012.Y + p123.Y) * 0.5)
        AddCubicRecursive(p0, p01, p012, mid, depth + 1, ref curveCount, limit)
        AddCubicRecursive(mid, p123, p23, p3, depth + 1, ref curveCount, limit)
    }

    private func AddCurve(curve PathQuadratic, ref curveCount int32, limit int32) {
        if !Single.IsFinite(curve.X0) || !Single.IsFinite(curve.Y0) || !Single.IsFinite(curve.CX)
            || !Single.IsFinite(curve.CY) || !Single.IsFinite(curve.X1) || !Single.IsFinite(curve.Y1) {
            throw SvgParseException("path contains non-finite geometry")
        }
        if curveCount >= limit {
            throw SvgParseException("path curve count exceeds $limit")
        }
        Quadratics.Add(curve)
        curveCount++
    }

    internal func FinishContour(start int32, closed bool) {
        if Quadratics.Count <= start { return }
        if closed {
            let first = Quadratics[start]
            let last = Quadratics[Quadratics.Count - 1]
            if last.X1 != first.X0 || last.Y1 != first.Y0 {
                Quadratics.Add(PathQuadratic{
                    X0: last.X1, Y0: last.Y1,
                    CX: (last.X1 + first.X0) * 0.5F, CY: (last.Y1 + first.Y0) * 0.5F,
                    X1: first.X0, Y1: first.Y0,
                })
            }
            HasClosed = true
        }
        Contours.Add(PathContour{ Start: start, End: Quadratics.Count, Closed: closed })
    }

    internal func AppendTransformed(other SvgPathData, transform SvgMatrix) {
        let baseIndex = Quadratics.Count
        let identity = transform.IsIdentity
        for i in 0 ... other.Quadratics.Count {
            let q = other.Quadratics[i]
            if identity {
                Quadratics.Add(q)
            } else {
                let p0 = transform.Apply(SvgPoint(float64(q.X0), float64(q.Y0)))
                let pc = transform.Apply(SvgPoint(float64(q.CX), float64(q.CY)))
                let p1 = transform.Apply(SvgPoint(float64(q.X1), float64(q.Y1)))
                Quadratics.Add(PathQuadratic{
                    X0: float32(p0.X), Y0: float32(p0.Y),
                    CX: float32(pc.X), CY: float32(pc.Y),
                    X1: float32(p1.X), Y1: float32(p1.Y),
                })
            }
        }
        for i in 0 ... other.Contours.Count {
            let c = other.Contours[i]
            if c.Closed { HasClosed = true }
            Contours.Add(PathContour{ Start: baseIndex + c.Start, End: baseIndex + c.End, Closed: c.Closed })
        }
    }

    internal func Bounds() SvgBounds {
        if Quadratics.Count == 0 { return SvgBounds(0.0, 0.0, 0.0, 0.0, false) }
        var minX = Double.PositiveInfinity
        var minY = Double.PositiveInfinity
        var maxX = Double.NegativeInfinity
        var maxY = Double.NegativeInfinity
        for i in 0 ... Quadratics.Count {
            let q = Quadratics[i]
            includeAxisBounds(float64(q.X0), float64(q.CX), float64(q.X1), ref minX, ref maxX)
            includeAxisBounds(float64(q.Y0), float64(q.CY), float64(q.Y1), ref minY, ref maxY)
        }
        return if Double.IsFinite(minX) {
            SvgBounds(minX, minY, maxX, maxY, true)
        } else {
            SvgBounds(0.0, 0.0, 0.0, 0.0, false)
        }
    }

    internal func ToVectorPath(viewBoxX float64, viewBoxY float64, viewBoxWidth float64, viewBoxHeight float64) VectorPath {
        if Contours.Count == 0 { return VectorPath.Empty }
        return VectorPath.CreateNormalizedTrusted(
            Quadratics.ToArray(), Contours.ToArray(),
            viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight, nil, HasClosed
        )
    }

    shared {
        private func includeAxisBounds(s float64, c float64, e float64, ref minVal float64, ref maxVal float64) {
            minVal = Math.Min(minVal, Math.Min(s, e))
            maxVal = Math.Max(maxVal, Math.Max(s, e))
            let denom = s - 2.0 * c + e
            if denom == 0.0 { return }
            let t = (s - c) / denom
            if t <= 0.0 || t >= 1.0 || !Double.IsFinite(t) { return }
            let inv = 1.0 - t
            let v = inv * inv * s + 2.0 * inv * t * c + t * t * e
            minVal = Math.Min(minVal, v)
            maxVal = Math.Max(maxVal, v)
        }
    }
}

internal struct SvgScanner {
    private let text string
    private let lineInfo IXmlLineInfo?
    private let field string
    private var index int32

    internal init(text string, lineInfo IXmlLineInfo?, field string) {
        this.text = text
        this.lineInfo = lineInfo
        this.field = field
        index = 0
    }

    internal prop Position int32 -> index
    internal prop AtEnd bool -> index >= text.Length

    internal func SkipSeparators() {
        while index < text.Length && (char.IsWhiteSpace(text[index]) || text[index] == ',') {
            index++
        }
    }

    internal func TryReadCommandOrNumber(out token char, out tokenIsCommand bool) bool {
        SkipSeparators()
        if index >= text.Length {
            token = '\u0000'
            tokenIsCommand = false
            return false
        }
        if char.IsLetter(text[index]) {
            token = text[index]
            index++
            tokenIsCommand = true
            return true
        }
        token = '\u0000'
        tokenIsCommand = false
        return true
    }

    internal func TryReadNumber(out value float64, requireFloat32 bool = false) bool {
        SkipSeparators()
        if index >= text.Length {
            value = 0.0
            return false
        }
        value = ReadNumber(requireFloat32)
        return true
    }

    internal func ReadNumber(requireFloat32 bool = false) float64 {
        SkipSeparators()
        let start = index
        if index < text.Length && (text[index] is '+' or '-') { index++ }
        var digits = 0
        while index < text.Length && char.IsDigit(text[index]) {
            index++
            digits++
        }
        if index < text.Length && text[index] == '.' {
            index++
            while index < text.Length && char.IsDigit(text[index]) {
                index++
                digits++
            }
        }
        if digits == 0 {
            throw SvgParser.FailInfo(lineInfo, "$field contains an invalid number at offset $start")
        }
        if index < text.Length && (text[index] is 'e' or 'E') {
            index++
            if index < text.Length && (text[index] is '+' or '-') { index++ }
            var expDigits = 0
            while index < text.Length && char.IsDigit(text[index]) {
                index++
                expDigits++
            }
            if expDigits == 0 {
                throw SvgParser.FailInfo(lineInfo, "$field contains an invalid exponent")
            }
        }
        if !float64.TryParse(text.AsSpan(start, index - start), NumberStyles.Float, CultureInfo.InvariantCulture, out var result)
            || !Double.IsFinite(result) {
            throw SvgParser.FailInfo(lineInfo, "$field contains a non-finite number")
        }
        if requireFloat32 && (result < -float64(Single.MaxValue) || result > float64(Single.MaxValue)) {
            throw SvgParser.FailInfo(lineInfo, "$field number exceeds the float32 range")
        }
        return result
    }

    internal func TryReadTransformName(out name string) bool {
        SkipSeparators()
        if index >= text.Length {
            name = ""
            return false
        }
        let start = index
        while index < text.Length && char.IsLetter(text[index]) { index++ }
        if start == index || index >= text.Length || text[index] != '(' {
            throw SvgParser.FailInfo(lineInfo, "invalid transform list")
        }
        name = text.Substring(start, index - start).ToLowerInvariant()
        index++
        return true
    }

    internal func ReadTransformArguments(values List[float64]) {
        values.Clear()
        while true {
            SkipSeparators()
            if index >= text.Length { throw SvgParser.FailInfo(lineInfo, "unterminated transform") }
            if text[index] == ')' {
                index++
                return
            }
            values.Add(ReadNumber())
        }
    }

    internal func RequireEnd() {
        SkipSeparators()
        if index != text.Length { throw SvgParser.FailInfo(lineInfo, "invalid $field") }
    }
}
