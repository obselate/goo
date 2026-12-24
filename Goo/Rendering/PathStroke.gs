package Goo

import System
import System.Collections.Generic
import System.Numerics

internal func resolveShapeStrokeExtent(width float32, join StrokeJoin, miterLimit float32) float32 {
  if !Single.IsFinite(width) || width <= 0.0F { return 0.0F }
  let half = width * 0.5F
  if join != StrokeJoin.Miter || miterLimit <= 1.0F { return half }
  let ext = half * miterLimit
  return Single.IsFinite(ext) ? ext : Single.MaxValue
}

internal func resolveShapeStrokeExtent(width float32, join StrokeJoin, miterLimit float32,
  cap StrokeCap) float32 -> MathF.Max(resolveShapeStrokeExtent(width, join, miterLimit),
    cap == StrokeCap.Square ? width * 0.70710678F : 0.0F)

private sealed class PathStrokePoly(points List[Vector2], closed bool) {
  internal let Points List[Vector2] = points
  internal var Closed bool = closed
  internal var Length float64
  internal var Tangent Vector2 = Vector2(1.0F, 0.0F)
}

internal sealed class PathStrokeSource(geometry PathGeometry) {
  internal let Geometry PathGeometry = geometry
  internal let Polylines List[PathStrokePoly] = List[PathStrokePoly]()
  internal var Rev uint64
  internal var Scale Vector2
  internal var TotalLength float64
  internal var Flattened bool
}

private data struct PathStrokeKey(ScaleX float32, ScaleY float32, Width float32,
  Cap StrokeCap, Join StrokeJoin, MiterLimit float32, StrokeStart float64, StrokeEnd float64)

internal sealed class PathStrokeEntry {
  internal var Key PathStrokeKey
  internal var Dashes DashPattern?
  internal var DashRevision uint64
  internal var GeometryRevision uint64
  internal var Path VectorPath
  internal var Owner VectorPathNormalizedOwner
}

private data struct PathDashState(Index int32, Remaining float64, On bool)

internal sealed class PathStrokeCache {
  private const Tol float32 = 0.00001F
  private const MaxCap int32 = 65536
  shared { internal let Shared PathStrokeCache = PathStrokeCache() }

  private let gate object = Object()
  private let poly List[Vector2] = List[Vector2]()
  private var dashIv []float64 = []float64{}
  private var tangents []Vector2 = []Vector2{}
  private var outQ []PathQuadratic = []PathQuadratic{}
  private var outC []PathContour = []PathContour{}
  private var qCount int32
  private var cCount int32
  internal var FlattenCount int32
  internal var BuildCount uint64

  /// Returns the stroke outline in path units. Width and dashes are in the units that mapping maps to.
  internal func Resolve(path VectorPath, mapping PathMapping, width float32, cap StrokeCap,
    join StrokeJoin, miterLimit float32, dashes DashPattern?, strokeStart float64,
    strokeEnd float64) VectorPath {
    guard let data = path.payload else { return VectorPath.Empty }
    if !mapping.Valid || !Single.IsFinite(mapping.ScaleX) || !Single.IsFinite(mapping.ScaleY)
      || mapping.ScaleX <= 0.0F || mapping.ScaleY <= 0.0F || !Single.IsFinite(width)
      || width <= 0.0F || !Single.IsFinite(miterLimit) || miterLimit < 0.0F
      || !Double.IsFinite(strokeStart) || !Double.IsFinite(strokeEnd)
      || strokeStart < 0.0 || strokeEnd > 1.0 || strokeStart >= strokeEnd { return VectorPath.Empty }
    let key = PathStrokeKey(mapping.ScaleX, mapping.ScaleY, width, cap, join,
      miterLimit, strokeStart, strokeEnd)
    let (mutable, dRev) = (data.NormalizedOwner != nil, dashes?.Revision ?? 0uL)
    lock (gate) {
      var hit PathStrokeEntry? = nil
      if let entries = data.CachedStrokeEntries {
        if mutable { hit = entries.Count == 0 ? nil : entries[0] }
        else { for v in entries { if v.Key == key && sameDashes(v.Dashes, dashes) { hit = v } } }
      }
      if let ex = hit && (!mutable || (ex.Key == key && sameDashes(ex.Dashes, dashes)))
        && ex.GeometryRevision == data.GeometryRevision && ex.DashRevision == dRev { return ex.Path }
      try {
        if !buildStroke(path, data, key, dashes) { return VectorPath.Empty }
        if let ex = hit {
          if mutable {
            ex.Key = key
            ex.Dashes = dashes
          }
          if ex.Owner.Quadratics.Length < qCount || ex.Owner.Contours.Length < cCount {
            let next = createOutputPath(path)
            if let owner = next.NormalizedOwner {
              ex.Path = next
              ex.Owner = owner
            }
          } else { ex.Owner.Update(outQ, qCount, outC, cCount) }
          ex.GeometryRevision = data.GeometryRevision
          ex.DashRevision = dRev
          return ex.Path
        }
        let built = createOutputPath(path)
        guard let owner = built.NormalizedOwner else { return VectorPath.Empty }
        let list = data.CachedStrokeEntries ??= List[PathStrokeEntry]()
        if !mutable && list.Count >= 8 { list.RemoveAt(0) }
        list.Add(PathStrokeEntry{ Key: key, Dashes: dashes, DashRevision: dRev,
          GeometryRevision: data.GeometryRevision, Path: built, Owner: owner })
        return built
      } finally {
        if outQ.Length > MaxCap { outQ = []PathQuadratic{} }
        if outC.Length > MaxCap { outC = []PathContour{} }
        if tangents.Length > MaxCap { tangents = []Vector2{} }
        if poly.Capacity > MaxCap { poly.TrimExcess() }
      }
    }
  }

