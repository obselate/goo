package Goo

import System
import System.Collections.Generic

internal func resolveShapeStrokeExtent(width float32, join StrokeJoin,
  miterLimit float32) float32 {
    if !Single.IsNaN(width) && !Single.IsInfinity(width) && width > 0.0F {
      let half = width * 0.5F
      if join == StrokeJoin.Miter && miterLimit > 1.0F {
        let extent = half * miterLimit
        return if !Single.IsNaN(extent) && !Single.IsInfinity(extent) { extent } else { Single.MaxValue }
      }
      return half
    }
    return 0.0F
  }

internal func resolveShapeStrokeExtent(width float32, join StrokeJoin, miterLimit float32, cap StrokeCap) float32 ->
  MathF.Max(resolveShapeStrokeExtent(width, join, miterLimit), cap == StrokeCap.Square ? width * 0.70710678F : 0.0F)

internal data struct PathStrokePoint {
  internal var X float32
  internal var Y float32
}

private sealed class PathStrokePolyline {
  internal var Points List[PathStrokePoint] = List[PathStrokePoint]()
  internal var Closed bool
  internal var Length float64

  internal func Set(points List[PathStrokePoint], closed bool) {
    Points = points
    Closed = closed
  }
}

internal sealed class PathStrokeSource {
  internal let Geometry PathGeometry
  internal let Polylines List[PathStrokePolyline] = List[PathStrokePolyline]()
  internal var GeometryRevision uint64
  internal var ScaleX float32
  internal var ScaleY float32
  internal var TotalLength float64
  internal var Flattened bool

  internal init(geometry PathGeometry) {
    Geometry = geometry
  }
}

private sealed class PathStrokeSubpath {
  internal var Points List[PathStrokePoint] = List[PathStrokePoint]()
  internal var Closed bool
  internal var Tangent PathStrokePoint

  internal func Set(points List[PathStrokePoint], closed bool) {
    Points = points
    Closed = closed
    Tangent = PathStrokePoint{ X: 1.0F }
  }
}

internal data struct PathStrokeKey(ScaleX float32, ScaleY float32, Width float32,
  Cap StrokeCap, Join StrokeJoin, MiterLimit float32, StrokeStart float64, StrokeEnd float64) { }

internal sealed class PathStrokeEntry {
  internal var Key PathStrokeKey
  internal var Dashes DashPattern?
  internal var DashRevision uint64
  internal var GeometryRevision uint64
  internal var Path VectorPath
  internal var Owner VectorPathNormalizedOwner

  internal init(key PathStrokeKey, dashes DashPattern?, geometryRevision uint64,
    path VectorPath, owner VectorPathNormalizedOwner) {
      Key = key
      Dashes = dashes
      DashRevision = dashes?.Revision ?? 0uL
      GeometryRevision = geometryRevision
      Path = path
      Owner = owner
    }
}

private sealed class PathStrokeScratch {
  private const MaxRetainedCapacity int32 = 65536

  internal let PointLists List[List[PathStrokePoint]] = List[List[PathStrokePoint]]()
  internal let Polylines List[PathStrokePolyline] = List[PathStrokePolyline]()
  internal let Subpaths List[PathStrokeSubpath] = List[PathStrokeSubpath]()
  internal let SubpathPool List[PathStrokeSubpath] = List[PathStrokeSubpath]()
  internal let Polygon List[PathStrokePoint] = List[PathStrokePoint]()
  internal var DashIntervals []float64 = []float64{}
  internal var Tangents []PathStrokePoint = []PathStrokePoint{}
  internal var Normals []PathStrokePoint = []PathStrokePoint{}
  internal var OutputQuadratics []PathQuadratic = []PathQuadratic{}
  internal var OutputContours []PathContour = []PathContour{}
  internal var PointCursor int32
  internal var PolylineCursor int32
  internal var SubpathCursor int32
  internal var OutputQuadraticCount int32
  internal var OutputContourCount int32

  internal func Begin() {
    PointCursor = 0
    PolylineCursor = 0
    SubpathCursor = 0
    Subpaths.Clear()
    Polygon.Clear()
    OutputQuadraticCount = 0
    OutputContourCount = 0
  }

  internal func TrimRetained() {
    if OutputQuadratics.Length > MaxRetainedCapacity { OutputQuadratics = []PathQuadratic{} }
    if OutputContours.Length > MaxRetainedCapacity { OutputContours = []PathContour{} }
    if Tangents.Length > MaxRetainedCapacity {
      Tangents = []PathStrokePoint{}
      Normals = []PathStrokePoint{}
    }
    if Polygon.Capacity > MaxRetainedCapacity { Polygon.TrimExcess() }
    if PointLists.Count > 64 { PointLists.RemoveRange(64, PointLists.Count - 64) }
    for list in PointLists {
      list.Clear()
      if list.Capacity > MaxRetainedCapacity { list.TrimExcess() }
    }
    Subpaths.Clear()
    if SubpathPool.Count > 64 { SubpathPool.RemoveRange(64, SubpathPool.Count - 64) }
  }

  internal func AcquirePoints() List[PathStrokePoint] {
    if PointCursor >= PointLists.Count { PointLists.Add(List[PathStrokePoint]()) }
    let result = PointLists[PointCursor]
    result.Clear()
    PointCursor++
    return result
  }

