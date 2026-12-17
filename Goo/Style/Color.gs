package Goo

import System
import System.Collections.Generic
import System.Globalization
import System.Numerics
import DrawingColor = System.Drawing.Color

/// Specifies an immutable 4-byte RGBA color with 8-bit channels.
public data struct Color(R uint8, G uint8, B uint8, A uint8 = uint8(255)) : ISpanParsable[Color] {
  internal prop R01 float32 { get -> float32(R) / 255.0F }
  internal prop G01 float32 { get -> float32(G) / 255.0F }
  internal prop B01 float32 { get -> float32(B) / 255.0F }
  internal prop A01 float32 { get -> float32(A) / 255.0F }

  internal func ContentEquals(other Color) bool ->
    R == other.R && G == other.G && B == other.B && A == other.A

  /// Returns this color with an alpha channel from 0.0 through 1.0.
  /// @param opacity The opacity from 0 through 1.
  /// @returns A color with the specified alpha channel.
  public func WithOpacity(opacity float64) Color -> Color(R, G, B, normAlpha(opacity))
  /// Returns this color with an 8-bit alpha channel.
  /// @param alpha The alpha channel from 0 through 255.
  /// @returns A color with the specified alpha channel.
  public func WithAlphaByte(alpha uint8) Color -> Color(R, G, B, alpha)
  /// Converts this color to a normalized RGBA Vector4 in the range 0 through 1.
  /// @returns The normalized color vector.
  public func ToVector4() Vector4 -> Vector4(R01, G01, B01, A01)
  /// Packs this color as 0xRRGGBBAA.
  /// @returns The packed 32-bit RGBA value.
  public func ToRgba32() int32 -> unchecked(int32(ToPackedRgba()))
  /// Packs this color as 0xAARRGGBB.
  /// @returns The packed 32-bit ARGB value.
  public func ToArgb32() int32 ->
    unchecked(int32((uint32(A) << 24) | (uint32(R) << 16) | (uint32(G) << 8) | uint32(B)))

  internal func ToPackedRgba() uint32 ->
    (uint32(R) << 24) | (uint32(G) << 16) | (uint32(B) << 8) | uint32(A)

  /// Formats this color as #RRGGBB when opaque, or #RRGGBBAA when translucent.
  /// @returns The hexadecimal string representation.
  public override func ToString() string ->
    A == uint8(255) ? "#${R:X2}${G:X2}${B:X2}" : "#${R:X2}${G:X2}${B:X2}${A:X2}"

  /// Implicitly converts a System.Drawing.Color to a Goo Color.
  public func operator implicit(value DrawingColor) Color -> Color(value.R, value.G, value.B, value.A)
  /// Implicitly converts a Goo Color to a System.Drawing.Color.
  public func operator implicit(value Color) DrawingColor ->
    DrawingColor.FromArgb(int32(value.A), int32(value.R), int32(value.G), int32(value.B))
  /// Explicitly converts a normalized RGBA Vector4 to a Goo Color.
  public func operator explicit(value Vector4) Color -> FromVector4(value)
  /// Explicitly converts a Goo Color to a normalized RGBA Vector4.
  public func operator explicit(value Color) Vector4 -> value.ToVector4()

