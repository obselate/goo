package Goo

import System
import System.Collections.Generic
import System.Globalization
import System.Xml

internal data struct SvgPoint(X float64, Y float64) {
  internal prop IsFinite bool -> Double.IsFinite(X) && Double.IsFinite(Y)
}

internal data struct SvgViewport(X float64, Y float64, Width float64, Height float64) {
  internal prop Diagonal float64 -> Math.Sqrt((Width * Width + Height * Height) * 0.5)
}

internal data struct SvgBounds(MinX float64, MinY float64, MaxX float64, MaxY float64, Valid bool) {
  shared { internal prop Empty SvgBounds -> SvgBounds(0.0, 0.0, 0.0, 0.0, false) }
  internal func Union(o SvgBounds) SvgBounds ->
    if !o.Valid { this } else if !Valid { o } else {
      SvgBounds(Math.Min(MinX, o.MinX), Math.Min(MinY, o.MinY),
        Math.Max(MaxX, o.MaxX), Math.Max(MaxY, o.MaxY), true)
    }
}

internal data struct SvgMatrix(A float64, B float64, C float64, D float64, E float64, F float64) {
  shared {
    internal prop Identity SvgMatrix -> SvgMatrix(1.0, 0.0, 0.0, 1.0, 0.0, 0.0)
    internal func Translate(x float64, y float64) SvgMatrix -> SvgMatrix(1.0, 0.0, 0.0, 1.0, x, y)
  }
  internal prop IsIdentity bool -> A == 1.0 && B == 0.0 && C == 0.0 && D == 1.0 && E == 0.0 && F == 0.0
  internal func Apply(p SvgPoint) SvgPoint -> SvgPoint(A * p.X + C * p.Y + E, B * p.X + D * p.Y + F)
  internal func Apply(x float32, y float32) SvgPoint -> Apply(SvgPoint(float64(x), float64(y)))
}

func (l SvgMatrix) operator * (r SvgMatrix) SvgMatrix -> SvgMatrix(
  l.A * r.A + l.C * r.B, l.B * r.A + l.D * r.B, l.A * r.C + l.C * r.D,
  l.B * r.C + l.D * r.D, l.A * r.E + l.C * r.F + l.E, l.B * r.E + l.D * r.F + l.F
)

internal sealed class SvgPathData {
  internal let Quadratics List[PathQuadratic] = List[PathQuadratic]()
  internal let Contours List[PathContour] = List[PathContour]()
  internal var HasClosed bool
  internal prop IsEmpty bool -> Contours.Count == 0
  internal prop CurveCount int32 -> Quadratics.Count

  private func lineQ(x0 float32, y0 float32, x1 float32, y1 float32) PathQuadratic ->
    PathQuadratic(x0, y0, (x0 + x1) * 0.5F, (y0 + y1) * 0.5F, x1, y1)

  internal func AddLine(a SvgPoint, b SvgPoint) ->
    addCurve(lineQ(float32(a.X), float32(a.Y), float32(b.X), float32(b.Y)))

  internal func AddQuadratic(a SvgPoint, c SvgPoint, b SvgPoint) {
    let (x0, y0, x1, y1) = (float32(a.X), float32(a.Y), float32(b.X), float32(b.Y))
    let lin = PathCurves.IsLinearQuadratic(a.X, a.Y, c.X, c.Y, b.X, b.Y)
    addCurve(PathQuadratic(x0, y0, lin ? (x0 + x1) * 0.5F : float32(c.X),
      lin ? (y0 + y1) * 0.5F : float32(c.Y), x1, y1))
  }

  internal func AddCubic(p0 SvgPoint, p1 SvgPoint, p2 SvgPoint, p3 SvgPoint, depth int32 = 0) {
    let c = SvgPoint((3.0 * (p1.X + p2.X) - p0.X - p3.X) * 0.25, (3.0 * (p1.Y + p2.Y) - p0.Y - p3.Y) * 0.25)
    let (dx, dy) = (p3.X - 3.0 * p2.X + 3.0 * p1.X - p0.X, p3.Y - 3.0 * p2.Y + 3.0 * p1.Y - p0.Y)
    let err = Math.Sqrt(dx * dx + dy * dy) * Math.Sqrt(3.0) / 36.0
    if !c.IsFinite || !Double.IsFinite(err) { throw SvgParseException("non-finite cubic") }
    if err <= 0.0001 || depth >= 10 {
      AddQuadratic(p0, c, p3)
      return
    }
    let (p01, p12, p23) = (mid(p0, p1), mid(p1, p2), mid(p2, p3))
    let (p012, p123) = (mid(p01, p12), mid(p12, p23))
    let m = mid(p012, p123)
    AddCubic(p0, p01, p012, m, depth + 1)
    AddCubic(m, p123, p23, p3, depth + 1)
  }

  private func addCurve(c PathQuadratic) {
    if !Single.IsFinite(c.X0) || !Single.IsFinite(c.Y0) || !Single.IsFinite(c.CX)
      || !Single.IsFinite(c.CY) || !Single.IsFinite(c.X1) || !Single.IsFinite(c.Y1) {
      throw SvgParseException("non-finite path")
    }
    if Quadratics.Count >= SvgParser.MaxCurves {
      throw SvgParseException("curve count exceeds ${SvgParser.MaxCurves}")
    }
    Quadratics.Add(c)
  }