  private func sameDashes(l DashPattern?, r DashPattern?) bool {
    if Object.ReferenceEquals(l, r) { return true }
    let (lc, rc) = (l?.Intervals.Count ?? 0, r?.Intervals.Count ?? 0)
    return lc == 0 || rc == 0 ? lc == rc
      : (l?.Offset ?? 0.0) == (r?.Offset ?? 0.0) && sameDashIntervals(l, r)
  }

  private func edge(pts List[Vector2], e int32, out a Vector2, out b Vector2) float64 {
    a = pts[e]
    b = pts[e + 1 == pts.Count ? 0 : e + 1]
    let (dx, dy) = (float64(b.X) - float64(a.X), float64(b.Y) - float64(a.Y))
    return Math.Sqrt(dx * dx + dy * dy)
  }

  private func buildStroke(path VectorPath, data VectorPathData, key PathStrokeKey,
    dashes DashPattern?) bool {
    let g = PathGeometry.For(path)
    if data.CachedStrokeSource == nil && g.QuadraticCount == 0 { return false }
    let src = data.CachedStrokeSource ??= PathStrokeSource(g)
    BuildCount++
    qCount = 0
    cCount = 0
    if !flattenedFor(src, data.GeometryRevision, Vector2(key.ScaleX, key.ScaleY)) { return false }
    let (t0, t1) = (key.StrokeStart * src.TotalLength, key.StrokeEnd * src.TotalLength)
    let full = key.StrokeStart == 0.0 && key.StrokeEnd == 1.0
    var c0 = 0.0
    for c in src.Polylines {
      let c1 = c0 + c.Length
      if !(c.Length == 0.0 ? (c0 < t0 || c0 > t1) : (t0 >= c1 || t1 <= c0)) {
        let cur = full || (t0 <= c0 && t1 >= c1) ? c
          : trimContour(c, Math.Max(0.0, t0 - c0), Math.Min(c.Length, t1 - c0))
        if let active = cur {
          if !coordsSafe(active.Points, key.Width, key.Join, key.MiterLimit) { return false }
          for sp in splitDashes(active, dashes) {
            addStroke(sp, key.Width, key.Cap, key.Join, key.MiterLimit)
          }
        }
      }
      c0 = c1
    }
    ensureOutput(qCount, cCount)
    toPathUnits(Vector2.One / Vector2(key.ScaleX, key.ScaleY))
    return qCount == 0 || cCount > 0
  }

  private func toPathUnits(inv Vector2) {
    if inv == Vector2.One { return }
    for i in 0 ... qCount {
      let q = outQ[i]
      outQ[i] = PathQuadratic(q.X0 * inv.X, q.Y0 * inv.Y, q.CX * inv.X, q.CY * inv.Y, q.X1 * inv.X, q.Y1 * inv.Y)
    }
  }

