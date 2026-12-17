package Goo

import System
import System.Numerics

private data struct SwCurve(Start Vector2, Control Vector2, Finish Vector2) { }
private data struct SwRoots(First float32, Second float32, Code uint32) { }

private struct SwPathRay {
  internal var Value float32
  internal var Weight float32
  internal var Count int32
  internal var Parity int32
}

private data struct SwPathMaskKey(Id uint64, Rev uint64, FillRule uint32, Mat Matrix3x2,
  Phase Vector2, Start Vector2, W int32, H int32, Stroke PathStrokeStyle, DashRev uint64, Dpi Vector2) { }

private data struct SwShapeShadowKey(Id uint64, Rev uint64, FillRule uint32, Stroke PathStrokeStyle,
  DashRev uint64, Dpi Vector2, Path Matrix3x2, Mask Matrix3x2, MaskSz Vector2, Draw Matrix3x2,
  DrawSz Vector2, W int32, H int32, Offset Vector2, Spread float32, Blur float32, Inset bool) { }

private data struct SwPathMask(Width int32, Height int32, Pixels []uint8) { }
private data struct SwPlacement(Mask SwPathMask, Left int32, Top int32, Supported bool) { }

private sealed class SwPathCov {
  private let words []uint32
  private let hCount int32
  private let vCount int32
  private let vBands int32
  private let hIdx int32
  private let vIdx int32
  private let curves int32
  private let curveCount int32
  private let orig Vector2
  private let ext Vector2
  private let px Vector2
  private let evenOdd bool
  private let fwdDist []float32
  private let revDist []float32
  private let style PathStrokeStyle
  private let strokeMat Matrix3x2
  private let halfW float32
  private let measured bool
  private let dashes []float32
  private let dashOff float32
  private let dashTotal float32
  private let cand []float32 = [7]float32
  private let parts []float32 = [4]float32
  private var candCnt int32
  private var candNorm uint32
  private var metrics []float32 = Array.Empty[float32]()
  private var locMetrics int32
  private var metricSc float32
  private var trimS float32
  private var trimE float32
  internal let Valid bool

  internal init(enc PathBandEncoding, fillRule uint32, mat Matrix3x2, stroke PathStrokeStyle, dpi Vector2) {
    words = enc.Words
    hCount = enc.HorizontalBandCount
    vCount = enc.VerticalBandCount
    vBands = 12 + hCount * 8
    hIdx = vBands + vCount * 8
    vIdx = hIdx + enc.HorizontalCurveIndexCount
    curves = vIdx + enc.VerticalCurveIndexCount
    curveCount = int32(enc.Header.CurveCount)
    let minP = Vector2(enc.MinimumX, enc.MinimumY)
    orig = stroke.Width > 0.0F ? Vector2.Zero : minP
    ext = Vector2(enc.MaximumX, enc.MaximumY) - minP
    px = Vector2.Max(Vector2(Vector2(mat.M11, mat.M12).Length(),
      Vector2(mat.M21, mat.M22).Length()), Vector2(1.0F / 65536.0F))
    evenOdd = fillRule == 1u
    Valid = hCount > 0 && vCount > 0 && curveCount > 0 && (enc.FillRuleMask & (evenOdd ? 2u : 1u)) != 0u
    fwdDist = evenOdd ? [curveCount * 2]float32 : Array.Empty[float32]()
    revDist = evenOdd ? [curveCount * 2]float32 : Array.Empty[float32]()
    style = stroke
    strokeMat = Matrix3x2(mat.M11 / dpi.X, mat.M12 / dpi.Y, mat.M21 / dpi.X, mat.M22 / dpi.Y, 0.0F, 0.0F)
    halfW = stroke.Width * 0.5F
    let n = stroke.Dashes?.Intervals.Count ?? 0
    measured = stroke.Width > 0.0F && (n > 0 || stroke.Start != 0.0F || stroke.End != 1.0F)
    dashes = n > 0 ? [n]float32 : Array.Empty[float32]()
    dashOff = float32(stroke.Dashes?.Offset ?? 0.0)
    for i in 0 ... n {
      dashes[i] = float32(stroke.Dashes!!.Intervals[i])
      dashTotal += dashes[i]
    }
    if Valid && measured { PrepMetrics() }
  }

  internal func Fill(pt Vector2) float32 {
    let m = Vector2.One / px
    if pt.X < -m.X || pt.Y < -m.Y || pt.X > ext.X + m.X || pt.Y > ext.Y + m.Y { return 0.0F }
    let hb = BandAt(pt.Y, false, 0.0F)
    let vb = BandAt(pt.X, true, 0.0F)
    if OutBand(pt.X, m.X, hb, false) && OutBand(pt.Y, m.Y, vb, true) { return 0.0F }
    return CombineSlug(AxisCov(pt, hb, false), AxisCov(pt, vb, true))
  }

  private func FW(i int32) float32 -> BitConverter.UInt32BitsToSingle(words[i])
  private func Pt(o int32) Vector2 -> Vector2(FW(o), FW(o + 1)) - orig
  private func CurveAt(i int32) SwCurve ->
    SwCurve(Pt(curves + i * 8), Pt(curves + i * 8 + 2), Pt(curves + i * 8 + 4))
  private func ToStroke(p Vector2, pt Vector2) Vector2 -> Vector2.TransformNormal(p - pt, strokeMat)
  private func ToCurve(c SwCurve, pt Vector2) SwCurve ->
    SwCurve(ToStroke(c.Start, pt), ToStroke(c.Control, pt), ToStroke(c.Finish, pt))

