package Goo

import System
import System.Collections.Generic

/// Specifies one immutable text shadow.
public struct TextShadow : IEquatable[TextShadow] {
  private var offsetX float32
  private var offsetY float32
  private var blur float32
  private var color Color

  /// Initializes an empty text shadow.
  public init() { }

  /// Creates an immutable text shadow with pixel geometry.
  public init(offsetX float64, offsetY float64, blur float64, color Color) {
    this.offsetX = validateShadowPx("TextShadow", offsetX, "offsetX")
    this.offsetY = validateShadowPx("TextShadow", offsetY, "offsetY")
    this.blur = normalizeShadowBlurPx("TextShadow", blur)
    this.color = color
  }

  /// Gets or initializes the horizontal offset in logical pixels.
  public prop OffsetX float64 {
    get -> float64(offsetX)
    init -> offsetX = validateShadowPx("TextShadow", value, "OffsetX")
  }

  /// Gets or initializes the vertical offset in logical pixels.
  public prop OffsetY float64 {
    get -> float64(offsetY)
    init -> offsetY = validateShadowPx("TextShadow", value, "OffsetY")
  }

  /// Gets or initializes the non-negative blur radius in logical pixels.
  public prop Blur float64 {
    get -> float64(blur)
    init -> blur = normalizeShadowBlurPx("TextShadow", value)
  }

  /// Gets or initializes the shadow color.
  public prop Color Color {
    get -> color
    init -> color = value
  }

  internal prop OffsetXPx float32 { get -> offsetX }
  internal prop OffsetYPx float32 { get -> offsetY }
  internal prop BlurPx float32 { get -> blur }

  /// Deconstructs the text shadow into its offset, blur, and color components.
  public func Deconstruct(out offsetX float64, out offsetY float64, out blur float64, out color Color) {
    offsetX = float64(this.offsetX)
    offsetY = float64(this.offsetY)
    blur = float64(this.blur)
    color = this.color
  }

  /// Reports whether another text shadow has equal values.
  public func Equals(other TextShadow) bool ->
    offsetX == other.offsetX && offsetY == other.offsetY && blur == other.blur && color == other.color

  /// Reports whether an object is a text shadow with equal values.
  public override func Equals(obj object?) bool -> if obj is TextShadow other { Equals(other) } else { false }

  /// Computes a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(
      offsetX == 0.0F ? 0.0F : offsetX,
      offsetY == 0.0F ? 0.0F : offsetY,
      blur == 0.0F ? 0.0F : blur,
      color
    )

  /// Formats the text shadow as a readable string.
  public override func ToString() string ->
    "TextShadow { OffsetX = ${offsetX}px, OffsetY = ${offsetY}px, Blur = ${blur}px, Color = $color }"
}

/// Reports whether two text shadows are equal.
public func (left TextShadow) operator == (right TextShadow) bool -> left.Equals(right)

/// Reports whether two text shadows differ.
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

internal func copyTextShadows(values IReadOnlyList[TextShadow]) []BoxShadow {
  ArgumentNullException.ThrowIfNull(values, "TextShadows")
  let items = [values.Count]BoxShadow
  for i in 0 ... values.Count { items[i] = textShadowPayload(values[i]) }
  return items
}

internal func singleTextShadow(value TextShadow) []BoxShadow -> []BoxShadow{ textShadowPayload(value) }

internal func textShadowCount(value []?BoxShadow) int32 -> boxShadowCount(value)

internal func textShadowAt(value []?BoxShadow, index int32) TextShadow {
  let shadow = boxShadowAt(value, index)
  return TextShadow(shadow.OffsetX, shadow.OffsetY, shadow.Blur, shadow.Color)
}

private func textShadowPayload(value TextShadow) BoxShadow ->
  BoxShadow(value.OffsetX, value.OffsetY, value.Blur, value.Color)
