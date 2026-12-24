package Goo

import System
import System.Collections.Generic
import System.Numerics
import System.Threading

internal data struct PathQuadratic(X0 float32, Y0 float32, CX float32, CY float32,
  X1 float32, Y1 float32) {
  internal func ContentEquals(o PathQuadratic) bool -> X0.Equals(o.X0) && Y0.Equals(o.Y0)
    && CX.Equals(o.CX) && CY.Equals(o.CY) && X1.Equals(o.X1) && Y1.Equals(o.Y1)
}

internal data struct PathContour(Start int32, End int32, Closed bool) {
  internal func ContentEquals(o PathContour) bool -> Start == o.Start && End == o.End && Closed == o.Closed
}

internal data struct PathEdge(A Vector2, B Vector2) {
  internal prop X0 float32 { get -> A.X }
  internal prop Y0 float32 { get -> A.Y }
  internal prop X1 float32 { get -> B.X }
  internal prop Y1 float32 { get -> B.Y }
}
internal data struct PathMapping(Valid bool, ScaleX float32, ScaleY float32, TranslateX float32,
  TranslateY float32, Left float32, Top float32, Width float32, Height float32)

internal class PathCurves {
  shared {
    internal func ComputeShapeFitScaleAndOffset(sourceWidth float32, sourceHeight float32,
      destinationX float32, destinationY float32, destinationWidth float32,
      destinationHeight float32, fit ContentFit, out scaleX float32, out scaleY float32,
      out offsetX float32, out offsetY float32) bool {
      scaleX = 0.0F
      scaleY = 0.0F
      offsetX = 0.0F
      offsetY = 0.0F
      if !Single.IsFinite(sourceWidth) || !Single.IsFinite(sourceHeight) || sourceWidth <= 0.0F
        || sourceHeight <= 0.0F || !Single.IsFinite(destinationWidth) || !Single.IsFinite(destinationHeight)
        || destinationWidth <= 0.0F || destinationHeight <= 0.0F { return false }
      let (rx, ry) = (destinationWidth / sourceWidth, destinationHeight / sourceHeight)
      let u = fit == ContentFit.Contain ? MathF.Min(rx, ry) : MathF.Max(rx, ry)
      scaleX = fit == ContentFit.None ? 1.0F : (fit == ContentFit.Fill ? rx : u)
      scaleY = fit == ContentFit.None ? 1.0F : (fit == ContentFit.Fill ? ry : u)
      offsetX = destinationX + (destinationWidth - sourceWidth * scaleX) * 0.5F
      offsetY = destinationY + (destinationHeight - sourceHeight * scaleY) * 0.5F
      return Single.IsFinite(scaleX) && Single.IsFinite(scaleY)
        && Single.IsFinite(offsetX) && Single.IsFinite(offsetY)
    }

    internal func QuadraticArcLength(x0 float64, y0 float64, cx float64, cy float64,
      x1 float64, y1 float64) float64 {
      let (x, y) = (2.0 * (cx - x0), 2.0 * (cy - y0))
      let (dx, dy) = (2.0 * (x0 - 2.0 * cx + x1), 2.0 * (y0 - 2.0 * cy + y1))
      let (a, b, c) = (dx * dx + dy * dy, dx * x + dy * y, x * x + y * y)
      if a == 0.0 || a < c * 1e-10 { return Math.Sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0)) }
      var len = ((a + b) * Math.Sqrt(Math.Max(a + 2.0 * b + c, 0.0)) - b * Math.Sqrt(c)) / (2.0 * a)
      let det = Math.Max(a * c - b * b, 0.0)
      if det > 0.0 {
        let r = Math.Sqrt(det)
        len += det * (Math.Asinh((a + b) / r) - Math.Asinh(b / r)) / (2.0 * a * Math.Sqrt(a))
      }
      return Math.Max(len, 0.0)
    }

    internal func IsLinearQuadratic(x0 float64, y0 float64, cx float64, cy float64,
      x1 float64, y1 float64) bool {
      let (dx, dy) = (x1 - x0, y1 - y0)
      let lenSq = dx * dx + dy * dy
      if lenSq <= 0.0 { return cx == x0 && cy == y0 }
      let (px, py) = (cx - x0, cy - y0)
      let (cr, proj) = (px * dy - py * dx, px * dx + py * dy)
      return cr * cr <= 1e-10 * lenSq * lenSq && proj >= -1e-5 * lenSq && proj <= lenSq * (1.0 + 1e-5)
    }

    internal func QuadBounds(s float32, c float32, f float32) Vector2 {
      let (lo, hi) = (MathF.Min(s, f), MathF.Max(s, f))
      let d = s - 2.0F * c + f
      let t = MathF.Abs(d) > 0.000001F ? (s - c) / d : -1.0F
      if t <= 0.0F || t >= 1.0F { return Vector2(lo, hi) }
      let v = (1.0F - t) * (1.0F - t) * s + 2.0F * (1.0F - t) * t * c + t * t * f
      return Vector2(MathF.Min(lo, v), MathF.Max(hi, v))
    }
  }
}