  private func BandAt(coord float32, v bool, off float32) int32 {
    let start = v ? vBands : 12
    var lo = 0
    var hi = v ? vCount : hCount
    while lo < hi {
      let mid = lo + (hi - lo) / 2
      if FW(start + mid * 8 + 1) - Axis(orig, v) - coord >= off { hi = mid } else { lo = mid + 1 }
    }
    return start + Math.Min(lo, (v ? vCount : hCount) - 1) * 8
  }

  private func OutBand(coord float32, margin float32, band int32, v bool) bool {
    if words[band + 4] == 0u { return true }
    let idx = v ? vIdx : hIdx
    let f = CurveAt(int32(words[idx + int32(words[band + 3])]))
    let l = CurveAt(int32(words[idx + int32(words[band + 5])]))
    return coord < Min3(Ray(f.Start, v), Ray(f.Control, v), Ray(f.Finish, v)) - margin
      || coord > Max3(Ray(l.Start, v), Ray(l.Control, v), Ray(l.Finish, v)) + margin
  }

  private func AxisCov(pt Vector2, band int32, v bool) Vector2 {
    let coord = Axis(pt, v)
    let tol = MathF.Min(MathF.Max(1e-7F, MathF.Max(MathF.Abs(coord), Axis(ext, v)) * 1e-6F),
      1.0F / (2048.0F * Axis(px, v)))
    let c = AxisCovAt(pt, band, v, 0.0F, tol, out var ep)
    if !ep { return c }
    let m = tol * 2.0F
    let lo = AxisCovAt(pt, BandAt(coord, v, -m), v, -m, tol, out ep)
    let hi = AxisCovAt(pt, BandAt(coord, v, m), v, m, tol, out ep)
    return Vector2((lo.X + hi.X) * 0.5F, MathF.Max(lo.Y, hi.Y))
  }

  private func AxisCovAt(pt Vector2, band int32, v bool, off float32, tol float32, out ep bool) Vector2 {
    ep = false
    let fwd = Ray(pt, v) < FW(band + 2) - Ray(orig, v)
    let rpx = Ray(px, v)
    var pos = SwPathRay{}
    var neg = SwPathRay{}
    AccumBand(pt, v, evenOdd || fwd ? band + 3 : band + 5, off, tol, rpx, false, ref pos, ref neg, ref ep)
    if evenOdd {
      FinishParity(fwdDist, ref pos)
      if neg.Count > 32 {
        neg = SwPathRay{Parity: neg.Parity}
        var ign = false
        AccumBand(pt, v, band + 5, off, tol, rpx, true, ref pos, ref neg, ref ign)
      }
      FinishParity(revDist, ref neg)
    }
    let pick = pos.Weight > neg.Weight || (pos.Weight == neg.Weight
      && (MathF.Abs(pos.Value) > MathF.Abs(neg.Value)
        || (MathF.Abs(pos.Value) == MathF.Abs(neg.Value) && fwd)))
    return pick ? Vector2(pos.Value, pos.Weight) : Vector2(-neg.Value, neg.Weight)
  }

  private func AccumBand(pt Vector2, v bool, side int32, off float32, tol float32, rpx float32,
    over bool, ref pos SwPathRay, ref neg SwPathRay, ref ep bool) {
    let start = (v ? vIdx : hIdx) + int32(words[side])
    for idx in start ... (start + int32(words[side + 1])) {
      let c = CurveAt(int32(words[idx]))
      let a = Axis(c.Control, v) - Axis(c.Start, v)
      let b = Axis(c.Finish, v) - Axis(c.Control, v)
      let dTol = MathF.Max(1e-7F, MathF.Max(MathF.Abs(a), MathF.Abs(b)) * 1e-6F)
      let n0 = NearEp(c.Start - pt, v, rpx, tol)
      let n1 = NearEp(c.Finish - pt, v, rpx, tol)
      let t0 = MathF.Abs(a * 2.0F) <= dTol
      let t1 = MathF.Abs(b * 2.0F) <= dTol
      let tan = (n0 && t0) || (n1 && t1)
      if !over && off == 0.0F && ((n0 && !t0) || (n1 && !t1)) { ep = true }
      let roots = SolveRoots(c, pt, v, off)
      for slot in 0 ... 2 {
        if (roots.Code & (1u << (8 * slot))) == 0u { continue }
        let root = slot == 0 ? roots.First : roots.Second
        if !Single.IsFinite(root) { continue }
        let t = Sat(root)
        var dir = 2.0F * ((1.0F - t) * a + t * b)
        if MathF.Abs(dir) <= dTol && t >= 1.0F { dir = 2.0F * (0.0001F * a + 0.9999F * b) }
        if MathF.Abs(dir) <= dTol { continue }
        let dist = Ray(EvalPt(c, t) - pt, v) * rpx
        if !Single.IsFinite(dist) { continue }
        let w = tan ? 0.0F : Sat(1.0F - MathF.Abs(dist) * 2.0F)
        if over { AddParity(-dist, w, revDist, false, ref neg) }
        else if evenOdd {
          AddParity(dist, w, fwdDist, true, ref pos)
          AddParity(-dist, w, revDist, true, ref neg)
        } else {
          let s = (v ? dir < 0.0F : dir > 0.0F) ? 1.0F : -1.0F
          AddSigned(dist, w, s, ref pos)
          AddSigned(-dist, w, s, ref neg)
        }
      }
    }
  }