  private func flattenedFor(src PathStrokeSource, rev uint64, sc Vector2) bool {
    if src.Flattened && src.Rev == rev && src.Scale == sc { return true }
    src.Flattened = false
    src.Polylines.Clear()
    src.TotalLength = 0.0
    for i in 0 ... src.Geometry.ContourCount {
      let c = src.Geometry.Contours[i]
      if c.Start == c.End { continue }
      guard let cur = flattenContour(src.Geometry, c, sc) else { return false }
      FlattenCount++
      for e in 0 ... (cur.Closed ? cur.Points.Count : cur.Points.Count - 1) {
        cur.Length += edge(cur.Points, e, out _, out _)
      }
      src.TotalLength += cur.Length
      src.Polylines.Add(cur)
    }
    src.Rev = rev
    src.Scale = sc
    src.Flattened = true
    return true
  }

  private func trimContour(c PathStrokePoly, start float64, end float64) PathStrokePoly? {
    let pts = List[Vector2]()
    var dist = 0.0
    for e in 0 ... (c.Closed ? c.Points.Count : c.Points.Count - 1) {
      if dist >= end { break }
      let len = edge(c.Points, e, out var a, out var b)
      let next = dist + len
      if len > 0.0 && next > start && dist < end {
        addPt(pts, Vector2.Lerp(a, b, float32((Math.Max(start, dist) - dist) / len)))
        addPt(pts, Vector2.Lerp(a, b, float32((Math.Min(end, next) - dist) / len)))
      }
      dist = next
    }
    return pts.Count < 2 ? nil : PathStrokePoly(pts, false)
  }

  private func createOutputPath(path VectorPath) VectorPath {
    let owner = VectorPathNormalizedOwner(qCount, cCount,
      path.ViewBoxX, path.ViewBoxY, path.ViewBoxWidth, path.ViewBoxHeight)
    owner.Update(outQ, qCount, outC, cCount)
    return VectorPath.CreateMutableNormalized(owner, path.ViewBoxX, path.ViewBoxY,
      path.ViewBoxWidth, path.ViewBoxHeight)
  }

  private func ensureOutput(qs int32, cs int32) {
    if outQ.Length < qs { outQ = GrowArray(outQ, qCount, qs, 16) }
    if outC.Length < cs { outC = GrowArray(outC, cCount, cs, 16) }
  }

  private func appendLine(a Vector2, b Vector2) {
    ensureOutput(qCount + 1, cCount + 1)
    let m = a * 0.5F + b * 0.5F
    outQ[qCount] = PathQuadratic(a.X, a.Y, m.X, m.Y, b.X, b.Y)
    qCount++
  }

  private func finS(v float64) bool -> Double.IsFinite(v) && Math.Abs(v) <= float64(Single.MaxValue)

  private func coordsSafe(pts List[Vector2], w float32, join StrokeJoin, miter float32) bool {
    let ext = float64(w) * 0.5 * (join == StrokeJoin.Miter && miter > 1.0F ? float64(miter) : 1.0)
    let lim = float64(Single.MaxValue)
    if !Double.IsFinite(ext) || ext < 0.0 || ext >= lim { return false }
    let maxC = lim - ext
    for pt in pts {
      if !Double.IsFinite(float64(pt.X)) || !Double.IsFinite(float64(pt.Y))
        || Math.Abs(float64(pt.X)) > maxC || Math.Abs(float64(pt.Y)) > maxC { return false }
    }
    return true
  }

  private func flattenContour(g PathGeometry, c PathContour, sc Vector2) PathStrokePoly? {
    if c.Start < 0 || c.End <= c.Start || c.End > g.QuadraticCount { return nil }
    let pts = List[Vector2]()
    for i in c.Start ... c.End {
      let v = g.Quadratics[i]
      guard let a = scaledPt(v.X0, v.Y0, sc), let m = scaledPt(v.CX, v.CY, sc),
        let b = scaledPt(v.X1, v.Y1, sc) else { return nil }
      if i == c.Start { addPt(pts, a) }
      appendQuad(pts, a, m, b, 0)
    }
    if c.Closed && pts.Count > 1 && samePt(pts[0], pts[pts.Count - 1]) { pts.RemoveAt(pts.Count - 1) }
    return pts.Count == 0 ? nil : PathStrokePoly(pts, c.Closed)
  }