internal class PathGeometry {
  internal let Quadratics []PathQuadratic
  internal let Contours []PathContour
  private var edges []PathEdge = []PathEdge{}
  internal var QuadraticCount int32
  internal var ContourCount int32
  private var edgeCount int32
  private var edgesBuilt bool
  private let ownerBacked bool
  internal var LinearOnly bool
  internal var GeometryRevision uint64 = 1uL
  internal var HasClosedContour bool
  internal var HasFillContour bool
  private var bMin Vector2
  private var bMax Vector2
  internal var DeviceScale float32 = 1.0F
  private var drawingPath VectorPath

  internal prop MinX float32 { get -> bMin.X }
  internal prop MinY float32 { get -> bMin.Y }
  internal prop MaxX float32 { get -> bMax.X }
  internal prop MaxY float32 { get -> bMax.Y }
  internal prop Edges []PathEdge {
    get {
      ensureEdges()
      return edges
    }
  }
  internal prop EdgeCount int32 {
    get {
      ensureEdges()
      return edgeCount
    }
  }

  private init(qs []PathQuadratic, cs []PathContour, closed bool, fill bool, min Vector2, max Vector2,
    scale float32, linear bool, built bool = false) {
    Quadratics = qs
    Contours = cs
    QuadraticCount = qs.Length
    ContourCount = cs.Length
    edgesBuilt = built
    LinearOnly = linear
    DeviceScale = scale
    HasClosedContour = closed
    HasFillContour = fill
    bMin = min
    bMax = max
  }

  private init(owner VectorPathNormalizedOwner, scale float32) {
    Quadratics = owner.Quadratics
    Contours = owner.Contours
    ownerBacked = true
    DeviceScale = scale
    Refresh(owner)
  }