  shared {
    /// Creates an opaque color from 8-bit channels, clamping each channel to 0 through 255.
    /// @param r The red channel from 0 through 255.
    /// @param g The green channel from 0 through 255.
    /// @param b The blue channel from 0 through 255.
    /// @returns An opaque color.
    public func Rgb(r int32, g int32, b int32) Color -> Rgba(r, g, b, 255)
    /// Creates a color from 8-bit channels, clamping each channel to 0 through 255.
    /// @param r The red channel from 0 through 255.
    /// @param g The green channel from 0 through 255.
    /// @param b The blue channel from 0 through 255.
    /// @param a The alpha channel from 0 through 255.
    /// @returns A color.
    public func Rgba(r int32, g int32, b int32, a int32) Color ->
      Color(uint8(clampByte(r)), uint8(clampByte(g)), uint8(clampByte(b)), uint8(clampByte(a)))

    /// Creates a color from a 24-bit 0xRRGGBB integer literal and an optional normalized alpha.
    /// @param rgb The 24-bit color value from 0x000000 through 0xFFFFFF.
    /// @param alpha The alpha channel from 0 through 1.
    /// @returns A color.
    public func Hex(rgb int32, alpha float64 = 1.0) Color {
      if rgb < 0 { throw ArgumentOutOfRangeException("rgb") }
      return Hex(uint32(rgb), alpha)
    }
    /// Creates a color from a 24-bit 0xRRGGBB integer literal and an optional normalized alpha.
    /// @param rgb The 24-bit color value from 0x000000 through 0xFFFFFF.
    /// @param alpha The alpha channel from 0 through 1.
    /// @returns A color.
    public func Hex(rgb uint32, alpha float64 = 1.0) Color {
      if rgb > 0xFFFFFFu { throw ArgumentOutOfRangeException("rgb") }
      return Color(uint8((rgb >> 16) & 255u), uint8((rgb >> 8) & 255u),
        uint8(rgb & 255u), normAlpha(alpha))
    }

    /// Creates a color from a packed 0xRRGGBBAA value.
    /// @param rgba The packed 32-bit RGBA value.
    /// @returns The unpacked color.
    public func FromRgba32(rgba uint32) Color -> Color(
      uint8((rgba >> 24) & 255u), uint8((rgba >> 16) & 255u),
      uint8((rgba >> 8) & 255u), uint8(rgba & 255u))
    /// Creates a color from a packed 0xRRGGBBAA value.
    /// @param rgba The packed 32-bit RGBA value.
    /// @returns The unpacked color.
    public func FromRgba32(rgba int32) Color -> FromRgba32(unchecked(uint32(rgba)))
    /// Creates a color from a packed 0xAARRGGBB value.
    /// @param argb The packed 32-bit ARGB value.
    /// @returns The unpacked color.
    public func FromArgb32(argb uint32) Color -> Color(
      uint8((argb >> 16) & 255u), uint8((argb >> 8) & 255u),
      uint8(argb & 255u), uint8((argb >> 24) & 255u))
    /// Creates a color from a packed 0xAARRGGBB value.
    /// @param argb The packed 32-bit ARGB value.
    /// @returns The unpacked color.
    public func FromArgb32(argb int32) Color -> FromArgb32(unchecked(uint32(argb)))
    /// Creates a color from a normalized RGBA Vector4 in the range 0 through 1.
    /// @param value The normalized color vector.
    /// @returns A color.
    public func FromVector4(value Vector4) Color -> FromNormalized(value.X, value.Y, value.Z, value.W)

    /// Creates a color from HSL channels.
    /// @param hue Hue in degrees.
    /// @param saturation Saturation from 0 through 1.
    /// @param lightness Lightness from 0 through 1.
    /// @param alpha Alpha from 0 through 1.
    /// @returns The converted sRGB color.
    public func Hsl(hue float64, saturation float64, lightness float64, alpha float64 = 1.0) Color {
      chkFinite(hue, "hue")
      chkFinite(saturation, "saturation")
      chkFinite(lightness, "lightness")
      var h = hue % 360.0
      if h < 0.0 { h += 360.0 }
      return hslToColor(h, Math.Clamp(saturation, 0.0, 1.0), Math.Clamp(lightness, 0.0, 1.0),
        float32(normAlpha(alpha)) / 255.0F)
    }

    /// Creates a color from OKLCH perceptual coordinates.
    /// @param lightness Perceptual lightness from 0 through 1.
    /// @param chroma Perceptual chroma (non-negative).
    /// @param hue Hue angle in degrees.
    /// @param alpha Alpha from 0 through 1.
    /// @returns The converted sRGB color, clamped to gamut.
    public func Oklch(lightness float64, chroma float64, hue float64, alpha float64 = 1.0) Color {
      chkFinite(lightness, "lightness")
      if !Double.IsFinite(chroma) || chroma < 0.0 { throw ArgumentOutOfRangeException("chroma") }
      chkFinite(hue, "hue")
      let aVal = normAlpha(alpha)
      let rad = hue * (Math.PI / 180.0)
      let a = chroma * Math.Cos(rad)
      let b = chroma * Math.Sin(rad)
      let l = cube(lightness + 0.3963377774 * a + 0.2158037573 * b)
      let m = cube(lightness - 0.1055613458 * a - 0.0638541728 * b)
      let s = cube(lightness - 0.0894841775 * a - 1.2914855480 * b)
      return Color(
        linToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
        linToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
        linToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s), aVal)
    }

