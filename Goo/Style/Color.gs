package Goo

import System
import System.Collections.Generic
import System.Globalization

/// Specifies an immutable normalized RGBA color.
public data struct Color {
  private var r float32
  private var g float32
  private var b float32
  private var a float32

  /// Gets the normalized red channel.
  public prop R float32{ get -> r }
  /// Gets the normalized green channel.
  public prop G float32{ get -> g }
  /// Gets the normalized blue channel.
  public prop B float32{ get -> b }
  /// Gets the normalized alpha channel.
  public prop A float32{ get -> a }

  internal func ContentEquals(other Color) bool ->
    r.Equals(other.r) && g.Equals(other.g) && b.Equals(other.b) && a.Equals(other.a)

  /// Returns this color with a normalized alpha channel.
  /// @param alpha The alpha channel from 0 through 1.
  /// @returns A color with the specified alpha channel.
  public func WithAlpha(alpha float64) Color -> Color { r: r, g: g, b: b, a: normalizeAlpha(alpha) }

  internal func ToPackedRgba() uint32 {
    let alpha = uint32(clamp255(a))
    let red = uint32(clamp255(r))
    let green = uint32(clamp255(g))
    let blue = uint32(clamp255(b))
    return (red << 24) | (green << 16) | (blue << 8) | alpha
  }

  shared {
    /// Creates an opaque color from 8-bit channels.
    /// @param r The red channel from 0 through 255.
    /// @param g The green channel from 0 through 255.
    /// @param b The blue channel from 0 through 255.
    /// @returns A normalized opaque color.
    public func Rgb(r int32, g int32, b int32) Color -> Rgba(r, g, b, 255)

    /// Creates a color from 8-bit channels.
    /// @param r The red channel from 0 through 255.
    /// @param g The green channel from 0 through 255.
    /// @param b The blue channel from 0 through 255.
    /// @param a The alpha channel from 0 through 255.
    /// @returns A normalized color.
    public func Rgba(r int32, g int32, b int32, a int32) Color -> Color {
      r: float32(clampByte(r)) / 255.0F,
      g: float32(clampByte(g)) / 255.0F,
      b: float32(clampByte(b)) / 255.0F,
      a: float32(clampByte(a)) / 255.0F,
    }

    /// Creates an opaque color from a 24-bit 0xRRGGBB integer literal.
    /// @param rgb The 24-bit color value from 0x000000 through 0xFFFFFF.
    /// @returns A normalized opaque color.
    public func Hex(rgb uint32) Color {
      if rgb > 0xFFFFFFu { throw ArgumentOutOfRangeException("rgb") }
      return Rgba(int32((rgb >> 16) & 255u), int32((rgb >> 8) & 255u), int32(rgb & 255u), 255)
    }

    /// Linearly interpolates between two colors in premultiplied RGBA space.
    /// @param from The start color at t = 0.
    /// @param to The end color at t = 1.
    /// @param t The interpolation factor, clamped to 0 through 1.
    /// @returns The interpolated color.
    public func Lerp(from Color, to Color, t float64) Color {
      if Double.IsNaN(t) { throw ArgumentOutOfRangeException("t") }
      let clamped = if t <= 0.0 { 0.0F } else if t >= 1.0 { 1.0F } else { float32(t) }
      return interpolateStyleColor(from, to, clamped)
    }

    /// Creates a color from normalized (0-1) channels, clamping out-of-range
    /// values and rejecting NaN. Unlike `Rgba`, this does not round-trip
    /// through 8-bit, so it is the precise constructor for interpolated colors.
    /// @param r The red channel from 0 through 1.
    /// @param g The green channel from 0 through 1.
    /// @param b The blue channel from 0 through 1.
    /// @param a The alpha channel from 0 through 1.
    /// @returns A normalized color.
    public func FromNormalized(r float32, g float32, b float32, a float32) Color -> Color {
      r: normalizeChannel(r, "r"),
      g: normalizeChannel(g, "g"),
      b: normalizeChannel(b, "b"),
      a: normalizeChannel(a, "a"),
    }

    /// Parses a CSS hexadecimal, rgb(), rgba(), hsl(), hsla(), or named color.
    /// @param value The CSS color string to parse.
    /// @returns The parsed color.
    public func Parse(value string) Color {
      if value == nil { throw ArgumentNullException("value") }
      guard let color = TryParse(value) else {
        throw FormatException("Invalid CSS color: " + value)
      }
      return color
    }

    /// Parses a CSS hexadecimal, rgb(), rgba(), hsl(), hsla(), or named color, or returns nil.
    /// @param value The CSS color string to parse.
    /// @returns The parsed color, or nil when the value is invalid.
    public func TryParse(value string) Color? {
      if value == nil || value.Length == 0 { return nil }
      let span = value.AsSpan().Trim()
      if span.Length == 0 { return nil }
      if span[0] == '#' { return parseHexColor(span) }
      let paren = span.IndexOf('(')
      if paren > 0 { return parseFunctionalColor(span, paren) }
      return parseNamedColor(span)
    }

    /// Gets opaque white.
    public prop White Color{ get -> Rgb(255, 255, 255) }
    /// Gets opaque black.
    public prop Black Color{ get -> Rgb(0, 0, 0) }
    /// Gets transparent black.
    public prop Transparent Color{ get -> Rgba(0, 0, 0, 0) }
  }
}

