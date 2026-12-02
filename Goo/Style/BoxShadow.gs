package Goo

import System

/// Specifies one immutable outer or inset shadow. An outer shadow paints only outside the border box.
/// Shapes shadow their painted fill and stroke geometry.
public data struct BoxShadow {
  private var offsetX float32
  private var offsetY float32
  private var blur float32
  private var spread float32
  private var color Color
  private var inset bool

  /// Gets the horizontal offset in pixels.
  public prop OffsetX Length {
    get -> Length{ Unit: LengthUnit.Px, Value: offsetX }
    init -> offsetX = validateShadowPx("BoxShadow", value, "OffsetX")
  }

  /// Gets the vertical offset in pixels.
  public prop OffsetY Length {
    get -> Length{ Unit: LengthUnit.Px, Value: offsetY }
    init -> offsetY = validateShadowPx("BoxShadow", value, "OffsetY")
  }

  /// Gets the non-negative blur radius in pixels.
  public prop Blur Length {
    get -> Length{ Unit: LengthUnit.Px, Value: blur }
    init -> blur = normalizeShadowBlurPx("BoxShadow", value)
  }

  /// Gets the spread radius in pixels.
  public prop Spread Length {
    get -> Length{ Unit: LengthUnit.Px, Value: spread }
    init -> spread = validateShadowPx("BoxShadow", value, "Spread")
  }

  /// Gets the shadow color.
  public prop Color Color {
    get -> color
    init -> color = value
  }

  /// Gets whether the shadow is clipped inside the painted box or Shape silhouette.
  public prop Inset bool {
    get -> inset
    init -> inset = value
  }

  internal prop OffsetXPx float32 { get -> offsetX }
  internal prop OffsetYPx float32 { get -> offsetY }
  internal prop BlurPx float32 { get -> blur }
  internal prop SpreadPx float32 { get -> spread }
}

internal func copyBoxShadows(values []BoxShadow) []BoxShadow {
  ArgumentNullException.ThrowIfNull(values, "BoxShadows")
  let copy = [values.Length]BoxShadow
  for i in 0 ... values.Length { copy[i] = values[i] }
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
    work[i] = BoxShadow{
      OffsetX: Length{ Unit: LengthUnit.Px, Value: a.OffsetXPx + (b.OffsetXPx - a.OffsetXPx) * t },
      OffsetY: Length{ Unit: LengthUnit.Px, Value: a.OffsetYPx + (b.OffsetYPx - a.OffsetYPx) * t },
      Blur: Length{ Unit: LengthUnit.Px, Value: a.BlurPx + (b.BlurPx - a.BlurPx) * t },
      Spread: Length{ Unit: LengthUnit.Px, Value: a.SpreadPx + (b.SpreadPx - a.SpreadPx) * t },
      Color: interpolateStyleColor(a.Color, b.Color, t),
      Inset: a.Inset,
    }
  }
}

internal func validateShadowPx(typeName string, value Length, name string) float32 {
  if value.Unit == LengthUnit.Unset { return 0.0F }
  if value.Unit != LengthUnit.Px {
    throw ArgumentOutOfRangeException(name, typeName + "." + name + " accepts pixel units only")
  }
  if !value.IsFinite { throw ArgumentOutOfRangeException(name) }
  return value.Value == 0.0F ? 0.0F : value.Value
}

internal func normalizeShadowBlurPx(typeName string, value Length) float32 {
  let px = validateShadowPx(typeName, value, "Blur")
  return if px < 0.0F { 0.0F } else { px }
}