    /// Linearly interpolates between two colors in premultiplied RGBA space.
    /// @param from The start color at t = 0.
    /// @param to The end color at t = 1.
    /// @param t The interpolation factor, clamped to 0 through 1.
    /// @returns The interpolated color.
    public func Lerp(from Color, to Color, t float64) Color {
      if Double.IsNaN(t) { throw ArgumentOutOfRangeException("t") }
      return interpolateStyleColor(from, to, clamp01(t))
    }

    internal func FromNormalized(r float32, g float32, b float32, a float32) Color -> Color(
      uint8(clamp255(normChan(r, "r"))), uint8(clamp255(normChan(g, "g"))),
      uint8(clamp255(normChan(b, "b"))), uint8(clamp255(normChan(a, "a"))))

    /// Parses a CSS hexadecimal, rgb(), rgba(), hsl(), hsla(), or named color.
    /// @param value The CSS color string to parse.
    /// @returns The parsed color.
    public func Parse(value string) Color {
      ArgumentNullException.ThrowIfNull(value, "value")
      return Parse(value.AsSpan())
    }
    /// Parses a CSS hexadecimal, rgb(), rgba(), hsl(), hsla(), or named color.
    /// @param value The CSS color string to parse.
    /// @returns The parsed color.
    public func Parse(value ReadOnlySpan[char]) Color {
      if !TryParse(value, out var c) { throw FormatException("Invalid CSS color: " + value.ToString()) }
      return c
    }
    /// Attempts to parse a CSS color string.
    /// @param value The CSS color string to parse.
    /// @param result The parsed color on success, or default(Color) on failure.
    /// @returns True when value parsed as a valid color, otherwise false.
    public func TryParse(value string?, out result Color) bool {
      if value != nil && value.Length > 0 { return TryParse(value.AsSpan(), out result) }
      result = default(Color)
      return false
    }
    /// Attempts to parse a CSS color string.
    /// @param value The CSS color string to parse.
    /// @param result The parsed color on success, or default(Color) on failure.
    /// @returns True when value parsed as a valid color, otherwise false.
    public func TryParse(value ReadOnlySpan[char], out result Color) bool {
      let s = value.Trim()
      if s.Length > 0 {
        let p = s[0] == '#' ? parseHex(s)
          : (s.IndexOf('(') > 0 ? parseFunc(s, s.IndexOf('(')) : parseNamed(s))
        if let c = p {
          result = c
          return true
        }
      }
      result = default(Color)
      return false
    }

    func (IParsable[Color]) Parse(s string, provider IFormatProvider?) Color -> Parse(s)
    func (ISpanParsable[Color]) Parse(s ReadOnlySpan[char], provider IFormatProvider?) Color -> Parse(s)
    func (IParsable[Color]) TryParse(s string?, provider IFormatProvider?, out result Color) bool ->
      TryParse(s, out result)
    func (ISpanParsable[Color]) TryParse(s ReadOnlySpan[char], provider IFormatProvider?,
      out result Color) bool -> TryParse(s, out result)

    /// Gets opaque white.
    public prop White Color { get -> Color(uint8(255), uint8(255), uint8(255), uint8(255)) }
    /// Gets opaque black.
    public prop Black Color { get -> Color(uint8(0), uint8(0), uint8(0), uint8(255)) }
    /// Gets transparent black.
    public prop Transparent Color { get -> Color(uint8(0), uint8(0), uint8(0), uint8(0)) }
  }
}

private func cube(x float64) float64 -> x * x * x
private func chkFinite(v float64, name string) {
  if !Double.IsFinite(v) { throw ArgumentOutOfRangeException(name) }
}
private func linToSrgb(linear float64) uint8 {
  let c = Math.Clamp(linear, 0.0, 1.0)
  let srgb = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.Pow(c, 1.0 / 2.4) - 0.055
  return uint8(clampByte(int32(Math.Round(srgb * 255.0))))
}

internal func clampByte(v int32) int32 -> Math.Clamp(v, 0, 255)
internal func clamp255(v float32) int32 -> clampByte(int32(v * 255.0F + 0.5F))
internal func transparent(v Color) bool -> v.ToPackedRgba() == 0u
internal func defaultSelectionColor() Color -> Color.FromNormalized(0.25F, 0.45F, 1.0F, 0.35F)