internal func clampByte(value int32) int32 {
  if value < 0 { return 0 }
  return if value > 255 { 255 } else { value }
}

internal func normalizeAlpha(value float64) float32 {
  if Double.IsNaN(value) { throw ArgumentOutOfRangeException("alpha") }
  if value <= 0.0 { return 0.0F }
  return if value >= 1.0 { 1.0F } else { float32(value) }
}

internal func normalizeChannel(value float32, name string) float32 {
  if Single.IsNaN(value) { throw ArgumentOutOfRangeException(name) }
  if value <= 0.0F { return 0.0F }
  return if value >= 1.0F { 1.0F } else { value }
}

internal func clamp255(value float32) int32 -> clampByte(int32(value * 255.0F + 0.5F))

internal func transparent(value Color) bool -> value.R == 0.0F && value.G == 0.0F && value.B == 0.0F && value.A == 0.0F

internal func defaultSelectionColor() Color -> Color.FromNormalized(0.25F, 0.45F, 1.0F, 0.35F)

internal func parseHexColor(value ReadOnlySpan[char]) Color? {
  switch value.Length {
    case 4 {
      let r = hexValue(value[1])
      let g = hexValue(value[2])
      let b = hexValue(value[3])
      return if r < 0 || g < 0 || b < 0 { nil } else { Color.Rgba(r * 17, g * 17, b * 17, 255) }
    }
    case 5 {
      let r = hexValue(value[1])
      let g = hexValue(value[2])
      let b = hexValue(value[3])
      let a = hexValue(value[4])
      return if r < 0 || g < 0 || b < 0 || a < 0 { nil } else { Color.Rgba(r * 17, g * 17, b * 17, a * 17) }
    }
    case 7 {
      let r = hexByte(value, 1)
      let g = hexByte(value, 3)
      let b = hexByte(value, 5)
      return if r < 0 || g < 0 || b < 0 { nil } else { Color.Rgba(r, g, b, 255) }
    }
    case 9 {
      let r = hexByte(value, 1)
      let g = hexByte(value, 3)
      let b = hexByte(value, 5)
      let a = hexByte(value, 7)
      return if r < 0 || g < 0 || b < 0 || a < 0 { nil } else { Color.Rgba(r, g, b, a) }
    }
    case _ { return nil }
  }
  return nil
}

internal func hexByte(value ReadOnlySpan[char], index int32) int32 {
  let high = hexValue(value[index])
  let low = hexValue(value[index + 1])
  return if high < 0 || low < 0 { -1 } else { high * 16 + low }
}