  private func PrepMetrics() {
    let m = strokeMat
    let xx = float64(m.M11) * m.M11 + float64(m.M12) * m.M12
    let yy = float64(m.M21) * m.M21 + float64(m.M22) * m.M22
    if xx == yy && float64(m.M11) * m.M21 + float64(m.M12) * m.M22 == 0.0 {
      locMetrics = int32(words[7]) + 1
      metricSc = float32(Math.Sqrt(xx)) * FW(locMetrics - 1)
    } else {
      metrics = [curveCount * 2 + 1]float32
      var prefix = 0.0F
      for i in 0 ... curveCount {
        metrics[i * 2] = prefix
        if (words[curves + i * 8 + 6] & 8u) != 0u { continue }
        let c = CurveAt(i)
        let ctl = ToStroke(c.Control, c.Start)
        let fin = ToStroke(c.Finish, c.Start)
        let len = float32(PathCurves.QuadraticArcLength(0.0, 0.0, ctl.X, ctl.Y, fin.X, fin.Y))
        metrics[i * 2 + 1] = len
        prefix += len
      }
      metrics[curveCount * 2] = prefix
    }
    let total = Metric(curveCount * 2)
    trimS = style.Start * total
    trimE = style.End * total
  }

  private func Metric(i int32) float32 ->
    !measured ? 0.0F : (locMetrics != 0 ? FW(locMetrics + i) * metricSc : metrics[i])

  internal func Stroke(pt Vector2, dx Vector2, dy Vector2, win Vector2) float32 {
    let b0 = BandAt(pt.Y - win.Y, false, 0.0F)
    let b1 = BandAt(pt.Y + win.Y, false, 0.0F)
    var cov = 0u
    for bi in 0 ... ((b1 - b0) / 8 + 1) {
      let band = b0 + bi * 8
      if FW(band + 1) < pt.Y - win.Y || FW(band) > pt.Y + win.Y { continue }
      let start = hIdx + int32(words[band + 3])
      for off in start ... (start + int32(words[band + 4])) {
        let idx = int32(words[off])
        let c = CurveAt(idx)
        if bi > 0 && MinY(c) <= FW(band - 7) { continue }
        if pt.X < Min3(c.Start.X, c.Control.X, c.Finish.X) - win.X
          || pt.X > Max3(c.Start.X, c.Control.X, c.Finish.X) + win.X { continue }
        for s in 0 ... 8 {
          let bit = 1u << s
          if (cov & bit) != 0u { continue }
          let p = pt + dx * ((float32(s & 3) + 0.5F) * 0.25F - 0.5F)
            + dy * ((float32(s >> 2) + 0.5F) * 0.5F - 0.5F)
          if HitCurve(idx, c, p) { cov |= bit }
        }
        if cov == 255u { return 1.0F }
      }
    }
    return float32(BitOperations.PopCount(cov)) * 0.125F
  }

  private func HitCurve(idx int32, c SwCurve, pt Vector2) bool {
    let cw = curves + idx * 8
    let flags = words[cw + 6]
    if (flags & 8u) != 0u { return false }
    let first = Math.Min(int32(words[cw + 7]), curveCount - 1)
    let last = Math.Min(int32(flags >> 4), curveCount - 1)
    let pre = Metric(idx * 2)
    let tot = Metric(idx * 2 + 1)
    let cS = Metric(first * 2)
    let cE = Metric(last * 2) + Metric(last * 2 + 1)
    let dStart = MathF.Max(cS, trimS)
    let loD = MathF.Max(trimS - pre, 0.0F)
    let hiD = MathF.Min(trimE - pre, tot)
    if hiD < loD || (hiD == loD && tot > 0.0F) { return false }
    var closed = (flags & 4u) != 0u && trimS <= cS && trimE >= cE
    if closed && c.Start == c.Control && c.Start == c.Finish {
      let loc = int32(words[7]) + 1
      closed = FW(loc + first * 2) != FW(loc + (last + 1) * 2)
    }
    let sc = ToCurve(c, pt)
    let lo = measured ? Param(sc, loD, tot) : 0.0F
    let hi = measured ? Param(sc, hiD, tot) : 1.0F
    FindCands(sc, lo, hi)
    for slot in 0 ... candCnt {
      let t = cand[slot]
      let body = (candNorm & (1u << slot)) != 0u && EvalPt(sc, t).LengthSquared() <= halfW * halfW
      if !measured {
        if body { return true }
        continue
      }
      let d = Len(sc, t)
      let on = Dash(pre + d - dStart, false, out var prev, out var next, out var pDot, out var nDot)
      if on && body { return true }
      if (!on && style.Cap != StrokeCap.Butt) || style.Cap == StrokeCap.Square {
        if (d - prev > 0.0F || idx == first) && DashCap(sc, d - prev, tot, on, pDot, loD, hiD) { return true }
        if (d + next < tot || idx == last) && DashCap(sc, d + next, tot, !on, nDot, loD, hiD) { return true }
      }
    }
    let loA = pre + loD - dStart
    let hiA = pre + hiD - dStart
    let loAfter = DashOn(loA, false)
    let hiBefore = DashOn(hiA, true)
    let sCap = loD > 0.0F || (idx == first && !closed)
      || (measured && trimS == pre && !(closed && idx == first)) || (loAfter && !DashOn(loA, true))
    let eCap = hiD < tot || (idx == last && !closed)
      || (measured && trimE == pre + tot && !(closed && idx == last)) || (hiBefore && !DashOn(hiA, false))
    if sCap && loAfter && Cap(EvalPt(sc, lo), -Tan(sc, lo)) { return true }
    if eCap && hiBefore && Cap(EvalPt(sc, hi), Tan(sc, hi)) { return true }
    let closing = idx == last
    if hi != 1.0F || (closing && !closed) || (measured && !closing && trimE <= pre + tot)
      || !hiBefore || !DashOn(closing ? 0.0F : hiA, false) { return false }
    return Join(sc.Finish, Tan(sc, 1.0F), Tan(ToCurve(CurveAt(closing ? first : idx + 1), pt), 0.0F))
  }

