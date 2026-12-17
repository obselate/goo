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
  public prop Unit LengthUnit { get -> unit; internal init -> unit = value }
  /// Gets whether this value is a percentage.
  public prop IsPercent bool { get -> unit == LengthUnit.Percent }
  /// Gets whether Magnitude carries a numeric scalar value.
  public prop HasMagnitude bool {
    get -> unit == LengthUnit.Px || unit == LengthUnit.Percent
      || (unit >= LengthUnit.Em && unit <= LengthUnit.Vmax)
      || unit == LengthUnit.FitContent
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

  /// Reports whether this length equals another object.
  /// @param obj The object to compare with.
  /// @returns True when obj is an equal Length.
  public override func Equals(obj object?) bool -> if obj is Length other { sameLength(this, other) } else { false }

  /// Returns a hash code consistent with value equality.
  /// @returns The hash code for this length.
  public override func GetHashCode() int32 -> HashCode.Combine(int32(Unit), normZero(Value))

  /// Formats this length as a human-readable CSS-style string.
  /// @returns The formatted length string.
  public override func ToString() string {
    let v = normZero(Value).ToString(CultureInfo.InvariantCulture)
    return switch Unit {
      case LengthUnit.Unset: "unset"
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
  public func operator implicit(value float64) Length -> Length{Unit: LengthUnit.Px, Value: float32(value)}

  /// Converts integer layout units to a pixel length.
  public func operator implicit(value int32) Length -> Length{Unit: LengthUnit.Px, Value: float32(value)}

  /// Negates a scalar length.
  public func Negate() Length {
    if !HasMagnitude || Unit == LengthUnit.FitContent {
      throw ArgumentException("Automatic and intrinsic lengths cannot be negated", "value")
    }
    return Length{Unit: Unit, Value: -Value}
  }

  shared {
    /// Creates an absolute logical pixel length.
    /// @param value Length in logical pixels.
    /// @returns A pixel length.
    public func Px(value float64) Length -> Length{Unit: LengthUnit.Px, Value: float32(value)}

    /// Creates a percentage of the available size.
    /// @param value Percentage points.
    /// @returns A percentage length.
    public func Percent(value float64) Length -> Length{Unit: LengthUnit.Percent, Value: float32(value)}

    /// Creates a multiple of the computed element font size, or the parent font size for FontSize.
    /// @param value Font size multiple.
    /// @returns An element-relative length.
    public func Em(value float64) Length -> Length{Unit: LengthUnit.Em, Value: float32(value)}

    /// Creates a multiple of the root font size.
    /// @param value Root font size multiple.
    /// @returns A root-relative length.
    public func Rem(value float64) Length -> Length{Unit: LengthUnit.Rem, Value: float32(value)}

    /// Creates a percentage of the window layout viewport width.
    /// @param value Percentage points.
    /// @returns A viewport-relative length.
    public func Vw(value float64) Length -> Length{Unit: LengthUnit.Vw, Value: float32(value)}

    /// Creates a percentage of the window layout viewport height.
    /// @param value Percentage points.
    /// @returns A viewport-relative length.
    public func Vh(value float64) Length -> Length{Unit: LengthUnit.Vh, Value: float32(value)}

    /// Creates a percentage of the smaller viewport dimension.
    /// @param value Percentage points.
    /// @returns A viewport-relative length.
    public func Vmin(value float64) Length -> Length{Unit: LengthUnit.Vmin, Value: float32(value)}

    /// Creates a percentage of the larger viewport dimension.
    /// @param value Percentage points.
    /// @returns A viewport-relative length.
    public func Vmax(value float64) Length -> Length{Unit: LengthUnit.Vmax, Value: float32(value)}

    /// Gets an automatic layout length.
    public prop Auto Length { get -> Length{Unit: LengthUnit.Auto} }
    /// Gets the smallest size without avoidable content overflow.
    public prop MinContent Length { get -> Length{Unit: LengthUnit.MinContent} }
    /// Gets the content size without soft wrapping.
    public prop MaxContent Length { get -> Length{Unit: LengthUnit.MaxContent} }

    /// Limits the preferred content size without shrinking below its minimum content size.
    /// @param limit The pixel size limit.
    /// @returns An intrinsic fit-content size.
    public func FitContent(limit Length) Length {
      if limit.Unit != LengthUnit.Px || !limit.IsFinite {
        throw ArgumentException("FitContent requires a finite pixel limit", "limit")
      }
      return Length{Unit: LengthUnit.FitContent, Value: limit.Value}
    }

    /// Parses a CSS-style layout length string.
    /// @param value The length string to parse.
    /// @returns The parsed length.
    public func Parse(value string) Length {
      if value == nil { throw ArgumentNullException("value") }
      return Parse(value.AsSpan())
    }

    /// Parses a CSS-style layout length span.
    /// @param value The length span to parse.
    /// @returns The parsed length.
    public func Parse(value ReadOnlySpan[char]) Length {
      if !TryParse(value, out var parsed) {
        throw FormatException("Invalid length: " + value.ToString())
      }
      return parsed
    }

    /// Attempts to parse a CSS-style layout length string.
    /// @param value The length string to parse.
    /// @param result The parsed length on success, or default(Length) on failure.
    /// @returns True when value parsed as a valid length, otherwise false.
    public func TryParse(value string?, out result Length) bool {
      if value == nil || value.Length == 0 {
        result = default(Length)
        return false
      }
      return TryParse(value.AsSpan(), out result)
    }

    /// Attempts to parse a CSS-style layout length span.
    /// @param value The length span to parse.
    /// @param result The parsed length on success, or default(Length) on failure.
    /// @returns True when value parsed as a valid length, otherwise false.
    public func TryParse(value ReadOnlySpan[char], out result Length) bool {
      if let parsed = tryParseLength(value) {
        result = parsed
        return true
      }
      result = default(Length)
      return false
    }

    private func tryParseLength(value ReadOnlySpan[char]) Length? {
      let span = value.Trim()
      if span.Length == 0 { return nil }
      if span.Equals("unset".AsSpan(), StringComparison.OrdinalIgnoreCase) { return default(Length) }
      if span.Equals("auto".AsSpan(), StringComparison.OrdinalIgnoreCase) { return Auto }
      if span.Equals("min-content".AsSpan(), StringComparison.OrdinalIgnoreCase) { return MinContent }
      if span.Equals("max-content".AsSpan(), StringComparison.OrdinalIgnoreCase) { return MaxContent }
      if span.Length > 13 && span.StartsWith("fit-content(".AsSpan(), StringComparison.OrdinalIgnoreCase) && span[span.Length - 1] == ')' {
        var inner = span.Slice(12, span.Length - 13).Trim()
        if inner.EndsWith("px".AsSpan(), StringComparison.OrdinalIgnoreCase) {
          inner = inner.Slice(0, inner.Length - 2)
        }
        guard let limit = parseLengthScalar(inner) else { return nil }
        return Length{Unit: LengthUnit.FitContent, Value: limit}
      }
      var unit = LengthUnit.Px
      var number = span
      if span.EndsWith("vmin".AsSpan(), StringComparison.OrdinalIgnoreCase) {
        unit = LengthUnit.Vmin
        number = span.Slice(0, span.Length - 4)
      } else if span.EndsWith("vmax".AsSpan(), StringComparison.OrdinalIgnoreCase) {
        unit = LengthUnit.Vmax
        number = span.Slice(0, span.Length - 4)
      } else if span.EndsWith("rem".AsSpan(), StringComparison.OrdinalIgnoreCase) {
        unit = LengthUnit.Rem
        number = span.Slice(0, span.Length - 3)
      } else if span.EndsWith("px".AsSpan(), StringComparison.OrdinalIgnoreCase) {
        unit = LengthUnit.Px
        number = span.Slice(0, span.Length - 2)
      } else if span.EndsWith("em".AsSpan(), StringComparison.OrdinalIgnoreCase) {
        unit = LengthUnit.Em
        number = span.Slice(0, span.Length - 2)
      } else if span.EndsWith("vw".AsSpan(), StringComparison.OrdinalIgnoreCase) {
        unit = LengthUnit.Vw
        number = span.Slice(0, span.Length - 2)
      } else if span.EndsWith("vh".AsSpan(), StringComparison.OrdinalIgnoreCase) {
        unit = LengthUnit.Vh
        number = span.Slice(0, span.Length - 2)
      } else if span.EndsWith("%".AsSpan(), StringComparison.Ordinal) {
        unit = LengthUnit.Percent
        number = span.Slice(0, span.Length - 1)
      }
      guard let scalar = parseLengthScalar(number) else { return nil }
      return Length{Unit: unit, Value: scalar}
    }

    func (IParsable[Length]) Parse(s string, provider IFormatProvider?) Length -> Parse(s)

    func (ISpanParsable[Length]) Parse(s ReadOnlySpan[char], provider IFormatProvider?) Length -> Parse(s)

    func (IParsable[Length]) TryParse(s string?, provider IFormatProvider?, out result Length) bool -> TryParse(s, out result)

    func (ISpanParsable[Length]) TryParse(s ReadOnlySpan[char], provider IFormatProvider?, out result Length) bool -> TryParse(s, out result)
  }
}

private func parseLengthScalar(span ReadOnlySpan[char]) float32? {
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

/// Adds two lengths of the same unit.
public func (left Length) operator + (right Length) Length {
  if left.Unit == right.Unit && left.HasMagnitude && left.Unit != LengthUnit.FitContent {
    return Length{Unit: left.Unit, Value: left.Value + right.Value}
  }
  throw ArgumentException("Cannot add lengths with different or non-scalar units")
}

/// Subtracts two lengths of the same unit.
public func (left Length) operator - (right Length) Length {
  if left.Unit == right.Unit && left.HasMagnitude && left.Unit != LengthUnit.FitContent {
    return Length{Unit: left.Unit, Value: left.Value - right.Value}
  }
  throw ArgumentException("Cannot subtract lengths with different or non-scalar units")
}

/// Scales a scalar length by a finite multiplier.
public func (value Length) operator * (scale float64) Length {
  if !Double.IsFinite(scale) { throw ArgumentOutOfRangeException("scale") }
  if !value.HasMagnitude || value.Unit == LengthUnit.FitContent {
    throw ArgumentException("Automatic and intrinsic lengths cannot be scaled", "value")
  }
  return Length{Unit: value.Unit, Value: float32(float64(value.Value) * scale)}
}

/// Divides a scalar length by a non-zero finite divisor.
public func (value Length) operator / (scale float64) Length {
  if !Double.IsFinite(scale) || scale == 0.0 { throw ArgumentOutOfRangeException("scale") }
  return value * (1.0 / scale)
}