  internal func AcquirePolyline(points List[PathStrokePoint], closed bool) PathStrokePolyline {
    if PolylineCursor >= Polylines.Count { Polylines.Add(PathStrokePolyline()) }
    let result = Polylines[PolylineCursor]
    result.Set(points, closed)
    PolylineCursor++
    return result
  }

  internal func AcquireSubpath(points List[PathStrokePoint], closed bool) PathStrokeSubpath {
    if SubpathCursor >= SubpathPool.Count { SubpathPool.Add(PathStrokeSubpath()) }
    let result = SubpathPool[SubpathCursor]
    result.Set(points, closed)
    SubpathCursor++
    return result
  }

  internal func EnsureDashIntervals(count int32) {
    if DashIntervals.Length < count { DashIntervals = [count]float64 }
  }

  internal func EnsureSegments(count int32) {
    if Tangents.Length < count {
      Tangents = [count]PathStrokePoint
      Normals = [count]PathStrokePoint
    }
  }

  internal func EnsureOutput(curveCount int32, contourCount int32) {
    if OutputQuadratics.Length < curveCount {
      OutputQuadratics = GrowArray(OutputQuadratics, OutputQuadraticCount, curveCount, 16)
    }
    if OutputContours.Length < contourCount {
      OutputContours = GrowArray(OutputContours, OutputContourCount, contourCount, 16)
    }
  }
}

internal sealed class PathStrokeCache {
  private const FlattenTolerance float32 = 0.25F
  private const PointTolerance float32 = 0.00001F
  private const MaximumFlattenDepth int32 = 12
  private const RoundStepRadians float32 = 0.19634955F
  private const CapArcSteps int32 = 16
  private const MaximumEntriesPerSource int32 = 8

  shared {
    internal let Shared PathStrokeCache = PathStrokeCache()
    private let capCos []float32 = buildCapTable(true)
    private let capSin []float32 = buildCapTable(false)

    private func buildCapTable(cosine bool) []float32 {
      let table = [CapArcSteps + 1]float32
      for index in 0 ... CapArcSteps + 1 {
        let angle = MathF.PI * float32(index) / float32(CapArcSteps)
        table[index] = cosine ? MathF.Cos(angle) : MathF.Sin(angle)
      }
      return table
    }
  }

  private let gate object = Object()
  private let scratch PathStrokeScratch = PathStrokeScratch()
  internal var FlattenCount int32
  internal var BuildCount uint64

  internal func Resolve(path VectorPath, mapping PathMapping, width float32,
    cap StrokeCap, join StrokeJoin, miterLimit float32, dashes DashPattern?,
    strokeStart float64, strokeEnd float64) VectorPath {
      guard let data = path.payload else { return VectorPath.Empty }
      if !mapping.Valid || !Finite(mapping.ScaleX) || !Finite(mapping.ScaleY)
        || mapping.ScaleX <= 0.0F || mapping.ScaleY <= 0.0F
        || !Finite(width) || width <= 0.0F || !Finite(miterLimit) || miterLimit < 0.0F
        || !Finite64(strokeStart) || !Finite64(strokeEnd)
        || strokeStart < 0.0 || strokeEnd > 1.0 || strokeStart >= strokeEnd {
          return VectorPath.Empty
        }
      let key = PathStrokeKey(mapping.ScaleX, mapping.ScaleY, width, cap, join,
        miterLimit, strokeStart, strokeEnd)
      let mutable = data.NormalizedOwner != nil
      let dashRev = dashes?.Revision ?? 0uL
      lock (gate) {
        let bucket = data.CachedStrokeEntries
        let hit = if let entries = bucket {
          mutable ? (entries.Count == 0 ? nil : entries[0]) : findEntry(entries, key, dashes)
        } else { nil }
        if let existing = hit {
          let styleMatches = !mutable || (existing.Key.Equals(key) && sameDashes(existing.Dashes, dashes))
          if styleMatches && existing.GeometryRevision == data.GeometryRevision
            && existing.DashRevision == dashRev {
            return existing.Path
          }
          let builtOk = buildStroke(path, data, key, dashes)
          if !builtOk {
            scratch.TrimRetained()
            return VectorPath.Empty
          }
          if mutable {
            existing.Key = key
            existing.Dashes = dashes
          }
          updateEntry(existing, path, data, dashes)
          scratch.TrimRetained()
          return existing.Path
        }
        if !buildStroke(path, data, key, dashes) {
          scratch.TrimRetained()
          return VectorPath.Empty
        }
        let built = createOutputPath(path, scratch.OutputQuadraticCount, scratch.OutputContourCount)
        guard let owner = built.NormalizedOwner else {
          scratch.TrimRetained()
          return VectorPath.Empty
        }
        let entry = PathStrokeEntry(key, dashes, data.GeometryRevision, built, owner)
        updateEntry(entry, path, data, dashes)
        if let existingBucket = bucket {
          if !mutable && existingBucket.Count >= MaximumEntriesPerSource { existingBucket.RemoveAt(0) }
          existingBucket.Add(entry)
        } else {
          let created = List[PathStrokeEntry]()
          created.Add(entry)
          data.CachedStrokeEntries = created
        }
        scratch.TrimRetained()
        return built
      }
    }

  private func findEntry(values List[PathStrokeEntry], key PathStrokeKey,
    dashes DashPattern?) PathStrokeEntry? {
      for value in values {
        if value.Key.Equals(key) && sameDashes(value.Dashes, dashes) { return value }
      }
      return nil
    }