  private func DashOn(dist float32, before bool) bool -> Dash(dist, before, out _, out _, out _, out _)

  private func DashCap(sc SwCurve, dist float32, tot float32, start bool,
    dot bool, lo float32, hi float32) bool {
    if dist < lo || dist > hi { return false }
    let t = Param(sc, dist, tot)
    let pt = EvalPt(sc, t)
    let tan = Tan(sc, t) * (start ? -1.0F : 1.0F)
    return Cap(pt, tan) || (dot && Cap(pt, -tan))
  }

  private func Dash(dist float32, before bool, out prev float32, out next float32,
    out pDot bool, out nDot bool) bool {
    prev = 0.0F
    next = 0.0F
    pDot = false
    nDot = false
    if dashTotal <= 0.0F { return true }
    var ph = dist + dashOff - MathF.Floor((dist + dashOff) / dashTotal) * dashTotal
    if before && ph == 0.0F { ph = dashTotal }
    var cur = 0.0F
    for i in 0 ... dashes.Length {
      let end = cur + dashes[i]
      if before ? ph > cur && ph <= end : ph >= cur && ph < end {
        prev = ph - cur
        next = end - ph
        if (i & 1) == 0 { return true }
        pDot = dashes[(i + dashes.Length - 1) % dashes.Length] == 0.0F
        nDot = dashes[(i + 1) % dashes.Length] == 0.0F
        return false
      }
      cur = end
    }
    return false
  }

  private func Cap(c Vector2, outw Vector2) bool {
    let along = Vector2.Dot(-c, outw)
    if along < 0.0F { return false }
    if style.Cap == StrokeCap.Round { return c.LengthSquared() <= halfW * halfW }
    return style.Cap == StrokeCap.Square && along <= halfW && MathF.Abs(Cross(outw, c)) <= halfW
  }

  private func Join(c Vector2, before Vector2, after Vector2) bool {
    let turn = Cross(before, after)
    let r2 = halfW * halfW
    if MathF.Abs(turn) < 1e-7F {
      return Vector2.Dot(before, after) < 0.0F && style.Join == StrokeJoin.Round
        && Vector2.Dot(-c, before) >= 0.0F && c.LengthSquared() <= r2
    }
    let s = float32(MathF.Sign(turn))
    let n0 = Vector2(before.Y, -before.X) * s
    let n1 = Vector2(after.Y, -after.X) * s
    if style.Join == StrokeJoin.Round {
      return c.LengthSquared() <= r2 && Cross(n0, -c) * turn >= 0.0F && Cross(-c, n1) * turn >= 0.0F
    }
    let p0 = c + n0 * halfW
    let p1 = c + n1 * halfW
    let den = 1.0F + Vector2.Dot(n0, n1)
    if style.Join == StrokeJoin.Miter && den > 1e-10F {
      let m = (n0 + n1) * halfW / den
      if m.Length() <= halfW * style.MiterLimit { return Tri(c, p0, c + m) || Tri(c, c + m, p1) }
    }
    return Tri(c, p0, p1)
  }

  private func AddCand(v float32, norm bool) {
    if norm { candNorm |= 1u << candCnt }
    cand[candCnt] = v
    candCnt++
  }

  private func FindCands(sc SwCurve, lo float32, hi float32) {
    let s = MathF.Max(Max3(MaxAbs(sc.Start), MaxAbs(sc.Control), MaxAbs(sc.Finish)), 1e-20F)
    let a = sc.Start / s
    let lin = 2.0F * (sc.Control / s - a)
    let quad = a - 2.0F * (sc.Control / s) + sc.Finish / s
    var v = Vector4(2.0F * quad.LengthSquared(), 3.0F * Vector2.Dot(lin, quad),
      lin.LengthSquared() + 2.0F * Vector2.Dot(a, quad), Vector2.Dot(a, lin))
    v /= MathF.Max(Max4(Vector4.Abs(v)), 1e-30F)
    candCnt = 0
    candNorm = 0u
    AddCand(lo, false)
    AddCand(hi, false)
    if MathF.Abs(v.X) < 1e-7F {
      if MathF.Abs(v.Y) < 1e-7F {
        let r = MathF.Abs(v.Z) > 1e-20F ? -v.W / v.Z : -1.0F
        if r >= lo && r <= hi { AddCand(r, true) }
      } else if SolveQuad(v.Y, v.Z, v.W, out var r0, out var r1) {
        if r0 >= lo && r0 <= hi { AddCand(r0, true) }
        if r1 >= lo && r1 <= hi { AddCand(r1, true) }
      }
      return
    }
    var pCnt = 1
    parts[0] = lo
    if SolveQuad(3.0F * v.X, 2.0F * v.Y, v.Z, out var r0, out var r1) {
      for k in 0 ... 2 {
        let r = k == 0 ? r0 : r1
        if r <= lo || r >= hi { continue }
        parts[pCnt] = r
        pCnt++
        AddCand(r, false)
      }
    }
    parts[pCnt] = hi
    for i in 1 ... (pCnt + 1) {
      var l = parts[i - 1]
      var r = parts[i]
      var lv = Poly(v, l)
      if lv * Poly(v, r) > 0.0F { continue }
      for step in 0 ... 24 {
        let mid = (l + r) * 0.5F
        let mv = Poly(v, mid)
        if lv * mv <= 0.0F { r = mid } else {
          l = mid
          lv = mv
        }
      }
      AddCand((l + r) * 0.5F, true)
    }
  }
}