  shared {
    private const MinTol float32 = 0.0000001F
    internal const ApproximationTolerance float32 = 0.0625F
    private let cacheLock object = Object()
    private let scratchQ List[PathQuadratic] = List[PathQuadratic]()
    private let scratchC List[PathContour] = List[PathContour]()
    private let emptyGeom PathGeometry = PathGeometry([]PathQuadratic{}, []PathContour{}, false, false,
      Vector2.Zero, Vector2.Zero, 1.0F, false, true)

    internal func Quadratic(x0 float32, y0 float32, cx float32, cy float32,
      x1 float32, y1 float32) PathQuadratic -> PathQuadratic(x0, y0, cx, cy, x1, y1)
    internal func Contour(start int32, end int32, closed bool) PathContour -> PathContour(start, end, closed)

    internal func For(path VectorPath, deviceScale float32 = 1.0F) PathGeometry {
      guard let src = path.payload else { return emptyGeom }
      let scale = MathF.Max(1.0F, deviceScale)
      if let v = Volatile.Read(in src.CachedGeometry)
        && (v.LinearOnly || v.DeviceScale >= scale) && v.GeometryRevision == src.GeometryRevision { return v }
      lock (cacheLock) {
        var prev PathGeometry? = nil
        if let ret = src.CachedGeometry {
          if ret.LinearOnly || ret.DeviceScale >= scale {
            if let own = src.NormalizedOwner && ret.GeometryRevision != own.GeometryRevision { ret.Refresh(own) }
            return ret
          }
          prev = ret
        }
        let built = build(src, MathF.Pow(2.0F, MathF.Ceiling(MathF.Log2(scale))))
        if let p = prev && src.NormalizedOwner == nil && p.drawingPath.payload != nil && sameCurves(p, built) {
          built.drawingPath = p.drawingPath
          if let norm = built.drawingPath.payload { Volatile.Write(ref norm.CachedGeometry, built) }
        }
        Volatile.Write(ref src.CachedGeometry, built)
        return built
      }
    }

    internal func ForDrawing(path VectorPath, deviceScale float32) VectorPath {
      guard let src = path.payload else { return path }
      if src.NormalizedQuadratics != nil && src.CurveSource == nil { return path }
      let g = For(path, deviceScale)
      if g.LinearOnly || g.drawingPath.payload != nil { return g.LinearOnly ? path : g.drawingPath }
      lock (cacheLock) {
        if g.drawingPath.payload == nil {
          g.drawingPath = VectorPath.CreateNormalizedTrusted(g.Quadratics, g.Contours,
            path.ViewBoxX, path.ViewBoxY, path.ViewBoxWidth, path.ViewBoxHeight,
            src.CurveSource ?? src, g.HasClosedContour)
          if let norm = g.drawingPath.payload { Volatile.Write(ref norm.CachedGeometry, g) }
        }
        return g.drawingPath
      }
    }

    private func sameCurves(a PathGeometry, b PathGeometry) bool {
      if a.QuadraticCount != b.QuadraticCount || a.ContourCount != b.ContourCount { return false }
      for i in 0 ... a.QuadraticCount { if !a.Quadratics[i].ContentEquals(b.Quadratics[i]) { return false } }
      for i in 0 ... a.ContourCount { if !a.Contours[i].ContentEquals(b.Contours[i]) { return false } }
      return true
    }

    internal func Map(path VectorPath, fit ContentFit, left float32, top float32,
      width float32, height float32) PathMapping {
      if !PathCurves.ComputeShapeFitScaleAndOffset(float32(path.ViewBoxWidth), float32(path.ViewBoxHeight),
        left, top, width, height, fit, out var sx, out var sy, out var ox, out var oy) { return PathMapping{} }
      let (tx, ty) = (ox - float32(path.ViewBoxX) * sx, oy - float32(path.ViewBoxY) * sy)
      return PathMapping(Single.IsFinite(sx) && Single.IsFinite(sy)
        && Single.IsFinite(tx) && Single.IsFinite(ty), sx, sy, tx, ty, left, top, width, height)
    }

    private func build(src VectorPathData, scale float32) PathGeometry {
      if let cs = src.CurveSource { return build(cs, scale) }
      if let own = src.NormalizedOwner { return PathGeometry(own, scale) }
      if let nq = src.NormalizedQuadratics, let nc = src.NormalizedContours { return Create(nq, nc, scale) }
      scratchQ.Clear()
      scratchC.Clear()
      if scratchQ.Capacity < src.Commands.Length { scratchQ.Capacity = src.Commands.Length }
      let cCap = Math.Max(1, src.Commands.Length / 4)
      if scratchC.Capacity < cCap { scratchC.Capacity = cCap }
      try {
        let b = PathGeometryBuilder(scratchQ, scratchC, scale)
        for cmd in src.Commands { b.Consume(cmd) }
        return b.Build()
      } finally {
        scratchQ.Clear()
        scratchC.Clear()
        if scratchQ.Capacity > 262144 { scratchQ.Capacity = 0 }
        if scratchC.Capacity > 262144 { scratchC.Capacity = 0 }
      }
    }

    internal func includeVec(ref min Vector2, ref max Vector2, ref has bool, p Vector2) {
      if !Single.IsFinite(p.X) || !Single.IsFinite(p.Y) { return }
      min = has ? Vector2.Min(min, p) : p
      max = has ? Vector2.Max(max, p) : p
      has = true
    }

    private func scanBounds(qs []PathQuadratic, qc int32, cs []PathContour, cc int32, linear bool,
      out closed bool, out fill bool, out min Vector2, out max Vector2) {
      closed = false
      fill = false
      for i in 0 ... cc {
        if cs[i].End > cs[i].Start {
          fill = true
          if cs[i].Closed { closed = true }
        }
      }
      min = Vector2.Zero
      max = Vector2.Zero
      var has = false
      for i in 0 ... qc {
        let q = qs[i]
        if linear {
          includeVec(ref min, ref max, ref has, Vector2(q.X0, q.Y0))
          includeVec(ref min, ref max, ref has, Vector2(q.X1, q.Y1))
        } else {
          let (bx, by) = (PathCurves.QuadBounds(q.X0, q.CX, q.X1), PathCurves.QuadBounds(q.Y0, q.CY, q.Y1))
          includeVec(ref min, ref max, ref has, Vector2(bx.X, by.X))
          includeVec(ref min, ref max, ref has, Vector2(bx.Y, by.Y))
        }
      }
    }

    internal func Create(quadratics []PathQuadratic, contours []PathContour,
      deviceScale float32 = 1.0F, linearOnly bool = false) PathGeometry {
      scanBounds(quadratics, quadratics.Length, contours, contours.Length, linearOnly,
        out var closed, out var fill, out var min, out var max)
      return PathGeometry(quadratics, contours, closed, fill, min, max, deviceScale, linearOnly)
    }

    internal func CreateLinear(qs []PathQuadratic, cs []PathContour, closed bool, fill bool,
      min Vector2, max Vector2, scale float32) PathGeometry ->
      PathGeometry(qs, cs, closed, fill, min, max, scale, true)
  }