private func normAlpha(v float64) uint8 {
  if Double.IsNaN(v) { throw ArgumentOutOfRangeException("alpha") }
  return v <= 0.0 ? uint8(0) : (v >= 1.0 ? uint8(255) : uint8(clampByte(int32(v * 255.0 + 0.5))))
}
private func normChan(v float32, name string) float32 {
  if Single.IsNaN(v) { throw ArgumentOutOfRangeException(name) }
  return Math.Clamp(v, 0.0F, 1.0F)
}

private func parseHex(v ReadOnlySpan[char]) Color? {
  let n = v.Length
  let sh = n == 4 || n == 5
  if !sh && n != 7 && n != 9 { return nil }
  let m = sh ? 17 : 1
  let r = sh ? hexVal(v[1]) : hexByte(v, 1)
  let g = sh ? hexVal(v[2]) : hexByte(v, 3)
  let b = sh ? hexVal(v[3]) : hexByte(v, 5)
  let a = sh ? (n == 5 ? hexVal(v[4]) : 15) : (n == 9 ? hexByte(v, 7) : 255)
  return (r | g | b | a) < 0 ? nil : Color.Rgba(r * m, g * m, b * m, a * m)
}

private func hexByte(v ReadOnlySpan[char], i int32) int32 {
  let hi = hexVal(v[i])
  let lo = hexVal(v[i + 1])
  return (hi | lo) < 0 ? -1 : hi * 16 + lo
}

private func parseFunc(span ReadOnlySpan[char], paren int32) Color? {
  if span[span.Length - 1] != ')' { return nil }
  let name = span.Slice(0, paren)
  let eq = StringComparison.OrdinalIgnoreCase
  let isRgb = name.Equals("rgb", eq) || name.Equals("rgba", eq)
  if !isRgb && !name.Equals("hsl", eq) && !name.Equals("hsla", eq) { return nil }
  let body = span.Slice(paren + 1, span.Length - paren - 2).Trim()
  let comma = body.IndexOf(',') >= 0
  if body.Length == 0 || (comma && body.IndexOf('/') >= 0) { return nil }
  var cur = 0
  let (s0, l0) = readTok(body, ref cur, comma)
  if l0 == 0 || !eatSep(body, ref cur, comma, false) { return nil }
  let (s1, l1) = readTok(body, ref cur, comma)
  if l1 == 0 || !eatSep(body, ref cur, comma, false) { return nil }
  let (s2, l2) = readTok(body, ref cur, comma)
  if l2 == 0 { return nil }
  skipWs(body, ref cur)
  var alpha = 1.0F
  if cur < body.Length {
    if !eatSep(body, ref cur, comma, !comma) { return nil }
    let (s3, l3) = readTok(body, ref cur, comma)
    skipWs(body, ref cur)
    if l3 == 0 || cur != body.Length { return nil }
    guard let a = cssChan(body.Slice(s3, l3), 1.0) else { return nil }
    alpha = a
  }
  let p0 = body.Slice(s0, l0)
  let p1 = body.Slice(s1, l1)
  let p2 = body.Slice(s2, l2)
  if isRgb {
    guard let r = cssChan(p0, 255.0), let g = cssChan(p1, 255.0),
      let b = cssChan(p2, 255.0) else { return nil }
    return Color.FromNormalized(r, g, b, alpha)
  }
  guard let h = cssHue(p0), let s = cssPct(p1), let l = cssPct(p2) else { return nil }
  return hslToColor(h, s, l, alpha)
}

private func skipWs(s ReadOnlySpan[char], ref cur int32) {
  while cur < s.Length && char.IsWhiteSpace(s[cur]) { cur++ }
}
private func readTok(s ReadOnlySpan[char], ref cur int32, comma bool) (int32, int32) {
  skipWs(s, ref cur)
  let start = cur
  while cur < s.Length && !char.IsWhiteSpace(s[cur]) && s[cur] != (comma ? ',' : '/') { cur++ }
  return (start, cur - start)
}
private func eatSep(s ReadOnlySpan[char], ref cur int32, comma bool, slash bool) bool {
  skipWs(s, ref cur)
  if cur >= s.Length { return false }
  if comma || slash {
    if s[cur] != (comma ? ',' : '/') { return false }
    cur++
    return true
  }
  return s[cur] != ',' && s[cur] != '/'
}
private func cssFloat(tok ReadOnlySpan[char], out v float64) bool ->
  float64.TryParse(tok, NumberStyles.Float, CultureInfo.InvariantCulture, out v) && Double.IsFinite(v)