private func Axis(p Vector2, v bool) float32 -> v ? p.X : p.Y
private func Ray(p Vector2, v bool) float32 -> v ? p.Y : p.X
private func Cross(a Vector2, b Vector2) float32 -> a.X * b.Y - a.Y * b.X
private func MaxAbs(v Vector2) float32 -> MathF.Max(MathF.Abs(v.X), MathF.Abs(v.Y))
private func Poly(v Vector4, t float32) float32 -> ((v.X * t + v.Y) * t + v.Z) * t + v.W
private func EvalPt(c SwCurve, t float32) Vector2 ->
  (1.0F - t) * (1.0F - t) * c.Start + 2.0F * (1.0F - t) * t * c.Control + t * t * c.Finish
private func NearEp(d Vector2, v bool, px float32, tol float32) bool ->
  MathF.Abs(Axis(d, v)) <= tol && MathF.Abs(Ray(d, v)) * px <= 0.5F

private func Tri(a Vector2, b Vector2, c Vector2) bool {
  if MathF.Abs(Cross(b - a, c - a)) < 1e-20F { return false }
  let d = Vector3(Cross(b - a, -a), Cross(c - b, -b), Cross(a - c, -c))
  return (d.X >= 0.0F && d.Y >= 0.0F && d.Z >= 0.0F) || (d.X <= 0.0F && d.Y <= 0.0F && d.Z <= 0.0F)
}

private func AddSigned(d float32, w float32, s float32, ref ray SwPathRay) {
  if d < -0.5F { return }
  ray.Value += s * Sat(d + 0.5F)
  ray.Weight = MathF.Max(ray.Weight, w)
}

private func AddParity(d float32, w float32, vals []float32, flip bool, ref ray SwPathRay) {
  if d < -0.5F || (!flip && d >= 0.5F) { return }
  ray.Weight = MathF.Max(ray.Weight, w)
  if flip { ray.Parity ^= 1 }
  if d < 0.5F {
    vals[ray.Count] = d
    ray.Count++
  }
}

private func FinishParity(vals []float32, ref ray SwPathRay) {
  if ray.Count > 1 { Array.Sort(vals, 0, ray.Count) }
  for i in 0 ... ray.Count {
    let a = Sat(vals[i] + 0.5F)
    ray.Value += (i & 1) == 0 ? a : -a
  }
  if (ray.Parity ^ (ray.Count & 1)) != 0 { ray.Value += (ray.Count & 1) == 0 ? 1.0F : -1.0F }
}

private func SolveRoots(c SwCurve, p Vector2, v bool, off float32) SwRoots {
  let y0 = Axis(c.Start - p, v) - off
  let y1 = Axis(c.Control - p, v) - off
  let y2 = Axis(c.Finish - p, v) - off
  let code = CurveCode(y0, y1, y2)
  if code == 0u { return SwRoots{} }
  let a = y0 - 2.0F * y1 + y2
  let b = y0 - y1
  let tol = MathF.Max(1e-7F, Max3(MathF.Abs(y0), MathF.Abs(2.0F * b), MathF.Abs(a)) * 1e-6F)
  if MathF.Abs(a) <= tol {
    return MathF.Abs(b) <= tol ? SwRoots{} : SwRoots(0.5F * y0 / b, 0.5F * y0 / b, code)
  }
  let disc = b * b - a * y0
  if disc < 0.0F { return SwRoots{} }
  let q = b + (b < 0.0F ? -MathF.Sqrt(disc) : MathF.Sqrt(disc))
  let near = q == 0.0F ? 0.0F : y0 / q
  return b < 0.0F ? SwRoots(q / a, near, code) : SwRoots(near, q / a, code)
}

private func SolveQuad(a float32, b float32, c float32, out r0 float32, out r1 float32) bool {
  r0 = 0.0F
  r1 = 0.0F
  let disc = b * b - 4.0F * a * c
  if disc < 0.0F { return false }
  let q = -0.5F * (b + (b < 0.0F ? -MathF.Sqrt(disc) : MathF.Sqrt(disc)))
  let f = q / a
  let s = q == 0.0F ? 0.0F : c / q
  r0 = MathF.Min(f, s)
  r1 = MathF.Max(f, s)
  return true
}

