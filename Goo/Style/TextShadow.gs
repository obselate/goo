package Goo

import System

/// Specifies one immutable text shadow.
public struct TextShadow : IEquatable[TextShadow] {
  private var offsetX float32
  private var offsetY float32
  private var blur float32
  private var color Color

  /// Initializes an empty text shadow.
  public init() {}

  /// Gets the horizontal offset in pixels.
  public prop OffsetX Length {
    get -> Length{ Unit: LengthUnit.Px, Value: offsetX }
    init -> offsetX = validateShadowPx("TextShadow", value, "OffsetX")
  }

  /// Gets the vertical offset in pixels.
  public prop OffsetY Length {
    get -> Length{ Unit: LengthUnit.Px, Value: offsetY }
    init -> offsetY = validateShadowPx("TextShadow", value, "OffsetY")
  }

  /// Gets the non-negative blur radius in pixels.
  public prop Blur Length {
    get -> Length{ Unit: LengthUnit.Px, Value: blur }
    init -> blur = normalizeShadowBlurPx("TextShadow", value)
  }

  /// Gets the shadow color.
  public prop Color Color {
    get -> color
    init -> color = value
  }

  internal prop OffsetXPx float32 { get -> offsetX }
  internal prop OffsetYPx float32 { get -> offsetY }
  internal prop BlurPx float32 { get -> blur }

  /// Deconstructs the text shadow into its offset, blur, and color components.
  /// @param offsetX Horizontal offset in pixels.
  /// @param offsetY Vertical offset in pixels.
  /// @param blur Blur radius in pixels.
  /// @param color Shadow color.
  public func Deconstruct(out offsetX Length, out offsetY Length, out blur Length, out color Color) {
    offsetX = OffsetX
    offsetY = OffsetY
    blur = Blur
    color = this.color
  }

  /// Reports whether another text shadow has equal values.
  /// @param other The shadow to compare with.
  /// @returns True when all fields are equal.
  public func Equals(other TextShadow) bool ->
    offsetX == other.offsetX && offsetY == other.offsetY && blur == other.blur && color == other.color

  /// Reports whether an object is a text shadow with equal values.
  /// @param obj The object to compare with.
  /// @returns True when obj is an equal TextShadow.
  public override func Equals(obj object?) bool -> if obj is TextShadow other { Equals(other) } else { false }

  /// Computes a hash code consistent with value equality.
  /// @returns The hash code.
  public override func GetHashCode() int32 ->
    HashCode.Combine(
      offsetX == 0.0F ? 0.0F : offsetX,
      offsetY == 0.0F ? 0.0F : offsetY,
      blur == 0.0F ? 0.0F : blur,
      color
    )

  /// Formats the text shadow as a readable string.
  /// @returns The formatted string.
  public override func ToString() string ->
    "TextShadow { OffsetX = ${offsetX}px, OffsetY = ${offsetY}px, Blur = ${blur}px, Color = $color }"
}

/// Reports whether two text shadows are equal.
/// @param left The first shadow.
/// @param right The second shadow.
/// @returns True when both shadows are equal.
public func (left TextShadow) operator == (right TextShadow) bool -> left.Equals(right)

/// Reports whether two text shadows differ.
/// @param left The first shadow.
/// @param right The second shadow.
/// @returns True when the shadows differ.
public func (left TextShadow) operator != (right TextShadow) bool -> !left.Equals(right)

internal class TextShadowing {
  shared {
    internal func Get(n Node) []?BoxShadow ->
      if n.HasTextShadowState { n.RareStyle?.TextShadows } else { nil }

    internal func Set(n Node, value []?BoxShadow) {
      if textShadowCount(value) == 0 {
        if let rare = n.RareStyle {
          rare.TextShadows = nil
          NodeRareStyle.Prune(n)
        }
        n.HasTextShadowState = false
        return
      }
      NodeRareStyle.Ensure(n).TextShadows = value
      n.HasTextShadowState = true
      n.SubtreeCullable = false
    }
  }
}

internal func copyTextShadows(values []TextShadow) []BoxShadow {
  ArgumentNullException.ThrowIfNull(values, "TextShadows")
  let items = [values.Length]BoxShadow
  for i in 0 ... values.Length { items[i] = textShadowPayload(values[i]) }
  return items
}

internal func singleTextShadow(value TextShadow) []BoxShadow -> []BoxShadow{ textShadowPayload(value) }

internal func textShadowCount(value []?BoxShadow) int32 -> boxShadowCount(value)

internal func textShadowAt(value []?BoxShadow, index int32) TextShadow {
  let shadow = boxShadowAt(value, index)
  return TextShadow{ OffsetX: shadow.OffsetX, OffsetY: shadow.OffsetY, Blur: shadow.Blur, Color: shadow.Color }
}

private func textShadowPayload(value TextShadow) BoxShadow -> BoxShadow{
  OffsetX: value.OffsetX, OffsetY: value.OffsetY, Blur: value.Blur, Color: value.Color,
}