  private func appendQuad(pts List[Vector2], a Vector2, m Vector2, b Vector2, depth int32) {
    let (dx, dy) = (float64(b.X) - float64(a.X), float64(b.Y) - float64(a.Y))
    let lenSq = dx * dx + dy * dy
    let (cx, cy) = (float64(m.X) - float64(a.X), float64(m.Y) - float64(a.Y))
    let flat = if lenSq > float64(Tol) * float64(Tol) {
      let (proj, lim, cr) = (cx * dx + cy * dy, 0.25 * Math.Sqrt(lenSq), cx * dy - cy * dx)
      cr * cr <= 0.0625 * lenSq && proj >= -lim && proj <= lenSq + lim
    } else { cx * cx + cy * cy <= 0.0625 }
    if flat || depth >= 12 { addPt(pts, b) }
    else {
      let (c1, c2) = (a * 0.5F + m * 0.5F, m * 0.5F + b * 0.5F)
      let mid = c1 * 0.5F + c2 * 0.5F
      appendQuad(pts, a, c1, mid, depth + 1)
      appendQuad(pts, mid, c2, b, depth + 1)
    }
  }

  private func scaledPt(x float32, y float32, sc Vector2) Vector2? {
    let (px, py) = (float64(x) * float64(sc.X), float64(y) * float64(sc.Y))
    return finS(px) && finS(py) ? Vector2(float32(px), float32(py)) : nil
  }

  private func addPt(pts List[Vector2], v Vector2) {
    if Single.IsFinite(v.X) && Single.IsFinite(v.Y)
      && (pts.Count == 0 || !samePt(pts[pts.Count - 1], v)) { pts.Add(v) }
  }

  private func splitDashes(p PathStrokePoly, dashes DashPattern?) List[PathStrokePoly] {
    let res = List[PathStrokePoly]()
    let count = dashes?.Intervals.Count ?? 0
    var total = 0.0
    if count > 0 {
      if dashIv.Length < count { dashIv = [count]float64 }
      for i in 0 ... count {
        let v = dashes!!.Intervals[i]
        if !Double.IsFinite(v) || v < 0.0 { return res }
        dashIv[i] = v
        total += v
      }
    }
    if count == 0 || !Double.IsFinite(total) || total <= 0.0 {
      res.Add(PathStrokePoly(p.Points, p.Closed))
      return res
    }
    var phase = dashes!!.Offset % total
    if phase < 0.0 { phase += total }
    var st = stepDash(count, 0, phase)
    if p.Points.Count == 1 {
      if st.On { res.Add(PathStrokePoly(p.Points, p.Closed && dashIv[st.Index] > 0.0)) }
      return res
    }
    var (active, hadOff) = (cast[List[Vector2]?](nil), false)
    for e in 0 ... (p.Closed ? p.Points.Count : p.Points.Count - 1) {
      let len = edge(p.Points, e, out var a, out var b)
      if len <= 0.0 { continue }
      var dist = 0.0
      while dist <= len {
        if st.Remaining <= 0.0 {
          if st.On && dashIv[st.Index] == 0.0 {
            let dot = PathStrokePoly(List[Vector2](1), false)
            dot.Points.Add(Vector2.Lerp(a, b, float32(dist / len)))
            dot.Tangent = Vector2(float32((float64(b.X) - float64(a.X)) / len),
              float32((float64(b.Y) - float64(a.Y)) / len))
            res.Add(dot)
          }
          let wasOn = st.On
          st = stepDash(count, (st.Index + 1) % count, -1.0)
          if let seg = active && wasOn && !st.On {
            res.Add(PathStrokePoly(seg, false))
            active = nil
          }
          continue
        }
        let step = Math.Min(len - dist, st.Remaining)
        if dist >= len || step <= 0.0 { break }
        let next = dist + step
        if st.On {
          let cur = active ??= List[Vector2]()
          addPt(cur, Vector2.Lerp(a, b, float32(dist / len)))
          addPt(cur, Vector2.Lerp(a, b, float32(next / len)))
        } else { hadOff = true }
        st = PathDashState(st.Index, st.Remaining - step, st.On)
        if next <= dist { break }
        dist = next
      }
    }
    if let tail = active && tail.Count > 1 { res.Add(PathStrokePoly(tail, false)) }
    if p.Closed && res.Count > 0 {
      let (first, last) = (res[0].Points, res[res.Count - 1].Points)
      if first.Count > 1 && last.Count > 1
        && samePt(first[0], p.Points[0]) && samePt(last[last.Count - 1], p.Points[0]) {
        if res.Count == 1 && !hadOff { res[0].Closed = true }
        else if res.Count > 1 {
          let merged = List[Vector2](last.Count + first.Count)
          merged.AddRange(last)
          for pt in first { addPt(merged, pt) }
          res[0] = PathStrokePoly(merged, false)
          res.RemoveAt(res.Count - 1)
        }
      }
    }
    return res
  }

