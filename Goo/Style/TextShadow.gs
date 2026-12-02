package Goo

import System

/// Specifies one immutable text shadow.
public data struct TextShadow {
  private var offsetX float32
  private var offsetY float32
  private var blur float32
  private var color Color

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
}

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
