package Goo

import System

/// Specifies one normalized 2D element transform.
/// Scale runs first, then skew, then rotation, then translation.
public struct Transform : IEquatable[Transform] {
  private var translateX Length
  private var translateY Length
  private var rotate float32
  private var scale float32
  private var scaleX float32
  private var scaleY float32
  private var skewX float32
  private var skewY float32
  private var scaleMask uint8

  /// Initializes an identity transform.
  public init() { }

  /// Initializes a transform with explicit components.
  public init(translateX Length = default(Length), translateY Length = default(Length),
    rotate float64 = 0.0, scale float64 = 1.0, scaleX float64 = 1.0, scaleY float64 = 1.0,
    skewX float64 = 0.0, skewY float64 = 0.0) {
    this.translateX = normTrans(translateX, "translateX")
    this.translateY = normTrans(translateY, "translateY")
    this.rotate = chkScalar(rotate, "Rotate")
    this.scale = chkScalar(scale, "scale")
    this.scaleX = chkScalar(scaleX, "scaleX")
    this.scaleY = chkScalar(scaleY, "scaleY")
    this.skewX = chkScalar(skewX, "skewX")
    this.skewY = chkScalar(skewY, "skewY")
    this.scaleMask = uint8(7)
  }

  private func getTrans(v Length, name string) Length {
    let norm = normTrans(v, name)
    return norm.Unit == LengthUnit.Unset ? Length{ Unit: LengthUnit.Px } : norm
  }
  private func setScale(ref slot float32, bit uint8, v float64, name string) {
    slot = chkScalar(v, name)
    scaleMask = scaleMask | bit
  }

  /// Gets or initializes the horizontal translation.
  public prop TranslateX Length {
    get -> getTrans(translateX, "TranslateX") init -> translateX = normTrans(value, "TranslateX") }
  /// Gets or initializes the vertical translation.
  public prop TranslateY Length {
    get -> getTrans(translateY, "TranslateY") init -> translateY = normTrans(value, "TranslateY") }
  /// Gets or initializes clockwise rotation in degrees.
  public prop Rotate float64 { get -> float64(rotate) init -> rotate = chkScalar(value, "Rotate") }
  /// Gets or initializes uniform scale. The default is 1.
  public prop Scale float64 {
    get -> (scaleMask & uint8(1)) != uint8(0) ? float64(scale) : 1.0
    init -> setScale(ref scale, uint8(1), value, "Scale")
  }
  /// Gets or initializes horizontal scale. It multiplies with Scale. The default is 1.
  public prop ScaleX float64 {
    get -> (scaleMask & uint8(2)) != uint8(0) ? float64(scaleX) : 1.0
    init -> setScale(ref scaleX, uint8(2), value, "ScaleX")
  }
  /// Gets or initializes vertical scale. It multiplies with Scale. The default is 1.
  public prop ScaleY float64 {
    get -> (scaleMask & uint8(4)) != uint8(0) ? float64(scaleY) : 1.0
    init -> setScale(ref scaleY, uint8(4), value, "ScaleY")
  }
  /// Gets or initializes the horizontal skew angle in degrees.
  public prop SkewX float64 { get -> float64(skewX) init -> skewX = chkScalar(value, "SkewX") }
  /// Gets or initializes the vertical skew angle in degrees.
  public prop SkewY float64 { get -> float64(skewY) init -> skewY = chkScalar(value, "SkewY") }

  /// Tests whether another transform has the same normalized components.
  public func Equals(other Transform) bool ->
    sameLength(TranslateX, other.TranslateX) && sameLength(TranslateY, other.TranslateY)
      && rotate == other.rotate && Scale == other.Scale && ScaleX == other.ScaleX
      && ScaleY == other.ScaleY && skewX == other.skewX && skewY == other.skewY

  /// Tests whether an object is a transform with equal components.
  public override func Equals(obj object?) bool ->
    if obj is Transform other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(TranslateX, TranslateY, rotate == 0.0F ? 0.0F : rotate,
      Scale, ScaleX, ScaleY, skewX == 0.0F ? 0.0F : skewX, skewY == 0.0F ? 0.0F : skewY)

  /// Formats this transform as a readable string.
  public override func ToString() string ->
    "Transform { TranslateX = $TranslateX, TranslateY = $TranslateY, Rotate = $Rotate, "
      + "Scale = $Scale, ScaleX = $ScaleX, ScaleY = $ScaleY, SkewX = $SkewX, SkewY = $SkewY }"

  shared {
    /// Gets the identity transform.
    public prop Identity Transform { get -> Transform{} }
    /// Creates a translation transform.
    public func Translation(x Length, y Length) Transform -> Transform(translateX: x, translateY: y)
    /// Creates a clockwise rotation transform in degrees.
    public func Rotation(degrees float64) Transform -> Transform(rotate: degrees)
    /// Creates a uniform scale transform.
    public func Scaling(factor float64) Transform -> Transform(scale: factor)
    /// Creates a non-uniform scale transform.
    public func Scaling(x float64, y float64) Transform -> Transform(scaleX: x, scaleY: y)
    /// Creates a skew transform in degrees.
    public func Skew(x float64, y float64) Transform -> Transform(skewX: x, skewY: y)
  }
}

/// Tests two transforms for normalized component equality.
public func (left Transform) operator == (right Transform) bool -> left.Equals(right)
/// Tests two transforms for normalized component inequality.
public func (left Transform) operator != (right Transform) bool -> !left.Equals(right)

private func checkFiniteLen(v Length, name string) {
  if v.Unit == LengthUnit.Auto || v.IsIntrinsic || !v.IsFinite { throw ArgumentOutOfRangeException(name) }
}

private func normTrans(value Length, name string) Length {
  if value.Unit == LengthUnit.Unset { return Length{} }
  checkFiniteLen(value, name)
  return value.Value == 0.0F && value.Unit == LengthUnit.Px ? Length{} : value
}

private func chkScalar(value float64, name string) float32 {
  let packed = float32(value)
  if !Double.IsFinite(value) || !Single.IsFinite(packed) { throw ArgumentOutOfRangeException(name) }
  return packed
}

internal func normalizeTransformOrigin(value Length, name string) Length {
  if value.Unit == LengthUnit.Unset { return Length.Percent(50.0) }
  checkFiniteLen(value, name)
  return value
}