  private func stepDash(count int32, startIdx int32, phase float64) PathDashState {
    var (i, rem) = (startIdx, phase)
    for _ in 0 ... count * 2 {
      let (v, on) = (dashIv[i], i % 2 == 0)
      if phase < 0.0 { if v > 0.0 || on { return PathDashState(i, v, on) } }
      else if (v > 0.0 && rem < v) || (v == 0.0 && rem == 0.0 && on) { return PathDashState(i, v - rem, on) }
      else if v > 0.0 { rem -= v }
      i = i + 1 == count ? 0 : i + 1
    }
    return PathDashState(startIdx, dashIv[startIdx], phase >= 0.0 || startIdx % 2 == 0)
  }

  private func addStroke(sp PathStrokePoly, w float32, cap StrokeCap, join StrokeJoin, miter float32) {
    let pts = cleanPoints(sp.Points, sp.Closed)
    let half = w * 0.5F
    if pts.Count == 1 {
      let c = pts[0]
      if cap == StrokeCap.Round {
        emitCap(c, sp.Tangent, half, true)
        emitCap(c, sp.Tangent, half, false)
      } else if cap == StrokeCap.Square {
        let f = sp.Tangent * half
        let n = Vector2(-f.Y, f.X)
        emitPts(c + f + n, c + f - n, c - f - n, c - f + n)
      }
      return
    }
    if pts.Count < 2 { return }
    let closed = sp.Closed && pts.Count >= 3
    let segs = closed ? pts.Count : pts.Count - 1
    if tangents.Length < segs { tangents = [segs]Vector2 }
    for i in 0 ... segs {
      var (a, b) = (pts[i], pts[i + 1 == pts.Count ? 0 : i + 1])
      let d = b - a
      let len = d.Length()
      if len <= Tol {
        tangents[i] = Vector2.Zero
        continue
      }
      let t = d / len
      let n = Vector2(-t.Y, t.X) * half
      tangents[i] = t
      if !closed && i == 0 && cap == StrokeCap.Square { a -= t * half }
      if !closed && i == segs - 1 && cap == StrokeCap.Square { b += t * half }
      emitPts(a + n, b + n, b - n, a - n)
    }
    for i in (closed ? 0 : 1) ... (closed ? pts.Count : pts.Count - 1) {
      let (prev, next) = (tangents[i == 0 ? segs - 1 : i - 1], tangents[i])
      if prev.LengthSquared() <= 0.0F || next.LengthSquared() <= 0.0F { continue }
      let turn = cross(prev, next)
      if MathF.Abs(turn) <= Tol {
        if Vector2.Dot(prev, next) < 0.0F {
          let rev = join == StrokeJoin.Round ? StrokeJoin.Round : StrokeJoin.Bevel
          addJoin(pts[i], prev, next, half, rev, 0.0F, 1.0F)
          addJoin(pts[i], prev, next, half, rev, 0.0F, -1.0F)
        }
      } else {
        let outer = turn > 0.0F ? -1.0F : 1.0F
        addJoin(pts[i], prev, next, half, join, miter, outer)
        addJoin(pts[i], prev, next, half, StrokeJoin.Bevel, 0.0F, -outer)
      }
    }
    if !closed && cap == StrokeCap.Round {
      emitCap(pts[0], tangents[0], half, true)
      emitCap(pts[pts.Count - 1], tangents[segs - 1], half, false)
    }
  }