  private func sameDashes(left DashPattern?, right DashPattern?) bool {
    if Object.ReferenceEquals(left, right) { return true }
    let leftCount = left?.Intervals.Count ?? 0
    let rightCount = right?.Intervals.Count ?? 0
    if leftCount == 0 || rightCount == 0 { return leftCount == rightCount }
    return (left?.Offset ?? 0.0) == (right?.Offset ?? 0.0) && sameDashIntervals(left, right)
  }

  private func buildStroke(path VectorPath, data VectorPathData, key PathStrokeKey,
    dashes DashPattern?) bool {
      guard let source = sourceFor(path, data) else { return false }
      BuildCount++
      scratch.Begin()
      if !flattenedFor(source, data.GeometryRevision, key.ScaleX, key.ScaleY) { return false }
      let trimStart = key.StrokeStart * source.TotalLength
      let trimEnd = key.StrokeEnd * source.TotalLength
      let fullStroke = key.StrokeStart == 0.0 && key.StrokeEnd == 1.0
      var contourStart float64 = 0.0
      for contour in source.Polylines {
        let contourEnd = contourStart + contour.Length
        if (contour.Length == 0.0 && (contourStart < trimStart || contourStart > trimEnd))
          || (contour.Length > 0.0 && (trimStart >= contourEnd || trimEnd <= contourStart)) {
          contourStart = contourEnd
          continue
        }
        let localStart = Math.Max(0.0, trimStart - contourStart)
        let localEnd = Math.Min(contour.Length, trimEnd - contourStart)
        let current = if fullStroke || (trimStart <= contourStart && trimEnd >= contourEnd) {
          contour
        } else {
          trimContour(contour, localStart, localEnd)
        }
        if current == nil {
          contourStart = contourEnd
          continue
        }
        if !strokeCoordinatesSafe(current.Points, key.Width, key.Join, key.MiterLimit) { return false }
        let subpaths = splitDashes(current, dashes)
        for subpath in subpaths {
          addStroke(subpath, key.Width, key.Cap, key.Join, key.MiterLimit)
        }
        contourStart = contourEnd
      }
      scratch.EnsureOutput(scratch.OutputQuadraticCount, scratch.OutputContourCount)
      return scratch.OutputQuadraticCount == 0 || scratch.OutputContourCount > 0
    }

  private func flattenedFor(source PathStrokeSource, revision uint64,
    scaleX float32, scaleY float32) bool {
      if source.Flattened && source.GeometryRevision == revision
        && source.ScaleX == scaleX && source.ScaleY == scaleY {
        return true
      }
      source.Flattened = false
      source.Polylines.Clear()
      source.TotalLength = 0.0
      for index in 0 ... source.Geometry.ContourCount {
        let contour = source.Geometry.Contours[index]
        if contour.Start == contour.End { continue }
        guard let current = flattenContour(source.Geometry, contour, scaleX, scaleY) else {
          return false
        }
        FlattenCount++
        let points = List[PathStrokePoint](current.Points.Count)
        for point in current.Points {
          points.Add(PathStrokePoint{ X: point.X / scaleX, Y: point.Y / scaleY })
        }
        let retained = PathStrokePolyline()
        retained.Set(points, current.Closed)
        let edgeCount = retained.Closed ? points.Count : points.Count - 1
        for edge in 0 ... edgeCount {
          let first = points[edge]
          let last = points[edge + 1 == points.Count ? 0 : edge + 1]
          let dx = float64(last.X) - float64(first.X)
          let dy = float64(last.Y) - float64(first.Y)
          retained.Length += Math.Sqrt(dx * dx + dy * dy)
        }
        source.TotalLength += retained.Length
        source.Polylines.Add(retained)
      }
      source.GeometryRevision = revision
      source.ScaleX = scaleX
      source.ScaleY = scaleY
      source.Flattened = true
      return true
    }

  private func trimContour(contour PathStrokePolyline, start float64,
    end float64) PathStrokePolyline? {
      let points = scratch.AcquirePoints()
      let edgeCount = contour.Closed ? contour.Points.Count : contour.Points.Count - 1
      var distance float64 = 0.0
      for edge in 0 ... edgeCount {
        if distance >= end { break }
        let first = contour.Points[edge]
        let last = contour.Points[edge + 1 == contour.Points.Count ? 0 : edge + 1]
        let dx = float64(last.X) - float64(first.X)
        let dy = float64(last.Y) - float64(first.Y)
        let length = Math.Sqrt(dx * dx + dy * dy)
        let next = distance + length
        if length > 0.0 && next > start && distance < end {
          let from = Math.Max(start, distance)
          let to = Math.Min(end, next)
          addPoint(points, interpolate(first, last, float32((from - distance) / length)))
          addPoint(points, interpolate(first, last, float32((to - distance) / length)))
        }
        distance = next
      }
      return points.Count < 2 ? nil : scratch.AcquirePolyline(points, false)
    }

  private func createOutputPath(path VectorPath, curveCount int32, contourCount int32) VectorPath {
    let owner = VectorPathNormalizedOwner(curveCount, contourCount,
      path.ViewBoxX, path.ViewBoxY, path.ViewBoxWidth, path.ViewBoxHeight)
    owner.Update(scratch.OutputQuadratics, curveCount, scratch.OutputContours, contourCount)
    return VectorPath.CreateMutableNormalized(owner, path.ViewBoxX, path.ViewBoxY,
      path.ViewBoxWidth, path.ViewBoxHeight)
  }

