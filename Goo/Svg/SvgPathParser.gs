package Goo

import System
import System.Xml

internal shared class SvgPathParser {
  internal func Parse(value string, info IXmlLineInfo?, allowEmpty bool = false) SvgPathData {
    var sc = SvgScanner(value, info, "path")
    try { return parseCore(ref sc, info, allowEmpty) }
    catch (err SvgParseException) {
      throw SvgParseException("character position ${sc.Position}: ${err.Message}", err)
    }
  }

  private func refl(has bool, prev SvgPoint, cur SvgPoint) SvgPoint ->
    has ? SvgPoint(2.0 * cur.X - prev.X, 2.0 * cur.Y - prev.Y) : cur

  private func parseCore(ref sc SvgScanner, info IXmlLineInfo?, allowEmpty bool) SvgPathData {
    let path = SvgPathData()
    var (cs, cur) = (-1, SvgPoint(0.0, 0.0))
    var (start, prevC, prevQ) = (cur, cur, cur)
    var (hasC, hasQ, cmd) = (false, false, '\u0000')
    while sc.TryReadCommandOrNumber(out var tok, out var isCmd) {
      if isCmd {
        cmd = tok
        if cmd is 'z' or 'Z' {
          if cs >= 0 {
            if cur != start { path.AddLine(cur, start) }
            path.FinishContour(cs, true)
            cs = -1
            cur = start
          }
          hasC = false
          hasQ = false
          continue
        }
        if cmd is not('m' or 'M' or 'l' or 'L' or 'h' or 'H' or 'v' or 'V'
          or 'c' or 'C' or 's' or 'S' or 'q' or 'Q' or 't' or 'T' or 'a' or 'A') {
          throw SvgParser.FailInfo(info, "unsupported path cmd '$cmd'")
        }
      } else if cmd is '\u0000' or 'z' or 'Z' {
        throw SvgParser.FailInfo(info, "missing path command")
      }
      if cmd is 'm' or 'M' {
        let pt = readPt(ref sc, info, cmd == 'm', cur)
        if cs >= 0 { path.FinishContour(cs, false) }
        cs = path.Quadratics.Count
        cur = pt
        start = pt
        hasC = false
        hasQ = false
        cmd = cmd == 'm' ? 'l' : 'L'
        continue
      }
      if cs < 0 { cs = path.Quadratics.Count }
      let rel = char.IsLower(cmd)
      switch char.ToLowerInvariant(cmd) {
        case 'l' or 'h' or 'v' {
          let pt = switch char.ToLowerInvariant(cmd) {
            case 'l': readPt(ref sc, info, rel, cur)
            case 'h': SvgPoint(rel ? cur.X + sc.ReadNumber(true) : sc.ReadNumber(true), cur.Y)
            default: SvgPoint(cur.X, rel ? cur.Y + sc.ReadNumber(true) : sc.ReadNumber(true))
          }
          path.AddLine(cur, pt)
          cur = pt
        }
        case 'c' or 's' {
          let c1 = (cmd is 'c' or 'C') ? readPt(ref sc, info, rel, cur) : refl(hasC, prevC, cur)
          let (c2, end) = (readPt(ref sc, info, rel, cur), readPt(ref sc, info, rel, cur))
          path.AddCubic(cur, c1, c2, end)
          prevC = c2
          cur = end
        }
        case 'q' or 't' {
          let ctrl = (cmd is 'q' or 'Q') ? readPt(ref sc, info, rel, cur) : refl(hasQ, prevQ, cur)
          let end = readPt(ref sc, info, rel, cur)
          path.AddQuadratic(cur, ctrl, end)
          prevQ = ctrl
          cur = end
        }
        case 'a' {
          let (rx, ry, rot) = (sc.ReadNumber(true), sc.ReadNumber(true), sc.ReadNumber(true))
          let (large, sweep) = (sc.ReadNumber(true), sc.ReadNumber(true))
          let end = readPt(ref sc, info, rel, cur)
          if large is not(0.0 or 1.0) || sweep is not(0.0 or 1.0) {
            throw SvgParser.FailInfo(info, "invalid arc flags")
          }
          addArc(path, cur, Math.Abs(rx), Math.Abs(ry), rot, large != 0.0, sweep != 0.0, end)
          cur = end
        }
      }
      hasC = cmd is 'c' or 'C' or 's' or 'S'
      hasQ = cmd is 'q' or 'Q' or 't' or 'T'
    }
    if cs >= 0 { path.FinishContour(cs, false) }
    if !allowEmpty && path.Contours.Count == 0 { throw SvgParser.FailInfo(info, "empty path") }
    return path
  }

  private func readPt(ref sc SvgScanner, info IXmlLineInfo?, rel bool, cur SvgPoint) SvgPoint {
    let (x, y) = (sc.ReadNumber(true), sc.ReadNumber(true))
    let res = rel ? SvgPoint(cur.X + x, cur.Y + y) : SvgPoint(x, y)
    if !res.IsFinite { throw SvgParser.FailInfo(info, "non-finite coord") }
    return res
  }

  private func addArc(path SvgPathData, a SvgPoint, radiusX float64, radiusY float64,
    rot float64, large bool, sweep bool, b SvgPoint) {
    if a == b { return }
    var (rx, ry) = (radiusX, radiusY)
    if rx == 0.0 || ry == 0.0 {
      path.AddLine(a, b)
      return
    }
    let ang = rot * Math.PI / 180.0
    let (cosA, sinA, dx, dy) = (Math.Cos(ang), Math.Sin(ang), (a.X - b.X) * 0.5, (a.Y - b.Y) * 0.5)
    let (xp, yp) = (cosA * dx + sinA * dy, -sinA * dx + cosA * dy)
    let lam = xp * xp / (rx * rx) + yp * yp / (ry * ry)
    if lam > 1.0 {
      let s = Math.Sqrt(lam)
      rx *= s
      ry *= s
    }
    let den = rx * rx * yp * yp + ry * ry * xp * xp
    let coef = den == 0.0 ? 0.0
      : (large == sweep ? -1.0 : 1.0) * Math.Sqrt(Math.Max(0.0, rx * rx * ry * ry - den) / den)
    let (cxp, cyp) = (coef * rx * yp / ry, coef * -ry * xp / rx)
    let (cx, cy) = (cosA * cxp - sinA * cyp + (a.X + b.X) * 0.5,
      sinA * cxp + cosA * cyp + (a.Y + b.Y) * 0.5)
    let (ux, uy, vx, vy) = ((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry)
    var (cur, dAng) = (Math.Atan2(uy, ux), Math.Atan2(ux * vy - uy * vx, ux * vx + uy * vy))
    if !sweep && dAng > 0.0 { dAng -= 2.0 * Math.PI }
    if sweep && dAng < 0.0 { dAng += 2.0 * Math.PI }
    let segs = Math.Max(1, int32(Math.Ceiling(Math.Abs(dAng) / (Math.PI * 0.5))))
    let (step, tan) = (dAng / float64(segs), 4.0 / 3.0 * Math.Tan(dAng / float64(segs) * 0.25))
    let ep = (t float64, k float64) -> {
      let (ca, sa) = (Math.Cos(t), Math.Sin(t))
      let (x, y) = (rx * ca - k * rx * sa, ry * sa + k * ry * ca)
      SvgPoint(cx + cosA * x - sinA * y, cy + sinA * x + cosA * y)
    }
    for _ in 0 ... segs {
      let next = cur + step
      path.AddCubic(ep(cur, 0.0), ep(cur, tan), ep(next, -tan), ep(next, 0.0))
      cur = next
    }
  }
}
