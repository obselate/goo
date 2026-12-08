package Goo

import System

/// Converts an animated value to fixed scalar simulation coordinates.
/// @typeparam T animated value type
public open class MotionConverter[T] {
  private let dimensions int32
  private let readValue ((T, []float64) -> void)?
  private let writeValue (([]float64) -> T)?
  private var scratch []?float64

  /// Initializes a converter subclass with a fixed coordinate count.
  protected init(dimensions int32) {
    if dimensions < 1 { throw ArgumentOutOfRangeException("dimensions") }
    this.dimensions = dimensions
  }

  /// Creates a converter with a fixed coordinate count and conversion callbacks.
  public init(dimensions int32, read (T, []float64) -> void, write ([]float64) -> T) {
    if dimensions < 1 { throw ArgumentOutOfRangeException("dimensions") }
    if read == nil { throw ArgumentNullException("read") }
    if write == nil { throw ArgumentNullException("write") }
    this.dimensions = dimensions
    readValue = read
    writeValue = write
  }

  /// Gets the fixed number of scalar coordinates used by this converter.
  public prop Dimensions int32 { get -> dimensions }

  /// Writes value into destination coordinates.
  public open func Read(value T, destination Span[float64]) {
    guard let fn = readValue else { throw NotImplementedException("MotionConverter.Read must be overridden") }
    let buf = scratch ?? [dimensions]float64
    scratch = buf
    fn(value, buf)
    ReadOnlySpan[float64](buf, 0, dimensions).CopyTo(destination)
  }

  /// Reconstructs a value from scalar coordinates.
  public open func Write(components ReadOnlySpan[float64]) T {
    guard let fn = writeValue else { throw NotImplementedException("MotionConverter.Write must be overridden") }
    let buf = scratch ?? [dimensions]float64
    scratch = buf
    components.Slice(0, dimensions).CopyTo(Span[float64](buf))
    return fn(buf)
  }
}

internal func motionFinite(value float64) bool -> !Double.IsNaN(value) && !Double.IsInfinity(value)

internal func motionFiniteFloat32(value float64) bool -> motionFinite(value) && !Single.IsInfinity(float32(value))

private sealed class Float64MotionConverter : MotionConverter[float64] {
  internal init() : base(1) { }

  public override func Read(value float64, destination Span[float64]) {
    if !motionFinite(value) { throw ArgumentOutOfRangeException("value") }
    destination[0] = value
  }

  public override func Write(components ReadOnlySpan[float64]) float64 {
    if !motionFinite(components[0]) { throw ArgumentOutOfRangeException("components") }
    return components[0]
  }
}

private sealed class PointMotionConverter : MotionConverter[Point] {
  internal init() : base(2) { }

  public override func Read(value Point, destination Span[float64]) {
    if !motionFinite(value.X) || !motionFinite(value.Y) { throw ArgumentOutOfRangeException("value") }
    destination[0] = value.X
    destination[1] = value.Y
  }

  public override func Write(components ReadOnlySpan[float64]) Point {
    if !motionFinite(components[0]) || !motionFinite(components[1]) { throw ArgumentOutOfRangeException("components") }
    return Point{ X: components[0], Y: components[1] }
  }
}

private sealed class ColorMotionConverter : MotionConverter[Color] {
  internal init() : base(4) { }

  public override func Read(value Color, destination Span[float64]) {
    let a = float64(value.A01)
    destination[0] = float64(value.R01) * a
    destination[1] = float64(value.G01) * a
    destination[2] = float64(value.B01) * a
    destination[3] = a
  }

  public override func Write(components ReadOnlySpan[float64]) Color {
    let a = Math.Clamp(components[3], 0.0, 1.0)
    if a <= 0.0 { return Color.Transparent }
    return Color.FromNormalized(
      float32(components[0] / a),
      float32(components[1] / a),
      float32(components[2] / a),
      float32(a)
    )
  }
}

private sealed class LengthMotionConverter : MotionConverter[Length] {
  private let unit LengthUnit

  internal init(unit LengthUnit) : base(1) {
    this.unit = unit
  }

  public override func Read(value Length, destination Span[float64]) {
    let magnitude = float64(value.Value)
    if value.Unit != unit || !motionFinite(magnitude) {
      throw ArgumentException("Length animation requires a matching unit", "value")
    }
    destination[0] = magnitude
  }

  public override func Write(components ReadOnlySpan[float64]) Length {
    let value = components[0]
    if !motionFiniteFloat32(value) { throw ArgumentOutOfRangeException("components") }
    return Length{ Unit: unit, Value: float32(value) }
  }
}

internal shared class MotionConverters {
  internal let Float64 MotionConverter[float64] = Float64MotionConverter()
  internal let Point MotionConverter[Point] = PointMotionConverter()
  internal let Color MotionConverter[Color] = ColorMotionConverter()
  private let pixelLength MotionConverter[Length] = LengthMotionConverter(LengthUnit.Px)
  private let percentLength MotionConverter[Length] = LengthMotionConverter(LengthUnit.Percent)
  private let emLength MotionConverter[Length] = LengthMotionConverter(LengthUnit.Em)
  private let remLength MotionConverter[Length] = LengthMotionConverter(LengthUnit.Rem)
  private let vwLength MotionConverter[Length] = LengthMotionConverter(LengthUnit.Vw)
  private let vhLength MotionConverter[Length] = LengthMotionConverter(LengthUnit.Vh)
  private let vminLength MotionConverter[Length] = LengthMotionConverter(LengthUnit.Vmin)
  private let vmaxLength MotionConverter[Length] = LengthMotionConverter(LengthUnit.Vmax)

  internal func For[T](initial T) MotionConverter[T] {
    if typeof(T) == typeof(float64) { return cast[MotionConverter[T]](Float64 as object) }
    if typeof(T) == typeof(Point) { return cast[MotionConverter[T]](Point as object) }
    if typeof(T) == typeof(Color) { return cast[MotionConverter[T]](Color as object) }
    if typeof(T) == typeof(Length) {
      let len = cast[Length](initial as object)
      return cast[MotionConverter[T]](ForLength(len) as object)
    }
    throw NotSupportedException("No built-in MotionConverter for ${typeof(T).Name}: pass an explicit MotionConverter[${typeof(T).Name}].")
  }

  internal func ForLength(initial Length) MotionConverter[Length] -> switch initial.Unit {
    case LengthUnit.Px: pixelLength
    case LengthUnit.Percent: percentLength
    case LengthUnit.Em: emLength
    case LengthUnit.Rem: remLength
    case LengthUnit.Vw: vwLength
    case LengthUnit.Vh: vhLength
    case LengthUnit.Vmin: vminLength
    case LengthUnit.Vmax: vmaxLength
    case _: throw ArgumentException("Length animation requires a concrete unit", "initial")
  }
}