  private func updateEntry(entry PathStrokeEntry, path VectorPath, data VectorPathData,
    dashes DashPattern?) {
      if entry.Owner.Quadratics.Length < scratch.OutputQuadraticCount
        || entry.Owner.Contours.Length < scratch.OutputContourCount {
          let next = createOutputPath(path, scratch.OutputQuadraticCount, scratch.OutputContourCount)
          guard let owner = next.NormalizedOwner else { return }
          entry.Path = next
          entry.Owner = owner
        } else {
          entry.Owner.Update(scratch.OutputQuadratics, scratch.OutputQuadraticCount,
            scratch.OutputContours, scratch.OutputContourCount)
        }
      entry.GeometryRevision = data.GeometryRevision
      entry.DashRevision = dashes?.Revision ?? 0uL
    }

  private func appendOutputLine(first PathStrokePoint, last PathStrokePoint) {
    scratch.EnsureOutput(scratch.OutputQuadraticCount + 1, scratch.OutputContourCount + 1)
    scratch.OutputQuadratics[scratch.OutputQuadraticCount] = PathQuadratic{
      X0: first.X,
      Y0: first.Y,
      CX: first.X + (last.X - first.X) * 0.5F,
      CY: first.Y + (last.Y - first.Y) * 0.5F,
      X1: last.X,
      Y1: last.Y,
    }
    scratch.OutputQuadraticCount++
  }

  private func sourceFor(path VectorPath, data VectorPathData) PathStrokeSource? {
    let geometry = PathGeometry.For(path)
    if let existing = data.CachedStrokeSource { return existing }
    if geometry.QuadraticCount == 0 { return nil }
    let source = PathStrokeSource(geometry)
    data.CachedStrokeSource = source
    return source
  }

  private func strokeCoordinatesSafe(points List[PathStrokePoint], width float32,
    join StrokeJoin, miterLimit float32) bool {
      let multiplier = join == StrokeJoin.Miter && miterLimit > 1.0F ? float64(miterLimit) : 1.0
      let extent = float64(width) * 0.5 * multiplier
      let limit = float64(Single.MaxValue)
      if !Finite64(extent) || extent < 0.0 || extent >= limit { return false }
      let maximum = limit - extent
      for pt in points {
        let x = float64(pt.X)
        let y = float64(pt.Y)
        if !Finite64(x) || !Finite64(y) || x > maximum || x < -maximum
          || y > maximum || y < -maximum { return false }
      }
      return true
    }

  private func flattenContour(geometry PathGeometry, contour PathContour,
    scaleX float32, scaleY float32) PathStrokePolyline? {
      if contour.Start < 0 || contour.End <= contour.Start || contour.End > geometry.QuadraticCount {
        return nil
      }
      let points = scratch.AcquirePoints()
      for index in contour.Start ... contour.End {
        let value = geometry.Quadratics[index]
        if !Finite(value.X0) || !Finite(value.Y0) || !Finite(value.CX)
          || !Finite(value.CY) || !Finite(value.X1) || !Finite(value.Y1) { return nil }
        guard let first = scaledPoint(value.X0, value.Y0, scaleX, scaleY) else { return nil }
        guard let control = scaledPoint(value.CX, value.CY, scaleX, scaleY) else { return nil }
        guard let last = scaledPoint(value.X1, value.Y1, scaleX, scaleY) else { return nil }
        if index == contour.Start { addPoint(points, first) }
        if !appendQuadratic(points, first, control, last, 0) { return nil }
      }
      if contour.Closed && points.Count > 1 && samePoint(points[0], points[points.Count - 1]) {
        points.RemoveAt(points.Count - 1)
      }
      return points.Count == 0 ? nil : scratch.AcquirePolyline(points, contour.Closed)
    }

  private func appendQuadratic(points List[PathStrokePoint], first PathStrokePoint,
    control PathStrokePoint, last PathStrokePoint, depth int32) bool {
      let dx = float64(last.X) - float64(first.X)
      let dy = float64(last.Y) - float64(first.Y)
      let lenSq = dx * dx + dy * dy
      let controlX = float64(control.X) - float64(first.X)
      let controlY = float64(control.Y) - float64(first.Y)
      let crossVal = controlX * dy - controlY * dx
      let tol = float64(FlattenTolerance)
      let flat = if lenSq > float64(PointTolerance) * float64(PointTolerance) {
        let projection = controlX * dx + controlY * dy
        let limit = tol * Math.Sqrt(lenSq)
        crossVal * crossVal <= tol * tol * lenSq && projection >= -limit && projection <= lenSq + limit
      } else {
        controlX * controlX + controlY * controlY <= tol * tol
      }
      if flat || depth >= MaximumFlattenDepth {
        addPoint(points, last)
        return true
      }
      let c1X = (float64(first.X) + float64(control.X)) * 0.5
      let c1Y = (float64(first.Y) + float64(control.Y)) * 0.5
      let c2X = (float64(control.X) + float64(last.X)) * 0.5
      let c2Y = (float64(control.Y) + float64(last.Y)) * 0.5
      let midX = (c1X + c2X) * 0.5
      let midY = (c1Y + c2Y) * 0.5
      let maxCoord = float64(Single.MaxValue)
      if !Finite64(c1X) || !Finite64(c1Y) || !Finite64(c2X) || !Finite64(c2Y) || !Finite64(midX) || !Finite64(midY)
        || Math.Abs(c1X) > maxCoord || Math.Abs(c1Y) > maxCoord
        || Math.Abs(c2X) > maxCoord || Math.Abs(c2Y) > maxCoord
        || Math.Abs(midX) > maxCoord || Math.Abs(midY) > maxCoord { return false }
      let mid = PathStrokePoint{ X: float32(midX), Y: float32(midY) }
      return appendQuadratic(points, first, PathStrokePoint{ X: float32(c1X), Y: float32(c1Y) }, mid, depth + 1)
        && appendQuadratic(points, mid, PathStrokePoint{ X: float32(c2X), Y: float32(c2Y) }, last, depth + 1)
    }

