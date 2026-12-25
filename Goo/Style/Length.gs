package Goo

import System
import System.Globalization

/// Identifies the unit of a Length value.
public enum LengthUnit {
  /// Unset length.
  Unset;
  /// Logical pixels.
  Px;
  /// Percentage of the available size.
  Percent;
  /// Automatic layout sizing.
  Auto;
  /// Multiple of the element font size.
  Em;
  /// Multiple of the root font size.
  Rem;
  /// Percentage of the viewport width.
  Vw;
  /// Percentage of the viewport height.
  Vh;
  /// Percentage of the smaller viewport dimension.
  Vmin;
  /// Percentage of the larger viewport dimension.
  Vmax;
  /// Minimum intrinsic content size.
  MinContent;
  /// Maximum intrinsic content size.
  MaxContent;
  /// Intrinsic content size clamped to a finite limit.
  FitContent;
}

/// Specifies a compact 8-byte layout length in pixels, relative units, or an intrinsic size.
public struct Length : IEquatable[Length], ISpanParsable[Length] {
  private var unit LengthUnit
  internal var Value float32

  /// Gets the unit of this length.
  public prop Unit LengthUnit { get -> unit internal init -> unit = value }
  /// Gets whether this value is a percentage.
  public prop IsPercent bool { get -> unit == LengthUnit.Percent }
  /// Gets whether Magnitude carries a numeric scalar value.
  public prop HasMagnitude bool {
    get -> unit == LengthUnit.Px || unit == LengthUnit.Percent
      || (unit >= LengthUnit.Em && unit <= LengthUnit.Vmax) || unit == LengthUnit.FitContent
  }
  /// Gets the numeric scalar magnitude for lengths with HasMagnitude.
  public prop Magnitude float64 { get -> float64(Value) }
  internal prop PxValue float32 { get -> unit == LengthUnit.Px ? Value : 0.0F }
  internal prop IsIntrinsic bool { get -> unit >= LengthUnit.MinContent }
  internal prop IsRelative bool { get -> unit >= LengthUnit.Em }
  internal prop DependsOnContainer bool {
    get -> unit == LengthUnit.Percent || (unit >= LengthUnit.Vw && unit <= LengthUnit.Vmax)
  }
  internal prop IsFinite bool { get -> Single.IsFinite(Value) }

  /// Reports whether this length equals another length by unit and value.
  /// @param other The length to compare with.
  /// @returns True when unit and value match.
  public func Equals(other Length) bool -> sameLength(this, other)
  /// Reports whether this length equals the specified object.
  /// @param obj The object to compare with.
  /// @returns True when obj is a Length with equal unit and value.
  public override func Equals(obj object?) bool -> obj is Length other && sameLength(this, other)
  /// Returns a hash code consistent with value equality.
  /// @returns The hash code for this length.
  public override func GetHashCode() int32 -> HashCode.Combine(int32(Unit), normZero(Value))

  /// Formats this length as a human-readable CSS-style string.
  /// @returns The formatted length string.
  public override func ToString() string {
    let v = normZero(Value).ToString(CultureInfo.InvariantCulture)
    return switch Unit {
      case LengthUnit.Px: v + "px"
      case LengthUnit.Percent: v + "%"
      case LengthUnit.Auto: "auto"
      case LengthUnit.Em: v + "em"
      case LengthUnit.Rem: v + "rem"
      case LengthUnit.Vw: v + "vw"
      case LengthUnit.Vh: v + "vh"
      case LengthUnit.Vmin: v + "vmin"
      case LengthUnit.Vmax: v + "vmax"
      case LengthUnit.MinContent: "min-content"
      case LengthUnit.MaxContent: "max-content"
      case LengthUnit.FitContent: "fit-content(" + v + "px)"
      case _: "unset"
    }
  }

  /// Converts layout units to a pixel length.
  public func operator implicit(value float64) Length -> mkLen(LengthUnit.Px, value)
  /// Converts integer layout units to a pixel length.
  public func operator implicit(value int32) Length -> Length{ Unit: LengthUnit.Px, Value: float32(value) }

  /// Negates a scalar length.
  public func Negate() Length ->
    !HasMagnitude || Unit == LengthUnit.FitContent
      ? throw ArgumentException("Automatic and intrinsic lengths cannot be negated", "value")
      : Length{ Unit: Unit, Value: -Value }

