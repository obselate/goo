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
    this.translateX = normalizeTransformTranslation(translateX, "translateX")
    this.translateY = normalizeTransformTranslation(translateY, "translateY")
    this.rotate = normalizeTransformRotation(rotate)
    this.scale = checkedTransformScalar(scale, "scale")
    this.scaleX = checkedTransformScalar(scaleX, "scaleX")
    this.scaleY = checkedTransformScalar(scaleY, "scaleY")
    this.skewX = checkedTransformScalar(skewX, "skewX")
    this.skewY = checkedTransformScalar(skewY, "skewY")
    this.scaleMask = uint8(7)
  }

  /// Gets or initializes the horizontal translation.
  public prop TranslateX Length {
    get {
      let value = normalizeTransformTranslation(translateX, "TranslateX")
      return value.Unit == LengthUnit.Unset ? Length{ Unit: LengthUnit.Px } : value
    }
    init -> translateX = normalizeTransformTranslation(value, "TranslateX")
  }

  /// Gets or initializes the vertical translation.
  public prop TranslateY Length {
    get {
      let value = normalizeTransformTranslation(translateY, "TranslateY")
      return value.Unit == LengthUnit.Unset ? Length{ Unit: LengthUnit.Px } : value
    }
    init -> translateY = normalizeTransformTranslation(value, "TranslateY")
  }

  /// Gets or initializes clockwise rotation in degrees.
  public prop Rotate float64 {
    get -> float64(rotate)
    init -> rotate = normalizeTransformRotation(value)
  }

  /// Gets or initializes uniform scale. The default is 1.
  public prop Scale float64 {
    get -> (scaleMask & uint8(1)) != uint8(0) ? float64(scale) : 1.0
    init {
      scale = checkedTransformScalar(value, "Scale")
      scaleMask = scaleMask | uint8(1)
    }
  }

  /// Gets or initializes horizontal scale. It multiplies with Scale. The default is 1.
  public prop ScaleX float64 {
    get -> (scaleMask & uint8(2)) != uint8(0) ? float64(scaleX) : 1.0
    init {
      scaleX = checkedTransformScalar(value, "ScaleX")
      scaleMask = scaleMask | uint8(2)
    }
  }

  /// Gets or initializes vertical scale. It multiplies with Scale. The default is 1.
  public prop ScaleY float64 {
    get -> (scaleMask & uint8(4)) != uint8(0) ? float64(scaleY) : 1.0
    init {
      scaleY = checkedTransformScalar(value, "ScaleY")
      scaleMask = scaleMask | uint8(4)
    }
  }

  /// Gets or initializes the horizontal skew angle in degrees.
  public prop SkewX float64 {
    get -> float64(skewX)
    init -> skewX = checkedTransformScalar(value, "SkewX")
  }

  /// Gets or initializes the vertical skew angle in degrees.
  public prop SkewY float64 {
    get -> float64(skewY)
    init -> skewY = checkedTransformScalar(value, "SkewY")
  }

  /// Tests whether another transform has the same normalized components.
  public func Equals(other Transform) bool ->
    sameLength(TranslateX, other.TranslateX) && sameLength(TranslateY, other.TranslateY)
      && rotate == other.rotate && Scale == other.Scale
      && ScaleX == other.ScaleX && ScaleY == other.ScaleY
      && skewX == other.skewX && skewY == other.skewY

  /// Tests whether an object is a transform with equal components.
  public override func Equals(obj object?) bool -> if obj is Transform other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(
      TranslateX, TranslateY,
      rotate == 0.0F ? 0.0F : rotate,
      Scale, ScaleX, ScaleY,
      skewX == 0.0F ? 0.0F : skewX,
      skewY == 0.0F ? 0.0F : skewY
    )

  /// Formats this transform as a readable string.
  public override func ToString() string ->
    "Transform { TranslateX = $TranslateX, TranslateY = $TranslateY, Rotate = $Rotate, Scale = $Scale, ScaleX = $ScaleX, ScaleY = $ScaleY, SkewX = $SkewX, SkewY = $SkewY }"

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

internal func normalizeTransformTranslation(value Length, name string) Length {
  if value.Unit == LengthUnit.Unset { return Length{} }
  if value.Unit == LengthUnit.Auto || value.IsIntrinsic || !value.IsFinite {
    throw ArgumentOutOfRangeException(name)
  }
  if value.Value == 0.0F && value.Unit == LengthUnit.Px { return Length{} }
  return value
}

internal func normalizeTransformRotation(value float64) float32 -> checkedTransformScalar(value, "Rotate")

internal func checkedTransformScalar(value float64, name string) float32 {
  let packed = float32(value)
  if Double.IsNaN(value) || Double.IsInfinity(value)
    || Single.IsNaN(packed) || Single.IsInfinity(packed) {
    throw ArgumentOutOfRangeException(name)
  }
  return packed
}

internal func normalizeTransformOrigin(value Length, name string) Length {
  if value.Unit == LengthUnit.Unset { return Length.Percent(50.0) }
  if value.Unit == LengthUnit.Auto || value.IsIntrinsic || !value.IsFinite {
    throw ArgumentOutOfRangeException(name)
  }
  return value
}