  private func scaledPoint(x float32, y float32, scaleX float32, scaleY float32) PathStrokePoint? {
    let sx = float64(x) * float64(scaleX)
    let sy = float64(y) * float64(scaleY)
    if !Finite64(sx) || !Finite64(sy) || sx > float64(Single.MaxValue) || sx < -float64(Single.MaxValue)
      || sy > float64(Single.MaxValue) || sy < -float64(Single.MaxValue) { return nil }
    let pt = PathStrokePoint{ X: float32(sx), Y: float32(sy) }
    return Finite(pt.X) && Finite(pt.Y) ? pt : nil
  }

  private func addPoint(points List[PathStrokePoint], value PathStrokePoint) {
    if !Finite(value.X) || !Finite(value.Y) { return }
    if points.Count != 0 && samePoint(points[points.Count - 1], value) { return }
    points.Add(value)
  }

  private func splitDashes(polyline PathStrokePolyline, dashes DashPattern?) List[PathStrokeSubpath] {
    let result = scratch.Subpaths
    result.Clear()
    scratch.SubpathCursor = 0
    let intervalCount = dashes?.Intervals.Count ?? 0
    if intervalCount == 0 {
      result.Add(scratch.AcquireSubpath(polyline.Points, polyline.Closed))
      return result
    }
    guard let pattern = dashes else { return result }
    scratch.EnsureDashIntervals(intervalCount)
    let intervals = scratch.DashIntervals
    var total float64 = 0.0
    for index in 0 ... intervalCount {
      let value = pattern.Intervals[index]
      if !Finite64(value) || value < 0.0 { return result }
      intervals[index] = value
      total = total + value
    }
    if !Finite64(total) || total <= 0.0 {
      result.Add(scratch.AcquireSubpath(polyline.Points, polyline.Closed))
      return result
    }
    var phase = pattern.Offset % total
    if phase < 0.0 { phase = phase + total }
    var state = startDash(intervals, intervalCount, phase)
    if polyline.Points.Count == 1 {
      if state.On {
        result.Add(scratch.AcquireSubpath(polyline.Points, polyline.Closed && intervals[state.Index] > 0.0))
      }
      return result
    }
    let edgeCount = polyline.Closed ? polyline.Points.Count : polyline.Points.Count - 1
    var active List[PathStrokePoint]? = nil
    var hadOffDistance = false
    for edgeIndex in 0 ... edgeCount {
      let first = polyline.Points[edgeIndex]
      let last = polyline.Points[edgeIndex + 1 == polyline.Points.Count ? 0 : edgeIndex + 1]
      let dx = float64(last.X) - float64(first.X)
      let dy = float64(last.Y) - float64(first.Y)
      let length = Math.Sqrt(dx * dx + dy * dy)
      if length <= 0.0 { continue }
      var distance float64 = 0.0
      while distance <= length {
        if state.Remaining <= 0.0 {
          if state.On && intervals[state.Index] == 0.0 {
            let points = scratch.AcquirePoints()
            points.Add(interpolate(first, last, float32(distance / length)))
            let dot = scratch.AcquireSubpath(points, false)
            dot.Tangent = PathStrokePoint{ X: float32(dx / length), Y: float32(dy / length) }
            result.Add(dot)
          }
          let wasOn = state.On
          state = advanceDash(state, intervals, intervalCount)
          if wasOn && !state.On {
            if let seg = active {
              result.Add(scratch.AcquireSubpath(seg, false))
              active = nil
            }
          }
          continue
        }
        if distance >= length { break }
        let step = Math.Min(length - distance, state.Remaining)
        if step <= 0.0 { break }
        let nextDistance = distance + step
        let start = interpolate(first, last, float32(distance / length))
        let finish = interpolate(first, last, float32(nextDistance / length))
        if state.On {
          if active == nil {
            active = scratch.AcquirePoints()
            active.Add(start)
          } else {
            addPoint(active, start)
          }
          addPoint(active, finish)
        } else {
          hadOffDistance = true
        }
        state.Remaining = state.Remaining - step
        if nextDistance <= distance { break }
        distance = nextDistance
      }
    }
    if let tail = active {
      if tail.Count > 1 { result.Add(scratch.AcquireSubpath(tail, false)) }
    }
    if polyline.Closed && result.Count == 1 && !hadOffDistance {
      let only = result[0].Points
      if only.Count > 1 && samePoint(only[0], polyline.Points[0])
        && samePoint(only[only.Count - 1], polyline.Points[0]) {
        result[0].Set(only, true)
      }
    }
    if polyline.Closed && result.Count > 1 {
      let firstResult = result[0].Points
      let lastResult = result[result.Count - 1].Points
      if firstResult.Count > 1 && lastResult.Count > 1
        && samePoint(firstResult[0], polyline.Points[0])
        && samePoint(lastResult[lastResult.Count - 1], polyline.Points[0]) {
          let merged = scratch.AcquirePoints()
          for pt in lastResult { merged.Add(pt) }
          for pt in firstResult { addPoint(merged, pt) }
          result[0] = scratch.AcquireSubpath(merged, false)
          result.RemoveAt(result.Count - 1)
        }
    }
    return result
  }