  private func Refresh(owner VectorPathNormalizedOwner) {
    QuadraticCount = owner.QuadraticCount
    ContourCount = owner.ContourCount
    scanBounds(Quadratics, QuadraticCount, Contours, ContourCount, false,
      out HasClosedContour, out HasFillContour, out bMin, out bMax)
    edgeCount = 0
    Volatile.Write(ref edgesBuilt, false)
    GeometryRevision = owner.GeometryRevision
  }

  private func ensureEdges() {
    if Volatile.Read(in edgesBuilt) { return }
    lock (cacheLock) {
      if Volatile.Read(in edgesBuilt) { return }
      edgeCount = 0
      if edges.Length < QuadraticCount { edges = [QuadraticCount]PathEdge }
      let tol = 0.125F / DeviceScale
      for i in 0 ... ContourCount {
        let c = Contours[i]
        if c.End <= c.Start { continue }
        for j in c.Start ... c.End {
          let q = Quadratics[j]
          let (p0, p1) = (Vector2(q.X0, q.Y0), Vector2(q.X1, q.Y1))
          if MathF.Abs(q.X0 - 2.0F * q.CX + q.X1) <= 0.000001F
            && MathF.Abs(q.Y0 - 2.0F * q.CY + q.Y1) <= 0.000001F { pushEdge(p0, p1) }
          else { subdivideEdges(p0, Vector2(q.CX, q.CY), p1, tol, 0) }
        }
        if !c.Closed {
          pushEdge(Vector2(Quadratics[c.End - 1].X1, Quadratics[c.End - 1].Y1),
            Vector2(Quadratics[c.Start].X0, Quadratics[c.Start].Y0))
        }
      }
      if !ownerBacked && edges.Length != edgeCount { edges = edges.AsSpan(0, edgeCount).ToArray() }
      Volatile.Write(ref edgesBuilt, true)
    }
  }

  private func pushEdge(a Vector2, b Vector2) {
    if a == b { return }
    edges = GrowArray(edges, edgeCount, edgeCount + 1, 16)
    edges[edgeCount] = PathEdge(a, b)
    edgeCount++
  }

  private func subdivideEdges(p0 Vector2, c Vector2, p1 Vector2, tol float32, depth int32) {
    let (d, p) = (p1 - p0, c - p0)
    let lenSq = d.LengthSquared()
    let flat = if lenSq <= MinTol * MinTol { p.LengthSquared() <= tol * tol } else {
      let (cr, proj, lim) = (p.X * d.Y - p.Y * d.X, Vector2.Dot(p, d), tol * MathF.Sqrt(lenSq))
      cr * cr <= tol * tol * lenSq && proj >= -lim && proj <= lenSq + lim
    }
    if flat || depth >= 12 { pushEdge(p0, p1) }
    else {
      let (p01, p12) = ((p0 + c) * 0.5F, (c + p1) * 0.5F)
      let m = (p01 + p12) * 0.5F
      subdivideEdges(p0, p01, m, tol, depth + 1)
      subdivideEdges(m, p12, p1, tol, depth + 1)
    }
  }

  internal func Contains(x float32, y float32, rule FillRule) bool {
    if !HasFillContour || !Single.IsFinite(x) || !Single.IsFinite(y)
      || x < MinX || x > MaxX || y < MinY || y > MaxY { return false }
    ensureEdges()
    let pt = Vector2(x, y)
    var (winding, parity) = (0, false)
    for i in 0 ... edgeCount {
      let e = edges[i]
      let (d, p) = (e.B - e.A, pt - e.A)
      let lenSq = d.LengthSquared()
      if lenSq <= MinTol * MinTol { if p.LengthSquared() <= MinTol * MinTol { return true } }
      else {
        let len = MathF.Sqrt(lenSq)
        let (tolLen, proj) = ((MinTol + 0.0001F * len) * len, Vector2.Dot(p, d))
        if MathF.Abs(p.X * d.Y - p.Y * d.X) <= tolLen && proj >= -tolLen && proj <= lenSq + tolLen {
          return true
        }
      }
      let (up, down) = (e.A.Y <= y && e.B.Y > y, e.B.Y <= y && e.A.Y > y)
      if (up || down) && (up ? e.A.X + (y - e.A.Y) * d.X / d.Y : e.B.X + (y - e.B.Y) * (-d.X) / (-d.Y)) > x {
        parity = !parity
        winding += up ? 1 : -1
      }
    }
    return rule == FillRule.EvenOdd ? parity : winding != 0
  }
}