private func MinY(c SwCurve) float32 {
  let m = MathF.Min(c.Start.Y, c.Finish.Y)
  let d = c.Start.Y - 2.0F * c.Control.Y + c.Finish.Y
  let t = MathF.Abs(d) > 1e-20F ? (c.Start.Y - c.Control.Y) / d : -1.0F
  return t > 0.0F && t < 1.0F ? MathF.Min(m, EvalPt(c, t).Y) : m
}

private func Tan(c SwCurve, t float32) Vector2 {
  var tan = c.Control - c.Start + (c.Finish - 2.0F * c.Control + c.Start) * t
  if tan.LengthSquared() < 1e-20F { tan = c.Finish - c.Start }
  return tan.LengthSquared() < 1e-20F ? Vector2.UnitX : tan / MathF.Max(tan.Length(), 1e-20F)
}

private func Len(c SwCurve, t float32) float32 {
  let q1 = Vector2.Lerp(c.Start, c.Control, t)
  let q2 = EvalPt(c, t)
  return float32(PathCurves.QuadraticArcLength(c.Start.X, c.Start.Y, q1.X, q1.Y, q2.X, q2.Y))
}

private func Param(c SwCurve, dist float32, tot float32) float32 {
  if dist <= 0.0F || dist >= tot { return dist <= 0.0F ? 0.0F : 1.0F }
  if (c.Start - 2.0F * c.Control + c.Finish).LengthSquared()
    < 1e-10F * MathF.Max((c.Finish - c.Start).LengthSquared(), 1e-20F) { return dist / tot }
  var lo = 0.0F
  var hi = 1.0F
  for i in 0 ... 24 {
    let mid = (lo + hi) * 0.5F
    if Len(c, mid) < dist { lo = mid } else { hi = mid }
  }
  return (lo + hi) * 0.5F
}

private data struct SwShapeShadow(Cov SwPathCov, PathInv Matrix3x2, Mask SwQuad, Min Vector2, Max Vector2,
  StrokeWin Vector2, Spread float32, OuterR float32, Inset bool) {
  internal func Eval(pt Vector2) float32 {
    let center = SpreadAt(pt)
    if OuterR == 0.0F || (Inset && center == 0.0F) { return center }
    var res = center * 0.25F
    var nbr = 1.0F
    for tap in 0 ... 8 {
      let v = SpreadAt(pt + SwTaps.Offsets[tap] * OuterR)
      if Inset {
        nbr = MathF.Min(nbr, v)
        if nbr == 0.0F { return center }
      } else { res += v * (tap < 4 ? 0.125F : 0.0625F) }
    }
    return Inset ? MathF.Max(center - nbr, 0.0F) : res
  }

  private func SpreadAt(pt Vector2) float32 {
    var res = Sample(pt)
    if Spread == 0.0F { return res }
    let d = MathF.Abs(Spread)
    for tap in 0 ... 8 {
      if res == (Spread > 0.0F ? 1.0F : 0.0F) { break }
      let v = Sample(pt + SwTaps.Offsets[tap] * (tap < 4 ? d : d * 0.707106781186F))
      res = Spread > 0.0F ? MathF.Max(res, v) : MathF.Min(res, v)
    }
    return res
  }

  private func Sample(pt Vector2) float32 {
    if pt.X < Min.X || pt.Y < Min.Y || pt.X >= Max.X || pt.Y >= Max.Y { return 0.0F }
    let loc = Vector2.Transform(pt, PathInv)
    if StrokeWin != Vector2.Zero {
      return Cov.Stroke(loc, Vector2(PathInv.M11, PathInv.M12), Vector2(PathInv.M21, PathInv.M22), StrokeWin)
    }
    let border = Mask.Coverage(Vector2.Transform(pt, Mask.Inverse), Mask.Size, Vector4.Zero)
    return border > 0.0F ? Cov.Fill(loc) * border : 0.0F
  }
}

private sealed class SwPaths {
  private const Budget int64 = 32 * 1024 * 1024
  private let masks SwLruCache[SwPathMaskKey, SwPathMask] = SwLruCache[SwPathMaskKey, SwPathMask](Budget)
  private let shadows SwLruCache[SwShapeShadowKey, SwPathMask] =
    SwLruCache[SwShapeShadowKey, SwPathMask](Budget)
  internal var Draws []SwPlacement = Array.Empty[SwPlacement]()
  internal var Clips []SwPlacement = Array.Empty[SwPlacement]()
  internal var Shadows []SwPlacement = Array.Empty[SwPlacement]()

  internal func ClearCache() {
    masks.Clear()
    shadows.Clear()
  }