  shared {
    private let suffixes [](string, LengthUnit) = [](string, LengthUnit){
      ("vmin", LengthUnit.Vmin), ("vmax", LengthUnit.Vmax), ("rem", LengthUnit.Rem),
      ("px", LengthUnit.Px), ("em", LengthUnit.Em), ("vw", LengthUnit.Vw), ("vh", LengthUnit.Vh), ("%", LengthUnit.Percent),
    }

    /// Creates an absolute logical pixel length.
    /// @param value Length in logical pixels.
    /// @returns A pixel length.
    public func Px(value float64) Length -> mkLen(LengthUnit.Px, value)
    /// Creates a percentage of the available size.
    /// @param value Percentage points.
    /// @returns A percentage length.
    public func Percent(value float64) Length -> mkLen(LengthUnit.Percent, value)
    /// Creates a multiple of the computed element font size, or the parent font size for FontSize.
    /// @param value Font size multiple.
    /// @returns An element-relative length.
    public func Em(value float64) Length -> mkLen(LengthUnit.Em, value)
    /// Creates a multiple of the root font size.
    /// @param value Root font size multiple.
    /// @returns A root-relative length.
    public func Rem(value float64) Length -> mkLen(LengthUnit.Rem, value)
    /// Creates a percentage of the window layout viewport width.
    /// @param value Percentage points.
    /// @returns A viewport-relative length.
    public func Vw(value float64) Length -> mkLen(LengthUnit.Vw, value)
    /// Creates a percentage of the window layout viewport height.
    /// @param value Percentage points.
    /// @returns A viewport-relative length.
    public func Vh(value float64) Length -> mkLen(LengthUnit.Vh, value)
    /// Creates a percentage of the smaller viewport dimension.
    /// @param value Percentage points.
    /// @returns A viewport-relative length.
    public func Vmin(value float64) Length -> mkLen(LengthUnit.Vmin, value)
    /// Creates a percentage of the larger viewport dimension.
    /// @param value Percentage points.
    /// @returns A viewport-relative length.
    public func Vmax(value float64) Length -> mkLen(LengthUnit.Vmax, value)

    /// Gets a length that removes an inherited length.
    public prop None Length { get -> default(Length) }
    /// Gets an automatic layout length.
    public prop Auto Length { get -> Length{ Unit: LengthUnit.Auto } }
    /// Gets the smallest size without avoidable content overflow.
    public prop MinContent Length { get -> Length{ Unit: LengthUnit.MinContent } }
    /// Gets the content size without soft wrapping.
    public prop MaxContent Length { get -> Length{ Unit: LengthUnit.MaxContent } }

    /// Limits the preferred content size without shrinking below its minimum content size.
    /// @param limit The pixel size limit.
    /// @returns An intrinsic fit-content size.
    public func FitContent(limit Length) Length ->
      limit.Unit != LengthUnit.Px || !limit.IsFinite
        ? throw ArgumentException("FitContent requires a finite pixel limit", "limit")
        : Length{ Unit: LengthUnit.FitContent, Value: limit.Value }

    /// Parses a CSS-style layout length string.
    /// @param value The length string to parse.
    /// @returns The parsed length.
    public func Parse(value string) Length {
      ArgumentNullException.ThrowIfNull(value, "value")
      return Parse(value.AsSpan())
    }
    /// Parses a CSS-style layout length string.
    /// @param value The length string to parse.
    /// @returns The parsed length.
    public func Parse(value ReadOnlySpan[char]) Length ->
      TryParse(value, out var p) ? p : throw FormatException("Invalid length: " + value.ToString())
    /// Attempts to parse a CSS-style layout length string.
    /// @param value The length string to parse.
    /// @param result The parsed length on success, or default(Length) on failure.
    /// @returns True when value parsed as a valid length, otherwise false.
    public func TryParse(value string?, out result Length) bool {
      if value != nil && value.Length > 0 { return TryParse(value.AsSpan(), out result) }
      result = default(Length)
      return false
    }
    /// Attempts to parse a CSS-style layout length string.
    /// @param value The length string to parse.
    /// @param result The parsed length on success, or default(Length) on failure.
    /// @returns True when value parsed as a valid length, otherwise false.
    public func TryParse(value ReadOnlySpan[char], out result Length) bool {
      if let p = tryParseLength(value) {
        result = p
        return true
      }
      result = default(Length)
      return false
    }

    private func tryParseLength(value ReadOnlySpan[char]) Length? {
      let s = value.Trim()
      if s.Length == 0 { return nil }
      let eq = StringComparison.OrdinalIgnoreCase
      if s.Equals("unset".AsSpan(), eq) { return default(Length) }
      if s.Equals("auto".AsSpan(), eq) { return Auto }
      if s.Equals("min-content".AsSpan(), eq) { return MinContent }
      if s.Equals("max-content".AsSpan(), eq) { return MaxContent }
      if s.Length > 13 && s.StartsWith("fit-content(".AsSpan(), eq) && s[s.Length - 1] == ')' {
        var inner = s.Slice(12, s.Length - 13).Trim()
        if inner.EndsWith("px".AsSpan(), eq) { inner = inner.Slice(0, inner.Length - 2) }
        guard let limit = parseScalar(inner) else { return nil }
        return Length{ Unit: LengthUnit.FitContent, Value: limit }
      }
      var (unit, cut) = (LengthUnit.Px, 0)
      for (suf, u) in suffixes {
        if s.EndsWith(suf.AsSpan(), eq) {
          unit = u
          cut = suf.Length
          break
        }
      }
      guard let scalar = parseScalar(s.Slice(0, s.Length - cut)) else { return nil }
      return Length{ Unit: unit, Value: scalar }
    }

    func (IParsable[Length]) Parse(s string, provider IFormatProvider?) Length -> Parse(s)
    func (ISpanParsable[Length]) Parse(s ReadOnlySpan[char], provider IFormatProvider?) Length -> Parse(s)
    func (IParsable[Length]) TryParse(s string?, provider IFormatProvider?, out result Length) bool ->
      TryParse(s, out result)
    func (ISpanParsable[Length]) TryParse(s ReadOnlySpan[char], provider IFormatProvider?,
      out result Length) bool -> TryParse(s, out result)
  }
}