private class PathGeometryBuilder(qs List[PathQuadratic], cs List[PathContour], scale float32) {
  private let tol float32 = PathGeometry.ApproximationTolerance / scale
  private var active bool
  private var closed bool
  private var curves bool
  private var hasClosed bool
  private var hasFill bool
  private var hasPt bool
  private var min Vector2
  private var max Vector2
  private var cStart int32
  private var cur Vector2
  private var start Vector2

  private func rot(v Vector2, cs Vector2) Vector2 ->
    Vector2(cs.X * v.X - cs.Y * v.Y, cs.Y * v.X + cs.X * v.Y)

  internal func Consume(cmd VectorPathCommand) {
    let p1 = Vector2(float32(cmd.X1), float32(cmd.Y1))
    switch cmd.Kind {
      case VectorPathCommandKind.MoveTo {
        finish()
        active = true
        closed = false
        cStart = qs.Count
        cur = p1
        start = p1
      }
      case VectorPathCommandKind.LineTo { lineTo(p1) }
      case VectorPathCommandKind.QuadraticTo {
        if !active { return }
        curves = true
        let p = Vector2(float32(cmd.X2), float32(cmd.Y2))
        qs.Add(PathQuadratic(cur.X, cur.Y, p1.X, p1.Y, p.X, p.Y))
        cur = p
      }
      case VectorPathCommandKind.CubicTo {
        if !active { return }
        curves = true
        let p = Vector2(float32(cmd.X3), float32(cmd.Y3))
        cubic(cur, p1, Vector2(float32(cmd.X2), float32(cmd.Y2)), p, 0)
        cur = p
      }
      case VectorPathCommandKind.ArcTo {
        arcTo(Vector2(MathF.Abs(float32(cmd.RadiusX)), MathF.Abs(float32(cmd.RadiusY))),
          float32(cmd.RotationDegrees), cmd.LargeArc, cmd.SweepClockwise, p1)
      }
      case VectorPathCommandKind.Close {
        if !active { return }
        if qs.Count == cStart || cur != start { lineTo(start) }
        closed = true
        finish()
      }
      default { }
    }
  }

  internal func Build() PathGeometry {
    finish()
    return !curves ? PathGeometry.CreateLinear(qs.ToArray(), cs.ToArray(), hasClosed, hasFill,
      hasPt ? min : Vector2.Zero, hasPt ? max : Vector2.Zero, scale)
      : PathGeometry.Create(qs.ToArray(), cs.ToArray(), scale, false)
  }

  private func lineTo(p Vector2) {
    if !active { return }
    if !curves {
      PathGeometry.includeVec(ref min, ref max, ref hasPt, cur)
      PathGeometry.includeVec(ref min, ref max, ref hasPt, p)
    }
    let m = (cur + p) * 0.5F
    qs.Add(PathQuadratic(cur.X, cur.Y, m.X, m.Y, p.X, p.Y))
    cur = p
  }

  private func cubic(p0 Vector2, p1 Vector2, p2 Vector2, p3 Vector2, depth int32) {
    let q = 0.75F * (p1 + p2) - 0.25F * (p0 + p3)
    let e = Vector2.Max(Vector2.Abs(p1 - (p0 + (q - p0) * (2.0F / 3.0F))),
      Vector2.Abs(p2 - (p3 + (q - p3) * (2.0F / 3.0F))))
    if MathF.Max(e.X, e.Y) <= tol || depth >= 12 { qs.Add(PathQuadratic(p0.X, p0.Y, q.X, q.Y, p3.X, p3.Y)) }
    else {
      let (p01, p12, p23) = ((p0 + p1) * 0.5F, (p1 + p2) * 0.5F, (p2 + p3) * 0.5F)
      let (p012, p123) = ((p01 + p12) * 0.5F, (p12 + p23) * 0.5F)
      let m = (p012 + p123) * 0.5F
      cubic(p0, p01, p012, m, depth + 1)
      cubic(m, p123, p23, p3, depth + 1)
    }
  }

