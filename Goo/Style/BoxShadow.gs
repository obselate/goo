package Goo

import System
import System.Collections.Generic

/// Specifies one immutable outer or inset shadow. An outer shadow paints only outside the border box.
/// Shapes shadow their painted fill and stroke geometry.
public struct BoxShadow : IEquatable[BoxShadow] {
  private var offsetX float32
  private var offsetY float32
  private var blur float32
  private var spread float32
  private var color Color
  private var inset bool

  /// Initializes an empty box shadow.
  public init() { }

  /// Creates an immutable box shadow with pixel geometry.
  public init(offsetX float64, offsetY float64, blur float64, color Color, spread float64 = 0.0, inset bool = false) {
    this.offsetX = validateShadowPx("BoxShadow", offsetX, "offsetX")
    this.offsetY = validateShadowPx("BoxShadow", offsetY, "offsetY")
    this.blur = normalizeShadowBlurPx("BoxShadow", blur)
    this.spread = validateShadowPx("BoxShadow", spread, "spread")
    this.color = color
    this.inset = inset
  }

  /// Gets or initializes the horizontal offset in logical pixels.
  public prop OffsetX float64 {
    get -> float64(offsetX)
    init -> offsetX = validateShadowPx("BoxShadow", value, "OffsetX")
  }

  /// Gets or initializes the vertical offset in logical pixels.
  public prop OffsetY float64 {
    get -> float64(offsetY)
    init -> offsetY = validateShadowPx("BoxShadow", value, "OffsetY")
  }

  /// Gets or initializes the non-negative blur radius in logical pixels.
  public prop Blur float64 {
    get -> float64(blur)
    init -> blur = normalizeShadowBlurPx("BoxShadow", value)
  }

  /// Gets or initializes the spread radius in logical pixels.
  public prop Spread float64 {
    get -> float64(spread)
    init -> spread = validateShadowPx("BoxShadow", value, "Spread")
  }

  /// Gets or initializes the shadow color.
  public prop Color Color {
    get -> color
    init -> color = value
  }

  /// Gets or initializes whether the shadow is clipped inside the painted box or Shape silhouette.
  public prop Inset bool {
    get -> inset
    init -> inset = value
  }

  internal prop OffsetXPx float32 { get -> offsetX }
  internal prop OffsetYPx float32 { get -> offsetY }
  internal prop BlurPx float32 { get -> blur }
  internal prop SpreadPx float32 { get -> spread }

  /// Deconstructs the shadow into its offset, blur, spread, color, and inset components.
  public func Deconstruct(out offsetX float64, out offsetY float64, out blur float64,
    out spread float64, out color Color, out inset bool) {
    offsetX = float64(this.offsetX)
    offsetY = float64(this.offsetY)
    blur = float64(this.blur)
    spread = float64(this.spread)
    color = this.color
    inset = this.inset
  }

  /// Reports whether another box shadow has equal values.
  public func Equals(other BoxShadow) bool ->
    offsetX == other.offsetX && offsetY == other.offsetY && blur == other.blur
      && spread == other.spread && color == other.color && inset == other.inset

  /// Reports whether an object is a box shadow with equal values.
  public override func Equals(obj object?) bool -> if obj is BoxShadow other { Equals(other) } else { false }

  /// Computes a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(
      offsetX == 0.0F ? 0.0F : offsetX,
      offsetY == 0.0F ? 0.0F : offsetY,
      blur == 0.0F ? 0.0F : blur,
      spread == 0.0F ? 0.0F : spread,
      color,
      inset
    )

  /// Formats the shadow as a readable string.
  public override func ToString() string ->
    "BoxShadow { OffsetX = ${offsetX}px, OffsetY = ${offsetY}px, Blur = ${blur}px, Spread = ${spread}px, Color = $color, Inset = $inset }"
}

/// Reports whether two box shadows are equal.
public func (left BoxShadow) operator == (right BoxShadow) bool -> left.Equals(right)

/// Reports whether two box shadows differ.
public func (left BoxShadow) operator != (right BoxShadow) bool -> !left.Equals(right)

internal func copyBoxShadows(values IReadOnlyList[BoxShadow]) []BoxShadow {
  ArgumentNullException.ThrowIfNull(values, "BoxShadows")
  let copy = [values.Count]BoxShadow
  for i in 0 ... values.Count { copy[i] = values[i] }
  return copy
}

internal func singleBoxShadow(value BoxShadow) []BoxShadow -> []BoxShadow{ value }

internal func sameBoxShadows(left []?BoxShadow, right []?BoxShadow) bool {
  let leftCount = boxShadowCount(left)
  let rightCount = boxShadowCount(right)
  if leftCount != rightCount { return false }
  if Object.ReferenceEquals(left, right) { return true }
  for i in 0 ... leftCount {
    if left!![i] != right!![i] { return false }
  }
  return true
}

internal func boxShadowCount(value []?BoxShadow) int32 -> value?.Length ?? 0

internal func boxShadowAt(value []?BoxShadow, index int32) BoxShadow ->
  if let items = value { items[index] } else { BoxShadow{} }

internal func boxShadowListsCompatible(left []?BoxShadow, right []?BoxShadow) bool {
  let leftCount = boxShadowCount(left)
  let rightCount = boxShadowCount(right)
  let count = Math.Min(leftCount, rightCount)
  for i in 0 ... count {
    if left!![i].Inset != right!![i].Inset { return false }
  }
  return true
}

internal func paddedBoxShadows(value []?BoxShadow, counterpart []?BoxShadow, count int32) []BoxShadow {
  let items = [count]BoxShadow
  let ownCount = boxShadowCount(value)
  let counterpartCount = boxShadowCount(counterpart)
  for i in 0 ... count {
    if i < ownCount {
      items[i] = value!![i]
    } else {
      let inset = i < counterpartCount ? counterpart!![i].Inset : false
      items[i] = BoxShadow{ Color: Color.Transparent, Inset: inset }
    }
  }
  return items
}

internal func lerpBoxShadows(from []BoxShadow, to []BoxShadow, work []BoxShadow, t float32) {
  for i in 0 ... work.Length {
    let a = from[i]
    let b = to[i]
    work[i] = BoxShadow(
      float64(a.OffsetXPx + (b.OffsetXPx - a.OffsetXPx) * t),
      float64(a.OffsetYPx + (b.OffsetYPx - a.OffsetYPx) * t),
      float64(a.BlurPx + (b.BlurPx - a.BlurPx) * t),
      interpolateStyleColor(a.Color, b.Color, t),
      float64(a.SpreadPx + (b.SpreadPx - a.SpreadPx) * t),
      a.Inset
    )
  }
}

internal func validateShadowPx(typeName string, value float64, name string) float32 {
  let packed = float32(value)
  if !Double.IsFinite(value) || !Single.IsFinite(packed) {
    throw ArgumentOutOfRangeException(name, typeName + "." + name + " must be finite")
  }
  return packed == 0.0F ? 0.0F : packed
}

internal func normalizeShadowBlurPx(typeName string, value float64) float32 {
  let px = validateShadowPx(typeName, value, "Blur")
  return if px < 0.0F { 0.0F } else { px }
}