  private func startDash(intervals []float64, intervalCount int32, phase float64) PathDashState {
    var index int32 = 0
    var remainingPhase = phase
    for _ in 0 ... intervalCount * 2 {
      let value = intervals[index]
      if (value > 0.0 && remainingPhase < value)
        || (value == 0.0 && remainingPhase == 0.0 && index % 2 == 0) {
        return PathDashState{ Index: index, Remaining: value - remainingPhase, On: index % 2 == 0 }
      }
      if value > 0.0 { remainingPhase = remainingPhase - value }
      index = index + 1 == intervalCount ? 0 : index + 1
    }
    return PathDashState{ Index: 0, Remaining: intervals[0], On: true }
  }

  private func advanceDash(state PathDashState, intervals []float64, intervalCount int32) PathDashState {
    var index = state.Index + 1 == intervalCount ? 0 : state.Index + 1
    for _ in 0 ... intervalCount * 2 {
      if intervals[index] > 0.0 || index % 2 == 0 {
        return PathDashState{ Index: index, Remaining: intervals[index], On: index % 2 == 0 }
      }
      index = index + 1 == intervalCount ? 0 : index + 1
    }
    return PathDashState{ Index: index, Remaining: intervals[index], On: index % 2 == 0 }
  }

  private func interpolate(first PathStrokePoint, last PathStrokePoint,
    amount float32) PathStrokePoint -> PathStrokePoint{
      X: first.X + (last.X - first.X) * amount,
      Y: first.Y + (last.Y - first.Y) * amount,
    }

  private func addStroke(subpath PathStrokeSubpath, width float32,
    cap StrokeCap, join StrokeJoin, miterLimit float32) {
      let closed = subpath.Closed
      let cleaned = cleanPoints(subpath.Points, closed)
      let half = width * 0.5F
      if cleaned.Count == 1 {
        let center = cleaned[0]
        if cap == StrokeCap.Round {
          emitCap(center, subpath.Tangent, half, true)
          emitCap(center, subpath.Tangent, half, false)
        } else if cap == StrokeCap.Square {
          let forward = scale(subpath.Tangent, half)
          let normal = PathStrokePoint{ X: -forward.Y, Y: forward.X }
          emitQuad(
            add(center, add(forward, normal)),
            add(center, add(forward, scale(normal, -1.0F))),
            add(center, scale(add(forward, normal), -1.0F)),
            add(center, add(scale(forward, -1.0F), normal)))
        }
        return
      }
      if cleaned.Count < 2 { return }
      let actualClosed = closed && cleaned.Count >= 3
      let segmentCount = actualClosed ? cleaned.Count : cleaned.Count - 1
      scratch.EnsureSegments(segmentCount)
      let tangents = scratch.Tangents
      let normals = scratch.Normals
      for segmentIndex in 0 ... segmentCount {
        let first = cleaned[segmentIndex]
        let last = cleaned[segmentIndex + 1 == cleaned.Count ? 0 : segmentIndex + 1]
        let dx = last.X - first.X
        let dy = last.Y - first.Y
        let length = MathF.Sqrt(dx * dx + dy * dy)
        if length <= PointTolerance {
          tangents[segmentIndex] = PathStrokePoint{}
          normals[segmentIndex] = PathStrokePoint{}
        } else {
          let tangent = PathStrokePoint{ X: dx / length, Y: dy / length }
          tangents[segmentIndex] = tangent
          normals[segmentIndex] = PathStrokePoint{ X: -tangent.Y, Y: tangent.X }
        }
      }
      for segmentIndex in 0 ... segmentCount {
        let tangent = tangents[segmentIndex]
        if lengthSquared(tangent) <= 0.0F { continue }
        var start = cleaned[segmentIndex]
        var finish = cleaned[segmentIndex + 1 == cleaned.Count ? 0 : segmentIndex + 1]
        if !actualClosed && segmentIndex == 0 && cap == StrokeCap.Square {
          start = offset(start, tangent, -half)
        }
        if !actualClosed && segmentIndex == segmentCount - 1 && cap == StrokeCap.Square {
          finish = offset(finish, tangent, half)
        }
        let normal = normals[segmentIndex]
        emitQuad(offset(start, normal, half), offset(finish, normal, half),
          offset(finish, normal, -half), offset(start, normal, -half))
      }
      let firstJoin = actualClosed ? 0 : 1
      let lastJoin = actualClosed ? cleaned.Count : cleaned.Count - 1
      for joinIndex in firstJoin ... lastJoin {
        let previousSegment = joinIndex == 0 ? segmentCount - 1 : joinIndex - 1
        let tangentBefore = tangents[previousSegment]
        let tangentAfter = tangents[joinIndex]
        if lengthSquared(tangentBefore) <= 0.0F || lengthSquared(tangentAfter) <= 0.0F { continue }
        let center = cleaned[joinIndex]
        let turn = cross(tangentBefore, tangentAfter)
        let direction = dot(tangentBefore, tangentAfter)
        if MathF.Abs(turn) <= PointTolerance {
          if direction < 0.0F {
            addReversalJoin(center, tangentBefore, tangentAfter, half, join)
          }
        } else {
          let outerSide = turn > 0.0F ? -1.0F : 1.0F
          addJoin(center, tangentBefore, tangentAfter, half, join, miterLimit, outerSide)
          emitJoinTriangle(center, tangentBefore, tangentAfter, half, -outerSide)
        }
      }
      if !actualClosed && cap == StrokeCap.Round {
        emitCap(cleaned[0], tangents[0], half, true)
        emitCap(cleaned[cleaned.Count - 1], tangents[segmentCount - 1], half, false)
      }
    }