  private func arcTo(rIn Vector2, rotDeg float32, large bool, sweep bool, p Vector2) {
    if !active || cur == p { return }
    curves = true
    var r = rIn
    if r.X <= 0.0F || r.Y <= 0.0F {
      lineTo(p)
      return
    }
    let phi = (rotDeg % 360.0F) * MathF.PI / 180.0F
    let cs = Vector2(MathF.Cos(phi), MathF.Sin(phi))
    let pt = rot((cur - p) * 0.5F, Vector2(cs.X, -cs.Y))
    let lam = (pt / r).LengthSquared()
    if lam > 1.0F { r *= MathF.Sqrt(lam) }
    let r2 = r * r
    let denom = r2.X * pt.Y * pt.Y + r2.Y * pt.X * pt.X
    let factor = (large == sweep ? -1.0F : 1.0F) *
      MathF.Sqrt(denom <= 0.0F ? 0.0F : MathF.Max(0.0F, (r2.X * r2.Y - denom) / denom))
    let cp = Vector2(factor * r.X * pt.Y / r.Y, -factor * r.Y * pt.X / r.X)
    let center = rot(cp, cs) + (cur + p) * 0.5F
    let (u, v) = ((pt - cp) / r, (-pt - cp) / r)
    let aStart = MathF.Atan2(u.Y, u.X)
    var delta = MathF.Atan2(u.X * v.Y - u.Y * v.X, Vector2.Dot(u, v))
    if sweep && delta < 0.0F { delta += 2.0F * MathF.PI }
    if !sweep && delta > 0.0F { delta -= 2.0F * MathF.PI }
    let count = int32(MathF.Ceiling(MathF.Abs(delta) / (0.5F * MathF.PI)))
    if count <= 0 {
      lineTo(p)
      return
    }
    let step = delta / float32(count)
    var prev = cur
    for i in 0 ... count {
      let a0 = aStart + step * float32(i)
      let a1 = i + 1 == count ? aStart + delta : a0 + step
      let endPt = i + 1 == count ? p : center + rot(r * Vector2(MathF.Cos(a1), MathF.Sin(a1)), cs)
      appendArc(center, r, cs, a0, a1, prev, endPt, 0)
      prev = endPt
    }
    cur = p
  }

  private func appendArc(c Vector2, r Vector2, cs Vector2, a0 float32, a1 float32,
    p0 Vector2, p1 Vector2, depth int32) {
    let cosH = MathF.Cos((a1 - a0) * 0.5F)
    let sag = 1.0F - cosH
    if MathF.Max(r.X, r.Y) * sag * sag / (2.0F * cosH) <= tol || depth >= 12 {
      let ctrl = p0 + rot(Vector2(-r.X * MathF.Sin(a0), r.Y * MathF.Cos(a0)), cs) * MathF.Tan((a1 - a0) * 0.5F)
      qs.Add(PathQuadratic(p0.X, p0.Y, ctrl.X, ctrl.Y, p1.X, p1.Y))
    } else {
      let am = (a0 + a1) * 0.5F
      let pm = c + rot(r * Vector2(MathF.Cos(am), MathF.Sin(am)), cs)
      appendArc(c, r, cs, a0, am, p0, pm, depth + 1)
      appendArc(c, r, cs, am, a1, pm, p1, depth + 1)
    }
  }

  private func finish() {
    if !active { return }
    if qs.Count > cStart {
      hasFill = true
      if closed { hasClosed = true }
    }
    cs.Add(PathContour(cStart, qs.Count, closed))
    active = false
  }
}

private data struct RoundedPoint(X float64, Y float64)
private data struct RoundedSegment(Command VectorPathCommand, IsLine bool, End RoundedPoint, Mapped RoundedPoint)
private data struct RoundedCorner(Cut float64, Radius float64, Clockwise bool)
internal sealed data class PathRoundedEntry(ScaleX float32, ScaleY float32, Radius float64,
  GeometryRevision uint64, Path VectorPath)

internal sealed class PathRoundedCache {
  private let gate object = Object()
  private let outCmds List[VectorPathCommand] = List[VectorPathCommand]()
  private var sx float32
  private var sy float32
  private var rad float64
  private let segs List[RoundedSegment] = List[RoundedSegment]()
  shared { internal let Shared PathRoundedCache = PathRoundedCache() }