  internal func FinishContour(start int32, closed bool) {
    if Quadratics.Count <= start { return }
    if closed {
      let (f, l) = (Quadratics[start], Quadratics[Quadratics.Count - 1])
      if l.X1 != f.X0 || l.Y1 != f.Y0 { Quadratics.Add(lineQ(l.X1, l.Y1, f.X0, f.Y0)) }
      HasClosed = true
    }
    Contours.Add(PathContour(start, Quadratics.Count, closed))
  }

  internal func AppendTransformed(other SvgPathData, t SvgMatrix) {
    let (baseIdx, id) = (Quadratics.Count, t.IsIdentity)
    for q in other.Quadratics {
      if id { Quadratics.Add(q) }
      else {
        let (p0, pc, p1) = (t.Apply(q.X0, q.Y0), t.Apply(q.CX, q.CY), t.Apply(q.X1, q.Y1))
        Quadratics.Add(PathQuadratic(float32(p0.X), float32(p0.Y),
          float32(pc.X), float32(pc.Y), float32(p1.X), float32(p1.Y)))
      }
    }
    for c in other.Contours {
      if c.Closed { HasClosed = true }
      Contours.Add(PathContour(baseIdx + c.Start, baseIdx + c.End, c.Closed))
    }
  }

  internal func Bounds() SvgBounds {
    if Quadratics.Count == 0 { return SvgBounds.Empty }
    var (mnX, mnY, mxX, mxY) = (Single.PositiveInfinity, Single.PositiveInfinity,
      Single.NegativeInfinity, Single.NegativeInfinity)
    for q in Quadratics {
      let bx = PathCurves.QuadBounds(q.X0, q.CX, q.X1)
      let by = PathCurves.QuadBounds(q.Y0, q.CY, q.Y1)
      mnX = MathF.Min(mnX, bx.X)
      mxX = MathF.Max(mxX, bx.Y)
      mnY = MathF.Min(mnY, by.X)
      mxY = MathF.Max(mxY, by.Y)
    }
    return Single.IsFinite(mnX) ? SvgBounds(mnX, mnY, mxX, mxY, true) : SvgBounds.Empty
  }

  internal func ToVectorPath(x float64, y float64, w float64, h float64) VectorPath ->
    Contours.Count == 0 ? VectorPath.Empty
      : VectorPath.CreateNormalizedTrusted(Quadratics.ToArray(), Contours.ToArray(), x, y, w, h, nil, HasClosed)

  shared {
    private func mid(a SvgPoint, b SvgPoint) SvgPoint -> SvgPoint((a.X + b.X) * 0.5, (a.Y + b.Y) * 0.5)
  }
}

internal struct SvgScanner {
  private let text string
  private let info IXmlLineInfo?
  private let field string
  private var index int32
  internal prop Position int32 -> index

  internal init(text string, lineInfo IXmlLineInfo?, field string) {
    this.text = text
    info = lineInfo
    this.field = field
  }

  private func skipSep() {
    while index < text.Length && (char.IsWhiteSpace(text[index]) || text[index] == ',') { index++ }
  }

  private func digits() int32 {
    let s = index
    while index < text.Length && char.IsDigit(text[index]) { index++ }
    return index - s
  }

  internal func TryReadCommandOrNumber(out tok char, out isCmd bool) bool {
    skipSep()
    tok = '\u0000'
    isCmd = false
    if index >= text.Length { return false }
    if char.IsLetter(text[index]) {
      tok = text[index++]
      isCmd = true
    }
    return true
  }

  internal func TryReadNumber(out val float64, f32 bool = false) bool {
    skipSep()
    val = 0.0
    if index >= text.Length { return false }
    val = ReadNumber(f32)
    return true
  }

  internal func ReadNumber(f32 bool = false) float64 {
    skipSep()
    let start = index
    if index < text.Length && (text[index] is '+' or '-') { index++ }
    var d = digits()
    if index < text.Length && text[index] == '.' {
      index++
      d += digits()
    }
    if d == 0 { throw SvgParser.FailInfo(info, "$field invalid number at $start") }
    if index < text.Length && (text[index] is 'e' or 'E') {
      index++
      if index < text.Length && (text[index] is '+' or '-') { index++ }
      if digits() == 0 { throw SvgParser.FailInfo(info, "$field invalid exponent") }
    }
    let sp = text.AsSpan(start, index - start)
    if !float64.TryParse(sp, NumberStyles.Float, CultureInfo.InvariantCulture, out var res)
      || !Double.IsFinite(res) { throw SvgParser.FailInfo(info, "$field non-finite") }
    if f32 && Math.Abs(res) > float64(Single.MaxValue) {
      throw SvgParser.FailInfo(info, "$field exceeds float32")
    }
    return res
  }

  internal func TryReadTransformName(out name string) bool {
    skipSep()
    name = ""
    if index >= text.Length { return false }
    let start = index
    while index < text.Length && char.IsLetter(text[index]) { index++ }
    if start == index || index >= text.Length || text[index] != '(' {
      throw SvgParser.FailInfo(info, "invalid transform")
    }
    name = text.Substring(start, index - start).ToLowerInvariant()
    index++
    return true
  }

  internal func ReadTransformArguments(vals List[float64]) {
    vals.Clear()
    while true {
      skipSep()
      if index >= text.Length { throw SvgParser.FailInfo(info, "unterminated transform") }
      if text[index] == ')' {
        index++
        return
      }
      vals.Add(ReadNumber())
    }
  }

  internal func RequireEnd() {
    skipSep()
    if index != text.Length { throw SvgParser.FailInfo(info, "invalid $field") }
  }
}