  private func cleanPoints(points List[PathStrokePoint], closed bool) List[PathStrokePoint] {
    var clean = true
    for i in 0 ... points.Count {
      let pt = points[i]
      if !Finite(pt.X) || !Finite(pt.Y) || (i > 0 && samePoint(points[i - 1], pt)) {
        clean = false
        break
      }
    }
    if clean && !(closed && points.Count > 1 && samePoint(points[0], points[points.Count - 1])) {
      return points
    }
    let result = scratch.AcquirePoints()
    for pt in points { addPoint(result, pt) }
    if closed && result.Count > 1 && samePoint(result[0], result[result.Count - 1]) {
      result.RemoveAt(result.Count - 1)
    }
    return result
  }

  private func addJoin(center PathStrokePoint, tangentBefore PathStrokePoint,
    tangentAfter PathStrokePoint, half float32, join StrokeJoin, miterLimit float32,
    side float32) {
      let previous = offset(center, PathStrokePoint{ X: -tangentBefore.Y * side, Y: tangentBefore.X * side }, half)
      let next = offset(center, PathStrokePoint{ X: -tangentAfter.Y * side, Y: tangentAfter.X * side }, half)
      if samePoint(previous, next) { return }
      if join == StrokeJoin.Round {
        let startAngle = MathF.Atan2(previous.Y - center.Y, previous.X - center.X)
        var delta = MathF.Atan2(next.Y - center.Y, next.X - center.X) - startAngle
        while delta > MathF.PI { delta = delta - MathF.PI * 2.0F }
        while delta < -MathF.PI { delta = delta + MathF.PI * 2.0F }
        let steps = Math.Max(1, int32(MathF.Ceiling(MathF.Abs(delta) / RoundStepRadians)))
        let polygon = scratch.Polygon
        polygon.Clear()
        polygon.Add(center)
        for index in 0 ... steps + 1 {
          let angle = startAngle + delta * float32(index) / float32(steps)
          polygon.Add(PathStrokePoint{
            X: center.X + MathF.Cos(angle) * half,
            Y: center.Y + MathF.Sin(angle) * half,
          })
        }
        emitPolygon(polygon)
        return
      }
      if join == StrokeJoin.Miter && miterLimit > 0.0F {
        let denominator = cross(tangentBefore, tangentAfter)
        if MathF.Abs(denominator) > PointTolerance {
          let distance = cross(difference(next, previous), tangentAfter) / denominator
          let miter = add(previous, scale(tangentBefore, distance))
          let miterLength = MathF.Sqrt(lengthSquared(difference(miter, center)))
          if Finite(miterLength) && miterLength <= half * miterLimit {
            emitQuad(center, previous, miter, next)
            return
          }
        }
      }
      emitTriangle(center, previous, next)
    }

  private func emitJoinTriangle(center PathStrokePoint, tangentBefore PathStrokePoint,
    tangentAfter PathStrokePoint, half float32, side float32) {
      let previous = offset(center, PathStrokePoint{ X: -tangentBefore.Y * side, Y: tangentBefore.X * side }, half)
      let next = offset(center, PathStrokePoint{ X: -tangentAfter.Y * side, Y: tangentAfter.X * side }, half)
      if !samePoint(previous, next) { emitTriangle(center, previous, next) }
    }

  private func addReversalJoin(center PathStrokePoint, tangentBefore PathStrokePoint,
    tangentAfter PathStrokePoint, half float32, join StrokeJoin) {
      if join == StrokeJoin.Round {
        addJoin(center, tangentBefore, tangentAfter, half, join, 0.0F, 1.0F)
        addJoin(center, tangentBefore, tangentAfter, half, join, 0.0F, -1.0F)
        return
      }
      emitJoinTriangle(center, tangentBefore, tangentAfter, half, 1.0F)
      emitJoinTriangle(center, tangentBefore, tangentAfter, half, -1.0F)
    }

  private func emitCap(center PathStrokePoint, tangent PathStrokePoint, half float32, start bool) {
    let normal = PathStrokePoint{ X: -tangent.Y, Y: tangent.X }
    let outward = start ? scale(tangent, -1.0F) : tangent
    let polygon = scratch.Polygon
    polygon.Clear()
    polygon.Add(center)
    for index in 0 ... CapArcSteps + 1 {
      let radial = scale(normal, capCos[index] * half)
      let forward = scale(outward, capSin[index] * half)
      polygon.Add(add(center, add(radial, forward)))
    }
    emitPolygon(polygon)
  }