private func parseFunctionalColor(span ReadOnlySpan[char], paren int32) Color? {
  if span[span.Length - 1] != ')' { return nil }
  let name = span.Slice(0, paren)
  let isRgb = name.Equals("rgb", StringComparison.OrdinalIgnoreCase)
    || name.Equals("rgba", StringComparison.OrdinalIgnoreCase)
  let isHsl = !isRgb && (name.Equals("hsl", StringComparison.OrdinalIgnoreCase)
    || name.Equals("hsla", StringComparison.OrdinalIgnoreCase))
  if !isRgb && !isHsl { return nil }
  let body = span.Slice(paren + 1, span.Length - paren - 2).Trim()
  if body.Length == 0 { return nil }
  let hasComma = body.IndexOf(',') >= 0
  let hasSlash = body.IndexOf('/') >= 0
  if hasComma && hasSlash { return nil }
  var cursor = 0
  let (s0, l0) = readCssColorTokenRange(body, ref cursor, hasComma)
  if l0 == 0 || !consumeCssSeparator(body, ref cursor, hasComma, false) { return nil }
  let (s1, l1) = readCssColorTokenRange(body, ref cursor, hasComma)
  if l1 == 0 || !consumeCssSeparator(body, ref cursor, hasComma, false) { return nil }
  let (s2, l2) = readCssColorTokenRange(body, ref cursor, hasComma)
  if l2 == 0 { return nil }
  let p0 = body.Slice(s0, l0)
  let p1 = body.Slice(s1, l1)
  let p2 = body.Slice(s2, l2)
  skipCssWhitespace(body, ref cursor)
  var alpha = 1.0F
  if cursor < body.Length {
    if !consumeCssSeparator(body, ref cursor, hasComma, !hasComma) { return nil }
    let (s3, l3) = readCssColorTokenRange(body, ref cursor, hasComma)
    if l3 == 0 { return nil }
    skipCssWhitespace(body, ref cursor)
    if cursor != body.Length { return nil }
    guard let parsedAlpha = parseCssAlpha(body.Slice(s3, l3)) else { return nil }
    alpha = parsedAlpha
  }
  if isRgb {
    guard let r = parseCssRgbChannel(p0), let g = parseCssRgbChannel(p1),
      let b = parseCssRgbChannel(p2) else { return nil }
    return Color.FromNormalized(r, g, b, alpha)
  }
  guard let h = parseCssHue(p0), let s = parseCssPercent(p1),
    let l = parseCssPercent(p2) else { return nil }
  return hslToColor(h, s, l, alpha)
}

private func skipCssWhitespace(span ReadOnlySpan[char], ref cursor int32) {
  while cursor < span.Length && char.IsWhiteSpace(span[cursor]) { cursor++ }
}

private func readCssColorTokenRange(span ReadOnlySpan[char], ref cursor int32, comma bool) (int32, int32) {
  skipCssWhitespace(span, ref cursor)
  let start = cursor
  while cursor < span.Length {
    let ch = span[cursor]
    if char.IsWhiteSpace(ch) || (comma && ch == ',') || (!comma && ch == '/') { break }
    cursor++
  }
  return (start, cursor - start)
}

private func consumeCssSeparator(span ReadOnlySpan[char], ref cursor int32, comma bool, slash bool) bool {
  skipCssWhitespace(span, ref cursor)
  if cursor >= span.Length { return false }
  if comma {
    if span[cursor] != ',' { return false }
    cursor++
    return true
  }
  if slash {
    if span[cursor] != '/' { return false }
    cursor++
    return true
  }
  return span[cursor] != ',' && span[cursor] != '/'
}

private func parseCssFloat(token ReadOnlySpan[char], out value float64) bool ->
  float64.TryParse(token, NumberStyles.Float, CultureInfo.InvariantCulture, out value) && Double.IsFinite(value)