private func clamp01(v float64) float32 -> v <= 0.0 ? 0.0F : (v >= 1.0 ? 1.0F : float32(v))
private func cssChan(tok ReadOnlySpan[char], scale float64) float32? {
  let pct = tok[tok.Length - 1] == '%'
  return cssFloat(pct ? tok.Slice(0, tok.Length - 1) : tok, out var num)
    ? clamp01(num / (pct ? 100.0 : scale)) : nil
}
private func cssPct(tok ReadOnlySpan[char]) float64? ->
  tok.Length >= 2 && tok[tok.Length - 1] == '%'
    && cssFloat(tok.Slice(0, tok.Length - 1), out var p)
    ? Math.Clamp(p / 100.0, 0.0, 1.0) : nil

private func cssHue(tok ReadOnlySpan[char]) float64? {
  let eq = StringComparison.OrdinalIgnoreCase
  var cut = 0
  var factor = 1.0
  for (suf, fac) in [](string, float64){
    ("turn", 360.0), ("grad", 0.9), ("deg", 1.0), ("rad", 180.0 / Math.PI),
  } {
    if tok.EndsWith(suf.AsSpan(), eq) {
      cut = suf.Length
      factor = fac
      break
    }
  }
  let num = cut > 0 ? tok.Slice(0, tok.Length - cut) : tok
  if num.Length == 0 || !cssFloat(num, out var raw) { return nil }
  let deg = (raw * factor) % 360.0
  return deg < 0.0 ? deg + 360.0 : deg
}

private func hslToColor(hue float64, sat float64, light float64, alpha float32) Color {
  let c = (1.0 - Math.Abs(2.0 * light - 1.0)) * sat
  let sec = hue / 60.0
  let x = c * (1.0 - Math.Abs((sec % 2.0) - 1.0))
  let m = light - c * 0.5
  let (r, g, b) = if sec < 1.0 { (c, x, 0.0) } else if sec < 2.0 { (x, c, 0.0) }
    else if sec < 3.0 { (0.0, c, x) } else if sec < 4.0 { (0.0, x, c) }
    else if sec < 5.0 { (x, 0.0, c) } else { (c, 0.0, x) }
  return Color.FromNormalized(float32(r + m), float32(g + m), float32(b + m), alpha)
}

private func hexVal(v char) int32 ->
  v >= '0' && v <= '9' ? int32(v) - int32('0')
    : (v >= 'a' && v <= 'f' ? int32(v) - int32('a') + 10
      : (v >= 'A' && v <= 'F' ? int32(v) - int32('A') + 10 : -1))

internal func interpolateStyleColor(from Color, to Color, t float32) Color {
  let a = from.A01 * (1.0F - t)
  let b = to.A01 * t
  let alpha = a + b
  if alpha <= 0.0F {
    let v = Vector4.Lerp(from.ToVector4(), to.ToVector4(), t)
    return Color.FromNormalized(v.X, v.Y, v.Z, 0.0F)
  }
  let v = (from.ToVector4() * a + to.ToVector4() * b) / alpha
  return Color.FromNormalized(v.X, v.Y, v.Z, alpha)
}

