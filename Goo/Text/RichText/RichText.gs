package Goo

import System
import System.Collections.Generic
import System.Globalization
import System.Text

/// Owns source text and persistent, fragment-relative UTF-16 style spans.
public class RichTextFragment {
  /// Creates an owned fragment. Every range must end on a UTF-16 boundary.
  public init(text string, styles IReadOnlyList[TextStyleRange]) {
    ArgumentNullException.ThrowIfNull(text)
    ArgumentNullException.ThrowIfNull(styles)
    if text.Length > RichInput.MaxText || styles.Count > RichInput.MaxStyles {
      throw ArgumentOutOfRangeException(nameof(text))
    }
    RichInput.ValidateText(text)
    let (keys, copy) = (HashSet[string](StringComparer.Ordinal), [styles.Count]TextStyleRange)
    for i in 0 ... copy.Length {
      let span = styles[i]
      let key = span.Key ?? ""
      if string.IsNullOrEmpty(key) || !keys.Add(key) || span.Style == nil {
        throw ArgumentException("Styles require unique keys and non-null declarations.", nameof(styles))
      }
      RichInput.ValidateRange(text, span.Range)
      copy[i] = span
    }
    for span in copy { span.Style.FreezeStyle(typeof(RichTextFragment)) }
    Text = text
    Styles = Array.AsReadOnly(copy)
  }

  /// Creates an owned plain-text fragment with no style spans.
  /// @param text The Unicode source text.
  public convenience init(text string) { init(text, Array.Empty[TextStyleRange]()) }

  /// Gets immutable Unicode source text.
  public prop Text string { get; }

  /// Gets owned persistent styles. Later spans override earlier declarations.
  public prop Styles IReadOnlyList[TextStyleRange] { get; }

  shared {
    private let emptyFragment RichTextFragment = RichTextFragment("", Array.Empty[TextStyleRange]())
    /// Gets an immutable empty rich text fragment.
    public prop Empty RichTextFragment { get -> emptyFragment }
  }
}

internal shared class RichInput {
  internal const MaxBytes int32 = 16777216
  internal const MaxText int32 = 1048576
  internal const MaxStyles int32 = 4096
  internal const MaxDepth int32 = 64
  internal let Utf8 UTF8Encoding = UTF8Encoding(false, true)

  internal func Fmt(m string) FormatException -> FormatException(m)
  internal func Unsup(m string) UnsupportedContentException -> UnsupportedContentException(m)

  internal func WithDec(s TextStyleProperties, bit TextDecoration, on bool) TextStyleProperties {
    let cur = s.TextDecoration ?? TextDecoration.None
    return s with{ TextDecoration = on ? (cur | bit) : (cur & ~bit) }
  }

  internal func AppendRun(runs List[RichTextCodec.Run], start int32, len int32,
    style TextStyleProperties, limit bool = false) {
    if runs.Count > 0 && EqualityComparer[TextStyleProperties].Default.Equals(runs[^1].Style, style) {
      runs[^1] = runs[^1] with{ Length = runs[^1].Length + len }
      return
    }
    if limit && runs.Count == MaxStyles { throw RichLimitException() }
    runs.Add(RichTextCodec.Run(start, len, style))
  }

  internal func ValidateText(text string) {
    if text.Contains('\0') || CoreSubTextUtf16Error(text) != nil {
      throw Fmt("Text contains NUL or an unpaired surrogate.")
    }
  }

  internal func ValidateRange(text string, $range TextRange) {
    if $range.Start < 0 || $range.Length < 0 || $range.Start > text.Length - $range.Length
      || isSplitSurrogate(text, $range.Start) || isSplitSurrogate(text, $range.End) {
      throw ArgumentOutOfRangeException(nameof($range))
    }
  }

  internal func Merge(a TextStyleProperties, b TextStyleProperties) TextStyleProperties ->
    TextStyleProperties{
      FontFamily: b.FontFamily ?? a.FontFamily, FontSize: b.FontSize ?? a.FontSize,
      FontWeight: b.FontWeight ?? a.FontWeight, FontStyle: b.FontStyle ?? a.FontStyle,
      Color: b.Color ?? a.Color, TextDecoration: b.TextDecoration ?? a.TextDecoration,
      BackgroundColor: b.BackgroundColor ?? a.BackgroundColor,
    }

  internal func ValidateStyle(s TextStyleProperties) {
    if s.FontFamily?.Length > 256 || s.FontFamily?.IndexOfAny([]char{'\0', ';', ',', '\r', '\n'}) >= 0
      || (if let sz = s.FontSize { !float64.IsFinite(sz) || sz <= 0 || sz > 4096 } else { false })
      || s.FontWeight < 1 || s.FontWeight > 1000
      || (s.FontStyle != nil && s.FontStyle is not (FontStyle.Normal or FontStyle.Italic))
      || s.Color?.A < uint8(255) || s.BackgroundColor?.A < uint8(255) {
      throw Unsup("The inline style cannot round-trip through HTML and RTF.")
    }
  }

  internal class InlineStyle : Style {
    internal init(v TextStyleProperties) {
      if let f = v.FontFamily { FontFamily = f }
      if let sz = v.FontSize { FontSize = sz }
      if let w = v.FontWeight { FontWeight = w }
      if let sl = v.FontStyle { FontStyle = sl }
      if let c = v.Color { Color = c }
      if let d = v.TextDecoration { TextDecoration = d }
      if let bg = v.BackgroundColor { BackgroundColor = bg }
    }
  }
}

internal class UnsupportedContentException(message string) : FormatException(message) { }
internal class RichLimitException : FormatException { }

internal class FragmentBuilder {
  private let text StringBuilder = StringBuilder()
  private let runs List[RichTextCodec.Run] = List[RichTextCodec.Run]()
  internal prop Length int32 -> text.Length
  internal prop Last char -> text.Length == 0 ? '\0' : text[^1]

  internal func Append(value string, style TextStyleProperties) {
    if value.Length == 0 { return }
    if value.Length > RichInput.MaxText - text.Length { throw RichLimitException() }
    RichInput.ValidateStyle(style)
    RichInput.AppendRun(runs, text.Length, value.Length, style, true)
    text.Append(value)
  }

  internal func Build() RichTextFragment {
    let styles = [runs.Count]TextStyleRange
    for i in 0 ... runs.Count {
      let r = runs[i]
      styles[i] = TextStyleRange(
        i.ToString(CultureInfo.InvariantCulture), TextRange(r.Start, r.Length), RichInput.InlineStyle(r.Style))
    }
    return RichTextFragment(text.ToString(), styles)
  }
}
