package Goo

internal sealed class VectorPathNormalizedOwner {
  private const HashOffset uint64 = 14695981039346656037uL
  private const HashPrime uint64 = 1099511628211uL

  private let viewBoxX float64
  private let viewBoxY float64
  private let storedWidth float64
  private let storedHeight float64
  private let quadratics []PathQuadratic
  private let contours []PathContour
  private var quadraticCount int32
  private var contourCount int32
  private var contentHash uint64
  private var geometryRevision uint64
  private var hasClosedContour bool

  internal prop Quadratics []PathQuadratic{ get -> quadratics }
  internal prop Contours []PathContour{ get -> contours }
  internal prop QuadraticCount int32{ get -> quadraticCount }
  internal prop ContourCount int32{ get -> contourCount }
  internal prop ContentHash uint64{ get -> contentHash }
  internal prop GeometryRevision uint64{ get -> geometryRevision }
  internal prop HasClosedContour bool{ get -> hasClosedContour }

  internal init(quadraticCapacity int32, contourCapacity int32,
    viewBoxX float64, viewBoxY float64, viewBoxWidth float64, viewBoxHeight float64) {
      if quadraticCapacity < 0 || contourCapacity < 0 {
        throw ArgumentOutOfRangeException("capacity")
      }
      if !Double.IsFinite(viewBoxX) || !Double.IsFinite(viewBoxY) || !Double.IsFinite(viewBoxWidth)
        || !Double.IsFinite(viewBoxHeight) || viewBoxWidth <= 0.0 || viewBoxHeight <= 0.0 {
          throw ArgumentOutOfRangeException("viewBox")
        }
      this.viewBoxX = viewBoxX
      this.viewBoxY = viewBoxY
      storedWidth = viewBoxWidth == 1.0 ? 0.0 : viewBoxWidth
      storedHeight = viewBoxHeight == 1.0 ? 0.0 : viewBoxHeight
      quadratics = [quadraticCapacity]PathQuadratic
      contours = [contourCapacity]PathContour
      geometryRevision = 1uL
      contentHash = ComputeHash()
    }

  internal func Update(values []PathQuadratic, valueCount int32,
    contourValues []PathContour, contourValueCount int32) bool{
      Validate(values, valueCount, contourValues, contourValueCount)
      if Same(values, valueCount, contourValues, contourValueCount) {
        return false
      }
      Array.Copy(values, quadratics, valueCount)
      hasClosedContour = false
      for index in 0 ... contourValueCount {
        contours[index] = contourValues[index]
        if contourValues[index].Closed { hasClosedContour = true }
      }
      quadraticCount = valueCount
      contourCount = contourValueCount
      contentHash = ComputeHash()
      if geometryRevision == uint64.MaxValue {
        throw OverflowException("Vector path geometry revision overflow")
      }
      geometryRevision = geometryRevision + 1uL
      return true
    }

  internal func ContentEquals(other VectorPathNormalizedOwner) bool ->
    other != nil && contentHash == other.ContentHash
      && Same(other.Quadratics, other.QuadraticCount, other.Contours, other.ContourCount)

  private func Same(values []PathQuadratic, valueCount int32,
    contourValues []PathContour, contourValueCount int32) bool{
      if quadraticCount != valueCount || contourCount != contourValueCount {
        return false
      }
      for index in 0 ... valueCount {
        if !SameQuadratic(quadratics[index], values[index]) { return false }
      }
      for index in 0 ... contourValueCount {
        if !SameContour(contours[index], contourValues[index]) { return false }
      }
      return true
    }

  private func SameQuadratic(left PathQuadratic, right PathQuadratic) bool -> left.X0 == right.X0 && left.Y0 == right.Y0 && left.CX == right.CX
    && left.CY == right.CY && left.X1 == right.X1 && left.Y1 == right.Y1

  private func SameContour(left PathContour, right PathContour) bool -> left.Start == right.Start && left.End == right.End && left.Closed == right.Closed

  private func Validate(values []PathQuadratic, valueCount int32,
    contourValues []PathContour, contourValueCount int32) {
      if valueCount < 0 || contourValueCount < 0 || valueCount > values.Length
        || contourValueCount > contourValues.Length
        || valueCount > quadratics.Length || contourValueCount > contours.Length{
          throw ArgumentOutOfRangeException("normalized path")
        }
      for index in 0 ... valueCount {
        let value = values[index]
        if !Single.IsFinite(value.X0) || !Single.IsFinite(value.Y0) || !Single.IsFinite(value.CX)
          || !Single.IsFinite(value.CY) || !Single.IsFinite(value.X1) || !Single.IsFinite(value.Y1) {
            throw ArgumentOutOfRangeException("quadratics")
          }
      }
      for index in 0 ... contourValueCount {
        let contour = contourValues[index]
        if contour.Start < 0 || contour.End < contour.Start || contour.End > valueCount
          || (contour.Closed && contour.End == contour.Start) {
            throw ArgumentOutOfRangeException("contours")
          }
        if contour.End > contour.Start {
          let first = values[contour.Start]
          for curveIndex in (contour.Start + 1) ... contour.End {
            let previous = values[curveIndex - 1]
            let current = values[curveIndex]
            if current.X0 != previous.X1 || current.Y0 != previous.Y1 {
              throw ArgumentException("quadratic contour is not connected", "contours")
            }
          }
          if contour.Closed {
            let last = values[contour.End - 1]
            if last.X1 != first.X0 || last.Y1 != first.Y0 {
              throw ArgumentException("closed quadratic contour is not closed", "contours")
            }
          }
        }
      }
    }

  private func ComputeHash() uint64 {
    var hash = HashOffset
    hash = HashDouble(hash, viewBoxX)
    hash = HashDouble(hash, viewBoxY)
    hash = HashDouble(hash, storedWidth)
    hash = HashDouble(hash, storedHeight)
    hash = Mix(hash, uint64(quadraticCount))
    hash = Mix(hash, uint64(contourCount))
    for index in 0 ... quadraticCount {
      let value = quadratics[index]
      hash = HashFloat(hash, value.X0)
      hash = HashFloat(hash, value.Y0)
      hash = HashFloat(hash, value.CX)
      hash = HashFloat(hash, value.CY)
      hash = HashFloat(hash, value.X1)
      hash = HashFloat(hash, value.Y1)
    }
    for index in 0 ... contourCount {
      let value = contours[index]
      hash = Mix(hash, uint64(uint32(value.Start)))
      hash = Mix(hash, uint64(uint32(value.End)))
      hash = Mix(hash, value.Closed ? 1uL : 0uL)
    }
    return hash
  }

  private func HashDouble(hash uint64, value float64) uint64 -> Mix(hash, uint64(BitConverter.DoubleToInt64Bits(value == 0.0 ? 0.0 : value)))

  private func HashFloat(hash uint64, value float32) uint64 {
    let normalized = value == 0.0F ? 0.0F : value
    return Mix(hash, uint64(BitConverter.SingleToUInt32Bits(normalized)))
  }

  private func Mix(hash uint64, value uint64) uint64 -> (hash ^ value) * HashPrime
}