  internal func Resolve(path VectorPath, mapping PathMapping, radius float64) VectorPath {
    if radius <= 0.0 { return path }
    guard let data = path.payload else { return VectorPath.Empty }
    if data.NormalizedOwner != nil { return path }
    if !mapping.Valid || !Single.IsFinite(mapping.ScaleX) || !Single.IsFinite(mapping.ScaleY)
      || mapping.ScaleX <= 0.0F || mapping.ScaleY <= 0.0F
      || !Double.IsFinite(radius) || radius > float64(Single.MaxValue) { return VectorPath.Empty }
    lock (gate) {
      if let ex = data.CachedRoundedEntries {
        for v in ex {
          if v.ScaleX == mapping.ScaleX && v.ScaleY == mapping.ScaleY
            && v.Radius == radius && v.GeometryRevision == data.GeometryRevision { return v.Path }
        }
      }
      sx = mapping.ScaleX
      sy = mapping.ScaleY
      rad = radius
      outCmds.Clear()
      try {
        let built = build(path, data)
        let bucket = data.CachedRoundedEntries ??= List[PathRoundedEntry]()
        if bucket.Count >= 8 { bucket.RemoveAt(0) }
        bucket.Add(PathRoundedEntry(sx, sy, rad, data.GeometryRevision, built))
        return built
      } finally {
        outCmds.Clear()
        if outCmds.Capacity > 65536 { outCmds.TrimExcess() }
      }
    }
  }

  private func build(path VectorPath, data VectorPathData) VectorPath {
    let src = data.Commands
    var start int32 = 0
    while start < src.Length {
      if src[start].Kind != VectorPathCommandKind.MoveTo { return VectorPath.Empty }
      var end = start + 1
      while end < src.Length && src[end].Kind != VectorPathCommandKind.MoveTo { end++ }
      let closed = end > start + 1 && src[end - 1].Kind == VectorPathCommandKind.Close
      if !buildContour(src, start, closed ? end - 2 : end - 1, closed) { return VectorPath.Empty }
      start = end
    }
    return VectorPath.Create(outCmds.ToArray(), path.ViewBoxX, path.ViewBoxY,
      path.ViewBoxWidth, path.ViewBoxHeight)
  }

  private func buildContour(src []VectorPathCommand, moveIdx int32, contentEnd int32, closed bool) bool {
    let move = src[moveIdx]
    let start = RoundedPoint(move.X1, move.Y1)
    guard let mappedStart = scalePt(start, false) else { return false }
    segs.Clear()
    var last = start
    for i in moveIdx + 1 ... contentEnd + 1 {
      let cmd = src[i]
      var end RoundedPoint
      switch cmd.Kind {
        case VectorPathCommandKind.LineTo { end = RoundedPoint(cmd.X1, cmd.Y1) }
        case VectorPathCommandKind.QuadraticTo { end = RoundedPoint(cmd.X2, cmd.Y2) }
        case VectorPathCommandKind.CubicTo { end = RoundedPoint(cmd.X3, cmd.Y3) }
        case VectorPathCommandKind.ArcTo { end = RoundedPoint(cmd.X1, cmd.Y1) }
        case _ { return false }
      }
      guard let mapped = scalePt(end, false) else { return false }
      let isLine = cmd.Kind == VectorPathCommandKind.LineTo
        || (cmd.Kind == VectorPathCommandKind.QuadraticTo
          && PathCurves.IsLinearQuadratic(last.X, last.Y, cmd.X1, cmd.Y1, end.X, end.Y))
        || (cmd.Kind == VectorPathCommandKind.ArcTo && (cmd.RadiusX <= 0.0 || cmd.RadiusY <= 0.0))
      if last == end && (cmd.Kind == VectorPathCommandKind.ArcTo || (isLine && segs.Count > 0)) { continue }
      segs.Add(RoundedSegment(cmd, isLine, end, mapped))
      last = end
    }
    if closed && last != start { segs.Add(RoundedSegment(vpL(start.X, start.Y), true, start, mappedStart)) }

    let count = segs.Count
    var cut = count > 0 ? cornerAfter(count - 1, mappedStart, closed).Cut : 0.0
    if cut > 0.0 {
      guard let first = pointFrom(mappedStart, segs[0].Mapped, cut) else { return false }
      outCmds.Add(vpM(first.X, first.Y))
    } else { outCmds.Add(move) }
    last = start
    var from = mappedStart
    for i in 0 ... count {
      let seg = segs[i]
      let corner = cornerAfter(i, mappedStart, closed)
      if corner.Cut > 0.0 {
        guard let before = pointFrom(seg.Mapped, from, corner.Cut),
          let after = pointFrom(seg.Mapped, segs[(i + 1) % count].Mapped, corner.Cut) else { return false }
        let len = distance(from, seg.Mapped)
        if len - cut - corner.Cut > len * 0.000001 { outCmds.Add(vpL(before.X, before.Y)) }
        outCmds.Add(vpA(after.X, after.Y, corner.Radius / float64(sx), corner.Radius / float64(sy),
          false, corner.Clockwise))
      } else if seg.IsLine { outCmds.Add(vpL(seg.End.X, seg.End.Y)) }
      else if seg.Command.Kind != VectorPathCommandKind.ArcTo { outCmds.Add(seg.Command) }
      else if !appendArc(last, seg.End, seg.Command) { return false }
      cut = corner.Cut
      last = seg.End
      from = seg.Mapped
    }
    if closed { outCmds.Add(vpZ()) }
    return true
  }