private func clamp01Float(value float64) float32 ->
  if value <= 0.0 { 0.0F } else if value >= 1.0 { 1.0F } else { float32(value) }

private func parseCssRgbChannel(token ReadOnlySpan[char]) float32? {
  if token[token.Length - 1] == '%' {
    if !parseCssFloat(token.Slice(0, token.Length - 1), out var pct) { return nil }
    return clamp01Float(pct / 100.0)
  }
  if !parseCssFloat(token, out var num) { return nil }
  return clamp01Float(num / 255.0)
}

private func parseCssAlpha(token ReadOnlySpan[char]) float32? {
  if token[token.Length - 1] == '%' {
    if !parseCssFloat(token.Slice(0, token.Length - 1), out var pct) { return nil }
    return clamp01Float(pct / 100.0)
  }
  if !parseCssFloat(token, out var num) { return nil }
  return clamp01Float(num)
}

private func parseCssPercent(token ReadOnlySpan[char]) float64? {
  if token.Length < 2 || token[token.Length - 1] != '%' { return nil }
  if !parseCssFloat(token.Slice(0, token.Length - 1), out var pct) { return nil }
  return Math.Clamp(pct / 100.0, 0.0, 1.0)
}

private func parseCssHue(token ReadOnlySpan[char]) float64? {
  var number = token
  var factor = 1.0
  if token.Length > 4 && token.Slice(token.Length - 4).Equals("turn", StringComparison.OrdinalIgnoreCase) {
    number = token.Slice(0, token.Length - 4)
    factor = 360.0
  } else if token.Length > 4 && token.Slice(token.Length - 4).Equals("grad", StringComparison.OrdinalIgnoreCase) {
    number = token.Slice(0, token.Length - 4)
    factor = 0.9
  } else if token.Length > 3 && token.Slice(token.Length - 3).Equals("deg", StringComparison.OrdinalIgnoreCase) {
    number = token.Slice(0, token.Length - 3)
  } else if token.Length > 3 && token.Slice(token.Length - 3).Equals("rad", StringComparison.OrdinalIgnoreCase) {
    number = token.Slice(0, token.Length - 3)
    factor = 180.0 / Math.PI
  }
  if number.Length == 0 || !parseCssFloat(number, out var raw) { return nil }
  let deg = (raw * factor) % 360.0
  return deg < 0.0 ? deg + 360.0 : deg
}

private func hslToColor(hue float64, saturation float64, lightness float64, alpha float32) Color {
  let c = (1.0 - Math.Abs(2.0 * lightness - 1.0)) * saturation
  let sector = hue / 60.0
  let x = c * (1.0 - Math.Abs((sector % 2.0) - 1.0))
  let m = lightness - c * 0.5
  let (r, g, b) = if sector < 1.0 { (c, x, 0.0) }
    else if sector < 2.0 { (x, c, 0.0) }
    else if sector < 3.0 { (0.0, c, x) }
    else if sector < 4.0 { (0.0, x, c) }
    else if sector < 5.0 { (x, 0.0, c) }
    else { (c, 0.0, x) }
  return Color.FromNormalized(float32(r + m), float32(g + m), float32(b + m), alpha)
}

internal func hexValue(value char) int32 {
  if value >= '0' && value <= '9' { return int32(value) - int32('0') }
  if value >= 'a' && value <= 'f' { return int32(value) - int32('a') + 10 }
  return if value >= 'A' && value <= 'F' { int32(value) - int32('A') + 10 } else { -1 }
}

internal func interpolateStyleColor(from Color, to Color, t float32) Color {
  let a = from.A * (1.0F - t)
  let b = to.A * t
  let alpha = a + b
  return if alpha <= 0.0F {
    Color.FromNormalized(from.R + (to.R - from.R) * t,
      from.G + (to.G - from.G) * t, from.B + (to.B - from.B) * t, 0.0F)
  } else {
    Color.FromNormalized((from.R * a + to.R * b) / alpha,
      (from.G * a + to.G * b) / alpha, (from.B * a + to.B * b) / alpha, alpha)
  }
}

