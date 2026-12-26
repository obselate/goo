package Goo

import System

/// Converts an animated value to fixed scalar simulation coordinates.
/// @typeparam T animated value type
public open class MotionConverter[T] {
  private let dims int32
  private let readFn ((T, []float64) -> void)?
  private let writeFn (([]float64) -> T)?
  private var scratch []?float64

  /// Initializes a converter subclass with a fixed coordinate count.
  protected init(dimensions int32) {
    if dimensions < 1 { throw ArgumentOutOfRangeException("dimensions") }
    dims = dimensions
  }

  /// Creates a converter with a fixed coordinate count and conversion callbacks.
  public init(dimensions int32, read (T, []float64) -> void, write ([]float64) -> T) {
    if dimensions < 1 { throw ArgumentOutOfRangeException("dimensions") }
    readFn = read ?? throw ArgumentNullException("read")
    writeFn = write ?? throw ArgumentNullException("write")
    dims = dimensions
  }

  /// Gets the fixed number of scalar coordinates used by this converter.
  public prop Dimensions int32 { get -> dims }
  private func buf() []float64 -> scratch ??= [dims]float64

  /// Writes value into destination coordinates.
  public open func Read(value T, destination Span[float64]) {
    let fn = readFn ?? throw NotImplementedException("MotionConverter.Read must be overridden")
    let b = buf()
    fn(value, b)
    ReadOnlySpan[float64](b, 0, dims).CopyTo(destination)
  }

  /// Reconstructs a value from scalar coordinates.
  public open func Write(components ReadOnlySpan[float64]) T {
    let fn = writeFn ?? throw NotImplementedException("MotionConverter.Write must be overridden")
    let b = buf()
    components.Slice(0, dims).CopyTo(Span[float64](b))
    return fn(b)
  }
}

internal func motionFinite(value float64) bool -> Double.IsFinite(value)

/// Keeps a value from 0 through 1, because a spring can overshoot.
internal func clampedFraction(value float64, name string) float64 ->
  Double.IsFinite(value) ? Math.Clamp(value, 0.0, 1.0) : throw ArgumentOutOfRangeException(name)

internal func motionFiniteFloat32(value float64) bool ->
  Double.IsFinite(value) && !Single.IsInfinity(float32(value))

internal func CoreSubMotionFin(v float64, param string) float64 {
  if !Double.IsFinite(v) { throw ArgumentOutOfRangeException(param) }
  return v
}

internal func CoreSubMotionNonNeg(v float64, param string) float64 {
  if !Double.IsFinite(v) || v < 0.0 { throw ArgumentOutOfRangeException(param) }
  return v
}

private sealed class F64Conv : MotionConverter[float64](1) {
  public override func Read(v float64, d Span[float64]) -> d[0] = CoreSubMotionFin(v, "value")
  public override func Write(c ReadOnlySpan[float64]) float64 -> CoreSubMotionFin(c[0], "components")
}

private sealed class PtConv : MotionConverter[Point](2) {
  public override func Read(v Point, d Span[float64]) {
    d[0] = CoreSubMotionFin(v.X, "value")
    d[1] = CoreSubMotionFin(v.Y, "value")
  }
  public override func Write(c ReadOnlySpan[float64]) Point ->
    Point{ X: CoreSubMotionFin(c[0], "components"), Y: CoreSubMotionFin(c[1], "components") }
}

private sealed class ColConv : MotionConverter[Color](4) {
  public override func Read(v Color, d Span[float64]) {
    let a = float64(v.A01)
    d[0] = float64(v.R01) * a
    d[1] = float64(v.G01) * a
    d[2] = float64(v.B01) * a
    d[3] = a
  }
  public override func Write(c ReadOnlySpan[float64]) Color {
    let a = Math.Clamp(c[3], 0.0, 1.0)
    return a <= 0.0 ? Color.Transparent
      : Color.FromNormalized(float32(c[0] / a), float32(c[1] / a), float32(c[2] / a), float32(a))
  }
}

private sealed class LenConv(unit LengthUnit) : MotionConverter[Length](1) {
  public override func Read(v Length, d Span[float64]) {
    let m = float64(v.Value)
    if v.Unit != unit || !Double.IsFinite(m) { throw ArgumentException("Length unit mismatch", "value") }
    d[0] = m
  }
  public override func Write(c ReadOnlySpan[float64]) Length {
    if !motionFiniteFloat32(c[0]) { throw ArgumentOutOfRangeException("components") }
    return Length{ Unit: unit, Value: float32(c[0]) }
  }
}

internal shared class MotionConverters {
  internal let Float64 MotionConverter[float64] = F64Conv()
  internal let Point MotionConverter[Point] = PtConv()
  internal let Color MotionConverter[Color] = ColConv()
  private let lens []MotionConverter[Length]? = []MotionConverter[Length]?{
    nil, LenConv(LengthUnit.Px), LenConv(LengthUnit.Percent), nil, LenConv(LengthUnit.Em),
    LenConv(LengthUnit.Rem), LenConv(LengthUnit.Vw), LenConv(LengthUnit.Vh),
    LenConv(LengthUnit.Vmin), LenConv(LengthUnit.Vmax),
  }

  internal func For[T](initial T) MotionConverter[T] {
    if typeof(T) == typeof(float64) { return cast[MotionConverter[T]](Float64 as object) }
    if typeof(T) == typeof(Point) { return cast[MotionConverter[T]](Point as object) }
    if typeof(T) == typeof(Color) { return cast[MotionConverter[T]](Color as object) }
    if typeof(T) == typeof(Length) {
      let i = int32(cast[Length](initial as object).Unit)
      let c = (i >= 0 && i < lens.Length ? lens[i] : nil)
        ?? throw ArgumentException("Length animation requires a concrete unit", "initial")
      return cast[MotionConverter[T]](c as object)
    }
    throw NotSupportedException("No built-in MotionConverter for ${typeof(T).Name}")
  }
}