  internal func Prepare(frame SceneFrame, dpi Vector2, w int32, h int32,
    dmg VulkanDamageRegion, workers int32) {
    masks.NextGen()
    shadows.NextGen()
    Array.Clear(Shadows)
    for i in 0 ... frame.ShadowCount {
      let s = frame.Shadows[i]
      if s.MaskIndex < 0 { continue }
      if Shadows.Length < frame.ShadowCount { Shadows = [frame.ShadowCount]SwPlacement }
      Shadows[i] = PrepShadow(frame, s, frame.ClipMasks[s.MaskIndex], dpi, w, h)
    }
    let paths = frame.AnalyticPathBandCount
    let mCount = frame.PathCount == 0 ? 0 : frame.ClipMaskCount
    Alloc(ref Draws, paths)
    Alloc(ref Clips, mCount)
    for i in 0 ... paths {
      let d = frame.AnalyticPathBands[i]
      Draws[i] = PrepMask(d.Encoding, d.FillRule, d.Stroke, dpi, Vector2(d.ScaleX, d.ScaleY),
        Vector2(d.TranslateX, d.TranslateY), SwResolveTr(frame, d.TransformIndex, out _), w, h, dmg, workers)
    }
    for i in 0 ... mCount {
      let m = frame.ClipMasks[i]
      if m.IsAnalytic { continue }
      let tr = SwResolveTr(frame, m.TransformIndex, out _)
      Clips[i] = m.Bounds.IsEmpty || MathF.Abs(tr.GetDeterminant() * m.ScaleX * m.ScaleY) <= 1e-7F
        ? SwPlacement(SwPathMask{}, 0, 0, true)
        : PrepMask(m.Encoding, m.FillRule, PathStrokeStyle{}, dpi, Vector2(m.ScaleX, m.ScaleY),
            Vector2(m.TranslateX, m.TranslateY), tr, w, h, dmg, workers)
    }
  }

  private func PrepMask(enc PathBandEncoding?, rule uint32, stroke PathStrokeStyle, dpi Vector2,
    sc Vector2, trans Vector2, tr Matrix3x2, w int32, h int32, dmg VulkanDamageRegion,
    workers int32) SwPlacement {
    if enc == nil { return SwPlacement{} }
    let mat = Matrix3x2(tr.M11 * sc.X, tr.M12 * sc.X, tr.M21 * sc.Y, tr.M22 * sc.Y, 0.0F, 0.0F)
    let empty = SwPlacement(SwPathMask{}, 0, 0, true)
    if !Matrix3x2.Invert(mat, out var inv) { return empty }
    let dx = Vector2(inv.M11, inv.M12)
    let dy = Vector2(inv.M21, inv.M22)
    let minP = Vector2(enc.MinimumX, enc.MinimumY)
    let ext = Vector2(enc.MaximumX, enc.MaximumY) - minP
    let anchor = Vector2.TransformNormal(minP, mat) + Vector2.Transform(trans, tr)
    let exp = MathF.Abs(mat.GetDeterminant()) <= 1e-7F ? 0.0F : StrokePad(stroke, dpi, 1.0F)
    let win = (Vector2.Abs(dx) + Vector2.Abs(dy)) * exp
    let sp = Vector2.Abs(Vector2(mat.M11, mat.M12)) * win.X + Vector2.Abs(Vector2(mat.M21, mat.M22)) * win.Y
    TrBounds(anchor, ext, mat, out var lo, out var hi)
    let rect = ClipRect(lo - sp, hi + sp, w, h)
    if IntersectPx(rect, dmg).IsEmpty { return empty }
    let whole = Vector2(MathF.Floor(anchor.X), MathF.Floor(anchor.Y))
    let phase = anchor - whole
    let rel = Vector2(float32(rect.X), float32(rect.Y)) - whole
    let key = SwPathMaskKey(enc.EncodingId, enc.GeometryRevision, rule, mat, phase, rel,
      rect.Width, rect.Height, stroke, stroke.Dashes?.Revision ?? 0uL, stroke.Width > 0.0F ? dpi : Vector2.One)
    if !masks.TryGet(key, out var mask) {
      if enc.HorizontalBandCount <= 0 || enc.VerticalBandCount <= 0 || enc.Header.CurveCount == 0u
        || (enc.FillRuleMask & (rule == 1u ? 2u : 1u)) == 0u { return empty }
      let vals = [checked(rect.Width * rect.Height)]uint8
      let startPt = rel + Vector2(0.5F) - phase
      let stroked = stroke.Width > 0.0F
      let affine = mat.M12 != 0.0F || mat.M21 != 0.0F
      let strips = vals.Length >= 16384 && workers > 1 ? Math.Min(workers, rect.Height) : 1
      SwParallel(strips, workers, (s int32) -> {
        let cov = SwPathCov(enc, rule, mat, stroke, dpi)
        for y in int32(int64(rect.Height) * s / strips) ... int32(int64(rect.Height) * (s + 1) / strips) {
          let ly = dy * (startPt.Y + float32(y))
          for x in 0 ... rect.Width {
            let p = dx * (startPt.X + float32(x)) + ly
            if affine && (p.X < -win.X || p.Y < -win.Y || p.X > ext.X + win.X || p.Y > ext.Y + win.Y) { continue }
            let a = stroked ? cov.Stroke(p + minP, dx, dy, win) : cov.Fill(p)
            vals[y * rect.Width + x] = uint8(MathF.Round(a * 255.0F))
          }
        }
      })
      mask = SwPathMask(rect.Width, rect.Height, vals)
      masks.Add(key, mask, vals.LongLength + 160L)
    }
    return SwPlacement(mask, rect.X, rect.Y, true)
  }