private class NamedColors {
  shared {
    internal let Table Dictionary[string, uint32] = createNamedColors()

    private func createNamedColors() Dictionary[string, uint32] {
      let data = "aliceblue=F0F8FF antiquewhite=FAEBD7 aqua=00FFFF"
        + " aquamarine=7FFFD4 azure=F0FFFF beige=F5F5DC bisque=FFE4C4"
        + " black=000000 blanchedalmond=FFEBCD blue=0000FF"
        + " blueviolet=8A2BE2 brown=A52A2A burlywood=DEB887"
        + " cadetblue=5F9EA0 chartreuse=7FFF00 chocolate=D2691E"
        + " coral=FF7F50 cornflowerblue=6495ED cornsilk=FFF8DC"
        + " crimson=DC143C cyan=00FFFF darkblue=00008B darkcyan=008B8B"
        + " darkgoldenrod=B8860B darkgray=A9A9A9 darkgrey=A9A9A9"
        + " darkgreen=006400 darkkhaki=BDB76B darkmagenta=8B008B"
        + " darkolivegreen=556B2F darkorange=FF8C00 darkorchid=9932CC"
        + " darkred=8B0000 darksalmon=E9967A darkseagreen=8FBC8F"
        + " darkslateblue=483D8B darkslategray=2F4F4F"
        + " darkslategrey=2F4F4F darkturquoise=00CED1 darkviolet=9400D3"
        + " deeppink=FF1493 deepskyblue=00BFFF dimgray=696969"
        + " dimgrey=696969 dodgerblue=1E90FF firebrick=B22222"
        + " floralwhite=FFFAF0 forestgreen=228B22 fuchsia=FF00FF"
        + " gainsboro=DCDCDC ghostwhite=F8F8FF gold=FFD700"
        + " goldenrod=DAA520 gray=808080 grey=808080 green=008000"
        + " greenyellow=ADFF2F honeydew=F0FFF0 hotpink=FF69B4"
        + " indianred=CD5C5C indigo=4B0082 ivory=FFFFF0 khaki=F0E68C"
        + " lavender=E6E6FA lavenderblush=FFF0F5 lawngreen=7CFC00"
        + " lemonchiffon=FFFACD lightblue=ADD8E6 lightcoral=F08080"
        + " lightcyan=E0FFFF lightgoldenrodyellow=FAFAD2 lightgray=D3D3D3"
        + " lightgrey=D3D3D3 lightgreen=90EE90 lightpink=FFB6C1"
        + " lightsalmon=FFA07A lightseagreen=20B2AA lightskyblue=87CEFA"
        + " lightslategray=778899 lightslategrey=778899"
        + " lightsteelblue=B0C4DE lightyellow=FFFFE0 lime=00FF00"
        + " limegreen=32CD32 linen=FAF0E6 magenta=FF00FF maroon=800000"
        + " mediumaquamarine=66CDAA mediumblue=0000CD"
        + " mediumorchid=BA55D3 mediumpurple=9370DB"
        + " mediumseagreen=3CB371 mediumslateblue=7B68EE"
        + " mediumspringgreen=00FA9A mediumturquoise=48D1CC"
        + " mediumvioletred=C71585 midnightblue=191970 mintcream=F5FFFA"
        + " mistyrose=FFE4E1 moccasin=FFE4B5 navajowhite=FFDEAD"
        + " navy=000080 oldlace=FDF5E6 olive=808000 olivedrab=6B8E23"
        + " orange=FFA500 orangered=FF4500 orchid=DA70D6"
        + " palegoldenrod=EEE8AA palegreen=98FB98 paleturquoise=AFEEEE"
        + " palevioletred=DB7093 papayawhip=FFEFD5 peachpuff=FFDAB9"
        + " peru=CD853F pink=FFC0CB plum=DDA0DD powderblue=B0E0E6"
        + " purple=800080 rebeccapurple=663399 red=FF0000"
        + " rosybrown=BC8F8F royalblue=4169E1 saddlebrown=8B4513"
        + " salmon=FA8072 sandybrown=F4A460 seagreen=2E8B57"
        + " seashell=FFF5EE sienna=A0522D silver=C0C0C0 skyblue=87CEEB"
        + " slateblue=6A5ACD slategray=708090 slategrey=708090"
        + " snow=FFFAFA springgreen=00FF7F steelblue=4682B4 tan=D2B48C"
        + " teal=008080 thistle=D8BFD8 tomato=FF6347 transparent=0"
        + " turquoise=40E0D0 violet=EE82EE wheat=F5DEB3 white=FFFFFF"
        + " whitesmoke=F5F5F5 yellow=FFFF00 yellowgreen=9ACD32"
      let t = Dictionary[string, uint32](149, StringComparer.OrdinalIgnoreCase)
      for e in data.Split(' ') {
        let eq = e.IndexOf('=')
        let h = e.AsSpan(eq + 1)
        t[e.Substring(0, eq)] = h.Length == 1 ? 0u : (uint32.Parse(h, NumberStyles.HexNumber) << 8) | 0xFFu
      }
      return t
    }
  }
}

private func parseNamed(v ReadOnlySpan[char]) Color? {
  let lk = NamedColors.Table.GetAlternateLookup[ReadOnlySpan[char]]()
  return lk.TryGetValue(v, out var p) ? Color.FromRgba32(p) : nil
}