private func mkLen(u LengthUnit, v float64) Length -> Length{ Unit: u, Value: float32(v) }

private func parseScalar(span ReadOnlySpan[char]) float32? {
  if span.Length == 0 { return nil }
  let style = NumberStyles.AllowLeadingSign | NumberStyles.AllowDecimalPoint | NumberStyles.AllowExponent
  if !Double.TryParse(span, style, CultureInfo.InvariantCulture, out var raw) { return nil }
  let value = float32(raw)
  return Single.IsFinite(value) ? value : nil
}

private func normZero(value float32) float32 -> value == 0.0F ? 0.0F : value

internal func sameLength(left Length, right Length) bool ->
  left.Unit == right.Unit && normZero(left.Value) == normZero(right.Value)

/// Negates a scalar length.
public func (value Length) operator - () Length -> value.Negate()
/// Reports whether two lengths are equal.
public func (left Length) operator == (right Length) bool -> sameLength(left, right)
/// Reports whether two lengths differ.
public func (left Length) operator != (right Length) bool -> !sameLength(left, right)

private func combineLength(left Length, right Length, sign float32, op string) Length ->
  left.Unit == right.Unit && left.HasMagnitude && left.Unit != LengthUnit.FitContent
    ? Length{ Unit: left.Unit, Value: left.Value + right.Value * sign }
    : throw ArgumentException("Cannot " + op + " lengths with different or non-scalar units")

/// Adds two lengths of the same unit.
public func (left Length) operator + (right Length) Length -> combineLength(left, right, 1.0F, "add")
/// Subtracts two lengths of the same unit.
public func (left Length) operator - (right Length) Length -> combineLength(left, right, -1.0F, "subtract")
/// Scales a scalar length by a finite multiplier.
public func (value Length) operator * (scale float64) Length {
  if !Double.IsFinite(scale) { throw ArgumentOutOfRangeException("scale") }
  if !value.HasMagnitude || value.Unit == LengthUnit.FitContent {
    throw ArgumentException("Automatic and intrinsic lengths cannot be scaled", "value")
  }
  return Length{ Unit: value.Unit, Value: float32(float64(value.Value) * scale) }
}
/// Divides a scalar length by a non-zero finite divisor.
public func (value Length) operator / (scale float64) Length {
  if !Double.IsFinite(scale) || scale == 0.0 { throw ArgumentOutOfRangeException("scale") }
  return value * (1.0 / scale)
}