  private func emitTriangle(a PathStrokePoint, b PathStrokePoint, c PathStrokePoint) {
    if !Finite(a.X) || !Finite(a.Y) || !Finite(b.X) || !Finite(b.Y) || !Finite(c.X) || !Finite(c.Y) { return }
    let area = (a.X * b.Y - b.X * a.Y) + (b.X * c.Y - c.X * b.Y) + (c.X * a.Y - a.X * c.Y)
    if !Finite(area) || MathF.Abs(area) <= PointTolerance { return }
    let contourStart = scratch.OutputQuadraticCount
    if area >= 0.0F {
      appendOutputLine(a, b)
      appendOutputLine(b, c)
      if !samePoint(c, a) { appendOutputLine(c, a) }
    } else {
      appendOutputLine(c, b)
      appendOutputLine(b, a)
      if !samePoint(a, c) { appendOutputLine(a, c) }
    }
    scratch.OutputContours[scratch.OutputContourCount] = PathContour{
      Start: contourStart, End: scratch.OutputQuadraticCount, Closed: true,
    }
    scratch.OutputContourCount++
  }

  private func emitQuad(a PathStrokePoint, b PathStrokePoint, c PathStrokePoint, d PathStrokePoint) {
    if !Finite(a.X) || !Finite(a.Y) || !Finite(b.X) || !Finite(b.Y)
      || !Finite(c.X) || !Finite(c.Y) || !Finite(d.X) || !Finite(d.Y) { return }
    let area = (a.X * b.Y - b.X * a.Y) + (b.X * c.Y - c.X * b.Y)
      + (c.X * d.Y - d.X * c.Y) + (d.X * a.Y - a.X * d.Y)
    if !Finite(area) || MathF.Abs(area) <= PointTolerance { return }
    let contourStart = scratch.OutputQuadraticCount
    if area >= 0.0F {
      appendOutputLine(a, b)
      appendOutputLine(b, c)
      appendOutputLine(c, d)
      if !samePoint(d, a) { appendOutputLine(d, a) }
    } else {
      appendOutputLine(d, c)
      appendOutputLine(c, b)
      appendOutputLine(b, a)
      if !samePoint(a, d) { appendOutputLine(a, d) }
    }
    scratch.OutputContours[scratch.OutputContourCount] = PathContour{
      Start: contourStart, End: scratch.OutputQuadraticCount, Closed: true,
    }
    scratch.OutputContourCount++
  }

  private func emitPolygon(values List[PathStrokePoint]) {
    let count = values.Count
    if count < 3 { return }
    var area float32 = 0.0F
    for index in 0 ... count {
      let cur = values[index]
      if !Finite(cur.X) || !Finite(cur.Y) { return }
      let next = values[index + 1 == count ? 0 : index + 1]
      area = area + (cur.X * next.Y - next.X * cur.Y)
    }
    if !Finite(area) || MathF.Abs(area) <= PointTolerance { return }
    let contourStart = scratch.OutputQuadraticCount
    let forward = area >= 0.0F
    let first = forward ? values[0] : values[count - 1]
    var current = first
    if forward {
      for index in 1 ... count {
        let next = values[index]
        appendOutputLine(current, next)
        current = next
      }
    } else {
      var index = count - 2
      while index >= 0 {
        let next = values[index]
        appendOutputLine(current, next)
        current = next
        index--
      }
    }
    if !samePoint(current, first) { appendOutputLine(current, first) }
    scratch.OutputContours[scratch.OutputContourCount] = PathContour{
      Start: contourStart, End: scratch.OutputQuadraticCount, Closed: true,
    }
    scratch.OutputContourCount++
  }

  private func offset(value PathStrokePoint, direction PathStrokePoint,
    amount float32) PathStrokePoint -> PathStrokePoint{
      X: value.X + direction.X * amount,
      Y: value.Y + direction.Y * amount,
    }

  private func add(left PathStrokePoint, right PathStrokePoint) PathStrokePoint ->
    PathStrokePoint{ X: left.X + right.X, Y: left.Y + right.Y }

  private func difference(left PathStrokePoint, right PathStrokePoint) PathStrokePoint ->
    PathStrokePoint{ X: left.X - right.X, Y: left.Y - right.Y }

  private func scale(value PathStrokePoint, amount float32) PathStrokePoint ->
    PathStrokePoint{ X: value.X * amount, Y: value.Y * amount }

  private func cross(left PathStrokePoint, right PathStrokePoint) float32 ->
    left.X * right.Y - left.Y * right.X

  private func dot(left PathStrokePoint, right PathStrokePoint) float32 ->
    left.X * right.X + left.Y * right.Y

  private func lengthSquared(value PathStrokePoint) float32 ->
    value.X * value.X + value.Y * value.Y

  private func samePoint(left PathStrokePoint, right PathStrokePoint) bool ->
    MathF.Abs(left.X - right.X) <= PointTolerance && MathF.Abs(left.Y - right.Y) <= PointTolerance

  private func Finite(value float32) bool -> !Single.IsNaN(value) && !Single.IsInfinity(value)

  private func Finite64(value float64) bool -> !Double.IsNaN(value) && !Double.IsInfinity(value)
}

internal data struct PathDashState {
  internal var Index int32
  internal var Remaining float64
  internal var On bool
}