private class NamedColors {
  shared {
    internal let Table Dictionary[string, uint32] = createNamedColors()

    private func createNamedColors() Dictionary[string, uint32] {
      let names = []string{
        "aliceblue", "antiquewhite", "aqua", "aquamarine", "azure", "beige", "bisque", "black",
        "blanchedalmond", "blue", "blueviolet", "brown", "burlywood", "cadetblue", "chartreuse", "chocolate",
        "coral", "cornflowerblue", "cornsilk", "crimson", "cyan", "darkblue", "darkcyan", "darkgoldenrod",
        "darkgray", "darkgrey", "darkgreen", "darkkhaki", "darkmagenta", "darkolivegreen", "darkorange", "darkorchid",
        "darkred", "darksalmon", "darkseagreen", "darkslateblue", "darkslategray", "darkslategrey", "darkturquoise", "darkviolet",
        "deeppink", "deepskyblue", "dimgray", "dimgrey", "dodgerblue", "firebrick", "floralwhite", "forestgreen",
        "fuchsia", "gainsboro", "ghostwhite", "gold", "goldenrod", "gray", "grey", "green",
        "greenyellow", "honeydew", "hotpink", "indianred", "indigo", "ivory", "khaki", "lavender",
        "lavenderblush", "lawngreen", "lemonchiffon", "lightblue", "lightcoral", "lightcyan", "lightgoldenrodyellow", "lightgray",
        "lightgrey", "lightgreen", "lightpink", "lightsalmon", "lightseagreen", "lightskyblue", "lightslategray", "lightslategrey",
        "lightsteelblue", "lightyellow", "lime", "limegreen", "linen", "magenta", "maroon", "mediumaquamarine",
        "mediumblue", "mediumorchid", "mediumpurple", "mediumseagreen", "mediumslateblue", "mediumspringgreen", "mediumturquoise", "mediumvioletred",
        "midnightblue", "mintcream", "mistyrose", "moccasin", "navajowhite", "navy", "oldlace", "olive",
        "olivedrab", "orange", "orangered", "orchid", "palegoldenrod", "palegreen", "paleturquoise", "palevioletred",
        "papayawhip", "peachpuff", "peru", "pink", "plum", "powderblue", "purple", "rebeccapurple",
        "red", "rosybrown", "royalblue", "saddlebrown", "salmon", "sandybrown", "seagreen", "seashell",
        "sienna", "silver", "skyblue", "slateblue", "slategray", "slategrey", "snow", "springgreen",
        "steelblue", "tan", "teal", "thistle", "tomato", "transparent", "turquoise", "violet",
        "wheat", "white", "whitesmoke", "yellow", "yellowgreen",
      }
      let packed = []uint32{
        0xF0F8FFFFu, 0xFAEBD7FFu, 0x00FFFFFFu, 0x7FFFD4FFu, 0xF0FFFFFFu, 0xF5F5DCFFu, 0xFFE4C4FFu, 0x000000FFu,
        0xFFEBCDFFu, 0x0000FFFFu, 0x8A2BE2FFu, 0xA52A2AFFu, 0xDEB887FFu, 0x5F9EA0FFu, 0x7FFF00FFu, 0xD2691EFFu,
        0xFF7F50FFu, 0x6495EDFFu, 0xFFF8DCFFu, 0xDC143CFFu, 0x00FFFFFFu, 0x00008BFFu, 0x008B8BFFu, 0xB8860BFFu,
        0xA9A9A9FFu, 0xA9A9A9FFu, 0x006400FFu, 0xBDB76BFFu, 0x8B008BFFu, 0x556B2FFFu, 0xFF8C00FFu, 0x9932CCFFu,
        0x8B0000FFu, 0xE9967AFFu, 0x8FBC8FFFu, 0x483D8BFFu, 0x2F4F4FFFu, 0x2F4F4FFFu, 0x00CED1FFu, 0x9400D3FFu,
        0xFF1493FFu, 0x00BFFFFFu, 0x696969FFu, 0x696969FFu, 0x1E90FFFFu, 0xB22222FFu, 0xFFFAF0FFu, 0x228B22FFu,
        0xFF00FFFFu, 0xDCDCDCFFu, 0xF8F8FFFFu, 0xFFD700FFu, 0xDAA520FFu, 0x808080FFu, 0x808080FFu, 0x008000FFu,
        0xADFF2FFFu, 0xF0FFF0FFu, 0xFF69B4FFu, 0xCD5C5CFFu, 0x4B0082FFu, 0xFFFFF0FFu, 0xF0E68CFFu, 0xE6E6FAFFu,
        0xFFF0F5FFu, 0x7CFC00FFu, 0xFFFACDFFu, 0xADD8E6FFu, 0xF08080FFu, 0xE0FFFFFFu, 0xFAFAD2FFu, 0xD3D3D3FFu,
        0xD3D3D3FFu, 0x90EE90FFu, 0xFFB6C1FFu, 0xFFA07AFFu, 0x20B2AAFFu, 0x87CEFAFFu, 0x778899FFu, 0x778899FFu,
        0xB0C4DEFFu, 0xFFFFE0FFu, 0x00FF00FFu, 0x32CD32FFu, 0xFAF0E6FFu, 0xFF00FFFFu, 0x800000FFu, 0x66CDAAFFu,
        0x0000CDFFu, 0xBA55D3FFu, 0x9370DBFFu, 0x3CB371FFu, 0x7B68EEFFu, 0x00FA9AFFu, 0x48D1CCFFu, 0xC71585FFu,
        0x191970FFu, 0xF5FFFAFFu, 0xFFE4E1FFu, 0xFFE4B5FFu, 0xFFDEADFFu, 0x000080FFu, 0xFDF5E6FFu, 0x808000FFu,
        0x6B8E23FFu, 0xFFA500FFu, 0xFF4500FFu, 0xDA70D6FFu, 0xEEE8AAFFu, 0x98FB98FFu, 0xAFEEEEFFu, 0xDB7093FFu,
        0xFFEFD5FFu, 0xFFDAB9FFu, 0xCD853FFFu, 0xFFC0CBFFu, 0xDDA0DDFFu, 0xB0E0E6FFu, 0x800080FFu, 0x663399FFu,
        0xFF0000FFu, 0xBC8F8FFFu, 0x4169E1FFu, 0x8B4513FFu, 0xFA8072FFu, 0xF4A460FFu, 0x2E8B57FFu, 0xFFF5EEFFu,
        0xA0522DFFu, 0xC0C0C0FFu, 0x87CEEBFFu, 0x6A5ACDFFu, 0x708090FFu, 0x708090FFu, 0xFFFAFAFFu, 0x00FF7FFFu,
        0x4682B4FFu, 0xD2B48CFFu, 0x008080FFu, 0xD8BFD8FFu, 0xFF6347FFu, 0x00000000u, 0x40E0D0FFu, 0xEE82EEFFu,
        0xF5DEB3FFu, 0xFFFFFFFFu, 0xF5F5F5FFu, 0xFFFF00FFu, 0x9ACD32FFu,
      }
      let table = Dictionary[string, uint32](names.Length, StringComparer.OrdinalIgnoreCase)
      for i in 0 ... names.Length { table[names[i]] = packed[i] }
      return table
    }
  }
}

private func parseNamedColor(value ReadOnlySpan[char]) Color? {
  let lookup = NamedColors.Table.GetAlternateLookup[ReadOnlySpan[char]]()
  if !lookup.TryGetValue(value, out var packed) { return nil }
  return Color.Rgba(
    int32((packed >> 24) & 255u),
    int32((packed >> 16) & 255u),
    int32((packed >> 8) & 255u),
    int32(packed & 255u))
}