  private func PrepShadow(frame SceneFrame, s ShadowRecord, m ClipMaskRecord, dpi Vector2,
    w int32, h int32) SwPlacement {
    guard let enc = m.Encoding else { return SwPlacement{} }
    let empty = SwPlacement(SwPathMask{}, 0, 0, true)
    if s.Bounds.IsEmpty || m.Bounds.IsEmpty || (!s.Inset && (s.Bounds.Width + s.Spread * 2.0F <= 0.0F
      || s.Bounds.Height + s.Spread * 2.0F <= 0.0F)) { return empty }
    let off = Vector2(s.OffsetX, s.OffsetY)
    let b = SwShadowQuad(s, out _)
    var drawTr = SwResolveTr(frame, s.TransformIndex, out _)
    let draw = SwQuad(b, drawTr)
    if !draw.Valid { return empty }
    draw.Bounds(Vector2.Zero, draw.Size, out var lo, out var hi)
    var maskTr = SwResolveTr(frame, m.TransformIndex, out _)
    var path = Matrix3x2.CreateScale(m.ScaleX, m.ScaleY) * maskTr
    path.Translation = Vector2.Transform(Vector2(m.TranslateX, m.TranslateY), maskTr)
    if MathF.Abs(path.GetDeterminant()) <= 1e-7F { return empty }
    let stroked = m.Stroke.Width > 0.0F
    let pad = StrokePad(m.Stroke, dpi, 2.0F)
    let rad = if s.Inset { MathF.Max(MathF.Max(MathF.Abs(s.Spread), s.Blur), 1.0F) }
      else if s.Blur > 0.0F { MathF.Max(s.Blur * 0.75F, 0.5F) } else { 0.0F }
    let pMin = Vector2(enc.MinimumX, enc.MinimumY)
    TrBounds(Vector2.Transform(pMin, path), Vector2(enc.MaximumX - pMin.X, enc.MaximumY - pMin.Y),
      path, out var sLo, out var sHi)
    let sup = Vector2(pad + MathF.Abs(s.Spread) + (s.Inset ? 0.0F : rad))
    let rect = ClipRect(Vector2.Max(lo, sLo + off - sup), Vector2.Min(hi, sHi + off + sup), w, h)
    if rect.IsEmpty { return empty }
    let orig = Vector2(float32(rect.X), float32(rect.Y))
    drawTr.Translation -= orig
    maskTr.Translation -= orig
    path.Translation -= orig
    if !stroked { path.Translation += Vector2.TransformNormal(pMin, path) }
    let dq = SwQuad(b, drawTr)
    let mq = SwQuad(m.Bounds, maskTr)
    let key = SwShapeShadowKey(enc.EncodingId, enc.GeometryRevision, m.FillRule, m.Stroke,
      m.Stroke.Dashes?.Revision ?? 0uL, stroked ? dpi : Vector2.One, path, mq.Transform, mq.Size,
      dq.Transform, dq.Size, rect.Width, rect.Height, off, s.Spread, s.Blur, s.Inset)
    if !shadows.TryGet(key, out var prep) {
      let cov = SwPathCov(enc, m.FillRule, path, m.Stroke, dpi)
      if !cov.Valid { return empty }
      Matrix3x2.Invert(path, out var inv)
      mq.Bounds(Vector2.Zero, mq.Size, out var minM, out var maxM)
      let sw = stroked ? (Vector2.Abs(Vector2(inv.M11, inv.M12))
        + Vector2.Abs(Vector2(inv.M21, inv.M22))) * pad : Vector2.Zero
      let src = SwShapeShadow(cov, inv, mq,
        Vector2.Max(minM - Vector2(2.0F), sLo - orig - Vector2(pad)),
        Vector2.Min(maxM + Vector2(2.0F), sHi - orig + Vector2(pad)), sw, s.Spread, rad, s.Inset)
      let px = [checked(rect.Width * rect.Height)]uint8
      for y in 0 ... rect.Height {
        let sy = float32(y) + 0.5F
        var x0 = 0
        var x1 = rect.Width
        dq.Span(sy, Vector2.Zero, dq.Size, ref x0, ref x1)
        for x in x0 ... x1 {
          px[y * rect.Width + x] = uint8(MathF.Round(src.Eval(Vector2(float32(x) + 0.5F, sy) - off) * 255.0F))
        }
      }
      prep = SwPathMask(rect.Width, rect.Height, px)
      shadows.Add(key, prep, px.LongLength + 224L)
    }
    return SwPlacement(prep, rect.X, rect.Y, true)
  }

  private func TrBounds(anchor Vector2, ext Vector2, mat Matrix3x2, out lo Vector2, out hi Vector2) {
    let bx = Vector2(mat.M11, mat.M12) * ext.X
    let by = Vector2(mat.M21, mat.M22) * ext.Y
    lo = anchor + Vector2.Min(bx, Vector2.Zero) + Vector2.Min(by, Vector2.Zero)
    hi = anchor + Vector2.Max(bx, Vector2.Zero) + Vector2.Max(by, Vector2.Zero)
  }

  private func StrokePad(s PathStrokeStyle, dpi Vector2, fb float32) float32 ->
    s.Width > 0.0F ? (resolveShapeStrokeExtent(s.Width, s.Join, s.MiterLimit, s.Cap) *
      MathF.Max(dpi.X, dpi.Y) + 1.0F) : fb

  private func Alloc(ref arr []SwPlacement, count int32) {
    if arr.Length < count { arr = [count]SwPlacement }
    else if arr.Length > 0 { Array.Clear(arr) }
  }

  private func ClipRect(lo Vector2, hi Vector2, w int32, h int32) VulkanDamageRegion {
    let l = ClampPx(lo.X, 0, w)
    let t = ClampPx(lo.Y, 0, h)
    let r = ClampPx(hi.X, l, w)
    let b = ClampPx(hi.Y, t, h)
    return r > l && b > t ? Dmg(l, t, r - l, b - t) : VulkanDamageRegion{}
  }
}