  // The arc between segment i and the one after it. Only corners between two lines are rounded, and an arc
  // takes at most half of each line, so its radius shrinks evenly when the lines are short.
  private func cornerAfter(i int32, start RoundedPoint, closed bool) RoundedCorner {
    let next = i + 1 < segs.Count ? i + 1 : 0
    if (next == 0 && !closed) || !segs[i].IsLine || !segs[next].IsLine { return RoundedCorner{} }
    let (a, b, c) = (i == 0 ? start : segs[i - 1].Mapped, segs[i].Mapped, segs[next].Mapped)
    let (inLen, outLen) = (distance(a, b), distance(b, c))
    let cross = (b.X - a.X) * (c.Y - b.Y) - (b.Y - a.Y) * (c.X - b.X)
    let dot = (b.X - a.X) * (c.X - b.X) + (b.Y - a.Y) * (c.Y - b.Y)
    let halfTurn = Math.Abs(cross) / (inLen * outLen + dot)
    if !Double.IsFinite(halfTurn) || halfTurn < 0.000001 { return RoundedCorner{} }
    let cut = Math.Min(rad * halfTurn, Math.Min(inLen, outLen) * 0.5)
    return RoundedCorner(cut, cut / halfTurn, cross > 0.0)
  }

  private func pointFrom(a RoundedPoint, b RoundedPoint, length float64) RoundedPoint? {
    let t = length / distance(a, b)
    return scalePt(RoundedPoint(a.X + (b.X - a.X) * t, a.Y + (b.Y - a.Y) * t), true)
  }

  private func distance(a RoundedPoint, b RoundedPoint) float64 ->
    Math.Sqrt((b.X - a.X) * (b.X - a.X) + (b.Y - a.Y) * (b.Y - a.Y))

  private func appendArc(start RoundedPoint, ep RoundedPoint, cmd VectorPathCommand) bool {
    if !ptSafe(start) || !ptSafe(ep) || !ptSafe(RoundedPoint(cmd.RadiusX, cmd.RadiusY))
      || !Double.IsFinite(cmd.RotationDegrees)
      || Math.Abs(cmd.RotationDegrees) > float64(Single.MaxValue) { return false }
    let qs = List[PathQuadratic]()
    let b = PathGeometryBuilder(qs, List[PathContour](), 1.0F)
    b.Consume(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: start.X, Y1: start.Y })
    b.Consume(cmd)
    if qs.Count == 0 { return false }
    for q in qs {
      if !ptSafe(RoundedPoint(q.X0, q.Y0)) || !ptSafe(RoundedPoint(q.CX, q.CY))
        || !ptSafe(RoundedPoint(q.X1, q.Y1)) { return false }
      outCmds.Add(VectorPathCommand{ Kind: VectorPathCommandKind.QuadraticTo,
        X1: float64(q.CX), Y1: float64(q.CY), X2: float64(q.X1), Y2: float64(q.Y1) })
    }
    return true
  }

  private func ptSafe(v RoundedPoint) bool -> Double.IsFinite(v.X) && Double.IsFinite(v.Y)
    && Math.Abs(v.X) <= float64(Single.MaxValue) && Math.Abs(v.Y) <= float64(Single.MaxValue)

  private func scalePt(v RoundedPoint, invert bool) RoundedPoint? {
    let p = invert ? RoundedPoint(v.X / float64(sx), v.Y / float64(sy))
      : RoundedPoint(v.X * float64(sx), v.Y * float64(sy))
    return ptSafe(p) ? p : nil
  }
}