  private func cleanPoints(pts List[Vector2], closed bool) List[Vector2] {
    var clean = !(closed && pts.Count > 1 && samePt(pts[0], pts[pts.Count - 1]))
    for i in 0 ... pts.Count {
      if !clean || !Single.IsFinite(pts[i].X) || !Single.IsFinite(pts[i].Y)
        || (i > 0 && samePt(pts[i - 1], pts[i])) {
        clean = false
        break
      }
    }
    if clean { return pts }
    let r = List[Vector2](pts.Count)
    for pt in pts { addPt(r, pt) }
    if closed && r.Count > 1 && samePt(r[0], r[r.Count - 1]) { r.RemoveAt(r.Count - 1) }
    return r
  }

  private func emitArcFan(c Vector2, sAngle float32, delta float32, half float32, steps int32) {
    poly.Clear()
    poly.Add(c)
    for i in 0 ... steps + 1 {
      let a = sAngle + delta * float32(i) / float32(steps)
      poly.Add(c + Vector2(MathF.Cos(a), MathF.Sin(a)) * half)
    }
    emitPoly()
  }

  private func emitCap(c Vector2, t Vector2, half float32, start bool) ->
    emitArcFan(c, MathF.Atan2(t.X, -t.Y), start ? MathF.PI : -MathF.PI, half, 16)

  private func addJoin(c Vector2, tb Vector2, ta Vector2, half float32, join StrokeJoin,
    miterLim float32, side float32) {
    let prev = c + Vector2(-tb.Y * side, tb.X * side) * half
    let next = c + Vector2(-ta.Y * side, ta.X * side) * half
    if samePt(prev, next) { return }
    if join == StrokeJoin.Round {
      let s = MathF.Atan2(prev.Y - c.Y, prev.X - c.X)
      var d = MathF.Atan2(next.Y - c.Y, next.X - c.X) - s
      while d > MathF.PI { d -= MathF.PI * 2.0F }
      while d < -MathF.PI { d += MathF.PI * 2.0F }
      emitArcFan(c, s, d, half, Math.Max(1, int32(MathF.Ceiling(MathF.Abs(d) / 0.19634955F))))
      return
    }
    if join == StrokeJoin.Miter && miterLim > 0.0F && MathF.Abs(cross(tb, ta)) > Tol {
      let miter = prev + tb * (cross(next - prev, ta) / cross(tb, ta))
      let mLen = Vector2.Distance(miter, c)
      if Single.IsFinite(mLen) && mLen <= half * miterLim {
        emitPts(c, prev, miter, next)
        return
      }
    }
    emitPts(c, prev, next)
  }

  private func emitPts(a Vector2, b Vector2, c Vector2, d Vector2? = nil) {
    poly.Clear()
    poly.Add(a)
    poly.Add(b)
    poly.Add(c)
    if let p = d { poly.Add(p) }
    emitPoly()
  }

  private func emitPoly() {
    let n = poly.Count
    if n < 3 { return }
    var area = 0.0F
    for i in 0 ... n {
      if !Single.IsFinite(poly[i].X) || !Single.IsFinite(poly[i].Y) { return }
      area += cross(poly[i], poly[i + 1 == n ? 0 : i + 1])
    }
    if !Single.IsFinite(area) || MathF.Abs(area) <= Tol { return }
    let (cStart, fwd) = (qCount, area >= 0.0F)
    let first = poly[fwd ? 0 : n - 1]
    var cur = first
    for k in 1 ... n {
      let next = poly[fwd ? k : n - 1 - k]
      appendLine(cur, next)
      cur = next
    }
    if !samePt(cur, first) { appendLine(cur, first) }
    outC[cCount] = PathContour(cStart, qCount, true)
    cCount++
  }

  private func cross(a Vector2, b Vector2) float32 -> a.X * b.Y - a.Y * b.X
  private func samePt(a Vector2, b Vector2) bool ->
    MathF.Abs(a.X - b.X) <= Tol && MathF.Abs(a.Y - b.Y) <= Tol
}
