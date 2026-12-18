package Goo

import System

internal sealed class VectorPathNormalizedOwner {
  private let vx float64
  private let vy float64
  private let sw float64
  private let sh float64
  internal prop Quadratics []PathQuadratic { get; }
  internal prop Contours []PathContour { get; }
  internal prop QuadraticCount int32 { get; private set }
  internal prop ContourCount int32 { get; private set }
  internal prop ContentHash uint64 { get; private set }
  internal prop GeometryRevision uint64 { get; private set }
  internal prop HasClosedContour bool { get; private set }

  internal init(
    quadraticCapacity int32, contourCapacity int32,
    viewBoxX float64, viewBoxY float64, viewBoxWidth float64, viewBoxHeight float64
  ) {
    if quadraticCapacity < 0 || contourCapacity < 0 { throw ArgumentOutOfRangeException("capacity") }
    VectorPath.validateBox(viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight)
    vx = viewBoxX
    vy = viewBoxY
    sw = viewBoxWidth == 1.0 ? 0.0 : viewBoxWidth
    sh = viewBoxHeight == 1.0 ? 0.0 : viewBoxHeight
    Quadratics = [quadraticCapacity]PathQuadratic
    Contours = [contourCapacity]PathContour
    GeometryRevision = 1uL
    ContentHash = computeHash()
  }

  internal func Update(
    values []PathQuadratic, valueCount int32, contourValues []PathContour, contourValueCount int32
  ) bool {
    validate(values, valueCount, contourValues, contourValueCount)
    if same(values, valueCount, contourValues, contourValueCount) { return false }
    Array.Copy(values, Quadratics, valueCount)
    HasClosedContour = false
    for i in 0 ... contourValueCount {
      Contours[i] = contourValues[i]
      if contourValues[i].Closed { HasClosedContour = true }
    }
    QuadraticCount = valueCount
    ContourCount = contourValueCount
    ContentHash = computeHash()
    if GeometryRevision == uint64.MaxValue { throw OverflowException("Geometry revision overflow") }
    GeometryRevision++
    return true
  }

  internal func ContentEquals(other VectorPathNormalizedOwner) bool ->
    other != nil && ContentHash == other.ContentHash
      && same(other.Quadratics, other.QuadraticCount, other.Contours, other.ContourCount)

  private func same(qs []PathQuadratic, qn int32, cs []PathContour, cn int32) bool {
    if QuadraticCount != qn || ContourCount != cn { return false }
    for i in 0 ... qn { if !Quadratics[i].ContentEquals(qs[i]) { return false } }
    for i in 0 ... cn { if !Contours[i].ContentEquals(cs[i]) { return false } }
    return true
  }

  private func validate(qs []PathQuadratic, qn int32, cs []PathContour, cn int32) {
    if qn < 0 || cn < 0 || qn > qs.Length || cn > cs.Length
      || qn > Quadratics.Length || cn > Contours.Length { throw ArgumentOutOfRangeException("normalized") }
    for i in 0 ... qn {
      let v = qs[i]
      if !Single.IsFinite(v.X0) || !Single.IsFinite(v.Y0) || !Single.IsFinite(v.CX)
        || !Single.IsFinite(v.CY) || !Single.IsFinite(v.X1) || !Single.IsFinite(v.Y1) {
        throw ArgumentOutOfRangeException("quadratics")
      }
    }
    for i in 0 ... cn {
      let c = cs[i]
      if c.Start < 0 || c.End < c.Start || c.End > qn || (c.Closed && c.End == c.Start) {
        throw ArgumentOutOfRangeException("contours")
      }
      if c.End <= c.Start { continue }
      for j in (c.Start + 1) ... c.End {
        if qs[j].X0 != qs[j - 1].X1 || qs[j].Y0 != qs[j - 1].Y1 {
          throw ArgumentException("quadratic contour is not connected", "contours")
        }
      }
      if c.Closed && (qs[c.End - 1].X1 != qs[c.Start].X0 || qs[c.End - 1].Y1 != qs[c.Start].Y0) {
        throw ArgumentException("closed quadratic contour is not closed", "contours")
      }
    }
  }

  private func computeHash() uint64 {
    var h = CoreSubShapeHash.Mix(
      CoreSubShapeHash.Mix(CoreSubShapeHash.Box(vx, vy, sw, sh), uint64(QuadraticCount)),
      uint64(ContourCount))
    for i in 0 ... QuadraticCount {
      let v = Quadratics[i]
      h = CoreSubShapeHash.F(CoreSubShapeHash.F(CoreSubShapeHash.F(
        CoreSubShapeHash.F(CoreSubShapeHash.F(CoreSubShapeHash.F(h, v.X0), v.Y0), v.CX), v.CY), v.X1), v.Y1)
    }
    for i in 0 ... ContourCount {
      let v = Contours[i]
      h = CoreSubShapeHash.Mix(CoreSubShapeHash.Mix(
        CoreSubShapeHash.Mix(h, uint64(uint32(v.Start))), uint64(uint32(v.End))), v.Closed ? 1uL : 0uL)
    }
    return h
  }
}
